'use strict';
const assert=require('node:assert/strict');
module.exports=async function audit(page,observe=false){
 const checks=[];
 const check=(name,actual,expected)=>{let passed=true;try{assert.deepEqual(actual,expected);}catch{passed=false;}checks.push({name,actual,expected,passed});};
 const settle=()=>page.evaluate(()=>window.__qaFrames());
 const restore=async()=>page.evaluate(async()=>{
  const a=window.TxtReaderRebuild,entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src;
  const store=await import(new URL('./core/storage.mjs',entry));store.setStorageScope(window.__auditScope);
  a.state.prefs.shortcuts=JSON.parse(window.__auditMap);
 });
 await page.locator('#hardware-keyboard-tab').click();
 await page.evaluate(async()=>{const entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src,store=await import(new URL('./core/storage.mjs',entry));window.__auditScope=store.getStorageScope();window.__auditMap=JSON.stringify(window.TxtReaderRebuild.state.prefs.shortcuts);});
 await page.locator('[data-shortcut-action="settingsOpen"]').click();await page.keyboard.press('n');await page.locator('.ui-dialog-overlay.open').waitFor({state:'visible'});
 await page.evaluate(async()=>{const entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src;const store=await import(new URL('./core/storage.mjs',entry));store.setStorageScope('reader-audit-temp');});
 await page.getByRole('button',{name:'재할당',exact:true}).click();await settle();
 check('keyboard reassignment cannot write after account-scope change',await page.evaluate(()=>JSON.stringify(window.TxtReaderRebuild.state.prefs.shortcuts)),await page.evaluate(()=>window.__auditMap));
 await restore();
 await page.locator('#reset-shortcut-btn').click();await page.evaluate(async()=>{const entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src;const store=await import(new URL('./core/storage.mjs',entry));store.setStorageScope('reader-audit-temp');});
 await page.getByRole('button',{name:'기본값으로 초기화',exact:true}).click();await settle();
 check('keyboard reset cannot write after account-scope change',await page.evaluate(()=>JSON.stringify(window.TxtReaderRebuild.state.prefs.shortcuts)),await page.evaluate(()=>window.__auditMap));
 await restore();
 await page.locator('#reset-shortcut-btn').click();await page.getByRole('button',{name:'기본값으로 초기화',exact:true}).click();await settle();
 const obsoleteUndo=await page.locator('.toast-actionable .toast-action-btn').last().elementHandle();
 await page.locator('[data-shortcut-action="readerNext"]').first().click();await page.keyboard.press('x');
 await page.locator('#close-shortcut-btn').click();await page.locator('#settings-close').click();
 if(obsoleteUndo){
  check('obsolete reset undo is no longer offered',await obsoleteUndo.evaluate(button=>button.closest('.toast').classList.contains('show')),false);
  // Exercise a queued click even after the obsolete toast has begun disappearing.
  await obsoleteUndo.evaluate(button=>button.click());
 }
 await settle();
 check('old reset undo cannot overwrite a newer key mapping',await page.evaluate(()=>window.TxtReaderRebuild.state.prefs.shortcuts.readerNext),['X','ArrowDown']);
 await restore();
 await page.evaluate(()=>window.TxtReaderRebuild.openReaderSettings());await page.locator('#settings-tab-function').click();await page.locator('#reader-shortcut-btn').click();
 await page.evaluate(()=>{window.__auditKeyboardWrites=0;window.__auditObserver=new MutationObserver(records=>{window.__auditKeyboardWrites+=records.length;});window.__auditObserver.observe(document.querySelector('#shortcut-list'),{childList:true,subtree:true});});
 await page.locator('#hardware-gamepad-tab').click();await settle();
 check('switch to gamepad does not rebuild hidden keyboard rows',await page.evaluate(()=>window.__auditKeyboardWrites),0);
 await page.evaluate(()=>window.__auditObserver.disconnect());
 await page.evaluate(()=>{window.__auditGamepadWrites=0;window.__auditObserver=new MutationObserver(records=>{window.__auditGamepadWrites+=records.length;});window.__auditObserver.observe(document.querySelector('#gamepad-mapping-list'),{childList:true,subtree:true});window.dispatchEvent(new Event('blur'));});await settle();
 check('blur without recording does not rebuild gamepad rows',await page.evaluate(()=>window.__auditGamepadWrites),0);
 await page.evaluate(()=>{window.__auditObserver.disconnect();window.dispatchEvent(new Event('focus'));});await settle();
 await page.evaluate(async()=>{const a=window.TxtReaderRebuild;window.__auditPadMap=a.state.prefs.gamepad;const next=structuredClone(a.state.prefs.gamepad);for(const id of ['uiNext','uiPrev','uiActivate','uiBack','uiIncrease','uiDecrease'])next.mappings[id]=[];a.state.prefs.gamepad=next;const entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src;(await import(new URL('./features/settings/appearance-runtime.mjs',entry))).applyRuntimePrefs(a);});
 const before=await page.evaluate(()=>window.__qaPadReads);await page.evaluate(()=>window.__qaFrames(12));
 check('open editor without capture performs no gamepad polling',await page.evaluate(before=>window.__qaPadReads-before,before),0);
 const refreshes=await page.evaluate(async()=>{
  const a=window.TxtReaderRebuild,entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src;
  const module=await import(new URL('./features/settings/appearance-runtime.mjs',entry));let count=0;const original=a.hardwareInput.refresh;
  a.hardwareInput.refresh=function(){count++;return original.call(this);};
  try{for(let i=0;i<3;i++){a.state.prefs.gamepad=JSON.parse(JSON.stringify(a.state.prefs.gamepad));module.applyRuntimePrefs(a);}return count;}finally{a.hardwareInput.refresh=original;}
 });
 check('equivalent hydrated gamepad settings do not restart input',refreshes,0);
 await page.evaluate(()=>{const a=window.TxtReaderRebuild;a.state.prefs.gamepad=window.__auditPadMap;a.hardwareInput.refresh();delete window.__auditPadMap;});
 const result={mode:observe?'observe':'assert',checks,failed:checks.filter(c=>!c.passed).length};if(!observe)assert.equal(result.failed,0,JSON.stringify(result));return result;
};
