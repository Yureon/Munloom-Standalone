'use strict';
const assert = require('node:assert/strict');
const {buildContextualShelfFacets} = require('../../server/routes/novels-shelf-contextual-facets');

const rows = Array.from({length:1500}, (_, n) => ({
  id:`item-${n}`, author:n%2 ? 'a' : 'b', title:`Title ${n}`,
  tags:[n%3 ? 'other' : 'target'], folder:n%4 ? 'Books' : 'Archive',
  state:n%5 ? 'complete' : 'ongoing'
}));
const query = {publicationStatuses:['complete'], excludedPublicationStatuses:[],tags:['target'],excludedTags:[],folders:['Books'],excludedFolders:[]};
function compute(usePreparation) {
  let preparations=0, matches=0, withPrepared=0;
  const result = buildContextualShelfFacets(rows,query,{
    normalize:()=>query,
    prepare: usePreparation ? q => { preparations++; return {query:q, status:new Set(q.publicationStatuses),tags:new Set(q.tags),folders:new Set(q.folders)}; } : undefined,
    matches:(row,q,opts={})=>{
      matches++;
      if(opts.preparedQuery) { withPrepared++; assert.strictEqual(opts.preparedQuery.query,q); }
      const c=opts.preparedQuery || {status:new Set(q.publicationStatuses),tags:new Set(q.tags),folders:new Set(q.folders)};
      return (!c.status.size || c.status.has(row.state)) && (!c.tags.size || row.tags.some(t=>c.tags.has(t))) && (!c.folders.size || c.folders.has(row.folder));
    },
    describe:row=>({filterTags:row.tags,publicationStatus:row.state,author:row.author,categories:[row.folder],groupKind:'single'}),
    userTags:row=>row.tags,folderPrefixes:row=>[row.folder],providerId:()=>'',text:x=>String(x||''),
    sorted:map=>Array.from(map,([value,count])=>({value,count})).sort((a,b)=>a.value.localeCompare(b.value)),
    summarize:()=>({}),illustrated:()=>false
  });
  return {result,preparations,matches,withPrepared};
}
const old=compute(false), optimized=compute(true);
assert.deepEqual(optimized.result,old.result,'facet totals and cross-group alternatives must remain byte-for-byte equivalent');
assert.equal(optimized.preparations,3,'compile exactly once per active facet group, not once per item');
assert.equal(optimized.withPrepared,optimized.matches,'every per-item match must reuse its group query');
assert(optimized.matches>rows.length && optimized.matches<=rows.length*3);
// Exercise the actual shelf matching helper, not only the lightweight faceting harness.
const {createNovelsShelfQueryHelpers}=require('../../server/routes/novels-shelf-query');
const helper=createNovelsShelfQueryHelpers({
  normalizeFacetText:value=>String(value||'').trim().toLowerCase(),shelfText:value=>String(value||''),
  shelfPublicationStatus:item=>item.state,shelfCategories:item=>[item.folder],shelfFilterTags:item=>item.tags,
  shelfGroupKind:()=> 'single',metadataProviderMatchesFilter:()=>true,variantIdsForNovel:item=>[item.id],
  userTagsForNovel:()=>[],createUserTagContext:()=>({}),getSharedStateForAuth:()=>({}),
  buildShelfStateRevisions:()=>({}),shelfSearchIndex:{filterBase:items=>items,mergeAliasIds:(items,matches)=>matches},
  getShelfSelectionMembership:()=>({favoriteIds:new Set(),recentOrder:new Map(),favoriteCount:0,recentCount:0}),
  stableHash:()=>'',getShelfSelectionSnapshotCache:()=>null,setShelfSelectionSnapshotCache:()=>{}
});
const actualQuery=helper.normalizeShelfQuery({publicationStatuses:['complete'],tags:['target']});
const compiled=helper.prepareShelfFacetQuery(actualQuery);
assert.deepEqual(rows.map(row=>helper.matchesShelfFacets(row,actualQuery)),rows.map(row=>helper.matchesShelfFacets(row,actualQuery,{preparedQuery:compiled})),
  'production matcher must yield identical results with precompiled membership');
console.log(JSON.stringify({pass:'v1100-contextual-facet-preparation-pass',items:rows.length,groups:3,previousPotentialCompilations:old.matches,optimizedCompilations:optimized.preparations,identicalResults:true}));
