// Keep credential syntax and browser request isolation consistent across the
// read, backup, split-backup and encrypted upload journal adapters.
export const cloudRequestOptions=Object.freeze({mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
export const validCloudId=value=>typeof value==='string'&&value!=='.'&&value!=='..'&&/^[A-Za-z0-9_!.\-]{1,512}$(?![\s\S])/.test(value);
export const validCloudToken=value=>typeof value==='string'&&value.length<=8192&&/^[A-Za-z0-9._~+/-]+=*$(?![\s\S])/.test(value);

// Common foreground operation lifetime for read-only cloud adapters. It never
// persists credentials, and aborts both the request and its body on disconnect.
export function createCloudOperation(check,life,{timeoutMessage='Cloud storage request timed out'}={}){
 return async (signal,ms,fn)=>{check(signal);life.throwIfAborted();const own=new AbortController(),abort=()=>own.abort(signal?.aborted?signal.reason:life.reason);
  life.addEventListener('abort',abort,{once:true});signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(()=>own.abort(new DOMException(timeoutMessage,'TimeoutError')),ms);
  try{check(signal);life.throwIfAborted();return await fn(own.signal);}finally{clearTimeout(timer);life.removeEventListener('abort',abort);signal?.removeEventListener('abort',abort);}
 };
}
// Only call on idempotent reads/metadata or a caller-verified continuation.
// Writes must never be silently retried after an ambiguous commit.
export const transientCloudError=error=>error instanceof TypeError||[408,429,500,502,503,504].includes(error?.httpStatus);
export function cloudRetryDelay(error,attempt,{now=Date.now(),maxDelay=5000}={}){
 if(!Number.isSafeInteger(attempt)||attempt<0||attempt>=2||!transientCloudError(error))throw error;
 let delay=250*2**attempt;const raw=error.retryAfter;if(raw){const seconds=Number(raw),ms=Number.isFinite(seconds)?seconds*1000:Date.parse(raw)-now;if(Number.isFinite(ms)){if(ms>maxDelay)throw Error('Cloud rate limit; retry later');delay=Math.max(delay,ms);}}return delay;
}
export function waitCloudRetry(delay,signal){return new Promise((resolve,reject)=>{signal?.throwIfAborted();const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(signal.reason);},timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},delay);signal?.addEventListener('abort',abort,{once:true});});}
export async function retryCloudRead(read,signal,{wait=waitCloudRetry}={}){for(let attempt=0;;attempt++){signal?.throwIfAborted();try{return await read();}catch(error){signal?.throwIfAborted();await wait(cloudRetryDelay(error,attempt),signal);}}}
// Session-local, bounded TTL/LRU. Values are only display hints; fresh source
// authorization and revision checks are still mandatory for file operations.
export function createCloudListingCache({ttl=15000,maxEntries=8,now=Date.now}={}){
 const map=new Map();return Object.freeze({get(key){const found=map.get(key);if(!found)return null;map.delete(key);if(now()>=found.until)return null;map.set(key,found);return found.rows.map(row=>Object.freeze({...row}));},set(key,rows){map.delete(key);if(rows.length>2000)return;map.set(key,{until:now()+ttl,rows:rows.map(row=>Object.freeze({...row}))});while(map.size>maxEntries)map.delete(map.keys().next().value);},delete:key=>map.delete(key),clear:()=>map.clear()});
}
