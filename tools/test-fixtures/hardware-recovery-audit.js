'use strict';
const assert=require('node:assert/strict');
module.exports=async function audit(page,recoveryId){
 const checks=[],check=(name,actual,expected)=>{assert.deepEqual(actual,expected,name);checks.push(name);};
 const settle=()=>page.evaluate(()=>window.__qaFrames(12));
 const input=(binding,down)=>page.evaluate(([b,d])=>window.__qaInput(b,d),[binding,down]);
 const saved=await page.evaluate(()=>structuredClone(window.TxtReaderRebuild.state.current.novel));
 // Return an empty API snapshot without emitting any connection or focus event.
 await page.evaluate(()=>{window.__qaPadMissing=true;});await settle();
 check('temporary API invisibility does not flash disconnected',await page.evaluate(()=>window.TxtReaderRebuild.hardwareInput.status().connected),1);
 await page.evaluate(()=>{window.__qaPadMissing=false;});
 // A read counter, rather than a fixed sleep, establishes recovery.
 await page.evaluate(()=>{window.__qaRecoveryReadBaseline=window.__qaPadReads;});
 await page.waitForFunction(()=>window.__qaPadReads>window.__qaRecoveryReadBaseline+2);await settle();
 let top=await page.evaluate(()=>window.TxtReaderRebuild.els.reader.scrollTop);
 await input('axis:0:+',true);await input('axis:0:+',false);await page.waitForFunction(t=>window.TxtReaderRebuild.els.reader.scrollTop>t+20,top);
 check('fresh reader action works after an empty snapshot without reconnect event',true,true);
 let release,seen;const gate=new Promise(r=>release=r),requested=new Promise(r=>seen=r);
 const pattern='**/api/novels/'+encodeURIComponent(recoveryId)+'/content?*';
 const handler=async route=>{seen();await gate;await route.continue();};await page.route(pattern,handler);
 try{
  await page.evaluate(id=>{const a=window.TxtReaderRebuild;window.__qaReaderOpen=a.reader.openNovel({...a.state.current.novel,id},{chunk:1,ratio:0});},recoveryId);
  await Promise.race([requested,new Promise((_,reject)=>setTimeout(()=>reject(Error('delayed content was not requested')),10000))]);
  check('reader is locked while actual content response is pending',await page.evaluate(()=>window.TxtReaderRebuild.state.hardwareReaderOpening>0),true);
  const reads=await page.evaluate(()=>window.__qaPadReads);
  const pendingTop=await page.evaluate(()=>window.TxtReaderRebuild.els.reader.scrollTop);
  await input('axis:0:+',true);await page.keyboard.press('n');await input('button:10',true);await settle();
  check('pending content performs no gamepad polling reads',await page.evaluate(()=>window.__qaPadReads),reads);
  check('pending content also blocks keyboard movement of the previous text',Math.abs(await page.evaluate(()=>window.TxtReaderRebuild.els.reader.scrollTop)-pendingTop)<2,true);
  release();await page.evaluate(()=>window.__qaReaderOpen);await settle();
  check('reader input unlocks after content commits',await page.evaluate(()=>window.TxtReaderRebuild.state.hardwareReaderOpening),0);
  check('requested novel commits successfully',await page.evaluate(()=>window.TxtReaderRebuild.state.current.novel.id),recoveryId);
  top=await page.evaluate(()=>window.TxtReaderRebuild.els.reader.scrollTop);await settle();
  check('held inputs do not replay after loading',Math.abs(await page.evaluate(()=>window.TxtReaderRebuild.els.reader.scrollTop)-top)<2,true);
  await input('axis:0:+',false);await input('button:10',false);await input('axis:0:+',true);await input('axis:0:+',false);
  await page.waitForFunction(t=>window.TxtReaderRebuild.els.reader.scrollTop>t+20,top);check('fresh input works after the delayed content load',true,true);
 }finally{release();await page.unroute(pattern,handler);}
 await page.evaluate(async novel=>{const a=window.TxtReaderRebuild;await a.reader.openNovel(novel,{chunk:1,ratio:0});a.els.reader.focus();},saved);await settle();
 return{checks:checks.length,names:checks,failed:0};
};
