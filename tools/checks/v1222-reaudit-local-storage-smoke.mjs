import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
// Deterministic IDB transaction adapter: ordered requests, scoped key ranges,
// rollback of writes, and instrumentation of materialized records. Not a real browser.
const root=process.env.TXT_READER_QA_OFFLINE_ROOT||process.cwd(),observe=process.argv.includes('--observe');
const base=pathToFileURL(path.join(root,'public/scripts/rebuild/')).href;
const stores=new Map(['books','texts','state','segments','manifests','stages'].map(n=>[n,new Map()]));
let failStateWrite=false,failShelfWrite=false,mutateAfterBatch=false;
let stats={};const add=(k,n=1)=>stats[k]=(stats[k]||0)+n;
const reset=()=>stats={};const snap=()=>({...stats});
const inside=(k,r)=>r==null||typeof r==='object'&&(r.lower===undefined||(r.lowerOpen?k>r.lower:k>=r.lower))&&(r.upper===undefined||(r.upperOpen?k<r.upper:k<=r.upper))||k===r;
const db={objectStoreNames:{contains:n=>stores.has(n)},close(){},transaction(names,mode){
 names=Array.isArray(names)?names:[names];add('transactions');const work=new Map(names.map(n=>[n,mode==='readwrite'?new Map(stores.get(n)):stores.get(n)]));
 let pending=0,done=false;const tx={error:null};
 const finish=()=>setImmediate(()=>{if(pending||done)return;done=true;if(mode==='readwrite')for(const [n,m] of work)stores.set(n,m);if(mutateAfterBatch&&mode==='readwrite'&&names.length===3&&names.includes('segments')&&names.includes('stages')&&names.includes('state')){mutateAfterBatch=false;stores.get('state').set('last-change',{id:'last-change',revision:'changed'});}tx.oncomplete?.();});
 tx.abort=()=>{if(done)return;done=true;setImmediate(()=>tx.onabort?.());};
 const req=fn=>{const r={};pending++;setImmediate(()=>{if(done)return;try{r.result=fn();r.onsuccess?.({target:r});}catch(e){tx.error=e;tx.abort();}finally{pending--;finish();}});return r;};
 tx.objectStore=n=>{const m=work.get(n);assert(m,n);const keys=(range)=>[...m.keys()].sort().filter(k=>inside(k,range));return{
 count:()=>req(()=>m.size),get:k=>req(()=>{add(n+'Get');return structuredClone(m.get(k));}),
 getAll:(range,count)=>req(()=>{const ks=keys(range).slice(0,count??Infinity);add(n+'GetAll');add(n+'Rows',ks.length);stats[n+'Peak']=Math.max(stats[n+'Peak']||0,ks.length);return ks.map(k=>structuredClone(m.get(k)));}),
 put:v=>req(()=>{if(n==='state'&&((v.id==='reader-state'&&failStateWrite)||(v.id==='local-shelf.v2'&&failShelfWrite)))throw Error('forced state write failure');m.set(n==='segments'?v.key:v.id,structuredClone(v));}),
 delete:k=>req(()=>{if(typeof k==='object'){add(n+'RangeDelete');for(const key of keys(k))m.delete(key);}else m.delete(k);}),
 openCursor:range=>{const ks=keys(range);let i=0;const r={};const advance=()=>{pending++;setImmediate(()=>{if(done)return;const k=ks[i++];if(k!==undefined)add(n+'CursorRows');r.result=k===undefined?null:{key:k,value:structuredClone(m.get(k)),delete:()=>m.delete(k),continue:advance};r.onsuccess?.();pending--;finish();});};advance();return r;}
 };};finish();return tx;
}};
globalThis.indexedDB={open(){const r={result:db};setImmediate(()=>r.onsuccess?.());return r;}};
globalThis.IDBKeyRange={bound:(lower,upper)=>({lower,upper}),lowerBound:(lower,lowerOpen)=>({lower,lowerOpen})};
globalThis.location={origin:'https://reader.test'};
const storage=new Map();globalThis.localStorage={get length(){return storage.size;},key:i=>[...storage.keys()][i]??null,getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
const store=await import(base+'local/library-store.mjs'),{LocalLibraryApi}=await import(base+'local/library-api.mjs');
import {zip} from '../test-fixtures/illustrated-zip.mjs';
import {randomBytes} from 'node:crypto';
const {openLocalComic}=await import(base+'local/cbz-import.mjs'),{LocalReaderApi}=await import(base+'local/reader-api.mjs'),{localBookSnapshot,persistLocalBookEdit,recoverLocalBookEdits,readLocalBookEditJournal}=await import(base+'local/book-data.mjs');
const M=1024**2,hash='a'.repeat(64),id='local-'+hash,prefix='stage-1-fixture';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAEklEQVR4nGP8z4AdMOEQJ0MCAGSRAQfIidsoAAAAAElFTkSuQmCC','base64');
// Ignored incompressible member keeps the index and visible image far apart.
const data=zip({'1.png':png,'__MACOSX/padding.bin':randomBytes(18*M),'2.png':png});
const book={id,title:'comic',fileName:'comic.cbz',size:data.length,segmentPrefix:prefix,segmentCount:Math.ceil(data.length/M),isComic:true,isLocal:true,pageCount:2,contentHash:hash};
const segkey=(p,i)=>p+':'+String(i).padStart(8,'0');
stores.get('books').set(id,book);for(let i=0;i<book.segmentCount;i++){const key=segkey(prefix,i);stores.get('segments').set(key,{key,blob:new Blob([data.subarray(i*M,(i+1)*M)])});}
stores.get('state').set('last-change',{id:'last-change',revision:'initial'});
reset();const snapshot=await store.getLocalReaderSnapshot(id,{rangeComic:true});assert.equal(stats.segmentsGetAll||0,0);assert.equal(stats.segmentsGet||0,0);const comic=await openLocalComic(snapshot.archive,{dimensionRevision:hash});assert.equal(comic.count,2);assert.deepEqual(await comic.readDimensions(0),{width:8,height:4});const readCount=stats.segmentsGet;assert(readCount<book.segmentCount);assert.deepEqual(new Uint8Array(await (await comic.readPage(0)).arrayBuffer()),new Uint8Array(png));await comic.persistDimensions(true);
reset();const reopened=await openLocalComic((await store.getLocalReaderSnapshot(id,{rangeComic:true})).archive,{dimensionRevision:hash});const before=stats.segmentsGet;assert.deepEqual(await reopened.readDimensions(0),{width:8,height:4});assert.equal(stats.segmentsGet,before);
stores.get('books').set(id,{...book,segmentPrefix:'other'});await assert.rejects(snapshot.archive.readRange(0,8),/변경/);stores.get('books').set(id,book);
console.log(JSON.stringify({archiveSegments:book.segmentCount,initialAndFirstHeaderReads:readCount,readerSnapshotNoGetAll:true,localDimensionReopen:true,staleRangeRejected:true}));
// Verify limited staged transactions, revision guard and cleanup.
const stage=store.createLocalBackupExportStage();await stage.ready;reset();const rows=await store.readLocalBackupRows(new Set([id]),null,(name,row,tx)=>stage.stage(name,row,tx),stage);assert.equal(rows.segments.length,book.segmentCount);assert(stats.transactions>=3);const batchStats=snap();await stage.cleanup();assert.equal(stores.get('stages').size,0);
const stale=store.createLocalBackupExportStage();await stale.ready;mutateAfterBatch=true;await assert.rejects(store.readLocalBackupRows(new Set([id]),null,(name,row,tx)=>stale.stage(name,row,tx),stale),{code:'LOCAL_BACKUP_CHANGED'});await stale.cleanup();assert.equal(stores.get('stages').size,0);assert.equal(stores.get('segments').size,book.segmentCount);
// Web Locks adapter models an exclusive stage lease, not actual browser tabs.
const held=new Set();Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{async request(name,options,callback){if(typeof options==='function'){callback=options;options={};}if(held.has(name)){assert(options.ifAvailable);return callback(null);}held.add(name);try{return await callback({name});}finally{held.delete(name);}}}}});
const active=store.createLocalBackupExportStage();await active.ready;
const old='backup-export-locked-orphan',oldRestore='backup-stage-locked-orphan';for(const stageId of [active.prefix,old,oldRestore]){stores.get('stages').set(stageId,{id:stageId,createdAt:Date.now()-25*3600*1000});const key=segkey(stageId,0);stores.get('segments').set(key,{key,text:'temporary'});}
assert.equal(await store.collectAbandonedLocalBackupStages(),2);assert(stores.get('stages').has(active.prefix));assert(!stores.get('stages').has(old));assert(!stores.get('stages').has(oldRestore));await active.cleanup();assert.equal(stores.get('stages').size,0);assert.equal(stores.get('segments').size,book.segmentCount);
let release,started;const entered=new Promise(r=>started=r);const maintenance=store.withLocalBackupMaintenance(()=>new Promise(r=>{release=r;started();}));await entered;await assert.rejects(store.withLocalBackupMaintenance(()=>42),/다른 탭/);release(1);await maintenance;
console.log(JSON.stringify({segmentedBackup:batchStats,revisionChangeAbort:true,temporaryCleanup:true,activeLeaseProtected:true,abandonedExportAndRestoreCollected:true,maintenanceExclusion:true}));
// Failed IDB write -> simulated reload -> exactly-once journal replay.
const freshApp=()=>{const state={favorites:new Set(),bookmarks:[],recents:[],userTags:[],novelUserTags:{}};state.localBookDataBaseline=localBookSnapshot(state);return {state,isLibraryProfile:false};};
stores.get('state').set('reader-state',{id:'reader-state',value:{shared:{favorites:[],bookmarks:[],recents:[],userTags:[],novelUserTags:{}}}});
let app=freshApp();app.state.favorites.add(id);failStateWrite=true;const failed=await persistLocalBookEdit(app,['favorites']);assert.equal(failed.synced,false);assert.equal(readLocalBookEditJournal().length,1);const savedJournal=[...storage].find(([key])=>key.startsWith('txt-reader.local-book-edit.v1:'));assert(savedJournal);const parsed=JSON.parse(savedJournal[1]);assert.deepEqual(Object.keys(parsed.snapshot),['favorites']);
failStateWrite=false;app=freshApp();assert.equal((await recoverLocalBookEdits(app)).synced,true);assert(app.state.favorites.has(id));assert.equal(readLocalBookEditJournal().length,0);const canonical=stores.get('state').get('reader-state').value;assert.deepEqual(canonical.shared.favorites,[id]);assert(canonical.localBookEditApplied.includes(parsed.id));
// Crash between IDB commit and localStorage removal: later independent edit must not be overwritten.
stores.get('state').set('reader-state',{id:'reader-state',value:{...canonical,shared:{...canonical.shared,favorites:[]}}});storage.set(...savedJournal);app=freshApp();await recoverLocalBookEdits(app);assert.deepEqual(stores.get('state').get('reader-state').value.shared.favorites,[]);assert.equal(readLocalBookEditJournal().length,0);
// Thumbnail resize/eviction path exercised with a deterministic decoder adapter.
let decoded=0,closed=0;globalThis.createImageBitmap=async(_blob,{resizeWidth,resizeHeight})=>{decoded++;assert(resizeWidth<=192&&resizeHeight<=192);return{close(){closed++;}};};globalThis.OffscreenCanvas=class{getContext(){return{drawImage(){}};}async convertToBlob(){return new Blob(['thumb'],{type:'image/webp'});}};
let extracts=0;class Fixture extends LocalReaderApi{async book(){return{book,comic:{count:2,readPage:async()=>{extracts++;return {blob:new Blob([png],{type:'image/png'}),width:400,height:200};}}};}}
const api=new Fixture({deviceId:'fixture'});const t1=await api.comicPreview(id,0,hash),t2=await api.comicPreview(id,0,hash);assert.equal(t1,t2);assert.equal(extracts,1);assert.equal(decoded,1);assert.equal(closed,1);api.dispose();assert.equal(api.comicThumbnails.size,0);
console.log(JSON.stringify({journalRecovery:true,duplicateReplayRejected:true,fieldScopedSnapshot:true,thumbnailCacheHit:true,thumbnailDecoderAdapter:true,idbAdapter:true}));

