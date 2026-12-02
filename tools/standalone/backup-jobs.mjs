// All Standalone backup UI entry points share an origin-wide maintenance lock.
const LOCK='munloom-backup-maintenance-v1';
let active=false,current=null,syncSession=null,last=null,releasing=null;
const listeners=new Set();
export function backupJobState(){return {job:current,sync:syncSession,last};}
export function dismissBackupJob(){last=null;notify();}
function notify(){for(const fn of [...listeners])try{fn(backupJobState());}catch(e){console.warn('Backup job observer failed',e);}}
export function watchBackupJobs(fn){listeners.add(fn);try{fn(backupJobState());}catch(e){listeners.delete(fn);throw e;}return ()=>listeners.delete(fn);}
export function registerBackupSync(meta){const own={...meta};syncSession=own;notify();return ()=>{if(syncSession===own){syncSession=null;notify();}};}

export async function acquireBackupJob(signal,locks=globalThis.navigator?.locks,meta={}){
 signal?.throwIfAborted();
 // A release request is not the same as Web Locks releasing the lock.
 // Wait only for our own completed job's cleanup, never for another active job.
 while(releasing){await waitForWrite(releasing,signal);signal?.throwIfAborted();}
 if(active)throw busyError();active=true;
 let unlock,requestDone,releaseDone,settled=false;
 const own={...meta,signal,purpose:meta.purpose||meta.owner?.closest?.('.standalone-backup-group')?.dataset.backupPurpose};
 const release=()=>{
  if(settled)return releaseDone;
  settled=true;
  if(requestDone){
   const barrier=requestDone.then(()=>{},()=>{}).finally(()=>{if(releasing===barrier)releasing=null;});
   releasing=releaseDone=barrier;
  }else releaseDone=Promise.resolve();
  active=false;unlock?.();
  if(current===own){current=null;last={owner:own.owner,purpose:own.purpose};notify();}
  return releaseDone;
 };
 try{
  if(typeof locks?.request==='function')await new Promise((resolve,reject)=>{
   const held=new Promise(done=>{unlock=done;});
   requestDone=Promise.resolve(locks.request(LOCK,{ifAvailable:true},async lock=>{if(!lock){reject(busyError());return;}resolve();await held;}));
   requestDone.catch(reject);
  });
  signal?.throwIfAborted();current=own;last=null;notify();return release;
 }catch(e){await release();throw e;}
}
function busyError(){return Object.assign(Error('Another backup, restore or sync operation is active'),{code:'BACKUP_BUSY'});}
function waitForWrite(pending,signal){
 if(!signal)return pending;
 signal.throwIfAborted();return new Promise((resolve,reject)=>{
  const cancel=()=>{signal.removeEventListener('abort',cancel);reject(signal.reason);};signal.addEventListener('abort',cancel,{once:true});
  Promise.resolve(pending).then(resolve,reject).finally(()=>signal.removeEventListener('abort',cancel));
 });
}
export async function awaitBackupWrites(app,signal){
 // Recheck the actual write promise after every await; edits may enqueue more work.
 for(let i=0;i<32;i++){
  signal?.throwIfAborted();const pending=app?.localBookDataWrite;
  if(pending){await waitForWrite(pending,signal);signal?.throwIfAborted();if(app.localBookDataWrite&&app.localBookDataWrite!==pending)continue;}
  if(app?.localPendingBookEdits?.length)throw Error('Save pending local reading edits before backup or restore');return;
 }
 throw Error('Local reading edits are still changing; retry the backup');
}
export async function beginBackupJob(app,signal,meta){const release=await acquireBackupJob(signal,undefined,meta);try{await awaitBackupWrites(app,signal);return release;}catch(e){await release();throw e;}}
