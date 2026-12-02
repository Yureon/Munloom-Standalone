'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),zlib=require('node:zlib');
const {zipEntries}=require('../../server/utils/txt-batch-zip');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const graph=JSON.parse(execFileSync(process.execPath,['--experimental-vm-modules',path.join(__dirname,'v1182-offline-entry-graph-smoke.js')],{encoding:'utf8'}).trim());
assert.equal(graph.results.length,2);const modules=graph.results.reduce((n,x)=>n+x.staticModules,0);
(async()=>{
 const expected=new Map([['001-한글 제목.txt',Buffer.from('unicode 😀 original\r\n'.repeat(4096))],['002-empty.txt',Buffer.alloc(0)],['metadata.json',Buffer.from('{"schemaVersion":1}')]]);
 for(const store of [false,true]){
  const chunks=[];for await(const chunk of zipEntries([...expected].map(([name,buffer])=>({name,buffer,bytes:buffer.length})),{store}))chunks.push(chunk);const zip=Buffer.concat(chunks),end=zip.length-22;assert.equal(zip.readUInt32LE(end),0x06054b50);assert.equal(zip.readUInt16LE(end+10),expected.size);let at=zip.readUInt32LE(end+16);
  for(const [name,original]of expected){assert.equal(zip.readUInt32LE(at),0x02014b50);const length=zip.readUInt16LE(at+28),compressed=zip.readUInt32LE(at+20),bytes=zip.readUInt32LE(at+24),offset=zip.readUInt32LE(at+42),method=zip.readUInt16LE(at+10);assert.equal(zip.subarray(at+46,at+46+length).toString(),name);assert.equal(bytes,original.length);const start=offset+30+zip.readUInt16LE(offset+26)+zip.readUInt16LE(offset+28),body=zip.subarray(start,start+compressed),decoded=method===8?zlib.inflateRawSync(body):body;assert.deepEqual(decoded,original);assert.equal(method,store?0:8);at+=46+length;}
 }
 const abort=new AbortController();abort.abort();await assert.rejects(async()=>{for await(const _ of zipEntries([{name:'file.txt',buffer:Buffer.from('x'),bytes:1}],{signal:abort.signal})){};});
 const {createStoredBatchReader}=await import('../../public/scripts/rebuild/features/txt-batch-stream.mjs');
 const coverPath='covers/'+'4'.repeat(64)+'.png',cover=Buffer.from('cover fixture');
 const first=Buffer.from('첫 번째 😀\r\n'),second=Buffer.from('second');
 const fileEntries=[[coverPath,cover],['001-첫 번째.txt',first],['002-empty.txt',Buffer.alloc(0)],['003-second.txt',second]];
 const manifest=Buffer.from(JSON.stringify({schemaVersion:1,
  entries:fileEntries.map(([name,buffer])=>({name,bytes:buffer.length})),
  files:fileEntries.slice(1).map(([name,buffer])=>({path:name,bytes:buffer.length,coverPath}))}));
 const revision=createHash('sha256').update('stored-batch-v2\0').update(manifest).digest('hex');
 const input=[{name:'metadata.json',buffer:manifest,bytes:manifest.length,store:true},...fileEntries.map(([name,buffer])=>({name,buffer,bytes:buffer.length}))];
 const chunks=[];for await(const chunk of zipEntries(input,{store:true}))chunks.push(chunk);
 const archive=Buffer.concat(chunks);
 const prefixSize=30+Buffer.byteLength('metadata.json')+manifest.length;
 const throughFirst=prefixSize+fileEntries.slice(0,2).reduce((n,[name,buffer])=>n+46+Buffer.byteLength(name)+buffer.length,0);
 const registered=[];
 const stream=createStoredBatchReader({revision,onFile:async(file,blob,coverBlob)=>{
  registered.push([file.path,Buffer.from(await blob.arrayBuffer()),Buffer.from(await coverBlob.arrayBuffer())]);
 }});
 const feed=async (reader,bytes,stride)=>{
  for(let i=0;i<bytes.length;i+=stride){const part=bytes.subarray(i,i+stride);await reader.push(part,new Blob([part]));}
 };
 await feed(stream,archive.subarray(0,throughFirst-1),13);
 assert.equal(registered.length,0,'wait for the entire signed descriptor');
 await feed(stream,archive.subarray(throughFirst-1,throughFirst),1);
 assert.deepEqual(registered,[[fileEntries[1][0],first,cover]]);
 assert.equal(stream.finished,false);
 await feed(stream,archive.subarray(throughFirst),7);
 assert.equal(stream.finished,true);
 assert.deepEqual(registered,fileEntries.slice(1).map(([name,buffer])=>[name,buffer,cover]));
 let accepted=0;
 const corrupt=Buffer.from(archive);
 const secondBody=throughFirst+46+Buffer.byteLength(fileEntries[2][0])+30+Buffer.byteLength(fileEntries[3][0]);
 corrupt[secondBody]^=1;
 const damaged=createStoredBatchReader({revision,onFile:()=>{accepted++;}});
 await assert.rejects(feed(damaged,corrupt,23),{code:'DOWNLOAD_ZIP_INVALID'});
 assert.equal(accepted,2,'preserve earlier files and reject a corrupted later body');
 const wrongRevision=createStoredBatchReader({revision:'f'.repeat(64),onFile:()=>assert.fail('wrong revision reached storage')});
 await assert.rejects(feed(wrongRevision,archive,37),{code:'DOWNLOAD_ZIP_INVALID'});
 console.log(JSON.stringify({progressiveBatchZip:true,firstFileBytes:throughFirst,totalBytes:archive.length,crcGuard:true,sourceRevisionGuard:true,sharedCoverReused:true}));
 console.log(JSON.stringify({pass:'v1077-core-and-zip-smoke',actualOfflineCoreImports:true,modules,deflate:true,storeFallback:true,unicodeFilenames:true,emptyEntry:true,byteExact:true,cancelledStream:true}));
})().catch(error=>{console.error(error);process.exitCode=1;});
