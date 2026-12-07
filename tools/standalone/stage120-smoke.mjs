import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';import path from 'node:path';
const {maintainSourceStaging,withRemoteDiskFile,withStagedSplitFiles,registerOpfs,hashBlob,saveSource,summarizeOpfsSources,checkSourceCapacity}=await import(pathToFileURL(path.resolve(process.argv[2],'source-store.mjs')).href);
const catalog=new Map();let rejectRead=false,quota=null,failRemove='',writes=0,corruptWrite=false;
const db={transaction(_name,mode){const tx={objectStore(){const request=fn=>{const r={};queueMicrotask(()=>{try{r.result=fn();r.onsuccess?.();tx.oncomplete?.();}catch(e){tx.error=e;tx.onabort?.();}});return r;};return {getAll:()=>request(()=>{if(rejectRead)throw Error('catalog read failed');return [...catalog.values()];}),add:r=>request(()=>{catalog.set(r.token,r);})};}};return tx;}};
globalThis.indexedDB={open(){const r={result:db};queueMicrotask(()=>r.onsuccess());return r;}};
function directory(){const files=new Map();return {files,async getFileHandle(name,{create=false}={}){if(!files.has(name)){if(!create)throw new DOMException('missing','NotFoundError');files.set(name,new Blob());}return {kind:'file',async getFile(){return files.get(name);},async createWritable(){const parts=[];const stream=new WritableStream({write(chunk){writes++;parts.push(chunk);},async close(){let blob=new Blob(parts);if(corruptWrite&&blob.size){const bytes=new Uint8Array(await blob.arrayBuffer());bytes[0]^=1;blob=new Blob([bytes]);}files.set(name,blob);}});stream.write=async chunk=>{const w=stream.getWriter();try{await w.write(chunk);}finally{w.releaseLock();}};stream.close=async()=>{const w=stream.getWriter();try{await w.close();}finally{w.releaseLock();}};return stream;}};},async removeEntry(name){if(name===failRemove)throw Error('cleanup failure');if(!files.delete(name))throw new DOMException('missing','NotFoundError');},async *entries(){for(const [name] of [...files])yield [name,{kind:'file'}];}};}
// Real stream semantics, simulated same-origin lock manager and OPFS handles.
const vault=directory(),markers=directory();let markerExists=false,shared=0,exclusive=false;
const locks={async request(name,opts,fn){assert.equal(name,'munloom-standalone-vault-staging-v1');opts.signal?.throwIfAborted();if(opts.mode==='exclusive'){assert.equal(opts.ifAvailable,true);if(shared||exclusive)return fn(null);exclusive=true;try{return await fn({});}finally{exclusive=false;}}assert.equal(opts.mode,'shared');assert(!exclusive);shared++;try{return await fn({});}finally{shared--;}}};
const storage={async getDirectory(){return {async getDirectoryHandle(name,{create=false}={}){if(name==='munloom-standalone-vault-v1')return vault;assert.equal(name,'munloom-standalone-staging-v1');if(!markerExists&&!create)throw new DOMException('missing','NotFoundError');markerExists=true;return markers;}};},async estimate(){return quota||{};}};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks,storage}});
const name=n=>n.toString(16).padStart(64,'0')+'.txt',blob=n=>new Blob([new Uint8Array(n)]);
assert.equal((await maintainSourceStaging()).checked,0);assert(!markerExists);
const item={name:'book.cbz',size:16};const active={async streamTo(_entry,write){await write(new Uint8Array(16));}};
let release,entered;const ready=new Promise(r=>entered=r),wait=new Promise(r=>release=r);
const transfer=withRemoteDiskFile(active,item,async(file,n)=>{assert.equal(file.size,16);assert(markers.files.has(n));entered(n);await wait;});
const inflight=await ready;assert.equal((await maintainSourceStaging()).busy,true);assert(vault.files.has(inflight));release();await transfer;assert.equal(vault.files.size,0);assert.equal(markers.files.size,0);
// Successful ordinary staging, and committed source with stale marker.
await withRemoteDiskFile(active,item,async(_file,n)=>{await saveSource({token:'a'.repeat(64),kind:'opfs',vaultName:n,size:16});failRemove=n;},{retain:true});
const committed=[...vault.files.keys()][0];assert(markers.files.has(committed));failRemove='';
// Simulate process termination after marker creation (with and without data).
for(const n of [name(1),name(2),name(3)])markers.files.set(n,blob(0));vault.files.set(name(1),blob(11));vault.files.set(name(2),blob(17));vault.files.set(name(4),blob(99));markers.files.set('unknown.bin',blob(0));vault.files.set('unknown.bin',blob(10));
rejectRead=true;await assert.rejects(maintainSourceStaging(),/catalog read failed/);assert(vault.files.has(name(1)));rejectRead=false;
let result=await maintainSourceStaging({limit:1});assert.equal(result.checked,1);assert(vault.files.has(committed));assert(!markers.files.has(committed));
failRemove=name(2);result=await maintainSourceStaging();assert.equal(result.removed,1);assert.equal(result.bytes,11);assert.equal(result.failed,1);assert(vault.files.has(name(2)));assert(markers.files.has(name(2)));assert(!markers.files.has(name(3)));assert(vault.files.has(name(4)));assert(vault.files.has('unknown.bin'));assert(markers.files.has('unknown.bin'));
failRemove='';result=await maintainSourceStaging();assert.equal(result.removed,1);assert.equal(result.bytes,17);assert.equal(result.failed,0);assert(vault.files.has(committed));assert(vault.files.has(name(4)));
// Controlled failure retains marker even if the private payload was removed.
await assert.rejects(withRemoteDiskFile(active,item,()=>{throw Error('import failure');}),/import failure/);assert.equal(markers.files.size,2);assert.equal((await maintainSourceStaging()).checked,1);assert.equal(markers.files.size,1);
quota={quota:10,usage:9};const before=writes;await assert.rejects(withRemoteDiskFile(active,item,()=>{}),/Insufficient/);await assert.rejects(registerOpfs(new File(['hello'],'book.txt')),/Insufficient/);assert.equal(writes,before);quota=null;
await checkSourceCapacity(1);await assert.rejects(checkSourceCapacity(0),/Invalid/);const abort=new AbortController();abort.abort();await assert.rejects(checkSourceCapacity(1,abort.signal),/abort/i);
// Restore must prove raw bytes, not just normalized text coordinates.
const crlf=new File(['line one\r\nline two'],'book.txt'),lf=new File(['line one\nline two'],'book.txt'),rawHash=await hashBlob(crlf),normalHash=await hashBlob(lf),savedCount=catalog.size,vaultCount=vault.files.size;
await assert.rejects(registerOpfs(lf,{expectedHash:normalHash,expectedRawHash:rawHash}),/Original file changed/);assert.equal(catalog.size,savedCount);assert.equal(vault.files.size,vaultCount);
corruptWrite=true;await assert.rejects(registerOpfs(crlf,{expectedHash:normalHash,expectedRawHash:rawHash}),/Restored source bytes changed/);corruptWrite=false;assert.equal(catalog.size,savedCount);assert.equal(vault.files.size,vaultCount);await maintainSourceStaging();
const exact=await registerOpfs(crlf,{expectedHash:normalHash,expectedRawHash:rawHash});assert.equal(await hashBlob(vault.files.get(exact.vaultName)),rawHash);assert.equal(exact.hash,normalHash);catalog.delete(exact.token);vault.files.delete(exact.vaultName);
const local=await registerOpfs(new File(['hello world'],'book.txt'));assert(vault.files.has(local.vaultName));assert(!markers.files.has(local.vaultName));assert.equal(local.size,11);
assert.deepEqual(summarizeOpfsSources([...catalog.values(),{kind:'linked',size:100},{kind:'opfs'}]),{count:3,bytes:27,unknown:1});
// Non-resumable streaming must not hand same-length corrupted bytes to the import engine.
const rawRemote=new TextEncoder().encode('line one\r\nline two'),remoteTxt={name:'remote.txt',size:rawRemote.length},remoteActive={async streamTo(_entry,write){await write(rawRemote.subarray(0,4));await write(rawRemote.subarray(4));}};
const savedBefore=catalog.size,diskBefore=vault.files.size;
corruptWrite=true;await assert.rejects(withRemoteDiskFile(remoteActive,remoteTxt,()=>assert.fail('corrupt transfer reached consumer')),/Stored file bytes changed/);corruptWrite=false;
assert.equal(catalog.size,savedBefore);assert.equal(vault.files.size,diskBefore);await maintainSourceStaging();
const {saveRemoteOpfs}=await import(pathToFileURL(path.resolve(process.argv[2],'source-store.mjs')).href);
const savedRemote=await saveRemoteOpfs(remoteActive,remoteTxt);assert.equal(savedRemote.rawHash,await hashBlob(new Blob([rawRemote])));assert.equal(savedRemote.hash,normalHash);assert.equal(exact.rawHash,rawHash);catalog.delete(savedRemote.token);vault.files.delete(savedRemote.vaultName);
console.log('STANDALONE_DISK_TRANSFER_RAW_PROOF_PASS');
// Direct split restore stages only verified, private files and keeps the
// maintenance lock until the consumer completes, then removes scratch.
globalThis.FileSystemFileHandle=class{createWritable(){}};
const fixturePart=new File(['restore bytes'],'a'.repeat(64)+'.0000.munloom-part'),row={file:fixturePart.name,size:fixturePart.size,rawHash:await hashBlob(fixturePart)},beforeVault=vault.files.size,beforeMarkers=markers.files.size;
assert.equal(await withStagedSplitFiles([row],async()=>fixturePart,async files=>{assert.equal(files.length,1);assert.equal(await hashBlob(files[0]),row.rawHash);assert.equal((await maintainSourceStaging()).busy,true);return 'restored';}),'restored');assert.equal(vault.files.size,beforeVault);assert.equal(markers.files.size,beforeMarkers);
corruptWrite=true;await assert.rejects(withStagedSplitFiles([row],async()=>fixturePart,()=>assert.fail('corrupt scratch reached restore')),/checksum/);corruptWrite=false;assert.equal(vault.files.size,beforeVault);assert.equal(markers.files.size,beforeMarkers);
await assert.rejects(withStagedSplitFiles([row],async()=>fixturePart,()=>{throw Error('fixture restore failure');}),/restore failure/);assert.equal(vault.files.size,beforeVault);assert.equal(markers.files.size,beforeMarkers);
const restoreAbort=new AbortController();await assert.rejects(withStagedSplitFiles([row],async()=>fixturePart,()=>assert.fail(),{signal:restoreAbort.signal,onProgress:()=>restoreAbort.abort()}));assert.equal(vault.files.size,beforeVault);assert.equal(markers.files.size,beforeMarkers);
quota={quota:10,usage:9};await assert.rejects(withStagedSplitFiles([row],()=>assert.fail(),()=>assert.fail()),/Insufficient/);quota=null;
console.log('STANDALONE_STAGED_SPLIT_RESTORE_PASS');
delete globalThis.FileSystemFileHandle;
// A browser without locks may still save/clean up on controlled completion;
// it must never infer abandonment from files left by a different tab.
delete navigator.locks;assert.equal((await maintainSourceStaging()).supported,false);await withRemoteDiskFile(active,item,()=>{});assert(vault.files.has(name(4)));assert(vault.files.has(committed));
console.log(JSON.stringify({pass:'stage120',activeTransferProtected:true,committedProtected:true,unmarkedProtected:true,unknownMarkerProtected:true,catalogFailureClosed:true,orphanBytes:28,missingMarkerCleaned:true,failedCleanupRetried:true,boundedScan:true,quotaBeforeWrite:true,localOpfsTracked:true,rawRestoreVerified:true,corruptWriteRejected:true,noLocksFallback:true,actualBrowser:false}));
