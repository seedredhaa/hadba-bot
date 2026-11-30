export class TelegramError extends Error {
  constructor(code,description="Telegram API error",parameters={}) {super(String(description).replace(/\d+:[A-Za-z0-9_-]{20,}/g,"[REDACTED]"));this.code=code;this.parameters=parameters;}
}
export class Telegram {
  constructor(token,fetcher=fetch) {this.token=token;this.fetcher=fetcher;}
  async call(method,payload={}) {
    if(!/^[a-zA-Z]+$/.test(method))throw Error("Invalid method");
    let body,headers;
    if(payload.__document!==undefined) {
      const {__document,__filename="hadaba-backup.json",...fields}=payload;
      if(!/^[a-zA-Z0-9_.-]+$/.test(__filename))throw Error("Invalid filename");
      body=new FormData();for(const [k,v]of Object.entries(fields))body.append(k,typeof v==="object"?JSON.stringify(v):String(v));
      body.append("document",new Blob([__document],{type:"application/json"}),__filename);headers={};
    } else {body=JSON.stringify(payload);headers={"Content-Type":"application/json"};}
    let response;
    try{response=await this.fetcher(`https://api.telegram.org/bot${this.token}/${method}`,{method:"POST",headers,body,signal:AbortSignal.timeout(12000)});}catch{throw new TelegramError(0,"تعذر الاتصال بتليجرام.");}
    let result;try{result=await response.json();}catch{throw new TelegramError(response.status>=400?response.status:502);}
    if(!result?.ok)throw new TelegramError(result?.error_code??response.status??502,result?.description,result?.parameters);
    return result.result;
  }
  async download(fileId) {
    const file=await this.call("getFile",{file_id:fileId});
    if(!/^[A-Za-z0-9_./-]+$/.test(file.file_path??"")||file.file_path.includes("..")||file.file_size>1500000)throw new TelegramError(400,"ملف النسخة غير صالح أو كبير جدًا.");
    let response;try{response=await this.fetcher(`https://api.telegram.org/file/bot${this.token}/${file.file_path}`,{signal:AbortSignal.timeout(12000)});}catch{throw new TelegramError(0,"تعذر تحميل النسخة.");}
    if(!response.ok)throw new TelegramError(response.status,"تعذر تحميل النسخة.");
    const reader=response.body.getReader(),chunks=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1500000){await reader.cancel();throw new TelegramError(400,"النسخة كبيرة جدًا.");}chunks.push(value);}
    const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.byteLength;}return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  }
}
export function secretMatches(a,b) {
  if(typeof a!=="string"||typeof b!=="string"||!b||a.length!==b.length||a.length>512)return false;
  let diff=0;for(let i=0;i<b.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}

// force-deploy-1793395922246
