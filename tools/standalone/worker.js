'use strict';
const BASE=__BASE_JSON__, REVISION=__REVISION_JSON__, FILES=__FILES_JSON__;
const PREFIX='munloom-standalone:'+BASE+':', CACHE=PREFIX+REVISION;
const keys=new Map(Object.entries(FILES).map(([name,hash])=>[BASE+name,hash]));
const urlFor=path=>new URL(path,self.location.origin).href;
async function checked(path,hash){
  const response=await fetch(urlFor(path),{cache:'reload',credentials:'omit',redirect:'error'});
  if(!response.ok)throw new Error('Asset unavailable: '+path);
  const bytes=await response.clone().arrayBuffer();
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(actual!==hash)throw new Error('Asset integrity mismatch: '+path);
  return response;
}
// The previous active worker remains in control until all its tabs close.
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE),entries=[...keys];let i=0;
  try{await Promise.allSettled(Array.from({length:6},async()=>{while(i<entries.length){const [path,hash]=entries[i++];await cache.put(urlFor(path),await checked(path,hash));}})).then(results=>{const bad=results.find(r=>r.status==='rejected');if(bad)throw bad.reason;});
  }catch(error){await caches.delete(CACHE);throw error;}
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
    const cache=await caches.open(CACHE),present=new Set((await cache.keys()).map(request=>request.url));let missing=0;
    for(const path of keys.keys())if(!present.has(urlFor(path)))missing++;
    port.postMessage({ok:missing===0,ready:missing===0,missing,build:'rebuild-v1222',revision:REVISION});
  })().catch(error=>port.postMessage({ok:false,ready:false,error:String(error.message)})));
});
