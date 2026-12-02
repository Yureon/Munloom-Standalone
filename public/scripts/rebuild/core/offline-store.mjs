// Offline data is scoped by the last verified reader account and ACL revision.
// No mutation, login response, CSRF token or server progress is replayed here.
const DB = 'txt-reader-offline-assets-v1';
const ACTIVE = 'txt-reader.offline-account.v1';
const ACCOUNT_EPOCH = 'txt-reader.offline-epoch.v1';
const ACCOUNT_REVISION = '!offline-account-revision';
const CLEAR_EVENT = 'txt-reader.offline-assets-clear.v1';
const LIMIT = 256 * 1024 * 1024;
const IMAGE_LIMIT = 32 * 1024 * 1024;
const IMAGE_HYDRATION_CONCURRENCY = 2;
// Shared across simultaneous chunk hydration and DOM restore requests. The
// gate holds a slot until the actual IndexedDB transaction settles, not just
// until a caller abandons its result. Stale requests never start a new read.
export function createOfflineImageReadGate(limit=IMAGE_HYDRATION_CONCURRENCY) {
  let active=0;const queue=[];
  const pump=()=>{while(active<limit&&queue.length){
    for(let i=queue.length-1;i>=0;i--)if(!queue[i].current()){queue[i].resolve(false);queue.splice(i,1);}
    if(!queue.length)break;
    let index=queue.findIndex(job=>job.skipped>=4);
    if(index<0){index=0;for(let i=1;i<queue.length;i++)if(queue[i].priority<queue[index].priority)index=i;}
    for(let i=0;i<index;i++)queue[i].skipped++;
    const [job]=queue.splice(index,1);if(!job.current()){job.resolve(false);continue;}
    active++;Promise.resolve().then(()=>job.current()?job.run():false).then(job.resolve,job.reject).finally(()=>{active--;pump();});
  }};
  return (run,current,priority=1)=>new Promise((resolve,reject)=>{queue.push({run,current,resolve,reject,priority,skipped:0});pump();});
}
const readRetainedImage=createOfflineImageReadGate();
let opening;
let active = '';
let activeEpoch = null;
let assetSession = new AbortController();
let illustrationView = 0;
let assetRevision = null;
let observedClearRevision = 0;
const urls = new Map();
const pending = new Map();
const restoring = new Map();
const clearing = new Map();
const passiveMirrors = new Set();

