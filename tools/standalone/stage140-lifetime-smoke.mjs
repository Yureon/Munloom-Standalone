import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createRemoteIndexStore}=await load('remote-index.mjs'),{textCache}=await load('text-cache.mjs'),{textCheckpoint}=await load('text-checkpoint.mjs'),{splitCheckpointStorage}=await load('split-checkpoint.mjs'),{listExternalMetadata}=await load('external-metadata.mjs'),{createDeviceCredentials}=await load('remote-device.mjs');
const origin='https://test.invalid',base='/app/',calls=[];
globalThis.indexedDB={open(name,version){assert.equal(version,1);const r={name,aborted:0,transaction:{abort(){r.aborted++;}}};calls.push(r);return r;}};
function database(){return {closed:0,stores:[],close(){this.closed++;},createObjectStore(...args){this.stores.push(args);},transaction(){const tx={objectStore(){return {get(){return request(undefined);},getAll(){return request([]);}};}};function request(result){const r={result};queueMicrotask(()=>{r.onsuccess?.();tx.oncomplete?.();});return r;}return tx;}};}
const cases=[['remote-index',()=>createRemoteIndexStore({origin,base}).revision(),[['indexes',{keyPath:'key'}]]],['text-cache',()=>textCache.stats(),[['data',{keyPath:'id'}],['meta',{keyPath:'id'}]]],['text-checkpoint',()=>textCheckpoint.get({id:'test'},0),[['job'],['blocks']]],['split-checkpoint',()=>splitCheckpointStorage.status(),[['job'],['parts']]],['external-metadata',()=>listExternalMetadata(),[['headers',{keyPath:'id'}],['covers',{keyPath:'id'}]]],['remote-device',()=>createDeviceCredentials({origin,base}).peek(),[['device']],true]];
for(const [name,read,stores,uncached] of cases){
 const first=read(),r=calls.at(-1);r.onblocked();await assert.rejects(first,/blocked|locked/);
 r.result=database();r.onupgradeneeded();assert.equal(r.aborted,1,`${name}: abandoned upgrade must abort`);assert.deepEqual(r.result.stores,[]);
 const second=read(),late=calls.at(-1);late.onblocked();await assert.rejects(second,/blocked|locked/);
 const retry=read(),fresh=calls.at(-1);assert.notEqual(fresh,late);late.result=database();late.onsuccess();assert.equal(late.result.closed,1,`${name}: abandoned handle must close`);
 fresh.result=database();fresh.onupgradeneeded();assert.deepEqual(fresh.result.stores,stores);fresh.onsuccess();await retry;
 if(uncached){assert.equal(fresh.result.closed,1);console.log(JSON.stringify({database:name,abandonedUpgradeAborted:true,lateHandleClosed:true,normalHandleClosed:true}));continue;}
 const count=calls.length;await read();assert.equal(calls.length,count);
 fresh.result.onversionchange();assert.equal(fresh.result.closed,1);const after=read(),next=calls.at(-1);assert.notEqual(next,fresh);next.result=database();next.onsuccess();await after;
 fresh.result.onclose();fresh.result.onversionchange();const stable=calls.length;await read();assert.equal(calls.length,stable);
 next.result.onclose();const again=read(),last=calls.at(-1);assert.notEqual(last,next);last.result=database();last.onsuccess();await again;
 console.log(JSON.stringify({database:name,abandonedUpgradeAborted:true,lateHandleClosed:true,oldEventsFenced:true,forcedCloseReopened:true}));
}
console.log(JSON.stringify({pass:'stage140-lifetime',databases:cases.length,actualBrowser:false}));
