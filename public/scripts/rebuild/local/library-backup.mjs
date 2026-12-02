import { LOCAL_SCOPE, readLocalBackupRows, restoreLocalBackupRows, createLocalBackupRestoreStage, createLocalBackupExportStage, withLocalBackupMaintenance } from './library-store.mjs';
import { SHA256Stream } from './sha256-stream.mjs';
import { getScopedStorageKey } from '../core/storage.mjs';
import { loadProgressStateFromIndexedDb } from '../core/progress-storage.mjs';
import { mergeProgressByFreshness } from '../features/sync/progress-freshness-merge.mjs';

const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const magic='TXT-READER-LOCAL-BACKUP/1\n';
const digestLength=64;
export const LOCAL_BACKUP_MAX_BYTES=128*1024**2;
const collections=['books','texts','manifests','segments'];
const sharedFields=['bookmarks','favorites','recents','userTags','novelUserTags'];
const invalid=()=>new Error('압축 파일이 손상됐거나 지원하지 않는 형식입니다.');
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const bookId=/^local-[a-f0-9]{64}$/u;
const segmentPrefix=/^stage-\d+-[a-z0-9]+$/u;

function localValue(key,fallback){
 try{return JSON.parse(globalThis.localStorage.getItem(getScopedStorageKey(key,LOCAL_SCOPE)))??fallback;}
 catch{return fallback;}
}