function accountEpoch() { try { return localStorage.getItem(ACCOUNT_EPOCH) || ''; } catch { return null; } }
export { accountEpoch as getOfflineAccountEpoch };
const pointerKey = epoch => epoch ? `${ACTIVE}:${epoch}` : ACTIVE;
const grantKey = (s,epoch) => epoch ? JSON.stringify([epoch,s]) : s;
function pointer(epoch=accountEpoch()) {
  if(epoch===null)return '';
  try { return localStorage.getItem(pointerKey(epoch)) || ''; } catch { return ''; }
}
function scope(snapshot) { return snapshot?.userId ? JSON.stringify([String(snapshot.userId), Number(snapshot.accessVersion) || 1]) : ''; }
function validScope() {
  const epoch = active && accountEpoch();
  return active && activeEpoch===epoch && active===pointer(epoch) ? active : '';
}
function database() {
  if (!globalThis.indexedDB) return Promise.reject(new Error('브라우저 저장소를 사용할 수 없습니다.'));
  if (!opening) opening = new Promise((resolve, reject) => {
    let expired=false;
    const request = indexedDB.open(DB, 2);
    const timer = setTimeout(() => {expired=true;reject(new Error('브라우저 저장소가 잠겨 있습니다.'));}, 5000);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ['json','images','grants']) {
        if(db.objectStoreNames.contains(name))continue;
        const store = db.createObjectStore(name, { keyPath:'id' });
        store.createIndex('scope','scope');
      }
      if(!db.objectStoreNames.contains('budgets'))db.createObjectStore('budgets',{keyPath:'id'});
      for(const name of ['json','images']) {
        let bytes=0,count=0;
        const cursor=request.transaction.objectStore(name).openCursor();
        cursor.onsuccess=()=>{const row=cursor.result;if(row){bytes+=row.value.bytes||0;count++;row.continue();}else request.transaction.objectStore('budgets').put({id:name,bytes,count});};
      }
    };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
    request.onblocked = () => { expired=true;clearTimeout(timer); reject(new Error('다른 탭이 브라우저 저장소를 사용 중입니다.')); };
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      if(expired){db.close();return;}
      db.onversionchange = () => { db.close(); opening = null; };
      resolve(db);
    };
  }).catch(error => { opening = null; throw error; });
  return opening;
}
async function transact(name, mode, run) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    let value;
    tx.oncomplete = () => resolve(value);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('브라우저 저장에 실패했습니다.'));
    try { const request = run(tx.objectStore(name)); request.onsuccess = () => { value = request.result; }; }
    catch (error) { tx.abort(); reject(error); }
  });
}
const key = (s, url) => `${s}\n${url}`;
const clearKey = s => `clear:${s}`;
const assetAbort = () => new DOMException('오프라인 캐시 정리 또는 계정 변경으로 저장을 중단했습니다.','AbortError');
function resetAssetSession() {
  assetSession.abort(assetAbort());
  assetSession = new AbortController();
  assetRevision = null;
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
  pending.clear();
  restoring.clear();
  passiveMirrors.clear();
}
function activate(s,epoch=null) {
  if (s !== active || epoch !== activeEpoch) {
    resetAssetSession();
    observedClearRevision = 0;
  }
  active = s;
  activeEpoch = epoch;
}
export function getOfflineAssetSessionSignal() { return assetSession.signal; }
function readStoredAssetRevision(scope) {
  return transact('budgets','readonly',store=>store.get(clearKey(scope))).then(row=>row?.revision || 0);
}

function readAssetRevision(s) {
  if (!assetRevision) {
    const state = { value:null };
    state.promise = readStoredAssetRevision(s).then(revision=>{
      state.value = revision;
      if (assetRevision===state) observedClearRevision = Math.max(observedClearRevision,state.value);
      return state.value;
    }).catch(error=>{
      if (assetRevision===state) assetRevision = null;
      throw error;
    });
    assetRevision = state;
  }
  return assetRevision.promise;
}

export async function captureOfflineAssetCheckpoint() {
  const scope=validScope(),signal=assetSession.signal;
  if(!scope)throw new Error('오프라인 계정 정보를 확인할 수 없습니다.');
  if(clearing.has(scope))throw assetAbort();
  const revision=await readAssetRevision(scope);
  assertAssetScope(scope,signal);
  return {scope,signal,revision};
}

export async function verifyOfflineAssetCheckpoint({scope,signal,revision}) {
  assertAssetScope(scope,signal);
  // The event can arrive late or be suppressed. Read the durable generation
  // instead of reusing the snapshot that guarded this preparation's writes.
  const storedRevision=await readStoredAssetRevision(scope);
  assertAssetScope(scope,signal);
  if(storedRevision===revision)return;
  observedClearRevision=storedRevision;
  resetAssetSession();
  throw signal.reason;
}

globalThis.addEventListener?.('storage',event=>{
  if (active && (event.key===ACCOUNT_EPOCH || event.key===pointerKey(activeEpoch) || event.key===null) && !validScope()) activate('');
  if (event.key!==CLEAR_EVENT || !event.newValue || !active) return;
  let message;
  try { message=JSON.parse(event.newValue); } catch { return; }
  const {scope:s,revision} = message || {};
  if (s!==active || !Number.isSafeInteger(revision) || revision<=observedClearRevision) return;
  observedClearRevision = revision;
  if (assetRevision?.value!==revision) resetAssetSession();
});
function accountRevision(marker) { return marker?.revision || 0; }

