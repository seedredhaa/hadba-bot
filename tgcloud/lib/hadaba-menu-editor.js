import {structuredClone} from "./portable.js";
import {PRESETS,DECORATIONS,THEMES,currentMenu,validateMenuLayout,validateMenuStyle,validateButtonPlacement,moveMenuButton,parsePattern,menuGrid,alphabetize,shapeLinks,colorLinks,keyboardVisibility,popularSort,applyMenuOrder,POPULAR_AUTO_LABEL,formatPopularSummary} from "./hadaba-menu.js";
import {selectionToken,PRIVATE_SCOPE} from "./hadaba-groups.js";
import {validateInlineKeyboard} from "./hadaba-rich.js";
import {validateMenuIcon,iconFromMessage} from "./hadaba-emoji.js";
export const MENU_ACTIONS=new Set(["layout","columns","lcat","lp","lt","ld","ls","lo","lcustom","ltext","lreset","lprev","lpreview","lsave","order","sortreview","sortpopular","orderauto","manual","orderpaste","orderpick","manualundo","manualrest","orderapply","orderundo","lfmt","lshape","lcolor","lrows","lshow","linksave","bst","bschoose","bssave","bscat","bssize","bsbreak","bsmove","bsnumber","bsanchors","bsanchor","bsreset","bsicon","bsnoicon"]);
const BACK=[["↩️ لوحة الإدارة","home"]];
const norm=s=>String(s).normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
const n=value=>{const num=Number(value);if(!Number.isSafeInteger(num))throw Error("اختيار غير صالح.");return num;};
const pairs=items=>{const rows=[];for(let i=0;i<items.length;i+=2)rows.push(items.slice(i,i+2));return rows;};
export class MenuEditor {
  constructor(engine){this.e=engine;}
  draft(uid,steps,nonce) {
    const e=this.e,s=e.s.sessions[uid],scope=e.requireScope(uid);
    if(!s||!steps.includes(s.step)||s.expires<e.now||s.data.scope!==scope||s.data.token!==e.context(uid).token||(arguments.length>=3&&s.data.nonce!==nonce))throw Error("هذه المعاينة قديمة أو ملغاة. افتح التنسيق أو الترتيب مجددًا.");return structuredClone(s.data);
  }
  scopeRevision(uid,data) {if(this.e.s.collections[this.e.requireScope(uid)].revision!==data.revision)throw Error("تغيرت القائمة منذ المعاينة. ابدأ مجددًا لمراجعة التغييرات قبل الحفظ.");}
  saveDraft(uid,step,data) {const current=this.e.s.sessions[uid],nonce=current?.step===step&&current.expires>=this.e.now&&current.data.scope===this.e.requireScope(uid)&&current.data.token===this.e.context(uid).token&&current.data.nonce?current.data.nonce:selectionToken();this.e.session(uid,step,{...data,nonce});return this.e.s.sessions[uid].data;}
  canPublish(uid,publish) {const scope=this.e.requireScope(uid);if(publish&&(scope===PRIVATE_SCOPE||!this.e.s.groups[scope]))throw Error("هذه القائمة ليست مجموعة مرتبطة. احفظ دون نشر، أو أعد ربط المجموعة.");}
  saveRows(uid,action,nonce) {
    const rows=[[["💾 حفظ فقط",`${action}:${nonce}`]]],scope=this.e.requireScope(uid);
    if(scope!==PRIVATE_SCOPE&&this.e.s.groups[scope])rows.push([["🔄 حفظ وتحديث المجموعة",`${action}:${nonce}:pub`]]);
    rows.push(BACK);return rows;
  }
  preview(uid,layout,buttons,focusId) {
    const e=this.e,scope=e.requireScope(uid),all=buttons??e.sorted(true,scope),index=all.findIndex(b=>b.id===focusId),grid=menuGrid(all,layout,index<0?0:Math.floor(index/layout.pageSize)),position=grid.positions.find(p=>p.id===focusId),button=all[index];
    const focus=position?`🔎 ${button.label}\nالصف ${position.row} • الموضع ${position.column} من ${position.columns} في الصف\n`:"";
    e.q("sendMessage",{chat_id:uid,text:`👁 معاينة مؤقتة فقط • ${e.title(scope)}\n${focus}${layout.heading||"اختر زرًا من الفهرس 👇"}\n${grid.pages>1?`الصفحة ${grid.page+1} من ${grid.pages}.\n`:""}لم تُحفظ التغييرات ولم تُنشر في المجموعة.`,reply_markup:grid.rows.length?{keyboard:grid.rows,resize_keyboard:layout.resize,...keyboardVisibility(layout),input_field_placeholder:layout.placeholder}:{remove_keyboard:true}});
  }
  beginLayout(uid,edit,columns) {
    const e=this.e,scope=e.requireScope(uid),layout=currentMenu(e.s.collections[scope]);if(columns!==undefined){layout.pattern=[n(columns)];delete layout.adaptive;}
    this.saveDraft(uid,"layout_edit",{layout:validateMenuLayout(layout),revision:e.s.collections[scope].revision});this.layoutPanel(uid,"main",edit);
  }
  layoutPanel(uid,category="main",edit) {
    const e=this.e,d=this.draft(uid,["layout_edit"]),t=d.nonce;let rows;
    if(category==="presets")rows=pairs(Object.entries(PRESETS).map(([key,p])=>[key==="index"&&["numbers","arabic"].includes(d.layout.decoration)?"✅ "+p.name+" (اضغط للإزالة)":(key==="fit"?(d.layout.adaptive?"✅ 📐 ":"📐 "):"")+p.name,`lp:${key}:${t}`]));
    else if(category==="colors")rows=pairs(Object.entries(THEMES).map(([key,name])=>[name,`lt:${key}:${t}`]));
    else if(category==="decor")rows=pairs(Object.entries(DECORATIONS).map(([key,name])=>[name,`ld:${key}:${t}`]));
    else if(category==="options")rows=[[[`${d.layout.manualOpen?"✅":"⬜"} لوحة محفوظة وفتح من الأيقونة`,`lo:manualOpen:${t}`]],[[`${!d.layout.manualOpen&&d.layout.persistent?"✅":"⬜"} لوحة دائمة`,`lo:persistent:${t}`]],[[`${!d.layout.manualOpen&&d.layout.oneTime?"✅":"⬜"} طيّ بعد الضغط (قد يخفي المربع بالآيفون)`,`lo:oneTime:${t}`]],[[`${d.layout.resize?"✅":"⬜"} ارتفاع تلقائي`,`lo:resize:${t}`]],[["✏️ عنوان الفهرس",`ltext:heading:${t}`],["✏️ نص خانة الإدخال",`ltext:placeholder:${t}`]]];
    else if(category==="main") {
      rows=[[["🧩 قوالب الصفوف",`lcat:presets:${t}`],["✏️ صفوف مخصصة",`lcustom:${t}`]],[["🎨 الألوان",`lcat:colors:${t}`],["🔢 الترقيم والزخرفة",`lcat:decor:${t}`]],[["⚙️ خيارات الفهرس",`lcat:options:${t}`],["👁 معاينة",`lpreview:${t}`]],[["↩️ إعدادات بسيطة",`lreset:${t}`]]];
      if(e.s.collections[e.requireScope(uid)].previousMenuLayout)rows.push([["↶ التنسيق السابق",`lprev:${t}`]]);
    } else throw Error("قسم تنسيق غير صالح.");
    if(category!=="main")rows.push([["↩️ مسودة التنسيق",`lcat:main:${t}`]]);
    const summary=`📍 ${e.title(e.requireScope(uid))}\n🎨 مسودة تنسيق الأزرار\n${d.layout.adaptive?"📐 توزيع الصفوف حسب طول الأزرار":`الصفوف المتكررة: ${d.layout.pattern.join(" – ")}`}\nكل الأزرار في صفحة واحدة\n${THEMES[d.layout.theme]} • ${DECORATIONS[d.layout.decoration]}\n${d.layout.heading?"عنوان: "+d.layout.heading.slice(0,150)+"\n":""}\nكل الخيارات اختيارية. جرّب المعاينة ثم احفظ؛ إغلاق المسودة لا يغيّر القائمة الحالية.`;
    e.panel(uid,summary,[...rows,...this.saveRows(uid,"lsave",t)],edit);
  }
  orderPanel(uid,edit) {
    const e=this.e,scope=e.requireScope(uid),rows=[[["🔤 أبجدي: العربية ثم الإنجليزية","sortreview"],["🔥 الأكثر طلباً","sortpopular"]],[["🖐 اختر الأول ثم الثاني","manual:0"],["📝 إرسال ترتيب كنص","orderpaste"]]];
    const c=e.s.collections[scope];rows.push([[(c.autoSortPopular===true?'✅ ':'⬜ ')+POPULAR_AUTO_LABEL,`orderauto:${c.autoSortPopular===true?0:1}:${c.revision}`]]);
    if(e.s.collections[scope].previousOrder?.length)rows.push([["↶ الرجوع للترتيب السابق","orderundo"]]);
    e.panel(uid,`📍 ${e.title(scope)}\n🔢 ترتيب الأزرار\nاختر الطريقة. لا يتغير الترتيب حتى تراجع القائمة وتؤكد الحفظ. يمكنك اختيار بعض الأزرار أولًا، وتبقى بقية الأزرار بترتيبها الحالي.\nالفرز الأبجدي يراعي العربية قبل الإنجليزية، ويتجاهل التشكيل والزخارف في المقارنة، ويرتب الأرقام طبيعيًا.`,[...rows,BACK],edit);
  }
  reviewOrder(uid,ids,revision,kind,edit,options={}) {
    const e=this.e,scope=e.requireScope(uid),current=e.sorted(false,scope),selected=new Set(ids);
    if(selected.size!==ids.length||ids.some(id=>!current.some(b=>b.id===id)))throw Error("توجد أزرار غير صالحة أو مكررة في الترتيب.");
    ids=[...ids,...current.filter(b=>!selected.has(b.id)).map(b=>b.id)];
    const manualNonce=kind==='manual'?this.e.s.sessions[uid]?.data.nonce:undefined;
    this.saveDraft(uid,"order_review",{ids,revision,kind,...options,...(manualNonce?{manualNonce}:{})});this.orderReviewPanel(uid,edit);
  }
  orderReviewPanel(uid,edit) {
    const e=this.e,d=this.draft(uid,["order_review"]),scope=e.requireScope(uid),popular=['popular','popular_auto'].includes(d.kind),text=popular?formatPopularSummary(d.ids.map(id=>e.button(id,scope)).filter(Boolean),e.s.counts,e.config.fastCounts):d.ids.slice(0,18).map((id,i)=>`${i+1}. ${e.button(id,scope)?.label.slice(0,55)??"زر تغيّر"}`).join("\n");
    const automatic=d.autoSortPopular??(d.kind==='popular'&&e.s.collections[scope].autoSortPopular===true);
    const note=automatic?'\nبعد الحفظ، يُعاد ترتيب الردود داخل كل قسم حسب الأكثر طلباً عند الريفرش، وتبقى الفواصل ثابتة.'+'\nويفحص البوت الترتيب كل 15 دقيقة مع أول جواب مناسب، ويحمل الجواب اللوحة الجديدة إذا تغيرت المراكز، دون رسالة إضافية.':d.autoSortPopular===false||e.s.collections[scope].autoSortPopular===true?'\nالتحديث التلقائي للترتيب متوقف بعد الحفظ.':'';
    e.panel(uid,`📍 ${e.title(scope)}\n👁 معاينة الترتيب المقترح (${d.ids.length} زر)\n${text}${!popular&&d.ids.length>18?`\n… و${d.ids.length-18} زرًا أخرى.`:""}\n\nالترتيب الحالي محفوظ حتى تضغط حفظ. الفرز يطبّق مرة واحدة عند التأكيد؛ الردود الجديدة تُضاف للنهاية.`+note,[[["👁 معاينة الفهرس",`lpreview:${d.nonce}`]],...this.saveRows(uid,"orderapply",d.nonce)],edit);
  }
  manualPanel(uid,page=0,edit) {
    const e=this.e,d=this.draft(uid,["order_manual"]),scope=e.requireScope(uid);this.scopeRevision(uid,d);
    const all=e.sorted(false,scope),rows=pairs(all.map(b=>{const index=d.ids.indexOf(b.id);return [(index<0?'':`${index+1}. `)+b.label+(index<0?'':' ✅'),`orderpick:${b.id}~${index<0?1:0}:${d.nonce}:0`];}));
    rows.push([["↶ إلغاء آخر اختيار",`manualundo:${d.nonce}`]]);
    rows.push([["👁 أكمل البقية وراجع",`manualrest:${d.nonce}`]],BACK);
    const picked=d.ids.slice(0,12).map((id,i)=>`${i+1}. ${e.button(id,scope).label.slice(0,45)}`).join("\n");
    const text=`📍 ${e.title(scope)}\n🖐 اختر الزر رقم ${d.ids.length+1}\n${picked}${d.ids.length>12?`\nو${d.ids.length-12} اختيارات أخرى.`:""}\n\nاختياراتك مسودة فقط. «أكمل البقية وراجع» يضيف الأزرار المتبقية بترتيبها الحالي، ثم يطلب تأكيد الحفظ.`;
    if(rows.reduce((n,row)=>n+row.length,0)>90){
      const buttons=e.scopedRows(uid,rows).map(row=>row.map(([text,callback_data])=>({text,callback_data})));
      e.q(edit?'editMessageText':'sendRichMessage',{chat_id:uid,rich_message:{blocks:[{type:'paragraph',text},...buttons.map(buttons=>({type:'buttons',buttons}))]},...(edit?{message_id:edit}:{})});
    }else e.panel(uid,text,rows,edit);
  }
  beginLinks(uid,id,revision,edit) {
    const e=this.e,b=e.button(n(id),e.requireScope(uid));if(!b||b.revision!==n(revision))throw Error("تغير الرد. افتح تفاصيله مجددًا.");
    if(!b.inlineKeyboard?.length)throw Error("أضف أزرار روابط أولًا من «أزرار الروابط»، ثم نسّقها هنا.");
    this.saveDraft(uid,"link_format",{id:b.id,revision:b.revision,keyboard:structuredClone(b.inlineKeyboard)});this.linkPanel(uid,edit);
  }
  linkPanel(uid,edit) {
    const e=this.e,d=this.draft(uid,["link_format"]),b=e.button(d.id,e.requireScope(uid));
    e.panel(uid,`🔗 مسودة تنسيق روابط: ${b?.label??"رد تغيّر"}\n${d.keyboard.flat().length} زر • الصفوف: ${d.keyboard.map(r=>r.length).join(" – ")}\nتغيير الشكل أو اللون يحفظ العناوين والروابط وترتيبها. النص والصورة لا يتغيران. لا يُطبّق شيء قبل الحفظ.`,[...pairs([...[1,2,3,4,6,8].map(count=>[`${count} في الصف`,`lshape:${count}:${d.nonce}`]),["زر رئيسي ثم أزواج",`lshape:hero:${d.nonce}`],["متدرج 1–2–3",`lshape:steps:${d.nonce}`],["✏️ صفوف مخصصة",`lrows:${d.nonce}`]]),...pairs(Object.entries(THEMES).map(([key,name])=>[name,`lcolor:${key}:${d.nonce}`])),[["👁 معاينة الرد",`lshow:${d.nonce}`]],...this.saveRows(uid,"linksave",d.nonce)],edit);
  }
  buttonDraft(uid,nonce,steps=["layout_button"]) {
    const d=this.draft(uid,steps,nonce),scope=this.e.requireScope(uid),b=this.e.button(d.id,scope);
    if(!b||b.revision!==d.revision||this.e.s.collections[scope].revision!==d.collectionRevision)throw Error("تغير الزر أو قائمة المجموعة منذ المعاينة. افتح تصميم الزر مجددًا لمراجعة مكانه قبل الحفظ.");
    return d;
  }
  proposedButtonMenu(uid,d) {
    const e=this.e,scope=e.requireScope(uid);
    return d.ids.map(id=>e.button(id,scope)).filter(b=>b&&(b.enabled||b.id===d.id)).map(b=>b.id===d.id?{...b,menuStyle:d.style==="inherit"?undefined:d.style,menuPlacement:validateButtonPlacement(d.placement),menuIcon:validateMenuIcon(d.icon)}:b);
  }
  buttonStylePanel(uid,edit,category="main") {
    const e=this.e,s=e.s.sessions[uid],d=this.buttonDraft(uid,s.data.nonce),scope=e.requireScope(uid),b=e.button(d.id,scope),t=d.nonce,all=this.proposedButtonMenu(uid,d),index=all.findIndex(v=>v.id===d.id),config=currentMenu(e.s.collections[scope]),grid=menuGrid(all,config,Math.floor(index/config.pageSize)),pos=grid.positions.find(v=>v.id===d.id);let rows;
    if(category==="color")rows=pairs([["حسب القالب","inherit"],...Object.entries(THEMES).filter(([k])=>["default","primary","success","danger"].includes(k)).map(([key,label])=>[label,key])].map(([label,key])=>[`${d.style===key?"✅ ":""}${label}`,`bschoose:${key}:${t}`]));
    else if(category==="size")rows=pairs([["حسب القالب","inherit"],["سطر كامل",1],["مع زر ثانٍ (2)",2],["3 أزرار في الصف",3],["4 أزرار في الصف",4],["5 أزرار في الصف",5],["مصغّر (6)",6]].map(([label,size])=>[`${(d.placement.rowSize??"inherit")===size?"✅ ":""}${label}`,`bssize:${size}:${t}`]));
    else if(category==="place")rows=[[["⏫ أول زر",`bsmove:first:${t}`],["⏬ آخر زر",`bsmove:last:${t}`]],[["⬆️ موضع للأعلى",`bsmove:up:${t}`],["⬇️ موضع للأسفل",`bsmove:down:${t}`]],[["قبل زر أختاره",`bsanchors:before:0:${t}`],["بعد زر أختاره",`bsanchors:after:0:${t}`]],[["🔢 كتابة رقم الموضع",`bsnumber:${t}`]]];
    else if(category==="breaks")rows=[[[`${d.placement.breakBefore?"✅":"⬜"} يبدأ سطرًا جديدًا`,`bsbreak:before:${t}`]],[[`${d.placement.breakAfter?"✅":"⬜"} ينتهي السطر بعده`,`bsbreak:after:${t}`]]];
    else if(category==="main")rows=[[["🎨 لون هذا الزر",`bscat:color:${t}`],["↔️ حجم هذا الزر",`bscat:size:${t}`]],[["📍 مكان هذا الزر",`bscat:place:${t}`],["🧱 حدود الصف",`bscat:breaks:${t}`]],[["✨ إيموجي بريميوم",`bsicon:${t}`]],...(d.icon?[[["🗑 إزالة أيقونة بريميوم",`bsnoicon:${t}`]]]:[]),[["↩️ إلغاء تخصيصه",`bsreset:${t}`]]];
    else throw Error("قسم تصميم غير صالح.");
    if(category!=="main")rows.push([["↩️ تصميم هذا الزر",`bscat:main:${t}`]]);
    rows.push([["👁 معاينة الزر ومكانه",`lpreview:${t}`]]);
    const size=d.placement.rowSize===1?"سطر كامل":d.placement.rowSize?`${d.placement.rowSize} أزرار في صفه`:"حسب قالب المجموعة",position=pos?`الصف ${pos.row} • الموضع ${pos.column} من ${pos.columns} • الصفحة ${grid.page+1}`:"";
    const warning=(d.icon?"\n✨ أيقونة بريميوم محفوظة. ظهورها يحتاج صلاحية الإيموجي للبوت في تليجرام.":"")+(pos&&d.placement.rowSize&&pos.columns<d.placement.rowSize?"\n⚠️ هذا الصف يحتوي أزرارًا أقل من الحجم المختار؛ يتسع الزر وفق الموجود. جرّب نقله قبل أزرار أخرى أو تعديل حدود الصف.":"");
    e.panel(uid,`📍 ${e.title(scope)}\n🛠 تصميم هذا الزر: ${b.label}\n🎨 اللون: ${d.style==="inherit"?"حسب قالب المجموعة":THEMES[d.style]}\n↔️ الحجم: ${size}\n🔢 ترتيبه: ${d.ids.indexOf(d.id)+1} من ${d.ids.length}\n${position}${!b.enabled?"\n⏸ الزر مخفي؛ يظهر هنا للمعاينة فقط.":""}${warning}\n\nالحجم يتحدد بعدد الأزرار في الصف؛ العرض والارتفاع النهائيان حسب تليجرام. «الموضع» داخل الصف بحسب ترتيب الأزرار، واتجاه العرض حسب التطبيق.\nكل اختياراتك مسودة حتى تحفظها.`,[...rows,...this.saveRows(uid,"bssave",t),[["↩️ تفاصيل هذا الزر",`button:${d.id}`]]],edit);
  }
  buttonAnchors(uid,d,side,page=0,edit) {
    if(!["before","after"].includes(side))throw Error("موضع غير صالح.");
    const e=this.e,scope=e.requireScope(uid),others=d.ids.filter(id=>id!==d.id),pages=Math.max(1,Math.ceil(others.length/8));page=Math.max(0,Math.min(page,pages-1));
    const rows=others.slice(page*8,(page+1)*8).map(id=>[[e.button(id,scope).label.slice(0,45),`bsanchor:${side}:${id}:${d.nonce}`]]),nav=[];
    if(page)nav.push(["السابق",`bsanchors:${side}:${page-1}:${d.nonce}`]);if(page+1<pages)nav.push(["التالي",`bsanchors:${side}:${page+1}:${d.nonce}`]);if(nav.length)rows.push(nav);
    rows.push([["↩️ تصميم هذا الزر",`bscat:main:${d.nonce}`]]);
    e.panel(uid,`📍 اختر الزر الذي تريد وضع «${e.button(d.id,scope).label}» ${side==="before"?"قبله":"بعده"}.\nيحفظ بقية الأزرار بترتيبها. الاختيار مسودة قبل الحفظ.`,rows,edit);
  }
  saved(uid,scope,publish,text,edit) {
    const e=this.e;e.clear(uid);if(publish)e.publish(uid,scope);e.panel(uid,text+" ✅\n"+(publish?e.publicationNotice():"الحفظ لا ينشر رسالة للمجموعة. اضغط تحديث الأزرار من الخاص لتجهيز تحديث اللوحة مع رد فعلي."),[[["👁 تجربة الأزرار","preview"]],...(scope!==PRIVATE_SCOPE&&e.s.groups[scope]?[[["🔄 تحديث الردود والأزرار","refresh"]]]:[]),BACK],edit);
  }
  dispatch(a,p,uid,edit) {
    const e=this.e,scope=e.requireScope(uid);
    if(a==="layout"||a==="columns"){this.beginLayout(uid,edit,a==="columns"?p[1]:undefined);return;}
    if(a==="order"){e.clear(uid);this.orderPanel(uid,edit);return;}
    if(a==="sortreview"){const all=e.sorted(false,scope);this.reviewOrder(uid,alphabetize(all).map(b=>b.id),e.s.collections[scope].revision,"alphabetical",edit);return;}
    if(a==="sortpopular"){const all=e.sorted(false,scope);this.reviewOrder(uid,popularSort(all,e.s.counts,e.config.fastCounts).map(b=>b.id),e.s.collections[scope].revision,'popular',edit);return;}
    if(a==="orderauto"){
      const c=e.s.collections[scope];if(p.length!==3||!['0','1'].includes(p[1])||n(p[2])!==c.revision)throw Error("تغيرت القائمة منذ المعاينة. ابدأ مجددًا لمراجعة التغييرات قبل الحفظ.");
      const enabled=p[1]==='1',all=e.sorted(false,scope),ordered=enabled?popularSort(all,e.s.counts,e.config.fastCounts):all;
      this.reviewOrder(uid,ordered.map(b=>b.id),c.revision,'popular_auto',edit,{autoSortPopular:enabled});return;
    }
    if(a==="orderundo"){const previous=e.s.collections[scope].previousOrder;if(!previous?.length)throw Error("لا يوجد ترتيب سابق محفوظ.");const available=new Set(e.sorted(false,scope).map(b=>b.id));this.reviewOrder(uid,previous.filter(id=>available.has(id)),e.s.collections[scope].revision,"undo",edit,{autoSortPopular:false});return;}
    if(a==="manual") {
      if(p[2]===undefined)this.saveDraft(uid,"order_manual",{ids:[],revision:e.s.collections[scope].revision});else this.draft(uid,["order_manual"],p[2]);
      this.manualPanel(uid,n(p[1]??0),edit);return;
    }
    if(a==="orderpaste") {
      this.saveDraft(uid,"order_input",{revision:e.s.collections[scope].revision});
      e.panel(uid,"أرسل أسماء الأزرار بالترتيب الذي تريده، كل اسم بسطر. تستطيع إرسال أرقام مواضعها الحالية بدل الأسماء. ابدأ بالأزرار المهمة فقط؛ البقية تحتفظ بترتيبها، ثم تظهر المعاينة قبل الحفظ.\n\n"+e.sorted(false,scope).slice(0,35).map((b,i)=>`${i+1}. ${b.label.slice(0,55)}`).join("\n"),[BACK],edit);return;
    }
    if(["orderpick","manualundo","manualrest"].includes(a)) {
      const active=e.s.sessions[uid],nonce=a==='orderpick'?p[2]:p[1];if(active?.step==='order_review'&&active.data.manualNonce===nonce)return;
      const d=this.draft(uid,["order_manual"],a==="orderpick"?p[2]:p[1]);this.scopeRevision(uid,d);
      if(a==="manualrest"){this.reviewOrder(uid,d.ids,d.revision,"manual",edit);return;}
      if(a==="manualundo")d.ids.pop();else {
        const match=String(p[1]).match(/^(\d+)~([01])$/),id=n(match?match[1]:p[1]);if(!e.button(id,scope))throw Error("هذا الزر غير متاح للاختيار. حدّث مسودة الترتيب.");
        d.selectionEvents??={};if((d.selectionEvents[id]??-1)>=e.updateId)return;d.selectionEvents[id]=e.updateId;
        const selected=d.ids.includes(id),wanted=match?match[2]==='1':!selected;if(selected===wanted)return;
        d.orderTrail=(d.orderTrail??d.ids.map((id,i)=>({id,event:i-d.ids.length}))).filter(v=>d.ids.includes(v.id)&&v.id!==id);
        if(wanted)d.orderTrail.push({id,event:e.updateId});d.orderTrail.sort((a,b)=>a.event-b.event||a.id-b.id);d.ids=d.orderTrail.map(v=>v.id);
      }
      if(d.ids.length===e.sorted(false,scope).length){this.reviewOrder(uid,d.ids,d.revision,'manual',edit);return;}
      this.saveDraft(uid,"order_manual",d);this.manualPanel(uid,a==="orderpick"?n(p[3]):0,edit);return;
    }
    if(a==="orderapply") {
      const d=this.draft(uid,["order_review"],p[1]);this.scopeRevision(uid,d);const publish=p[2]==="pub";this.canPublish(uid,publish);
      const previous=e.sorted(false,scope).map(b=>b.id);if(d.ids.length!==previous.length||new Set(d.ids).size!==previous.length||d.ids.some(id=>!e.button(id,scope)))throw Error("تغيرت الأزرار. راجع الترتيب مجددًا.");
      const c=e.s.collections[scope],all=e.sorted(false,scope);c.previousOrder=previous;
      if(['popular','popular_auto','undo'].includes(d.kind))applyMenuOrder(all,d.ids.map(id=>e.button(id,scope)),true);
      else d.ids.forEach((id,i)=>{const b=e.button(id,scope);b.position=i;b.revision++;});
      if(typeof d.autoSortPopular==='boolean')c.autoSortPopular=d.autoSortPopular;
      else if(d.kind!=='popular'&&c.autoSortPopular===true)c.autoSortPopular=false;
      e.change(uid,"order",d.kind);this.saved(uid,scope,publish,"تم حفظ الترتيب المختار",edit);return;
    }
    if(a==="lpreview") {
      const d=this.draft(uid,["layout_edit","layout_button","order_review"],p[1]);let config=currentMenu(e.s.collections[scope]),all=e.sorted(true,scope);
      if(e.s.sessions[uid].step==="layout_edit"){config=d.layout;if(d.resetPlacements)all=all.map(({menuPlacement,...button})=>button);}
      if(e.s.sessions[uid].step==="order_review")all=d.ids.map(id=>e.button(id,scope)).filter(b=>b?.enabled);
      const individual=e.s.sessions[uid].step==="layout_button";
      if(individual)all=this.proposedButtonMenu(uid,this.buttonDraft(uid,p[1]));
      this.preview(uid,config,all,individual?d.id:undefined);return;
    }
    if(a==="lcat"){this.draft(uid,["layout_edit"],p[2]);this.layoutPanel(uid,p[1],edit);return;}
    if(["lp","lt","ld","ls","lo","lcustom","ltext","lreset","lprev","lsave"].includes(a)) {
      const tail=["lcustom","lreset","lprev","lsave"].includes(a)?p[1]:p[2],d=this.draft(uid,["layout_edit"],tail);
      if(a==="lsave") {
        this.scopeRevision(uid,d);const publish=p[2]==="pub";this.canPublish(uid,publish);const layout=validateMenuLayout(d.layout);
        e.s.collections[scope].previousMenuLayout=currentMenu(e.s.collections[scope]);e.s.collections[scope].menuLayout=layout;e.s.collections[scope].columns=layout.pattern[0];if(scope===PRIVATE_SCOPE)e.s.columns=layout.pattern[0];
        if(d.resetPlacements&&layout.adaptive)for(const b of e.sorted(false,scope))if(b.menuPlacement){delete b.menuPlacement;b.revision++;}
        e.change(uid,"menu_layout");this.saved(uid,scope,publish,"تم حفظ تنسيق الفهرس",edit);return;
      }
      if(a==="lcustom"){delete d.resetPlacements;e.session(uid,"layout_rows",d);e.panel(uid,"أرسل نمط الصفوف مثل 1-3-2 أو ١-٣-٢. يتكرر النمط على كل الأزرار، وآخر صف يأخذ الأزرار المتبقية. من 1 إلى 6 أزرار في الصف. لا يحفظ قبل التأكيد.",[BACK],edit);return;}
      if(a==="ltext") {if(!["heading","placeholder"].includes(p[1]))throw Error("حقل غير صالح.");e.session(uid,"layout_text",{...d,field:p[1]});e.panel(uid,p[1]==="heading"?"أرسل عنوان الفهرس (حتى 500 حرف)، أو - للعودة للعنوان الافتراضي.":"أرسل نص خانة الإدخال (حتى 64 حرفًا)، أو - للنص الافتراضي.",[BACK],edit);return;}
      if(a==="lp"){if(!Object.hasOwn(PRESETS,p[1]))throw Error("قالب غير صالح.");const preset=PRESETS[p[1]],removeIndex=p[1]==="index"&&["numbers","arabic"].includes(d.layout.decoration);d.layout=removeIndex?{...d.layout,decoration:"plain"}:{...d.layout,adaptive:false,...preset};if(!removeIndex){if(p[1]==="fit")d.resetPlacements=true;else delete d.resetPlacements;}delete d.layout.name;}
      if(a==="lt")d.layout.theme=p[1];if(a==="ld")d.layout.decoration=p[1];if(a==="ls")d.layout.pageSize=n(p[1]);
      if(a==="lo"){
        const key=p[1];if(!["persistent","oneTime","resize","manualOpen"].includes(key))throw Error("خيار غير صالح.");
        d.layout[key]=["persistent","oneTime"].includes(key)&&d.layout.manualOpen?true:!d.layout[key];
        if(key==="manualOpen"&&d.layout.manualOpen){d.layout.persistent=false;d.layout.oneTime=false;}
        if(key==="persistent"&&d.layout.persistent){d.layout.manualOpen=false;d.layout.oneTime=false;}
        if(key==="oneTime"&&d.layout.oneTime){d.layout.manualOpen=false;d.layout.persistent=false;}
      }
      if(a==="lreset"){delete d.resetPlacements;d.layout=validateMenuLayout(undefined,2);}
      if(a==="lprev"){if(!e.s.collections[scope].previousMenuLayout)throw Error("لا يوجد تنسيق سابق.");delete d.resetPlacements;d.layout=validateMenuLayout(e.s.collections[scope].previousMenuLayout);}
      d.layout=validateMenuLayout(d.layout);this.saveDraft(uid,"layout_edit",d);this.layoutPanel(uid,"main",edit);return;
    }
    if(a==="lfmt"){this.beginLinks(uid,p[1],p[2],edit);return;}
    if(["lshape","lcolor","lrows","lshow","linksave"].includes(a)) {
      const d=this.draft(uid,["link_format"],["lshape","lcolor"].includes(a)?p[2]:p[1]),b=e.button(d.id,scope);if(!b||b.revision!==d.revision)throw Error("تغير الرد منذ المعاينة. افتح تنسيق الروابط مجددًا.");
      if(a==="linksave"){const publish=p[2]==="pub";this.canPublish(uid,publish);b.inlineKeyboard=validateInlineKeyboard(d.keyboard);b.revision++;e.change(uid,"link_format",b.id);e.show(uid,b);this.saved(uid,scope,publish,"تم حفظ تنسيق أزرار الروابط",edit);return;}
      if(a==="lshow"){e.queueResponse(b.method,{...b.payload,chat_id:uid,reply_markup:{inline_keyboard:d.keyboard}});return;}
      if(a==="lrows"){e.session(uid,"link_rows",d);e.panel(uid,"أرسل نمط الصفوف مثل 1-3-2. يتكرر النمط حتى تنتهي الروابط. من 1 إلى 8 أزرار في الصف. لا تتغير الروابط قبل الحفظ.",[BACK],edit);return;}
      if(a==="lshape")d.keyboard=shapeLinks(d.keyboard,p[1]==="hero"?[1,2,2]:p[1]==="steps"?[1,2,3]:[n(p[1])]);else d.keyboard=colorLinks(d.keyboard,p[1]);
      this.saveDraft(uid,"link_format",d);this.linkPanel(uid,edit);return;
    }
    if(a==="bst") {
      const b=e.button(n(p[1]),scope);if(!b||b.revision!==n(p[2]))throw Error("تغير الزر. افتحه مجددًا.");
      this.saveDraft(uid,"layout_button",{id:b.id,revision:b.revision,collectionRevision:e.s.collections[scope].revision,ids:e.sorted(false,scope).map(b=>b.id),style:b.menuStyle??"inherit",placement:validateButtonPlacement(b.menuPlacement)??{},icon:validateMenuIcon(b.menuIcon)});this.buttonStylePanel(uid,edit);return;
    }
    if(["bschoose","bssave","bscat","bssize","bsbreak","bsmove","bsnumber","bsanchors","bsanchor","bsreset","bsicon","bsnoicon"].includes(a)) {
      const nonce=["bssave","bsnumber","bsreset","bsicon","bsnoicon"].includes(a)?p[1]:["bsanchors","bsanchor"].includes(a)?p[3]:p[2],d=this.buttonDraft(uid,nonce),b=e.button(d.id,scope);
      if(a==="bsicon"){
        e.session(uid,"layout_button_emoji",d);e.panel(uid,`أرسل إيموجي بريميوم واحدًا من لوحة تليجرام، أو حوّل رسالة تحتويه. نحفظ معرّفه الأصلي دون تحويله لإيموجي عادي.\n\nتليجرام يعرض أيقونة واحدة قبل اسم الزر. ظهورها يتطلب اشتراك مالك البوت في BotFather ببريميوم أو صلاحية الإيموجي الأخرى التي يدعمها تليجرام.\nالاختيار مسودة حتى تحفظه.`,[BACK],edit);return;
      }
      if(a==="bscat"){this.buttonStylePanel(uid,edit,p[1]);return;}
      if(a==="bsanchors"){this.buttonAnchors(uid,d,p[1],n(p[2]),edit);return;}
      if(a==="bsnumber"){
        e.session(uid,"layout_button_position",d);e.panel(uid,`أرسل رقم موضع «${b.label}» من 1 إلى ${d.ids.length}، مثل 3 أو ٣.\nالموضع يحدد ترتيبه في قائمة هذه المجموعة، ثم تعرض المعاينة قبل الحفظ.`,[BACK],edit);return;
      }
      if(a==="bssave") {
        const publish=p[2]==="pub";this.canPublish(uid,publish);
        const style=d.style==="inherit"?undefined:validateMenuStyle(d.style),placement=validateButtonPlacement(d.placement),previous=e.sorted(false,scope).map(v=>v.id);
        if(d.ids.length!==previous.length||new Set(d.ids).size!==previous.length||d.ids.some(id=>!e.button(id,scope)))throw Error("تغيرت الأزرار. افتح تصميم الزر مجددًا.");
        if(d.ids.some((id,i)=>id!==previous[i])) {
          e.s.collections[scope].previousOrder=previous;
          if(e.s.collections[scope].autoSortPopular===true)e.s.collections[scope].autoSortPopular=false;
          d.ids.forEach((id,i)=>{const other=e.button(id,scope);if(other.position!==i){other.position=i;if(other.id!==b.id)other.revision++;}});
        }
        if(style===undefined)delete b.menuStyle;else b.menuStyle=style;if(placement)b.menuPlacement=placement;else delete b.menuPlacement;
        const icon=validateMenuIcon(d.icon);if(icon)b.menuIcon=icon;else delete b.menuIcon;
        b.revision++;e.change(uid,"button_design",b.id);this.saved(uid,scope,publish,"تم حفظ تصميم هذا الزر",edit);return;
      }
      if(a==="bschoose"){if(p[1]!=="inherit")validateMenuStyle(p[1]);d.style=p[1];}
      if(a==="bssize"){if(p[1]==="inherit")delete d.placement.rowSize;else d.placement.rowSize=n(p[1]);}
      if(a==="bsbreak"){if(!["before","after"].includes(p[1]))throw Error("حد الصف غير صالح.");const field=p[1]==="before"?"breakBefore":"breakAfter";d.placement[field]=!d.placement[field];}
      if(a==="bsmove") {
        if(!["first","last","up","down"].includes(p[1]))throw Error("موضع غير صالح.");
        const index=d.ids.indexOf(d.id),position=p[1]==="first"?0:p[1]==="last"?d.ids.length-1:Math.max(0,Math.min(d.ids.length-1,index+(p[1]==="up"?-1:1)));
        d.ids=moveMenuButton(d.ids.map(id=>e.button(id,scope)),d.id,position).map(b=>b.id);
      }
      if(a==="bsanchor") {
        if(!["before","after"].includes(p[1]))throw Error("موضع غير صالح.");const id=n(p[2]),others=d.ids.filter(id=>id!==d.id),index=others.indexOf(id);if(index<0)throw Error("اختر زرًا آخر من هذه المجموعة.");
        d.ids=moveMenuButton(d.ids.map(id=>e.button(id,scope)),d.id,index+(p[1]==="after"?1:0)).map(b=>b.id);
      }
      if(a==="bsreset"){d.style="inherit";d.placement={};}
      if(a==="bsnoicon")delete d.icon;
      d.placement=validateButtonPlacement(d.placement)??{};this.saveDraft(uid,"layout_button",d);this.buttonStylePanel(uid,edit,a==="bschoose"?"color":a==="bssize"?"size":a==="bsbreak"?"breaks":["bsmove","bsanchor"].includes(a)?"place":"main");return;
    }
    throw Error("خيار تنسيق غير صالح.");
  }
  input(m,session) {
    if(!["order_input","layout_rows","layout_text","link_rows","layout_button_position","layout_button_emoji"].includes(session.step))return false;
    const e=this.e,uid=m.from.id,d=structuredClone(session.data),scope=e.requireScope(uid);
    if(session.step==="layout_button_emoji") {
      const data=this.buttonDraft(uid,d.nonce,["layout_button_emoji"]);data.icon=iconFromMessage(m);
      this.saveDraft(uid,"layout_button",data);this.buttonStylePanel(uid);return true;
    }
    if(typeof m.text!=="string")throw Error("أرسل الإعداد كنص.");
    if(session.step==="layout_button_position") {
      const data=this.buttonDraft(uid,d.nonce,["layout_button_position"]),digits=m.text.trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776));
      if(!/^\d+$/.test(digits))throw Error("أرسل رقم الموضع فقط، مثل 3 أو ٣.");
      data.ids=moveMenuButton(data.ids.map(id=>e.button(id,scope)),data.id,n(digits)-1).map(b=>b.id);this.saveDraft(uid,"layout_button",data);this.buttonStylePanel(uid);return true;
    }
    if(session.step==="order_input") {
      this.scopeRevision(uid,d);const all=e.sorted(false,scope),lines=m.text.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean),ids=[];
      if(!lines.length)throw Error("أرسل اسم زر واحد على الأقل.");
      for(const line of lines){const name=line.replace(/^\d+[.)]\s+/,""),exact=all.find(b=>b.key===norm(line))??all.find(b=>b.key===norm(name));let b=exact;
        if(!b&&/^[0-9٠-٩۰-۹]+$/.test(line)){const digits=line.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776));b=all[Number(digits)-1];}
        if(!b)throw Error("الاسم أو الموضع غير موجود في هذه القائمة: "+line.slice(0,80));if(ids.includes(b.id))throw Error("اختر كل زر مرة واحدة فقط.");ids.push(b.id);
      }
      this.reviewOrder(uid,ids,d.revision,"manual");return true;
    }
    if(session.step==="layout_rows"){d.layout.pattern=parsePattern(m.text);delete d.layout.adaptive;}
    if(session.step==="layout_text"){d.layout[d.field]=m.text.trim()==="-"?(d.field==="heading"?"":"اختر من أزرار هضبة"):m.text.trim();d.layout=validateMenuLayout(d.layout);}
    if(session.step==="link_rows"){d.keyboard=shapeLinks(d.keyboard,parsePattern(m.text,8));this.saveDraft(uid,"link_format",d);this.linkPanel(uid);return true;}
    this.saveDraft(uid,"layout_edit",d);this.layoutPanel(uid);return true;
  }
}

// force-deploy-1793395923725
