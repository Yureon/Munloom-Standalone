// Shelf-only annotations. Never change source records, content revisions,
// permissions, reader IDs or remote paths. Covers are in a separate store so
// listing the shelf never reads image bytes.
export const EXTERNAL_METADATA_CHANGE='munloom-external-metadata-change';
const KEY=/^external:(linked|opfs|remote):[a-f0-9]{64}$/;
export const MAX_EXTERNAL_RECORDS=2000,MAX_EXTERNAL_COVER=5*1024**2;
const MAX_RECORDS=MAX_EXTERNAL_RECORDS,MAX_COVER=MAX_EXTERNAL_COVER;
export function externalMetadataKey(row){
 const token=row?.kind==='remote'?row.remote?.token:row?.id;
 const key=`external:${row?.kind}:${token}`;return KEY.test(key)?key:null;
}
const checkKey=key=>{if(typeof key!=='string'||!KEY.test(key))throw Error('Invalid external book identity');return key;};
function text(value,max){if(typeof value!=='string'||value.length>max)throw Error('Invalid metadata text');return value.trim();}
export function normalizeExternalMetadata(patch){
 const title=text(patch.title,512),author=text(patch.author,512);
 if(!['unknown','general','adult'].includes(patch.rating)||!Array.isArray(patch.tags)||patch.tags.length>64)throw Error('Invalid external metadata');
 const tags=[...new Set(patch.tags.map(tag=>text(tag,128)).filter(Boolean))];
 return {title,author,tags,rating:patch.rating};
}
export async function validateExternalCover(file){
 if(!(file instanceof Blob)||!file.size||file.size>MAX_COVER||!/^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(file.type))throw Error('Invalid cover image (maximum 5 MiB)');
 const b=new Uint8Array(await file.slice(0,32).arrayBuffer()),a=new TextDecoder('ascii').decode(b);
 const valid={png:b.length>=8&&b[0]===137&&a.slice(1,4)==='PNG'&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10,jpeg:b[0]===255&&b[1]===216&&b[2]===255,webp:a.startsWith('RIFF')&&a.slice(8,12)==='WEBP',gif:/^GIF8[79]a/.test(a),avif:a.slice(4,8)==='ftyp'&&/avif|avis/.test(a),bmp:a.startsWith('BM')};
 if(!valid[file.type.toLowerCase().slice(6)])throw Error('Invalid cover image');return file;
}
let opening;
function db(){
 if(!opening)opening=new Promise((resolve,reject)=>{const req=indexedDB.open('munloom-standalone-external-metadata-v1',1);let blocked=false;
  req.onupgradeneeded=()=>{req.result.createObjectStore('headers',{keyPath:'id'});req.result.createObjectStore('covers',{keyPath:'id'});};
  req.onerror=()=>reject(req.error);req.onblocked=()=>{blocked=true;reject(Error('External metadata database is locked'));};
  req.onsuccess=()=>{const d=req.result;if(blocked){d.close();return;}d.onversionchange=()=>{d.close();opening=null;};resolve(d);};
 }).catch(error=>{opening=null;throw error;});return opening;
}
async function read(store,query){const d=await db();return new Promise((resolve,reject)=>{const tx=d.transaction(store,'readonly'),r=query(tx.objectStore(store));tx.oncomplete=()=>resolve(r.result);tx.onabort=tx.onerror=()=>reject(tx.error||r.error);});}
export async function listExternalMetadata(){return new Map((await read('headers',s=>s.getAll())).map(row=>[row.id,row]));}
export const getExternalMetadata=key=>read('headers',s=>s.get(checkKey(key)));
export async function getExternalCover(key,{coverKey}={}){const row=await read('covers',s=>s.get(checkKey(key)));return row&&row.revision===coverKey?row.blob:null;}
function notify(){if(typeof window!=='undefined'){window.dispatchEvent(new Event(EXTERNAL_METADATA_CHANGE));try{localStorage.setItem(EXTERNAL_METADATA_CHANGE,crypto.randomUUID());}catch{}}}
// Optimistic version checking and the cover change share one IDB transaction.
// Reset writes an empty annotation with a fresh revision, avoiding ABA races.
export async function saveExternalMetadata(key,patch,{expectedRevision=null,cover,removeCover=false}={}){
 checkKey(key);const fields=normalizeExternalMetadata(patch);if(cover&&removeCover)throw Error('Conflicting cover changes');if(cover)await validateExternalCover(cover);
 const d=await db(),revision=crypto.randomUUID();
 const result=await new Promise((resolve,reject)=>{const tx=d.transaction(['headers','covers'],'readwrite'),headers=tx.objectStore('headers'),covers=tx.objectStore('covers');let result,failure;
  const stop=e=>{failure=e;tx.abort();};tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(failure||tx.error||Error('External metadata write failed'));
  const current=headers.get(key);current.onsuccess=()=>{const old=current.result;if((old?.revision??null)!==expectedRevision)return stop(Error('Metadata changed in another window. Reopen the editor.'));
   const commit=()=>{try{const hasCover=!!cover||(!removeCover&&!!old?.hasCover),coverRevision=cover?revision:hasCover?old.coverRevision:null;
    result={id:key,...fields,revision,updatedAt:Math.max(Date.now(),(Number(old?.updatedAt)||0)+1),hasCover,coverRevision};headers.put(result);if(cover)covers.put({id:key,revision,blob:cover});else if(removeCover)covers.delete(key);
   }catch(e){stop(e);}};
   if(old){commit();return;}const count=headers.count();count.onsuccess=()=>{if(count.result>=MAX_RECORDS)stop(Error('External metadata limit reached'));else commit();};
  };
 });notify();return result;
}

