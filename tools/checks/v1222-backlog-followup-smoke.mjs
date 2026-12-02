import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createResourceScheduler} from '../../server/services/resource-scheduler.js';
import {searchAllChunks} from '../../public/scripts/rebuild/features/search/matcher.mjs';
import {getAdaptivePrefetchRadius} from '../../public/scripts/rebuild/features/reader/prefetch-queue.mjs';

let now=0;
const scheduler=createResourceScheduler({now:()=>now,sample:()=>({availableBytes:512*1024**2,heapUsed:1,heapLimit:10}),eventLoop:()=>({active:0,idle:0})});
function request(path,query,elapsed,finish=true){
  const response=Object.assign(new EventEmitter(),{statusCode:200,writableFinished:finish});
  scheduler.middleware({path,query,method:'GET'},response,()=>{});
  now+=elapsed;
  response.emit(finish?'finish':'close');
}
request('/api/novels/book/content',{chunk:1},9);
const release=scheduler.tryAcquire('thumbnail');
assert(release);
request('/api/novels/book/content',{chunk:1},38);
release();
request('/api/novels/book/content',{chunk:2},15);
request('/api/novels/book/content',{chunk:2,searchScan:'true'},110);
request('/api/novels/shelf',{},22);
request('/api/novels/shelf',{},900,false);
const {requestLatency}=scheduler.getStatus();
assert.equal(requestLatency.shelf.samples,1);
assert.equal(requestLatency.initialContent.backgroundP95.upperMs,40);
assert.equal(requestLatency.initialContent.idleP95.upperMs,10);
assert.equal(requestLatency.pageContent.p95.upperMs,20);
assert.equal(requestLatency.searchContent.p95.upperMs,160);

// Admission and latency use the same exact endpoints as the content router.
const gated=createResourceScheduler({maxBackground:1,now:()=>now,sample:()=>({availableBytes:512*1024**2,heapUsed:1,heapLimit:10}),eventLoop:()=>({active:0,idle:0})});
function begin(path,headers={},query={}){
 let calls=0;const res=Object.assign(new EventEmitter(),{statusCode:200,writableFinished:false,setHeader(){},status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;}});
 gated.middleware({path,headers,query,method:'GET'},res,()=>calls++);
 return {res,calls,finish(){res.writableFinished=true;res.emit('finish');res.emit('close');}};
}
const ep='/api/novels/book/episodes/ep',prefetch={'x-reader-prefetch':'1'};
const fg=begin(ep,{}, {chunk:2});assert.equal(fg.calls,1);assert.equal(gated.getStatus().foreground,1);
const deferred=begin(ep,prefetch);assert.equal(deferred.calls,0);assert.equal(deferred.res.statusCode,503);assert.equal(deferred.res.body.error,'reader_prefetch_deferred');fg.finish();
const bg=begin(ep,prefetch);assert.equal(bg.calls,1);assert.equal(gated.getStatus().foreground,0);assert.equal(gated.getStatus().background,1);
assert.equal(begin('/api/novels/book/content',prefetch).calls,0);assert.equal(gated.tryAcquire('thumbnail'),null);
const direct=begin('/api/novels/book/content');assert.equal(direct.calls,1);direct.finish();bg.finish();assert.equal(gated.getStatus().background,0);
const searchRequest=begin(ep,{...prefetch,'x-search-scan':'1'});assert.equal(searchRequest.calls,1);assert.equal(gated.getStatus().foreground,1);searchRequest.finish();
const unrelated=begin('/api/novels/book/episodes/ep/illustrations',prefetch);assert.equal(unrelated.calls,1);assert.equal(gated.getStatus().foreground,1);unrelated.finish();
const dropped=begin(ep,prefetch);dropped.res.emit('close');assert.equal(gated.getStatus().background,0);assert.equal(gated.getStatus().requestLatency.prefetchContent.samples,1);assert.equal(gated.getStatus().requestLatency.pageContent.samples,1);assert.equal(gated.getStatus().requestLatency.searchContent.samples,1);
console.log(JSON.stringify({speculativeAdmission:true,episodeLatency:true,foregroundNeverDeferred:true,searchPrecedence:true,unrelatedEndpointUnchanged:true,disconnectRelease:true}));

const current={novel:{id:'book'},title:'Book',totalChunks:4,chunk:1};
let unblocked;
const blocked=new Promise(resolve=>{unblocked=resolve;});
const app={state:{current,prefs:{readerCache:false},search:{runId:1},loadedChunks:new Map(),chunkTextCache:new Map()},els:{},api:{async content({chunk}){
  if(chunk!==1)await blocked;
  return {content:'needle '+chunk,totalChunks:4,currentChunk:chunk};
}}};
const run=new AbortController();
const search=searchAllChunks(app,'needle',1,run.signal);
const started=performance.now();
while(!app.state.search.results?.length&&performance.now()-started<2000) await new Promise(resolve=>setTimeout(resolve,5));
assert.equal(app.state.search.results?.[0]?.chunk,1,'first result must arrive while later reads are blocked');
run.abort();
app.state.search.runId=2;
app.state.search.results=[];
app.state.chunkTextCache.clear();
unblocked();
await assert.rejects(search,{name:'AbortError'});
assert.deepEqual(app.state.search.results,[]);
assert.equal(app.state.chunkTextCache.size,0);

Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true,connection:{effectiveType:'slow-2g',saveData:false}}});
assert.equal(getAdaptivePrefetchRadius(app,{radius:2}),0);
globalThis.navigator.connection.effectiveType='4g';
assert.equal(getAdaptivePrefetchRadius(app,{radius:2}),2);

console.log(JSON.stringify({pass:'v1222-backlog-followup',firstResultBeforeSlowChunk:true,abortedSearchIsolated:true,
  prefetchOnSlow2g:0,requestLatency}));
