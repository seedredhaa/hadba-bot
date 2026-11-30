import {selectionToken} from './hadaba-groups.js';
import {mergeForwardedImports,forwardedNotice} from './forwarded-replies.js';
export const MEDIA_ACTIONS=new Set(['mediaadd','mediareview','mediasave','mediaback','mediaresume']);
const BACK=[['↩️ لوحة الإدارة','home']];
const fields={sendPhoto:'photo',sendVideo:'video',sendDocument:'document',sendAudio:'audio'};
export class MediaEditor {
  constructor(engine,helpers){this.e=engine;this.h=helpers;}
  start(uid,session,edit,resume=false){
    const d={...session.data,...(resume?session.data.heldMedia:{}),nonce:selectionToken(),parts:resume?session.data.heldMedia.parts:[],mediaReviewed:false};if(resume)delete d.heldMedia;if(!resume)delete d.category;
    if(resume){const groups=new Set(d.parts.map(p=>p.groupId));d.retiredAlbums=(d.retiredAlbums??[]).filter(v=>!groups.has(v));}
    this.collect(uid,d,edit);
    this.e.session(uid,session.step==='new_body'?'new_media':'edit_media',d);
  }
  collect(uid,d,edit){
    d.nonce=selectionToken();d.mediaReviewed=false;
    this.e.panel(uid,'📎 عدة ملفات لرد واحد\nأرسل حتى 10 ملفات معًا كألبوم، أو أرسلها بالتتابع.\nيمكن جمع الصور والفيديو معًا؛ الملفات مع الملفات، والصوتيات مع الصوتيات.\nبعد اكتمال الإرسال اضغط مراجعة الملفات، ثم احفظ.'+(d.parts.length?'\nالملفات المحفوظة في المسودة: '+d.parts.length:'')+'\n/cancel للإلغاء.',[[['👁 مراجعة الملفات',`mediareview:${d.nonce}`]],[['↩️ ارجع خطوة',`mediaback:${d.nonce}`]],BACK],edit);
  }
  review(uid,d,edit){
    if(!d.parts.length)throw Error('أرسل الملفات أولًا، ثم اضغط مراجعة الملفات.');
    d.mediaReviewed=true;this.e.panel(uid,`📎 الملفات المجمعة: ${d.parts.length}/10\n`+d.parts.map((p,i)=>`${i+1}. ${p.name}`).join('\n')+forwardedNotice(mergeForwardedImports(d.parts.map(p=>p.response)))+'\n\nيمكنك إرسال المزيد قبل الحفظ. حفظ الرد يستبدل محتواه السابق بعد التأكيد.',[[[`✅ حفظ ${d.parts.length} ملفات`,`mediasave:${d.nonce}:${d.parts.length}`]],[['🔄 تحديث المعاينة',`mediareview:${d.nonce}`]],[['↩️ ارجع خطوة',`mediaback:${d.nonce}`]],BACK],edit);
  }
  dispatch(a,p,uid,edit,m){
    const e=this.e,s=e.s.sessions[uid],d=s?.data,c=e.context(uid);
    if(!s||s.expires<e.now||d.scope!==c?.scope||d.token!==c?.token)throw Error('انتهت المسودة أو تغيرت المجموعة. افتح إضافة الرد أو تعديله من جديد.');
    if(p.length!==(a==='mediasave'?3:2))throw Error('هذا الخيار غير صالح. استخدم آخر أزرار المسودة.');
    if(a==='mediaadd'||a==='mediaresume'){
      if(!['new_body','edit_body'].includes(s.step)||d.bodyNonce!==p[1])throw Error('هذا الزر قديم. افتح محرر الرد من جديد.');
      if(a==='mediaresume'&&!d.heldMedia?.parts?.length)throw Error('لا توجد ملفات سابقة في المسودة.');
      this.start(uid,s,edit,a==='mediaresume');return;
    }
    if(!['new_media','edit_media'].includes(s.step)||d.nonce!==p[1])throw Error('هذه المسودة قديمة. افتح محرر الرد من جديد.');
    if(a==='mediaback'){
      if(p.length!==2)throw Error('استخدم زر الرجوع المعروض.');
      if(d.mediaReviewed){this.collect(uid,d,edit);return;}
      const next={...d,...(d.parts.length?{heldMedia:{parts:d.parts,category:d.category}}:{}),retiredAlbums:[...new Set([...(d.retiredAlbums??[]),...d.parts.map(p=>p.groupId).filter(Boolean)])].slice(-20)};delete next.parts;delete next.category;delete next.nonce;delete next.mediaReviewed;
      e.replyPrompt(uid,s.step==='new_media'?'new_body':'edit_body',next,edit);return;
    }
    if(a==='mediareview'){this.review(uid,d,edit);return;}
    if(Number(p[2])!==d.parts.length){this.review(uid,d,edit);return;}
    if(!d.parts.length)throw Error('أرسل الملفات أولًا.');
    const ordered=[...d.parts].sort((a,b)=>a.id-b.id);
    const response=ordered.length===1?ordered[0].response:{method:'sendMediaGroup',payload:{media:ordered.map(p=>p.item)}};
    response.payload=this.h.validatePayload(response.method,response.payload);
    const info=mergeForwardedImports(ordered.map(p=>p.response)),links=ordered.find(p=>p.response.inlineKeyboard?.length)?.response.inlineKeyboard;
    if(links)response.inlineKeyboard=links;else if(info)response.inlineKeyboard=[];if(info)response.forwardedImport=info;
    e.saveResponse(m,{step:s.step==='new_media'?'new_body':'edit_body',data:d},response);
  }
  input(m,session){
    if(m.media_group_id&&session.data.retiredAlbums?.includes(m.media_group_id))return true;
    if(['new_body','edit_body'].includes(session.step)&&m.media_group_id){this.start(m.from.id,session);session=this.e.s.sessions[m.from.id];}
    if(!['new_media','edit_media'].includes(session.step))return false;
    const uid=m.from.id,d=session.data;
    if(m.text){this.e.respond(m,'أرسل الملفات، ثم اضغط مراجعة الملفات لحفظها معًا. /cancel للإلغاء.');return true;}
    if(d.parts.some(p=>p.id===m.message_id))return true;
    if(d.parts.length>=10)throw Error('وصلت إلى الحد: 10 ملفات في الرد الواحد. الملفات السابقة محفوظة في المسودة.');
    const response=this.h.responseFromMessage({...m,media_group_id:undefined}),type=fields[response.method];
    if(!type)throw Error('للرد المتعدد أرسل ملفات أو صورًا أو فيديو أو صوتيات؛ الملصق والرسالة الصوتية يبقيان ردًا منفردًا.');
    const category=['photo','video'].includes(type)?'visual':type;
    if(d.parts.length&&d.category!==category)throw Error('لا يمكن جمع هذا النوع مع الملفات الحالية. اجمع الملفات مع الملفات أو الصوتيات مع الصوتيات؛ الصور والفيديو يمكن جمعها معًا.');
    const item={type,media:response.payload[type],...(response.payload.caption!==undefined?{caption:response.payload.caption}:{}),...(response.payload.caption_entities?{caption_entities:response.payload.caption_entities}:{})};
    const links=d.parts.find(p=>p.response.inlineKeyboard?.length)?.response.inlineKeyboard;
    if(links&&response.inlineKeyboard?.length&&JSON.stringify(links)!==JSON.stringify(response.inlineKeyboard))throw Error('للرد الواحد مجموعة روابط واحدة. ضع أزرار الروابط في وصف ملف واحد.');
    d.category=category;delete d.heldMedia;d.parts.push({id:m.message_id,...(m.media_group_id?{groupId:m.media_group_id}:{}),item,response,name:String(m.document?.file_name??m.audio?.file_name??m.audio?.title??({photo:'صورة',video:'فيديو',audio:'ملف صوتي',document:'ملف'}[type])).slice(0,100)});
    session.expires=this.e.now+900000;return true;
  }
}

// force-deploy-1793395925084
