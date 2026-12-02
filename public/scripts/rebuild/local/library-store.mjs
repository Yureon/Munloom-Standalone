import {SHA256Stream} from './sha256-stream.mjs';
import {isImageZipPath} from '../shared/comic-source-types.mjs';
import {localSaveError} from './storage-capacity.mjs';
import {LocalChunkIndex,LOCAL_SEGMENT_CHARS} from './segment-index.mjs';
export const LOCAL_SCOPE='!device-local-library-v1!';
// Demand-driven, tab-local timings; include IDB queue and commit latency.
const localStorageSamples=new Map();
const storageNow=()=>globalThis.performance?.now?.()??Date.now();
function finishStorageSample(kind,start,ok){
 const samples=localStorageSamples.get(kind)||[];samples.push({ms:Math.max(0,storageNow()-start),ok});if(samples.length>64)samples.shift();localStorageSamples.set(kind,samples);
}
export function localStorageWorkDiagnostics(){
 return Object.fromEntries([...localStorageSamples].map(([kind,samples])=>{
  const values=samples.filter(item=>item.ok).map(item=>item.ms).sort((a,b)=>a-b);
  return [kind,{samples:samples.length,failed:samples.length-values.length,p95Ms:values.length?Math.round(values[Math.ceil(values.length*.95)-1]*100)/100:null,maxMs:values.length?Math.round(values.at(-1)*100)/100:null}];
 }));
}

