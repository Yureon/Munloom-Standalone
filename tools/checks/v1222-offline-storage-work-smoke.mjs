import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
// Deterministic IDB transaction adapter: ordered requests, scoped key ranges,
// rollback of writes, and instrumentation of materialized records. Not a real browser.
const root=process.env.TXT_READER_QA_OFFLINE_ROOT||process.cwd(),observe=process.argv.includes('--observe');
const base=pathToFileURL(path.join(root,'public/scripts/rebuild/')).href;
const stores=new Map(['books','texts','state','segments','manifests','stages'].map(n=>[n,new Map()]));
let stats={};const add=(k,n=1)=>stats[k]=(stats[k]||0)+n;
const reset=()=>stats={};const snap=()=>({...stats});
const inside=(k,r)=>r==null||typeof r==='object'&&(r.lower===undefined||(r.lowerOpen?k>r.lower:k>=r.lower))&&(r.upper===undefined||(r.upperOpen?k<r.upper:k<=r.upper))||k===r;
const db={objectStoreNames:{contains:n=>stores.has(n)},close(){},transaction(names,mode){
 names=Array.isArray(names)?names:[names];add('transactions');const work=new Map(names.map(n=>[n,mode==='readwrite'?new Map(stores.get(n)):stores.get(n)]));
 let pending=0,done=false;const tx={error:null};
 const finish=()=>setImmediate(()=>{if(pending||done)return;done=true;if(mode==='readwrite')for(const [n,m] of work)stores.set(n,m);tx.oncomplete?.();});
 tx.abort=()=>{if(done)return;done=true;setImmediate(()=>tx.onabort?.());};
 const req=fn=>{const r={};pending++;setImmediate(()=>{if(done)return;try{r.result=fn();r.onsuccess?.({target:r});}catch(e){tx.error=e;tx.abort();}finally{pending--;finish();}});return r;};
 tx.objectStore=n=>{const m=work.get(n);assert(m,n);const keys=(range)=>[...m.keys()].sort().filter(k=>inside(k,range));return{
 count:()=>req(()=>m.size),get:k=>req(()=>{add(n+'Get');return structuredClone(m.get(k));}),
 getAll:(range,count)=>req(()=>{const ks=keys(range).slice(0,count??Infinity);add(n+'GetAll');add(n+'Rows',ks.length);stats[n+'Peak']=Math.max(stats[n+'Peak']||0,ks.length);return ks.map(k=>structuredClone(m.get(k)));}),
 put:v=>req(()=>{m.set(n==='segments'?v.key:v.id,structuredClone(v));}),
 delete:k=>req(()=>{if(typeof k==='object'){add(n+'RangeDelete');for(const key of keys(k))m.delete(key);}else m.delete(k);}),
 openCursor:range=>{const ks=keys(range);let i=0;const r={};const advance=()=>{pending++;setImmediate(()=>{if(done)return;const k=ks[i++];if(k!==undefined)add(n+'CursorRows');r.result=k===undefined?null:{key:k,value:structuredClone(m.get(k)),delete:()=>m.delete(k),continue:advance};r.onsuccess?.();pending--;finish();});};advance();return r;}
 };};finish();return tx;
}};
globalThis.indexedDB={open(){const r={result:db};setImmediate(()=>r.onsuccess?.());return r;}};
globalThis.IDBKeyRange={bound:(lower,upper)=>({lower,upper}),lowerBound:(lower,lowerOpen)=>({lower,lowerOpen})};
globalThis.location={origin:'https://reader.test'};
const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
const store=await import(base+'local/library-store.mjs'),{LocalLibraryApi}=await import(base+'local/library-api.mjs');
const id=i=>'local-'+i.toString(16).padStart(64,'0');
for(let i=0;i<4096;i++)stores.get('books').set(id(i),{id:id(i),title:'Book '+i,folderPath:i%4===0?'A/sub':'B',metadataVersion:0,size:100,localDeletedAt:i===2?1:0});
reset();const backup=await store.readLocalBackupRows(new Set([id(7),id(3)]));const selectedBackup=snap();assert.deepEqual(backup.books.map(b=>b.id),[id(3),id(7)]);if(!observe){assert.equal(selectedBackup.booksGet,2);assert.equal(selectedBackup.booksGetAll||0,0);}
await assert.rejects(store.readLocalBackupRows(new Set([id(5000)])),/선택한 작품이 변경/);
const selected=Array.from({length:129},(_,i)=>id(i*20)).reverse();reset();
const sparse=await store.mutateLocalBookRecords(selected,b=>({...b,folderPath:'C'}));assert.deepEqual(sparse.map(b=>b.id),selected.slice().sort());const sparseStats=snap();
reset();const denseIds=Array.from({length:1500},(_,i)=>id(i)).reverse();const dense=await store.mutateLocalBookRecords(denseIds,b=>({...b,marked:true}));assert.deepEqual(dense.map(b=>b.id),denseIds.slice().sort());const denseStats=snap();
reset();const folder=await store.mutateLocalBookRecords([],b=>({...b,folderPath:'D'}),{selectFolder:'A'});assert.equal(folder.length,1024-129);assert(folder.every(b=>b.folderPath==='D'));const folderStats=snap();
const previous=structuredClone(stores.get('books').get(id(0)));await assert.rejects(store.mutateLocalBookRecords(denseIds,b=>{if(b.id===id(200))throw Error('rollback');return {...b,folderPath:'rollback'};}),/rollback/);assert.deepEqual(stores.get('books').get(id(0)),previous);
// Job journal replay retains idempotence, including zero selected records.
const j=await store.mutateLocalBookRecords([id(4)],b=>({...b,job:true}),{journal:records=>({id:'j',requestId:'r',requestFingerprint:'f',n:records.length}),jobRequest:{id:'r',fingerprint:'f'}});assert.equal(j.job.n,1);
const replay=await store.mutateLocalBookRecords([id(4)],()=>{throw Error('must not rerun');},{journal:()=>null,jobRequest:{id:'r',fingerprint:'f'}});assert.deepEqual(replay.job,j.job);
// Range deletion removes exactly one prefix, and leaves other staged data.
const book={...stores.get('books').get(id(5)),segmentPrefix:'book-5',segmentCount:512};stores.get('books').set(book.id,book);
for(let i=0;i<512;i++)stores.get('segments').set('book-5:'+String(i).padStart(8,'0'),{key:'book-5:'+String(i).padStart(8,'0'),text:'x'.repeat(2048)});
stores.get('segments').set('book-50:00000000',{key:'book-50:00000000',text:'keep'});reset();assert(await store.deleteLocalBook(book.id));assert.equal(stores.get('segments').size,1);assert(stores.get('segments').has('book-50:00000000'));const deletion=snap();
const api=new LocalLibraryApi({deviceId:'test'});reset();const result=await api.request('/api/novels/'+id(4)+'/episodes');assert.equal(result.novel.id,id(4));const point=snap();
for(const [k,value] of [['reader-state',{shared:{favorites:[id(4)]}}],['local-shelf.v2',{}],['local-common-shell.v1',{migrated:true}],['library-display',{showAdultWorks:false}],['library-adult-tags',{tags:['adult']} ]])stores.get('state').set(k,{id:k,value});
reset();const state=await api.userData();assert.deepEqual(state.shared.favorites,[id(4)]);const userData=snap();reset();assert.deepEqual(await api.preference(),{showAdultWorks:false,adultTags:['adult']});const preference=snap();api.dispose();
if(!observe){assert.equal(sparseStats.booksGet,129);assert.equal(sparseStats.booksGetAll||0,0);assert.equal(denseStats.booksPeak,128);assert.equal(folderStats.booksPeak,128);assert.equal(deletion.segmentsRangeDelete,1);assert.equal(deletion.segmentsCursorRows||0,0);assert.equal(point.booksGet,1);assert.equal(point.booksGetAll||0,0);assert.equal(userData.transactions,1);assert.equal(preference.transactions,1);}
console.log(JSON.stringify({pass:'v1222-offline-storage-work',adapter:true,observe,selectedBackup,sparse:sparseStats,dense:denseStats,folder:folderStats,deletion,point,userData,preference,rollback:true,journalReplay:true}));
