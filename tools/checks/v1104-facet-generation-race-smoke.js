'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../server/routes/novels-routes.js'),'utf8');
const start=source.indexOf('  async function getOrBuildShelfFacetDataset(ctx, res, shared, metadataRevision, facetQuery = null) {');
const end=source.indexOf('\n  async function getOrBuildFolderFacetDataset(',start);
assert(start>0 && end>start);
const code=source.slice(start,end);
let revision=1,fpRevision=0, resolvePending;
const datasets=new Map();
const ctx={auth:{}};const res={getHeader:()=>''};const shared={};
const body={items:[{id:'work',metadata:{providerId:'test'}}]};
let hold=false,builds=0,mutateDuringFacet=false;
const deps={
  shelfFacetCacheIdentity:(_ctx,_res,_shared,metadataRevision)=>`md:${metadataRevision}:fp:${fpRevision}`,
  getMetadataRevision:()=>revision,
  getShelfFacetDatasetCache:key=>datasets.get(key),
  setShelfFacetDatasetCache:(key,value)=>datasets.set(key,value),
  runRequestPresentationTask:(_res,_key,fn)=>fn(),runLibraryPresentationTask:(_name,fn)=>fn(),
  getDisplayVariantPresentation:async()=>{builds++;if(hold)await new Promise(resolve=>{resolvePending=resolve;});return body;},
  createUserTagContext:()=>({}),
  selectShelfNovels:()=>({items:body.items}),
  buildContextualShelfFacets:()=>({total:1,facetBundle:{tagEntries:[]}}),
  getShelfFacets:()=>{if(mutateDuringFacet){mutateDuringFacet=false;revision++;}return {tagEntries:[]};},
  normalizeShelfQuery:()=>({}),prepareShelfFacetQuery:()=>({}),matchesShelfFacets:()=>true,
  deriveShelfFacets:()=>({}),userTagsForNovel:()=>[],folderFacetPrefixes:()=>[],metadataProviderIdFromApplied:()=>'',
  normalizeFacetText:x=>x,sortedFacetEntries:x=>x,summarizeTagDistribution:x=>x,isIllustratedBundle:()=>false,
  shelfSnapshotChangedError:(oldKey,newKey)=>Object.assign(new Error('facet generation changed'),{code:'LIBRARY_SHELF_SNAPSHOT_CHANGED',expectedSnapshotRevision:oldKey,snapshotRevision:newKey})
};
const names=Object.keys(deps);
const getOrBuildShelfFacetDataset=new Function(...names,`${code}\nreturn getOrBuildShelfFacetDataset;`)(...Object.values(deps));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
  hold=true;
  const older=getOrBuildShelfFacetDataset(ctx,res,shared,revision);
  await tick();assert.equal(typeof resolvePending,'function','async gap was not reached');
  revision=2;hold=false;resolvePending();
  await assert.rejects(older,{code:'LIBRARY_SHELF_SNAPSHOT_CHANGED'},'in-flight old cache key must be rejected');
  assert.equal(datasets.has('md:1:fp:0'),false,'old dataset must not be committed');
  const current=await getOrBuildShelfFacetDataset(ctx,res,shared,revision);
  assert.equal(current.cacheKey,'md:2:fp:0');assert.equal(datasets.size,1);
  await getOrBuildShelfFacetDataset(ctx,res,shared,revision);assert.equal(builds,2,'same generation cache must be reused');
  revision=3;mutateDuringFacet=true;
  await assert.rejects(getOrBuildShelfFacetDataset(ctx,res,shared,revision),{code:'LIBRARY_SHELF_SNAPSHOT_CHANGED'},'generation must be rechecked at final commit');
  assert.equal(datasets.has('md:3:fp:0'),false);
  fpRevision=1;
  const fresh=await getOrBuildShelfFacetDataset(ctx,res,shared,revision);
  assert.equal(fresh.cacheKey,'md:4:fp:1');
  console.log(JSON.stringify({pass:'v1104-facet-generation-race',rejectOldGeneration:true,rejectBeforeCommit:true,sameGenerationReuse:true,builds}));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