// Fallback lease is fenced by a persistent marker. A suspended tab can be
// collected by another tab after expiry but must never recreate its stage.
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{}});
const other=await import(base+'local/library-store.mjs?fallbackCollector');
const fenced=store.createLocalBackupExportStage();await fenced.ready;
const stagedRows=await store.readLocalBackupRows(new Set([id]),null,(name,row,tx)=>fenced.stage(name,row,tx),fenced);
const expire=prefix=>{const marker=stores.get('stages').get(prefix);stores.get('stages').set(prefix,{...marker,createdAt:Date.now()-25*3600*1000});};
expire(fenced.prefix);assert.equal(await store.collectAbandonedLocalBackupStages(),0);assert.equal(await other.collectAbandonedLocalBackupStages(),1);
await assert.rejects(fenced.read('segments',stagedRows.segments[0]),{code:'LOCAL_BACKUP_STAGE_EXPIRED'});
await assert.rejects(store.readLocalBackupRows(new Set([id]),null,(name,row,tx)=>fenced.stage(name,row,tx),fenced),{code:'LOCAL_BACKUP_STAGE_EXPIRED'});await fenced.cleanup();
const abandonedRestore=store.createLocalBackupRestoreStage();await abandonedRestore.append('segments',{key:segkey(prefix,0),blob:new Blob(['a'])},1);await abandonedRestore.flush();expire(abandonedRestore.prefix);assert.equal(await other.collectAbandonedLocalBackupStages(),1);
await abandonedRestore.append('segments',{key:segkey(prefix,1),blob:new Blob(['b'])},1);await assert.rejects(abandonedRestore.flush(),{code:'LOCAL_BACKUP_STAGE_EXPIRED'});await abandonedRestore.cleanup();assert.equal(stores.get('stages').size,0);assert.equal(stores.get('segments').size,book.segmentCount);
console.log(JSON.stringify({fallbackActiveSameTabProtected:true,fallbackCrossTabExpiredCollected:true,staleReadRejected:true,staleWriteRejected:true,restoreResurrectionRejected:true,adapter:true}));
// One bookmark edit in a 4096-item list journals only the affected item.
const {compactLocalBookEdit,mergeLocalBookEdit}=await import(base+'local/book-data.mjs');
const bookmarks=Array.from({length:4096},(_,i)=>({id:'bookmark-'+i,novelId:id,note:'before'})),edited=bookmarks.map((row,i)=>i===2000?{...row,note:'after'}:row);
const delta=compactLocalBookEdit({bookmarks},{bookmarks:edited},['bookmarks']);assert.equal(delta.before.bookmarks.length,1);assert.equal(delta.snapshot.bookmarks.length,1);
assert.deepEqual(mergeLocalBookEdit({bookmarks},delta.before,delta.snapshot,['bookmarks']),mergeLocalBookEdit({bookmarks},{bookmarks},{bookmarks:edited},['bookmarks']));
// Fail the projection write after canonical data write; both must roll back.
const original=structuredClone(stores.get('state').get('reader-state'));app=freshApp();app.state.favorites.add(id);failShelfWrite=true;
assert.equal((await persistLocalBookEdit(app,['favorites'])).synced,false);assert.deepEqual(stores.get('state').get('reader-state'),original);failShelfWrite=false;
assert.equal((await recoverLocalBookEdits(freshApp())).synced,true);assert.deepEqual(stores.get('state').get('reader-state').value.shared.favorites,[id]);assert.deepEqual(stores.get('state').get('local-shelf.v2').value.favorites,[id]);
console.log(JSON.stringify({bookmarkCount:4096,journalBefore:1,journalAfter:1,projectionFailureAtomicRollback:true,projectionRecovery:true,adapter:true}));
// Recovery of a crashed pre-publish restore must delete its child prefixes,
// but must never delete a marker-free (already committed) book's segments.
const parent='backup-stage-fenced-orphan',child='stage-123-preparechild',published='stage-123-published';
const oldTime=Date.now()-25*3600*1000;
stores.get('stages').set(parent,{id:parent,createdAt:oldTime,preparedPrefixes:[child,published]});
stores.get('stages').set(child,{id:child,parent,createdAt:oldTime,count:1});
for(const p of [child,published])stores.get('segments').set(segkey(p,0),{key:segkey(p,0),text:p});
assert.equal(await other.collectAbandonedLocalBackupStages(),1);assert(!stores.get('segments').has(segkey(child,0)));assert(stores.get('segments').has(segkey(published,0)));assert.equal(stores.get('stages').size,0);
stores.get('segments').delete(segkey(published,0));console.log(JSON.stringify({orphanPreparedPrefixCollected:true,markerFreePublishedPrefixProtected:true,adapter:true}));
// Direct recent edits historically supplied fields:[]; both canonical and
// compatibility projection must update. Old journals with that shape replay.
const recentOld={novelId:id,episodeId:'old',ts:100},recentNew={novelId:id,episodeId:'new',ts:200};
app=freshApp();app.state.recents=[recentOld];app.state.localBookDataBaseline=localBookSnapshot(app.state);
stores.get('state').set('reader-state',{id:'reader-state',value:{shared:{...localBookSnapshot(app.state)}}});
app.state.recents=[recentNew,recentOld];
let recentWrite=persistLocalBookEdit(app,[],{upsert:[recentNew]});
let recentJournal=readLocalBookEditJournal()[0];assert.deepEqual(recentJournal.fields,['recents']);assert.deepEqual(recentJournal.before.recents,[]);assert.deepEqual(recentJournal.snapshot.recents,[]);
assert.equal((await recentWrite).synced,true);assert.deepEqual(stores.get('state').get('reader-state').value.shared.recents,[recentNew,recentOld]);assert.equal(stores.get('state').get('local-shelf.v2').value.recent[id],200);
const legacyRecent={id:'legacy-recent',createdAt:1,fields:[],before:{},snapshot:{},recentChanges:{removeNovelIds:[id]}};
storage.set('txt-reader.local-book-edit.v1:'+legacyRecent.id,JSON.stringify(legacyRecent));await recoverLocalBookEdits(app);assert.deepEqual(stores.get('state').get('reader-state').value.shared.recents,[]);assert.deepEqual(stores.get('state').get('local-shelf.v2').value.recent,{});
// Direct bookmark staging does not stringify the full 4096-item list.
app=freshApp();app.state.bookmarks=bookmarks;app.state.localBookDataBaseline=localBookSnapshot(app.state);app.localBookEdit=persistLocalBookEdit;app.isLocalLibrary=true;
stores.get('state').set('reader-state',{id:'reader-state',value:{shared:localBookSnapshot(app.state)}});app.state.bookmarks=edited;
const {persistAndSync}=await import(base+'features/bookmarks/model.mjs');const stringify=JSON.stringify;let fullSerializations=0,write;
JSON.stringify=function(value,...rest){if(Array.isArray(value)&&value.length===4096)fullSerializations++;return stringify(value,...rest);};
try{write=persistAndSync(app,{bookmarkDelta:{before:[bookmarks[2000]],after:[edited[2000]]}});assert.equal(fullSerializations,0);const direct=readLocalBookEditJournal()[0];assert.equal(direct.before.bookmarks.length,1);assert.equal(direct.snapshot.bookmarks.length,1);}finally{JSON.stringify=stringify;}
assert.equal((await write).synced,true);assert.deepEqual(stores.get('state').get('reader-state').value.shared.bookmarks,edited);
// Real IDB serializes overlapping read/write transactions; this adapter only
// tests sequentially observed ownership, expiry and stale-token protection.
const guarded=store.createLocalBackupExportStage();await guarded.ready;
let proceed,enteredOld;const oldEntered=new Promise(r=>enteredOld=r);
const oldWork=store.withLocalBackupMaintenance(async()=>{await new Promise(r=>{proceed=r;enteredOld();});return store.readLocalBackupRows(new Set([id]),null,(name,row,tx)=>guarded.stage(name,row,tx),guarded);},null,guarded);
await oldEntered;await assert.rejects(other.withLocalBackupMaintenance(()=>42),{code:'LOCAL_BACKUP_BUSY'});
const lockId='backup-maintenance-v1',prior=stores.get('stages').get(lockId);stores.get('stages').set(lockId,{...prior,createdAt:Date.now()-25*3600*1000});
let releaseNew,enteredNew;const newEntered=new Promise(r=>enteredNew=r);const newWork=other.withLocalBackupMaintenance(()=>new Promise(r=>{releaseNew=r;enteredNew();}));await newEntered;
const successor=stores.get('stages').get(lockId).token;assert.notEqual(successor,prior.token);proceed();await assert.rejects(oldWork,{code:'LOCAL_BACKUP_STAGE_EXPIRED'});assert.equal(stores.get('stages').get(lockId).token,successor);releaseNew(42);assert.equal(await newWork,42);assert(!stores.get('stages').has(lockId));await guarded.cleanup();
const measurements=store.localStorageWorkDiagnostics();assert(measurements.readingStateWrite.samples>0&&measurements.readingStateWrite.failed>0&&measurements.readingStateWrite.p95Ms>=0);assert(measurements.backupSnapshot.samples>0);
console.log(JSON.stringify({directRecentProjection:true,legacyRecentReplay:true,directBookmarkPreCommitFullSerializations:fullSerializations,maintenanceFallbackExclusion:true,expiredHolderFenced:true,successorProtected:true,boundedDiagnostics:true,adapter:true}));