async function accountTransaction(mode,work) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('grants',mode), store=tx.objectStore('grants');
    let value;
    tx.oncomplete=()=>resolve(value);
    tx.onabort=()=>reject(tx.error || new Error('오프라인 계정 정보를 저장하지 못했습니다.'));
    const marker=store.get(ACCOUNT_REVISION);
    marker.onsuccess=()=>work(store,marker.result,result=>{value=result;});
  });
}

export function captureOfflineAccountWrite() {
  const epoch=accountEpoch();
  const revision=epoch===null ? Promise.resolve(null) :
    transact('grants','readonly',store=>store.get(ACCOUNT_REVISION)).then(accountRevision,()=>null);
  return {epoch,revision};
}

export function invalidateOfflineAccount() {
  const epoch=accountEpoch(), previous=pointer(epoch);
  const fresh=globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  try { localStorage.removeItem(pointerKey(epoch));localStorage.setItem(ACCOUNT_EPOCH,fresh); } catch {}
  const next=accountEpoch();
  activate('');
  return accountTransaction('readwrite',(store,marker)=>{
    if(accountEpoch()!==next)return;
    const saved=marker?.epoch===epoch ? marker.scope || previous : previous;
    if(saved)store.delete(grantKey(saved,epoch));
    store.put({id:ACCOUNT_REVISION,revision:accountRevision(marker)+1,epoch:next,scope:''});
  }).catch(()=>{});
}
export async function saveOfflineAccount(snapshot,token=captureOfflineAccountWrite()) {
  const s = scope(snapshot);
  if (!s || snapshot?.isOwner === true || snapshot?.role === 'owner') return;
  const {epoch}=token, revision=await token.revision;
  if (revision===null || epoch===null || accountEpoch()!==epoch) return;
  const saved=await accountTransaction('readwrite',(store,marker,finish)=>{
    if(accountEpoch()!==epoch || accountRevision(marker)!==revision)return;
    const old=marker?.epoch===epoch ? marker.scope || pointer(epoch) : pointer(epoch);
    const next=revision+(old && old!==s ? 1 : 0);
    if(old && old!==s)store.delete(grantKey(old,epoch));
    store.put({id:grantKey(s,epoch),scope:s,revision:next,data:snapshot});
    store.put({id:ACCOUNT_REVISION,revision:next,epoch,scope:s});
    finish(true);
  });
  if (!saved || accountEpoch()!==epoch) return;
  // Each epoch has a separate pointer. A cross-tab revoke cannot be undone
  // by a stale write arriving between the final check and the storage write.
  localStorage.setItem(pointerKey(epoch),s);
  if(accountEpoch()===epoch)activate(s,epoch);
}
export async function restoreOfflineAccount() {
  const epoch=accountEpoch(), s=pointer(epoch);
  if (!s) return null;
  const saved=await accountTransaction('readonly',(store,marker,finish)=>{
    if(marker && (marker.epoch!==epoch || marker.scope!==s))return;
    const request=store.get(grantKey(s,epoch));
    request.onsuccess=()=>{
      if(accountRevision(request.result)===accountRevision(marker))finish(request.result);
    };
  });
  if (!saved?.data?.userId || accountEpoch()!==epoch || pointer(epoch)!==s) return null;
  activate(s,epoch);
  return {...saved.data, offlineRestored:true};
}
export function offlineFallbackAllowed(error, signal) {
  return !signal?.aborted && error?.name !== 'AbortError'
    && (error?.name === 'TypeError' || error?.code === 'REQUEST_TIMEOUT' || Number(error?.status) >= 500);
}
function jsonPath(path) {
  try {
    const url = new URL(path, globalThis.location?.origin || 'https://reader.invalid');
    if (url.origin !== globalThis.location?.origin) return '';
    if (!/^\/api\/novels\/[^/]+\/(?:meta|episodes|chapters|block-manifest)$/.test(url.pathname)
        && !/^\/api\/novels\/[^/]+\/episodes\/[^/]+\/block-manifest$/.test(url.pathname)) return '';
    url.searchParams.delete('_'); url.searchParams.delete('_page'); url.searchParams.sort();
    return url.pathname+url.search;
  } catch { return ''; }
}
export async function saveOfflineJson(path, data) {
  const s = validScope(), url = jsonPath(path);
  if (!s || !url || clearing.has(s)) return false;
  const signal = assetSession.signal;
  const bytes = JSON.stringify(data).length * 2;
  if (bytes > 8 * 1024 * 1024) return false;
  try {
    const revision = await readAssetRevision(s);
    await putBounded('json',{id:key(s,url),scope:s,data,bytes,at:Date.now()},32*1024*1024,512,signal,revision);
  } catch (error) { if (signal.aborted || error?.name==='AbortError') return false; throw error; }
  return !signal.aborted && validScope()===s;
}
async function putBounded(name,record,maxBytes,maxCount,signal,revision) {
  const db=await database();
  if(signal.aborted)throw signal.reason;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([name,'budgets'],'readwrite'),store=tx.objectStore(name),budgets=tx.objectStore('budgets');
    let failure;
    const abort=()=>{try{tx.abort();}catch{}};
    const cleanup=()=>signal.removeEventListener('abort',abort);
    signal.addEventListener('abort',abort,{once:true});
    tx.oncomplete=()=>{cleanup();resolve();};
    tx.onabort=()=>{cleanup();reject(signal.aborted?signal.reason:failure||tx.error||new Error('브라우저 저장에 실패했습니다.'));};
    const previous=store.get(record.id),budget=budgets.get(name),cleared=budgets.get(clearKey(record.scope));
    let ready=0;
    function commit(){
      if(++ready!==3)return;
      const currentRevision = cleared.result?.revision || 0;
      // The generation check and write share the same transaction as cache
      // clearing, including tabs that have not received its notification.
      if(currentRevision!==revision){
        failure=assetAbort();
        tx.abort();
        if(validScope()===record.scope && assetRevision?.value===revision){
          observedClearRevision=currentRevision;
          resetAssetSession();
        }
        return;
      }
      const old=previous.result,usage=budget.result||{bytes:0,count:0};
      const bytes=usage.bytes-(old?.bytes||0)+record.bytes,count=usage.count+(old?0:1);
      if(bytes>maxBytes||count>maxCount){failure=new Error('오프라인 저장 한도에 도달했습니다. 캐시를 정리한 뒤 다시 시도해 주세요.');tx.abort();return;}
      if(validScope()!==record.scope){tx.abort();return;}
      store.put(record);budgets.put({id:name,bytes,count});
    }
    previous.onsuccess=commit;budget.onsuccess=commit;cleared.onsuccess=commit;
  });
}
export async function readOfflineJson(path) {
  const s = validScope(), url = jsonPath(path);
  if (!s || !url || clearing.has(s)) return null;
  const signal = assetSession.signal;
  const row = await transact('json','readonly',store=>store.get(key(s,url)));
  return !signal.aborted && validScope()===s ? row?.data || null : null;
}
export function canonicalIllustration(src,{original=false}={}) {
  try {
    const url = new URL(src,globalThis.location?.origin || 'https://reader.invalid');
    if (url.origin !== globalThis.location?.origin || !/^\/api\/novels\/[^/]+\/illustrations\/(?:0|[1-9]\d{0,5})$/.test(url.pathname)) return '';
    if(['thumbnail','comic-preview'].includes(url.searchParams.get('format')))return '';
    // Widths share a full-resolution result. Keep display and original entries separate.
    if (original || url.searchParams.get('w')==='original' || url.searchParams.get('format')!=='display') url.searchParams.delete('format');
    url.searchParams.delete('w'); url.searchParams.delete('v'); url.searchParams.sort();
    return url.pathname+url.search;
  } catch { return ''; }
}
export function offlineIllustrationUrl(src) {
  const s = validScope(), url = canonicalIllustration(src);
  return s && url ? urls.get(key(s,url)) || '' : '';
}
// Release the previous work's runtime URLs after the reader commits a new work.
export function retainOfflineIllustrationsForNovel(novelId) {
  illustrationView++;
  const scope=validScope();
  const prefix=scope && novelId ? key(scope,'/api/novels/'+encodeURIComponent(String(novelId))+'/illustrations/') : '';
  for(const [id,url] of urls){
    if(prefix && id.startsWith(prefix))continue;
    URL.revokeObjectURL(url);
    urls.delete(id);
  }
  // In-progress reads must not recreate URLs for the work just released.
  for(const id of restoring.keys()){
    if(!prefix || !id.startsWith(prefix))restoring.delete(id);
  }
}

