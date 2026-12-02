'use strict';
const assert = require('node:assert/strict');
const {buildContextualShelfFacets} = require('../../server/routes/novels-shelf-contextual-facets');
const items = Array.from({length:12000},(_,i)=>({id:i,author:i%2?'Kim':'Lee',categoryPath:'novel/fantasy',tags:i%4===0?['A','a','B']:['A'],provider:i%3===0?'novelpia':''}));
const query={publicationStatuses:[],excludedPublicationStatuses:[],tags:[],excludedTags:[],folders:[],excludedFolders:[]};
const originalSet=global.Set;
let allocated=0;
class CountedSet extends originalSet { constructor(...args){super(...args);allocated++;} }
const props={
 normalize:()=>query,matches:()=>true,describe:item=>({author:item.author,categories:['fantasy'],filterTags:item.tags,publicationStatus:'complete',groupKind:'single'}),
 userTags:item=>item.tags,folderPrefixes:()=>['novel','novel/fantasy'],providerId:metadata=>metadata.provider,text:(v,len)=>String(v||'').slice(0,len),
 sorted:map=>Array.from(map,([value,count])=>({value,count})).sort((a,b)=>a.value.localeCompare(b.value)),
 summarize:()=>({}),illustrated:()=>false
};
let actual;
try{global.Set=CountedSet; actual=buildContextualShelfFacets(items,query,props);}finally{global.Set=originalSet;}
const entries=actual.facetBundle;
assert.equal(actual.total,items.length);
assert.deepEqual(entries.tagEntries,[{value:'A',count:12000},{value:'B',count:3000}], 'must preserve per-item canonical tag deduplication');
assert.deepEqual(entries.folderEntries,[{value:'novel',count:12000},{value:'novel/fantasy',count:12000}]);
assert(allocated<=15000, `scalar facet aggregation allocated ${allocated} Sets for ${items.length} works`);
console.log(JSON.stringify({pass:'v1101-facet-scalar-allocation-pass',items:items.length,setAllocations:allocated,tagEntries:entries.tagEntries}));
