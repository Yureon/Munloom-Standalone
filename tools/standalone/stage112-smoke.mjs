import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(resolve(process.argv[2],n)).href);
const {buildUnifiedFolders,unifiedFacets,createUnifiedAggregationTracker,unifiedAggregateStats}=await load('unified-filters.mjs');
const {buildUnifiedIndex,createUnifiedOrdinaryProjection,createUnifiedExternalTextCache}=await load('unified-search.mjs');
const N=12510, books=Array.from({length:N},(_,i)=>({id:'book-'+i,title:'Novel '+i,author:'Author '+i%31,folderPath:'Shelf '+i%171+'/Sub '+i%9,tags:['Fantasy','FANTASY','Tag '+i%12],publicationStatus:'ongoing',importOrigins:['local-file']}));
const external=[{kind:'linked',token:'a'.repeat(64),name:'Ｅxternal file'},{kind:'opfs',token:'b'.repeat(64),name:'Other file'}];
const remote={profiles:[{id:'g',provider:'google',label:'Drive'},{id:'s',provider:'s3',label:'Drive'}],recent:[],indexes:[{profileId:'g',identity:'v1',at:1,rows:[{key:'x',trail:['opaque','visible'],name:'Remote A',path:'Named leaf'}]},{profileId:'s',identity:'v1',at:1,rows:[{key:'y',trail:['other'],name:'Remote B',path:'Other leaf'}]}]};
const tracker=createUnifiedAggregationTracker(),ordinaryProjection=createUnifiedOrdinaryProjection(),externalTextCache=createUnifiedExternalTextCache();
let snapshot={rows:books,revision:'1'},history={},metadata=new Map(),allowed=()=>true;
const make=()=>buildUnifiedIndex(snapshot.rows,external,remote,history,metadata,allowed,{ordinaryProjection,snapshot,aggregationTracker:tracker,externalTextCache});
const cold=()=>buildUnifiedIndex(snapshot.rows,external,remote,history,metadata,allowed);
let index=make();assert.deepEqual(index,cold());
function compare(index,kind='all'){
 const expected=cold();const folders=buildUnifiedFolders(index,kind),facets=unifiedFacets(index,kind);
 assert.deepEqual([...folders],[...buildUnifiedFolders(expected,kind)]);assert.deepEqual(facets,unifiedFacets(expected,kind));return {folders,facets};
}
const initial=compare(index);const initialStats=unifiedAggregateStats(index);assert.equal(initialStats.folders.mode,'full');assert.equal(initialStats.facets.mode,'full');
const previous=index;const previousSnapshot=snapshot;
// Changing the first representative casing, removing a leaf, adding and moving
// rows must not change order or spelling relative to the original cold path.
const nextRows=books.slice(2);nextRows[0]={...nextRows[0],title:'AAA Changed',folderPath:'shelf 0/SUB 0',tags:['fantasy','Different'],author:'AUTHOR 0',publicationStatus:'complete'};nextRows.push({...books[0],id:'new',title:'ZZZ Added',folderPath:'NEW/path',tags:['Other']});
snapshot={rows:nextRows,revision:'2',deltaFrom:new WeakRef(previousSnapshot.rows),changedIds:[books[0].id,books[1].id,books[2].id,'new']};
index=make();assert.deepEqual(index,cold());const result=compare(index),stats=unifiedAggregateStats(index);
assert.equal(stats.folders.mode,'delta');assert.equal(stats.facets.mode,'delta');assert(stats.folders.updates<40);assert(stats.facets.updates<40);assert.equal(result.folders.get('').count,N-1+external.length+2);assert.equal(initial.folders.get('').count,N+external.length+2);assert.equal(externalTextCache.diagnostics().reused,4);
assert.equal(result.facets.tag.find(v=>v.value.toLowerCase()==='fantasy').value,'fantasy');
// Source-scoped plans, origin changes and policy changes must remain exact.
compare(index,'stored');const oldIndex=index;history={novelUserTags:{[nextRows[0].id]:['custom']}};metadata=new Map([['external:linked:'+'a'.repeat(64),{title:'New metadata',tags:['Safe'],author:'External author',rating:'general'}]]);
index=make();assert.deepEqual(index,cold());compare(index,'stored');assert.equal(unifiedAggregateStats(index).facets.mode,'delta');compare(index,'all');assert(index.some(r=>r.title==='New metadata'));assert(!oldIndex.some(r=>r.title==='New metadata'));
const retained=index;allowed=r=>r.kind==='ordinary';index=make();compare(index);assert(!index.some(r=>r.kind!=='ordinary'));assert.equal(retained.filter(r=>r.kind!=='ordinary').length,4);
// Reordering reused rows must rebuild first-label representatives without
// altering counts, including collator ties.
const t=createUnifiedAggregationTracker(),r1={kind:'ordinary',folderPath:'Case',tags:['Tag'],author:'Á'},r2={kind:'ordinary',folderPath:'case',tags:['tag'],author:'A'};
const a=t.publish([r1,r2]);buildUnifiedFolders(a);unifiedFacets(a);const b=t.publish([r2,r1]);assert.deepEqual(buildUnifiedFolders(b),buildUnifiedFolders([r2,r1]));assert.deepEqual(unifiedFacets(b),unifiedFacets([r2,r1]));assert.equal(unifiedAggregateStats(b).facets.mode,'full');
// Repeated deltas with source changes and hidden provider prefixes.
const fuzz=createUnifiedAggregationTracker();let seed=123456,rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
let sample=Array.from({length:200},(_,i)=>({kind:'ordinary',id:String(i),title:'Book '+i,folderPath:['A','a','A/B','C/D',''][i%5],tags:['T'+i%7,'t'+i%7],author:'Writer '+i%9,origins:['local-file']}));
let current=fuzz.publish(sample);buildUnifiedFolders(current);unifiedFacets(current);
for(let step=0;step<30;step++){
 const next=current.slice(),at=rand(next.length);next.splice(at,1);next.splice(rand(next.length+1),0,{kind:'ordinary',id:'new'+step,folderPath:['X','x','A/B','C/D',''][rand(5)],tags:['Tag '+rand(10),'T'+rand(7)],author:'Writer '+rand(9),origins:['local-file']});
 const old=current;current=fuzz.publish(next);const plain=next.slice();assert.deepEqual([...buildUnifiedFolders(current)],[...buildUnifiedFolders(plain)]);assert.deepEqual(unifiedFacets(current),unifiedFacets(plain));assert.equal(unifiedAggregateStats(current).folders.mode,'delta');assert(old.length===200);
}
// Large change fallback, tracker clear, and untrusted callers retain cold semantics.
const small=t.publish([r1]);buildUnifiedFolders(small);unifiedFacets(small);t.clear();const cleared=t.publish([r2]);buildUnifiedFolders(cleared);unifiedFacets(cleared);assert.equal(unifiedAggregateStats(cleared).facets.mode,'full');
const huge=t.publish(Array.from({length:25001},(_,i)=>({kind:'ordinary',folderPath:'x',tags:['a'],title:String(i)})));assert.equal(buildUnifiedFolders(huge).get('').count,25001);assert.equal(unifiedFacets(huge).tag[0].count,25001);assert.deepEqual(unifiedAggregateStats(huge),{});
const cache=createUnifiedExternalTextCache();cache.begin();for(let i=0;i<5000;i++)cache.normalize('Test '+i);cache.end();assert.equal(cache.diagnostics().entries,4096);cache.begin();assert.equal(cache.normalize('Test 1'),'test 1');assert.equal(cache.normalize('Ｆresh'),'fresh');cache.end();assert.equal(cache.diagnostics().entries,2);cache.clear();assert.equal(cache.diagnostics().entries,0);
console.log(JSON.stringify({pass:'stage112',books:N,initial:initialStats,delta:stats,externalText:externalTextCache.diagnostics(),coldEquality:true,sourcePolicy:true,representativeOrder:true,largeFallback:true}));
