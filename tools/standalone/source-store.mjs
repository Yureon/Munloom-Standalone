import {isRangeComic,isRangeIllustrated,isRangeText,isRangeEpub,isRangeSource,RANGE_MAX} from './remote-range.mjs';
import {decodeAndHashLocalFile} from './scripts/rebuild/local/library-store.mjs';
import {SHA256Stream} from './scripts/rebuild/local/sha256-stream.mjs';
import {builtin,matchedSuffix} from './scripts/rebuild/shared/illustrated-preset-rules.mjs';
import {LocalChunkIndex} from './scripts/rebuild/local/segment-index.mjs';
// Separate catalog: never publish a handle or a temporary File into the existing
// segmented library. The ordinary server/local reader and backups stay unchanged.
export const DIRECT_LIMIT=32*1024**2;
const tokenPattern=/^[a-f0-9]{64}$/;
export const newToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
export const isDirectTxt=name=>/\.te?xt$/i.test(name||'');
export const isDirectSource=name=>/\.(?:te?xt|epub|cbz|zip)$/i.test(name||'');
export const ARCHIVE_LIMIT=128*1024**2;
export const sourceLimit=name=>isDirectTxt(name)?DIRECT_LIMIT:ARCHIVE_LIMIT;
// Range-only archive reads do not allocate the complete compressed file.
// Keep the raw TXT and illustrated-TXT internal parser budgets unchanged.
export const RANGE_ARCHIVE_LIMIT=1024**3;
export const rangeSourceLimit=name=>isRangeComic(name)||isRangeEpub(name)||isRangeIllustrated(name)?RANGE_ARCHIVE_LIMIT:sourceLimit(name);
// A picker File may belong to the parent iframe realm. Blob.stream() can
// deliver a foreign Uint8Array (WebKit), which the strict SHA kernel rejects.
// Materialize bounded slices as views in this realm; keep raw-byte hashing.
export async function hashBlob(blob,signal){
 const hash=new SHA256Stream();
 for(let start=0;start<blob.size;start+=1024*1024){
  signal?.throwIfAborted();const end=Math.min(blob.size,start+1024*1024),bytes=new Uint8Array(await blob.slice(start,end).arrayBuffer());
  signal?.throwIfAborted();if(bytes.byteLength!==end-start)throw Error('Source byte length changed');hash.update(bytes);
 }
 return hash.digestHex();
}
// Derive the ordinary comic ID and the original-byte proof in a single
// bounded read. Both hashes use the same immutable File snapshot.
export async function hashComicImport(file,signal){
 const raw=new SHA256Stream(),local=new SHA256Stream().update(new TextEncoder().encode('local-cbz-v1\0'));
 for(let start=0;start<file.size;start+=1024*1024){
  signal?.throwIfAborted();const end=Math.min(file.size,start+1024*1024),bytes=new Uint8Array(await file.slice(start,end).arrayBuffer());
  signal?.throwIfAborted();if(bytes.byteLength!==end-start)throw Error('Source byte length changed');raw.update(bytes);local.update(bytes);
 }
 return {rawHash:raw.digestHex(),contentHash:local.digestHex()};
}
// An OPFS/external File can be a disk-backed snapshot, not owned bytes.
// Backups must survive unlinking or changing the source after export.
// Copy bounded slices rather than wrapping the original in another Blob.
export async function snapshotBackupFile(file,signal){
 if(!isDirectSource(file?.name)||!Number.isSafeInteger(file.size)||file.size<=0||file.size>sourceLimit(file.name))throw Error('Invalid backup source size or format');
 const size=file.size,parts=[];
 for(let start=0;start<size;start+=1024*1024){
  signal?.throwIfAborted();const end=Math.min(size,start+1024*1024),bytes=await file.slice(start,end).arrayBuffer();
  signal?.throwIfAborted();if(bytes.byteLength!==end-start)throw Error('Backup source byte length changed');parts.push(bytes);
 }
 return new File(parts,file.name,{type:file.type,lastModified:file.lastModified});
}
const nameFor=token=>{if(!tokenPattern.test(token))throw Error('Invalid source ID');return token+'.txt';};
let opening;
function db(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const r=indexedDB.open('munloom-standalone-sources-v1',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('sources',{keyPath:'token'});
  r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Source catalog is locked. Close other app tabs.'));
  r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();opening=null;};resolve(r.result);};
 }).catch(e=>{opening=null;throw e;});return opening;
}
async function op(mode,run){const database=await db();return new Promise((resolve,reject)=>{const tx=database.transaction('sources',mode);let value;tx.oncomplete=()=>resolve(value);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Source catalog write failed'));try{const r=run(tx.objectStore('sources'));r.onsuccess=()=>{value=r.result;};}catch(e){tx.abort();reject(e);}});}
export const listSources=()=>op('readonly',s=>s.getAll());
export const getSource=token=>tokenPattern.test(token)?op('readonly',s=>s.get(token)):Promise.resolve(undefined);
const sourceChanged=()=>{if(typeof window!=='undefined')try{window.dispatchEvent?.(new Event('munloom-source-change'));}catch{}};
export const saveSource=async record=>{nameFor(record.token);const value=await op('readwrite',s=>s.add(record));sourceChanged();return value;};
export const forgetSource=async token=>{nameFor(token);const value=await op('readwrite',s=>s.delete(token));sourceChanged();return value;};
export async function permission(handle,{prompt=false}={}){
 if(!handle)return false;
 if(prompt&&typeof handle.requestPermission==='function')return await handle.requestPermission({mode:'read'})==='granted';
 if(typeof handle.queryPermission==='function')return await handle.queryPermission({mode:'read'})==='granted';
 // Some implementations have no permission methods. Actual file reads still
 // enforce the browser's access policy; never grant write access.
 return true;
}
export async function parseDirect(file,token,{expectedHash='',encoding='auto',signal}={}){
 nameFor(token);
 if(!isDirectSource(file?.name)||!Number.isSafeInteger(file?.size)||file.size<=0||file.size>sourceLimit(file.name))throw Error('Direct TXT limit: 32 MiB; EPUB/CBZ/ZIP limit: 128 MiB. Use ordinary import for larger files.');
 const id='local-'+token,base={id,title:file.name.replace(/\.[^.]+$/i,''),fileName:file.name,size:file.size,isLocal:true,isMultiFile:false,singlePath:id,path:id,mtime:file.lastModified||0,addedAt:0,metadataVersion:0,storageMode:'standalone-direct'};
 const validate=hash=>{if(expectedHash&&expectedHash!==hash)throw Error('Original file changed. Remove the connection and link it again to avoid using stale reading coordinates.');};
 let text,hash,actual,illustrations=[],assetSource,metadata,archiveResumeProof;
 if(isDirectTxt(file.name)){
  ({text,hash,encoding:actual}=await decodeAndHashLocalFile(file,encoding));validate(hash);
 }else{
  // Archive identity includes images and ZIP structure, not only text.
  hash=await hashBlob(file,signal);validate(hash);
  if(/\.epub$/i.test(file.name)){
   const {extractEpub}=await import('./scripts/rebuild/local/epub-import.mjs');let entity;
   const result=await extractEpub(file,{signal,parseXml:source=>new DOMParser().parseFromString(source,'application/xml'),decodeEntity:(_name,value)=>{entity??=document.createElement('textarea');entity.innerHTML=value;return entity.value;}});
   const decoded=await decodeAndHashLocalFile(new File(result.parts,'body.txt'),'utf-8');text=decoded.text;actual=decoded.encoding;metadata=result.metadata;illustrations=result.illustrations;
   assetSource={sizes:result.assets.map(b=>b.size),read:i=>result.assets[i]};
   if(!result.illustrations.length&&!result.assets.length)archiveResumeProof={version:1,format:'epub',rawHash:hash,coordinateHash:decoded.hash,chars:text.length};
   else try{const {illustrationLayoutHash}=await import('./shelf-origin.mjs');const illustrationHash=await illustrationLayoutHash(text.length,illustrations,result.assets.length,i=>result.assets[i],{signal});if(illustrationHash)archiveResumeProof={version:2,format:'epub',rawHash:hash,coordinateHash:decoded.hash,chars:text.length,illustrationHash,illustrationCount:result.assets.length};}catch{signal?.throwIfAborted();/* Optional proof must not block reading. */}
  }else if(matchedSuffix(builtin,file.name)){
   const {prepareIllustratedZip}=await import('./scripts/rebuild/local/illustrated-import.mjs');const result=await prepareIllustratedZip(file,builtin,{signal});text=result.text;actual='utf-8';illustrations=result.illustrations;assetSource=result.assetSource;
  }else{
   const {openLocalComic,localComicContent}=await import('./scripts/rebuild/local/cbz-import.mjs');const imageZip=/\.zip$/i.test(file.name),comic=await openLocalComic(file,{signal,imageZip});
   const book={...base,contentHash:hash,isComic:true,pageCount:comic.count,chars:comic.count*3,...(imageZip?{comicExtension:'zip'}:{archiveResumeProof:{version:1,format:'cbz',rawHash:hash,orderHash:comic.pageOrderHash,chars:comic.count*3}})};
   return {book,comic,...localComicContent(book,comic.count)};
  }
 }
 signal?.throwIfAborted();if(!text?.length)throw Error('No readable text');
 const index=new LocalChunkIndex();for(let offset=0;offset<text.length;offset+=65536)index.add(text.slice(offset,offset+65536));
 const book={...base,...metadata,chars:text.length,contentHash:hash,encoding:actual,illustrationCount:assetSource?.sizes.length||0,...(archiveResumeProof?{archiveResumeProof}:{})};
 const manifest=index.finish(id,hash);if(illustrations.length)manifest.illustrations=illustrations;
 return {book,text,manifest,assetSource};
}
export async function registerLinked(handle){
 if(handle?.kind!=='file'||!isDirectSource(handle.name))throw Error('Select a supported reading file.');
 const token=newToken(),file=await handle.getFile(),parsed=await parseDirect(file,token);
 const record={token,kind:'linked',name:file.name,hash:parsed.book.contentHash,handle,createdAt:Date.now()};await saveSource(record);return record;
}
export async function registerFolder(handle){if(handle?.kind!=='directory')throw Error('Select a folder.');const record={token:newToken(),kind:'folder',name:handle.name,handle,createdAt:Date.now()};await saveSource(record);return record;}
async function vault(){const root=await navigator.storage.getDirectory();return root.getDirectoryHandle('munloom-standalone-vault-v1',{create:true});}
export async function registerOpfs(file,{token=newToken(),expectedHash='',signal}={}){
 const parsed=await parseDirect(file,token,{expectedHash,signal}),dir=await vault(),name=nameFor(newToken());
 let writer;
 try{const h=await dir.getFileHandle(name,{create:true});writer=await h.createWritable();await file.stream().pipeTo(writer);writer=null;signal?.throwIfAborted();
  const record={token,kind:'opfs',name:file.name,hash:parsed.book.contentHash,size:file.size,vaultName:name,createdAt:Date.now()};await saveSource(record);return record;
 }catch(e){await writer?.abort?.().catch(()=>{});await dir.removeEntry(name).catch(()=>{});throw e;}
}
function vaultName(record){const name=record.vaultName||nameFor(record.token);if(!/^[a-f0-9]{64}\.txt$/.test(name))throw Error('Invalid vault name');return name;}
// The picker gesture belongs to the shelf. A granted external handle may
// become prompt/denied after top-level navigation. Capture its File in this
// document and hand only that file to the owning reader iframe.
export async function readLinkedFileForSession(record){
 if(record?.kind!=='linked'||!tokenPattern.test(record.token||'')||!tokenPattern.test(record.hash||'')||record.handle?.kind!=='file')throw Error('Invalid linked file');
 if(!await permission(record.handle,{prompt:true}))throw Error('Read permission was not granted.');
 return record.handle.getFile();
}
export async function sourceFile(record){
 if(record?.kind==='linked'){if(!await permission(record.handle))throw Error('File permission expired. Reopen it from the connected library.');return record.handle.getFile();}
 if(record?.kind==='opfs'){const file=await (await (await vault()).getFileHandle(vaultName(record))).getFile();return new File([file],record.name,{type:file.type,lastModified:file.lastModified});}
 throw Error('Source unavailable.');
}
export async function removeSource(record){
 // Unpublish before deleting an app-owned copy; never delete external files.
 await forgetSource(record.token);
 if(record.kind==='opfs')try{await (await vault()).removeEntry(vaultName(record));}catch(e){if(e.name!=='NotFoundError')throw Error('Catalog entry removed; OPFS cleanup failed. The original import is unaffected.',{cause:e});}
}
export async function parseRemoteComic(file,token,{signal}={}){
 nameFor(token);if(file?.kind!=='remote-range'||file.token!==token||!isRangeComic(file.name)||typeof file.readRange!=='function'||!Number.isSafeInteger(file.size)||file.size<=0||file.size>rangeSourceLimit(file.name))throw Error('Invalid remote comic source');
 // This hash-shaped value is a revision identity, NOT a digest of unread bytes.
 const {openLocalComic,localComicContent}=await import('./scripts/rebuild/local/cbz-import.mjs');
 const id='local-'+token,imageZip=/\.zip$/i.test(file.name),comic=await openLocalComic(file,{signal,imageZip,dimensionRevision:token});
 const book={id,title:file.name.replace(/\.[^.]+$/i,''),fileName:file.name,size:file.size,isLocal:true,isMultiFile:false,singlePath:id,path:id,mtime:0,addedAt:0,metadataVersion:0,storageMode:'standalone-remote-range',contentHash:token,isComic:true,pageCount:comic.count,chars:comic.count*3,...(imageZip?{comicExtension:'zip'}:{})};
 return {book,comic,...localComicContent(book,comic.count)};
}
// Text and illustrated ZIP preserve the exact local parser and UTF-16 offsets.
export async function parseRemoteSource(file,token,{signal,onProgress,progressive=false}={}){
 nameFor(token);if(file?.kind!=='remote-range'||file.token!==token||!isRangeSource(file.name)||typeof file.readRange!=='function'||!Number.isSafeInteger(file.size)||file.size<=0||file.size>rangeSourceLimit(file.name))throw Error('Invalid remote source');
 if(isRangeComic(file.name))return parseRemoteComic(file,token,{signal});
 const id='local-'+token,base={id,title:file.name.replace(/\.[^.]+$/i,''),fileName:file.name,size:file.size,isLocal:true,isMultiFile:false,singlePath:id,path:id,mtime:0,addedAt:0,metadataVersion:0,storageMode:'standalone-remote-range'};
 if(isRangeText(file.name)){
  const {scanCachedRangeText}=await import('./text-cache.mjs');const result=await scanCachedRangeText(file,id,{signal,onProgress,progressive});return {book:{...base,chars:result.chars,contentHash:result.hash,encoding:result.encoding,illustrationCount:0},manifest:result.manifest,readTextRange:result.readTextRange};
 }
 // The existing illustrated parser admits a 32 MiB text entry. Split only
 // oversized underlying byte ranges, retaining its original CRC validation.
 let rangeError;
 const source={name:file.name,size:file.size,async readRange(start,end,readSignal){try{const active=readSignal||signal;const parts=[];for(let at=start;at<end;at+=RANGE_MAX){active?.throwIfAborted();parts.push(await file.readRange(at,Math.min(end,at+RANGE_MAX),active));}return new Blob(parts);}catch(e){rangeError=e;throw e;}}};
 if(isRangeEpub(file.name)){
  const {extractEpub}=await import('./scripts/rebuild/local/epub-import.mjs');let entity;
  const result=await extractEpub(source,{signal,lazyImages:true,parseXml:xml=>new DOMParser().parseFromString(xml,'application/xml'),decodeEntity:(_name,value)=>{entity??=document.createElement('textarea');entity.innerHTML=value;return entity.value;}});
  if(rangeError)throw rangeError;if(file.closed)throw Error('Remote EPUB connection closed during extraction');signal?.throwIfAborted();
  const decoded=await decodeAndHashLocalFile(new File(result.parts,'body.txt'),'utf-8');const index=new LocalChunkIndex();for(let at=0;at<decoded.text.length;at+=65536)index.add(decoded.text.slice(at,at+65536));
  const manifest=index.finish(id,token);if(result.illustrations.length)manifest.illustrations=result.illustrations;
  return {book:{...base,...result.metadata,chars:decoded.text.length,contentHash:token,encoding:decoded.encoding,illustrationCount:result.assets.length},text:decoded.text,manifest,assetSource:{sizes:result.assets.map(b=>b.size),read:i=>result.assets[i]?.read()}};
 }
 if(!isRangeIllustrated(file.name))throw Error('Unsupported remote range format');
 const {prepareIllustratedZip}=await import('./scripts/rebuild/local/illustrated-import.mjs');const result=await prepareIllustratedZip(source,builtin,{signal});if(!result.text?.length)throw Error('No readable text');
 const index=new LocalChunkIndex();for(let at=0;at<result.text.length;at+=65536)index.add(result.text.slice(at,at+65536));
 const manifest=index.finish(id,token);manifest.illustrations=result.illustrations;
 return {book:{...base,chars:result.text.length,contentHash:token,encoding:'utf-8',illustrationCount:result.assetSource.sizes.length},text:result.text,manifest,assetSource:result.assetSource};
}
export async function readerSource(id){
 const url=new URL(location.href),mode=url.searchParams.get('standaloneSource'),token=url.searchParams.get('sourceToken');
 if(!tokenPattern.test(token||'')||id!=='local-'+token)throw Error('Invalid direct source.');
 if(mode==='provisional'){
  let snapshot;try{if(parent!==window)snapshot=parent.__munloomProvisionalSource?.(window,token);}catch{}
  if(!snapshot||snapshot.book?.id!==id||snapshot.book.storageMode!=='standalone-provisional'||typeof snapshot.readTextRange!=='function')throw Error('Provisional reader expired');
  return snapshot;
 }
 if(mode==='temporary'){
  // A volatile File is held only by the shelf which owns this iframe. A copied
  // URL or a new tab cannot retrieve it. No persistent payload or shelf entry.
  let file;try{if(parent!==window)file=parent.__munloomTemporarySource?.(window,token);}catch{}
  if(!file)throw Error('Temporary file expired. Select it again from the library.');
  // Linked-file leases carry the recorded content identity, not a new grant
  // inferred from the URL. The parent exclusively owns the selected File.
  if(file.kind==='linked-file-session'){
   if(url.searchParams.get('rememberPosition')!=='1'||!tokenPattern.test(file.expectedHash||''))throw Error('Invalid linked file session');
   return parseDirect(file.file,token,{expectedHash:file.expectedHash});
  }
  if(file.kind!=='remote-range')return parseDirect(file,token);
  if(!isRangeText(file.name))return parseRemoteSource(file,token);
  const controller=new AbortController(),leave=()=>controller.abort();
  // The shelf owns the transport and closes it when its reader closes.
  // The iframe also cancels any still-running preparation on navigation.
  const notify=event=>{try{parent.__munloomTemporaryTextProgress?.(window,token,event);}catch{}};
  window.addEventListener?.('pagehide',leave,{once:true});
  try{const result=await parseRemoteSource(file,token,{signal:controller.signal,onProgress:notify,progressive:true});notify({phase:'indexed',loaded:file.size,total:file.size});return result;}
  catch(error){notify({phase:'error',loaded:0,total:file.size});throw error;}
  finally{window.removeEventListener?.('pagehide',leave);}

 }
 if(!['linked','opfs'].includes(mode))throw Error('Invalid direct source mode.');
 const record=await getSource(token);if(!record||record.kind!==mode)throw Error('Source removed. Return to the library.');
 return parseDirect(await sourceFile(record),token,{expectedHash:record.hash});
}
