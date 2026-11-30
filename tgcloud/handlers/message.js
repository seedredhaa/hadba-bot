import {handleUpdate} from '../lib/runtime.js';

export default async function(message,ctx){
  return handleUpdate('message',message,ctx);
}