export async function restoreOfflineIllustrationUrl(src,{allowOriginalFallback=false}={}) {
  const scope=validScope(),url=canonicalIllustration(src);
  if(!scope || !url)return '';
  const session=assetSession.signal;
  const view=illustrationView;
  const original=allowOriginalFallback ? canonicalIllustration(src,{original:true}) : url;
  for(const candidate of original===url ? [url] : [url,original]){
    await cachedImage(candidate,scope).catch(()=>false);
    if(session.aborted || validScope()!==scope || view!==illustrationView)return '';
    const stored=urls.get(key(scope,candidate));
    if(stored)return stored;
  }
  return '';
}

async function cachedImage(url,s,retainUrl=true) {
  if(clearing.has(s))return false;
  const id=key(s,url);
  if(retainUrl&&urls.has(id))return true;
  if(!retainUrl){const exists=await transact('images','readonly',store=>store.getKey?store.getKey(id):store.get(id));return validScope()===s&&!!exists;}
  let task=restoring.get(id);
  if(!task){
    const current=()=>validScope()===s&&restoring.get(id)===task;
    task=readRetainedImage(()=>transact('images','readonly',store=>store.get(id)),()=>!task?validScope()===s:current()).then(row=>{
      if(validScope()!==s || restoring.get(id)!==task || !row?.blob?.size)return false;
      if(!urls.has(id))urls.set(id,URL.createObjectURL(row.blob));
      return true;
    }).finally(()=>{if(restoring.get(id)===task)restoring.delete(id);});
    restoring.set(id,task);
  }
  return task;
}
export async function hydrateOfflineIllustrations(payload,{signal}={}) {
  if(signal?.aborted)throw signal.reason;
  const scope=validScope();
  if(!scope || !payload?.illustrations?.length)return payload;
  const session=assetSession.signal,view=illustrationView;
  const candidates=[...new Set(payload.illustrations.map(image=>canonicalIllustration(image.src)).filter(Boolean))];
  let next=0;
  const current=()=>!signal?.aborted&&!session.aborted&&view===illustrationView&&validScope()===scope;
  await Promise.all(Array.from({length:Math.min(IMAGE_HYDRATION_CONCURRENCY,candidates.length)},async()=>{
    while(next<candidates.length&&current()){
      const url=candidates[next++];
      if(!urls.has(key(scope,url)))await cachedImage(url,scope).catch(()=>false);
    }
  }));
  if(signal?.aborted)throw signal.reason;
  return payload;
}

