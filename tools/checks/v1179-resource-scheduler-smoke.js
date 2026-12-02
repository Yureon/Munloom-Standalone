'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events');
const {createResourceScheduler}=require('../../server/services/resource-scheduler');
const {createMetadataQueueService}=require('../../server/services/metadata-queue-service');
const {createRuntimeDataMaintenanceService}=require('../../server/services/runtime-data-maintenance-service');
const {createDiskCacheJanitorService}=require('../../server/services/disk-cache-janitor-service');
const {createMetadataCoverThumbnailService}=require('../../server/services/metadata-cover-thumbnail-service');
const {createLibrarySignatureCoordinator}=require('../../server/services/library-signature-coordinator');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(check,ms=6000)=>{const end=Date.now()+ms;while(!check()){assert(Date.now()<end,'wait timeout');await delay(20);}};
const root=fs.mkdtempSync(path.join(os.tmpdir(),'v1179-resource-'));
const fixture=opts=>createResourceScheduler({maxBackground:2,sample:()=>({availableBytes:1024**3,heapUsed:100,heapLimit:1000}),eventLoop:()=>({active:1,idle:10}),...opts});
async function main(){
 let clock=0,available=1024**3,loop={active:0,idle:0},busy=false;
 const s=fixture({now:()=>clock,sample:()=>({availableBytes:available,heapUsed:100,heapLimit:1000}),eventLoop:()=>loop});
 s.observe(()=>busy);
 const f=s.track('reader');assert.equal(s.tryAcquire('fingerprint'),null);
 const permitted=s.tryAcquire('metadata',{allowForeground:true});assert(permitted);permitted();f();f();assert.equal(s.getStatus().foreground,0);
 const a=s.tryAcquire('signature'),b=s.tryAcquire('thumbnail');assert(a&&b);assert.equal(s.tryAcquire('maintenance'),null);a();a();b();assert.equal(s.getStatus().background,0);
 available=32*1024**2;clock=1000;loop={active:1,idle:999};assert.equal(s.tryAcquire('metadata',{allowForeground:true}),null);assert.equal(s.getStatus().lastReason,'memory-pressure');
 available=1024**3;clock=2000;loop={active:951,idle:1049};assert.equal(s.tryAcquire('metadata',{allowForeground:true}),null);assert.equal(s.getStatus().lastReason,'event-loop-pressure');
 clock=3000;loop={active:952,idle:2048};busy=true;assert.equal(s.tryAcquire('thumbnail'),null);busy=false;clock+=100;const ok=s.tryAcquire('thumbnail');assert(ok);ok();
 const response=new EventEmitter();let nexts=0;s.middleware({path:'/api/novels/a/content',method:'GET'},response,()=>nexts++);assert.equal(s.getStatus().foreground,1);response.emit('close');response.emit('finish');assert.equal(s.getStatus().foreground,0);
 s.middleware({path:'/healthz',method:'GET'},new EventEmitter(),()=>nexts++);assert.equal(nexts,2);assert.equal(s.getStatus().classes.reader.started,2);
 const disabled=fixture({enabled:false});assert(disabled.tryAcquire('metadata'));assert.equal(disabled.getStatus().background,0);
 const shared=fixture();const foreground=shared.track('reader');let starts=0,queue;
 try {
 queue=createMetadataQueueService({storePath:path.join(root,'queue.json'),resourceScheduler:shared,handler:async()=>{starts++;return {ok:true};},pollMs:250});
 const job=queue.enqueue({type:'collect',novel:{id:'book',title:'book'}});queue.start();await wait(()=>shared.getStatus().classes.metadata.deferred>0);
 assert.equal(starts,0);assert.equal(queue.get(job.id).attempts,0);assert.equal(queue.get(job.id).status,'queued');
 const maintenance=createRuntimeDataMaintenanceService({dataDir:root,resourceScheduler:shared});assert.equal((await maintenance.runOnce()).reason,'resource-pressure');await maintenance.stop();
 const thumb=createMetadataCoverThumbnailService({coverDir:root,resourceScheduler:shared});const src=path.join(root,'fake.jpg');fs.writeFileSync(src,'not an image');const handle=await fs.promises.open(src,'r');
 try{assert.equal(await thumb.ensureThumbnail('a'.repeat(64),{handle},{priority:'background'}),null);assert.equal(shared.getStatus().classes.thumbnail.deferred,1);}finally{await handle.close();await thumb.stop();}
 const dir=path.join(root,'library');fs.mkdirSync(dir);const st=fs.statSync(dir);const sig=`${Math.floor(st.mtimeMs||0)}:${st.size||0}`;
 const cache={data:[],signatureGeneration:1,signature:sig,directorySignatures:new Map([[dir,sig]]),signaturePriorityPaths:new Map(),signatureCheckCursor:0,effectiveDeepSignatureCheckTtlMs:1000};
 const metrics=new Proxy({}, {get:(o,k)=>o[k]||0,set:(o,k,v)=>(o[k]=v,true)});
 const coord=createLibrarySignatureCoordinator({libraryPath:dir,libraryCache:cache,metrics,resolveCachedDirectoryPath:p=>path.resolve(dir,p),scheduleLibraryRefresh:()=>{},baseTtlMs:1000,maxTtlMs:10000,concurrency:1,shardSize:5,shardMinIntervalMs:1000,priorityMax:2,priorityTtlMs:10000,resourceScheduler:shared});
 try{coord.scheduleLibrarySignatureCheck();await wait(()=>shared.getStatus().classes.signature.deferred>0);assert(cache.signatureCheckScheduled);assert(!cache.signatureCheckInProgress);foreground();await wait(()=>metrics.asyncSignatureChecksCompleted===1);await wait(()=>queue.get(job.id).status==='completed');assert.equal(starts,1);assert.equal(queue.get(job.id).attempts,1);}
 finally{coord.clearLibrarySignatureCheckHandle();}
 // Critical low-disk cleanup bypasses foreground pressure, preserving protected data.
 const cacheDir=path.join(root,'chunk_indexes');fs.mkdirSync(cacheDir);const target=path.join(cacheDir,'a.json');fs.writeFileSync(target,'cache');
 const protect=shared.track('reader');const janitor=createDiskCacheJanitorService({dataDir:root,cacheDirs:[{label:'chunks',dir:cacheDir}],resourceScheduler:shared,minFreeMb:Number.MAX_SAFE_INTEGER/1024/1024,minFileAgeMs:0,maxDeletePerRun:1});
 try{await janitor.pruneOnceAsync(false);assert(!fs.existsSync(target));assert.equal(shared.getStatus().classes['disk-prune'].started,1);}finally{protect();await janitor.stop();}
 await queue.stop();assert.equal(shared.getStatus().background,0);assert.equal(shared.getStatus().foreground,0);
 console.log(JSON.stringify({pass:'v1179-resource-scheduler-smoke',checks:'pressure, capacity, release, disconnect, durable queue defer/resume, signature defer/resume, thumbnail defer, cleanup, emergency reclaim',shared:shared.getStatus(),unit:s.getStatus()},null,2));
 }finally{foreground();if(queue)await queue.stop();}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(root,{recursive:true,force:true}));