// Broadcast only committed mutations. A single channel is shared by the
// publisher and active subscribers in this tab, so the sender never receives
// its own message and does not trigger a second local render. Do not broadcast
// temporary segment writes: a cancelled import must remain invisible.
const LOCAL_CHANGE_CHANNEL='txt-reader-device-library-changes-v1';
const localChangeListeners=new Set();
let localChangeChannel=null;
function getLocalChangeChannel(){
 if(typeof window==='undefined'||typeof BroadcastChannel!=='function')return null;
 if(!localChangeChannel){
  try {
   localChangeChannel=new BroadcastChannel(LOCAL_CHANGE_CHANNEL);
   localChangeChannel.onmessage=event=>{
    const change=event.data;
    if(change?.kind!=='catalog'&&change?.kind!=='shelf')return;
    for(const listener of [...localChangeListeners]){try{listener(change);}catch(error){console.error('로컬 서재 변경 알림 실패',error);}}
   };
  } catch {return null;} // A blocked optional notification must not block IndexedDB.
 }
 return localChangeChannel;
}
export function subscribeLocalLibraryChanges(listener){
 if(typeof listener!=='function')throw new TypeError('변경 수신 함수가 필요합니다.');
 localChangeListeners.add(listener);
 getLocalChangeChannel();
 return ()=>{
  localChangeListeners.delete(listener);
  if(!localChangeListeners.size&&localChangeChannel){localChangeChannel.close();localChangeChannel=null;}
 };
}
function publishLocalLibraryChange(kind,id){
 const channel=getLocalChangeChannel();
 if(!channel)return;
 try{channel.postMessage({kind,id:String(id),...(kind==='catalog'?{journal:1}:{})});}catch{}finally{
  // Import/reader-only documents have no subscribers. Do not keep their
  // BroadcastChannel (and associated tasks) alive just to publish once.
  if(!localChangeListeners.size){try{channel.close();}catch{}localChangeChannel=null;}
 }
}
export function notifyLocalReadingDataChange(){publishLocalLibraryChange('shelf','reader-state');}
// No artificial per-file, book-count or library-byte limit. IndexedDB's
// actual quota, device memory and browser string limits still apply.
const IMPORT_BLOCK_BYTES=256*1024;
let opening;
function db(){
 if(!globalThis.indexedDB)return Promise.reject(new Error('이 브라우저에서 로컬 저장소를 사용할 수 없습니다.'));
 if(!opening)opening=new Promise((resolve,reject)=>{
  const r=indexedDB.open('txt-reader-device-library',3);let closed=false;
  const timer=setTimeout(()=>{closed=true;reject(new Error('로컬 저장소가 잠겨 있습니다. 다른 탭을 닫고 다시 시도해 주세요.'));},5000);
  r.onupgradeneeded=()=>{if(closed){r.transaction.abort();return;}for(const name of ['books','texts','state','segments','manifests','stages'])if(!r.result.objectStoreNames.contains(name))r.result.createObjectStore(name,{keyPath:name==='segments'?'key':'id'});};
  r.onerror=()=>{clearTimeout(timer);reject(r.error?.name==='VersionError'?Object.assign(new Error('페이지 버전이 변경되었습니다. 새로 열고 다시 준비해 주세요.'),{name:'VersionError',code:'LOCAL_DB_VERSION_CHANGED'}):r.error);};
  r.onblocked=()=>{closed=true;clearTimeout(timer);reject(new Error('다른 탭에서 로컬 저장소를 사용 중입니다.'));};
  r.onsuccess=()=>{clearTimeout(timer);if(closed){r.result.close();return;}r.result.onclose=()=>{opening=null;};r.result.onversionchange=()=>{r.result.close();opening=null;};resolve(r.result);};
 }).catch(e=>{opening=null;throw e;});return opening;
}
async function operation(name,mode,run){
 const database=await db();return new Promise((resolve,reject)=>{const tx=database.transaction(name,mode);let result;
 tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(tx.error||new Error('저장 공간이 부족하거나 로컬 저장에 실패했습니다.'));
 try{const r=run(tx.objectStore(name));r.onsuccess=()=>{result=r.result;};}catch(e){tx.abort();reject(e);}
 });
}
// Cancellation must remain effective while the final write transaction is
// active, including after its first request succeeds. Always remove the
// listener on settlement so a later abort cannot touch a completed transaction.
function watchLocalTransactionAbort(tx,signal,setError){
 if(!signal)return()=>{};
 const abort=()=>{
  setError(signal.reason||new DOMException('취소됨','AbortError'));
  try{tx.abort();}catch(error){if(error.name!=='InvalidStateError')throw error;}
 };
 signal.addEventListener('abort',abort,{once:true});
 if(signal.aborted)abort();
 return()=>signal.removeEventListener('abort',abort);
}
export function decodeLocalText(buffer,selection='auto'){
 const bytes=new Uint8Array(buffer);let encoding=selection;
 if(selection==='auto'){
  if(bytes[0]===0xff&&bytes[1]===0xfe)encoding='utf-16le';
  else if(bytes[0]===0xfe&&bytes[1]===0xff)encoding='utf-16be';
  else{try{new TextDecoder('utf-8',{fatal:true}).decode(bytes);encoding='utf-8';}catch{encoding='euc-kr';}}
 }
 if(!['utf-8','euc-kr','utf-16le','utf-16be'].includes(encoding))throw new Error('지원하지 않는 인코딩입니다.');
 let text;try{text=new TextDecoder(encoding,{fatal:true}).decode(bytes).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');}catch{throw new Error('문자 인코딩을 확인해 주세요. 인코딩을 직접 선택한 뒤 다시 추가할 수 있습니다.');}
 if(!text.trim())throw new Error('본문이 비어 있는 TXT 파일입니다.');
 if(text.includes('\0'))throw new Error('텍스트로 읽을 수 없는 파일입니다. UTF-16 파일은 인코딩을 직접 선택해 주세요.');
 return{text,encoding};
}
// Decoding and hashing are incremental: at no point do we keep a full copy
// of the *raw* file, plus a second full UTF-8 buffer, plus the decoded text.
// The final UTF-16 string is still needed by the current local reader API.
export async function decodeAndHashLocalFile(file, selection='auto', onProgress=()=>{}){
 if(!['auto','utf-8','euc-kr','utf-16le','utf-16be'].includes(selection))throw new Error('지원하지 않는 인코딩입니다.');
 const header=new Uint8Array(await file.slice(0,4).arrayBuffer());
 let encoding=selection;
 if(selection==='auto'){
  if(header[0]===0xff&&header[1]===0xfe)encoding='utf-16le';
  else if(header[0]===0xfe&&header[1]===0xff)encoding='utf-16be';
  else encoding='utf-8';
 }
 async function pass(kind){
  const decoder=new TextDecoder(kind,{fatal:true}),encoder=new TextEncoder(),digest=new SHA256Stream();
  const parts=[];let chars=0,hasContent=false,first=true,pendingCR=false;
  function append(value){
   if(!value)return;
   if(value.includes('\0'))throw new Error('텍스트로 읽을 수 없는 파일입니다. UTF-16 파일은 인코딩을 직접 선택해 주세요.');
   if(!hasContent&&value.trim())hasContent=true;
   parts.push(value);chars+=value.length;digest.update(encoder.encode(value));
  }
  function accept(part){
   if(first&&part){part=part.replace(/^\uFEFF/,'');first=false;}
   if(pendingCR){part='\n'+(part.startsWith('\n')?part.slice(1):part);pendingCR=false;}
   if(part.endsWith('\r')){pendingCR=true;part=part.slice(0,-1);}
   append(part.replace(/\r\n?/g,'\n'));
  }
  for(let offset=0;offset<file.size;offset+=IMPORT_BLOCK_BYTES){
   const block=await file.slice(offset,Math.min(file.size,offset+IMPORT_BLOCK_BYTES)).arrayBuffer();
   accept(decoder.decode(block,{stream:true}));
   onProgress(Math.min(file.size,offset+block.byteLength),file.size);
  }
  accept(decoder.decode());
  if(pendingCR)append('\n');
  if(!hasContent)throw new Error('본문이 비어 있는 TXT 파일입니다.');
  return {text:parts.join(''),encoding:kind,hash:digest.digestHex(),chars};
 }
 try{return await pass(encoding);}
 catch(error){
  // Only invalid UTF-8 encoding warrants a CP949 retry. Never re-read a
  // huge file after storage errors, out-of-memory, or a user's manual choice.
  if(selection==='auto'&&encoding==='utf-8'&&error instanceof TypeError && file.size>0){
   try{return await pass('euc-kr');}catch{throw new Error('문자 인코딩을 확인해 주세요. 인코딩을 직접 선택한 뒤 다시 추가할 수 있습니다.');}
  }
  if(error instanceof TypeError)throw new Error('문자 인코딩을 확인해 주세요. 인코딩을 직접 선택한 뒤 다시 추가할 수 있습니다.');
  throw error;
 }
}
// Staging prevents partially imported files from appearing in the shelf. Each
// IndexedDB transaction is short, so a large Blob never needs a giant tx.
function segmentKey(prefix,index){return prefix+':'+String(index).padStart(8,'0');}
function prefixRange(prefix){return IDBKeyRange.bound(prefix+':',prefix+':\uffff');}
async function writeSegments(prefix,entries,count){
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction(['segments','stages'],'readwrite'),seg=tx.objectStore('segments');
  let failure;const write=()=>{for(const row of entries)seg.put(row);tx.objectStore('stages').put({id:prefix,createdAt:Date.now(),count});};
  guardBackupStage(tx,prefix,write,error=>{failure=error;tx.abort();});
  tx.oncomplete=resolve;tx.onerror=event=>{failure ||= event.target?.error;};tx.onabort=()=>reject(localSaveError(failure||tx.error||new Error('로컬 TXT 분할 저장에 실패했습니다.'),'segment-write'));
 });
}
async function cleanupSegments(prefix,{olderThan=null}={}){
 if(!prefix)return;
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction(['segments','stages'],'readwrite'),segments=tx.objectStore('segments');
  // A range delete does not deserialize text or Blob segment values.
  const stages=tx.objectStore('stages');let removed=false;
  const request=stages.get(prefix);request.onsuccess=()=>{
   const latest=request.result;
   if(olderThan!==null&&(!latest||!(Number(latest.createdAt)<olderThan)))return;
   if(latest?.parent&&olderThan!==null){const parent=stages.get(latest.parent);parent.onsuccess=()=>{if(!parent.result)remove(latest);};return;}
   remove(latest);
  };
  function remove(latest){
   removed=true;segments.delete(prefixRange(prefix));stages.delete(prefix);
   for(const child of Array.isArray(latest?.preparedPrefixes)?latest.preparedPrefixes:[]){
    if(!/^stage-\d+-[a-z0-9]+$/.test(child))continue;
    const check=stages.get(child);check.onsuccess=()=>{if(check.result?.parent===prefix){segments.delete(prefixRange(child));stages.delete(child);}};
   }
  }
  tx.oncomplete=()=>resolve(removed);tx.onerror=tx.onabort=()=>reject(tx.error);
 });
}
async function scanOldStages(){
 const database=await db(),rows=await operation('stages','readonly',s=>s.getAll());
 for(const row of rows||[]){if(row.id===MAINTENANCE_ID||isLockedBackupStage(row.id)||isFencedBackupStage(row.id))continue;if(Number(row.createdAt)<Date.now()-24*3600*1000)await cleanupSegments(row.id,{olderThan:Date.now()-24*3600*1000}).catch(()=>{});}
 await collectAbandonedLocalBackupStages().catch(()=>{});
}
let stageSweep=null,lastStageSweep=0;
async function cleanupOldStages(){
 if(stageSweep)return stageSweep;
 if(Date.now()-lastStageSweep<5*60*1000)return;
 stageSweep=scanOldStages().then(()=>{lastStageSweep=Date.now();}).finally(()=>{stageSweep=null;});return stageSweep;
}
async function stageLocalFile(file,selection,onProgress,signal,rawHashPrefix){
 const check=()=>{if(signal?.aborted)throw signal.reason||new DOMException('취소됨','AbortError');};check();
 const prefix='stage-'+Date.now()+'-'+Math.random().toString(36).slice(2),header=new Uint8Array(await file.slice(0,4).arrayBuffer());
 const detected=selection==='auto'?(header[0]===0xff&&header[1]===0xfe?'utf-16le':header[0]===0xfe&&header[1]===0xff?'utf-16be':'utf-8'):selection;
 async function pass(encoding){
  const rawHash=rawHashPrefix?new SHA256Stream().update(rawHashPrefix):null;
  const decoder=new TextDecoder(encoding,{fatal:true}),encoder=new TextEncoder(),digest=new SHA256Stream(),index=new LocalChunkIndex();
  let buffer='',first=true,pendingCR=false,hasContent=false,count=0,batch=[];
  const flush=async()=>{if(!batch.length)return;const pending=batch;batch=[];await writeSegments(prefix,pending,count);};
  const accept=async part=>{
   if(first&&part){part=part.replace(/^\uFEFF/,'');first=false;}
   if(pendingCR){part='\n'+(part.startsWith('\n')?part.slice(1):part);pendingCR=false;}
   if(part.endsWith('\r')){pendingCR=true;part=part.slice(0,-1);}
   part=part.replace(/\r\n?/g,'\n');
   if(!part)return;
   if(part.includes('\0'))throw new Error('텍스트로 읽을 수 없는 파일입니다. UTF-16 파일은 인코딩을 직접 선택해 주세요.');
   if(!hasContent&&part.trim())hasContent=true;
   digest.update(encoder.encode(part));index.add(part);buffer+=part;
   while(buffer.length>=LOCAL_SEGMENT_CHARS){
    batch.push({key:segmentKey(prefix,count++),text:buffer.slice(0,LOCAL_SEGMENT_CHARS)});
    buffer=buffer.slice(LOCAL_SEGMENT_CHARS);
    if(batch.length>=8)await flush();
   }
  };
  for(let offset=0;offset<file.size;offset+=IMPORT_BLOCK_BYTES){
   check();const bytes=await file.slice(offset,Math.min(file.size,offset+IMPORT_BLOCK_BYTES)).arrayBuffer();check();
   rawHash?.update(new Uint8Array(bytes));
   await accept(decoder.decode(bytes,{stream:true}));onProgress(Math.min(file.size,offset+bytes.byteLength),file.size);
  }
  await accept(decoder.decode());if(pendingCR)await accept('');
  if(!hasContent)throw new Error('본문이 비어 있는 TXT 파일입니다.');
  if(buffer.length){batch.push({key:segmentKey(prefix,count++),text:buffer});}
  check();await flush();check();const hash=digest.digestHex(),id='local-'+hash,manifest=index.finish(id,hash);
  return {prefix,count,encoding,hash,sourceHash:rawHash?.digestHex(),chars:manifest.totalChars,manifest};
 }
 try{return await pass(detected);}
 catch(error){
  await cleanupSegments(prefix).catch(()=>{});
  if(selection==='auto'&&detected==='utf-8'&&error instanceof TypeError&&file.size>0){
   try{return await pass('euc-kr');}catch(retryError){await cleanupSegments(prefix).catch(()=>{});if(retryError instanceof TypeError)throw new Error('문자 인코딩을 확인해 주세요. 인코딩을 직접 선택한 뒤 다시 추가할 수 있습니다.');throw retryError;}
  }
  if(error instanceof TypeError)throw new Error('문자 인코딩을 확인해 주세요. 인코딩을 직접 선택한 뒤 다시 추가할 수 있습니다.');
  throw error;
 }
}
function compactLocalBook(book){
 const record={...book};delete record.description;delete record.synopsis;
 if(book.metadata){record.hasLocalMetadata=true;record.metadata=book.metadata.metadata||{};}
 return record;
}
// v3 fences v2 writers. Legacy inline metadata remains readable in place;
// only a committed metadata write converts that book to an immutable shared
// payload. The per-book pointer and ref count live in the same transaction.
const metadataRowId=id=>'metadata:'+id;
// IndexedDB accepts values that JSON does not preserve (undefined, Date,
// sparse arrays, aliases, etc.). Keep such legacy data inline rather than
// coalescing two different structured-clone values into the same JSON digest.
function losslessMetadataJson(value,seen=new WeakSet(),depth=0){
 if(value===null||typeof value==='string'||typeof value==='boolean')return true;
 if(typeof value==='number')return Number.isFinite(value)&&!Object.is(value,-0);
 if(!value||typeof value!=='object'||depth>64||seen.has(value))return false;
 seen.add(value);
 const array=Array.isArray(value);
 if(Object.getPrototypeOf(value)!==(array?Array.prototype:Object.prototype))return false;
 const keys=Object.keys(value),own=Reflect.ownKeys(value);
 if(own.length!==keys.length+(array?1:0)||array&&(keys.length!==value.length||keys.some((key,i)=>key!==String(i))))return false;
 return keys.every(key=>{const d=Object.getOwnPropertyDescriptor(value,key);return d&&Object.hasOwn(d,'value')&&losslessMetadataJson(d.value,seen,depth+1);});
}
const sharedMetadataId=metadata=>'metadata-shared:'+new SHA256Stream().update(new TextEncoder().encode(JSON.stringify(metadata))).digestHex();
const validSharedMetadata=(row,key)=>row?.id===key&&Number.isSafeInteger(row.refs)&&row.refs>0&&row.metadata&&typeof row.metadata==='object'&&!Array.isArray(row.metadata);
function metadataFailure(tx){tx.abort();}
function readBookMetadata(tx,id,accept,sharedReads=null){
 const texts=tx.objectStore('texts');
 texts.get(metadataRowId(id)).onsuccess=event=>{
  const row=event.target.result;
  if(!row?.sharedKey){accept(row?.metadata||null);return;}
  const key=row.sharedKey;
  // Share only within this transaction/snapshot; no stale cross-tab cache.
  const cached=sharedReads?.get(key);
  if(cached){if(cached.ready)accept(cached.metadata);else cached.listeners.push(accept);return;}
  const pending={ready:false,listeners:[accept]};sharedReads?.set(key,pending);
  texts.get(key).onsuccess=e=>{
   const payload=e.target.result;
   if(!validSharedMetadata(payload,key)){metadataFailure(tx);return;}
   pending.ready=true;pending.metadata=payload.metadata;
   for(const listener of pending.listeners)listener(payload.metadata);pending.listeners=[];
  };
 };
}
function releaseMetadataReference(tx,key){
 if(!key)return;
 const texts=tx.objectStore('texts');
 texts.get(key).onsuccess=e=>{
  const row=e.target.result;
  if(!validSharedMetadata(row,key)){metadataFailure(tx);return;}
  if(row.refs===1)texts.delete(key);else texts.put({...row,refs:row.refs-1});
 };
}
function writeBookMetadata(tx,book,done=()=>{}){
 if(!book.metadata){done();return;}
 const texts=tx.objectStore('texts'),id=metadataRowId(book.id),metadata=book.metadata,key=losslessMetadataJson(metadata)?sharedMetadataId(metadata):null;
 texts.get(id).onsuccess=e=>{
  const old=e.target.result?.sharedKey;
  if(!key){texts.put({id,metadata});releaseMetadataReference(tx,old);done();return;}
  texts.get(key).onsuccess=event=>{
   const existing=event.target.result;
   // Compare exact serialized content in addition to the digest. Never
   // overwrite a corrupted or colliding shared row, even on same-key edits.
   if((existing&&(!validSharedMetadata(existing,key)||JSON.stringify(existing.metadata)!==JSON.stringify(metadata)))||(!existing&&old===key)){metadataFailure(tx);return;}
   if(old===key){done();return;}
   if(existing&&existing.refs>=Number.MAX_SAFE_INTEGER){metadataFailure(tx);return;}
   texts.put(existing?{...existing,refs:existing.refs+1}:{id:key,refs:1,metadata});
   texts.put({id,sharedKey:key});releaseMetadataReference(tx,old);done();
  };
 };
}
function deleteBookMetadata(tx,id){
 const texts=tx.objectStore('texts'),key=metadataRowId(id);
 texts.get(key).onsuccess=e=>{releaseMetadataReference(tx,e.target.result?.sharedKey);texts.delete(key);};
}
function releaseCoverReference(tx,key){
 const state=tx.objectStore('state'),id='cover-ref:'+key;
 state.get(id).onsuccess=event=>{const count=Number(event.target.result?.count)||0;if(count<=1){state.delete(id);tx.objectStore('texts').delete('cover:'+key);}else state.put({id,count:count-1});};
}
function saveCoverReference(tx,book,previous,blob){
 if(!blob)return;
 const key=book.localCoverKey,state=tx.objectStore('state'),texts=tx.objectStore('texts');
 if(previous?.localCoverKey!==key){
  const id='cover-ref:'+key;state.get(id).onsuccess=event=>state.put({id,count:(Number(event.target.result?.count)||0)+1});
  if(previous?.localCoverKey)releaseCoverReference(tx,previous.localCoverKey);
 }
 const request=texts.getKey?texts.getKey('cover:'+key):texts.get('cover:'+key);
 request.onsuccess=()=>{if(!request.result)texts.put({id:'cover:'+key,blob});};
}
// Optional bounded maintenance. No implicit full database scan or eager
// conversion during open. Each batch is atomic and can be retried from the
// previous cursor; logical metadata and catalog revisions are not changed.
export async function compactLocalMetadataBatch({after='',limit=32,signal}={}){
 const prefix='metadata:',end=prefix+'\uffff';
 if(after&&(!String(after).startsWith(prefix)||after>=end))throw new TypeError('LOCAL_METADATA_CURSOR_INVALID');
 const cap=Math.max(1,Math.min(64,Math.floor(Number(limit)||32)));
 if(signal?.aborted)throw signal.reason;
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','texts'],'readwrite'),texts=tx.objectStore('texts'),books=tx.objectStore('books');
  let visited=0,migrated=0,next=after,done=false,failure;
  const unwatch=watchLocalTransactionAbort(tx,signal,error=>{failure=error;});
  tx.oncomplete=()=>{unwatch();resolve({visited,migrated,next:done?'':next,done});};
  tx.onabort=tx.onerror=()=>{unwatch();reject(failure||tx.error||new Error('LOCAL_METADATA_COMPACTION_FAILED'));};
  if(signal?.aborted)return;
  const cursor=texts.openCursor(IDBKeyRange.bound(after||prefix,end,!!after,false));
  cursor.onsuccess=()=>{
   const row=cursor.result;
   if(!row){done=true;return;}
   if(visited>=cap)return;
   visited++;next=String(row.key);
   const advance=()=>{if(visited<cap)row.continue();};
   const metadata=row.value?.metadata;
   if(row.value?.sharedKey||!metadata||typeof metadata!=='object'||Array.isArray(metadata)||!losslessMetadataJson(metadata)){advance();return;}
   const id=next.slice(prefix.length);
   books.get(id).onsuccess=e=>{
    if(!e.target.result?.hasLocalMetadata){advance();return;}
    // Legacy JSON payloads only; avoid normalizing or dropping unknown fields.
    try{writeBookMetadata(tx,{id,metadata},()=>{migrated++;advance();});}
    catch(error){failure=error;tx.abort();}
   };
  };
 });
}
// Materialize bytes before starting an IndexedDB transaction. File slices,
// canvas-generated blobs and other browser-backed blobs can have an external
// lifetime; a fresh byte-backed Blob is independent of that backing object.
// The streaming assetSource path still processes only one asset at a time.
async function prepareStoredBlob(blob,signal){
 signal?.throwIfAborted();
 if(!(blob instanceof Blob))throw new TypeError('LOCAL_ILLUSTRATION_SOURCE_INVALID');
 const bytes=await blob.arrayBuffer();
 signal?.throwIfAborted();
 if(bytes.byteLength!==blob.size)throw new TypeError('LOCAL_ILLUSTRATION_SOURCE_INVALID');
 return new Blob([bytes],{type:blob.type});
}
const illustrationKey=(id,index)=>'illustration:'+id+':'+index;
const importFolderPath=relativePath=>String(relativePath||'').replace(/\\/g,'/').split('/').slice(0,-1).filter(part=>part&&part!=='.'&&part!=='..').slice(0,20).join('/').slice(0,512);
export async function importLocalFile(file,encoding='auto',{onProgress=()=>{},signal,rawHashPrefix=null,metadata=null,episodeTitle='',coverBlob=null,illustrations=[],assets=[],assetSource=null,relativePath=file?.webkitRelativePath,sourceExtension=''}={}){
 if(signal?.aborted)throw signal.reason||new DOMException('취소됨','AbortError');
 const presentation=localBookMetadata(metadata,episodeTitle);
 if(coverBlob&&(!(coverBlob instanceof Blob)||coverBlob.size>32*1024**2))throw new Error('표지 파일의 크기나 형식을 확인하세요.');
 if(!/\.te?xt$/i.test(file?.name||''))throw new Error('TXT 파일만 추가할 수 있습니다.');
 if(!['auto','utf-8','euc-kr','utf-16le','utf-16be'].includes(encoding))throw new Error('지원하지 않는 인코딩입니다.');
 if(assetSource&&(!Array.isArray(assetSource.sizes)||assetSource.sizes.length>2000||typeof assetSource.read!=='function'||assets.length||assetSource.sizes.some(n=>!Number.isSafeInteger(n)||n<1||n>24*1024**2)||assetSource.sizes.reduce((a,b)=>a+b,0)>128*1024**2))throw new TypeError('LOCAL_ILLUSTRATION_SOURCE_INVALID');
 // Best effort: recover abandoned staging transactions from earlier crashes.
 await cleanupOldStages().catch(()=>{});
 let staged;
 try{staged=await stageLocalFile(file,encoding,onProgress,signal,rawHashPrefix);}
 catch(error){if(error instanceof RangeError)throw new Error('TXT 처리에 필요한 기기 메모리가 부족합니다.');throw localSaveError(error,'text-stage');}
 const {prefix,count,hash,manifest}=staged,id='local-'+hash;
 const assetCount=assetSource?assetSource.sizes.length:assets.length;
 const imageBytes=assetSource?assetSource.sizes.reduce((a,b)=>a+b,0):assets.reduce((total,blob)=>total+blob.size,0);
 const folderPath=importFolderPath(relativePath);
 const book={id,metadataVersion:0,folderPath,title:file.name.replace(/\.te?xt$/i,''),fileName:file.name,size:file.size,storedBytes:staged.chars*2,encoding:staged.encoding,chars:staged.chars,mtime:Date.now(),addedAt:Date.now(),contentHash:hash,isMultiFile:false,isLocal:true,singlePath:id,path:id,storageMode:'segmented',segmentPrefix:prefix,segmentCount:count,...presentation,...(coverBlob?{hasLocalCover:true,localCoverKey:/^\/api\/metadata\/covers\/([a-f0-9]{64})(?:\?|$)/.exec(presentation.metadata?.coverUrl||'')?.[1]||id}:{})};
 if(sourceExtension)book.sourceExtension=sourceExtension;
 let result,imageStage=null,storagePhase='prepare-assets';
 try{
  if(coverBlob)coverBlob=await prepareStoredBlob(coverBlob,signal);
  if(!assetSource&&assetCount){
   const prepared=[];
   for(const blob of assets)prepared.push(await prepareStoredBlob(blob,signal));
   assets=prepared;
  }
  if(assetSource&&assetCount){
   storagePhase='image-stage';
   imageStage=createBackupStageLease('backup-stage');await imageStage.ready;
   for(let i=0;i<assetCount;i++){
    signal?.throwIfAborted();const blob=await assetSource.read(i);signal?.throwIfAborted();
    if(!(blob instanceof Blob)||blob.size!==assetSource.sizes[i])throw new TypeError('LOCAL_ILLUSTRATION_SOURCE_INVALID');
    await writeSegments(imageStage.prefix,[{key:segmentKey(imageStage.prefix,i),blob:await prepareStoredBlob(blob,signal)}],i+1);
   }
  }
  storagePhase='book-commit';
  const database=await db();result=await new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','texts','manifests','state','stages','segments'],'readwrite'),books=tx.objectStore('books');let result,requestError;
  let unwatchAbort=()=>{};
  tx.oncomplete=()=>{unwatchAbort();resolve(result);};
  tx.onerror=e=>{requestError=requestError||e?.target?.error;};
  tx.onabort=()=>{unwatchAbort();reject(localSaveError(requestError||tx.error||new Error('로컬 TXT 저장에 실패했습니다.'),'book-commit'));};
  unwatchAbort=watchLocalTransactionAbort(tx,signal,error=>{requestError=error;});
  if(signal?.aborted)return;
  const storedCount=tx.objectStore('segments').count(prefixRange(prefix));storedCount.onsuccess=()=>{if(storedCount.result!==count){requestError=new Error('임시 TXT 데이터가 변경되었습니다. 파일을 다시 추가해 주세요. 기존 작품은 유지됩니다.');tx.abort();}};
  const existing=books.get(id);
  const saveIllustrations=()=>{
   const texts=tx.objectStore('texts');
   if(!imageStage){assets.forEach((blob,index)=>texts.put({id:illustrationKey(id,index),blob}));return;}
   const seg=tx.objectStore('segments'),stages=tx.objectStore('stages');
   const stop=()=>{requestError=new Error('LOCAL_ILLUSTRATION_STAGE_INVALID');tx.abort();};
   const marker=stages.get(imageStage.prefix);
   marker.onsuccess=()=>{
    if(marker.result?.count!==assetCount)return stop();
    let index=0;const next=()=>{
     if(signal?.aborted)return;
     if(index===assetCount){seg.delete(prefixRange(imageStage.prefix));stages.delete(imageStage.prefix);return;}
     const i=index++,request=seg.get(segmentKey(imageStage.prefix,i));
     request.onsuccess=()=>{const blob=request.result?.blob;if(!(blob instanceof Blob)||blob.size!==assetSource.sizes[i])return stop();
      const write=texts.put({id:illustrationKey(id,i),blob});write.onsuccess=next;
     };
    };next();
   };
  };
  existing.onsuccess=()=>{
   if(signal?.aborted)return;
   if(existing.result){
    const protectedMetadata=existing.result.metadataEditedLocally===true;
    const updated={...existing.result,localDeletedAt:0,localHiddenAt:0,...(protectedMetadata?{}:presentation),...(!protectedMetadata&&coverBlob?{hasLocalCover:true,localCoverKey:book.localCoverKey}:{}),...(!protectedMetadata&&(presentation.metadata||coverBlob)?{metadataVersion:(Number(existing.result.metadataVersion)||0)+1}:{})};
    const addIllustrations=assetCount>0&&!existing.result.illustrationCount;
    if(addIllustrations){
     const manifests=tx.objectStore('manifests'),request=manifests.get(id);
     request.onsuccess=()=>{
      if(!request.result?.manifest)return;
      manifests.put({id,manifest:{...request.result.manifest,illustrations}});
      saveIllustrations();
      updated.illustrationCount=assetCount;
      updated.storedBytes=(Number(updated.storedBytes)||staged.chars*2)+imageBytes;
      books.put(!protectedMetadata&&presentation.metadata?compactLocalBook(updated):updated);
      recordCatalogChange(tx,[id]);
      result.illustrationsAdded=true;
     };
    }
    if(existing.result.localDeletedAt||existing.result.localHiddenAt){books.put({...existing.result,localDeletedAt:0,localHiddenAt:0});if(protectedMetadata||!(presentation.metadata||coverBlob))recordCatalogChange(tx,[id]);}
    if(!protectedMetadata&&(presentation.metadata||coverBlob)){books.put(presentation.metadata?compactLocalBook(updated):updated);if(presentation.metadata)writeBookMetadata(tx,updated);saveCoverReference(tx,updated,existing.result,coverBlob);recordCatalogChange(tx,[id]);}
    result={book:updated,duplicate:true,restored:!!(existing.result.localDeletedAt||existing.result.localHiddenAt)};return;
   }
   if(assetCount){book.illustrationCount=assetCount;book.storedBytes+=imageBytes;manifest.illustrations=illustrations;saveIllustrations();}
   books.put(compactLocalBook(book));writeBookMetadata(tx,book);saveCoverReference(tx,book,null,coverBlob);tx.objectStore('manifests').put({id,manifest});recordCatalogChange(tx,[id]);tx.objectStore('stages').delete(prefix);
   result={book,duplicate:false};
  };
 });}
 catch(error){await cleanupSegments(prefix).catch(()=>{});throw localSaveError(error,storagePhase);}
 finally{if(imageStage){try{await cleanupSegments(imageStage.prefix).catch(()=>{});}finally{await imageStage.close();}}}
 if(result.duplicate)await cleanupSegments(prefix).catch(()=>{});
 if(!result.duplicate||result.restored||result.illustrationsAdded||(!result.book.metadataEditedLocally&&(presentation.metadata||coverBlob)))publishLocalLibraryChange('catalog',id);
 return staged.sourceHash?{...result,sourceHash:staged.sourceHash}:result;
}

