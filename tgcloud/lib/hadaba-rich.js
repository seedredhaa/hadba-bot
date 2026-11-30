import {structuredClone} from "./portable.js";
import {URL} from "./vendor/url.js";
import {takeCustomIcon,validateEmojiId} from "./hadaba-emoji.js";
const COLORS = new Map([
  ["أزرق","primary"],["ازرق","primary"],["blue","primary"],["primary","primary"],
  ["أخضر","success"],["اخضر","success"],["green","success"],["success","success"],
  ["أحمر","danger"],["احمر","danger"],["red","danger"],["danger","danger"],
  ["عادي",undefined],["افتراضي",undefined],["default",undefined],
]);
const FORMATTING = new Set(["bold","italic","underline","strikethrough","spoiler","blockquote","expandable_blockquote","code","pre","text_link"]);
const colorName = {primary:"أزرق",success:"أخضر",danger:"أحمر"};
const digits = (s) => s.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c>="۰"?0x6f0:0x660)));
const looksLikeUrl = (s) => /^(?:[a-z][a-z0-9+.-]*:|www\.|[^\s|/]+\.[a-z]{2,}(?:[/:?#]|$))/i.test(s.trim());

function button(label,url,style,icon) {
  if(typeof label!=="string" || !label.trim() || label.trim().length>80 || /[\r\n|\p{Cc}\p{Cs}]/u.test(label))throw Error("عنوان زر الرابط يكون من حرف إلى 80 حرفًا، في سطر واحد وبدون |.");
  if(typeof url!=="string" || url.length>2048 || /[\s|\p{Cc}]/u.test(url))throw Error("رابط الزر غير صالح. استخدم رابطًا كاملًا يبدأ بـ https://، واستبدل | داخل الرابط بـ %7C.");
  let parsed;try{parsed=new URL(url);}catch{throw Error("رابط الزر غير صالح. مثال: https://t.me/YourChannel");}
  if(!["http:","https:","tg:"].includes(parsed.protocol) || !parsed.hostname)throw Error("روابط الأزرار تدعم http:// وhttps:// وtg:// فقط.");
  if(style!==undefined && !["primary","success","danger"].includes(style))throw Error("لون الزر غير مدعوم. اختر أزرق أو أخضر أو أحمر أو عادي.");
  if(icon!==undefined)validateEmojiId(icon);
  return {text:label.trim(),url,...(style?{style}:{}),...(icon?{icon_custom_emoji_id:icon}:{})};
}

// Stored keyboards and imported backups can contain URL buttons only.
export function validateInlineKeyboard(rows) {
  if(rows===undefined)return undefined;
  if(!Array.isArray(rows) || rows.length>100 || rows.some(row=>!Array.isArray(row)||!row.length||row.length>8) || rows.reduce((n,row)=>n+row.length,0)>100)throw Error("أزرار الروابط: الحد 100 زر، ومن زر واحد إلى 8 أزرار في الصف.");
  return rows.map(row=>row.map(b=>{
    if(!b || typeof b!=="object" || Array.isArray(b) || Object.keys(b).some(k=>!["text","url","style","icon_custom_emoji_id"].includes(k)))throw Error("صيغة زر الرابط غير صحيحة.");
    return button(b.text,b.url,b.style,b.icon_custom_emoji_id);
  }));
}

function mergeRanges(ranges) {
  const merged=[];
  for(const r of ranges.sort((a,b)=>a[0]-b[0])) {
    const previous=merged.at(-1);
    if(previous&&r[0]<=previous[1])previous[1]=Math.max(previous[1],r[1]);else merged.push([...r]);
  }
  return merged;
}

function removeSyntax(text,entities,ranges) {
  // Remove the entire line for a line containing only button/layout syntax.
  const tokens=mergeRanges(ranges);
  let lineStart=0;
  for(const line of text.split("\n")) {
    const lineEnd=lineStart+line.length;
    const pieces=tokens.filter(([start,end])=>start<lineEnd&&end>lineStart);
    if(pieces.length) {
      let cursor=lineStart,remainder="";
      for(const [start,end]of pieces){remainder+=text.slice(cursor,Math.max(cursor,start));cursor=Math.max(cursor,end);}
      remainder+=text.slice(Math.min(cursor,lineEnd),lineEnd);
      if(!remainder.trim())ranges.push([lineStart,Math.min(text.length,lineEnd+1)]);
    }
    lineStart=lineEnd+1;
  }
  const removed=mergeRanges(ranges);
  const map=(index)=>index-removed.reduce((n,[start,end])=>n+Math.max(0,Math.min(index,end)-start),0);
  let next="",cursor=0;
  for(const [start,end]of removed){next+=text.slice(cursor,start);cursor=end;}next+=text.slice(cursor);
  const left=next.length-next.trimStart().length,right=next.trimEnd().length;
  const formatted=[];
  for(const entity of entities) {
    const start=entity.offset,end=start+entity.length;
    const overlapping=removed.some(([a,b])=>a<end&&b>start);
    if(overlapping&&!FORMATTING.has(entity.type))continue;
    const a=Math.max(left,map(start)),b=Math.min(right,map(end));
    if(b>a)formatted.push({...entity,offset:a-left,length:b-a});
  }
  return {text:next.slice(left,Math.max(left,right)),entities:formatted};
}

export function parseRichText(text,entities=[]) {
  const buttons=[],ranges=[];
  // Balanced parentheses allow URLs such as /FAQ_(Students) and multiple buttons on one line.
  for(let i=0;i<text.length;i++) {
    if(text[i]!=="(")continue;
    let depth=1,separator=-1,end=-1;
    for(let j=i+1;j<text.length&&text[j]!=="\n"&&text[j]!=="\r";j++) {
      if(text[j]==="(")depth++;
      else if(text[j]===")"&&!--depth){end=j+1;break;}
      else if(text[j]==="|"&&depth===1&&separator<0)separator=j;
    }
    if(end<0&&separator>=0&&looksLikeUrl(text.slice(separator+1).split(/[\r\n|]/)[0]))throw Error("أغلق قوس زر الرابط. الصيغة: (عنوان الزر|https://example.com).");
    if(end<0||separator<0)continue;
    let cursor=i+1;const fields=text.slice(i+1,end-1).split("|").map(raw=>{const start=cursor+raw.length-raw.trimStart().length,end=cursor+raw.trimEnd().length;cursor+=raw.length+1;return {value:raw.trim(),start,end};});
    let labelField=fields[0],urlField=fields[1];
    // Preserve Telegram entity offsets even when the URL precedes the Arabic label.
    if(looksLikeUrl(labelField.value)&&!looksLikeUrl(urlField.value))[labelField,urlField]=[urlField,labelField];
    // A vertical bar in a formula or ordinary text is not a button definition.
    if(!looksLikeUrl(urlField.value))continue;
    if(fields.length>4)throw Error("صيغة الزر: (العنوان|الرابط|اللون اختياري|إيموجي:المعرّف اختياري).");
    const named=takeCustomIcon(text,entities,labelField.start,labelField.end);let style,icon=named.icon?.id,colorSeen=false,iconSeen=false;
    for(const option of fields.slice(2)) {
      const value=option.value.normalize("NFKC").toLowerCase(),match=value.match(/^(?:إيموجي|ايموجي|emoji)\s*:\s*(.*)$/u);
      if(match){if(iconSeen)throw Error("استخدم معرّف إيموجي واحدًا للزر.");const id=validateEmojiId(match[1]);if(icon&&icon!==id)throw Error("إيموجي الاسم يختلف عن المعرّف المكتوب. استخدم أحدهما.");icon=id;iconSeen=true;}
      else{if(colorSeen||!COLORS.has(value))throw Error("لون الزر غير مدعوم. اختر أزرق أو أخضر أو أحمر أو عادي.");style=COLORS.get(value);colorSeen=true;}
    }
    buttons.push(button(named.text,urlField.value,style,icon));ranges.push([i,end]);i=end-1;
    if(buttons.length>100)throw Error("الحد 100 زر رابط في الرد الواحد.");
  }
  const layouts=[...text.matchAll(/\[صف\s*:\s*([^\]\r\n]*)\]/gu)];
  if(layouts.length>1)throw Error("استخدم سطر [صف:...] مرة واحدة فقط في الرد.");
  let counts;
  if(layouts.length) {
    const match=layouts[0],pattern=digits(match[1]).trim();
    if(!/^[1-8](?:\s*-\s*[1-8])*$/.test(pattern))throw Error("صيغة الصفوف غير صحيحة. مثال: [صف:1-2-1]؛ كل صف من زر إلى 8 أزرار.");
    counts=pattern.split("-").map(Number);
    if(counts.reduce((n,c)=>n+c,0)!==buttons.length)throw Error(`مجموع أرقام الصفوف يجب أن يساوي عدد أزرار الروابط (${buttons.length}).`);
    ranges.push([match.index,match.index+match[0].length]);
  }
  if(!ranges.length)return {text,entities:structuredClone(entities)};
  if(!buttons.length)throw Error("أضف أزرار الروابط قبل سطر ترتيب الصفوف.");
  const rows=[];let offset=0;
  for(const size of counts??Array(Math.ceil(buttons.length/2)).fill(2)) {rows.push(buttons.slice(offset,offset+size));offset+=size;}
  return {...removeSyntax(text,entities,ranges),inlineKeyboard:validateInlineKeyboard(rows)};
}

export function buttonsToSource(rows=[]) {
  return rows.flat().map(b=>`(${b.text}|${b.url}${b.style?"|"+colorName[b.style]:""}${b.icon_custom_emoji_id?"|إيموجي:"+b.icon_custom_emoji_id:""})`).join("\n")+(rows.length?`\n[صف:${rows.map(row=>row.length).join("-")}]`:"");
}

export function parseButtonEditor(text,entities=[]) {
  const parsed=parseRichText(text,entities);
  if(!parsed.inlineKeyboard?.length || parsed.text.trim())throw Error("أرسل أسطر الأزرار وترتيب الصفوف فقط. لتغيير النص أو الصورة اختر «تغيير الرد».");
  return parsed.inlineKeyboard;
}

// force-deploy-1793395924194
