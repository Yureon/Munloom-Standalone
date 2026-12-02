import {builtin,validate,ruleSchema} from '../shared/illustrated-preset-rules.mjs';
import {loadLocalState,updateLocalState} from './library-store.mjs';
const key='illustrated-presets.active.v1';
function checked(value){
 if(![1,2].includes(value?.schema)||! /^[a-f0-9]{64}$/.test(value.revision||''))throw Error('Invalid illustrated preset snapshot');
 const presets=validate(value.presets);if(value.schema<ruleSchema(presets))throw Error('Invalid illustrated preset snapshot');return {schema:value.schema,revision:value.revision,presets};
}
const fromCache=record=>record?.snapshot?checked(record.snapshot):null;
// Rules are server-wide, not account state. No book paths or credentials are stored.
// An empty authoritative registry is valid and must never trigger builtin fallback.
export async function loadIllustratedPresets({signal,fetcher=globalThis.fetch,read=loadLocalState,update=updateLocalState,online=globalThis.navigator?.onLine!==false}={}){
 signal?.throwIfAborted();
 if(online&&fetcher){
  // Allocate a sequence in IndexedDB before making the request, so a slower
  // response from an earlier tab cannot overwrite a newer active snapshot.
  const reservation=await update(key,current=>({...current,sequence:(Number(current.sequence)||0)+1}));
  const sequence=reservation.sequence;signal?.throwIfAborted();
  const controller=new AbortController(),abort=()=>controller.abort(signal.reason);
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  const timer=setTimeout(()=>controller.abort(),5000);let body=null;
  try{
   const response=await fetcher('/api/illustrated-presets',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
   if(response.ok)body=await response.text();
  }catch(error){signal?.throwIfAborted();}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  signal?.throwIfAborted();
  if(body!==null){
   if(body.length>128*1024)throw Error('Illustrated preset snapshot too large');
   const next=checked(JSON.parse(body));
   const committed=await update(key,current=>Number(current.committed)>sequence?current:{...current,snapshot:next,committed:sequence});
   signal?.throwIfAborted();return checked(committed.snapshot);
  }
 }
 const cached=fromCache(await read(key));signal?.throwIfAborted();
 // Before the first successful server sync, only the shipped format is known.
 // This fallback is never persisted over a server-supplied empty list.
 return cached||{schema:1,revision:'builtin-unsynced',presets:[{...builtin}]};
}
let warmed=false;
export function warmIllustratedPresets(){
 if(warmed||globalThis.navigator?.onLine===false||globalThis.document?.hidden)return;
 warmed=true;void loadIllustratedPresets().catch(()=>{});
}
