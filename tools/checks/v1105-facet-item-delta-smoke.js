'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'server/routes/novels-routes.js'), 'utf8');
const start = source.indexOf('  function getShelfStaticFacetIndex(items) {');
const end = source.indexOf('\n  function getShelfFacets(items, options = {}) {', start);
assert(start >= 0 && end > start, 'static facet function missing');
const code = source.slice(start, end);
const count = 12000;
const items = Array.from({ length:count }, (_, index) => ({
  id:`book-${index}`, title:`Title ${index}`, author:'Writer', categoryPath:'Fiction',
  tags:['classic'], genres:['fantasy'], publicationStatus:'ongoing',
  ...(index % 24 === 0 ? { metadata:{providerId:'novelpia'} } : {})
}));
let revision = 1, derivedCount = 0;
const journal = new Map();
const metadataService = { getPresentationChangesSince(from) {
  const changes = []; for(let r=from+1; r<=revision; r++) {
    const change = journal.get(r); if (!change) return { complete:false,fromRevision:from,toRevision:revision,changes:[] };
    changes.push(change);
  }
  return { complete:true,fromRevision:from,toRevision:revision,changes };
} };
const summarizeTagDistribution = entries => ({distinct:entries.length,totalUsage:entries.reduce((sum,v)=>sum+v.count,0),histogram:Array.from(new Map(entries.map(v=>[v.count,1])),([count,tags])=>({count,tags}))});
const normalizeFacetText = (raw,limit=160) => String(raw ?? '').trim().slice(0,limit);
const deps = {
  getMetadataRevision:()=>revision, shelfStaticFacetCache:new WeakMap(), metadataService,
  deriveShelfFacets:item=>{derivedCount++;return {author:item.author,categories:['Fiction'],filterTags:[...new Set([...item.tags,...item.genres])],publicationStatus:item.publicationStatus,groupKind:'single'};},
  normalizeFacetText,folderFacetPrefixes:()=>['Fiction'],isIllustratedBundle:()=>false,
  metadataProviderIdFromApplied:meta=>meta.providerId,
  sortedFacetEntries:map=>Array.from(map,([value,count])=>({value,count})).sort((a,b)=>b.count-a.count||a.value.localeCompare(b.value,'ko',{numeric:true,sensitivity:'base'})),
  summarizeTagDistribution
};
const fn = new Function(...Object.keys(deps), `${code}\nreturn getShelfStaticFacetIndex;`)(...Object.values(deps));
const first = fn(items);assert.equal(derivedCount,count);
function checkFullParity(incremental) {
  const expected = fn(items.slice());
  assert.deepEqual(incremental.baseBundle,expected.baseBundle);
  assert.deepEqual([...incremental.tagCounts],[...expected.tagCounts]);
}
function edit(id,fields, mutate, extra={}) {
  mutate();revision++;
  journal.set(revision, {novelIds:[id],changedFields:fields,groupingSensitive:false,groupLocal:false,presenceChanged:false,...extra});
  return fn(items);
}
let previous = derivedCount;
const changedTags = edit('book-24',['tags','genres'],()=>{items[24].tags=['new','NEW','classic'];items[24].genres=['mystery','fantasy'];});
assert.equal(derivedCount-previous,1,'only changed metadata item should be recalculated');
assert.equal(changedTags.tagCounts.get('new'),1);
checkFullParity(changedTags);
previous=derivedCount;
const changedStatus=edit('book-48',['publicationStatus'],()=>{items[48].publicationStatus='complete';});
assert.equal(derivedCount-previous,1,'only changed publication status should be recalculated');
assert.equal(changedStatus.baseBundle.facets.publicationStatuses.find(v=>v.value==='complete').count,1);
checkFullParity(changedStatus);
previous=derivedCount;
const missingId=edit('unknown',['tags'],()=>{});
assert.equal(derivedCount-previous,count,'unknown affected work must fall back to full count');
previous=derivedCount;
const grouping=edit('book-24',['tags'],()=>{}, { groupingSensitive:true });
assert.equal(derivedCount-previous,count,'group topology change must rebuild');
previous=derivedCount;
const unknownField=edit('book-48',['author'],()=>{items[48].author='Writer2';});
assert.equal(derivedCount-previous,count,'author change must rebuild');
console.log(JSON.stringify({pass:'v1105-facet-item-delta',count,revision,derivedCount,deltaRecomputations:2}));
