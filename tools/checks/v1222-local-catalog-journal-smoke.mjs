import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
// Deterministic IDB transaction adapter: ordered requests, scoped key ranges,
// rollback of writes, and instrumentation of materialized records. Not a real browser.
const root=process.cwd();
const base=pathToFileURL(path.join(root,'public/scripts/rebuild/')).href;
const stores=new Map(['books','texts','state','segments','manifests','stages','progress'].map(n=>[n,new Map()]));
let abortOnBookAdd=null,afterPreparedBatch=null;let stats={};const add=(k,n=1)=>stats[k]=(stats[k]||0)+n;
const reset=()=>stats={};const snap=()=>({...stats});
const inside=(k,r)=>r==null||typeof r==='object'&&(r.lower===undefined||(r.lowerOpen?k>r.lower:k>=r.lower))&&(r.upper===undefined||(r.upperOpen?k<r.upper:k<=r.upper))||k===r;
const db={objectStoreNames:{contains:n=>stores.has(n)},close(){},transaction(names,mode){
 names=Array.isArray(names)?names:[names];add('transactions');const work=new Map(names.map(n=>[n,mode==='readwrite'?new Map(stores.get(n)):stores.get(n)]));
 let pending=0,done=false;const tx={error:null};
 const finish=()=>setImmediate(()=>{if(pending||done)return;done=true;if(mode==='readwrite')for(const [n,m] of work)stores.set(n,m);if(mode==='readwrite'&&names.includes('segments')&&names.includes('stages')&&!names.includes('books')&&[...work.get('stages').values()].some(row=>row.parent)){add('preparedBatches');if(afterPreparedBatch){const hook=afterPreparedBatch;afterPreparedBatch=null;hook();}}tx.oncomplete?.();});
 tx.abort=()=>{if(done)return;done=true;setImmediate(()=>tx.onabort?.());};
 const req=fn=>{const r={};pending++;setImmediate(()=>{if(done)return;try{r.result=fn();r.onsuccess?.({target:r});}catch(e){tx.error=e;tx.abort();}finally{pending--;finish();}});return r;};
 tx.objectStore=n=>{const m=work.get(n);assert(m,n);const keys=(range)=>[...m.keys()].sort().filter(k=>inside(k,range));return{
 count:range=>req(()=>keys(range).length),get:k=>req(()=>{add(n+'Get');if(n==='texts'&&String(k).startsWith('cover:'))add('coverPayloadReads');return structuredClone(m.get(k));}),getKey:k=>req(()=>{if(n==='texts'&&String(k).startsWith('cover:'))add('coverKeyReads');return m.has(k)?k:undefined;}),
 getAllKeys:range=>req(()=>keys(range)),
 add:v=>req(()=>{if(n==='segments'&&names.includes('books'))add('finalSegmentWrites');const key=n==='segments'?v.key:v.id;if(m.has(key))throw Error('duplicate');m.set(key,structuredClone(v));if(n==='books'&&abortOnBookAdd)abortOnBookAdd.abort();}),
 getAll:(range,count)=>req(()=>{const ks=keys(range).slice(0,count??Infinity);add(n+'GetAll');add(n+'Rows',ks.length);stats[n+'Peak']=Math.max(stats[n+'Peak']||0,ks.length);return ks.map(k=>structuredClone(m.get(k)));}),
 put:v=>req(()=>{m.set(n==='segments'?v.key:v.id,structuredClone(v));}),
 delete:k=>req(()=>{if(typeof k==='object'){add(n+'RangeDelete');for(const key of keys(k))m.delete(key);}else m.delete(k);}),
 openCursor:range=>{const ks=keys(range);let i=0;const r={};const advance=()=>{pending++;setImmediate(()=>{if(done)return;const k=ks[i++];if(k!==undefined)add(n+'CursorRows');r.result=k===undefined?null:{key:k,value:structuredClone(m.get(k)),delete:()=>m.delete(k),continue:advance};r.onsuccess?.();pending--;finish();});};advance();return r;}
 };};finish();return tx;
}};
globalThis.indexedDB={open(){const r={result:db};setImmediate(()=>r.onsuccess?.());return r;}};
globalThis.IDBKeyRange={bound:(lower,upper,lowerOpen=false,upperOpen=false)=>({lower,upper,lowerOpen,upperOpen}),lowerBound:(lower,lowerOpen)=>({lower,lowerOpen})};
globalThis.location={origin:'https://reader.test'};
const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
const store=await import(base+'local/library-store.mjs'),{LocalLibraryApi}=await import(base+'local/library-api.mjs');
const id=i=>'local-'+i.toString(16).padStart(64,'0');
for(let i=0;i<4096;i++)stores.get('books').set(id(i),{id:id(i),title:'Book '+i,folderPath:i%4===0?'A/sub':'B',metadataVersion:0,size:100,localDeletedAt:i===2?1:0});
// First snapshot has no journal until the first committed writer.
let snapshot=await store.readLocalCatalogSnapshot();assert.equal(snapshot.rows.length,4096);assert.equal(snapshot.revision,null);
await store.mutateLocalBookRecords([id(1)],b=>({...b,title:'First edit'}));
snapshot=await store.readLocalCatalogSnapshot(snapshot);assert(snapshot.revision);
const untouched=snapshot.rows.find(b=>b.id===id(3));
reset();const same=await store.readLocalCatalogSnapshot(snapshot);assert.equal(same,snapshot);assert.equal(stats.booksRows||0,0);assert.equal(stats.booksGet||0,0);const unchanged=snap();
// Missed notifications: distinct tab module, no BroadcastChannel. Apply two
// writes, including delete, in one consistent read snapshot.
const other=await import(base+'local/library-store.mjs?tab=other');
await other.mutateLocalBookRecords([id(1),id(4)],b=>({...b,title:'Changed '+b.id}));
await other.deleteLocalBook(id(5));
reset();const changed=await store.readLocalCatalogSnapshot(snapshot);const delta=snap();assert.equal(delta.booksGet,3);assert.equal(delta.booksRows||0,0);assert.equal(changed.rows.length,4095);assert.equal(changed.rows.find(b=>b.id===id(3)),untouched);assert.deepEqual(changed.rows,await store.listLocalBooks({includeTrashed:true}));
// Rollback must not advance the journal or change headers.
const marker=structuredClone(stores.get('state').get('last-change'));await assert.rejects(other.mutateLocalBookRecords([id(0),id(1)],b=>{if(b.id===id(1))throw Error('abort');return {...b,title:'bad'};}),/abort/);assert.deepEqual(stores.get('state').get('last-change'),marker);assert.equal(await store.readLocalCatalogSnapshot(changed),changed);
// API invalidation retains baseline but still checks committed state.
const api=new LocalLibraryApi({deviceId:'test'});const initial=await api.books();api.stateForQuery=async()=>({});api.preference=async()=>({showAdultWorks:true});const selected=await api.select(new URLSearchParams('limit=48'));const nextPage=await api.select(new URLSearchParams('limit=48&offset=48'));assert.strictEqual(selected.books,nextPage.books);const facetBefore=await api.request('/api/novels/shelf/filters');const facetRepeat=await api.request('/api/novels/shelf/filter-tags?limit=10');assert.equal(facetRepeat.total,facetBefore.facets.tags.length);assert.equal(api.facetSelection.diagnostics().hits,1);await other.mutateLocalBookRecords([id(3)],b=>({...b,title:'API update',author:'Changed author',tags:['changed-tag']}));api.invalidate();reset();const apiRows=await api.books();const apiDelta=snap();assert.equal(apiDelta.booksGet,1);assert.equal(apiRows.find(b=>b.id===id(3)).title,'API update');assert.equal(apiRows.find(b=>b.id===id(10)),initial.find(b=>b.id===id(10)));const afterSelection=await api.select(new URLSearchParams());assert.equal(api.selection.diagnostics().delta,1);assert.equal(api.selection.diagnostics().tested,initial.length+1);const {filterLocalCatalog}=await import(base+'local/catalog.mjs');assert.deepEqual(afterSelection.books,filterLocalCatalog(apiRows,new URLSearchParams(),{}));const facetAfter=await api.request('/api/novels/shelf/filters');assert(facetAfter.facets.tags.some(x=>x.value==='changed-tag'&&x.count===1));assert.equal(api.facetSelection.diagnostics().delta,1);assert.equal(api.facetSelection.diagnostics().contributions,selected.books.length+2);api.dispose();
// Bounded history overflow and legacy reset always force a complete read.
let previous=await store.readLocalCatalogSnapshot();for(let i=0;i<33;i++)await other.mutateLocalBookRecords([id(6)],b=>({...b,title:String(i)}));reset();const overflow=await store.readLocalCatalogSnapshot(previous);assert.equal(stats.booksRows,4095);assert.deepEqual(overflow.rows,await store.listLocalBooks({includeTrashed:true}));
previous=overflow;await other.mutateLocalBookRecords(Array.from({length:513},(_,i)=>id(i+10)),b=>({...b,flag:true}));reset();const large=await store.readLocalCatalogSnapshot(previous);assert.equal(stats.booksRows,4095);assert.equal(stores.get('state').get('last-change').changes.length,0);
stores.get('state').set('last-change',{id:'last-change',at:Date.now()});stores.get('books').delete(id(12));reset();const legacy=await store.readLocalCatalogSnapshot(large);assert.equal(legacy.revision,null);assert.equal(stats.booksRows,4094);assert.deepEqual(legacy.rows,await store.listLocalBooks({includeTrashed:true}));
// Real mutation entry points (adapter-backed): metadata, import, duplicate
// restore and delete. All must advance the same journal atomically.
await store.mutateLocalBookRecords([id(1)],b=>({...b,localHiddenAt:1}));let tracked=await store.readLocalCatalogSnapshot();
await store.updateLocalBookMetadata(id(1),{title:'Metadata edit'},{expectedVersion:0});reset();let next=await store.readLocalCatalogSnapshot(tracked);assert.equal(stats.booksGet,1);assert.equal(next.rows.find(b=>b.id===id(1)).title,'Metadata edit');
const file=new File(['A unique short local journal fixture'], 'journal.txt',{type:'text/plain'});const imported=await store.importLocalFile(file,'utf-8');reset();tracked=await store.readLocalCatalogSnapshot(next);assert.equal(stats.booksGet,1);assert(tracked.rows.some(b=>b.id===imported.book.id));assert.deepEqual(tracked.rows,await store.listLocalBooks({includeTrashed:true}));
await store.mutateLocalBookRecords([imported.book.id],b=>({...b,localHiddenAt:1}));next=await store.readLocalCatalogSnapshot(tracked);const restored=await store.importLocalFile(file,'utf-8');assert(restored.restored);reset();tracked=await store.readLocalCatalogSnapshot(next);assert.equal(stats.booksGet,1);assert.equal(tracked.rows.find(b=>b.id===imported.book.id).localHiddenAt,0);
const noOp=await store.importLocalFile(file,'utf-8');assert(noOp.duplicate&&!noOp.restored);assert.equal(await store.readLocalCatalogSnapshot(tracked),tracked);
console.log(JSON.stringify({pass:'v1222-local-catalog-journal',adapter:true,initial:4096,unchanged,delta,apiDelta,rollback:true,overflow:true,large:true,legacy:true,metadataImportRestore:true}));

