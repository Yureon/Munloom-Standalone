import assert from 'node:assert/strict';
import {mappedUiAction,repeatableUiAction} from '../../public/scripts/rebuild/features/gamepad-modal-input.mjs';
import {installHardwareInput} from '../../public/scripts/rebuild/features/hardware-input.mjs';
import {installStandaloneGamepadNavigation,readOfflineGamepadPrefs} from '../../public/scripts/rebuild/features/metadata-gamepad.mjs';
import {normalizeGamepadPrefs} from '../../public/scripts/rebuild/features/settings/gamepad-model.mjs';
import {getScopedStorageKey} from '../../public/scripts/rebuild/core/storage.mjs';

const defaults=normalizeGamepadPrefs({enabled:true});
assert.equal(mappedUiAction('axis:1:+',defaults.mappings),'uiNext');
assert.equal(mappedUiAction('button:0',defaults.mappings),'uiActivate','A is explicitly mapped by the current defaults');
assert.equal(mappedUiAction('button:13',defaults.mappings),'uiNext','D-pad is explicitly mapped by the current defaults');
assert.equal(mappedUiAction('button:10',defaults.mappings),'uiActivate');
assert.equal(mappedUiAction('button:8',defaults.mappings),'uiBack');
assert.equal(repeatableUiAction('uiActivate'),false);
assert.equal(repeatableUiAction('uiNext'),true);
const configured=normalizeGamepadPrefs({enabled:true,mappings:{...defaults.mappings,bookmarksOpen:[],searchOpen:[],readerNext:[],readerPageNext:[],
 uiNext:['button:15'],uiPrev:[],uiActivate:['button:0'],uiBack:['button:1'],uiIncrease:['button:13'],uiDecrease:[]}});
assert.equal(mappedUiAction('button:15',configured.mappings),'uiNext');
assert.equal(mappedUiAction('button:0',configured.mappings),'uiActivate');
assert.equal(mappedUiAction('button:1',configured.mappings),'uiBack');
assert.equal(mappedUiAction('button:13',configured.mappings),'uiIncrease');
assert.equal(mappedUiAction('axis:1:+',configured.mappings),'','the old stick mapping must not survive reassignment');

class CE extends Event{constructor(type,{detail}={}){super(type);this.detail=detail;}}
const win=new EventTarget(),doc=new EventTarget(),frames=new Map();
let frameId=0,clock=0,modalOpen=false,focused=true,reads=0;
const dialog={isConnected:true,parentElement:null,closest:()=>null,getClientRects:()=>[{}]};
doc.body={dataset:{},classList:{contains:label=>label==='modal-layer-open'&&modalOpen,add:()=>{},remove:()=>{}}};
doc.querySelectorAll=()=>modalOpen?[dialog]:[];
doc.querySelector=()=>null;doc.hidden=false;doc.hasFocus=()=>focused;
doc.activeElement={closest:()=>null};
const oldDoc=globalThis.document,oldStyle=globalThis.getComputedStyle;
globalThis.document=doc;globalThis.getComputedStyle=()=>({display:'block',visibility:'visible',zIndex:'200'});
const buttons=Array.from({length:16},()=>({pressed:false,value:0})),axes=[0,0];
const pad={index:0,id:'standard',connected:true,buttons,axes};
const env={window:win,document:doc,navigator:{getGamepads(){reads++;return[pad];}},CustomEvent:CE,isSecureContext:true,
 requestAnimationFrame(fn){frames.set(++frameId,fn);return frameId;},cancelAnimationFrame(id){frames.delete(id);}};
const actions=[],app={state:{prefs:{gamepad:defaults},current:{},readerSessionId:1}};
try{
 const api=installHardwareInput(app,a=>actions.push(a),env);
 const step=(ms=40)=>{clock+=ms;const jobs=[...frames.values()];frames.clear();jobs.forEach(fn=>fn(clock));};
 const press=(index,action)=>{const before=actions.length;buttons[index].pressed=true;step();if(action)assert.deepEqual(actions.slice(before),[action],`button:${index}`);else assert.equal(actions.length,before,`unbound button:${index}`);buttons[index].pressed=false;step();};
 step();press(15,'readerNext');
 modalOpen=true;press(15,'uiIncrease');press(0,'uiActivate');press(13,'uiNext');press(10,'uiActivate');press(8,'uiBack');
 axes[1]=.85;step();assert.equal(actions.at(-1),'uiNext');axes[1]=0;step();
 // Reassign the input without touching the modal or reader dispatch code.
 app.state.prefs.gamepad=configured;api.refresh();step();
 press(15,'uiNext');press(0,'uiActivate');press(1,'uiBack');press(13,'uiIncrease');press(10,null);
 const before=actions.length;axes[1]=.9;step();assert.equal(actions.length,before,'removed stick assignment must stay removed');axes[1]=0;step();
 modalOpen=false;press(15,null);press(0,null); // UI-only mappings must not dispatch as reader commands
 doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));assert.equal(frames.size,0);
 const oldReads=reads;step();assert.equal(reads,oldReads,'hidden page must not poll');
 doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));step();
 focused=false;win.dispatchEvent(new Event('blur'));assert.equal(frames.size,0);
 api.dispose();assert.equal(frames.size,0);
}finally{globalThis.document=oldDoc;globalThis.getComputedStyle=oldStyle;}

