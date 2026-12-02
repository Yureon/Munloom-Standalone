'use strict';
const BASE=__BASE_JSON__, REVISION=__REVISION_JSON__, FILES=__FILES_JSON__;
const PREFIX='munloom-standalone:'+BASE+':', CACHE=PREFIX+REVISION;
const keys=new Map(Object.entries(FILES).map(([name,hash])=>[BASE+name,hash]));
const urlFor=path=>new URL(path,self.location.origin).href;
async function checked(path,hash){
  const response=await fetch(urlFor(path),{cache:'reload',credentials:'omit',redirect:'error'});
  if(!response.ok)throw new Error('Asset unavailable: '+path);
  const bytes=await response.arrayBuffer();
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(actual!==hash)throw new Error('Asset integrity mismatch: '+path);
  const headers=new Headers(response.headers);headers.delete('Content-Encoding');headers.delete('Content-Length');
  return new Response(bytes,{status:response.status,statusText:response.statusText,headers});
}
// Reconstruct verified bodies and serialize CacheStorage writes. Fetch a
// small batch concurrently, but do not depend on response clone streams
// surviving worker-to-cache handoff. Never advertise incomplete installation.
async function missingEntries(cache){
  const present=new Set((await cache.keys()).map(request=>request.url));
  return [...keys].filter(([path])=>!present.has(urlFor(path)));
}
async function fill(cache,entries){
  for(let i=0;i<entries.length;i+=6){
    const batch=entries.slice(i,i+6);
    const responses=await Promise.all(batch.map(([path,hash])=>checked(path,hash)));
    for(let j=0;j<batch.length;j++)await cache.put(urlFor(batch[j][0]),responses[j]);
  }
  return (await missingEntries(cache)).length;
}
let repair=null;
async function prepare(cache){
  if(repair)return repair;
  repair=(async()=>fill(cache,await missingEntries(cache)))().finally(()=>{repair=null;});
  return repair;
}
// The previous active worker remains in control until all its tabs close.
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  try{if(await fill(cache,[...keys]))throw Error('Incomplete asset cache after installation');}
  catch(error){await caches.delete(CACHE);throw error;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name!==CACHE)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith(BASE))return;
  if(event.request.method!=='GET')return;
  const path=url.pathname===BASE?BASE+'index.html':url.pathname,hash=keys.get(path);
  if(!hash)return; // never intercept other applications or unknown API routes
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE),hit=await cache.match(urlFor(path));
    if(hit)return hit;
    // Repair an evicted entry only if bytes match the active release.
    try{const fresh=await checked(path,hash);await cache.put(urlFor(path),fresh.clone());return fresh;}
    catch{return new Response('Offline asset unavailable; reconnect to repair or reopen after update.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});}
  })());
});
self.addEventListener('message',event=>{
  const type=event.data?.type,port=event.ports?.[0];
  if(!port||!['TXT_READER_PREPARE_LOCAL_APP','TXT_READER_LOCAL_APP_STATUS','TXT_READER_PREPARE_OFFLINE'].includes(type))return;
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    let missing=(await missingEntries(cache)).length;
    if(missing&&type!=='TXT_READER_LOCAL_APP_STATUS')missing=await prepare(cache);
    port.postMessage({ok:missing===0,ready:missing===0,missing,build:'rebuild-v1222',revision:REVISION});
  })().catch(error=>port.postMessage({ok:false,ready:false,error:String(error.message)})));
});