const COMIC_MIME='application/vnd.comicbook+zip';
async function stageLocalComic(file,prefix,signal){
 const digest=new SHA256Stream(),blockSize=1024*1024;
 digest.update(new TextEncoder().encode('local-cbz-v1\0'));
 let count=0,rows=[];
 // Copy actual bytes into IDB. A Blob slice of a selected File can still
 // refer to the original path, which may be moved after importing.
 for(let start=0;start<file.size;start+=blockSize){
  signal?.throwIfAborted();
  const bytes=new Uint8Array(await file.slice(start,start+blockSize).arrayBuffer());
  signal?.throwIfAborted();
  digest.update(bytes);
  rows.push({key:segmentKey(prefix,count++),blob:new Blob([bytes])});
  if(rows.length===4){await writeSegments(prefix,rows,count);rows=[];}
 }
 if(rows.length)await writeSegments(prefix,rows,count);
 signal?.throwIfAborted();
 return {hash:digest.digestHex(),segmentCount:count};
}
export async function saveLocalComic(file,{count,chars,coverBlob,signal,imageZip=isImageZipPath(file.name)}){
 signal?.throwIfAborted();
 await cleanupOldStages().catch(()=>{});
 const prefix='stage-'+Date.now()+'-'+Math.random().toString(36).slice(2);
 let result;
 try{
 const {hash,segmentCount}=await stageLocalComic(file,prefix,signal);
 const id='local-'+hash,now=Date.now();
 const comicExtension=imageZip?'zip':'cbz';
 const book={id,metadataVersion:0,folderPath:importFolderPath(file.webkitRelativePath),title:file.name.replace(/\.(?:cbz|zip)$/i,'')||comicExtension.toUpperCase(),fileName:file.name,
  size:file.size,storedBytes:file.size+(coverBlob?.size||0),chars,mtime:now,addedAt:now,contentHash:hash,
  isLocal:true,isMultiFile:false,isComic:true,...(comicExtension==='zip'?{comicExtension}:{}),pageCount:count,singlePath:id,path:id,storageMode:'comic',segmentPrefix:prefix,segmentCount,
  ...(coverBlob?{hasLocalCover:true,localCoverKey:id}:{})};
 const database=await db();
 result=await new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','texts','state','segments','stages'],'readwrite'),books=tx.objectStore('books');
  let saved,failure;
  const unwatch=watchLocalTransactionAbort(tx,signal,error=>{failure=error;});
  tx.oncomplete=()=>{unwatch();resolve(saved);};
  tx.onabort=()=>{unwatch();reject(localSaveError(failure||tx.error||new Error('로컬 CBZ 저장에 실패했습니다.')));};
  if(signal?.aborted)return;
  const stored=tx.objectStore('segments').count(prefixRange(prefix));
  stored.onsuccess=()=>{
   if(stored.result!==segmentCount){failure=new Error('임시 CBZ 데이터가 변경되었습니다. 파일을 다시 추가해 주세요.');tx.abort();}
  };
  const lookup=books.get(id);
  lookup.onsuccess=()=>{
   if(lookup.result){
    const existing=lookup.result,restored=!!(existing.localDeletedAt||existing.localHiddenAt);
    const updated=restored?{...existing,localDeletedAt:0,localHiddenAt:0}:existing;
    if(restored){books.put(updated);recordCatalogChange(tx,[id]);}
    saved={book:updated,duplicate:true,restored};
    return;
   }
   books.put(book);
   saveCoverReference(tx,book,null,coverBlob);
   recordCatalogChange(tx,[id]);
   tx.objectStore('stages').delete(prefix);
   saved={book,duplicate:false};
  };
 });
 }catch(error){await cleanupSegments(prefix).catch(()=>{});throw error;}
 if(result.duplicate)await cleanupSegments(prefix).catch(()=>{});
 if(!result.duplicate||result.restored)publishLocalLibraryChange('catalog',result.book.id);
 return result;
}
function localBookMetadata(metadata,episodeTitle){
 if(!metadata||typeof metadata!=='object'||Array.isArray(metadata))return {};
 const json=JSON.stringify(metadata);if(json.length>256*1024)throw new Error('메타데이터가 너무 큽니다.');
 const clean=JSON.parse(json),out={metadata:clean};
 for(const key of ['author','description','synopsis','genres','tags','publicationStatus','publicationYear','sourceLanguage'])if(clean[key]!==undefined)out[key]=clean[key];
 if(typeof clean.title==='string'&&clean.title.trim())out.title=clean.title+(episodeTitle?' - '+String(episodeTitle):'');
 return out;
}
export async function getLocalCover(id,{coverKey}={}){
 if(coverKey)return (await operation('texts','readonly',store=>store.get('cover:'+coverKey)))?.blob||null;
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','texts'],'readonly');let blob=null;
  tx.oncomplete=()=>resolve(blob);
  tx.onerror=tx.onabort=()=>reject(tx.error||new Error('로컬 표지를 읽지 못했습니다.'));
  tx.objectStore('books').get(String(id)).onsuccess=event=>{
   const book=event.target.result;if(!book?.hasLocalCover)return;
   tx.objectStore('texts').get('cover:'+(book.localCoverKey||String(id))).onsuccess=event=>{blob=event.target.result?.blob||null;};
  };
 });
}
export const listLocalBooks=async({includeTrashed=false}={})=>(await operation('books','readonly',s=>s.getAll())).filter(book=>includeTrashed||!book.localDeletedAt);

