'use strict';
const assert=require('node:assert/strict');
const {createLibraryShelfSearchIndex}=require('../../server/services/library-shelf-search-index');
const count=80000;
const items=Array.from({length:count},(_,i)=>({id:`n-${i}`,title:i%317===0?`특별한 책 ${i}`:`일반 책 ${i}`,tags:['소설'],description:i%499===0?`확장기술어 ${i}`:'서술'}));
const index=createLibraryShelfSearchIndex({getAliases:x=>[x.id],maxQueriesPerCatalog:4});
const originalFrom=Array.from;let allocatedRangeArrays=0;
Array.from=function(...args){if(args[0] && typeof args[0]==='object' && args[0].length===count && typeof args[1]==='function') allocatedRangeArrays++; return Reflect.apply(originalFrom,this,args);};
let matched,second;
try{
  matched=index.filterBase(items,'특별한',{revision:'v1'});
  second=index.filterBase(items,'특별한 책',{revision:'v1'});
  index.filterBase(items,'확장기술어',{revision:'v1'});
}finally{Array.from=originalFrom;}
assert.equal(allocatedRangeArrays,0,'uncached full-library searches must not allocate 80k range arrays');
assert.equal(matched.length,Math.ceil(count/317));
assert.equal(second.length,matched.length);
assert.equal(index.getStatus().metrics.prefixReuseHits,1);
assert.equal(index.filterBase(items,'확장기술어',{revision:'v1'}).length,Math.ceil(count/499));
console.log(JSON.stringify({pass:'v1100-shelf-search-allocation-pass',items:count,allocatedRangeArrays,prefixReuse:index.getStatus().metrics.prefixReuseHits,extendedSearch:true}));
