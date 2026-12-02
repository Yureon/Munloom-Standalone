#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '../../server/routes/novels-routes.js'), 'utf8');
const start = src.indexOf('  function getShelfFacets(items, options = {}) {');
const end = src.indexOf('\n  function getShelfSelectionMembership(', start);
assert(start > 0 && end > start, 'getShelfFacets function missing');
const code = src.slice(start, end);
const items = Array.from({length:80000}, (_,i)=>({id:`n-${i}`, tags:['existing']}));
items[7].variantIds=['n-7','legacy-7'];
const staticBundle = {facets:{tags:[{value:'existing',count:80000}]},facetEntries:{},folderEntries:[],tagEntries:[{value:'existing',count:80000}],tagDistribution:{distinct:1,totalUsage:80000,histogram:[]}};
const staticIndex = {tagCounts:new Map([['existing',80000]]),baseBundle:staticBundle};
let userLookups=0, staticTagLookups=0, aliasLookups=0;
const getShelfFacets = new Function('getMetadataRevision','shelfFacetCache','getShelfStaticFacetIndex','userTagsForNovel','shelfFilterTags','normalizeFacetText','sortedFacetEntries','summarizeTagDistribution','variantIdsForNovel',`${code}\nreturn getShelfFacets;`)(
  ()=>42,new WeakMap(),()=>staticIndex,
  (context,item)=>{userLookups++; return item.id==='n-7' && context.assignments?.['legacy-7']?.length ? ['Existing','Personal','PERSONAL'] : [];},
  item=>{staticTagLookups++; return item.tags;},
  (value,n)=>String(value??'').slice(0,n),
  map=>Array.from(map,([value,count])=>({value,count})).sort((a,b)=>a.value.localeCompare(b.value)),
  entries=>({distinct:entries.length,totalUsage:entries.reduce((n,e)=>n+e.count,0),histogram:[]}),
  item=>{aliasLookups++;return item.variantIds||[item.id];}
);
const OriginalSet=global.Set;
let allocated=0;
class CountingSet extends OriginalSet {constructor(...args){super(...args);allocated++;}}
try {
  global.Set=CountingSet;
  const empty = {assignments:{}, definitions:new Map()};
  const output = getShelfFacets(items,{userTagContext:empty});
  assert.deepEqual(output,staticBundle,'unassigned user tags must preserve static facet results');
  assert.equal(userLookups,0,'no per-work user-tag lookup if there are no user assignments');
  assert.equal(staticTagLookups,0,'no per-work static-tag lookup if there are no user assignments');
  assert.equal(allocated,0,'no per-work Set allocations for empty context');
  const userContext={assignments:{'legacy-7':['existing','personal']},definitions:new Map([['existing','Existing'],['personal','Personal']])};
  const personalized=getShelfFacets(items,{userTagContext:userContext});
  assert.deepEqual(personalized.tagEntries,[{value:'existing',count:80000},{value:'Personal',count:1}], 'user tags must not double count static tags and should dedupe case-insensitive repeats');
  assert.equal(userLookups,1,'only works with a matching assignment alias should load user tags');
  assert.equal(aliasLookups,items.length,'alias matching must remain variant-aware');
  assert.equal(staticTagLookups,1,'static tag lookup should only run for works that actually have assigned user tags');
  assert(allocated<=3,`unexpected Set allocations: ${allocated}`);
  console.log(JSON.stringify({pass:'v1102-shelf-user-tag-delta-smoke-pass',items:items.length,unassignedUserLookups:0,taggedWorkStaticLookups:staticTagLookups,assignedUserLookups:userLookups,setAllocations:allocated}));
} finally {global.Set=OriginalSet;}