const LOCAL_BACKUP_STORES=['books','texts','manifests','segments'];
export async function readLocalBackupRows(selectedIds=null,signal,mapPayload=null,exportStage=null){
 signal?.throwIfAborted();
 const database=await db();let segmentRevision=null;const deferred=[],textOrder=[];
 const result=await new Promise((resolve,reject)=>{
  const started=storageNow(),tx=database.transaction([...LOCAL_BACKUP_STORES,'state',...(exportStage?['stages']:[])],exportStage?'readwrite':'readonly'),rows={};let failure;

  const unwatch=watchLocalTransactionAbort(tx,signal,error=>{failure=error;});
  tx.oncomplete=()=>{unwatch();finishStorageSample('backupSnapshot',started,!failure);failure?reject(failure):resolve(rows);};
  tx.onabort=()=>{unwatch();finishStorageSample('backupSnapshot',started,false);reject(failure||tx.error);};
  if(signal?.aborted)return;
  const bookStore=tx.objectStore('books');
  function onBooks(found){
   rows.books=found;
   if(selectedIds&&rows.books.length!==selectedIds.size){
    failure=new Error('선택한 작품이 변경되었습니다.');tx.abort();return;
   }
   rows.texts=[];rows.manifests=[];rows.segments=[];
   const texts=tx.objectStore('texts'),seen=new Set();
   function accept(name,row){
    try{
     if(name==='texts'&&row.metadata&&!losslessMetadataJson(row.metadata))throw new Error('파일을 읽지 못했습니다.');
     rows[name].push(mapPayload?mapPayload(name,row,tx):row);return true;
    }catch(error){failure=error;tx.abort();return false;}
   }
   // Keep at most one payload read outstanding. A cursor still belongs to
   // the same readonly snapshot; scheduling the next request in its callback
   // keeps the transaction active without queuing every book/illustration.
   function scan(name,range,done){
    const request=tx.objectStore(name).openCursor(range);
    request.onsuccess=()=>{const cursor=request.result;if(!cursor){done();return;}if(accept(name,cursor.value))cursor.continue();};
   }
   function readText(id,done){
    if(seen.has(id)){done();return;}
    seen.add(id);
    if(segmentRevision)textOrder.push(id);
    texts.get(id).onsuccess=event=>{
     const row=event.target.result;if(!row){done();return;}
     if(accept('texts',row)){if(row.sharedKey)readText(row.sharedKey,done);else done();}
    };
   }
   let bookIndex=0;
   function nextBook(){
    // Skip books which need no per-book reads without recursive stack growth.
    while(bookIndex<rows.books.length){
     const book=rows.books[bookIndex++];
     if(!selectedIds&&(!book.segmentPrefix||segmentRevision))continue;
     const afterSegments=()=>{
      if(!selectedIds){nextBook();return;}
      const readBookTexts=()=>{
       const ids=[];
       if(!book.segmentPrefix)ids.push(book.id);
       if(book.hasLocalCover)ids.push('cover:'+(book.localCoverKey||book.id));
       if(book.hasLocalMetadata)ids.push('metadata:'+book.id);
       let index=0,illustration=0;
       function deferText(id){if(!segmentRevision||id.startsWith('metadata:')||id.startsWith('metadata-shared:'))return false;seen.add(id);textOrder.push(id);deferred.push(['texts',id]);return true;}
       function nextText(){
        // Queue only keys for large immutable payloads; metadata references
        // remain in the initial snapshot (legacy metadata compaction can
        // change physical references without changing the catalog revision).
        while(index<ids.length){const id=ids[index++];if(!seen.has(id)&&!deferText(id)){readText(id,nextText);return;}}
        while(illustration<(book.illustrationCount||0)){const id=illustrationKey(book.id,illustration++);if(!seen.has(id)&&!deferText(id)){readText(id,nextText);return;}}
        nextBook();
       }
       nextText();
      };
      // Use an asynchronous request as a trampoline even when only keys are
      // deferred, keeping stack depth bounded for large selected catalogs.
      if(segmentRevision){deferred.push(['manifests',book.id]);const request=typeof bookStore.getKey==='function'?bookStore.getKey(book.id):bookStore.get(book.id);request.onsuccess=readBookTexts;}
      else {const request=tx.objectStore('manifests').get(book.id);request.onsuccess=()=>{if(request.result&&!accept('manifests',request.result))return;readBookTexts();};}
     };
     if(book.segmentPrefix&&!segmentRevision)scan('segments',prefixRange(book.segmentPrefix),afterSegments);
     else afterSegments();
     return;
    }
   }
   // Full backups include side records written by earlier reader versions.
   if(selectedIds)nextBook();
   else if(segmentRevision)scan('texts',IDBKeyRange.bound('metadata','metadata\uffff'),()=>{});
   else scan('texts',undefined,()=>scan('manifests',undefined,nextBook));
   const storage=tx.objectStore('state');
   const shared=storage.get('reader-state'),shelf=storage.get('local-shelf.v2');
   shared.onsuccess=()=>{rows.shared=shared.result?.value?.shared||{};};
   shelf.onsuccess=()=>{rows.shelf=shelf.result?.value||{};};
  }
  function begin(){
  if(!selectedIds){const request=bookStore.getAll();request.onsuccess=()=>onBooks(request.result);}
  else {
   const ids=[...selectedIds].sort(),found=[];
   let index=0;
   function next(){
    if(index===ids.length){onBooks(found);return;}
    const request=bookStore.get(ids[index++]);
    request.onsuccess=()=>{if(request.result)found.push(request.result);next();};
   }
   next();
  }
  }
  if(exportStage)guardBackupStage(tx,exportStage.prefix,()=>{
   tx.objectStore('stages').put({id:exportStage.prefix,createdAt:Date.now()});
   if(mapPayload){const marker=tx.objectStore('state').get('last-change');marker.onsuccess=()=>{if(typeof marker.result?.revision==='string'&&marker.result.revision)segmentRevision=marker.result.revision;begin();};}else begin();
  },error=>{failure=error;tx.abort();});else begin();
 });
 if(segmentRevision){
  // Group selected tasks by store, preserving their per-collection order.
  if(selectedIds)deferred.sort((a,b)=>a[0]===b[0]?0:a[0]<b[0]?-1:1);
  await appendExportSideBatches(database,result,segmentRevision,exportStage,mapPayload,signal,selectedIds?deferred:null);
  if(selectedIds){const order=new Map(textOrder.map((id,index)=>[id,index]));result.texts.sort((a,b)=>order.get(a.id)-order.get(b.id));}
  else result.texts.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  await appendExportSegmentBatches(database,result,segmentRevision,exportStage,mapPayload,signal);
 }
 return result;
}

// Side payloads (covers, illustrations, legacy text, manifests) are copied
// in bounded batches as well. Every batch checks the original catalog
// revision in the same transaction as reading live data and staging it.
async function appendExportSideBatches(database,rows,revision,stage,mapPayload,signal,selected){
 const ranges=[{name:'texts',upper:'metadata'},{name:'texts',lower:'metadata\uffff'},{name:'manifests'}];
 let index=0,after=null;
 while(index<(selected?selected.length:ranges.length)){
  signal?.throwIfAborted();
  const name=selected?selected[index][0]:ranges[index].name;
  await new Promise((resolve,reject)=>{
   const tx=database.transaction([...new Set([name,'segments','stages','state'])],'readwrite'),store=tx.objectStore(name);let failure,count=0,bytes=0;
   const unwatch=watchLocalTransactionAbort(tx,signal,error=>{failure=error;});
   tx.oncomplete=()=>{unwatch();resolve();};tx.onabort=()=>{unwatch();reject(failure||tx.error||Error('백업 부가 데이터 읽기 실패'));};
   const stop=error=>{failure=error;tx.abort();};
   if(signal?.aborted)return;
   const marker=tx.objectStore('state').get('last-change');marker.onsuccess=()=>guardBackupStage(tx,stage.prefix,()=>{
    if(marker.result?.revision!==revision)return stop(Object.assign(new Error('백업 중 서재가 변경되었습니다. 다시 백업해 주세요.'),{code:'LOCAL_BACKUP_CHANGED'}));
    tx.objectStore('stages').put({id:stage.prefix,createdAt:Date.now()});
    const accept=row=>{if(!row)return; if(name==='texts'&&row.metadata&&!losslessMetadataJson(row.metadata))throw Error('파일을 읽지 못했습니다.');rows[name].push(mapPayload(name,row,tx));count++;bytes+=(row.blob?.size||0)+(typeof row.text==='string'?row.text.length*2:JSON.stringify({...row,blob:undefined}).length*2);};
    const full=()=>count>=16||bytes>=8*1024*1024;
    if(selected){
     const next=()=>{if(index>=selected.length||selected[index][0]!==name||full())return;const request=store.get(selected[index++][1]);request.onsuccess=()=>{try{accept(request.result);next();}catch(error){stop(error);}};};next();return;
    }
    const range=ranges[index],lower=after??range.lower;
    // The metadata interval was captured atomically, including shared refs.
    const keyRange=range.upper!==undefined?IDBKeyRange.bound(lower??'',range.upper,lower!==undefined,true):lower!==undefined?IDBKeyRange.lowerBound(lower,true):undefined;
    const request=store.openCursor(keyRange);request.onsuccess=()=>{try{
     const cursor=request.result;if(!cursor||(range.upper!==undefined&&cursor.key>=range.upper)){index++;after=null;return;}
     after=cursor.key;accept(cursor.value);if(!full())cursor.continue();
    }catch(error){stop(error);}};
   },stop);
  });
  if(index<(selected?selected.length:ranges.length))await new Promise(resolve=>setTimeout(resolve,0));
 }
}

async function appendExportSegmentBatches(database,rows,revision,stage,mapPayload,signal){
 const books=rows.books.filter(book=>book.segmentPrefix);
 if(!books.length)return;
 if(books.some(book=>!Number.isSafeInteger(book.segmentCount)||book.segmentCount<1))throw Error('로컬 작품 분할 정보가 올바르지 않습니다.');
 let bookIndex=0,segmentIndex=0;
 while(bookIndex<books.length){
  signal?.throwIfAborted();
  await new Promise((resolve,reject)=>{
   const tx=database.transaction(['segments','stages','state'],'readwrite'),store=tx.objectStore('segments');let failure,count=0,bytes=0;
   const unwatch=watchLocalTransactionAbort(tx,signal,error=>{failure=error;});
   tx.oncomplete=()=>{unwatch();resolve();};tx.onabort=()=>{unwatch();reject(failure||tx.error||Error('백업 분할 읽기 실패'));};
   const stop=error=>{failure=error;tx.abort();};
   if(signal?.aborted)return;
   const marker=tx.objectStore('state').get('last-change');
   marker.onsuccess=()=>guardBackupStage(tx,stage.prefix,()=>{
    if(marker.result?.revision!==revision)return stop(Object.assign(new Error('백업 중 서재가 변경되었습니다. 다시 백업해 주세요.'),{code:'LOCAL_BACKUP_CHANGED'}));
    tx.objectStore('stages').put({id:stage.prefix,createdAt:Date.now()});
    function next(){
     if(bookIndex>=books.length||count>=16||bytes>=8*1024*1024)return;
     const book=books[bookIndex],key=segmentKey(book.segmentPrefix,segmentIndex);
     store.get(key).onsuccess=event=>{try{
      const row=event.target.result;if(row?.key!==key||!(book.isComic?row.blob instanceof Blob:typeof row.text==='string'))return stop(Error('백업 본문 레코드가 누락되었습니다.'));
      rows.segments.push(mapPayload('segments',row,tx));count++;bytes+=row.blob?.size||((row.text?.length||0)*2);
      if(++segmentIndex===book.segmentCount){bookIndex++;segmentIndex=0;}next();
     }catch(error){stop(error);}};
    }next();
   },stop);
  });
  // Give waiting reader/writer transactions a chance to run at batch boundaries.
  if(bookIndex<books.length)await new Promise(resolve=>setTimeout(resolve,0));
 }
}