async function hash(blob,signal,onProgress){
 const digest=new SHA256Stream(),reader=blob.stream().getReader();let bytes=0;
 try{
  for(;;){
   signal?.throwIfAborted();
   const {done,value}=await reader.read();
   if(done)break;
   digest.update(value);bytes+=value.byteLength;onProgress?.({phase:'checksum',bytes,totalBytes:blob.size});
  }
  return digest.digestHex();
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}

function frame(collection,row){
 const {blob,...data}=row;
 if(blob!==undefined&&!(blob instanceof Blob))throw invalid();
 const header=encoder.encode(JSON.stringify({collection,data,size:blob?.size||0,type:blob?.type||'',binary:!!blob}));
 const length=new Uint8Array(4);
 new DataView(length.buffer).setUint32(0,header.length);
 return blob?[length,header,blob]:[length,header];
}

async function prepareBackupRows({signal,bookIds,onProgress,stage}={}){
 const selected=bookIds?new Set(bookIds):null;
 if(selected&&!selected.size)throw new Error('백업할 작품을 선택하세요.');
 // Convert large text/image/manifest payloads into Blob frames directly
 // inside the consistent readonly transaction. Keep only verification keys
 // and small metadata/reference records; do not keep all decoded text rows.
 const encoded=new WeakMap(),placeholder=new Blob();let records=0;
 const rows=await readLocalBackupRows(selected,signal,(collection,row,tx)=>{
  records++;onProgress?.({phase:'reading',records});
  if(stage)return stage.stage(collection,row,tx);
  // Shared metadata refcounts are adjusted after the reference census.
  if(collection==='texts'&&(row.metadata!==undefined||row.sharedKey!==undefined||String(row.id).startsWith('metadata-shared:')))return row;
  const descriptor=collection==='segments'?{key:row.key}:{id:row.id};
  if(typeof row.text==='string')descriptor.text='';
  if(row.blob instanceof Blob)descriptor.blob=placeholder;
  encoded.set(descriptor,new Blob(frame(collection,row)));return descriptor;
 },stage);
 const references=new Map();
 for(const row of rows.texts)if(row.sharedKey)references.set(row.sharedKey,(references.get(row.sharedKey)||0)+1);
 for(const row of rows.texts)if(references.has(row.id))row.refs=references.get(row.id);
 verifyRows(rows);
 const progress=await loadProgressStateFromIndexedDb(LOCAL_SCOPE);
 const shared=Object.fromEntries(sharedFields.map(key=>[key,rows.shared[key]??localValue(key,key==='novelUserTags'?{}:[])]));
 shared.progress=mergeProgressByFreshness(rows.shared.progress,mergeProgressByFreshness(progress,localValue('progress',{})));
 if(selected){
  const keep=snapshot=>selected.has(snapshot?.novelId);
  const subset=(record,test)=>Object.fromEntries(Object.entries(record||{}).filter(([key,value])=>test(value,key)));
  for(const key of ['bookmarks','recents'])shared[key]=(shared[key]||[]).filter(keep);
  shared.favorites=(shared.favorites||[]).filter(id=>selected.has(id));
  shared.novelUserTags=subset(shared.novelUserTags,(_,id)=>selected.has(id));
  const progress=shared.progress;
  if(!keep(progress.lastRead))progress.lastRead=null;
  for(const key of ['byNovel','readMeta','workAnchors'])if(progress[key])progress[key]=subset(progress[key],keep);
  progress.positions=subset(progress.positions,(_,key)=>selected.has(/^pos-(local-[a-f0-9]{64})(?:-|$)/.exec(key)?.[1]));
  rows.shelf={...rows.shelf,favorites:(rows.shelf.favorites||[]).filter(id=>selected.has(id)),recent:subset(rows.shelf.recent,(_,id)=>selected.has(id))};
 }
 return {rows,shared,encoded};
}

export async function createLocalLibraryBackup(options={}){
 const {signal,onProgress}=options;
 const {rows,shared,encoded}=await prepareBackupRows(options);
 const parts=[magic,...frame('settings',{shared,shelf:rows.shelf})];
 for(const collection of collections){
  for(const row of rows[collection]){
   signal?.throwIfAborted();
   const ready=encoded.get(row);
   if(ready){parts.push(ready);encoded.delete(row);}else parts.push(...frame(collection,row));
  }
  rows[collection].length=0;
 }
 const payload=new Blob(parts);
 parts.length=0;
 return new Blob([payload,await hash(payload,signal,onProgress)],{type:'application/octet-stream'});
}

// Small exports keep the original on-disk format. Each volume identifies the
// complete checksummed payload, its ordinal and its exact byte range.
const partMagic='TXT-READER-PART/1 ';
// Keep the legacy format, but create each volume only when it is requested.
// The source archive is still a Blob; this is not a strict whole-export heap cap.
export async function prepareLocalBackupVolumes(archive){
 if(archive.size<=LOCAL_BACKUP_MAX_BYTES)return {count:1,get(index){if(index!==0)throw RangeError('backup volume');return archive;}};
 const digest=await archive.slice(-digestLength).text();
 const stride=LOCAL_BACKUP_MAX_BYTES-256,count=Math.ceil(archive.size/stride);
 return {count,get(index){
  if(!Number.isSafeInteger(index)||index<0||index>=count)throw RangeError('backup volume');
  return new Blob([partMagic+JSON.stringify([digest,index,count,archive.size])+'\n',archive.slice(index*stride,(index+1)*stride)],{type:'application/octet-stream'});
 }};
}
export async function localBackupVolumes(archive){
 const volumes=await prepareLocalBackupVolumes(archive);
 return Array.from({length:volumes.count},(_,index)=>volumes.get(index));
}
// A directory/export sink owns at most one volume at a time. Await each write
// (and its close) before advancing; never start the next one after cancellation.
export async function writeLocalBackupVolumes(volumes,write,{signal,onProgress}={}){
 for(let index=0;index<volumes.count;index++){
  signal?.throwIfAborted();
  await write(volumes.get(index),index,volumes.count,signal);
  onProgress?.({phase:'writing',records:index+1,total:volumes.count});
  signal?.throwIfAborted();
 }
}
// Staged export: one consistent snapshot, one checksum pass, then random
// access to exact volume ranges. The directory sink never materializes a
// complete volume; the ordinary download sink materializes at most one.
// Legacy single-record strings and browser-internal buffers are not heap-capped.
const EXPORT_BLOCK_BYTES=256*1024;
export async function prepareStagedLocalBackup({signal,bookIds,onProgress}={}){
 const stage=createLocalBackupExportStage();let disposed=false;
 const check=abort=>{abort?.throwIfAborted();if(disposed)throw new DOMException('취소됨','AbortError');};
 try{
  await stage.ready;check(signal);
  const {rows,shared}=await withLocalBackupMaintenance(()=>prepareBackupRows({signal,bookIds,onProgress,stage}),signal,stage);
  const settings=new Blob([magic,...frame('settings',{shared,shelf:rows.shelf})]);
  const entries=[{collection:'settings'}];
  for(const collection of collections)for(const row of rows[collection])entries.push({collection,row});
  async function getPart(entry){return entry.collection==='settings'?settings:entry.collection==='checksum'?new Blob([entry.checksum]):new Blob(frame(entry.collection,entry.collection==='books'?entry.row:await stage.read(entry.collection,entry.row)));}
  const digest=new SHA256Stream(),splitStride=LOCAL_BACKUP_MAX_BYTES-256,volumeHashes=[];let size=0,volumeDigest=new SHA256Stream(),volumeBytes=0;
  for(const entry of entries){
   check(signal);const part=await getPart(entry);entry.start=size;entry.size=part.size;
   for(let offset=0;offset<part.size;){
    check(signal);const length=Math.min(EXPORT_BLOCK_BYTES,part.size-offset,splitStride-volumeBytes);
    const bytes=new Uint8Array(await part.slice(offset,offset+length).arrayBuffer());check(signal);
    digest.update(bytes);volumeDigest.update(bytes);size+=bytes.byteLength;offset+=bytes.byteLength;volumeBytes+=bytes.byteLength;
    if(volumeBytes===splitStride){volumeHashes.push(volumeDigest.digestHex());volumeDigest=new SHA256Stream();volumeBytes=0;}
    onProgress?.({phase:'checksum',bytes:size});
   }
  }
  const checksum=digest.digestHex(),total=size+digestLength,stride=total<=LOCAL_BACKUP_MAX_BYTES?total:splitStride,count=Math.ceil(total/stride);
  if(count===1)volumeHashes[0]=checksum;else {if(volumeHashes.length<count)volumeHashes.push(volumeDigest.digestHex());while(volumeHashes.length<count)volumeHashes.push(new SHA256Stream().digestHex());}
  entries.push({collection:'checksum',checksum,start:size,size:digestLength});
  let owner=null;const completed=new WeakSet();
  function stream(index,{signal:abort}={}){
   check(abort);if(!Number.isSafeInteger(index)||index<0||index>=count)throw RangeError('backup volume');
   if(owner)throw new Error('다른 백업 파일을 저장하는 중입니다.');const token={};owner=token;let cancelled=false;
   let cursor=index*stride,remaining=Math.min(stride,total-cursor),prefix=count===1?null:encoder.encode(partMagic+JSON.stringify([checksum,index,count,total])+'\n'),part=null;
   const volumeHash=new SHA256Stream();let lo=0,hi=entries.length;
   while(lo<hi){const mid=(lo+hi)>>>1;if(entries[mid].start+entries[mid].size<=cursor)lo=mid+1;else hi=mid;}
   let entryIndex=lo;
   const finish=()=>{if(owner===token)owner=null;part=null;};
   const ensure=()=>{check(abort);if(cancelled)throw new DOMException('취소됨','AbortError');};
   const result=new ReadableStream({async pull(controller){
    try{
     ensure();
     if(prefix){controller.enqueue(prefix);prefix=null;return;}
     if(!remaining){completed.add(result);finish();controller.close();return;}
     const entry=entries[entryIndex];if(!entry)throw invalid();
     if(!part){part=await getPart(entry);ensure();if(part.size!==entry.size)throw invalid();}
     const offset=cursor-entry.start,length=Math.min(remaining,part.size-offset,EXPORT_BLOCK_BYTES);
     if(length<=0)throw invalid();
     const data=new Uint8Array(await part.slice(offset,offset+length).arrayBuffer());ensure();
     const hashed=Math.max(0,Math.min(length,size-cursor));if(hashed)volumeHash.update(data.subarray(0,hashed));
     cursor+=length;remaining-=length;
     if(cursor===entry.start+entry.size){entryIndex++;part=null;}
     if(!remaining&&volumeHash.digestHex()!==volumeHashes[index])throw invalid();
     controller.enqueue(data);if(!remaining){completed.add(result);finish();controller.close();}
    }catch(error){finish();controller.error(error);}
   },cancel(){cancelled=true;finish();}},{highWaterMark:0});return result;
  }
  return {count,bytes:total,stream,isComplete:stream=>completed.has(stream),async cleanup(){if(disposed)return;disposed=true;await stage.cleanup();}};
 }catch(error){disposed=true;await stage.cleanup();throw error;}
}
export async function writeStagedLocalLibraryBackup(write,{signal,bookIds,onProgress}={}){
 const prepared=await prepareStagedLocalBackup({signal,bookIds,onProgress});
 try{
  for(let index=0;index<prepared.count;index++){
   signal?.throwIfAborted();const stream=prepared.stream(index,{signal});
   try{await write(stream,index,prepared.count,signal);if(!prepared.isComplete(stream))throw new Error('백업 파일 저장이 완료되지 않았습니다.');}finally{if(!stream.locked)await stream.cancel().catch(()=>{});}
   onProgress?.({phase:'writing',records:index+1,total:prepared.count});signal?.throwIfAborted();
  }
  return {count:prepared.count,bytes:prepared.bytes};
 }finally{await prepared.cleanup();}
}
async function joinVolumes(files){
 if(!files.length)throw invalid();
 const ordered=new Map();let identity=null;
 for(const file of files){
  if(!(file instanceof Blob)||file.size>LOCAL_BACKUP_MAX_BYTES)throw invalid();
  const prefix=await file.slice(0,256).text();
  if(files.length===1&&prefix.startsWith(magic))return file;
  const end=prefix.indexOf('\n');
  if(end<0||!prefix.startsWith(partMagic))throw invalid();
  let meta;try{meta=JSON.parse(prefix.slice(partMagic.length,end));}catch{throw invalid();}
  if(!Array.isArray(meta)||meta.length!==4)throw invalid();
  const [digest,index,count,total]=meta,stride=LOCAL_BACKUP_MAX_BYTES-256;
  if(!/^[a-f0-9]{64}$/.test(digest)||!Number.isSafeInteger(total)||total<=LOCAL_BACKUP_MAX_BYTES||
   !Number.isSafeInteger(index)||index<0||index>=count||count!==Math.ceil(total/stride)||ordered.has(index))throw invalid();
  if(count!==files.length)throw new Error('분할 백업 파일을 모두 선택하세요.');
  const id=[digest,count,total].join('-');
  if(identity&&id!==identity)throw invalid();
  identity=id;
  const slice=file.slice(end+1);
  if(slice.size!==Math.min(stride,total-index*stride))throw invalid();
  ordered.set(index,slice);
 }
 const archive=new Blob(Array.from({length:files.length},(_,i)=>ordered.get(i)));
 if(await archive.slice(-digestLength).text()!==identity.split('-')[0])throw invalid();
 return archive;
}

function verifyRows(rows){
 const maps=Object.fromEntries(collections.map(name=>[name,new Map()]));
 for(const collection of collections){
  for(const row of rows[collection]){
   const key=collection==='segments'?row.key:row.id;
   if(typeof key!=='string'||!key||maps[collection].has(key))throw invalid();
   maps[collection].set(key,row);
  }
 }
 for(const book of rows.books){
  if(!bookId.test(book.id)||book.isLocal!==true||book.contentHash!==book.id.slice(6))throw invalid();
  if(book.segmentPrefix){
   if(!segmentPrefix.test(book.segmentPrefix)||!Number.isSafeInteger(book.segmentCount)||
      book.segmentCount<=0||book.segmentCount>rows.segments.length)throw invalid();
   for(let index=0;index<book.segmentCount;index++){
    const segment=maps.segments.get(book.segmentPrefix+':'+String(index).padStart(8,'0'));
    if(!segment||(book.isComic?!(segment.blob instanceof Blob):typeof segment.text!=='string'))throw invalid();
   }
  }else if(typeof maps.texts.get(book.id)?.text!=='string')throw invalid();
  if(book.hasLocalCover&&!(maps.texts.get('cover:'+(book.localCoverKey||book.id))?.blob instanceof Blob))throw invalid();
  if(book.hasLocalMetadata){
   const metadata=maps.texts.get('metadata:'+book.id);
   if(!object(metadata?.metadata)&&!object(maps.texts.get(metadata?.sharedKey)?.metadata))throw invalid();
  }
  const illustrations=book.illustrationCount||0;
  if(!Number.isSafeInteger(illustrations)||illustrations<0||illustrations>rows.texts.length)throw invalid();
  for(let index=0;index<illustrations;index++){
   if(!(maps.texts.get('illustration:'+book.id+':'+index)?.blob instanceof Blob))throw invalid();
  }
 }
}

export async function restoreLocalLibraryBackup(file,{signal,mergeReadingData=false,onProgress}={}){
 file=await joinVolumes(Array.isArray(file)?file:[file]);
 if(file.size<=magic.length+digestLength)throw invalid();
 const end=file.size-digestLength,payload=file.slice(0,end);
 if(await file.slice(0,magic.length).text()!==magic)throw invalid();
 const expected=await file.slice(end).text();
 if(!/^[a-f0-9]{64}$/u.test(expected)||await hash(payload,signal,onProgress)!==expected)throw invalid();
 const rows={books:[],texts:[],manifests:[],segments:[]};
 const stage=createLocalBackupRestoreStage(signal);
 try{
 let offset=magic.length,settings=false;
 while(offset<end){
  signal?.throwIfAborted();
  if(offset+4>end)throw invalid();
  const length=new DataView(await file.slice(offset,offset+4).arrayBuffer()).getUint32(0);
  offset+=4;
  if(!length||offset+length>end)throw invalid();
  const {collection,data,size,type,binary}=JSON.parse(decoder.decode(await file.slice(offset,offset+length).arrayBuffer()));
  offset+=length;
  if(!object(data)||Object.hasOwn(data,'blob')||!Number.isSafeInteger(size)||size<0||offset+size>end||typeof binary!=='boolean')throw invalid();
  if(binary){
   if(!['texts','segments'].includes(collection)||!size||typeof type!=='string')throw invalid();
   // A slice of a selected File can keep a path dependency even after IndexedDB
   // commits it. Materialize one frame through the browser's Blob stream.
   const source=file.slice(offset,offset+size);
   data.blob=await new Response(source.stream(),{headers:{'Content-Type':type}}).blob();
   signal?.throwIfAborted();
   offset+=size;
  }else if(size)throw invalid();
  if(collection==='settings'){
   if(settings||!object(data.shared)||!object(data.shelf))throw invalid();
   rows.shared=Object.fromEntries([...sharedFields,'progress'].filter(key=>Object.hasOwn(data.shared,key)).map(key=>[key,data.shared[key]]));
   rows.shelf=data.shelf;settings=true;
  }else if(collection==='books')rows.books.push(data);
  else if(collections.includes(collection))rows[collection].push(await stage.append(collection,data,length+size));
  else throw invalid();
  onProgress?.({phase:'restoring',bytes:offset,totalBytes:end});
 }
 if(!settings||offset!==end)throw invalid();
 verifyRows(rows);
 await stage.flush();
 onProgress?.({phase:'committing'});
 const currentProgress=mergeReadingData?mergeProgressByFreshness(
  await loadProgressStateFromIndexedDb(LOCAL_SCOPE),localValue('progress',{})):null;
 return await withLocalBackupMaintenance(()=>restoreLocalBackupRows(rows,{signal,mergeReadingData,currentProgress,stage}),signal,stage);
 }finally{await stage.cleanup().catch(()=>{});}
}
