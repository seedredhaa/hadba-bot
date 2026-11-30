export function validateEmojiId(value) {
  if(typeof value!=="string"||!/^[1-9][0-9]{0,23}$/.test(value))throw Error("معرّف إيموجي بريميوم غير صالح.");
  return value;
}
export function validateMenuIcon(value) {
  if(value===undefined)return undefined;
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!["id","alt"].includes(k)))throw Error("أيقونة الزر غير صالحة.");
  const id=validateEmojiId(value.id),alt=value.alt??"⭐";
  if(typeof alt!=="string"||!alt||alt.length>32||/[\p{Cc}\p{Cs}]/u.test(alt))throw Error("رمز الإيموجي البديل غير صالح.");
  return {id,alt};
}
function boundary(text,offset) {
  return offset===0||offset===text.length||!(text.charCodeAt(offset)>=0xdc00&&text.charCodeAt(offset)<=0xdfff&&text.charCodeAt(offset-1)>=0xd800&&text.charCodeAt(offset-1)<=0xdbff);
}
// Telegram offsets are UTF-16 code units, matching JavaScript string offsets.
export function takeCustomIcon(text,entities=[],start=0,end=text.length) {
  if(!Array.isArray(entities))throw Error("بيانات الإيموجي غير صالحة.");
  const chosen=entities.filter(e=>e?.type==="custom_emoji"&&e.offset<end&&e.offset+e.length>start);
  if(!chosen.length)return {text:text.slice(start,end).trim()};
  if(chosen.length!==1)throw Error("تليجرام يدعم أيقونة بريميوم واحدة لكل زر. أرسل إيموجيًا واحدًا مع اسم الزر.");
  const entity=chosen[0],a=entity.offset,b=a+entity.length;
  if(!Number.isInteger(a)||!Number.isInteger(entity.length)||entity.length<1||entity.length>32||a<start||b>end||!boundary(text,a)||!boundary(text,b))throw Error("موضع إيموجي بريميوم غير صالح. أعد إرساله من لوحة الإيموجي في تليجرام.");
  const icon=validateMenuIcon({id:entity.custom_emoji_id,alt:text.slice(a,b)});
  return {text:(text.slice(start,a)+text.slice(b,end)).replace(/\s+/g," ").trim(),icon};
}
export function iconFromMessage(message) {
  if(message.sticker?.custom_emoji_id)return validateMenuIcon({id:message.sticker.custom_emoji_id,alt:message.sticker.emoji??"⭐"});
  if(typeof message.text!=="string")throw Error("أرسل إيموجي بريميوم من لوحة تليجرام، وليس صورة.");
  const parsed=takeCustomIcon(message.text,message.entities);
  if(!parsed.icon)throw Error("هذا إيموجي عادي أو فقد بياناته عند النسخ. أرسل إيموجي بريميوم مباشرة من لوحة تليجرام أو حوّل رسالة تحتويه.");
  return parsed.icon;
}

// force-deploy-1793395922863