// The temporary prefix is invisible to books. Segment batches are guarded
// by the initial snapshot's catalog revision, or staged atomically for legacy data.
const isLockedBackupStage=id=>typeof id==='string'&&/^(?:backup-export|backup-stage)-locked-/.test(id);
const isFencedBackupStage=id=>typeof id==='string'&&/^(?:backup-export|backup-stage)-fenced-/.test(id);
const activeFallbackStages=new Set();
const MAINTENANCE_ID='backup-maintenance-v1',MAINTENANCE_TTL=24*3600*1000;
const maintenanceByStage=new Map();
let activeMaintenance=null;
const maintenanceBusy=()=>Object.assign(Error('다른 탭에서 로컬 백업 또는 복원을 처리 중입니다. 완료 후 다시 시도하세요.'),{code:'LOCAL_BACKUP_BUSY'});
const maintenanceExpired=()=>Object.assign(Error('백업 작업 소유권이 만료되었습니다. 다시 시작해 주세요.'),{code:'LOCAL_BACKUP_STAGE_EXPIRED'});
// The existing stages store serializes lease acquisition across tabs. A token
// is checked in the SAME transaction as every protected snapshot/publish write.
async function acquireMaintenance(token){
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction('stages','readwrite'),stages=tx.objectStore('stages');let failure;
  tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error);
  const request=stages.get(MAINTENANCE_ID);request.onsuccess=()=>{
   if(request.result&&Number(request.result.createdAt)>Date.now()-MAINTENANCE_TTL){failure=maintenanceBusy();tx.abort();return;}
   stages.put({id:MAINTENANCE_ID,token,createdAt:Date.now()});
  };
 });
}
async function releaseMaintenance(token){
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction('stages','readwrite'),stages=tx.objectStore('stages');
  tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
  const request=stages.get(MAINTENANCE_ID);request.onsuccess=()=>{if(request.result?.token===token)stages.delete(MAINTENANCE_ID);};
 });
}
function guardMaintenance(tx,prefix,next,fail){
 const token=maintenanceByStage.get(prefix);if(!token){next();return;}
 const stages=tx.objectStore('stages'),request=stages.get(MAINTENANCE_ID);
 request.onsuccess=()=>{if(request.result?.token!==token){fail(maintenanceExpired());return;}
  stages.put({...request.result,createdAt:Date.now()});next();
 };
}
// Without Web Locks an expired idle stage can be reclaimed. All subsequent
// reads/writes are fenced by the marker in the same IDB transaction, so an
// old/suspended tab cannot resurrect a collected stage or publish its data.
function guardBackupStage(tx,prefix,next,fail){
 guardMaintenance(tx,prefix,()=>{
  if(!isFencedBackupStage(prefix)){next();return;}
  const stages=tx.objectStore('stages'),request=stages.get(prefix);
  request.onsuccess=()=>{if(!request.result){fail(Object.assign(new Error('임시 백업 작업이 만료되었습니다. 다시 시작해 주세요.'),{code:'LOCAL_BACKUP_STAGE_EXPIRED'}));return;}next();};
 },fail);
}

export async function withLocalBackupMaintenance(task,signal,stage){
 signal?.throwIfAborted();const locks=globalThis.navigator?.locks;
 async function run(){
  signal?.throwIfAborted();if(activeMaintenance)throw maintenanceBusy();
  const token=globalThis.crypto.randomUUID();activeMaintenance=token;let acquired=false;
  try{
   await acquireMaintenance(token);acquired=true;signal?.throwIfAborted();
   if(stage?.prefix)maintenanceByStage.set(stage.prefix,token);
   return await task();
  }finally{
   if(stage?.prefix&&maintenanceByStage.get(stage.prefix)===token)maintenanceByStage.delete(stage.prefix);
   try{if(acquired)await releaseMaintenance(token).catch(error=>console.warn('로컬 백업 작업 소유권 해제 실패',error));}finally{if(activeMaintenance===token)activeMaintenance=null;}
  }
 }
 if(!locks?.request)return run();
 return locks.request('txt-reader-local-backup-maintenance',{ifAvailable:true},async lock=>{
  signal?.throwIfAborted();if(!lock)throw maintenanceBusy();return task();
 });
}
export async function collectAbandonedLocalBackupStages(){
 const locks=globalThis.navigator?.locks;
 const cutoff=Date.now()-24*3600*1000;let removed=0;
 const rows=await operation('stages','readonly',s=>s.getAll());
 for(const row of rows||[]){
  if(removed>=8)break;
  if(Number(row.createdAt)>=cutoff)continue;
  if(isFencedBackupStage(row.id)){if(activeFallbackStages.has(row.id))continue;if(await cleanupSegments(row.id,{olderThan:cutoff}))removed++;continue;}
  if(isLockedBackupStage(row.id)&&locks?.request)await locks.request(row.id,{ifAvailable:true},async lock=>{if(!lock)return;if(await cleanupSegments(row.id,{olderThan:cutoff}))removed++;});
 }
 return removed;
}
function createBackupStageLease(kind){
 const locks=globalThis.navigator?.locks,prefix=kind+(locks?.request?'-locked-':'-fenced-')+Date.now()+'-'+globalThis.crypto.randomUUID();
 let release=()=>{},lease=Promise.resolve(),ready=Promise.resolve();
 if(locks?.request){let acquired,failed;ready=new Promise((resolve,reject)=>{acquired=resolve;failed=reject;});
  lease=locks.request(prefix,()=>{acquired();return new Promise(resolve=>{release=resolve;});}).catch(error=>{failed(error);});ready.catch(()=>{});
 }else{activeFallbackStages.add(prefix);ready=operation('stages','readwrite',store=>store.put({id:prefix,createdAt:Date.now()}));ready.catch(()=>{});}
 return {prefix,ready,async close(){activeFallbackStages.delete(prefix);release();await lease;}};
}
async function readFencedBackupPayload(prefix,key,renew){
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction(['segments','stages'],renew?'readwrite':'readonly');let result,failure;
  tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(failure||tx.error);
  guardBackupStage(tx,prefix,()=>{if(renew)tx.objectStore('stages').put({id:prefix,createdAt:Date.now()});const request=tx.objectStore('segments').get(key);request.onsuccess=()=>{result=request.result;};},error=>{failure=error;tx.abort();});
 });
}
export function createLocalBackupExportStage(){
 const lease=createBackupStageLease('backup-export'),{prefix,ready}=lease;
 const keys=new WeakMap(),placeholder=new Blob();let count=0,lastRenewal=0;
 return {prefix,ready,stage(collection,row,tx){
  const key=segmentKey(prefix,count++),descriptor=collection==='segments'?{key:row.key}:{id:row.id};
  if(typeof row.text==='string')descriptor.text='';
  if(row.blob instanceof Blob)descriptor.blob=placeholder;
  if(row.metadata&&typeof row.metadata==='object'&&!Array.isArray(row.metadata))descriptor.metadata={};
  if(row.sharedKey!==undefined)descriptor.sharedKey=row.sharedKey;
  keys.set(descriptor,key);tx.objectStore('segments').put({key,payload:row,collection});return descriptor;
 },async read(collection,descriptor){
  const now=Date.now(),renew=now-lastRenewal>=5*60*1000;
  const row=isFencedBackupStage(prefix)?await readFencedBackupPayload(prefix,keys.get(descriptor),renew):await operation('segments','readonly',s=>s.get(keys.get(descriptor)));
  if(renew)lastRenewal=now;
  const field=collection==='segments'?'key':'id';
  if(row?.collection!==collection||row.payload?.[field]!==descriptor[field])throw new Error('백업 임시 데이터가 변경되었습니다.');
  return descriptor.refs===undefined?row.payload:{...row.payload,refs:descriptor.refs};
 },async cleanup(){try{await ready;await cleanupSegments(prefix);}finally{await lease.close();}}};
}

function mergeAddedBackupState(current, backup, ids) {
 const belongs=item=>ids.has(item?.novelId);
 const mergeRecords=(existing,incoming,keep)=>({
  ...Object.fromEntries(Object.entries(incoming||{}).filter(([key,value])=>keep(value,key))),
  ...existing
 });
 const mergeList=(existing,incoming,key,keep)=>{
  const result=Array.isArray(existing)?existing.slice():[], seen=new Set(result.map(key));
  for(const item of Array.isArray(incoming)?incoming:[]){
   const id=key(item);
   if(keep(item)&&!seen.has(id)){seen.add(id);result.push(item);}
  }
  return result;
 };
 const oldProgress=current.progress||{}, newProgress=backup.progress||{};
 const progress={...oldProgress};
 for(const key of ['byNovel','readMeta','workAnchors'])progress[key]=mergeRecords(oldProgress[key],newProgress[key],belongs);
 progress.positions=mergeRecords(oldProgress.positions,newProgress.positions,(_,key)=>ids.has(/^pos-(local-[a-f0-9]{64})(?:-|$)/.exec(key)?.[1]));
 if(!progress.lastRead&&belongs(newProgress.lastRead))progress.lastRead=newProgress.lastRead;
 return {...current,progress,
  favorites:mergeList(current.favorites,backup.favorites,id=>id,id=>ids.has(id)),
  recents:mergeList(current.recents,backup.recents,item=>item?.novelId,belongs),
  bookmarks:mergeList(current.bookmarks,backup.bookmarks,item=>item?.id||JSON.stringify(item),belongs),
  userTags:mergeList(current.userTags,backup.userTags,item=>item?.id||item?.name||JSON.stringify(item),()=>true),
  novelUserTags:mergeRecords(current.novelUserTags,backup.novelUserTags,(_,key)=>ids.has(key))
 };
}

function mergeMissingReadingData(shared, backup, bookIds, currentProgress) {
 const bookmarks=Array.isArray(shared.bookmarks)?shared.bookmarks.slice():[], key=item=>JSON.stringify([item?.novelId,item?.id||item]);
 const existing=new Set(bookmarks.map(key));
 let records=0;
 for(const bookmark of Array.isArray(backup.bookmarks)?backup.bookmarks:[]){
  const id=key(bookmark);
  if(!bookIds.has(bookmark?.novelId)||existing.has(id))continue;
  existing.add(id);bookmarks.push(bookmark);records++;
 }
 const progress={...shared.progress};
 const lastRead=backup.progress?.lastRead;
 if(!progress.lastRead&&!currentProgress?.lastRead&&bookIds.has(lastRead?.novelId)){
  progress.lastRead=lastRead;
  records++;
 }
 for(const field of ['byNovel','readMeta','workAnchors','positions']){
  const entries={...progress[field]};
  for(const [id,value] of Object.entries(backup.progress?.[field]||{})){
   const bookId=field==='positions'?/^pos-(local-[a-f0-9]{64})(?:-|$)/.exec(id)?.[1]:value?.novelId;
   if(!bookIds.has(bookId)||Object.hasOwn(entries,id)||Object.hasOwn(currentProgress?.[field]||{},id))continue;
   entries[id]=value;records++;
  }
  if(Object.keys(entries).length)progress[field]=entries;
 }
 return {shared:{...shared,bookmarks,progress},records};
}

// Staged payloads are invisible to the catalog and use the existing stale
// import cleanup. Only compact validation descriptors survive in JS. The
// final publish still uses one atomic transaction across all live stores.
export function createLocalBackupRestoreStage(signal){
 const lease=createBackupStageLease('backup-stage'),{prefix,ready}=lease;
 const keys=new WeakMap(),placeholder=new Blob();let batch=[],bytes=0,count=0;
 async function flush(){
  await ready;signal?.throwIfAborted();if(!batch.length)return;
  const pending=batch;batch=[];bytes=0;await writeSegments(prefix,pending,count);signal?.throwIfAborted();
 }
 return {prefix,keys,flush,async append(collection,row,estimatedBytes){
  signal?.throwIfAborted();
  const key=segmentKey(prefix,count++),descriptor=collection==='segments'?{key:row.key}:{id:row.id};
  if(typeof row.text==='string')descriptor.text='';
  if(row.blob instanceof Blob)descriptor.blob=placeholder;
  if(row.metadata&&typeof row.metadata==='object'&&!Array.isArray(row.metadata))descriptor.metadata={};
  if(row.sharedKey!==undefined)descriptor.sharedKey=row.sharedKey;
  keys.set(descriptor,key);batch.push({key,payload:row,collection});bytes+=estimatedBytes;
  if(batch.length>=32||bytes>=8*1024*1024)await flush();
  return descriptor;
 },async cleanup(){batch=[];bytes=0;try{await ready;if(count||isFencedBackupStage(prefix))await cleanupSegments(prefix);}finally{await lease.close();}}};
}

