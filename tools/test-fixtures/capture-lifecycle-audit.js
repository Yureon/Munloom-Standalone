'use strict';
const assert=require('node:assert/strict');
module.exports=async function audit(page,observe=false){
 const checks=[],check=(name,actual,expected)=>{let passed=true;try{assert.deepEqual(actual,expected);}catch{passed=false;}checks.push({name,actual,expected,passed});if(!observe)assert(passed,name+': '+JSON.stringify({actual,expected}));};
 const settle=()=>page.evaluate(()=>window.__qaFrames());
 const saved=await page.evaluate(()=>structuredClone(window.TxtReaderRebuild.state.prefs));
 const reopen=async()=>{await page.locator('#close-shortcut-btn').click();await page.locator('#reader-shortcut-btn').click();await settle();};
 await page.locator('[data-shortcut-action="readerNext"]').first().click();
 const idle=await page.evaluate(async()=>{
  const a=window.TxtReaderRebuild,entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src;
  const {bindGamepadSettings}=await import(new URL('./features/settings/gamepad-settings.mjs',entry));
  const controller=bindGamepadSettings(a,{on:()=>{}});let count=0;const original=a.hardwareInput.reconcile;a.hardwareInput.reconcile=()=>{count++;return original();};
  try{controller.close();controller.close();controller.dispose();return{recording:a.state.hardwareRecording,reconciles:count};}finally{a.hardwareInput.reconcile=original;}
 });
 check('idle gamepad cleanup cannot clear keyboard capture',idle.recording,true);check('repeated idle cleanup does not reconcile input',idle.reconciles,0);
 await page.keyboard.press('Escape');
 await page.locator('[data-shortcut-action="readerNext"]').first().click();
 await page.evaluate(()=>window.TxtReaderRebuild.state.prefs.shortcuts.readerNext=['Z','ArrowDown']);await page.keyboard.press('x');
 check('keyboard capture cannot overwrite a mapping changed after capture began',await page.evaluate(()=>window.TxtReaderRebuild.state.prefs.shortcuts.readerNext),['Z','ArrowDown']);
 check('stale keyboard capture is cancelled',await page.evaluate(()=>window.TxtReaderRebuild.state.hardwareRecording),false);
 await page.evaluate(p=>window.TxtReaderRebuild.state.prefs.shortcuts=p.shortcuts,saved);await reopen();await page.locator('#hardware-gamepad-tab').click();await page.locator('#gamepad-enabled').check();
 await page.locator('[data-gamepad-action="readerNext"]').first().click();await settle();
 await page.evaluate(()=>{const a=window.TxtReaderRebuild;a.state.prefs.gamepad.mappings.readerNext=['button:22'];a.hardwareInput.refresh();});
 await page.evaluate(()=>window.__qaInput('button:23',true));await page.evaluate(()=>window.__qaInput('button:23',false));
 check('gamepad capture cannot overwrite a mapping changed after capture began',await page.evaluate(()=>window.TxtReaderRebuild.state.prefs.gamepad.mappings.readerNext),['button:22']);
 check('stale gamepad capture is cancelled',await page.evaluate(()=>window.TxtReaderRebuild.state.hardwareRecording),false);
 await page.evaluate(()=>{window.__qaCaptureTimers=[];window.__qaNativeSetTimeout=window.setTimeout;window.setTimeout=function(fn,delay,...args){if(delay===30000)window.__qaCaptureTimers.push(fn);return window.__qaNativeSetTimeout(fn,delay,...args);};});
 try{
  await page.locator('[data-gamepad-action="readerNext"]').first().click();await page.locator('#gamepad-cancel').click();
  await page.locator('[data-gamepad-action="readerPrev"]').first().click();await settle();await page.evaluate(()=>window.__qaCaptureTimers[0]());
  check('an obsolete capture timeout cannot cancel newer capture',await page.evaluate(()=>window.TxtReaderRebuild.state.hardwareRecording),true);
  await page.evaluate(()=>window.__qaInput('button:24',true));await page.evaluate(()=>window.__qaInput('button:24',false));
  check('newer gamepad capture still accepts its input',await page.evaluate(()=>window.TxtReaderRebuild.state.prefs.gamepad.mappings.readerPrev),['button:24']);
 }finally{await page.evaluate(()=>{window.setTimeout=window.__qaNativeSetTimeout;delete window.__qaNativeSetTimeout;});}
 await page.locator('#hardware-keyboard-tab').click();await page.locator('[data-shortcut-action="readerNext"]').first().click();await page.keyboard.press('Escape');
 check('keyboard cancellation releases the shared recording flag',await page.evaluate(()=>window.TxtReaderRebuild.state.hardwareRecording),false);
 await page.evaluate(p=>{const a=window.TxtReaderRebuild;a.state.prefs=structuredClone(p);a.hardwareInput.refresh();},saved);await reopen();
 return{checks,failed:checks.filter(c=>!c.passed).length};
};
