// Immutable per-group documents. The state CAS publishes their references;
// readers can never observe a half-written catalog, including after a crash.
import {crypto,utf8ByteLength} from './portable.js';

export const CATALOG_FIELD='__hadaba_catalogs';
export const CATALOG_CHUNK_BYTES=262144;
export const INLINE_STATE_BYTES=131072;
export const INLINE_GROUPS=8;
const STATE_FIELDS=['sessions','managementDrafts','managementEditors'];
// A warm-isolate hint selects the cheaper SQL shape only. It contains no
// content or permission data. Every result still reads the current DB version
// and format; a transition retries the scoped query before any use or send.
let preferInlineRead=false;
export const CATALOG_TABLE_SQL=`CREATE TABLE scope_catalogs(id TEXT PRIMARY KEY,scope TEXT NOT NULL,data TEXT NOT NULL,created_at INTEGER NOT NULL)`;
export const CATALOG_GUARD_SQL=`CREATE TRIGGER IF NOT EXISTS hadaba_catalog_guard
 BEFORE UPDATE OF data,storage_format ON bot_state
 WHEN json_extract(OLD.data,'$.__hadaba_catalogs.version')=1
 AND (COALESCE(json_extract(NEW.data,'$.__hadaba_catalogs.version'),0)<>1
 OR COALESCE(json_array_length(NEW.data,'$.buttons'),0)<>0 OR NEW.storage_format<>1)
 BEGIN SELECT RAISE(ABORT,'Legacy writer cannot replace catalog references'); END`;

function metadata(state){
 const value=state[CATALOG_FIELD];
 if(value===undefined)return null;
 if(value?.version!==1||!value.refs||typeof value.refs!=='object'||Array.isArray(value.refs)||!Array.isArray(value.order))throw Error('Invalid catalog manifest');
 return value;
}
function fieldReferences(manifest){
 const entries=[];
 for(const [field,values]of Object.entries(manifest?.fields??{})){
  if(!STATE_FIELDS.includes(field)||!values||typeof values!=='object'||Array.isArray(values))throw Error('Invalid state document manifest');
  for(const [key,parts]of Object.entries(values))entries.push({field,key,scope:'@state:'+field+':'+key,parts});
 }
 return entries;
}
function routingStub(value){
 const stub={...value};
 for(const [key,item]of Object.entries(stub))if(utf8ByteLength(JSON.stringify(item)??'')>2048){
  stub[key]=key==='data'&&item&&typeof item==='object'?Object.fromEntries(['scope','token','nonce','chatId'].filter(k=>Object.hasOwn(item,k)).map(k=>[k,item[k]])):Array.isArray(item)?[]:item&&typeof item==='object'?{}:'';
 }
 return stub;
}
export function publicScope(update){
 const m=update?.message;
 return m?.chat&&['private','group','supergroup'].includes(m.chat.type)?m.chat.type==='private'?'private':String(m.chat.id):undefined;
}