// Pre-copy new segmented books under invisible, fresh import prefixes. Only
// the final transaction publishes headers and removes their stage markers.
// Old backup formats with extra/shared segment prefixes retain the original
// atomic path. On abort the parent cleanup owns every prepared prefix.
async function prepareRestoreSegments(database,rows,stage,signal){
 if(!stage||!rows.segments.length)return null;
 const prefixOwners=new Map();
 for(const book of rows.books){if(!book.segmentPrefix)continue;if(prefixOwners.has(book.segmentPrefix))return null;prefixOwners.set(book.segmentPrefix,book);}
 if(rows.segments.some(row=>!prefixOwners.has(row.key.slice(0,row.key.lastIndexOf(':')))))return null;
 const existing=new Set(await operation('books','readonly',store=>store.getAllKeys()));
 const prefixes=new Map();
 for(const [old,book] of prefixOwners)if(!existing.has(book.id))prefixes.set(old,{id:book.id,prefix:'stage-'+Date.now()+'-'+globalThis.crypto.randomUUID().replaceAll('-',''),count:0,total:book.segmentCount});
 if(!prefixes.size)return null;
 const items=rows.segments.filter(row=>prefixes.has(row.key.slice(0,row.key.lastIndexOf(':'))));
 // Only exact segment sets can use the fast path; preserve behavior for
 // archives with additional or malformed segment records.
 if(items.length!==[...prefixes.values()].reduce((n,item)=>n+item.total,0))return null;
 let index=0;
 while(index<items.length){
  signal?.throwIfAborted();
  await new Promise((resolve,reject)=>{
   const tx=database.transaction(['segments','stages'],'readwrite'),segments=tx.objectStore('segments'),stages=tx.objectStore('stages');let failure,count=0,bytes=0;
   const unwatch=watchLocalTransactionAbort(tx,signal,error=>{failure=error;});
   tx.oncomplete=()=>{unwatch();resolve();};tx.onabort=()=>{unwatch();reject(failure||tx.error||Error('복원 본문 준비 실패'));};
   const stop=error=>{failure=error;tx.abort();};if(signal?.aborted)return;
   guardMaintenance(tx,stage.prefix,()=>{const parent=stages.get(stage.prefix);parent.onsuccess=()=>{try{
    if(!parent.result)return stop(Object.assign(Error('임시 복원 작업이 만료되었습니다.'),{code:'LOCAL_BACKUP_STAGE_EXPIRED'}));
    const preparedPrefixes=[...prefixes.values()].map(item=>item.prefix);
    stages.put({...parent.result,createdAt:Date.now(),preparedPrefixes});
    function next(){
     if(index>=items.length||count>=16||bytes>=8*1024*1024)return;
     const row=items[index],split=row.key.lastIndexOf(':'),item=prefixes.get(row.key.slice(0,split)),key=stage.keys.get(row);
     const payload=segments.get(key);payload.onsuccess=()=>{try{
      const value=payload.result?.payload;
      if(payload.result?.collection!=='segments'||value?.key!==row.key)return stop(Error('백업 임시 본문이 변경되었습니다.'));
      const child=stages.get(item.prefix);child.onsuccess=()=>{try{
       if(item.count&&(!child.result||child.result.parent!==stage.prefix||child.result.count!==item.count))return stop(Error('복원 임시 본문이 만료되었습니다.'));
       if(!item.count&&child.result)return stop(Error('복원 임시 경로가 이미 존재합니다.'));
       const newKey=item.prefix+row.key.slice(split);
       const write=segments.add({...value,key:newKey});write.onsuccess=()=>{
        // Move, not duplicate: after verification the staged wrapper is no
        // longer needed for this segment. Both changes commit together.
        segments.delete(key);item.count++;index++;count++;bytes+=value.blob?.size||((value.text?.length||0)*2);
        stages.put({id:item.prefix,parent:stage.prefix,createdAt:Date.now(),count:item.count});next();
       };
      }catch(error){stop(error);}};
     }catch(error){stop(error);}};
    }next();
   }catch(error){stop(error);}};},stop);
  });
  if(index<items.length)await new Promise(resolve=>setTimeout(resolve,0));
 }
 return {prefixes,existing};
}

export async function restoreLocalBackupRows(rows,{signal,mergeReadingData=false,currentProgress=null,stage=null}={}){
 signal?.throwIfAborted();
 const database=await db();
 const prepared=await prepareRestoreSegments(database,rows,stage,signal);
 signal?.throwIfAborted();
 const result=await new Promise((resolve,reject)=>{
  const started=storageNow(),tx=database.transaction([...LOCAL_BACKUP_STORES,'state',...(stage?['stages']:[])],'readwrite');let failure,count=0,records=0;
  const unwatch=watchLocalTransactionAbort(tx,signal,error=>{failure=error;});
  const stop=error=>{failure=error;tx.abort();};
  tx.oncomplete=()=>{unwatch();finishStorageSample('restoreCommit',started,true);resolve({count,skipped:rows.books.length-count,...(mergeReadingData?{records}:{})});};
  tx.onabort=()=>{unwatch();finishStorageSample('restoreCommit',started,false);reject(localSaveError(failure||tx.error||new Error('작업 실패')));};
  if(signal?.aborted)return;
  const books=tx.objectStore('books'),existing=books.getAllKeys(),state=tx.objectStore('state');
  existing.onsuccess=()=>guardBackupStage(tx,stage?.prefix,()=>{
   const known=new Set(existing.result);
   if(prepared&&rows.books.some(book=>known.has(book.id)!==prepared.existing.has(book.id)))return stop(Object.assign(Error('복원 중 서재가 변경되었습니다. 다시 복원해 주세요.'),{code:'LOCAL_BACKUP_CHANGED'}));
   if(!prepared){begin();return;}
   const items=[...prepared.prefixes.values()];let index=0;
   function verify(){if(index===items.length){begin();return;}
    const item=items[index++],request=tx.objectStore('stages').get(item.prefix);request.onsuccess=()=>{
     if(request.result?.parent!==stage.prefix||request.result.count!==item.total||item.count!==item.total)return stop(Error('복원 임시 본문이 누락되었습니다.'));
     verify();
    };
   }verify();
   function begin(){try{
    const added=rows.books.filter(book=>!known.has(book.id));
    count=added.length;
    if(!count&&known.size&&!mergeReadingData)return;
    const covers=new Map(),references=new Map(),textIds=new Set(),prefixes=new Set(),ids=new Set(added.map(book=>book.id));
    const texts=tx.objectStore('texts'),backupTexts=new Map(rows.texts.map(row=>[row.id,row]));
    for(const book of added){
     const stagedPrefix=prepared?.prefixes.get(book.segmentPrefix);
     books.add(stagedPrefix?{...book,segmentPrefix:stagedPrefix.prefix}:book);
     if(book.segmentPrefix)prefixes.add(book.segmentPrefix);else textIds.add(book.id);
     if(book.hasLocalCover){
      const key=book.localCoverKey||book.id;
      covers.set(key,(covers.get(key)||0)+(book.localCoverKey?1:0));
     }
     if(book.hasLocalMetadata){
      const key=metadataRowId(book.id);
      textIds.add(key);
      const shared=backupTexts.get(key)?.sharedKey;
      if(shared)references.set(shared,(references.get(shared)||0)+1);
     }
     for(let i=0;i<(book.illustrationCount||0);i++)textIds.add(illustrationKey(book.id,i));
    }
    // Queue descriptors, not payloads. A staged row is fetched and written
    // before the next row is requested; aborting rolls back every live store.
    const writes=[];
    const enqueue=(collection,row,apply,skipIfPresent=false)=>writes.push({collection,row,apply,skipIfPresent});
    const addRow=(collection,row)=>enqueue(collection,row,(payload,next)=>{tx.objectStore(collection).add(payload).onsuccess=next;});
    for(const row of rows.manifests)if(!known.size||ids.has(row.id))addRow('manifests',row);
    for(const row of rows.segments){const prefix=row.key.slice(0,row.key.lastIndexOf(':'));if(prepared?.prefixes.has(prefix))continue;if(!known.size||prefixes.has(prefix))addRow('segments',row);}
    if(!known.size){
     for(const row of rows.texts)addRow('texts',row);
    }else{
     for(const key of textIds)if(backupTexts.has(key))addRow('texts',backupTexts.get(key));
     for(const [key,increment] of references){
      const incoming=backupTexts.get(key);
      if(!incoming)return stop(new Error('백업의 공유 메타데이터가 일치하지 않습니다.'));
      enqueue('texts',incoming,(payload,next)=>{
       texts.get(key).onsuccess=event=>{
        const current=event.target.result;
        if(payload.id!==sharedMetadataId(payload.metadata)||
           (current&&(!validSharedMetadata(current,key)||JSON.stringify(current.metadata)!==JSON.stringify(payload.metadata))))return stop(new Error('백업의 공유 메타데이터가 일치하지 않습니다.'));
        texts.put({...payload,refs:(current?.refs||0)+increment}).onsuccess=next;
       };
      });
     }
    }
    for(const [key,increment] of covers){
     if(known.size)enqueue('texts',backupTexts.get('cover:'+key),(payload,next)=>{texts.add(payload).onsuccess=next;},true);
     if(increment){
      const ref='cover-ref:'+key;
      state.get(ref).onsuccess=event=>state.put({id:ref,count:(known.size?Number(event.target.result?.count)||0:0)+increment});
     }
    }
    let writeIndex=0;
    function advance(){
     try{
      if(writeIndex===writes.length){if(stage){tx.objectStore('segments').delete(prefixRange(stage.prefix));const markers=tx.objectStore('stages');for(const item of prepared?.prefixes.values()||[])markers.delete(item.prefix);markers.delete(stage.prefix);}return;}
      const {collection,row,apply,skipIfPresent}=writes[writeIndex++];
      if(!row)return stop(new Error('백업 레코드가 누락되었습니다.'));
      if(skipIfPresent){
       // Reusing an existing shared cover never needs to materialize either Blob.
       const keyOnly=typeof texts.getKey==='function'?texts.getKey(row.id):texts.get(row.id);
       keyOnly.onsuccess=()=>{try{if(keyOnly.result!==undefined&&keyOnly.result!==null)advance();else loadPayload();}catch(error){stop(error);}};
      }else loadPayload();
      function loadPayload(){
      if(!stage){apply(row,advance);return;}
      const key=stage.keys.get(row);
      if(!key)return stop(new Error('백업 임시 레코드가 누락되었습니다.'));
      tx.objectStore('segments').get(key).onsuccess=event=>{
       try{
        const staged=event.target.result,payload=staged?.payload,field=collection==='segments'?'key':'id';
        if(staged?.collection!==collection||!payload||payload[field]!==row[field])return stop(new Error('백업 임시 레코드가 변경되었습니다.'));
        apply(payload,advance);
       }catch(error){stop(error);}
      };
      }
     }catch(error){stop(error);}
    }
    advance();
    const reader=state.get('reader-state');
    reader.onsuccess=()=>{
     const value=reader.result?.value||{};
     let shared=known.size?mergeAddedBackupState(value.shared||{},rows.shared,ids):{...value.shared,...rows.shared};
     if(mergeReadingData&&known.size){
      const existingIds=new Set(rows.books.filter(book=>known.has(book.id)).map(book=>book.id));
      ({shared,records}=mergeMissingReadingData(shared,rows.shared,existingIds,currentProgress));
     }
     if(count||!known.size||records)state.put({id:'reader-state',value:{...value,shared}});

    };
    if(!count&&known.size)return;
    const shelf=state.get('local-shelf.v2');
    shelf.onsuccess=()=>{
     if(!known.size){state.put({id:'local-shelf.v2',value:rows.shelf});return;}
     const value=shelf.result?.value||{};
     const recent=Object.fromEntries(Object.entries(rows.shelf.recent||{}).filter(([id])=>ids.has(id)));
     const favorites=[...new Set([...(value.favorites||[]),...(rows.shelf.favorites||[]).filter(id=>ids.has(id))])];
     state.put({id:'local-shelf.v2',value:{...value,recent:{...recent,...value.recent},favorites}});
    };
    recordCatalogChange(tx,known.size?[...ids]:null);
   }catch(error){stop(error);}}
  },stop);
 });
 if(result.count)publishLocalLibraryChange('catalog','');
 else if(result.records)publishLocalLibraryChange('shelf','');
 return result;
}

