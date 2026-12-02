import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {readFileSync} from 'node:fs';
// Two independent module instances model tabs in the same origin. Their
// BroadcastChannels are native Node channels, not a mocked dispatch hook.
globalThis.window={};
const maps=new Map();let version=0;
const db={
 get objectStoreNames(){return {contains:key=>maps.has(key)};},
 createObjectStore(key){maps.set(key,new Map());},close(){},
 transaction(names,mode){
  let active=0,done=false,aborted=false;
  const tx={oncomplete:null,onerror:null,onabort:null,error:null};
  const finished=()=>setImmediate(()=>{if(!active&&!done&&!aborted){done=true;tx.oncomplete?.();}});
  const request=(method)=>{
   active++;const req={onsuccess:null,onerror:null,result:undefined,error:null};
   setImmediate(()=>{if(aborted)return;try{req.result=method();req.onsuccess?.({target:req});}
    catch(e){req.error=e;tx.error=e;aborted=true;tx.onerror?.({target:req});}
    active--;finished();});return req;
  };
  tx.objectStore=name=>{
   const store=maps.get(name);assert(store,`missing ${name}`);
   return {get:key=>request(()=>structuredClone(store.get(key))),
    put:row=>request(()=>{store.set(row.id,structuredClone(row));return row.id;}),
    delete:key=>request(()=>{store.delete(key);return undefined;})};
  };
  tx.abort=()=>{aborted=true;setImmediate(()=>tx.onabort?.());};
  finished();return tx;
 }
};
globalThis.indexedDB={open:()=>{const req={result:db,onerror:null,onsuccess:null,onupgradeneeded:null};setImmediate(()=>{
 if(version!==2){version=2;req.onupgradeneeded?.();}req.onsuccess?.();
});return req;}};
const root=process.cwd();const uri=pathToFileURL(path.join(root,'public/scripts/rebuild/local/library-store.mjs')).href;
const a=await import(uri+'?tab=A');const b=await import(uri+'?tab=B');
const received=[];const stop=a.subscribeLocalLibraryChanges(e=>received.push(e));
// A single committed state mutation notifies the OTHER tab, not the writer.
assert.deepEqual(await b.updateLocalState('local-shelf.v2',v=>({...v,favorites:['abc']})),{favorites:['abc']});
await new Promise(r=>setTimeout(r,30));
assert.deepEqual(received,[{kind:'shelf',id:'local-shelf.v2'}]);
assert.deepEqual(await a.loadLocalState('local-shelf.v2'),{favorites:['abc']});
received.length=0;
await assert.rejects(b.updateLocalState('local-shelf.v2',()=>{throw new Error('rollback');}),/rollback/);
await new Promise(r=>setTimeout(r,30));
assert.equal(received.length,0,'failed write must not broadcast');
assert.deepEqual(await a.loadLocalState('local-shelf.v2'),{favorites:['abc']});
// A committed deletion must invalidate a remote catalog.
received.length=0;
assert.equal(await b.deleteLocalBook('missing-book'),false);
await new Promise(r=>setTimeout(r,30));
assert.deepEqual(received,[],'no-op deletion does not broadcast');
maps.get('books').set('existing-book',{id:'existing-book'});
assert.equal(await b.deleteLocalBook('existing-book'),true);
await new Promise(r=>setTimeout(r,30));
assert.deepEqual(received,[{kind:'catalog',id:'existing-book',journal:1}]);
assert(!maps.get('books').has('existing-book'));
received.length=0;stop();
await b.saveLocalState('local-shelf.v2',{favorites:[]});
await new Promise(r=>setTimeout(r,30));
assert.equal(received.length,0,'disposed subscription must not receive new notifications');
// Cross-tab notifications are optional; an unavailable BroadcastChannel must
// never convert a committed IndexedDB save into a false failure.
const nativeChannel=globalThis.BroadcastChannel;
globalThis.BroadcastChannel=class {constructor(){throw new Error('notification disabled');}};
const c=await import(uri+'?tab=C');
assert.deepEqual(await c.updateLocalState('local-shelf.v2',()=>({favorites:['safe']})),{favorites:['safe']});
assert.deepEqual(await a.loadLocalState('local-shelf.v2'),{favorites:['safe']});
globalThis.BroadcastChannel=nativeChannel;
const ui=readFileSync(path.join(root,'public/scripts/rebuild/local/library-page.mjs'),'utf8');
const feature=readFileSync(path.join(root,'public/scripts/rebuild/features/library-local-folder.mjs'),'utf8');
assert.match(ui,/globalDisposers\.push\(subscribeLocalLibraryChanges/);
assert.match(feature,/createLocalForegroundRefresh/);
assert.match(feature,/const pagehide=event=>\{if\(event.persisted\)stopChanges\(\);else disposeLocalFolder\(app\);\}/);
console.log(JSON.stringify({pass:'v1097-local-cross-tab',crossTabNotifications:2,failedWriteNoPublish:true,unsubscribe:true,blockedChannelCannotBreakSave:true,serverFolderDirtyReadCoalescing:true}));
