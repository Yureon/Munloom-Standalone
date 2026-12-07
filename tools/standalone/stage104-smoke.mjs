import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(path.resolve(process.argv[2],n)).href);
// Transaction-shaped deterministic adapter; real IDB exercised in browser-smoke.
const databases=new Map();let generation=null,denied=false,intercept=null;
globalThis.localStorage={getItem(){if(denied)throw Error('blocked setting');return generation;},setItem(k,v){generation=v;},removeItem(){generation=null;}};
function fixture(names){
 const stores=Object.fromEntries(names.map(n=>[n,new Map()]));
 return {stores,transaction(names,mode){
  const copies=Object.fromEntries(names.map(n=>[n,new Map([...stores[n]].map(([k,v])=>[k,structuredClone(v)]))]));let pending=0,ended=false;
  const tx={error:null};
  const finish=()=>setImmediate(()=>{if(ended||pending)return;ended=true;if(mode==='readwrite')for(const n of names){stores[n].clear();for(const [k,v] of copies[n])stores[n].set(k,v);}tx.oncomplete?.();});
  tx.abort=()=>{ended=true;setImmediate(()=>tx.onabort?.());};
  const schedule=(r,fn)=>{pending++;setImmediate(()=>{if(ended)return;try{r.result=fn();if(intercept){const hook=intercept;intercept=null;hook();}r.onsuccess?.();}catch(e){tx.error=e;tx.abort();}pending--;finish();});return r;};
  const req=fn=>schedule({},fn);
  tx.objectStore=n=>{const m=copies[n];return {get:k=>req(()=>structuredClone(m.get(k))),getAll:()=>req(()=>[...m.values()].map(v=>structuredClone(v))),put:(v,k=v.id)=>req(()=>m.set(k,structuredClone(v))),delete:k=>req(()=>m.delete(k)),clear:()=>req(()=>m.clear()),openCursor(){const r={},keys=[...m.keys()];let i=0;const next=()=>schedule(r,()=>{if(i>=keys.length)return null;const k=keys[i++];return {primaryKey:k,value:structuredClone(m.get(k)),continue:next,delete:()=>req(()=>m.delete(k)),update:v=>req(()=>m.set(k,structuredClone(v)))};});return next();}};};finish();return tx;
 }};
}
const cacheDb=fixture(['data','meta']),checkpointDb=fixture(['job','blocks']);databases.set('munloom-remote-text-cache-v1',cacheDb);databases.set('munloom-remote-text-checkpoint-v1',checkpointDb);
globalThis.indexedDB={open(name){assert(databases.has(name),name);const r={result:databases.get(name)};setImmediate(()=>r.onsuccess?.());return r;}};
const {textCache,maintainTextCache,maintainRemoteTextStorage,scanCachedRangeText}=await load('text-cache.mjs');const {textCheckpoint}=await load('text-checkpoint.mjs');
const row=(id,g,at=1)=>({id,generation:g,hash:'a'.repeat(64),bytes:12,at});
const add=(v,legacy=false)=>{cacheDb.stores.data.set(v.id,v);const m={id:v.id,bytes:v.bytes,at:v.at};if(!legacy)m.generation=v.generation;cacheDb.stores.meta.set(v.id,m);};
const job=(g)=>({id:'local-'+'a'.repeat(64),generation:g,size:4});
generation='new';add(row('live','new'));add(row('legacy','new'),true);add(row('old','old'));add(row('legacyOld','old'),true);
await textCheckpoint.prepare(job('new'),()=>true);await textCheckpoint.put(job('new'),0,{blob:new Blob(['abcd']),hash:'fixture'},()=>true);
assert.deepEqual(await maintainRemoteTextStorage(),{count:2,bytes:24,checkpointBytes:4,checkpointBlocks:1});assert.deepEqual([...cacheDb.stores.data.keys()],['live','legacy']);assert.equal(cacheDb.stores.meta.get('legacy').generation,'new');
// A stale corruption cleanup cannot erase a replacement from another tab.
await textCache.remove('live',row('live','old'));assert(cacheDb.stores.data.has('live'));await textCache.remove('live',row('live','new'));assert(!cacheDb.stores.data.has('live'));
// A stale maintenance call must not clear the newer opt-in state.
assert.equal(await maintainTextCache('old'),null);assert.equal(await textCheckpoint.maintain('old',()=>generation),null);assert(cacheDb.stores.data.has('legacy'));assert.equal(checkpointDb.stores.blocks.size,1);
// Revocation during asynchronous cursor processing cannot delete a replacement.
add(row('replacement','newer'));intercept=()=>{generation='newer';};assert.equal(await maintainTextCache('new'),null);assert(cacheDb.stores.data.has('replacement'));
// Failed settings reads must not be mistaken for opt-out.
denied=true;await assert.rejects(maintainRemoteTextStorage(),/blocked setting/);assert(cacheDb.stores.data.has('replacement'));denied=false;
// A crash after disabling leaves cache data; the next maintenance removes it.
generation=null;assert.deepEqual(await maintainRemoteTextStorage(),{count:0,bytes:0,checkpointBytes:0,checkpointBlocks:0});assert.equal(cacheDb.stores.data.size,0);assert.equal(checkpointDb.stores.blocks.size,0);assert.equal(checkpointDb.stores.job.size,0);
// Warm hits still require a live revision probe, and cancellation after touch
// cannot return a successful cached read.
const file=new File(['cache fixture\n'.repeat(20)],'Cache.txt'),id='local-'+'b'.repeat(64),calls=[];let stored;const source={size:file.size,name:file.name,readRange:async(a,b)=>{calls.push([a,b]);return file.slice(a,b);}};const cache={get:async()=>stored,put:async v=>{stored=v;},touch:async()=>{},remove:async()=>{stored=null;}};
await scanCachedRangeText(source,id,{cache,generation:'fixture'});calls.length=0;const ac=new AbortController();cache.touch=async()=>ac.abort();await assert.rejects(scanCachedRangeText(source,id,{cache,generation:'fixture',signal:ac.signal}),/abort/i);assert.deepEqual(calls,[[0,4]]);
console.log('Stage 104 PASS: stale generations, legacy metadata, checkpoint byte count, replacement guard, denied settings, crash recovery, warm cancellation (IDB adapter)');
