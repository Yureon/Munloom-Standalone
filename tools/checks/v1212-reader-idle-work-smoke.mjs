#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import {createVirtualRenderMaintenance,READER_IDLE_WORK_PASS} from '../../public/scripts/rebuild/features/reader/virtual-render-maintenance.mjs';
import {createReaderScrollSideEffectScheduler} from '../../public/scripts/rebuild/features/reader/scroll-side-effects.mjs';
import {installPrefetchQueue,scheduleReaderPrefetch,abortReaderPrefetch} from '../../public/scripts/rebuild/features/reader/prefetch-queue.mjs';
function clock(){
 let now=1000,id=0,registered=0,cancelled=0,fired=0;const timers=new Map();
 const win={setTimeout(fn,delay=0){registered++;timers.set(++id,{at:now+delay,fn});return id;},clearTimeout(n){if(timers.delete(n))cancelled++;},requestAnimationFrame(fn){return this.setTimeout(()=>fn(now),0);},cancelAnimationFrame(n){this.clearTimeout(n);},dispatchEvent(){}};
 return {win,timers,get now(){return now;},counts(){return{registered,cancelled,fired,pending:timers.size};},advance(ms){const end=now+ms;let n=0;while(true){const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;assert(++n<10000,'runaway callback');now=next[1].at;timers.delete(next[0]);fired++;next[1].fn();}now=end;}};
}
function setup(t){globalThis.window=t.win;globalThis.document={hidden:false};Date.now=()=>t.now;}
function maintenance(create,app,calls){return create({ensureVirtualState:a=>a.state.readerVirtual,
 resolveNativeScrollTransitionState:()=>({}),resolveNativeForwardSeamTransitLock:()=>({}),recordSeamTransitMeasureDefer:()=>{},collectVirtualMeasureUpdates:()=>new Map(),markVirtualLayoutDirty:()=>{},recalcVirtualLayout:()=>{},resolveNativeForwardSeamRenderHold:()=>({}),getPooledVirtualRow:()=>{},syncVirtualSpacerHeights:()=>{},scheduleMeasure:()=>calls.measure.push(Date.now()),renderVirtual:()=>calls.compact.push(Date.now()),measureIdleGraceMs:180,activeRenderIdleCompactGraceMs:420});}
function idleScenario(create){const t=clock();setup(t);const v={},app={state:{readerVirtual:v}},calls={measure:[],compact:[]};const m=maintenance(create,app,calls);
 for(let i=0;i<310;i++){v.userScrollActiveUntil=t.now+240;m.scheduleIdleMeasure(app);m.scheduleActiveRenderWindowIdleCompaction(app);t.advance(32);}
 assert.equal(calls.measure.length,0);assert.equal(calls.compact.length,0);const during=t.counts();
 t.advance(388);assert.equal(calls.measure.length,1);assert.equal(calls.compact.length,0);t.advance(240);assert.equal(calls.compact.length,1);assert.equal(t.timers.size,0);
 return{during,final:t.counts(),measureAt:calls.measure[0],compactAt:calls.compact[0]};}
function progressScenario(create,mobile){const t=clock();setup(t);let progress=0,rearms=0,writes=0,extend=0,saveTimer=0,last=0,early=0;const app={state:{},els:{reader:{scrollTop:0}}};
 const s=create(app,{minProgressIntervalMs:mobile?96:0,updateProgressFromViewport:()=>{progress++;last=app.els.reader.scrollTop;},saveProgressDebounced:()=>{rearms++;t.win.clearTimeout(saveTimer);saveTimer=t.win.setTimeout(()=>{writes++;if(app.els.reader.scrollTop!==310)early++;},650);},maybeExtendChunks:()=>extend++});
 for(let i=1;i<=310;i++){app.els.reader.scrollTop=i;s.schedule();t.advance(32);}
 assert.equal(writes,0);t.advance(1000);assert.equal(last,310);assert.equal(writes,1);assert.equal(early,0);assert.equal(t.timers.size,0);return{progress,rearms,writes,extend};}
