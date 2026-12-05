'use strict';
const BASE=__BASE_JSON__, REVISION=__REVISION_JSON__, FILES=__FILES_JSON__;
const PREFIX='munloom-standalone:'+BASE+':', CACHE=PREFIX+REVISION;
const keys=new Map(Object.entries(FILES).map(([name,hash])=>[BASE+name,hash]));
const urlFor=path=>new URL(path,self.location.origin).href;
const recordKey=path=>REVISION+':'+path;
const DB_NAME='munloom-standalone-assets-v1:'+BASE;
let installPhase='initial',installPath='';
class CacheFailure extends Error{}
async function report(phase,reason=''){
  // Only static path and stage diagnostics, never request headers or queries.
  try{for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
    if(new URL(client.url).pathname.startsWith(BASE))client.postMessage({type:'MUNLOOM_STATIC_INSTALL',revision:REVISION,phase,reason,path:installPath});
  }}catch{}
}
async function checked(path,hash){
  const response=await fetch(urlFor(path),{cache:'reload',credentials:'omit',redirect:'error'});
  return verifyResponse(response,path,hash);
}
async function verifyResponse(response,path,hash){
  if(!response.ok)throw new Error('Asset unavailable: '+path);
  const bytes=await response.arrayBuffer();
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(actual!==hash)throw new Error('Asset integrity mismatch: '+path);
  const headers=new Headers(response.headers);headers.delete('Content-Encoding');headers.delete('Content-Length');
  return new Response(bytes,{status:response.status,statusText:response.statusText,headers});
}
async function cacheOpen(){try{return await caches.open(CACHE);}catch(e){throw new CacheFailure('Cache open failed: '+e.name);}}
async function missingEntries(cache){
  try{
    const present=new Set((await cache.keys()).map(request=>request.url));
    const missing=[...keys].filter(([path])=>!present.has(urlFor(path))),absent=[];
    // Some implementations may enumerate incorrectly. Check the actual
    // retrieval path before deciding storage is incomplete.
    for(let i=0;i<missing.length;i+=16){
      const batch=missing.slice(i,i+16),hits=await Promise.all(batch.map(([path])=>cache.match(urlFor(path))));
      for(let j=0;j<batch.length;j++)if(!hits[j])absent.push(batch[j]);
    }
    return absent;
  }catch(e){throw new CacheFailure('Cache read failed: '+e.name);}
}
// Reuse only assets from this deployment whose bytes match the new manifest.
// HTML is always fetched so a new deployment's document policy is retained.
// Never open arbitrary caches, or mutate the previous active release.
async function previousCaches(){
  try{const names=(await caches.keys()).filter(name=>name.startsWith(PREFIX)&&name!==CACHE&&/^[a-f0-9]{24}$/.test(name.slice(PREFIX.length))).slice(-2).reverse();
    return await Promise.all(names.map(name=>caches.open(name).catch(()=>null)));
  }catch{return [];}
}
async function installAsset(path,hash,previous){
  if(!path.endsWith('.html'))for(const cache of previous){
    try{const hit=await cache?.match(urlFor(path));if(hit)return await verifyResponse(hit,path,hash);}catch{/* stale or corrupt bytes: fetch verified replacement */}
  }
  return checked(path,hash);
}
async function fill(cache,entries,previous=[]){
  for(let i=0;i<entries.length;i+=6){
    const batch=entries.slice(i,i+6),responses=await Promise.all(batch.map(([path,hash])=>installAsset(path,hash,previous)));
    for(let j=0;j<batch.length;j++){
      const path=batch[j][0];installPath=path;
      try{
        await cache.put(urlFor(path),responses[j]);
        // Check the first actual write, so a silent storage failure does not
        // download the full release twice before selecting the fallback.
        if(i===0&&j===0&&!await cache.match(urlFor(path)))throw Error('Stored asset missing');
      }catch(e){throw new CacheFailure('Cache write failed: '+String(e.message||e.name).slice(0,100));}
    }
  }
  return (await missingEntries(cache)).length;
}
// Persistent alternate static store for browsers where CacheStorage writes
// are unavailable or silently lost. Never store novels, tokens or API data.
let database;
function openDatabase(){
  if(!globalThis.indexedDB)return Promise.reject(Error('IndexedDB unavailable'));
  if(!database)database=new Promise((resolve,reject)=>{
    const r=indexedDB.open(DB_NAME,1);
    r.onupgradeneeded=()=>r.result.createObjectStore('assets',{keyPath:'key'});
    r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();database=null;};resolve(db);};
    r.onerror=()=>reject(r.error||Error('Static database open failed'));
  }).catch(e=>{database=null;throw e;});
  return database;
}
async function transaction(mode,work){
  const db=await openDatabase();return new Promise((resolve,reject)=>{
    const tx=db.transaction('assets',mode),store=tx.objectStore('assets');let result;
    tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Static database transaction failed'));
    try{work(store,value=>{result=value;});}catch(e){tx.abort();reject(e);}
  });
}
async function fallbackKeys(){return transaction('readonly',(store,done)=>{const r=store.getAllKeys();r.onsuccess=()=>done(new Set(r.result));});}
async function fallbackMissing(){const present=await fallbackKeys();return [...keys].filter(([path])=>!present.has(recordKey(path)));}
async function fallbackRead(path){
  const row=await transaction('readonly',(store,done)=>{const r=store.get(recordKey(path));r.onsuccess=()=>done(r.result);});
  if(!row||row.hash!==keys.get(path))return null;
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',row.bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  return actual===row.hash?new Response(row.bytes,{status:row.status,headers:row.headers}):null;
}
async function fallbackPut(entries,responses){
  const rows=await Promise.all(entries.map(async([path,hash],i)=>({key:recordKey(path),hash,bytes:await responses[i].arrayBuffer(),status:responses[i].status,headers:[...responses[i].headers]})));
  await transaction('readwrite',store=>{for(const row of rows)store.put(row);});
}
async function fallbackFill(entries){
  for(let i=0;i<entries.length;i+=6){const batch=entries.slice(i,i+6);installPath=batch[0][0];await fallbackPut(batch,await Promise.all(batch.map(([path,hash])=>checked(path,hash))));}
  return (await fallbackMissing()).length;
}
async function cleanFallback(keepCurrent){
  if(!globalThis.indexedDB)return;
  await transaction('readwrite',store=>{const r=store.getAllKeys();r.onsuccess=()=>{for(const key of r.result)if(String(key).startsWith(REVISION+':')!==keepCurrent)store.delete(key);};});
}
let repair=null;
async function status(){
  let cache=null,missing=[...keys];
  try{cache=await cacheOpen();missing=await missingEntries(cache);if(!missing.length)return {cache,missing,backend:'cache'};}catch(e){if(!(e instanceof CacheFailure))throw e;}
  if(globalThis.indexedDB){try{const absent=await fallbackMissing();if(!absent.length)return {cache,missing:absent,backend:'indexeddb'};}catch{}}
  return {cache,missing,backend:'incomplete'};
}
async function prepare(){
  if(repair)return repair;
  repair=(async()=>{
    const state=await status();if(!state.missing.length)return state;
    try{if(!state.cache)throw new CacheFailure('Cache unavailable');if(await fill(state.cache,state.missing))throw new CacheFailure('Incomplete asset cache');return {missing:[],backend:'cache'};}
    catch(e){if(!(e instanceof CacheFailure))throw e;await report('fallback',e.message);if(await fallbackFill(await fallbackMissing()))throw Error('Incomplete static database');return {missing:[],backend:'indexeddb'};}
  })().finally(()=>{repair=null;});
  return repair;
}
// The previous active worker remains in control until all its tabs close.
self.addEventListener('install',event=>event.waitUntil((async()=>{
  try{
    installPhase='cache';await report(installPhase);
    try{const cache=await cacheOpen();if(await fill(cache,[...keys],await previousCaches()))throw new CacheFailure('Incomplete asset cache after installation');}
    catch(e){if(!(e instanceof CacheFailure))throw e;installPhase='indexeddb';await report(installPhase,e.message);if(await fallbackFill([...keys]))throw Error('Incomplete static database after installation');}
    await report('verified',installPhase);
  }catch(error){await report('failed',installPhase+': '+String(error.message||error).slice(0,180));try{await caches.delete(CACHE);}catch{}try{await cleanFallback(false);}catch{}throw error;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  try{for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name!==CACHE)await caches.delete(name);}catch{}
  // Cache storage remains the fast path; clean only this deployment's older
  // fallback releases, after activation is safe. A cleanup failure is nonfatal.
  try{await cleanFallback(true);}catch{}
  await self.clients.claim();
})()));
// A stale worker must never serve a new release's unchecked modules. On a
// failed repair, request an update (throttled per worker process). The user
// can explicitly unregister through an independent network recovery page.
let lastUpdateAttempt=0,updatePending=null;
function requestStaticUpdate(){
  if(updatePending)return updatePending;
  if(!self.registration?.update||Date.now()-lastUpdateAttempt<60000)return Promise.resolve();
  lastUpdateAttempt=Date.now();
  updatePending=Promise.resolve().then(()=>self.registration.update()).catch(()=>{}).finally(()=>{updatePending=null;});
  return updatePending;
}
function unavailable(navigation){
  const headers={'Cache-Control':'no-store','Content-Type':navigation?'text/html; charset=utf-8':'text/plain; charset=utf-8'};
  if(!navigation)return new Response('Offline asset unavailable; reconnect to repair or reopen after update.',{status:503,headers});
  headers['Content-Security-Policy']="default-src 'none'; base-uri 'none'; form-action 'none'";
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Munloom unavailable</title><h1>Munloom update or offline asset unavailable</h1><p>Reconnect and close all Munloom tabs, then reopen. No books or reading records have been removed.</p><p>인터넷 연결 후 모든 Munloom 탭을 닫고 다시 열어 주세요.</p><p><a href="${BASE}repair-static.html">Repair static app / 프로그램 복구</a></p></html>`,{status:503,headers});
}
// A single missing static asset can be requested by multiple tabs or modules.
// Share the verified repair, but return an independent response to each caller.
const pendingAssets=new Map();
async function repairAsset(path,hash,cache){
  if(pendingAssets.has(path))return (await pendingAssets.get(path)).clone();
  const task=(async()=>{
    const fresh=await checked(path,hash);
    try{if(!cache)throw new CacheFailure('Cache unavailable');await cache.put(urlFor(path),fresh.clone());if(!await cache.match(urlFor(path)))throw new CacheFailure('Cache write lost');}
    catch{if(globalThis.indexedDB)try{await fallbackPut([[path,hash]],[fresh.clone()]);}catch{}}
    return fresh;
  })();
  pendingAssets.set(path,task);
  try{return (await task).clone();}finally{if(pendingAssets.get(path)===task)pendingAssets.delete(path);}
}
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith(BASE)||event.request.method!=='GET')return;
  const path=url.pathname===BASE?BASE+'index.html':url.pathname,hash=keys.get(path);
  if(!hash||path===BASE+'repair-static.html'||path===BASE+'repair-static.js')return;
  event.respondWith((async()=>{
    let cache;
    try{cache=await cacheOpen();const hit=await cache.match(urlFor(path));if(hit)return hit;}catch{}
    if(globalThis.indexedDB){try{const hit=await fallbackRead(path);if(hit)return hit;}catch{}}
    try{
      return await repairAsset(path,hash,cache);
    }catch{event.waitUntil(requestStaticUpdate());return unavailable(event.request.mode==='navigate');}
  })());
});
self.addEventListener('message',event=>{
  const type=event.data?.type,port=event.ports?.[0];
  if(!port||!['TXT_READER_PREPARE_LOCAL_APP','TXT_READER_LOCAL_APP_STATUS','TXT_READER_PREPARE_OFFLINE'].includes(type))return;
  event.waitUntil((async()=>{
    let state=await status();if(state.missing.length&&type!=='TXT_READER_LOCAL_APP_STATUS')state=await prepare();
    const missing=state.missing.length;
    port.postMessage({ok:missing===0,ready:missing===0,missing,backend:state.backend,build:'rebuild-v1222',revision:REVISION});
  })().catch(error=>port.postMessage({ok:false,ready:false,error:String(error.message)})));
});
