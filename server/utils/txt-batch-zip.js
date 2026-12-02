'use strict';
const {Readable,Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {createDeflateRaw}=require('node:zlib');
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1;return n>>>0;});
const UINT32_MAX=0xffffffff, UINT16_MAX=0xffff;
async function* zipEntries(entries,{store=false,signal,allowZip64=false}={}){
 let offset=0;const central=[];
 const check=()=>{if(signal?.aborted)throw signal.reason||new Error('Download cancelled');if(!allowZip64&&offset>=UINT32_MAX)throw Error('ZIP size exceeded');};
 for(const entry of entries){
  check();
  const buffer=entry.loadBuffer?await entry.loadBuffer():entry.buffer;
  check();
  const name=Buffer.from(entry.name,'utf8'),start=offset,known=entry.store&&buffer,method=store||known?0:8,flags=known?0x800:0x808;
  const header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(flags,6);header.writeUInt16LE(method,8);header.writeUInt16LE(0x21,12);header.writeUInt16LE(name.length,26);
  let crc=0xffffffff,size=0,compressed=0;
  if(known){
   for(const byte of known)crc=table[(crc^byte)&255]^(crc>>>8);
   size=compressed=known.length;
   if(entry.bytes!=null&&entry.bytes!==size)throw Error('ZIP entry size changed');
   header.writeUInt32LE((crc^0xffffffff)>>>0,14);header.writeUInt32LE(size,18);header.writeUInt32LE(size,22);
  }
  yield header;yield name;offset+=header.length+name.length;
  if(known){offset+=known.length;check();yield known;}
  else{
  const input=buffer?Readable.from([buffer]):entry.handle.createReadStream({start:0,end:entry.bytes?entry.bytes-1:undefined,autoClose:false});
  const count=new Transform({transform(chunk,_encoding,callback){for(const b of chunk)crc=table[(crc^b)&255]^(crc>>>8);size+=chunk.length;callback(null,chunk);}});
  const output=store?count:createDeflateRaw({level:6});
  const task=pipeline(...(store?[input,count]:[input,count,output]),{signal});task.catch(()=>{});
  try{for await(const chunk of output){compressed+=chunk.length;offset+=chunk.length;check();yield chunk;}await task;}finally{input.destroy();count.destroy();output.destroy();await task.catch(()=>{});}
  if(size!==(entry.bytes??buffer?.length))throw Error('ZIP entry size changed');
  const descriptor=Buffer.alloc(16);descriptor.writeUInt32LE(0x08074b50);descriptor.writeUInt32LE((crc^0xffffffff)>>>0,4);descriptor.writeUInt32LE(compressed,8);descriptor.writeUInt32LE(size,12);yield descriptor;offset+=16;
  }
  const wideOffset=start>=UINT32_MAX;
  const record=Buffer.alloc(46);record.writeUInt32LE(0x02014b50);record.writeUInt16LE(wideOffset?45:20,4);record.writeUInt16LE(wideOffset?45:20,6);record.writeUInt16LE(flags,8);record.writeUInt16LE(method,10);record.writeUInt16LE(0x21,14);record.writeUInt32LE((crc^0xffffffff)>>>0,16);record.writeUInt32LE(compressed,20);record.writeUInt32LE(size,24);record.writeUInt16LE(name.length,28);record.writeUInt32LE(wideOffset?UINT32_MAX:start,42);
  if(wideOffset){
   const extra=Buffer.alloc(12);
   extra.writeUInt16LE(1);extra.writeUInt16LE(8,2);extra.writeBigUInt64LE(BigInt(start),4);
   record.writeUInt16LE(extra.length,30);central.push(record,name,extra);
  }else central.push(record,name);
 }
 const at=offset;for(const chunk of central){yield chunk;offset+=chunk.length;check();}
 const count=entries.length,size=offset-at;
 if(count>=UINT16_MAX||size>=UINT32_MAX||at>=UINT32_MAX){
  if(!allowZip64)throw Error('ZIP size exceeded');
  const end64=Buffer.alloc(56),locator=Buffer.alloc(20);
  end64.writeUInt32LE(0x06064b50);end64.writeBigUInt64LE(44n,4);
  end64.writeUInt16LE(45,12);end64.writeUInt16LE(45,14);
  end64.writeBigUInt64LE(BigInt(count),24);end64.writeBigUInt64LE(BigInt(count),32);
  end64.writeBigUInt64LE(BigInt(size),40);end64.writeBigUInt64LE(BigInt(at),48);
  locator.writeUInt32LE(0x07064b50);locator.writeBigUInt64LE(BigInt(offset),8);locator.writeUInt32LE(1,16);
  yield end64;yield locator;
 }
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Math.min(count,UINT16_MAX),8);end.writeUInt16LE(Math.min(count,UINT16_MAX),10);end.writeUInt32LE(Math.min(size,UINT32_MAX),12);end.writeUInt32LE(Math.min(at,UINT32_MAX),16);yield end;
}
module.exports={zipEntries};