async function readIllustrationBlob(response,type) {
  const tooLarge=()=>new Error('삽화 한 장의 저장 한도(32 MB)를 초과했습니다.');
  if(!response.headers.get('Content-Encoding') && Number(response.headers.get('Content-Length'))>IMAGE_LIMIT){
    await response.body?.cancel().catch(()=>{});
    throw tooLarge();
  }
  const reader=response.body?.getReader();
  const chunks=[];
  let bytes=0;
  if(reader){
    try {
      for (;;) {
        const {done,value}=await reader.read();
        if(done)break;
        bytes+=value.byteLength;
        if(bytes>IMAGE_LIMIT)throw tooLarge();
        chunks.push(value);
      }
    } catch(error) {
      await reader.cancel().catch(()=>{});
      throw error;
    } finally { reader.releaseLock(); }
  }
  if(!bytes)throw new Error('삽화 데이터가 비어 있습니다. 온라인에서 다시 준비해 주세요.');
  return new Blob(chunks,{type});
}

function illustrationUnavailable() {
  return new Error('삽화를 저장하지 못했습니다. 온라인에서 다시 준비해 주세요.');
}

function assertAssetScope(scope,session,signal) {
  if(signal?.aborted)throw signal.reason;
  if(session.aborted || validScope()!==scope)throw assetAbort();
}

