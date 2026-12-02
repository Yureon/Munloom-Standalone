import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {scanRangeText,TEXT_SCAN_BLOCK:B,TEXT_PREVIEW_CHARS:P}=await load('range-text.mjs');
const {parseDirect}=await load('source-store.mjs');const {createRangeReader}=await load('remote-range.mjs');
const {scanCachedRangeText}=await load('text-cache.mjs');
const token='a'.repeat(64),id='local-'+token,tag='"stage21"';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const bounded=async promise=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Fixture did not progress')),3000))]);}finally{clearTimeout(timer);}};
function fixture(blob,hook){let active=0,peak=0,bytes=0;const starts=[],ends=[];
 const resource=createRangeReader({name:'Novel.txt',size:blob.size,etag:tag,token,request:async(start,end,signal)=>{active++;peak=Math.max(peak,active);starts.push([start,end]);try{await hook?.(start,end,signal);signal.throwIfAborted();bytes+=end-start;ends.push(start);return new Response(blob.slice(start,end),{status:206,headers:{etag:tag,'content-range':`bytes ${start}-${end-1}/${blob.size}`}});}finally{active--;}}});
 return {resource,starts,ends,get active(){return active;},get peak(){return peak;},get bytes(){return bytes;}};
}
const raw=new File(['Beginning fixture.\r\n'+'한글😀\r\n'.repeat(160000)],'Novel.txt'),local=await parseDirect(raw,token);
const gate=deferred(),second=deferred(),firstPreview=deferred(),events=[];
const f=fixture(raw,async(start,end,signal)=>{if(start===0&&end===B)await gate.promise;if(start===B)second.resolve();if(start>=B*2)await gateTail(signal);});
const tail=deferred();function gateTail(signal){return new Promise((resolve,reject)=>{const abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});tail.promise.then(()=>{signal.removeEventListener('abort',abort);resolve();});});}
let completed=false;const scan=scanRangeText(f.resource,id,{onProgress:e=>{events.push(e);if(e.preview)firstPreview.resolve(e);}}).then(v=>{completed=true;return v;});
await bounded(second.promise);assert.equal(f.peak,2);assert(!events.some(e=>e.preview));gate.resolve();const early=await bounded(firstPreview.promise);assert.equal(early.loaded,B);assert.equal(early.total,raw.size);assert.equal(early.preview,local.text.slice(0,P).replace(/[\uD800-\uDBFF]$/,''));assert(!completed);tail.resolve();const result=await bounded(scan);assert.equal(result.hash,local.book.contentHash);assert.deepEqual(result.manifest,local.manifest);assert.equal(result.readTextRange(0,result.chars),local.text);assert.equal(f.bytes,raw.size+4);assert.equal(f.active,0);assert.equal(events.at(-1).loaded,raw.size);assert.equal(events.filter(e=>e.preview).length,1);f.resource.close();
// A late invalid UTF-8 block must invalidate the provisional preview, cancel
// speculative work, and retry sequential decoding semantics in EUC-KR.
const cp=new File([Buffer.alloc(B+100,0x61),Buffer.from([0xb0,0xa1,0xb3,0xaa]),Buffer.alloc(B*2,0x62)],'Novel.txt');const cpLocal=await parseDirect(cp,token);const fallbackEvents=[];const cpF=fixture(cp);const fallback=await scanRangeText(cpF.resource,id,{onProgress:e=>fallbackEvents.push(e)});assert.equal(fallback.encoding,'euc-kr');assert.deepEqual(fallback.manifest,cpLocal.manifest);assert.equal(fallback.hash,cpLocal.book.contentHash);const retry=fallbackEvents.findIndex(e=>e.phase==='retry');assert(retry>0);assert(fallbackEvents.slice(0,retry).some(e=>e.preview));assert(fallbackEvents.slice(retry+1).some(e=>e.preview));assert.equal(cpF.active,0);assert(cpF.peak<=2);cpF.resource.close();
// Cancellation and request error drain in-flight slots without committing a
// manifest or allowing an old speculative completion to publish a preview.
const ac=new AbortController(),both=deferred();let waiting=0;const canceled=fixture(raw,(start,end,signal)=>{if(end===4)return;return new Promise((_,reject)=>{if(++waiting===2)both.resolve();signal.addEventListener('abort',()=>reject(signal.reason),{once:true});});});const abortedEvents=[];const abortJob=scanRangeText(canceled.resource,id,{signal:ac.signal,onProgress:e=>abortedEvents.push(e)});await bounded(both.promise);ac.abort();await assert.rejects(abortJob,{name:'AbortError'});assert.equal(canceled.active,0);assert.equal(abortedEvents.at(-1).phase,'error');assert(!abortedEvents.some(e=>e.preview));canceled.resource.close();
const bad=fixture(raw,(start)=>{if(start===B)throw Error('fixture interruption');});await assert.rejects(scanRangeText(bad.resource,id),/fixture interruption/);assert.equal(bad.active,0);bad.resource.close();
// Callback failures are isolated from parsing; the cache wrapper forwards
// events on misses without changing the canonical segment/hash contract.
const wrapper=fixture(raw),wrapperEvents=[];const fromCache=await scanCachedRangeText(wrapper.resource,id,{generation:'',onProgress:e=>{wrapperEvents.push(e);throw Error('UI fixture');}});assert.equal(fromCache.hash,result.hash);assert(wrapperEvents.some(e=>e.preview));wrapper.resource.close();
console.log(JSON.stringify({pass:'standalone-stage21-ordered-text-scan',sourceBytes:raw.size,firstPreviewBytes:early.loaded,previewChars:early.preview.length,peakRequests:f.peak,orderedHashParity:true,manifestParity:true,lateEncodingRetry:true,cancelDrain:true,requestFailureDrain:true,callbackIsolation:true,cacheMissForwarding:true,fullReaderStillRequiresCompleteScan:true}));
