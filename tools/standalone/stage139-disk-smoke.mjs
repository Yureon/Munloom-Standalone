import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(path.resolve(process.argv[2],n)).href);
const source=await load('source-store.mjs'),{scanRangeText}=await load('range-text.mjs'),{LocalChunkIndex}=await load('scripts/rebuild/local/segment-index.mjs');
const MiB=1024**2,token='a'.repeat(64),id='local-'+token,dir=await fsp.mkdtemp(path.join(os.tmpdir(),'stage139-disk-'));
const hash=v=>createHash('sha256').update(v).digest('hex');
const markers=new Set();let shared=0,stats={},fault='',activeAbort=null;
const reset=()=>{stats={readBytes:0,readCalls:0,writeBytes:0,writeCalls:0,writeMax:0,closes:0,aborts:0};fault='';activeAbort=null;};
const missing=e=>{if(e.code==='ENOENT')throw new DOMException('missing','NotFoundError');throw e;};
const vault={async getFileHandle(name){const dest=path.join(dir,name);return {async createWritable(){const fd=await fsp.open(dest,'w');let closed=false;return {async write(bytes){stats.writeCalls++;stats.writeBytes+=bytes.byteLength;stats.writeMax=Math.max(stats.writeMax,bytes.byteLength);if(fault==='write')throw Error('fixture write failure');assert.equal((await fd.write(bytes)).bytesWritten,bytes.byteLength);if(fault==='abort')activeAbort.abort();},async close(){if(fault==='close')throw Error('fixture close failure');await fd.close();closed=true;stats.closes++;},async abort(){if(!closed)await fd.close();closed=true;stats.aborts++;}};},async getFile(){return fs.openAsBlob(dest);}};},async removeEntry(name){try{await fsp.unlink(path.join(dir,name));}catch(e){missing(e);}}};
const markerDir={async getFileHandle(name){markers.add(name);return {kind:'file'};},async removeEntry(name){markers.delete(name);}};
const locks={async request(_name,opts,fn){opts.signal?.throwIfAborted();if(opts.mode==='exclusive')return fn(shared?null:{});shared++;try{return await fn({});}finally{shared--;}}};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks,storage:{getDirectory:async()=>({getDirectoryHandle:async n=>n.includes('staging')?markerDir:vault}),estimate:async()=>({quota:2**31,usage:0})}}});
globalThis.FileSystemFileHandle=class{createWritable(){}};
function fixture(size){const bytes=Buffer.alloc(size,97);Buffer.from('\uFEFFEP.1: 시작\r\n').copy(bytes);Buffer.from('😀').copy(bytes,256*1024-1);Buffer.from('\r\n').copy(bytes,512*1024-1);Buffer.from('\r\n끝\r').copy(bytes,size-Buffer.byteLength('\r\n끝\r'));return bytes;}
function normalized(raw,enc='utf-8'){return new TextDecoder(enc,{fatal:true}).decode(raw).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');}
async function trackedFile(raw){const name='input.bin',filePath=path.join(dir,name);await fsp.writeFile(filePath,raw);const blob=await fs.openAsBlob(filePath);return {name:'fixture.txt',size:blob.size,lastModified:0,slice(a,b){stats.readCalls++;stats.readBytes+=b-a;return blob.slice(a,b);}};}
async function empty(){assert.deepEqual((await fsp.readdir(dir)).filter(n=>n!=='input.bin'),[]);assert.equal(shared,0);}
async function measured(raw,file,expected,kind='stored'){
 reset();const start=performance.now();const snapshot=kind==='stored'?await source.parseLargeStoredText(file,token,{expectedHash:expected.hash,expectedRawHash:expected.rawHash}):await source.parseRemoteSource({kind:'remote-range',token,name:file.name,size:file.size,readRange:async(a,b)=>file.slice(a,b)},token);const elapsed=performance.now()-start;
 try{assert.equal(snapshot.book.contentHash,expected.hash);if(kind==='stored')assert.equal(snapshot.rawHash,expected.rawHash);assert.equal(snapshot.book.chars,expected.text.length);assert.deepEqual(snapshot.manifest,expected.manifest);for(const at of [0,65535,256*1024-5,512*1024-5,expected.text.length-100])assert.equal(await snapshot.readTextRange(at,at+50),expected.text.slice(at,at+50));assert.equal(shared,1);assert.equal(stats.writeBytes,expected.text.length*2);return {ms:elapsed,...stats};}finally{await snapshot.close();await empty();assert.equal(markers.size,0);}
}
function proof(raw,enc){const text=normalized(raw,enc),digest=hash(text),idx=new LocalChunkIndex();for(let i=0;i<text.length;i+=65536)idx.add(text.slice(i,i+65536));return {text,hash:digest,rawHash:hash(raw),manifest:idx.finish(id,digest)};}
try{
 if(process.argv.includes('--bench')){for(const size of [33*MiB,64*MiB]){const raw=fixture(size),file=await trackedFile(raw),expected=proof(raw);for(const kind of ['stored','remote']){const samples=[];for(let i=0;i<(size===64*MiB?2:4);i++){const s=await measured(raw,file,expected,kind);if(i)samples.push(s);}console.log(JSON.stringify({size,kind,samples,medianMs:samples.map(s=>s.ms).sort((a,b)=>a-b)[Math.floor(samples.length/2)]}));}}}
 else{
  const raw=fixture(33*MiB+3),file=await trackedFile(raw),expected=proof(raw),s=await measured(raw,file,expected);assert.equal(s.readBytes,raw.length+4);assert.equal(s.writeCalls,Math.ceil(s.writeBytes/source.DISK_TEXT_WRITE_BYTES));assert.equal(s.writeMax,512*1024);assert.equal(s.closes,1);
  const r=await measured(raw,file,expected,'remote');assert.equal(r.readBytes,raw.length+4);assert.equal(r.writeCalls,s.writeCalls);
  for(const opts of [{expectedRawHash:'b'.repeat(64)},{expectedHash:'b'.repeat(64)}]){reset();await assert.rejects(source.parseLargeStoredText(file,token,opts),/Original file changed/);await empty();assert.equal(markers.size,0);}
  for(const mode of ['write','close','abort']){reset();fault=mode;activeAbort=new AbortController();await assert.rejects(source.parseLargeStoredText(file,token,{signal:activeAbort.signal}),/fixture|abort/i);await empty();assert.equal(stats.aborts,1);markers.clear();}
  // The same per-pass raw proof must survive an encoding retry without
  // counting bytes from the failed UTF-8 attempt. No real scratch needed here.
  for(const [enc,bytes] of [['euc-kr',Buffer.from([0x61,0xb0,0xa1,13,10,0x62])],['utf-16le',Buffer.from('\uFEFF한😀\r\n끝','utf16le')],['utf-16be',Buffer.from('\uFEFF한😀\r\n끝','utf16le').swap16()]]){
   let aborts=0,passes=0,parts=[];const result=await scanRangeText({size:bytes.length,readRange:async(a,b)=>new Blob([bytes.subarray(a,b)])},id,{rawProof:true,createSink:async()=>{passes++;parts=[];return {write:async s=>parts.push(s),finish:async()=>async(a,b)=>parts.join('').slice(a,b),abort:async()=>{aborts++;}};}});assert.equal(result.encoding,enc);assert.equal(result.rawHash,hash(bytes));assert.equal(result.hash,hash(normalized(bytes,enc)));assert.equal(await result.readTextRange(0,result.chars),normalized(bytes,enc));assert.equal(passes,enc==='euc-kr'?2:1);assert.equal(aborts,passes-1);
  }
  console.log(JSON.stringify({pass:'stage139-disk',stored:s,remote:r,rawAndNormalizedProof:true,encodingRetry:true,utf16BothEndian:true,mismatchCleanup:true,abortWriteCloseCleanup:true,actualBrowser:false,realFilesystem:true}));
 }
}finally{await fsp.rm(dir,{recursive:true,force:true});}
