import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]);const load=name=>import(pathToFileURL(path.join(root,name)).href);
const {createShelfSnapshot}=await load('shelf-tools.mjs');
const {buildUnifiedIndex,searchUnifiedIndex}=await load('unified-search.mjs');
const {readLocalSearchHeaders,LOCAL_SEARCH_BATCH}=await load('scripts/rebuild/local/library-store.mjs');
// Deterministic IndexedDB adapter exercising the generated store function,
// including request chaining, transaction completion and cancellation.
const keys=Array.from({length:10000},(_,i)=>'local-'+i.toString(16).padStart(64,'0'));
const raw=keys.map((id,i)=>({id,title:`Ｎovel ${i}`,fileName:`Book ${i}.txt`,path:id,author:'Author',folderPath:i%2?'A':'B',localRelativePath:`Shelf/${i}`,localDeletedAt:i===2?1:0,localHiddenAt:i===3?1:0,metadata:{description:'x'.repeat(1024)},segmentPrefix:'private-data',size:1024}));
let metrics,failBatch=0,hook;
function reset(){metrics={transactions:0,requests:0,peak:0,rows:0,aborts:0};}reset();
const database={close(){},transaction(name,mode){assert.equal(name,'books');assert.equal(mode,'readonly');metrics.transactions++;let pending=0,ended=false;const tx={error:null};
 const finish=()=>setImmediate(()=>{if(!ended&&!pending){ended=true;tx.oncomplete?.();}});
 tx.abort=()=>{if(ended)throw new DOMException('Done','InvalidStateError');ended=true;metrics.aborts++;setImmediate(()=>tx.onabort?.());};
 tx.objectStore=store=>{assert.equal(store,'books');return {getAll(range,count){assert.equal(count,LOCAL_SEARCH_BATCH);metrics.requests++;const r={};pending++;setImmediate(()=>{if(ended)return;try{if(failBatch===metrics.requests){tx.error=new Error('fixture read failed');tx.onerror?.({target:tx});tx.abort();return;}const start=range?keys.indexOf(range.lower)+1:0;if(range)assert.equal(range.lowerOpen,true);r.result=structuredClone(raw.slice(start,start+count));metrics.rows+=r.result.length;metrics.peak=Math.max(metrics.peak,r.result.length);r.onsuccess?.();hook?.();}finally{pending--;finish();}});return r;}};};finish();return tx;}};
globalThis.indexedDB={open(){const r={result:database};setImmediate(()=>r.onsuccess?.());return r;}};
globalThis.IDBKeyRange={lowerBound:(lower,lowerOpen)=>({lower,lowerOpen})};
const headers=await readLocalSearchHeaders();assert.equal(headers.length,9998);assert.deepEqual(metrics,{transactions:1,requests:79,peak:128,rows:10000,aborts:0});const fullMetrics={...metrics};
assert.deepEqual(Object.keys(headers[0]).sort(),['id','title','fileName','path','author','folderPath','localRelativePath'].sort());assert(!headers.some(b=>b.id===keys[2]||b.id===keys[3]));
const {filterLocalCatalog}=await load('scripts/rebuild/local/catalog.mjs');
raw[0].tags=['19세'];const state={novelUserTags:{[keys[1]]:['19세']}};const filtered=await readLocalSearchHeaders({filterBatch:rows=>filterLocalCatalog(rows,new URLSearchParams(),state,{showAdultWorks:false,skipSort:true})});assert.equal(filtered.length,9996);assert(!filtered.some(b=>b.id===keys[0]||b.id===keys[1]));delete raw[0].tags;
const ordinary=buildUnifiedIndex(headers,[]);assert.deepEqual(ordinary,buildUnifiedIndex(raw,[]));
raw[0].hasLocalCover=true;raw[0].localCoverKey='cover-fixture';const coverHeaders=await readLocalSearchHeaders();assert.equal(coverHeaders[0].localCoverKey,'cover-fixture');assert.equal(coverHeaders[0].hasLocalCover,true);assert(!('metadata' in coverHeaders[0]));delete raw[0].hasLocalCover;delete raw[0].localCoverKey;
const bytes=value=>Buffer.byteLength(JSON.stringify(value));const beforeBytes=bytes(raw.filter(b=>!b.localDeletedAt&&!b.localHiddenAt)),projectedBytes=bytes(headers);assert(projectedBytes<beforeBytes);
// Count actual search-text reads rather than claiming a timing improvement.
let visits=0;const instrumented=ordinary.map(row=>({...row,get searchText(){visits++;return row.searchText;}}));
const first=searchUnifiedIndex(instrumented,'novel',{limit:100});assert.equal(first.total,9998);assert.equal(visits,9998);
for(let i=1;i<20;i++){const found=searchUnifiedIndex(instrumented,'ＮOVEL',{offset:i*100});assert.deepEqual(found.rows.map(r=>r.id),ordinary.slice(i*100,i*100+100).map(r=>r.id));}
assert.equal(visits,9998);const repeatedVisits=visits;const last=searchUnifiedIndex(instrumented,'novel',{offset:999999});assert.equal(last.offset,9900);assert.equal(last.rows.length,98);assert.equal(visits,repeatedVisits);
assert.equal(searchUnifiedIndex(instrumented,'novel',{kind:'remote'}).total,0);assert.equal(visits,repeatedVisits);assert.equal(searchUnifiedIndex(instrumented,'novel 9999').total,1);assert(visits>repeatedVisits);
// Aborted reads never return partial results; next read succeeds.
reset();const abort=new AbortController();hook=()=>{if(metrics.rows>=128)abort.abort();};await assert.rejects(readLocalSearchHeaders({signal:abort.signal}),{name:'AbortError'});assert.equal(metrics.rows,128);assert.equal(metrics.aborts,1);hook=null;
reset();failBatch=2;await assert.rejects(readLocalSearchHeaders(),/fixture read failed/);assert.equal(metrics.rows,128);failBatch=0;reset();assert.equal((await readLocalSearchHeaders()).length,9998);
reset();const pre=new AbortController();pre.abort();await assert.rejects(readLocalSearchHeaders({signal:pre.signal}),{name:'AbortError'});assert.equal(metrics.transactions,0);
// The snapshot actually forwards invalidation to an active storage read.
reset();const snapshot=createShelfSnapshot(signal=>readLocalSearchHeaders({signal}));hook=()=>snapshot.invalidate();await assert.rejects(snapshot.get(),{name:'AbortError'});assert.equal(metrics.rows,128);hook=null;reset();assert.equal((await snapshot.get()).length,9998);assert.equal((await snapshot.get()).length,9998);assert.equal(metrics.transactions,1);
console.log(JSON.stringify({pass:'standalone-stage18-projected-search',fixture:raw.length,visible:headers.length,adapter:true,...fullMetrics,fullHeaderJsonBytes:beforeBytes,projectedJsonBytes:projectedBytes,queries:20,searchRowVisits:repeatedVisits,abortRetry:true,scope:'books-only'}));
