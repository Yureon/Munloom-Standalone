import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {normalizeGamepadPrefs,LIBRARY_GAMEPAD_ACTIONS} from '../../public/scripts/rebuild/features/settings/gamepad-model.mjs';
import {installHardwareInput} from '../../public/scripts/rebuild/features/hardware-input.mjs';
const require=createRequire(import.meta.url),server=require('../../server/services/hardware-preferences');
for(const input of [{enabled:true},{libraryMappings:{libraryLeft:[],libraryRight:['button:9','button:9'],libraryUp:['button:9','button:64']}},{mappings:{readerNext:['button:15']},libraryMappings:{libraryRight:['button:15']}}])assert.deepEqual(normalizeGamepadPrefs(input),server.normalizeGamepadPrefs(input));
class CE extends Event{constructor(type,{detail}={}){super(type);this.detail=detail;}}
const doc=new EventTarget();doc.hidden=false;doc.hasFocus=()=>true;doc.body={classList:{contains:()=>false}};doc.querySelector=()=>null;doc.activeElement={closest:()=>null};globalThis.document=doc;
const win=new EventTarget(),frames=new Map(),timers=new Map(),actions=[];let id=0,time=0,reads=0;
const pad={index:0,id:'test',connected:true,buttons:Array.from({length:20},()=>({pressed:false,value:0})),axes:[0,0]};
const env={window:win,document:doc,navigator:{getGamepads(){reads++;return[pad];}},CustomEvent:CE,isSecureContext:true,requestAnimationFrame(fn){frames.set(++id,fn);return id;},cancelAnimationFrame(id){frames.delete(id);},setTimeout(fn){timers.set(++id,fn);return id;},clearTimeout(id){timers.delete(id);}};
const app={isLibraryProfile:true,state:{prefs:{gamepad:normalizeGamepadPrefs({enabled:true})}}},api=installHardwareInput(app,action=>actions.push(action),env);
const step=()=>{time+=40;const due=[...timers.values()];timers.clear();due.forEach(fn=>fn());const pending=[...frames.values()];frames.clear();pending.forEach(fn=>fn(time));assert(frames.size<=1);};
try{
  pad.buttons[15]={pressed:true,value:1};step();assert.deepEqual(actions,['libraryRight']);
  for(let i=0;i<20;i++)step();assert(actions.length>2);assert(actions.every(id=>id==='libraryRight'));
  doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));assert.equal(frames.size+timers.size,0);const stoppedReads=reads;
  for(let i=0;i<20;i++)step();assert.equal(reads,stoppedReads);
  doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));const before=actions.length;for(let i=0;i<20;i++)step();assert.equal(actions.length,before,'held direction must not repeat after resume until release');
  pad.buttons[15]={pressed:false,value:0};step();pad.buttons[15]={pressed:true,value:1};step();assert.equal(actions.length,before+1);
  app.isLibraryProfile=false;pad.buttons[15]={pressed:false,value:0};step();pad.buttons[15]={pressed:true,value:1};step();assert.equal(actions.at(-1),'readerNext');const readerCount=actions.length;for(let i=0;i<20;i++)step();assert.equal(actions.length,readerCount);
  app.isLibraryProfile=true;app.state.prefs.gamepad=normalizeGamepadPrefs({enabled:true,mappings:Object.fromEntries(Object.keys(app.state.prefs.gamepad.mappings).map(id=>[id,[]])),libraryMappings:Object.fromEntries(LIBRARY_GAMEPAD_ACTIONS.map(a=>[a.id,[]]))});api.refresh();assert.equal(frames.size+timers.size,0,'cleared library bindings must stop polling');
  app.state.prefs.gamepad={...app.state.prefs.gamepad,mappings:{...app.state.prefs.gamepad.mappings,readerNext:['button:15']}};api.refresh();
  assert.equal(frames.size+timers.size,0,'reader-only bindings must not poll in the library');
  app.state.prefs.gamepad=normalizeGamepadPrefs({enabled:true,mappings:Object.fromEntries(Object.keys(app.state.prefs.gamepad.mappings).map(id=>[id,[]])),libraryMappings:{...app.state.prefs.gamepad.libraryMappings,libraryRight:['button:15']}});api.refresh();
  let focused=false;doc.hasFocus=()=>focused;win.dispatchEvent(new Event('blur'));doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.size,1,'a library-only map must recover a delayed foreground focus');
  focused=true;const probes=[...timers.values()];timers.clear();probes.forEach(fn=>fn());assert.equal(frames.size,1);
  console.log(JSON.stringify({pass:'v1061-library-gamepad-input',clientServerParity:true,contextPriority:true,boundedRepeat:true,resumeHeldSuppressed:true,readerStillSinglePress:true,clearAllStopsPolling:true}));
}finally{api.dispose();delete globalThis.document;}
