'use strict';
const assert=require('node:assert/strict');
module.exports=async function audit(page){
 const checks=[],check=(name,actual,expected)=>{assert.deepEqual(actual,expected,name);checks.push(name);};
 const settle=()=>page.evaluate(()=>window.__qaFrames(12));
 await page.evaluate(()=>window.TxtReaderRebuild.els.reader.focus());await page.keyboard.press('/');await page.locator('#nsearch-panel').waitFor({state:'visible'});
 await page.locator('#nsearch-input').press('m');await page.locator('#nsearch-input').fill('문단');
 const runBounds=await page.locator('#nsearch-run').boundingBox();await page.mouse.move(runBounds.x+runBounds.width/2,runBounds.y+runBounds.height/2);await page.mouse.down();
 check('pointer press keeps the search input focused until click delivery',await page.evaluate(()=>document.activeElement===window.TxtReaderRebuild.els.nsearchInput),true);
 await page.mouse.up();
 try{await page.waitForFunction(()=>{const s=window.TxtReaderRebuild.state.search;return !s.running && s.results.length>5;});}
 catch(error){console.error('search-fixture-state',JSON.stringify(await page.evaluate(()=>{const a=window.TxtReaderRebuild,s=a.state.search;return{query:s.query,running:s.running,results:s.results.length,status:a.els.nsearchStatus.textContent};})));throw error;}await settle();
 check('the first pointer click starts the entered search',await page.evaluate(()=>window.TxtReaderRebuild.state.search.query),'문단');
 const active=()=>page.evaluate(()=>window.TxtReaderRebuild.state.search.activeIndex);
 await page.locator('#nsearch-results').focus();const first=await active();await page.keyboard.press('ArrowDown');await settle();
 check('one result-container ArrowDown advances one result',await active(),first+1);
 await page.evaluate(()=>{const a=window.TxtReaderRebuild;window.__qaSearchJumps=0;window.__qaSearchJumpOriginal=a.reader.goSearchResult;a.reader.goSearchResult=(...args)=>{window.__qaSearchJumps++;return window.__qaSearchJumpOriginal(...args);};});
 try{
  await page.locator('.nsr-item[tabindex="0"]').focus();const row=await active();await page.keyboard.press('ArrowDown');await settle();
  check('row ArrowDown changes selection once',await active(),row+1);
  check('row selection does not also jump the underlying reader',await page.evaluate(()=>window.__qaSearchJumps),0);
  const current=await active();await page.keyboard.press('F3');await settle();check('search shortcut still advances once within the search dialog',await active(),current+1);
  check('explicit next-result shortcut jumps exactly once',await page.evaluate(()=>window.__qaSearchJumps),1);
 }finally{await page.evaluate(()=>{window.TxtReaderRebuild.reader.goSearchResult=window.__qaSearchJumpOriginal;delete window.__qaSearchJumpOriginal;});}
 await page.locator('#nsearch-close').click();if(await page.locator('#settings-btn').isVisible())await page.locator('#settings-btn').click();else{await page.locator('#reader-toolbar-menu-btn').click();await page.locator('.control-toolbar-menu [data-source-id="settings-btn"]').click();}await page.locator('#settings-tab-function').click();await page.locator('#reader-shortcut-btn').click();
 await page.locator('#hardware-keyboard-tab').click();await page.locator('#close-shortcut-btn').focus();await page.keyboard.press('/');await settle();
 check('search key cannot open search above the shortcut editor',await page.locator('#nsearch-panel').isVisible(),false);
 check('shortcut editor remains the active dialog',await page.locator('#shortcut-panel').evaluate(n=>n.classList.contains('open') && !n.closest('[inert]')),true);
 await page.locator('#close-shortcut-btn').click();await page.locator('#settings-close').click();await settle();await page.evaluate(()=>window.TxtReaderRebuild.els.reader.focus());
 return{checks:checks.length,names:checks,failed:0};
};
