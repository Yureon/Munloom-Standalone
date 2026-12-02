import assert from 'node:assert/strict';
import {installHardwareInput} from '../../public/scripts/rebuild/features/hardware-input.mjs';
import {installStandaloneGamepadNavigation} from '../../public/scripts/rebuild/features/metadata-gamepad.mjs';
import {normalizeGamepadPrefs} from '../../public/scripts/rebuild/features/settings/gamepad-model.mjs';
class CE extends Event {constructor(type,{detail}={}){super(type);this.detail=detail;}}
const oldDoc=globalThis.document,oldStyle=globalThis.getComputedStyle;
const reports=[];
for(const kind of ['reader','metadata'])for(const device of [{userAgent:'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)'},{platform:'MacIntel',maxTouchPoints:5,userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)' }])for(const pagehide of [false,true]){
 const doc=new EventTarget(),win=new EventTarget(),frames=new Map(),timers=new Map();
 let focus=true,clock=0,seq=0,reads=0,available=true,denied=false;
 let prefs=normalizeGamepadPrefs({enabled:true});const actions=[];
 const root={dataset:{clientProfile:'metadata'},classList:{contains:()=>false,add(){},remove(){}}};
 const item={isConnected:true,parentElement:root,closest:()=>null,getClientRects:()=>[{}],tabIndex:0,matches:()=>false,getAttribute:()=>null,scrollIntoView(){},focus(){doc.activeElement=this;},click(){actions.push('uiActivate');}};
 root.querySelectorAll=()=>[item];root.contains=n=>n===item;
 doc.body=root;doc.documentElement={};doc.querySelector=()=>null;doc.querySelectorAll=()=>[];doc.hidden=false;doc.hasFocus=()=>focus;doc.activeElement=kind==='metadata'?item:{closest:()=>null};
 globalThis.document=doc;globalThis.getComputedStyle=()=>({display:'block',visibility:'visible',zIndex:'auto'});
 const button=kind==='reader'?15:0,pad={id:'ipad-controller',index:0,mapping:'standard',connected:true,buttons:Array.from({length:16},()=>({pressed:false,value:0})),axes:[0,0]};
 const env={window:win,document:doc,navigator:{...device,getGamepads(){reads++;if(denied)throw Error('temporary');return available?[pad]:[];}},isSecureContext:true,CustomEvent:CE,requestAnimationFrame(fn){frames.set(++seq,fn);return seq;},cancelAnimationFrame(id){frames.delete(id);},setTimeout(fn,delay){timers.set(++seq,{fn,due:clock+delay});return seq;},clearTimeout(id){timers.delete(id);}};
 const app={state:{prefs:{gamepad:prefs}}};
 const api=kind==='reader'?installHardwareInput(app,a=>actions.push(a),env):null;
 const destroy=api?()=>api.dispose():installStandaloneGamepadNavigation({getGamepadPrefs:()=>prefs},env);
 const refresh=api?()=>{app.state.prefs.gamepad=prefs;api.refresh();}:()=>destroy.refresh();
 const emit=(t,e)=>t.dispatchEvent(new Event(e));
 const step=(ms=64)=>{clock+=ms;for(const[id,t]of [...timers])if(t.due<=clock){timers.delete(id);t.fn();}for(const[id,fn]of [...frames]){frames.delete(id);fn(clock);}};
 const count=()=>frames.size+timers.size;
 const hide=()=>{focus=false;emit(win,'blur');doc.hidden=true;emit(doc,'visibilitychange');if(pagehide)emit(win,'pagehide');};
 const show=()=>{doc.hidden=false;emit(doc,'visibilitychange');if(pagehide)emit(win,'pageshow');};
 try{
  step();hide();const hiddenReads=reads;step(10000);assert.equal(reads,hiddenReads);assert.equal(count(),0);
  pad.buttons[button].pressed=true;show();assert.equal(focus,false);assert(reads>hiddenReads,'must sample without DOM focus or touch');
  step();assert.deepEqual(actions,[],'held button must not cause a turn or activation');
  pad.buttons[button].pressed=false;step();pad.buttons[button].pressed=true;step();assert.deepEqual(actions,[kind==='reader'?'readerNext':'uiActivate'],'fresh input before touch');
  step(5000);assert.equal(actions.length,1);assert.equal(count(),1,'one polling chain after original probe would expire');
  emit(win,'pageshow');emit(doc,'visibilitychange');assert.equal(count(),1);
  pad.buttons[button].pressed=false;step();emit(win,'blur');const blurred=reads;step(10000);assert.equal(count(),0);assert.equal(reads,blurred,'ordinary blur remains suspended');
  hide();available=false;denied=true;show();step(300);assert.equal(count(),1);denied=false;available=true;step(1000);step();pad.buttons[button].pressed=true;step();assert.equal(actions.length,2,'temporary unavailable API recovers without touch');
  pad.buttons[button].pressed=false;step();prefs=normalizeGamepadPrefs({...prefs,enabled:false});refresh();assert.equal(count(),0);const disabledReads=reads;step(10000);assert.equal(reads,disabledReads);
  prefs=normalizeGamepadPrefs({...prefs,enabled:true});refresh();assert.equal(count(),1);const stale=[...timers.values()][0]?.fn||[...frames.values()][0];hide();stale?.(clock);assert.equal(count(),0);show();assert.equal(count(),1);
  reports.push({kind,device:device.platform?'desktop-class-ipad':'ipad-ua',pagehide,noTouch:true,heldSuppressed:true,hiddenNoPolling:true,ordinaryBlur:true,apiRecovery:true,disable:true,staleCallback:true});
 }finally{destroy();assert.equal(count(),0);globalThis.document=oldDoc;globalThis.getComputedStyle=oldStyle;}
}
console.log(JSON.stringify({pass:'v1222-ipad-gamepad-resume',cases:reports.length,reports}));