// The journal is committed in the same transaction as the book headers.
// A legacy writer overwrites last-change without a revision: never trust a
// missing chain. Notifications are hints, not the source of the changed IDs.
const CATALOG_HISTORY_LIMIT=32,CATALOG_HISTORY_IDS=512;
function recordCatalogChange(tx,ids){
 const state=tx.objectStore('state'),request=state.get('last-change');
 request.onsuccess=()=>{
  const previous=request.result,revision=Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
  const keys=ids===null?null:[...new Set(ids.map(String))];
  let changes=!keys||keys.length>CATALOG_HISTORY_IDS?[]:[...(typeof previous?.revision==='string'&&Array.isArray(previous.changes)?previous.changes.filter(item=>Array.isArray(item?.ids)&&typeof item.to==='string'):[]),{from:previous?.revision||null,to:revision,ids:keys}].slice(-CATALOG_HISTORY_LIMIT);
  while(changes.reduce((n,item)=>n+item.ids.length,0)>CATALOG_HISTORY_IDS)changes.shift();
  state.put({id:'last-change',at:Date.now(),revision,changes});
 };
}
// Read the marker and headers in one consistent snapshot. Missing/oversized
// history falls back to a complete read; tombstones are represented by null.
export async function readLocalCatalogSnapshot(previous=null){
 const database=await db();
 return new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','state'],'readonly'),books=tx.objectStore('books');let result;
  tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(tx.error);
  const marker=tx.objectStore('state').get('last-change');
  marker.onsuccess=()=>{
   const row=marker.result,revision=typeof row?.revision==='string'?row.revision:null;
   const full=()=>{const req=books.getAll();req.onsuccess=()=>{result={revision,rows:req.result};};};
   if(!previous?.revision||!revision)return full();
   if(previous.revision===revision){result=previous;return;}
   let current=previous.revision;const ids=new Set();
   for(const entry of Array.isArray(row.changes)?row.changes:[]){
    if(entry?.from!==current||!Array.isArray(entry.ids)||typeof entry.to!=='string')continue;
    for(const id of entry.ids)ids.add(id);current=entry.to;
    if(current===revision)break;
   }
   if(current!==revision||ids.size>CATALOG_HISTORY_IDS)return full();
   const changed=new Map();let pending=ids.size;
   const finish=()=>{
    // Preserve IndexedDB primary-key order and untouched object identities.
    const updates=[...changed.values()].filter(Boolean).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    const rows=[];let index=0;
    for(const book of previous.rows){
     if(changed.has(book.id))continue;
     while(index<updates.length&&updates[index].id<book.id)rows.push(updates[index++]);
     rows.push(book);
    }
    while(index<updates.length)rows.push(updates[index++]);
    result={revision,rows,...(typeof WeakRef==='function'?{deltaFrom:new WeakRef(previous.rows),changedIds:[...ids]}:{})};
   };
   if(!pending)return finish();
   for(const id of ids){const req=books.get(id);req.onsuccess=()=>{changed.set(id,req.result||null);if(!--pending)finish();};}
  };
 });
}
// One transaction for a folder/batch edit; never rewrite text, segments or covers.
export async function mutateLocalBookRecords(ids,change,{journal,jobRequest,selectFolder}={}){
 const wanted=[...new Set(ids.map(String))],database=await db();let result=[],resultJob=null,changed=false;
 await new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','state'],'readwrite'),books=tx.objectStore('books'),state=tx.objectStore('state');let failure,stopped=false;
  const stop=error=>{if(stopped)return;stopped=true;failure=error;tx.abort();};
  tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(failure||localSaveError(tx.error));
  function mutate(jobs=[]){
   let pending=wanted.length;
   const finish=()=>{if(stopped)return;try{
    if(journal){resultJob=journal(result);state.put({id:'local-file-jobs.v1',value:{jobs:[...jobs.filter(item=>item.id!==resultJob.id),resultJob].slice(-4)}});}
    if(result.length){changed=true;recordCatalogChange(tx,result.length>CATALOG_HISTORY_IDS?null:result.map(book=>book.id));}
   }catch(error){stop(error);}};
   const apply=book=>{if(!book)return;const next=change({...book});if(next){if(next.id!==book.id)throw new TypeError('Local book ID must not change');result.push(next);books.put(next);}};
   // Keep a single atomic transaction and the original key order for large
   // selections, but never clone every header at once. Folder edits and dense
   // selections scan bounded pages; sparse selections read only selected keys.
   const batchSize=128;
   function scan(matches,lower){
    const request=books.getAll(lower===undefined?null:IDBKeyRange.lowerBound(lower,true),batchSize);
    request.onsuccess=()=>{if(stopped)return;try{
     const rows=request.result;for(const book of rows)if(matches(book))apply(book);
     if(rows.length===batchSize)scan(matches,rows[rows.length-1].id);else finish();
    }catch(error){stop(error);}};
   }
   function readKeys(keys,start=0){
    const end=Math.min(keys.length,start+batchSize);let remaining=end-start;
    if(!remaining)return finish();
    for(let i=start;i<end;i++){
     const request=books.get(keys[i]);request.onsuccess=()=>{if(stopped)return;try{
      apply(request.result);if(!--remaining)readKeys(keys,end);
     }catch(error){stop(error);}};
    }
   }
   if(selectFolder!==undefined){scan(book=>{const folder=String(book.folderPath||'');return !book.localDeletedAt&&(folder===selectFolder||folder.startsWith(selectFolder+'/'));});return;}
   if(!pending)return finish();
   if(wanted.length>batchSize){
    const count=books.count();count.onsuccess=()=>{if(stopped)return;try{
     if(wanted.length*4<count.result)readKeys(wanted.slice().sort());
     else{const wantedSet=new Set(wanted);scan(book=>wantedSet.has(book.id));}
    }catch(error){stop(error);}};return;
   }
   readKeys(wanted);
  }
  if(journal){const request=state.get('local-file-jobs.v1');request.onsuccess=()=>{
   const jobs=request.result?.value?.jobs||[],previous=jobRequest?.id&&jobs.find(job=>job.requestId===jobRequest.id);
   if(previous){if(previous.requestFingerprint&&previous.requestFingerprint!==jobRequest.fingerprint)return stop(Object.assign(new Error('같은 작업 ID의 내용이 변경되었습니다.'),{status:409,code:'LOCAL_JOB_CONFLICT'}));resultJob=previous;return;}
   mutate(jobs);
  };}else mutate();
 });
 if(changed)publishLocalLibraryChange('catalog',ids[0]||'');
 return journal?{records:result,job:resultJob}:result;
}
// A lightweight header is enough to check reader cache freshness. Detailed
// metadata stays separate and is fetched only when the record changes.
export const getLocalBookRecord=id=>operation('books','readonly',store=>store.get(String(id)));
export async function readLocalShelfDescriptions(books,{signal}={}){
 const description=metadata=>String(metadata?.description||metadata?.synopsis||'').slice(0,1200);
 const values=new Map(books.map(book=>[book.id,description(book.metadata)]));
 const detailed=books.filter(book=>book.hasLocalMetadata);
 if(signal?.aborted)throw signal.reason;
 if(!detailed.length)return values;
 const database=await db();
 return new Promise((resolve,reject)=>{
  const tx=database.transaction('texts','readonly'),sharedReads=new Map();
  let failure;
  const unwatch=watchLocalTransactionAbort(tx,signal,error=>{failure=error;});
  tx.oncomplete=()=>{unwatch();resolve(values);};
  tx.onabort=tx.onerror=()=>{unwatch();reject(failure||tx.error||new Error('로컬 작품 소개를 불러오지 못했습니다.'));};
  if(signal?.aborted)return;
  for(const book of detailed){
   readBookMetadata(tx,book.id,metadata=>{if(metadata)values.set(book.id,description(metadata));},sharedReads);
  }
 });
}

export async function getLocalBook(id,{includeCover=false}={}){
 const database=await db();return new Promise((resolve,reject)=>{
  // Keep the basic fields, metadata version and detail row in one snapshot.
  const tx=database.transaction(['books','texts'],'readonly'),texts=tx.objectStore('texts');let result,failure,coverBlob=null;
  tx.oncomplete=()=>resolve(includeCover&&result?{...result,coverBlob}:result);tx.onabort=tx.onerror=()=>reject(failure||tx.error||new Error('로컬 작품 정보를 불러오지 못했습니다.'));
  tx.objectStore('books').get(String(id)).onsuccess=event=>{
   const raw=event.target.result;
   // Older records omitted the initial revision; reads must expose the same
   // numeric token that the write-side concurrency guard compares.
   const book=raw?{...raw,metadataVersion:Number(raw.metadataVersion)||0}:raw;result=book;
   if(includeCover&&book?.hasLocalCover){
    texts.get('cover:'+(book.localCoverKey||String(id))).onsuccess=event=>{coverBlob=event.target.result?.blob||null;};
   }
   if(!book?.hasLocalMetadata)return;
   readBookMetadata(tx,String(id),metadata=>{try{
    if(metadata)result={...book,...localBookMetadata(metadata,''),title:book.title};
   }catch(error){failure=error;tx.abort();}});
  };
 });
}
// Fetch the reader header, detailed metadata and the matching text or segment
// manifest in ONE IndexedDB snapshot. Concurrent delete/reimport/migration in
// another tab must not mix records belonging to different revisions.
// Segmented books never materialize their text here.
export async function getLocalReaderSnapshot(id,{rangeComic=false}={}){
 const database=await db();return new Promise((resolve,reject)=>{
  const key=String(id),tx=database.transaction(['books','texts','manifests','segments'],'readonly');
  let book=null,metadata=null,text=null,manifest=null,archive=null;
  tx.oncomplete=()=>{try{resolve(book?{book:metadata?{...book,...localBookMetadata(metadata,''),title:book.title}:book,text,manifest,archive}:null);}catch(error){reject(error);}};
  tx.onerror=tx.onabort=()=>reject(tx.error||new Error('로컬 리더 데이터를 불러오지 못했습니다.'));
  tx.objectStore('books').get(key).onsuccess=event=>{
   book=event.target.result;
   if(!book)return;
   if(book.hasLocalMetadata)readBookMetadata(tx,key,value=>{metadata=value;});
   if(book.isComic&&book.segmentPrefix){
    const prefix=book.segmentPrefix;
    if(rangeComic){archive=localComicRangeSource(book);return;}
    tx.objectStore('segments').getAll(prefixRange(prefix)).onsuccess=event=>{
     const rows=event.target.result;
     if(rows.length!==book.segmentCount||rows.some((row,index)=>row.key!==segmentKey(prefix,index)||!(row.blob instanceof Blob)))return;
     const file=new Blob(rows.map(row=>row.blob),{type:book.comicExtension==='zip'?'application/zip':COMIC_MIME});
     if(file.size===book.size)archive=file;
    };
   }else if(book.segmentPrefix)tx.objectStore('manifests').get(key).onsuccess=event=>{manifest=event.target.result?.manifest||null;};
   else tx.objectStore('texts').get(key).onsuccess=event=>{text=event.target.result?.text??null;};
  };
 });
}
// A CBZ range is at most one validated ZIP entry or directory. Read only
// intersecting immutable 1MiB segments, with the current book generation
// checked in the same transaction. The export path retains its Blob contract.
export function localComicRangeSource(book){
 const {id,segmentPrefix,segmentCount,size,contentHash}=book,block=1024*1024;
 if(!Number.isSafeInteger(size)||size<1||!segmentPrefix||segmentCount!==Math.ceil(size/block))return null;
 return {name:book.fileName,size,async readRange(start,end){
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>size||end-start>24*block+65536)throw RangeError('CBZ range');
  if(start===end)return new Blob();
  const database=await db();return new Promise((resolve,reject)=>{
   const tx=database.transaction(['books','segments'],'readonly'),parts=[];let failure;
   const stop=()=>{failure=new Error('로컬 이미지 압축 원본이 변경되었거나 손상되었습니다.');tx.abort();};
   tx.oncomplete=()=>resolve(new Blob(parts));tx.onabort=tx.onerror=()=>reject(failure||tx.error||new Error('CBZ range failed'));
   tx.objectStore('books').get(id).onsuccess=event=>{
    const current=event.target.result;
    if(!current||current.segmentPrefix!==segmentPrefix||current.contentHash!==contentHash||current.size!==size||current.segmentCount!==segmentCount)return stop();
    let index=Math.floor(start/block),last=Math.ceil(end/block);
    const next=()=>{
     if(index>=last)return;
     const i=index++,key=segmentKey(segmentPrefix,i);
     tx.objectStore('segments').get(key).onsuccess=event=>{
      const row=event.target.result,expected=Math.min(block,size-i*block);
      if(row?.key!==key||!(row.blob instanceof Blob)||row.blob.size!==expected)return stop();
      parts.push(row.blob.slice(Math.max(0,start-i*block),Math.min(expected,end-i*block)));next();
     };
    };next();
   };
  });
 }};
}
export async function getLocalComicArchive(id){
 const snapshot=await getLocalReaderSnapshot(id);
 return snapshot?.book.isComic&&snapshot.archive?{book:snapshot.book,archive:snapshot.archive}:null;
}
export async function updateLocalBookMetadata(id,patch,options={}){
 const {coverBlob=null,removeCover=false,expectedVersion}=options;
 const guarded=Object.hasOwn(options,'expectedVersion');
 const allowed=['title','author','description','synopsis','genres','tags','publicationStatus','publicationYear','sourceLanguage','sourceUrl'];
 if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!allowed.includes(key)))throw new Error('수정할 메타데이터를 확인하세요.');
 if(patch.title!==undefined&&(typeof patch.title!=='string'||!patch.title.trim()))throw new Error('제목을 입력해 주세요.');
 if(coverBlob&&(!(coverBlob instanceof Blob)||coverBlob.size>5*1024**2||!/^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(coverBlob.type)))throw new Error('표지는 PNG/JPG/WebP/GIF/AVIF/BMP 이미지 5 MiB 이하만 지원합니다.');
 const database=await db();let result;
 await new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','texts','state'],'readwrite');let failure;
  tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(failure||localSaveError(tx.error||new Error('메타데이터 저장에 실패했습니다.')));
  const stop=error=>{failure=error;tx.abort();};
  tx.objectStore('books').get(id).onsuccess=event=>{
   const previous=event.target.result;if(!previous||previous.localDeletedAt){stop(new Error('로컬 작품을 찾을 수 없습니다.'));return;}
   if(guarded&&(!Number.isSafeInteger(expectedVersion)||expectedVersion<0||(Number(previous.metadataVersion)||0)!==expectedVersion)){stop(new Error('다른 창에서 메타데이터가 바뀌었습니다. 닫고 다시 열어 확인해 주세요.'));return;}
   readBookMetadata(tx,id,previousMetadata=>{try{
    const metadata={...(previousMetadata||previous.metadata||{}),...patch};
    if(patch.description!==undefined)metadata.synopsis=patch.description;
    if(coverBlob||removeCover)metadata.coverUrl='';
    const updated={...previous,...localBookMetadata(metadata,''),metadataEditedLocally:true,metadataVersion:(Number(previous.metadataVersion)||0)+1,metadataEditedAt:Date.now()};
    if(coverBlob&&!removeCover){updated.hasLocalCover=true;updated.localCoverKey='custom-'+(globalThis.crypto.randomUUID?.()||Array.from(globalThis.crypto.getRandomValues(new Uint8Array(20)),v=>v.toString(16).padStart(2,'0')).join(''));saveCoverReference(tx,updated,previous,coverBlob);}
    else if(removeCover){if(previous.localCoverKey)releaseCoverReference(tx,previous.localCoverKey);updated.hasLocalCover=false;delete updated.localCoverKey;}
    tx.objectStore('books').put(compactLocalBook(updated));writeBookMetadata(tx,updated);recordCatalogChange(tx,[id]);result=updated;
   }catch(error){stop(error);}});
  };
 });publishLocalLibraryChange('catalog',id);return result;
}
export const getLocalText=id=>operation('texts','readonly',s=>s.get(String(id))).then(row=>row?.text??null);
export const getLocalManifest=id=>operation('manifests','readonly',s=>s.get(String(id))).then(row=>row?.manifest||null);

