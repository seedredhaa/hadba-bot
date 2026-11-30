import {Engine} from './hadaba-core.js';
import {TelegramError} from './hadaba-api.js';
import {publicIntent} from './fast-replies.js';
import {renderAppointments} from './appointments.js';
import {actionLane} from './repository.js';
import {authorizeManagement,managementInput,managementBinding} from './management-groups.js';
import {linkedKeyboardReply,popularKeyboardSupported} from './reply-refresh.js';
import {publicScope} from './catalog-storage.js';
import {currentMenu,menuMatch,popularCheckDue} from './hadaba-menu.js';
export const transientDelay=(attempt,random=Math.random)=>Math.min(60000,1000*2**Math.min(attempt,6))+Math.floor(random()*501);

// Resolve against the reducer's current state, also on a CAS retry. Ordinary
// student replies never read totals; a sort/automatic refresh uses one SQL read.
export function popularityCountScope(state,update,now=Date.now()){
  const q=update.callback_query,m=update.message,actor=q?.from??m?.from,chat=q?.message?.chat??m?.chat;
  if(!actor?.id||!chat)return null;
  const privateChat=chat.type==='private'&&chat.id===actor.id,binding=privateChat?null:managementBinding(state,chat.id);
  const scope=privateChat?state.selections[actor.id]?.scope:binding?.scope??(state.groups[String(chat.id)]?String(chat.id):undefined);
  if(!scope||!state.collections[scope])return null;
  const raw=String(q?.data??'').replace(/^c:[^:]+:/,''),p=raw.split(':'),a=p[0];
  if(privateChat&&['stats','sortpopular','orderauto'].includes(a)||binding&&p[0]==='mg'&&p[1]==='ed'&&(p[5]==='shape'&&p[6]==='popular'||p[5]==='auto_popular'&&p[6]==='1'))return scope;
  if(m&&!privateChat&&!binding&&popularCheckDue(state.collections[scope],now)){
    const all=state.buttons.filter(b=>b.scope===scope&&b.enabled).sort((a,b)=>a.position-b.position||a.id-b.id);
    let button=menuMatch(String(m.text??'').trim(),all,currentMenu(state.collections[scope]));
    if(!button){const key=String(m.text??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase(),aliases=state.collections[scope].renameAliases;if(aliases&&Object.hasOwn(aliases,key))button=all.find(b=>b.id===aliases[key]);}
    if(button&&popularKeyboardSupported(button))return scope;
  }
  const publishing=privateChat&&['lsave','orderapply','linksave','bssave'].includes(a)&&p[2]==='pub';
  const draftAuto=publishing&&a==='orderapply'&&state.sessions[actor.id]?.data.autoSortPopular===true;
  if(state.collections[scope].autoSortPopular!==true&&!draftAuto)return null;
  const command=String(m?.text??'').trim().split(/\s/)[0].split('@')[0].toLowerCase();
  return command==='/refresh'||privateChat&&(a==='refresh'||publishing)||binding&&p[0]==='mg'&&(p[1]==='refresh'||p[1]==='ed'&&p[5]==='finish')?scope:null;
}

export class Service {
  constructor(repository,telegram,config={},options={}) {this.repo=repository;this.api=telegram;this.config=config;this.clock=options.clock??Date.now;this.random=options.random??Math.random;}
  async trackSent(method,chatId,result){if(typeof method==='string'&&method.startsWith('send'))await this.repo.recordMessages(chatId,result,this.clock());}
  async disconnectGroup(chatId){
    const ignored=e=>e instanceof TelegramError&&[400,403,404].includes(e.code);
    // Remove the shared ReplyKeyboard before leaving; deleting its carrier afterwards
    // keeps the chat visually clean while Telegram clients receive the removal update.
    try{
      const carrier=await this.api.call('sendMessage',{chat_id:chatId,text:'تم إيقاف هضبة.',disable_notification:true,reply_markup:{remove_keyboard:true}});
      await this.repo.recordMessages(chatId,carrier,this.clock());
    }catch(e){if(!ignored(e))throw e;}
    const messages=await this.repo.trackedMessages(chatId);
    for(const row of messages){try{await this.api.call('deleteMessage',{chat_id:chatId,message_id:row.message_id});}catch(e){if(!ignored(e))throw e;}}
    await this.repo.clearTrackedMessages(chatId);
    try{await this.api.call('leaveChat',{chat_id:chatId});}catch(e){if(!ignored(e))throw e;}
  }
  async ingest(update){
    if(!Number.isSafeInteger(update?.update_id)||update.update_id<0)throw Error('Invalid update');
    const key=String(update.update_id);let mediaUpload=false,managementState,managementRow;
    if(this.config.fastEnabled===true&&update.message){
      for(let attempt=0;attempt<3;attempt++){
        const {state,version,row}=await this.repo.readPublic(publicScope(update));let intent=publicIntent(state,update,this.config,this.clock());
        const m=update.message,session=state.sessions[m.from?.id];
        mediaUpload=Boolean(m.media_group_id&&m.chat?.type==='private'&&['new_body','edit_body','new_media','edit_media'].includes(session?.step)&&(m.from.id===state.owner||Object.hasOwn(state.admins,String(m.from.id))&&state.adminScopes[m.from.id]?.includes(session.data.scope)));
        if(m.media_group_id&&managementInput(state,update,this.config,this.clock()))mediaUpload=true;
        if(!intent.handled){managementState=state;managementRow=row;break;}
        if(!intent.job){if(await this.repo.eventPending(key))return this.flush(key);return this.resumePending(key,{complete:true,ignored:true});}
        if(intent.needsPage){const page=await this.repo.lastPage('chat:'+update.message.chat.id,update.message.from.id,state.collections[String(update.message.chat.id)]?.keyboardRefreshAt??0);intent=publicIntent(state,update,this.config,this.clock(),page?.menu_page??state.pages[`${update.message.chat.id}:${update.message.from.id}`]?.page??0);}
        const inserted=await this.repo.enqueueFast(key,version,intent.job,this.clock(),this.config.parallelEnabled===true);
        if(inserted.changed)continue;
        if(inserted.accepted&&await this.send(inserted.action))return this.resumePending(key,{complete:true,fast:true},inserted.action.pending_wake_at);
        if(inserted.limited||inserted.duplicate&&!inserted.pending)return this.resumePending(key,{complete:true,limited:!!inserted.limited,duplicate:!!inserted.duplicate});
        return this.flush(key);
      }
    }
    const actor=update.callback_query?.from??update.message?.from,chat=update.callback_query?.message?.chat??update.message?.chat;
    if(this.config.fastEnabled===true&&actor?.id&&chat?.id){
      // Existing work must still drain when a webhook retry arrives during cooldown.
      if(await this.repo.eventPending(key)){const pending=await this.flush(key);return update.callback_query&&!pending.complete?this.settleCallback(key,pending):pending;}
      // A genuine callback must not disappear behind the text-input limiter.
      // Actor/view/revision validation and durable event dedup still apply.
      if(!update.callback_query&&!mediaUpload&&!await this.repo.ingress(chat.id+':'+actor.id,150,10,this.clock())){
        return {complete:true,limited:true};
      }
    }
    let managementProof;
    if(managementState||/^(?:mg:|(?:c:[^:]+:)?mgconfirm:)/.test(String(update.callback_query?.data??''))||this.config.fastEnabled!==true&&update.message){
      if(!managementState){const read=await this.repo.readPublic();managementState=read.state;managementRow=read.row;}
      const state=managementState;
      managementProof=await authorizeManagement(state,update,this.api,this.config,this.clock());
    }
    const committed=await this.repo.process(key,async state=>{
      const scope=popularityCountScope(state,update,this.clock());
      const fastCounts=scope!==null?await this.repo.fastCounts(state.buttons.filter(b=>b.scope===scope).map(b=>b.id)):{};
      return new Engine(state,{...this.config,fastCounts,managementProof},this.clock()).run(update);
    },managementRow);
    let result;
    if((update.callback_query||update.message)&&committed.dispatch?.length){
      const jobs=committed.dispatch,urgent=jobs.filter(a=>a.method==='answerCallbackQuery');let complete=true;
      const outcomes=await Promise.all([Promise.all(urgent.map(action=>this.send(action))),(async()=>{for(const action of jobs.filter(a=>a.method!=='answerCallbackQuery'))if(!await this.send(action))return false;return true;})()]);
      complete=outcomes[0].every(Boolean)&&outcomes[1];
      result=complete?await this.resumePending(key,{complete:true,callback:true}):await this.flush(key);
    }else result=await this.flush(key);
    if(update.callback_query&&!result.complete)result=await this.settleCallback(key,result);
    if(result.complete&&update.update_id%100===0)await this.repo.cleanup();return result;
  }
  async settleCallback(key,result){
    const started=this.clock();
    // SDK has no timer. Bounded asynchronous SQL turns give an in-flight edit
    // time to release its lease without waiting for another tap/webhook retry.
    for(let turn=0;turn<12&&!result.complete&&this.clock()-started<800;turn++){
      if(!await this.repo.callbackWait(key,this.clock()))break;
      result=await this.flush(key,1);
    }
    // A concurrent worker can finish between flush() and callbackWait(). Do
    // not report an old incomplete result after its durable work has drained.
    return result.complete?result:{...result,complete:!await this.repo.eventPending(key)};
  }
  async send(action){
    const delivered=await this.deliver(action);
    if(delivered&&action.method==='editMessageText'&&action.lane?.startsWith('edit:')&&typeof this.repo.nextEdit==='function'){
      // The worker releasing a panel owns its short handoff too. A second tap
      // that arrived during the API call no longer depends on webhook backoff.
      const started=this.clock();
      for(let turn=0;turn<8&&this.clock()-started<800;turn++){
        const next=await this.repo.nextEdit(action.lane,this.clock());if(!next||!await this.deliver(next))break;
      }
    }
    return delivered;
  }
  async deliver(action){
    const now=this.clock(),{__hadaba_edit,...data}=JSON.parse(action.payload),lane=action.lane||actionLane(action.method,data,action.event_key),callback=action.method==='answerCallbackQuery';
    let laneLease=null,lease=null,blockedUntil=0,releaseNeeded=false,parallel=false;
    try{
      if(this.config.parallelEnabled===true&&action.fast_reply===1&&action.button_id>0){
        parallel=true;lease=action.lease_key&&action.lease_until>now?action.lease_key:await this.repo.claimFast(action,now);if(!lease)return false;releaseNeeded=true;
      }
      else if(!callback){laneLease=await this.repo.reserveLane(lane,Number(data.chat_id)<0,now,action);if(!laneLease)return false;lease=laneLease;releaseNeeded=true;}
      else {lease=await this.repo.claim(action.id,now);if(!lease)return false;}
      try{
        if(action.method==='__import'){
          const raw=await this.api.download(data.file_id);
          await this.repo.process('import:'+data.jobKey,s=>new Engine(s,this.config,this.clock()).prepareRestore(data.user_id,data.jobKey,raw));
        }else if(action.method==='__disconnect'){
          await this.disconnectGroup(Number(data.chat_id));
        }else if(data.__reply_keyboard){
          const rendered=action.render_dates?renderAppointments(data,this.clock()):data;
          const outbound=linkedKeyboardReply(action.method,{...rendered,__reply_keyboard:data.__reply_keyboard});
          const sent=await this.api.call(outbound.method,outbound.payload);await this.trackSent(outbound.method,data.chat_id,sent);
        }else {
          const sent=await this.api.call(action.method,action.render_dates?renderAppointments(data,this.clock()):data);
          await this.trackSent(action.method,data.chat_id,sent);
        }
        await this.repo.finish(action.id,lease,'delivered',this.clock());releaseNeeded=false;return true;
      }catch(e){
        if(e instanceof TelegramError&&e.code===429){
          const seconds=Number(e.parameters.retry_after),delay=(Number.isFinite(seconds)&&seconds>0?seconds:5)*1000+200+Math.floor(this.random()*300);
          blockedUntil=this.clock()+delay;await this.repo.retry(action.id,lease,delay,this.clock());if(lane.startsWith('edit:'))await this.repo.blockChat(data.chat_id,blockedUntil,this.clock());releaseNeeded=false;return false;
        }
        if(e instanceof TelegramError&&e.parameters.migrate_to_chat_id&&data.chat_id){
          const next=e.parameters.migrate_to_chat_id;
          await this.repo.process('migrate:'+action.id,s=>{const engine=new Engine(s,this.config,this.clock());engine.migrate(data.chat_id,next);return engine.plan();});
          data.chat_id=next;await this.repo.replacePayload(action.id,lease,data);await this.repo.retry(action.id,lease,1000,this.clock());return false;
        }
        if(e instanceof TelegramError&&[400,403,404].includes(e.code)){
          if(action.method==='__import')await this.repo.process('import:'+data.jobKey,s=>new Engine(s,this.config,this.clock()).prepareRestore(data.user_id,data.jobKey,null,'تعذر قراءة النسخة. أرسل ملف JSON صالحًا صادرًا من هضبة.'));
          await this.repo.finish(action.id,lease,e.code===400&&e.message.includes('message is not modified')?'delivered':'rejected',this.clock());releaseNeeded=false;return true;
        }
        if(action.attempts>=7){await this.repo.finish(action.id,lease,'failed',this.clock());releaseNeeded=false;return true;}
        const delay=transientDelay(action.attempts,this.random);blockedUntil=this.clock()+delay;
        await this.repo.retry(action.id,lease,delay,this.clock());releaseNeeded=false;return false;
      }
    }finally{if(parallel&&releaseNeeded)await this.repo.defer(action.id,lease,Math.max(0,blockedUntil-this.clock()),this.clock());else if(laneLease&&releaseNeeded)await this.repo.releaseLane(lane,laneLease,blockedUntil);}
  }
  async resumePending(eventKey,result,wakeAt){
    // Reuse the startup/INSERT hint; a normal reply adds no database round trip.
    // This wakes accepted work on incoming traffic without waiting for redelivery.
    if(wakeAt!=null&&Number(wakeAt)<=this.clock()||this.repo.hasPendingWork(this.clock()))await this.flush(eventKey,1);
    // Fast replies previously returned before housekeeping. Keep normal reads
    // unchanged and sweep bounded batches after a small sample of real updates.
    if(Number(eventKey)%128===0)await this.repo.cleanup();
    return result;
  }
  async flush(eventKey,maxRounds=4){
    for(let round=0;round<Math.min(maxRounds,4);round++){
      const pending=await this.repo.pendingReady(this.clock(),4);if(!pending.length)break;
      // Callback acknowledgements and their panel edits have independent leases.
      const outcomes=await Promise.allSettled(pending.map(a=>this.send(a)));
      const error=outcomes.find(r=>r.status==='rejected');if(error)throw error.reason;
      if(!outcomes.some(r=>r.value))break;
    }
    return {complete:!await this.repo.eventPending(eventKey),retryMs:1000};
  }
}

// force-deploy-1793395924418
