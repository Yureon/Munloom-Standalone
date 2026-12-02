import assert from 'node:assert/strict';
import fs from 'node:fs';
const classes = new Set();
let dialog = false;
globalThis.document = { hidden:false,body:{ classList:{ contains:key => classes.has(key) } },querySelector:() => dialog ? {} : null };
const { createReaderAppearanceGestureController } = await import('../../public/scripts/rebuild/features/reader/appearance-gestures.mjs');
function fixture({ width=390,height=800 }={}) {
  let count=0, id=0, begins=0;
  const timers=new Map(), writes=[], applies=[], messages=[], taps=[];
  const target={ closest:() => null };
  const reader={ clientWidth:width,clientHeight:height,hidden:false,style:{},contains:t => t === target,getBoundingClientRect:() => ({left:0,right:width,top:0,bottom:height,width,height}) };
  const app={ state:{ current:{novel:{id:'a'}},readerSessionId:1,prefs:{readerFontSize:18,lineHeight:2.1,brightness:100,readerAppearanceGestures:true,readerBrightnessGesture:true} },els:{reader} };
  const anchor={rowId:'body-12',offsetPx:80};
  const controller=createReaderAppearanceGestureController(app,{
    apply:(patch,saved) => applies.push({patch:{...patch},saved}), persist:() => writes.push({...app.state.prefs}),
    begin:() => { begins++;return anchor; },feedback:value => messages.push(value),tap:(x,y) => taps.push({x,y}),
    setTimer:(fn) => {timers.set(++id,fn);return id;},clearTimer:id => timers.delete(id)
  });
  const t=(identifier,x,y,at=target) => ({identifier,clientX:x,clientY:y,target:at});
  const event=(touches, options={}) => ({ touches,target,cancelable:true,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;count++;},stopImmediatePropagation(){this.stopped=true;},...options });
  const send=(method,touches,options={}) => { const e=event(touches,options);return {handled:controller[method](e),event:e}; };
  const tick=() => {const all=[...timers.values()];timers.clear();all.forEach(fn=>fn());};
  return {app,reader,controller,anchor,t,send,tick,writes,applies,messages,taps,timers,begins:()=>begins,prevented:()=>count};
}
for (const [width,height] of [[360,640],[390,844],[768,1024],[1024,768]]) {
  const f=fixture({width,height});
  assert(!f.send('start',[f.t(1,100,100)]).handled,'normal one-finger scroll stays native');
  assert.equal(f.begins(),0);
  assert(f.send('start',[f.t(1,100,200),f.t(2,200,200)]).event.defaultPrevented);
  f.send('move',[f.t(1,75,200),f.t(2,225,200)]);f.tick();
  assert.equal(f.app.state.prefs.readerFontSize,27);assert.equal(f.app.state.prefs.lineHeight,2.1);
  assert.equal(f.applies[0].saved,f.anchor,'reuse the pre-reflow viewport anchor');
  f.send('end',[]);assert.equal(f.writes.length,1);assert(!f.controller.active());
  const b=fixture({width,height});const x=width-32;
  b.send('start',[b.t(1,x,350)]);b.send('move',[b.t(1,x,150)]);b.tick();
  assert(b.app.state.prefs.brightness>100);assert.equal(b.app.state.prefs.readerFontSize,18);
  b.send('end',[]);assert.equal(b.writes.length,1);
}
const shrink=fixture();shrink.send('start',[shrink.t(1,100,200),shrink.t(2,300,200)]);shrink.send('move',[shrink.t(1,150,200),shrink.t(2,250,200)]);shrink.send('end',[]);assert.equal(shrink.app.state.prefs.readerFontSize,10);
const max=fixture();max.send('start',[max.t(1,100,200),max.t(2,200,200)]);max.send('move',[max.t(1,-300,200),max.t(2,700,200)]);max.send('end',[]);assert.equal(max.app.state.prefs.readerFontSize,40);
for (const [dy,expected] of [[-60,2.6],[60,1.6],[-600,3.5],[600,1.2]]) {
  const f=fixture();f.send('start',[f.t(1,100,300),f.t(2,200,300)]);f.send('move',[f.t(1,100,300+dy),f.t(2,200,300+dy)]);f.send('end',[]);
  assert.equal(f.app.state.prefs.lineHeight,expected);assert.equal(f.app.state.prefs.readerFontSize,18);
}
for (const [dy,expected] of [[-600,130],[600,50]]) {
  const f=fixture();f.send('start',[f.t(1,358,300)]);f.send('move',[f.t(1,358,300+dy)]);f.send('end',[]);assert.equal(f.app.state.prefs.brightness,expected);
}
// Lock the gesture's mode to avoid jumping from font size to line spacing.
const locked=fixture();locked.send('start',[locked.t(1,100,300),locked.t(2,200,300)]);locked.send('move',[locked.t(1,80,300),locked.t(2,220,300)]);locked.tick();locked.send('move',[locked.t(1,80,100),locked.t(2,220,100)]);locked.send('end',[]);assert.equal(locked.app.state.prefs.lineHeight,2.1);
// Pending touch moves coalesce; no preference write/network flush per move.
const coalesced=fixture();coalesced.send('start',[coalesced.t(1,100,300),coalesced.t(2,200,300)]);
for(let x=220;x<300;x++) coalesced.send('move',[coalesced.t(1,100,300),coalesced.t(2,x,300)]);
assert.equal(coalesced.timers.size,1);assert.equal(coalesced.applies.length,0);assert.equal(coalesced.writes.length,0);coalesced.send('end',[]);assert.equal(coalesced.applies.length,1);assert.equal(coalesced.writes.length,1);
const trailing=fixture();trailing.send('start',[trailing.t(1,100,300),trailing.t(2,200,300)]);trailing.send('move',[trailing.t(1,80,300),trailing.t(2,220,300)]);trailing.send('end',[trailing.t(1,80,300)]);assert(trailing.controller.active());const before=trailing.app.state.prefs.readerFontSize;trailing.send('move',[trailing.t(1,80,500)]);trailing.tick();assert.equal(trailing.app.state.prefs.readerFontSize,before);trailing.send('end',[]);assert.equal(trailing.writes.length,1);assert.equal(trailing.taps.length,0);
const outsideContact=fixture();outsideContact.send('start',[outsideContact.t(1,100,300),outsideContact.t(2,200,300)]);outsideContact.send('move',[outsideContact.t(1,80,300),outsideContact.t(2,220,300)]);outsideContact.send('end',[outsideContact.t(3,500,300)]);assert(!outsideContact.controller.active(),'an unrelated finger outside the reader cannot leave gesture ownership stuck');
const cancelled=fixture();cancelled.send('start',[cancelled.t(1,358,300)]);cancelled.send('move',[cancelled.t(1,358,100)]);cancelled.tick();cancelled.send('touchCancel',[]);assert.equal(cancelled.app.state.prefs.brightness,100);assert.equal(cancelled.writes.length,0);assert.deepEqual(Object.keys(cancelled.applies.at(-1).patch),['brightness']);
const tap=fixture();tap.send('start',[tap.t(1,358,300)]);tap.send('end',[]);assert.equal(tap.taps.length,1);assert.equal(tap.writes.length,0);
const horizontal=fixture();horizontal.send('start',[horizontal.t(1,358,300)]);horizontal.send('move',[horizontal.t(1,250,302)]);horizontal.send('end',[]);assert.equal(horizontal.taps.length,0,'horizontal edge motion must not become a page tap');assert.equal(horizontal.writes.length,0);
const jitter=fixture();jitter.send('start',[jitter.t(1,100,300),jitter.t(2,200,300)]);jitter.send('move',[jitter.t(1,103,303),jitter.t(2,198,302)]);jitter.send('end',[]);assert.equal(jitter.writes.length,0);
for (const reason of ['selection','disabled','hidden','height','dialog','modal','settings','sidebar','interactive','outside','image','prevented','nativeOwned']) {
  const f=fixture();let options={},touches=[f.t(1,100,300),f.t(2,200,300)];
  if(reason==='selection')f.app.state.prefs.textSelectionMode=true;
  if(reason==='disabled')f.app.state.prefs.readerAppearanceGestures=false;
  if(reason==='hidden')f.reader.hidden=true;
  if(reason==='height')f.reader.clientHeight=0;
  if(reason==='dialog')dialog=true;
  if(reason==='modal')classes.add('modal-layer-open');
  if(reason==='settings')classes.add('settings-page-active');
  if(reason==='sidebar'){classes.add('mobile-library-overlay');classes.add('library-open');}
  if(reason==='interactive')options.target={closest:()=>({})};
  if(reason==='outside')touches[1]=f.t(2,500,300);
  if(reason==='image')touches[1]=f.t(2,200,300,{closest:()=>({})});
  if(reason==='prevented')options.defaultPrevented=true;
  if(reason==='nativeOwned')options.cancelable=false;
  assert(!f.send('start',touches,options).handled,reason);classes.clear();dialog=false;
}
for (const x of [5,335,384]) {const f=fixture();assert(!f.send('start',[f.t(1,x,300)]).handled,'only the inset edge strip claims one finger');}
const brightnessOff=fixture();brightnessOff.app.state.prefs.readerBrightnessGesture=false;assert(!brightnessOff.send('start',[brightnessOff.t(1,358,300)]).handled);
for (const mutate of [f=>f.app.state.current={},f=>f.app.state.readerSessionId++,f=>f.reader.clientHeight++,f=>f.app.state.prefs.readerBrightnessGesture=false]) {
  const f=fixture();f.send('start',[f.t(1,358,300)]);f.send('move',[f.t(1,358,100)]);mutate(f);f.tick();assert.equal(f.writes.length,0);assert.equal(f.app.state.prefs.brightness,100);
}
const readerSource=fs.readFileSync(new URL('../../public/scripts/rebuild/features/reader.mjs',import.meta.url),'utf8');
assert(readerSource.includes("import('./reader/appearance-gestures.mjs')"),'keep gesture implementation out of static startup graph');
assert(readerSource.includes('appearanceGesturesDisposed = true'));
assert(readerSource.includes('restoreVirtualViewportAnchor(app, anchor, { source:\'appearance-gesture\', explicit:true })'));
const moduleSource=fs.readFileSync(new URL('../../public/scripts/rebuild/features/reader/appearance-gestures.mjs',import.meta.url),'utf8');
assert(moduleSource.includes('capture:true,passive:false'),'owned touch events must cancel native defaults explicitly');
assert(moduleSource.includes('saveLocal(\'prefs\',app.state.prefs); observeSharedPreferenceChanges(app); observeDevicePreferenceChanges(app); void flushSharedPreferenceChanges(app)'),'finish uses existing scoped persistence/sync');
console.log(JSON.stringify({pass:'v918-reader-appearance-gestures-smoke-pass',viewports:4,pinch:true,lineHeight:true,brightness:true,limits:true,modeLock:true,trailingFinger:true,cancel:true,coalescedWrites:true,guards:true,anchorHandoff:true}));

