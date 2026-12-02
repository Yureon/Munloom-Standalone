import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {LocalChunkIndex,LOCAL_SEGMENT_CHARS} from '../../public/scripts/rebuild/local/segment-index.mjs';
import {splitContentBlocks} from '../../public/scripts/rebuild/features/reader/text-blocks.mjs';
import {decodeAndHashLocalFile,importLocalFile,getLocalBook,getLocalManifest,readLocalRange,deleteLocalBook,listLocalBooks} from '../../public/scripts/rebuild/local/library-store.mjs';

// Compare legacy whole-text manifest byte-for-byte with incremental indexing.
function legacyIndex(text){
 const boundaries=[0];let cursor=0;
 while(cursor+24000<text.length){let end=text.lastIndexOf('\n\n',cursor+24000);if(end<=cursor+12000)end=cursor+24000;else end+=2;if(/[\uD800-\uDBFF]/.test(text[end-1]))end--;boundaries.push(end);cursor=end;}
 boundaries.push(text.length);const chunks=[];let blockStart=0;
 for(let i=0;i<boundaries.length-1;i++){const charStart=boundaries[i],charEnd=boundaries[i+1],blocks=splitContentBlocks(text.slice(charStart,charEnd));chunks.push({chunk:i+1,charStart,charEnd,blockStart,blockCount:blocks.length,blocks:blocks.map(b=>({index:b.index,localCharStart:b.start,localCharEnd:b.end,charStart:charStart+b.start,charEnd:charStart+b.end}))});blockStart+=blocks.length;}
 return {version:1,novelId:'x',sourceType:'single',totalChunks:chunks.length,totalBlocks:blockStart,totalChars:text.length,contentHash:'hash',chunks};
}
let seed=7639;const rand=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
for(const length of [0,1,24000,24001,50000,123456,1000017]){
 let text='';const letters=['가','🐈','x','\n','\n\n','\r','끝',' '];while(text.length<length)text+=letters[Math.floor(rand()*letters.length)];text=text.slice(0,length);
 const builder=new LocalChunkIndex();let i=0;while(i<text.length){let n=1+Math.floor(rand()*266000);builder.add(text.slice(i,i+n));i+=n;}
 assert.deepEqual(builder.finish('x','hash'),legacyIndex(text),`manifest parity length=${length}`);
}
// A deliberately small async IndexedDB stand-in validates request ordering,
// atomic insert, deduplication, bounded reads and delete without a browser.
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
 const original='A'.repeat(65535)+'😀\r\n'+('한글\n\n'.repeat(16000))+'마지막';
 const expected=original.replace(/\r\n?/g,'\n');
 const file=new File([original],'one.txt',{type:'text/plain'});
 const result=await importLocalFile(file,'utf-8');assert.equal(result.duplicate,false);
 assert.equal(result.book.chars,expected.length);
 assert.equal(result.book.contentHash,createHash('sha256').update(expected).digest('hex'));
 const books=await listLocalBooks();assert.equal(books.length,1);
 const manifest=await getLocalManifest(result.book.id);
 assert.deepEqual(manifest,{...legacyIndex(expected),novelId:result.book.id,contentHash:result.book.contentHash});
 assert.equal(await readLocalRange(result.book.id,65531,65547),expected.slice(65531,65547));
 assert.equal(await readLocalRange(result.book.id,0,expected.length),expected);
 assert.equal((await importLocalFile(file,'utf-8')).duplicate,true);
 assert.equal((await listLocalBooks()).length,1);
 assert.equal(stores.get('segments').size,result.book.segmentCount,'duplicate staged segments cleaned');
 // Emulate an older v1 book in the same DB and preserve its original path.
 stores.get('books').set('local-legacy',{id:'local-legacy',chars:5});
 stores.get('texts').set('local-legacy',{id:'local-legacy',text:'12345'});
 assert.equal(await readLocalRange('local-legacy',1,4),'234');
 await deleteLocalBook(result.book.id);
 assert.equal(await getLocalBook(result.book.id),undefined);
 assert.equal(stores.get('segments').size,0);
 assert.equal(await getLocalManifest(result.book.id),null);
 await deleteLocalBook('local-legacy');
 assert.equal(stores.get('texts').size,0);
 const normalized=await decodeAndHashLocalFile(file,'utf-8');assert.equal(normalized.hash,result.book.contentHash);
 console.log(JSON.stringify({pass:'v1075-local-segment-smoke',manifestParity:true,unicodeBoundary:true,streamedImport:true,rangeRead:true,duplicateAtomic:true,deleteCleanup:true,legacyReadable:true}));
}finally{delete globalThis.indexedDB;delete globalThis.IDBKeyRange;}
