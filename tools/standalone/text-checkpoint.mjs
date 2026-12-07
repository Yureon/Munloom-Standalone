// One bounded raw TXT download checkpoint, opt-in with the text cache setting.
// Each block is committed independently. A new session must reauthorize and
// verify the remote revision before any saved block can be consumed.
const DB='munloom-remote-text-checkpoint-v1',BLOCK=256*1024,MAX=32*1024**2;
const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),v=>v.toString(16).padStart(2,'0')).join('');
let opening;
function db(){if(!opening)opening=new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{r.result.createObjectStore('job');r.result.createObjectStore('blocks');};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Checkpoint database blocked'));r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();opening=null;};resolve(r.result);};}).catch(e=>{opening=null;throw e;});return opening;}
function same(a,b){return a?.id===b?.id&&a?.size===b?.size&&a?.generation===b?.generation;}
async function tx(mode,fn){const database=await db();return new Promise((resolve,reject)=>{const t=database.transaction(['job','blocks'],mode);let result,error;t.oncomplete=()=>resolve(result);t.onabort=t.onerror=()=>reject(error||t.error||Error('Checkpoint transaction failed'));const fail=e=>{error=e;t.abort();};try{fn(t.objectStore('job'),t.objectStore('blocks'),v=>result=v,fail);}catch(e){fail(e);}});}
export const textCheckpoint={
 prepare(job,enabled){return tx('readwrite',(jobs,blocks,set,fail)=>{const r=jobs.get('active');r.onsuccess=()=>{try{if(!enabled())return set(false);if(!same(r.result,job)){blocks.clear();jobs.put(job,'active');}set(true);}catch(e){fail(e);}};});},
 get(job,offset){return tx('readonly',(jobs,blocks,set)=>{const r=jobs.get('active');r.onsuccess=()=>{if(!same(r.result,job))return;const q=blocks.get(offset);q.onsuccess=()=>set(q.result);};});},
 put(job,offset,row,enabled){return tx('readwrite',(jobs,blocks,set,fail)=>{const r=jobs.get('active');r.onsuccess=()=>{try{if(enabled()&&same(r.result,job))blocks.put(row,offset);}catch(e){fail(e);}};});},
 // Inspect only checkpoint storage. Never clear a different live generation
 // merely because a UI refresh or opt-out began in another tab.
 maintain(generation,readGeneration){return tx('readwrite',(jobs,blocks,set,fail)=>{const r=jobs.get('active');r.onsuccess=()=>{try{
  if(readGeneration()!==generation)return set(null);
  if(!generation||r.result?.generation!==generation){jobs.clear();blocks.clear();return set({count:0,bytes:0});}
  let count=0,bytes=0;const q=blocks.openCursor();q.onsuccess=()=>{try{if(readGeneration()!==generation)return set(null);const cursor=q.result;if(!cursor)return set({count,bytes});count++;bytes+=cursor.value?.blob instanceof Blob?cursor.value.blob.size:0;cursor.continue();}catch(e){fail(e);}};
 }catch(e){fail(e);}};});},
 clear(job=null){return tx('readwrite',(jobs,blocks)=>{if(!job){jobs.clear();blocks.clear();return;}const r=jobs.get('active');r.onsuccess=()=>{if(same(r.result,job)){jobs.clear();blocks.clear();}};});}
};
export async function withTextCheckpoint(file,id,{signal,generation,enabled,checkpoint=textCheckpoint,scan}={}){
 if(!generation||!Number.isSafeInteger(file.size)||file.size<=0||file.size>MAX||!/^local-[a-f0-9]{64}$/.test(id))return scan(file);
 const job={id,size:file.size,generation};let ready=false,authorized=false;
 const source={size:file.size,name:file.name,async readRange(start,end,requestSignal){const check=()=>{signal?.throwIfAborted();requestSignal?.throwIfAborted();if(file.closed)throw Error('Remote source closed');};check();
   // The scan's first four bytes are always requested live, not from disk.
   if(!authorized){const value=await file.readRange(start,end,requestSignal);check();authorized=true;if(start===0&&end===Math.min(4,file.size)&&enabled())try{ready=await checkpoint.prepare(job,enabled);}catch{}return value;}
   const block=start%BLOCK===0&&end===Math.min(start+BLOCK,file.size)&&end>start;
   if(ready&&block&&enabled()){let row;try{row=await checkpoint.get(job,start);}catch{}check();if(row?.blob instanceof Blob&&row.blob.size===end-start&&typeof row.hash==='string'&&await hash(row.blob)===row.hash){check();if(enabled())return row.blob;}}
   const value=await file.readRange(start,end,requestSignal);check();if(ready&&block&&enabled()&&value.size===end-start){try{const digest=await hash(value);check();await checkpoint.put(job,start,{blob:value,hash:digest},enabled);}catch(e){check();}}
   return value;
 }};
 const result=await scan(source);signal?.throwIfAborted();if(ready)await checkpoint.clear(job).catch(()=>{});return result;
}