// One consistent read transaction; only this explicit export path touches
// cover blobs. The shelf header path continues to read headers alone.
export async function captureExternalMetadata({signal,keys,maxBytes=32*1024**2}={}){
 const d=await db();signal?.throwIfAborted();return new Promise((resolve,reject)=>{
  const tx=d.transaction(['headers','covers'],'readonly'),covers=tx.objectStore('covers'),rows=[];let bytes=0,failure;
  const abort=()=>{try{tx.abort();}catch{}};signal?.addEventListener('abort',abort,{once:true});
  const fail=e=>{failure=e;abort();};const done=()=>signal?.removeEventListener('abort',abort);
  tx.oncomplete=()=>{done();resolve(rows);};tx.onabort=tx.onerror=()=>{done();reject(failure||signal?.reason||tx.error||Error('Metadata export failed'));};
  const cursor=tx.objectStore('headers').openCursor();cursor.onsuccess=()=>{try{signal?.throwIfAborted();const c=cursor.result;if(!c)return;const row=c.value;if(keys&&!keys.has(row.id)){c.continue();return;}
   const append=cover=>{try{signal?.throwIfAborted();bytes+=new TextEncoder().encode(JSON.stringify(row)).length+(cover?.size||0);if(bytes>maxBytes||rows.length>=MAX_RECORDS)throw Error('Metadata snapshot exceeds limit');rows.push({row,cover});c.continue();}catch(e){fail(e);}};
   if(!row.hasCover){append(null);return;}const r=covers.get(row.id);r.onsuccess=()=>{if(r.result?.revision!==row.coverRevision||!(r.result?.blob instanceof Blob))return fail(Error('Metadata cover revision missing'));append(r.result.blob);};
  }catch(e){fail(e);}};
 });
}
export function compareMetadataVersion(a,b){const at=Number(a?.updatedAt)||0,bt=Number(b?.updatedAt)||0;return at===bt?String(a?.revision||'').localeCompare(String(b?.revision||''),'en'):at>bt?1:-1;}
// Called only after the entire transfer has been validated. One transaction
// publishes headers and blobs together, never replaces existing data in a
// normal restore, and applies deterministic newer revisions in sync mode.
export async function mergeExternalMetadata(entries,{signal,newer=false}={}){
 signal?.throwIfAborted();if(!Array.isArray(entries)||entries.length>MAX_RECORDS)throw Error('Invalid metadata entries');
 const seen=new Set();for(const {row,cover} of entries){checkKey(row.id);if(seen.has(row.id))throw Error('Duplicate metadata identity');seen.add(row.id);normalizeExternalMetadata(row);if(!Number.isSafeInteger(row.updatedAt)||row.updatedAt<0||row.updatedAt>=1e15||typeof row.revision!=='string'||!/^[0-9a-f-]{36}$/.test(row.revision))throw Error('Invalid metadata revision');if(row.hasCover!==!!cover||row.hasCover&&(!row.coverRevision||typeof row.coverRevision!=='string'))throw Error('Invalid cover revision');if(cover)await validateExternalCover(cover);signal?.throwIfAborted();}
 const d=await db();signal?.throwIfAborted();const result=await new Promise((resolve,reject)=>{
  const tx=d.transaction(['headers','covers'],'readwrite'),headers=tx.objectStore('headers'),covers=tx.objectStore('covers');let failure,added=0,updated=0,skipped=0;
  const abort=()=>{try{tx.abort();}catch{}};signal?.addEventListener('abort',abort,{once:true});const done=()=>signal?.removeEventListener('abort',abort);const fail=e=>{failure=e;abort();};
  tx.oncomplete=()=>{done();resolve({added,updated,skipped});};tx.onabort=tx.onerror=()=>{done();reject(failure||signal?.reason||tx.error||Error('Metadata merge failed'));};
  const count=headers.count();count.onsuccess=()=>{let size=count.result,index=0;const step=()=>{try{signal?.throwIfAborted();if(index===entries.length)return;const {row,cover}=entries[index++],r=headers.get(row.id);r.onsuccess=()=>{try{signal?.throwIfAborted();const old=r.result;if(old&&(!newer||compareMetadataVersion(row,old)<=0)){skipped++;step();return;}if(!old&&++size>MAX_RECORDS)throw Error('External metadata limit reached');headers.put(row);if(cover)covers.put({id:row.id,revision:row.coverRevision,blob:cover});else covers.delete(row.id);if(old)updated++;else added++;step();}catch(e){fail(e);}};}catch(e){fail(e);}};step();};
 });if(result.added||result.updated)notify();return result;
}
// Explicit cleanup only. A stale preview may never delete a newer edit.
export async function deleteExternalMetadataPreview(entries,{signal}={}){
 if(!Array.isArray(entries)||entries.length>MAX_RECORDS)throw Error('Invalid cleanup preview');for(const row of entries){checkKey(row.id);if(typeof row.revision!=='string')throw Error('Invalid cleanup revision');}
 const d=await db();signal?.throwIfAborted();const deleted=await new Promise((resolve,reject)=>{const tx=d.transaction(['headers','covers'],'readwrite'),h=tx.objectStore('headers'),c=tx.objectStore('covers');let removed=0;const abort=()=>{try{tx.abort();}catch{}};signal?.addEventListener('abort',abort,{once:true});const done=()=>signal?.removeEventListener('abort',abort);tx.oncomplete=()=>{done();resolve(removed);};tx.onabort=tx.onerror=()=>{done();reject(signal?.reason||tx.error||Error('Metadata cleanup failed'));};for(const row of entries){const r=h.get(row.id);r.onsuccess=()=>{if(r.result?.revision===row.revision){h.delete(row.id);c.delete(row.id);removed++;}};}});if(deleted)notify();return deleted;
}
