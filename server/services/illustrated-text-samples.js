'use strict';
const fs=require('node:fs'),zlib=require('node:zlib');
const {readZipIndex}=require('./illustrated-bundle-service');
const MAX_TEXT_BYTES=100*1024*1024;
const changed=()=>Object.assign(Error('File changed during fingerprint analysis'),{code:'LIBRARY_FINGERPRINT_CHANGED'});
function signature(stat){return [stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');}
async function readIllustratedTextSamples(filePath,{sampleBytes,signal,onRead=()=>{}}){
  const {entries,stat}=await readZipIndex(filePath,{textOnly:true,signal});
  const entry=entries.get('book.txt');
  if(!entry.uncompressed||entry.uncompressed>MAX_TEXT_BYTES||entry.compressed>MAX_TEXT_BYTES)throw Error('Illustrated book.txt exceeds fingerprint sample limits');
  const handle=await fs.promises.open(filePath,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  let source,inflate,streamHandle;
  try{
    if(signature(await handle.stat())!==signature(stat))throw changed();
    async function read(start,length){signal?.throwIfAborted();const buffer=Buffer.alloc(length);let done=0;while(done<length){const {bytesRead}=await handle.read(buffer,done,length-done,start+done);if(!bytesRead)throw Error('ZIP entry truncated');done+=bytesRead;onRead(bytesRead);}return buffer;}
    const header=await read(entry.localOffset,30),nameLength=header.readUInt16LE(26);
    if(header.readUInt32LE(0)!==0x04034b50||header.readUInt16LE(8)!==entry.method||(header.readUInt16LE(6)&1)||nameLength!==8||(await read(entry.localOffset+30,nameLength)).toString('utf8')!=='book.txt')throw Error('ZIP local entry mismatch');
    const start=entry.localOffset+30+nameLength+header.readUInt16LE(28);
    if(start+entry.compressed>entry.dataLimit)throw Error('ZIP entry crosses central directory');
    const bytes=entry.uncompressed,prefixLength=Math.min(sampleBytes,bytes);
    const middleStart=bytes>sampleBytes*2?Math.max(0,Math.floor(bytes*.25)-4):0;
    const middleLength=middleStart?Math.min(sampleBytes,bytes-middleStart):0;
    let prefixBuffer,middleBuffer;
    if(entry.method===0){
      if(entry.compressed!==bytes)throw Error('Stored ZIP entry size mismatch');
      prefixBuffer=await read(start,prefixLength);middleBuffer=middleLength?await read(start+middleStart,middleLength):Buffer.alloc(0);
    }else{
      prefixBuffer=Buffer.alloc(prefixLength);middleBuffer=Buffer.alloc(middleLength);
      const end=Math.max(prefixLength,middleStart+middleLength);let offset=0;
      streamHandle=await fs.promises.open(filePath,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
      if(signature(await streamHandle.stat())!==signature(stat))throw changed();
      source=streamHandle.createReadStream({start,end:start+entry.compressed-1,autoClose:true,highWaterMark:16384,signal});
      source.on('data',chunk=>onRead(chunk.length));inflate=zlib.createInflateRaw({chunkSize:16384});
      source.on('error',error=>inflate.destroy(error));source.pipe(inflate);
      try{
        for await(const chunk of inflate){
          signal?.throwIfAborted();
          if(offset+chunk.length>bytes)throw Error('ZIP output exceeds declared text size');
          if(offset<prefixLength)chunk.copy(prefixBuffer,offset,0,Math.min(chunk.length,prefixLength-offset));
          const from=Math.max(offset,middleStart),to=Math.min(offset+chunk.length,middleStart+middleLength);
          if(middleLength&&to>from)chunk.copy(middleBuffer,from-middleStart,from-offset,to-offset);
          offset+=chunk.length;if(offset>=end)break;
        }
      }finally{source.destroy();inflate.destroy();}
      if(offset<end)throw Error('ZIP text sample truncated');
    }
    signal?.throwIfAborted();
    if(signature(await handle.stat())!==signature(stat)||signature(await fs.promises.lstat(filePath))!==signature(stat))throw changed();
    return {prefixBuffer,middleBuffer,middleStart,bytes,stat};
  }finally{source?.destroy();inflate?.destroy();await streamHandle?.close();await handle.close();}
}
module.exports={readIllustratedTextSamples,signature};
