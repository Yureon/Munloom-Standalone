import {SHA256Stream} from '../local/sha256-stream.mjs';

const MAX_FILES=100,MAX_METADATA_BYTES=4*1024**2,MAX_SOURCE_BYTES=2*1024**3;
const coverName=/^covers\/[a-f0-9]{64}\.[a-z0-9]+$/i;
const textName=/^\d{3}-[^/\\]+\.txt$/i;
const crcTables=[Uint32Array.from({length:256},(_,initial)=>{
 let value=initial;
 for(let i=0;i<8;i++)value=value&1?(value>>>1)^0xedb88320:value>>>1;
 return value;
})];
for(let i=1;i<8;i++)crcTables.push(crcTables[i-1].map(value=>crcTables[0][value&255]^(value>>>8)));
const [crc0,crc1,crc2,crc3,crc4,crc5,crc6,crc7]=crcTables;
const decoder=new TextDecoder('utf-8',{fatal:true});
const marker=new TextEncoder().encode('stored-batch-v2\0');
const mime={'png':'image/png','jpg':'image/jpeg','jpeg':'image/jpeg','webp':'image/webp','avif':'image/avif','gif':'image/gif','bmp':'image/bmp'};

function invalidZip(){
 return Object.assign(new Error('ZIP 본문이 손상되었습니다.'),{code:'DOWNLOAD_ZIP_INVALID'});
}
function validSize(bytes){
 return Number.isSafeInteger(bytes)&&bytes>=0&&bytes<=MAX_SOURCE_BYTES;
}
function updateCrc(crc,bytes,offset,limit){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 for(;offset+8<=limit;offset+=8){
  const a=view.getUint32(offset,true)^crc,b=view.getUint32(offset+4,true);
  crc=crc7[a&255]^crc6[(a>>>8)&255]^crc5[(a>>>16)&255]^crc4[a>>>24]^
      crc3[b&255]^crc2[(b>>>8)&255]^crc1[(b>>>16)&255]^crc0[b>>>24];
 }
 for(;offset<limit;offset++)crc=crc0[(crc^bytes[offset])&255]^(crc>>>8);
 return crc;
}
function parseManifest(bytes,revision){
 if(new SHA256Stream().update(marker).update(bytes).digestHex()!==revision)throw invalidZip();
 let manifest;
 try{manifest=JSON.parse(decoder.decode(bytes));}catch{throw invalidZip();}
 if(manifest?.schemaVersion!==1||!Array.isArray(manifest.files)||!manifest.files.length||manifest.files.length>MAX_FILES||
    !Array.isArray(manifest.entries)||manifest.entries.length<manifest.files.length||manifest.entries.length>2*MAX_FILES)throw invalidZip();
 const files=new Map(),coverUses=new Map(),seen=new Set();
 for(const file of manifest.files){
  if(!file||typeof file.path!=='string'||!textName.test(file.path)||!validSize(file.bytes)||files.has(file.path)||
     typeof file.coverPath!=='string'||(file.coverPath&&!coverName.test(file.coverPath)))throw invalidZip();
  files.set(file.path,file);
  if(file.coverPath)coverUses.set(file.coverPath,(coverUses.get(file.coverPath)||0)+1);
 }
 let total=0;
 for(const entry of manifest.entries){
  if(!entry||typeof entry.name!=='string'||!validSize(entry.bytes)||seen.has(entry.name))throw invalidZip();
  const file=files.get(entry.name);
  if(file?file.bytes!==entry.bytes||file.coverPath&&!seen.has(file.coverPath):!coverUses.has(entry.name))throw invalidZip();
  seen.add(entry.name);
  total+=entry.bytes;
 }
 if(seen.size!==files.size+coverUses.size||total+bytes.byteLength>MAX_SOURCE_BYTES)throw invalidZip();
 return {entries:manifest.entries,files,coverUses};
}

