import assert from 'node:assert/strict';
import fs from 'node:fs';import fsp from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(path.resolve(process.argv[2],n)).href);
const {createRemoteLibrary}=await load('remote-library.mjs');const {withRemoteDiskFile,saveRemoteOpfs,sourceFile,removeSource,readerSource,parseDirect,newToken}=await load('source-store.mjs');const {remoteEntryActions}=await load('remote-library-ui.mjs');const {writeStoredZip}=await load('scripts/rebuild/local/txt-zip.mjs');
const MiB=1024**2,root='https://fixture.invalid/books/',origin='https://app.invalid',D='DAV:',size=129*MiB;
const node=(name,...kids)=>({localName:name,namespaceURI:D,children:kids.filter(k=>typeof k==='object'),textContent:kids.map(k=>typeof k==='object'?k.textContent:k).join('')});
const row=(name,size,folder=false)=>node('response',node('href',root+name),node('propstat',node('status','HTTP/1.1 200 OK'),node('prop',node('resourcetype',...(folder?[node('collection')]:[])),node('getcontentlength',String(size)),node('getetag','"v1"'))));
const parseXml=()=>({documentElement:node('multistatus',row('',0,true),row('large.cbz',size))});
// A valid one-page archive with a virtual gap. Write to real temporary files.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64'),chunks=[];
await writeStoredZip([{name:'01.png',buffer:png}],v=>chunks.push(v));const zip=Buffer.from(await new Blob(chunks).arrayBuffer()),dir=zip.readUInt32LE(zip.length-6),head=zip.subarray(0,dir),tail=Buffer.from(zip.subarray(dir)),tailStart=size-tail.length;tail.writeUInt32LE(tailStart,tail.length-6);
const slice=(start,end)=>{const out=Buffer.alloc(end-start);for(const [at,b] of [[0,head],[tailStart,tail]]){const a=Math.max(start,at),z=Math.min(end,at+b.length);if(a<z)b.copy(out,a-start,a-at,z-at);}return out;};
let mode='ok',gets=0,probes=0,cancelled=0,writeMax=0;
const fetcher=async(url,init)=>{if(init.method==='PROPFIND')return new Response('listing',{status:207});assert.equal(init.headers.get('if-match'),'"v1"');assert.equal(init.method,'GET');const range=init.headers.get('range');if(range){probes++;const [,a,b]=/^bytes=(\d+)-(\d+)$/.exec(range).map(Number);return new Response(slice(a,b+1),{status:206,headers:{etag:'"v1"','content-range':`bytes ${a}-${b}/${size}`}});}
 gets++;let at=0;const end=mode==='short'?MiB:mode==='overflow'?size+1:size;
 return new Response(new ReadableStream({pull(c){if(at===end){c.close();return;}const next=Math.min(at+MiB,end);c.enqueue(slice(at,next));at=next;},cancel(){cancelled++;}}),{status:200,headers:{etag:mode==='etag'?'"v2"':'"v1"',...(mode==='length'?{'content-length':'1'}:{}),...(mode==='encoded'?{'content-encoding':'gzip'}:{})}});
};
const session=createRemoteLibrary({provider:'dav',endpoint:root,origin,parseXml},fetcher);let {entries:[entry]}=await session.list();
const ref=await session.rangeIdentity(entry);assert.equal(probes,1);assert.equal(gets,0);const noop=()=>{};assert.deepEqual(remoteEntryActions(entry,true,{range:noop,rangeRegister:noop,diskSave:noop,diskCopy:noop}).map(x=>x.key),['range','copy','register','disk-save']);
await assert.rejects(session.rangeIdentity({...entry}),/unavailable/);await assert.rejects(session.readStable(entry),/cannot be read/);
const tmp=await fsp.mkdtemp(path.join(os.tmpdir(),'munloom-stage119-'));let catalog=new Map(),rejectAdd=false,writeError=false,quota=null;
const db={createObjectStore(){},transaction(_name,mode){const staged=new Map(catalog);const tx={objectStore(){const request=fn=>{const r={};queueMicrotask(()=>{try{r.result=fn();r.onsuccess?.();if(mode==='readwrite')catalog=staged;tx.oncomplete?.();}catch(e){tx.error=e;tx.onabort?.();}});return r;};return {get:k=>request(()=>staged.get(k)),getAll:()=>request(()=>[...staged.values()]),add:r=>request(()=>{if(rejectAdd)throw Error('catalog fixture failure');staged.set(r.token,r);}),delete:k=>request(()=>staged.delete(k))};}};return tx;}};
globalThis.indexedDB={open(){const r={result:db};queueMicrotask(()=>r.onsuccess());return r;}};
const vault={async getFileHandle(name){const dest=path.join(tmp,name);return {async createWritable(){const fd=await fsp.open(dest,'w');return {async write(bytes){if(writeError)throw Error('disk write failed');writeMax=Math.max(writeMax,bytes.byteLength);const {bytesWritten}=await fd.write(bytes);assert.equal(bytesWritten,bytes.byteLength);},async close(){await fd.close();},async abort(){await fd.close();}};},async getFile(){return fs.openAsBlob(dest);}};},async removeEntry(name){try{await fsp.unlink(path.join(tmp,name));}catch(e){if(e.code==='ENOENT')throw new DOMException('missing','NotFoundError');throw e;}}};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{storage:{getDirectory:async()=>({getDirectoryHandle:async()=>vault}),estimate:async()=>quota||{}}}});
const diskCount=async()=> (await fsp.readdir(tmp)).length;
try{
 let last=-1;await withRemoteDiskFile(session,entry,async file=>{assert.equal(file.size,size);assert.equal((await file.slice(0,4).arrayBuffer()).byteLength,4);assert.equal(await diskCount(),1);},{onProgress:(n,total)=>{assert.equal(total,size);assert(n>=last);last=n;}});assert.equal(last,size);assert.equal(await diskCount(),0);assert.equal(writeMax,MiB);
 for(const fault of ['etag','length','encoded','short','overflow']){mode=fault;await assert.rejects(withRemoteDiskFile(session,entry,()=>assert.fail('must not consume')),/changed|encoded/);assert.equal(await diskCount(),0);assert.equal(catalog.size,0);}
 mode='ok';const cancel=new AbortController();await assert.rejects(withRemoteDiskFile(session,entry,()=>assert.fail('must not consume'),{signal:cancel.signal,onProgress:n=>{if(n>=2*MiB)cancel.abort();}}),/abort/i);assert.equal(await diskCount(),0);
 writeError=true;await assert.rejects(withRemoteDiskFile(session,entry,()=>assert.fail('must not consume')),/disk write failed/);writeError=false;assert.equal(await diskCount(),0);
 quota={quota:MiB,usage:0};const before=gets;await assert.rejects(withRemoteDiskFile(session,entry,()=>{}),/Insufficient/);assert.equal(gets,before);quota=null;
 const stored=await saveRemoteOpfs(session,entry);assert.equal(stored.largeArchive,true);assert.equal(catalog.size,1);assert.equal(await diskCount(),1);await assert.rejects(parseDirect(await sourceFile(stored),newToken()),/128 MiB/);
 globalThis.location=new URL(`https://app.invalid/local-reader.html?standaloneSource=opfs&sourceToken=${stored.token}&novelId=local-${stored.token}`);const book=await readerSource('local-'+stored.token);assert.equal(book.comic.count,1);assert.equal((await book.comic.readPage(0)).size,png.length);await removeSource(stored);assert.equal(catalog.size,0);assert.equal(await diskCount(),0);
 rejectAdd=true;await assert.rejects(saveRemoteOpfs(session,entry),/catalog fixture failure/);assert.equal(await diskCount(),0);assert.equal(catalog.size,0);
 const range=await session.openRange(entry);assert.equal(range.token,ref.token);range.close();assert(cancelled>=3);
 console.log(JSON.stringify({pass:'stage119',archiveBytes:size,maxWriteBytes:writeMax,probes,gets,cancelled,rangeRevisionMatch:true,opfsCommitReopen:true,cleanupFaults:8,capacityRejected:true,actualBrowser:false}));
}finally{session.close();await fsp.rm(tmp,{recursive:true,force:true});}
