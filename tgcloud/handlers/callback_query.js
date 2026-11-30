import {handleUpdate} from '../lib/runtime.js';

export default async function(callbackQuery,ctx){
  return handleUpdate('callback_query',callbackQuery,ctx);
}
