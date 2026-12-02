import assert from 'node:assert/strict';
import {installHardwareInput} from '../../public/scripts/rebuild/features/hardware-input.mjs';
import {stageGamepadHandoff,consumeGamepadHandoff} from '../../public/scripts/rebuild/features/hardware-route-handoff.mjs';
import {gamepadDeviceKey} from '../../public/scripts/rebuild/features/settings/gamepad-model.mjs';
import {setStorageScope} from '../../public/scripts/rebuild/core/storage.mjs';
class CE extends Event{constructor(type,{detail}={}){super(type);this.detail=detail;}}
function run({known=true,held=false,initial=false,wrongFile=false,expired=false}={}){
 const win=new EventTarget(),doc=new EventTarget(),frames=new Map(),timers=new Map(),storage=new Map();let seq=0,time=0,visible=initial;
 win.sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};win.location={href:'https://test.invalid/reader?from=library&novelId=book'};
 doc.hidden=false;doc.hasFocus=()=>true;doc.body={classList:{contains:()=>false}};doc.querySelector=()=>null;doc.activeElement={closest:()=>null};globalThis.document=doc;
 const pad={id:'known-controller',index:0,connected:true,buttons:Array.from({length:16},()=>({pressed:false,value:0})),axes:[0,0]};
 setStorageScope('test');stageGamepadHandoff(win,wrongFile?'other':'book',[{identity:known?'0:known-controller':'0:different',key:gamepadDeviceKey(pad),held:held?['button:15']:[]}]);
 if(expired){for(const[k,v]of storage){const obj=JSON.parse(v);obj.at-=9000;storage.set(k,JSON.stringify(obj));}}
 pad.buttons[15].pressed=true;
 const env={window:win,document:doc,CustomEvent:CE,isSecureContext:true,navigator:{getGamepads:()=>visible?[pad]:[]},requestAnimationFrame(fn){frames.set(++seq,fn);return seq;},cancelAnimationFrame(id){frames.delete(id);},setTimeout(fn,delay){timers.set(++seq,{fn,at:time+delay});return seq;},clearTimeout(id){timers.delete(id);}};
 const app={state:{current:{novel:{id:'book'}},prefs:{gamepad:{enabled:true}}}},actions=[];const api=installHardwareInput(app,id=>actions.push(id),env);
 function advance(ms){time+=ms;for(const[id,v]of [...timers])if(v.at<=time){timers.delete(id);v.fn();}const pending=[...frames.values()];frames.clear();pending.forEach(fn=>fn(time));}
 visible=true;advance(300);const first=actions.length;
 pad.buttons[15].pressed=false;advance(60);pad.buttons[15].pressed=true;advance(60);assert.equal(actions.length,first+1);api.dispose();delete globalThis.document;return first;
}
assert.equal(run(),1);assert.equal(run({initial:true}),1);assert.equal(run({held:true}),0);assert.equal(run({known:false}),0);assert.equal(run({wrongFile:true}),0);assert.equal(run({expired:true}),0);
console.log(JSON.stringify({pass:'v1222-gamepad-route-handoff',cases:6}));
