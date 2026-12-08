// Read-only revision-pinned byte transport. No durable body cache.
import {readBoundedBlob} from './remote-crypto.mjs';
export const RANGE_MAX=24*1024**2, CACHE_MAX=4*1024**2;
const HEX=/^[a-f0-9]{64}$/;
export const isRangeComic=name=>/\.cbz$/i.test(name)||/\.zip$/i.test(name)&&!/_TXT\+일러스트\.zip$/iu.test(name);
export const isRangeIllustrated=name=>/_TXT\+일러스트\.zip$/iu.test(name||'');
export const isRangeText=name=>/\.te?xt$/i.test(name||'');
export const isRangeEpub=name=>/\.epub$/i.test(name||'');
export const isRangeSource=name=>isRangeComic(name)||isRangeIllustrated(name)||isRangeText(name)||isRangeEpub(name);
export async function remoteToken(kind,url,revision,size,scope=''){
 if(!['snapshot','range'].includes(kind)||typeof revision!=='string'||!revision||!Number.isSafeInteger(size)||size<=0)throw Error('Invalid remote identity');
 // No password, bearer token, access key, or raw path is persisted by this function.
 const bytes=new TextEncoder().encode(JSON.stringify(['munloom-remote-v1',kind,url,scope,revision,size]));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
}
function waitRetry(ms,signal){return new Promise((resolve,reject)=>{if(signal.aborted)return reject(signal.reason);const abort=()=>{clearTimeout(timer);reject(signal.reason);},timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);signal.addEventListener('abort',abort,{once:true});});}
export function createRangeReader({name,size,etag,token,request,onClose=()=>{},retryDelay=waitRetry,cacheEnabled=true}){
 if(!isRangeSource(name)||!HEX.test(token)||!Number.isSafeInteger(size)||size<=0||!/^"[\x21\x23-\x7e]{1,256}"$/.test(etag))throw Error('Invalid remote range source');
 let closed=false,cacheBytes=0,active=0;const cache=new Map(),inflight=new Map(),life=new AbortController(),waiting=[],failureListeners=new Set();let subscribers=0;
 function subscribeFailure(listener){if(typeof listener!=='function')throw Error('Invalid failure listener');failureListeners.add(listener);return ()=>failureListeners.delete(listener);}
 function close(){if(closed)return;closed=true;life.abort();inflight.clear();cache.clear();cacheBytes=0;onClose();}
 // Queue bursts from measurement and foreground illustration requests instead
 // of failing the third request. Slots are reserved before waking a waiter.
 function pump(){while(!closed&&active<2&&waiting.length){const next=waiting.shift();active++;next.ready();}}
 function acquire(signal){
  if(closed)return Promise.reject(Error('Remote range source closed'));signal?.throwIfAborted();
  if(active<2&&!waiting.length){active++;return null;}
  if(waiting.length>=32)return Promise.reject(Error('Remote range queue limit'));
  return new Promise((resolve,reject)=>{
   const cleanup=()=>{signal?.removeEventListener('abort',abort);life.signal.removeEventListener('abort',abort);};
   const abort=()=>{const i=waiting.indexOf(item);if(i>=0)waiting.splice(i,1);cleanup();reject(signal?.reason||life.signal.reason||Error('Remote range cancelled'));};
   const item={ready(){cleanup();resolve();}};waiting.push(item);signal?.addEventListener('abort',abort,{once:true});life.signal.addEventListener('abort',abort,{once:true});
  });
 }
 async function readRange(start,end,signal){
  if(closed)throw Error('Remote range source closed');signal?.throwIfAborted();
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>size||end-start>RANGE_MAX)throw Error('Invalid or oversized remote range');
  if(end===start)return new Blob();const key=`${start}:${end}`,cached=cache.get(key);if(cached){cache.delete(key);cache.set(key,cached);return cached;}
  // Explicit uncached revision probes keep independent transport semantics.
  if(!cacheEnabled)return transfer(start,end,key,signal);
  // Preserve the original outstanding read bound (2 active + 32 queued),
  // including logical subscribers, not just distinct byte ranges.
  if(subscribers>=34)throw Error('Remote range queue limit');
  let flight=inflight.get(key);const fresh=!flight;
  if(fresh){flight={controller:new AbortController(),readers:new Set()};inflight.set(key,flight);}
  const job=flight;
  const detach=()=>{if(inflight.get(key)===job)inflight.delete(key);};
  const result=new Promise((resolve,reject)=>{
   const reader={finish(ok,value){job.readers.delete(reader);subscribers--;signal?.removeEventListener('abort',cancel);if(signal?.aborted)reject(signal.reason);else if(ok&&!closed)resolve(value);else reject(ok?Error('Remote range source closed'):value);}};
   // One cancelled consumer must not abort another. The last consumer waits
   // for its transport to drain, as before, and cannot be joined by new reads.
   const cancel=()=>{if(job.readers.size===1){detach();job.controller.abort(signal.reason);}else reader.finish(false,signal.reason);};
   subscribers++;job.readers.add(reader);signal?.addEventListener('abort',cancel,{once:true});
  });
  if(fresh){const finish=(ok,value)=>{detach();for(const reader of job.readers)reader.finish(ok,value);};
   void transfer(start,end,key,job.controller.signal).then(value=>finish(true,value),error=>finish(false,error));}
  return result;
 }
 async function transfer(start,end,key,signal){
  const waitingSlot=acquire(signal);if(waitingSlot)await waitingSlot;
  const controller=new AbortController(),abort=()=>controller.abort();life.signal.addEventListener('abort',abort,{once:true});signal?.addEventListener('abort',abort,{once:true});let timedOut=false;const timer=setTimeout(()=>{timedOut=true;abort();},60000);
  try{
   if(closed)throw Error('Remote range source closed');signal?.throwIfAborted();
   let result;
   const transient=status=>[408,429,500,502,503,504].includes(status);
   for(let attempt=0;;attempt++){
    let response;
    try{response=await request(start,end,controller.signal);}catch(error){controller.signal.throwIfAborted();if(attempt>=2||!(error instanceof TypeError))throw error;await retryDelay(250*2**attempt,controller.signal);continue;}
    if(controller.signal.aborted){await response.body?.cancel().catch(()=>{});controller.signal.throwIfAborted();}
    if(transient(response.status)){
     await response.body?.cancel().catch(()=>{});if(attempt>=2)throw Error(`Remote range temporarily unavailable (HTTP ${response.status})`);
     const retryAfter=response.headers.get('retry-after');let delay=250*2**attempt;if(retryAfter){const seconds=Number(retryAfter),ms=Number.isFinite(seconds)?seconds*1000:Date.parse(retryAfter)-Date.now();if(Number.isFinite(ms)){if(ms>5000)throw Error('Remote server requested a longer retry delay; try again later');delay=Math.max(delay,ms);}}
     await retryDelay(delay,controller.signal);continue;
    }
    const invalid=response.status!==206||response.headers.get('etag')!==etag||response.headers.get('content-range')!==`bytes ${start}-${end-1}/${size}`||!['','identity'].includes((response.headers.get('content-encoding')||'').toLowerCase());
    if(invalid){await response.body?.cancel().catch(()=>{});const status=response.status;close();throw Error(`Remote range rejected (HTTP ${status}); reopen or use full download`);}
    try{result=await readBoundedBlob(response,end-start,controller.signal);}catch(e){controller.signal.throwIfAborted();if(e instanceof TypeError){if(attempt>=2)throw e;await retryDelay(250*2**attempt,controller.signal);continue;}close();throw e;}
    controller.signal.throwIfAborted();if(result.size!==end-start){close();throw Error('Remote range length mismatch');}break;
   }
   if(cacheEnabled&&result.size<=CACHE_MAX){while(cache.size&&(cache.size>=64||cacheBytes+result.size>CACHE_MAX)){const first=cache.keys().next().value;cacheBytes-=cache.get(first).size;cache.delete(first);}if(cache.has(key))cacheBytes-=cache.get(key).size;cache.set(key,result);cacheBytes+=result.size;}
   return result;
  }catch(error){if(!signal?.aborted&&(!controller.signal.aborted||closed||timedOut)){for(const listener of failureListeners)try{listener();}catch{}}throw error;}finally{active--;pump();clearTimeout(timer);life.signal.removeEventListener('abort',abort);signal?.removeEventListener('abort',abort);}
 }
 return Object.freeze({kind:'remote-range',name,size,token,readRange,close,subscribeFailure,get closed(){return closed;}});
}
