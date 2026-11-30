import {validateInlineKeyboard} from './hadaba-rich.js';
export const isForwardedMessage=m=>Boolean(m.forward_origin||m.forward_from||m.forward_sender_name||m.forward_from_chat||m.forward_date||m.is_automatic_forward);
const labelKey=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\p{M}\u0640]/gu,'').replace(/[أإآٱ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[^\p{L}\p{N}]/gu,'');
const promotions=['تصدق','تبرع','صدقهجاريه','دليلمجموعات','دليلالمجموعات','دليلقروبات','دليلالقروبات','دليلالقنوات','اعلنمعنا','للاعلان','دعمالبوت','احسان'];
const promotional=text=>{const key=labelKey(text);return promotions.some(prefix=>key.startsWith(prefix));};
export function importedReply(m){
 const forwarded=isForwardedMessage(m),rows=m.reply_markup?.inline_keyboard;
 if(!forwarded&&!Array.isArray(rows))return null;
 const summary={messages:1,copiedLinks:0,removedPromotions:0,unsupportedButtons:0,invalidButtons:0},keyboard=[];
 if(Array.isArray(rows)){
  if(rows.length>100)throw Error('الحد 100 صف لأزرار روابط الرسالة.');
  for(const row of rows){
   if(!Array.isArray(row)||row.length>8){summary.unsupportedButtons++;continue;}
   const kept=[];
   for(const b of row){
    if(promotional(b?.text)){summary.removedPromotions++;continue;}
    if(!b||typeof b.url!=='string'||['callback_data','web_app','login_url','switch_inline_query','switch_inline_query_current_chat','switch_inline_query_chosen_chat','copy_text','pay','callback_game'].some(k=>b[k]!==undefined)){summary.unsupportedButtons++;continue;}
    const candidate={text:b.text,url:b.url,...(b.style!==undefined?{style:b.style}:{}),...(b.icon_custom_emoji_id!==undefined?{icon_custom_emoji_id:b.icon_custom_emoji_id}:{})};
    try{kept.push(validateInlineKeyboard([[candidate]])[0][0]);summary.copiedLinks++;}catch{summary.invalidButtons++;}
   }
   if(kept.length)keyboard.push(kept);
  }
 }
 return {inlineKeyboard:validateInlineKeyboard(keyboard),forwardedImport:summary};
}
export function mergeForwardedImports(responses){
 const list=responses.map(r=>r?.forwardedImport).filter(Boolean);if(!list.length)return undefined;
 return {messages:list.reduce((n,r)=>n+r.messages,0),copiedLinks:Math.max(...list.map(r=>r.copiedLinks)),removedPromotions:list.reduce((n,r)=>n+r.removedPromotions,0),unsupportedButtons:list.reduce((n,r)=>n+r.unsupportedButtons,0),invalidButtons:list.reduce((n,r)=>n+r.invalidButtons,0)};
}
export function forwardedNotice(info){
 if(!info)return '';
 return `\n📥 من الرسائل المحوّلة: نُسخ ${info.copiedLinks} زر رابط.`+(info.removedPromotions?` استُبعد ${info.removedPromotions} زر ترويجي.`:'')+(info.unsupportedButtons?` لم يُنسخ ${info.unsupportedButtons} زر تفاعلي يعمل داخل البوت الأصلي.`:'')+(info.invalidButtons?` استُبعد ${info.invalidButtons} زر برابط أو تنسيق غير صالح.`:'');
}

// force-deploy-1793395922029
