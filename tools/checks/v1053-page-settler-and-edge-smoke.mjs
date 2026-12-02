import assert from 'node:assert/strict';
import {createReaderPageLayoutSettler} from '../../public/scripts/rebuild/features/reader/page-layout-settler.mjs';
import {fixture} from '../test-fixtures/reader-page-dom.mjs';
import {createReaderPageController} from '../../public/scripts/rebuild/features/reader/paged-mode.mjs';
import {isDeferredPageMarkerOnlyMutation} from '../../public/scripts/rebuild/features/reader/paged-mutation-filter.mjs';

async function checkSettler(signatures,{maxFrames=8,cancel=false}={}) {
  const frames=[];const win={requestAnimationFrame:fn=>{frames.push(fn);return frames.length},cancelAnimationFrame:id=>{if(id>0)frames[id-1]=()=>{}}};
  const settle=createReaderPageLayoutSettler(win);let step=0;
  const promise=settle.wait({valid:()=>true,prepare:()=>{},signature:()=>signatures[Math.min(step++,signatures.length-1)],maxFrames});
  if(cancel)settle.cancel();
  else for(let i=0;i<maxFrames+1;i++){await Promise.resolve();frames.shift()?.();}
  return promise;
}
assert.equal(await checkSettler(['a','b','c','d'],{maxFrames:4}),false,'unstable frames must never commit');
assert.equal(await checkSettler(['same'],{maxFrames:8}),true,'two unchanged frames may commit');
assert.equal(await checkSettler(['a'],{cancel:true}),false,'cancel releases pending transaction');

const ref={getAttribute:()=> 'reader-illustration reader-page-illustration-deferred book-style'};
const deferredRecord={type:'attributes',attributeName:'class',oldValue:'reader-illustration book-style',target:ref};
assert.equal(isDeferredPageMarkerOnlyMutation(deferredRecord),true);
assert.equal(isDeferredPageMarkerOnlyMutation({...deferredRecord,oldValue:'reader-illustration another-style'}),false,'real class changes must refresh');
assert.equal(isDeferredPageMarkerOnlyMutation({...deferredRecord,oldValue:null}),false,'unknown previous state must refresh');

const f=fixture(390,844,{length:30000,pageCount:2});
const row=f.app.els.content.querySelectorAll('.reader-vrow')[0];
row.dataset.fileCharExact='0';
const move=async()=>{const task=f.controller.turn(1,'test');for(let i=0;i<22;i++){await Promise.resolve();f.frame();}return task;};
assert.equal(await move(),false);
const first=f.metrics.extensions;
for(let i=0;i<8;i++){f.setTime(5000+i*10000);assert.equal(await move(),false);}
assert.equal(f.metrics.extensions,first,'unchanged failed edge should remain blocked regardless of elapsed time');
row.dataset.fileCharExact='1';
assert.equal(await move(),true,'new source identity must unlock a failed edge');
assert.equal(f.metrics.extensions,first+1);
f.controller.dispose();
// A continually shifting mounted destination must reject the transaction,
// restore the old pixel/source edge and retain the ability to retry when the
// source actually changes. This exercises the real controller, not just the
// standalone layout-settler helper.
let jitter=true, nudge=0;
const unstable=fixture(390,844,{length:50000,pageCount:2,createController:(app,options)=>
  createControllerWithJitter(app,options)});
function createControllerWithJitter(app, options) {
  // Dynamic import at module scope below retains the existing controller API.
  return createReaderPageController(app,{...options,prepareFrame:()=>{
    if(jitter){nudge++;app.els.reader.scrollTop+= nudge%2?12:-12;}
  }});
}
const starting=unstable.reader.scrollTop;
const rejected=unstable.controller.turn(1,'flapping-layout');
for(let i=0;i<60;i++){await Promise.resolve();unstable.frame();}
assert.equal(await rejected,false,'unstable layout must reject the transaction');
assert.equal(Math.round(unstable.reader.scrollTop),Math.round(starting),'transaction must roll back before source commit');
assert.equal(unstable.controller.getContentCursorDiagnostics().lastTurnFailure?.reason,'layout-not-settled');
jitter=false;
unstable.controller.refresh({layout:true});unstable.frame();
const retry=unstable.controller.turn(1,'layout-stabilized');
for(let i=0;i<60;i++){await Promise.resolve();unstable.frame();}
assert.equal(await retry,true,'layout change must release failed-edge gate');
unstable.controller.dispose();
console.log(JSON.stringify({pass:'v1053-page-settler-and-edge',tests:10,extensions:f.metrics.extensions}));
