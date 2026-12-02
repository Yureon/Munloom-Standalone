#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createNativeImageEngine}=require('../../server/services/native-image-engine');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
  assert.equal(process.platform,'linux','RSS qualification requires Linux');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'v1181-budget-'));
  const workerPath=path.join(root,'worker.js');
  fs.writeFileSync(workerPath,`let hold;process.on('message',m=>{if(m.kind==='hog'){hold=Buffer.alloc(160*1024*1024,0x6f);setTimeout(()=>process.send({id:m.id,data:hold.subarray(0,8),rss:process.memoryUsage().rss}),3000);}else process.send({id:m.id,data:Buffer.alloc(8),rss:process.memoryUsage().rss});});`);
  process.env.IMAGE_NATIVE_ENGINE='sharp';
  const e=createNativeImageEngine({workerPath,rssLimit:96*1024*1024,sampleMs:20,idleMs:200});
  const req={kind:'small',data:Buffer.alloc(8),maxOutputBytes:8};
  try{
    assert(await e.render(req,2000));const before=e.getStatus().rssSamples;await sleep(100);assert.equal(e.getStatus().rssSamples,before,'no idle sampling');
    assert.equal(await e.render({...req,kind:'hog'},5000),null);const s=e.getStatus();assert.equal(s.memoryAborts,1);assert.equal(s.timeout,0);assert(s.peakWorkerRss>96*1024*1024);assert(s.rssSamples>0);assert(s.backoff);assert(!e.available());assert.equal(await e.render(req,2000),null);assert.equal(e.getStatus().starts,1);
    for(let i=0;i<100&&e.getStatus().retiring;i++)await sleep(20);assert(!e.getStatus().retiring,'child exit');assert(!e.getStatus().running);assert.equal(await e.render({...req,maxOutputBytes:NaN},2000),null);console.log(JSON.stringify({pass:'v1181-native-image-budget-smoke',...e.getStatus()},null,2));
  }finally{e.stop();fs.rmSync(root,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
