// --- SAFE FALLBACKS ---
const installUltraHooks = () => {};
const sanitizeTelegramPayload = (m, p) => p;
globalThis.installUltraHooks = installUltraHooks;
globalThis.sanitizeTelegramPayload = sanitizeTelegramPayload;
// --- END SAFE FALLBACKS ---
import {MAX_BUTTONS,MAX_COLLECTIONS,MAX_BACKUP_BYTES} from './capacity.js';
import {crypto,structuredClone,TextEncoder,utf8ByteLength} from "./portable.js";
import {parseRichText,parseButtonEditor,validateInlineKeyboard,buttonsToSource} from "./hadaba-rich.js";
import {GUIDE_PAGES} from "./hadaba-guide.js";
import {GUIDE_ARTICLES,GUIDE_CATEGORIES,GUIDE_HUB,GUIDE_ILLUSTRATION_COUNT} from "./hadaba-illustrated.js";
import {takeCustomIcon} from "./hadaba-emoji.js";
import {PRIVATE_SCOPE,PRIVATE_TITLE,validScope,selectionToken,upgradeGroups} from "./hadaba-groups.js";
import {currentMenu,validateMenuLayout,buttonMenuFields,menuGrid,menuMatch,keyboardVisibility,popularSort,applyMenuOrder,buttonClicks as usageCount,isMenuDivider,popularCheckDue} from "./hadaba-menu.js";
import {MenuEditor,MENU_ACTIONS} from "./hadaba-menu-editor.js";
import {validateSections,validateSectionId,mergeSections} from "./hadaba-backup-compat.js";
import {validateAppointments} from "./appointments.js";
import {AppointmentEditor,APPOINTMENT_ACTIONS} from "./appointment-editor.js";
import {MediaEditor,MEDIA_ACTIONS} from "./media-editor.js";
import {ManagementGroups,MANAGEMENT_ACTIONS,isReplyOnlyGroup} from "./management-groups.js";
import {linkedKeyboardSupported,popularKeyboardSupported} from "./reply-refresh.js";
import {isForwardedMessage,importedReply,forwardedNotice} from "./forwarded-replies.js";

export const NEXT = "⬅️ الصفحة التالية";
export const PREV = "➡️ الصفحة السابقة";
export const START_CONTACT = "عشان تفعل البوت على قروبك كلمني @The_fabble";
const BACK = [["↩️ لوحة الإدارة", "home"]];
const MEDIA = {sendPhoto:"photo",sendDocument:"document",sendVideo:"video",sendAnimation:"animation",sendAudio:"audio",sendVoice:"voice",sendSticker:"sticker"};
export const normalize = (s) => String(s).normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
const inline = (rows) => ({inline_keyboard:rows.map(row=>row.map(([text,callback_data])=>({text,callback_data})))});
const numeric = (v) => {const n=Number(v);if(!Number.isSafeInteger(n))throw Error("زر غير صالح.");return n;};
export const helperName=user=>[user?.first_name,user?.last_name].filter(v=>typeof v==="string"&&v.trim()).join(" ").replace(/\p{Cc}/gu," ").replace(/\s+/g," ").trim().slice(0,128)||"مساعد";
const GROUP_ACTIONS = new Set(["add","replyback","replykeep","list","button","label","body","links","clearlinks","show","toggle","move","askdelete","delete","preview","stats","refresh","backup","restore","restorepick","restoreapply","copy","copyfrom","copyapply","groupenable",...MENU_ACTIONS,...APPOINTMENT_ACTIONS,...MEDIA_ACTIONS,...MANAGEMENT_ACTIONS]);
const OWNER_ACTIONS = new Set(["admins","addadmin","helper","helpergroups","allow","deny","removeadmin","unadmin","backup","backupall","restore","restorepick","restoreapply","alerts","alertset","added","groupenable",...MANAGEMENT_ACTIONS]);

export function initialState(owner=0) {
  return {schemaVersion:3,owner,buttons:[],nextId:1,admins:{},adminScopes:{},adminVersions:{},nextAdminVersion:1,groups:{},collections:{[PRIVATE_SCOPE]:{title:PRIVATE_TITLE,columns:2,revision:1}},selections:{},sessions:{},pages:{},cooldowns:{},counts:{},columns:2,audit:[]};
}
export function validateLabel(label) {
  if(typeof label!=="string")throw Error("أرسل اسم الزر كنص.");
  label=label.trim();
  if(!label || label.length>60 || /[\r\n\p{Cc}\p{Cs}]/u.test(label))throw Error("اسم الزر يكون في سطر واحد، من حرف إلى 60 حرفًا.");
  if(label.startsWith("/") || [NEXT,PREV].map(normalize).includes(normalize(label)))throw Error("هذا الاسم محجوز. اختر اسمًا آخر.");
  return label;
}
export function validatePayload(method,payload) {
  if(typeof method!=="string")throw Error("نوع الرد غير مدعوم.");
  if(!payload || typeof payload!=="object" || Array.isArray(payload))throw Error("صيغة الرد غير صحيحة.");
  if(method==='sendMediaGroup'){
    if(Object.keys(payload).some(k=>k!=='media')||!Array.isArray(payload.media)||payload.media.length<2||payload.media.length>10)throw Error('الألبوم يحتوي من ملفين إلى 10 ملفات.');
    let category;
    for(const item of payload.media){
      if(!item||!['photo','video','document','audio'].includes(item.type)||Object.keys(item).some(k=>!['type','media','caption','caption_entities'].includes(k)))throw Error('ملف الألبوم غير صالح.');
      const kind=['photo','video'].includes(item.type)?'visual':item.type;
      if(category&&category!==kind)throw Error('لا يمكن خلط الملفات أو الصوتيات مع أنواع أخرى في ألبوم واحد.');category=kind;
      validatePayload({photo:'sendPhoto',video:'sendVideo',document:'sendDocument',audio:'sendAudio'}[item.type],{[item.type]:item.media,...(item.caption!==undefined?{caption:item.caption}:{}),...(item.caption_entities!==undefined?{caption_entities:item.caption_entities}:{})});
    }
    return structuredClone(payload);
  }
  let allowed;
  if(method==="sendMessage") {
    if(typeof payload.text!=="string" || !payload.text.length || payload.text.length>4096)throw Error("الرد النصي يكون من حرف إلى 4096 حرفًا.");
    allowed=["text","entities"];
  } else if(Object.hasOwn(MEDIA,method)) {
    if(typeof payload[MEDIA[method]]!=="string" || !payload[MEDIA[method]] || payload[MEDIA[method]].length>2048)throw Error("مرجع الملف غير صحيح.");
    if(payload.caption!==undefined && (typeof payload.caption!=="string" || payload.caption.length>1024))throw Error("وصف الملف طويل أو غير صالح.");
    allowed=method==="sendSticker"?["sticker"]:[MEDIA[method],"caption","caption_entities"];
  } else throw Error("نوع الرد غير مدعوم.");
  if(Object.keys(payload).some(k=>!allowed.includes(k)))throw Error("الرد يحتوي على حقول غير مسموحة.");
  for(const field of ["entities","caption_entities"])if(payload[field]!==undefined) {
    const text=payload[field==="entities"?"text":"caption"]??"";
    if(!Array.isArray(payload[field]) || payload[field].length>200 || payload[field].some(e=>typeof e?.type!=="string" || !Number.isInteger(e.offset) || !Number.isInteger(e.length) || e.offset<0 || e.length<=0 || e.offset+e.length>text.length))throw Error("تنسيق النص غير صالح.");
  }
  for(const key of ["text","caption"])if(typeof payload[key]==="string")validateAppointments(payload[key],key==="text"?4096:1024);
  return structuredClone(payload);
}
export function responseFromMessage(m) {
  if(m.media_group_id)throw Error("أضف الألبوم من إضافة رد أو تغيير الرد، ثم راجع الملفات واحفظها معًا.");
  const imported=importedReply(m);
  if(m.text!==undefined) {
    const parsed=imported?{text:m.text,entities:structuredClone(m.entities??[])}:parseRichText(m.text,m.entities),links=imported?.inlineKeyboard??parsed.inlineKeyboard,p={text:parsed.text||(links?.length?"اختر من الروابط التالية 👇":"")};
    if(m.entities&&parsed.entities.length)p.entities=parsed.entities;
    return {method:"sendMessage",payload:validatePayload("sendMessage",p),...(links!==undefined?{inlineKeyboard:links}:{}),...(imported?{forwardedImport:imported.forwardedImport}:{})};
  }
  for(const method of ["sendAnimation","sendPhoto","sendVideo","sendAudio","sendVoice","sendSticker","sendDocument"]) {
    const field=MEDIA[method];if(!m[field])continue;
    const file=field==="photo"?m[field].at(-1):m[field];const p={[field]:file.file_id};
    let inlineKeyboard=imported?.inlineKeyboard;
    if(method!=="sendSticker" && m.caption) {
      const parsed=imported?{text:m.caption,entities:structuredClone(m.caption_entities??[])}:parseRichText(m.caption,m.caption_entities);if(!imported)inlineKeyboard=parsed.inlineKeyboard;
      if(parsed.text)p.caption=parsed.text;
      if(parsed.entities.length)p.caption_entities=parsed.entities;
    }
    return {method,payload:validatePayload(method,p),...(inlineKeyboard!==undefined?{inlineKeyboard}:{}),...(imported?{forwardedImport:imported.forwardedImport}:{})};
  }
  throw Error("أرسل نصًا أو صورة أو ملفًا أو فيديو أو صوتًا أو ملصقًا.");
}
export function validateBackup(raw) {
  if(utf8ByteLength(raw)>MAX_BACKUP_BYTES)throw Error("النسخة كبيرة جدًا؛ الحد 16 ميغابايت.");
  let value;try{value=JSON.parse(raw.replace(/^\uFEFF/,""));}catch{throw Error("أرسل ملف JSON صحيحًا صادرًا من هضبة.");}
  const collection=c=>{
    if(!c||!Array.isArray(c.buttons)||c.buttons.length>MAX_BUTTONS||![1,2,3,4,5,6].includes(c.columns??2))throw Error("هذه النسخة ليست بصيغة هضبة المدعومة.");
    if(c.autoSortPopular!==undefined&&typeof c.autoSortPopular!=='boolean')throw Error("هذه النسخة ليست بصيغة هضبة المدعومة.");
    const sections=validateSections(c.sections),seen=new Set();
    const buttons=c.buttons.map(b=>{
      if(!b||typeof b!=="object")throw Error("صيغة الزر غير صحيحة.");
      const label=validateLabel(b.label),key=normalize(label);if(seen.has(key))throw Error("توجد أسماء أزرار مكررة في قائمة واحدة.");seen.add(key);
      if(b.enabled!==undefined && ![true,false,0,1].includes(b.enabled))throw Error("حالة الزر غير صالحة.");
      const inlineKeyboard=validateInlineKeyboard(b.inlineKeyboard);
      const menuFields=buttonMenuFields(b);
      const sectionId=validateSectionId(b.sectionId,sections);
      return {label,method:b.method,payload:validatePayload(b.method,b.payload),enabled:b.enabled===undefined?true:Boolean(b.enabled),...(inlineKeyboard?.length?{inlineKeyboard}:{}),...menuFields,...(sectionId!==undefined?{sectionId}:{})};
    });
    return {columns:c.columns??2,buttons,...(c.autoSortPopular!==undefined?{autoSortPopular:c.autoSortPopular}:{}),...(c.menuLayout!==undefined?{menuLayout:validateMenuLayout(c.menuLayout,c.columns??2)}:{}),...(sections.length?{sections}:{})};
  };
  if(value?.schema_version===1)return {schema_version:1,...collection(value)};
  if(value?.schema_version!==2||!Array.isArray(value.collections)||!value.collections.length||value.collections.length>MAX_COLLECTIONS)throw Error("هذه النسخة ليست بصيغة هضبة المدعومة.");
  const seen=new Set();let total=0;
  const collections=value.collections.map(c=>{
    if(!validScope(c?.scope)||seen.has(c.scope)||typeof c.title!=="string"||c.title.length>200)throw Error("بيانات المجموعة في النسخة غير صالحة.");
    seen.add(c.scope);const clean=collection(c);total+=clean.buttons.length;
    return {scope:c.scope,title:c.title,...clean};
  });
  if(total>MAX_BUTTONS)throw Error("الحد 50000 زر في النسخة.");
  return {schema_version:2,collections};
}