const oldNow=Date.now;try{
 const current=idleScenario(createVirtualRenderMaintenance),mobile=progressScenario(createReaderScrollSideEffectScheduler,true),desktop=progressScenario(createReaderScrollSideEffectScheduler,false);
 assert(current.during.registered<100);assert(current.final.fired<100);assert(mobile.progress<=105);assert.equal(desktop.progress,310);assert.equal(mobile.extend,desktop.extend);
 const t=clock();setup(t);const v={},app={state:{readerVirtual:v}},calls={measure:[],compact:[]};const m=maintenance(createVirtualRenderMaintenance,app,calls);
 m.resumeIdleWork(app);assert.equal(v.idleWorkPass,READER_IDLE_WORK_PASS);m.scheduleIdleMeasure(app);m.scheduleActiveRenderWindowIdleCompaction(app);m.pauseIdleWork(app);assert.equal(t.timers.size,0);
 document.hidden=true;m.scheduleIdleMeasure(app);m.scheduleActiveRenderWindowIdleCompaction(app);t.advance(600000);assert.equal(calls.measure.length+calls.compact.length,0);assert.equal(t.timers.size,0);
 document.hidden=false;m.resumeIdleWork(app);m.resumeIdleWork(app);assert.equal(t.timers.size,2);t.advance(1);assert.equal(calls.measure.length,1);assert.equal(calls.compact.length,1);assert.equal(t.timers.size,0);
 // An earlier deadline after scroll state is cleared must not be delayed.
 v.userScrollActiveUntil=t.now+1000;m.scheduleIdleMeasure(app);v.userScrollActiveUntil=0;m.scheduleIdleMeasure(app);t.advance(180);assert.equal(calls.measure.length,2);
 m.scheduleIdleMeasure(app);m.scheduleActiveRenderWindowIdleCompaction(app);m.pauseIdleWork(app,{discard:true});m.resumeIdleWork(app);assert.equal(t.timers.size,0);
 // Reset removes prior context deadlines; no old callback may apply to new state.
 m.scheduleIdleMeasure(app);app.state.readerVirtual={};t.advance(1000);assert.equal(calls.measure.length,2);
 let extended=0,updated=0;const s=createReaderScrollSideEffectScheduler(app,{minProgressIntervalMs:96,maybeExtendChunks:()=>extended++,updateProgressFromViewport:()=>updated++});
 s.schedule();s.pause();document.hidden=true;for(let i=0;i<50;i++)s.schedule();assert.equal(t.timers.size,0);t.advance(600000);assert.equal(extended+updated,0);document.hidden=false;s.resume();s.resume();t.advance(56);assert.equal(extended,1);assert.equal(updated,0);assert.equal(t.timers.size,0);
 s.schedule();s.flush();assert.equal(updated,1);assert.equal(extended,2);s.cancel();assert.equal(t.timers.size,0);
 app.readerPages={ownsActiveSpreadPosition:()=>true};s.schedule();t.advance(200);assert.equal(updated,1);assert.equal(extended,2);s.cancel();
 app.state.current={novel:{id:'qa'},totalChunks:5,chunk:1};app.state.prefs={readerCache:true};app.state.readerPassiveWorkPaused=true;installPrefetchQueue(app);scheduleReaderPrefetch(app,1);assert.equal(app.readerPrefetch.state.queue.length,0);assert.equal(t.timers.size,0);abortReaderPrefetch(app);
 // Exercise the actual background batch implementation with a load that completes as the page hides.
 const batchSource=fs.readFileSync('public/scripts/rebuild/features/reader/chunk-window.mjs','utf8');
 const batchDoc={hidden:false};
 const extendBatch=vm.runInNewContext(batchSource.slice(batchSource.indexOf('async function extendChunkSide('),batchSource.indexOf('function getReaderChunkExtendEdgePx('))+'\nextendChunkSide',{document:batchDoc,MAX_EXTEND_BATCH:3,READER_CHUNK_WINDOW_BUFFER_PASS:'background'});
 for(const mode of ['hidden','pagehide','foreground']){
   batchDoc.hidden=false;const batchApp={state:{current:{novel:{id:'book'}},readerSessionId:1,loadedChunks:new Map(),loadingChunks:new Set()}};let count=0;
   await extendBatch(batchApp,async chunk=>{count++;batchApp.state.loadedChunks.set(chunk,{});if(mode==='hidden')batchDoc.hidden=true;if(mode==='pagehide')batchApp.state.readerPassiveWorkPaused=true;},'append',1,3,3);
   assert.equal(count,mode==='foreground'?3:1);
 }
 const source=fs.readFileSync('public/scripts/rebuild/features/reader.mjs','utf8');assert(source.includes('scrollSideEffects.pause();')&&source.includes('pauseVirtualIdleWork(app);')&&source.includes('resumeVirtualIdleWork(app);')&&source.includes('minProgressIntervalMs: app.isMobileProfile ? 96 : 0'));
 const result={pass:'v1212-reader-idle-work',current,mobile,desktop,hiddenIdleCallbacks:0,hiddenLateWork:0,resumeOnce:true,discardAndScopeReset:true,earlierDeadline:true,explicitFlush:true,spreadOwnershipPreserved:true,pagehidePrefetchBlocked:true,hiddenBatchStopped:true,foregroundBatchPreserved:true};
 if(process.env.TXT_READER_QA_IDLE_BASELINE_ROOT){const root=process.env.TXT_READER_QA_IDLE_BASELINE_ROOT;const load=f=>import(pathToFileURL(path.join(root,'public/scripts/rebuild/features/reader',f)).href);const oldM=await load('virtual-render-maintenance.mjs'),oldS=await load('scroll-side-effects.mjs');result.baseline=idleScenario(oldM.createVirtualRenderMaintenance);result.baselineProgress=progressScenario(oldS.createReaderScrollSideEffectScheduler,true);assert.equal(result.baseline.measureAt,current.measureAt);assert.equal(result.baseline.compactAt,current.compactAt);assert.equal(result.baselineProgress.extend,mobile.extend);assert(current.final.registered<result.baseline.final.registered);assert(mobile.progress<result.baselineProgress.progress);}
 console.log(JSON.stringify(result));
}finally{Date.now=oldNow;}