async function fetchIllustrationResponse(url,signal,cacheOnly) {
  let response;
  try {
    response=await fetch(url,{credentials:'same-origin',signal,cache:cacheOnly?'only-if-cached':'force-cache',mode:'same-origin'});
  } catch(error) {
    if(cacheOnly && !signal.aborted && error?.name==='TypeError')return null;
    throw error;
  }
  const type=response.headers.get('Content-Type')||'';
  if(response.ok && /^image\/(?:png|jpeg|webp|gif|avif)(?:;|$)/i.test(type))return {response,type};
  await response.body?.cancel().catch(()=>{});
  if(cacheOnly)return null;
  throw illustrationUnavailable();
}

function startIllustrationTask(id,url,scope,session,cacheSource) {
  const controller=new AbortController();
  const signal=controller.signal;
  const task={controller,waiters:0,downloaders:0,networkStarted:false,promise:null};
  const abortForSession=()=>controller.abort(session.reason);
  session.addEventListener('abort',abortForSession,{once:true});
  task.promise=(async()=>{
    const [cached,revision]=await Promise.all([cachedImage(url,scope,false),readAssetRevision(scope)]);
    assertAssetScope(scope,session,signal);
    if(cached)return true;
    let image=cacheSource ? await fetchIllustrationResponse(cacheSource,signal,true) : null;
    if(!image){
      assertAssetScope(scope,session,signal);
      if(!task.downloaders)return false;
      task.networkStarted=true;
      image=await fetchIllustrationResponse(url+(url.includes('?')?'&':'?')+'w=original',signal,false);
    }
    const blob=await readIllustrationBlob(image.response,image.type);
    assertAssetScope(scope,session,signal);
    await putBounded('images',{id,scope,blob,bytes:blob.size,at:Date.now()},LIMIT,2048,signal,revision);
    return true;
  })().finally(()=>{
    session.removeEventListener('abort',abortForSession);
    if(pending.get(id)===task)pending.delete(id);
  });
  pending.set(id,task);
  return task;
}

async function waitForIllustrationTask(id,task,signal,cacheOnly) {
  task.waiters++;
  if(!cacheOnly)task.downloaders++;
  let abort;
  try {
    if(!signal)return await task.promise;
    return await new Promise((resolve,reject)=>{
      abort=()=>reject(signal.reason);
      signal.addEventListener('abort',abort,{once:true});
      task.promise.then(resolve,reject);
    });
  } finally {
    if(abort)signal.removeEventListener('abort',abort);
    if(!cacheOnly)task.downloaders--;
    task.waiters--;
    if(pending.get(id)===task && (task.waiters===0 || task.networkStarted && task.downloaders===0)){
      pending.delete(id);
      task.controller.abort();
    }
  }
}

