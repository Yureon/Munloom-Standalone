'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root,'server/routes/novels-routes.js'),'utf8');
const start = source.indexOf('  function getShelfStaticFacetIndex(items) {');
const end = source.indexOf('\n  function getShelfFacets(items, options = {}) {',start);
assert(start>=0 && end>start,'static facet function not found');
const code=source.slice(start,end);
const items=Array.from({length:12000}, (_,i)=>({id:`book-${i}`,author:'A',tags:['default'],publicationStatus:'ongoing',publicationYear:2024,sourceLanguage:'ko',categoryPath:'Shelf'}));
let revision=1,changedFields=[],complete=true, groupingSensitive=false, groupLocal=false, lookups=0, derived=0;
let expectedFrom=0;
const metadataService={getPresentationChangesSince(from){lookups++;expectedFrom=from;return {complete,fromRevision:from,toRevision:revision,changes:[{novelIds:['book-7'],changedFields,groupingSensitive,groupLocal,presenceChanged:false}]};}};
const sortedFacetEntries=map=>Array.from(map,([value,count])=>({value,count})).sort((a,b)=>b.count-a.count||a.value.localeCompare(b.value));
const deps={
  getMetadataRevision:()=>revision,
  shelfStaticFacetCache:new WeakMap(),metadataService,
  deriveShelfFacets: item=>{derived++;return {author:item.author,categories:['Shelf'],filterTags:item.tags,publicationStatus:item.publicationStatus,groupKind:'single'};},
  normalizeFacetText:(value,max=160)=>String(value||'').slice(0,max),
  folderFacetPrefixes:()=>['Shelf'],
  isIllustratedBundle:()=>false,
  metadataProviderIdFromApplied:meta=>meta.providerId,
  sortedFacetEntries,
  summarizeTagDistribution:entries=>({distinct:entries.length,totalUsage:entries.reduce((n,e)=>n+e.count,0),histogram:[]})
};
const names=Object.keys(deps);
const getShelfStaticFacetIndex=new Function(...names,`${code}\nreturn getShelfStaticFacetIndex;`)(...Object.values(deps));
const first=getShelfStaticFacetIndex(items);
assert.equal(derived,items.length);
revision=2;changedFields=['publicationYear'];items[7].publicationYear=2025;
const second=getShelfStaticFacetIndex(items);
assert.strictEqual(second,first,'year-only metadata delta should reuse the identical facet counts and bundle');
assert.equal(derived,items.length,'year-only metadata change should not scan whole catalog');
assert.equal(expectedFrom,1);
revision=3;changedFields=['sourceLanguage'];items[7].sourceLanguage='en';
assert.strictEqual(getShelfStaticFacetIndex(items),first,'source-language-only delta should reuse the facet bundle');
assert.equal(derived,items.length);
revision=4;changedFields=['tags'];items[7].tags=['new'];
const changed=getShelfStaticFacetIndex(items);
assert.notStrictEqual(changed,first,'tag change must rebuild the counts');
assert.equal(changed.tagCounts.get('default'),items.length-1);
assert.equal(changed.tagCounts.get('new'),1);
assert.equal(derived,items.length*2);
revision=5;changedFields=['publicationYear'];groupingSensitive=true;
assert.notStrictEqual(getShelfStaticFacetIndex(items),changed,'grouping-sensitive delta must rebuild');
groupingSensitive=false;
revision=6;complete=false;
const incomplete=getShelfStaticFacetIndex(items);
assert.equal(incomplete.metadataRevision,6,'incomplete change journal must rebuild');
complete=true;
revision=7;changedFields=['$metadata'];
const providerChanged=getShelfStaticFacetIndex(items);
assert.notStrictEqual(providerChanged,incomplete,'metadata binding change must rebuild');
revision=8;changedFields=['publicationYear'];groupLocal=true;
assert.notStrictEqual(getShelfStaticFacetIndex(items),providerChanged,'group-local delta must rebuild');
console.log(JSON.stringify({pass:'v1104-facet-metadata-delta',catalog:items.length,skippedFullScans:2,derived,lookups}));
