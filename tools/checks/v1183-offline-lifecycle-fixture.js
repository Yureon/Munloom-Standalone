'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../..'),pub=path.join(root,'public'),origin='https://reader.test';
const current=JSON.parse(fs.readFileSync(path.join(pub,'local-offline-assets.json')));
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
 const m=JSON.parse(fs.readFileSync(path.join(publicDir,'local-offline-assets.json'))),network=[];let fail=()=>false,localClient=false;
 const listeners=new Map();
 async function fetchMock(input,options){
  const url=urlOf(input);if(options?.signal?.aborted)throw options.signal.reason;
  const relative=url.pathname.replace(/^\/(?:local-assets|asset-revisions)\/[a-f0-9]{12}\//,'/').replace(/^\/service-worker-register\.js$/,'/scripts/service-worker-register.js');
  const filename=path.join(publicDir,relative);if(fail(url)) {network.push({relative});throw Error('injected offline');}if(!fs.existsSync(filename))return new Response('missing fixture '+relative,{status:404});
  network.push({relative,bytes:fs.statSync(filename).size,br:fs.existsSync(filename+'.br')?fs.statSync(filename+'.br').size:fs.statSync(filename).size});
  return response({bytes:fs.readFileSync(filename),status:200,url:url.href,type:'basic',headers:{'Content-Type':type(relative)+'; charset=utf-8','Cache-Control':'public, max-age=31536000, immutable','X-TXT-Reader-Build':m.build,'X-TXT-Reader-Asset-Build':m.build,'X-TXT-Reader-Asset-Revision':m.revision}});
 }
 class BrowserRequest extends Request{constructor(input,options){super(typeof input==='string'?new URL(input,origin).href:input,options);}}
 const self={location:{origin},crypto:webcrypto,addEventListener:(event,fn)=>listeners.set(event,fn),clients:{get:async()=>localClient?{url:origin+'/local-library.html'}:null,matchAll:async()=>[],claim:async()=>{}},skipWaiting:async()=>{}};
 const ctx=vm.createContext({self,caches:shared.caches,Request:BrowserRequest,Response,Headers,URL,URLSearchParams,AbortController,DOMException,TextDecoder,TextEncoder,MessageChannel,setTimeout,clearTimeout,fetch:fetchMock});
 vm.runInContext(fs.readFileSync(path.join(publicDir,'sw.js'),'utf8'),ctx,{filename:'sw.js'});
 const evalIn=code=>vm.runInContext(code,ctx);
 async function message(data){let pending,received;listeners.get('message')({data,ports:[{postMessage:v=>{received=v;}}],waitUntil:p=>{pending=Promise.resolve(p);}});await pending;return received;}
 async function install(){let pending;listeners.get('install')({waitUntil:p=>{pending=Promise.resolve(p);}});await pending;}
 async function request(relative,mode='navigate'){let pending;const req=new BrowserRequest(relative);Object.defineProperty(req,'mode',{value:mode});listeners.get('fetch')({request:req,clientId:'local-test',resultingClientId:'local-test',respondWith:p=>{pending=Promise.resolve(p);},waitUntil(){}});assert(pending,'unhandled '+relative);return pending;}
 return {m,network,evalIn,ctx,setFail(fn){fail=fn;},setLocalClient(v){localClient=v;},message,install,request};
}

async function run(){
 const shared=storage(),w=worker(pub,shared),status=()=>w.message({type:'TXT_READER_LOCAL_APP_STATUS'}),prepare=()=>w.message({type:'TXT_READER_PREPARE_LOCAL_APP'});
 // Passive watcher cannot start network preparation when no visible windows
 // remain. The explicit request below still prepares all required assets.
 const paused=await w.message({type:'TXT_READER_PREPARE_LOCAL_APP',automatic:true});
 assert.equal(paused.ready,false);assert.equal(w.network.length,0,'hidden automatic preparation must not fetch');
 await w.install();assert.equal((await status()).libraryReady,false,'install must not download local app');
 w.setFail(url=>url.pathname==='/local-offline-assets.json');
 const partial=await prepare();assert.equal(partial.ready,false);assert.equal(partial.libraryReady,true,JSON.stringify(partial));
 w.setFail(()=>true);w.setLocalClient(true);
 const before=w.network.length;
 const library=await w.request('/local-library.html');assert.equal(library.status,200);assert.equal(await library.text(),fs.readFileSync(path.join(pub,'local-library.html'),'utf8'));
 const entry='/local-assets/'+current.revision+'/scripts/rebuild/local/library-shell-entry.mjs';
 assert.equal(await(await w.request(entry,'cors')).text(),fs.readFileSync(path.join(pub,'scripts/rebuild/local/library-shell-entry.mjs'),'utf8'));
 const coordinator=await w.request('/service-worker-register.js?v='+current.build,'cors');assert.equal(coordinator.status,200);
 assert.equal(w.network.length,before,'local document, entry and coordinator must be cache first');
 const incomplete=await w.request('/local-reader.html');assert.notEqual(await incomplete.text(),fs.readFileSync(path.join(pub,'local-reader.html'),'utf8'));
 w.setFail(()=>false);assert.equal((await prepare()).ready,true);assert.equal((await status()).ready,true);
 w.setFail(()=>true);assert.equal(await(await w.request('/local-reader.html')).text(),fs.readFileSync(path.join(pub,'local-reader.html'),'utf8'));
 const cache=await shared.caches.open(localName(current));
 const missing=current.files.find(f=>f.endsWith('/scripts/rebuild/local/reader-api.mjs'));assert(missing);assert(await cache.delete(origin+missing));
 assert.equal((await status()).ready,false,'evicted reader module must invalidate readiness');
 assert.notEqual(await(await w.request('/local-reader.html')).text(),fs.readFileSync(path.join(pub,'local-reader.html'),'utf8'));
 w.setFail(()=>false);assert.equal((await prepare()).ready,true,'missing asset repair');
 await cache.put(origin+missing,new Response(''));assert.equal((await status()).ready,false,'empty reader module must invalidate readiness');
 assert.equal((await prepare()).ready,true,'empty module repair');
 assert.equal(await(await cache.match(origin+missing)).text(),fs.readFileSync(path.join(pub,'scripts/rebuild/local/reader-api.mjs'),'utf8'));
 console.log(JSON.stringify({pass:'v1183-offline-lifecycle',deferredInstall:true,partialPreparation:true,offlineEntry:true,coordinatorCacheFirst:true,readerReadiness:true,evictionRepair:true,emptyModuleRepair:true,actualAssetBytes:true,hiddenAutomaticPreparation:true,browserBoot:false}));
}
run().catch(e=>{console.error(e);process.exitCode=1;});
