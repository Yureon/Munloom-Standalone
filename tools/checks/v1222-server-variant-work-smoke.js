'use strict';
const assert = require('node:assert/strict');
const { createVariantInheritanceScope } = require('../../server/services/metadata-variant-inheritance-scope');
const { createMetadataVariantInheritanceManager } = require('../../server/services/metadata-variant-inheritance-manager');
const { addTopologyComponentIds } = require('../../server/services/library-variant-presentation-topology-utils');
const { createLibraryVariantPresentationManager } = require('../../server/services/library-variant-presentation-manager');
const { buildLibraryVariantPresentation } = require('../../server/services/library-variant-service');
const path = require('node:path');
const baseline = process.env.TXT_READER_QA_VARIANT_WORK_BASELINE_ROOT;
const novel = (id, title) => ({ id, title, singlePath:`${title}.txt`, categoryPath:'fixture' });
const group = (ids, mode='auto') => ({ isVariantGroup:true, variantGroupMode:mode, variantMemberIds:ids, variantGroupId:'fixture' });

(async () => {
  let reads=0;
  const rows = Array.from({length:80000}, (_, i)=>({get id(){ reads++; return `n${i}`; }}));
  const items = rows.map((_, i)=>({id:`n${i}`, isVariantGroup:false}));
  items[0]=group(['n0','n1']); items[2]=group(['n2','n3'],'manual');
  items[4]=group(['n4','n5'],'review');
  const scopeFor=createVariantInheritanceScope();
  const first=scopeFor(rows,{items});
  assert.equal(first.novels.length,4); assert.equal(first.items.length,2);
  assert.equal(reads,80000);
  reads=0;
  for(let i=0;i<10;i++) assert.strictEqual(scopeFor(rows,{items}),first);
  assert.equal(reads,0);
  // Same item array, different authorized source: no borrowing another scope.
  const limited=scopeFor(rows.slice(1,3),{items});
  assert.deepEqual(limited.novels.map(n=>n.id),['n1','n2']);
  const newItems=items.slice(); newItems[0]=group(['n0','n7']);
  const changed=scopeFor(rows,{items:newItems});
  assert.deepEqual(changed.novels.map(n=>n.id),['n0','n2','n3','n7']);
  reads=0;
  assert.deepEqual(scopeFor(rows,{items:items.slice(10)}).novels,[]);
  assert.equal(reads,0);

  const emptyOwnership={getOwned:()=>null,runSerializedDurableMutation:()=>{throw Error('no write expected');}};
  const noGroups={items:items.slice(10)};
  reads=0;
  await createMetadataVariantInheritanceManager(emptyOwnership).inherit(rows,noGroups);
  assert.equal(reads,0);
  let baselineNoGroupReads=null, baselineWarmGroupReads=null;
  if(baseline){
    const old=require(path.join(baseline,'server/services/metadata-variant-inheritance-manager.js'));
    reads=0;await old.createMetadataVariantInheritanceManager(emptyOwnership).inherit(rows,noGroups);
    baselineNoGroupReads=reads;assert.equal(reads,80000);
    reads=0;await old.createMetadataVariantInheritanceManager(emptyOwnership).inherit(rows,{items});
    baselineWarmGroupReads=reads;assert.equal(reads,80000);
  }
  reads=0;
  await createMetadataVariantInheritanceManager(emptyOwnership).inherit(first.novels,{items:first.items});
  const warmGroupReads=reads;assert.equal(warmGroupReads,4);

  // Component arrays are shared by every member in both real topology builders.
  // Count actual member iterations (not timing) against the old helper.
  let visits=0;
  const members=Array.from({length:2048},(_,i)=>`c${i}`);
  const counted=new Proxy(members,{get(target,prop,receiver){
    if(prop===Symbol.iterator) return function*(){for(const id of target){visits++;yield id;}};
    return Reflect.get(target,prop,receiver);
  }});
  const topology={componentById:new Map(members.map(id=>[id,counted]))};
  const affected=new Set(), visited=new Set();
  for(const id of members) addTopologyComponentIds(topology,id,affected,visited);
  assert.equal(affected.size,2048);assert.equal(visits,2048);
  let baselineVisits=null;
  if(baseline){
    const old=require(path.join(baseline,'server/services/library-variant-presentation-topology-utils.js'));
    visits=0;const before=new Set();for(const id of members)old.addTopologyComponentIds(topology,id,before);
    baselineVisits=visits;assert.deepEqual(before,affected);assert.equal(baselineVisits,2048*2048);
  }
  // Fully owned groups do not need a second ownership lookup or source sorting.
  function ownedFixture(make){let lookups=0;const data=Array.from({length:128},(_,i)=>novel(`own${i}`,`Owned ${i}`));
    const records=new Map(data.map(n=>[n.id,{id:n.id,novelId:n.id,data:{title:'same'},fields:['title']} ]));
    const manager=make({getOwned:n=>{lookups++;return records.get(n.id);},runSerializedDurableMutation:()=>{throw Error('no write expected');}});
    return {manager,data,lookups:()=>lookups};}
  const fixture=ownedFixture(createMetadataVariantInheritanceManager);
  assert.equal((await fixture.manager.inherit(fixture.data,{items:[group(fixture.data.map(n=>n.id))]})).copied,0);
  assert.equal(fixture.lookups(),128);
  let baselineLookups=null;
  if(baseline){const old=require(path.join(baseline,'server/services/metadata-variant-inheritance-manager.js'));
    const f=ownedFixture(old.createMetadataVariantInheritanceManager);await f.manager.inherit(f.data,{items:[group(f.data.map(n=>n.id))]});baselineLookups=f.lookups();assert.equal(baselineLookups,256);}

  // Actual worker build plus the real incremental manager, with a small
  // confirmed group and a large unrelated catalog. Verify group split/merge,
  // warm reuse, the hidden count, and membership against full rebuilds.
  const library=[novel('a','이어받을 작품 1-100'),novel('b','이어받을 작품 1-200'), ...Array.from({length:2000},(_,i)=>novel(`x${i}`,`Unrelated ${i}`))];
  const byId=new Map(library.map(n=>[n.id,n]));
  let revision=1, changes=[], patch=new Map(), prepared=[];
  const enrich=n=>({...n,...patch.get(n.id)});
  const manager=createLibraryVariantPresentationManager({
    libraryService:{getNovelByIdCached:id=>byId.get(id)},
    metadataService:{getPresentationChangesSince:from=>({complete:true,fromRevision:from,toRevision:revision,changes}),inheritVariantMetadataDurably:async(novels,presentation)=>{prepared.push({novels,items:presentation.items});}},
    getMetadataRevision:()=>revision,enrichNovel:enrich,variantSnapshotCacheEnabled:false,variantWorkerCount:1
  });
  const summary=v=>v.items.map(item=>[item.id,item.title,item.hiddenVariantCount,[...item.variantMemberIds].sort()]);
  const parity=v=>{const full=buildLibraryVariantPresentation(library.map(enrich),{queueFingerprintWork:false});assert.equal(v.hiddenVariantCount,full.hiddenVariantCount);assert.deepEqual(summary(v),summary(full));};
  try{
    const view=await manager.getVariantPresentationAsync(library);assert.equal(view.hiddenVariantCount,1);parity(view);
    assert.equal(prepared[0].novels.length,2);assert.equal(prepared[0].items.length,1);
    const beforeItems=view.items;
    const unrelated=view.byAlias.get('x0');let hiddenReads=0;
    Object.defineProperty(unrelated,'hiddenVariantCount',{configurable:true,enumerable:true,get(){hiddenReads++;return 0;}});
    patch.set('x0',{tags:['new tag']});revision++;changes=[{novelIds:['x0'],changedFields:['tags']}];
    const warm=await manager.getVariantPresentationAsync(library);
    assert.strictEqual(warm,view);assert.strictEqual(warm.items,beforeItems);assert.equal(hiddenReads,0);
    assert.deepEqual(warm.byAlias.get('x0').tags,['new tag']);assert.strictEqual(prepared[1].novels,prepared[0].novels);assert.strictEqual(prepared[1].items,prepared[0].items);
    Object.defineProperty(unrelated,'hiddenVariantCount',{configurable:true,enumerable:true,writable:true,value:0});
    // Force a grouping-sensitive change; parity is checked regardless of
    // whether the filename signal keeps the two editions linked.
    patch.set('b',{title:'Completely different work',author:'Different author'});revision++;changes=[{novelIds:['b'],changedFields:['title','author'],groupingSensitive:true}];
    const regrouped=await manager.getVariantPresentationAsync(library);parity(regrouped);assert.notStrictEqual(regrouped.items,beforeItems);
    patch.delete('b');revision++;const restored=await manager.getVariantPresentationAsync(library);parity(restored);assert.equal(restored.hiddenVariantCount,1);
    assert.equal(manager.getVariantWorkerStatus().metrics.started,1);
  }finally{await manager.close();}
  console.log(JSON.stringify({pass:'v1222-server-variant-work',scopeRows:80000,confirmedMembers:4,warmScopeRowReads:0,noGroupRowReads:0,baselineNoGroupReads,baselineWarmGroupReads,warmGroupReads,componentMembers:2048,componentVisits:2048,baselineVisits,ownedLookups:128,baselineLookups,workerBuilds:1,displayOnlyHiddenReads:0,scopeIsolation:true,regroupParity:true}));
})().catch(e=>{console.error(e);process.exitCode=1;});