export class Engine {
  constructor(state,config={},now=Date.now()) {
    const upgraded=upgradeGroups(state);
    this.s=upgraded.state;this.config=config;this.now=now;this.actions=[];this.snapshot=upgraded.migrated;
  }
  q(method,payload,meta={}) {this.actions.push({method,payload:structuredClone(payload),...meta});}
  appointments(){return new AppointmentEditor(this,{validateLabel,normalize,validatePayload,responseFromMessage});}
  media(){return new MediaEditor(this,{validatePayload,responseFromMessage});}
  management(){return new ManagementGroups(this,{validatePayload,responseFromMessage,validateLabel,normalize});}
  notifyAdd(uid,user,buttons,scope) {
    if(!buttons.length||uid===this.s.owner||!this.s.owner||this.s.notifyHelperAdds===false||!this.canManage(uid,scope))return;
    const text=`🔔 ${buttons.length===1?"أضاف المساعد ردًا جديدًا":"أضاف المساعد "+buttons.length+" ردود جديدة"}\n👤 المساعد: ${helperName(user)}\n📍 المجموعة: ${this.title(scope)}\n`+buttons.slice(0,10).map(b=>`➕ ${b.label}`).join("\n")+(buttons.length>10?`\n… و${buttons.length-10} ردود أخرى.`:"");
    this.q("sendMessage",{chat_id:this.s.owner,text,reply_markup:inline([...buttons.slice(0,6).map(b=>[[`👁 ${b.label.slice(0,45)}`,`added:${b.id}`]]),[["📍 فتح لوحة المجموعة",`select:${scope}`]]])});
  }
  alerts(uid,edit) {
    if(uid!==this.s.owner)throw Error("إشعارات المساعدين متاحة للمالك فقط.");
    const enabled=this.s.notifyHelperAdds!==false;
    this.panel(uid,`🔔 إشعارات إضافات المساعدين: ${enabled?"مفعلة":"متوقفة"}\nتصلك في الخاص عند حفظ رد جديد أو نسخ ردود جديدة بواسطة مساعد، مع اسمه الظاهر في تيليجرام والمجموعة والأزرار المضافة. التعديلات على الردود الموجودة لا ترسل إشعار إضافة.`,[[[enabled?"🔕 إيقاف الإشعارات":"🔔 تفعيل الإشعارات",`alertset:${enabled?"off":"on"}`]],BACK],edit);
  }
  admin(uid) {return uid===this.s.owner || Object.hasOwn(this.s.admins,String(uid));}
  canManage(uid,scope) {
    return validScope(scope)&&Object.hasOwn(this.s.collections,scope)&&(uid===this.s.owner||(this.admin(uid)&&Array.isArray(this.s.adminScopes[uid])&&this.s.adminScopes[uid].includes(scope)));
  }
  context(uid) {const c=this.s.selections[uid];return c&&this.canManage(uid,c.scope)?c:null;}
  requireScope(uid) {const c=this.context(uid);if(!c)throw Error("اختر المجموعة أولًا من «اختيار المجموعة»، ثم أضف ردودها أو عدّلها.");return c.scope;}
  title(scope) {return this.s.collections[scope]?.title??"مجموعة غير متاحة";}
  sorted(active=false,scope=PRIVATE_SCOPE) {return this.s.buttons.filter(b=>b.scope===scope&&(!active||b.enabled)).sort((a,b)=>a.position-b.position||a.id-b.id);}
  button(id,scope=PRIVATE_SCOPE) {return this.s.buttons.find(b=>b.id===Number(id)&&b.scope===scope);}
  clear(uid) {if(this.s.sessions[uid]?.step==='management_link')this.q('sendMessage',{chat_id:uid,text:'أُغلق اختيار قروب الإدارة.',reply_markup:{remove_keyboard:true}});delete this.s.sessions[uid];}
  session(uid,step,data={}) {
    if(/^(new_|edit_|restore_|copy_|layout_|order_|link_|section_|event_)/.test(step)) {
      const context=this.context(uid);if(!context)throw Error("اختر المجموعة أولًا.");
      data={...data,scope:context.scope,token:context.token};
    }
    this.s.sessions[uid]={step,data,expires:this.now+900000};
  }
  replyPrompt(uid,step,data={},edit) {
    data={...data,backNonce:selectionToken(),...(['new_body','edit_body'].includes(step)?{bodyNonce:selectionToken()}:{})};this.session(uid,step,data);
    if(step==='new_label'){
      this.panel(uid,`📍 ${this.title(data.scope??this.requireScope(uid))}\nاكتب اسم الزر كما تريد أن يظهر للطلاب.`+(data.label?'\nالاسم الحالي: '+data.label+'\nمسودة الملفات محفوظة؛ يمكنك إبقاء الاسم الحالي.':'\nمثال: التقويم الجامعي'),[...(data.label?[[['↪️ إبقاء اسم الزر الحالي',`replykeep:${data.backNonce}`]]]:[]),BACK],edit);return;
    }
    this.panel(uid,`📍 ${this.title(data.scope??this.requireScope(uid))}\n`+(step==='new_body'?`أرسل الآن الجواب الذي يظهر عند طلب «${data.label}»: نصًا منسقًا أو صورة مع وصفها أو ملفًا، أو ألبومًا حتى 10 ملفات.\nيمكنك تحويل رسالة جاهزة؛ ننسخ محتواها وأزرار روابطها ونستبعد الأزرار الترويجية المعروفة.\nلإضافة أزرار روابط، اكتبها في الرسالة أو وصف الملف:\n(التواصل|https://t.me/YourContact|أخضر)\n(القناة|https://t.me/YourChannel)\n[صف:1-1]\nاحذف حقل اللون للأزرار العادية.`:'أرسل الرد الجديد كنص أو ملف أو ألبوم حتى 10 ملفات. يحفظ تنسيق تليجرام.\nأضف أسطر (عنوان|https://example.com) لتغيير أزرار الروابط أيضًا؛ بدونها تبقى الأزرار الحالية.')+'\nلإرسال الملفات بالتتابع اضغط «عدة ملفات» أولًا. /guide للدليل، و/cancel للإلغاء.',[[['📎 عدة ملفات',`mediaadd:${data.bodyNonce}`]],...(data.heldMedia?.parts?.length?[[['↪️ مراجعة الملفات السابقة',`mediaresume:${data.bodyNonce}`]]]:[]),[['↩️ ارجع خطوة',`replyback:${data.backNonce}`]],BACK],edit);
  }
  audit(uid,action,detail="") {this.s.audit.push({uid,action,detail,time:this.now});this.s.audit=this.s.audit.slice(-200);this.snapshot=true;}
  change(uid,action,detail="",scope=this.requireScope(uid)) {
    this.s.collections[scope].revision++;
    for(const [key,value] of Object.entries(this.s.pages))if(key.startsWith(scope+":")||value.scope===scope)delete this.s.pages[key];
    this.audit(uid,action,{scope,detail});
  }
  clean() {
    for(const [uid,s]of Object.entries(this.s.sessions))if(s.step?.startsWith("section_")||["new_label","new_body"].includes(s.step)&&s.data?.sectionId!==undefined)delete this.s.sessions[uid];
    for(const table of [this.s.sessions,this.s.pages])for(const [k,v]of Object.entries(table))if(v.expires<this.now)delete table[k];
    for(const [key,d]of Object.entries(this.s.managementDrafts??{}))if(d.expires<this.now)delete this.s.managementDrafts[key];
    for(const [key,d]of Object.entries(this.s.managementEditors??{}))if(d.expires<this.now){if(this.s.collections[d.scope])this.management().editor().commitVisibility(d);delete this.s.managementEditors[key];}
    for(const [key,p]of Object.entries(this.s.managementAuthCache??{}))if(!Number.isFinite(p.verifiedAt)||p.verifiedAt>this.now||this.now-p.verifiedAt>=300000)delete this.s.managementAuthCache[key];
    for(const [k,until]of Object.entries(this.s.cooldowns))if(until<this.now)delete this.s.cooldowns[k];
  }
  respond(m,text,markup) {
    // HADABA_KEYBOARD_FIX_V2_RESPOND
    const p={chat_id:m.chat.id,text,reply_parameters:{message_id:m.message_id,allow_sending_without_reply:true}};
    if(m.is_topic_message&&m.message_thread_id)p.message_thread_id=m.message_thread_id;
    const scope=m.chat.type==='private'?null:String(m.chat.id),collection=scope&&this.s.collections[scope];
    if(collection?.keyboardPending===true&&(!markup||Array.isArray(markup.inline_keyboard))){
      const keyboard=this.keyboard(m,0,true).markup;
      if(Array.isArray(markup?.inline_keyboard))p.__reply_keyboard=keyboard;
      else p.reply_markup=keyboard;
      delete collection.keyboardPending;delete collection.renameAliases;
    }
    if(markup&&!p.reply_markup)p.reply_markup=markup;
    this.q("sendMessage",p);
  }
  scopedRows(uid,rows) {
    const c=this.context(uid);
    if(!Array.isArray(rows)||rows.some(row=>!Array.isArray(row)||!row.length||row.some(button=>!Array.isArray(button)||button.length!==2||typeof button[0]!=="string"||typeof button[1]!=="string"||!button[1]||new TextEncoder().encode(button[1]).length>64)))throw Error("تعذر عرض هذه اللوحة. افتح /admin مجددًا.");
    const result=rows.map(row=>row.map(([text,data])=>[text,c&&GROUP_ACTIONS.has(data.split(":")[0])?`c:${c.token}:${data}`:data]));
    if(result.some(row=>row.some(([,data])=>new TextEncoder().encode(data).length>64)))throw Error("تعذر عرض هذه اللوحة. افتح /admin مجددًا.");return result;
  }
  panel(uid,text,rows,edit) {const p={chat_id:uid,text,reply_markup:inline(this.scopedRows(uid,rows))};if(edit)p.message_id=edit;this.q(edit?"editMessageText":"sendMessage",p);}
  home(uid,edit) {
    this.clear(uid);const c=this.context(uid),rows=[[["🗂 اختيار المجموعة","groups:0"]]];
    if(c) {
      rows.push([["➕ إضافة زر","add"],["📝 الأزرار والردود","list:0"]],[["🎨 تنسيق الأزرار","layout"],["🔢 ترتيب الأزرار","order"]],[["👁 تجربة الأزرار","preview"],["📋 نسخ ردود من قائمة","copy:0"]],[["📊 الإحصاءات","stats"]],[["🗓 إضافة موعد","eventadd"],["⏳ المواعيد والعدادات","eventlist"]]);
      if(c.scope!==PRIVATE_SCOPE&&this.s.groups[c.scope])rows.push([["🔄 تحديث الردود والأزرار","refresh"]]);
      if(uid===this.s.owner)rows.push([["💾 نسخة هذه القائمة","backup"],["♻️ استعادة لهذه القائمة","restore"]]);
      if(uid===this.s.owner&&c.scope!==PRIVATE_SCOPE&&this.s.groups[c.scope])rows.push([["👥 قروب الإدارة","mgsettings"]]);
      if(uid===this.s.owner&&c.scope!==PRIVATE_SCOPE)rows.push([[this.s.groups[c.scope]?"⏸ إيقاف الردود في المجموعة":"▶️ تشغيل الردود في المجموعة",`groupenable:${this.s.groups[c.scope]?'off':'on'}`]]);
    }
    rows.push([["📚 الشروحات المصورة","guides:home:0"]]);
    if(uid===this.s.owner)rows.push([["👥 المساعدون","admins"],["💾 نسخة جميع القوائم","backupall"]],[["🔔 إشعارات المساعدين","alerts"]]);
    const unselected=uid!==this.s.owner&&!this.collectionEntries(uid).length?"لا توجد مجموعات مسموح لك بإدارتها حاليًا. اطلب من مالك هضبة تحديد مجموعاتك من لوحة المساعدين.":"اختر المجموعة المسموح لك بإدارة ردودها أولًا.";
    this.panel(uid,`هضبة 🌄\nلوحة الإدارة • ${uid===this.s.owner?"المالك":"مساعد"}\n`+(c?`📍 القائمة الحالية: ${this.title(c.scope)}\nأزرار هذه القائمة: ${this.sorted(false,c.scope).length}\nكل إضافة أو تعديل هنا يخص هذه القائمة وحدها.`:unselected)+"\n/cancel لإلغاء الإدخال.",rows,edit);
  }
  collectionEntries(uid) {
    return Object.keys(this.s.collections).filter(scope=>this.canManage(uid,scope)).sort((a,b)=>(a===PRIVATE_SCOPE?1:0)-(b===PRIVATE_SCOPE?1:0)||this.title(a).localeCompare(this.title(b),"ar"));
  }
  groups(uid,page=0,edit,copy=false) {
    const current=this.context(uid)?.scope,all=this.collectionEntries(uid).filter(scope=>!copy||scope!==current),pages=Math.max(1,Math.ceil(all.length/8));
    if(!all.length){this.panel(uid,copy?"لا توجد قائمة أخرى مسموح لك بالنسخ منها.":"لا توجد مجموعات مسموح لك بإدارتها حاليًا. اطلب من المالك تحديد مجموعاتك من لوحة المساعدين.",[BACK],edit);return;}
    page=Math.max(0,Math.min(page,pages-1));
    const rows=all.slice(page*8,(page+1)*8).map(scope=>[[`${scope===current?"📍 ":scope===PRIVATE_SCOPE?"📁 ":this.s.groups[scope]?"👥 ":"⏸ "}${this.title(scope).slice(0,35)} (${this.sorted(false,scope).length})`,`${copy?"copyfrom":"select"}:${scope}`]]);
    const nav=[];if(page)nav.push(["السابق",`${copy?"copy":"groups"}:${page-1}`]);if(page+1<pages)nav.push(["التالي",`${copy?"copy":"groups"}:${page+1}`]);if(nav.length)rows.push(nav);
    const text=copy?`📋 نسخ ردود إلى: ${this.title(current)}\nاختر القائمة المصدر. النسخ مستقل؛ الأسماء الموجودة في الوجهة تُتخطى، والتعديلات اللاحقة لا تنتقل بين القوائم.`:"🗂 اختر المجموعة التي تريد إدارة ردودها.\nكل مجموعة لها أزرارها وردودها وترتيبها وإحصاءاتها.\n\nلربط مجموعة جديدة: أضف هضبة ثم أرسل فيها /connect من حساب المالك. تبدأ بقائمة فارغة، ويمكنك نسخ ردود إليها.\n⏸ تعني مجموعة موقوفة؛ ردودها محفوظة ويمكن إعادة ربطها بـ /connect.\n📁 قائمة الخاص مستقلة، وتحفظ نسخة الردود القديمة.";
    this.panel(uid,text+(uid!==this.s.owner?"\n\nتظهر هنا المجموعات التي سمح لك المالك بإدارتها فقط.":""),[...rows,BACK],edit);
  }
  select(uid,scope,edit) {
    if(!this.canManage(uid,scope))throw Error("ليس لديك صلاحية لإدارة هذه المجموعة. اختر إحدى مجموعاتك المسموح بها.");
    this.clear(uid);this.s.selections[uid]={scope,token:selectionToken()};
    for(const key of Object.keys(this.s.pages))if(key===`${uid}:${uid}`)delete this.s.pages[key];
    delete this.s.cooldowns[`${uid}:${uid}`];this.home(uid,edit);
  }
  guide(uid,page=0,edit) {
    if(!Number.isInteger(page)||page<0||page>=GUIDE_PAGES.length)page=0;
    const section=GUIDE_PAGES[page],rows=[],nav=[];
    if(page)nav.push(["السابق",`guide:${page-1}`]);if(page+1<GUIDE_PAGES.length)nav.push(["التالي",`guide:${page+1}`]);if(nav.length)rows.push(nav);
    rows.push(...GUIDE_PAGES.map((p,i)=>[[`${i===page?"• ":""}${i+1}. ${p.title}`,`guide:${i}`]]));
    if(this.admin(uid))rows.push([[this.context(uid)?"➕ إضافة رد":"🗂 اختيار المجموعة",this.context(uid)?"add":"groups:0"],["↩️ لوحة الإدارة","home"]]);
    rows.push([["📚 كل الشروحات المصورة","guides:home:0"]]);
    const topics=[["create"],["links","inline-rows","premium"],["colors"],["text","media"],["edit","lifecycle"],["groups","copy"],["helpers"],["templates","custom","decoration","options"],["alphabetical","manual","link-format","refresh"],["individual","premium"],["alerts"],["appointments"],["keyboard-manual","performance"]][page]??[];
    const markup=inline(this.scopedRows(uid,rows));
    markup.inline_keyboard.unshift(...topics.map(id=>GUIDE_ARTICLES.find(a=>a.id===id)).filter(a=>a?.url).map(a=>[{text:`📸 ${a.title}`,url:a.url}]));
    const p={chat_id:uid,text:section.html+`\n\n${page+1} / ${GUIDE_PAGES.length}`,parse_mode:"HTML",link_preview_options:{is_disabled:true},reply_markup:markup};
    if(edit)p.message_id=edit;this.q(edit?"editMessageText":"sendMessage",p);
  }
  guides(uid,category="home",page=0,edit) {
    if(!Object.hasOwn(GUIDE_CATEGORIES,category)&&category!=="all")category="home";
    const rows=[],urls=[];let text;
    if(category==="home") {
      text=`📚 شروحات ردود هَضَبَة\n\n${GUIDE_ARTICLES.length} شرحًا مستقلًا مع خطوات مكتوبة و${GUIDE_ILLUSTRATION_COUNT} صورة توضيحية. كل شرح يبين أين تبدأ، وما تضغطه، وماذا سيحدث.\n\nاختر القسم، ثم اضغط اسم الميزة لفتح شرحها على Telegraph. يمكنك أيضًا فتح الفهرس الكامل بزر واحد.\n\nالصور أمثلة تعليمية؛ لا تعرض بيانات مجموعاتك أو مساعديك.`;
      if(GUIDE_HUB)urls.push([{text:"📖 افتح الدليل الكامل على Telegraph ↗",url:GUIDE_HUB}]);
      rows.push(...Object.entries(GUIDE_CATEGORIES).map(([id,title])=>[[title,`guides:${id}:0`]]),[[`📑 كل الشروحات (${GUIDE_ARTICLES.length})`,"guides:all:0"]]);
    }else{
      const all=GUIDE_ARTICLES.filter(a=>category==="all"||a.category===category),pages=Math.max(1,Math.ceil(all.length/6));
      if(!Number.isInteger(page))page=0;page=Math.max(0,Math.min(page,pages-1));
      text=`📚 ${category==="all"?"كل الشروحات":GUIDE_CATEGORIES[category]}\n\nاضغط اسم الميزة لفتح شرحها المكتوب والمصور على Telegraph.\nالصفحة ${page+1} من ${pages}.`;
      urls.push(...all.slice(page*6,page*6+6).filter(a=>a.url).map(a=>[{text:`📖 ${a.title} ↗`,url:a.url}]));
      const nav=[];if(page)nav.push(["السابق",`guides:${category}:${page-1}`]);if(page+1<pages)nav.push(["التالي",`guides:${category}:${page+1}`]);if(nav.length)rows.push(nav);
      rows.push([["↩️ أقسام الشروحات","guides:home:0"]]);
    }
    rows.push([["💬 شرح سريع داخل البوت","guide:0"]]);
    if(this.admin(uid))rows.push([["↩️ لوحة الإدارة","home"]]);
    const markup=inline(this.scopedRows(uid,rows));markup.inline_keyboard.unshift(...urls);
    const payload={chat_id:uid,text,parse_mode:"HTML",link_preview_options:{is_disabled:true},reply_markup:markup};
    if(edit)payload.message_id=edit;this.q(edit?"editMessageText":"sendMessage",payload);
  }
  queueResponse(method,payload,meta={render_dates:true}) {
    // HADABA_KEYBOARD_FIX_V2_QUEUE
    if(method!=='sendMediaGroup'||!payload.reply_markup){this.q(method,payload,meta);return;}
    const {reply_markup,...album}=payload;this.q(method,album,meta);
    const hasInline=Array.isArray(reply_markup?.inline_keyboard);
    this.q('sendMessage',{chat_id:payload.chat_id,text:hasInline?'روابط الرد 👇':'خيارات الرد 👇',...(payload.message_thread_id?{message_thread_id:payload.message_thread_id}:{}),...(payload.reply_parameters?{reply_parameters:payload.reply_parameters}:{}),reply_markup});
  }
  show(uid,b) {if(!b||!this.canManage(uid,b.scope))return;const p={...b.payload,chat_id:uid};if(b.inlineKeyboard?.length)p.reply_markup={inline_keyboard:b.inlineKeyboard};this.queueResponse(b.method,p);}
  scopeForMessage(m) {return m.chat.type==="private"?(this.admin(m.from?.id)?this.context(m.from.id)?.scope??(m.from.id===this.s.owner?PRIVATE_SCOPE:null):PRIVATE_SCOPE):String(m.chat.id);}
  keyboard(m,page=0,everyone=false) {
    const scope=this.scopeForMessage(m),buttons=this.sorted(true,scope),config=currentMenu(this.s.collections[scope]),grid=menuGrid(buttons,config,page),pages=grid.pages;
    if(everyone)for(const k of Object.keys(this.s.pages))if(k.startsWith(m.chat.id+":"))delete this.s.pages[k];
    if(!pages)return {markup:{remove_keyboard:true,selective:false},page:0,pages:0};
    page=grid.page;const rows=grid.rows;
    const nav=[];if(page)nav.push({text:PREV});if(page+1<pages)nav.push({text:NEXT});if(nav.length)rows.push(nav);
    if(m.from?.id)this.s.pages[`${m.chat.id}:${m.from.id}`]={scope,page,expires:this.now+86400000};
    // A response-group menu is shared. Selective replacements can make another
    // member's keyboard toggle disappear on iOS.
    return {markup:{keyboard:rows,resize_keyboard:config.resize,...keyboardVisibility(config),selective:false,input_field_placeholder:config.placeholder},page,pages};
  }
  menu(m,page=0,everyone=false) {
    if(m.chat.type==="private"&&this.admin(m.from?.id)&&m.from.id!==this.s.owner&&!this.context(m.from.id)){this.groups(m.from.id);return;}
    const scope=this.scopeForMessage(m),refresh=m.chat.type!=="private"&&this.s.collections[scope]?.keyboardPending===true;
    const k=this.keyboard(m,page,everyone||refresh);if(refresh){delete this.s.collections[scope].keyboardPending;delete this.s.collections[scope].renameAliases;}
    this.respond(m,k.pages?(currentMenu(this.s.collections[scope]).heading||"هضبة 🌄\nاختر زرًا، وسيظهر رده هنا.")+(m.chat.type==="private"&&this.admin(m.from?.id)?`\nمعاينة قائمة: ${this.title(scope)}`:"")+(k.pages>1?`\nالصفحة ${k.page+1} من ${k.pages}.`:""):"هضبة 🌄\nلا توجد ردود في هذه القائمة بعد. افتح /admin إذا كنت من فريق الإدارة.",k.markup);
  }
  deliver(m,b,showMenu=true) {
    if(b.scope!==this.scopeForMessage(m))return;
    const c=this.s.collections[b.scope];
    if(m.chat.type!=='private'&&Object.hasOwn(this.s.groups,b.scope)&&popularCheckDue(c,this.now)&&popularKeyboardSupported(b)){
      c.lastPopularCheckAt=this.now;
      const all=this.sorted(false,b.scope),previous=all.map(button=>button.id),ordered=popularSort(all,this.s.counts,this.config.fastCounts);
      if(applyMenuOrder(all,ordered,true)){
        c.previousOrder=previous;c.keyboardPending=true;c.keyboardRefreshAt=this.now;
        if(c.keyboardIntroduced===false)c.keyboardIntroduced=true;
        this.change(m.from.id,'menu_auto_sort','periodic',b.scope);
      }
    }
    const p=structuredClone(b.payload);p.chat_id=m.chat.id;p.reply_parameters={message_id:m.message_id,allow_sending_without_reply:true};
    if(m.is_topic_message&&m.message_thread_id)p.message_thread_id=m.message_thread_id;
    // HADABA_KEYBOARD_FIX_V2_DELIVER
    const refresh=m.chat.type!=='private'&&this.s.collections[b.scope]?.keyboardPending===true;
    const manualKeyboard=showMenu&&currentMenu(this.s.collections[b.scope]).manualOpen===false;
    const attachKeyboard=refresh||manualKeyboard;
    if(attachKeyboard){
      const markup=this.keyboard(m,0,true).markup;
      if(refresh){delete this.s.collections[b.scope].keyboardPending;delete this.s.collections[b.scope].renameAliases;}
      if(b.method==='sendMediaGroup'||!linkedKeyboardSupported(b.method)){
        const carrierText=b.method==='sendMediaGroup'?'📎 '+b.label+' • '+p.media.length+' ملفات':'أزرار هضبة جاهزة 👇';
        const carrier={chat_id:p.chat_id,text:carrierText,reply_markup:markup,...(p.reply_parameters?{reply_parameters:p.reply_parameters}:{}),...(p.message_thread_id?{message_thread_id:p.message_thread_id}:{})};
        this.q('sendMessage',carrier);
        if(b.inlineKeyboard?.length)p.reply_markup={inline_keyboard:b.inlineKeyboard};
      }else if(b.inlineKeyboard?.length){
        p.reply_markup={inline_keyboard:b.inlineKeyboard};p.__reply_keyboard=markup;
      }else if(b.method==='sendMessage')p.reply_markup=markup;
      else p.__reply_keyboard=markup;
    }else if(b.inlineKeyboard?.length)p.reply_markup={inline_keyboard:b.inlineKeyboard};
    this.queueResponse(b.method,p);
    this.s.counts[b.id]=usageCount(b.id,this.s.counts)+1;
  }
  run(update) {this.updateId=update.update_id;this.clean();if(update.callback_query)this.callback(update.callback_query);else if(update.message)this.message(update.message);return this.plan();}
  plan() {return {state:this.s,actions:this.actions,snapshot:this.snapshot};}
  publish(uid,scope) {
    if(!this.canManage(uid,scope)||scope===PRIVATE_SCOPE||!this.s.groups[scope])throw Error("لا توجد صلاحية لتحديث هذه المجموعة أو لم تعد مرتبطة.");
    return this.armKeyboardRefresh(scope,uid);
  }
  armKeyboardRefresh(scope,uid=this.s.owner) {
    if(scope===PRIVATE_SCOPE||!this.s.groups[scope]||!this.s.collections[scope])throw Error("لم تعد المجموعة مرتبطة.");
    const c=this.s.collections[scope];let first=false;
    if(c.autoSortPopular===true){
      c.lastPopularCheckAt=this.now;
      const all=this.sorted(false,scope),previous=all.map(b=>b.id),ordered=popularSort(all,this.s.counts,this.config.fastCounts);
      if(applyMenuOrder(all,ordered,true)){
        c.previousOrder=previous;this.change(uid,'menu_auto_sort','popular',scope);
      }
    }
    // A new group has no old keyboard to press. Its first explicit refresh
    // queues one durable, quiet carrier; later refreshes ride real answers.
    if(c.keyboardIntroduced===false&&this.sorted(true,scope).length){
      const markup=this.keyboard({chat:{id:Number(scope),type:'supergroup'}},0,true).markup;
      this.q('sendMessage',{chat_id:Number(scope),text:'أزرار هضبة جاهزة 👇',disable_notification:true,reply_markup:markup});
      c.keyboardIntroduced=true;delete c.keyboardPending;delete c.renameAliases;first=true;
    }else c.keyboardPending=true;
    c.keyboardRefreshAt=this.now;
    for(const k of Object.keys(this.s.pages))if(k.startsWith(scope+":"))delete this.s.pages[k];
    this.firstKeyboardPublication=first;return first;
  }
  publicationNotice(first=this.firstKeyboardPublication===true){return first?"تم إرسال الأزرار الأولى إلى المجموعة برسالة قصيرة ✅\nالريفرشات القادمة تتحدث مع استخدام الأزرار، دون رسالة تحديث.":"تم تجهيز تحديث اللوحة دون إعلان في المجموعة. اضغط أي زر قديم فيها أو اكتب اسم رد محفوظ؛ تظهر الأزرار الجديدة مع أول جواب، حتى لو معه روابط أو عدة ملفات. تبقى الروابط والملفات محفوظة.";}
  message(m) {
    const {chat}=m;if(!["private","group","supergroup"].includes(chat?.type))return;
    if(m.migrate_to_chat_id){this.migrate(chat.id,m.migrate_to_chat_id);return;}
    if(m.migrate_from_chat_id){this.migrate(m.migrate_from_chat_id,chat.id);return;}
    const uid=m.from?.id;if(!uid||m.from.is_bot)return;
    const privateChat=chat.type==="private",text=(m.text??"").trim(),forwarded=isForwardedMessage(m);
    if(!forwarded&&privateChat&&this.config.claimCode&&text===this.config.claimCode) {
      if(this.s.owner&&this.s.owner!==uid)return;
      if(!this.s.owner){this.s.owner=uid;this.audit(uid,"claim_owner");}
      this.respond(m,"تم ربط حسابك مالكًا لهضبة ✅");this.home(uid);return;
    }
    const admin=this.admin(uid);
    if(privateChat&&admin&&uid!==this.s.owner)this.s.admins[uid]=helperName(m.from);
    const first=text.split(/\s+/)[0],parts=first.split("@");let command=!forwarded&&first.startsWith("/")?parts[0].toLowerCase():"";
    if(command&&isReplyOnlyGroup(this.s,chat)&&!['/connect','/disconnect','/id'].includes(command))return;
    if(command&&parts[1]&&parts[1].toLowerCase()!==String(this.config.username).toLowerCase())return;
    if(command==="/id"){this.respond(m,`رقم حسابك: ${uid}`+(!privateChat?`\nرقم المجموعة: ${chat.id}`:""));return;}
    if(command==="/guide"||(command==="/start"&&text.split(/\s+/)[1]==="guide")) {
      if(privateChat)this.guides(uid);else this.respond(m,"📚 الشروحات المكتوبة والمصورة موجودة في خاص هضبة.",{inline_keyboard:[[{text:"افتح شروحات هضبة",url:`https://t.me/${this.config.username}?start=guide`}]]});return;
    }
    if(!privateChat&&this.management().message(m))return;
    if(command==='/management'){
      if(privateChat&&uid===this.s.owner){this.clear(uid);if(!this.context(uid))this.groups(uid);else this.management().settings(uid);}
      else this.respond(m,'ربط قروب الإدارة من خاص المالك: /admin ثم اختيار المجموعة وقروب الإدارة.');return;
    }
    if(!privateChat) {
      if(["/connect","/disconnect"].includes(command)) {
        if(uid!==this.s.owner){this.respond(m,"ربط المجموعات متاح لمالك هضبة فقط.");return;}
        const scope=String(chat.id);
        if(command==="/connect") {
          if(!this.s.collections[scope]&&Object.keys(this.s.collections).length>=MAX_COLLECTIONS){this.respond(m,"الحد 500 مجموعة محفوظة بالإضافة إلى قائمة الخاص.");return;}
          this.s.groups[scope]=chat.title??"مجموعة";
          this.s.collections[scope]??={title:this.s.groups[scope],columns:2,revision:1,keyboardIntroduced:false};this.s.collections[scope].title=this.s.groups[scope];
          const collection=this.s.collections[scope],menu=this.keyboard(m,0,true);
          delete collection.keyboardPending;delete collection.renameAliases;
          if(menu.pages)collection.keyboardIntroduced=true;
          this.s.selections[uid]={scope,token:selectionToken()};this.clear(uid);this.audit(uid,"connect",scope);
          this.respond(m,`تمت إعادة ربط هضبة بالمجموعة «${this.title(scope)}» واستعادة ردودها المحفوظة ✅`,menu.pages?menu.markup:undefined);
          this.q('sendMessage',{chat_id:uid,text:`تم ربط هضبة بالمجموعة «${this.title(scope)}» ✅\nقروب الردود يتفاعل مع الأزرار فقط. افتح /admin في الخاص لإدارة ردوده.`});this.home(uid);
        } else {
          delete this.s.groups[scope];this.management().invalidateScope(scope);this.audit(uid,"disconnect",scope);
          this.q('__disconnect',{chat_id:chat.id});
          this.q('sendMessage',{chat_id:uid,text:`تم فصل هضبة من «${chat.title??'المجموعة'}». حُفظت الردود والملفات والإعدادات، ويمكن استعادتها عند إعادة إضافة البوت وإرسال /connect.\nملاحظة: يمكن حذف الرسائل التي سجلها البوت منذ تفعيل حفظ معرفات الرسائل، أما الرسائل الأقدم غير المسجلة فلا تتيح واجهة تيليجرام للبوت استعراضها تلقائيًا.`});
        }
        return;
      }
      if(!Object.hasOwn(this.s.groups,String(chat.id)))return;
      if(chat.title&&this.s.groups[chat.id]!==chat.title){this.s.groups[chat.id]=chat.title;this.s.collections[chat.id].title=chat.title;}
    }
    if(command==="/refresh") {
      if(!privateChat){if(!this.canManage(uid,String(chat.id))){this.respond(m,"تحديث القائمة متاح للمالك أو مساعد مسموح له بإدارة هذه المجموعة.");return;}this.menu(m,0,true);}
      else if(admin){try{this.dispatch("refresh",[],uid);}catch(e){this.respond(m,e.message);}}
      else this.respond(m,"تحديث القوائم متاح لفريق الإدارة فقط.");return;
    }
    if(["/admin","/cancel"].includes(command)) {
      if(privateChat&&admin)this.home(uid);else this.respond(m,privateChat?"لوحة الإدارة متاحة للمالك والمساعدين فقط.":"افتح خاص هضبة وأرسل /admin.");return;
    }
    if(command==="/groups") {
      if(privateChat&&admin){this.clear(uid);this.groups(uid);}else this.respond(m,privateChat?"اختيار مجموعات الإدارة متاح لفريق الإدارة فقط.":"افتح خاص هضبة وأرسل /groups لاختيار المجموعة التي تدير ردودها.");return;
    }
    if(["/sections","/index"].includes(command)) {
      if(privateChat&&admin)this.clear(uid);this.respond(m,"أُلغي فهرس العناوين السابق. /menu يعرض أزرار القائمة، و/admin في الخاص لتعديل الردود.");return;
    }
    if(["/appointment","/appointments"].includes(command)) {
      if(privateChat&&admin){this.clear(uid);if(!this.context(uid))this.groups(uid);else this.dispatch(command==="/appointment"?"eventadd":"eventlist",[],uid,undefined,m);}
      else this.respond(m,"افتح خاص هضبة، ثم اختر المجموعة واضغط إضافة موعد من لوحة الإدارة.");return;
    }
    if(["/add","/replies"].includes(command)) {
      if(privateChat&&admin){this.clear(uid);if(!this.context(uid))this.groups(uid);else if(command==="/add")this.dispatch("add",[],uid);else this.list(uid);}
      else this.respond(m,privateChat?"إنشاء الردود وتعديلها متاح للمالك والمساعدين فقط.":"لإضافة ردود هذه المجموعة أو تعديلها، افتح خاص هضبة وأرسل /groups ثم /admin.");return;
    }
    if(["/start","/menu"].includes(command)) {
      if(privateChat&&command==="/start"){if(admin)this.home(uid);else this.respond(m,START_CONTACT);}else {if(admin)this.clear(uid);this.menu(m);}return;
    }
    if(command==="/help"){this.respond(m,"هضبة 🌄\n/menu أزرار هذه المجموعة فقط. اضغط اسم الرد ليظهر هنا.\n/groups في الخاص لاختيار مجموعة الإدارة؛ بعدها /add للإضافة و/replies للتعديل.\n/guide دليل المجموعات والردود والصور والروابط.\n/appointment إضافة موعد، و/appointments المواعيد في الخاص.\n/admin للإدارة و/id لرقم حسابك.");return;}
    if(privateChat&&admin&&this.s.sessions[uid]){this.input(m,this.s.sessions[uid]);return;}
    const scope=this.scopeForMessage(m);
    if([NEXT,PREV].map(normalize).includes(normalize(text))) {
      const saved=this.s.pages[`${chat.id}:${uid}`];this.menu(m,(saved?.scope===scope?saved.page:0)+(normalize(text)===normalize(NEXT)?1:-1));return;
    }
    const all=this.sorted(true,scope);let b=menuMatch(text,all,currentMenu(this.s.collections[scope]));
    if(!b){const aliases=this.s.collections[scope]?.renameAliases,key=normalize(text);if(aliases&&Object.hasOwn(aliases,key))b=all.find(v=>v.id===aliases[key]);}if(!b)return;
    const c=`${chat.id}:${uid}`;if((this.s.cooldowns[c]??0)>this.now)return;this.s.cooldowns[c]=this.now+3000;this.deliver(m,b);
  }
  list(uid,page=0,edit) {
    const scope=this.requireScope(uid),all=this.sorted(false,scope),n=Math.max(1,Math.ceil(all.length/8));page=Math.max(0,Math.min(page,n-1));
    const rows=all.slice(page*8,(page+1)*8).map(b=>[[(b.enabled?"✅ ":"⏸ ")+b.label.slice(0,40),`button:${b.id}`]]),nav=[];
    if(page)nav.push(["السابق",`list:${page-1}`]);if(page+1<n)nav.push(["التالي",`list:${page+1}`]);if(nav.length)rows.push(nav);
    this.panel(uid,`📍 ${this.title(scope)}\n`+(all.length?`الأزرار والردود • ${page+1}/${n}\nاختر زرًا لتعديله.`:"لا توجد أزرار بعد. اختر إضافة زر من لوحة الإدارة."),[...rows,BACK],edit);
  }
  detail(uid,id,edit) {
    const scope=this.requireScope(uid),b=this.button(id,scope);if(!b){this.panel(uid,"هذا الزر غير موجود في القائمة المختارة.",[BACK],edit);return;}
    const r=b.revision;
    this.panel(uid,`📍 ${this.title(scope)}\nالزر: ${b.label}\nالحالة: ${b.enabled?"ظاهر":"مخفي"}\nأزرار الروابط: ${b.inlineKeyboard?.flat().length??0}${b.method==='sendMediaGroup'?`\n📎 عدد الملفات: ${b.payload.media.length}`:''}\n\nالرد:\n${(b.payload.text??b.payload.caption??b.payload.media?.find(p=>p.caption)?.caption??"رد يحتوي على ملف أو وسائط.").slice(0,1700)}`,
      [[["✏️ اسم الزر",`label:${id}:${r}`],["📝 تغيير الرد",`body:${id}:${r}`]],[["🔗 أزرار الروابط",`links:${id}:${r}`],["👁 معاينة الرد",`show:${id}`]],[["🎨 تنسيق روابط الرد",`lfmt:${id}:${r}`],["🛠 تصميم هذا الزر",`bst:${id}:${r}`]],[[b.enabled?"⏸ إخفاء":"▶️ إظهار",`toggle:${id}:${r}`]],[["⬆️ تقديم",`move:${id}:-1:${r}`],["⬇️ تأخير",`move:${id}:1:${r}`]],[["🗓 إضافة موعد للرد",`eventadd:${id}:${r}`]],[["🔢 ترتيب القائمة","order"]],[["🗑 حذف الزر",`askdelete:${id}:${r}`]],[["↩️ الأزرار","list:0"]],BACK],edit);
  }
  helperId(id) {
    id=numeric(id);
    if(id<=0||id===this.s.owner||!Object.hasOwn(this.s.admins,String(id)))throw Error("هذا المساعد لم يعد موجودًا. افتح قائمة المساعدين مجددًا.");
    return id;
  }
  nextHelperVersion(current=0) {
    const version=Math.max(this.s.nextAdminVersion??1,current+1);
    this.s.nextAdminVersion=version+1;return version;
  }
  helper(uid,id,edit) {
    if(uid!==this.s.owner)throw Error("إدارة صلاحيات المساعدين متاحة للمالك فقط.");
    id=this.helperId(id);
    const scopes=this.collectionEntries(uid).filter(scope=>this.canManage(id,scope));
    const summary=scopes.slice(0,12).map(scope=>"• "+this.title(scope).slice(0,60)).join("\n");
    this.panel(uid,`👤 المساعد: ${this.s.admins[id]}\nرقم الحساب: ${id}\nالمجموعات المسموح بها: ${scopes.length}\n`+(scopes.length?summary+(scopes.length>12?`\nو${scopes.length-12} قوائم أخرى.`:""):"لا يستطيع إدارة أي مجموعة حتى تحدد مجموعاته.")+"\n\nيضيف الردود ويعدلها ويحذفها في القوائم المسموح بها فقط. لا يدير المساعدين أو الربط أو النسخ الاحتياطية.",[[["🗂 تحديد مجموعات المساعد",`helpergroups:${id}:0`]],[["➖ إلغاء صلاحية المساعد",`removeadmin:${id}`]],[["↩️ المساعدون","admins"]],BACK],edit);
  }
  helperGroups(uid,id,page=0,edit) {
    if(uid!==this.s.owner)throw Error("إدارة صلاحيات المساعدين متاحة للمالك فقط.");
    id=this.helperId(id);
    const all=this.collectionEntries(uid),pages=Math.max(1,Math.ceil(all.length/8)),revision=this.s.adminVersions[id]??1;
    page=Math.max(0,Math.min(page,pages-1));
    const rows=all.slice(page*8,(page+1)*8).map(scope=>{
      const allowed=this.canManage(id,scope);
      return [[`${allowed?"✅":"⬜"} ${this.title(scope).slice(0,35)}${scope===PRIVATE_SCOPE?"":` [${scope}]`}`,`${allowed?"deny":"allow"}:${id}:${scope}:${revision}:${page}`]];
    });
    const nav=[];if(page)nav.push(["السابق",`helpergroups:${id}:${page-1}`]);if(page+1<pages)nav.push(["التالي",`helpergroups:${id}:${page+1}`]);if(nav.length)rows.push(nav);
    this.panel(uid,`🗂 مجموعات المساعد: ${this.s.admins[id]}\n✅ مسموح • ⬜ غير مسموح\nاضغط اسم المجموعة لإعطاء الصلاحية أو سحبها؛ يُحفظ الاختيار فورًا. يمكنك اختيار أكثر من مجموعة.\nلا يرى في لوحة الإدارة إلا مجموعاته المسموح بها. سحب الصلاحية يوقف إدخاله الجاري ويرفض أزراره القديمة.\n\nالصفحة ${page+1} من ${pages}.`,[...rows,[["↩️ تفاصيل المساعد",`helper:${id}`]],BACK],edit);
  }
  setHelperScope(uid,id,scope,allowed,revision,page,edit) {
    if(uid!==this.s.owner)throw Error("إدارة صلاحيات المساعدين متاحة للمالك فقط.");
    id=this.helperId(id);
    if(!validScope(scope)||!Object.hasOwn(this.s.collections,scope))throw Error("المجموعة لم تعد موجودة. افتح مجموعات المساعد مجددًا.");
    if((this.s.adminVersions[id]??1)!==revision){this.helperGroups(uid,id,page,edit);return;}
    const scopes=new Set(this.s.adminScopes[id]??[]);
    if(allowed)scopes.add(scope);else scopes.delete(scope);
    this.s.adminScopes[id]=[...scopes];this.s.adminVersions[id]=this.nextHelperVersion(revision);
    this.clear(id);delete this.s.pages[`${id}:${id}`];
    const selected=this.s.selections[id];
    if(selected&&this.canManage(id,selected.scope))this.s.selections[id]={...selected,token:selectionToken()};
    else delete this.s.selections[id];
    this.audit(uid,allowed?"allow_helper_group":"deny_helper_group",{helper:id,scope});
    this.helperGroups(uid,id,page,edit);
  }
  callback(q) {
    if(isReplyOnlyGroup(this.s,q.message?.chat)){this.q('answerCallbackQuery',{callback_query_id:q.id});return;}
    if(this.management().callback(q))return;
    const uid=q.from?.id,m=q.message;
    if(uid&&m?.chat?.type==="private"&&m.chat.id===uid&&/^guides:[a-z-]+:\d+$/.test(String(q.data??""))) {
      const [,category,page]=q.data.split(":");
      this.q("answerCallbackQuery",{callback_query_id:q.id});this.guides(uid,category,Number(page),m.message_id);return;
    }
    if(uid&&m?.chat?.type==="private"&&m.chat.id===uid&&/^guide:\d+$/.test(String(q.data??""))) {
      this.q("answerCallbackQuery",{callback_query_id:q.id});this.guide(uid,Number(q.data.split(":")[1]),m.message_id);return;
    }
    if(!uid||m?.chat?.type!=="private"||m.chat.id!==uid||!this.admin(uid)){this.q("answerCallbackQuery",{callback_query_id:q.id,text:"ليس لديك صلاحية لهذه العملية.",show_alert:true});return;}
    if(uid!==this.s.owner&&q.from.first_name)this.s.admins[uid]=helperName(q.from);
    this.q("answerCallbackQuery",{callback_query_id:q.id});let raw=String(q.data??""),bound=false;
    if(raw.startsWith("c:")) {
      const [,token,...parts]=raw.split(":"),c=this.context(uid);raw=parts.join(":");
      if(!c||token!==c.token){this.panel(uid,"هذه اللوحة تخص اختيارًا سابقًا. افتح لوحة المجموعة الحالية قبل التعديل.",[BACK],m.message_id);return;}bound=true;
    }
    const p=raw.split(":"),a=p[0],edit=m.message_id;
    if(OWNER_ACTIONS.has(a)&&uid!==this.s.owner){this.panel(uid,"هذه العملية متاحة لمالك هضبة فقط.",[BACK],edit);return;}
    if(GROUP_ACTIONS.has(a)&&!bound){this.panel(uid,"هذه اللوحة قديمة أو لم تحدد مجموعة. اختر المجموعة من لوحة الإدارة أولًا.",[[["🗂 اختيار المجموعة","groups:0"]],BACK],edit);return;}
    try{this.dispatch(a,p,uid,edit,{...m,from:q.from});}catch(e){this.panel(uid,e.message||"هذا الزر قديم أو غير صالح.",[BACK],edit);}
  }
  dispatch(a,p,uid,edit,m) {
    if(!this.admin(uid))throw Error("ليس لديك صلاحية لهذه العملية.");
    if(OWNER_ACTIONS.has(a)&&uid!==this.s.owner)throw Error("هذه العملية متاحة لمالك هضبة فقط.");
    const scope=GROUP_ACTIONS.has(a)?this.requireScope(uid):this.context(uid)?.scope;
    if(APPOINTMENT_ACTIONS.has(a)){this.appointments().dispatch(a,p,uid,edit,m);return;}
    if(MENU_ACTIONS.has(a)){new MenuEditor(this).dispatch(a,p,uid,edit,m);return;}
    if(MEDIA_ACTIONS.has(a)){this.media().dispatch(a,p,uid,edit,m);return;}
    if(MANAGEMENT_ACTIONS.has(a)){this.management().dispatch(a,p,uid,edit);return;}
    if(a==='groupenable'){
      if(scope===PRIVATE_SCOPE||!['on','off'].includes(p[1]))throw Error('اختر مجموعة من لوحة الخاص أولًا.');
      const active=Object.hasOwn(this.s.groups,scope),enabled=p[1]==='on';
      if(active!==enabled){
        if(enabled)this.s.groups[scope]=this.title(scope);else{delete this.s.groups[scope];this.management().invalidateScope(scope);}
        this.audit(uid,enabled?'connect_private':'disconnect_private',scope);
      }
      this.home(uid,edit);return;
    }
    if(a==="alerts"){this.alerts(uid,edit);return;}
    if(a==="alertset"){if(!["on","off"].includes(p[1]))throw Error("خيار إشعار غير صالح.");this.s.notifyHelperAdds=p[1]==="on";this.audit(uid,"helper_notifications",this.s.notifyHelperAdds);this.alerts(uid,edit);return;}
    if(a==="added") {const b=this.s.buttons.find(b=>b.id===numeric(p[1]));if(!b)throw Error("حُذف هذا الرد؛ افتح قائمة المجموعة لمراجعة الردود الحالية.");this.show(uid,b);this.panel(uid,`👁 ${b.label}\n📍 ${this.title(b.scope)}\nهذه أحدث نسخة محفوظة من الرد.`,[[["📍 فتح لوحة المجموعة",`select:${b.scope}`]],BACK],edit);return;}
    if(a==="home")this.home(uid,edit);
    else if(a==="groups"){this.clear(uid);this.groups(uid,p[1]===undefined?0:numeric(p[1]),edit);}
    else if(a==="select")this.select(uid,p[1],edit);
    else if(a==="add")this.replyPrompt(uid,'new_label',{},edit);
    else if(a==='replyback'||a==='replykeep'){
      const s=this.s.sessions[uid],d=s?.data;
      if(!s||s.expires<this.now||d.scope!==scope||d.token!==this.context(uid)?.token||d.backNonce!==p[1]||p.length!==2)throw Error('هذا الخيار قديم. استخدم آخر رسالة للمسودة.');
      if(a==='replykeep'){
        if(s.step!=='new_label'||!d.label)throw Error('أرسل اسم الزر أولًا.');
        if(this.sorted(false,scope).some(b=>b.key===normalize(d.label)))throw Error('أضيف زر بهذا الاسم؛ أرسل اسمًا مختلفًا.');
        this.replyPrompt(uid,'new_body',d,edit);
      }else if(s.step==='new_body')this.replyPrompt(uid,'new_label',d,edit);
      else if(['edit_body','edit_label','edit_links'].includes(s.step)){this.clear(uid);this.detail(uid,d.id,edit);}
      else throw Error('أنت في أول خطوة. أرسل اسم الزر أو أبقِ الاسم الحالي.');
    }
    else if(a==="list"){this.clear(uid);this.list(uid,numeric(p[1]),edit);}
    else if(a==="button"){this.clear(uid);this.detail(uid,numeric(p[1]),edit);}
    else if(["label","body","links"].includes(a)) {
      const id=numeric(p[1]),revision=numeric(p[2]),b=this.button(id,scope);if(!b||b.revision!==revision){this.detail(uid,id,edit);return;}
      if(a==='body'){this.replyPrompt(uid,'edit_body',{id,revision},edit);return;}
      const backNonce=selectionToken();this.session(uid,"edit_"+a,{id,revision,backNonce});
      if(a==="links") {
        const source=buttonsToSource(b.inlineKeyboard),text=`📍 ${this.title(scope)}\nأرسل أسطر أزرار الروابط الجديدة، ومعها ترتيب الصفوف إن رغبت:\n(عنوان الزر|https://example.com|أخضر)\n[صف:1]\n\nهذا المحرر يغيّر الأزرار فقط ويحفظ نص الرد وصورته.`;
        this.panel(uid,text+(source&&source.length<2200?"\n\nالصيغة الحالية:\n"+source:""),[[["📖 شرح الأزرار","guide:1"]],[["🗑 إزالة أزرار الروابط",`clearlinks:${id}:${revision}`]],[['↩️ ارجع خطوة',`replyback:${backNonce}`]],BACK],edit);
      } else this.panel(uid,`📍 ${this.title(scope)}\nأرسل الاسم الجديد للزر.`,[[['↩️ ارجع خطوة',`replyback:${backNonce}`]],BACK],edit);
    } else if(a==="clearlinks") {
      const b=this.button(numeric(p[1]),scope);if(b?.revision===numeric(p[2])){delete b.inlineKeyboard;b.revision++;this.change(uid,"clear_links",b.id);}
      this.clear(uid);this.detail(uid,p[1],edit);
    } else if(a==="show")this.show(uid,this.button(numeric(p[1]),scope));
    else if(a==="toggle") {const b=this.button(numeric(p[1]),scope);if(b?.revision===numeric(p[2])){b.enabled=!b.enabled;b.revision++;this.change(uid,"toggle",b.id);}this.detail(uid,p[1],edit);}
    else if(a==="move") {
      const id=numeric(p[1]),direction=numeric(p[2]),revision=numeric(p[3]),all=this.sorted(false,scope),i=all.findIndex(b=>b.id===id&&b.revision===revision);
      if([-1,1].includes(direction)&&i>=0&&all[i+direction]){const b=all[i],other=all[i+direction];[b.position,other.position]=[other.position,b.position];b.revision++;other.revision++;this.change(uid,"move",id);}this.detail(uid,id,edit);
    } else if(a==="askdelete") {
      const b=this.button(numeric(p[1]),scope);if(!b||b.revision!==numeric(p[2])){this.detail(uid,p[1],edit);return;}
      this.panel(uid,`حذف «${b.label}» وردّه من ${this.title(scope)}؟`,[[["🗑 نعم، احذف",`delete:${b.id}:${b.revision}`]],[["إلغاء",`button:${b.id}`]]],edit);
    } else if(a==="delete") {
      const b=this.button(numeric(p[1]),scope);if(!b||b.revision!==numeric(p[2])){this.panel(uid,"تغير الزر منذ فتح التأكيد. راجعه قبل الحذف.",[[["عرض الزر",`button:${p[1]}`]],BACK],edit);return;}
      this.s.buttons=this.s.buttons.filter(v=>v.id!==b.id);delete this.s.counts[b.id];this.change(uid,"delete",b.id);this.list(uid,0,edit);
    } else if(a==="preview"){this.clear(uid);this.menu({...m,from:{id:uid}});}
    else if(a==="stats") {
      const buttonClicks=id=>usageCount(id,this.s.counts,this.config.fastCounts),all=this.sorted(false,scope).filter(b=>!isMenuDivider(b)),rows=[...all].sort((a,b)=>buttonClicks(b.id)-buttonClicks(a.id)).slice(0,40),total=all.reduce((n,b)=>n+buttonClicks(b.id),0);
      this.panel(uid,`📍 ${this.title(scope)}\n📊 الطلبات التي جُهز ردّها: ${total}\n`+rows.map(b=>`${b.label}: ${buttonClicks(b.id)}`).join("\n"),[BACK],edit);
    } else if(a==="admins") {
      this.clear(uid);const rows=Object.entries(this.s.admins).map(([id,name])=>[[`👤 ${name.slice(0,25)} • ${this.collectionEntries(Number(id)).length} قوائم`,`helper:${id}`]]);
      this.panel(uid,"👥 المساعدون\nالمساعد يدير المجموعات التي تحددها له فقط. المساعد الجديد يبدأ دون مجموعات مسموح بها.\nاختر اسم مساعد لتحديد مجموعاته أو سحب صلاحياته.",[[["➕ إضافة مساعد","addadmin"]],...rows,BACK],edit);
    } else if(a==="helper")this.helper(uid,numeric(p[1]),edit);
    else if(a==="helpergroups")this.helperGroups(uid,numeric(p[1]),numeric(p[2]),edit);
    else if(["allow","deny"].includes(a))this.setHelperScope(uid,numeric(p[1]),p[2],a==="allow",numeric(p[3]),numeric(p[4]),edit);
    else if(a==="addadmin"){this.session(uid,"admin_id");this.panel(uid,"اطلب من المساعد فتح هضبة وإرسال /id، ثم أرسل رقمه هنا.\nاستخدم رقم الحساب، وليس @اسم المستخدم. بعد إضافته تحدد المجموعات المسموح له بإدارتها.",[BACK],edit);}
    else if(a==="removeadmin")this.panel(uid,`إلغاء صلاحية المساعد ${numeric(p[1])}؟`,[[["نعم، ألغِ الصلاحية",`unadmin:${p[1]}`]],[["إلغاء","admins"]]],edit);
    else if(a==="unadmin") {
      const id=numeric(p[1]);if(id===this.s.owner)throw Error("لا يمكن إلغاء صلاحيات المالك.");delete this.s.admins[id];delete this.s.adminScopes[id];delete this.s.adminVersions[id];this.clear(id);delete this.s.selections[id];delete this.s.pages[`${id}:${id}`];this.audit(uid,"remove_admin",id);
      this.panel(uid,"تم إلغاء صلاحية المساعد.",[[["المساعدون","admins"]],BACK],edit);
    } else if(a==="refresh") {
      const first=this.publish(uid,scope);this.panel(uid,this.publicationNotice(first),[BACK],edit);
    } else if(a==="copy"){this.clear(uid);this.groups(uid,p[1]===undefined?0:numeric(p[1]),edit,true);}
    else if(a==="copyfrom") {
      const source=p[1];if(!this.canManage(uid,source)||source===scope)throw Error("اختر قائمة مصدر أخرى مسموحًا لك بإدارتها.");
      const keys=new Set(this.sorted(false,scope).map(b=>b.key)),all=this.sorted(false,source),add=all.filter(b=>!keys.has(b.key));
      if(!add.length)throw Error("لا توجد أسماء جديدة لنسخها؛ كل الأزرار موجودة في الوجهة أو المصدر فارغ.");
      if(this.s.buttons.length+add.length>MAX_BUTTONS)throw Error("النسخ يتجاوز الحد الإجمالي: 50000 زر.");
      const nonce=selectionToken();this.session(uid,"copy_review",{source,sourceRevision:this.s.collections[source].revision,revision:this.s.collections[scope].revision,nonce});
      this.panel(uid,`📋 من: ${this.title(source)}\nإلى: ${this.title(scope)}\nسيُضاف ${add.length} رد مستقل. ستُتخطى ${all.length-add.length} أسماء موجودة دون استبدالها.\nالنسخ يحفظ الصور والتنسيق وأزرار الروابط وألوانها.`,[[["📋 تأكيد النسخ",`copyapply:${nonce}`]],BACK],edit);
    } else if(a==="copyapply") {
      const session=this.s.sessions[uid],data=session?.data;
      if(session?.step!=="copy_review"||session.expires<this.now||data.nonce!==p[1]||data.scope!==scope||data.token!==this.context(uid).token)throw Error("هذا التأكيد قديم. ابدأ النسخ مجددًا.");
      if(!this.canManage(uid,data.source))throw Error("لم تعد لديك صلاحية للنسخ من القائمة المصدر.");
      if(this.s.collections[scope].revision!==data.revision||this.s.collections[data.source]?.revision!==data.sourceRevision)throw Error("تغيرت إحدى القائمتين منذ المعاينة. افتح النسخ مجددًا لمراجعة العدد.");
      const keys=new Set(this.sorted(false,scope).map(b=>b.key)),add=this.sorted(false,data.source).filter(b=>!keys.has(b.key));
      if(this.s.buttons.length+add.length>MAX_BUTTONS)throw Error("النسخ يتجاوز الحد الإجمالي: 50000 زر.");
      const merged=mergeSections(add,this.s.collections[data.source].sections,this.s.collections[scope].sections);if(merged.sections.length)this.s.collections[scope].sections=merged.sections;
      const created=merged.buttons.map(b=>this.insert(b.label,{method:b.method,payload:b.payload,...(b.inlineKeyboard?{inlineKeyboard:b.inlineKeyboard}:{}),...buttonMenuFields(b),...(b.sectionId!==undefined?{sectionId:b.sectionId}:{})},b.enabled,scope));
      this.clear(uid);this.change(uid,"copy",{source:data.source,count:add.length});this.panel(uid,`تم نسخ ${add.length} رد إلى ${this.title(scope)} ✅\nكل نسخة مستقلة؛ يمكنك تعديلها هنا ثم إرسال /menu في هذه المجموعة.`,[BACK],edit);
      this.notifyAdd(uid,m?.from,created,scope);
    } else if(a==="backup")this.export(uid,"hadaba-backup.json",[scope]);
    else if(a==="backupall")this.export(uid,"hadaba-all-groups.json",this.collectionEntries(uid));
    else if(a==="restore") {
      this.session(uid,"restore_file");this.panel(uid,`📍 الاستعادة إلى: ${this.title(scope)}\nأرسل ملف JSON صادرًا من هضبة. إذا احتوى عدة قوائم، ستختار واحدة منها.\nستُستبدل ردود هذه القائمة وحدها بعد مراجعة العدد والتأكيد. القوائم الأخرى والمساعدون والربط لا تتغير.`,[BACK],edit);
    } else if(a==="restorepick") {
      const session=this.s.sessions[uid];if(session?.step!=="restore_choose"||session.expires<this.now||session.data.nonce!==p[2]||session.data.scope!==scope||session.data.token!==this.context(uid).token)throw Error("هذا الاختيار قديم. ابدأ الاستعادة مجددًا.");
      const index=numeric(p[1]),collection=session.data.collections[index];if(!collection)throw Error("القائمة غير موجودة في النسخة.");
      this.reviewRestore(uid,collection,session.data.revision,edit);
    } else if(a==="restoreapply") {
      const session=this.s.sessions[uid],data=session?.data;
      if(session?.step!=="restore_review"||session.expires<this.now||data.nonce!==p[1]||data.scope!==scope||data.token!==this.context(uid).token)throw Error("هذا التأكيد قديم. ابدأ الاستعادة مجددًا.");
      if(this.s.collections[scope].revision!==data.revision)throw Error("تغيرت ردود هذه القائمة منذ مراجعة النسخة. ابدأ الاستعادة مجددًا حتى تحفظ تعديلات الفريق.");
      const existing=this.sorted(false,scope);if(this.s.buttons.length-existing.length+data.buttons.length>MAX_BUTTONS)throw Error("الاستعادة تتجاوز الحد الإجمالي: 50000 زر.");
      this.export(uid,"hadaba-before-restore.json",[scope]);const ids=new Set(existing.map(b=>b.id));this.s.buttons=this.s.buttons.filter(b=>b.scope!==scope);for(const id of ids)delete this.s.counts[id];
      for(const b of data.buttons)this.insert(b.label,{method:b.method,payload:b.payload,...(b.inlineKeyboard?{inlineKeyboard:b.inlineKeyboard}:{}),...buttonMenuFields(b),...(b.sectionId!==undefined?{sectionId:b.sectionId}:{})},b.enabled,scope);
      if(data.sections?.length)this.s.collections[scope].sections=validateSections(data.sections);else delete this.s.collections[scope].sections;
      if(typeof data.autoSortPopular==='boolean')this.s.collections[scope].autoSortPopular=data.autoSortPopular;else delete this.s.collections[scope].autoSortPopular;
      this.s.collections[scope].columns=data.columns;if(data.menuLayout)this.s.collections[scope].menuLayout=validateMenuLayout(data.menuLayout);else delete this.s.collections[scope].menuLayout;delete this.s.collections[scope].previousOrder;delete this.s.collections[scope].previousMenuLayout;if(scope===PRIVATE_SCOPE)this.s.columns=data.columns;this.clear(uid);this.change(uid,"restore",data.buttons.length);
      this.panel(uid,`تمت استعادة ${data.buttons.length} رد إلى ${this.title(scope)} ✅\nأرسلت نسخة المحتوى السابق. أرسل /menu في هذه المجموعة لتحديث أزرارها.`,[BACK],edit);
    } else throw Error("هذا الزر قديم أو غير صالح.");
  }
  insert(label,response,enabled=true,scope=PRIVATE_SCOPE) {
    const {forwardedImport,...content}=response;
    const b={id:this.s.nextId++,scope,label,key:normalize(label),...structuredClone(content),enabled,position:Math.max(-1,...this.sorted(false,scope).map(b=>b.position))+1,revision:1};this.s.buttons.push(b);return b;
  }
  input(m,session) {
    const uid=m.from.id,{step,data}=session;
    if((step==="admin_id"||step.startsWith("restore_")||step.startsWith('management_'))&&uid!==this.s.owner){this.clear(uid);return;}
    if(/^(new_|edit_|copy_|restore_|layout_|order_|link_|section_|event_|management_)/.test(step)&&(!this.canManage(uid,data.scope)||data.scope!==this.context(uid)?.scope||data.token!==this.context(uid)?.token)){this.clear(uid);this.respond(m,"تغير اختيار المجموعة أو صلاحياتك. ابدأ من لوحة إحدى مجموعاتك المسموح بها.");return;}
    const scope=data.scope;
    try {
      if(this.management().input(m,session))return;
      if(this.media().input(m,session))return;
      if(this.appointments().input(m,session))return;
      if(new MenuEditor(this).input(m,session))return;
      if(["new_label","edit_label"].includes(step)) {
        if(typeof m.text!=="string")throw Error("أرسل اسم الزر كنص.");
        const named=takeCustomIcon(m.text,m.entities),label=validateLabel(named.text);if(this.sorted(false,scope).some(b=>b.key===normalize(label)&&(step==="new_label"||b.id!==data.id)))throw Error("يوجد زر بهذا الاسم في هذه القائمة. اختر اسمًا مختلفًا.");
        if(step==="new_label") {
          if(this.s.buttons.length>=MAX_BUTTONS)throw Error("الحد الإجمالي 50000 زر.");this.replyPrompt(uid,'new_body',{...data,label,...(named.icon?{menuIcon:named.icon}:{})});
        } else {
          const b=this.button(data.id,scope);if(b?.revision===data.revision){b.label=label;b.key=normalize(label);if(named.icon)b.menuIcon=named.icon;b.revision++;this.change(uid,"edit",b.id);}else this.panel(uid,"عدّل مساعد آخر هذا الزر. افتحه مجددًا لتجنب استبدال تعديله.",[BACK]);this.clear(uid);this.detail(uid,data.id);
        }
      } else if(["new_body","edit_body"].includes(step)) {
        this.saveResponse(m,session,responseFromMessage(m));
      } else if(step==="edit_links") {
        const b=this.button(data.id,scope);
        if(b?.revision!==data.revision){this.clear(uid);this.respond(m,"تغير الرد منذ فتح المحرر. افتحه مجددًا لتجنب استبدال تعديل آخر.");this.detail(uid,data.id);return;}
        if(typeof m.text!=="string")throw Error("أرسل أزرار الروابط كنص. النص والصورة يُعدّلان من «تغيير الرد».");
        b.inlineKeyboard=parseButtonEditor(m.text,m.entities);b.revision++;this.change(uid,"edit_links",b.id);this.clear(uid);this.respond(m,"تم تحديث أزرار الروابط ✅ وهذه معاينة الرد:");this.show(uid,b);this.detail(uid,b.id);
      } else if(step==="admin_id") {
        const text=(m.text??"").trim();if(!/^\d+$/.test(text))throw Error("أرسل رقم حساب المساعد كما يظهر في /id.");const id=numeric(text);if(id<=0||id===this.s.owner)throw Error("أرسل رقمًا موجبًا مختلفًا عن رقم المالك.");
        if(!this.s.admins[id]&&Object.keys(this.s.admins).length>=50)throw Error("الحد 50 مساعدًا.");this.s.admins[id]??=`مساعد ${id}`;this.s.adminScopes[id]??=[];this.s.adminVersions[id]??=this.nextHelperVersion();this.audit(uid,"add_admin",id);this.clear(uid);this.respond(m,`المساعد ${id} مسجل ✅\nحدد الآن المجموعات المسموح له بإدارتها من الأزرار التالية. يبدأ المساعد الجديد دون صلاحيات لأي مجموعة.`);this.helperGroups(uid,id);
      } else if(step==="restore_file") {
        if(!m.document||m.document.file_size>MAX_BACKUP_BYTES)throw Error("أرسل ملف JSON لا يتجاوز 16 ميغابايت.");
        const jobKey=crypto.randomUUID();this.session(uid,"restore_reading",{jobKey,revision:this.s.collections[scope].revision});this.respond(m,"أفحص النسخة قبل عرض تأكيد الاستعادة.");this.q("__import",{user_id:uid,file_id:m.document.file_id,jobKey});
      } else this.respond(m,"انتظر نتيجة الفحص أو اختر التأكيد، أو أرسل /cancel للإلغاء.");
    } catch(e){this.respond(m,e.message);}
  }
  saveResponse(m,session,response) {
    const uid=m.from.id,{step,data}=session,scope=data.scope;let id;
    if(!this.canManage(uid,scope)||scope!==this.context(uid)?.scope||data.token!==this.context(uid)?.token)throw Error('تغيرت المجموعة أو صلاحياتك. افتح محرر الرد من جديد.');
    if(step==='new_body'){
      if(this.s.buttons.length>=MAX_BUTTONS)throw Error('الحد الإجمالي 50000 زر.');if(this.sorted(false,scope).some(b=>b.key===normalize(data.label)))throw Error('أضاف مساعد آخر زرًا بهذا الاسم في هذه القائمة. اختر اسمًا مختلفًا.');
      id=this.insert(data.label,{...response,...(data.menuIcon?{menuIcon:data.menuIcon}:{})},true,scope).id;this.change(uid,'create',id);
    }else{
      const b=this.button(data.id,scope);id=data.id;
      if(b?.revision!==data.revision){this.clear(uid);this.panel(uid,'عدّل مساعد آخر هذا الزر. افتحه مجددًا لتجنب استبدال تعديله.',[BACK]);this.detail(uid,id);return;}
      b.method=response.method;b.payload=response.payload;if(response.inlineKeyboard)b.inlineKeyboard=response.inlineKeyboard;b.revision++;this.change(uid,'edit',id);
    }
    this.clear(uid);this.respond(m,`تم حفظ الرد في ${this.title(scope)} ✅ وهذه معاينته:`+forwardedNotice(response.forwardedImport));this.show(uid,this.button(id,scope));this.detail(uid,id);
    if(step==='new_body')this.notifyAdd(uid,m.from,[this.button(id,scope)],scope);
  }
  export(uid,filename="hadaba-backup.json",scopes=[this.requireScope(uid)]) {
    if(uid!==this.s.owner)throw Error("النسخ الاحتياطية متاحة للمالك فقط.");
    const collections=scopes.map(scope=>({scope,title:this.title(scope),columns:this.s.collections[scope].columns,...(this.s.collections[scope].autoSortPopular!==undefined?{autoSortPopular:this.s.collections[scope].autoSortPopular}:{}),...(this.s.collections[scope].menuLayout?{menuLayout:this.s.collections[scope].menuLayout}:{}),...(this.s.collections[scope].sections?.length?{sections:this.s.collections[scope].sections}:{}),buttons:this.sorted(false,scope).map(b=>({label:b.label,method:b.method,payload:b.payload,enabled:b.enabled,...(b.inlineKeyboard?.length?{inlineKeyboard:b.inlineKeyboard}:{}),...buttonMenuFields(b),...(b.sectionId!==undefined?{sectionId:b.sectionId}:{})}))}));
    this.q("sendDocument",{chat_id:uid,__document:JSON.stringify({schema_version:2,collections},null,2),__filename:filename,caption:collections.length===1?`نسخة مستقلة: ${this.title(scopes[0])}. تشمل الردود والصور وأزرار الروابط وألوانها.`:"نسخة جميع القوائم، منفصلة بأسماء المجموعات. عند الاستعادة تختار قائمة مصدر ووجهة؛ مراجع الوسائط تعمل مع البوت نفسه."});
  }
  reviewRestore(uid,collection,revision,edit) {
    const scope=this.requireScope(uid),nonce=crypto.randomUUID().replaceAll("-","");
    this.session(uid,"restore_review",{...collection,revision,nonce});
    this.panel(uid,`📍 الوجهة: ${this.title(scope)}\nالمصدر: ${collection.title??"نسخة هضبة القديمة"}\nعدد الردود في النسخة: ${collection.buttons.length}\nتأكيد الاستعادة يستبدل ردود الوجهة وحدها ويحفظ نسخة محتواها السابق.`,[[["♻️ تأكيد الاستعادة",`restoreapply:${nonce}`]],BACK],edit);
  }
  prepareRestore(uid,jobKey,raw,error) {
    const session=this.s.sessions[uid],context=this.context(uid);
    if(uid!==this.s.owner||session?.step!=="restore_reading"||session.expires<this.now||session.data.jobKey!==jobKey||session.data.scope!==context?.scope||session.data.token!==context?.token)return this.plan();
    try {
      if(error)throw Error(error);const backup=validateBackup(raw),collections=backup.collections??[{...backup,title:"نسخة هضبة القديمة"}];
      if(collections.length===1)this.reviewRestore(uid,collections[0],session.data.revision);
      else {
        const nonce=selectionToken();this.session(uid,"restore_choose",{collections,revision:session.data.revision,nonce});
        this.panel(uid,`📍 الوجهة: ${this.title(context.scope)}\nاختر قائمة واحدة من النسخة لاستعادتها هنا. القوائم الأخرى لن تُستبدل.`,[...collections.map((c,i)=>[[`${c.title.slice(0,35)} (${c.buttons.length})`,`restorepick:${i}:${nonce}`]]),BACK]);
      }
    } catch(e){this.session(uid,"restore_file");this.panel(uid,e.message,[BACK]);}
    return this.plan();
  }
  migrate(oldId,newId) {
    const old=String(oldId),next=String(newId);if(old===next)return;this.management().migrate(old,next);if(!this.s.collections[old])return;
    const source=this.s.collections[old],keys=new Set(this.sorted(false,next).map(b=>b.key));
    for(const b of this.sorted(false,old)) {
      if(keys.has(b.key)){let i=2,label;do{label=b.label.slice(0,43)+` (منقول ${i++})`;}while(keys.has(normalize(label)));b.label=label;b.key=normalize(label);}
      keys.add(b.key);b.scope=next;b.revision++;
    }
    this.s.collections[next]={...source,revision:Math.max(source.revision,this.s.collections[next]?.revision??0)+1};delete this.s.collections[old];
    if(this.s.groups[old]){this.s.groups[next]=this.s.groups[old];delete this.s.groups[old];}
    for(const [uid,scopes] of Object.entries(this.s.adminScopes))if(Array.isArray(scopes)&&scopes.includes(old)) {
      this.s.adminScopes[uid]=[...new Set(scopes.map(scope=>scope===old?next:scope))];
      this.s.adminVersions[uid]=this.nextHelperVersion(this.s.adminVersions[uid]??1);this.clear(uid);
    }
    for(const [uid,c] of Object.entries(this.s.selections))if(c.scope===old){this.s.selections[uid]={scope:next,token:selectionToken()};this.clear(uid);}
    for(const [key,value] of Object.entries(this.s.pages))if(key.startsWith(old+":")||value.scope===old)delete this.s.pages[key];
    this.audit(this.s.owner,"migrate_group",{old,next});
  }
}

// force-deploy-1793402045998

// force-reset-1793402292587

// fix-buttons-1793402707850
