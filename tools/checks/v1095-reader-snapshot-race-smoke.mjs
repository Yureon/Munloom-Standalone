import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';

// The simulated database changes the record after the first readonly transaction
// ends. The reader must never combine an old book with a new manifest/cover.
const stores=new Map();let transactionCount=0,inject=null,dbVersion=0;
class DB {
  get objectStoreNames(){return {contains:name=>stores.has(name)};}
  createObjectStore(name){stores.set(name,new Map());}
  close(){}
  transaction(names,mode){
    transactionCount++;
    if(inject)inject(Array.isArray(names)?names:[names],transactionCount);
    let pending=0,completed=false,aborted=false;
    const tx={oncomplete:null,onerror:null,onabort:null,error:null};
    const finish=()=>setImmediate(()=>{if(!pending&&!completed&&!aborted){completed=true;tx.oncomplete?.();}});
    const request=(read)=>{pending++;const req={result:null,error:null,onsuccess:null,onerror:null};setImmediate(()=>{
      if(aborted)return;
      try{req.result=structuredClone(read());req.onsuccess?.({target:req});}
      catch(error){req.error=error;tx.error=error;req.onerror?.({target:req});aborted=true;tx.onabort?.();}
      pending--;finish();
    });return req;};
    tx.objectStore=name=>{
      assert(stores.has(name),'unknown '+name);const map=stores.get(name);
      return {get:key=>request(()=>map.get(key)),put:value=>request(()=>map.set(value.id,structuredClone(value)))};
    };
    tx.abort=()=>{aborted=true;tx.onabort?.();};finish();return tx;
  }
}
const database=new DB();
globalThis.indexedDB={open:()=>{const req={result:database,onupgradeneeded:null,onsuccess:null,onerror:null};setImmediate(()=>{
  if(dbVersion!==2){dbVersion=2;req.onupgradeneeded?.();}req.onsuccess?.();
});return req;}};
const root=process.env.LOCAL_READER_MODULE_ROOT||process.cwd();
const store=await import(pathToFileURL(path.join(root,'public/scripts/rebuild/local/library-store.mjs')).href);
const {LocalReaderApi}=await import(pathToFileURL(path.join(root,'public/scripts/rebuild/local/reader-api.mjs')).href);
// Create the schema once and use synthetic versions that a competing tab can
// replace between two calls (but not part-way through a single snapshot).
await store.getLocalBookRecord('missing');
const id='local-'+'a'.repeat(64);
const book=(version)=>({id,title:`Title ${version}`,author:`Author ${version}`,hasLocalMetadata:true,metadataVersion:version,
  segmentPrefix:`stage-${version}`,segmentCount:1,contentHash:`hash-${version}`,chars:100,hasLocalCover:true,localCoverKey:`cover-${version}`});
const manifest=version=>({version:1,novelId:id,totalChars:100,totalChunks:1,contentHash:`hash-${version}`,chunks:[{chunk:1,charStart:0,charEnd:100}]});
const install=version=>{stores.get('books').set(id,book(version));stores.get('texts').set('metadata:'+id,{id:'metadata:'+id,metadata:{author:`Author ${version}`}});
  stores.get('texts').set('cover:cover-'+version,{id:'cover:cover-'+version,blob:new Blob([`cover-${version}`])});
  stores.get('manifests').set(id,{id,manifest:manifest(version)});};
install(0);
const api=Object.create(LocalReaderApi.prototype);
transactionCount=0;inject=(_names,count)=>{if(count===2){install(1);stores.get('texts').delete('cover:cover-0');}};
const loaded=await api.readBook(id);
assert.equal(loaded.book.contentHash,loaded.manifest.contentHash,'a reader must not combine book and manifest from different revisions');
assert.equal(loaded.book.author,`Author ${loaded.book.metadataVersion}`,'metadata must be from same revision');
assert.equal(transactionCount,1,'reader snapshot must be one transaction');
inject=null;install(0);
transactionCount=0;inject=(_names,count)=>{if(count===2){install(1);stores.get('texts').delete('cover:cover-0');}};
const cover=await store.getLocalCover(id);
assert.equal(await cover?.text(),'cover-0','a cover lookup must not fetch a deleted/replaced pointer from another revision');
assert.equal(transactionCount,1,'cover lookup must be one transaction');
console.log(JSON.stringify({pass:'v1095-reader-snapshot-race',bookManifest:true,metadata:true,cover:true,transactions:1}));
