import {selectionToken} from './hadaba-groups.js';
import {structuredClone,TextEncoder} from './portable.js';
import {currentMenu,validateMenuLayout,menuGrid,menuItems,menuMatch,keyboardVisibility,PRESETS,alphabetize,shapeLinks,popularSort,applyMenuOrder,POPULAR_AUTO_LABEL,formatPopularSummary} from './hadaba-menu.js';
import {validateInlineKeyboard} from './hadaba-rich.js';
import {isForwardedMessage} from './forwarded-replies.js';

export const PREVIEW_NEXT='⬅️ الصفحة التالية',PREVIEW_PREV='➡️ الصفحة السابقة';
export function managementMenuIntent(state,m,scope){
 if(typeof m.text!=='string'||isForwardedMessage(m))return null;
 const text=m.text.trim();if(text===PREVIEW_NEXT||text===PREVIEW_PREV)return {kind:'page',delta:text===PREVIEW_NEXT?1:-1};
 const all=state.buttons.filter(b=>b.scope===scope&&b.enabled).sort((a,b)=>a.position-b.position||a.id-b.id),button=menuMatch(text,all,currentMenu(state.collections[scope]));
 return button?{kind:'reply',id:button.id}:null;
}

const keyOf=(m)=>m.chat.id+':'+m.from.id;
const previewPageKey=m=>'management:'+m.chat.id;
const COLORS={default:'🔘 رمادي (اللون الأصلي)',danger:'🔴 أحمر',success:'🟢 أخضر',primary:'🔵 أزرق',cycle:'🌈 متناوبة'};
const expired='انتهت جلسة التعديل أو تخص عضوًا آخر. أرسل /edit لفتح خياراتك.';
const conflict='تغيرت الأزرار أو الرد بواسطة عضو آخر. راجع المعاينة الجديدة ثم اختر التعديل مجددًا.';
const pair=(items)=>{const rows=[];for(let i=0;i<items.length;i+=2)rows.push(items.slice(i,i+2));return rows;};
const BACK_PHASES=new Set(['reply_list','rename_list','rename','menu_colors','menu_color','menu_pick','menu_shapes','manual_order','reply','link_options','link_pick','link_color','link_shapes','body','body_files','body_review','visibility','delete_pick','delete_review','link_delete_pick']);
const EDITABLE_PICKERS=new Set(['visibility','delete_pick','delete_review','menu_pick','link_pick','link_delete_pick','reply_list','rename_list','manual_order']);
const STAGED_PICKERS=new Set(['visibility','menu_pick','link_pick','link_delete_pick','delete_pick','manual_order']);
const isStagedPick=(phase,action)=>phase==='manual_order'&&action==='order_pick'||['menu_pick','link_pick'].includes(phase)&&action==='toggle'||phase==='delete_pick'&&action==='delete_toggle'||phase==='link_delete_pick'&&action==='ld_toggle'||phase==='visibility'&&action==='vis_toggle';
export class ManagementEditor {
 constructor(manager){this.mg=manager;this.e=manager.e;this.h=manager.h;}
 data(m){return this.e.s.managementEditors?.[keyOf(m)];}
 valid(m,b){const d=this.data(m);return d&&d.expires>=this.e.now&&d.bindingNonce===b.nonce&&d.scope===b.scope?d:null;}
 create(m,b,id){
  const e=this.e;e.s.managementEditors??={};
  if(!this.data(m)&&Object.keys(e.s.managementEditors).length>=200)throw Error('أكمل جلسة تعديل سابقة أو انتظر انتهاءها.');
  const d={chatId:m.chat.id,uid:m.from.id,scope:b.scope,bindingNonce:b.nonce,nonce:selectionToken(),...(id?{id}:{}),view:0,expires:e.now+900000,phase:'idle'};
  d.verifiedAt=e.s.managementAuthCache?.[keyOf(m)]?.verifiedAt;e.s.managementEditors[keyOf(m)]=d;return d;
 }
 begin(m,b,button){
  const d=this.create(m,b,button.id);d.afterSave=true;this.answer(m,d);this.remember(m,d,button.id);
  this.controls(m,d,'saved_more','تم حفظ الرد ✅\nباقي شيء نسويه؟ 👇',[[['✅ مضبوط، سوِّ ريفرش','finish']],[['🎨 أبي أغير ألوان الأزرار','menu_colors']],[['🧩 أبي أغير شكل أو ترتيب الأزرار','menu_shapes']],[['✏️ أبي أعدل على الجواب','reply']],[['➕ أبي أضيف زر ثاني','add_another']]]);
 }
 nextReply(m,d,notice){this.panel(m,d,'next_reply',notice+'\n\nوش تبي تسوي بعد؟ 👇',[[['➕ أبي أضيف رد ثاني','add_another']],[['✅ خلاص خلصت','done']]]);}
 remember(m,d,id){const previous=this.e.s.pages[keyOf(m)],shared=this.e.s.pages[previewPageKey(m)];this.e.s.pages[keyOf(m)]={...(previous?.scope===d.scope?previous:{}),scope:d.scope,page:shared?.scope===d.scope?shared.page:0,lastButton:id,expires:this.e.now+86400000};}
 open(m,b){
  const old=this.valid(m,b),page=this.e.s.pages[keyOf(m)],recent=page?.scope===b.scope?page.lastButton:undefined;
  const id=[recent,old?.id].find(id=>this.e.button(id,b.scope)),d=this.create(m,b,id);d.replyPickerOnHome=true;this.root(m,d);
 }
 focus(d){const b=this.e.button(d.id,d.scope);if(!b)throw Error('اختر الرد الذي تريد تعديله من أزرار المجموعة، ثم أرسل /edit.');return b;}
 fresh(d,target='menu'){
  if(target==='menu'?this.e.s.collections[d.scope].revision!==d.collectionRevision:this.focus(d).revision!==d.replyRevision)throw Error(conflict);
 }
 view(d,phase){
  // A staged selection is one interaction generation. Repainting its checkboxes
  // must not invalidate a second genuine tap still visible on the same picker.
  const samePicker=STAGED_PICKERS.has(phase)&&d.phase===phase&&d.stableView===d.view;
  if(d.phase!==phase)d.phaseView=d.view+1;else if(!Number.isSafeInteger(d.phaseView))d.phaseView=d.pickerView??d.view;
  d.view++;d.phase=phase;
  if(STAGED_PICKERS.has(phase)){if(!samePicker)d.pickerView=d.view;d.stableView=d.view;}else{delete d.stableView;delete d.pickerView;}
  d.expires=this.e.now+900000;d.collectionRevision=this.e.s.collections[d.scope].revision;d.replyRevision=this.e.button(d.id,d.scope)?.revision??0;
 }
 selection(d,field,arg,exists){
  const match=String(arg).match(/^(0|[1-9]\d*)~([01])$/),raw=match?match[1]:String(arg),id=Number(raw);
  if(!Number.isSafeInteger(id)||id<0||String(id)!==raw||!exists(id))throw Error('اختر زرًا من القائمة المعروضة.');
  d[field]??=[];
  if(!match){
   d.selectionEvents??={};const key=field+':'+id+':legacy',view=this.inputView??d.view;
   if((d.selectionEvents[key]??-1)>=view)return false;d.selectionEvents[key]=view;
   delete d.stableView;d[field]=d[field].includes(id)?d[field].filter(v=>v!==id):[...d[field],id];return true;
  }
  d.selectionEvents??={};const key=field+':'+id,event=this.e.updateId;
  if((d.selectionEvents[key]??-1)>=event)return false;
  d.selectionEvents[key]=event;const wanted=match[2]==='1';if(d[field].includes(id)===wanted)return false;
  d[field]=wanted?[...d[field],id]:d[field].filter(v=>v!==id);return true;
 }
 cb(d,action,arg){
  const generation=isStagedPick(d.phase,action)&&Number.isSafeInteger(d.pickerView)?d.pickerView:d.view;
  const data=`mg:ed:${d.nonce}:${d.uid}:${generation}:${action}`+(arg===undefined?'':':'+arg);
  if(new TextEncoder().encode(data).length>64)throw Error('تعذر عرض هذا الخيار. افتح المعاينة مجددًا.');return data;
 }
 button(d,text,action,arg,extra={}){return {text,callback_data:this.cb(d,action,arg),...extra};}
 send(m,d,text,rows,edit){
  const payload={chat_id:m.chat.id,text,reply_markup:{inline_keyboard:rows},...(m.message_thread_id?{message_thread_id:m.message_thread_id}:{})};
  if(edit)payload.message_id=edit;this.e.q(edit?'editMessageText':'sendMessage',payload);
 }
 navigation(phase,options){return BACK_PHASES.has(phase)?[...options.filter(row=>!(row.length===1&&row[0][0].startsWith('↩️'))),[['↩️ ارجع خطوة','back']]]:options;}
 panel(m,d,phase,text,options,edit){delete d.editableRich;d.inlineCarrier=true;this.view(d,phase);this.send(m,d,text,this.navigation(phase,options).map(row=>row.map(([label,a,arg])=>this.button(d,label,a,arg))),edit);}
 root(m,d,edit,notice=''){
  const focus=d.replyPickerOnHome?undefined:this.e.button(d.id,d.scope);this.panel(m,d,'edit_home',`✏️ التعديل • ${this.e.title(d.scope)}`+(focus?'\n💬 الرد الحالي: '+focus.label:'')+(notice?'\n\n'+notice:''),[[['🎨 أبي أغير ألوان الأزرار','menu_colors']],[['🧩 أبي أغير شكل أو ترتيب الأزرار','menu_shapes']],[['✏️ أبي أعدل على الجواب',d.replyPickerOnHome?'reply_pick':'reply']],[['🏷 أبي أعدل على اسم الزر','rename_pick']],[['👁 إظهار وإخفاء وحذف الردود','visibility']]],edit);
 }
 keyboard(m,d,page=0){
  const config=currentMenu(this.e.s.collections[d.scope]),grid=menuGrid(this.e.sorted(true,d.scope),config,page),rows=grid.rows,nav=[];
  if(grid.page)nav.push({text:PREVIEW_PREV});if(grid.page+1<grid.pages)nav.push({text:PREVIEW_NEXT});if(nav.length)rows.push(nav);
  const previous=this.e.s.pages[keyOf(m)];this.e.s.pages[keyOf(m)]={...(previous?.scope===d.scope?previous:{}),scope:d.scope,page:grid.page,expires:this.e.now+86400000};this.e.s.pages[previewPageKey(m)]={scope:d.scope,page:grid.page,expires:this.e.now+86400000};d.menuPage=grid.page;
  return grid.pages?{keyboard:rows,resize_keyboard:config.resize,...keyboardVisibility(config),selective:false,input_field_placeholder:config.placeholder}:{remove_keyboard:true,selective:false};
 }
 showKeyboard(m,d,page=0){this.e.q('sendMessage',{chat_id:m.chat.id,text:'أزرار المجموعة جاهزة 👇\nللتعديل أرسل /edit.',...(m.message_thread_id?{message_thread_id:m.message_thread_id}:{}),reply_markup:this.keyboard(m,d,page)});}
 controls(m,d,phase,text,options,edit){
  if(EDITABLE_PICKERS.has(phase)&&options.reduce((n,row)=>n+row.length,0)<=90){this.panel(m,d,phase,text,options,edit);return;}
  const editable=EDITABLE_PICKERS.has(phase),replace=edit&&d.phase===phase&&d.editableRich===phase;
  options=this.navigation(phase,options);
  this.view(d,phase);const encoder=new TextEncoder(),count=options.reduce((n,row)=>n+row.length,0),budget=Math.max(12,Math.floor((30000-encoder.encode(text).length)/Math.max(1,count)));
  const labelFor=(label,id)=>{if(encoder.encode(label).length<=budget)return label;const suffix='…'+(id===undefined?'':' #'+id);let result='',bytes=encoder.encode(suffix).length;for(const glyph of label){const size=encoder.encode(glyph).length;if(bytes+size>budget)break;result+=glyph;bytes+=size;}return result+suffix;};
  const items=options.filter(row=>row.length===1&&['vis_toggle','delete_toggle','toggle','choose_reply','choose_rename','order_pick','ld_toggle'].includes(row[0][1])),columns=Math.max(1,Math.ceil(items.length/475)),itemRows=new Set(items),rows=[];let pending=[];
  for(const row of options){if(columns>1&&itemRows.has(row)){pending.push(...row);if(pending.length===columns){rows.push(pending);pending=[];}}else{if(pending.length){rows.push(pending);pending=[];}rows.push(row);}}if(pending.length)rows.push(pending);
  const blocks=[{type:'paragraph',text},...rows.map(row=>({type:'buttons',buttons:row.map(([label,a,arg])=>this.button(d,labelFor(label,arg===undefined?undefined:String(arg).split('~')[0]),a,arg))}))];
  // Checkbox selections only change this rich message. Applied changes still
  // send the actual updated native keyboard in the completed-edit preview.
  // Telegram forbids editing messages carrying a native ReplyKeyboard. Staged
  // pickers start without it; legacy sessions get one fresh editable picker.
  d.inlineCarrier=editable;if(editable)d.editableRich=phase;else delete d.editableRich;
  this.e.q(replace?'editMessageText':'sendRichMessage',{chat_id:m.chat.id,rich_message:{blocks},...(replace?{message_id:edit}:{...(m.message_thread_id?{message_thread_id:m.message_thread_id}:{}),...(!editable?{reply_markup:this.keyboard(m,d)}:{})})});
 }
 preview(m,b,intent){
  const d={scope:b.scope},page=this.e.s.pages[previewPageKey(m)];
  if(intent.kind==='page'){this.showKeyboard(m,d,(page?.scope===b.scope?page.page:0)+intent.delta);return;}
  this.answer(m,d,intent.id,false,m.message_id);this.remember(m,d,intent.id);
 }
 answer(m,d,id=d.id,withoutLinks=false,replyTo){
  const b=this.e.button(id,d.scope);if(!b)throw Error('هذا الزر لم يعد موجودًا.');
  const payload={...b.payload,chat_id:m.chat.id,...(m.message_thread_id?{message_thread_id:m.message_thread_id}:{}),...(Number.isSafeInteger(replyTo)&&replyTo>0?{reply_parameters:{message_id:replyTo,allow_sending_without_reply:true}}:{})};
  if(!withoutLinks&&b.inlineKeyboard?.length)payload.reply_markup={inline_keyboard:b.inlineKeyboard};
  this.e.queueResponse(b.method,payload,{render_dates:!withoutLinks});
 }
 menu(m,d,phase='home',page=0,edit,notice=''){
  if(phase==='home'||phase==='edit_home'){this.root(m,d,edit,notice);return;}
  const shape=phase==='menu_shape_more';this.followup(m,d,shape?'menu_shape_more':'menu_more',shape?'menu_shapes':'retry_color',shape?'🧩 أبي أجرب ترتيب ثاني':'🎨 أبي أجرب لون ثاني',notice);
 }
 followup(m,d,phase,retry,label,notice=''){
  delete d.replyPickerOnHome;
  const options=[[['✅ لا خلاص، سوِّ ريفرش','finish']],[['✏️ أبي أعدل شيء ثاني','home']],[[label,retry]],[['❌ خلاص، بكنسل العملية','cancel']],[['➕ أبي أضيف زر ثاني','add_another']]];
  if(phase==='menu_shape_more'&&d.popularOrder){options.splice(1,0,[['👁 معاينة الفهرس','order_preview']]);if(this.e.s.collections[d.scope].previousOrder?.length)options.splice(2,0,[['↶ الرجوع للترتيب السابق','orderundo']]);}
  this.controls(m,d,phase,(notice?notice+'\n':'')+'باقي شيء ثاني نسويه؟ 👇',options);
 }
 visibility(m,d,page=0,edit){
  const all=this.e.sorted(false,d.scope);d.visibilityPage=0;d.visibilityIds=all.map(b=>b.id);
  d.visibilitySelected=all.filter(b=>b.enabled).map(b=>b.id);
  const options=all.map(b=>[[(b.enabled?'✅ ':'⬜ ')+b.label,'vis_toggle',b.id+'~'+(b.enabled?0:1)]]);
  if(all.length)options.push([['🗑 أبي أحذف ردود','delete_pick']]);
  options.push([['✅ خلصت التحديد','vis_done']],[['↩️ خيارات التعديل','home']],[['❌ خلاص، بكنسل العملية','cancel']]);
  this.controls(m,d,'visibility','👁 إظهار وإخفاء وحذف الردود\n✅ ظاهر · ⬜ مخفي\nكل الردود في قائمة واحدة. اضغط الزر لتغيير ظهوره مباشرة، والرد محفوظ بدون حذف.\nللحذف اختر «🗑 أبي أحذف ردود».'+(all.length?'':'\nما فيه أزرار في هذه المجموعة بعد. أضف ردًا عبر /add.'),options,edit);
 }
 commitVisibility(d){
  if(!d?.visibilityChanges?.length)return;
  this.e.change(d.uid,'management_visibility',d.visibilityChanges,d.scope);delete d.visibilityChanges;
 }
 deletePicker(m,d,reset=false,edit){
  const all=this.e.sorted(false,d.scope);if(reset){d.deleteIds=[];d.selectionEvents={};delete d.stableView;}d.deleteIds??=[];
  const options=all.map(b=>[[(d.deleteIds.includes(b.id)?'✅ ':'⬜ ')+b.label,'delete_toggle',b.id+'~'+(d.deleteIds.includes(b.id)?0:1)]]);
  options.push([['🗑 مراجعة حذف المحدد ('+d.deleteIds.length+')','delete_review']],[['↩️ إظهار وإخفاء الردود','visibility']],[['❌ خلاص، بكنسل العملية','cancel']]);
  this.controls(m,d,'delete_pick','🗑 حدد الردود اللي تبي تحذفها.\n✅ محدد للحذف · ⬜ غير محدد\nلن يُحذف شيء إلا بعد المراجعة والتأكيد.'+(all.length?'':'\nما فيه ردود للحذف.'),options,edit);
 }
 deleteReview(m,d,edit){
  this.fresh(d);if(!d.deleteIds?.length)throw Error('حدد ردًا واحدًا على الأقل للحذف.');
  const all=d.deleteIds.map(id=>this.e.button(id,d.scope));if(all.some(b=>!b))throw Error(conflict);
  const labels=all.slice(0,20).map(b=>'• '+b.label).join('\n');
  this.controls(m,d,'delete_review','⚠️ تأكيد حذف '+all.length+' ردود من '+this.e.title(d.scope)+'\n'+labels+(all.length>20?'\nو'+(all.length-20)+' ردود أخرى محددة.':'')+'\n\nسيُحذف الزر وجوابه المحفوظ من هذه المجموعة. إذا تبي تخفيه فقط، ارجع لخيار الإظهار والإخفاء.',[[['🗑 نعم، احذف المحدد ('+all.length+')','delete_apply',all.length]],[['↩️ أرجع للتحديد','delete_back']],[['👁 إظهار وإخفاء فقط','visibility']],[['❌ خلاص، بكنسل العملية','cancel']]],edit);
 }
 deleteApply(m,d,count){
  this.fresh(d);const ids=d.deleteIds;
  if(!ids?.length||Number(count)!==ids.length||new Set(ids).size!==ids.length||ids.some(id=>!this.e.button(id,d.scope)))throw Error('راجع الردود المحددة للحذف مجددًا.');
  const selected=new Set(ids);this.e.s.buttons=this.e.s.buttons.filter(b=>b.scope!==d.scope||!selected.has(b.id));for(const id of ids)delete this.e.s.counts[id];
  if(selected.has(d.id))delete d.id;d.deleteIds=[];this.e.change(d.uid,'management_delete',ids,d.scope);
  this.followup(m,d,'visibility_more','visibility','👁 أراجع إظهار وإخفاء الردود','تم حذف '+ids.length+' ردود ✅');
 }
 colors(m,d,links=false,edit){
  this.panel(m,d,links?'link_options':'menu_colors',links?'🔗 وش تبي تعدل على أزرار الرد؟':'🎨 وش تبي تغيّر؟',links?[[['🎨 أبي أغير الألوان','link_pick']],[['🧩 أبي أعدل ترتيب الأزرار','link_shapes']],[['🗑 حذف أزرار من الرد','ld_pick']]]:[[['🌈 أبي أغير ألوان كل الأزرار دفعة واحدة','all_colors']],[['☑️ أبي أغير لون زر أو عدة أزرار','menu_pick']]],edit);
 }
 linkDeletePicker(m,d,reset=false,edit){
  this.fresh(d,'reply');const flat=(this.focus(d).inlineKeyboard??[]).flat();
  if(!flat.length)throw Error('هذا الرد ما فيه أزرار روابط للحذف.');
  if(reset){d.linkDeleteSelected=[];d.selectionEvents={};delete d.stableView;}d.linkDeleteSelected??=[];d.linkDeleteDisplayed=flat.map((_,i)=>i);
  const options=flat.map((b,i)=>[[(d.linkDeleteSelected.includes(i)?'✅ ':'⬜ ')+(i+1)+'. '+b.text,'ld_toggle',i+'~'+(d.linkDeleteSelected.includes(i)?0:1)]]);
  options.push([['🗑 حذف المحدد ('+d.linkDeleteSelected.length+')','ld_apply',d.linkDeleteSelected.length]],[['↩️ خيارات أزرار الرد','links']],[['❌ إلغاء الحذف','cancel']]);
  this.controls(m,d,'link_delete_pick','🗑 حدد أزرار الروابط اللي تبي تحذفها من هذا الرد.\n✅ محدد للحذف · ⬜ يبقى\nبعد التحديد اضغط «حذف المحدد». نص الجواب وملفاته تبقى محفوظة.',options,edit);
 }
 linkDeleteApply(m,d,count){
  this.fresh(d,'reply');const b=this.focus(d),flat=(b.inlineKeyboard??[]).flat(),ids=d.linkDeleteSelected;
  if(!ids?.length)throw Error('حدد زرًا واحدًا على الأقل للحذف.');
  if(String(ids.length)!==count||new Set(ids).size!==ids.length||ids.some(i=>!Number.isInteger(i)||i<0||i>=flat.length||!d.linkDeleteDisplayed?.includes(i)))throw Error('راجع الأزرار المحددة للحذف مجددًا.');
  const selected=new Set(ids);let i=0;const kept=b.inlineKeyboard.map(row=>row.filter(()=>!selected.has(i++))).filter(row=>row.length);
  if(kept.length)b.inlineKeyboard=kept;else delete b.inlineKeyboard;
  b.revision++;this.e.change(d.uid,'management_link_delete',{id:b.id,indices:ids},d.scope);
  delete d.linkDeleteSelected;delete d.linkDeleteDisplayed;
  this.answer(m,d);this.followup(m,d,'link_delete_more',kept.length?'ld_pick':'body',kept.length?'🗑 أبي أحذف أزرار ثانية':'📝 أبي أعدل رسالة الرد','تم حذف '+ids.length+' من أزرار الرد ✅');
 }
 palette(m,d,target,edit){
  this.panel(m,d,target==='links'?'link_color':'menu_color','🎨 اختر اللون، ويظهر التغيير مباشرة في المعاينة.',Object.entries(COLORS).filter(([k])=>target==='all'||k!=='cycle').map(([key,label])=>[[label,'paint',key]]),edit);d.colorTarget=target;
 }
 picker(m,d,target,page=0,edit,reset=false){
  const links=target==='links',items=links?(this.focus(d).inlineKeyboard??[]).flat().map((v,i)=>({id:i,text:v.text,style:v.style})):this.e.sorted(false,d.scope).map(v=>({id:v.id,text:v.label,style:v.menuStyle}));
  if(!items.length)throw Error(links?'هذا الرد ما فيه أزرار روابط. اختر تعديل رسالة الرد.':'ما فيه أزرار في هذه المجموعة.');
  if(reset){d.selected=[];d.selectionEvents={};delete d.stableView;}d.selected??=[];d.pickPage=0;d.colorTarget=target;
  const options=items.map(item=>[[(d.selected.includes(item.id)?'✅ ':'⬜ ')+item.text,'toggle',item.id+'~'+(d.selected.includes(item.id)?0:1)]]);
  options.push([['التالي 🎨 ('+d.selected.length+')','pick_next']],[['↩️ رجوع','home']]);
  this.controls(m,d,links?'link_pick':'menu_pick','حدد الأزرار اللي تبي تغير لونها ☑️\nكل الأزرار في قائمة واحدة. اضغط الزر لإضافة الصح أو إزالتها، وبعدها اضغط التالي.',options,edit);
 }
 shapes(m,d,links=false,edit){
  const choices=links?[['one','زر في الصف'],['two','زران في الصف'],['three','3 أزرار في الصف'],['four','4 أزرار في الصف'],['six','6 أزرار في الصف'],['eight','8 أزرار في الصف'],['hero','رئيسي ثم أزواج'],['steps','متدرج 1–2–3'],['cards','صفوف 2–1'],['wave','صفوف 1–3']]:Object.entries(PRESETS).map(([key,v])=>[key,key==='rainbow'?'شبكة 2–3':v.name]);
  const numbered=!links&&['numbers','arabic'].includes(currentMenu(this.e.s.collections[d.scope]).decoration);
  const rows=pair(choices.map(([key,name])=>[key==='index'&&numbered?'✅ '+name+' (اضغط للإزالة)':(key==='fit'?(currentMenu(this.e.s.collections[d.scope]).adaptive?'✅ 📐 ':'📐 '):'🧩 ')+name,'shape',key]));
  rows.push([['🔤 ترتيب أبجدي','shape','alpha'],['🔁 عكس الترتيب','shape','reverse']]);
  if(!links){
   rows.push([['🔥 الأكثر طلباً','shape','popular'],['✋ ترتيب يدوي','shape','manual']]);
   const c=this.e.s.collections[d.scope];
   rows.push([[(c.autoSortPopular===true?'✅ ':'⬜ ')+POPULAR_AUTO_LABEL,'auto_popular',c.autoSortPopular===true?'0':'1']]);
   if(c.previousOrder?.length)rows.push([['↶ الرجوع للترتيب السابق','shape','orderundo']]);
  }
  this.panel(m,d,links?'link_shapes':'menu_shapes','🧩 اختر قالبًا، وتشوف التنسيق الجديد مباشرة 👇',rows,edit);
 }
 manualOrder(m,d,edit,reset=false){
  this.fresh(d);const all=this.e.sorted(false,d.scope);
  if(reset){if(!all.length)throw Error('ما فيه أزرار لترتيبها. أضف ردًا عبر /add.');d.orderSelected=[];d.orderRemaining=all.map(b=>b.id);d.orderIds=all.map(b=>b.id);d.orderTrail=[];d.selectionEvents={};delete d.stableView;delete d.completedOrderView;}
  d.orderIds??=all.map(b=>b.id);d.orderRemaining=d.orderIds.filter(id=>!d.orderSelected.includes(id));
  const byId=new Map(all.map(b=>[b.id,b])),rows=pair(d.orderIds.map(id=>{const b=byId.get(id),index=d.orderSelected.indexOf(id);return [(index<0?'':(index+1)+'. ')+(b.enabled?'':'🙈 مخفي · ')+b.label+(index<0?'':' ✅'),'order_pick',id+'~'+(index<0?1:0)];}));
  rows.push([['👁 أكمل البقية وراجع','order_apply']],[['↩️ رجوع للقوالب','menu_shapes']],[['❌ إلغاء الترتيب','cancel']]);
  const text='✋ ترتيب يدوي\nاختر الزر رقم '+(d.orderSelected.length+1)+' من '+all.length+' 👇\nالزر المحدد يختفي من القائمة. يُحفظ الترتيب بعد اختيار آخر زر.';
  // Keep normal pickers in one editable message; large lists use the existing
  // single-page rich carrier so all buttons remain available within its limits.
  const wasRich=d.orderRich;d.orderRich=rows.reduce((n,row)=>n+row.length,0)>90;if(wasRich!==d.orderRich)delete d.stableView;
  if(d.orderRich)this.controls(m,d,'manual_order',text,rows,wasRich?edit:undefined);
  else this.panel(m,d,'manual_order',text,rows,wasRich?undefined:edit);
 }
 orderPick(m,d,arg,edit){
  this.fresh(d);const id=Number(String(arg).split('~')[0]);
  if(!this.e.button(id,d.scope)||!(d.orderIds??[...d.orderSelected,...d.orderRemaining]).includes(id))throw Error('اختر زرًا متبقيًا من القائمة المعروضة.');
  const before=new Set(d.orderSelected);if(!this.selection(d,'orderSelected',arg,id=>Boolean(this.e.button(id,d.scope))))return;
  d.orderTrail=(d.orderTrail??[...before].map((id,i)=>({id,event:i-before.size}))).filter(pick=>d.orderSelected.includes(pick.id));
  if(!before.has(id)&&d.orderSelected.includes(id))d.orderTrail.push({id,event:this.e.updateId});
  d.orderTrail.sort((a,b)=>a.event-b.event||a.id-b.id);d.orderSelected=d.orderTrail.map(pick=>pick.id);
  d.orderRemaining=(d.orderIds??this.e.sorted(false,d.scope).map(b=>b.id)).filter(id=>!d.orderSelected.includes(id));
  if(d.orderRemaining.length){this.manualOrder(m,d,edit);return;}
  this.commitOrder(m,d);
 }
 commitOrder(m,d){
  this.fresh(d);
  const all=this.e.sorted(false,d.scope);
  const selected=[...d.orderSelected,...all.filter(b=>!d.orderSelected.includes(b.id)).map(b=>b.id)],selectedIds=new Set(selected),byId=new Map(all.map(b=>[b.id,b]));
  if(selected.length!==all.length||selectedIds.size!==all.length||all.some(b=>!selectedIds.has(b.id)))throw Error(conflict);
  this.e.s.collections[d.scope].previousOrder=all.map(b=>b.id);
  if(this.e.s.collections[d.scope].autoSortPopular===true)this.e.s.collections[d.scope].autoSortPopular=false;
  delete d.popularOrder;
  selected.forEach((id,i)=>{const b=byId.get(id);if(b.position!==i){b.position=i;b.revision++;}});
  d.completedOrderView=d.pickerView;delete d.orderIds;delete d.orderSelected;delete d.orderRemaining;delete d.orderRich;delete d.orderTrail;
  this.e.change(d.uid,'management_menu_shape','manual',d.scope);this.menu(m,d,'menu_shape_more');
 }
 reply(m,d,edit){this.panel(m,d,'reply','✏️ وش تبي تعدل على جواب «'+this.focus(d).label+'»؟',[[['📝 أبي أعدل على رسالة الرد','body']],[['🔗 أبي أعدل على أزرار الرد','links']]],edit);}
 renamePicker(m,d,edit){
  const all=this.e.sorted(false,d.scope);if(!all.length)throw Error('ما فيه أزرار في هذه المجموعة بعد. أضف زرًا عبر /add.');
  d.renameIds=all.map(b=>b.id);
  this.controls(m,d,'rename_list','🏷 اختر الزر اللي تبي تغير اسمه 👇\nيبقى في مكانه وبنفس جوابه وإعداداته.',[...all.map(b=>[[b.label,'choose_rename',b.id]]),[['↩️ خيارات التعديل','home']]],edit);
 }
 beginRename(m,d,notice=''){
  this.fresh(d,'reply');const b=this.focus(d);this.view(d,'rename');
  this.mg.force(m,(notice?notice+'\n\n':'')+'🏷 اسم الزر الحالي: '+b.label+'\nأرسل الاسم الجديد ردًا على هذه الرسالة.\nمكان الزر وجوابه ولونه وبقية إعداداته تبقى مثل ما هي.\n/cancel للإلغاء.',[[['↩️ ارجع خطوة',this.cb(d,'back')]],[['❌ إلغاء التعديل',this.cb(d,'cancel')]]]);
 }
 renameInput(m,d){
  try{
   this.fresh(d);this.fresh(d,'reply');const b=this.focus(d),label=this.h.validateLabel(m.text),key=this.h.normalize(label);
   if(this.e.sorted(false,d.scope).some(v=>v.id!==b.id&&v.key===key))throw Error('يوجد زر بهذا الاسم في المجموعة. أرسل اسمًا مختلفًا.');
   if(b.label!==label){
    // Keep the name on the last published keyboard usable until the next
    // real refresh carrier. Repeated renames keep its original name once.
    const c=this.e.s.collections[d.scope];c.renameAliases??={};
    if(!Object.values(c.renameAliases).includes(b.id)){
     const displayed=menuItems(this.e.sorted(true,d.scope),currentMenu(c)).find(v=>v.button.id===b.id)?.text;
     for(const old of [b.key,...(displayed?[this.h.normalize(displayed)]:[])])Object.defineProperty(c.renameAliases,old,{value:b.id,enumerable:true,writable:true,configurable:true});
    }
    b.label=label;b.key=key;b.revision++;this.e.change(d.uid,'management_rename',b.id,d.scope);
   }
   this.remember(m,d,b.id);this.followup(m,d,'rename_more','rename','🏷 أبي أغير الاسم مرة ثانية','تم حفظ اسم الزر: '+label+' ✅');
  }catch(error){if(error.message===conflict)this.root(m,d,undefined,error.message);else this.beginRename(m,d,error.message);}
  return true;
 }
 replies(m,d,page=0,edit){
  const all=this.e.sorted(false,d.scope);if(!all.length)throw Error('ما فيه ردود في هذه المجموعة بعد. أضف ردًا عبر /add.');
  const options=all.map(b=>[[b.label,'choose_reply',b.id]]);options.push([['↩️ خيارات التعديل','home']]);
  this.controls(m,d,'reply_list','اختر الرد الذي تريد تعديله 👇\nكل الردود في قائمة واحدة.',options,edit);
 }
 more(m,d,kind='body'){
  this.remember(m,d,d.id);
  this.followup(m,d,kind==='shape'?'shape_more':kind==='links'?'links_more':'body_more',kind==='shape'?'link_shapes':kind==='links'?'retry_color':'body',kind==='shape'?'🧩 أبي أجرب ترتيب ثاني':kind==='links'?'🎨 أبي أجرب لون ثاني':'📝 أبي أعدل الجواب مرة ثانية');
 }
 beginBody(m,d,preview=true){
  if(preview)this.answer(m,d,d.id,true);this.view(d,'body');
  this.mg.force(m,'انسخ رسالة الرد اللي فوق، عدّلها وأرسلها ردًا على هذه الرسالة 👆\nأزرار روابط الرد الحالية تبقى محفوظة.'+(d.heldReplacement?'\nالملفات السابقة محفوظة في المسودة؛ يمكنك استكمال مراجعتها.':'')+'\n/cancel للإلغاء.',[...(d.heldReplacement?.parts?.length?[[['↪️ مراجعة الملفات السابقة',this.cb(d,'body_resume')]]]:[]),[['↩️ ارجع خطوة',this.cb(d,'back')]]]);
 }
 filesPrompt(m,d){
  this.view(d,'body_files');this.mg.force(m,'📎 أرسل الملفات الجديدة بالتتابع، ثم راجع العدد واحفظ.\n/cancel للإلغاء.',[[['👁 مراجعة الملفات',this.cb(d,'body_review')]],[['↩️ ارجع خطوة',this.cb(d,'back')]]]);
 }
 back(m,d,phase,edit){
  this.fresh(d,['reply','link_options','link_pick','link_color','link_shapes','link_delete_pick','body','body_files','body_review'].includes(phase)?'reply':'menu');
  if(phase==='manual_order'){
   delete d.stableView;
   if(d.orderSelected?.length){const id=d.orderSelected.pop();d.orderRemaining.unshift(id);if(d.orderTrail)d.orderTrail=d.orderTrail.filter(pick=>pick.id!==id);this.manualOrder(m,d,edit);}
   else{delete d.orderSelected;delete d.orderRemaining;delete d.orderRich;delete d.orderTrail;this.shapes(m,d,false,edit);}return;
  }
  if(phase==='rename'){this.renamePicker(m,d,edit);return;}
  if(phase==='menu_color'){if(d.colorTarget==='all')this.colors(m,d,false,edit);else this.picker(m,d,'menu',0,edit);return;}
  if(phase==='link_color'){this.picker(m,d,'links',0,edit);return;}
  if(phase==='menu_pick'){this.colors(m,d,false,edit);return;}
  if(['link_pick','link_shapes','link_delete_pick'].includes(phase)){this.colors(m,d,true,edit);return;}
  if(['body','link_options'].includes(phase)){this.reply(m,d,edit);return;}
  if(phase==='body_files'){
   if(d.replacement?.parts?.length){d.heldReplacement=d.replacement;d.retiredAlbums=[...new Set([...(d.retiredAlbums??[]),...d.replacement.parts.map(p=>p.groupId).filter(Boolean)])].slice(-20);}delete d.replacement;this.beginBody(m,d,false);return;
  }
  if(phase==='body_review'){this.filesPrompt(m,d);return;}
  if(phase==='delete_review'){this.deletePicker(m,d,false,edit);return;}
  if(phase==='delete_pick'){this.visibility(m,d,0,edit);return;}
  if(phase==='reply'&&d.replyFromList){this.replies(m,d,0,edit);return;}
  if(phase==='reply_list')d.replyPickerOnHome=true;
  this.root(m,d,edit);
 }
 bodyResponse(m){
  if(m.text!==undefined)return {method:'sendMessage',payload:this.h.validatePayload('sendMessage',{text:m.text,...(m.entities?{entities:m.entities}:{})})};
  const r=this.h.responseFromMessage({...m,media_group_id:undefined,caption:undefined,caption_entities:undefined,reply_markup:undefined});
  if(r.method!=='sendSticker'){
   delete r.payload.caption;delete r.payload.caption_entities;
   if(m.caption!==undefined)r.payload.caption=m.caption;if(m.caption_entities)r.payload.caption_entities=m.caption_entities;r.payload=this.h.validatePayload(r.method,r.payload);
  }
  return {method:r.method,payload:r.payload};
 }
 commitBody(m,d,response){
  this.fresh(d,'reply');const b=this.focus(d);b.method=response.method;b.payload=this.h.validatePayload(response.method,response.payload);b.revision++;this.e.change(d.uid,'management_edit_body',b.id,d.scope);delete d.replacement;delete d.heldReplacement;this.answer(m,d);this.more(m,d);
 }
 input(m,d){
  if(d.phase==='rename')return this.renameInput(m,d);
  if(!['body','body_files','body_review'].includes(d.phase))return false;
  try{
   this.fresh(d,'reply');d.expires=this.e.now+900000;
   if(m.media_group_id&&d.retiredAlbums?.includes(m.media_group_id))return true;
   if(m.media_group_id||['body_files','body_review'].includes(d.phase)){
    d.replacement??={parts:[]};const count=d.replacement.parts.length;this.mg.append(m,d.replacement,this.bodyResponse(m));d.phase='body_files';
    if(!count)this.panel(m,d,'body_files','📎 وصلت الملفات. اضغط مراجعة الملفات بعد اكتمال إرسال الألبوم.',[[['🔄 مراجعة الملفات','body_review']],[['↩️ رجوع','home']]]);return true;
   }
   this.commitBody(m,d,this.bodyResponse(m));
  }catch(error){if(error.message===conflict)this.menu(m,d,'home',0,undefined,error.message);else{this.view(d,d.phase);this.mg.force(m,error.message+'\nأرسل الجواب المعدل ردًا على هذه الرسالة، أو /cancel للإلغاء.',[[['↩️ ارجع خطوة',this.cb(d,'back')]]]);}}return true;
 }
 paint(m,d,color){
  const target=d.colorTarget;if(!Object.hasOwn(COLORS,color)||target!=='all'&&color==='cycle')throw Error('اختر لونًا من الأزرار المعروضة.');
  if(target==='links'){
   this.fresh(d,'reply');const b=this.focus(d),keyboard=structuredClone(b.inlineKeyboard??[]),flat=keyboard.flat();
   if(!d.selected?.length||d.selected.some(i=>!Number.isInteger(i)||i<0||i>=flat.length))throw Error('حدد زر رابط واحدًا على الأقل.');
   for(const i of d.selected)if(color==='default')delete flat[i].style;else flat[i].style=color;b.inlineKeyboard=validateInlineKeyboard(keyboard);b.revision++;this.e.change(d.uid,'management_link_color',b.id,d.scope);this.answer(m,d);this.more(m,d,'links');return;
  }
  this.fresh(d);const c=this.e.s.collections[d.scope],all=this.e.sorted(false,d.scope);
  if(target==='all'){
   c.previousMenuLayout=structuredClone(currentMenu(c));c.menuLayout=validateMenuLayout({...currentMenu(c),theme:color});
   for(const b of all)if(b.menuStyle!==undefined){delete b.menuStyle;b.revision++;}
  }else if(target==='menu'){
   if(!d.selected?.length||d.selected.some(id=>!this.e.button(id,d.scope)))throw Error('حدد زرًا واحدًا على الأقل من هذه المجموعة.');
   for(const id of d.selected){const b=this.e.button(id,d.scope);b.menuStyle=color;b.revision++;}
  }else throw Error('افتح اختيار اللون من جديد.');
  this.e.change(d.uid,'management_menu_color',{target,color,ids:target==='all'?'all':[...d.selected]},d.scope);this.menu(m,d,'menu_more',d.menuPage??0);
 }
 shape(m,d,key,links){
  const pattern=key==='eight'?[8]:PRESETS[key]?.pattern;
  if(!pattern&&!['alpha','reverse'].includes(key)&&!(!links&&['popular','orderundo'].includes(key)))throw Error('اختر قالبًا من الأزرار المعروضة.');
  if(links){
   this.fresh(d,'reply');const b=this.focus(d);if(!b.inlineKeyboard?.length)throw Error('هذا الرد ما فيه أزرار روابط.');let keyboard=structuredClone(b.inlineKeyboard);
   if(pattern)keyboard=shapeLinks(keyboard,pattern);else{const flat=keyboard.flat();if(key==='reverse')flat.reverse();else flat.sort((a,b)=>a.text.localeCompare(b.text,'ar',{numeric:true}));let i=0;keyboard=keyboard.map(row=>row.map(()=>flat[i++]));}
   b.inlineKeyboard=validateInlineKeyboard(keyboard);b.revision++;this.e.change(d.uid,'management_link_shape',b.id,d.scope);this.answer(m,d);this.more(m,d,'shape');return;
  }
  this.fresh(d);const c=this.e.s.collections[d.scope],all=this.e.sorted(false,d.scope);
  delete d.popularOrder;
  if(pattern){
   const layout=currentMenu(c),removeIndex=key==='index'&&['numbers','arabic'].includes(layout.decoration);c.previousMenuLayout=structuredClone(layout);
   c.menuLayout=validateMenuLayout(removeIndex?{...layout,decoration:'plain'}:{...layout,pattern,adaptive:PRESETS[key]?.adaptive??false,...(PRESETS[key]?.decoration?{decoration:PRESETS[key].decoration}:{})});
   if(!removeIndex)for(const b of all)if(b.menuPlacement){delete b.menuPlacement;b.revision++;}
  }else{
   let ordered;
   if(key==='popular')ordered=popularSort(all,this.e.s.counts,this.e.config.fastCounts);
   else if(key==='orderundo'){
    if(!c.previousOrder?.length)throw Error('لا يوجد ترتيب سابق محفوظ.');
    const byId=new Map(all.map(b=>[b.id,b])),seen=new Set();ordered=[];
    for(const id of c.previousOrder)if(byId.has(id)&&!seen.has(id)){ordered.push(byId.get(id));seen.add(id);}
    ordered.push(...all.filter(b=>!seen.has(b.id)));
   }else ordered=key==='alpha'?alphabetize(all):[...all].reverse();
   c.previousOrder=all.map(b=>b.id);applyMenuOrder(all,ordered,['popular','orderundo'].includes(key));
   if(key!=='popular'&&c.autoSortPopular===true)c.autoSortPopular=false;
   d.popularOrder=['popular','orderundo'].includes(key);
  }
  this.e.change(d.uid,'management_menu_shape',key,d.scope);
  const notice=key==='popular'?formatPopularSummary(this.e.sorted(false,d.scope),this.e.s.counts,this.e.config.fastCounts):'';
  this.menu(m,d,'menu_shape_more',d.menuPage??0,undefined,notice);
 }
 callback(q,m,b,p){
  const e=this.e,d=this.valid(m,b),deny=text=>e.q('answerCallbackQuery',{callback_query_id:q.id,text,show_alert:true});
  const view=Number(p[4]),validView=d&&Number.isSafeInteger(view)&&String(view)===p[4]&&view<=d.view&&view>=(d.phaseView??d.pickerView??d.view);
  const completed=d&&p[5]==='order_pick'&&p[4]===String(d.completedOrderView);
  if(!d||p.length<6||p.length>7||p[2]!==d.nonce||p[3]!==String(m.from.id)||!validView&&!completed){deny(expired);return;}
  if(completed&&d.phase!=='manual_order'){e.q('answerCallbackQuery',{callback_query_id:q.id});return;}
  const requiresArg=['page','peek','toggle','pick_page','paint','shape','auto_popular','order_pick','body_apply','choose_reply','choose_rename','replies_page','vis_toggle','vis_page','delete_toggle','delete_apply','ld_toggle','ld_apply'].includes(p[5]);
  if(p.length!==(requiresArg?7:6)){deny('هذا الخيار غير صالح. استخدم الأزرار المعروضة.');return;}
  this.inputView=view;this.handle(q,m,d,p[5],p[6],deny);
 }
 handle(q,m,d,action,arg,deny){
  const e=this.e,phase=d.phase,edit=(['visibility','delete_review','reply_list','rename_list'].includes(phase)&&d.inlineCarrier!==true&&d.editableRich!==phase)||(m.rich_message&&!EDITABLE_PICKERS.has(phase))||['body','body_files','saved_more','menu_more','menu_shape_more','body_more','links_more','shape_more','visibility_more','link_delete_more','rename','rename_more'].includes(phase)?undefined:m.message_id,allowed={idle:[],saved_more:['finish','menu_colors','menu_shapes','reply','add_another','cancel'],next_reply:['add_another','done'],edit_home:['menu_colors','menu_shapes','reply_pick','reply','rename_pick','visibility'],reply_list:['choose_reply','replies_page','home'],rename_list:['choose_rename','home'],rename:['cancel'],rename_more:['finish','home','rename','cancel'],home:['home','menu_colors','menu_shapes','reply','rename_pick','visibility','peek','page','finish'],menu_more:['home','peek','page','finish','retry_color','cancel'],menu_shape_more:['finish','menu_shapes','home','cancel'],visibility:['vis_toggle','vis_page','vis_done','delete_pick','home','cancel'],delete_pick:['delete_toggle','delete_review','visibility','home','cancel'],delete_review:['delete_apply','delete_back','visibility','home','cancel'],visibility_more:['finish','home','visibility','cancel'],menu_colors:['all_colors','menu_pick'],menu_color:['paint'],menu_pick:['toggle','pick_page','pick_next','home'],menu_shapes:['shape'],manual_order:['order_pick','order_apply','menu_shapes','cancel'],reply:['body','links'],link_options:['link_pick','link_shapes','ld_pick'],link_pick:['toggle','pick_page','pick_next','home'],link_color:['paint'],link_shapes:['shape'],body:['home'],body_files:['body_review','home'],body_review:['body_apply','body_review','home'],body_more:['finish','links','home','body','cancel'],links_more:['finish','link_pick','link_shapes','home','retry_color','cancel'],shape_more:['finish','link_shapes','home','cancel'],link_delete_pick:['ld_toggle','ld_apply','links','cancel'],link_delete_more:['finish','home','ld_pick','body','cancel']};
  if(['menu_more','menu_shape_more','body_more','links_more','shape_more','visibility_more','link_delete_more','rename_more'].includes(phase))allowed[phase].push('add_another');
  if(phase==='menu_shapes')allowed[phase].push('auto_popular');
  if(phase==='menu_shape_more'&&d.popularOrder)allowed[phase].push('order_preview','orderundo');
  if(BACK_PHASES.has(phase))allowed[phase].push('back');
  if(phase==='body')allowed[phase].push('body_resume');
  if(!allowed[phase]?.includes(action)){deny('هذا الخيار قديم. استخدم آخر رسالة معاينة.');return;}
  try{
   if(phase==='visibility'&&!['vis_toggle','vis_page'].includes(action)){this.fresh(d);this.commitVisibility(d);d.collectionRevision=e.s.collections[d.scope].revision;}
   if(action==='finish'){const first=e.armKeyboardRefresh(d.scope,d.uid);e.audit(d.uid,'management_refresh',{chat:m.chat.id,scope:d.scope});e.q('answerCallbackQuery',{callback_query_id:q.id});const notice=first?'تم نشر الأزرار الأولى في قروب '+e.title(d.scope)+' ✅\nالريفرشات القادمة تتحدث مع استخدام الأزرار.':'تم التحديث ✅\nرح لقروب '+e.title(d.scope)+' واستخدم أي زر عشان تتحدث القائمة.';if(d.afterSave)this.nextReply(m,d,notice);else{delete e.s.managementEditors[keyOf(m)];e.respond(m,notice);}return;}
   if(action==='add_another'){this.mg.start(m,e.s.managementGroups[String(m.chat.id)]);e.q('answerCallbackQuery',{callback_query_id:q.id});return;}
   if(action==='done'){delete e.s.managementEditors[keyOf(m)];e.q('answerCallbackQuery',{callback_query_id:q.id});e.respond(m,'تم، خلصنا ✅\nتقدر تضيف رد جديد بأي وقت عبر /add.');return;}
   if(action==='cancel'){delete e.s.managementEditors[keyOf(m)];e.q('answerCallbackQuery',{callback_query_id:q.id});e.respond(m,'أغلقت جلسة التعديل. التغييرات المحفوظة باقية.\nللتعديل أرسل /edit.');return;}
   if(action==='back'){this.back(m,d,phase,phase==='manual_order'?m.message_id:edit);}
   else if(action==='home'){this.root(m,d,edit);}
   else if(action==='visibility'){this.visibility(m,d,d.visibilityPage??0,edit);}
   else if(action==='vis_toggle'||action==='vis_page'){
    this.fresh(d);
    if(action==='vis_toggle'){
     const id=Number(String(arg).split('~')[0]),button=this.e.button(id,d.scope);if(!Number.isInteger(id)||!button||!d.visibilityIds?.includes(id))throw Error('اختر زرًا من القائمة المعروضة.');
     if(this.selection(d,'visibilitySelected',arg,id=>d.visibilityIds.includes(id))){button.enabled=d.visibilitySelected.includes(id);button.revision++;e.s.collections[d.scope].revision++;d.visibilityChanges??=[];d.visibilityChanges.push({id,enabled:button.enabled});this.visibility(m,d,d.visibilityPage,edit);}
    }else{const page=Number(arg);if(!Number.isInteger(page)||page<0)throw Error('صفحة غير صالحة.');this.visibility(m,d,page,edit);}
   }
   else if(action==='vis_done'){this.fresh(d);this.followup(m,d,'visibility_more','visibility','👁 أبي أغيّر الظهور مرة ثانية');}
   else if(action==='delete_pick'){this.fresh(d);this.deletePicker(m,d,true,edit);}
   else if(action==='delete_back'){this.fresh(d);this.deletePicker(m,d,false,edit);}
   else if(action==='delete_toggle'){
    this.fresh(d);if(this.selection(d,'deleteIds',arg,id=>Boolean(this.e.button(id,d.scope))))this.deletePicker(m,d,false,m.message_id);
   }
   else if(action==='delete_review')this.deleteReview(m,d,edit);
   else if(action==='delete_apply')this.deleteApply(m,d,arg);
   else if(action==='ld_pick')this.linkDeletePicker(m,d,true,edit);
   else if(action==='ld_toggle'){
    this.fresh(d,'reply');if(this.selection(d,'linkDeleteSelected',arg,i=>d.linkDeleteDisplayed?.includes(i)&&i<(this.focus(d).inlineKeyboard??[]).flat().length))this.linkDeletePicker(m,d,false,m.message_id);
   }
   else if(action==='ld_apply')this.linkDeleteApply(m,d,arg);
   else if(action==='page'){const page=Number(arg);if(!Number.isInteger(page)||page<0)throw Error('صفحة غير صالحة.');this.showKeyboard(m,d,page);}
   else if(action==='peek'){this.answer(m,d,Number(arg));this.showKeyboard(m,d,d.menuPage??0);}
   else if(action==='menu_colors')this.colors(m,d,false,edit);
   else if(action==='all_colors')this.palette(m,d,'all',edit);
   else if(action==='retry_color'){
    if(!['all','menu','links'].includes(d.colorTarget))throw Error('افتح اختيار الألوان من /edit مجددًا.');
    this.fresh(d,d.colorTarget==='links'?'reply':'menu');this.palette(m,d,d.colorTarget,edit);
   }
   else if(action==='menu_pick'||action==='link_pick')this.picker(m,d,action==='link_pick'?'links':'menu',0,edit,true);
   else if(action==='pick_page'||action==='toggle'||action==='pick_next'){
    const target=phase==='link_pick'?'links':'menu';this.fresh(d,target==='links'?'reply':'menu');
    if(action==='pick_next'){if(!d.selected?.length)throw Error('حدد زرًا واحدًا على الأقل ثم اضغط التالي.');this.palette(m,d,target,edit);}
    else{
     if(action==='toggle'){
      const exists=id=>target==='links'?id<(this.focus(d).inlineKeyboard??[]).flat().length:Boolean(this.e.button(id,d.scope));
      if(!this.selection(d,'selected',arg,exists)){e.q('answerCallbackQuery',{callback_query_id:q.id});return;}
     }
     const page=action==='pick_page'?Number(arg):d.pickPage;if(!Number.isInteger(page)||page<0)throw Error('صفحة غير صالحة.');this.picker(m,d,target,page,m.message_id);
    }
   }
   else if(action==='menu_shapes'||action==='link_shapes'){if(phase==='manual_order'){delete d.orderSelected;delete d.orderRemaining;delete d.orderRich;delete d.orderTrail;}this.shapes(m,d,action==='link_shapes',edit);}
   else if(action==='shape'&&arg==='manual'&&phase==='menu_shapes')this.manualOrder(m,d,edit,true);
   else if(action==='auto_popular'){
    this.fresh(d);if(!['0','1'].includes(arg))throw Error('هذا الخيار غير صالح. استخدم الأزرار المعروضة.');
    const c=e.s.collections[d.scope],enabled=arg==='1';
    if(enabled){
     const all=e.sorted(false,d.scope);c.autoSortPopular=true;c.previousOrder=all.map(button=>button.id);
     applyMenuOrder(all,popularSort(all,e.s.counts,e.config.fastCounts),true);
     e.change(d.uid,'management_menu_auto_sort',true,d.scope);
     const first=e.armKeyboardRefresh(d.scope,d.uid);d.popularOrder=true;
     const notice='تم تفعيل الترتيب التلقائي وتحديث القائمة ✅\n'+e.publicationNotice(first)+'\n'+formatPopularSummary(e.sorted(false,d.scope),e.s.counts,e.config.fastCounts);
     this.menu(m,d,'menu_shape_more',d.menuPage??0,undefined,notice);
    }else{
     if(c.autoSortPopular===true){c.autoSortPopular=false;e.change(d.uid,'management_menu_auto_sort',false,d.scope);}
     this.shapes(m,d,false,edit);
    }
   }
   else if(action==='order_preview'){this.fresh(d);this.showKeyboard(m,d);}
   else if(action==='orderundo')this.shape(m,d,'orderundo',false);
   else if(action==='order_pick')this.orderPick(m,d,arg,m.message_id);
   else if(action==='order_apply')this.commitOrder(m,d);
   else if(action==='shape')this.shape(m,d,arg,phase==='link_shapes');
   else if(action==='paint')this.paint(m,d,arg);
   else if(action==='rename_pick'){this.renamePicker(m,d,edit);}
   else if(action==='choose_rename'){
    this.fresh(d);const id=Number(arg),button=this.e.button(id,d.scope);
    if(!Number.isSafeInteger(id)||String(id)!==arg||!button||!d.renameIds?.includes(id))throw Error('اختر زرًا من القائمة المعروضة.');
    d.id=id;d.replyRevision=button.revision;delete d.replyPickerOnHome;this.remember(m,d,id);this.beginRename(m,d);
   }
   else if(action==='rename'){this.fresh(d);this.beginRename(m,d);}
   else if(action==='reply_pick')this.replies(m,d,0,edit);
   else if(action==='reply'){delete d.replyFromList;if(this.e.button(d.id,d.scope))this.reply(m,d,edit);else this.replies(m,d,0,edit);}
   else if(action==='replies_page'){const page=Number(arg);if(!Number.isInteger(page)||page<0)throw Error('صفحة غير صالحة.');this.replies(m,d,page,edit);}
   else if(action==='choose_reply'){const button=this.e.button(Number(arg),d.scope);if(!button)throw Error('اختر ردًا من هذه المجموعة.');delete d.replyPickerOnHome;d.replyFromList=true;d.id=button.id;this.remember(m,d,button.id);this.reply(m,d,edit);}
   else if(action==='links'){if(!this.focus(d).inlineKeyboard?.length)throw Error('هذا الرد ما فيه أزرار روابط. اختر تعديل رسالة الرد.');this.colors(m,d,true,edit);}
   else if(action==='body')this.beginBody(m,d);
   else if(action==='body_resume'){
    this.fresh(d,'reply');if(!d.heldReplacement?.parts?.length)throw Error('لا توجد ملفات سابقة في المسودة.');
    d.replacement=d.heldReplacement;delete d.heldReplacement;const groups=new Set(d.replacement.parts.map(p=>p.groupId));d.retiredAlbums=(d.retiredAlbums??[]).filter(v=>!groups.has(v));this.filesPrompt(m,d);
   }
   else if(action==='body_review'){
    this.fresh(d,'reply');const count=d.replacement?.parts?.length??0;if(!count)throw Error('أرسل الملفات أولًا.');
    this.panel(m,d,'body_review','📎 الملفات الجديدة: '+count+'\nراجع العدد، ثم احفظ تعديل الجواب. أزرار الروابط الحالية محفوظة.',[[['✅ حفظ '+count+' ملفات','body_apply',count]],[['🔄 مراجعة الملفات','body_review']]],edit);
   }else if(action==='body_apply'){
    if(Number(arg)!==d.replacement?.parts?.length)throw Error('وصلت ملفات جديدة. اضغط مراجعة الملفات قبل الحفظ.');this.commitBody(m,d,this.mg.response(d.replacement));
   }
   e.q('answerCallbackQuery',{callback_query_id:q.id});
  }catch(error){deny(error.message);if(error.message===conflict){this.commitVisibility(d);this.menu(m,d,'home',0,undefined,error.message);}}
 }
}

// force-deploy-1793395924642
