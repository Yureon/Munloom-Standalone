'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const {generatePwaContentHashes}=require('../generate-pwa-content-hashes');
const root=path.resolve(__dirname,'../..'),pub=path.join(root,'public'),origin='https://reader.test';
const baseline=process.env.TXT_READER_QA_PWA_BASELINE_ROOT;
const current=JSON.parse(fs.readFileSync(path.join(pub,'local-offline-assets.json')));
const oldPub=baseline?path.join(baseline,'public'):null;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const type=relative=>relative.endsWith('.css')?'text/css':relative.endsWith('.html')?'text/html':relative.endsWith('.json')?'application/json':'text/javascript';
const localName=m=>`txt-reader-local-app-${m.build}-${m.revision}`;
const urlOf=input=>new URL(typeof input==='string'?input:input.url||input.href,origin);
function keyOf(input){return urlOf(input).href;}
function response(record){
 if(!record)return undefined;
 const res=new Response(record.bytes,{status:record.status,headers:record.headers});
 if(record.url)Object.defineProperty(res,'url',{value:record.url});
 if(record.type)Object.defineProperty(res,'type',{value:record.type});
 if(record.redirected)Object.defineProperty(res,'redirected',{value:true});
 return res;
}
function storage(){
 const stores=new Map();
 let rejectPut=null;
 function cache(name){
  if(!stores.has(name))stores.set(name,new Map());const records=stores.get(name);
  return {match:async request=>response(records.get(keyOf(request))),
   keys:async()=>[...records.keys()].map(url=>new Request(url)),
   put:async(request,res)=>{if(rejectPut?.(name,keyOf(request)))throw new DOMException('quota','QuotaExceededError');records.set(keyOf(request),{bytes:Buffer.from(await res.arrayBuffer()),status:res.status,headers:[...res.headers],url:res.url,type:res.type,redirected:res.redirected});},
   delete:async request=>records.delete(keyOf(request))};
 }
 return {stores,setReject(fn){rejectPut=fn;},caches:{keys:async()=>[...stores.keys()],open:async name=>cache(name),delete:async name=>stores.delete(name),match:async(request,options={})=>{
  for(const name of options.cacheName?[options.cacheName]:stores.keys()){const found=stores.get(name)?.get(keyOf(request));if(found)return response(found);}return undefined;
 }}};
}
function worker(publicDir,shared){
 const m=JSON.parse(fs.readFileSync(path.join(publicDir,'local-offline-assets.json'))),network=[];let fail=()=>false;
 const listeners=new Map();
 async function fetchMock(input,options){
  const url=urlOf(input);if(options?.signal?.aborted)throw options.signal.reason;
  const relative=url.pathname.replace(/^\/(?:local-assets|asset-revisions)\/[a-f0-9]{12}\//,'/').replace(/^\/service-worker-register\.js$/,'/scripts/service-worker-register.js');
  const filename=path.join(publicDir,relative);assert(fs.existsSync(filename),'Missing fixture '+relative);
  network.push({relative,bytes:fs.statSync(filename).size,br:fs.existsSync(filename+'.br')?fs.statSync(filename+'.br').size:fs.statSync(filename).size});
  if(fail(url))throw Error('injected offline');
  return response({bytes:fs.readFileSync(filename),status:200,url:url.href,type:'basic',headers:{'Content-Type':type(relative)+'; charset=utf-8','Cache-Control':'public, max-age=31536000, immutable','X-TXT-Reader-Build':m.build,'X-TXT-Reader-Asset-Build':m.build,'X-TXT-Reader-Asset-Revision':m.revision}});
 }
 class BrowserRequest extends Request{constructor(input,options){super(typeof input==='string'?new URL(input,origin).href:input,options);}}
 const self={location:{origin},crypto:webcrypto,addEventListener:(event,fn)=>listeners.set(event,fn),clients:{get:async()=>null,matchAll:async()=>[],claim:async()=>{}},skipWaiting:async()=>{}};
 const ctx=vm.createContext({self,caches:shared.caches,Request:BrowserRequest,Response,Headers,URL,URLSearchParams,AbortController,DOMException,TextDecoder,TextEncoder,MessageChannel,setTimeout,clearTimeout,fetch:fetchMock});
 vm.runInContext(fs.readFileSync(path.join(publicDir,'sw.js'),'utf8'),ctx,{filename:'sw.js'});
 const evalIn=code=>vm.runInContext(code,ctx);
 return {m,network,evalIn,ctx,setFail(fn){fail=fn;},prepare:()=>evalIn('prepareLocalApp()'),ready:()=>evalIn('localAppStatus()')};
}
const newUrl=relative=>`/local-assets/${current.revision}${relative}`;
const oldUrl=(m,relative)=>`/local-assets/${m.revision}${relative}`;
const summarize=network=>({requests:network.length,packs:network.filter(x=>x.relative.startsWith('/scripts/offline-packs/')).length,individualAssets:network.filter(x=>/^(?:\/scripts\/|\/styles\/|\/fragments\/)/.test(x.relative)&&!x.relative.startsWith('/scripts/offline-packs/')&&x.relative!=='/scripts/service-worker-register.js').length,rawBytes:network.reduce((n,x)=>n+x.bytes,0),brBytes:network.reduce((n,x)=>n+x.br,0)});
async function verifyCurrent(shared){
 const store=shared.stores.get(localName(current));assert(store);
 const required=current.files.filter(p=>! /\/scripts\/(?:offline-language|language-bootstrap)\//.test(p));
 for(const file of required){const saved=store.get(origin+file);assert(saved,'missing '+file);
  const rel=file.replace(/^\/local-assets\/[a-f0-9]{12}\//,'/').replace(/^\/service-worker-register\.js$/,'/scripts/service-worker-register.js');
  assert.equal(sha(saved.bytes),sha(fs.readFileSync(path.join(pub,rel))),file);
 }
 return required.length;
}
async function main(){
 const manifestStats=generatePwaContentHashes(root,true);assert(manifestStats.assets>0);
 const cold=storage(),coldWorker=worker(pub,cold);assert((await coldWorker.prepare()).ready);assert((await coldWorker.ready()).ready);const required=await verifyCurrent(cold);
 const shared=storage();let old;
 if(oldPub){
  const w=worker(oldPub,shared);assert.equal(w.m.build,'rebuild-v1167');assert((await w.prepare()).ready);assert((await w.ready()).ready);old=w.m;
 }else{
  // Self-contained fallback for CI; direct v1167 gate uses the actual archive.
  old={build:'rebuild-v1167',revision:'0123456789ab'};
  const cache=await shared.caches.open(localName(old));
  for(const file of current.files.filter(p=>p.startsWith('/local-assets/')&&!/\/scripts\/(?:offline-language|language-bootstrap)\//.test(p))){const relative=file.replace(/^\/local-assets\/[a-f0-9]{12}\//,'/');await cache.put(origin+oldUrl(old,relative),new Response(fs.readFileSync(path.join(pub,relative)),{headers:{'Content-Type':type(relative),'Cache-Control':'public, max-age=31536000, immutable','X-TXT-Reader-Asset-Build':old.build,'X-TXT-Reader-Asset-Revision':old.revision}}));}
 }
 const oldStore=shared.stores.get(localName(old));assert(oldStore);
 const oldEntries=oldStore.size,oldHash=sha(Buffer.concat([...oldStore.values()].map(r=>r.bytes)));
 const warm=worker(pub,shared);assert(!(await warm.ready()).ready);
 const rel='/styles/local-library.css';const sample=await warm.evalIn(`reuseHistoricalContent(new URL(${JSON.stringify(newUrl(rel))},self.location.origin))`);assert(sample);assert.equal(sample.headers.get('X-TXT-Reader-Asset-Build'),current.build);assert.equal(sample.headers.get('X-TXT-Reader-Asset-Revision'),current.revision);assert.equal(sample.url,'');assert.equal(sha(Buffer.from(await sample.arrayBuffer())),sha(fs.readFileSync(path.join(pub,rel))));
 // Authorized online module reuse must happen after the build handshake;
 // old/deferred clients may not gain access to current executable bytes.
 const executable='/scripts/rebuild/core/storage.mjs';
 const runtimeUrl=origin+`/asset-revisions/${current.revision}${executable}`;
 warm.ctx.runtimeUrl=runtimeUrl;
 warm.evalIn("setClientBuildStateNow('current-client',{status:'current',build:BUILD,revision:STATIC_ASSET_REVISION})");
 warm.evalIn(`setClientBuildStateNow('old-client',{status:'deferred',build:${JSON.stringify(old.build)},revision:${JSON.stringify(old.revision)}})`);
 const countBefore=warm.network.length;
 let online=await warm.evalIn("cacheFirstStatic(new Request(runtimeUrl),'current-client')");assert.equal(online.status,200);assert.equal(sha(Buffer.from(await online.arrayBuffer())),sha(fs.readFileSync(path.join(pub,executable))));
 online=await warm.evalIn("cacheFirstStatic(new Request(runtimeUrl),'old-client')");assert.equal(online.status,409);
 assert.equal(warm.network.length,countBefore);
 // The legacy cache is unchanged; actual preparation must not need old-revision network requests.
 assert((await warm.prepare()).ready);assert((await warm.ready()).ready);assert.equal(await verifyCurrent(shared),required);
 assert.equal(oldStore.size,oldEntries);assert.equal(sha(Buffer.concat([...oldStore.values()].map(r=>r.bytes))),oldHash);
 const coldStats=summarize(coldWorker.network),warmStats=summarize(warm.network);assert(warmStats.brBytes<coldStats.brBytes);assert(warmStats.packs<coldStats.packs);
 const currentStore=shared.stores.get(localName(current));
 // Hash misses include same-length corruption, wrong MIME, private response,
 // redirected responses, and wrong build/revision headers.
 const oldKey=origin+oldUrl(old,rel),record=oldStore.get(oldKey);assert(record);
 const variants=[{...record,bytes:Buffer.alloc(record.bytes.length,0x61)},{...record,bytes:Buffer.concat([record.bytes,Buffer.from('x')])},
  {...record,headers:[['Content-Type','text/html'],['Cache-Control','public']]},
  {...record,headers:[['Content-Type','text/css'],['Cache-Control','private, no-store']]},
  {...record,redirected:true},
  {...record,headers:[['Content-Type','text/css'],['Cache-Control','public'],['X-TXT-Reader-Asset-Build','rebuild-v1']]}];
 for(const invalid of variants){oldStore.set(oldKey,invalid);assert.equal(await warm.evalIn(`reuseHistoricalContent(new URL(${JSON.stringify(newUrl(rel))},self.location.origin))`),null);}
 oldStore.set(oldKey,record);
 for(const invalid of [oldUrl(old,rel),newUrl(rel)+'?v='+old.build,newUrl(rel)+'?unexpected=1','/local-library.html','/service-worker-register.js','/api/novels','https://other.test'+newUrl(rel)])assert.equal(await warm.evalIn(`reuseHistoricalContent(new URL(${JSON.stringify(invalid)},self.location.origin))`),null);
 // Eviction and interrupted preparation: no false readiness, repair from
 // verified old bytes even without network; old response remains available.
 const target=origin+newUrl(rel);currentStore.delete(target);assert(!(await warm.ready()).ready);warm.setFail(()=>true);
 await warm.evalIn(`(async()=>cacheLocalResource(await caches.open(LOCAL_APP_CACHE),${JSON.stringify(newUrl(rel))}))()`).catch(async e=>{throw e;});
 assert((await warm.ready()).ready);assert.equal(await verifyCurrent(shared),required);
 // Abort or quota error before publication must not make the new asset present.
 currentStore.delete(target);const aborted=new AbortController();aborted.abort();warm.ctx.aborted=aborted;
 await assert.rejects(warm.evalIn(`cacheFirstLocalAsset(new Request(${JSON.stringify(origin+newUrl(rel))},{signal:aborted.signal}))`));assert(!currentStore.has(target));
 shared.setReject((name,key)=>name===localName(current)&&key===target);
 await assert.rejects(warm.evalIn(`(async()=>seedLocalContent(await caches.open(LOCAL_APP_CACHE),[${JSON.stringify(newUrl(rel))}],new Set(),async()=>{}))()`),{name:'QuotaExceededError'});
 assert(!(await warm.ready()).ready);shared.setReject(null);
 console.log(JSON.stringify({pass:'v1175-pwa-content-reuse',directV1167:!!oldPub,manifestStats,required,cold:coldStats,warm:warmStats,legacyEntriesPreserved:oldEntries,negativeCases:variants.length+7,repairOffline:true,abortQuota:true}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
