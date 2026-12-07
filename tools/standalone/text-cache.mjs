import {withTextCheckpoint,textCheckpoint} from './text-checkpoint.mjs';
// Opt-in cache of decoded TXT segments, not a permission bypass. Every cache
// hit needs a new authorized, revision-pinned Range response before use.
import {scanRangeText} from './range-text.mjs';
import {SHA256Stream} from './scripts/rebuild/local/sha256-stream.mjs';
import {LocalChunkIndex,LOCAL_SEGMENT_CHARS as SEG} from './scripts/rebuild/local/segment-index.mjs';
const LIMIT=64*1024**2,MAX_ENTRIES=4,MAX_SINGLE=48*1024**2,KEY='munloom-remote-text-cache-v1';
const HEX=/^[a-f0-9]{64}$/, enc=new TextEncoder();
// Maintenance must distinguish a disabled setting from inaccessible storage.
export function readCacheGeneration(){return localStorage.getItem(KEY)||'';}
export function cacheSetting(){try{return readCacheGeneration();}catch{return '';}}
export function enableTextCache(){const generation=crypto.randomUUID();localStorage.setItem(KEY,generation);return generation;}
export function disableTextCache(){localStorage.removeItem(KEY);}
let opening;
function db(){if(!opening)opening=new Promise((resolve,reject)=>{const r=indexedDB.open(KEY,1);r.onupgradeneeded=()=>{r.result.createObjectStore('data',{keyPath:'id'});r.result.createObjectStore('meta',{keyPath:'id'});};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Text cache blocked'));r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();opening=null;};resolve(r.result);};}).catch(e=>{opening=null;throw e;});return opening;}
async function transaction(names,mode,fn){const database=await db();return new Promise((resolve,reject)=>{const tx=database.transaction(names,mode);let result,error;tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(error||tx.error||Error('Text cache transaction failed'));const stop=e=>{error=e;tx.abort();};try{fn(tx,v=>result=v,stop);}catch(e){stop(e);}});}
export const textCache={get(id){return transaction(['data'],'readonly',(tx,set)=>{const r=tx.objectStore('data').get(id);r.onsuccess=()=>set(r.result);});},remove(id,expected){return transaction(['data','meta'],'readwrite',tx=>{const data=tx.objectStore('data'),meta=tx.objectStore('meta');const drop=()=>{data.delete(id);meta.delete(id);};if(!expected)return drop();const r=data.get(id);r.onsuccess=()=>{const current=r.result;if(current&&current.generation===expected.generation&&current.at===expected.at&&current.hash===expected.hash)drop();};});},clear(){return transaction(['data','meta'],'readwrite',tx=>{tx.objectStore('data').clear();tx.objectStore('meta').clear();});},touch(id,generation){return transaction(['meta'],'readwrite',(tx,set)=>{const store=tx.objectStore('meta'),r=store.get(id);r.onsuccess=()=>{if(r.result&&cacheSetting()===generation)store.put({...r.result,at:Date.now()});set(true);};});},stats(){return transaction(['meta'],'readonly',(tx,set)=>{const r=tx.objectStore('meta').getAll();r.onsuccess=()=>set({count:r.result.length,bytes:r.result.reduce((n,row)=>n+row.bytes,0)});});},put(row,generation){if(row.bytes>MAX_SINGLE)return Promise.resolve(false);return transaction(['data','meta'],'readwrite',(tx,set,stop)=>{const data=tx.objectStore('data'),meta=tx.objectStore('meta'),r=meta.getAll();r.onsuccess=()=>{try{if(cacheSetting()!==generation)return set(false);const others=r.result.filter(v=>v.id!==row.id).sort((a,b)=>a.at-b.at);let bytes=others.reduce((n,v)=>n+v.bytes,row.bytes);while(others.length>=MAX_ENTRIES||bytes>LIMIT){const old=others.shift();bytes-=old.bytes;data.delete(old.id);meta.delete(old.id);}data.put(row);meta.put({id:row.id,bytes:row.bytes,at:row.at,generation:row.generation});set(true);}catch(e){stop(e);}};});}};
// Only disposable text-cache stores are touched. The transaction rechecks the
// live opt-in generation after each asynchronous read, including legacy rows.
export function maintainTextCache(generation=readCacheGeneration()){
 return transaction(['data','meta'],'readwrite',(tx,set,stop)=>{
  const data=tx.objectStore('data'),meta=tx.objectStore('meta');let count=0,bytes=0;
  const current=()=>readCacheGeneration()===generation;
  const guard=fn=>{try{if(!current()){set(null);return;}fn();}catch(e){stop(e);}};
  if(!current())return set(null);
  if(!generation){data.clear();meta.clear();return set({count:0,bytes:0});}
  const r=meta.openCursor();r.onsuccess=()=>guard(()=>{
   const cursor=r.result;if(!cursor)return set({count,bytes});const row=cursor.value;
   const keep=()=>{count++;bytes+=Number(row.bytes)||0;cursor.continue();};
   const drop=()=>{data.delete(cursor.primaryKey);cursor.delete();cursor.continue();};
   if(row.generation===generation)return keep();
   if(row.generation!==undefined)return drop();
   // Old metadata did not record the generation. Check the payload before
   // deleting or lazily annotating it; do not invalidate a valid old cache.
   const old=data.get(cursor.primaryKey);old.onsuccess=()=>guard(()=>{if(old.result?.generation===generation){cursor.update({...row,generation});keep();}else drop();});
  });
 });
}
export async function maintainRemoteTextStorage(){
 const generation=readCacheGeneration();
 const [text,checkpoint]=await Promise.all([maintainTextCache(generation),textCheckpoint.maintain(generation,readCacheGeneration)]);
 if(!text||!checkpoint||readCacheGeneration()!==generation)return null;
 return {...text,checkpointBytes:checkpoint.bytes,checkpointBlocks:checkpoint.count};
}
export function restoreTextSegments(row,id,size,{signal,generation}={}){
 if(!row||row.schema!==1||row.id!==id||row.size!==size||row.generation!==generation||!HEX.test(row.hash)||!['utf-8','utf-16le','utf-16be','euc-kr'].includes(row.encoding)||!Array.isArray(row.segments)||!row.segments.length||row.segments.length>1024)throw Error('Invalid text cache');
 const index=new LocalChunkIndex(),digest=new SHA256Stream();let chars=0,carry='',hasContent=false;
 for(let i=0;i<row.segments.length;i++){signal?.throwIfAborted();const part=row.segments[i];if(typeof part!=='string'||!part.length||part.length>SEG||i<row.segments.length-1&&part.length!==SEG||part.includes('\0')||part.includes('\r'))throw Error('Invalid text cache segment');chars+=part.length;if(chars*2>MAX_SINGLE)throw Error('Text cache limit');if(part.trim())hasContent=true;index.add(part);let chunk=carry+part;carry='';if(/[\uD800-\uDBFF]$/.test(chunk)){carry=chunk.slice(-1);chunk=chunk.slice(0,-1);}digest.update(enc.encode(chunk));}
 if(carry)digest.update(enc.encode(carry));if(!hasContent||chars!==row.chars||row.bytes!==chars*2||digest.digestHex()!==row.hash)throw Error('Text cache checksum mismatch');
 const manifest=index.finish(id,row.hash),segments=row.segments;return {hash:row.hash,encoding:row.encoding,chars,manifest,readTextRange(start,end){signal?.throwIfAborted();if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>chars)throw Error('Invalid UTF-16 range');const out=[];for(let pos=start;pos<end;){const i=Math.floor(pos/SEG),stop=Math.min(end,(i+1)*SEG);out.push(segments[i].slice(pos-i*SEG,stop-i*SEG));pos=stop;}return out.join('');}};
}
export async function scanCachedRangeText(file,id,{signal,cache=textCache,generation=cacheSetting(),checkpoint=cache===textCache?textCheckpoint:null,onProgress,progressive=false}={}){
 if(!generation)return scanRangeText(file,id,{signal,onProgress,progressive});let row;
 try{row=await cache.get(id);}catch{}signal?.throwIfAborted();
 if(row){let hit;try{hit=restoreTextSegments(row,id,file.size,{signal,generation});}catch{signal?.throwIfAborted();await cache.remove(id,row).catch(()=>{});}if(hit){const probe=await file.readRange(0,Math.min(4,file.size),signal);if(probe.size!==Math.min(4,file.size)||file.closed)throw Error('Remote TXT revision check failed');signal?.throwIfAborted();if(cache===textCache&&cacheSetting()!==generation)return scanRangeText(file,id,{signal,onProgress,progressive});await cache.touch?.(id,generation).catch(()=>{});signal?.throwIfAborted();if(cache===textCache&&cacheSetting()!==generation)return scanRangeText(file,id,{signal,onProgress,progressive});return hit;}}
 const result=checkpoint?await withTextCheckpoint(file,id,{signal,generation,enabled:()=>cache!==textCache||cacheSetting()===generation,checkpoint,scan:source=>scanRangeText(source,id,{signal,onProgress,progressive,fastPrefix:false})}):await scanRangeText(file,id,{signal,onProgress,progressive});signal?.throwIfAborted();if(result.chars*2<=MAX_SINGLE)await cache.put({schema:1,id,size:file.size,generation,hash:result.hash,encoding:result.encoding,chars:result.chars,bytes:result.chars*2,segments:result.segments,at:Date.now()},generation).catch(()=>{});return result;
}
