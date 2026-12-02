import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {listLocalBooks,getLocalBook,getLocalText,getLocalManifest,readLocalRange} from '../../public/scripts/rebuild/local/library-store.mjs';
import {LocalReaderApi} from '../../public/scripts/rebuild/local/reader-api.mjs';
const stores=new Map();let version=0;
class DB{
 get objectStoreNames(){return {contains:name=>stores.has(name)};}
 createObjectStore(name){stores.set(name,new Map());}
 close(){}
 transaction(names,mode){
  const tx={oncomplete:null,onerror:null,onabort:null,error:null,pending:0,done:false,aborted:false};
  tx.finish=()=>setImmediate(()=>{if(!tx.pending&&!tx.done){tx.done=true;tx.oncomplete?.();}});
  tx.request=(run)=>{
   const req={onsuccess:null,onerror:null,result:null,error:null};tx.pending++;
   setImmediate(()=>{if(tx.aborted)return;try{req.result=run();req.onsuccess?.({target:req});}catch(e){req.error=e;tx.error=e;req.onerror?.({target:req});tx.onerror?.({target:req});tx.aborted=true;tx.onabort?.();}
    tx.pending--;tx.finish();});return req;
  };
  tx.objectStore=name=>{
   const map=stores.get(name);assert(map,`missing store ${name}`);
   const keyOf=row=>name==='segments'?row.key:row.id;
   return {
    put:row=>tx.request(()=>{map.set(keyOf(row),structuredClone(row));return keyOf(row);}),
    count:range=>tx.request(()=>Array.from(map.keys()).filter(key=>!range||String(key)>=range.lower&&String(key)<=range.upper).length),
    get:key=>tx.request(()=>structuredClone(map.get(key))),
    delete:key=>tx.request(()=>{if(key&&typeof key==='object'){for(const id of map.keys())if(String(id)>=key.lower&&String(id)<=key.upper)map.delete(id);return;}map.delete(key);}),
    getAll:range=>tx.request(()=>Array.from(map).filter(([key])=>!range||String(key)>=range.lower&&String(key)<=range.upper).sort(([a],[b])=>String(a).localeCompare(String(b))).map(([,row])=>structuredClone(row))),
    openCursor:range=>{
     const entries=Array.from(map.keys()).filter(key=>!range||String(key)>=range.lower&&String(key)<=range.upper).sort();let index=0;
     const req={onsuccess:null,result:null};const advance=()=>{tx.pending++;setImmediate(()=>{
      const key=entries[index++];req.result=key===undefined?null:{key,delete:()=>{map.delete(key);},continue:advance};req.onsuccess?.({target:req});tx.pending--;tx.finish();});};advance();return req;
    }
   };
  };
  tx.abort=()=>{tx.aborted=true;tx.onabort?.();};tx.finish();return tx;
 }
}
const database=new DB();
globalThis.indexedDB={open:(name,nextVersion)=>{
 const req={result:database,onupgradeneeded:null,onsuccess:null,onerror:null,onblocked:null};
 setImmediate(()=>{if(nextVersion>version){version=nextVersion;req.onupgradeneeded?.();}req.onsuccess?.();});return req;
}};
globalThis.IDBKeyRange={bound:(lower,upper)=>({lower,upper})};

try{
 await listLocalBooks(); // initialize versioned mock stores
 const legacyText='글'.repeat(65535)+'😀'+('테스트\n\n'.repeat(20000))+'끝';
 const hash=createHash('sha256').update(legacyText).digest('hex');
 const id='local-'+hash;
 const record={id,title:'구버전 작품',chars:legacyText.length,contentHash:hash,encoding:'utf-8',size:legacyText.length};
 stores.get('books').set(id,record);
 stores.get('texts').set(id,{id,text:legacyText});
 assert.equal((await listLocalBooks()).length,1);
 assert.equal(await readLocalRange(id,65530,65550),legacyText.slice(65530,65550));
 assert.equal(await getLocalText(id),legacyText,'legacy text must remain unchanged');
 // Detail reads expose the numeric initial metadata revision without rewriting the legacy row.
 assert.deepEqual(await getLocalBook(id),{...record,metadataVersion:0});
 assert.deepEqual(stores.get('books').get(id),record);
 assert.equal(await getLocalManifest(id),null);
 globalThis.location={origin:'https://reader.test'};
 const client=new LocalReaderApi({deviceId:'local-test'});
 const meta=await client.request('/api/novels/'+id+'/block-manifest');
 const last=await client.request('/api/novels/'+id+'/content?chunk=-1');
 assert.equal(last.currentChunk,meta.totalChunks,'-1 must resolve to last chunk');
 assert.equal(last.content,legacyText.slice(meta.chunks.at(-1).charStart));
 assert(last.content.length < legacyText.length,'last request cannot return all text');
 const regular=await client.request('/api/novels/'+id+'/content?chunk=1');
 assert.equal(regular.content,legacyText.slice(0,meta.chunks[0].charEnd));
 assert.equal(await getLocalText(id),legacyText);
 assert.deepEqual(stores.get('books').get(id),record);
 assert.equal(stores.get('segments').size,0);
 const controller=new AbortController();controller.abort();
 await assert.rejects(client.request('/api/novels/'+id+'/content?chunk=1',{signal:controller.signal}),/abort/i);
 assert.equal(await getLocalText(id),legacyText);client.dispose();
 console.log(JSON.stringify({pass:'v1183-legacy-local-read',legacyReadInPlace:true,unicodeBoundary:true,lastChunkBounded:true,abortPreservesOriginal:true}));
}finally{delete globalThis.indexedDB;delete globalThis.IDBKeyRange;delete globalThis.location;}
