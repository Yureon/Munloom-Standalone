// Explicit opt-in durable snapshot. The optional cloud upload journal stores
// only encrypted session metadata and encrypted wire bytes, never credentials
// or the passphrase. A sealed snapshot is immutable until deleted.
import {prepareSplit,preparedSplitHash,readSplitManifest,MAX_PARTS,MAX_SPLIT_PART,MAX_MANIFEST} from './split-backup.mjs';
import {hashBlob} from './source-store.mjs';
import {validUploadRecord} from './cloud-upload-journal.mjs';
export const CHECKPOINT_MAX=2*1024**3;
const DB='munloom-split-checkpoint-v1',LOCK='munloom-split-checkpoint-v1',HEX=/^[a-f0-9]{64}$/;
let opening;
function database(){if(!opening)opening=new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{r.result.createObjectStore('job');r.result.createObjectStore('parts');};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Backup checkpoint database blocked'));r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();opening=null;};resolve(r.result);};}).catch(e=>{opening=null;throw e;});return opening;}
async function transaction(mode,fn){const db=await database();return new Promise((resolve,reject)=>{const t=db.transaction(['job','parts'],mode);let result,error;t.oncomplete=()=>resolve(result);t.onabort=t.onerror=()=>reject(error||t.error||Error('Backup checkpoint transaction failed'));const fail=e=>{error=e;t.abort();};try{fn(t.objectStore('job'),t.objectStore('parts'),v=>result=v,fail);}catch(e){fail(e);}});}
function change(fn){return transaction('readwrite',(jobs,parts,set,fail)=>{const r=jobs.get('active');r.onsuccess=()=>{try{fn(r.result,jobs,parts,set);}catch(e){fail(e);}};});}
export const splitCheckpointStorage={
 status(){return transaction('readonly',(jobs,parts,set)=>{const r=jobs.get('active');r.onsuccess=()=>set(r.result||null);});},
 begin(job){return change((old,jobs,parts)=>{if(old)throw Error('Delete the previous backup checkpoint first');parts.clear();jobs.put(job,'active');});},
 append(set,index,file,ready){return change((job,jobs,parts)=>{if(job?.set!==set||job.ready||job.next!==index||index>job.count||ready!==(index===job.count)||job.bytes+file.size>CHECKPOINT_MAX)throw Error('Backup checkpoint changed or exceeds storage limit');parts.put({name:file.name,blob:file},index);jobs.put({...job,next:index+1,bytes:job.bytes+file.size,ready},'active');});},
 bind(set,target,encrypted){return change((job,jobs)=>{if(job?.set!==set||!job.ready)throw Error('No complete backup checkpoint');if(job.target&&(job.target!==target||job.encrypted!==encrypted))throw Error('Checkpoint destination or encryption mode differs');jobs.put({...job,target,encrypted},'active');});},
 read(set,index){return transaction('readonly',(jobs,parts,done,fail)=>{const r=jobs.get('active');r.onsuccess=()=>{if(r.result?.set!==set||!r.result.ready){fail(Error('Backup checkpoint changed'));return;}const p=parts.get(index);p.onsuccess=()=>{try{const row=p.result;if(!row||!(row.blob instanceof Blob))throw Error('Missing backup checkpoint file');done(new File([row.blob],row.name));}catch(e){fail(e);}};};});},
 uploadRecord(set,target){return transaction('readonly',(jobs,parts,done,fail)=>{const r=jobs.get('active');r.onsuccess=()=>{if(r.result?.set!==set||r.result.target!==target||!r.result.ready){fail(Error('Backup checkpoint changed'));return;}const u=jobs.get('upload');u.onsuccess=()=>done(u.result||null);};});},
 saveUpload(set,target,row){return transaction('readwrite',(jobs,parts,done,fail)=>{const r=jobs.get('active');r.onsuccess=()=>{const job=r.result;if(job?.set!==set||job.target!==target||!job.ready||!job.encrypted||!validUploadRecord(row)){fail(Error('Invalid encrypted upload checkpoint'));return;}const old=jobs.get('upload');old.onsuccess=()=>{if(old.result){fail(Error('An unfinished encrypted upload checkpoint exists'));return;}jobs.put(row,'upload');};};});},
 replaceUpload(set,target,row){return transaction('readwrite',(jobs,parts,done,fail)=>{const r=jobs.get('active');r.onsuccess=()=>{const job=r.result;if(job?.set!==set||job.target!==target||!job.ready||!job.encrypted||!validUploadRecord(row)){fail(Error('Invalid replacement upload checkpoint'));return;}const old=jobs.get('upload');old.onsuccess=()=>{if(!validUploadRecord(old.result)||old.result.wire.size!==row.wire.size){fail(Error('Upload checkpoint changed'));return;}jobs.put(row,'upload');};};});},
 clearUpload(set,target){return change((job,jobs)=>{if(job?.set!==set||job.target!==target||!job.ready)throw Error('Backup checkpoint changed');jobs.delete('upload');});},
 clear(){return change((job,jobs,parts)=>{jobs.clear();parts.clear();});}
};
async function exclusive(fn){if(typeof navigator.locks?.request!=='function')throw Error('Resumable backup requires browser Web Locks support');return navigator.locks.request(LOCK,{ifAvailable:true},lock=>{if(!lock)throw Error('Backup checkpoint is busy in another tab');return fn();});}
export function createSplitCheckpoint({storage=splitCheckpointStorage,lock=exclusive,prepare=prepareSplit}={}){
 async function prepareSnapshot({signal,onProgress=()=>{}}={}){return lock(async()=>{
  signal?.throwIfAborted();if(await storage.status())throw Error('Delete the previous backup checkpoint first');
  const prepared=await prepare({signal});try{
   const {set,count}=prepared;if(!HEX.test(set)||!Number.isSafeInteger(count)||count<1||count>MAX_PARTS)throw Error('Invalid prepared split backup');
   const job={set,count,next:0,bytes:0,ready:false};await storage.begin(job);const rows=[];let bytes=0;
   for(let i=0;i<=count;i++){
    signal?.throwIfAborted();const file=await prepared.nextPart();signal?.throwIfAborted();const manifest=i===count,name=manifest?`${set}.munloom-set`:`${set}.${String(i).padStart(4,'0')}.munloom-part`;
    if(!file||file.name!==name||file.size<=0||file.size>(manifest?MAX_MANIFEST:MAX_SPLIT_PART)||(bytes+=file.size)>CHECKPOINT_MAX)throw Error('Invalid backup checkpoint or 2 GiB limit exceeded');
    if(manifest){const m=await readSplitManifest(file,{signal});if(m.set!==set||m.parts.length!==count||!rows.every((r,j)=>['file','size','rawHash'].every(k=>r[k]===m.parts[j][k])))throw Error('Prepared split manifest differs from checkpoint parts');}
    else rows.push({file:name,size:file.size,rawHash:preparedSplitHash(file)??await hashBlob(file,signal)});
    signal?.throwIfAborted();await storage.append(set,i,file,manifest);onProgress({phase:'snapshot',set,done:i+1,total:count+1});
   }
   return {set,count,bytes};
  }finally{await prepared.cleanup();}
 });}
 async function resume(session,{target,encrypted=false,persistSession=false,confirmExpired,signal,onProgress=()=>{}}={}){return lock(async()=>{
  signal?.throwIfAborted();const job=await storage.status();if(!job?.ready||!HEX.test(job.set)||!Number.isSafeInteger(job.count)||job.count<1||job.count>MAX_PARTS)throw Error('No complete backup checkpoint');
  if(typeof target!=='string'||!target||typeof encrypted!=='boolean')throw Error('Missing checkpoint destination');
  const targetHash=await hashBlob(new Blob([target]),signal);await storage.bind(job.set,targetHash,encrypted);
  const manifest=await storage.read(job.set,job.count),m=await readSplitManifest(manifest,{signal});if(m.set!==job.set||m.parts.length!==job.count)throw Error('Invalid backup checkpoint manifest');
  // The session reads one file at a time, and validates every local part before
  // sending any bytes. Existing remote bytes are always verified on retry.
  const pending=await storage.uploadRecord?.(job.set,targetHash);signal?.throwIfAborted();
  if(pending&&!persistSession)throw Error('An encrypted upload checkpoint exists; enable encrypted session resume or delete the local checkpoint');
  if(persistSession&&(!encrypted||!session.supportsUploadJournal||typeof storage.saveUpload!=='function'||typeof storage.clearUpload!=='function'))throw Error('Encrypted cloud checkpoint required for session resume');
  const uploadJournal=persistSession?{set:job.set,target:targetHash,confirmExpired,storage:{read:async()=>pending||null,save:row=>storage.saveUpload(job.set,targetHash,row),replace:typeof storage.replaceUpload==='function'?row=>storage.replaceUpload(job.set,targetHash,row):undefined,clear:()=>storage.clearUpload(job.set,targetHash)}}:undefined;
  return session.uploadSnapshot(manifest,i=>storage.read(job.set,i),{signal,onProgress,uploadJournal});
 });}
 async function exportPart(number,{signal}={}){return lock(async()=>{
  signal?.throwIfAborted();const job=await storage.status();if(!job?.ready||!HEX.test(job.set))throw Error('No complete backup checkpoint');
  if(!Number.isSafeInteger(number)||number<0||number>job.count)throw Error('Invalid checkpoint part number');
  const manifest=await storage.read(job.set,job.count),m=await readSplitManifest(manifest,{signal});if(m.set!==job.set||m.parts.length!==job.count)throw Error('Invalid backup checkpoint manifest');
  if(number===0)return manifest;
  const file=await storage.read(job.set,number-1),expected=m.parts[number-1];if(file.name!==expected.file||file.size!==expected.size||await hashBlob(file,signal)!==expected.rawHash)throw Error('Invalid checkpoint part');signal?.throwIfAborted();return file;
 });}
 return {status:()=>storage.status(),prepare:prepareSnapshot,resume,exportPart,clear:()=>lock(()=>storage.clear())};
}
export const splitCheckpoint=createSplitCheckpoint();
