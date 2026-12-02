import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

// Execute the real queue with controlled cache completion, not an IDB emulator.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const original=process.env.QA_BASELINE_FILE || path.join(root,'public/scripts/rebuild/features/reader/prefetch-queue.mjs');
const store=pathToFileURL(path.join(root,'public/scripts/rebuild/features/reader/cache-store.mjs')).href;
const cacheFixture='data:text/javascript;base64,'+Buffer.from(
 "export {getReaderCacheContextSignature} from "+JSON.stringify(store)+";"+
 "export const captureReaderCacheWrite=async()=>({});"+
 "export const hasChunkPayloadInCache=(...args)=>globalThis.__prefetchFixture.read(...args);"+
 "export const writeChunkPayloadToCache=(...args)=>globalThis.__prefetchFixture.write(...args);"
).toString('base64');
let source=fs.readFileSync(original,'utf8').replace(/from '([^']+)'/g,(_all,spec)=>'from '+JSON.stringify(spec==='./cache-store.mjs'?cacheFixture:pathToFileURL(path.resolve(root,'public/scripts/rebuild/features/reader',spec)).href));
const {installPrefetchQueue,scheduleReaderPrefetch,abortReaderPrefetch}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
let clock=1000,sequence=0;const idle=new Map(),realNow=Date.now;
Date.now=()=>clock;
globalThis.window={setTimeout,clearTimeout,dispatchEvent(){}};
globalThis.document={hidden:false};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true,connection:{effectiveType:'4g'}}});
globalThis.requestIdleCallback=fn=>{idle.set(++sequence,fn);return sequence;};
globalThis.cancelIdleCallback=id=>idle.delete(id);
const micro=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
const tick=async()=>{const tasks=[...idle.values()];idle.clear();for(const fn of tasks)fn({timeRemaining:()=>50});await micro();};
const drain=async(app)=>{for(let i=0;i<40&&(idle.size||app.readerPrefetch.state.running);i++)await tick();assert(!app.readerPrefetch.state.running,'pump must settle');};
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return{promise,resolve,reject};};
function fixture({read=()=>false,network=()=>Promise.resolve({currentChunk:2,content:'hello world'}),write=()=>false}={}){
 const counts={reads:0,network:0,writes:0},app={state:{current:{novel:{id:'probe',mtime:1},chunk:1,totalChunks:2},prefs:{readerCache:true,preprocess:{}},readerSessionId:1,userId:'reader-a',accessVersion:'1',loadedChunks:new Map([[1,{}]]),errors:[]},api:{content(...args){counts.network++;if(process.env.QA_BASELINE!=='1')assert.equal(args[1]?.prefetch,true);return network(...args);}}};
 globalThis.__prefetchFixture={read(...args){counts.reads++;return read(...args);},write(...args){counts.writes++;return write(...args);}};
 installPrefetchQueue(app);return{app,counts,warm:()=>scheduleReaderPrefetch(app,1,{radius:1})};
}
const changes={
 cacheOff:app=>app.state.prefs.readerCache=false,
 loaded:app=>app.state.loadedChunks.set(2,{}),
 session:app=>app.state.readerSessionId++,
 book:app=>app.state.current={novel:{id:'other'},chunk:1,totalChunks:2},
 user:app=>app.state.userId='reader-b',
 access:app=>app.state.accessVersion='2',
 preprocess:app=>app.state.prefs.preprocess.removeNoise=true,
 identity:app=>app.state.current.novel.mtime++,
 hidden:()=>document.hidden=true,
 offline:()=>navigator.onLine=false
};
const reports=[];
try{
 const abort=fixture();abort.warm();abortReaderPrefetch(abort.app);abort.warm();await drain(abort.app);reports.push({kind:'abort-rewarm',...abort.counts});
 const waiting=deferred(),duplicate=fixture({network:()=>waiting.promise});duplicate.warm();await tick();assert.equal(duplicate.counts.network,1);clock+=230;duplicate.warm();const queued=duplicate.app.readerPrefetch.state.queue.length;waiting.resolve({currentChunk:2,content:'hello'});await drain(duplicate.app);reports.push({kind:'active-duplicate',queued,...duplicate.counts});
 const off=fixture();off.warm();off.app.state.prefs.readerCache=false;await drain(off.app);reports.push({kind:'disabled-before-pump',...off.counts});
 const replacement=fixture();replacement.warm();replacement.app.state.current={...replacement.app.state.current};replacement.warm();await drain(replacement.app);reports.push({kind:'same-book-replacement',...replacement.counts});
 let requestedPreprocess=null;const changed=fixture({network:request=>{requestedPreprocess=!!request.preprocess.removeNoise;return Promise.resolve({currentChunk:2,content:'new options'});}});changed.warm();changed.app.state.prefs.preprocess.removeNoise=true;changed.warm();await drain(changed.app);reports.push({kind:'queued-preprocess-change',requestedPreprocess,...changed.counts});
 for(const [kind,change] of Object.entries(changes)){
  const cache=deferred(),f=fixture({read:()=>cache.promise});f.warm();await tick();assert.equal(f.counts.reads,1);change(f.app);cache.resolve(false);await drain(f.app);reports.push({kind:'cache-read-'+kind,...f.counts});document.hidden=false;navigator.onLine=true;
 }
 for(const [kind,change] of Object.entries(changes).filter(([k])=>k!=='loaded')){
  const network=deferred(),f=fixture({network:()=>network.promise});f.warm();await tick();assert.equal(f.counts.network,1);change(f.app);network.resolve({currentChunk:2,content:'hello'});await drain(f.app);reports.push({kind:'network-'+kind,...f.counts});document.hidden=false;navigator.onLine=true;
 }
 const late=deferred(),old=fixture({network:()=>late.promise});old.warm();await tick();abortReaderPrefetch(old.app);late.reject(Error('cancelled late failure'));await drain(old.app);reports.push({kind:'late-error',errors:old.app.state.errors.length,failed:old.app.readerPrefetch.state.stats.failed});
 const good=fixture();good.warm();await drain(good.app);reports.push({kind:'healthy',...good.counts});
 const hit=fixture({read:()=>true});hit.warm();await drain(hit.app);reports.push({kind:'cache-hit',...hit.counts});
 const fail=fixture({network:()=>Promise.reject(Error('current failure'))});fail.warm();await drain(fail.app);reports.push({kind:'current-error',errors:fail.app.state.errors.length,failed:fail.app.readerPrefetch.state.stats.failed});
 if(process.env.QA_BASELINE!=='1'){
  const busy=fixture({network:()=>Promise.reject(Object.assign(Error('reader_prefetch_deferred'),{code:'reader_prefetch_deferred',status:503}))});
  busy.app.state.current.totalChunks=4;busy.warm();await drain(busy.app);
  assert.equal(busy.counts.network,1);assert.equal(busy.counts.writes,0);assert.equal(busy.app.state.errors.length,0);assert.equal(busy.app.readerPrefetch.state.stats.failed,0);assert.equal(busy.app.readerPrefetch.state.stats.deferredByServer,1);assert.equal(busy.app.readerPrefetch.state.queue.length,0);assert.equal(idle.size,0);
  reports.push({kind:'server-backpressure',network:busy.counts.network,deferred:1,errors:0});
 }
 const report={pass:process.env.QA_BASELINE==='1'?'v1021-prefetch-context-baseline':'v1021-prefetch-context-pass',cacheDependencyControlled:true,clockAndIdleControlled:true,cases:reports.length,reports};
 if(process.env.QA_BASELINE!=='1'){
  assert.deepEqual(reports[0],{kind:'abort-rewarm',reads:1,network:1,writes:1});
  assert.deepEqual(reports[1],{kind:'active-duplicate',queued:0,reads:1,network:1,writes:1});
  assert.equal(reports.find(x=>x.kind==='disabled-before-pump').reads,0);
  assert.equal(reports.find(x=>x.kind==='same-book-replacement').network,1);
  assert.equal(reports.find(x=>x.kind==='queued-preprocess-change').requestedPreprocess,true);
  assert(reports.filter(x=>x.kind.startsWith('cache-read-')).every(x=>x.network===0));
  assert(reports.filter(x=>x.kind.startsWith('network-')).every(x=>x.writes===0));
  assert.deepEqual(reports.find(x=>x.kind==='late-error'),{kind:'late-error',errors:0,failed:0});
  assert.deepEqual(reports.find(x=>x.kind==='healthy'),{kind:'healthy',reads:1,network:1,writes:1});
  assert.deepEqual(reports.find(x=>x.kind==='cache-hit'),{kind:'cache-hit',reads:1,network:0,writes:0});
  assert.deepEqual(reports.find(x=>x.kind==='current-error'),{kind:'current-error',errors:1,failed:1});
 }
 console.log(JSON.stringify(report,null,2));if(process.env.QA_RESULT_PATH)fs.writeFileSync(process.env.QA_RESULT_PATH,JSON.stringify(report,null,2));
}finally{Date.now=realNow;idle.clear();delete globalThis.__prefetchFixture;}

