import assert from 'node:assert/strict';
import {importLocalFile,listLocalBooks,getLocalBook,deleteLocalBook} from '../../public/scripts/rebuild/local/library-store.mjs';
import {safeLocalTxtName,exportLocalTextChunks,exportLocalTxt} from '../../public/scripts/rebuild/local/txt-export.mjs';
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
 const source='가'.repeat(131071)+'🙂'+'\r\n끝';
 const expected=source.replace(/\r\n?/g,'\n');
 const imported=await importLocalFile(new File([source],'첫 파일.txt',{type:'text/plain'}),'utf-8');
 const second=await importLocalFile(new File(['second body'],'둘째.txt',{type:'text/plain'}),'utf-8');
 assert.equal((await listLocalBooks()).length,2);
 assert.equal(safeLocalTxtName({title:'folder/\\bad:?.txt'}),'folder__bad__.txt');
 let nativeBytes=[],closed=0;
 const streamed=await exportLocalTxt(imported.book.id,{book:imported.book,picker:async()=>({createWritable:async()=>({write:async(bytes)=>nativeBytes.push(bytes),close:async()=>closed++})})});
 assert.equal(streamed.streamed,true);
 assert.equal(closed,1);
 assert.equal(new TextDecoder().decode(new Blob(nativeBytes).size?Buffer.concat(nativeBytes):new Uint8Array()),expected);
 assert.ok(nativeBytes.length>=2,'streaming should not buffer the full TXT in one payload');
 let blobFilename='',blobContent='';
 await exportLocalTxt(imported.book.id,{picker:null,save:async(blob,name)=>{blobFilename=name;blobContent=await blob.text();}});
 assert.equal(blobFilename,'첫 파일.txt');assert.equal(blobContent,expected);
 const pieces=[];for await(const bytes of exportLocalTextChunks(imported.book.id))pieces.push(bytes);
 assert.equal(Buffer.concat(pieces).toString('utf8'),expected);
 const controller=new AbortController();controller.abort(new Error('cancelled'));
 await assert.rejects(async()=>{for await(const _ of exportLocalTextChunks(imported.book.id,{signal:controller.signal})){}},/cancelled/);
 for(const book of [imported.book,second.book])await deleteLocalBook(book.id);
 assert.equal((await listLocalBooks()).length,0);
 assert.equal((await getLocalBook(imported.book.id)),undefined);
 console.log(JSON.stringify({pass:'v1078-offline-export-smoke',utf8Exact:true,surrogateBoundary:true,chunkedStream:true,blobFallback:true,abort:true,bulkDeleteDataIntegrity:true}));
}finally{delete globalThis.indexedDB;delete globalThis.IDBKeyRange;}
