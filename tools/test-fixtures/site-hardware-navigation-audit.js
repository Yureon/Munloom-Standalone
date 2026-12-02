'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
module.exports=async function audit(page){
 const checks=[],check=(name,actual,expected)=>{assert.deepEqual(actual,expected,name);checks.push(name);};
 const originalUrl=page.url(),prefs=await page.evaluate(()=>structuredClone(window.TxtReaderRebuild.state.prefs));
 const settle=()=>page.evaluate(()=>window.__qaFrames());
 const input=async(binding,down)=>page.evaluate(([binding,down])=>window.__qaInput(binding,down),[binding,down]);
 const action=async (id,navigates=false)=>{const binding=await page.evaluate(id=>window.TxtReaderRebuild.state.prefs.gamepad.mappings[id][0],id);assert(binding,'missing navigation binding '+id);try{await input(binding,true);await input(binding,false);}catch(error){if(!navigates || !/Execution context was destroyed/.test(error.message))throw error;}};
 async function seek(selector,method='pad'){
  const seen=[];
  for(let i=0;i<120;i++){
   if(await page.evaluate(s=>document.activeElement?.matches(s),selector))return;
   seen.push(await page.evaluate(()=>document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName));
   if(method==='pad')await action('uiNext');else await page.keyboard.press('Tab');
  }
  const details=await page.evaluate(s=>({target:Array.from(document.querySelectorAll(s)).map(n=>({tag:n.tagName,tab:n.tabIndex,disabled:n.disabled,hidden:n.closest('[hidden],[inert],[aria-hidden="true"]')?.outerHTML.slice(0,200),rects:n.getClientRects().length})),body:document.body.className,recording:window.TxtReaderRebuild.state.hardwareRecording,gamepad:window.TxtReaderRebuild.state.prefs.gamepad}),selector);
  throw Error('Could not reach '+selector+' via '+method+' '+JSON.stringify({seen,details}));
 }
 // Exercise the retained linear UI mapping explicitly. Spatial library mapping
 // has its own default/profile/browser contract in v1061.
 await page.evaluate(()=>{const a=window.TxtReaderRebuild;a.state.prefs.gamepad={...a.state.prefs.gamepad,libraryMappings:Object.fromEntries(Object.keys(a.state.prefs.gamepad.libraryMappings).map(id=>[id,[]]))};a.hardwareInput.refresh();});
 // The earlier reader mapping intentionally claimed axis 0. Keep it; use a spare button for adjustments.
 await page.evaluate(()=>{const a=window.TxtReaderRebuild;a.state.prefs.gamepad=structuredClone(a.state.prefs.gamepad);a.state.prefs.gamepad.mappings.uiIncrease=['button:40'];a.state.prefs.gamepad.mappings.uiDecrease=['button:41'];a.hardwareInput.refresh();});
 await action('uiBack');check('gamepad back closes only the child editor',await page.locator('#shortcut-panel').evaluate(n=>n.classList.contains('open')),false);
 check('parent settings stays open',await page.locator('#settings-panel').isVisible(),true);
 await action('uiBack');await page.locator('#settings-panel').waitFor({state:'hidden'});check('gamepad back closes reader settings',await page.locator('#settings-panel').isVisible(),false);
 await page.keyboard.press(',');await page.locator('#settings-panel').waitFor({state:'visible'});await settle();
 await seek('#settings-close','keyboard');await page.keyboard.press('Enter');await page.locator('#settings-panel').waitFor({state:'hidden'});check('keyboard opens and closes reader settings without pointer',await page.locator('#settings-panel').isVisible(),false);
 // Open by a mapped pad action, then reach and activate a real settings tab.
 await action('settingsOpen');await page.locator('#settings-panel').waitFor({state:'visible'});await settle();
 await seek('#settings-tab-viewer');await action('uiActivate');await settle();
 await seek('#lh-slider');const before=Number(await page.locator('#lh-slider').inputValue());
 await action('uiIncrease');const up=Number(await page.locator('#lh-slider').inputValue());check('pad adjusts a real settings slider',up,Math.min(3.5,Math.round((before+.1)*10)/10));
 await action('uiDecrease');check('pad decreases the same slider',Number(await page.locator('#lh-slider').inputValue()),before);
 const focused=await page.evaluate(()=>document.activeElement.id);await action('uiPrev');check('pad moves to previous control',await page.evaluate(id=>document.activeElement.id!==id,focused),true);
 await action('uiNext');check('pad can return to the slider',await page.evaluate(()=>document.activeElement.id),focused);
 // Reader actions must remain blocked behind settings even while UI navigation polls.
 const top=await page.evaluate(()=>window.TxtReaderRebuild.els.reader.scrollTop);await input('axis:0:+',true);await input('axis:0:+',false);
 check('reader movement stays blocked behind the settings dialog',await page.evaluate(()=>window.TxtReaderRebuild.els.reader.scrollTop),top);
 await action('uiBack');await settle();
 // Save the working navigation map before visiting the actual library entry.
 await page.evaluate(async()=>{const a=window.TxtReaderRebuild;await a.api.putDevice({prefs:{gamepad:a.state.prefs.gamepad}});});
 await page.goto(new URL('/library.html',originalUrl).href);await page.waitForFunction(()=>window.__TXT_READER_REBUILD_BOOT_OK__ && window.TxtReaderRebuild?.isLibraryProfile);
 await page.locator('.library-shelf-open-btn').first().waitFor({state:'visible'});
 await seek('#library-settings-page-btn');await action('uiActivate');await page.waitForFunction(()=>document.body.classList.contains('settings-page-active'));
 check('gamepad opens library settings',true,true);
 await seek('#settings-tab-function');await action('uiActivate');await seek('#open-shortcut-btn');await action('uiActivate');await page.locator('#shortcut-panel').waitFor({state:'visible'});check('library shortcut category opens the editor',true,true);await action('uiBack');await settle();if(await page.locator('#settings-mobile-back').isVisible())await page.locator('#settings-mobile-back').click();
 await seek('#settings-tab-general');await action('uiActivate');await seek('#site-language-trigger');await action('uiActivate');await settle();await seek('[data-site-language-value="en"]');await action('uiActivate');check('gamepad selects a custom language option',await page.evaluate(()=>window.TxtReaderRebuild.state.prefs.siteLanguage),'en');
 await seek('#site-language-trigger');await action('uiActivate');await settle();await seek('[data-site-language-value="ko"]');await action('uiActivate');check('gamepad can return language selection to Korean',await page.evaluate(()=>window.TxtReaderRebuild.state.prefs.siteLanguage),'ko');
 await action('uiBack');await page.waitForFunction(()=>!document.body.classList.contains('settings-page-active'));check('gamepad closes library settings',true,true);
 await seek('#library-filter-trigger');await action('uiActivate');check('gamepad opens a library filter disclosure',await page.locator('#library-filter-popover').evaluate(n=>n.open),true);
 await action('uiBack');check('gamepad back closes a filter disclosure',await page.locator('#library-filter-popover').evaluate(n=>n.open),false);
 await seek('#library-display-trigger');await action('uiActivate');await seek('#library-card-size');const density=await page.locator('#library-card-size').inputValue();await action('uiIncrease');check('gamepad adjusts the card size slider',await page.locator('#library-card-size').inputValue()!==density,true);await action('uiDecrease');check('gamepad restores the card size slider value',await page.locator('#library-card-size').inputValue(),density);await action('uiBack');
 await seek('.library-shelf-open-btn');await action('uiActivate',true);await page.waitForURL(/\/(site|mobile)(?:-rebuild-v\d+)?\.html/);await page.waitForFunction(()=>window.__TXT_READER_REBUILD_BOOT_OK__ && window.TxtReaderRebuild?.state.current);
 check('gamepad selects a library book and opens the reader',true,true);
 await page.goto(new URL('/library.html',originalUrl).href);await page.waitForFunction(()=>window.__TXT_READER_REBUILD_BOOT_OK__ && window.TxtReaderRebuild?.isLibraryProfile);await page.locator('.library-shelf-open-btn').first().waitFor({state:'visible'});
 await seek('.library-shelf-open-btn','keyboard');await page.keyboard.press('Enter');await page.waitForURL(/\/(site|mobile)(?:-rebuild-v\d+)?\.html/);await page.waitForFunction(()=>window.__TXT_READER_REBUILD_BOOT_OK__ && window.TxtReaderRebuild?.state.current);check('keyboard selects a library book without pointer',true,true);
 // Back to the fixture reader, preserve the previously tested mapping and editor entry.
 await page.goto(originalUrl);await page.waitForFunction(()=>window.__TXT_READER_REBUILD_BOOT_OK__ && window.TxtReaderRebuild?.state.current);
 await page.evaluate(async prefs=>{
  const a=window.TxtReaderRebuild,entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src;
  a.state.prefs.gamepad=prefs.gamepad;a.state.prefs.shortcuts=prefs.shortcuts;
  (await import(new URL('./state/app-state.mjs',entry))).persistPrefs(a.state);(await import(new URL('./features/settings/appearance-runtime.mjs',entry))).applyRuntimePrefs(a);await a.api.putDevice({prefs:{gamepad:prefs.gamepad}});
 },prefs);
 if(await page.locator('#settings-btn').isVisible())await page.locator('#settings-btn').click();else{await page.locator('#reader-toolbar-menu-btn').click();await page.locator('.control-toolbar-menu [data-source-id="settings-btn"]').click();}await page.locator('#settings-tab-function').click();await page.locator('#reader-shortcut-btn').click();await page.locator('#hardware-gamepad-tab').click();
 // Test all bundled language dictionaries in the live editor, including dynamic navigation rows.
 const languages=await page.evaluate(()=>window.TxtReaderRebuild.api.get('/api/site-languages'));
 let localized=0;
 for(const language of languages.languages){
  const expected=await page.evaluate(async id=>{
   const a=window.TxtReaderRebuild,payload=await a.api.get('/api/site-languages?selected='+encodeURIComponent(id));a.state.siteLanguages=payload.languages;
   a.state.prefs.siteLanguage='site:'+id;
   const entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src;
   (await import(new URL('./features/settings/appearance-runtime.mjs',entry))).applyRuntimePrefs(a);
   const map=payload.languages.find(p=>p.id===id).map;return{title:map['키보드·게임패드 설정'],next:map['다음 항목']};
  },language.id);await settle();
  check('localized editor title '+language.id,(await page.locator('#shortcut-title').textContent()).trim(),expected.title);
  check('localized navigation row '+language.id,(await page.locator('#gamepad-mapping-list [role="group"]').filter({has:page.locator('[data-gamepad-add="uiNext"]')}).locator('.sc-label').textContent()).trim(),expected.next);localized++;
  if(process.env.QA_SCREENSHOT_DIR && ['ar','de','vi','zh-cn'].includes(language.id)){fs.mkdirSync(process.env.QA_SCREENSHOT_DIR,{recursive:true});await page.locator('[data-gamepad-add="uiNext"]').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(process.env.QA_SCREENSHOT_DIR,`navigation-${language.id}-${page.viewportSize().width}.png`)});}
 }
 check('all bundled language packs render in the editor',localized,23);
 await page.evaluate(async()=>{const a=window.TxtReaderRebuild;a.state.prefs.siteLanguage='ko';const entry=Array.from(document.scripts).find(s=>/\/scripts\/rebuild\/(site|mobile)\./.test(s.src)).src;(await import(new URL('./features/settings/appearance-runtime.mjs',entry))).applyRuntimePrefs(a);});await settle();
 return{checks:checks.length,names:checks,localizedLanguages:localized,failed:0};
};
