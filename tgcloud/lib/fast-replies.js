// Public requests are reads + one atomic enqueue, independent of admin CAS.
import {normalize,NEXT,PREV,START_CONTACT} from './hadaba-core.js';
import {currentMenu,menuGrid,menuItems,keyboardVisibility,popularCheckDue} from './hadaba-menu.js';
import {structuredClone} from './portable.js';
import {managementInput,isReplyOnlyGroup} from './management-groups.js';
import {isForwardedMessage} from './forwarded-replies.js';
import {linkedKeyboardSupported,popularKeyboardSupported} from './reply-refresh.js';
const knownCommands=new Set(['/id','/guide','/connect','/disconnect','/refresh','/admin','/cancel','/groups','/sections','/index','/add','/replies','/help','/appointment','/appointments','/management']);
function catalog(state,scope){
  const buttons=state.buttons.filter(b=>b.scope===scope&&b.enabled).sort((a,b)=>a.position-b.position||a.id-b.id),layout=currentMenu(state.collections[scope]),index=new Map();
  for(const item of menuItems(buttons,layout)){const key=normalize(item.text);if(!index.has(key))index.set(key,item.button);}
  for(const b of buttons)if(!index.has(b.key))index.set(b.key,b);
  return {buttons,layout,index};
}
export function publicIntent(state,update,config,now=Date.now(),savedPage=0){
  const m=update.message;if(!m||!['private','group','supergroup'].includes(m.chat?.type))return {handled:false};
  if(m.migrate_to_chat_id||m.migrate_from_chat_id)return {handled:false};
  const uid=m.from?.id;if(!uid||m.from.is_bot)return {handled:true};
  const text=String(m.text??'').trim();
  const firstToken=text.split(/\s+/)[0],lifecycleCommand=firstToken.split('@')[0].toLowerCase();
  // Keep lifecycle commands reachable in paused/reply-only groups.
  if(text.startsWith('/')&&isReplyOnlyGroup(state,m.chat)&&!['/connect','/disconnect','/id'].includes(lifecycleCommand))return {handled:true};
  if(managementInput(state,update,config,now))return {handled:false};
  const admin=uid===state.owner||Object.hasOwn(state.admins,String(uid));if(m.chat.type==='private'&&admin)return {handled:false};
  const scope=m.chat.type==='private'?'private':String(m.chat.id);
  if(scope!=='private'&&!Object.hasOwn(state.groups,scope)){
    const [command,bot]=String(m.text??'').trim().split(/\s+/)[0].toLowerCase().split('@');
    if(['/id','/connect','/disconnect','/management'].includes(command)&&(!bot||bot===String(config.username).toLowerCase()))return {handled:false};
    return {handled:true};
  }
  if(scope!=='private'&&m.chat.title&&m.chat.title!==state.groups[scope])return {handled:false};
  if(!text||text.length>180)return {handled:true};
  const first=text.split(/\s+/)[0],parts=first.split('@'),command=first.startsWith('/')?parts[0].toLowerCase():'';
  if(command&&parts[1]&&parts[1].toLowerCase()!==config.username.toLowerCase())return {handled:true};
  if(scope==='private'&&command==='/start'&&text.split(/\s+/)[1]!=='guide'){
    if(isForwardedMessage(m))return {handled:false};
    return {handled:true,job:{method:'sendMessage',payload:{chat_id:m.chat.id,text:START_CONTACT,reply_parameters:{message_id:m.message_id,allow_sending_without_reply:true}},userId:uid,page:-1}};
  }
  if(knownCommands.has(command)||command==='/start'&&text.split(/\s+/)[1])return {handled:false};
  const key=normalize(text),nav=[normalize(NEXT),normalize(PREV)].includes(key);
  if(command&&!['/menu','/start'].includes(command))return {handled:true};
  const {buttons,layout,index}=catalog(state,scope),markup=page=>{
    const grid=menuGrid(buttons,layout,page),rows=grid.rows;
    if(!grid.pages)return {markup:{remove_keyboard:true,selective:false},page:0,pages:0};
    const navigation=[];if(grid.page)navigation.push({text:PREV});if(grid.page+1<grid.pages)navigation.push({text:NEXT});if(navigation.length)rows.push(navigation);
    return {markup:{keyboard:rows,resize_keyboard:layout.resize,...keyboardVisibility(layout),selective:false,input_field_placeholder:layout.placeholder},page:grid.page,pages:grid.pages};
  };
  const base={chat_id:m.chat.id,reply_parameters:{message_id:m.message_id,allow_sending_without_reply:true},...(m.is_topic_message&&m.message_thread_id?{message_thread_id:m.message_thread_id}:{})};
  if(nav||command){
    if(nav&&scope!=='private'&&state.collections[scope]?.keyboardPending===true)return {handled:false};
    const page=nav?savedPage+(key===normalize(NEXT)?1:-1):0,k=markup(page);
    const text=k.pages?(layout.heading||'هضبة 🌄\nاختر زرًا، وسيظهر رده هنا.')+(k.pages>1?`\nالصفحة ${k.page+1} من ${k.pages}.`:''):'هضبة 🌄\nلا توجد ردود في هذه القائمة بعد. افتح /admin إذا كنت من فريق الإدارة.';
    return {handled:true,needsPage:nav,job:{method:'sendMessage',payload:{...base,text,reply_markup:k.markup},userId:uid,page:k.page}};
  }
  let b=index.get(key);
  if(!b){let plain=text.replace(/\s+⟨\d+⟩/g,'').replace(/^[0-9٠-٩۰-۹]+[.)]\s+/,'').replace(/^[•↗]\s+/,'');if(plain.startsWith('〔')&&plain.endsWith('〕'))plain=plain.slice(1,-1);b=buttons.find(b=>b.key===normalize(plain));}
  if(!b){const aliases=state.collections[scope]?.renameAliases;if(aliases&&Object.hasOwn(aliases,key))b=buttons.find(v=>v.id===aliases[key]);}
  if(!b)return {handled:true};
  // HADABA_KEYBOARD_FIX_V2_FAST
  if(scope!=='private'&&state.collections[scope]?.keyboardPending===true)return {handled:false};
  if(scope!=='private'&&popularCheckDue(state.collections[scope],now)&&popularKeyboardSupported(b))return {handled:false};
  const showKeyboard=layout.manualOpen===false;
  if(b.method==='sendMediaGroup'&&(b.inlineKeyboard?.length||showKeyboard))return {handled:false};
  if(showKeyboard&&!linkedKeyboardSupported(b.method))return {handled:false};
  const payload={...structuredClone(b.payload),...base};let page=-1;
  if(b.inlineKeyboard?.length)payload.reply_markup={inline_keyboard:structuredClone(b.inlineKeyboard)};
  if(showKeyboard){
    const k=markup(Math.floor(buttons.findIndex(v=>v.id===b.id)/layout.pageSize));page=k.page;
    if(b.inlineKeyboard?.length)payload.__reply_keyboard=k.markup;
    else if(b.method==='sendMessage')payload.reply_markup=k.markup;
    else payload.__reply_keyboard=k.markup;
  }
  return {handled:true,job:{method:b.method,payload,userId:uid,buttonId:b.id,page}};
}

// force-deploy-1793395921865