// The reader reads only the requested fileChar span, normally about 24k chars.
// Older v1 books stay readable without a destructive migration.
// Resolve the CURRENT storage pointer and the corresponding text/segments in
// one IndexedDB snapshot. A retained reader/export header can become stale if
// another tab deletes/reimports the same hash or migrates a legacy TXT.
// Trusting book.segmentPrefix would read a removed stage and fail unnecessarily.
export async function readLocalRange(id,start,end,_book=null){
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','texts','segments'],'readonly');let result=null,failure=null;
  tx.oncomplete=()=>failure?reject(failure):resolve(result);
  tx.onabort=tx.onerror=()=>reject(tx.error||failure||new Error('로컬 TXT 본문을 읽지 못했습니다.'));
  tx.objectStore('books').get(String(id)).onsuccess=event=>{
   const current=event.target.result;
   if(!current||current.isComic)return;
   const from=Math.max(0,Math.min(current.chars,Math.floor(Number(start)||0)));
   const to=Math.max(from,Math.min(current.chars,Math.floor(Number(end)||0)));
   if(!current.segmentPrefix){
    tx.objectStore('texts').get(String(id)).onsuccess=event=>{
     const text=event.target.result?.text;result=text==null?null:text.slice(from,to);
    };return;
   }
   if(to===from){result='';return;}
   const first=Math.floor(from/LOCAL_SEGMENT_CHARS),last=Math.floor((to-1)/LOCAL_SEGMENT_CHARS);
   tx.objectStore('segments').getAll(IDBKeyRange.bound(segmentKey(current.segmentPrefix,first),segmentKey(current.segmentPrefix,last))).onsuccess=event=>{
    const rows=event.target.result;
    if(rows.length!==last-first+1||rows.some((row,i)=>row.key!==segmentKey(current.segmentPrefix,first+i))){
     failure=new Error('로컬 TXT 분할 데이터가 누락됐습니다. 브라우저 저장 공간을 확인해 주세요.');return;
    }
    const value=rows.map(row=>row.text).join('');
    result=value.slice(from-first*LOCAL_SEGMENT_CHARS,to-first*LOCAL_SEGMENT_CHARS);
   };
  };
 });
}
// Image records share the TXT hash, but a delete/reimport can replace the
// assets without changing that hash. Match the storage generation, not title.
export const localIllustrationRevision=book=>JSON.stringify([book?.id,book?.contentHash,book?.segmentPrefix||'',book?.addedAt||0,book?.illustrationCount||0]);
export async function readLocalIllustration(id,index,expectedRevision){
 if(expectedRevision===undefined)return (await operation('texts','readonly',store=>store.get(illustrationKey(id,index))))?.blob||null;
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','texts'],'readonly');let result=null,failure=null;
  tx.oncomplete=()=>failure?reject(failure):resolve(result);
  tx.onabort=tx.onerror=()=>reject(tx.error||failure||new Error('로컬 작품 정보를 불러오지 못했습니다.'));
  tx.objectStore('books').get(String(id)).onsuccess=event=>{
   const book=event.target.result;
   if(!book||localIllustrationRevision(book)!==expectedRevision){failure=Object.assign(new Error('작품이 삭제되었거나 변경되었습니다.'),{status:409,code:'LOCAL_ILLUSTRATION_CHANGED'});return;}
   tx.objectStore('texts').get(illustrationKey(id,index)).onsuccess=event=>{result=event.target.result?.blob||null;};
  };
 });
}
// Earlier clients stored personal hides separately. Treat both timestamps
// as local trash without rewriting existing records.
export function localBookTrashedAt(book){
 return book?.localDeletedAt||book?.localHiddenAt||0;
}

export async function deleteLocalBook(id,{requireTrashed=false}={}){
 const database=await db();let failure,deleted=false;await new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','texts','state','manifests','segments'],'readwrite'),books=tx.objectStore('books');
  const lookup=books.get(id);
  lookup.onsuccess=()=>{
   if(requireTrashed&&!localBookTrashedAt(lookup.result)){failure=Object.assign(new Error('휴지통 항목이 변경되었습니다. 목록을 다시 확인하세요.'),{code:'LOCAL_TRASH_CHANGED',status:409});tx.abort();return;}
   if(!lookup.result)return;deleted=true;
   const prefix=lookup.result?.segmentPrefix;if(lookup.result?.localCoverKey)releaseCoverReference(tx,lookup.result.localCoverKey);
   if(prefix)tx.objectStore('segments').delete(prefixRange(prefix));
   for(let index=0;index<(lookup.result.illustrationCount||0);index++)tx.objectStore('texts').delete(illustrationKey(id,index));
   books.delete(id);recordCatalogChange(tx,[id]);tx.objectStore('texts').delete(id);tx.objectStore('texts').delete('cover:'+id);deleteBookMetadata(tx,id);tx.objectStore('manifests').delete(id);tx.objectStore('state').delete('resume:'+id);
  };
  tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(failure||tx.error||new Error('저장 공간이 부족하거나 로컬 저장에 실패했습니다.'));
 });
 if(deleted)publishLocalLibraryChange('catalog',id);
 return deleted;
}
// Progress is stored independently of the TXT data; keep deletion consistent.
export async function cleanupDeletedLocalProgress(id,storage=globalThis.localStorage){
 const key='txt-reader.rebuild.scope.!device-local-library-v1!.progress';
 try{
  // Load the helper before reading storage. A read/await/write sequence can
  // overwrite progress updated by another operation during module loading.
  const {pruneNovelProgress}=await import('../shared/prune-novel-progress.mjs');
  const raw=storage?.getItem(key);
  if(raw){const progress=JSON.parse(raw);if(progress&&typeof progress==='object')storage.setItem(key,JSON.stringify(pruneNovelProgress(progress,id)));}
 }catch{} // The book was deleted from IndexedDB; a blocked preference store must not break deletion.
 try{const {deleteNovelProgressFromIndexedDb}=await import('../core/progress-storage.mjs');await deleteNovelProgressFromIndexedDb(id,'!device-local-library-v1!');}catch{}
}
export const loadLocalState=id=>operation('state','readonly',s=>s.get(id)).then(row=>row?.value||null);
// Related small settings are read from one consistent IDB snapshot instead
// of opening one transaction for each key. No full state-store scan.
export async function loadLocalStates(ids){
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction('state','readonly'),store=tx.objectStore('state'),values=new Array(ids.length);
  tx.oncomplete=()=>resolve(values);tx.onerror=tx.onabort=()=>reject(tx.error);
  ids.forEach((id,index)=>{const request=store.get(id);request.onsuccess=()=>{values[index]=request.result?.value||null;};});
 });
}
export const listLocalBookIds=()=>operation('books','readonly',s=>s.getAllKeys()).then(ids=>ids.map(String));
// Validate the catalog and update cleanup data in the same transaction.
export async function updateLocalStateWithBookIds(id,expectedIds,change){
 const expected=JSON.stringify([...expectedIds].sort()),database=await db();let result;
 await new Promise((resolve,reject)=>{
  const tx=database.transaction(['books','state'],'readwrite'),state=tx.objectStore('state');let failure;
  const stop=error=>{failure=error;tx.abort();};
  tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(failure||tx.error);
  const catalog=tx.objectStore('books').getAllKeys();
  catalog.onsuccess=()=>{
   if(JSON.stringify(catalog.result.map(String).sort())!==expected)return stop(Object.assign(new Error('서재 목록이 변경되었습니다. 자동 정리를 다시 실행해 주세요.'),{status:409,code:'LOCAL_CATALOG_CHANGED'}));
   const request=state.get(id);request.onsuccess=()=>{try{result=change(request.result?.value||{});state.put({id,value:result});}catch(error){stop(error);}};
  };
 });
 publishLocalLibraryChange('shelf',id);return result;
}
export const saveLocalState=async(id,value)=>{const result=await operation('state','readwrite',s=>s.put({id,value}));if(id==='local-shelf.v2')publishLocalLibraryChange('shelf',id);return result;};
export async function updateLocalState(id,change){
 const database=await db();const result=await new Promise((resolve,reject)=>{const tx=database.transaction('state','readwrite'),store=tx.objectStore('state');let result;
 tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(tx.error);const r=store.get(id);r.onsuccess=()=>{try{result=change(r.result?.value||{});store.put({id,value:result});}catch(e){tx.abort();reject(e);}};
 });
 if(id==='local-shelf.v2')publishLocalLibraryChange('shelf',id);
 return result;
}

// Keep the compatibility shelf projection and canonical reading edit in one
// transaction. A delayed second tab can no longer overwrite a newer projection.
export async function updateLocalReadingData(change,fields){
 const database=await db();let result;
 await new Promise((resolve,reject)=>{
  const started=storageNow(),tx=database.transaction('state','readwrite'),store=tx.objectStore('state');let failure;
  const stop=error=>{failure=error;tx.abort();};
  tx.oncomplete=()=>{finishStorageSample('readingStateWrite',started,true);resolve();};tx.onabort=()=>{finishStorageSample('readingStateWrite',started,false);reject(failure||tx.error);};
  const request=store.get('reader-state');request.onsuccess=()=>{try{
   result=change(request.result?.value||{});store.put({id:'reader-state',value:result});
   if(!fields.includes('favorites')&&!fields.includes('recents'))return;
   const shelf=store.get('local-shelf.v2');shelf.onsuccess=()=>{try{
    const current=shelf.result?.value||{};store.put({id:'local-shelf.v2',value:{...current,...(fields.includes('favorites')&&result.shared.favorites?{favorites:result.shared.favorites}:{}),...(fields.includes('recents')&&result.shared.recents?{recent:Object.fromEntries([...result.shared.recents].reverse().map(item=>[item.novelId,item.ts]))}:{})}});
   }catch(error){stop(error);}};
  }catch(error){stop(error);}};
 });
 notifyLocalReadingDataChange();return result;
}