// Exercise the installed capture listeners and the real scoped storage/sync
// path with a minimal DOM. This is still an execution fixture, not a browser.
const storage=new Map();
globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
const {setStorageScope,loadLocal,saveLocal}=await import('../../public/scripts/rebuild/core/storage.mjs');
const {filterSharedViewerPrefs}=await import('../../public/scripts/rebuild/features/sync/settings-sync-toggle.mjs');
const {readPendingPreferenceSync}=await import('../../public/scripts/rebuild/features/sync/preference-sync-pending.mjs');
const {installReaderAppearanceGestures}=await import('../../public/scripts/rebuild/features/reader/appearance-gestures.mjs');
setStorageScope('v918-gesture-execution');
function eventTarget(object={}) {
  const listeners=new Map();object.listeners=listeners;
  object.addEventListener=(type,fn,options)=>{if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push({fn,options});};
  object.removeEventListener=(type,fn)=>listeners.set(type,(listeners.get(type)||[]).filter(item=>item.fn!==fn));
  object.emit=(type,event={})=>{for(const {fn} of listeners.get(type)||[])fn(event);};
  return object;
}
eventTarget(document);globalThis.window=eventTarget();
document.createElement=()=>({style:{},setAttribute(){},remove(){}});document.body.appendChild=()=>{};
const installed=fixture();eventTarget(installed.reader);installed.reader.dataset={};
const service=installReaderAppearanceGestures(installed.app,{onBegin:()=>installed.anchor,apply:(patch,a)=>installed.applies.push({patch,a}),tap:()=>{}});
const e=(touches)=>({touches,target:{closest:()=>null},cancelable:true,preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){this.stopped=true;}});
assert.deepEqual(installed.reader.listeners.get('touchstart')[0].options,{capture:true,passive:false});
installed.reader.emit('touchstart',e([installed.t(1,100,200),installed.t(2,200,200)]));
installed.reader.emit('touchmove',e([installed.t(1,75,200),installed.t(2,225,200)]));
installed.reader.emit('touchend',e([]));
assert.equal(loadLocal('prefs',{}).readerFontSize,27,'installed gesture saves the actual per-user prefs');
assert.deepEqual(filterSharedViewerPrefs({readerFontSize:27,lineHeight:2.1,brightness:100,readerAppearanceGestures:true}),{},'default layout settings and gesture switches stay on this device');
saveLocal('settingsSyncScopes.v901',{font:true,layout:true});
installed.reader.emit('touchstart',e([installed.t(1,100,300),installed.t(2,200,300)]));
installed.reader.emit('touchmove',e([installed.t(1,100,240),installed.t(2,200,240)]));
installed.reader.emit('touchend',e([]));
assert.equal(readPendingPreferenceSync().viewerPrefs.lineHeight,undefined,'physical layout stays on the device even with legacy layout sharing enabled');
assert.deepEqual(filterSharedViewerPrefs({lineHeight:2.6,readerAppearanceGestures:true,readerBrightnessGesture:true}),{});
installed.reader.emit('touchstart',e([installed.t(1,358,300)]));
installed.reader.emit('touchmove',e([installed.t(1,358,100)]));
const pointerRelease={pointerType:'touch',cancelable:true,preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){this.stopped=true;}};
installed.reader.emit('pointerup',pointerRelease);assert(pointerRelease.defaultPrevented && pointerRelease.stopped,'owned pointer release cannot turn into a page tap');
window.emit('blur');assert(!service.controller.active());assert.equal(installed.app.state.prefs.brightness,100);
service.dispose();assert([...installed.reader.listeners.values()].every(items=>items.length===0),'reinstall/cleanup must remove gesture listeners');
assert([...window.listeners.values()].every(items=>items.length===0));
assert([...document.listeners.values()].every(items=>items.length===0));
console.log(JSON.stringify({pass:'v918-reader-appearance-install-storage-smoke-pass',capture:true,localSave:true,layoutScope:true,pointerRelease:true,cleanup:true}));