// Full archive round trip through staged payloads with atomic commit abort.
const {createLocalLibraryBackup,restoreLocalLibraryBackup}=await import(base+'local/library-backup.mjs');
const archiveId=imported.book.id,sourceText='A unique short local journal fixture';
const archive=await createLocalLibraryBackup({bookIds:[archiveId]});
await store.deleteLocalBook(archiveId);assert(!stores.get('books').has(archiveId));
abortOnBookAdd=new AbortController();try{await assert.rejects(restoreLocalLibraryBackup(archive,{signal:abortOnBookAdd.signal}));}finally{abortOnBookAdd=null;}
assert(!stores.get('books').has(archiveId));assert.equal(stores.get('stages').size,0);assert(![...stores.get('segments').keys()].some(k=>k.startsWith('backup-stage-')));
const committed=await restoreLocalLibraryBackup(archive);assert.equal(committed.count,1);assert.equal(await store.readLocalRange(archiveId,0,sourceText.length),sourceText);
assert.equal(stores.get('stages').size,0);assert(![...stores.get('segments').keys()].some(k=>k.startsWith('backup-stage-')));
assert.equal((await restoreLocalLibraryBackup(archive)).skipped,1);assert.equal(stores.get('stages').size,0);
await assert.rejects(restoreLocalLibraryBackup(new Blob([archive.slice(0,-1),'x'])));assert.equal(stores.get('stages').size,0);
console.log(JSON.stringify({stagedBackupRoundTrip:true,atomicAbort:true,duplicate:true,checksum:true,stageCleanup:true,adapter:true}));
const {writeStagedLocalLibraryBackup}=await import(base+'local/library-backup.mjs');
const written=[];const freshArchive=await createLocalLibraryBackup({bookIds:[archiveId]});
const staged=await writeStagedLocalLibraryBackup(async(part,index,count)=>{assert.equal(index,0);assert.equal(count,1);written.push(await new Response(part).blob());},{bookIds:[archiveId]});
assert.equal(staged.count,1);assert.equal(staged.bytes,written[0].size);
assert.deepEqual(new Uint8Array(await written[0].arrayBuffer()),new Uint8Array(await freshArchive.arrayBuffer()));
assert.equal(stores.get('stages').size,0);assert(![...stores.get('segments').keys()].some(k=>k.startsWith('backup-export-')));
await store.deleteLocalBook(archiveId);assert.equal((await restoreLocalLibraryBackup(written)).count,1);assert.equal(await store.readLocalRange(archiveId,0,sourceText.length),sourceText);
const cancelExport=new AbortController();await assert.rejects(writeStagedLocalLibraryBackup(async(stream)=>{const reader=stream.getReader();await reader.read();cancelExport.abort();await reader.cancel();cancelExport.signal.throwIfAborted();},{bookIds:[archiveId],signal:cancelExport.signal}));
await assert.rejects(writeStagedLocalLibraryBackup(async()=>{throw Error('sink failed');},{bookIds:[archiveId]}),/sink failed/);
assert.equal(stores.get('stages').size,0);assert(![...stores.get('segments').keys()].some(k=>k.startsWith('backup-export-')));
console.log(JSON.stringify({directoryExportByteParity:true,restore:true,cancelCleanup:true,writeErrorCleanup:true,adapter:true}));
// A real format boundary crossing with an oversized legacy cover record.
// The adapter retains Blob references but the export transport must remain bounded.
const coverUnit=new Blob([new Uint8Array(1024*1024)]),largeCover=new Blob(Array(129).fill(coverUnit),{type:'image/png'});
const savedBook=stores.get('books').get(archiveId);stores.get('books').set(archiveId,{...savedBook,hasLocalCover:true,localCoverKey:archiveId});
stores.get('texts').set('cover:'+archiveId,{id:'cover:'+archiveId,blob:largeCover});
const volumes=[];let maxBlock=0;
const multi=await writeStagedLocalLibraryBackup(async(stream,index,count)=>{
 assert.equal(index,volumes.length);assert.equal(count,2);const reader=stream.getReader(),chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;maxBlock=Math.max(maxBlock,value.byteLength);chunks.push(value);}}finally{reader.releaseLock();}
 volumes.push(new Blob(chunks));
},{bookIds:[archiveId]});
assert.equal(multi.count,2);assert(maxBlock<=256*1024);assert(volumes.every(v=>v.size<=128*1024**2));
assert.equal(stores.get('stages').size,0);assert(![...stores.get('segments').keys()].some(k=>k.startsWith('backup-export-')));
await store.deleteLocalBook(archiveId);assert.equal((await restoreLocalLibraryBackup(volumes)).count,1);assert.equal(stores.get('texts').get('cover:'+archiveId).blob.size,largeCover.size);
console.log(JSON.stringify({directoryExportMultiVolume:true,coverMiB:129,volumes:multi.count,maxTransportBlock:maxBlock,restore:true,adapter:true}));

