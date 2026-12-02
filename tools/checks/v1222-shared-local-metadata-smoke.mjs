import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
// Deterministic IDB transaction adapter: ordered requests, scoped key ranges,
// rollback of writes, and instrumentation of materialized records. Not a real browser.
const root=process.cwd();
const base=pathToFileURL(path.join(root,'public/scripts/rebuild/')).href;
const stores=new Map(['books','texts','state','segments','manifests','stages'].map(n=>[n,new Map()]));
let stats={},failPut=null;const add=(k,n=1)=>stats[k]=(stats[k]||0)+n;
const reset=()=>stats={};const snap=()=>({...stats});
const inside=(k,r)=>r==null||typeof r==='object'&&(r.lower===undefined||(r.lowerOpen?k>r.lower:k>=r.lower))&&(r.upper===undefined||(r.upperOpen?k<r.upper:k<=r.upper))||k===r;
const db={objectStoreNames:{contains:n=>stores.has(n)},close(){},transaction(names,mode){
 names=Array.isArray(names)?names:[names];add('transactions');const work=new Map(names.map(n=>[n,mode==='readwrite'?new Map(stores.get(n)):stores.get(n)]));
 let pending=0,done=false;const tx={error:null};
 const finish=()=>setImmediate(()=>{if(pending||done)return;done=true;if(mode==='readwrite')for(const [n,m] of work)stores.set(n,m);tx.oncomplete?.();});
 tx.abort=()=>{if(done)return;done=true;setImmediate(()=>tx.onabort?.());};
 const req=fn=>{const r={};pending++;setImmediate(()=>{if(done)return;try{r.result=fn();r.onsuccess?.({target:r});}catch(e){tx.error=e;tx.abort();}finally{pending--;finish();}});return r;};
 tx.objectStore=n=>{const m=work.get(n);assert(m,n);const keys=(range)=>[...m.keys()].sort().filter(k=>inside(k,range));return{
 count:range=>req(()=>keys(range).length),get:k=>req(()=>{add(n+'Get');if(n==='texts'&&String(k).startsWith('metadata-shared:'))add('sharedReads');return structuredClone(m.get(k));}),
 getAll:(range,count)=>req(()=>{const ks=keys(range).slice(0,count??Infinity);add(n+'GetAll');add(n+'Rows',ks.length);stats[n+'Peak']=Math.max(stats[n+'Peak']||0,ks.length);return ks.map(k=>structuredClone(m.get(k)));}),
 put:v=>req(()=>{if(failPut?.(n,v))throw Error('injected write failure');m.set(n==='segments'?v.key:v.id,structuredClone(v));}),
 delete:k=>req(()=>{if(typeof k==='object'){add(n+'RangeDelete');for(const key of keys(k))m.delete(key);}else m.delete(k);}),
 openCursor:range=>{const ks=keys(range);let i=0;const r={};const advance=()=>{pending++;setImmediate(()=>{if(done)return;const k=ks[i++];if(k!==undefined)add(n+'CursorRows');r.result=k===undefined?null:{key:k,value:structuredClone(m.get(k)),delete:()=>m.delete(k),continue:advance};r.onsuccess?.();pending--;finish();});};advance();return r;}
 };};finish();return tx;
}};
let version=2;globalThis.indexedDB={open(name,requested){const r={result:db};setImmediate(()=>{if(requested<version){r.error=new DOMException('old version','VersionError');r.onerror?.();return;}if(requested>version){version=requested;r.onupgradeneeded?.();}r.onsuccess?.();});return r;}};
globalThis.IDBKeyRange={bound:(lower,upper,lowerOpen,upperOpen)=>({lower,upper,lowerOpen,upperOpen}),lowerBound:(lower,lowerOpen)=>({lower,lowerOpen})};
globalThis.location={origin:'https://reader.test'};
const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
const store=await import(base+'local/library-store.mjs');
const texts=()=>stores.get('texts'),books=()=>stores.get('books');
const shared=()=>[...texts().values()].filter(r=>r.id.startsWith('metadata-shared:'));
const meta={title:'Series',author:'Writer',description:'Synopsis '.repeat(800),metadata:{providerId:'series'},tags:['fantasy'],unknown:{key:['preserve',2]}};
const file=i=>new File(['Unique text '+i],i+'.txt',{type:'text/plain'});
const a=await store.importLocalFile(file(1),'utf-8',{metadata:meta,episodeTitle:'1'}),b=await store.importLocalFile(file(2),'utf-8',{metadata:meta,episodeTitle:'2'});
assert.equal(version,3);assert.equal(shared().length,1);assert.equal(shared()[0].refs,2);const key=shared()[0].id;
assert.equal(texts().get('metadata:'+a.book.id).sharedKey,key);assert.equal(texts().get('metadata:'+b.book.id).sharedKey,key);
assert.equal((await store.getLocalBook(a.book.id)).title,'Series - 1');assert.deepEqual((await store.getLocalBook(b.book.id)).metadata,meta);
assert.deepEqual((await store.getLocalReaderSnapshot(a.book.id)).book.metadata,meta);
reset();const desc=await store.readLocalShelfDescriptions([...books().values()]);assert.equal(stats.sharedReads,1);assert.equal(desc.get(a.book.id),meta.description.slice(0,1200));
// First edit MUST be tested before duplicate import can initialize a version.
const oldVersion=(await store.getLocalBook(a.book.id)).metadataVersion;
assert.equal(oldVersion,0);assert.equal(a.book.metadataVersion,0);assert.equal(books().get(a.book.id).metadataVersion,0);assert.equal(b.book.metadataVersion,0);
await assert.rejects(store.updateLocalBookMetadata(a.book.id,{author:'Undefined token'},{expectedVersion:undefined}),/다른 창에서/);
await assert.rejects(store.updateLocalBookMetadata(a.book.id,{author:'Invalid token'},{expectedVersion:NaN}),/다른 창에서/);
await store.updateLocalBookMetadata(a.book.id,{author:'Edited'},{expectedVersion:oldVersion});
assert.equal(shared().length,2);assert.equal(texts().get(key).refs,1);assert.equal((await store.getLocalBook(a.book.id)).author,'Edited');assert.equal((await store.getLocalBook(b.book.id)).author,'Writer');assert.deepEqual((await store.getLocalBook(a.book.id)).metadata.unknown,meta.unknown);
const staleBefore=structuredClone([...stores].map(([n,m])=>[n,[...m]]));
await assert.rejects(store.updateLocalBookMetadata(a.book.id,{author:'Stale'},{expectedVersion:oldVersion}),/다른 창에서/);
assert.deepEqual([...stores].map(([n,m])=>[n,[...m]]),staleBefore);
assert.equal((await store.getLocalBook(a.book.id)).metadataVersion,oldVersion+1);
await store.importLocalFile(file(1),'utf-8',{metadata:meta});assert.equal((await store.getLocalBook(a.book.id)).author,'Edited');
// Duplicate import of an unedited work retains the payload and increments revision.
await store.importLocalFile(file(2),'utf-8',{metadata:meta,episodeTitle:'2'});assert.equal(texts().get(key).refs,1);assert.equal((await store.getLocalBook(b.book.id)).metadataVersion,1);
await store.importLocalFile(file(2),'utf-8',{coverBlob:new Blob(['cover'],{type:'image/png'})});assert.equal((await store.getLocalBook(b.book.id)).metadataVersion,2);assert.equal((await store.getLocalBook(b.book.id)).author,'Writer');assert.equal(texts().get(key).refs,1);await assert.rejects(store.updateLocalBookMetadata(b.book.id,{author:'Cover stale'},{expectedVersion:1}),/다른 창에서/);
const legacyId='legacy-no-version';books().set(legacyId,{id:legacyId,title:'Unversioned',hasLocalMetadata:true});texts().set('metadata:'+legacyId,{id:'metadata:'+legacyId,metadata:structuredClone(meta)});
assert.equal((await store.getLocalBook(legacyId)).metadataVersion,0);
await store.updateLocalBookMetadata(legacyId,{author:'Legacy edited'},{expectedVersion:0});await assert.rejects(store.updateLocalBookMetadata(legacyId,{author:'Legacy stale'},{expectedVersion:0}),/다른 창에서/);
await store.deleteLocalBook(legacyId);assert.equal(shared().length,2);

