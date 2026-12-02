'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createDiskCacheJanitorService}=require('../../server/services/disk-cache-janitor-service');
const {createMetadataCoverService}=require('../../server/services/metadata-cover-service');
const {createResourceScheduler}=require('../../server/services/resource-scheduler');
const Module=require('node:module'),load=Module._load;
let decoder='real';
try {require.resolve('iconv-lite');require.resolve('jschardet');} catch {
  decoder='utf8-fixture-stub';
  Module._load=function(request,parent,isMain){if(request==='./text-decoder-service'&&/library-content-fingerprint-service\.js$/.test(String(parent?.filename||'')))return {decodeTextBuffer:b=>({text:b.toString('utf8'),encoding:'utf8'})};return load.call(this,request,parent,isMain);};
}
const {createLibraryContentFingerprintService}=require('../../server/services/library-content-fingerprint-service');Module._load=load;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'v1222-background-'));
  const original={statfs:fs.promises.statfs,lstat:fs.promises.lstat,opendir:fs.promises.opendir};
  let service,janitor;
  try {
    const scheduler=createResourceScheduler({sample:()=>({availableBytes:1024**3,heapUsed:100,heapLimit:1000}),eventLoop:()=>({active:0,idle:100})});
    service=createLibraryContentFingerprintService({cachePath:path.join(root,'fingerprint.json'),libraryService:{safeJoinUnderLibrary:p=>path.join(root,p)},resourceScheduler:scheduler,backgroundWalkerEnabled:false});
    const archives=Array.from({length:80000},(_,i)=>({id:'archive'+i,singlePath:`archive-${i}.cbz`}));
    archives[79999]={id:'text',singlePath:'last.txt'};
    let visited=0;const hold=scheduler.track('reader');
    for(let i=0;i<400;i++){
      const result=service.requestLibrary(archives,{limit:8});
      assert(result.scanned<=256);visited+=result.scanned;
      if(result.queued){assert.equal(result.cursor,visited%archives.length);break;}
    }
    assert(visited>=80000&&visited<80256);assert.equal(service.getStatus().queueLength,1);
    const books=Array.from({length:128},(_,i)=>({id:'b'+i,singlePath:`b${i}.txt`}));
    assert.equal(service.requestLibrary(books,{limit:128}).queued,128);
    assert.equal(service.getStatus().metrics.pumpScheduled,1);assert.equal(service.getStatus().metrics.pumpCoalesced,128);
    await delay(30);assert.equal(scheduler.getStatus().classes.fingerprint.deferred,1);
    await service.stop();hold();assert.equal(scheduler.getStatus().background,0);
    let coldReads=0;
    const cold=createLibraryContentFingerprintService({cachePath:path.join(root,'cold.json'),libraryService:{getLibraryActivityStatus:()=>({usingCachedCatalog:false}),getLibraryCached:()=>{coldReads++;throw Error('cold read');}},backgroundWalkerStartDelayMs:120000});
    try {cold.runBackgroundWalkerOnce();assert.equal(coldReads,0);assert.equal(cold.getStatus().backgroundWalkerTelemetry.lastSkipReason,'catalog-unavailable');} finally {await cold.stop();}
    const coverDir=path.join(root,'covers');fs.mkdirSync(coverDir);
    let refChecks=0;const fresh=Array.from({length:100},(_,i)=>path.join(coverDir,(i+1).toString(16).padStart(64,'0')+'.png'));
    for(const file of fresh)fs.writeFileSync(file,'cache');
    const old=path.join(coverDir,'f'.repeat(64)+'.png');fs.writeFileSync(old,'cache');fs.utimesSync(old,1,1);
    const cover=createMetadataCoverService({coverDir,transport:{fetchProvider:async()=>{throw Error('unused')}},thumbnailEnabled:false,isAssetReferenced:()=>{refChecks++;return false;},minOrphanAgeMs:60000});
    try{const pruned=await cover.pruneCache('test');assert.equal(pruned.scanned,101);assert.equal(pruned.eligibleCandidates,1);assert.equal(pruned.deleted,1);assert.equal(refChecks,2);assert(fresh.every(f=>fs.existsSync(f)));}finally{await cover.stop();}
    const cache=path.join(root,'cache');fs.mkdirSync(cache);const MiB=1024**2;
    for(let i=0;i<64;i++){const f=path.join(cache,String(i).padStart(3,'0')+'.json');fs.closeSync(fs.openSync(f,'w'));fs.truncateSync(f,MiB);}
    // Synthetic filesystem capacity, actual file traversal and unlink.
    let statfsCalls=0,opens=0;fs.promises.statfs=async()=>{statfsCalls++;return {bsize:MiB,blocks:1000,bavail:50,bfree:50};};
    fs.promises.opendir=async(...args)=>{opens++;return original.opendir(...args);};
    janitor=createDiskCacheJanitorService({dataDir:root,cacheDirs:[{label:'cache',dir:cache}],usagePct:90,targetUsagePct:80,minFreeMb:0,targetFreeMb:0,minFileAgeMs:0,maxDeletePerRun:64,resourceScheduler:scheduler});
    const result=await janitor.pruneOnceAsync();const autoOpens=opens,autoStatfsCalls=statfsCalls;assert.equal(result.lastResult.deletedFiles,64);assert.equal(statfsCalls,6);assert.equal(opens,1);assert.equal(result.cacheFiles,0);assert.equal(result.metrics.summaryScans,0);assert.equal(result.metrics.reusedScanSummaries,1);
    // Healthy/foreground transitions must not remove anything from a partial scan.
    for(let i=0;i<80;i++)fs.writeFileSync(path.join(cache,`${i}.json`),'cache');
    let foregroundRelease,filesSeen=0;
    fs.promises.lstat=async(f,...args)=>{if(path.dirname(String(f))===cache&&++filesSeen===10)foregroundRelease=scheduler.track('reader');return original.lstat(f,...args);};
    const interrupted=await janitor.pruneOnceAsync();assert.equal(interrupted.lastResult.reason,'foreground-or-stop');assert.equal(fs.readdirSync(cache).length,80);foregroundRelease();fs.promises.lstat=original.lstat;
    // A manual prune retains full diagnostics refresh and skips external symlink roots.
    const outside=path.join(root,'outside');fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'keep'),'outside');
    const link=path.join(root,'link');fs.symlinkSync(outside,link,'dir');
    const guard=createDiskCacheJanitorService({dataDir:root,cacheDirs:[{label:'link',dir:link}],minFileAgeMs:0});
    try{const forced=await guard.pruneOnceAsync(true);assert.equal(forced.lastResult.deletedFiles,0);assert(fs.existsSync(path.join(outside,'keep')));assert.equal(forced.metrics.summaryScans,1);}finally{await guard.stop();}
    console.log(JSON.stringify({pass:'v1222-server-background-smoke',decoder,libraryRows:visited,maxRowsPerCall:256,queuedJobs:129,pumpScheduled:1,pumpCoalesced:128,blockedAdmissionCalls:1,actualCacheFilesDeleted:64,statfsCalls:autoStatfsCalls,automaticDirectoryOpens:autoOpens,automaticSecondSummaryScan:false,coldCatalogReads:coldReads,freshCoversPreserved:100,coverReferenceChecks:refChecks,foregroundInterrupted:true,manualSummary:true,symlinkRootProtected:true}));
  }finally{Object.assign(fs.promises,original);await service?.stop();await janitor?.stop();fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
