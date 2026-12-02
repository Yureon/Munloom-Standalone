import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {scanRangeText,TEXT_FIRST_READ:F,TEXT_SCAN_BLOCK:B,TEXT_PROGRESSIVE_PREVIEW_CHARS:P}=await load('range-text.mjs');
const {parseDirect,readerSource}=await load('source-store.mjs'),{scanCachedRangeText}=await load('text-cache.mjs'),{createRangeReader}=await load('remote-range.mjs');
const token='a'.repeat(64),id='local-'+token,etag='"stage29"';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function bounded(p){let timer;try{return await Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Fixture timeout')),5000))]);}finally{clearTimeout(timer);}}
function wait(gate,signal){signal.throwIfAborted();return new Promise((resolve,reject)=>{const abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});gate.promise.then(()=>{signal.removeEventListener('abort',abort);resolve();});});}
function fixture(file,hook){let active=0,peak=0,bytes=0;const calls=[];
 const resource=createRangeReader({name:file.name,size:file.size,etag,token,request:async(a,b,signal)=>{active++;peak=Math.max(peak,active);calls.push([a,b]);try{await hook?.(a,b,signal);signal.throwIfAborted();bytes+=b-a;return new Response(file.slice(a,b),{status:206,headers:{etag,'content-range':`bytes ${a}-${b-1}/${file.size}`}});}finally{active--;}}});
 return {resource,calls,get active(){return active;},get peak(){return peak;},get bytes(){return bytes;}};
}
// Cross the new prefix boundary inside a UTF-8 code point, and the next
// aligned boundary inside a CRLF pair. The full index must remain identical.
const raw=new File([Buffer.alloc(F-1,97),Buffer.from('😀'),Buffer.alloc(B-F-4,98),Buffer.from('\r\n'),Buffer.from('한글😀\r\n'.repeat(80000))],'Novel.txt');
const expected=await parseDirect(raw,token),events=[],first=deferred(),second=deferred(),more=deferred(),tail=deferred();
const f=fixture(raw,(a,b,s)=>a===F?wait(more,s):a>=B?wait(tail,s):undefined);
let done=false;const scan=scanRangeText(f.resource,id,{progressive:true,onProgress:e=>{events.push(e);if(e.preview){if(!events.slice(0,-1).some(x=>x.preview))first.resolve(e);else second.resolve(e);}}}).then(v=>{done=true;return v;});
try{
 const early=await bounded(first.promise);assert.equal(early.loaded,F);assert.equal(f.bytes,F);assert.deepEqual(f.calls[0],[0,F]);assert.equal(early.preview,expected.text.slice(0,F-1));assert(!done);
 more.resolve();const expanded=await bounded(second.promise);assert.equal(expanded.loaded,B);assert.equal(expanded.preview,expected.text.slice(0,P).replace(/[\uD800-\uDBFF]$/,''));assert(expanded.preview.startsWith(early.preview));assert(!done);
 tail.resolve();const final=await bounded(scan);assert.equal(final.hash,expected.book.contentHash);assert.deepEqual(final.manifest,expected.manifest);assert.equal(final.readTextRange(0,final.chars),expected.text);assert.equal(f.bytes,raw.size);assert.equal(f.peak,2);assert.equal(f.active,0);assert.equal(events.at(-1).loaded,raw.size);assert(events.every(e=>!e.preview||e.preview.length<=P));
 console.log(JSON.stringify({firstPreviewBytes:early.loaded,firstPreviewChars:early.preview.length,expandedPreviewChars:expanded.preview.length,sourceBytes:raw.size,bodyBytes:f.bytes,peakRequests:f.peak}));
}finally{more.resolve();tail.resolve();f.resource.close();}
// Additional encoding boundaries, small text, trailing CR and fallback.
const le=Buffer.from('\uFEFF'+'x'.repeat(F/2-2)+'😀\r\n'+'한글\r'.repeat(40000),'utf16le'),be=Buffer.from(le);be.swap16();
const cp=new File([Buffer.alloc(F+5,97),Buffer.from([0xb0,0xa1,0xb3,0xaa]),Buffer.alloc(B*2,98)],'Novel.txt');
for(const file of [new File([le],'Novel.txt'),new File([be],'Novel.txt'),cp,new File(['가\r'],'Novel.txt'),new File(['\uFEFF\uFEFFX\r\nY'],'Novel.txt')]){
 const local=await parseDirect(file,token),source=fixture(file),history=[];
 try{const result=await scanRangeText(source.resource,id,{progressive:true,onProgress:e=>history.push(e)});assert.deepEqual(result.manifest,local.manifest);assert.equal(result.hash,local.book.contentHash);assert.equal(result.encoding,local.book.encoding);assert.equal(result.readTextRange(0,result.chars),local.text);
 const previews=history.filter(e=>e.preview);assert(previews.length);assert.equal(previews.at(-1).preview,local.text.slice(0,P).replace(/[\uD800-\uDBFF]$/,''));if(file===cp){const retry=history.findIndex(e=>e.phase==='retry');assert(retry>0);assert(history.slice(0,retry).some(e=>e.preview));assert(history.slice(retry+1).some(e=>e.preview));assert.equal(source.calls.filter(([a,b])=>a===0&&b===F).length,1);}}
 finally{source.resource.close();}
}
// Raw checkpoint stays on original aligned blocks and 4-byte live probe.
const stored=new Map(),cacheRows=new Map(),prepared=[];const checkpoint={async prepare(job,enabled){assert(enabled());prepared.push(job);return true;},async get(job,a){return stored.get(a);},async put(job,a,row,enabled){assert(enabled());stored.set(a,row);},async clear(){stored.clear();}};
const cache={async get(k){return cacheRows.get(k);},async put(row){cacheRows.set(row.id,row);},async remove(k){cacheRows.delete(k);}};
const cold=fixture(raw),cacheEvents=[];const options={cache,generation:'fixture',checkpoint,progressive:true,onProgress:e=>cacheEvents.push(e)};
const result=await scanCachedRangeText(cold.resource,id,options);assert.equal(result.hash,expected.book.contentHash);assert.deepEqual(cold.calls[0],[0,4]);assert(cold.calls.slice(1).every(([a,b])=>a%B===0&&b===Math.min(a+B,raw.size)));assert.equal(cold.bytes,raw.size+4);assert.equal(cacheEvents.find(e=>e.preview).loaded,B);assert.equal(prepared.length,1);cold.resource.close();
const warm=fixture(raw);const hit=await scanCachedRangeText(warm.resource,id,options);assert.equal(hit.hash,result.hash);assert.deepEqual(warm.calls,[[0,4]]);warm.resource.close();
// Cancel after prefix is visible; drain speculative requests and do not
// publish a complete manifest. A revised/invalid response must also fail.
const ac=new AbortController(),shown=deferred(),blocked=deferred(),cancel=fixture(raw,(a,b,s)=>a>=F?wait(blocked,s):undefined),cancelEvents=[];
const pending=scanRangeText(cancel.resource,id,{progressive:true,signal:ac.signal,onProgress:e=>{cancelEvents.push(e);if(e.preview)shown.resolve();}});
await bounded(shown.promise);ac.abort();await assert.rejects(bounded(pending),{name:'AbortError'});assert.equal(cancel.active,0);assert.equal(cancelEvents.at(-1).phase,'error');cancel.resource.close();
const bad=fixture(raw,(a)=>{if(a===F)throw Error('fixture interruption');});await assert.rejects(scanRangeText(bad.resource,id,{progressive:true}),/fixture interruption/);assert.equal(bad.active,0);bad.resource.close();
// The real iframe source bridge must opt into the progressive mode but
// announce 'indexed', not 'ready'. Canonical boot reports readiness separately.
const bridge=fixture(raw),notices=[];globalThis.window={};globalThis.parent={__munloomTemporarySource:(caller,t)=>caller===window&&t===token?bridge.resource:null,__munloomTemporaryTextProgress:(caller,t,event)=>{assert.equal(caller,window);assert.equal(t,token);notices.push(event);}};globalThis.location=new URL('https://app.invalid/local-reader.html?standaloneSource=temporary&sourceToken='+token);
const parsed=await readerSource(id);assert.equal(parsed.book.contentHash,expected.book.contentHash);assert.equal(notices.find(e=>e.preview).loaded,F);assert.equal(notices.at(-1).phase,'indexed');assert(!notices.some(e=>e.phase==='ready'));bridge.resource.close();
const entry=fs.readFileSync(path.join(root,'scripts/rebuild/local/reader-entry.mjs'),'utf8');assert(entry.includes('notifyStandaloneReader(app)'));assert(entry.includes("?'reader-ready':'reader-error'"));assert(entry.includes('notifyStandaloneReader(null)'));
console.log(JSON.stringify({pass:'standalone-stage29-progressive-prefix',firstRead:F,previewCap:P,canonicalParity:true,encodingCases:5,cacheCheckpointAligned:true,warmProbeBytes:4,cancelDrains:true,readerBridgeIndexed:true,entryHookPresent:true,canonicalReaderBeforeComplete:false,browserBoot:false}));