const {prepareStagedLocalBackup}=await import(base+'local/library-backup.mjs');
const prepared=await prepareStagedLocalBackup({bookIds:[archiveId]});
try{
 assert.equal(prepared.count,2);
 const last=await new Response(prepared.stream(1)).blob();
 assert(last.size>0&&last.size<=128*1024**2);
 const repeatLast=await new Response(prepared.stream(1)).blob();assert.deepEqual(new Uint8Array(await last.arrayBuffer()),new Uint8Array(await repeatLast.arrayBuffer()));
 const interrupted=prepared.stream(0);const reader=interrupted.getReader();await reader.read();await reader.cancel();reader.releaseLock();
 assert.equal(prepared.isComplete(interrupted),false);assert.equal((await new Response(prepared.stream(1)).blob()).size,last.size);
}finally{await prepared.cleanup();}
stores.get('books').set(archiveId,{...stores.get('books').get(archiveId),hasLocalCover:false});
stores.get('texts').delete('cover:'+archiveId);
await assert.rejects(writeStagedLocalLibraryBackup(async()=>{},{bookIds:[archiveId]}),/완료되지 않았습니다/);
assert.equal(stores.get('stages').size,0);
console.log(JSON.stringify({randomVolumeDownload:true,repeatedVolume:true,cancelThenRetry:true,incompleteSinkRejected:true,adapter:true}));

