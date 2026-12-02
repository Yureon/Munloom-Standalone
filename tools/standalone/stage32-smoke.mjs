import assert from 'node:assert/strict';
import path from 'node:path';import fs from 'node:fs';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {acquireBackupJob,awaitBackupWrites,beginBackupJob}=await load('backup-jobs.mjs');
const {resumeDestination}=await load('remote-split.mjs');
const {createCloudSplitAdapter}=await load('cloud-split.mjs');
const {checkpointTemporaryReader}=await load('source-ui.mjs');
let locked=false;const locks={async request(name,options,fn){assert.equal(name,'munloom-backup-maintenance-v1');assert.equal(options.ifAvailable,true);if(locked)return fn(null);locked=true;try{return await fn({name});}finally{locked=false;}}};
const release=await acquireBackupJob(undefined,locks);assert(locked);await assert.rejects(acquireBackupJob(undefined,locks),{code:'BACKUP_BUSY'});release();release();await new Promise(setImmediate);assert(!locked);
locked=true;await assert.rejects(acquireBackupJob(undefined,locks),{code:'BACKUP_BUSY'});locked=false;const next=await acquireBackupJob(undefined,locks);next();await new Promise(setImmediate);
// Model native Web Locks: callback completion precedes lock-manager release.
let heldByManager=false,finishUnlock,requests=0;
const delayedLocks={async request(name,options,fn){requests++;assert.equal(name,'munloom-backup-maintenance-v1');assert(options.ifAvailable);if(heldByManager)return fn(null);heldByManager=true;try{return await fn({name});}finally{await new Promise(r=>finishUnlock=r);heldByManager=false;}}};
const firstDelayed=await acquireBackupJob(undefined,delayedLocks);
const firstReleased=firstDelayed();assert.equal(firstDelayed(),firstReleased);
await new Promise(setImmediate);assert(heldByManager);assert.equal(typeof finishUnlock,'function');
const queuedAbort=new AbortController();const abortedAcquire=acquireBackupJob(queuedAbort.signal,delayedLocks);queuedAbort.abort();await assert.rejects(abortedAcquire,{name:'AbortError'});
const reacquire=acquireBackupJob(undefined,delayedLocks);await new Promise(setImmediate);assert.equal(requests,1);finishUnlock();await firstReleased;
const secondDelayed=await reacquire;assert(heldByManager);assert.equal(requests,2);await assert.rejects(acquireBackupJob(undefined,delayedLocks),{code:'BACKUP_BUSY'});
const secondReleased=secondDelayed();await new Promise(setImmediate);finishUnlock();await secondReleased;assert(!heldByManager);
// Exercise the same default lock path as CI when Web Locks are available.
const nativeLocks=globalThis.navigator?.locks;let nativeLockChecked=false;
if(typeof nativeLocks?.request==='function'){
 const firstNative=await acquireBackupJob();firstNative();const secondNative=await acquireBackupJob();await secondNative();nativeLockChecked=true;
}
const abort=new AbortController();abort.abort();await assert.rejects(acquireBackupJob(abort.signal,locks),{name:'AbortError'});
const app={localPendingBookEdits:[]};let resolveFirst,resolveSecond,finished=false;app.localBookDataWrite=new Promise(r=>resolveFirst=r);const second=new Promise(r=>resolveSecond=r);const wait=awaitBackupWrites(app).then(()=>finished=true);app.localBookDataWrite=second;resolveFirst();await Promise.resolve();assert(!finished);app.localBookDataWrite=null;resolveSecond();await wait;assert(finished);
await assert.rejects(beginBackupJob({localPendingBookEdits:[{}]}),/Save pending/);const ok=await beginBackupJob({localPendingBookEdits:[]});ok();
const stop=new AbortController();const waiting=beginBackupJob({localBookDataWrite:new Promise(()=>{})},stop.signal);await new Promise(setImmediate);stop.abort();await assert.rejects(waiting,{name:'AbortError'});const afterAbort=await beginBackupJob({});afterAbort();
const url='https://fixture.invalid/backups/';const basic=resumeDestination(url,{username:'alice',password:'secret'},()=>null);assert(!basic.includes('secret'));assert.notEqual(basic,resumeDestination(url,{username:'bob',password:'secret'},()=>null));assert.equal(basic,resumeDestination(url,{username:'alice',password:'changed'},()=>null));assert.notEqual(resumeDestination(url,{bearer:'a'},()=> 'profile-a'),resumeDestination(url,{bearer:'b'},()=> 'profile-b'));assert.throws(()=>resumeDestination(url,{bearer:'a'},()=>null),/identity/);assert.notEqual(resumeDestination(url,{s3:{accessKey:'A',secretKey:'secret',region:'auto'}},()=>null),resumeDestination(url,{s3:{accessKey:'B',secretKey:'secret',region:'auto'}},()=>null));
for(const provider of ['google','onedrive']){let id='account-a';const requests=[];const api=createCloudSplitAdapter({provider,folderId:'folder',token:'fixture-token'},async (url,init)=>{requests.push(url);assert.equal(init.headers.Authorization,'Bearer fixture-token');assert.equal(init.redirect,'error');return new Response(JSON.stringify(url.includes('/about?')?{user:{permissionId:id}}:url.includes('/me/drive?')?{id}:{id:'folder',folder:{},mimeType:'application/vnd.google-apps.folder',trashed:false}));});assert.equal(await api.identity(),'account-a');id='account-b';assert.equal(await api.identity(),'account-b');id='';await assert.rejects(api.identity(),/identity unavailable/);assert.equal(requests.length,4);}
let calls=0;const reader={state:{current:{}},reader:{flushStandaloneProgress(){calls++;return Promise.reject(Error('fixture'));}}};assert.equal(checkpointTemporaryReader(reader),true);reader.state.standaloneDirectBootPending=true;assert.equal(checkpointTemporaryReader(reader),false);assert.equal(checkpointTemporaryReader(null),false);assert.equal(calls,1);
const source=n=>fs.readFileSync(path.join(root,n),'utf8');for(const n of ['portable-backup.mjs','split-backup.mjs','remote-backup.mjs','cloud-ui.mjs','remote-split.mjs','portable-sync.mjs','scripts/rebuild/local/import-dialog.mjs'])assert(source(n).includes('await beginBackupJob('),n);assert(source('source-ui.mjs').includes("document.removeEventListener('visibilitychange',visibility)"));
console.log(JSON.stringify({pass:'standalone-stage32-data-safety',backupLock:true,lockReleaseBarrier:true,nativeLockChecked,lockConflict:true,pendingWrites:true,accountBinding:true,cloudIdentityMock:true,lifecycleCheckpointMock:true,actualBrowser:false}));
