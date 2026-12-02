import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {LocalReaderApi} from '../../public/scripts/rebuild/local/reader-api.mjs';
import {importLocalFile,deleteLocalBook,readLocalRange,readLocalIllustration,localIllustrationRevision} from '../../public/scripts/rebuild/local/library-store.mjs';
// Simulate another browser tab deleting/reimporting a work while a reader
// retains an old book header, or converting an old TEXT row to segments.
const stores=new Map();let version=0,triggerCommitFailure=false,failNextOpen=false;
class DB{
 get objectStoreNames(){return {contains:name=>stores.has(name)};}
 createObjectStore(name){stores.set(name,new Map());}
 close(){}
 transaction(names,mode){
  const tx={oncomplete:null,onerror:null,onabort:null,error:null,pending:0,done:false,aborted:false};
  tx.finish=()=>setImmediate(()=>{if(!tx.pending&&!tx.done){tx.done=true;tx.oncomplete?.();if(triggerCommitFailure&&Array.isArray(names)&&names.includes('stages')&&mode==='readwrite'){triggerCommitFailure=false;failNextOpen=true;database.onversionchange?.();}}});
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
 setImmediate(()=>{if(failNextOpen){failNextOpen=false;req.error=new Error('simulated IndexedDB reopen failure');req.onerror?.();return;}if(nextVersion>version){version=nextVersion;req.onupgradeneeded?.();}req.onsuccess?.();});return req;
}};
globalThis.IDBKeyRange={bound:(lower,upper)=>({lower,upper})};

try {
 const text='교체 중 읽기\n'.repeat(12500)+'😀끝';
 const file=new File([text],'race.txt',{type:'text/plain'});
 const old=(await importLocalFile(file,'utf-8')).book;
 await deleteLocalBook(old.id);
 const latest=(await importLocalFile(file,'utf-8')).book;
 assert.notEqual(old.segmentPrefix,latest.segmentPrefix);
 assert.equal(await readLocalRange(old.id,100,500,old),text.slice(100,500),
  'A retained reader header must resolve the current reimported segment prefix');
 // Embedded image generations must stay associated with the matching book.
 const imageFile=new File(['Image fixture text'],'image.txt',{type:'text/plain'});
 const art=(await importLocalFile(imageFile,'utf-8',{illustrations:[{offset:0,index:0}],assets:[new Blob(['old'],{type:'image/png'})]})).book;
 const rev=localIllustrationRevision(art);assert.equal(await (await readLocalIllustration(art.id,0,rev)).text(),'old');
 await deleteLocalBook(art.id);
 const newArt=(await importLocalFile(imageFile,'utf-8',{illustrations:[{offset:0,index:0}],assets:[new Blob(['new'],{type:'image/png'})]})).book;
 assert.equal(newArt.id,art.id);assert.notEqual(localIllustrationRevision(newArt),rev);
 await assert.rejects(readLocalIllustration(art.id,0,rev),{code:'LOCAL_ILLUSTRATION_CHANGED'});
 assert.equal(await (await readLocalIllustration(art.id,0,localIllustrationRevision(newArt))).text(),'new');
 assert.equal(await (await readLocalIllustration(art.id,0)).text(),'new');
 // Exercise the local state API against the same IDB transaction fixture.
 globalThis.location={origin:'https://reader.test'};
 const api=new LocalReaderApi({deviceId:'test'}),bookmark={id:'local-bm-fixture',novelId:art.id,chunk:1,charIndex:2,blockIndex:0,note:'fixture'};
 await api.putShared({bookmarks:[bookmark]});
 await api.putDevice({viewerPrefs:{readerPageCount:2,readerIllustrationWidthPercent:50}});
 api.dispose();const reopened=new LocalReaderApi({deviceId:'test'}),saved=await reopened.request('/api/user-state');
 assert.deepEqual(saved.shared.bookmarks,[bookmark]);assert.equal(saved.device.viewerPrefs.readerIllustrationWidthPercent,50);reopened.dispose();
 delete globalThis.location;
 await deleteLocalBook(art.id);
 const legacyText='변환 전 텍스트\n'.repeat(11000)+'😀';
 const legacyId='local-'+createHash('sha256').update(legacyText).digest('hex');
 const legacy={id:legacyId,chars:legacyText.length,contentHash:legacyId.slice(6),title:'구버전'};
 stores.get('books').set(legacyId,legacy);
 stores.get('texts').set(legacyId,{id:legacyId,text:legacyText});
 assert.equal(await readLocalRange(legacyId,0,legacyText.length,legacy),legacyText,'legacy readable in place');
 assert.equal(await readLocalRange(legacyId,50,900,legacy),legacyText.slice(50,900),
  'A retained legacy header reads preserved original text');
 assert.equal(await readLocalRange('local-nonexistent',0,5,old),null,'Deleted books must remain missing');
 triggerCommitFailure=true;
 await assert.rejects(importLocalFile(new File(['X'.repeat(260000)],'commit-error.txt'),'utf-8'),/simulated IndexedDB reopen failure/);
 assert.equal(stores.get('stages').size,0,'A failed commit setup must release the staged TXT rows');
 assert(![...stores.get('segments').keys()].some(key=>String(key).startsWith('stage-')&&!String(key).startsWith(latest.segmentPrefix)),'Abandoned stage segments must be removed');
 console.log(JSON.stringify({pass:'v1094-local-range-race',segmentReimport:true,legacyReadInPlace:true,illustrationGenerationGuard:true,localBookmarkAndPrefsRoundtrip:true,missingBook:true,failedCommitCleanup:true}));
} finally { delete globalThis.indexedDB; delete globalThis.IDBKeyRange; }
