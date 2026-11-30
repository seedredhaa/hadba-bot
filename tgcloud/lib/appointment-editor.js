import {asciiDigits,parseAppointment,appointmentTokens,renderAppointments,makkahParts} from './appointments.js';
import {selectionToken} from './hadaba-groups.js';
import {takeCustomIcon} from './hadaba-emoji.js';
import {structuredClone} from './portable.js';
export const APPOINTMENT_ACTIONS=new Set(['eventadd','eventlist','eventsave','eventrestart','eventmore','eventrepeat']);
const BACK=[['↩️ لوحة الإدارة','home']];
const fixedPrompts={year:'أرسل السنة الميلادية مثل 2028.\nهذا موعد لمرة واحدة دون تكرار.',month:'أرسل رقم الشهر من 1 إلى 12.',day:'أرسل رقم اليوم.'};
const prompts={year:'أرسل السنة الميلادية مثل 2028.\nللموعد المتكرر اختر كل شهر أو كل سنة أو كل يوم من الأزرار، أو استخدم النجمة * كالسابق.',month:'أرسل رقم الشهر من 1 إلى 12.\nأرسل * بدل الشهر للتكرار الشهري إذا لم تستخدم نجمة للسنة.',day:'أرسل رقم اليوم.\nأرسل * بدل اليوم للتكرار اليومي إذا لم تستخدم نجمة أخرى.',hour:'أرسل الساعة مثل 4 أو 4:30 أو 4:30 م / 4:30 PM.\nإذا كتبت الدقائق مع الساعة أنتقل مباشرة للخطوة التالية.\nكل الأوقات بتوقيت مكة المكرمة.',minute:'أرسل الدقائق من 0 إلى 59.\nأرسل /skip لاختيار 00.',label:'اكتب اسم الزر الذي يظهر للطلاب، مثل مواعيد البترول.',title:'اكتب عنوان هذا الموعد داخل الرد، مثل اختبار التحصيلي أو الراتب.',body:'أرسل جواب الموعد: نصًا منسقًا أو صورة/ملفًا مع الوصف.\nيمكنك كتابة عدة عناوين وصيغ مواعيد في الرسالة نفسها.\nسأضيف الموعد الحالي إن لم يكن موجودًا، وأحفظ أزرار الروابط.\nأرسل /skip لجواب بسيط جاهز.'};
export class AppointmentEditor{
  constructor(engine,helpers){this.e=engine;this.h=helpers;}
  ask(uid,step,data,edit){
    const rows=[];
    if(step==='year'){
      data={...data,inputNonce:selectionToken()};
      if(!data.fixedOnly)rows.push([['📅 موعد غير متكرر',`eventrepeat:once:${data.inputNonce}`]],[['🔁 كل شهر',`eventrepeat:monthly:${data.inputNonce}`],['🔁 كل سنة',`eventrepeat:yearly:${data.inputNonce}`]],[['🔁 كل يوم',`eventrepeat:daily:${data.inputNonce}`]]);
    }
    this.e.session(uid,'event_'+step,data);this.e.panel(uid,`🗓 إضافة موعد${data.fixedOnly?' غير متكرر':''} • ${this.e.title(data.scope??this.e.requireScope(uid))}\n\n${data.fixedOnly&&fixedPrompts[step]||prompts[step]}\n\n/cancel للإلغاء.`,[...rows,BACK],edit);
  }
  dispatch(a,p,uid,edit,m){
    const e=this.e,scope=e.requireScope(uid);
    if(a==='eventrepeat'){
      const session=e.s.sessions[uid],d=session?.data;
      if(session?.step!=='event_year'||session.expires<e.now||d.inputNonce!==p[2]||d.scope!==scope||d.token!==e.context(uid).token)throw Error('هذا الاختيار قديم؛ افتح إضافة موعد من جديد.');
      if(e.s.collections[scope].revision!==d.collectionRevision)throw Error('تغيرت القائمة؛ افتح إضافة الموعد من جديد.');
      const next=structuredClone(d),today=makkahParts(e.now);delete next.inputNonce;
      if(p[1]==='once'){next.fixedOnly=true;this.ask(uid,'year',next,edit);}
      else if(p[1]==='monthly'){next.year=today.year;next.month='*';this.ask(uid,'day',next,edit);}
      else if(p[1]==='yearly'){next.year='*';this.ask(uid,'month',next,edit);}
      else if(p[1]==='daily'){next.year=today.year;next.month=today.month;next.day='*';this.ask(uid,'hour',next,edit);}
      else throw Error('اختر نوع الموعد من الأزرار.');
      return;
    }
    if(a==='eventlist'){
      const all=e.sorted(false,scope).filter(b=>appointmentTokens(b.payload.text??b.payload.caption??b.payload.media?.map(p=>p.caption??'').join('\n')??'').length);
      e.panel(uid,`🗓 المواعيد والعدادات • ${e.title(scope)}\n${all.length} ردًا يحتوي مواعيد. اختر الرد لتعديل نصه أو إضافة موعد إليه.\nيتحدث الحساب عند كل طلب؛ الرسائل المرسلة سابقًا لا تتغير تلقائيًا.`,[[['➕ إضافة موعد','eventadd']],...all.slice(0,40).map(b=>[[b.label,`button:${b.id}`]]),BACK],edit);return;
    }
    if(a==='eventadd'||a==='eventrestart'){
      const data={scope,collectionRevision:e.s.collections[scope].revision};
      if(p[1]){const b=e.button(Number(p[1]),scope);if(!b||b.revision!==Number(p[2]))throw Error('تغير الرد؛ افتحه من جديد قبل إضافة موعد.');data.id=b.id;data.revision=b.revision;}
      this.ask(uid,'year',data,edit);return;
    }
    const session=e.s.sessions[uid],d=session?.data;
    if(session?.step!=='event_review'||session.expires<e.now||d.nonce!==p[1]||d.scope!==scope||d.token!==e.context(uid).token)throw Error('انتهت هذه المعاينة أو تغير اختيار المجموعة. ابدأ من إضافة موعد.');
    if(e.s.collections[scope].revision!==d.collectionRevision)throw Error('تغيرت القائمة منذ المعاينة. ابدأ إضافة الموعد مجددًا لحماية تعديلات الفريق.');
    if(a==='eventmore'){
      if(appointmentTokens(d.response.payload.text??d.response.payload.caption??d.response.payload.media?.[0]?.caption??'').length>=12)throw Error('وصلت إلى الحد: 12 موعدًا في الرد الواحد.');
      const next={scope,collectionRevision:d.collectionRevision,label:d.label,draft:d.response,adding:true,...(d.id?{id:d.id,revision:d.revision}:{}),...(d.menuIcon?{menuIcon:d.menuIcon}:{})};
      this.ask(uid,'year',next,edit);return;
    }
    let b;
    if(d.id){b=e.button(d.id,scope);if(!b||b.revision!==d.revision)throw Error('تغير الرد منذ المعاينة. افتحه مجددًا.');b.payload=d.response.payload;b.revision++;e.change(uid,'appointment_update',b.id);}
    else{
      if(e.s.buttons.length>=1000)throw Error('الحد الإجمالي 1000 زر.');
      if(e.sorted(false,scope).some(b=>b.key===this.h.normalize(d.label)))throw Error('يوجد زر بهذا الاسم؛ اختر اسمًا مختلفًا.');
      b=e.insert(d.label,{...d.response,...(d.menuIcon?{menuIcon:d.menuIcon}:{})},true,scope);e.change(uid,'appointment_create',b.id);
    }
    e.clear(uid);e.respond(m,'تم حفظ المواعيد والعدادات في رد واحد بتوقيت مكة ✅');e.show(uid,b);e.detail(uid,b.id);
    if(!d.id)e.notifyAdd(uid,m.from,[b],scope);
  }
  review(uid,data,response){
    const e=this.e,spec=parseAppointment(`{${data.year}-${data.month}-${data.day} ${String(data.hour).padStart(2,'0')}:${String(data.minute).padStart(2,'0')}}`),r=structuredClone(response);
    if(r.method==='sendSticker')throw Error('الملصق لا يحمل وصفًا. اختر نصًا أو صورة أو ملفًا لإضافة الموعد.');
    const target=r.method==='sendMediaGroup'?r.payload.media[0]:r.payload,field=r.method==='sendMessage'?'text':'caption',text=target[field]??'';
    if(data.adding||!appointmentTokens(text).some(t=>t.spec.source===spec.source))target[field]=(text?text+(data.dateTitle?'\n\n':/[:：]\s*$/.test(text)?'\n':'\n\n'):'')+(data.dateTitle?data.dateTitle+' :\n':'')+spec.source;
    r.payload=this.h.validatePayload(r.method,r.payload);
    const nonce=selectionToken(),{draft,...saved}=data;e.session(uid,'event_review',{...saved,response:r,nonce});
    // Preview the actual formatted response separately, so long valid replies
    // remain valid and code/Premium entities, media and links are visible.
    const preview=renderAppointments(r.payload,e.now),count=appointmentTokens(target[field]).length;
    e.queueResponse(r.method,{...preview,chat_id:uid,...(r.inlineKeyboard?{reply_markup:{inline_keyboard:r.inlineKeyboard}}:{})});
    e.panel(uid,`👁 معاينة المواعيد • ${e.title(data.scope)}\n\nعدد المواعيد في الرد: ${count}\nالصيغة الأخيرة: ${spec.source}\nالتكرار: ${{once:'مرة واحدة',yearly:'سنوي',monthly:'شهري',daily:'يومي'}[spec.kind]}\n\nاضغط إضافة موعد آخر لتجميع المواعيد في الرد نفسه، ثم احفظها معًا.\nالعداد يُحسب عند طلب الرد، ولا يرسل تنبيهًا تلقائيًا.`,[[['✅ حفظ المواعيد',`eventsave:${nonce}`]],...(count<12?[[['➕ إضافة موعد آخر',`eventmore:${nonce}`]]]:[]),BACK]);
  }
  input(m,session){
    if(!session.step.startsWith('event_'))return false;
    const e=this.e,uid=m.from.id,d=structuredClone(session.data),step=session.step.slice(6),raw=asciiDigits(m.text??'').trim();
    if(step==='review'){e.respond(m,'اضغط حفظ الموعد بعد مراجعة المعاينة، أو /cancel للإلغاء.');return true;}
    if(['year','month','day'].includes(step)){
      if(raw==='*'){
        if(d.fixedOnly)throw Error('هذا موعد غير متكرر؛ أرسل '+(step==='year'?'السنة الميلادية':step==='month'?'الشهر':'اليوم')+' بالأرقام.');
        if(['year','month','day'].some(k=>d[k]==='*'))throw Error('التكرار يستخدم نجمة واحدة فقط.');d[step]='*';
      }else{
        const limits={year:[1000,9999],month:[1,12],day:[1,31]},n=Number(raw);
        if(!/^\d+$/.test(raw)||!Number.isInteger(n)||n<limits[step][0]||n>limits[step][1])throw Error('أرسل '+(step==='year'?'سنة ميلادية من 4 أرقام.':step==='month'?'رقم الشهر من 1 إلى 12.':'اليوم من 1 إلى 31.'));d[step]=n;
      }
      if(step==='day')parseAppointment(`{${d.year}-${d.month}-${d.day}}`);
      this.ask(uid,{year:'month',month:'day',day:'hour'}[step],d);return true;
    }
    if(step==='hour'){
      if(!/^\d{1,2}/u.test(raw))throw Error('أرسل ساعة مثل 4 أو 4:30 م.');
      const spec=parseAppointment(`{${d.year}-${d.month}-${d.day} ${raw}}`);d.hour=spec.hour;
      if(/[:：﹕]/u.test(raw)){d.minute=spec.minute;this.afterTime(uid,d);}else this.ask(uid,'minute',d);return true;
    }
    if(step==='minute'){
      const n=raw==='/skip'?0:Number(raw);if(raw!=='/skip'&&!/^\d{1,2}$/.test(raw)||n<0||n>59)throw Error('الدقائق من 0 إلى 59.');d.minute=n;
      this.afterTime(uid,d);return true;
    }
    if(step==='label'){
      if(typeof m.text!=='string')throw Error('أرسل اسم الزر كنص.');const named=takeCustomIcon(m.text,m.entities);d.label=this.h.validateLabel(named.text);if(named.icon)d.menuIcon=named.icon;
      if(e.sorted(false,d.scope).some(b=>b.key===this.h.normalize(d.label)))throw Error('يوجد زر بهذا الاسم في القائمة.');this.ask(uid,'body',d);return true;
    }
    if(step==='title'){
      if(typeof m.text!=='string')throw Error('أرسل عنوان الموعد كنص.');d.dateTitle=this.h.validateLabel(m.text.trim().replace(/[:：]\s*$/u,'').trim());this.review(uid,d,d.draft);return true;
    }
    if(step==='body'){this.review(uid,d,raw==='/skip'?{method:'sendMessage',payload:{text:d.label+' :'}}:this.h.responseFromMessage(m));return true;}
    throw Error('خطوة موعد قديمة؛ ابدأ إضافة موعد من لوحة الإدارة.');
  }
  afterTime(uid,data){
    const e=this.e;
    if(data.draft)this.ask(uid,'title',data);
    else if(data.id){const b=e.button(data.id,data.scope);if(!b||b.revision!==data.revision)throw Error('تغير الرد؛ ابدأ مجددًا.');this.review(uid,data,{method:b.method,payload:b.payload,...(b.inlineKeyboard?{inlineKeyboard:b.inlineKeyboard}:{})});}
    else this.ask(uid,'label',data);
  }
}

// force-deploy-1793395921115
