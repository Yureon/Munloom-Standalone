import {getOfflineAccountEpoch,restoreOfflineAccount} from '../core/offline-store.mjs';

// Device fonts are independent of accounts and book data. Metadata reads never
// materialize every font Blob; only selected faces are read into memory.
export const LOCAL_FONT_REVISION='txt-reader.localFontsRevision.v1';
export const MAX_LOCAL_FONT_BYTES=32*1024*1024;
let opening,metadata;
const faces=new Map();
export const ACCOUNT_FONT_CACHE_REVISION='txt-reader.selectedAccountFonts.v1';
const accountKey='last-account-selected-fonts';
const accountFaces=new Map();
function db(){
 if(!globalThis.indexedDB)return Promise.reject(new Error('브라우저 저장소를 사용할 수 없습니다.'));
 if(!opening)opening=new Promise((resolve,reject)=>{const r=indexedDB.open('txt-reader-device-fonts',1);let expired=false;const timer=setTimeout(()=>{expired=true;reject(new Error('글꼴 저장소를 열지 못했습니다. 다른 탭을 닫고 다시 시도하세요.'));},5000);
  r.onupgradeneeded=()=>{for(const name of ['fonts','files'])if(!r.result.objectStoreNames.contains(name))r.result.createObjectStore(name,{keyPath:'id'});};
  r.onerror=()=>{clearTimeout(timer);reject(r.error);};r.onblocked=()=>{expired=true;clearTimeout(timer);reject(new Error('다른 탭이 글꼴 저장소를 사용 중입니다.'));};
  r.onsuccess=()=>{clearTimeout(timer);if(expired){r.result.close();return;}r.result.onclose=()=>{opening=null;metadata=null;};r.result.onversionchange=()=>{r.result.close();opening=null;metadata=null;};resolve(r.result);};
 }).catch(error=>{opening=null;throw error;});return opening;
}
async function read(store,id){const database=await db();return new Promise((resolve,reject)=>{const tx=database.transaction(store),r=id===undefined?tx.objectStore(store).getAll():tx.objectStore(store).get(id);let result;r.onsuccess=()=>result=r.result;tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(tx.error);});}
async function accountFontSession() {
 const epoch=getOfflineAccountEpoch(),grant=await restoreOfflineAccount();
 return epoch!==null&&epoch===getOfflineAccountEpoch()&&grant?.userId ? {epoch,id:String(grant.userId)} : null;
}
function accountCacheMatches(cache,session) {
 return cache?.accountId===session.id&&cache.epoch===session.epoch;
}

async function readAccountFontBlob(response,size){
 const type=response.headers.get('Content-Type')||'';
 const length=response.headers.get('Content-Length');
 if(!response.ok||!/^font\/(ttf|otf|woff2?)(?:;|$)/i.test(type)
   ||(length&&!response.headers.get('Content-Encoding')&&Number(length)!==size)){
  await response.body?.cancel();return null;
 }
 const reader=response.body?.getReader();
 if(!reader)return null;
 const chunks=[];
 let bytes=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   bytes+=value.byteLength;
   if(bytes>size){await reader.cancel();return null;}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 return bytes===size?new Blob(chunks,{type}):null;
}

export async function cacheSelectedAccountFonts(items,accountId,isCurrent){
 const session=await accountFontSession();
 const current=()=>isCurrent()&&session?.id===accountId&&!!session&&getOfflineAccountEpoch()===session.epoch;
 if(!current())return;
 const cache=await read('files',accountKey);
 const previous=accountCacheMatches(cache,session)?cache.items:[];
 const next=[];
 for(const {family,url,filename,size} of items.slice(0,2)){
  if(!current())return;
  if(!Number.isSafeInteger(size)||size<=0||size>MAX_LOCAL_FONT_BYTES)continue;
  const retained=previous.find(item=>item.family===family&&item.filename===filename&&item.blob.size===size);
  if(retained){next.push(retained);continue;}
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  try{
   const response=await fetch(url,{credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'force-cache',signal:controller.signal});
   const blob=await readAccountFontBlob(response,size);
   if(blob)next.push({family,filename,blob});
  }catch{}finally{clearTimeout(timer);}
 }
 if(!current()||!next.length||next.length===previous.length&&next.every((item,i)=>item===previous[i]))return;
 const database=await db();
 const verified=await accountFontSession();
 if(!current()||verified?.id!==session.id||verified.epoch!==session.epoch)return;
 await new Promise((resolve,reject)=>{
  const tx=database.transaction('files','readwrite');
  tx.objectStore('files').put({id:accountKey,accountId,epoch:session.epoch,items:next});
  tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error);
 });
 if(current())try{localStorage.setItem(ACCOUNT_FONT_CACHE_REVISION,crypto.randomUUID());}catch{}
}