// Parse just the local entry headers, manifest and descriptors. Each file
// borrows Blob slices from the transfer, so verifying it does not copy its
// bytes into a second file-sized JavaScript buffer.
export function createStoredBatchReader({revision,onFile,signal}){
 let phase='header',fixed=new Uint8Array(30),wrote=0,manifest,index=0,entry;
 const covers=new Map();
 function expect(next,bytes){
  phase=next;fixed=new Uint8Array(bytes);wrote=0;
 }
 async function finishEntry(crc){
  if(((entry.crc^0xffffffff)>>>0)!==crc)throw invalidZip();
  const content=new Blob(entry.parts);
  if(!manifest){
   manifest=parseManifest(new Uint8Array(await content.arrayBuffer()),revision);
  }else{
   const file=manifest.files.get(entry.name);
   if(file){
    const cover=file.coverPath?covers.get(file.coverPath):null;
    if(file.coverPath&&!cover)throw invalidZip();
    signal?.throwIfAborted();
    await onFile(file,content,cover);
    if(cover&&manifest.coverUses.get(file.coverPath)===1)covers.delete(file.coverPath);
    else if(cover)manifest.coverUses.set(file.coverPath,manifest.coverUses.get(file.coverPath)-1);
   }else{
    const extension=entry.name.slice(entry.name.lastIndexOf('.')+1).toLowerCase();
    covers.set(entry.name,new Blob([content],{type:mime[extension]||'application/octet-stream'}));
   }
   index++;
  }
  entry=null;
  if(index===manifest.entries.length)expect('tail',0);
  else expect('header',30);
 }
 async function endBody(){
  if(manifest)expect('descriptor',16);
  else await finishEntry(entry.expectedCrc);
 }
 async function readFixed(){
  const view=new DataView(fixed.buffer);
  if(phase==='header'){
   const prefix=!manifest;
   const nameBytes=view.getUint16(26,true);
   if(view.getUint32(0,true)!==0x04034b50||view.getUint16(6,true)!==(prefix?0x800:0x808)||
      view.getUint16(8,true)!==0||view.getUint16(28,true)!==0||!nameBytes||nameBytes>1024)throw invalidZip();
   const compressed=view.getUint32(18,true),size=view.getUint32(22,true);
   if(prefix?size===0||size>MAX_METADATA_BYTES||size!==compressed:size!==0||compressed!==0)throw invalidZip();
   const expected=prefix?{name:'metadata.json',bytes:size}:manifest.entries[index];
   entry={...expected,expectedCrc:view.getUint32(14,true),crc:0xffffffff,remaining:expected.bytes,parts:[]};
   expect('name',nameBytes);
  }else if(phase==='name'){
   let name;
   try{name=decoder.decode(fixed);}catch{throw invalidZip();}
   if(name!==entry.name)throw invalidZip();
   if(entry.remaining)expect('body',0);
   else await endBody();
  }else{
   if(view.getUint32(0,true)!==0x08074b50||view.getUint32(8,true)!==entry.bytes||
      view.getUint32(12,true)!==entry.bytes)throw invalidZip();
   await finishEntry(view.getUint32(4,true));
  }
 }
 return {
  get finished(){return phase==='tail';},
  async push(bytes,blob){
   let offset=0;
   while(offset<bytes.byteLength&&phase!=='tail'){
    signal?.throwIfAborted();
    if(phase==='body'){
     const take=Math.min(entry.remaining,bytes.byteLength-offset),limit=offset+take;
     entry.crc=updateCrc(entry.crc,bytes,offset,limit);
     entry.remaining-=take;entry.parts.push(blob.slice(offset,limit));offset=limit;
     if(!entry.remaining)await endBody();
    }else{
     const take=Math.min(fixed.length-wrote,bytes.byteLength-offset);
     fixed.set(bytes.subarray(offset,offset+take),wrote);wrote+=take;offset+=take;
     if(wrote===fixed.length)await readFixed();
    }
   }
  }
 };
}
