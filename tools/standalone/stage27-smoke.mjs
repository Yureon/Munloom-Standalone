import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createSplitCheckpoint,splitCheckpointStorage,CHECKPOINT_MAX}=await load('split-checkpoint.mjs');
const {createSplitTransfer}=await load('remote-split.mjs');const {prepareSplit,readSplitManifest}=await load('split-backup.mjs');
// Transactional IDB adapter. Stores are copied on each transaction and only
// published on commit; injected failures roll back both data and metadata.
const data={job:new Map(),parts:new Map()};let failPut=false,peakReads=0,reads=0;
globalThis.indexedDB={open(name){assert.equal(name,'munloom-split-checkpoint-v1');const request={result:{createObjectStore(){},transaction(names,mode){const staged=Object.fromEntries(names.map(n=>[n,new Map(data[n])]));let pending=0,failed=false;const t={abort(){if(failed)return;failed=true;queueMicrotask(()=>t.onabort?.());},objectStore(n){function req(fn){pending++;const r={};queueMicrotask(()=>{try{if(!failed){r.result=fn();r.onsuccess?.();}}catch(e){t.error=e;t.abort();}finally{pending--;if(!pending&&!failed)queueMicrotask(()=>{if(!pending&&!failed){if(mode==='readwrite')for(const k of names)data[k]=staged[k];t.oncomplete?.();}});}});return r;}return {get:k=>req(()=>{if(n==='parts'){reads++;peakReads=Math.max(peakReads,1);}return staged[n].get(k);}),put:(v,k)=>req(()=>{if(failPut&&n==='parts')throw Error('fixture quota');staged[n].set(k,v);}),clear:()=>req(()=>staged[n].clear())};}};return t;}}};queueMicrotask(()=>{request.onupgradeneeded?.();request.onsuccess?.();});return request;}};
let locked=false;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{async request(name,opts,fn){assert(opts.ifAvailable);if(locked)return fn(null);locked=true;try{return await fn({name});}finally{locked=false;}}}}});
let preparations=0,cleanups=0;const payloads=[new Blob(['first immutable part']),new Blob(['second immutable part'])];
const prepare=({signal})=>{preparations++;return prepareSplit({metadata:async()=>null,signal,sources:async()=>[],prepare:async()=>({count:2,bytes:payloads.reduce((n,b)=>n+b.size,0),stream:i=>payloads[i].stream(),isComplete:()=>true,async cleanup(){cleanups++;}})});};
const create=()=>createSplitCheckpoint({prepare});const checkpoint=create();const storage=splitCheckpointStorage;
assert.equal(CHECKPOINT_MAX,2*1024**3);assert.equal(await checkpoint.status(),null);
// Preparation cancellation leaves an explicitly incomplete, non-uploadable set.
const stop=new AbortController();await assert.rejects(checkpoint.prepare({signal:stop.signal,onProgress:e=>{if(e.done===1)stop.abort();}}),{name:'AbortError'});assert.equal((await checkpoint.status()).ready,false);assert.equal(data.parts.size,1);await assert.rejects(checkpoint.resume({},{target:'fixture'}),/No complete/);await assert.rejects(checkpoint.prepare(),/previous/);await checkpoint.clear();
// Simulated quota error must not advance metadata or publish a partial file.
failPut=true;await assert.rejects(checkpoint.prepare(),/quota/);failPut=false;assert.equal((await checkpoint.status()).next,0);assert.equal(data.parts.size,0);await checkpoint.clear();
const saved=await checkpoint.prepare();assert.equal((await checkpoint.status()).ready,true);assert.equal(data.parts.size,3);assert.equal(cleanups,3);assert.equal(saved.count,2);
const manifest=await storage.read(saved.set,2);assert.equal((await readSplitManifest(manifest)).set,saved.set);
// Distinct checkpoint instances simulate a reopened operation against persisted storage.
const remote=new Map(),puts=[];let fail=true,requests=0;const directory='https://fixture.invalid/backup/',target=directory,passphrase='fixture secret passphrase';
const session=()=>createSplitTransfer({directory,origin:'https://app.invalid',passphrase,transfer:async({url,method,body,signal})=>{signal?.throwIfAborted();requests++;if(method==='GET')return remote.has(url)?new Response(remote.get(url)):new Response(null,{status:404});puts.push(url);if(remote.has(url))return new Response(null,{status:412});remote.set(url,body);if(fail){fail=false;throw new TypeError('fixture lost response');}return new Response(null,{status:201});}});
await assert.rejects(checkpoint.resume(session(),{target,encrypted:true}),/transport interrupted/);assert.equal(remote.size,1);assert.equal(data.parts.size,3);assert.equal((await checkpoint.status()).ready,true);
const persisted=JSON.stringify(await checkpoint.status());assert(!persisted.includes(directory)&&!persisted.includes(passphrase));assert.match((await checkpoint.status()).target,/^[a-f0-9]{64}$/);
await assert.rejects(create().resume(session(),{target:'other',encrypted:true}),/destination/);await assert.rejects(create().resume(session(),{target,encrypted:false}),/encryption mode/);assert.equal(remote.size,1);
const reopened=create();const result=await reopened.resume(session(),{target,encrypted:true});assert.equal(result.set,saved.set);assert.equal(result.skipped,1);assert.equal(result.uploaded,2);assert.equal(preparations,3);assert(puts.at(-1).endsWith('.munloom-set'));assert.equal(new Set(puts).size,puts.length);
assert.equal((await reopened.exportPart(0)).name,saved.set+'.munloom-set');assert.equal((await reopened.exportPart(1)).name,saved.set+'.0000.munloom-part');await assert.rejects(reopened.exportPart(3),/Invalid checkpoint part/);
const again=await reopened.resume(session(),{target,encrypted:true});assert.equal(again.skipped,3);assert.equal(again.uploaded,0);
// Prevent conflicting deletion while a checkpoint operation holds the lock.
locked=true;await assert.rejects(reopened.clear(),/busy/);locked=false;assert.equal(data.parts.size,3);
// Corrupted snapshot never sends a remote request, even with valid metadata.
const row=data.parts.get(1);data.parts.set(1,{...row,blob:new Blob(['corrupt'])});const before=puts.length,beforeRequests=requests;await assert.rejects(reopened.resume(session(),{target,encrypted:true}),/Invalid or incomplete/);assert.equal(puts.length,before);assert.equal(requests,beforeRequests);data.parts.set(1,row);
await reopened.clear();assert.equal(await reopened.status(),null);assert.equal(data.parts.size,0);assert.equal(remote.size,3);
console.log(JSON.stringify({pass:'standalone-stage27-durable-split-checkpoint',sealedParts:saved.count,storageAdapter:true,cancelIncomplete:true,quotaRollback:true,manifestLast:true,resumeWithoutRegeneration:true,verifiedSkipped:result.skipped,uploaded:result.uploaded,destinationBound:true,credentialsNotPersisted:true,conflictLock:true,corruptionRejected:true,localOnlyDelete:true,actualBrowser:false}));