// Legacy inline v2 rows remain intact until explicit compaction. The logical
// catalog marker and metadata version must not change during compaction.
for(let i=0;i<3;i++){const id='legacy-'+i;books().set(id,{id,title:'Legacy '+i,hasLocalMetadata:true,metadataVersion:5,metadata:{providerId:'series'}});texts().set('metadata:'+id,{id:'metadata:'+id,metadata:structuredClone(meta)});}
const previousMarker=structuredClone(stores.get('state').get('last-change'));
let cursor='',migrated=0,visited=0,iterations=0;for(;;){const result=await store.compactLocalMetadataBatch({after:cursor,limit:2});assert(result.visited<=2);migrated+=result.migrated;visited+=result.visited;if(result.done)break;assert(result.next&&result.next!==cursor);cursor=result.next;assert(++iterations<10);}
assert.equal(migrated,3);assert.equal(texts().get(key).refs,4);assert.deepEqual(stores.get('state').get('last-change'),previousMarker);assert.equal(books().get('legacy-0').metadataVersion,5);assert.deepEqual((await store.getLocalBook('legacy-0')).metadata,meta);
const clone=()=>structuredClone([...stores].map(([n,m])=>[n,[...m]]));const before=clone();failPut=(n,v)=>n==='texts'&&v.id==='metadata:'+b.book.id;
await assert.rejects(store.updateLocalBookMetadata(b.book.id,{author:'Should roll back'}));failPut=null;assert.deepEqual(clone(),before);
await store.deleteLocalBook(a.book.id);assert.equal(shared().length,1);assert.equal(texts().get(key).refs,4);
await store.deleteLocalBook(b.book.id);for(let i=0;i<3;i++)await store.deleteLocalBook('legacy-'+i);assert.equal(shared().length,0);
// Missing references fail closed: never synthesize partial metadata or
// accidentally delete the only book when a shared payload is corrupt.
const broken=await store.importLocalFile(file(3),'utf-8',{metadata:meta});const brokenKey=texts().get('metadata:'+broken.book.id).sharedKey;texts().delete(brokenKey);const brokenBefore=clone();await assert.rejects(store.getLocalBook(broken.book.id));await assert.rejects(store.deleteLocalBook(broken.book.id));assert.deepEqual(clone(),brokenBefore);
// Structured-clone types cannot safely share a JSON digest.
const unusual={...meta,unknown:{optional:undefined,date:new Date('2020-01-01'),minusZero:-0}};
const odd='legacy-non-json';books().set(odd,{id:odd,title:'Legacy non JSON',hasLocalMetadata:true,metadataVersion:3});texts().set('metadata:'+odd,{id:'metadata:'+odd,metadata:structuredClone(unusual)});
const compactOdd=await store.compactLocalMetadataBatch({limit:64});assert.equal(compactOdd.migrated,0);assert.equal(texts().get('metadata:'+odd).sharedKey,undefined);assert.deepEqual(texts().get('metadata:'+odd).metadata,unusual);assert.deepEqual((await store.getLocalBook(odd)).metadata,JSON.parse(JSON.stringify(unusual))); 
const canceled=new AbortController();canceled.abort();await assert.rejects(store.compactLocalMetadataBatch({signal:canceled.signal}),{name:'AbortError'});
const stale=await new Promise(resolve=>{const r=indexedDB.open('txt-reader-device-library',2);r.onerror=()=>resolve(r.error.name);});assert.equal(stale,'VersionError');
console.log(JSON.stringify({pass:'v1222-shared-local-metadata',adapter:true,version,sharedPayloadsForTwoBooks:1,descriptionPayloadReads:1,copyOnWrite:true,legacyMigrated:migrated,visited,unchangedJournal:true,rollback:true,lastRefRelease:true,missingPayloadRejected:true,oldVersionRejectedInAdapter:true,nonJsonPreserved:true,cancellation:true,freshVersionZero:true,explicitUndefinedRejected:true,legacyVersionZero:true,staleWriteUnchanged:true,coverOnlyRevision:true}));
