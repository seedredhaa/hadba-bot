import {MAX_BACKUP_BYTES} from './capacity.js';
import {TelegramError} from './hadaba-api.js';
import {TextEncoder,decodeUtf8} from './portable.js';

export class SdkTelegram {
  constructor(api,InputFile){this.api=api;this.InputFile=InputFile;}
  async call(method,payload={}){
    if(!/^[a-zA-Z]+$/.test(method))throw Error('Invalid Telegram method');
    let fields=payload;
    if(payload.__document!==undefined){
      const {__document,__filename='hadaba-backup.json',...rest}=payload;
      if(!/^[a-zA-Z0-9_.-]+$/.test(__filename))throw Error('Invalid filename');
      fields={...rest,document:new this.InputFile(new TextEncoder().encode(__document),__filename,{type:'application/json'})};
    }
    try{return await this.api[method](fields);}
    catch(e){throw new TelegramError(Number(e?.code)||0,e?.description??e?.message??'Telegram API error',e?.parameters??{});}
  }
  async download(fileId){
    const file=await this.call('getFile',{file_id:fileId});
    if(file.file_size>MAX_BACKUP_BYTES)throw new TelegramError(400,'ملف النسخة كبير جدًا.');
    let bytes;try{bytes=await this.api.getFileContent(fileId);}catch(e){throw new TelegramError(Number(e?.code)||0,'تعذر تحميل النسخة.',e?.parameters??{});}
    if(!bytes||bytes.length>MAX_BACKUP_BYTES)throw new TelegramError(400,'ملف النسخة كبير جدًا.');
    try{return decodeUtf8(bytes);}catch{throw new TelegramError(400,'أرسل ملف JSON بترميز UTF-8 صحيح.');}
  }
}

// force-deploy-1793395926165