export async function registerCachedAccountFontFaces(families,isCurrent=()=>true){
 if(!globalThis.document?.fonts||typeof FontFace!=='function')return;
 const selected=new Set(families.filter(value=>/^['"]/.test(value)&&!/ \[local:[a-f0-9]{8}\]/.test(value)).map(value=>value.slice(1,-1)));
 const session=selected.size?await accountFontSession():null;
 const cache=session?await read('files',accountKey):null;
 if(!isCurrent())return;
 const items=session&&accountCacheMatches(cache,session)?cache.items.filter(item=>selected.has(item.family)):[];
 let changed=false;
 for(const [family,record] of accountFaces){
  if(items.some(item=>item.family===family&&item.filename===record.filename)&&record.accountId===session.id&&record.epoch===session.epoch)continue;
  document.fonts.delete(record.face);accountFaces.delete(family);changed=true;
 }
 const missing=items.filter(item=>!accountFaces.has(item.family));
 if(!missing.length)return changed;
 const decoded=await Promise.allSettled(missing.map(async item=>({item,
  face:await new FontFace(item.family,await item.blob.arrayBuffer(),{display:'swap'}).load()
 })));
 const verified=await accountFontSession();
 if(!isCurrent()||verified?.id!==session.id||verified.epoch!==session.epoch)return;
 for(const result of decoded){
  if(result.status!=='fulfilled')continue;
  const {item,face}=result.value;
  if(accountFaces.has(item.family))continue;
  document.fonts.add(face);
  accountFaces.set(item.family,{face,filename:item.filename,accountId:session.id,epoch:session.epoch});
  changed=true;
 }
 return changed;
}

export function listLocalFonts(){if(!metadata)metadata=read('fonts').then(rows=>rows.sort((a,b)=>a.name.localeCompare(b.name))).catch(error=>{metadata=null;throw error;});return metadata.then(rows=>rows.map(row=>({...row})));}
export async function localFontList(){const items=await listLocalFonts();return{items,fonts:items,scope:{localDevice:true},usage:{totalBytes:items.reduce((n,item)=>n+item.size,0)},limits:{maxFiles:null,maxTotalBytes:null,maxFileBytes:MAX_LOCAL_FONT_BYTES}};}
function changed(){metadata=null;try{localStorage.setItem(LOCAL_FONT_REVISION,crypto.randomUUID());}catch{}globalThis.dispatchEvent?.(new Event('txt-reader:local-fonts-changed'));}
globalThis.addEventListener?.('storage',event=>{if(event.key===LOCAL_FONT_REVISION){metadata=null;globalThis.dispatchEvent?.(new Event('txt-reader:local-fonts-changed'));}});
export async function importLocalFont(file,name=file?.name){
 if(!(file instanceof Blob)||!Number.isFinite(file.size)||!file.size||file.size>MAX_LOCAL_FONT_BYTES)throw new Error('글꼴은 32 MiB 이하의 파일을 선택하세요.');
 if(!/\.(ttf|otf|woff2?)$/i.test(file.name||''))throw new Error('TTF, OTF, WOFF, WOFF2 글꼴을 선택하세요.');
 const data=await file.arrayBuffer(),header=new DataView(data),magic=header.byteLength>=4?header.getUint32(0):0;
 if(![0x00010000,0x4f54544f,0x74746366,0x774f4646,0x774f4632,0x74727565].includes(magic))throw new Error('글꼴 파일 형식을 확인해 주세요.');
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(n=>n.toString(16).padStart(2,'0')).join(''),id='local-font-'+hash,existing=await read('fonts',id);
 if(existing)return{success:true,item:existing,duplicate:true};
 const clean=String(name||file.name.replace(/\.[^.]+$/,'')).replace(/[\u0000-\u001f\u007f"'\\]/g,'').trim().slice(0,80)||'사용자 글꼴',family=clean+' [local:'+hash.slice(0,8)+']';
 if(typeof FontFace!=='function')throw new Error('이 브라우저는 사용자 글꼴을 지원하지 않습니다.');
 try{await new FontFace(family,data).load();}catch{throw new Error('글꼴을 읽을 수 없습니다. 다른 파일을 선택하세요.');}
 const item={id,localFontId:id,filename:id,family,name:clean,size:file.size,originalName:String(file.name).slice(0,200),createdAt:Date.now()};
 const database=await db();let stored=item,added=false;await new Promise((resolve,reject)=>{const tx=database.transaction(['fonts','files'],'readwrite'),fonts=tx.objectStore('fonts');fonts.get(id).onsuccess=event=>{if(event.target.result){stored=event.target.result;return;}added=true;fonts.put(item);tx.objectStore('files').put({id,blob:new Blob([file],{type:file.type||'application/octet-stream'})});};tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||new Error('글꼴 저장 공간이 부족합니다.'));});metadata=null;if(added)changed();return{success:true,item:stored,duplicate:!added};
}
export async function deleteLocalFont(id){
 if(!/^local-font-[a-f0-9]{64}$/.test(String(id)))throw new Error('로컬 글꼴을 찾을 수 없습니다.');
 const item=await read('fonts',id);if(!item)return{success:true};
 const database=await db();await new Promise((resolve,reject)=>{const tx=database.transaction(['fonts','files'],'readwrite');tx.objectStore('fonts').delete(id);tx.objectStore('files').delete(id);tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error);});
 metadata=null;const record=faces.get(id);if(record){if(record.face)document.fonts?.delete(record.face);faces.delete(id);}
 const {resetDeletedLocalFont}=await import('./font-preferences.mjs');try{await resetDeletedLocalFont(JSON.stringify(item.family));}finally{changed();}return{success:true};
}
export async function registerLocalFontFaces(items,{families=[],awaitLoad=true,prune=true,load=true}={}){
 const selected=new Set(families.map(value=>String(value).replace(/^['"]|['"]$/g,''))),live=new Set(),pending=[];
 if(!globalThis.document?.fonts||typeof FontFace!=='function')return;
 for(const item of items||[]){if(!/^local-font-[a-f0-9]{64}$/.test(item.localFontId||'')||!selected.has(item.family))continue;const id=item.localFontId;live.add(id);
  let record=faces.get(id);
  // Listing choices must not read/decode selected font Blobs. A later eager
  // application owns the load; keep already registered/in-flight faces alive.
  if(!record&&!load)continue;
  if(!record){record={face:null,promise:null};faces.set(id,record);record.promise=(async()=>{const row=await read('files',id);if(faces.get(id)!==record)return;if(!row?.blob)throw new Error('저장된 글꼴 파일이 없습니다.');const data=await row.blob.arrayBuffer();if(faces.get(id)!==record)return;const face=new FontFace(item.family,data);await face.load();if(faces.get(id)!==record)return;record.face=face;document.fonts.add(face);})().catch(error=>{if(faces.get(id)===record){if(record.face)document.fonts.delete(record.face);faces.delete(id);}throw error;});record.promise.catch(()=>{});}
  if(load)pending.push(record.promise);
 }
 if(prune)for(const [id,record] of faces)if(!live.has(id)){if(record.face)document.fonts.delete(record.face);faces.delete(id);}
 if(awaitLoad)await Promise.all(pending);
}