// Full and selected staged exports retain byte order across side-payload batches.
for(const name of ['books','texts','state','segments','manifests','stages'])stores.get(name).clear();
const largeText='A long restored segment fixture.\n'.repeat(45000);
const big=await store.importLocalFile(new File([largeText],'batched.txt'),'utf-8');
const small=await store.importLocalFile(new File(['other source'],'other.txt'),'utf-8');
const bigId=big.book.id,smallId=small.book.id;
assert(big.book.segmentCount>16);
const tinyImage=new Blob(['small test image'],{type:'image/png'});
stores.get('books').set(bigId,{...stores.get('books').get(bigId),illustrationCount:40});
for(let i=0;i<40;i++){const id='illustration:'+bigId+':'+i;stores.get('texts').set(id,{id,blob:tinyImage});}
for(const ids of [undefined,[bigId,smallId]]){
 const direct=await createLocalLibraryBackup({bookIds:ids});reset();let staged;
 await writeStagedLocalLibraryBackup(async stream=>{staged=await new Response(stream).blob();},{bookIds:ids});
 assert.deepEqual(new Uint8Array(await staged.arrayBuffer()),new Uint8Array(await direct.arrayBuffer()));
 assert.equal(stores.get('stages').size,0);console.log(JSON.stringify({sideBatchParity:true,selection:!!ids,transactions:stats.transactions,images:40}));
}
const archiveBig=await createLocalLibraryBackup({bookIds:[bigId]});const oldPrefix=stores.get('books').get(bigId).segmentPrefix;
await store.deleteLocalBook(bigId);const liveKeys=[...stores.get('segments').keys()].sort();
// Cancellation in the final atomic transaction must remove all pre-copied prefixes.
abortOnBookAdd=new AbortController();reset();try{await assert.rejects(restoreLocalLibraryBackup(archiveBig,{signal:abortOnBookAdd.signal}));}finally{abortOnBookAdd=null;}
assert(stats.preparedBatches>=2);assert.equal(stores.get('stages').size,0);assert.deepEqual([...stores.get('segments').keys()].sort(),liveKeys);assert(!stores.get('books').has(bigId));
// A competing import appearing after pre-copy must not be overwritten.
afterPreparedBatch=()=>stores.get('books').set(bigId,{id:bigId,title:'concurrent import'});
await assert.rejects(restoreLocalLibraryBackup(archiveBig),{code:'LOCAL_BACKUP_CHANGED'});
assert.equal(stores.get('books').get(bigId).title,'concurrent import');assert.deepEqual([...stores.get('segments').keys()].sort(),liveKeys);assert.equal(stores.get('stages').size,0);stores.get('books').delete(bigId);
reset();const restoredBig=await restoreLocalLibraryBackup(archiveBig);assert.equal(restoredBig.count,1);assert(stats.preparedBatches>=2);assert.equal(stats.finalSegmentWrites||0,0);assert.notEqual(stores.get('books').get(bigId).segmentPrefix,oldPrefix);assert.equal(await store.readLocalRange(bigId,0,largeText.length),largeText);assert.equal(stores.get('stages').size,0);
console.log(JSON.stringify({restorePreparedSegments:big.book.segmentCount,preparedBatches:stats.preparedBatches,finalSegmentWrites:stats.finalSegmentWrites||0,cancelNoLeak:true,concurrentImportProtected:true,contentParity:true,adapter:true}));

