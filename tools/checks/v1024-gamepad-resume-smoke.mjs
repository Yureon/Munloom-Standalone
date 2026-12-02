import assert from 'node:assert/strict';
import fs from 'node:fs';
const before=process.argv.includes('--before'),url=new URL('../../public/scripts/rebuild/features/hardware-input.mjs',import.meta.url);
const source=before?fs.readFileSync(new URL('../../../release-1024/hardware-resume-before.mjs',import.meta.url),'utf8'):null;
const moduleUrl=before?'data:text/javascript;base64,'+Buffer.from(source.replace(/(['"])(\.\.?\/[^'"\n]+)\1/g,(_m,_q,p)=>JSON.stringify(new URL(p,url).href))).toString('base64'):url;
const {installHardwareInput}=await import(moduleUrl),checks=[];
const check=(name,actual,expected)=>checks.push({name,actual:structuredClone(actual),expected:structuredClone(expected),passed:JSON.stringify(actual)===JSON.stringify(expected)});
class CE extends Event{constructor(type,{detail}={}){super(type);this.detail=detail;}}
const doc=new EventTarget(),win=new EventTarget(),frames=new Map(),timers=new Map();let focus=true,time=0,seq=0,reads=0,denied=false;
doc.hidden=false;doc.hasFocus=()=>focus;doc.body={classList:{contains:()=>false,add(){},remove(){}}};doc.querySelector=()=>null;doc.activeElement={closest:()=>null};globalThis.document=doc;
const pad={id:'resume',index:0,mapping:'standard',connected:true,buttons:Array.from({length:16},()=>({pressed:false,value:0})),axes:[]},actions=[];
const env={window:win,document:doc,isSecureContext:true,CustomEvent:CE,navigator:{getGamepads(){reads++;if(denied)throw Error('temporary');return[pad];}},requestAnimationFrame(fn){frames.set(++seq,fn);return seq;},cancelAnimationFrame(id){frames.delete(id);},setTimeout(fn,delay){timers.set(++seq,{fn,at:time+delay});return seq;},clearTimeout(id){timers.delete(id);}};
const app={state:{prefs:{gamepad:{enabled:true}}}},api=installHardwareInput(app,id=>actions.push(id),env);
function advance(ms=40){time+=ms;for(const[id,v]of[...timers])if(v.at<=time){timers.delete(id);v.fn();}const f=[...frames.values()];frames.clear();f.forEach(fn=>fn(time));}
const emit=(target,type)=>target.dispatchEvent(new Event(type));
function hide(pagehide=true){focus=false;emit(win,'blur');doc.hidden=true;emit(doc,'visibilitychange');if(pagehide)emit(win,'pagehide');}
hide(false);const hiddenReads=reads;advance(10000);check('background cancels all work',[frames.size,timers.size,reads-hiddenReads],[0,0,0]);
doc.hidden=false;emit(doc,'visibilitychange');check('visible but unfocused does not read the API',reads,hiddenReads);focus=true;pad.buttons[15].pressed=true;advance(25);
check('late focus without pageshow or focus event resumes one chain',frames.size+timers.size,1);check('held input on return is suppressed',actions,[]);
pad.buttons[15].pressed=false;advance(64);pad.buttons[15].pressed=true;advance(64);check('fresh press after return dispatches once',actions,['readerNext']);
focus=false;emit(win,'blur');focus=true;emit(doc,'focusin');check('document focus restores a missed window focus event',frames.size+timers.size,1);
hide();doc.hidden=false;emit(win,'pageshow');focus=true;advance(25);check('pageshow preceding focus also recovers',frames.size+timers.size,1);
emit(doc,'visibilitychange');emit(win,'focus');emit(win,'pageshow');check('repeated resume events leave exactly one chain',frames.size+timers.size,1);
focus=false;emit(win,'blur');const blurReads=reads;advance(10000);check('ordinary window blur does not poll or probe',[frames.size,timers.size,reads-blurReads],[0,0,0]);
doc.hidden=false;emit(doc,'visibilitychange');for(let i=0;i<8;i++)advance(5000);check('unfocused foreground probe is bounded',[timers.size,reads-blurReads],[0,0]);
focus=true;emit(doc,'pointerdown');check('user interaction can restore focus after bounded probe expires',frames.size+timers.size,1);
denied=true;advance(64);check('one temporary API exception retains known connection',api.status().connected,1);check('temporary API exception uses one recovery timer',timers.size,1);denied=false;advance(300);check('temporary API failure recovers without connection event',[frames.size+timers.size,api.status().error],[1,'']);
hide();doc.hidden=false;emit(doc,'visibilitychange');const stale=[...timers.values()][0]?.fn;doc.hidden=true;emit(doc,'visibilitychange');focus=true;stale?.();check('hidden return cancels stale foreground callback',[frames.size,timers.size],[0,0]);
doc.hidden=false;focus=false;emit(win,'pageshow');api.dispose();focus=true;advance(10000);check('dispose cancels resume probe',[frames.size,timers.size],[0,0]);
delete globalThis.document;
const report={pass:'v1024-gamepad-resume-pass',before,checks,failed:checks.filter(c=>!c.passed).length};console.log(JSON.stringify(report));if(!process.argv.includes('--observe'))assert.equal(report.failed,0);

// iPad visibility-only resume regressions run in the existing release suite.
if(!before)await import('./v1222-ipad-gamepad-resume-smoke.mjs');
