import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {readLocalCatalogSnapshot}=await load('scripts/rebuild/local/library-store.mjs');
const {LocalLibraryApi}=await load('scripts/rebuild/local/library-api.mjs');
const {createLocalCatalogSelection}=await load('scripts/rebuild/local/catalog.mjs');
const {createUnifiedOrdinaryProjection,selectUnifiedOrdinary,buildUnifiedIndex,searchUnifiedIndex,unifiedQueryCacheStats,allowUnifiedRow}=await load('unified-search.mjs');
const {buildUnifiedFolders,unifiedFacets}=await load('unified-filters.mjs');
const id=n=>'local-'+n.toString(16).padStart(64,'0');
const N=12510,rows=new Map(Array.from({length:N},(_,i)=>[id(i),{id:id(i),title:`Novel ${i}`,author:`Author ${i%7}`,fileName:`Original ${i}.txt`,folderPath:`Folder ${i%23}`,tags:['Fantasy'],importOrigins:['local-file']} ]));
let marker={revision:'r1',changes:[]},gets=0,fulls=0;
// Adapter supplies committed headers and the actual revision marker to the
// emitted native storage reader. No substitute implementation of its delta.
const database={close(){},transaction(names,mode){assert.deepEqual(names,['books','state']);assert.equal(mode,'readonly');let pending=0,ended=false;const tx={};const finish=()=>setImmediate(()=>{if(!pending&&!ended){ended=true;tx.oncomplete?.();}});const request=value=>{pending++;const r={};setImmediate(()=>{r.result=structuredClone(value);try{r.onsuccess?.();}finally{pending--;finish();}});return r;};tx.objectStore=name=>name==='state'?{get:key=>{assert.equal(key,'last-change');return request(marker);}}:{get:key=>{gets++;return request(rows.get(key));},getAll:()=>{fulls++;return request([...rows.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0));}};finish();return tx;}};
globalThis.indexedDB={open(){const r={result:database};setImmediate(()=>r.onsuccess?.());return r;}};
const state={favorites:new Set(),recents:[],novelUserTags:{}},preference={showAdultWorks:true,adultTags:['19세']};
let raw=await readLocalCatalogSnapshot();const api=Object.create(LocalLibraryApi.prototype);
Object.assign(api,{catalogSnapshot:raw,selection:createLocalCatalogSelection(),serial:0,disposed:false,books:async()=>raw.rows,stateForQuery:async()=>state,preference:async()=>preference});
const projection=createUnifiedOrdinaryProjection(),signal=new AbortController().signal;
const sources=[{kind:'linked',token:'e'.repeat(64),name:'Novel 5'},{kind:'opfs',token:'f'.repeat(64),name:'Novel 6'}];
const remote={profiles:[{id:'p',provider:'google',label:'Drive'}],recent:[],indexes:[{profileId:'p',rows:[{name:'Novel 1',trail:[],key:'file',path:'X'}]}]};
let index,prior;
async function rebuild(){api.catalogSnapshot=raw;const selected=await selectUnifiedOrdinary({api,state},signal);assert.strictEqual(selected.snapshot,raw);const h={favorites:[...state.favorites],recents:[state.recents],novelUserTags:state.novelUserTags};const allow=r=>allowUnifiedRow(r,preference,state);const fresh=buildUnifiedIndex(selected.books,sources,remote,h,new Map(),allow);prior=index;index=buildUnifiedIndex(selected.books,sources,remote,h,new Map(),allow,{ordinaryProjection:projection,snapshot:selected.snapshot});assert.deepEqual(index,fresh);assert.notStrictEqual(index,prior);assert.equal(unifiedQueryCacheStats(index).entries,0);return fresh;}
function commit(next,changed){marker={revision:next,changes:[{from:marker.revision,to:next,ids:changed}]};}
await rebuild();assert.equal(fulls,1);assert.equal(projection.diagnostics().projected,N);assert.equal(projection.diagnostics().retained,N);
searchUnifiedIndex(index,'novel',{browse:true});const oldFolders=buildUnifiedFolders(index),oldFacets=unifiedFacets(index);
// Same committed snapshot: no normalization of ordinary rows, even though
// external rows are re-evaluated and the new query cache starts empty.
await rebuild();assert.equal(projection.diagnostics().projected,N);assert.equal(projection.diagnostics().reused,N);
rows.set(id(1),{...rows.get(id(1)),title:'ZZZ Changed',folderPath:'New folder',tags:['new tag']});rows.set(id(2),{...rows.get(id(2)),localDeletedAt:1});rows.delete(id(3));rows.set(id(N),{id:id(N),title:'AAA Added',tags:['new tag']});commit('r2',[id(1),id(2),id(3),id(N)]);
raw=await readLocalCatalogSnapshot(raw);assert.equal(gets,4);assert.equal(fulls,1);assert.equal(raw.changedIds.length,4);
let before=projection.diagnostics();await rebuild();let after=projection.diagnostics();assert.equal(after.projected-before.projected,2);assert.equal(after.reused-before.reused,N-3);assert(!index.some(r=>r.id===id(2)||r.id===id(3)));assert.equal(index.find(r=>r.id===id(1)).title,'ZZZ Changed');assert.strictEqual(index.find(r=>r.id===id(4)),prior.find(r=>r.id===id(4)));assert.equal(searchUnifiedIndex(index,'new tag',{browse:true}).total,2);assert.notStrictEqual(buildUnifiedFolders(index),oldFolders);assert.notStrictEqual(unifiedFacets(index),oldFacets);
// Restore + independent mutable user data, even on the same raw snapshot.
rows.set(id(2),{...rows.get(id(2)),localDeletedAt:0});commit('r3',[id(2)]);raw=await readLocalCatalogSnapshot(raw);state.favorites.add(id(4));state.recents.push({novelId:id(5),ts:42});state.novelUserTags[id(6)]=['custom'];before=projection.diagnostics();await rebuild();after=projection.diagnostics();assert.equal(after.projected-before.projected,4);assert(index.some(r=>r.id===id(2)));assert.equal(searchUnifiedIndex(index,'',{browse:true,scope:'favorites'}).total,1);assert.equal(searchUnifiedIndex(index,'custom',{browse:true}).total,1);
state.novelUserTags[id(6)][0]='19세';preference.showAdultWorks=false;await rebuild();assert(!index.some(r=>r.id===id(6)||r.kind!=='ordinary'));preference.showAdultWorks=true;state.novelUserTags[id(6)][0]='restored';await rebuild();assert.equal(searchUnifiedIndex(index,'restored',{browse:true}).total,1);
// Missing journal chain => actual native full read, not reuse of old rows.
marker={revision:'r4',changes:[]};rows.set(id(4),{...rows.get(id(4)),title:'Legacy edit'});raw=await readLocalCatalogSnapshot(raw);before=projection.diagnostics();await rebuild();after=projection.diagnostics();assert.equal(fulls,2);assert.equal(after.full-before.full,1);assert.equal(after.projected-before.projected,N);assert.equal(index.find(r=>r.id===id(4)).title,'Legacy edit');
projection.clear();assert.equal(projection.diagnostics().retained,0);before=projection.diagnostics();await rebuild();assert.equal(projection.diagnostics().projected-before.projected,N);
// No committed revision => no cached projection, including legacy adapter.
raw={rows:raw.rows,revision:null};await rebuild();assert.equal(projection.diagnostics().retained,0);
console.log(JSON.stringify({pass:'stage111',fixture:N,firstFullProjected:N,sameSnapshotProjected:0,changedHeadersRead:4,changedVisibleProjected:2,unchangedReused:N-3,fullFallback:true,userHistoryAndTags:true,policy:true,queryFacetFolderInvalidation:true,clear:true,actualNativeCatalogReader:true,browser:false}));
