import {db,api,InputFile} from 'sdk';
import {Repository} from './repository.js';
import {Service} from './hadaba-service.js';
import {SdkTelegram} from './sdk-telegram.js';
import {config} from './config.js';
import {publicScope} from './catalog-storage.js';

export async function handleUpdate(type,input,ctx){
  const update=ctx?.update;
  if(!Number.isSafeInteger(update?.update_id)||update.update_id<0||!update[type])throw Error('Raw ctx.update is required');
  const repo=new Repository(db),ready=await repo.bootstrap(publicScope(update));
  if(ready?.ready!==1)throw Error('Migration is not activated');
  const service=new Service(repo,new SdkTelegram(api,InputFile),{...config,fastEnabled:ready.scheduler_ready>=1,parallelEnabled:ready.scheduler_ready>=2});
  const result=await service.ingest(update);
  if(!result.complete)throw Error('Durable pending work; retry after '+Math.ceil((result.retryMs??1000)/1000)+' seconds');
  return {ok:true};
}

// force-deploy-1793395925944
