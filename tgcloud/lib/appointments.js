// Gregorian source syntax; every civil time is Arabia Standard Time (UTC+03).
import {structuredClone} from './portable.js';
export const MAKKAH_ZONE='Asia/Riyadh';
const HOUR=3600000,DAY=24*HOUR,OFFSET=3*HOUR;
const weekdays=['الأحد','الإثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const cache=new Map();
// Cache only immutable source parsing and calendar labels, never countdowns.
// These bounded caches add no SQL/network work and are safe across updates.
const tokenCache=new Map(),dateCache=new Map(),NO_TOKENS=Object.freeze([]);
const DATE_PREFIX=/\{\s*(?:[\d٠-٩۰-۹]{1,4}|\*)\s*[-/.\u2010-\u2015\u2212\u2044]/u;
const DATE_PATTERN=/^\s*\{\s*(\d{4}|\*)\s*[-/.]\s*(\d{1,2}|\*)\s*[-/.]\s*(\d{1,2}|\*)(?:(?:\s+|[tT]\s*)(\d{1,2})(?:\s*:\s*(\d{1,2}))?\s*(AM|PM|ص|م)?)?\s*\}\s*$/i;
function remember(map,key,value,limit){if(map.size>=limit)map.delete(map.keys().next().value);map.set(key,value);return value;}
const hijri=new Intl.DateTimeFormat('en-GB-u-ca-islamic-umalqura',{timeZone:MAKKAH_ZONE,day:'2-digit',month:'2-digit',year:'numeric'});
export const asciiDigits=s=>String(s).replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c>='۰'?0x6f0:0x660)));
const pad=n=>String(n).padStart(2,'0');
export function makkahParts(ms){const d=new Date(ms+OFFSET);return {year:d.getUTCFullYear(),month:d.getUTCMonth()+1,day:d.getUTCDate(),hour:d.getUTCHours(),minute:d.getUTCMinutes(),weekday:d.getUTCDay()};}
export function validDay(y,m,d){return Number.isInteger(y)&&y>=1000&&y<=9999&&Number.isInteger(m)&&m>=1&&m<=12&&Number.isInteger(d)&&d>=1&&d<=new Date(Date.UTC(y,m,0)).getUTCDate();}
export function parseAppointment(source){
  const original=String(source);if(cache.has(original))return cache.get(original);
  let m=original.match(DATE_PATTERN);
  if(!m){
    const raw=asciiDigits(original).replace(/[\u200e\u200f\u061c\u2066-\u2069]/g,'').replace(/[\u2010-\u2015\u2212]/g,'-').replace(/\u2044/g,'/').replace(/[：﹕]/g,':').trim()
      .replace(/(?:صباح(?:اً|ًا|ا)?|ص)\s*(?=\})/u,'AM').replace(/(?:مساء(?:ً|اً|ًا|ا)?|م)\s*(?=\})/u,'PM').replace(/([ap])\.?\s*m\.?\s*(?=\})/ig,'$1M');
    m=raw.match(DATE_PATTERN);
  }
  if(!m)throw Error('اكتب الموعد مثل {2028-7-3 4:30}. المسافات والفواصل - أو / أو . مقبولة، والتكرار بنجمة واحدة في السنة أو الشهر أو اليوم.');
  const [year,month,day]=m.slice(1,4).map(x=>x==='*'?'*':Number(x)),stars=[year,month,day].filter(x=>x==='*').length;
  if(stars>1)throw Error('استخدم نجمة واحدة فقط: سنة أو شهر أو يوم.');
  if(year!=='*'&&(year<1000||year>9999)||month!=='*'&&(month<1||month>12)||day!=='*'&&(day<1||day>31))throw Error('السنة أو الشهر أو اليوم خارج النطاق الصحيح.');
  const meridiem=m[6]?.toUpperCase();let hour=Number(m[4]??0),minute=Number(m[5]??0);
  if(minute>59||meridiem&&(hour<1||hour>12)||!meridiem&&hour>23)throw Error('الساعة من 0 إلى 23، والدقائق من 00 إلى 59. نظام 12 ساعة يقبل AM/PM أو ص/م.');
  if(meridiem){hour%=12;if(['PM','م'].includes(meridiem))hour+=12;}
  if(day!=='*'&&month!=='*'&&!validDay(year==='*'?2000:year,month,day))throw Error('هذا اليوم غير موجود في الشهر المحدد، أو أن السنة ليست كبيسة.');
  const kind=year==='*'?'yearly':month==='*'?'monthly':day==='*'?'daily':'once';
  const spec=Object.freeze({year,month,day,hour,minute,kind,source:`{${year}-${month==='*'?'*':pad(month)}-${day==='*'?'*':pad(day)} ${pad(hour)}:${pad(minute)}}`});
  return remember(cache,original,spec,128);
}
export function nextOccurrence(spec,now=Date.now()){
  if(spec.kind==='once')return Date.UTC(spec.year,spec.month-1,spec.day,spec.hour,spec.minute)-OFFSET;
  const p=makkahParts(now),at=(y,m,d)=>Date.UTC(y,m-1,d,spec.hour,spec.minute)-OFFSET;
  if(spec.kind==='daily'){const today=at(p.year,p.month,p.day);return today>=now?today:today+DAY;}
  if(spec.kind==='monthly'){
    for(let n=0;n<25;n++){const d=new Date(Date.UTC(p.year,p.month-1+n,1)),y=d.getUTCFullYear(),m=d.getUTCMonth()+1;if(validDay(y,m,spec.day)){const target=at(y,m,spec.day);if(target>=now)return target;}}
  }else for(let y=p.year;y<=p.year+8;y++)if(validDay(y,spec.month,spec.day)){const target=at(y,spec.month,spec.day);if(target>=now)return target;}
  throw Error('تعذر تحديد الموعد التالي ضمن نطاق التقويم.');
}
function duration(ms){
  if(ms<60000)return 'أقل من دقيقة';
  let minutes=Math.floor(ms/60000);const days=Math.floor(minutes/1440);minutes%=1440;const hours=Math.floor(minutes/60);minutes%=60;
  const parts=[];if(days)parts.push(`${days} يوم`);if(hours)parts.push(`${hours} ساعة`);if(!days&&!hours&&minutes)parts.push(`${minutes} دقيقة`);return parts.join(' و ');
}
export function appointmentText(spec,now=Date.now()){
  const target=nextOccurrence(spec,now),key=Math.floor((target+OFFSET)/DAY);
  // Isolate the dates so Arabic bidi does not visually reverse YYYY-MM-DD.
  let date=dateCache.get(key);
  if(!date){
    const p=makkahParts(target),match=hijri.format(target).match(/^(\d{1,2})\/(\d{1,2})\/(\d+)/);
    // en-GB uses DD/MM/YYYY. Retain formatToParts as a portable fallback if
    // an Intl implementation chooses a different locale pattern.
    const parts=match?{year:match[3],month:match[2],day:match[1]}:Object.fromEntries(hijri.formatToParts(target).map(p=>[p.type,p.value]));
    date=remember(dateCache,key,`${weekdays[p.weekday]} \u2066[${parts.year}-${pad(parts.month)}-${pad(parts.day)}هـ]\u2069 \u2066[${p.year}-${pad(p.month)}-${pad(p.day)}مـ]\u2069`,128);
  }
  const diff=target-now;return date+(Math.abs(diff)<60000?' [حان الموعد الآن]':diff>0?` [بعد ${duration(diff)}]`:` [انتهى منذ ${duration(-diff)}]`);
}
export function appointmentTokens(text){
  text=String(text);if(!text.includes('{'))return NO_TOKENS;
  if(tokenCache.has(text))return tokenCache.get(text);
  const tokens=[];const regex=/\{[^{}]{1,120}\}/g;let m;
  while((m=regex.exec(text)))if(DATE_PREFIX.test(m[0])){
    let spec;try{spec=parseAppointment(m[0]);}catch(error){throw Error(`الموعد ${tokens.length+1}: ${error.message}`);}
    tokens.push(Object.freeze({start:m.index,end:m.index+m[0].length,spec}));if(tokens.length>12)throw Error('الحد 12 موعدًا في الرد الواحد.');
  }
  const result=Object.freeze(tokens);return text.length<=4096?remember(tokenCache,text,result,64):result;
}
export function validateAppointments(text,limit=4096){
  const tokens=appointmentTokens(text),worst=String(text).length+tokens.reduce((n,t)=>n+Math.max(0,135-(t.end-t.start)),0);
  let remaining=String(text);for(const t of [...tokens].reverse())remaining=remaining.slice(0,t.start)+remaining.slice(t.end);
  if(DATE_PREFIX.test(remaining))throw Error('أغلق صيغة الموعد بقوس } واستخدم تاريخًا صحيحًا.');
  if(/[:：]\s*\n\s*\{\s*\}/u.test(remaining))throw Error('يوجد موعد بقوسين فارغين {}؛ اكتب تاريخه ووقته، أو أضفه بالطريقة التفاعلية.');
  if(worst>limit)throw Error('اترك مساحة أكبر للعداد داخل الرد؛ اختصر النص أو قلل عدد المواعيد.');return tokens;
}
export function renderAppointments(payload,now=Date.now()){
  if(Array.isArray(payload.media))return {...structuredClone(payload),media:payload.media.map(item=>renderAppointments(item,now))};
  const next=structuredClone(payload),field=typeof next.text==='string'?'text':typeof next.caption==='string'?'caption':null;if(!field)return next;
  if(!next[field].includes('{'))return next;
  const entityField=field==='text'?'entities':'caption_entities';
  const legacy=next[field].match(/^🗓 ([^\n]{1,60})\n\n⏳ (\{[^{}\n]+\})$/u);
  if(legacy&&!next[entityField]?.length)next[field]=legacy[1]+' :\n'+legacy[2];
  const text=next[field],tokens=appointmentTokens(text);if(!tokens.length)return next;
  const replacements=tokens.map(t=>({...t,text:appointmentText(t.spec,now)}));let output='',cursor=0;
  for(const r of replacements){output+=text.slice(cursor,r.start)+r.text;cursor=r.end;}next[field]=output+text.slice(cursor);
  const boundary=(pos,end)=>{let delta=0;for(const r of replacements){if(pos<=r.start)break;if(pos<r.end)return r.start+delta+(end?r.text.length:0);delta+=r.text.length-(r.end-r.start);}return pos+delta;};
  const entities=field==='text'?'entities':'caption_entities';
  if(next[entities])next[entities]=next[entities].map(e=>{const start=boundary(e.offset,false),end=boundary(e.offset+e.length,true);return {...e,offset:start,length:end-start};}).filter(e=>e.length>0);
  // A heading above a date, or followed by a colon on the same line, gets
  // native inline-code highlight. Existing formatting/Premium entities win.
  for(const r of replacements){
    const before=text.slice(0,r.start),match=before.match(/(?:^|\n)([^\n{}]{1,104})(?:\r?\n[ \t]*)+$/u)??before.match(/(?:^|\n)([^\n{}]{1,104}?)\s*[:：][ \t]*$/u);
    if(!match)continue;const label=match[1].trim().replace(/[:：]\s*$/u,'').trim();if(!label||label.length>100)continue;
    const original=before.lastIndexOf(match[1])+match[1].indexOf(label),offset=boundary(original,false),end=offset+label.length;
    const current=next[entities]??[];
    if(!current.some(e=>e.offset<end&&e.offset+e.length>offset))next[entities]=[...current,{type:'code',offset,length:label.length}].sort((a,b)=>a.offset-b.offset||b.length-a.length);
  }
  if(next[field].length>(field==='text'?4096:1024))throw Error('الرد بعد توسيع الموعد يتجاوز حد تليجرام.');return next;
}

// force-deploy-1793395921260