export async function storeOfflineIllustration(src,{signal,cacheOnly=false,retainUrl=true}={}) {
  const scope=validScope(),url=canonicalIllustration(src,{original:!cacheOnly});
  if(!scope || !url)throw new Error('오프라인 계정 정보를 확인할 수 없습니다.');
  if(clearing.has(scope))throw new DOMException('오프라인 캐시를 정리하고 있습니다.','AbortError');
  const session=assetSession.signal,id=key(scope,url);
  assertAssetScope(scope,session,signal);
  if(retainUrl && urls.has(id))return true;
  const cacheSource=cacheOnly ? new URL(src,location.origin).href : '';
  const task=pending.get(id) || startIllustrationTask(id,url,scope,session,cacheSource);
  const saved=await waitForIllustrationTask(id,task,signal,cacheOnly);
  assertAssetScope(scope,session,signal);
  if(!saved)throw illustrationUnavailable();
  if(retainUrl && !await cachedImage(url,scope))throw illustrationUnavailable();
  assertAssetScope(scope,session,signal);
  return true;
}

export async function prepareOfflineIllustrations(payload,options={}) {
  const urlsToStore=new Set();
  for(const image of payload?.illustrations || []){
    const url=canonicalIllustration(image?.src);
    if(!url)throw new Error('삽화 주소를 확인할 수 없어 이 구간을 저장하지 못했습니다.');
    urlsToStore.add(url);
  }
  for(const url of urlsToStore)await storeOfflineIllustration(url,{...options,retainUrl:false});
  return urlsToStore.size;
}
export function mirrorLoadedIllustration(image) {
  const src=image?.dataset?.readerImageSource;
  if (!src || image.dataset.readerImagePreview==='1' || String(image.currentSrc || image.src || '').startsWith('blob:')) return;
  const scope=validScope(),url=canonicalIllustration(src);
  if(!scope||!url)return;
  const id=key(scope,url);
  if(urls.has(id)||passiveMirrors.has(id))return;
  const session=assetSession.signal;
  passiveMirrors.add(id);
  // This reuses the exact displayed HTTP-cache entry and never downloads a second variant.
  // Page projections can emit load again for the same asset. Once saved, there
  // is no need to check IndexedDB again until the account/cache session resets.
  return storeOfflineIllustration(src,{cacheOnly:true,retainUrl:false}).catch(()=>{
    if(session===assetSession.signal)passiveMirrors.delete(id);
  });
}
// Capture also covers paged-view clones without installing per-frame observers.
globalThis.document?.addEventListener?.('load',event=>{
  if(event.target?.tagName==='IMG') mirrorLoadedIllustration(event.target);
},true);
export async function clearOfflineAssets() {
  const s=validScope(); if(!s)return;
  if(clearing.has(s))return clearing.get(s);
  resetAssetSession();
  const task=database().then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction(['images','json','budgets'],'readwrite'),budgets=tx.objectStore('budgets');
    let revision;
    tx.oncomplete=()=>resolve(revision);
    tx.onerror=tx.onabort=()=>reject(tx.error);
    const marker=budgets.get(clearKey(s));
    marker.onsuccess=()=>{
      revision=(marker.result?.revision||0)+1;
      budgets.put({id:clearKey(s),revision});
    };
    for(const name of ['images','json']){
      const store=tx.objectStore(name), budget=budgets.get(name);
      budget.onsuccess=()=>{
        let bytes=0,count=0;
        const request=store.index('scope').openCursor(IDBKeyRange.only(s));
        request.onsuccess=()=>{const cursor=request.result;if(cursor){bytes+=cursor.value.bytes||0;count++;cursor.delete();cursor.continue();}else{
          const old=budget.result||{bytes:0,count:0};budgets.put({id:name,bytes:Math.max(0,old.bytes-bytes),count:Math.max(0,old.count-count)});
        }};
      };
    }
  })).then(revision=>{
    if(active===s)observedClearRevision=Math.max(observedClearRevision,revision);
    // Notify visible tabs promptly. A blocked or delayed notification cannot
    // make an older write pass the IndexedDB generation check.
    try { localStorage.setItem(CLEAR_EVENT,JSON.stringify({scope:s,revision})); } catch {}
  }).finally(()=>clearing.delete(s));
  clearing.set(s,task);
  return task;
}
