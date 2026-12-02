'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'server/routes/novels-routes.js'), 'utf8');
const start = source.indexOf('  function getShelfStaticFacetIndex(items) {');
const end = source.indexOf('\n  function getShelfFacets(items, options = {}) {', start);
assert(start >= 0 && end > start, 'static facet function not found');
const snippet = source.slice(start, end).replace(
  'const contribution = (values, maxLength = 160) => {',
  'const contribution = (values, maxLength = 160) => { contributionCalls++;'
);
assert(snippet.includes('contributionCalls++'), 'contribution call instrumentation missing');
let derivedCount = 0, revision = 1, journal = [];
const deps = {
  getMetadataRevision: () => revision,
  shelfStaticFacetCache: new WeakMap(),
  metadataService: { getPresentationChangesSince(from) {
    return { complete:true, fromRevision:from, toRevision:revision, changes:journal };
  } },
  deriveShelfFacets: item => {
    derivedCount++;
    return { author:item.author, categories:['Fiction'], filterTags:item.tags, publicationStatus:item.publicationStatus, groupKind:'single' };
  },
  normalizeFacetText: (value, max = 160) => String(value ?? '').trim().slice(0,max),
  folderFacetPrefixes: () => ['Fiction'],
  isIllustratedBundle: () => false,
  metadataProviderIdFromApplied: metadata => metadata.providerId,
  sortedFacetEntries: map => Array.from(map, ([value,count]) => ({value,count})).sort((a,b)=>b.count-a.count || a.value.localeCompare(b.value)),
  summarizeTagDistribution: entries => ({distinct:entries.length,totalUsage:entries.reduce((n,e)=>n+e.count,0),histogram:[]}),
};
// The instrumentation must use a shared mutable counter, not a boxed number.
const counter = { value:0 };
const monitoredCode = snippet.replace('contributionCalls++;', 'counter.value++;');
const monitored = new Function(...Object.keys(deps), 'counter', `${monitoredCode}\nreturn getShelfStaticFacetIndex;`)(
  ...Object.values(deps), counter
);
const makeItems = (total, metadataCount) => Array.from({length:total}, (_,i)=>({
  id:`book-${i}`, author:'Author', tags:['classic'], publicationStatus:'ongoing',
  ...(i < metadataCount ? {metadata:{providerId:'source'}} : {})
}));
function test(total, metadataCount, expectedCalls) {
  revision = 1; journal = [];
  const items=makeItems(total,metadataCount);
  const before=counter.value;
  const start=performance.now();
  const result=monitored(items);
  const elapsed=performance.now()-start;
  assert.equal(counter.value-before,expectedCalls,`unneeded contributions: ${metadataCount}/${total}`);
  assert.equal(result.contributions instanceof Map, metadataCount<=16384, 'cap tracking state');
  if (result.contributions) assert.equal(result.contributions.size,metadataCount);
  assert.equal(result.tagCounts.get('classic'),total);
  return { total,metadataCount,contributionCalls:counter.value-before,elapsedMs:+elapsed.toFixed(3),result,items };
}
const empty=test(30000,0,0);
const below=test(17000,16384,49152);
const over=test(18000,16385,0);
const many=test(30000,28000,0);
const sparse=test(30000,1,3);
// A change to a tracked item must still be incremental.
revision=2;
journal=[{novelIds:['book-0'],changedFields:['tags'],groupingSensitive:false,groupLocal:false,presenceChanged:false}];
const previous=derivedCount;
sparse.items[0].tags=['new'];
sparse.items[0].metadata={providerId:'updated-source'};
journal[0].changedFields.push('$metadata');
const updated=monitored(sparse.items);
assert.equal(derivedCount-previous,1);
assert.equal(updated.tagCounts.get('classic'),sparse.items.length-1);
assert.equal(updated.tagCounts.get('new'),1);
assert.equal(updated.providerCounts.get('updated-source'),1);
assert.equal(updated.providerCounts.has('source'),false);
assert.equal(updated.contributions.get('book-0').providers[0],'updated-source');
// When tracking is disabled, fall back to a full count and never retain any
// capped map. This is the correctness guard for the memory optimization.
revision=1;journal=[];
const beforeAll=derivedCount;
over.items[0].tags=['latest'];
revision=2;journal=[{novelIds:['book-0'],changedFields:['tags'],groupingSensitive:false,groupLocal:false,presenceChanged:false}];
const full=monitored(over.items);
assert.equal(derivedCount-beforeAll,over.items.length);
assert.equal(full.tagCounts.get('latest'),1);
assert.equal(full.contributions,null);
console.log(JSON.stringify({pass:'v1106-facet-contribution-budget', cases:[empty,below,over,many,sparse].map(({total,metadataCount,contributionCalls,elapsedMs})=>({total,metadataCount,contributionCalls,elapsedMs})), cap:16384, deltaTracked:1, overflowFullRecount:over.items.length}));
