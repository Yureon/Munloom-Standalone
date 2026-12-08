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
export const DISK_TEXT_LIMIT=64*1024**2;
export const DISK_TEXT_WRITE_BYTES=512*1024;
export const remoteReadLimit=name=>isRangeText(name)&&supportsDiskText()?DISK_TEXT_LIMIT:rangeSourceLimit(name);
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
export function snapshotBackupFile(file,signal){return copyBackupFile(file,signal);}
async function copyBackupFile(file,signal,hash){
 if(!isDirectSource(file?.name)||!Number.isSafeInteger(file.size)||file.size<=0||file.size>sourceLimit(file.name))throw Error('Invalid backup source size or format');
 const size=file.size,parts=[];
 for(let start=0;start<size;start+=1024*1024){
  signal?.throwIfAborted();const end=Math.min(size,start+1024*1024),bytes=await file.slice(start,end).arrayBuffer();
  signal?.throwIfAborted();if(bytes.byteLength!==end-start)throw Error('Backup source byte length changed');hash?.update(new Uint8Array(bytes));parts.push(bytes);
 }
 return new File(parts,file.name,{type:file.type,lastModified:file.lastModified});
}
// Derive raw proof only from owned snapshot bytes. TXT identity is normalized,
// whereas archive identity from parseDirect is already the raw SHA-256.
export async function snapshotValidatedBackupSource(original,token,{expectedHash,signal}={}){
 const hash=isDirectTxt(original?.name)?new SHA256Stream():null;
 const file=await copyBackupFile(original,signal,hash);
 const parsed=await parseDirect(file,token,{expectedHash,signal});
 signal?.throwIfAborted();return {file,rawHash:hash?hash.digestHex():parsed.book.contentHash};
}
const nameFor=token=>{if(!tokenPattern.test(token))throw Error('Invalid source ID');return token+'.txt';};
let opening;
function db(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const r=indexedDB.open('munloom-standalone-sources-v1',1);let abandoned=false;
  r.onupgradeneeded=()=>{if(abandoned){r.transaction.abort();return;}r.result.createObjectStore('sources',{keyPath:'token'});};
  r.onerror=()=>reject(r.error);r.onblocked=()=>{abandoned=true;reject(Error('Source catalog is locked. Close other app tabs.'));};
  r.onsuccess=()=>{const database=r.result;if(abandoned){database.close();return;}const owner=opening;const clear=()=>{if(opening===owner)opening=null;};database.onclose=clear;database.onversionchange=()=>{database.close();clear();};resolve(database);};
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
export async function parseDirect(file,token,{expectedHash='',encoding='auto',signal,diskBacked=false}={}){
 signal?.throwIfAborted();nameFor(token);
 if(!isDirectSource(file?.name)||!Number.isSafeInteger(file?.size)||file.size<=0||file.size>(diskBacked?rangeSourceLimit(file.name):sourceLimit(file.name)))throw Error('Direct TXT limit: 32 MiB; EPUB/CBZ/ZIP limit: 128 MiB. Use ordinary import for larger files.');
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
// Only new, explicitly tracked writes may be recovered. Never infer that an
// unregistered legacy file is abandoned: an older tab might still own it.
const STAGING_LOCK='munloom-standalone-vault-staging-v1';
const stagingName='munloom-standalone-staging-v1';
const validVaultName=name=>typeof name==='string'&&/^[a-f0-9]{64}\.txt$/.test(name);
const lockManager=()=>globalThis.navigator?.locks;
async function stagingDirectory(create){const root=await navigator.storage.getDirectory();return root.getDirectoryHandle(stagingName,{create});}
async function removeIfPresent(dir,name){try{await dir.removeEntry(name);}catch(e){if(e.name!=='NotFoundError')throw e;}}
// The lock spans file creation, validation, catalog commit and cleanup. The
// browser releases it on process termination. Marker failure precedes writes.
async function trackedVaultWrite(name,work,signal){
 const locks=lockManager();if(typeof locks?.request!=='function')return work();
 return locks.request(STAGING_LOCK,{mode:'shared',...(signal?{signal}:{})},async()=>{
  signal?.throwIfAborted();const markers=await stagingDirectory(true);await markers.getFileHandle(name,{create:true});
  // On any exception leave the marker; recovery handles already-missing files.
  const result=await work();try{await removeIfPresent(markers,name);}catch{/* A committed record remains protected. */}return result;
 });
}
// Best effort, bounded, nonblocking maintenance. Catalog read errors abort
// before deletion. Do not touch external sources, unknown names or unmarked files.
export async function maintainSourceStaging({limit=128}={}){
 const locks=lockManager(),result={supported:typeof locks?.request==='function',busy:false,checked:0,removed:0,bytes:0,failed:0};
 if(!result.supported||typeof globalThis.navigator?.storage?.getDirectory!=='function')return {...result,supported:false};
 if(!Number.isSafeInteger(limit)||limit<1||limit>128)throw Error('Invalid staging maintenance limit');
 return locks.request(STAGING_LOCK,{mode:'exclusive',ifAvailable:true},async lock=>{
  if(!lock)return {...result,busy:true};let markers;try{markers=await stagingDirectory(false);}catch(e){if(e.name==='NotFoundError')return result;throw e;}
  const live=new Set((await listSources()).filter(r=>r.kind==='opfs').map(vaultName));
  const dir=await vault();
  for await(const [name,handle] of markers.entries()){
   if(result.checked>=limit)break;if(handle.kind!=='file'||!validVaultName(name))continue;result.checked++;
   try{
    if(!live.has(name)){
     let size=0,exists=false;try{const file=await (await dir.getFileHandle(name)).getFile();size=file.size;exists=true;}catch(e){if(e.name!=='NotFoundError')throw e;}
     if(exists){await removeIfPresent(dir,name);result.removed++;result.bytes+=size;}
    }
    await removeIfPresent(markers,name);
   }catch{result.failed++;}
  }
  return result;
 });
}
export function summarizeOpfsSources(records){let count=0,bytes=0,unknown=0;for(const record of records){if(record.kind!=='opfs')continue;count++;if(Number.isSafeInteger(record.size)&&record.size>=0&&Number.isSafeInteger(bytes+record.size))bytes+=record.size;else unknown++;}return {count,bytes,unknown};}
export async function checkSourceCapacity(requiredBytes,signal){
 if(!Number.isSafeInteger(requiredBytes)||requiredBytes<=0)throw Error('Invalid required device storage');
 signal?.throwIfAborted();let estimate;try{estimate=await globalThis.navigator?.storage?.estimate?.();}catch{/* Estimate unavailable is not a denial. */}signal?.throwIfAborted();
 if(Number.isFinite(estimate?.quota)&&estimate.quota>=0&&Number.isFinite(estimate?.usage)&&estimate.usage>=0&&estimate.quota-estimate.usage<requiredBytes)throw Error('Insufficient estimated device storage for remote transfer');
}

// Large stored TXT has two identities: normalized text coordinates and raw
// original bytes. Archive identity is already the raw SHA-256. No flag alone
// can authorize a mismatching stored original.
export const isLargeTextFile=(name,size)=>isRangeText(name)&&Number.isSafeInteger(size)&&size>DIRECT_LIMIT&&size<=DISK_TEXT_LIMIT;
export async function parseLargeStoredText(file,token,{expectedHash='',expectedRawHash='',signal}={}){
 nameFor(token);if(!isLargeTextFile(file?.name,file?.size)||!supportsDiskText())throw Error('Large TXT requires OPFS and Web Locks');
 // Compute both proofs from the same ordered byte stream; no second full read.
 const id='local-'+token,result=await scanDiskText({name:file.name,size:file.size,async readRange(start,end,active){active?.throwIfAborted();return file.slice(start,end);}},id,{signal,rawProof:true});const rawHash=result.rawHash;
 if(signal?.aborted){await result.close();signal.throwIfAborted();}
 if((expectedRawHash&&rawHash!==expectedRawHash)||(expectedHash&&result.hash!==expectedHash)){await result.close();throw Error('Original file changed');}
 const book={id,title:file.name.replace(/\.[^.]+$/i,''),fileName:file.name,size:file.size,isLocal:true,isMultiFile:false,singlePath:id,path:id,mtime:file.lastModified||0,addedAt:0,metadataVersion:0,storageMode:'standalone-direct',chars:result.chars,contentHash:result.hash,encoding:result.encoding,illustrationCount:0};
 return {book,rawHash,manifest:result.manifest,readTextRange:result.readTextRange,close:result.close};
}
export async function inspectStoredSource(file,token,{expectedHash='',expectedRawHash='',signal,diskBacked=false}={}){
 if(diskBacked&&isLargeTextFile(file?.name,file?.size)){const parsed=await parseLargeStoredText(file,token,{expectedHash,expectedRawHash,signal});try{return {hash:parsed.book.contentHash,rawHash:parsed.rawHash,largeText:true};}finally{await parsed.close();}}
 const parsed=await parseDirect(file,token,{expectedHash,signal,diskBacked});const largeArchive=diskBacked&&file.size>sourceLimit(file.name);if(expectedRawHash&&(isDirectTxt(file.name)?await hashBlob(file,signal):parsed.book.contentHash)!==expectedRawHash)throw Error('Original file changed');return {hash:parsed.book.contentHash,...(largeArchive?{rawHash:parsed.book.contentHash,largeArchive:true}:{})};
}
export async function registerOpfs(file,{token=newToken(),expectedHash='',expectedRawHash='',signal,diskBacked=false}={}){
 nameFor(token);if(!isDirectSource(file?.name)||!Number.isSafeInteger(file?.size)||file.size<=0||file.size>(diskBacked&&isLargeTextFile(file.name,file.size)?DISK_TEXT_LIMIT:diskBacked?rangeSourceLimit(file.name):sourceLimit(file.name)))throw Error('Invalid backup source size or format');
 await checkSourceCapacity(diskBacked&&isLargeTextFile(file?.name,file?.size)?file.size*2:file?.size,signal);
 // A normalized TXT hash cannot prove original bytes (e.g. CRLF vs LF).
 const rawExpected=expectedRawHash||(!diskBacked||file.size<=sourceLimit(file.name)?await hashBlob(file,signal):'');
 const proof=await inspectStoredSource(file,token,{expectedHash,expectedRawHash:rawExpected,signal,diskBacked}),dir=await vault(),name=nameFor(newToken());
 const rawProof=proof.rawHash||rawExpected;
 return trackedVaultWrite(name,async()=>{let writer;
 try{const h=await dir.getFileHandle(name,{create:true});writer=await h.createWritable();
  if(proof.largeArchive||proof.largeText){for(let start=0;start<file.size;start+=1024**2){signal?.throwIfAborted();const end=Math.min(file.size,start+1024**2),bytes=new Uint8Array(await file.slice(start,end).arrayBuffer());signal?.throwIfAborted();if(bytes.length!==end-start)throw Error('Source byte length changed');await writer.write(bytes);}await writer.close();writer=null;}else{await file.stream().pipeTo(writer,signal?{signal}:{});writer=null;}signal?.throwIfAborted();const stored=await h.getFile();if(stored.size!==file.size||await hashBlob(stored,signal)!==rawProof)throw Error('Restored source bytes changed');signal?.throwIfAborted();
  const record={token,kind:'opfs',name:file.name,size:file.size,vaultName:name,createdAt:Date.now(),...proof,rawHash:rawProof};await saveSource(record);return record;
 }catch(e){await writer?.abort?.().catch(()=>{});await dir.removeEntry(name).catch(()=>{});throw e;}
 },signal);
}
// Private, revision-scoped UTF-16 scratch. Hold the existing shared staging
// lock for the entire reader lease so crash recovery cannot unlink live data.
// Never publish this decoded scratch as an original/catalog/backup record.
export async function scanDiskText(file,id,{signal,onProgress,rawProof=false}={}){
 if(!supportsDiskText()||file.size<=DIRECT_LIMIT||file.size>DISK_TEXT_LIMIT)throw Error('Large TXT requires OPFS and Web Locks');
 await checkSourceCapacity(file.size*2,signal);
 const dir=await vault(),name=nameFor(newToken()),life=new AbortController();
 let resolveReady,rejectReady,release,closed=false;
 const ready=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;}),hold=new Promise(r=>release=r);
 const cancel=()=>{closed=true;life.abort(signal?.reason);release();};
 if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
 const check=()=>{life.signal.throwIfAborted();if(closed)throw Error('Disk TXT reader closed');};
 const job=trackedVaultWrite(name,async()=>{
  let created=false;
  try{
   check();const handle=await dir.getFileHandle(name,{create:true});created=true;
   const {scanRangeText}=await import('./range-text.mjs');
   const createSink=async()=>{
    check();let units=0,used=0;
    // One bounded UTF-16LE staging buffer per scan. Await each flush before
    // reuse; never retain decoded text beyond the existing segment + batch.
    const data=new Uint8Array(DISK_TEXT_WRITE_BYTES),view=new DataView(data.buffer);let writer=await handle.createWritable();
    async function flush(){check();if(used){await writer.write(data.subarray(0,used));used=0;check();}}
    return {
     async write(segment){check();for(let at=0;at<segment.length;){const count=Math.min(segment.length-at,(data.length-used)/2);for(let i=0;i<count;i++)view.setUint16(used+i*2,segment.charCodeAt(at+i),true);used+=count*2;at+=count;units+=count;if(used===data.length)await flush();}check();},
     async finish(chars){check();await flush();await writer.close();writer=null;check();const stored=await handle.getFile();if(units!==chars||stored.size!==chars*2)throw Error('Disk TXT length mismatch');
      return async(start,end)=>{check();if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>chars||end-start>65536)throw Error('Invalid disk TXT range');const data=await stored.slice(start*2,end*2).arrayBuffer();check();if(data.byteLength!==(end-start)*2)throw Error('Disk TXT read length mismatch');const view=new DataView(data),parts=[];for(let at=0;at<end-start;at+=8192){const chunk=new Uint16Array(Math.min(8192,end-start-at));for(let i=0;i<chunk.length;i++)chunk[i]=view.getUint16((at+i)*2,true);parts.push(String.fromCharCode(...chunk));}return parts.join('');};
     },
     async abort(){if(writer){const active=writer;writer=null;await active.abort();}}
    };
   };
   const result=await scanRangeText(file,id,{signal:life.signal,onProgress,createSink,rawProof});check();
   resolveReady({...result,close:()=>{cancel();return job;}});await hold;
  }finally{if(created)await removeIfPresent(dir,name);}
 },life.signal).catch(error=>{rejectReady(error);throw error;}).finally(()=>signal?.removeEventListener('abort',cancel));
 // Disposal is best effort on pagehide. A failed delete retains its marker.
 job.catch(()=>{});return ready;
}
// The staging file has a fresh private name; only a committed catalog row
// retains it. Ordinary imports consume the disk-backed snapshot inside the
// callback, before it is removed. No whole-file Blob or arrayBuffer is built.
export function supportsDiskText(){return supportsRemoteDisk()&&typeof lockManager()?.request==='function';}
export function supportsRemoteDisk(){return typeof globalThis.navigator?.storage?.getDirectory==='function'&&typeof globalThis.FileSystemFileHandle?.prototype?.createWritable==='function';}
export async function withRemoteDiskFile(active,entry,consume,{signal,onProgress=()=>{},retain=false,requiredBytes=entry?.size}={}){
 if(typeof active?.streamTo!=='function'||!isDirectSource(entry?.name)||!Number.isSafeInteger(entry.size)||entry.size<=0||entry.size>remoteReadLimit(entry.name))throw Error('Remote disk transfer unavailable');
 await checkSourceCapacity(requiredBytes,signal);
 const dir=await vault(),name=nameFor(newToken());return trackedVaultWrite(name,async()=>{let writer,keep=false,created=false;
 try{signal?.throwIfAborted();const handle=await dir.getFileHandle(name,{create:true});created=true;writer=await handle.createWritable();signal?.throwIfAborted();
  const received=new SHA256Stream();let receivedBytes=0;
  await active.streamTo(entry,async bytes=>{signal?.throwIfAborted();if(!ArrayBuffer.isView(bytes)||bytes.BYTES_PER_ELEMENT!==1)throw Error('Invalid remote byte stream');const chunk=new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(receivedBytes+chunk.length>entry.size)throw Error('Remote file size changed');received.update(chunk);await writer.write(chunk);receivedBytes+=chunk.length;},{signal,onProgress});signal?.throwIfAborted();if(receivedBytes!==entry.size)throw Error('Remote file size changed');await writer.close();writer=null;
  const rawHash=received.digestHex();signal?.throwIfAborted();const stored=await handle.getFile();signal?.throwIfAborted();if(stored.size!==entry.size)throw Error('Stored file size changed');if(await hashBlob(stored,signal)!==rawHash)throw Error('Stored file bytes changed');signal?.throwIfAborted();
  const file=new File([stored],entry.name,{type:'application/octet-stream',lastModified:stored.lastModified});
  // Provider proofs (e.g. Dropbox content_hash) must cover the stored bytes.
  await active.verifyDiskFile?.(entry,file,{signal});signal?.throwIfAborted();
  const result=await consume(file,name,rawHash);keep=retain;return result;
 }finally{if(writer)await writer.abort().catch(()=>{});if(created&&!keep)try{await dir.removeEntry(name);}catch(e){if(e.name!=='NotFoundError')throw Error('Remote staging file cleanup failed; check device storage',{cause:e});}}
 },signal);
}
// Keep verified split parts on private OPFS storage until the ordinary split
// restore finishes. Use the existing marker/lock maintenance protocol so a
// crash cannot publish scratch data or delete another tab's live files.
export async function withStagedSplitFiles(rows,read,consume,{signal,onProgress=()=>{}}={}){
 if(!supportsDiskText()||!Array.isArray(rows)||!rows.length||rows.length>2048||typeof read!=='function'||typeof consume!=='function')throw Error('Disk-backed split restore requires writable OPFS and Web Locks');
 let total=0;const names=new Set();for(const row of rows){if(!row||typeof row.file!=='string'||!/^[a-f0-9]{64}\.[0-9]{4}\.munloom-part$/.test(row.file)||names.has(row.file)||!Number.isSafeInteger(row.size)||row.size<=0||row.size>128*1024**2||!tokenPattern.test(row.rawHash||'')||(total+=row.size)>64*1024**3)throw Error('Invalid split restore staging descriptor');names.add(row.file);}
 await checkSourceCapacity(total*3,signal);
 return lockManager().request(STAGING_LOCK,{mode:'shared',...(signal?{signal}:{})},async()=>{
  const dir=await vault(),markers=await stagingDirectory(true),staged=[],files=[];
  try{for(const [i,row] of rows.entries()){
   signal?.throwIfAborted();const part=await read(row,i,signal);if(!(part instanceof Blob)||part.size!==row.size||part.name!==row.file)throw Error('Invalid downloaded split part');
   const name=nameFor(newToken());await markers.getFileHandle(name,{create:true});staged.push(name);let writer;
   try{const handle=await dir.getFileHandle(name,{create:true});writer=await handle.createWritable();for(let at=0;at<part.size;at+=1024**2){signal?.throwIfAborted();const end=Math.min(part.size,at+1024**2),bytes=new Uint8Array(await part.slice(at,end).arrayBuffer());signal?.throwIfAborted();if(bytes.byteLength!==end-at)throw Error('Split part byte length changed');await writer.write(bytes);}await writer.close();writer=null;const stored=await handle.getFile();if(stored.size!==row.size||await hashBlob(stored,signal)!==row.rawHash)throw Error('Staged split part checksum mismatch');files.push(new File([stored],row.file));}finally{if(writer)await writer.abort().catch(()=>{});}
   onProgress({phase:'download',done:i+1,total:rows.length});
  }signal?.throwIfAborted();return await consume(files);
  }finally{files.length=0;for(const name of staged){try{await removeIfPresent(dir,name);await removeIfPresent(markers,name);}catch{/* Keep the marker for existing staging maintenance. */}}}
 });
}
export async function saveRemoteOpfs(active,entry,{signal,onProgress,onVerify=()=>{}}={}){
 const token=newToken();return withRemoteDiskFile(active,entry,async(file,name,rawHash)=>{
  onVerify();const proof=await inspectStoredSource(file,token,{signal,diskBacked:true});signal?.throwIfAborted();
  const record={token,kind:'opfs',name:file.name,size:file.size,vaultName:name,createdAt:Date.now(),...proof,rawHash};await saveSource(record);return record;
 },{signal,onProgress,retain:true,requiredBytes:isLargeTextFile(entry.name,entry.size)?entry.size*3:entry.size});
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
// The same token can be restored from backup after another tab removes it.
// Compare the selected immutable record in the SAME write transaction as
// deletion; a stale shelf action must not unpublish the replacement source.
const SOURCE_REVISION_FIELDS=['token','kind','name','hash','size','createdAt','vaultName','rawHash'];
export function sourceRevision(record){return Object.freeze(Object.fromEntries(SOURCE_REVISION_FIELDS.map(key=>[key,record[key]])));}
export function sameSourceRevision(expected,current){return !!expected&&!!current&&SOURCE_REVISION_FIELDS.every(key=>expected[key]===current[key]);}
async function forgetExactSource(record){
 nameFor(record.token);const database=await db();let removed=null,conflict=false;
 await new Promise((resolve,reject)=>{const tx=database.transaction('sources','readwrite');tx.oncomplete=()=>conflict?reject(Error('Source changed; refresh the library before removing it')):resolve();tx.onabort=tx.onerror=()=>reject(tx.error||Error('Source catalog write failed'));try{const store=tx.objectStore('sources'),read=store.get(record.token);read.onsuccess=()=>{try{const current=read.result;if(!current)return;const same=sameSourceRevision(record,current);if(!same){conflict=true;return;}if(current.kind==='opfs')vaultName(current);store.delete(current.token);removed=current;}catch(e){tx.abort();reject(e);}};}catch(e){tx.abort();reject(e);}});
 if(removed)sourceChanged();return removed;
}
export async function removeSource(record){
 // Unpublish before deleting an app-owned copy; never delete external files.
 const remove=async()=>{const removed=await forgetExactSource(record);if(!removed)return false;
  if(removed.kind==='opfs')try{await removeIfPresent(await vault(),vaultName(removed));}catch(e){throw Error('Catalog entry removed; OPFS cleanup failed. The original import is unaffected.',{cause:e});}return true;};
 const locks=lockManager();if(record.kind!=='opfs'||typeof locks?.request!=='function')return void await remove();
 // Record explicit deletion intent before unpublishing. A crash or failed
 // unlink leaves a recoverable marker; maintenance still protects live rows.
 // Do not mark an arbitrary stale selection or an external original.
 await locks.request(STAGING_LOCK,{mode:'shared'},async()=>{
  const current=await getSource(record.token);if(!current)return;if(!sameSourceRevision(record,current))throw Error('Source changed; refresh the library before removing it');
  const name=vaultName(current),markers=await stagingDirectory(true);await markers.getFileHandle(name,{create:true});
  // Recheck the revision transactionally. If another delete won the race,
  // leave its marker intact until that owner or maintenance cleans it.
  if(await remove())try{await removeIfPresent(markers,name);}catch{/* Retry via maintenance. */}
 });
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
 nameFor(token);if(file?.kind!=='remote-range'||file.token!==token||!isRangeSource(file.name)||typeof file.readRange!=='function'||!Number.isSafeInteger(file.size)||file.size<=0||file.size>remoteReadLimit(file.name))throw Error('Invalid remote source');
 if(isRangeComic(file.name))return parseRemoteComic(file,token,{signal});
 const id='local-'+token,base={id,title:file.name.replace(/\.[^.]+$/i,''),fileName:file.name,size:file.size,isLocal:true,isMultiFile:false,singlePath:id,path:id,mtime:0,addedAt:0,metadataVersion:0,storageMode:'standalone-remote-range'};
 if(isRangeText(file.name)){
  const {scanCachedRangeText}=await import('./text-cache.mjs');const result=file.size>DIRECT_LIMIT?await scanDiskText(file,id,{signal,onProgress}):await scanCachedRangeText(file,id,{signal,onProgress,progressive});return {book:{...base,chars:result.chars,contentHash:result.hash,encoding:result.encoding,illustrationCount:0},manifest:result.manifest,readTextRange:result.readTextRange,...(result.close?{close:result.close}: {})};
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
export async function readerSource(id,{signal}={}){
 signal?.throwIfAborted();const url=new URL(location.href),mode=url.searchParams.get('standaloneSource'),token=url.searchParams.get('sourceToken');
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
   return parseDirect(file.file,token,{expectedHash:file.expectedHash,signal});
  }
  if(file.kind!=='remote-range')return parseDirect(file,token,{signal});
  if(!isRangeText(file.name))return parseRemoteSource(file,token,{signal});
  const controller=new AbortController(),leave=()=>controller.abort();let diskLease=false;
  if(signal?.aborted)leave();else signal?.addEventListener('abort',leave,{once:true});
  const detach=()=>{window.removeEventListener?.('pagehide',leave);signal?.removeEventListener('abort',leave);};
  // The shelf owns the transport and closes it when its reader closes.
  // The iframe also cancels any still-running preparation on navigation.
  const notify=event=>{try{parent.__munloomTemporaryTextProgress?.(window,token,event);}catch{}};
  window.addEventListener?.('pagehide',leave,{once:true});
  try{const result=await parseRemoteSource(file,token,{signal:controller.signal,onProgress:notify,progressive:true});if(controller.signal.aborted){await result.close?.();controller.signal.throwIfAborted();}if(result.close){diskLease=true;const close=result.close;result.close=()=>{detach();return close();};controller.signal.addEventListener('abort',detach,{once:true});}
   notify({phase:'indexed',loaded:file.size,total:file.size});return result;}
  catch(error){notify({phase:'error',loaded:0,total:file.size});throw error;}
  finally{if(!diskLease)detach();}

 }
 if(!['linked','opfs'].includes(mode))throw Error('Invalid direct source mode.');
 const record=await getSource(token);if(!record||record.kind!==mode)throw Error('Source removed. Return to the library.');
 const file=await sourceFile(record);signal?.throwIfAborted();if(record.kind==='opfs'&&record.largeText===true){if(!tokenPattern.test(record.rawHash||'')||file.size!==record.size)throw Error('Invalid stored TXT revision');return parseLargeStoredText(file,token,{expectedHash:record.hash,expectedRawHash:record.rawHash,signal});}
 return parseDirect(file,token,{expectedHash:record.hash,signal,diskBacked:record.kind==='opfs'&&record.largeArchive===true});
}

// A single explicitly retained download, separate from disposable staging and
// committed sources. Chunk close is the durability boundary; never reuse a
// partially written chunk or trust metadata without checking the bytes.
const DOWNLOAD_DIR='munloom-standalone-download-v1',DOWNLOAD_LOCK=DOWNLOAD_DIR;
export const DOWNLOAD_CHUNK=4*1024**2;
export const DOWNLOAD_CANCEL='munloom-download-discard';
export const DOWNLOAD_PAUSE='munloom-download-pause';
const chunkName=(i,hash)=>`${String(i).padStart(4,'0')}-${hash}.part`;
const chunkPattern=/^(\d{4})-([a-f0-9]{64})\.part$/;
const downloadRoot=()=>navigator.storage.getDirectory();
async function downloadDir(root,create=false){try{return await root.getDirectoryHandle(DOWNLOAD_DIR,{create});}catch(e){if(!create&&e.name==='NotFoundError')return null;throw e;}}
async function removeDownload(root){try{await root.removeEntry(DOWNLOAD_DIR,{recursive:true});}catch(e){if(e.name!=='NotFoundError')throw e;}}
async function writeDownloadFile(dir,name,bytes){let writer;try{writer=await (await dir.getFileHandle(name,{create:true})).createWritable();await writer.write(bytes);await writer.close();writer=null;}finally{if(writer)await writer.abort().catch(()=>{});}}
async function downloadMeta(dir){const file=await (await dir.getFileHandle('job.json')).getFile();if(file.size>8192)throw Error('Invalid download checkpoint');let m;try{m=JSON.parse(await file.text());}catch{throw Error('Invalid download checkpoint');}if(m?.version!==1||!tokenPattern.test(m.identity||'')||!tokenPattern.test(m.token||'')||!isDirectSource(m.name)||m.name.length>1024||!Number.isSafeInteger(m.size)||m.size<=0||m.size>(isRangeText(m.name)?DISK_TEXT_LIMIT:RANGE_ARCHIVE_LIMIT))throw Error('Invalid download checkpoint');return m;}
async function downloadParts(dir,m,{verify=false,repair=false,signal}={}){
 const rows=[];for await(const [name,handle] of dir.entries()){signal?.throwIfAborted();if(name==='job.json')continue;const match=chunkPattern.exec(name);if(!match||handle.kind!=='file'||rows.length>=256)throw Error('Invalid download checkpoint');rows.push({name,index:Number(match[1]),hash:match[2],handle});}
 rows.sort((a,b)=>a.index-b.index);let bytes=0;const parts=[];
 for(const row of rows){signal?.throwIfAborted();const expected=Math.min(DOWNLOAD_CHUNK,m.size-bytes),file=await (await dir.getFileHandle(row.name)).getFile();if(row.index!==parts.length||expected<=0)throw Error('Invalid download checkpoint order');
  // A newly created but never committed last entry can survive a crash.
  if(file.size===0&&row===rows.at(-1)){if(repair)await dir.removeEntry(row.name);break;}
  if(file.size!==expected||verify&&await hashBlob(file,signal)!==row.hash)throw Error('Download checkpoint data damaged; discard and restart');
  bytes+=file.size;parts.push(row);
 }return {bytes,parts};
}
export async function downloadCheckpointStatus(){if(!supportsDiskText())return null;return lockManager().request(DOWNLOAD_LOCK,{mode:'exclusive',ifAvailable:true},async lock=>{if(!lock)return {busy:true};const dir=await downloadDir(await downloadRoot());if(!dir)return null;try{const m=await downloadMeta(dir),{bytes}=await downloadParts(dir,m);return {name:m.name,size:m.size,bytes};}catch{return {damaged:true};}});}
export async function discardDownloadCheckpoint(){if(!supportsDiskText())throw Error('Persistent downloads unavailable');return lockManager().request(DOWNLOAD_LOCK,{mode:'exclusive',ifAvailable:true},async lock=>{if(!lock)throw Error('Download in use in another tab');await removeDownload(await downloadRoot());});}
export async function saveResumableRemoteOpfs(active,entry,{signal,onProgress=()=>{},onVerify=()=>{}}={}){
 if(!supportsDiskText()||typeof active?.checkpointIdentity!=='function'||typeof active?.streamTo!=='function'||!isDirectSource(entry?.name)||entry.name.length>1024||!Number.isSafeInteger(entry.size)||entry.size<=0||entry.size>remoteReadLimit(entry.name))throw Error('Persistent download unavailable');
 // Web Locks forbids combining ifAvailable with signal. Try immediately,
 // check cancellation on both sides of lock acquisition, and keep passing
 // the signal to the actual transfer/verification work. Never wait in line.
 signal?.throwIfAborted();
 return lockManager().request(DOWNLOAD_LOCK,{mode:'exclusive',ifAvailable:true},async lock=>{
  signal?.throwIfAborted();if(!lock)throw Error('Download in use in another tab');const identity=await active.checkpointIdentity(entry,{signal});signal?.throwIfAborted();if(!tokenPattern.test(identity))throw Error('Invalid remote download identity');
  const root=await downloadRoot();let dir=await downloadDir(root),m,owned=false;
  try{
   if(dir){m=await downloadMeta(dir);if(m.identity!==identity||m.name!==entry.name||m.size!==entry.size)throw Error('A different download is retained; resume that file or discard it first');owned=true;}
   else{await checkSourceCapacity(entry.size*(isLargeTextFile(entry.name,entry.size)?4:2),signal);m={version:1,identity,token:newToken(),name:entry.name,size:entry.size};dir=await downloadDir(root,true);owned=true;await writeDownloadFile(dir,'job.json',new TextEncoder().encode(JSON.stringify(m)));}
   let {bytes:loaded,parts}=await downloadParts(dir,m,{verify:true,repair:true,signal});
   const existing=await getSource(m.token);if(existing){if(existing.kind!=='opfs'||existing.name!==m.name||existing.size!==m.size||loaded!==m.size)throw Error('Download catalog conflict');const saved=await sourceFile(existing);if(saved.size!==m.size)throw Error('Saved download size changed');for(const row of parts){signal?.throwIfAborted();const at=row.index*DOWNLOAD_CHUNK;if(await hashBlob(saved.slice(at,Math.min(m.size,at+DOWNLOAD_CHUNK)),signal)!==row.hash)throw Error('Saved download bytes changed');}await active.verifyDiskFile?.(entry,saved,{signal});signal?.throwIfAborted();await removeDownload(root);return existing;}
   await checkSourceCapacity(entry.size-loaded+entry.size*(isLargeTextFile(entry.name,entry.size)?3:1),signal);onProgress(loaded,m.size);
   let buffer=new Uint8Array(DOWNLOAD_CHUNK),used=0;
   async function commit(){const data=buffer.subarray(0,used),hash=new SHA256Stream().update(data).digestHex(),name=chunkName(parts.length,hash);await writeDownloadFile(dir,name,data);parts.push({name,hash,index:parts.length});loaded+=used;used=0;onProgress(loaded,m.size);signal?.throwIfAborted();}
   await active.streamTo(entry,async input=>{if(loaded+used+input.byteLength>m.size)throw Error('Download length mismatch');let at=0;while(at<input.byteLength){signal?.throwIfAborted();const take=Math.min(DOWNLOAD_CHUNK-used,input.byteLength-at);buffer.set(input.subarray(at,at+take),used);used+=take;at+=take;if(used===DOWNLOAD_CHUNK&&loaded+used<m.size)await commit();}},{signal,startOffset:loaded});signal?.throwIfAborted();if(loaded+used!==m.size)throw Error('Download length mismatch');if(used)await commit();buffer=null;
   onVerify();const target=await vault(),name=nameFor(newToken());
   const record=await trackedVaultWrite(name,async()=>{let writer,committed=false;try{const handle=await target.getFileHandle(name,{create:true});writer=await handle.createWritable();const assembled=new SHA256Stream();for(const row of parts){signal?.throwIfAborted();const file=await (await dir.getFileHandle(row.name)).getFile(),expected=Math.min(DOWNLOAD_CHUNK,m.size-row.index*DOWNLOAD_CHUNK),chunk=new SHA256Stream();if(file.size!==expected)throw Error('Download checkpoint data damaged');for(let at=0;at<file.size;at+=1024**2){signal?.throwIfAborted();const end=Math.min(file.size,at+1024**2),bytes=new Uint8Array(await file.slice(at,end).arrayBuffer());signal?.throwIfAborted();if(bytes.byteLength!==end-at)throw Error('Download checkpoint data damaged');chunk.update(bytes);assembled.update(bytes);await writer.write(bytes);}if(chunk.digestHex()!==row.hash)throw Error('Download checkpoint data damaged');}await writer.close();writer=null;signal?.throwIfAborted();const stored=await handle.getFile();if(stored.size!==m.size)throw Error('Download length mismatch');const original=new File([stored],m.name);await active.verifyDiskFile?.(entry,original,{signal});signal?.throwIfAborted();const rawHash=assembled.digestHex(),proof=await inspectStoredSource(original,m.token,{diskBacked:true,signal,expectedRawHash:rawHash});signal?.throwIfAborted();const record={token:m.token,kind:'opfs',name:m.name,size:m.size,vaultName:name,createdAt:Date.now(),...proof,rawHash};await saveSource(record);committed=true;return record;}finally{if(writer)await writer.abort().catch(()=>{});if(!committed)await removeIfPresent(target,name);}},signal);
   await removeDownload(root);return record;
  }catch(e){if(owned&&signal?.aborted&&signal.reason===DOWNLOAD_CANCEL)await removeDownload(root);throw e;}
 });
}
