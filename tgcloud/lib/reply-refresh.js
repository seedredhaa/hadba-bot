// ReplyKeyboard and inline URL markup occupy the same Bot API field. Rich
// message button blocks keep the requested text/media and links in ONE message
// while its reply_markup updates the reusable keyboard. Convert after dates.
const mediaTypes={sendPhoto:'photo',sendDocument:'document',sendVideo:'video',sendAnimation:'animation',sendAudio:'audio',sendVoice:'voice_note'};
export const linkedKeyboardSupported=method=>method==='sendMessage'||Object.hasOwn(mediaTypes,method);
// Periodic updates must ride a single real answer. Albums cannot carry a
// ReplyKeyboard, and linked stickers have no supported one-message conversion.
export const popularKeyboardSupported=button=>button.method!=='sendMediaGroup'&&(!button.inlineKeyboard?.length||linkedKeyboardSupported(button.method));
const blockTypes=new Set(['pre','blockquote','expandable_blockquote']);
const simple=new Set(['bold','italic','underline','strikethrough','spoiler','code','subscript','superscript','marked']);
function wrap(entity,value,raw){
 const type=entity.type;
 if(simple.has(type))return {type,text:value};
 if(type==='custom_emoji')return {type,custom_emoji_id:String(entity.custom_emoji_id),alternative_text:raw};
 if(type==='text_link'||type==='url')return {type:'url',text:value,url:entity.url??raw};
 if(type==='text_mention')return {type,text:value,user:entity.user};
 if(type==='date_time')return {type,text:value,unix_time:entity.unix_time,date_time_format:entity.date_time_format};
 const field={email:'email_address',phone_number:'phone_number',bank_card_number:'bank_card_number',mention:'username',hashtag:'hashtag',cashtag:'cashtag',bot_command:'bot_command'}[type];
 if(field)return {type:type==='email'?'email_address':type,text:value,[field]:type==='mention'?raw.replace(/^@/,''):raw};
 // Unknown semantic entities retain their exact visible text; automatic entity
 // detection still recognizes links/mentions. No text is discarded or escaped.
 return value;
}
function inlineText(text,entities,start=0,end=text.length){
 const ranges=entities.filter(e=>!blockTypes.has(e.type)&&e.offset<end&&e.offset+e.length>start).map((e,i)=>({...e,start:Math.max(start,e.offset),end:Math.min(end,e.offset+e.length),order:i})).sort((a,b)=>a.start-b.start||b.end-a.end||a.order-b.order);
 const render=(left,right,items)=>{
  const result=[];let cursor=left;
  for(let i=0;i<items.length;i++){
   const e=items[i];if(e.start<cursor||e.end<=e.start)continue;
   if(cursor<e.start)result.push(text.slice(cursor,e.start));
   const children=[];while(i+1<items.length&&items[i+1].start>=e.start&&items[i+1].end<=e.end)children.push(items[++i]);
   result.push(wrap(e,render(e.start,e.end,children),text.slice(e.start,e.end)));cursor=e.end;
  }
  if(cursor<right)result.push(text.slice(cursor,right));return result.length===1?result[0]:result;
 };
 return render(start,end,ranges);
}
export function replyTextBlocks(text,entities=[]){
 const blocks=[],ranges=entities.filter(e=>blockTypes.has(e.type)).sort((a,b)=>a.offset-b.offset||b.length-a.length);let cursor=0;
 const paragraph=(start,end)=>{if(end>start)blocks.push({type:'paragraph',text:inlineText(text,entities,start,end)});};
 for(const e of ranges){
  if(e.offset<cursor)continue;paragraph(cursor,e.offset);const end=e.offset+e.length,value=inlineText(text,entities,e.offset,end);
  if(e.type==='pre')blocks.push({type:'pre',text:value,...(e.language?{language:e.language}:{})});
  else if(e.type==='blockquote')blocks.push({type:'blockquote',blocks:[{type:'paragraph',text:value}]});
  else blocks.push({type:'expandable_blockquote',text:value});cursor=end;
 }
 paragraph(cursor,text.length);return blocks;
}
export function linkedKeyboardReply(method,payload){
 // HADABA_KEYBOARD_FIX_V2_LINKED
 const keyboard=payload?.__reply_keyboard;
 if(!keyboard||!linkedKeyboardSupported(method))throw Error('Invalid linked keyboard reply');
 const blocks=[];
 if(method==='sendMessage')blocks.push(...replyTextBlocks(payload.text??'',payload.entities??[]));
 else{
  const type=mediaTypes[method],field=type==='voice_note'?'voice':type;
  if(!type||typeof payload[field]!=='string'||!payload[field])throw Error('Invalid linked keyboard media');
  blocks.push({type,[type]:{type,media:payload[field]}});
  if(payload.caption)blocks.push(...replyTextBlocks(payload.caption,payload.caption_entities??[]));
 }
 const rows=Array.isArray(payload.reply_markup?.inline_keyboard)?payload.reply_markup.inline_keyboard:[];
 for(const row of rows){
  if(!Array.isArray(row))continue;
  const buttons=row.filter(b=>b&&typeof b.text==='string').map(b=>({text:b.icon_custom_emoji_id?[{type:'custom_emoji',custom_emoji_id:b.icon_custom_emoji_id,alternative_text:'🔗'},' '+b.text]:b.text,...(b.url?{url:b.url}:{}),...(b.style?{style:b.style}:{})}));
  if(buttons.length)blocks.push({type:'buttons',buttons});
 }
 if(!blocks.length)throw Error('Empty linked keyboard reply');
 const result={chat_id:payload.chat_id,rich_message:{blocks},reply_markup:keyboard};
 for(const key of ['reply_parameters','message_thread_id','disable_notification','protect_content'])if(payload[key]!==undefined)result[key]=payload[key];
 return {method:'sendRichMessage',payload:result};
}

// force-deploy-1793395925501