export class CatalogStorage {
 constructor(db,options={}){this.db=db;this.cache=new Map();this.force=options.forceCatalogs===true;}
 async hydrate(raw){
  const state=typeof raw==='string'?JSON.parse(raw):raw,manifest=metadata(state);
  if(!manifest)return state;
  const refs=Object.entries(manifest.refs),fields=fieldReferences(manifest),ids=[];
  for(const [scope,parts]of [...refs,...fields.map(v=>[v.scope,v.parts])]){
   if(!Array.isArray(parts)||parts.some(id=>typeof id!=='string'))throw Error('Invalid catalog references');
   for(const id of parts)ids.push(id);
  }
  if(new Set(ids).size!==ids.length)throw Error('Duplicate catalog reference');
  const documents=new Map(),missing=ids.filter(id=>!this.cache.has(id));
  // Each SQL response is bounded by two 256 KiB chunks. Parallelism is small
  // and applies only to full admin/backup reads; student reads use one query.
  let cursor=0;
  await Promise.all(Array.from({length:Math.min(4,Math.ceil(missing.length/2))},async()=>{
   while(cursor<missing.length){
    const selected=missing.slice(cursor,cursor+=2);
    for(const row of await this.db.all('SELECT id,scope,data FROM scope_catalogs WHERE id IN(SELECT value FROM json_each(:ids))',{':ids':JSON.stringify(selected)}))documents.set(row.id,row);
   }
  }));
  const byId=new Map(),fresh=new Map();
  for(const [scope,parts]of refs)for(const id of parts){
   const row=this.cache.get(id)??documents.get(id);
   if(!row||row.scope!==scope)throw Error('Missing or mismatched catalog document');
   fresh.set(id,row);
   const buttons=JSON.parse(row.data);
   if(!Array.isArray(buttons))throw Error('Invalid catalog data');
   for(const button of buttons){
    if(button.scope!==scope||!Number.isSafeInteger(button.id)||button.id<=0||byId.has(button.id))throw Error('Invalid catalog button identity');
    byId.set(button.id,button);
   }
  }
  if(byId.size!==manifest.order.length||new Set(manifest.order).size!==manifest.order.length)throw Error('Catalog order does not match content');
  state.buttons=manifest.order.map(id=>{if(!byId.has(id))throw Error('Missing ordered button');return byId.get(id);});
  for(const {field,key,scope,parts}of fields){
   const pieces=[];
   for(const id of parts){const row=this.cache.get(id)??documents.get(id);if(!row||row.scope!==scope)throw Error('Missing state document');fresh.set(id,row);const piece=JSON.parse(row.data);if(typeof piece!=='string')throw Error('Invalid state document');pieces.push(piece);}
   state[field]??={};Object.defineProperty(state[field],key,{value:JSON.parse(pieces.join('')),enumerable:true,writable:true,configurable:true});
  }
  delete state[CATALOG_FIELD];this.cache=fresh;return state;
 }
 async pack(state,previousRaw){
  if(!Array.isArray(state.buttons))throw Error('A full logical state is required');
  const previous=metadata(JSON.parse(previousRaw)),groups=new Map(),order=[],seen=new Set();
  if(!previous&&!this.force){
   const inline=JSON.stringify(state);
   if(Object.keys(state.groups??{}).length<=INLINE_GROUPS&&state.buttons.length<=1000&&utf8ByteLength(inline)<=INLINE_STATE_BYTES)return inline;
  }
  for(const button of state.buttons){
   if(typeof button.scope!=='string'||!Number.isSafeInteger(button.id)||button.id<=0||seen.has(button.id))throw Error('Invalid catalog button identity');
   seen.add(button.id);order.push(button.id);
   if(!groups.has(button.scope))groups.set(button.scope,[]);
   groups.get(button.scope).push(JSON.stringify(button));
  }
  const refs={};
  for(const [scope,items]of groups){
   const chunks=[];let cells=[],bytes=2;
   for(const item of items){
    const size=utf8ByteLength(item);
    if(size+2>CATALOG_CHUNK_BYTES)throw Error('A single reply exceeds the catalog document budget');
    if(cells.length&&(bytes+size+1>CATALOG_CHUNK_BYTES||cells.length>=128)){chunks.push('['+cells.join(',')+']');cells=[];bytes=2;}
    cells.push(item);bytes+=size+(cells.length>1?1:0);
   }
   if(cells.length)chunks.push('['+cells.join(',')+']');
   const old=previous?.refs[scope]??[],parts=[];
   for(let part=0;part<chunks.length;part++){
    const data=chunks[part],cached=this.cache.get(old[part]);
    if(cached?.scope===scope&&cached.data===data){parts.push(cached.id);continue;}
    const id=crypto.randomUUID();
    await this.db.run('INSERT INTO scope_catalogs(id,scope,data,created_at) VALUES(:id,:scope,:data,:now)',{':id':id,':scope':scope,':data':data,':now':Date.now()});
    this.cache.set(id,{id,scope,data});parts.push(id);
   }
   Object.defineProperty(refs,scope,{value:parts,enumerable:true,writable:true,configurable:true});
  }
  const core={...state,buttons:[]},fields={};
  for(const field of STATE_FIELDS){
   if(!state[field]||typeof state[field]!=='object')continue;
   const values=Object.fromEntries(Object.entries(state[field])),saved={};
   for(const [key,value]of Object.entries(values)){
    const raw=JSON.stringify(value);if(raw===undefined||utf8ByteLength(raw)<=8192)continue;
    const parts=[],scope='@state:'+field+':'+key,old=previous?.fields?.[field]?.[key]??[];
    for(let start=0,part=0;start<raw.length;start+=32768,part++){
     const data=JSON.stringify(raw.slice(start,start+32768)),cached=this.cache.get(old[part]);
     if(cached?.scope===scope&&cached.data===data){parts.push(cached.id);continue;}
     const id=crypto.randomUUID();await this.db.run('INSERT INTO scope_catalogs(id,scope,data,created_at) VALUES(:id,:scope,:data,:now)',{':id':id,':scope':scope,':data':data,':now':Date.now()});
     this.cache.set(id,{id,scope,data});parts.push(id);
    }
    Object.defineProperty(saved,key,{value:parts,enumerable:true});values[key]=routingStub(value);
   }
   core[field]=values;if(Object.keys(saved).length)fields[field]=saved;
  }
  return JSON.stringify({...core,[CATALOG_FIELD]:{version:1,refs,order,...(Object.keys(fields).length?{fields}:{})}});
 }
 async publicRow(scope,control=false,joined=false){
  // Choose a management group's bound catalog too, preserving native preview
  // button routing. All permissions and sessions remain fresh from bot_state.
  const inline=preferInlineRead&&!joined;
  const row=await this.db.get(inline?`SELECT b.version,b.commit_key,b.data,b.storage_format,
    CASE WHEN b.pending_commit='' THEN 0 ELSE 1 END AS pending_commit,
    (SELECT MIN(MAX(lease_until+1,next_attempt)) FROM outgoing WHERE status='pending') AS pending_wake
    ${control?',c.ready,c.scheduler_ready':''} FROM bot_state b ${control?'LEFT JOIN hadaba_control c ON c.id=1':''} WHERE b.id=1`:`WITH current AS (
   SELECT b.*,CASE WHEN b.storage_format=0 THEN :scope WHEN :scope<>'private' AND json_extract(b.data,:binding)<>:scope
    AND json_type(b.data,'$.groups.'||json_quote(json_extract(b.data,:binding)))='text'
    AND json_type(b.data,'$.collections.'||json_quote(json_extract(b.data,:binding)))='object'
    THEN json_extract(b.data,:binding) ELSE :scope END AS selected_scope FROM bot_state b WHERE b.id=1
   ) SELECT b.version,b.commit_key,b.data,b.storage_format,b.selected_scope,CASE WHEN b.pending_commit='' THEN 0 ELSE 1 END AS pending_commit,
    CASE WHEN b.storage_format=1 THEN
      (SELECT json_group_array(json(data)) FROM (
       SELECT catalog.data FROM json_each(b.data,'$.__hadaba_catalogs.refs.'||json_quote(b.selected_scope)) part
       JOIN scope_catalogs catalog ON catalog.id=part.value AND catalog.scope=b.selected_scope
       ORDER BY CAST(part.key AS INTEGER)
      )) ELSE NULL END AS catalog_data,
    (SELECT MIN(MAX(lease_until+1,next_attempt)) FROM outgoing WHERE status='pending') AS pending_wake
    ${control?',c.ready,c.scheduler_ready':''} FROM current b ${control?'LEFT JOIN hadaba_control c ON c.id=1':''}`,
   inline?{}:{':scope':scope,':binding':'$.managementGroups.'+JSON.stringify(scope)+'.scope'});
  if(!row)throw Error('Migration required: no production state has been imported');
  if(inline&&row.storage_format===1){preferInlineRead=false;return this.publicRow(scope,control,true);}
  preferInlineRead=row.storage_format===0;
  const state=JSON.parse(row.data),manifest=metadata(state);
  if(Boolean(manifest)!==(row.storage_format===1))throw Error('Catalog format disagrees with state manifest');
  if(!manifest&&scope!=='private'){
   const binding=state.managementGroups?.[scope];if(binding?.scope!==scope&&state.groups[binding?.scope]&&state.collections[binding?.scope])row.selected_scope=binding.scope;
  }
  if(manifest){
   const chunks=JSON.parse(row.catalog_data??'[]'),expected=manifest.refs[row.selected_scope]??[];
   if(chunks.length!==expected.length||chunks.some(chunk=>!Array.isArray(chunk)||chunk.some(button=>button.scope!==row.selected_scope)))throw Error('Missing public catalog document');
   state.buttons=chunks.flat();delete state[CATALOG_FIELD];
  }
  row.state=state;
  return row;
 }
 async cleanup(cutoff,limit=128){
  // A long grace period also protects documents staged before a losing CAS.
  // Current, retained snapshots and an in-flight snapshot are authoritative.
  await this.db.run(`DELETE FROM scope_catalogs WHERE id IN(
   SELECT catalog.id FROM scope_catalogs catalog WHERE catalog.created_at<:cutoff
   AND NOT EXISTS(SELECT 1 FROM bot_state b,json_tree(b.data,'$.__hadaba_catalogs') ref WHERE ref.type='text' AND ref.value=catalog.id)
   AND NOT EXISTS(SELECT 1 FROM snapshots s,json_tree(s.data,'$.__hadaba_catalogs') ref WHERE ref.type='text' AND ref.value=catalog.id)
   AND NOT EXISTS(SELECT 1 FROM bot_state b,json_tree(json_extract(CASE WHEN b.pending_commit='' THEN '{}' ELSE b.pending_commit END,'$.snapshot'),'$.__hadaba_catalogs') ref WHERE ref.type='text' AND ref.value=catalog.id)
   LIMIT :limit)`,{':cutoff':cutoff,':limit':limit});
 }
}

// force-deploy-1793395921560
