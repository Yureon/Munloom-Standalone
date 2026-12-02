'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const sourceRoot=process.env.TXT_READER_TEST_SOURCE_ROOT||path.resolve(__dirname,'../..');
const {createMetadataProviderCollectionCoordinator}=require(path.join(sourceRoot,'server/services/metadata-provider-collection-coordinator'));
const {createCandidateCoverCache}=require(path.join(sourceRoot,'server/services/metadata-candidate-cover-cache'));
const {createMetadataCoverService}=require(path.join(sourceRoot,'server/services/metadata-cover-service'));
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};}
function contextFor(controller){return{signal:controller.signal,update(){},assertNotCancelled(){if(controller.signal.aborted)throw controller.signal.reason;}};}
async function searchCase(cancel){
 const controller=new AbortController(),ready=deferred(),pending=deferred();let applies=0,rejected=false;
 const candidate={id:'candidate',providerId:'fixture',data:{title:'Example',author:'Writer'}},provider={id:'fixture',name:'Fixture',enabled:true,adapter:{buildSearchRequests:()=>[]}};
 const coordinator=createMetadataProviderCollectionCoordinator({store:{listCandidatesForNovel:()=>[candidate]},transport:{},coverService:{},
  effectiveProviderSettings:()=>({requestIntervalMs:1}),getEnabledProvider:()=>provider,listProviders:()=>[provider],runtimeProvider:()=>provider,providerDescriptor:()=>provider,
  selectAutoApplyCandidate:(_novel,items)=>items.length?{candidate}:null,hasCachedCandidateCover:()=>false,
  hydrateCompatibleCoverCandidate:async()=>{ready.resolve();await pending.promise;},
  autoApplyBestCandidate:async()=>{applies++;return{candidate};}
 });
 const operation=coordinator.processSearchJob({novel:{id:'work',title:'Example'}},contextFor(controller));
 await ready.promise;if(cancel)controller.abort();pending.resolve();
 try{await operation;}catch(error){if(error.name!=='AbortError')throw error;rejected=true;}
 return{applies,rejected};
}
async function candidateCase(cancel){
 const controller=new AbortController(),ready=deferred(),pending=deferred();let updates=0,flushes=0,rejected=false;
 const candidate={id:'cover-candidate',sourceUrl:'https://fixture.invalid/book',data:{coverRemoteUrl:'https://fixture.invalid/cover'}};
 const cache=createCandidateCoverCache({store:{updateCandidateCover:()=>{updates++;return candidate;},flush:async()=>{flushes++;}},coverService:{cacheRemoteCover:async()=>{ready.resolve();await pending.promise;return{assetId:'asset'};},releaseAssetLeaseDurably:async()=>{}},logger:{warn(){}}});
 const operation=cache({id:'fixture'},candidate,contextFor(controller));await ready.promise;if(cancel)controller.abort();pending.resolve();
 try{await operation;}catch(error){if(error.name!=='AbortError')throw error;rejected=true;}
 return{updates,flushes,rejected};
}
async function detailCase(mode,cancel){
 const controller=new AbortController(),ready=deferred(),pending=deferred();let saves=0,applies=0,rejected=false;
 const data={title:'Example',author:'Writer'},candidate={id:'detail-candidate',providerId:'fixture',data};
 const provider={id:'fixture',name:'Fixture',enabled:true,adapter:{
  buildSearchRequests:()=>[{url:'https://fixture.invalid/search'}],
  parseSearchResults:()=>[{remoteId:'1',sourceUrl:'https://fixture.invalid/detail',title:'Example',matchScore:1,inlineMetadata:data}],
  shouldEnrichInlineMetadata:()=>true,buildDetailRequests:()=>[{url:'https://fixture.invalid/detail'}],
  isDetailUrl:()=>true,parseDetail:()=>data
 }};
 const coordinator=createMetadataProviderCollectionCoordinator({
  store:{saveCandidate:()=>{saves++;return candidate;},listCandidatesForNovel:()=>[],getAppliedForNovel:()=>null,applyCandidate:()=>{applies++;return{};}},
  transport:{fetchProvider:async(_provider,url)=>{
   if(mode==='inline-fallback'&&url.endsWith('/detail')){ready.resolve();await pending.promise;if(cancel)throw controller.signal.reason;}
   return{body:'fixture',finalUrl:url};
  }},
  playwrightService:{releasePageScope:async()=>{if(mode==='direct-release'){ready.resolve();await pending.promise;}}},coverService:{},
  effectiveProviderSettings:()=>({requestIntervalMs:1}),getEnabledProvider:()=>provider,listProviders:()=>[provider],runtimeProvider:()=>provider,providerDescriptor:()=>provider,
  resolveRuntimeDirectMetadataTarget:()=>({providerId:'fixture',canonicalUrl:'https://fixture.invalid/detail',remoteId:'1'}),
  selectAutoApplyCandidate:()=>null,buildAutoCompositionPlan:()=>null,
  autoApplyBestCandidate:async()=>null,hasCachedCandidateCover:()=>true
 });
 const job={novel:{id:'work',title:'Example'},targetUrl:'https://fixture.invalid/detail'};
 const operation=mode==='direct-release'?coordinator.collectDirect(job,contextFor(controller)):coordinator.processSearchJob(job,contextFor(controller));
 await ready.promise;if(cancel)controller.abort();pending.resolve();
 try{await operation;}catch(error){if(error.name!=='AbortError')throw error;rejected=true;}
 return{saves,applies,rejected};
}
async function serviceCase(mode){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'v1109-cover-cancel-')),controller=new AbortController();let transports=0,browsers=0,rejected=false;
 const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
 if(mode==='pre')controller.abort();
 const service=createMetadataCoverService({coverDir:root,logger:{warn(){}},transport:{fetchProvider:async()=>{transports++;
   if(mode==='error'){controller.abort();throw controller.signal.reason;}
   if(mode==='late'||mode==='invalid-cancel')controller.abort();
   return{body:mode==='normal-fallback'||mode==='invalid-cancel'?Buffer.from('login'):png,contentType:'image/png'};
  }},playwrightService:{canFetch:()=>true,fetchProviderBinary:async()=>{browsers++;return{body:png,contentType:'image/png',pass:'v749-novelpia-authenticated-cover-fetch-pass'};}}});
 try{
  try{await service.cacheRemoteCover({id:'builtin-novelpia'},'https://fixture.invalid/cover',{signal:controller.signal});}
  catch(error){if(error.name!=='AbortError')throw error;rejected=true;}
  await service.stop();const files=fs.readdirSync(root).filter(name=>/\.(png|jpg|webp)$/.test(name)).length;
  return{mode,transports,browsers,files,rejected};
 }finally{await service.stop();fs.rmSync(root,{recursive:true,force:true});}
}
(async()=>{
 const result={search:{normal:await searchCase(false),cancelled:await searchCase(true)},candidate:{normal:await candidateCase(false),cancelled:await candidateCase(true)},details:{},cover:[]};
 for(const mode of ['inline-fallback','direct-release'])result.details[mode]={normal:await detailCase(mode,false),cancelled:await detailCase(mode,true)};
 for(const mode of ['pre','error','late','invalid-cancel','normal-fallback'])result.cover.push(await serviceCase(mode));
 console.log('metadata-cancel-results',JSON.stringify(result));
 assert.deepEqual(result.search.normal,{applies:1,rejected:false});assert.deepEqual(result.search.cancelled,{applies:0,rejected:true});
 assert.deepEqual(result.candidate.normal,{updates:1,flushes:1,rejected:false});assert.deepEqual(result.candidate.cancelled,{updates:0,flushes:0,rejected:true});
 for(const [mode,row] of Object.entries(result.details)){assert.equal(row.normal.saves,1,mode);assert(!row.normal.rejected,mode);assert.deepEqual(row.cancelled,{saves:0,applies:0,rejected:true},mode);}
 for(const row of result.cover){if(row.mode==='normal-fallback'){assert.equal(row.browsers,1);assert.equal(row.files,1);assert(!row.rejected);}else{assert(row.rejected,row.mode);assert.equal(row.browsers,0,row.mode);assert.equal(row.files,0,row.mode);if(row.mode==='pre')assert.equal(row.transports,0);}}
 console.log(JSON.stringify({pass:'v1109-metadata-cancel-boundaries',result,externalNetwork:false}));
})().catch(error=>{console.error(error);process.exitCode=1;});
