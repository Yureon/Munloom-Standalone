import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=name=>import(pathToFileURL(resolve(process.argv[2],name)).href);
const {localCatalogQuery}=await load('scripts/rebuild/local/catalog.mjs');
const {buildUnifiedIndex,searchUnifiedIndex,allowUnifiedRow}=await load('unified-search.mjs');
const {buildUnifiedFolders,createUnifiedAggregationTracker,unifiedSourceMatches,unifiedDetailParams}=await load('unified-filters.mjs');
const {visibleUnifiedFolder}=await load('unified-navigation.mjs');
const key=(...parts)=>JSON.stringify(parts),id=i=>'local-'+i.toString(16).padStart(64,'0');
const tags=['Fantasy','FANTASY','판타지','Comma,Tag','Ｆａｎｔａｓｙ','19세','É',' I ','Σ',''];
const paths=['A/B','a/b','A > B','A\\B','A/../B','A/./B','', 'Σ/ΟΣ', 'X'.repeat(129),Array.from({length:12},(_,i)=>'Depth '+i).join('/')];
const books=Array.from({length:1200},(_,i)=>({id:id(i),title:'Book '+i,folderPath:paths[i%paths.length],author:['Writer','WRITER','É',''][i%4],tags:[tags[i%10],tags[(i+3)%10]],genres:[tags[(i+1)%10]],publicationStatus:['complete','ongoing',''][i%3],addedAt:i,localHiddenAt:i%97===0?1:0,localDeletedAt:i%103===0?1:0}));
const sources=[{kind:'linked',token:'b'.repeat(64),name:'Linked'},{kind:'opfs',token:'c'.repeat(64),name:'OPFS'}];
const remote={profiles:[{id:'p1',provider:'google',label:'Same label'},{id:'p2',provider:'s3',label:'Same label'}],recent:[{profileId:'p1',key:'unlabelled',trail:['unknown'],name:'Unknown',mode:'full',token:'a'.repeat(64)}],indexes:[{profileId:'p1',rows:[{key:'x',trail:['hidden','leaf'],path:'Label',name:'Remote A'}]},{profileId:'p2',rows:[{key:'x',trail:['hidden','leaf'],path:'Other',name:'Remote B'}]}]};
const history={favorites:[id(1),id(2)],novelUserTags:{[id(1)]:['Custom'],[id(2)]:['Excluded']}};
const tracker=createUnifiedAggregationTracker();
const build=(rows,tracked)=>buildUnifiedIndex(rows,sources,remote,history,new Map(),r=>allowUnifiedRow(r,{showAdultWorks:true}),tracked?{aggregationTracker:tracker}:{});
const index=build(books,true);
let checked=0;
// Passing an explicit user-tag map forces the original general matcher even
// for an empty map. The mixed projection already includes user tags in rows.
for(const tag of [[],['Fantasy'],['Comma,Tag'],['Ｆａｎｔａｓｙ'],['Custom'],['É'],['Σ',' I ']])for(const excludeTag of [[],['Fantasy'],['Excluded','Σ']])for(const author of [[],['Writer'],['É']])for(const status of [[],['complete'],['ongoing']]){
 const details={tag,excludeTag,author,status,excludeStatus:['ongoing']};
 for(const scope of ['all','favorites']){
  const p=unifiedDetailParams(details);p.set('q','book');p.set('scope',scope);
  const fast=localCatalogQuery(p,{}, {standaloneProjection:true}),reference=localCatalogQuery(p,{novelUserTags:{}},{standaloneProjection:true});
  const expected=index.filter(reference.matches);assert.deepEqual(index.filter(fast.matches),expected);
  const actual=searchUnifiedIndex(index,'book',{browse:true,scope,details,limit:100});assert.equal(actual.total,expected.length);assert.deepEqual(actual.rows,expected.slice(0,100));checked++;
 }
}
// General matcher fallbacks retain user tags and other filter semantics.
for(const [name,value] of [['folder','a'],['category','b'],['excludeFolder','a'],['metadataStatus','missing']]){
 const p=new URLSearchParams([[name,value]]);const a=localCatalogQuery(p,{}, {standaloneProjection:true}),b=localCatalogQuery(p,{novelUserTags:{}},{standaloneProjection:true});assert.deepEqual(index.filter(a.matches),index.filter(b.matches));
}
const adultParams=new URLSearchParams([['tag','19세']]);assert.equal(index.filter(localCatalogQuery(adultParams,{}, {standaloneProjection:true,showAdultWorks:false}).matches).length,0);
const userParams=new URLSearchParams([['tag','extra']]);assert.equal(index.filter(localCatalogQuery(userParams,{novelUserTags:{[id(1)]:['extra']}},{standaloneProjection:true}).matches).length,1);
for(const kind of ['all','ordinary','remote-all','remote','remote-index','linked','opfs','stored','origin:local-file']){
 const tree=buildUnifiedFolders(index,kind),cold=buildUnifiedFolders(build(books,false),kind);assert.deepEqual([...tree],[...cold]);
 for(const folder of [...tree.keys(),key('ordinary','missing'),key('remote','p1','hidden')]){
  const expected=index.filter(r=>unifiedSourceMatches(r,kind)&&visibleUnifiedFolder(r,tree)===folder);
  const result=searchUnifiedIndex(index,'',{browse:true,kind,folder,directFolder:true,limit:100});assert.equal(result.total,expected.length);assert.deepEqual(result.rows,expected.slice(0,100));checked++;
 }
}
// A new snapshot with different first spelling must not retain prior folder
// labels or query memo entries. Remote opaque ancestors remain hidden.
const moved=books.map((b,i)=>i===1?{...b,folderPath:'Moved/Folder'}:b),next=build(moved,true);
assert.deepEqual([...buildUnifiedFolders(next)],[...buildUnifiedFolders(build(moved,false))]);
assert.equal(searchUnifiedIndex(next,'',{browse:true,directFolder:true,folder:key('ordinary','moved','folder')}).total,1);
assert.equal(buildUnifiedFolders(next).has(key('remote','p1','hidden')),false);
// Go beyond the scratch memo capacity. No entry may be dropped.
const huge=buildUnifiedIndex(Array.from({length:5000},(_,i)=>({id:id(i),title:'Unique '+i,folderPath:'Unique '+i})),[]);
assert.equal(buildUnifiedFolders(huge).get('').count,5000);assert.equal(searchUnifiedIndex(huge,'',{browse:true,directFolder:true,folder:key('ordinary','unique 4999')}).total,1);
console.log(JSON.stringify({pass:'stage138',comparisons:checked,uniquePaths:5000,detailFallback:true,adultPolicy:true,sourceIsolation:true,folderLabels:true,missingAncestors:true,snapshotInvalidation:true,browser:false}));
