import {crypto,utf8ByteLength} from './portable.js';
import {CatalogStorage} from './catalog-storage.js';
import {MAX_PENDING_FAST} from './capacity.js';
const messageCost=action=>action?.method==='sendMediaGroup'?JSON.parse(action.payload).media.length:1;
const costSql=(prefix='')=>`CASE WHEN ${prefix}method='sendMediaGroup' THEN json_array_length(${prefix}payload,'$.media') ELSE 1 END`;
const pendingWakeSql="(SELECT MIN(MAX(lease_until+1,next_attempt)) FROM outgoing WHERE status='pending')";
export const actionLane=(method,payload,eventKey)=>payload.chat_id!==undefined?(/^(?:editMessageText|editMessageCaption|editMessageReplyMarkup|editMessageMedia)$/.test(method)&&Number.isSafeInteger(payload.message_id)&&payload.message_id>0?'edit:'+payload.chat_id+':'+payload.message_id:'chat:'+payload.chat_id):payload.user_id!==undefined?'chat:'+payload.user_id:method==='answerCallbackQuery'?'callback:'+payload.callback_query_id:'event:'+eventKey;

// The documented SDK exposes individual SQL statements, not D1.batch().
// A durable commit intent is stored WITH the state in one atomic CAS update.
// It is materialized idempotently before any later reducer or sender runs.
// A crash therefore cannot commit state while losing its dedup key or outbox.
export class Repository {
  constructor(db,options={}){this.db=db;this.catalogs=new CatalogStorage(db,options);this.clock=options.clock??Date.now;}
  async bootstrap(scope){
    if(typeof scope==='string'){
      const row=await this.catalogs.publicRow(scope,true);this.firstPublic={scope,row};this.pendingWakeAt=row.pending_wake;
      return {ready:row.ready,scheduler_ready:row.scheduler_ready};
    }
    const row=await this.db.get(`SELECT b.version,b.data,b.commit_key,b.pending_commit,c.ready,c.scheduler_ready,${pendingWakeSql} AS pending_wake FROM bot_state b LEFT JOIN hadaba_control c ON c.id=1 WHERE b.id=1`);
    if(!row)throw Error('Migration required: no production state has been imported');
    this.firstRow=row;this.pendingWakeAt=row.pending_wake;return {ready:row.ready,scheduler_ready:row.scheduler_ready};
  }
  async ensure(eventKey,withData=true){
    const fields=`version,${withData?'data,':''}commit_key,pending_commit,${pendingWakeSql} AS pending_wake`;
    const row=eventKey===undefined?this.firstRow??await this.db.get(`SELECT ${fields} FROM bot_state WHERE id=1`):await this.db.get(`SELECT ${fields},
      EXISTS(SELECT 1 FROM processed_events WHERE event_key=:event UNION ALL SELECT 1 FROM outgoing WHERE event_key=:event AND fast_reply=1) AS event_done FROM bot_state WHERE id=1`,{':event':eventKey});this.firstRow=null;
    if(!row)throw Error('Migration required: no production state has been imported');
    this.pendingWakeAt=row.pending_wake;return row;
  }
  hasPendingWork(now=Date.now()){return this.pendingWakeAt!=null&&Number(this.pendingWakeAt)<=now;}
  async recover(eventKey,cachedRow,withData=true){
    for(let turn=0;turn<16;turn++){
      const row=await this.ensure(eventKey,false);
      if(!row.pending_commit){
        if(!withData||row.event_done)return row;
        const cached=row.data!==undefined?row:cachedRow;
        if(cached?.data!==undefined&&cached.version===row.version&&cached.commit_key===row.commit_key)return {...row,data:cached.data};
        const full=await this.ensure(eventKey);if(full.pending_commit)continue;return full;
      }
      const p=JSON.parse(row.pending_commit);
      if(!Array.isArray(p.actions)||typeof p.eventKey!=='string'||p.commitKey!==row.commit_key)throw Error('Invalid durable commit intent');
      for(let start=0;start<p.actions.length;start+=16){
        const actions=p.actions.slice(start,start+16),params={':event':p.eventKey,':now':p.now},expected=new Map();
        const values=actions.map((a,j)=>{
          const i=start+j,id=p.eventKey+':'+i,payload=JSON.stringify(a.payload);
          for(const [key,value]of Object.entries({id,sequence:i,method:a.method,payload,lane:actionLane(a.method,a.payload,p.eventKey),priority:a.method==='answerCallbackQuery'?0:5,render:a.render_dates?1:0}))params[':'+key+j]=value;
          expected.set(id,{method:a.method,payload});return `(:id${j},:event,:sequence${j},:method${j},:payload${j},'pending',0,0,0,:now,:lane${j},:priority${j},:render${j})`;
        });
        const inserted=await this.db.run("INSERT OR IGNORE INTO outgoing(id,event_key,sequence,method,payload,status,attempts,next_attempt,lease_until,created_at,lane,priority,render_dates) VALUES "+values.join(',')+' RETURNING id',params);
        const fresh=new Set((inserted.rows??[]).map(r=>r.id)),missing=[...expected.keys()].filter(id=>!fresh.has(id));
        if(missing.length){
          const existing=await this.db.all('SELECT id,event_key,method,payload FROM outgoing WHERE id IN(SELECT value FROM json_each(:ids))',{':ids':JSON.stringify(missing)}),found=new Map(existing.map(r=>[r.id,r]));
          for(const id of missing){const old=found.get(id),want=expected.get(id);if(!old||old.event_key!==p.eventKey||old.method!==want.method||old.payload!==want.payload)throw Error('Outbox identity collision');}
        }
      }
      if(p.actions.some(a=>a.method==='editMessageText'&&a.payload.__hadaba_edit))await this.coalesceEdits();
      if(p.snapshot!==null)await this.db.run('INSERT OR IGNORE INTO snapshots(id,data,created_at) VALUES(:id,:data,:now)',{':id':p.commitKey,':data':p.snapshot,':now':p.now});
      await this.db.run('INSERT OR IGNORE INTO processed_events(event_key,created_at) VALUES(:event,:now)',{':event':p.eventKey,':now':p.now});
      await this.db.run("UPDATE bot_state SET pending_commit='' WHERE id=1 AND commit_key=:key AND pending_commit=:intent",{':key':p.commitKey,':intent':row.pending_commit});
      if(p.snapshot!==null)await this.db.run('DELETE FROM snapshots WHERE id NOT IN(SELECT id FROM snapshots ORDER BY created_at DESC,id DESC LIMIT 14)');
    }
    throw Error('Commit recovery is busy; retry');
  }
  async read(){const row=await this.recover();return {version:row.version,state:await this.catalogs.hydrate(row.data)};}
  async process(eventKey,reducer,cachedRow){
    for(let attempt=0;attempt<16;attempt++){
      const row=await this.recover(eventKey,cachedRow);
      if(row.event_done)return {duplicate:true};
      const before=await this.catalogs.hydrate(row.data);let plan=await reducer(before),serialized=await this.catalogs.pack(plan.state,row.data);
      if(utf8ByteLength(serialized)>1450000){
        plan={state:before,snapshot:false,actions:before.owner?[{method:'sendMessage',payload:{chat_id:before.owner,text:'تعذر حفظ التعديل لأن حجم المحتوى وصل إلى حد التخزين. اختصر بعض الردود الطويلة أو احذف أزرارًا غير مستخدمة ثم أعد المحاولة.'}}]:[]};
        serialized=row.data;
      }
      // CAS revision orders renders even when SDK isolates' clocks disagree.
      // It is transport metadata only and is removed before the Telegram call.
      plan={...plan,actions:plan.actions.map((a,i)=>a.method==='editMessageText'&&Number.isSafeInteger(a.payload.message_id)&&a.payload.message_id>0?{...a,payload:{...a.payload,__hadaba_edit:{version:row.version+1,sequence:i}}}:a)};
      const commitKey=crypto.randomUUID(),now=this.clock();
      const intent=JSON.stringify({commitKey,eventKey,now,actions:plan.actions,snapshot:plan.snapshot?row.data:null});
      const result=await this.db.run("UPDATE bot_state SET data=:data,storage_format=:format,version=version+1,commit_key=:key,pending_commit=:intent WHERE id=1 AND version=:version AND pending_commit='' AND NOT EXISTS(SELECT 1 FROM processed_events WHERE event_key=:event) AND NOT EXISTS(SELECT 1 FROM outgoing WHERE event_key=:event AND fast_reply=1)",
        {':data':serialized,':format':JSON.parse(serialized).__hadaba_catalogs?1:0,':key':commitKey,':intent':intent,':version':row.version,':event':eventKey});
      if(result.rowsAffected===1){
        await this.recover(undefined,undefined,false);
        // These jobs are already durable. Dispatchers still claim atomically;
        // a concurrent worker cannot turn this receipt into a duplicate send.
        const dispatch=plan.actions.map((a,i)=>({id:eventKey+':'+i,event_key:eventKey,sequence:i,method:a.method,payload:JSON.stringify(a.payload),status:'pending',attempts:0,next_attempt:0,lease_until:0,created_at:now,lane:actionLane(a.method,a.payload,eventKey),fast_reply:0,button_id:0,render_dates:a.render_dates?1:0}));
        return {duplicate:false,actions:plan.actions.length,dispatch};
      }
    }
    throw Error('Concurrent update contention; retry');
  }
  async pending(){await this.recover(undefined,undefined,false);return this.db.all("SELECT * FROM outgoing WHERE status='pending' ORDER BY created_at,event_key,sequence LIMIT 25");}
  async recordMessages(chatId,result,now=Date.now()){
    const id=Number(chatId);if(!Number.isSafeInteger(id)||id>=0)return;
    const messages=Array.isArray(result)?result:[result];
    for(const message of messages){const messageId=Number(message?.message_id);if(!Number.isSafeInteger(messageId)||messageId<=0)continue;
      await this.db.run('INSERT OR IGNORE INTO chat_messages(chat_id,message_id,sent_at) VALUES(:chat,:message,:sent)',{':chat':id,':message':messageId,':sent':now});
    }
  }
  async trackedMessages(chatId){return this.db.all('SELECT message_id FROM chat_messages WHERE chat_id=:chat ORDER BY sent_at DESC,message_id DESC',{':chat':Number(chatId)});}
  async clearTrackedMessages(chatId){await this.db.run('DELETE FROM chat_messages WHERE chat_id=:chat',{':chat':Number(chatId)});}
  async coalesceEdits(){
    // Only complete text/rich replacements of the same message supersede one
    // another. Never cancel an active API call, a send, media or partial edit.
    await this.db.run(`UPDATE outgoing AS old SET status='delivered'
      WHERE old.status='pending' AND old.method='editMessageText' AND old.lane LIKE 'edit:%' AND old.lease_key IS NULL
      AND EXISTS(SELECT 1 FROM outgoing newer WHERE newer.lane=old.lane AND newer.method=old.method AND newer.status IN('pending','delivered')
        AND (COALESCE(json_extract(newer.payload,'$.__hadaba_edit.version'),0)>COALESCE(json_extract(old.payload,'$.__hadaba_edit.version'),0)
          OR json_extract(newer.payload,'$.__hadaba_edit.version')=json_extract(old.payload,'$.__hadaba_edit.version')
          AND json_extract(newer.payload,'$.__hadaba_edit.sequence')>json_extract(old.payload,'$.__hadaba_edit.sequence')))`);
  }
  async nextEdit(lane,now=Date.now()){
    return this.db.get(`SELECT * FROM outgoing WHERE lane=:lane AND status='pending' AND method='editMessageText'
      AND next_attempt<=:now AND lease_until<:now
      ORDER BY COALESCE(json_extract(payload,'$.__hadaba_edit.version'),0) DESC,COALESCE(json_extract(payload,'$.__hadaba_edit.sequence'),0) DESC,created_at,event_key,sequence LIMIT 1`,{':lane':lane,':now':now});
  }
  async claim(id,now=Date.now()){
    const key=crypto.randomUUID();
    const r=await this.db.run("UPDATE outgoing SET lease_key=:key,lease_until=:until WHERE id=:id AND status='pending' AND lease_until<:now AND next_attempt<=:now",{':key':key,':until':now+25000,':id':id,':now':now});
    return r.rowsAffected===1?key:null;
  }
  async finish(id,key,status='delivered',now=Date.now()){await this.db.run('UPDATE outgoing SET status=:status,sent_at=:now,lease_key=NULL,lease_until=0 WHERE id=:id AND lease_key=:key',{':status':status,':now':now,':id':id,':key':key});}
  async retry(id,key,delay,now=Date.now()){await this.db.run('UPDATE outgoing SET attempts=attempts+1,next_attempt=:next,lease_key=NULL,lease_until=0 WHERE id=:id AND lease_key=:key',{':next':now+delay,':id':id,':key':key});}
  async replacePayload(id,key,payload){await this.db.run('UPDATE outgoing SET payload=:payload,lane=:lane WHERE id=:id AND lease_key=:key',{':payload':JSON.stringify(payload),':lane':actionLane('',payload,''),':id':id,':key':key});}
  async eventPending(eventKey){return Boolean(await this.db.get("SELECT 1 AS pending FROM outgoing WHERE event_key=:event AND status='pending' LIMIT 1",{':event':eventKey}));}
  async readPublic(scope){
    if(typeof scope==='string'){
      const row=this.firstPublic?.scope===scope?this.firstPublic.row:await this.catalogs.publicRow(scope);this.firstPublic=null;
      this.pendingWakeAt=row.pending_wake;if(row.pending_commit){await this.recover(undefined,undefined,false);return this.readPublic(scope);}
      return {version:row.version,state:row.state,row:{version:row.version,data:row.data,commit_key:row.commit_key,pending_commit:''}};
    }
    const row=await this.ensure();if(row.pending_commit)return this.read();return {version:row.version,state:await this.catalogs.hydrate(row.data),row};
  }
  async fastCounts(ids){const rows=await this.db.all('SELECT button_id,total FROM reply_totals'+(Array.isArray(ids)?' WHERE button_id IN(SELECT value FROM json_each(:ids))':''),Array.isArray(ids)?{':ids':JSON.stringify(ids)}:{});return Object.fromEntries(rows.map(r=>[r.button_id,r.total]));}
  async lastPage(lane,userId,since=0){return this.db.get("SELECT menu_page FROM outgoing WHERE lane=:lane AND user_id=:uid AND fast_reply=1 AND menu_page>=0 AND created_at>=:since ORDER BY created_at DESC,id DESC LIMIT 1",{':lane':lane,':uid':userId,':since':since});}
  async enqueueFast(eventKey,version,job,now=Date.now(),parallel=false){
    const id=eventKey+':0',lane=actionLane(job.method,job.payload,eventKey),params={':id':id,':event':eventKey,':method':job.method,':payload':JSON.stringify(job.payload),':now':now,':lane':lane,':uid':job.userId,':button':job.buttonId??0,':page':job.page??-1,':render':job.buttonId?1:0,':expires':now+120000,':version':version,':since':now-(job.buttonId?3000:1000)};
    if(parallel&&job.buttonId){
      // RETURNING gives the durable job AND its dispatch lease in one trip.
      // SQLite serializes the checks, insert, counter and budget triggers.
      const fastParams={...params,':since':now-750,':user_window':now-1000,':group':Number(job.payload.chat_id)<0?1:0,':window':now-60000,':chat_limit':now+(Number(job.payload.chat_id)<0?15000:3300),':global_limit':now+1000-50*(job.method==='sendMediaGroup'?job.payload.media.length:1),':cost':job.method==='sendMediaGroup'?job.payload.media.length:1,':key':crypto.randomUUID(),':until':now+25000};
      const allowed=`COALESCE((SELECT blocked_until FROM send_lanes WHERE id=:lane),0)<=:now
        AND NOT EXISTS(SELECT 1 FROM outgoing WHERE lane=:lane AND status='pending' AND fast_reply=1 AND button_id>0 AND lease_until<:now AND (expires_at=0 OR expires_at>=:now))
        AND COALESCE((SELECT tat FROM send_lanes WHERE id=:lane),:now)<=:chat_limit
        AND COALESCE((SELECT blocked_until FROM send_lanes WHERE id='$global'),0)<=:now
        AND COALESCE((SELECT tat FROM send_lanes WHERE id='$global'),:now)<=:global_limit
        AND (:group=0 OR (SELECT COALESCE(SUM(${costSql()}),0) FROM outgoing WHERE lane=:lane AND
          (status='delivered' AND sent_at>:window OR status='pending' AND lease_until>:now))<=20-:cost)`;
      const returned=await this.db.run(`INSERT OR IGNORE INTO outgoing(id,event_key,sequence,method,payload,status,attempts,next_attempt,lease_key,lease_until,created_at,lane,user_id,button_id,fast_reply,menu_page,expires_at,priority,render_dates)
        SELECT :id,:event,0,:method,:payload,'pending',0,0,CASE WHEN ${allowed} THEN :key ELSE NULL END,CASE WHEN ${allowed} THEN :until ELSE 0 END,:now,:lane,:uid,:button,1,:page,:expires,3,:render
        WHERE EXISTS(SELECT 1 FROM bot_state WHERE id=1 AND version=:version AND pending_commit='')
         AND NOT EXISTS(SELECT 1 FROM processed_events WHERE event_key=:event)
         AND NOT EXISTS(SELECT 1 FROM outgoing WHERE event_key=:event)
         AND NOT EXISTS(SELECT 1 FROM outgoing WHERE lane=:lane AND user_id=:uid AND fast_reply=1 AND button_id=:button AND created_at>:since)
         AND (SELECT COUNT(*) FROM outgoing WHERE lane=:lane AND user_id=:uid AND fast_reply=1 AND created_at>:user_window)<4
         AND (SELECT COUNT(*) FROM outgoing WHERE status='pending' AND lane=:lane AND (expires_at=0 OR expires_at>=:now))<24
         AND (SELECT COUNT(*) FROM outgoing WHERE status='pending' AND fast_reply=1 AND (expires_at=0 OR expires_at>=:now))<${MAX_PENDING_FAST}
        RETURNING *,(SELECT MIN(MAX(p.lease_until+1,p.next_attempt)) FROM outgoing p WHERE p.status='pending' AND p.id<>:id) AS pending_wake_at`,fastParams),action=returned.rows?.[0];
      if(action)return {accepted:true,action};
    }else{
    const inserted=await this.db.run(`INSERT OR IGNORE INTO outgoing(id,event_key,sequence,method,payload,status,attempts,next_attempt,lease_until,created_at,lane,user_id,button_id,fast_reply,menu_page,expires_at,priority,render_dates)
      SELECT :id,:event,0,:method,:payload,'pending',0,0,0,:now,:lane,:uid,:button,1,:page,:expires,3,:render
      WHERE EXISTS(SELECT 1 FROM bot_state WHERE id=1 AND version=:version AND pending_commit='')
       AND NOT EXISTS(SELECT 1 FROM processed_events WHERE event_key=:event)
       AND NOT EXISTS(SELECT 1 FROM outgoing WHERE event_key=:event)
       AND NOT EXISTS(SELECT 1 FROM outgoing WHERE lane=:lane AND user_id=:uid AND fast_reply=1 AND created_at>:since)
       AND (SELECT COUNT(*) FROM outgoing WHERE status='pending' AND lane=:lane)<24
       AND (SELECT COUNT(*) FROM outgoing WHERE status='pending' AND fast_reply=1)<${MAX_PENDING_FAST}`,params);
    if(inserted.rowsAffected===1)return {accepted:true,action:{id,event_key:eventKey,sequence:0,method:job.method,payload:params[':payload'],lane,user_id:job.userId,button_id:job.buttonId??0,fast_reply:1,render_dates:job.buttonId?1:0,attempts:0,created_at:now}};
    }
    const old=await this.db.get('SELECT status FROM outgoing WHERE id=:id',{':id':id});if(old)return {duplicate:true,pending:old.status==='pending'};
    const row=await this.db.get('SELECT version FROM bot_state WHERE id=1');return {limited:row?.version===version,changed:row?.version!==version};
  }
  async claimFast(action,now=Date.now()){
    const key=crypto.randomUUID(),lane=action.lane;
    const r=await this.db.run(`UPDATE outgoing SET lease_key=:key,lease_until=:until
      WHERE id=:id AND status='pending' AND lease_until<:now AND next_attempt<=:now AND (expires_at=0 OR expires_at>=:now)
       AND COALESCE((SELECT blocked_until FROM send_lanes WHERE id=:lane),0)<=:now
       AND COALESCE((SELECT tat FROM send_lanes WHERE id=:lane),:now)<=:chat_limit
       AND COALESCE((SELECT blocked_until FROM send_lanes WHERE id='$global'),0)<=:now
       AND COALESCE((SELECT tat FROM send_lanes WHERE id='$global'),:now)<=:global_limit
       AND NOT EXISTS(SELECT 1 FROM outgoing p WHERE p.lane=:lane AND p.status='pending' AND p.fast_reply=1 AND p.button_id>0 AND p.lease_until<:now AND (p.expires_at=0 OR p.expires_at>=:now)
         AND (p.created_at<:created OR p.created_at=:created AND (p.event_key<:event OR p.event_key=:event AND p.sequence<:sequence)))
       AND (:group=0 OR (SELECT COALESCE(SUM(${costSql()}),0) FROM outgoing WHERE lane=:lane AND
         (status='delivered' AND sent_at>:window OR status='pending' AND lease_until>:now))<=20-:cost)`,
      {':id':action.id,':key':key,':until':now+25000,':now':now,':lane':lane,':chat_limit':now+(Number(JSON.parse(action.payload).chat_id)<0?15000:3300),':global_limit':now+1000-50*messageCost(action),':cost':messageCost(action),':group':Number(JSON.parse(action.payload).chat_id)<0?1:0,':window':now-60000,':created':action.created_at,':event':action.event_key,':sequence':action.sequence});
    return r.rowsAffected===1?key:null;
  }
  async ingress(key,interval,burst,now=Date.now()){
    const result=await this.db.run(`INSERT INTO send_lanes(id,tat,updated_at) VALUES(:id,:next,:now)
      ON CONFLICT(id) DO UPDATE SET tat=MAX(send_lanes.tat,:now)+:interval,updated_at=:now
      WHERE send_lanes.tat<=:tolerance`,{':id':'in:'+key,':next':now+interval,':now':now,':interval':interval,':tolerance':now+(burst-1)*interval});
    return result.rowsAffected===1;
  }
  async pendingReady(now=Date.now(),limit=4){
    await this.recover(undefined,undefined,false);
    await this.db.run("UPDATE outgoing SET status='expired',lease_key=NULL,lease_until=0 WHERE status='pending' AND expires_at>0 AND expires_at<:now AND lease_until<:now",{':now':now});
    return this.db.all(`SELECT * FROM (SELECT o.*,ROW_NUMBER() OVER(PARTITION BY o.priority,o.lane ORDER BY o.created_at,o.event_key,o.sequence) AS fair_round FROM outgoing o LEFT JOIN send_lanes c ON c.id=o.lane LEFT JOIN send_lanes g ON g.id='$global' LEFT JOIN send_lanes parent ON o.lane LIKE 'edit:%' AND parent.id='chat:'||json_extract(o.payload,'$.chat_id')
      WHERE o.status='pending' AND o.next_attempt<=:now AND o.lease_until<:now
      AND (o.method='answerCallbackQuery' OR (
        COALESCE(c.blocked_until,0)<=:now AND COALESCE(parent.blocked_until,0)<=:now AND COALESCE(g.blocked_until,0)<=:now AND COALESCE(g.tat,:now)<=:now+1000-50*(${costSql('o.')})
        AND (o.lane LIKE 'edit:%' OR COALESCE(c.tat,:now)<=:now+CASE WHEN o.lane LIKE 'chat:-%' THEN 15000 WHEN o.fast_reply=1 AND o.button_id>0 THEN 3300 ELSE 1100 END)
        AND (o.fast_reply=1 AND o.button_id>0 OR COALESCE(c.lease_until,0)<:now)
        AND (o.lane NOT LIKE 'chat:-%' OR (SELECT COALESCE(SUM(${costSql('q.')}),0) FROM outgoing q WHERE q.lane=o.lane AND (q.status='delivered' AND q.sent_at>:window OR q.status='pending' AND q.lease_until>:now))<=20-(${costSql('o.')}))))
      AND (o.fast_reply=1 AND o.button_id>0 OR NOT EXISTS(SELECT 1 FROM outgoing p WHERE p.status='pending' AND p.lane=o.lane AND o.lane<>'' AND (p.created_at<o.created_at OR p.created_at=o.created_at AND (p.event_key<o.event_key OR p.event_key=o.event_key AND p.sequence<o.sequence))))
      ) ORDER BY priority,fair_round,created_at,event_key,sequence LIMIT :limit`,{':now':now,':window':now-60000,':limit':limit});
  }
  async reserveLane(lane,group,now=Date.now(),action){
    const key=crypto.randomUUID(),editing=lane.startsWith('edit:'),interval=editing?0:1100;
    const guard=action?` AND COALESCE((SELECT tat FROM send_lanes WHERE id='$global'),:now)<=:global_limit
      AND COALESCE((SELECT blocked_until FROM send_lanes WHERE id='$global'),0)<=:now
      ${editing?"AND COALESCE((SELECT blocked_until FROM send_lanes WHERE id=:parent),0)<=:now":''}
      AND EXISTS(SELECT 1 FROM outgoing WHERE id=:job AND status='pending' AND lease_until<:now AND next_attempt<=:now)
      AND NOT EXISTS(SELECT 1 FROM outgoing p WHERE p.status='pending' AND p.lane=:id AND (p.created_at<:created OR p.created_at=:created AND (p.event_key<:event OR p.event_key=:event AND p.sequence<:sequence)))`:'';
    const params={':id':lane,':key':key,':until':now+25000,':now':now,':next':now+interval,':interval':interval,':tolerance':now+(group&&!editing?15000:interval),':group':group&&!editing?1:0,':window':now-60000,':cost':messageCost(action),...(action?{':global_limit':now+1000-50*messageCost(action),':job':action.id,':created':action.created_at,':event':action.event_key,':sequence':action.sequence,...(editing?{':parent':'chat:'+JSON.parse(action.payload).chat_id}:{})}:{})};
    const r=await this.db.run(`INSERT INTO send_lanes(id,job_id,tat,lease_key,lease_until,updated_at)
      SELECT :id,${action?':job':"''"},:next,:key,:until,:now WHERE (:group=0 OR (SELECT COALESCE(SUM(${costSql()}),0) FROM outgoing WHERE lane=:id AND (status='delivered' AND sent_at>:window OR status='pending' AND lease_until>:now))<=20-:cost) ${guard}
      ON CONFLICT(id) DO UPDATE SET job_id=excluded.job_id,lease_key=:key,lease_until=:until,tat=MAX(send_lanes.tat,:now)+:interval,updated_at=:now
      WHERE send_lanes.lease_until<:now AND send_lanes.blocked_until<=:now AND ${editing?'1=1':'send_lanes.tat<=:tolerance'}`,editing?Object.fromEntries(Object.entries(params).filter(([k])=>k!==':tolerance')):params);
    return r.rowsAffected===1?key:null;
  }
  async reserveGlobal(now=Date.now()){
    const r=await this.db.run(`INSERT INTO send_lanes(id,tat,updated_at) VALUES('$global',:next,:now)
      ON CONFLICT(id) DO UPDATE SET tat=MAX(send_lanes.tat,:now)+50,updated_at=:now
      WHERE send_lanes.tat<=:limit AND send_lanes.blocked_until<=:now`,{':next':now+50,':now':now,':limit':now+950});return r.rowsAffected===1;
  }
  async releaseLane(lane,key,blockedUntil=0){await this.db.run('UPDATE send_lanes SET lease_key=NULL,lease_until=0,blocked_until=MAX(blocked_until,:blocked) WHERE id=:id AND lease_key=:key',{':id':lane,':key':key,':blocked':blockedUntil});}
  async blockChat(chat,until,now=Date.now()){await this.db.run("INSERT INTO send_lanes(id,blocked_until,updated_at) VALUES(:id,:until,:now) ON CONFLICT(id) DO UPDATE SET blocked_until=MAX(send_lanes.blocked_until,:until),updated_at=:now",{':id':'chat:'+chat,':until':until,':now':now});}
  async callbackWait(eventKey,now=Date.now()){
    // A short overlapping edit can release just after pendingReady's snapshot.
    // Only wait for local edit ownership, never for a server/global cooldown.
    return Boolean(await this.db.get(`SELECT 1 AS waiting FROM outgoing o
      LEFT JOIN send_lanes c ON c.id=o.lane LEFT JOIN send_lanes g ON g.id='$global'
      LEFT JOIN send_lanes p ON p.id='chat:'||json_extract(o.payload,'$.chat_id')
      WHERE o.event_key=:event AND o.status='pending' AND o.lane LIKE 'edit:%'
      AND o.next_attempt<=:now AND COALESCE(c.blocked_until,0)<=:now
      AND COALESCE(p.blocked_until,0)<=:now AND COALESCE(g.blocked_until,0)<=:now
      AND COALESCE(g.tat,:now)<=:now+950 LIMIT 1`,{':event':eventKey,':now':now}));
  }
  async defer(id,key,delay,now=Date.now()){await this.db.run('UPDATE outgoing SET next_attempt=:next,lease_key=NULL,lease_until=0 WHERE id=:id AND lease_key=:key',{':next':now+delay,':id':id,':key':key});}
  async cleanup(){
    await this.recover(undefined,undefined,false);const now=this.clock(),params={':cutoff':now-7*86400000};
    const retention={':recent':now-6*3600000,':pages':now-86400000};
    // Telegram cannot delete messages older than 48 hours; discard their IDs in bounded batches.
    await this.db.run('DELETE FROM chat_messages WHERE rowid IN(SELECT rowid FROM chat_messages WHERE sent_at<:cutoff LIMIT 512)',{':cutoff':now-48*3600000});
    // Fast jobs formerly used their outgoing row as the dedup receipt. Preserve
    // that identity for seven days before shortening outgoing retention.
    await this.db.run("INSERT OR IGNORE INTO processed_events(event_key,created_at) SELECT event_key,created_at FROM outgoing WHERE status<>'pending' AND created_at<CASE WHEN menu_page>=0 THEN :pages ELSE :recent END LIMIT 512",retention);
    await this.db.run("DELETE FROM outgoing WHERE id IN(SELECT id FROM outgoing WHERE status<>'pending' AND created_at<CASE WHEN menu_page>=0 THEN :pages ELSE :recent END AND EXISTS(SELECT 1 FROM processed_events e WHERE e.event_key=outgoing.event_key) LIMIT 512)",retention);
    await this.db.run("DELETE FROM processed_events WHERE event_key IN(SELECT event_key FROM processed_events WHERE created_at<:cutoff AND event_key NOT IN(SELECT event_key FROM outgoing WHERE status='pending') LIMIT 512)",params);
    await this.db.run("DELETE FROM send_lanes WHERE id IN(SELECT id FROM send_lanes WHERE updated_at<:cutoff AND lease_until<:cutoff AND id NOT IN(SELECT lane FROM outgoing WHERE status='pending') LIMIT 512)",params);
    await this.catalogs.cleanup(params[':cutoff']);
  }
}

// force-deploy-1793395925729