// Direct favorite edit journals only changed aliases and preserves a concurrent
// unrelated favorite already committed by another tab.
const {toggleLibraryFavoriteRuntime}=await import(base+'features/library-favorites-runtime.mjs');
app=freshApp();app.isLocalLibrary=true;app.localBookEdit=persistLocalBookEdit;
const favoriteIds=Array.from({length:2000},(_,i)=>'favorite-'+i);app.state.favorites=new Set(favoriteIds);app.state.localBookDataBaseline=localBookSnapshot(app.state);
stores.get('state').set('reader-state',{id:'reader-state',value:{shared:{...localBookSnapshot(app.state),favorites:[...favoriteIds,'other-tab']}}});
let legacyWrites=0;const changed=toggleLibraryFavoriteRuntime(app,'favorite-15',{persistBookData:()=>legacyWrites++});assert.equal(legacyWrites,0);assert.deepEqual(changed.favoriteDelta,{before:['favorite-15'],after:[]});
let favoriteWrite=persistAndSync(app,{fields:['favorites'],favoriteDelta:changed.favoriteDelta});const directFavorite=readLocalBookEditJournal()[0];assert.deepEqual(directFavorite.before.favorites,['favorite-15']);assert.deepEqual(directFavorite.snapshot.favorites,[]);assert.equal((await favoriteWrite).synced,true);
assert(app.state.favorites.has('other-tab'));assert(!app.state.favorites.has('favorite-15'));assert.equal(app.state.favorites.size,2000);
console.log(JSON.stringify({directFavoriteDelta:true,legacyPrecommitWrites:legacyWrites,concurrentFavoritePreserved:true,adapter:true}));
