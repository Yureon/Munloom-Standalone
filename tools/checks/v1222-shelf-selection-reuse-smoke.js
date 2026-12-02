'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createNovelsShelfQueryHelpers}=require('../../server/routes/novels-shelf-query');
const {createNovelsShelfRuntime}=require('../../server/routes/novels-shelf-runtime');
const {createNovelsSerializers}=require('../../server/routes/novels-serializers');
const {createLibraryShelfSearchIndex}=require('../../server/services/library-shelf-search-index');
const {patchPresentationDisplayFields}=require('../../server/services/library-variant-presentation-topology-utils');
const {metadataProviderMatchesFilter,metadataProviderIdFromApplied}=require('../../server/services/metadata-filter-service');
const {stableHash}=require('../../server/utils/novels-route-http-utils');
const {buildShelfResponseCacheKey,prepareShelfJsonResponse}=require('../../server/routes/novels-shelf-response');
const serializers=createNovelsSerializers({});
const makeRows=n=>Array.from({length:n},(_,i)=>({id:`n-${i}`,title:`Book ${i}`,author:'Writer',categoryPath:'Fiction',tags:['old'],genres:['fantasy'],publicationStatus:'ongoing',metadata:{providerId:'novelpia'},modifiedAt:i,progressAliases:[`alias-${i}`]}));
const shared={favorites:['alias-0'],recents:[{novelId:'alias-1',ts:1}],userTags:['personal'],novelUserTags:{'n-1':['personal']}};
const stateRevisions={favorites:'fav',recents:'rec',tree:'tags',all:'all'};
let revision=1,collectionRevision=1,delta=null;
const getChanges=()=>delta;
const change=(fields,extra={})=>({novelIds:['n-0'],changedFields:fields,groupingSensitive:false,groupLocal:false,presenceChanged:false,...extra});
const journal=(fields,extra={},complete=true)=>{const fromRevision=revision++;delta={fromRevision,toRevision:revision,changes:[change(fields,extra)],complete};};
function harness(create=createNovelsShelfQueryHelpers,cacheEnabled=true){
 const runtime=createNovelsShelfRuntime({selectionSnapshotCacheMaxRefs:480000});let visits=0;
 const aliases=n=>{visits++;return [n.id,...(n.progressAliases||[])];};
 const helper=create({...serializers,indexedFacets:true,getMetadataChanges:getChanges,getMetadataCollectionState:n=>({failed:n.id==='n-0'&&collectionRevision===1,review:false}),getMetadataCollectionRevision:()=>collectionRevision,metadataProviderMatchesFilter,variantIdsForNovel:aliases,userTagsForNovel:(ctx,n)=>ctx.assignments[n.id]||[],createUserTagContext:()=>({definitions:new Map([['personal','personal']]),assignments:shared.novelUserTags}),getSharedStateForAuth:()=>shared,buildShelfStateRevisions:()=>stateRevisions,shelfSearchIndex:createLibraryShelfSearchIndex({getMetadataChanges:getChanges,invertedEnabled:false}),getShelfSelectionMembership:()=>({favoriteIds:new Set(shared.favorites),recentOrder:new Map([['alias-1',0]]),favoriteCount:1,recentCount:1}),stableHash,selectionSnapshotPass:'fixture',getShelfSelectionSnapshotCache:k=>cacheEnabled?runtime.getShelfSelectionSnapshotCache(k):null,setShelfSelectionSnapshotCache:(k,v)=>cacheEnabled&&runtime.setShelfSelectionSnapshotCache(k,v)});
 return {helper,runtime,visits:()=>visits};
}
const bundle=(scope='account-a',r=revision)=>({metadataRevision:r,fingerprintRevision:1,preferenceRevision:1,selectionScope:scope,snapshotRevision:`${scope}:${r}:${collectionRevision}`});
const get=(h,items,q={},b=bundle(),p={})=>h.helper.getOrBuildShelfSelectionSnapshot({items,metadataRevision:b.metadataRevision,fingerprintRevision:b.fingerprintRevision,preferenceRevision:b.preferenceRevision,...p},{},{...h.helper.normalizeShelfQuery(q)},{shared,stateRevisions,revisionBundle:b});
const ids=x=>x.selected.items.map(n=>n.id);
const parity=(actual,expected)=>{assert.deepEqual(ids(actual),ids(expected));assert.equal(actual.orderRevision,expected.orderRevision);assert.deepEqual(actual.selected.titleIndex,expected.selected.titleIndex);assert.equal(actual.selected.focusIndex,expected.selected.focusIndex);assert.equal(actual.selected.favoriteCount,expected.selected.favoriteCount);assert.equal(actual.selected.recentCount,expected.selected.recentCount);};
const large=makeRows(80000),h=harness();
const oldRoot=process.env.TXT_READER_QA_SELECTION_BASELINE_ROOT;
const baseline=oldRoot?harness(require(path.resolve(oldRoot,'server/routes/novels-shelf-query.js')).createNovelsShelfQueryHelpers):null;
const first=get(h,large),oldFirst=baseline&&get(baseline,large);
const visits=h.visits(),oldVisits=baseline?.visits();
patchPresentationDisplayFields(large[0],{...large[0],publicationYear:2026},['publicationYear']);journal(['publicationYear']);
const second=get(h,large);assert.equal(second.cacheHit,true);assert.strictEqual(second.selected,first.selected);assert.equal(h.visits()-visits,0);assert.equal(second.selected.items[0].publicationYear,2026);assert.equal(h.runtime.getCacheBudgetStatus().selectionSnapshot.entries,1);
const oldSecond=baseline&&get(baseline,large);if(baseline){assert.equal(oldSecond.cacheHit,false);parity(second,oldSecond);assert.equal(baseline.visits()-oldVisits,80000);}
// Bytes and ETags must still reflect the new revision, even when selection is reused.
const wire=(r)=>buildShelfResponseCacheKey({stableHash,authScope:'account-a',librarySignature:'sig',metadataRevision:r,normalizedQuery:{scope:'all'}});
assert.notEqual(wire(1),wire(2));const body={metadataRevision:2,items:[{id:second.selected.items[0].id,publicationYear:second.selected.items[0].publicationYear}],snapshotRevision:second.orderRevision};const prepared=prepareShelfJsonResponse(body,'W/"new"');assert.equal(JSON.parse(prepared.raw).items[0].publicationYear,2026);
const rows=makeRows(256),small=harness(),ref=harness(createNovelsShelfQueryHelpers,false);
let cases=0;
const queries=[{}, {search:'old'}, {search:'new'}, {tags:['old']},{excludedTags:['new']},{publicationStatuses:['ongoing']},{excludedPublicationStatuses:['complete']},{metadataProviderIds:['novelpia']},{metadataStatuses:['applied']},{authors:['Writer']},{scope:'favorites'},{scope:'recent',sort:'recent'},{sort:'random',randomSeed:'seed',focusNovelId:'alias-1'}];
// Each query has its own bounded cache so LRU eviction cannot masquerade as invalidation.
const helpers=queries.map(()=>harness());
const prime=()=>queries.map((q,i)=>get(helpers[i],rows,q));
function round(expectedHits){const got=queries.map((q,i)=>{const r=get(helpers[i],rows,q);parity(r,get(ref,rows,q));assert.equal(r.cacheHit,expectedHits[i],JSON.stringify(q));cases++;return r;});return got;}
prime();patchPresentationDisplayFields(rows[0],{...rows[0],tags:['new']},['tags']);journal(['tags']);round([true,false,false,false,false,true,true,false,false,true,true,true,true]);
patchPresentationDisplayFields(rows[0],{...rows[0],publicationStatus:'complete'},['publicationStatus']);journal(['publicationStatus']);round([true,true,true,true,true,false,false,false,false,true,true,true,true]);
patchPresentationDisplayFields(rows[0],{...rows[0],metadata:{providerId:'series'}},['$metadata']);journal(['$metadata']);round([true,true,true,true,true,true,true,false,false,true,true,true,true]);
// A stable generation without a complete journal cannot reuse membership.
journal(['publicationYear'],{},false);round(queries.map(()=>false));
journal(['unknown']);round(queries.map(()=>false));
journal(['cover'],{groupLocal:true});round(queries.map(()=>false));
journal(['title'],{groupingSensitive:true});round(queries.map(()=>false));
journal(['$metadata'],{presenceChanged:true});round(queries.map(()=>false));
const current=get(small,rows);assert(get(small,rows).cacheHit);assert(!get(small,rows.slice()).cacheHit);assert(!get(small,rows,{},bundle('account-b')).cacheHit);
const acl=rows.slice(0,5);const a=get(small,acl,{},bundle('restricted'));assert.equal(a.selected.items.length,5);assert(!get(small,rows,{},bundle('restricted')).cacheHit);
assert(!get(small,rows,{}, {...bundle(),selectionScope:'new-fingerprint',fingerprintRevision:2}).cacheHit);
const stale=get(small,rows,{},bundle(),{metadataRevision:revision-1});assert(!stale.cacheHit);assert.notEqual(stale.cacheKey,current.cacheKey);
const normal=get(small,rows,{},bundle());assert.equal(normal.metadataRevision,String(revision));
const c1=get(small,rows,{metadataStatuses:['failed']});assert.equal(c1.selected.items.length,1);collectionRevision++;const c2=get(small,rows,{metadataStatuses:['failed']});assert(!c2.cacheHit);assert.equal(c2.selected.items.length,0);
// Actual route helper: provider changes should adjust one contribution and preserve full-rebuild parity.
const source=fs.readFileSync(require.resolve('../../server/routes/novels-routes.js'),'utf8');
const routeCode=source.slice(source.indexOf('  function getShelfStaticFacetIndex(items) {'),source.indexOf('\n  function getShelfFacets(items, options = {}) {'));
function staticHarness(code){let derived=0;const deps={getMetadataRevision:()=>revision,shelfStaticFacetCache:new WeakMap(),metadataService:{getPresentationChangesSince:getChanges},deriveShelfFacets:item=>{derived++;return serializers.deriveShelfFacets(item,{userTags:null});},normalizeFacetText:serializers.normalizeFacetText,folderFacetPrefixes:()=>['Fiction'],isIllustratedBundle:()=>false,metadataProviderIdFromApplied,sortedFacetEntries:map=>Array.from(map,([value,count])=>({value,count})).sort((a,b)=>b.count-a.count||a.value.localeCompare(b.value,'ko',{numeric:true,sensitivity:'base'})),summarizeTagDistribution:entries=>({distinct:entries.length,totalUsage:entries.reduce((a,b)=>a+b.count,0)})};return {fn:new Function(...Object.keys(deps),code+'\nreturn getShelfStaticFacetIndex;')(...Object.values(deps)),visits:()=>derived};}
const facetRows=makeRows(12000),sf=staticHarness(routeCode);sf.fn(facetRows);const oldRoute=oldRoot&&fs.readFileSync(path.join(oldRoot,'server/routes/novels-routes.js'),'utf8');const oldSF=oldRoute&&staticHarness(oldRoute.slice(oldRoute.indexOf('  function getShelfStaticFacetIndex(items) {'),oldRoute.indexOf('\n  function getShelfFacets(items, options = {}) {')));oldSF?.fn(facetRows);
const preFacet=sf.visits(),preOldFacet=oldSF?.visits();patchPresentationDisplayFields(facetRows[0],{...facetRows[0],metadata:{providerId:'series'}},['$metadata']);journal(['$metadata']);const inc=sf.fn(facetRows);const facetDelta=sf.visits()-preFacet;assert.equal(facetDelta,1);assert.equal(inc.providerCounts.get('series'),1);assert.deepEqual(inc.baseBundle,sf.fn(facetRows.slice()).baseBundle);let oldFacetDelta=null;if(oldSF){assert.deepEqual(inc.baseBundle,oldSF.fn(facetRows).baseBundle);oldFacetDelta=oldSF.visits()-preOldFacet;assert.equal(oldFacetDelta,12000);}
// Multiple aliases are intentionally not treated as a single contribution.
patchPresentationDisplayFields(facetRows[1],{...facetRows[1],metadata:{providerId:'manual'}},['$metadata']);journal(['$metadata'],{novelIds:['n-1','alias-1']});const preFallback=sf.visits();const full=sf.fn(facetRows);assert.equal(sf.visits()-preFallback,12000);assert.deepEqual(full.baseBundle,sf.fn(facetRows.slice()).baseBundle);
// Actual route scope helpers: preserve public signature while separating selection identity.
async function checkRouteScope(){
 const scopeStart=source.indexOf('  function shelfPresentationRevisionBundle('),scopeEnd=source.indexOf('\n  function shelfSnapshotChangedError(',scopeStart);
 const displayStart=source.indexOf('  async function applyAdultDisplayFilter('),displayEnd=source.indexOf('\n  const adultSourceIndexes',displayStart);
 let showAdultWorks=true,fp=1,pref=1,policyRevision='policy',personalRevision='trash';
 const options={personalTrashService:{read:async()=>({revision:personalRevision}),filter:rows=>rows},libraryAdultDisplayService:{readPreference:async()=>({showAdultWorks,revision:'display'}),readPolicy:async()=>({revision:policyRevision,tags:['adult']}),filter:async rows=>rows}};
 const deps={options,stableHash,getMetadataRevision:()=>revision,getSharedStateForAuth:()=>shared,buildShelfStateRevisions:()=>stateRevisions,createUserTagContext:()=>({}),runRequestPresentationTask:(_res,_key,fn)=>fn(),runLibraryPresentationTask:(_key,fn)=>fn(),enrichNovel:n=>n,userTagsForNovel:()=>[],buildAuthCacheScope:auth=>auth.session.userId,accountService:{},libraryContentFingerprintService:{getRevision:()=>fp},libraryVariantPreferenceService:{getRevision:()=>pref},LIBRARY_SHELF_SNAPSHOT_REVISION_PASS:'fixture'};
 const f=new Function(...Object.keys(deps),source.slice(scopeStart,scopeEnd)+'\n'+source.slice(displayStart,displayEnd)+'\nreturn {applyAdultDisplayFilter,shelfPresentationRevisionBundle};')(...Object.values(deps));
 async function scope(user='a',signature='catalog') {const headers={'X-Library-Signature':signature};const res={getHeader:key=>headers[key],setHeader:(key,val)=>headers[key]=val};const ctx=await f.applyAdultDisplayFilter({path:'/novels/shelf'},res,{auth:{session:{userId:user}},filtered:rows});return f.shelfPresentationRevisionBundle(ctx,res,shared,stateRevisions);}
 const one=await scope();revision++;const two=await scope();assert.equal(one.selectionScope,two.selectionScope);assert.notEqual(one.librarySignature,two.librarySignature);assert.notEqual(one.snapshotRevision,two.snapshotRevision);assert.notEqual(two.selectionScope,(await scope('b')).selectionScope);assert.notEqual(two.selectionScope,(await scope('a','new-catalog')).selectionScope);
 fp++;assert.notEqual(two.selectionScope,(await scope()).selectionScope);fp--;pref++;assert.notEqual(two.selectionScope,(await scope()).selectionScope);pref--;personalRevision='new-trash';assert.notEqual(two.selectionScope,(await scope()).selectionScope);personalRevision='trash';policyRevision='new-policy';assert.notEqual(two.selectionScope,(await scope()).selectionScope);
 showAdultWorks=false;const hidden=await scope();revision++;assert.notEqual(hidden.selectionScope,(await scope()).selectionScope);
}
checkRouteScope().then(()=>console.log(JSON.stringify({pass:'v1222-shelf-selection-reuse',largeRows:large.length,baselineOrderVisits:baseline?baseline.visits()-oldVisits:null,reusedOrderVisits:h.visits()-visits,selectionCacheEntries:h.runtime.getCacheBudgetStatus().selectionSnapshot.entries,facetRows:facetRows.length,baselineProviderDerivations:oldFacetDelta,providerDerivations:facetDelta,queryParityCases:cases,wireRevision:true,scopeIsolation:true,staleIsolation:true,collectionRevision:true,aliasFallback:true,routeScope:true,adultHiddenFallback:true}))).catch(e=>{console.error(e);process.exitCode=1;});
