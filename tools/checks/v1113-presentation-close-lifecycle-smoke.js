'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(process.env.QA_PROJECT_ROOT||path.join(__dirname,'../..'));
const{createLibraryVariantPresentationAsyncCoordinator}=require(path.join(root,'server/services/library-variant-presentation-async-coordinator'));
const{createLibraryVariantPresentationManager}=require(path.join(root,'server/services/library-variant-presentation-manager'));
const tick=()=>new Promise(r=>setImmediate(r)),delay=ms=>new Promise(r=>setTimeout(r,ms));
const defer=()=>{let resolve;return{promise:new Promise(r=>resolve=r),resolve:value=>resolve(value)}};
const settled=p=>Promise.resolve(p).then(()=>({accepted:true}),e=>({accepted:false,code:e.code}));
function coordinatorFixture({holdPrepare=false}={}){
 const work=defer(),prepare=defer();let prepared=0,finalized=0,closes=0;
 const coordinator=createLibraryVariantPresentationAsyncCoordinator({asyncBuilder:{build:()=>work.promise,getStatus:()=>({}),close:async()=>{closes++}},getCurrentRevisions:()=>({metadataRevision:1}),tryReusable:()=>null,prepare:async()=>{prepared++;if(holdPrepare)await prepare.promise},finalize:()=>{finalized++;return{items:[]}}});
 return{coordinator,work,prepare,counts:()=>({prepared,finalized,closes}),complete:()=>work.resolve({value:{items:[]},topology:{},enriched:[]})};
}
(async()=>{
 const observed={};
 {
  const f=coordinatorFixture(),outcome=settled(f.coordinator.get([{id:'a'}]));await f.coordinator.close();f.complete();observed.closedBuild={...await outcome,...f.counts()};await f.coordinator.close();observed.closedBuild.closesAfterSecond=f.counts().closes;
 }
 {
  const f=coordinatorFixture({holdPrepare:true}),outcome=settled(f.coordinator.get([{id:'a'}]));f.complete();await tick();await f.coordinator.close();f.prepare.resolve();observed.closedPrepare={...await outcome,...f.counts()};
 }
 let queued=0;
 const manager=createLibraryVariantPresentationManager({enrichNovel:n=>({...n,enriched:true}),getMetadataRevision:()=>1,libraryContentFingerprintService:{getRevision:()=>1,getCached:()=>null,requestLibrary:rows=>{queued+=rows.length}},variantWorkerCount:1,libraryFingerprintEntryDelayMs:1000});
 const source=Array.from({length:100},(_,i)=>({id:'book-'+i,title:'Book '+i,singlePath:i+'.txt'}));
 try{await manager.getVariantPresentationAsync(source);await manager.close();observed.closedAsync=await settled(manager.getVariantPresentationAsync(source));try{manager.getVariantPresentation(source);observed.closedSync={accepted:true}}catch(e){observed.closedSync={accepted:false,code:e.code}}await delay(1150);observed.fingerprintRowsAfterClose=queued;}finally{await manager.close()}
 let normalCalls=0,normalRows=0,allEnriched=false,normalRevision=1;
 const normal=createLibraryVariantPresentationManager({enrichNovel:n=>({...n,enriched:true,generation:normalRevision}),getMetadataRevision:()=>normalRevision,libraryContentFingerprintService:{getRevision:()=>1,getCached:()=>null,requestLibrary:rows=>{normalCalls++;normalRows+=rows.length;allEnriched=rows.every(n=>n.enriched===true&&n.generation===2)}},variantWorkerCount:1,libraryFingerprintEntryDelayMs:1000});
 try{await normal.getVariantPresentationAsync(source);await normal.getVariantPresentationAsync(source);normalRevision=2;await normal.getVariantPresentationAsync(source);await delay(1150);assert.equal(source.length,100);observed.normal={calls:normalCalls,rows:normalRows,allEnriched};}finally{await normal.close()}
 const flushing=defer(),flushStarted=defer(),warmSource=[{id:'warm',title:'Warm',singlePath:'warm.txt'}];
 const warm=createLibraryVariantPresentationManager({libraryService:{getLibraryCachedAsync:async()=>warmSource,getLibraryCached:()=>warmSource,flushDurableCatalogCache:async()=>{flushStarted.resolve();await flushing.promise;return true}},variantWorkerCount:1});
 try{const outcome=settled(warm.prepareLibraryPresentation());await flushStarted.promise;await warm.close();flushing.resolve();observed.closedWarm=await outcome;observed.closedWarm.phase=warm.getPreparationStatus().phase;}finally{flushing.resolve();await warm.close()}
 console.log(JSON.stringify({pass:'v1113-presentation-close-lifecycle',observe:process.argv.includes('--observe'),realWorker:true,observed}));
 if(!process.argv.includes('--observe')){for(const key of ['closedBuild','closedPrepare','closedAsync','closedSync','closedWarm'])assert.equal(observed[key].accepted,false,key+' must reject closed work');assert.equal(observed.closedBuild.prepared,0);assert.equal(observed.closedBuild.finalized,0);assert.equal(observed.closedBuild.closesAfterSecond,1);assert.equal(observed.closedPrepare.prepared,1,'already-started persistence may finish');assert.equal(observed.closedPrepare.finalized,0);assert.equal(observed.fingerprintRowsAfterClose,0);assert.deepEqual(observed.normal,{calls:1,rows:100,allEnriched:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