// Shared cover restore must not read either existing or staged image payload.
const sharedCover='custom-shared-fixture';
for(const bid of [bigId,smallId])stores.get('books').set(bid,{...stores.get('books').get(bid),hasLocalCover:true,localCoverKey:sharedCover});
stores.get('texts').set('cover:'+sharedCover,{id:'cover:'+sharedCover,blob:tinyImage});
stores.get('state').set('cover-ref:'+sharedCover,{id:'cover-ref:'+sharedCover,count:2});
const sharedArchive=await createLocalLibraryBackup({bookIds:[bigId]});await store.deleteLocalBook(bigId);reset();
assert.equal((await restoreLocalLibraryBackup(sharedArchive)).count,1);assert.equal(stats.coverPayloadReads||0,0);assert.equal(stats.coverKeyReads,1);assert.equal(stores.get('state').get('cover-ref:'+sharedCover).count,2);assert.equal(stores.get('texts').get('cover:'+sharedCover).blob.size,tinyImage.size);
assert(store.localStorageWorkDiagnostics().restoreCommit.samples>0);
console.log(JSON.stringify({sharedCoverReused:true,existingCoverPayloadReads:stats.coverPayloadReads||0,coverKeyReads:stats.coverKeyReads,coverRefs:2,adapter:true}));
