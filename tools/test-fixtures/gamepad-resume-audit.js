'use strict';
const assert=require('node:assert/strict');
module.exports=async page=>{
 const checks=[],check=(name,actual,expected)=>{assert.deepEqual(actual,expected,name);checks.push(name);};
 await page.evaluate(async()=>{
  const a=window.TxtReaderRebuild;a.state.prefs.gamepad.enabled=true;a.state.prefs.tapAnim=false;
  a.state.prefs.readerReadingMode='scroll';(await import(new URL('./features/settings/appearance-runtime.mjs',Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src))).applyRuntimePrefs(a);
  a.els.reader.tabIndex=-1;a.els.reader.focus();window.__resumeActions=[];
  (await import(new URL('./features/hardware-input.mjs',Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src))).installHardwareInput(a,id=>{window.__resumeActions.push(id);return a.dispatchHardwareAction(id);});
  window.__resumeFocus=true;window.__resumeHidden=false;
  Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>window.__resumeFocus});
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__resumeHidden});
 });
 const evalState=()=>page.evaluate(()=>({actions:[...window.__resumeActions],reads:window.__qaPadReads,top:window.TxtReaderRebuild.els.reader.scrollTop,status:window.TxtReaderRebuild.hardwareInput.status()}));
 const hide=()=>page.evaluate(()=>{window.__resumeFocus=false;dispatchEvent(new Event('blur'));window.__resumeHidden=true;document.dispatchEvent(new Event('visibilitychange'));dispatchEvent(new Event('pagehide'));});
 await hide();const start=await evalState();await page.waitForTimeout(180);check('background performs no Gamepad API reads',(await evalState()).reads,start.reads);
 await page.evaluate(()=>{window.__resumeHidden=false;document.dispatchEvent(new Event('visibilitychange'));window.__qaPad.buttons[15]={pressed:true,value:1};});
 await page.waitForTimeout(50);check('visible unfocused page performs no Gamepad API reads',(await evalState()).reads,start.reads);
 await page.evaluate(()=>window.__resumeFocus=true);await page.waitForFunction(()=>window.__qaPadReads>0&&window.TxtReaderRebuild.hardwareInput.status().connected===1);await page.waitForTimeout(350);
 const resumed=await evalState();check('late focus recovers polling without window focus or pageshow',resumed.reads>start.reads,true);check('held return button is not dispatched',resumed.actions,[]);
 await page.evaluate(()=>window.__qaInput('button:15',false));await page.evaluate(()=>window.__qaInput('button:15',true));await page.waitForFunction(()=>window.__resumeActions.length===1);check('fresh return press dispatches once',(await evalState()).actions,['readerNext']);await page.waitForFunction(top=>window.TxtReaderRebuild.els.reader.scrollTop>top+20,start.top);check('fresh press actually moves the reader',(await evalState()).top>start.top+20,true);
 await page.evaluate(()=>window.__qaInput('button:15',false));await page.evaluate(()=>{window.__resumeFocus=false;dispatchEvent(new Event('blur'));window.__resumeFocus=true;document.dispatchEvent(new Event('focusin'));});
 const focusReads=(await evalState()).reads;await page.waitForTimeout(160);check('document focusin restarts reading without window focus',(await evalState()).reads>focusReads,true);
 await hide();await page.evaluate(()=>{window.__resumeHidden=false;dispatchEvent(new Event('pageshow'));});await page.waitForTimeout(40);await page.evaluate(()=>window.__resumeFocus=true);await page.waitForTimeout(300);await page.evaluate(()=>window.__qaInput('button:15',true));check('pageshow before focus supports a new press',(await evalState()).actions,['readerNext','readerNext']);await page.evaluate(()=>window.__qaInput('button:15',false));
 await page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));dispatchEvent(new Event('focus'));dispatchEvent(new Event('pageshow'));});await page.evaluate(()=>window.__qaInput('button:15',true));await page.waitForTimeout(250);check('duplicate foreground events do not duplicate actions',(await evalState()).actions,['readerNext','readerNext','readerNext']);
 await hide();const stop=await evalState();await page.waitForTimeout(150);check('second background suspends polling again',(await evalState()).reads,stop.reads);
 await page.evaluate(()=>{window.TxtReaderRebuild.hardwareInput.dispose();delete document.hasFocus;delete document.hidden;});
 return{checks:checks.length,names:checks,failed:0};
};
