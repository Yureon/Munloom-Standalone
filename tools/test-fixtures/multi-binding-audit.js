'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
module.exports=async function audit(page){
 const checks=[],check=(name,actual,expected)=>{assert.deepEqual(actual,expected,name);checks.push(name);};
 const saved=await page.evaluate(()=>{const p=window.TxtReaderRebuild.state.prefs;return{shortcuts:p.shortcuts,gamepad:p.gamepad};});
 const keys=()=>page.evaluate(()=>window.TxtReaderRebuild.state.prefs.shortcuts.readerNext);
 const pads=()=>page.evaluate(()=>window.TxtReaderRebuild.state.prefs.gamepad.mappings.readerNext);
 const settle=()=>page.evaluate(()=>window.__qaFrames());
 const keyAdd=async(id,key)=>{await page.locator(`[data-shortcut-add="${id}"]`).click();await page.keyboard.press(key);};
 const padEdit=async(id,input,index=-1)=>{await page.locator(index<0?`[data-gamepad-add="${id}"]`:`[data-gamepad-action="${id}"][data-gamepad-index="${index}"]`).click();await settle();await page.evaluate(input=>window.__qaInput(input,true),input);};
 const release=input=>page.evaluate(input=>window.__qaInput(input,false),input);
 await page.locator('#hardware-keyboard-tab').click();
 const keyRemove=page.locator('[data-shortcut-remove="readerNext"]').first();
 check('removal starts as an inline ellipsis',await keyRemove.textContent(),'⋯');
 await keyRemove.focus();await page.keyboard.press('Enter');check('keyboard can reveal the red removal icon',await keyRemove.getAttribute('aria-pressed'),'true');
 await page.keyboard.press('Escape');check('Escape cancels removal and keeps the editor open',await page.locator('#shortcut-panel').evaluate(n=>n.classList.contains('open')) && await keyRemove.getAttribute('aria-pressed')==='false',true);
 const target=await keyRemove.boundingBox();check('removal keeps a touch target of at least 44 pixels',target.width>=44 && target.height>=44,true);
 for(const key of ['j','l',...Array.from({length:10},(_,i)=>String(i)),'Shift+Equal'])await keyAdd('readerNext',key);
 const added=[...saved.shortcuts.readerNext,'J','L',...Array.from({length:10},(_,i)=>String(i)),'Shift+Plus'];
 check('many keys append without replacing earlier keys',await keys(),added);
 await keyAdd('readerNext','j');check('duplicate addition does not create a row or replace another key',await keys(),added);
 await page.locator(`[data-shortcut-action="readerNext"][data-shortcut-index="${saved.shortcuts.readerNext.length}"]`).click();await page.keyboard.press('k');
 const edited=added.map(k=>k==='J'?'K':k);check('edit affects only the chosen key',await keys(),edited);
 await keyAdd('readerPrev','k');await page.getByRole('button',{name:'취소',exact:true}).click();await settle();await page.keyboard.press('Escape');
 check('cancelling multi-key conflict preserves both actions',await keys(),edited);
 await keyAdd('readerPrev','k');await page.getByRole('button',{name:'재할당',exact:true}).click();await settle();
 check('reassign moves only conflicting key',await keys(),edited.filter(k=>k!=='K'));
 check('reassign preserves other destination keys',await page.evaluate(()=>window.TxtReaderRebuild.state.prefs.shortcuts.readerPrev),[...saved.shortcuts.readerPrev,'K']);
 await page.locator(`[data-shortcut-remove="readerNext"][data-shortcut-index="${saved.shortcuts.readerNext.length}"]`).click();await page.locator(`[data-shortcut-remove="readerNext"][data-shortcut-index="${saved.shortcuts.readerNext.length}"]`).click();
 check('remove affects only one binding',await keys(),edited.filter(k=>!['K','L'].includes(k)));
 await page.locator('#hardware-gamepad-tab').click();
 for(let n=20;n<=31;n++){await padEdit('readerNext','button:'+n);await release('button:'+n);}
 const padAdded=[...saved.gamepad.mappings.readerNext,...Array.from({length:12},(_,i)=>'button:'+(20+i))];
 check('many gamepad aliases append without replacing earlier inputs',await pads(),padAdded);
 await padEdit('readerNext','button:20');await release('button:20');check('duplicate gamepad alias is ignored',await pads(),padAdded);
 await padEdit('readerNext','button:32',saved.gamepad.mappings.readerNext.length);await release('button:32');
 const padEdited=padAdded.map(k=>k==='button:20'?'button:32':k);check('editing one pad alias retains all others',await pads(),padEdited);
 await padEdit('readerPrev','button:32');await page.getByRole('button',{name:'취소',exact:true}).click();await release('button:32');
 check('cancel gamepad conflict retains source aliases',await pads(),padEdited);
 await padEdit('readerPrev','button:32');await page.getByRole('button',{name:'재할당',exact:true}).click();await release('button:32');
 check('gamepad reassignment moves one input only',await pads(),padEdited.filter(k=>k!=='button:32'));
 check('gamepad reassignment retains destination aliases',await page.evaluate(()=>window.TxtReaderRebuild.state.prefs.gamepad.mappings.readerPrev),[...saved.gamepad.mappings.readerPrev,'button:32']);
 await page.locator(`[data-gamepad-remove="readerNext"][data-gamepad-index="${saved.gamepad.mappings.readerNext.length}"]`).click();await page.locator(`[data-gamepad-remove="readerNext"][data-gamepad-index="${saved.gamepad.mappings.readerNext.length}"]`).click();
 check('gamepad removal affects one alias',await pads(),padEdited.filter(k=>!['button:32','button:21'].includes(k)));
 const dimensions=page.viewportSize();
 if(process.env.QA_SCREENSHOT_DIR){fs.mkdirSync(process.env.QA_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.QA_SCREENSHOT_DIR,`multi-gamepad-${dimensions.width}.png`)});await page.locator('#hardware-keyboard-tab').click();await page.screenshot({path:path.join(process.env.QA_SCREENSHOT_DIR,`multi-keyboard-${dimensions.width}.png`)});}
 const overflow=await page.locator('#shortcut-panel').evaluate(n=>n.scrollWidth>n.clientWidth+1);check('many controls do not overflow the modal',overflow,false);
 await page.locator('#close-shortcut-btn').click();await page.locator('#settings-close').click();await settle();
 await page.evaluate(()=>{const a=window.TxtReaderRebuild;a.state.prefs.tapAnim=false;a.els.reader.tabIndex=-1;a.els.reader.focus();});
 const top=()=>page.evaluate(()=>window.TxtReaderRebuild.els.reader.scrollTop);
 for(const key of ['n','0','1','Shift+Equal']){const before=await top();await page.keyboard.press(key);await page.waitForFunction(top=>window.TxtReaderRebuild.els.reader.scrollTop>top+20,before);}
 check('multiple keyboard aliases move the reader',true,true);
 for(const binding of ['axis:0:+','button:22','button:23']){const before=await top();await page.evaluate(input=>window.__qaInput(input,true),binding);await page.waitForFunction(top=>window.TxtReaderRebuild.els.reader.scrollTop>top+20,before);await release(binding);}
 check('multiple gamepad aliases move the reader',true,true);
 const expected=await page.evaluate(async()=>{const a=window.TxtReaderRebuild,p=a.state.prefs;await a.api.putShared({viewerPrefs:{shortcuts:p.shortcuts}});await a.api.putDevice({prefs:{gamepad:p.gamepad}});return{shortcuts:p.shortcuts,gamepad:p.gamepad};});
 const remote=await page.evaluate(()=>window.TxtReaderRebuild.api.userState());check('shared keyboard arrays survive server round trip',remote.shared.viewerPrefs.shortcuts,expected.shortcuts);check('device gamepad arrays survive server round trip',remote.device.prefs.gamepad,expected.gamepad);
 await page.reload();await page.waitForFunction(()=>window.__TXT_READER_REBUILD_BOOT_OK__ && window.TxtReaderRebuild?.state.current);
 check('multiple aliases survive reload',await page.evaluate(()=>{const p=window.TxtReaderRebuild.state.prefs;return{shortcuts:p.shortcuts,gamepad:p.gamepad};}),expected);
 await page.evaluate(async saved=>{
  const a=window.TxtReaderRebuild,entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src;
  a.state.prefs.shortcuts=saved.shortcuts;a.state.prefs.gamepad=saved.gamepad;
  (await import(new URL('./state/app-state.mjs',entry))).persistPrefs(a.state);
  (await import(new URL('./features/settings/appearance-runtime.mjs',entry))).applyRuntimePrefs(a);
  await a.api.putShared({viewerPrefs:{shortcuts:saved.shortcuts}});await a.api.putDevice({prefs:{gamepad:saved.gamepad}});
 },saved);
 if(await page.locator('#settings-btn').isVisible())await page.locator('#settings-btn').click();else{await page.locator('#reader-toolbar-menu-btn').click();await page.locator('.control-toolbar-menu [data-source-id="settings-btn"]').click();}await page.locator('#settings-tab-function').click();await page.locator('#reader-shortcut-btn').click();await page.locator('#hardware-gamepad-tab').click();
 return{checks:checks.length,names:checks,failed:0};
};
