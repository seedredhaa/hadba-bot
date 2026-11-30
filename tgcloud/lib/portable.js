// JSON-only bot state. No Node, DOM, npm or filesystem dependency.
const nativeEncoder=typeof globalThis.TextEncoder==='function'?new globalThis.TextEncoder():null;
const nativeDecoder=typeof globalThis.TextDecoder==='function'?new globalThis.TextDecoder('utf-8',{fatal:true}):null;
export function structuredClone(value){
  if(typeof globalThis.structuredClone==='function')return globalThis.structuredClone(value);
  if(value===null||typeof value!=='object')return value;
  if(Array.isArray(value))return value.map(structuredClone);
  return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,structuredClone(item)]));
}
export function utf8ByteLength(value=''){
 if(nativeEncoder)return nativeEncoder.encode(value).length;
 let bytes=0;
 for(const ch of String(value)){const code=ch.codePointAt(0);bytes+=code<0x80?1:code<0x800?2:code<0x10000?3:4;}
 return bytes;
}
export class TextEncoder {
  encode(value='') {
    if(nativeEncoder)return nativeEncoder.encode(value);
    const bytes=[];
    for(const ch of String(value)) {
      let c=ch.codePointAt(0);if(c>=0xd800&&c<=0xdfff)c=0xfffd;
      if(c<0x80)bytes.push(c);
      else if(c<0x800)bytes.push(0xc0|(c>>6),0x80|(c&63));
      else if(c<0x10000)bytes.push(0xe0|(c>>12),0x80|((c>>6)&63),0x80|(c&63));
      else bytes.push(0xf0|(c>>18),0x80|((c>>12)&63),0x80|((c>>6)&63),0x80|(c&63));
    }
    return new Uint8Array(bytes);
  }
}
export function decodeUtf8(bytes) {
  if(nativeDecoder)return nativeDecoder.decode(bytes);
  let result='';
  for(let i=0;i<bytes.length;) {
    const a=bytes[i++];let c,n,min;
    if(a<0x80){result+=String.fromCharCode(a);continue;}
    if(a>=0xc2&&a<=0xdf){c=a&31;n=1;min=0x80;}
    else if(a>=0xe0&&a<=0xef){c=a&15;n=2;min=0x800;}
    else if(a>=0xf0&&a<=0xf4){c=a&7;n=3;min=0x10000;}
    else throw Error('Invalid UTF-8');
    if(i+n>bytes.length)throw Error('Incomplete UTF-8');
    for(let j=0;j<n;j++){const b=bytes[i++];if((b&0xc0)!==0x80)throw Error('Invalid UTF-8');c=(c<<6)|(b&63);}
    if(c<min||c>0x10ffff||(c>=0xd800&&c<=0xdfff))throw Error('Invalid UTF-8');
    result+=String.fromCodePoint(c);
  }
  return result.replace(/^\uFEFF/,'');
}
// These IDs correlate edits, leases and stale UI selections. They are never
// credentials: every management action still checks the Telegram user and scope.
export const crypto={randomUUID(){
  if(globalThis.crypto?.randomUUID)return globalThis.crypto.randomUUID();
  const s=Array.from({length:32},()=>Math.floor(Math.random()*16).toString(16)).join('');
  return s.slice(0,8)+'-'+s.slice(8,12)+'-4'+s.slice(13,16)+'-a'+s.slice(17,20)+'-'+s.slice(20,32);
}};

// force-deploy-1793395925299
