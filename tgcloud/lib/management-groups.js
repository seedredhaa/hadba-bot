import {MAX_BUTTONS,MAX_MANAGEMENT_GROUPS} from './capacity.js';
import {selectionToken,validScope} from './hadaba-groups.js';
import {structuredClone} from './portable.js';
import {takeCustomIcon} from './hadaba-emoji.js';
import {isForwardedMessage,mergeForwardedImports,forwardedNotice} from './forwarded-replies.js';
import {ManagementEditor,managementMenuIntent} from './management-editor.js';
import {replyTextBlocks} from './reply-refresh.js';
export const MANAGEMENT_ACTIONS=new Set(['mgsettings','mglink','mgconfirm','mgunlink']);
export const BOT_ID=8822574361;
const BACK=[['↩️ لوحة الإدارة','home']];
const keyOf=(chat,uid)=>chat+':'+uid;
const member=r=>['creator','administrator','member'].includes(r?.status)||r?.status==='restricted'&&r.is_member===true;
const botAdmin=r=>['creator','administrator'].includes(r?.status);
const commandOf=(m,config,state,now)=>{
 if(isForwardedMessage(m))return '';
 const text=String(m.text??'').normalize('NFKC').trim().replace(/\s+/g,' '),[first]=text.split(' '),[command,bot]=first.split('@');
 if(bot&&bot.toLowerCase()!==String(config.username).toLowerCase())return 'other';
 if(command.startsWith('/'))return command.toLowerCase();
 const alias=/^[أا]ضف زر$/.test(text)?'/add':text==='تعديل'?'/edit':'';
 if(!alias)return '';
 // Explicit shortcuts interrupt even an old ForceReply. Forwarded content
 // remains literal, and proof discovery shares this exact routing function.
 return alias;
};
export function managementBinding(state,chat){const b=state.managementGroups?.[chat];return b&&validScope(b.scope)&&b.scope!==String(chat)&&state.groups[b.scope]&&state.collections[b.scope]?b:null;}
// Remember paused reply groups too; pausing must not re-enable public commands.
export const isReplyOnlyGroup=(state,chat)=>['group','supergroup'].includes(chat?.type)&&(Object.hasOwn(state.groups??{},String(chat.id))||Object.hasOwn(state.collections??{},String(chat.id)))&&!managementBinding(state,chat.id);
export function managementInput(state,update,config,now=Date.now()){
 const m=update.message;if(!m||!['group','supergroup'].includes(m.chat?.type)||!m.from?.id||m.from.is_bot||m.sender_chat)return false;
 const b=managementBinding(state,m.chat.id);if(!b)return false;
 const command=commandOf(m,config,state,now);if(command==='other')return false;
 if(['/add','/admin','/management','/cancel','/menu','/help','/start','/refresh','/edit','/ايدت','/ايديت'].includes(command))return true;
 if(managementMenuIntent(state,m,b.scope))return true;
 const key=keyOf(m.chat.id,m.from.id),editor=state.managementEditors?.[key];
 if(editor&&editor.expires>=now&&editor.bindingNonce===b.nonce&&editor.scope===b.scope&&['body','body_files','body_review','rename'].includes(editor.phase)){
  if(command)return command==='/files'&&editor.phase==='body';
  if(editor.phase==='body_review')return Boolean(m.media_group_id);
  return m.reply_to_message?.from?.id===(config.botId??BOT_ID)||isForwardedMessage(m)||Boolean(m.media_group_id)||(editor.phase==='body_files'&&Boolean(m.photo||m.document||m.video||m.audio));
 }
 const d=state.managementDrafts?.[key];
 if(!d||d.expires<now||d.bindingNonce!==b.nonce||d.scope!==b.scope)return false;
 if(command)return command==='/files'&&['body','files'].includes(d.phase);
 // ForceReply directs ordinary input to this bot; album parts may arrive
 // separately without reply metadata. Only this actor's active draft receives them.
 return m.reply_to_message?.from?.id===(config.botId??BOT_ID)||isForwardedMessage(m)&&['body','files'].includes(d.phase)||Boolean(m.media_group_id)||(d.phase==='files'&&Boolean(m.photo||m.document||m.video||m.audio));
}
function candidate(m,d){
 if(m?.chat_shared){if(m.chat_shared.request_id!==d.requestId)return null;return Number.isSafeInteger(m.chat_shared.chat_id)&&m.chat_shared.chat_id<0?m.chat_shared.chat_id:null;}
 const raw=String(m?.text??'').trim();return /^-\d{1,16}$/.test(raw)&&Number.isSafeInteger(Number(raw))?Number(raw):null;
}
export function managementRequirement(state,update,config,now=Date.now()){
 const q=update.callback_query,m=update.message,actor=q?.from??m?.from,chat=q?.message?.chat??m?.chat;
 if(!actor?.id||actor.is_bot||!chat)return null;
 const session=state.sessions[actor.id],data=session?.data,current=state.selections[actor.id];
 const raw=String(q?.data??'').replace(/^c:[^:]+:/,'');
 if(chat.type==='private'&&chat.id===actor.id&&actor.id===state.owner&&current&&data&&session?.expires>=now&&data.scope===current.scope&&data.token===current.token){
  const chatId=m&&session.step==='management_link'?candidate(m,data):q&&session.step==='management_review'&&raw==='mgconfirm:'+data.nonce?data.chatId:null;
  if(chatId)return {kind:'link',chatId,uid:actor.id,scope:data.scope,sessionNonce:data.nonce,updateId:update.update_id};
 }
 if((q&&String(q.data??'').startsWith('mg:')&&['group','supergroup'].includes(chat.type))||managementInput(state,update,config,now)){
  const b=managementBinding(state,chat.id);if(b)return {kind:'member',chatId:chat.id,uid:actor.id,scope:b.scope,bindingNonce:b.nonce,updateId:update.update_id};
 }
 return null;
}
export async function authorizeManagement(state,update,api,config,now=Date.now()){
 const r=managementRequirement(state,update,config,now);if(!r)return null;
 const botId=config.botId??BOT_ID;
 if(r.kind==='member'){
  const key=keyOf(r.chatId,r.uid),candidates=[state.managementAuthCache?.[key],state.managementEditors?.[key],state.managementDrafts?.[key]];
  const cached=candidates.find(c=>c&&(c.expires===undefined||c.expires>=now)&&c.scope===r.scope&&c.bindingNonce===r.bindingNonce&&Number.isFinite(c.verifiedAt)&&c.verifiedAt<=now&&now-c.verifiedAt<300000);
  if(cached)return {...r,checkedAt:now,verifiedAt:cached.verifiedAt,allowed:true};
 }
 try{
  if(r.kind==='link'){
   const [chat,bot]=await Promise.all([api.call('getChat',{chat_id:r.chatId}),api.call('getChatMember',{chat_id:r.chatId,user_id:botId})]);
   return {...r,checkedAt:now,allowed:chat?.id===r.chatId&&['group','supergroup'].includes(chat.type)&&botAdmin(bot),title:String(chat?.title??'قروب الإدارة').slice(0,200)};
  }
  const [user,bot]=await Promise.all([api.call('getChatMember',{chat_id:r.chatId,user_id:r.uid}),api.call('getChatMember',{chat_id:r.chatId,user_id:botId})]);
  return {...r,checkedAt:now,verifiedAt:now,allowed:member(user)&&botAdmin(bot)};
 }catch(e){if(![400,403,404].includes(Number(e?.code)))throw e;return {...r,checkedAt:now,allowed:false};}
}
export class ManagementGroups {
 constructor(engine,helpers){this.e=engine;this.h=helpers;}
 editor(){return new ManagementEditor(this);}
 proof(kind,chat,uid,nonce){
  const p=this.e.config.managementProof;
  const valid=p?.kind===kind&&p.allowed===true&&p.chatId===Number(chat)&&p.uid===uid&&p.updateId===this.e.updateId&&p.scope===(kind==='link'?this.e.s.sessions[uid]?.data.scope:managementBinding(this.e.s,chat)?.scope)&&p[kind==='link'?'sessionNonce':'bindingNonce']===nonce&&p.checkedAt<=this.e.now&&this.e.now-p.checkedAt<=30000;
  if(!valid)return null;
  if(kind==='member'){
   const key=keyOf(chat,uid),entry={scope:p.scope,bindingNonce:nonce,verifiedAt:p.verifiedAt??p.checkedAt};
   this.e.s.managementAuthCache??={};this.e.s.managementAuthCache[key]=entry;
   for(const field of ['managementEditors','managementDrafts'])if(this.e.s[field]?.[key])this.e.s[field][key].verifiedAt=entry.verifiedAt;
  }
  return p;
 }
 settings(uid,edit){
  const e=this.e,scope=e.requireScope(uid);if(scope==='private'||!e.s.groups[scope])throw Error('اختر مجموعة مرتبطة أولًا، ثم افتح قروب الإدارة.');
  const all=Object.entries(e.s.managementGroups??{}).filter(([,b])=>b.scope===scope);
  e.panel(uid,`👥 قروب الإدارة • ${e.title(scope)}\n`+(all.length?all.map(([id,b])=>`• ${b.title} [${id}]`).join('\n'):'لم تربط قروب إدارة لهذه المجموعة بعد.')+'\n\nكل عضو في القروب المرتبط يستطيع إنشاء زر ورد لهذه المجموعة عبر /add داخل قروب الإدارة. اجعل هضبة مشرفًا فيه لاستقبال الإدخال والتحقق من العضوية.',[[['➕ ربط قروب إدارة','mglink']],...all.map(([id,b])=>[[`🔓 فك ربط ${b.title.slice(0,30)}`,`mgunlink:${id}:${b.nonce}`]]),BACK],edit);
 }
 clearDrafts(chat){for(const name of ['managementDrafts','managementEditors'])for(const [key,d]of Object.entries(this.e.s[name]??{}))if(d.chatId===Number(chat)){if(name==='managementEditors'&&this.e.s.collections[d.scope])this.editor().commitVisibility(d);delete this.e.s[name][key];}}
 dispatch(a,p,uid,edit){
  const e=this.e;if(uid!==e.s.owner)throw Error('ربط قروب الإدارة متاح لمالك هضبة فقط.');
  const scope=e.requireScope(uid);if(scope==='private'||!e.s.groups[scope])throw Error('اختر مجموعة مرتبطة أولًا.');
  if(a==='mgsettings'){e.clear(uid);this.settings(uid,edit);return;}
  if(a==='mglink'){
   const nonce=selectionToken(),requestId=Number.parseInt(nonce.slice(0,7),16),data={scope,token:e.context(uid).token,nonce,requestId};
   e.session(uid,'management_link',data);
   e.q('sendMessage',{chat_id:uid,text:`👥 قروب الإدارة للمجموعة: ${e.title(scope)}\nأضف هضبة إلى قروب الإدارة وارفعه مشرفًا، ثم اختر القروب من الزر أدناه.\nيمكنك بدلًا من ذلك إرسال رقم القروب السالب؛ تحصل عليه بإرسال /id داخل القروب.\n/cancel للإلغاء.`,reply_markup:{keyboard:[[{text:'👥 اختيار قروب الإدارة',request_chat:{request_id:requestId,chat_is_channel:false,bot_is_member:true,request_title:true}}]],resize_keyboard:true,one_time_keyboard: false,is_persistent:false}});return;
  }
  if(a==='mgunlink'){
   const b=e.s.managementGroups?.[p[1]];if(!b||b.scope!==scope||b.nonce!==p[2])throw Error('تغير هذا الربط. افتح قروب الإدارة من جديد.');
   delete e.s.managementGroups[p[1]];this.clearDrafts(p[1]);e.audit(uid,'management_unlink',{chat:p[1],scope});e.clear(uid);this.settings(uid,edit);return;
  }
  const session=e.s.sessions[uid],d=session?.data;
  if(session?.step!=='management_review'||session.expires<e.now||d.nonce!==p[1]||d.scope!==scope||d.token!==e.context(uid).token)throw Error('انتهى تأكيد الربط أو تغير اختيار المجموعة. ابدأ الربط من جديد.');
  if(!this.proof('link',d.chatId,uid,d.nonce))throw Error('تعذر تأكيد القروب. اجعل هضبة مشرفًا فيه ثم أعد الربط.');
  if(String(d.chatId)===scope)throw Error('اختر قروب إدارة منفصلًا عن المجموعة المستهدفة.');
  const old=e.s.managementGroups?.[d.chatId];if(old&&old.scope!==scope)throw Error('هذا القروب مرتبط بمجموعة أخرى. فك ربطه أولًا من مجموعته السابقة.');
  if(Object.entries(e.s.managementGroups??{}).some(([chat,b])=>b.scope===scope&&Number(chat)!==d.chatId))throw Error('لهذه المجموعة قروب إدارة مرتبط. فك ربطه أولًا قبل اختيار قروب آخر.');
  if(!old&&Object.keys(e.s.managementGroups??{}).length>=MAX_MANAGEMENT_GROUPS)throw Error('الحد 500 قروب إدارة مرتبطًا.');
  e.s.managementGroups??={};e.s.managementGroups[d.chatId]={scope,title:d.title,nonce:selectionToken(),linkedAt:e.now};this.clearDrafts(d.chatId);
  e.audit(uid,'management_link',{chat:d.chatId,scope});e.clear(uid);this.settings(uid,edit);
 }
 input(m,session){
  if(!session.step.startsWith('management_'))return false;
  const e=this.e,uid=m.from.id,d=session.data;
  if(uid!==e.s.owner)throw Error('ربط قروب الإدارة متاح للمالك فقط.');
  if(session.step==='management_review'){e.respond(m,'راجع المجموعة وقروب الإدارة ثم اضغط تأكيد الربط، أو /cancel للإلغاء.');return true;}
  const id=candidate(m,d);if(!id)throw Error('اختر القروب من الزر المخصص، أو أرسل رقمه السالب كما يظهر في /id.');
  if(String(id)===d.scope)throw Error('اختر قروب إدارة منفصلًا عن المجموعة المستهدفة.');
  const proof=this.proof('link',id,uid,d.nonce);if(!proof)throw Error('تعذر الوصول للقروب أو التحقق من صلاحيات هضبة. أضف البوت مشرفًا ثم أعد الإرسال.');
  const old=e.s.managementGroups?.[id];if(old&&old.scope!==d.scope)throw Error('قروب الإدارة هذا مرتبط بمجموعة أخرى. فك ربطه أولًا.');
  e.session(uid,'management_review',{...d,chatId:id,title:proof.title});
  e.respond(m,'تم التحقق من قروب الإدارة.',{remove_keyboard:true});
  e.panel(uid,`تأكيد ربط قروب الإدارة\n\nقروب الإدارة: ${proof.title}\nالمجموعة المستهدفة: ${e.title(d.scope)}\n\nكل عضو في قروب الإدارة يستطيع إنشاء زر ورد للمجموعة المستهدفة.`,[[['✅ تأكيد الربط',`mgconfirm:${d.nonce}`]],BACK]);return true;
 }
 force(m,text,rows=[]){
  const name=String(m.from.first_name??'العضو').replace(/[\p{Cc}\p{Cs}]/gu,' ').trim().slice(0,60)||'العضو';
  const entities=[{type:'text_mention',offset:0,length:name.length,user:{id:m.from.id,first_name:name}}],body=name+'\n'+text;
  // Rich button blocks coexist with selective ForceReply: one targeted input
  // prompt, with navigation, without a second competing answer prompt.
  this.e.q(rows.length?'sendRichMessage':'sendMessage',{chat_id:m.chat.id,...(rows.length?{rich_message:{blocks:[...replyTextBlocks(body,entities),...rows.map(row=>({type:'buttons',buttons:row.map(([text,callback_data])=>({text,callback_data}))}))]}}:{text:body,entities}),reply_parameters:{message_id:m.message_id,allow_sending_without_reply:true},...(m.message_thread_id?{message_thread_id:m.message_thread_id}:{}),reply_markup:{force_reply:true,selective:true,input_field_placeholder:'رد على رسالة هضبة هنا'}});
 }
 buttons(m,d,extra=[],edit,notice=''){
  const e=this.e,rows=[...extra,[[`➕ رد جديد لـ ${e.title(d.scope).slice(0,20)}`,`mg:new:${d.bindingNonce}`]],[['🔄 تحديث أزرار المجموعة',`mg:refresh:${d.bindingNonce}`]]];
  const p={chat_id:m.chat.id,text:`👥 قروب الإدارة لـ ${e.title(d.scope)}\nكل عضو يستطيع إضافة رد عبر /add وتحديث أزرار المجموعة عبر /refresh أو الأزرار أدناه.`+(notice?'\n\n'+notice:''),reply_markup:{inline_keyboard:rows.map(row=>row.map(([text,callback_data])=>({text,callback_data})))},...(m.message_thread_id?{message_thread_id:m.message_thread_id}:{})};
  if(edit)p.message_id=edit;e.q(edit?'editMessageText':'sendMessage',p);
 }
 refresh(m,b){const first=this.e.armKeyboardRefresh(b.scope,m.from.id);this.e.audit(m.from.id,'management_refresh',{chat:m.chat.id,scope:b.scope});return first;}
 start(m,b){
  const e=this.e,key=keyOf(m.chat.id,m.from.id);e.s.managementDrafts??={};
  this.editor().commitVisibility(e.s.managementEditors?.[key]);
  if(!e.s.managementDrafts[key]&&Object.keys(e.s.managementDrafts).length>=200)throw Error('يوجد عدد كبير من المسودات الجارية. أكمل مسودة سابقة أو انتظر انتهاءها.');
  if(e.s.managementEditors)delete e.s.managementEditors[key];
  e.s.managementDrafts[key]={chatId:m.chat.id,uid:m.from.id,scope:b.scope,bindingNonce:b.nonce,verifiedAt:e.s.managementAuthCache?.[key]?.verifiedAt,nonce:selectionToken(),phase:'label',expires:e.now+900000};
  this.force(m,`➕ إضافة زر للمجموعة: ${e.title(b.scope)}\nرد على هذه الرسالة باسم الزر.\n/cancel لإلغاء مسودتك.`);
 }
 filesPrompt(m,d){
  if(d.phase!=='files')d.nonce=selectionToken();d.phase='files';d.expires=this.e.now+900000;
  this.force(m,`📎 ${this.e.title(d.scope)} • ${d.label}\nأرسل حتى 10 ملفات بالتتابع، ثم راجع العدد واحفظ من رسالة المراجعة.\n/cancel لإلغاء مسودتك.`,[[['👁 مراجعة الملفات',`mg:review:${d.nonce}:${d.uid}`]],[['↩️ ارجع خطوة',`mg:back:${d.nonce}:${d.uid}`]]]);
 }
 hold(d){
  if(d.response||d.parts?.length){d.held={...(d.response?{response:d.response}:{}),...(d.parts?.length?{parts:d.parts,category:d.category}:{} )};d.retiredAlbums=[...new Set([...(d.retiredAlbums??[]),...(d.parts??[]).map(p=>p.groupId).filter(Boolean)])].slice(-20);}
  delete d.response;delete d.parts;delete d.category;
 }
 labelPrompt(m,d){
  d.phase='label';d.nonce=selectionToken();d.expires=this.e.now+900000;
  this.force(m,`➕ إضافة زر للمجموعة: ${this.e.title(d.scope)}\nاسم الزر الحالي: ${d.label}\nأرسل اسمًا جديدًا، أو أبقِ الاسم الحالي. الجواب السابق محفوظ في المسودة.\n/cancel لإلغاء مسودتك.`,[[['↪️ إبقاء اسم الزر الحالي',`mg:keep:${d.nonce}:${d.uid}`]]]);
 }
 bodyPrompt(m,d){
  d.phase='body';d.nonce=selectionToken();d.expires=this.e.now+900000;
  const rows=[[['📎 عدة ملفات',`mg:files:${d.nonce}:${d.uid}`]],...(d.held?[[['↪️ مراجعة الجواب السابق',`mg:resume:${d.nonce}:${d.uid}`]]]:[]),[['↩️ ارجع خطوة',`mg:back:${d.nonce}:${d.uid}`]]];
  this.force(m,`📍 المجموعة: ${this.e.title(d.scope)}\nالزر: ${d.label}\n\nأرسل الجواب هنا، أو حوّل رسالة جاهزة بأزرار روابطها. نستبعد الأزرار الترويجية المعروفة.\nندعم النص المنسق والصورة والملف والألبوم.\nلجمع ملفات متتابعة: /files`+(d.held?'\nالجواب السابق محفوظ؛ أرسل بديله أو ارجع لمراجعته.':'')+'\n/cancel لإلغاء مسودتك.',rows);
 }
 preview(m,d){
  const r=this.response(d);if(!r)return;
  this.e.queueResponse(r.method,{...r.payload,chat_id:m.chat.id,...(m.message_thread_id?{message_thread_id:m.message_thread_id}:{}),...(r.inlineKeyboard?.length?{reply_markup:{inline_keyboard:r.inlineKeyboard}}:{})});
 }
 review(m,d,edit){
  const e=this.e,parts=d.parts??[];
  const rows=[];if(d.response||parts.length)rows.push([[`✅ حفظ${parts.length?' '+parts.length+' ملفات':''}`,`mg:save:${d.nonce}:${d.uid}:${parts.length}`]]);
  if(parts.length)rows.push([['🔄 مراجعة الملفات',`mg:review:${d.nonce}:${d.uid}`]]);
  if(d.phase==='body')rows.push([['📎 عدة ملفات',`mg:files:${d.nonce}:${d.uid}`]]);
  rows.push([['↩️ ارجع خطوة',`mg:back:${d.nonce}:${d.uid}`]]);
  rows.push([['❌ إلغاء مسودتي',`mg:cancel:${d.nonce}:${d.uid}`]]);
  const text=`📍 المجموعة: ${e.title(d.scope)}\nالزر: ${d.label}\n`+(d.phase==='files'?`الملفات: ${parts.length}/10\n`+(parts.length?[...parts].sort((a,b)=>a.id-b.id).map((p,i)=>`${i+1}. ${p.name}`).join('\n'):'أرسل الملفات ثم راجع العدد واحفظ.'):d.phase==='body'?'رد على رسالة البوت بالجواب: نص منسق، أو صورة أو ملف مع وصفه، أو ألبوم.':'الرد جاهز للحفظ. راجع المعاينة ثم احفظ.')+forwardedNotice(mergeForwardedImports(parts.length?parts.map(p=>p.response):[d.response]))+'\n/cancel لإلغاء مسودتك.';
  const payload={chat_id:m.chat.id,text,reply_markup:{inline_keyboard:rows.map(row=>row.map(([text,callback_data])=>({text,callback_data})))},...(m.message_thread_id?{message_thread_id:m.message_thread_id}:{})};
  if(edit)payload.message_id=edit;e.q(edit?'editMessageText':'sendMessage',payload);
 }
 response(d){
  if(!d.parts?.length)return d.response;
  const parts=[...d.parts].sort((a,b)=>a.id-b.id),r=parts.length===1?structuredClone(parts[0].response):{method:'sendMediaGroup',payload:{media:parts.map(p=>p.item)}};
  const info=mergeForwardedImports(parts.map(p=>p.response)),links=parts.find(p=>p.response.inlineKeyboard?.length)?.response.inlineKeyboard;if(links)r.inlineKeyboard=links;else if(info)r.inlineKeyboard=[];if(info)r.forwardedImport=info;
  r.payload=this.h.validatePayload(r.method,r.payload);return r;
 }
 append(m,d,response){
  d.parts??=[];if(d.parts.some(p=>p.id===m.message_id))return;
  if(d.parts.length>=10)throw Error('الحد 10 ملفات للرد الواحد. راجع الملفات السابقة واحفظها.');
  const r=response??this.h.responseFromMessage({...m,media_group_id:undefined}),type={sendPhoto:'photo',sendVideo:'video',sendDocument:'document',sendAudio:'audio'}[r.method];
  if(!type)throw Error('للرد المتعدد أرسل ملفات أو صورًا أو فيديو أو صوتيات.');
  const category=['photo','video'].includes(type)?'visual':type;
  if(d.category&&d.category!==category)throw Error('اجمع الملفات مع الملفات أو الصوتيات مع الصوتيات؛ الصور والفيديو يمكن جمعها معًا.');
  const old=d.parts.find(p=>p.response.inlineKeyboard?.length)?.response.inlineKeyboard;
  if(old&&r.inlineKeyboard?.length&&JSON.stringify(old)!==JSON.stringify(r.inlineKeyboard))throw Error('ضع مجموعة روابط واحدة في وصف ملف واحد.');
  d.parts.push({id:m.message_id,...(m.media_group_id?{groupId:m.media_group_id}:{}),response:r,item:{type,media:r.payload[type],...(r.payload.caption!==undefined?{caption:r.payload.caption}:{}),...(r.payload.caption_entities?{caption_entities:r.payload.caption_entities}:{})},name:String(m.document?.file_name??m.audio?.file_name??'ملف '+(d.parts.length+1)).slice(0,100)});d.category=category;d.phase='files';
 }
 message(m){
  const e=this.e;if(!managementInput(e.s,{message:m},e.config,e.now))return false;
  const b=managementBinding(e.s,m.chat.id),key=keyOf(m.chat.id,m.from.id),command=commandOf(m,e.config,e.s,e.now);
  if(!this.proof('member',m.chat.id,m.from.id,b.nonce)){e.respond(m,'تعذر التحقق من عضويتك. يجب أن تكون عضوًا بقروب الإدارة وأن يكون هضبة مشرفًا فيه.');return true;}
  try{
   if(command&&command!=='/files'){const d=e.s.managementEditors?.[key];this.editor().commitVisibility(d);if(d)d.collectionRevision=e.s.collections[d.scope].revision;}
   if(command==='/cancel'){const editing=Boolean(e.s.managementEditors?.[key]);if(e.s.managementDrafts)delete e.s.managementDrafts[key];if(e.s.managementEditors)delete e.s.managementEditors[key];e.respond(m,editing?'أغلقت جلسة التعديل. التغييرات المحفوظة باقية. /add لإضافة رد جديد.':'ألغيت مسودتك. /add لإضافة رد جديد.');return true;}
   if(command==='/add'){this.start(m,b);return true;}
   if(command==='/refresh'){const first=this.refresh(m,b);this.buttons(m,{scope:b.scope,bindingNonce:b.nonce},[],undefined,e.publicationNotice(first));return true;}
   const editor=this.editor(),editing=editor.valid(m,b);
   if(['/edit','/ايدت','/ايديت'].includes(command)){editor.open(m,b);return true;}
   if(command==='/files'&&editing?.phase==='body'){editor.fresh(editing,'reply');editing.replacement={parts:[]};editor.filesPrompt(m,editing);return true;}
   if(command==='/files'){this.filesPrompt(m,e.s.managementDrafts[key]);return true;}
   if(command){this.buttons(m,{scope:b.scope,bindingNonce:b.nonce});return true;}
   const direct=m.reply_to_message?.from?.id===(e.config.botId??BOT_ID)||isForwardedMessage(m)||Boolean(m.media_group_id),d=e.s.managementDrafts?.[key];
   if(editing&&(direct||editing.phase==='body_files')&&editor.input(m,editing))return true;
   const intent=managementMenuIntent(e.s,m,b.scope),draftInput=d&&d.expires>=e.now&&d.bindingNonce===b.nonce&&d.scope===b.scope&&(direct||d.phase==='files');
   if(intent&&!draftInput){editor.preview(m,b,intent);return true;}
   if(!d)return true;d.expires=e.now+900000;
   if(d.phase==='label'){
    if(typeof m.text!=='string')throw Error('أرسل اسم الزر كنص أولًا.');
    const named=takeCustomIcon(m.text,m.entities);d.label=this.h.validateLabel(named.text);if(named.icon)d.menuIcon=named.icon;
    if(e.sorted(false,b.scope).some(v=>v.key===this.h.normalize(d.label)))throw Error('يوجد زر بهذا الاسم في المجموعة المستهدفة. اختر اسمًا آخر.');
    this.bodyPrompt(m,d);return true;
   }
   if(m.media_group_id&&d.retiredAlbums?.includes(m.media_group_id))return true;
   if(m.media_group_id||d.phase==='files'){
    const first=!d.parts?.length,wasBody=d.phase==='body';this.append(m,d);if(wasBody)d.nonce=selectionToken();delete d.held;if(first)this.review(m,d);return true;
   }
   if(d.phase==='review'){this.review(m,d);return true;}
   const response=this.h.responseFromMessage(m);delete d.parts;delete d.category;delete d.held;d.response=response;d.phase='review';d.nonce=selectionToken();this.preview(m,d);this.review(m,d);return true;
  }catch(error){e.respond(m,error.message);}return true;
 }
 callback(q){
  if(!String(q.data??'').startsWith('mg:'))return false;
  const e=this.e,m={...q.message,from:q.from},b=managementBinding(e.s,m.chat?.id),p=q.data.split(':'),uid=q.from?.id;
  const deny=text=>e.q('answerCallbackQuery',{callback_query_id:q.id,text,show_alert:true});
  if(!['group','supergroup'].includes(m.chat?.type)||!b||!uid||q.from.is_bot||!this.proof('member',m.chat.id,uid,b.nonce)){deny('هذا القروب غير مرتبط أو تعذر التحقق من العضوية.');return true;}
  try{
   if(p[1]==='refresh'){if(p.length!==3||p[2]!==b.nonce)throw Error('هذا الزر قديم. أرسل /refresh من جديد.');const first=this.refresh(m,b);e.q('answerCallbackQuery',{callback_query_id:q.id,text:first?'تم إرسال الأزرار الأولى للمجموعة ✅':'جهزنا تحديث اللوحة. تظهر الأزرار الجديدة مع أول جواب تطلبه في المجموعة.'});return true;}
   if(p[1]==='new'){if(p[2]!==b.nonce)throw Error('هذا الزر قديم. أرسل /add من جديد.');e.q('answerCallbackQuery',{callback_query_id:q.id});this.start(m,b);return true;}
   if(p[1]==='ed'){this.editor().callback(q,m,b,p);return true;}
   const key=keyOf(m.chat.id,uid),d=e.s.managementDrafts?.[key];
   if(!d||d.expires<e.now||d.nonce!==p[2]||String(uid)!==p[3]||d.bindingNonce!==b.nonce||d.scope!==b.scope)throw Error('هذه المسودة تخص عضوًا آخر أو انتهت. أرسل /add لمسودتك.');
   if(p.length!==(p[1]==='save'?5:4))throw Error('هذا الخيار غير صالح. استخدم آخر أزرار المسودة.');
   if(p[1]==='cancel'){delete e.s.managementDrafts[key];e.q('answerCallbackQuery',{callback_query_id:q.id,text:'ألغيت مسودتك.'});return true;}
   if(p[1]==='back'){
    if(['review','files'].includes(d.phase)){this.hold(d);this.bodyPrompt(m,d);}
    else if(d.phase==='body')this.labelPrompt(m,d);
    else throw Error('أنت في أول خطوة. أرسل اسم الزر أو أبقِ الاسم الحالي.');
    e.q('answerCallbackQuery',{callback_query_id:q.id});return true;
   }
   if(p[1]==='keep'){
    if(d.phase!=='label'||!d.label)throw Error('هذا الخيار قديم. استخدم آخر رسالة للمسودة.');
    if(e.sorted(false,d.scope).some(v=>v.key===this.h.normalize(d.label)))throw Error('أضيف زر بهذا الاسم؛ أرسل اسمًا جديدًا.');
    this.bodyPrompt(m,d);e.q('answerCallbackQuery',{callback_query_id:q.id});return true;
   }
   if(p[1]==='resume'){
    if(d.phase!=='body'||!d.held)throw Error('لا يوجد جواب سابق للمراجعة في هذه الخطوة.');
    Object.assign(d,d.held);delete d.held;d.phase=d.parts?.length?'files':'review';d.nonce=selectionToken();d.expires=e.now+900000;
    const groups=new Set((d.parts??[]).map(v=>v.groupId));d.retiredAlbums=(d.retiredAlbums??[]).filter(v=>!groups.has(v));
    this.preview(m,d);this.review(m,d);e.q('answerCallbackQuery',{callback_query_id:q.id});return true;
   }
   if(p[1]==='files'){if(d.phase!=='body')throw Error('ابدأ ردًا جديدًا لاختيار عدة ملفات.');e.q('answerCallbackQuery',{callback_query_id:q.id});this.filesPrompt(m,d);return true;}
   if(p[1]==='review'){if(!['files','review'].includes(d.phase))throw Error('أرسل الجواب أو استعد مسودتك السابقة أولًا.');e.q('answerCallbackQuery',{callback_query_id:q.id});this.review(m,d,q.message.rich_message?undefined:m.message_id);return true;}
   if(p[1]!=='save')throw Error('زر غير صالح. أرسل /add.');
   if(!['files','review'].includes(d.phase))throw Error('أرسل الجواب أو راجع مسودتك السابقة قبل الحفظ.');
   if(Number(p[4])!==(d.parts?.length??0)){e.q('answerCallbackQuery',{callback_query_id:q.id,text:'وصلت ملفات جديدة. راجع العدد ثم احفظ.'});this.review(m,d,m.message_id);return true;}
   const response=this.response(d);if(!response)throw Error('أرسل الرد أو الملفات أولًا.');
   if(e.s.buttons.length>=MAX_BUTTONS)throw Error('الحد الإجمالي 50000 زر.');
   if(!e.s.managementEditors?.[key]&&Object.keys(e.s.managementEditors??{}).length>=200)throw Error('أكمل جلسة تعديل سابقة أو انتظر انتهاءها.');
   if(e.sorted(false,b.scope).some(v=>v.key===this.h.normalize(d.label)))throw Error('أضيف زر بهذا الاسم أثناء إعداد المسودة. /cancel ثم /add لاختيار اسم آخر.');
   const button=e.insert(d.label,{...response,...(d.menuIcon?{menuIcon:d.menuIcon}:{})},true,b.scope);e.change(uid,'management_create',button.id,b.scope);delete e.s.managementDrafts[key];
   e.q('answerCallbackQuery',{callback_query_id:q.id,text:'تم حفظ الرد.'});this.editor().begin(m,b,button);e.notifyAdd(uid,q.from,[button],b.scope);return true;
  }catch(error){deny(error.message);}return true;
 }
 invalidateScope(scope){for(const [chat,b]of Object.entries(this.e.s.managementGroups??{}))if(b.scope===scope){b.nonce=selectionToken();this.clearDrafts(chat);}}
 migrate(old,next){
  const e=this.e,b=e.s.managementGroups?.[old];if(b){if(!e.s.managementGroups[next])e.s.managementGroups[next]={...b,nonce:selectionToken()};delete e.s.managementGroups[old];this.clearDrafts(old);e.audit(e.s.owner,'management_migrate',{old,next});}
  for(const [chat,link]of Object.entries(e.s.managementGroups??{}))if(link.scope===old){link.scope=next;link.nonce=selectionToken();this.clearDrafts(chat);}
 }
}

// force-deploy-1793395924868
