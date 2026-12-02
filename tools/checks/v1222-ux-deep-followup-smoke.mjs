import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {searchAllChunks,searchSelectedChunks,mergeSearchResultRuns} from '../../public/scripts/rebuild/features/search/matcher.mjs';
import {createContentEntryWorkerPool} from '../../server/services/content-entry-worker-pool.js';
import {createContentFirstChunkWarmup} from '../../server/services/content-first-chunk-warmup.js';
import {createDiskCacheJanitorService} from '../../server/services/disk-cache-janitor-service.js';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async test=>{for(let i=0;i<200;i++){if(test())return;await sleep(5);}throw Error('condition timeout');};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true,hardwareConcurrency:8,deviceMemory:8}});
function fixture(failures,content=['본문바','다바','다본문']){
 const current={novel:{id:'book'},totalChunks:content.length,chunk:1,title:'Book'};
 return {state:{current,search:{runId:1,results:[]},prefs:{readerCache:false,preprocess:{}},loadedChunks:new Map(),chunkTextCache:new Map()},els:{},api:{async content({chunk}){if(failures.has(chunk))throw Error('temporary');return {currentChunk:chunk,totalChunks:content.length,content:content[chunk-1],contentHash:'same'};}}};
}
const results=app=>app.state.search.results.map(x=>[x.chunk,x.index]);
for(const fail of [1,2,3]){
 const bad=new Set([fail]),app=fixture(bad),signal=new AbortController().signal;
 await searchAllChunks(app,'바다',1,signal);
 assert.equal(app.state.search.stats.failedChunks,1);
 bad.clear();app.state.search.runId++;
 await searchSelectedChunks(app,'바다',2,signal,app.state.search.stats.failedTargets);
 assert.deepEqual(results(app),[[1,2],[2,1]],'both boundary directions must be repaired');
 assert.equal(app.state.search.stats.failedChunks,0);
 app.state.search.runId++;
 await searchSelectedChunks(app,'바다',3,signal,[{novelId:'book',episodeId:null,chunk:fail}]);
 assert.deepEqual(results(app),[[1,2],[2,1]],'retries must be idempotent');
}
// Refailed neighbor remains visible rather than declaring a completed repair.
{
 const bad=new Set([2]),app=fixture(bad),signal=new AbortController().signal;
 await searchAllChunks(app,'바다',1,signal);bad.clear();bad.add(1);app.state.chunkTextCache.clear();app.state.search.runId++;
 await searchSelectedChunks(app,'바다',2,signal,app.state.search.stats.failedTargets);
 assert.equal(app.state.search.stats.failedChunks,1);assert.equal(app.state.search.stats.failedTargets[0].chunk,1);
}
// Compare incremental stable merge with full-sort reference, including duplicates.
{
 const rows=Array.from({length:153},(_,i)=>({novelId:'book',episodeId:'e'+(i%3),episodeIndex:i%3,chunk:(i*17)%11+1,index:(i*13)%7,query:'q'}));
 const key=x=>JSON.stringify([x.novelId,x.episodeId,x.chunk,x.index,x.query]);
 const full=items=>{const seen=new Set();return items.slice().sort((a,b)=>a.episodeIndex-b.episodeIndex||a.chunk-b.chunk||a.index-b.index).filter(x=>{const k=key(x);if(seen.has(k))return false;seen.add(k);return true;});};
 let result=[];for(let i=0;i<rows.length;i+=7){result=mergeSearchResultRuns(result,rows.slice(i,i+7));assert.deepEqual(result,full(rows.slice(0,i+7)));}
 console.log(JSON.stringify({incrementalSearchMergeParity:true}));
}
// Multi-episode request count never exceeds the one per-run budget.
{
 const episodes=Array.from({length:4},(_,i)=>({id:`ep${i}`,title:`${i}`,totalChunks:4}));
 const current={novel:{id:'book',episodes},episode:episodes[0],episodeIdx:0,totalChunks:4,chunk:1,title:'Book'};
 let active=0,peak=0;
 const app={state:{current,search:{runId:1},prefs:{readerCache:false},loadedChunks:new Map(),chunkTextCache:new Map()},els:{},api:{async content({chunk}){active++;peak=Math.max(peak,active);await sleep(5);active--;return {currentChunk:chunk,totalChunks:4,content:'바다'};}}};
 await searchAllChunks(app,'바다',1,new AbortController().signal);
 assert.equal(app.state.search.results.length,16);assert(peak<=3,`global cap exceeded: ${peak}`);
 console.log(JSON.stringify({searchBoundaryRepair:true,idempotent:true,neighborFailureVisible:true,multiEpisodePeak:peak}));
}
// Deterministic worker fixture. Work only completes when the test releases it.
const dispatched=[];
class FakeWorker extends EventEmitter{
 postMessage(msg){this.msg=msg;dispatched.push(this);}
 complete(){const msg=this.msg;this.msg=null;this.emit('message',{id:msg.id,ok:true,result:{name:msg.payload.name}});}
 ref(){} unref(){} terminate(){this.emit('exit',0);return Promise.resolve(0);}
}
{
 const pool=createContentEntryWorkerPool({Worker:FakeWorker,maxWorkers:2,maxQueuedTasks:2});
 const signal=new AbortController();
 const warm=pool.runTask({name:'warm'},{priority:'warmup'});
 const queued=pool.runTask({name:'promoted'},{priority:'prefetch',signal:signal.signal});
 const another=pool.runTask({name:'other'},{priority:'warmup'});
 assert.equal(dispatched.length,1,'reserve interactive slot');
 assert(pool.promote(signal.signal));assert.equal(dispatched.length,2);assert.equal(dispatched[1].msg.payload.name,'promoted');
 const foreground=pool.runTask({name:'foreground'});
 const overflow=pool.runTask({name:'overflow'},{priority:'warmup'});await assert.rejects(overflow,{code:'CONTENT_WORKER_QUEUE_FULL'});
 dispatched[1].complete();assert.equal(dispatched[2].msg.payload.name,'foreground');dispatched[2].complete();
 dispatched[0].complete();assert.equal(dispatched[3].msg.payload.name,'other');dispatched[3].complete();
 await Promise.all([warm,queued,another,foreground]);assert.equal(pool.getStatus().queueWait.samples,4);await pool.close();
 console.log(JSON.stringify({workerReserve:true,promotion:true,foregroundOrder:true,queueBound:true}));
}
{
 let snapshot,attempts=0;
 const stop=createContentFirstChunkWarmup({libraryService:{subscribeLibrarySnapshot(fn){snapshot=fn;return ()=>{};},getNovelStorageInfo(n){return {absPath:n.singlePath};}},contentService:{async warmFirstChunk(){attempts++;if(attempts<3)throw Error('transient');return true;}},resourceScheduler:{tryAcquire(){return ()=>{};}},startDelayMs:1,retryDelayMs:1});
 snapshot([{singlePath:'book.txt',sourceSizeBytes:2*1024*1024,sourceIdentity:'one',modifiedAt:Date.now()}]);
 await wait(()=>stop.getStatus().warmed===1);assert.equal(stop.getStatus().retried,2);assert.equal(attempts,3);await stop();
 console.log(JSON.stringify({warmupRetry:true,maxAttempts:3}));
}
{
 let snapshot,calls=[],defer=4,busy=false;
 const stop=createContentFirstChunkWarmup({libraryService:{subscribeLibrarySnapshot(fn){snapshot=fn;return ()=>{};},getNovelStorageInfo(n){return {absPath:n.singlePath};}},contentService:{getWarmupHint(p){return p==='older.txt'?{at:Date.now()}:null;},async warmFirstChunk(p,signal,{shouldYield}){calls.push(p);if(p==='older.txt'&&defer-->0){busy=true;assert(shouldYield());busy=false;throw Object.assign(Error('busy'),{code:'CONTENT_WARMUP_DEFERRED'});}return true;}},resourceScheduler:{tryAcquire(){return ()=>{};},foregroundBusy:()=>busy},startDelayMs:1,retryDelayMs:1});
 const now=Date.now();snapshot([{singlePath:'new.txt',sourceSizeBytes:2*1024*1024,sourceIdentity:'new',modifiedAt:now},{singlePath:'older.txt',sourceSizeBytes:2*1024*1024,sourceIdentity:'older',modifiedAt:now-1000}]);
 await wait(()=>stop.getStatus().warmed===2);assert.deepEqual(calls,['older.txt','older.txt','older.txt','older.txt','older.txt','new.txt']);assert.equal(stop.getStatus().deferred,4);assert.equal(stop.getStatus().failed,0);await stop();console.log(JSON.stringify({warmupAccessPriority:true,foregroundDeferralDoesNotConsumeRetry:true}));
}
{
 const dir=await fs.promises.mkdtemp(path.join(os.tmpdir(),'reader-resume-')),cache=path.join(dir,'cache');
 const statfs=fs.promises.statfs,lstat=fs.promises.lstat;let filesRead=0,busy=false;
 await fs.promises.mkdir(cache);for(let i=0;i<80;i++)await fs.promises.writeFile(path.join(cache,`${i}.tmp`),'x');
 const seen=new Map();
 const janitor=createDiskCacheJanitorService({dataDir:dir,cacheDirs:[{label:'test',dir:cache}],enabled:true,usagePct:85,targetUsagePct:80,minFreeMb:0,targetFreeMb:0,minFileAgeMs:0,maxDeletePerRun:2,resourceScheduler:{tryAcquire:()=>()=>{},foregroundBusy:()=>busy}});
 try{
  fs.promises.statfs=async()=>({bsize:4096,blocks:100,bavail:10,bfree:10});
  fs.promises.lstat=async p=>{if(p.endsWith('.tmp')){seen.set(p,(seen.get(p)||0)+1);if(++filesRead===20)busy=true;}return lstat(p);};
  const first=await janitor.pruneOnceAsync();assert.equal(first.lastResult.reason,'foreground-or-stop');assert.equal(filesRead,20);
  busy=false;const second=await janitor.pruneOnceAsync();assert.equal(second.metrics.resumedScans,1);assert.equal(second.lastResult.deletedFiles,2);
  assert.equal(filesRead,82,'each candidate visited once plus two delete revalidations');
 }finally{fs.promises.statfs=statfs;fs.promises.lstat=lstat;await janitor.stop();await fs.promises.rm(dir,{recursive:true,force:true});}
 console.log(JSON.stringify({janitorResume:true,filesScannedOnce:80}));
}
