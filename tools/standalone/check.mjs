import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createHash,webcrypto} from 'node:crypto';
const root=path.resolve(process.argv[2]||'standalone-dist');
const read=name=>fs.readFileSync(path.join(root,name));
const manifest=JSON.parse(read('standalone-assets.json'));
const {base,files,revision}=manifest;
assert.equal(manifest.schema,1);
const digest=b=>createHash('sha256').update(b).digest('hex');
for(const [name,hash] of Object.entries(files)){assert(!name.startsWith('/')&&!name.split('/').includes('..'));assert.equal(digest(read(name)),hash,name);}
assert(!fs.existsSync(path.join(root,'server'))&&!fs.existsSync(path.join(root,'login.html'))&&!fs.existsSync(path.join(root,'library.html')));
const ctx=vm.createContext({}),mods=new Map(),all=new Set();
function resolve(spec,from){assert(spec.startsWith('.'),`nonrelative: ${from} ${spec}`);const resolved=path.posix.normalize(path.posix.join(path.posix.dirname(from),spec));assert(files[resolved],`missing ${from} -> ${resolved}`);return resolved;}
function get(name){assert(files[name],name);if(!mods.has(name))mods.set(name,new vm.SourceTextModule(read(name).toString(),{context:ctx,identifier:name}));return mods.get(name);}
function walk(name){if(all.has(name))return;all.add(name);const module=get(name);for(const spec of module.dependencySpecifiers)walk(resolve(spec,name));for(const m of read(name).toString().matchAll(/\bimport\(\s*(['"])(\.[^'"\n]+)\1\s*\)/g))walk(resolve(m[2],name));}
for(const name of ['local-library.html','local-reader.html','index.html','microsoft-oauth-return.html','dropbox-oauth-return.html','google-oauth.html']){
 const html=read(name).toString();for(const [,url] of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)){assert(url.startsWith(base),url);const rel=new URL(url,'https://test.invalid').pathname.slice(base.length);assert(files[rel],rel);if(rel.endsWith('.mjs'))walk(rel);}
}
for(const name of all){const module=get(name);if(module.status==='unlinked')await module.link((spec,from)=>get(resolve(spec,from.identifier)));}
assert(all.has('standalone-library.mjs')&&all.has('scripts/rebuild/local/reader-api.mjs'));
// Both reader entry documents must use the generated bootstrap, not the server worker.
for(const name of ['local-library.html','local-reader.html']){
 const html=read(name).toString();
 assert.equal(html.split(`src="${base}standalone-bootstrap.js"`).length-1,1,`${name}: bootstrap`);
 assert(!/\b(?:service-worker-register|reader-entry-guard)\.js\b/.test(html),`${name}: server entry script`);
 assert.equal((html.match(/<meta http-equiv="Content-Security-Policy"/g)||[]).length,1,`${name}: CSP`);
}
const pwa=JSON.parse(read('manifest.json'));assert.equal(pwa.start_url,base+'local-library.html');assert.equal(pwa.scope,base);
// Run the actual generated worker in a deterministic CacheStorage adapter.
const origin='https://test.invalid',registered={},stores=new Map();let tamper='',requests=0,claimed=false,updates=0;
const caches={async open(name){if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name);return {async put(key,value){store.set(String(key),value.clone());},async match(key){return store.get(String(key))?.clone();},async keys(){return [...store.keys()].map(url=>({url}));}};},async keys(){return [...stores.keys()];},async delete(name){return stores.delete(name);}};
const sandbox=vm.createContext({self:{location:{origin},registration:{async update(){updates++;}},clients:{async claim(){claimed=true;}},addEventListener(type,fn){registered[type]=fn;}},caches,URL,Response,Headers,Uint8Array,crypto:webcrypto,fetch:async url=>{requests++;const name=new URL(url).pathname.slice(base.length);return new Response(name===tamper?'bad':read(name));}});
vm.runInContext(read('sw.js').toString(),sandbox);
async function event(type,props={}){let promise;registered[type]({...props,waitUntil(p){promise=p;},respondWith(p){promise=p;}});return promise;}
const own='munloom-standalone:'+base+':'+revision;const unrelated='other-app';await caches.open(unrelated);
tamper='index.html';await assert.rejects(event('install'),/integrity mismatch/);assert(!stores.has(own));tamper='';
// Previous releases may contribute exact bytes only; HTML and corrupted
// assets must go to the network, and unrelated caches must never be used.
const priorName='munloom-standalone:'+base+':'+('0'.repeat(24)),prior=await caches.open(priorName);
await prior.put(origin+base+'labels.mjs',new Response(read('labels.mjs')));
await prior.put(origin+base+'standalone.css',new Response('corrupt'));
await prior.put(origin+base+'index.html',new Response(read('index.html')));
await (await caches.open(unrelated)).put(origin+base+'source-store.mjs',new Response(read('source-store.mjs')));
const beforeInstall=requests;await event('install');assert.equal(requests-beforeInstall,Object.keys(files).length-1);assert.equal(stores.get(priorName).size,3);assert.equal(stores.get(own).size,Object.keys(files).length);await event('activate');assert(claimed&&stores.has(unrelated)&&!stores.has(priorName));
const request={url:origin+base+'local-reader.html?novelId=test',method:'GET'};const before=requests;const cached=await event('fetch',{request});assert.equal(digest(Buffer.from(await cached.arrayBuffer())),files['local-reader.html']);assert.equal(requests,before);
assert.equal(await event('fetch',{request:{url:origin+'/api/private',method:'GET'}}),undefined);
let status;const statusPort={postMessage(v){status=v;}};await event('message',{data:{type:'TXT_READER_LOCAL_APP_STATUS'},ports:[statusPort]});assert.equal(status.ready,true);assert.equal(status.missing,0);const missingKey=origin+base+'index.html',previous=stores.get(own).get(missingKey);stores.get(own).delete(missingKey);await event('message',{data:{type:'TXT_READER_LOCAL_APP_STATUS'},ports:[statusPort]});assert.equal(status.ready,false);assert.equal(status.missing,1);await event('message',{data:{type:'TXT_READER_PREPARE_LOCAL_APP'},ports:[statusPort]});assert.equal(status.ready,true);assert.equal(status.missing,0);assert.equal(digest(Buffer.from(await stores.get(own).get(missingKey).arrayBuffer())),files['index.html']);console.log('STANDALONE_CACHE_KEYS_STATUS_AND_REPAIR_PASS');
const key=origin+base+'local-reader.html';stores.get(own).delete(key);tamper='local-reader.html';assert.equal((await event('fetch',{request})).status,503);assert(!stores.get(own).has(key));tamper='';assert.equal((await event('fetch',{request})).status,200);assert(stores.get(own).has(key));
// Failed repair must preserve release integrity and offer an independent
// recovery path, while requesting at most one update in a burst.
stores.get(own).delete(key);tamper='local-reader.html';
const unavailable=await event('fetch',{request:{...request,mode:'navigate'}});
assert.equal(unavailable.status,503);assert.match(unavailable.headers.get('Content-Type'),/text\/html/);assert.equal(unavailable.headers.get('Cache-Control'),'no-store');assert((await unavailable.text()).includes(base+'repair-static.html'));assert.equal(updates,1);assert(!stores.get(own).has(key));
assert.equal(await event('fetch',{request:{url:origin+base+'repair-static.html',method:'GET',mode:'navigate'}}),undefined);
assert.equal(await event('fetch',{request:{url:origin+base+'repair-static.js',method:'GET'}}),undefined);
tamper='';assert.equal((await event('fetch',{request})).status,200);
stores.get(own).delete(key);const beforeBurst=requests;const burst=await Promise.all(Array.from({length:8},()=>event('fetch',{request})));assert.equal(requests-beforeBurst,1);for(const response of burst)assert.equal(digest(Buffer.from(await response.arrayBuffer())),files['local-reader.html']);
console.log('STANDALONE_VERIFIED_RELEASE_REUSE_AND_COALESCED_REPAIR_PASS');
// Exercise the exact generated repair script without access to user storage.
{
 const btn={addEventListener(type,fn){assert.equal(type,'click');this.click=fn;}},label={};let removed=0,otherRemoved=0;
 const worker={scriptURL:origin+base+'sw.js'},ownReg={scope:origin+base,active:worker,async unregister(){removed++;return true;}},otherReg={scope:origin+'/other/',async unregister(){otherRemoved++;return true;}};
 const regs=[otherReg,ownReg],ctx=vm.createContext({document:{getElementById:id=>id==='repair-static'?btn:label},navigator:{serviceWorker:{async getRegistrations(){return regs;}}},location:{origin},URL});
 vm.runInContext(read('repair-static.js').toString(),ctx);assert.equal(removed,0);await btn.click();assert.equal(removed,1);assert.equal(otherRemoved,0);assert.match(label.textContent,/Registration removed/);
 ownReg.active={scriptURL:origin+base+'unrelated.js'};await btn.click();assert.equal(removed,1);assert.equal(btn.disabled,false);assert.match(label.textContent,/Repair unavailable/);
}
console.log('STANDALONE_STATIC_UPDATE_RECOVERY_PASS');
// Verify browser fetch boundary in the generated bootstrap using a controlled adapter.
const calls=[];const browser={fetch:async (input,init)=>{calls.push([input,init]);return new Response('ok');}};
const bootctx=vm.createContext({window:browser,location:{href:origin+base+'local-library.html',origin},navigator:{},isSecureContext:true,Request,URL,Set,TypeError,Headers,Blob,TextEncoder,btoa});
vm.runInContext(read('standalone-bootstrap.js').toString(),bootctx);await browser.fetch(base+'fragments/library-shell.html');assert.equal(calls[0][1].credentials,'omit');await assert.rejects(browser.fetch('/api/novels'));await assert.rejects(browser.fetch('https://external.invalid/a'));await assert.rejects(browser.fetch(base+'local-reader.html',{method:'POST'}));assert.equal(calls.length,1);
await assert.rejects(browser.__munloomBackupTransfer({url:'http://remote.invalid/a.txtreader-backup',method:'GET'}));
await assert.rejects(browser.__munloomBackupTransfer({url:origin+'/a.txtreader-backup',method:'GET'}));
await assert.rejects(browser.__munloomBackupTransfer({url:'https://remote.invalid/a.txtreader-backup?key=secret',method:'GET'}));
await assert.rejects(browser.__munloomBackupTransfer({url:'https://remote.invalid/a.txtreader-backup',method:'DELETE'}));
await assert.rejects(browser.__munloomBackupTransfer({url:'https://remote.invalid/a.txtreader-backup',method:'GET',username:'a:b'}));
await browser.__munloomBackupTransfer({url:'https://remote.invalid/a.txtreader-backup',method:'PUT',username:'test',password:'pw',body:new Blob(['test'])});
assert.equal(calls.length,2);assert.equal(calls[1][1].headers.get('if-none-match'),'*');assert.equal(calls[1][1].headers.get('authorization'),'Basic dGVzdDpwdw==');assert.equal(calls[1][1].credentials,'omit');assert.equal(calls[1][1].redirect,'error');assert.equal(calls[1][1].cache,'no-store');
await assert.rejects(browser.__munloomPortableTransfer({url:'https://remote.invalid/a.munloom-portable',method:'PUT',etag:'W/"weak"',body:new Blob(['test'])}));
await assert.rejects(browser.__munloomPortableTransfer({url:'https://remote.invalid/a.munloom-portable?credential=x',method:'GET'}));
await browser.__munloomPortableTransfer({url:'https://remote.invalid/a.munloom-portable',method:'PUT',body:new Blob(['test'])});assert.equal(calls.at(-1)[1].headers.get('if-none-match'),'*');
await browser.__munloomPortableTransfer({url:'https://remote.invalid/a.munloom-portable',method:'PUT',etag:'"old"',body:new Blob(['test'])});assert.equal(calls.at(-1)[1].headers.get('if-match'),'"old"');
await browser.__munloomPortableTransfer({url:'https://remote.invalid/a.munloom-portable',method:'GET',etag:'"old"'});assert.equal(calls.at(-1)[1].headers.get('if-none-match'),'"old"');assert.equal(calls.at(-1)[1].credentials,'omit');
console.log(JSON.stringify({pass:'standalone-static-and-worker',base,assets:Object.keys(files).length,linkedModules:all.size,hashes:true,workerFixture:true,tamperRejected:true,offlineCache:true,unrelatedCachePreserved:true,fetchBoundary:true,explicitBackupTransport:true,portableConditionalTransport:true,browserBoot:false}));
await browser.__munloomBackupTransfer({url:'https://remote.invalid/a.txtreader-backup',method:'GET',bearer:'abc.DEF-123'});assert.equal(calls.at(-1)[1].headers.get('authorization'),'Bearer abc.DEF-123');
await browser.__munloomPortableTransfer({url:'https://remote.invalid/a.munloom-portable',method:'PUT',bearer:'abc.DEF-123',etag:'"current"',body:new Blob(['test'])});assert.equal(calls.at(-1)[1].headers.get('authorization'),'Bearer abc.DEF-123');assert.equal(calls.at(-1)[1].headers.get('if-match'),'"current"');await assert.rejects(browser.__munloomPortableTransfer({url:'https://remote.invalid/a.munloom-portable',method:'GET',bearer:'abc',username:'test'}));await assert.rejects(browser.__munloomBackupTransfer({url:'https://remote.invalid/a.txtreader-backup',method:'GET',bearer:'abc\r\nInjected: x'}));console.log('STANDALONE_HTTPS_BEARER_PASS');

await assert.rejects(browser.__munloomReadingTransfer({url:'https://remote.invalid/a.munloom-portable',method:'GET'}));
await assert.rejects(browser.__munloomReadingTransfer({url:'https://remote.invalid/a.munloom-reading',method:'PUT',body:new Blob([new Uint8Array(2*1024**2+1)])}));
await assert.rejects(browser.__munloomReadingTransfer({url:'https://remote.invalid/a.munloom-reading?secret=x',method:'GET'}));
await browser.__munloomReadingTransfer({url:'https://remote.invalid/a.munloom-reading',method:'PUT',bearer:'fixture',etag:'"old"',body:new Blob(['fixture'])});assert.equal(calls.at(-1)[1].headers.get('if-match'),'"old"');assert.equal(calls.at(-1)[1].headers.get('authorization'),'Bearer fixture');assert.equal(calls.at(-1)[1].credentials,'omit');assert.equal(calls.at(-1)[1].redirect,'error');console.log('STANDALONE_READING_TRANSPORT_PASS');
await assert.rejects(browser.__munloomProfileTransfer({url:'https://remote.invalid/a.munloom-profile-sync',method:'PUT',body:new Blob(['plaintext'])}));
const profileEnvelope=new Blob(['MUNLOOM-ENCRYPTED/1\n',new Uint8Array(100)]);
await browser.__munloomProfileTransfer({url:'https://remote.invalid/a.munloom-profile-sync',method:'PUT',etag:'"old"',body:profileEnvelope});assert.equal(calls.at(-1)[1].headers.get('if-match'),'"old"');assert.equal(calls.at(-1)[1].redirect,'error');await assert.rejects(browser.__munloomProfileTransfer({url:'https://remote.invalid/a.munloom-reading',method:'GET'}));console.log('STANDALONE_PROFILE_TRANSPORT_PASS');

// Metadata-only exchange has its own bounded encrypted transport scope.
const metadataUrl='https://remote.invalid/a.munloom-metadata';
for(const url of [origin+'/a.munloom-metadata','http://remote.invalid/a.munloom-metadata',metadataUrl+'?secret=x','https://remote.invalid/a.munloom-reading'])await assert.rejects(browser.__munloomMetadataTransfer({url,method:'GET'}));
await assert.rejects(browser.__munloomMetadataTransfer({url:metadataUrl,method:'PUT',body:new Blob(['plaintext'])}));await assert.rejects(browser.__munloomMetadataTransfer({url:metadataUrl,method:'PUT',body:new Blob([new Uint8Array(32*1024**2+1)])}));await assert.rejects(browser.__munloomMetadataTransfer({url:metadataUrl,method:'DELETE'}));await assert.rejects(browser.fetch(metadataUrl));
await browser.__munloomMetadataTransfer({url:metadataUrl,method:'PUT',etag:'"old"',body:profileEnvelope});assert.equal(calls.at(-1)[1].headers.get('if-match'),'"old"');assert.equal(calls.at(-1)[1].credentials,'omit');assert.equal(calls.at(-1)[1].redirect,'error');console.log('STANDALONE_METADATA_TRANSPORT_PASS');

// Dedicated create-only split object boundary; never broaden ordinary fetch.
const splitName='a'.repeat(64)+'.0000.munloom-part',splitUrl='https://remote.invalid/backup/'+splitName;
for(const url of [origin+'/'+splitName,'http://remote.invalid/'+splitName,splitUrl+'?token=x','https://remote.invalid/arbitrary.munloom-part','https://user@remote.invalid/'+splitName])await assert.rejects(browser.__munloomSplitTransfer({url,method:'GET'}));
await assert.rejects(browser.__munloomSplitTransfer({url:splitUrl,method:'DELETE'}));await assert.rejects(browser.__munloomSplitTransfer({url:splitUrl,method:'PUT',body:new Blob([])}));await assert.rejects(browser.fetch(splitUrl));
await browser.__munloomSplitTransfer({url:splitUrl,method:'PUT',body:new Blob(['fixture']),bearer:'fixture'});assert.equal(calls.at(-1)[1].headers.get('if-none-match'),'*');assert.equal(calls.at(-1)[1].headers.get('authorization'),'Bearer fixture');assert.equal(calls.at(-1)[1].credentials,'omit');assert.equal(calls.at(-1)[1].redirect,'error');assert.equal(calls.at(-1)[1].cache,'no-store');console.log('STANDALONE_SPLIT_TRANSPORT_PASS');

// Exercise the generated standalone status watcher, including a transient
// message failure and lifecycle cancellation. No fake browser qualification.
{
 const timers=new Map();let serial=0,sent=0;const reports=[],document=new EventTarget(),window=new EventTarget(),workers=new EventTarget();
 document.hidden=false;document.documentElement={dataset:{}};
 const responses=[false,true,false];workers.controller={postMessage(_data,[port]){sent++;port.deliver({ready:responses.shift()??false});}};
 workers.ready=Promise.resolve();
 class Channel{constructor(){this.port1={close(){}};this.port2={close(){},deliver:data=>this.port1.onmessage?.({data})};}}
 const context=vm.createContext({navigator:{serviceWorker:workers,onLine:true},document,window,MessageChannel:Channel,AbortController,DOMException,Error,setTimeout(fn,ms){const id=++serial;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id)});
 const m=new vm.SourceTextModule(read('scripts/rebuild/core/offline-shell.mjs').toString(),{context});
 await m.link(()=>new vm.SyntheticModule(['REBUILD_VERSION'],function(){this.setExport('REBUILD_VERSION','fixture');},{context}));await m.evaluate();
 const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
 const dispose=m.namespace.watchLocalAppStatus(v=>reports.push(v.ready));await tick();
 assert.equal(sent,1);assert.equal(document.documentElement.dataset.standaloneStatusError,'retrying');
 const [id,retry]=[...timers].find(([,v])=>v.ms===2000);timers.delete(id);retry.fn();await tick();
 assert.equal(sent,2);assert.deepEqual(reports,[false,true]);assert.equal(document.documentElement.dataset.standaloneStatusError,undefined);assert.equal(timers.size,0);
 context.navigator.onLine=false;window.dispatchEvent(new Event('offline'));await tick();assert.equal(sent,3);assert.equal(timers.size,1);
 window.dispatchEvent(new Event('pagehide'));assert.equal(timers.size,0);dispose();assert.equal(timers.size,0);
 console.log('STANDALONE_STATUS_RETRY_LIFECYCLE_PASS');
}

// Exact stable direct identity and per-novel transactional progress merge.
{
 const {directResumeOptions,persistDirectProgress,captureDirectResume,readDirectResume,settleDirectResume}=await import(new URL('file://'+root+'/direct-resume.mjs'));
 const id='local-'+'a'.repeat(64),other='local-'+'b'.repeat(64),novel={id,contentHash:'hash'},snap={novelId:id,chunk:1,globalBlockIndex:40,ts:100,chapterAnchor:{contentHash:'hash'}},opts={globalBlockIndex:40};
 assert.equal(directResumeOptions(novel,snap,opts).source,'standalone-direct-resume');assert.equal(directResumeOptions({...novel,contentHash:'different'},snap,opts),opts);assert.equal(directResumeOptions(novel,{...snap,novelId:other},opts),opts);
 const newer={...snap,ts:200,globalBlockIndex:80},unrelated={novelId:other,ts:100};
 assert.equal(await readDirectResume(novel,null,async()=>({shared:{progress:{byNovel:{[id]:snap}}}})),snap);
 assert.equal(await readDirectResume(novel,newer,async()=>({shared:{progress:{byNovel:{[id]:snap}}}})),snap);
 const bootstrapZero={...snap,ts:300,globalBlockIndex:0};
 const beforeBoot=await captureDirectResume(id,async()=>({shared:{progress:{byNovel:{[id]:snap}}}}));
 assert.equal(await readDirectResume(novel,bootstrapZero,async()=>({shared:{progress:{byNovel:{[id]:bootstrapZero}}}}),beforeBoot),snap);
 // An intentional new position at the beginning is valid if it was confirmed.
 assert.equal(await readDirectResume(novel,snap,async()=>({shared:{progress:{byNovel:{[id]:bootstrapZero}}}})),bootstrapZero);
 assert.equal(await captureDirectResume(other,async()=>({shared:{progress:{byNovel:{[id]:snap}}}})),null);
 assert.equal(await readDirectResume(novel,snap,async()=>{throw Error('IDB unavailable');}),snap);
 assert.equal(directResumeOptions(novel,{...snap,chunk:2,charIndex:123},{chunk:1,globalBlockIndex:0}).globalBlockIndex,40);
 assert.equal(directResumeOptions(novel,{...snap,chunk:2,charIndex:123},{chunk:1,globalBlockIndex:0}).chunk,2);
 const opened={novel,contentHash:'hash'},jumps=[],app={state:{current:opened,readerPositionInputVersion:0},reader:{getViewportAddress:()=>({globalBlockIndex:0}),goBlock:async(...args)=>{jumps.push(args);}}};
 assert.equal(await settleDirectResume(app,novel,directResumeOptions(novel,snap,opts),opened,0,async()=>({status:'drifted'})),'reapplied');assert.equal(jumps[0][0],40);
 app.state.readerPositionInputVersion=1;assert.equal(await settleDirectResume(app,novel,directResumeOptions(novel,snap,opts),opened,0),'skipped');assert.equal(jumps.length,1);
 assert.equal(await settleDirectResume(app,{...novel,isComic:true},directResumeOptions(novel,snap,opts),opened,1),'skipped');
 const progress={byNovel:{[id]:snap,[other]:unrelated},lastRead:snap,positions:{},readMeta:{}};
 const result=await persistDirectProgress(snap,async(key,change)=>{assert.equal(key,'reader-state');return change({sharedVersion:2,shared:{favorites:[other],progress:{byNovel:{[id]:newer,[other]:unrelated}}}});});
 assert.equal(result.sharedVersion,3);assert.deepEqual(result.shared.favorites,[other]);assert.equal(result.shared.progress.byNovel[id],newer);assert.equal(result.shared.progress.byNovel[other],unrelated);
 await assert.rejects(persistDirectProgress({...snap,novelId:"invalid"},async()=>{throw Error('must not write');}),/Invalid direct reading position/);
 console.log('STANDALONE_DIRECT_RESUME_AND_ATOMIC_PROGRESS_PASS');
}

// A real generated worker against a deliberately broken CacheStorage and a
// transactional in-memory IndexedDB adapter. No browser compatibility claim.
{
 const records=new Map(),events={},reports=[];let calls=0,offline=false,bad='',rejectPut=false,failCache=true;
 const idb={open(name){assert.equal(name,'munloom-standalone-assets-v1:'+base);const r={result:{createObjectStore(){},close(){},transaction(_store,mode){
  let pending=0,aborted=false;const staged=new Map(records),tx={abort(){aborted=true;queueMicrotask(()=>tx.onabort?.());},objectStore(){
   const request=fn=>{pending++;const req={};queueMicrotask(()=>{try{req.result=fn();req.onsuccess?.();}catch(e){tx.error=e;tx.abort();}finally{pending--;if(!pending&&!aborted)queueMicrotask(()=>{if(pending||aborted)return;if(mode==='readwrite'){records.clear();for(const pair of staged)records.set(...pair);}tx.oncomplete?.();});}});return req;};
   return {getAllKeys:()=>request(()=>[...staged.keys()]),get:k=>request(()=>staged.get(k)),put:v=>request(()=>{if(rejectPut)throw Error('quota fixture');staged.set(v.key,v);}),delete:k=>request(()=>staged.delete(k))};
  }};return tx;
 }}};queueMicrotask(()=>{r.onupgradeneeded?.();r.onsuccess?.();});return r;}};
 const cacheData=new Map(),brokenCache={async open(){return {async put(k,v){if(!failCache)cacheData.set(k,v.clone());},async match(k){return cacheData.get(k)?.clone();},async keys(){return [...cacheData.keys()].map(url=>({url}));}};},async keys(){return [own];},async delete(){cacheData.clear();return true;}};
 const load=()=>{const c=vm.createContext({self:{location:{origin},clients:{async claim(){},async matchAll(){return [{url:origin+base+'local-library.html',postMessage(v){reports.push(v);}}];}},addEventListener(type,fn){events[type]=fn;}},caches:brokenCache,indexedDB:idb,URL,Response,Headers,Uint8Array,crypto:webcrypto,fetch:async u=>{calls++;if(offline)throw Error('host stopped');const name=new URL(u).pathname.slice(base.length);return new Response(name===bad?'corrupt':read(name),{headers:{'Content-Type':'text/javascript'}});}});vm.runInContext(read('sw.js').toString(),c);};
 const run=async(type,props={})=>{let promise;events[type]({...props,waitUntil(p){promise=p;},respondWith(p){promise=p;}});return promise;};
 const message=async(type)=>{let result;await run('message',{data:{type},ports:[{postMessage:v=>{result=v;}}]});return result;};
 load();records.set('old-revision:/previous',{key:'old-revision:/previous'});await run('install');assert(reports.some(v=>v.phase==='indexeddb'));assert.equal(records.size,Object.keys(files).length+1);await run('activate');assert(!records.has('old-revision:/previous'));assert.equal(records.size,Object.keys(files).length);
 // Simulate worker process restart and no network. A complete IDB fallback
 // must still serve verified original bytes and deny arbitrary routes.
 load();offline=true;const n=calls;const result=await message('TXT_READER_LOCAL_APP_STATUS');assert.equal(result.ready,true);assert.equal(result.backend,'indexeddb');const hit=await run('fetch',{request});assert.equal(digest(Buffer.from(await hit.arrayBuffer())),files['local-reader.html']);assert.equal(calls,n);assert.equal(await run('fetch',{request:{url:origin+'/api/private',method:'GET'}}),undefined);
 const record=revision+':'+base+'local-reader.html',original=records.get(record);records.set(record,{...original,bytes:new Uint8Array([1,2,3]).buffer});assert.equal((await run('fetch',{request})).status,503);records.set(record,original);
 records.delete(record);assert.equal((await message('TXT_READER_LOCAL_APP_STATUS')).ready,false);offline=false;assert.equal((await message('TXT_READER_PREPARE_LOCAL_APP')).ready,true);assert(records.has(record));
 // Failed release installation must not erase the old release or accept tamper.
 records.clear();records.set('old-revision:/previous',{key:'old-revision:/previous'});bad='local-reader.html';await assert.rejects(run('install'),/integrity mismatch/);assert.equal(records.size,1);assert(records.has('old-revision:/previous'));bad='';rejectPut=true;await assert.rejects(run('install'),/quota fixture/);assert.equal(records.size,1);rejectPut=false;
 console.log('STANDALONE_IDB_STATIC_FALLBACK_PASS');
}
