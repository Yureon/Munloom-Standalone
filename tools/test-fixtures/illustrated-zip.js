'use strict';
const fs=require('node:fs'),zlib=require('node:zlib');
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1;return n>>>0;});
function crc32(bytes){let crc=0xffffffff;for(const byte of bytes)crc=table[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function writeZip(file,entries){
 const fd=fs.openSync(file,'w'),central=[];let offset=0;
 try{
  for(const entry of entries){
   const name=Buffer.from(entry.name),body=Buffer.isBuffer(entry.data)?entry.data:Buffer.from(entry.data),method=entry.deflate?8:0,compressed=method?zlib.deflateRawSync(body):body,checksum=crc32(body);
   const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(method,8);local.writeUInt32LE(checksum,14);local.writeUInt32LE(compressed.length,18);local.writeUInt32LE(body.length,22);local.writeUInt16LE(name.length,26);
   const header=Buffer.alloc(46);header.writeUInt32LE(0x02014b50);header.writeUInt16LE(20,4);header.writeUInt16LE(20,6);header.writeUInt16LE(0x800,8);header.writeUInt16LE(method,10);header.writeUInt32LE(checksum,16);header.writeUInt32LE(compressed.length,20);header.writeUInt32LE(body.length,24);header.writeUInt16LE(name.length,28);header.writeUInt32LE(offset,42);
   for(const buffer of [local,name,compressed])fs.writeFileSync(fd,buffer);central.push(header,name);offset+=local.length+name.length+compressed.length;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);fs.writeFileSync(fd,directory);fs.writeFileSync(fd,end);
 }finally{fs.closeSync(fd);}
}
module.exports={writeZip};