// Device-local settings are recovered from the same scoped prefs used by the
// reader; the independent offline page only falls back to defaults if absent.
const storage=new Map();const stored={getItem:key=>storage.get(key)||null};
assert.equal(readOfflineGamepadPrefs(stored).enabled,true);
storage.set('txt-reader.rebuild.activeThemeScope','tester');
storage.set(getScopedStorageKey('prefs','tester'),JSON.stringify({gamepad:{enabled:false,mappings:{uiNext:['button:4']}}}));
assert.equal(readOfflineGamepadPrefs(stored).enabled,false);
storage.set(getScopedStorageKey('prefs','tester'),JSON.stringify({gamepad:{enabled:true,mappings:{uiNext:['button:4']}}}));
assert.equal(readOfflineGamepadPrefs(stored).mappings.uiNext[0],'button:4');

// On the metadata page the same *configured* UI action moves DOM focus. It
// never substitutes fixed A/B or D-pad shortcuts for the user's assignments.
const metadataDoc=new EventTarget(),metadataWin=new EventTarget();
const metaFrames=new Map(),timeouts=new Map();let metaId=0,metaTime=0;
const contentRoot={parentElement:null};
const focusItems=Array.from({length:2},(_,i)=>({id:`item-${i}`,isConnected:true,parentElement:contentRoot,
 closest:()=>null,getClientRects:()=>[{}],tabIndex:0,matches:()=>false,getAttribute:()=>null,scrollIntoView:()=>{},
 focus(){metadataDoc.activeElement=this;},click(){this.clicked=(this.clicked||0)+1;}}));
contentRoot.querySelectorAll=()=>focusItems;contentRoot.contains=n=>focusItems.includes(n);contentRoot.classList={contains:()=>false,add:()=>{},remove:()=>{}};
contentRoot.dataset={clientProfile:'metadata'};
metadataDoc.body=contentRoot;metadataDoc.documentElement={};metadataDoc.querySelectorAll=()=>[];
metadataDoc.hidden=false;metadataDoc.hasFocus=()=>true;metadataDoc.activeElement=null;
const metaPad={index:0,id:'metadata',connected:true,buttons:Array.from({length:16},()=>({pressed:false,value:0})),axes:[0,0]};
const metaEnv={window:metadataWin,document:metadataDoc,navigator:{getGamepads(){return[metaPad];}},isSecureContext:true,
 setTimeout(fn){timeouts.set(++metaId,fn);return metaId;},clearTimeout(id){timeouts.delete(id);},
 requestAnimationFrame(fn){metaFrames.set(++metaId,fn);return metaId;},cancelAnimationFrame(id){metaFrames.delete(id);}};
globalThis.document=metadataDoc;globalThis.getComputedStyle=()=>({display:'block',visibility:'visible',zIndex:'auto'});
try{
 let actual=normalizeGamepadPrefs({enabled:true,mappings:{...defaults.mappings,readerChapterPrev:[],uiNext:['button:4'],uiPrev:[],uiActivate:['button:10']}});
 const destroy=installStandaloneGamepadNavigation({getGamepadPrefs:()=>actual},metaEnv);
 const step=()=>{metaTime+=50;const jobs=[...timeouts.values()];timeouts.clear();jobs.forEach(fn=>fn());const frames=[...metaFrames.values()];metaFrames.clear();frames.forEach(fn=>fn(metaTime));};
 step();metaPad.buttons[4].pressed=true;step();assert.equal(metadataDoc.activeElement,focusItems[0]);
 metaPad.buttons[4].pressed=false;step();metaPad.buttons[4].pressed=true;step();assert.equal(metadataDoc.activeElement,focusItems[1]);
 metaPad.buttons[4].pressed=false;step();metaPad.buttons[0].pressed=true;step();assert.equal(focusItems[1].clicked||0,0,'unbound A must not activate');
 metaPad.buttons[0].pressed=false;step();metaPad.buttons[10].pressed=true;step();assert.equal(focusItems[1].clicked,1,'mapped activate performs click');
 metaPad.buttons[10].pressed=false;step();
 actual=normalizeGamepadPrefs({...actual,enabled:false});destroy.refresh();assert.equal(metaFrames.size+timeouts.size,0,'disabled prefs stop the polling loop');
 actual=normalizeGamepadPrefs({enabled:true,mappings:{...actual.mappings,uiNext:['button:5'],readerChapterNext:[]}});
 destroy.refresh();step();metaPad.buttons[4].pressed=true;step();assert.equal(metadataDoc.activeElement,focusItems[1],'removed metadata mapping must not navigate');
 metaPad.buttons[4].pressed=false;step();metaPad.buttons[5].pressed=true;step();assert.equal(metadataDoc.activeElement,focusItems[0],'changed metadata mapping takes effect');
 destroy();assert.equal(metaFrames.size+timeouts.size,0,'standalone cleanup');
}finally{globalThis.document=oldDoc;globalThis.getComputedStyle=oldStyle;}
console.log(JSON.stringify({pass:'v1117-gamepad-mapped-smoke',mappingOnly:true,remapAndUnbind:true,readerModalPriority:true,metadataFocus:true,offlineScopedPrefs:true,hiddenSuspension:true}));
