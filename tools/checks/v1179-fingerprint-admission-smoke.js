'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createResourceScheduler}=require('../../server/services/resource-scheduler');
// Use real decoder if dependencies are installed; otherwise explicitly limit the
// fixture to UTF-8 and stub only decoding, not filesystem, queue or scheduler.
let decoder='real';const Module=require('node:module'),load=Module._load;
try{require.resolve('iconv-lite');require.resolve('jschardet');}catch{decoder='utf8-fixture-stub';Module._load=function(request,parent,isMain){if(request==='./text-decoder-service'&&/library-content-fingerprint-service\.js$/.test(String(parent?.filename||'')))return {decodeTextBuffer:b=>({text:b.toString('utf8'),encoding:'utf8'})};return load.call(this,request,parent,isMain);};}
const {createLibraryContentFingerprintService}=require('../../server/services/library-content-fingerprint-service');Module._load=load;
const delay=ms=>new Promise(r=>setTimeout(r,ms));const wait=async(check)=>{const end=Date.now()+8000;while(!check()){assert(Date.now()<end,'timeout');await delay(20);}};
(async()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'v1179-fingerprint-'));const scheduler=createResourceScheduler({sample:()=>({availableBytes:1024**3,heapUsed:100,heapLimit:1000}),eventLoop:()=>({active:0,idle:100})});
const books=[0,1,2].map(i=>({id:'b'+i,singlePath:`book-${i}.txt`}));for(const book of books)fs.writeFileSync(path.join(root,book.singlePath),'테스트 문장 '.repeat(800));
const service=createLibraryContentFingerprintService({cachePath:path.join(root,'cache.json'),libraryService:{safeJoinUnderLibrary:p=>path.join(root,p)},resourceScheduler:scheduler,backgroundWalkerEnabled:false,concurrency:1,logger:{warn(){}}});
const reader=scheduler.track('reader');try{assert(service.request(books[0],{priority:'low'}));assert(service.request(books[1],{priority:'low'}));await wait(()=>scheduler.getStatus().classes.fingerprint.deferred>0);assert.equal(service.getStatus().queueLength,2);assert.equal(service.getStatus().metrics.completed,0);
// First queued item must be promotable even while admission is blocked.
assert.equal(service.request(books[0],{priority:'interactive'}),false);await wait(()=>service.getStatus().metrics.completed===1);assert.equal(service.getStatus().queueLength,1);assert.equal(service.getStatus().metrics.priorityPromotions,1);reader();await wait(()=>service.getStatus().metrics.completed===2);
const hold=scheduler.track('reader');assert(service.request(books[2],{priority:'low'}));await wait(()=>service.getStatus().queueLength===1);await service.stop();hold();assert.equal(scheduler.getStatus().background,0);assert.equal(scheduler.getStatus().foreground,0);assert.equal(service.getStatus().metrics.completed,2);console.log(JSON.stringify({pass:'v1179-fingerprint-admission-smoke',decoder,completed:2,deferred: scheduler.getStatus().classes.fingerprint.deferred,promotion:true,shutdown:true}));
}finally{reader();await service.stop();fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
