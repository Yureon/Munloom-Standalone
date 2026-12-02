'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {performance}=require('node:perf_hooks');
const {createLibraryShelfSearchIndex}=require('../../server/services/library-shelf-search-index');
const {createShelfFacetIndex}=require('../../server/services/library-shelf-facet-index');
const {shelfIndexDelta}=require('../../server/services/library-shelf-index-revision');
const {patchPresentationDisplayFields}=require('../../server/services/library-variant-presentation-topology-utils');
const {createNovelsSerializers}=require('../../server/routes/novels-serializers');
const {createNovelsShelfQueryHelpers}=require('../../server/routes/novels-shelf-query');
const {metadataProviderMatchesFilter}=require('../../server/services/metadata-filter-service');
const {createHash}=require('node:crypto');
const serializers=createNovelsSerializers({});
const aliases=n=>[n.id,...(n.progressAliases||[])];
const rowsFor=n=>Array.from({length:n},(_,i)=>({id:`n-${i}`,title:`작품 ${i}`,author:i%2?'작가A':'작가B',tags:['common',i%3?'tag-a':'tag-b'],genres:['소설'],description:i%71?'일반 설명':'희귀 검색어',metadata:{providerId:'novelpia'},publicationStatus:'연재',modifiedAt:i%100,progressAliases:[`alt-${i}`]}));
const values=(name,n)=>name==='tags'?n.tags:name==='authors'?[n.author]:name==='publication'?[n.publicationStatus]:name==='providers'?[n.metadata?.providerId]:name==='metadata'?[n.metadata?'applied':'missing']:[];
const compare=(a,b)=>b.modifiedAt-a.modifiedAt||a.id.localeCompare(b.id);
const change=(ids,fields,overrides={})=>({novelIds:ids,changedFields:fields,groupingSensitive:false,groupLocal:false,presenceChanged:false,...overrides});
const journal=(from,to,changes,complete=true)=>({complete,fromRevision:from,toRevision:to,changes});
let delta=null;
const changes=()=>delta;
const rows=rowsFor(2400),opts={getMetadataChanges:changes,getAliases:aliases,invertedOptions:{stepChars:100000000,stepMs:1000}};
const s=createLibraryShelfSearchIndex(opts),f=createShelfFacetIndex(values,opts);
const reference=()=>createLibraryShelfSearchIndex({invertedEnabled:false,getAliases:aliases});
const ids=a=>a.map(n=>n.id);
let cases=0;
function search(q,r,list=rows){const got=s.filterBase(list,q,{revision:String(r)});assert.deepEqual(ids(got),ids(reference().filterBase(list,q,{revision:String(r)})));cases++;return got;}
function facet(name,vals,r,list=rows){const mask=f.buildMask(list,String(r),[{name,values:vals}]);assert(mask?.complete);assert.deepEqual(ids(mask.filter(list)),ids(list.filter(n=>values(name,n).some(v=>vals.includes(v)))));cases++;return mask;}
for(const q of ['common','희귀 검색어','tag-a','new-only'])search(q,1);
for(const [name,vals] of [['tags',['tag-a']],['authors',['작가A']],['publication',['연재']],['providers',['novelpia']],['metadata',['applied']]])facet(name,vals,1);
assert(s.getStatus().metrics.invertedIndexedItems>0);
const sortSubset=rows.filter((_,i)=>i%2===0);
assert.deepEqual(ids(f.sortRecent(rows,'1',sortSubset,compare)),ids(sortSubset.slice().sort(compare)));
const beforeS=s.getStatus().metrics,beforeF=f.getStatus();
// Actual display patch: status/year changes do not alter search text or sort.
patchPresentationDisplayFields(rows[0],{...rows[0],publicationYear:2026,publicationStatus:'완결',metadata:{providerId:'series'}},['publicationYear','publicationStatus','$metadata']);
delta=journal(1,2,[change([rows[0].id],['publicationYear','publicationStatus','$metadata'])]);
search('common',2);assert.equal(s.getStatus().metrics.haystackBuilds,beforeS.haystackBuilds);assert.equal(s.getStatus().metrics.queryCacheHits,beforeS.queryCacheHits+1);assert.equal(s.getStatus().metrics.invertedBuilds,beforeS.invertedBuilds);
facet('authors',['작가A'],2);facet('tags',['tag-a'],2);facet('publication',['완결'],2);facet('providers',['series'],2);facet('metadata',['applied'],2);
assert.equal(f.getStatus().dimensionBuilds-beforeF.dimensionBuilds,3);
assert.equal(f.getStatus().dimensionInvalidations,3);
assert.deepEqual(ids(f.sortRecent(rows,'2',sortSubset,compare)),ids(sortSubset.slice().sort(compare)));assert.equal(f.getStatus().sortBuilds,beforeF.sortBuilds);
// Tag change: one haystack is replaced; both old and new matches, cached
// negative results and inverted-index stale candidates must be invalidated.
patchPresentationDisplayFields(rows[0],{...rows[0],tags:['new-only'],genres:['새장르']},['tags','genres']);
delta=journal(2,3,[change([rows[0].id,'alt-0'],['tags','genres'])]);
for(const q of ['common','new-only','새장르','tag-b','희귀 검색어'])search(q,3);
assert.equal(s.getStatus().metrics.refreshedHaystacks,1);
facet('tags',['new-only'],3);facet('authors',['작가A'],3);
// Unknown field, grouping, journal gaps, backwards and stale target: full rebuild.
const invalid=[change(['n-0'],['future-field']),change(['n-0'],['tags'],{groupingSensitive:true}),change(['n-0'],['tags'],{groupLocal:true}),change(['n-0'],['tags'],{presenceChanged:true})];
for(const c of invalid)assert.equal(shelfIndexDelta(()=>journal(3,4,[c]),'3','4'),null);
assert.equal(shelfIndexDelta(()=>journal(3,5,[]),'3','4'),null);
assert.equal(shelfIndexDelta(()=>journal(3,4,[],false),'3','4'),null);
assert.equal(shelfIndexDelta(()=>journal(3,4,[]),'4','3'),null);
assert.equal(shelfIndexDelta(()=>{throw Error('journal');},'3','4'),null);
rows[0].title='changed title';delta=journal(3,4,[change(['n-0'],['title'],{groupingSensitive:true})]);
search('changed title',4);assert.equal(s.getStatus().metrics.catalogBuilds,2);
facet('tags',['new-only'],4);assert.equal(f.getStatus().catalogs,2);
rows[0].tags=['gap-new'];delta=journal(4,5,[],false);search('gap-new',5);facet('tags',['gap-new'],5);assert.equal(s.getStatus().metrics.catalogBuilds,3);assert.equal(f.getStatus().catalogs,3);
// Array identity changes even when same length/revision: never reuse across ACL.
const views=[rows.filter((_,i)=>i%3===0),rows.filter((_,i)=>i%3===1),rows.filter((_,i)=>i%3===2)];
for(const list of views){search('common',5,list);const base=s.filterBase(list,'missing',{revision:'5'});const found=s.mergeAliasIds(list,base,new Set(['alt-0','alt-1','alt-2']),{revision:'5'});assert.deepEqual(ids(found),ids(list.filter(n=>['n-0','n-1','n-2'].includes(n.id))));}
assert.equal(s.getStatus().residentCatalogs.length,2);assert(s.getStatus().metrics.catalogEvictions>=2);
const bounded=createLibraryShelfSearchIndex({maxQueryRefs:5000,maxCatalogRows:3000,maxCatalogs:2,invertedEnabled:false});
for(const q of ['작품','common','일반','소설'])bounded.filterBase(rows,q,{revision:'1'});
assert(bounded.getStatus().residentCatalogs.every(c=>c.queryRefs<=5000&&!c.positionIndex));assert(bounded.getStatus().metrics.queryEvictions>0);
const oversized=createLibraryShelfSearchIndex({maxQueryRefs:10});assert.equal(oversized.filterBase(rows,'작품').length,reference().filterBase(rows,'작품').length);assert.equal(oversized.getStatus().residentCatalogs[0].queries,0);
for(const list of views)bounded.filterBase(list,'common',{revision:'1'});assert(bounded.getStatus().residentCatalogs.reduce((sum,c)=>sum+c.rows,0)<=3000);
// Two small ACL tables can coexist under the same total byte cap. Switching
// to another scope is not allowed to return data from the previous scope.
const two=createLibraryShelfSearchIndex({maxInvertedBytes:500000,invertedOptions:{stepChars:10000000,stepMs:1000}});
for(const list of views.slice(0,2))for(const q of ['common','작품','tag-a'])assert.deepEqual(ids(two.filterBase(list,q)),ids(reference().filterBase(list,q)));
assert.equal(two.getStatus().residentCatalogs.filter(c=>c.invertedBytes).length,2);
assert(two.getStatus().metrics.invertedBytes<=500000);
const builds=two.getStatus().metrics.invertedBuilds;
for(const list of views.slice(0,2))for(const q of ['희귀 검색어','일반 설명'])assert.deepEqual(ids(two.filterBase(list,q)),ids(reference().filterBase(list,q)));
assert.equal(two.getStatus().metrics.invertedBuilds,builds);
const single=createLibraryShelfSearchIndex({maxInvertedBytes:250000,invertedOptions:{stepChars:10000000,stepMs:1000}});
for(const list of views.slice(0,2))for(const q of ['common','작품','tag-a'])single.filterBase(list,q);
assert.equal(single.getStatus().residentCatalogs.filter(c=>c.invertedBytes).length,1);assert.equal(single.getStatus().metrics.invertedEvictions,1);
assert(single.getStatus().metrics.invertedBytes<=250000);
// Cache snapshots retain only the tag context, not the whole shared state.
const shared={favorites:[],recents:[],bookmarks:{large:'example'},novelUserTags:{'n-0':['personal']}};
const context={definitions:new Map([['personal','Personal']]),assignments:shared.novelUserTags};
const cache=new Map();const helper=createNovelsShelfQueryHelpers({...serializers,indexedFacets:true,getMetadataChanges:changes,metadataProviderMatchesFilter,variantIdsForNovel:aliases,userTagsForNovel:()=>[],createUserTagContext:()=>context,getSharedStateForAuth:()=>shared,buildShelfStateRevisions:()=>({}),shelfSearchIndex:s,getShelfSelectionMembership:()=>({favoriteIds:new Set(),recentOrder:new Map(),favoriteCount:0,recentCount:0}),stableHash:v=>createHash('sha256').update(JSON.stringify(v)).digest('hex'),getShelfSelectionSnapshotCache:k=>cache.get(k),setShelfSelectionSnapshotCache:(k,v)=>cache.set(k,v)});
const snap=helper.getOrBuildShelfSelectionSnapshot({items:rows},{},helper.normalizeShelfQuery({}),{shared,revisionBundle:{metadataRevision:5,snapshotRevision:'5'}});assert(!Object.hasOwn(snap.selected,'shared'));assert.equal(snap.selected.userTagContext,context);assert(helper.getOrBuildShelfSelectionSnapshot({items:rows},{},helper.normalizeShelfQuery({}),{shared,revisionBundle:{metadataRevision:5,snapshotRevision:'5'}}).cacheHit);
// Exercise the actual route membership helper without HTTP dependencies.
const routes=require('node:fs').readFileSync(require.resolve('../../server/routes/novels-routes.js'),'utf8');
const start=routes.indexOf('  function getShelfSelectionMembership('),end=routes.indexOf('\n  const { normalizeShelfQuery',start);assert(start>=0&&end>start);
let aliasVisits=0;
const deps={shelfSelectionMembershipCache:new WeakMap(),LIBRARY_SHELF_MEMBERSHIP_CACHE_PASS:'fixture',buildShelfStateRevisions:()=>({favorites:'a',recents:'a'}),variantIdsForNovel:n=>{aliasVisits++;return aliases(n);}};
const membership=new Function(...Object.keys(deps),routes.slice(start,end)+'\nreturn getShelfSelectionMembership;')(...Object.values(deps));
assert.equal(membership(rows,{favorites:[],recents:[]}).favoriteCount,0);assert.equal(aliasVisits,0);
const favorite=membership(rows,{favorites:['alt-0'],recents:[]},{favorites:'b',recents:'a'});assert.equal(favorite.favoriteCount,1);assert.equal(favorite.recentCount,0);assert.equal(aliasVisits,rows.length);
const recent=membership(rows,{favorites:[],recents:[{novelId:'alt-1',ts:10}]},{favorites:'a',recents:'b'});assert.equal(recent.favoriteCount,0);assert.equal(recent.recentCount,1);
console.log(JSON.stringify({pass:'v1188-shelf-index-lifetime',cases,search:s.getStatus(),facet:f.getStatus(),bounded:bounded.getStatus()}));
const root=process.env.TXT_READER_QA_SHELF_BASELINE_ROOT;
if(root){
 const oldSearch=require(path.resolve(root,'server/services/library-shelf-search-index.js')).createLibraryShelfSearchIndex;
 const oldFacet=require(path.resolve(root,'server/services/library-shelf-facet-index.js')).createShelfFacetIndex;
 for(const n of [12510,80000]){
  const list=rowsFor(n);let revision=1,j=null;
  const settings={getMetadataChanges:()=>j,invertedEnabled:false,getAliases:aliases};
  const a=oldSearch(settings),b=createLibraryShelfSearchIndex(settings),fa=oldFacet(values,settings),fb=createShelfFacetIndex(values,settings);
  const query='common',clauses=[{name:'tags',values:['tag-a']},{name:'authors',values:['작가A']}];
  for(const engine of [a,b])engine.filterBase(list,query,{revision:'1'});
  for(const engine of [fa,fb]){engine.buildMask(list,'1',clauses);engine.sortRecent(list,'1',list,compare);}
  const time=fn=>{const t=performance.now(),result=fn();return [performance.now()-t,result];};
  const results={old:[],next:[]};
  for(let i=0;i<5;i++){
   const row=list[i];patchPresentationDisplayFields(row,{...row,tags:['changed',i%2?'common':'other']},['tags']);j=journal(revision,revision+1,[change([row.id],['tags'])]);revision++;
   let expected=null;
   for(const [name,ss,ff] of (i%2?[['next',b,fb],['old',a,fa]]:[['old',a,fa],['next',b,fb]])){
    const [searchMs,matched]=time(()=>ss.filterBase(list,query,{revision:String(revision)}));
    const [facetMs,filtered]=time(()=>ff.buildMask(list,String(revision),clauses).filter(list));
    const [sortMs,sorted]=time(()=>ff.sortRecent(list,String(revision),filtered,compare));
    const digest=createHash('sha256').update(JSON.stringify([ids(matched),ids(sorted)])).digest('hex');
    if(expected===null)expected=digest;else assert.equal(digest,expected);
    results[name].push({searchMs,facetMs,sortMs,digest});
   }
  }
  const median=(arr,key)=>arr.map(x=>x[key]).sort((a,b)=>a-b)[2];
  console.log(JSON.stringify({pass:'v1188-shelf-delta-benchmark',rows:n,rounds:5,old:{searchMs:median(results.old,'searchMs'),facetMs:median(results.old,'facetMs'),sortMs:median(results.old,'sortMs'),search:a.getStatus().metrics,facet:fa.getStatus()},next:{searchMs:median(results.next,'searchMs'),facetMs:median(results.next,'facetMs'),sortMs:median(results.next,'sortMs'),search:b.getStatus().metrics,facet:fb.getStatus()},parity:true}));
 }
}
