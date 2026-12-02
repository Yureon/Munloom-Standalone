import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),base=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'))).base,load=n=>import(pathToFileURL(path.join(root,n)).href);
const {parseDirect,parseRemoteSource}=await load('source-store.mjs'),{createRangeReader,remoteToken,RANGE_MAX}=await load('remote-range.mjs'),{writeStoredZip}=await load('scripts/rebuild/local/txt-zip.mjs'),{LocalReaderApi}=await load('scripts/rebuild/local/reader-api.mjs');
const tag='"fixture-v8"';
async function source(name,blob,{revision=tag,hook,scope='fixture'}={}){
 const token=await remoteToken('range','https://fixture.invalid/'+encodeURIComponent(name),revision,blob.size,scope),stats={bytes:0,calls:0,max:0,active:0,peak:0,closed:0,ranges:[]};
 const resource=createRangeReader({name,size:blob.size,etag:revision,token,onClose:()=>stats.closed++,request:async(start,end,signal)=>{
  signal.throwIfAborted();stats.calls++;stats.bytes+=end-start;stats.max=Math.max(stats.max,end-start);stats.active++;stats.peak=Math.max(stats.peak,stats.active);stats.ranges.push([start,end]);try{await hook?.({start,end,signal,stats});signal.throwIfAborted();return new Response(blob.slice(start,end),{status:206,headers:{etag:revision,'content-range':`bytes ${start}-${end-1}/${blob.size}`}});}finally{stats.active--;}
 }});return {resource,stats};
}
function apiFor(resource){globalThis.window={};globalThis.parent={__munloomTemporarySource:(caller,token)=>caller===window&&token===resource.token?resource:null};globalThis.location=new URL('https://app.invalid'+base+'local-reader.html?standaloneSource=temporary&sourceToken='+resource.token);return new LocalReaderApi({deviceId:'fixture'});}
const utf16=Buffer.from('\uFEFFEP.1: 첫 장\r\n'+'가😀\r\n'.repeat(40000),'utf16le');const be=Buffer.from(utf16);be.swap16();
// UTF-8 code point crosses the 256 KiB read boundary; CRLF crosses another.
const utf8=Buffer.concat([Buffer.from('a'.repeat(256*1024-1)),Buffer.from('😀'),Buffer.from('b'.repeat(256*1024-4)),Buffer.from('\r\nEP.2: 끝\r\n'+'한글😀\n\n'.repeat(20000)+'\r')]);
const cp949=Buffer.concat([Buffer.from('EP.1: '),Buffer.from([0xb0,0xa1,0xb3,0xaa,0x0d,0x0a]),Buffer.alloc(300000,0x61)]);
let txtBytes=0,txtCases=0;
for(const [name,bytes] of [['UTF8.txt',utf8],['UTF16LE.txt',utf16],['UTF16BE.txt',be],['CP949.txt',cp949],['BOM.txt',Buffer.from('\uFEFF\uFEFFX\r\nY\r')]]){
 const blob=new File([bytes],name),{resource,stats}=await source(name,blob),full=await parseDirect(blob,resource.token),parsed=await parseRemoteSource(resource,resource.token);
 assert.equal(parsed.text,undefined);assert.equal(parsed.book.contentHash,full.book.contentHash);assert.equal(parsed.book.encoding,full.book.encoding);assert.deepEqual(parsed.manifest,full.manifest);assert.equal(parsed.readTextRange(0,parsed.book.chars),full.text);
 for(const row of parsed.manifest.chunks)assert.equal(parsed.readTextRange(row.charStart,row.charEnd),full.text.slice(row.charStart,row.charEnd));
 assert.throws(()=>parsed.readTextRange(-1,1));assert.throws(()=>parsed.readTextRange(0,parsed.book.chars+1));assert(stats.max<=256*1024);txtBytes+=stats.bytes;txtCases++;resource.close();
}
// End-to-end API: no local book payload or full text property. Page reads and
// chapter scans use the in-memory UTF-16 segments and do not make new requests.
const textFile=new File([utf8],'API.txt'),{resource:txtResource,stats:txtStats}=await source(textFile.name,textFile),txtApi=apiFor(txtResource),id='local-'+txtResource.token;
const meta=await txtApi.request(`/api/novels/${id}/meta`),manifest=await txtApi.request(`/api/novels/${id}/block-manifest`),before=txtStats.calls;assert.equal(meta.novel.chars,manifest.totalChars);
const tail=await txtApi.request(`/api/novels/${id}/content?chunk=-1`);assert.equal(tail.fileCharEnd,manifest.totalChars);assert(tail.content.endsWith('\n'));const chapters=await txtApi.request(`/api/novels/${id}/chapters`);assert.equal(chapters.totalChars,manifest.totalChars);assert.equal(txtStats.calls,before);txtApi.dispose();txtResource.close();
for(const [name,bytes] of [['blank.txt',Buffer.from(' \r\n')],['nul.txt',Buffer.from('a\0b')]]){const {resource}=await source(name,new Blob([bytes]));await assert.rejects(parseRemoteSource(resource,resource.token));resource.close();}
const abortController=new AbortController();const cancelled=await source('Abort.txt',new Blob([utf8]),{hook:({start})=>{if(start===0)abortController.abort();}});await assert.rejects(parseRemoteSource(cancelled.resource,cancelled.resource.token,{signal:abortController.signal}));cancelled.resource.close();
// ZIP fixture with distant unused image data. Read text and JSON without
// requesting the large earlier image; actual image validation still checks CRC.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64');
const raw='\uFEFFEP.1: 시작\r\n한글😀\r\n끝',offset=raw.indexOf('끝')-1,zipParts=[];
await writeStoredZip([{name:'illustrations/01.png',buffer:Buffer.concat([png,Buffer.alloc(4*1024**2)])},{name:'book.txt',buffer:Buffer.from(raw)},{name:'illustrations.json',buffer:Buffer.from(JSON.stringify({format:'novelpia-illustrated-txt',version:1,text_file:'book.txt',illustrations:[{utf16_offset:offset,file:'illustrations/01.png',available:true}]}))}],v=>zipParts.push(v));
const zip=new File(zipParts,'Book_TXT+일러스트.zip'),{resource:ill,stats:illStats}=await source(zip.name,zip),ordinary=await parseDirect(zip,ill.token),remote=await parseRemoteSource(ill,ill.token),initial=illStats.bytes;
assert.equal(remote.text,ordinary.text);assert.deepEqual(remote.manifest.illustrations,ordinary.manifest.illustrations);assert.equal(remote.book.illustrationCount,1);assert(initial<zip.size/8);assert.equal(remote.manifest.illustrations[0].offset,remote.text.indexOf('끝'));
const illApi=apiFor(ill),illId='local-'+ill.token,payload=await illApi.request(`/api/novels/${illId}/content?chunk=1`,{deferLocalIllustrations:true});assert.equal(payload.content,ordinary.text);assert.equal(payload.illustrations.length,1);const beforeAsset=illStats.bytes;assert(beforeAsset<zip.size/4);const image=await illApi.readIllustration(illId,0,payload.localIllustrationRevision);assert.equal(image.size,png.length+4*1024**2);assert(illStats.bytes>beforeAsset);illApi.dispose();ill.close();
// Large stored text member exceeds single request cap but remains within parser
// policy: two bounded requests and original UTF-16 placement/hash checks.
const bigParts=[],largeText=Buffer.alloc(RANGE_MAX+100,0x61);await writeStoredZip([{name:'book.txt',buffer:largeText},{name:'illustrations.json',buffer:Buffer.from(JSON.stringify({format:'novelpia-illustrated-txt',version:1,text_file:'book.txt',illustrations:[]}))}],v=>bigParts.push(v));
const bigZip=new Blob(bigParts),big=await source('Large_TXT+일러스트.zip',bigZip);const bigParsed=await parseRemoteSource(big.resource,big.resource.token);assert.equal(bigParsed.text.length,largeText.length);assert(big.stats.max<=RANGE_MAX);big.resource.close();
// A queued burst must never exceed two active requests; aborting a queued
// operation doesn't consume a slot and closing cancels queued+active work.
let release;const gate=new Promise(r=>release=r);const burst=await source('Burst.txt',new Blob([new Uint8Array(100)]),{hook:async({signal})=>{await Promise.race([gate,new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))]);}});
const jobs=[burst.resource.readRange(0,10),burst.resource.readRange(10,20)];const ac=new AbortController(),queued=burst.resource.readRange(20,30,ac.signal),fourth=burst.resource.readRange(30,40);ac.abort();await assert.rejects(queued);assert.equal(burst.stats.peak,2);release();await Promise.all([...jobs,fourth]);assert.equal(burst.stats.peak,2);assert.equal(burst.stats.calls,3);burst.resource.close();
console.log(JSON.stringify({pass:'standalone-stage8-text-and-illustrated-range',txtCases,txtRequestedBytes:txtBytes,txtUtf16Parity:true,chapterAndContentApi:true,txtReadsAfterScan:0,illustratedZipBytes:zip.size,illustratedInitialBytes:initial,illustrationPlacementParity:true,largeMemberBounded:true,rangeQueuePeak:burst.stats.peak,queuedAbort:true,realZip:true,liveProvider:false,browserBoot:false}));
