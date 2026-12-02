'use strict';
const assert=require('node:assert/strict');
module.exports=async(page,observe=false)=>{
 const checks=[],check=(name,actual,expected)=>{let passed=true;try{assert.deepEqual(actual,expected);}catch{passed=false;}checks.push({name,actual,expected,passed});if(!observe)assert(passed,name+': '+JSON.stringify({actual,expected}));};
 const saved=await page.evaluate(()=>structuredClone(window.TxtReaderRebuild.state.prefs));
 const settle=()=>page.evaluate(()=>window.__qaFrames());
 const prompts=()=>page.locator('[data-ui-dialog-prompts-pass]').count();
 const cancel=()=>page.evaluate(()=>document.querySelectorAll('[data-ui-dialog-prompts-pass] .secondary').forEach(n=>n.click()));
 const reopen=async(kind='keyboard')=>{await cancel();await page.evaluate(()=>window.TxtReaderRebuild.closeLayer('shortcutOverlay','shortcutPanel'));await settle();await page.locator('#reader-shortcut-btn').click();await page.locator('#hardware-'+kind+'-tab').click();};
 const restore=()=>page.evaluate(p=>{const a=window.TxtReaderRebuild;a.state.prefs=structuredClone(p);a.hardwareInput.refresh();},saved);
 for(const[kind,id]of[['keyboard','reset-shortcut-btn'],['gamepad','gamepad-reset']]){
  await reopen(kind);await page.locator('[data-'+(kind==='keyboard'?'shortcut':'gamepad')+'-action="readerNext"]').first().click();await page.locator('#'+id).click();await cancel();await settle();check(kind+' cancelled reset clears its waiting indicator',await page.locator('#'+(kind==='keyboard'?'shortcut-list':'gamepad-mapping-list')+' .recording').count(),0);check(kind+' cancelled reset releases capture',await page.evaluate(()=>!!window.TxtReaderRebuild.state.hardwareRecording),false);
  await reopen(kind);await page.evaluate(id=>{const b=document.getElementById(id);b.dispatchEvent(new MouseEvent('click',{bubbles:true}));b.dispatchEvent(new MouseEvent('click',{bubbles:true}));},id);await settle();check(kind+' repeated reset opens only one confirmation',await prompts(),1);await cancel();
  await page.locator('#'+id).click();await page.evaluate(()=>window.TxtReaderRebuild.closeLayer('shortcutOverlay','shortcutPanel'));await settle();check(kind+' reset confirmation closes with its editor',await prompts(),0);await cancel();
 }
 await reopen();await page.locator('[data-shortcut-action="readerNext"]').first().click();await page.keyboard.press('t');check('keyboard conflict prompt opens',await prompts(),1);await page.evaluate(()=>window.TxtReaderRebuild.closeLayer('shortcutOverlay','shortcutPanel'));await settle();check('keyboard conflict confirmation closes with its editor',await prompts(),0);await cancel();
 await reopen('gamepad');await page.locator('[data-gamepad-action="readerNext"]').first().click();await page.evaluate(()=>window.__qaInput('button:3',true));await page.evaluate(()=>window.__qaInput('button:3',false));check('pad conflict prompt opens',await prompts(),1);await page.evaluate(()=>window.TxtReaderRebuild.closeLayer('shortcutOverlay','shortcutPanel'));await settle();check('pad conflict confirmation closes with its editor',await prompts(),0);await cancel();
 for(const[kind,key]of[['keyboard','api'],['keyboard','state'],['gamepad','api'],['gamepad','state']]){
  await restore();await reopen(kind);const before=await page.evaluate(kind=>structuredClone(kind==='keyboard'?window.TxtReaderRebuild.state.prefs.shortcuts.readerNext:window.TxtReaderRebuild.state.prefs.gamepad.mappings.readerNext),kind);
  await page.locator('[data-'+(kind==='keyboard'?'shortcut':'gamepad')+'-action="readerNext"]').first().click();await settle();
  await page.evaluate(key=>{const a=window.TxtReaderRebuild;window.__editorOriginal=a[key];a[key]=key==='api'?{...a.api}:{...a.state,prefs:structuredClone(a.state.prefs)};},key);
  try{if(kind==='keyboard')await page.keyboard.press('x');else{await page.evaluate(()=>window.__qaInput('button:31',true));await page.evaluate(()=>window.__qaInput('button:31',false));}check(kind+' capture rejects replaced '+key,await page.evaluate(kind=>kind==='keyboard'?window.TxtReaderRebuild.state.prefs.shortcuts.readerNext:window.TxtReaderRebuild.state.prefs.gamepad.mappings.readerNext,kind),before);}
  finally{await page.evaluate(key=>{window.TxtReaderRebuild[key]=window.__editorOriginal;delete window.__editorOriginal;},key);await restore();}
 }
 for(const[kind,key]of[['keyboard','api'],['gamepad','state']]){
  await restore();await reopen(kind);await page.evaluate(kind=>{const p=window.TxtReaderRebuild.state.prefs;if(kind==='keyboard')p.shortcuts.readerNext=['N'];else p.gamepad.mappings.readerNext=['button:31'];},kind);
  await page.locator('#'+(kind==='keyboard'?'reset-shortcut-btn':'gamepad-reset')).click();await page.evaluate(key=>{const a=window.TxtReaderRebuild;window.__editorOriginal=a[key];a[key]=key==='api'?{...a.api}:{...a.state,prefs:structuredClone(a.state.prefs)};},key);
  try{await page.locator('[data-ui-dialog-prompts-pass] .primary').click();await settle();check(kind+' reset rejects replaced '+key,await page.evaluate(kind=>kind==='keyboard'?window.TxtReaderRebuild.state.prefs.shortcuts.readerNext:window.TxtReaderRebuild.state.prefs.gamepad.mappings.readerNext,kind),kind==='keyboard'?['N']:['button:31']);}finally{await page.evaluate(key=>{window.TxtReaderRebuild[key]=window.__editorOriginal;delete window.__editorOriginal;},key);}
 }
 for(const kind of['keyboard','gamepad']){await restore();await reopen(kind);await page.locator('[data-'+(kind==='keyboard'?'shortcut':'gamepad')+'-action="readerNext"]').first().click();await page.evaluate(()=>document.dispatchEvent(new Event('txt-reader:user-access-updated')));check(kind+' capture survives unchanged access notification',await page.evaluate(()=>!!window.TxtReaderRebuild.state.hardwareRecording),true);}
 await restore();await reopen();return{checks,failed:checks.filter(c=>!c.passed).length};
};
