import assert from 'node:assert/strict';
import { installHardwareInput } from '../../public/scripts/rebuild/features/hardware-input.mjs';
import { mappedKeyboardUiAction } from '../../public/scripts/rebuild/features/keyboard-modal-input.mjs';
import { normalizeGamepadPrefs } from '../../public/scripts/rebuild/features/settings/gamepad-model.mjs';

class CE extends Event { constructor(type,{detail}={}){super(type);this.detail=detail;} }
const win=new EventTarget(),doc=new EventTarget();
let clock=0,seq=0,reads=0,frameCalls=0;
const frames=new Map(),timers=new Map();
const pad={index:0,id:'idle-budget-controller',mapping:'standard',connected:true,buttons:Array.from({length:16},()=>({pressed:false,value:0})),axes:[0,0]};
doc.hidden=false;doc.hasFocus=()=>true;
doc.body={classList:{contains:()=>false,add(){},remove(){}}};
doc.querySelector=()=>null;doc.activeElement={closest:()=>null};
const originalDocument=globalThis.document;globalThis.document=doc;
const env={window:win,document:doc,CustomEvent:CE,isSecureContext:true,
 navigator:{getGamepads(){reads++;return [pad];}},
 requestAnimationFrame(callback){frames.set(++seq,callback);return seq;},
 cancelAnimationFrame(id){frames.delete(id);},
 setTimeout(callback,delay){timers.set(++seq,{callback,due:clock+delay});return seq;},
 clearTimeout(id){timers.delete(id);}
};
function step(){clock+=16;for(const [id,t] of [...timers])if(t.due<=clock){timers.delete(id);t.callback();}
 for(const [id,callback] of [...frames]){frames.delete(id);frameCalls++;callback(clock);}}
const app={state:{prefs:{gamepad:normalizeGamepadPrefs({enabled:true})}}};
const actions=[];
try{
 const api=installHardwareInput(app,action=>actions.push(action),env);
 for(let i=0;i<312;i++)step();
 const idleReads=reads, idleFrames=frameCalls;
 assert(idleFrames<180,`idle frame callbacks should be throttled, frames=${idleFrames}`);
 assert(idleReads>35 && idleReads<115,`idle polling should be bounded, reads=${idleReads}`);
 const start=clock;pad.buttons[15].pressed=true;
 while(actions.length===0 && clock-start<112)step();
 assert.deepEqual(actions,['readerNext'],'new input must work with reduced idle polling');
 assert(clock-start<=112,`input took ${clock-start}ms`);
 for(let i=0;i<35;i++)step();
 assert.equal(actions.length,1,'long press should not repeat reader actions');
 doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));
 assert.equal(frames.size+timers.size,0,'hidden tab must leave no timers or frames');
 const frozen=reads;for(let i=0;i<50;i++)step();assert.equal(reads,frozen);
 api.dispose();
 const typing={target:{closest:()=>({}),matches:()=>false},key:'X',code:'KeyX',isTrusted:true,preventDefault(){}};
 let preferenceReads=0;
 assert.equal(mappedKeyboardUiAction(typing,()=>{preferenceReads++;return {};},{body:{},hidden:false}),'');
 assert.equal(preferenceReads,0,'ordinary text input must not fetch/parse preferences');
 console.log(JSON.stringify({pass:'v1120-idle-input-budget',idleFramesPer5Seconds:idleFrames,idleReadsPer5Seconds:idleReads,estimatedIdleHz:Math.round(idleReads/5),pressLatencyMs:clock-start-35*16-50*16,hiddenNoPolling:true,ordinaryTypingNoPreferenceRead:true}));
}finally{globalThis.document=originalDocument;}
