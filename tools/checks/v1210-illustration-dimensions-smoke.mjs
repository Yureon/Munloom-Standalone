import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import zlib from 'node:zlib';import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {zip} from '../test-fixtures/illustrated-zip.mjs';
import {expectedIllustrationPayloadVersion} from '../../public/scripts/rebuild/features/reader/cache-store.mjs';
import {buildRowsForLoadedEntry} from '../../public/scripts/rebuild/features/reader/virtual-row-index-utils.mjs';
import {renderVirtualBodyHtml} from '../../public/scripts/rebuild/features/reader/virtual-row-renderer.mjs';
import {estimateSpreadIllustrationHeight} from '../../public/scripts/rebuild/features/reader/illustration-quality.mjs';
const require=createRequire(import.meta.url),{createIllustratedBundleService,readZipIndex}=require('../../server/services/illustrated-bundle-service'),{createNovelsContentRouteHandlers}=require('../../server/routes/novels-content-route-handlers'),{createIllustratedDimensionCache}=require('../../server/services/illustrated-dimension-cache'),{chunk}=require('../../server/services/png-lossless-optimizer');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'illustration1210-'));
function png(w,h){const head=Buffer.alloc(13);head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=2;const rows=crypto.randomBytes((w*3+1)*h);for(let i=0;i<h;i++)rows[i*(w*3+1)]=0;return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',zlib.deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);}
const art=png(800,400),replacement=png(320,640),text='가나다라마바사\n삽화 전\n삽화 후';
const filename='fixture_TXT+일러스트.zip',file=path.join(tmp,filename),other=path.join(tmp,'other_TXT+일러스트.zip');
function archive(data){return zip({'book.txt':text,'illustrations.json':JSON.stringify({format:'novelpia-illustrated-txt',version:1,text_file:'book.txt',illustrations:[{id:'art',file:'illustrations/a.png',available:true,utf16_offset:4},{id:'repeat',file:'illustrations/a.png',available:true,utf16_offset:10}]}),'illustrations/a.png':data});}
let originalOpen=fs.promises.open;
try{
 fs.writeFileSync(file,archive(art));fs.writeFileSync(other,archive(replacement));
 const entry=(await readZipIndex(file)).entries.get('illustrations/a.png');const dataStart=entry.localOffset+30+Buffer.byteLength(entry.name);let bytes=0,reads=0;
 fs.promises.open=async function(filePath,...args){const handle=await originalOpen.call(this,filePath,...args);if(path.resolve(String(filePath))===file){const read=handle.read.bind(handle);handle.read=async(...args)=>{const r=await read(...args);if(args[3]===dataStart){bytes+=r.bytesRead;reads++;}return r;};}return handle;};
 const svc=createIllustratedBundleService({libraryPath:tmp,cacheDir:path.join(tmp,'cache')}),format=s=>({text:s}),range={start:0,end:text.length,currentChunk:1,totalChunks:1},base='/api/novels/test/illustrations';
 const [first,second]=await Promise.all([svc.forChunk(file,range,format,{},base),svc.forChunk(file,range,format,{},base)]);
 assert.deepEqual(first,second);assert.deepEqual(first.map(x=>[x.offset,x.width,x.height]),[[4,800,400],[10,800,400]]);assert.equal(bytes,4096);assert.equal(reads,1);assert(entry.compressed>900000);assert.equal(svc.illustrationDimensionDiagnostics().headerReads,1);
 let baselineBytes=null;
 if(process.env.TXT_READER_QA_ILLUSTRATION_BASELINE_ROOT){
  const baselineRoot=path.resolve(process.env.TXT_READER_QA_ILLUSTRATION_BASELINE_ROOT);assert.equal(require(path.join(baselineRoot,'package.json')).version,'12.9.0');
  const {createIllustratedBundleService:old}=require(path.join(baselineRoot,'server/services/illustrated-bundle-service.js'));const before=bytes;
  const oldSvc=old({cacheDir:path.join(tmp,'old-cache'),libraryPath:tmp});assert.deepEqual(await oldSvc.forChunk(file,range,format,{},base),first);
  baselineBytes=bytes-before;assert.equal(baselineBytes,entry.compressed);bytes=before;reads=1;
 }
 const rev=new URL(first[0].src,'https://example.test').searchParams.get('rev');
 await svc.forChunk(other,range,format,{},base);assert.deepEqual(await svc.forChunk(file,range,format,{},base),first);assert.equal(bytes,4096,'metadata survives manifest eviction');
 const original=await svc.image(file,0,'original',{revision:rev});assert.deepEqual(original.data,art);assert.equal(original.revision,rev);assert.equal(bytes,4096+entry.compressed);
 const app={state:{current:{novel:{id:'test'},chapterView:{id:'3'}},readerSessionId:1,prefs:{readerReadingMode:'paged',readerPageCount:2,readerIllustrationWidthPercent:100,padV:36,padH:20,readerFontSize:18,lineHeight:1.8},search:{}},els:{reader:{clientWidth:820,clientHeight:993},content:{clientWidth:400}}};
 const rows=buildRowsForLoadedEntry({chunk:1,totalChunks:1,content:text,illustrations:first});const rendered=rows.filter(r=>r.type==='body').map(r=>renderVirtualBodyHtml(app,r)).join('');assert(rendered.includes('width="800" height="400"')&&rendered.includes('spread-illustration-size-v1208'));assert.equal(estimateSpreadIllustrationHeight(app,first[0],400,993,36,100),224);
 fs.writeFileSync(file,archive(replacement));const updated=await svc.forChunk(file,range,format,{},base);assert.deepEqual(updated.map(x=>[x.width,x.height]),[[320,640],[320,640]]);assert.notEqual(updated[0].src,first[0].src);assert.equal(await svc.image(file,0,'original',{revision:rev}),null);
 const aborted=new AbortController();aborted.abort();await assert.rejects(svc.forChunk(file,range,format,{},base,{signal:aborted.signal}),{name:'AbortError'});
 let authorized=true,search=false;const novel={id:'fixture',singlePath:filename};const routes=createNovelsContentRouteHandlers({setNoStore(){},getAuthorizedNovelForRead:async()=>authorized?{novel,auth:{access:{mode:'all'}}}:null,libraryPath:tmp,libraryService:{},illustratedBundleService:svc,contentService:{formatNovelText:format,parsePreprocessOptionsFromQuery:()=>({}),serializePreprocessOptions:()=>'',getContentChunkAsync:async()=>({...range,content:text,textHash:'a'.repeat(64)})},createRequestAbortContext:()=>({signal:new AbortController().signal,cleanup(){}}),isSearchScanRequest:()=>search,isFullSearchAllowedForAuth:()=>true,buildContentChunkEtag:()=>'',sendConditionalContentJson:(_q,r,b)=>r.json(b),isAbortError:()=>false,sendRouteError:(_r,e)=>{throw e;}});
 async function call(){const res={setHeader(){},status(){return this;},json(body){this.body=body;}};await routes.content({params:{novelId:'fixture'},query:{}},res);return res.body;}
 const payload=await call();assert.equal(payload.illustrationVersion,expectedIllustrationPayloadVersion({novel}));assert.deepEqual(payload.illustrations.map(x=>[x.width,x.height]),[[320,640],[320,640]]);search=true;assert.equal((await call()).illustrations,undefined);authorized=false;assert.equal(await call(),undefined);
 assert.equal(expectedIllustrationPayloadVersion({novel:{singlePath:'book.epub'}}),'v1041-illustration-layout-dimensions-1');assert.equal(expectedIllustrationPayloadVersion({novel:{isComic:true}}),'v1200-comic-layout-dimensions-1');
 // Advisory prefix metadata must not bypass whole-entry CRC on actual delivery.
 const damaged=archive(art);const eocd=damaged.length-22;let at=damaged.readUInt32LE(eocd+16);while(at<eocd){const n=damaged.readUInt16LE(at+28),name=damaged.toString('utf8',at+46,at+46+n);if(name==='illustrations/a.png'){damaged.writeUInt32LE((damaged.readUInt32LE(at+16)^1)>>>0,at+16);break;}at+=46+n+damaged.readUInt16LE(at+30)+damaged.readUInt16LE(at+32);}fs.writeFileSync(file,damaged);const advisory=await svc.forChunk(file,range,format,{},base);assert.equal(advisory[0].width,800);await assert.rejects(svc.image(file,0,'original'),/checksum mismatch/);
 // Only selected chunk entries are read; cap newly scheduled unique files.
 const small=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAEklEQVR4nGP8z4AdMOEQJ0MCAGSRAQfIidsoAAAAAElFTkSuQmCC','base64');
 const many=path.join(tmp,'many_TXT+일러스트.zip'),longText='a'.repeat(100),items=Array.from({length:66},(_,i)=>({id:String(i),file:`illustrations/${i}.png`,available:true,utf16_offset:i}));
 fs.writeFileSync(many,zip({'book.txt':longText,'illustrations.json':JSON.stringify({format:'novelpia-illustrated-txt',version:1,text_file:'book.txt',illustrations:items}),...Object.fromEntries(items.map(x=>[x.file,small]))}));
 const d0=svc.illustrationDimensionDiagnostics().headerReads;
 const one=await svc.forChunk(many,{start:0,end:1,currentChunk:1,totalChunks:2},format,{},base);assert.equal(one.length,1);assert.equal(svc.illustrationDimensionDiagnostics().headerReads-d0,1);
 const d1=svc.illustrationDimensionDiagnostics().headerReads,all=await svc.forChunk(many,{start:0,end:100,currentChunk:1,totalChunks:1},format,{},base);assert.equal(all.length,66);assert.equal(all.filter(x=>x.width).length,65);assert.equal(svc.illustrationDimensionDiagnostics().headerReads-d1,64);
 assert.equal((await svc.forChunk(many,{start:0,end:100,currentChunk:1,totalChunks:1},format,{},base)).filter(x=>x.width).length,66);
 // Gate pressure and bounded cache tested independently with controllable readers.
 let concurrent=0,peak=0;const mock=createIllustratedDimensionCache(async()=>{concurrent++;peak=Math.max(peak,concurrent);await new Promise(r=>setImmediate(r));concurrent--;return art.subarray(0,64);});
 const fake={imageRevision:'fake',source:'mock',fingerprint:'fixture',entries:new Map(Array.from({length:40},(_,i)=>[`illustrations/${i}.png`,{compressed:1000,uncompressed:2000}]))};
 const pressure=await Promise.all([...fake.entries.keys()].map(file=>mock.get(fake,{file})));assert.equal(peak,2);assert.equal(pressure.filter(Boolean).length,34);assert.equal(mock.diagnostics().pending,0);assert.deepEqual(await mock.get(fake,{file:'illustrations/39.png'}),{width:800,height:400});
 for(let i=0;i<1100;i++)mock.remember({imageRevision:String(i)},'a.png',{width:1,height:1});assert.equal(mock.diagnostics().entries,1024);
 console.log(JSON.stringify({pass:'v1210-illustration-dimensions',pngBytes:art.length,compressedBytes:entry.compressed,headerBytes:4096,baselineBytes,coalescedReads:1,manifestEvictionReuse:true,revisionInvalidation:true,crcOriginal:true,abort:true,acl:true,searchOmission:true,initialSpreadReservation:true,chunkProbeCap:64,epubComicVersionUnchanged:true,gatePeak:peak,gateAdmitted:34,cacheLimit:1024}));
}finally{fs.promises.open=originalOpen;fs.rmSync(tmp,{recursive:true,force:true});}
