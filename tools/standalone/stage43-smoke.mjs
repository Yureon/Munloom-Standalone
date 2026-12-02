import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';import fs from 'node:fs';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {readerTapZone,readerSwipeDirection,readerPageActionDirection}=await load('reader-page-input.mjs');
const {provisionalPointerDirection,installProvisionalInput}=await load('provisional-input.mjs');
const {validCloudId,validCloudToken,cloudRequestOptions}=await load('cloud-request-policy.mjs');
for(const id of ['x','abc-_!','a.b','x'.repeat(512)])assert(validCloudId(id));
for(const id of ['','.','..','abc\n','abc\r','x'.repeat(513),'../x','a/b','a b',undefined])assert(!validCloudId(id));
for(const token of ['abc','abc.DEF-123','a+/==','x'.repeat(8192)])assert(validCloudToken(token));
for(const token of ['','abc\n','abc\r','x'.repeat(8193),'a=b','a b',undefined])assert(!validCloudToken(token));
assert.deepEqual(cloudRequestOptions,{mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});assert(Object.isFrozen(cloudRequestOptions));
assert.equal(readerTapZone(1/3),'middle');assert.equal(readerTapZone(2/3),'middle');assert.equal(readerSwipeDirection({dx:-25,threshold:0}),1);assert.equal(readerSwipeDirection({dx:100,dy:95}),0);assert.equal(readerSwipeDirection({dx:100,duration:900}),0);
assert.equal(readerPageActionDirection('settingsOpen'),0);
const pointer=(override={})=>provisionalPointerDirection({dx:0,dy:0,duration:100,x:10,width:300,...override});
assert.equal(pointer(),-1);assert.equal(pointer({x:290}),1);assert.equal(pointer({x:150}),0);assert.equal(pointer({dx:-70}),1);assert.equal(pointer({dx:80}),-1);assert.equal(pointer({dx:80,dy:80}),0);assert.equal(pointer({dx:80,prefs:{swipeNav:false}}),0);assert.equal(pointer({prefs:{tapNavEnabled:false}}),0);assert.equal(pointer({prefs:{textSelectionMode:true}}),0);assert.equal(pointer({duration:500}),0);assert.equal(pointer({dx:-60,prefs:{swipeThreshold:80}}),0);
class CE extends Event{constructor(type,init={}){super(type,init);this.detail=init.detail;}}
const doc=new EventTarget(),win=new EventTarget(),surface=new EventTarget(),turns=[];let clock=0,active=true,paged=true,prefs={},selection=false;
doc.hidden=false;doc.defaultView=win;doc.getSelection=()=>selection?{isCollapsed:false,anchorNode:surface}:null;doc.activeElement=surface;surface.ownerDocument=doc;surface.dataset={};surface.contains=n=>n===surface;surface.getBoundingClientRect=()=>({left:0,width:300});surface.focus=()=>{doc.activeElement=surface;};
const fire=(target,type,props={})=>{const event=new Event(type,{cancelable:true});Object.assign(event,props);target.dispatchEvent(event);return event;};
const dispose=installProvisionalInput(surface,{active:()=>active,prefs:()=>prefs,paged:()=>paged,turn:d=>turns.push(d),now:()=>clock});
const key=(key,extra={})=>fire(surface,'keydown',{key,...extra});
assert(key('ArrowRight').defaultPrevented);assert.deepEqual(turns,[1]);clock+=50;key('ArrowRight',{repeat:true});assert.deepEqual(turns,[1]);clock+=200;key('ArrowRight',{repeat:true});assert.deepEqual(turns,[1,1]);
prefs={shortcuts:{readerNext:['K'],readerPrev:['J'],readerPageNext:[],readerPagePrev:[]}};key('ArrowRight');assert.equal(turns.length,2);key('J');assert.equal(turns.at(-1),-1);
const point=(type,x,props={})=>fire(surface,type,{pointerId:1,isPrimary:true,button:0,clientX:x,clientY:30,...props});
point('pointerdown',290);clock+=100;point('pointerup',290);assert.equal(turns.at(-1),1);let count=turns.length;point('pointerdown',290);point('pointercancel',290);point('pointerup',290);assert.equal(turns.length,count);
point('pointerdown',290);selection=true;point('pointerup',290);selection=false;assert.equal(turns.length,count);
point('pointerdown',290);doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));doc.hidden=false;point('pointerup',290);assert.equal(turns.length,count);
point('pointerdown',250);point('pointerup',150);assert.equal(turns.length,++count);assert.equal(turns.at(-1),1);
let action=()=>new CE('munloom:preview-page-action',{cancelable:true,detail:{action:'readerPrev'}});assert(!surface.dispatchEvent(action()));assert.equal(turns.at(-1),-1);count++;doc.activeElement={};assert(surface.dispatchEvent(action()));assert.equal(turns.length,count);doc.activeElement=surface;active=false;key('J');assert(surface.dispatchEvent(action()));assert.equal(turns.length,count);active=true;dispose();key('J');assert.equal(turns.length,count);assert.equal(surface.dataset.provisionalInput,undefined);
// Exercise the actual generated hardware input with a controllable pad and
// timer queue; this is not a hardware or real browser qualification.
const {installHardwareInput}=await load('scripts/rebuild/features/hardware-input.mjs');
const {normalizeGamepadPrefs,gamepadDeviceKey}=await load('scripts/rebuild/features/settings/gamepad-model.mjs');
const d=new EventTarget(),w=new EventTarget(),frames=new Map(),timers=new Map(),sent=[],background=[];let tick=0,seq=0,reading=true,modalOpen=true,hasFocus=true;
const leaf=new EventTarget(),button={matches:()=>false,closest:()=>null};leaf.matches=s=>s==='[data-provisional-input]:not([hidden])';leaf.closest=()=>null;leaf.addEventListener('munloom:preview-page-action',e=>sent.push(e.detail.action));
const dialog={matches:s=>s===':modal'||s==='.standalone-temporary[open][data-preview-input="true"]'&&reading,contains:n=>n===leaf||n===button};
d.body={classList:{contains:()=>false,add(){},remove(){}},dataset:{}};d.documentElement={};d.querySelector=s=>s.includes('standalone-temporary')&&modalOpen&&!reading?dialog:null;d.querySelectorAll=s=>s==='dialog[open]'&&modalOpen?[dialog]:[];d.hidden=false;d.hasFocus=()=>hasFocus;d.activeElement=leaf;
const pad={id:'fixture-controller',index:0,mapping:'standard',connected:true,buttons:Array.from({length:16},()=>({pressed:false,value:0})),axes:[0,0]};
const normalized=normalizeGamepadPrefs({enabled:true});const profile=normalizeGamepadPrefs({enabled:true,mappings:{readerNext:['button:6'],readerPrev:['button:7'],searchNext:[],searchPrev:[]}});const app={isLibraryProfile:true,state:{prefs:{gamepad:{...normalized,deviceProfiles:{[gamepadDeviceKey(pad)]:{name:'fixture',mappings:profile.mappings,libraryMappings:profile.libraryMappings}}}}}};
const env={window:w,document:d,navigator:{getGamepads:()=>[pad]},isSecureContext:true,CustomEvent:CE,requestAnimationFrame(fn){frames.set(++seq,fn);return seq;},cancelAnimationFrame(id){frames.delete(id);},setTimeout(fn,ms){timers.set(++seq,{fn,at:tick+ms});return seq;},clearTimeout(id){timers.delete(id);}};
const oldDoc=globalThis.document;globalThis.document=d;
try{
 const api=installHardwareInput(app,a=>background.push(a),env);
 const step=(ms=70)=>{tick+=ms;for(const [id,t] of [...timers])if(t.at<=tick){timers.delete(id);t.fn();}for(const [id,fn] of [...frames]){frames.delete(id);fn(tick);}};
 const press=i=>{pad.buttons[i].pressed=true;step();pad.buttons[i].pressed=false;step();};
 step();press(6);press(7);press(15);press(0);assert.deepEqual(sent,['readerNext','readerPrev']);assert.deepEqual(background,[]);
 // No click-through when an ordinary modal control is focused.
 d.activeElement=button;press(15);assert.deepEqual(background,['uiIncrease']);assert.equal(sent.length,2);
 // Re-entry, held button, visibility and inert child suppression.
 d.activeElement=leaf;pad.buttons[6].pressed=true;api.refresh();step();assert.equal(sent.length,2);pad.buttons[6].pressed=false;step();press(6);assert.equal(sent.length,3);
 d.hidden=true;d.dispatchEvent(new Event('visibilitychange'));assert.equal(frames.size+timers.size,0);d.hidden=false;d.dispatchEvent(new Event('visibilitychange'));step();press(7);assert.equal(sent.length,4);
 reading=false;api.refresh();assert.equal(frames.size+timers.size,0);modalOpen=false;w.frameElement={inert:true};api.refresh();assert.equal(frames.size+timers.size,0);w.frameElement.inert=false;api.refresh();assert.equal(frames.size+timers.size,1);api.dispose();assert.equal(frames.size+timers.size,0);
}finally{app.hardwareInput?.dispose();globalThis.document=oldDoc;}
const source=fs.readFileSync(path.join(root,'source-ui.mjs'),'utf8');assert(source.includes('frame.inert=owns')&&source.includes('inputDisposers.forEach')&&source.includes('!frame.inert&&reader?.state?.current'));
assert(fs.readFileSync(path.join(root,'scripts/rebuild/features/reader/progress.mjs'),'utf8').includes("reason:'standalone-preview-owns-input'"));
console.log(JSON.stringify({pass:'standalone-stage43-preview-input-and-cloud-policy',directions:true,customKeys:true,pointerCancellation:true,deviceMappedGamepad:true,modalIsolation:true,inertChild:true,visibilityCleanup:true,credentialSyntax:true,browser:false}));
