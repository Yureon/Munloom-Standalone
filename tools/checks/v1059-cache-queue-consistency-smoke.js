#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const previousLoad = Module._load;
// In minimal smoke-test environments the full server dependency tree is not
// installed. The UTF-8-only fixture does not need non-UTF8 decoding.
let hasIconv = true;
try { require.resolve('iconv-lite'); } catch { hasIconv = false; }
if (!hasIconv) Module._load = function (id, ...args) {
  if (id === 'iconv-lite') return { decode:b => b.toString('utf8'), encodingExists:()=>true };
  return previousLoad.call(this,id,...args);
};
const { createContentService } = require('../../server/services/content-service.js');
if (!hasIconv) Module._load = previousLoad;
const { createMetadataQueueService } = require('../../server/services/metadata-queue-service.js');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'v1059-cache-queue-'));
const source = path.join(temporary,'story.txt');
const report = {};
function makeContent(worker, cfg={}) {
  return createContentService({chunkIndexDir:path.join(temporary,'idx-'+Math.random().toString(36).slice(2)),
    chunkPayloadDir:path.join(temporary,'payload-'+Math.random().toString(36).slice(2)),
    normalizedContentDir:path.join(temporary,'norm-'+Math.random().toString(36).slice(2)),
    diskCacheMinBytes:99999999, fileCacheStaleMs:cfg.staleMs || 60000,
    contentWorkerPool:{runTask:worker,getStatus:()=>({}),close:async()=>{}}});
}
async function contentRaceOldCompletesLast() {
  fs.writeFileSync(source,'OLD-STORY');
  let releaseOld, notifyStart;
  const started = new Promise(resolve=>notifyStart=resolve);
  const oldBarrier = new Promise(resolve=>releaseOld=resolve);
  let calls=0;
  const svc = makeContent(async payload=>{
    calls++;
    const captured = fs.readFileSync(payload.filePath,'utf8');
    if (calls===1) { notifyStart(); await oldBarrier; }
    return {text:captured,chunkBounds:[[0,captured.length]],fileReadCalls:1};
  });
  try {
    const first = svc.getCachedFileEntryAsync(source,{});
    await started;
    fs.writeFileSync(source,'NEW-STORY-WITH-MORE-CHARS');
    const second = await svc.getCachedFileEntryAsync(source,{});
    assert.equal(second.text,'NEW-STORY-WITH-MORE-CHARS','new generation must not join the older task');
    releaseOld();
    assert.equal((await first).text,'OLD-STORY','earlier request retains its original snapshot');
    const cached = await svc.getCachedFileEntryAsync(source,{});
    assert.equal(cached.text,'NEW-STORY-WITH-MORE-CHARS','older completion may not overwrite current generation');
    assert.equal(calls,2,'new generation must use independent worker; current generation should cache');
    assert.equal(svc.getCacheStatus().fileCacheInflightEntries,0);
    report.sourceRace={calls,staleResponsePrevented:true,olderCommitBlocked:true};
  } finally { releaseOld(); await svc.closeWorkerPool(); }
}
async function staleGenerationWithoutSecondRequester() {
  fs.writeFileSync(source,'ORIGINAL');
  let releaseOld, notifyStart;
  const started = new Promise(resolve=>notifyStart=resolve);
  const barrier = new Promise(resolve=>releaseOld=resolve);
  let calls=0;
  const svc=makeContent(async p=>{
    const captured=fs.readFileSync(p.filePath,'utf8');
    if (++calls===1) {notifyStart();await barrier;}
    return {text:captured,chunkBounds:[[0,captured.length]]};
  });
  try {
    const old=svc.getCachedFileEntryAsync(source,{});
    await started;fs.writeFileSync(source,'CURRENT-LONGER');releaseOld();
    assert.equal((await old).text,'ORIGINAL');
    assert.equal(svc.getCacheStatus().fileCacheEntries,0,'changed source must not be committed even without a newer requester');
    assert.equal((await svc.getCachedFileEntryAsync(source,{})).text,'CURRENT-LONGER');
    assert.equal(calls,2);
    report.sourceChangeDuringWorker={noStaleCacheCommit:true};
  } finally { releaseOld();await svc.closeWorkerPool(); }
}
async function coalescingAndAbort() {
  fs.writeFileSync(source,'ONE-SIGNATURE');
  let finish, notifyStart;
  const started=new Promise(r=>notifyStart=r);
  const barrier=new Promise(r=>finish=r);
  let calls=0;
  const svc=makeContent(async p=>{calls++;notifyStart();await barrier;
    const text=fs.readFileSync(p.filePath,'utf8');return {text,chunkBounds:[[0,text.length]]};});
  try {
    const controller=new AbortController();
    const aborting=svc.getCachedFileEntryAsync(source,{}, {signal:controller.signal}).catch(e=>e);
    await started;
    const survivor=svc.getCachedFileEntryAsync(source,{});
    // The second requester first awaits its async stat; ensure it has joined
    // before aborting the first waiter.
    await sleep(35);
    controller.abort();
    assert.equal((await aborting).name,'AbortError');
    finish();
    assert.equal((await survivor).text,'ONE-SIGNATURE');
    assert.equal(calls,1,'same signature must still join the worker');
    report.coalescing={calls,singleWaiterAbortSafe:true};
  } finally {finish();await svc.closeWorkerPool();}
}
async function staleSweep() {
  const realNow=Date.now;let now=realNow();Date.now=()=>now;
  let calls=0;
  const svc=makeContent(async p=>{calls++;const text=fs.readFileSync(p.filePath,'utf8');return {text,chunkBounds:[[0,text.length]]};},{staleMs:10});
  try {
    for(let i=0;i<4;i++){
      const p=path.join(temporary,`expired-${i}.txt`);fs.writeFileSync(p,'text'+i);
      await svc.getCachedFileEntryAsync(p,{});
    }
    const before=svc.getCacheStatus().fileCacheEntries;
    now+=80;svc.pruneFileCache(false);
    const after=svc.getCacheStatus().fileCacheEntries;
    assert.equal(before,4);assert.equal(after,0,'one sweep should remove every expired entry');
    report.expiration={before,after};
  } finally {Date.now=realNow;await svc.closeWorkerPool();}
}
async function queueWake() {
  const storePath=path.join(temporary,'queue.json');
  const started=Date.now(); const observed=[];
  const q=createMetadataQueueService({storePath,pollMs:1500,
    handler:async job=>{observed.push({id:job.novel?.id,ms:Date.now()-started});return {ok:true};},
    logger:{error(){},warn(){}}});
  try {
    q.enqueue({type:'collect',novel:{id:'future'},nextAttemptAt:Date.now()+30000});
    q.start();
    await sleep(90);
    q.enqueue({type:'collect',novel:{id:'ready-now'}});
    await sleep(340);
    assert(observed.some(j=>j.id==='ready-now'),'immediate work must preempt the existing retry/poll timer');
    assert(observed.every(j=>j.id!=='future'),'future job must not run early');
    report.queue={observed,wokeBeforeOldTimer:true};
  } finally {await q.stop();}
}
(async()=>{
  try {
    await contentRaceOldCompletesLast();
    await staleGenerationWithoutSecondRequester();
    await coalescingAndAbort();
    await staleSweep();
    await queueWake();
    console.log(JSON.stringify({pass:'v1059-cache-queue-consistency',...report},null,2));
  } finally {fs.rmSync(temporary,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
