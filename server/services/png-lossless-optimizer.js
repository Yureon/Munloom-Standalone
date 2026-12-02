'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib');
const {promisify}=require('util');
const {DISPLAY_WEBP_VERSION,makeDisplayWebp}=require('./illustration-display-webp');
const {sniffImageSize}=require('./illustration-dimensions');
const inflate=promisify(zlib.inflate),deflate=promisify(zlib.deflate);
const IMAGE_VARIANT_VERSION='reader-lossless-v5-original-resolution';
const PNG=Buffer.from([137,80,78,71,13,10,26,10]);
const MAX_INPUT_BYTES=24*1024*1024,MAX_DECODED_BYTES=128*1024*1024;
const table=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?(n>>>1)^0xedb88320:n>>>1;return n>>>0;});
function crc32(data){let c=0xffffffff;for(const byte of data)c=table[(c^byte)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
function chunk(type,data){const out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);out.write(type,4,4,'ascii');data.copy(out,8);out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4);return out;}
// Preserve the complete PNG scanline stream and every ancillary chunk. This
// also preserves alpha, palettes, ICC profiles, 16-bit pixels and APNG frames.
async function recompressPng(data){
  if(data.length>MAX_INPUT_BYTES||!data.subarray(0,8).equals(PNG))return data;
  const chunks=[],streams=[];let p=8,started=false,ended=false,idatEnded=false;
  while(p+12<=data.length){
    const length=data.readUInt32BE(p),end=p+length+12;
    if(end>data.length)throw Error('truncated PNG');
    const type=data.toString('ascii',p+4,p+8),raw=data.subarray(p,end);
    if(crc32(raw.subarray(4,-4))!==raw.readUInt32BE(raw.length-4))throw Error('PNG checksum mismatch');
    if(!chunks.length&&type!=='IHDR')throw Error('missing PNG header');
    if(type==='IDAT'){if(idatEnded)throw Error('nonconsecutive PNG data');started=true;streams.push(data.subarray(p+8,end-4));}
    else if(started)idatEnded=true;
    chunks.push({type,raw});p=end;if(type==='IEND'){ended=true;break;}
  }
  if(!ended||p!==data.length||!streams.length)return data;
  const pixels=await inflate(Buffer.concat(streams),{maxOutputLength:MAX_DECODED_BYTES});
  const compressed=await deflate(pixels,{level:9});
  if(compressed.length>=streams.reduce((n,b)=>n+b.length,0))return data;
  const output=[PNG];let inserted=false;
  for(const item of chunks){if(item.type==='IDAT'){if(!inserted){output.push(chunk('IDAT',compressed));inserted=true;}}else output.push(item.raw);}
  const result=Buffer.concat(output);return result.length<data.length?result:data;
}
function createIllustratedImageOptimizer({cacheDir,executable}){
  const pending=new Map(),decisions=new Map(),waiting=[];let active=0;
  const remember=(key,value)=>{decisions.delete(key);decisions.set(key,value);if(decisions.size>256)decisions.delete(decisions.keys().next().value);};
  async function limited(task){
    if(active>=2){if(waiting.length>=16)throw Object.assign(new Error('Image conversion queue busy'),{statusCode:503});await new Promise(resolve=>waiting.push(resolve));}
    else active++;
    try{return await task();}finally{const next=waiting.shift();if(next)next();else active--;}
  }
  async function get({signature,name,checksum,width,display=false,loadOriginal}){
    const ext=path.extname(name).toLowerCase();
    const mime=({'.gif':'image/gif','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.avif':'image/avif'})[ext]||'application/octet-stream';
    const webp=display&&width!=='original'&&ext==='.png';
    const policy=webp?DISPLAY_WEBP_VERSION:IMAGE_VARIANT_VERSION;
    const key=crypto.createHash('sha256').update(`${policy}:${signature}:${name}:${checksum}`).digest('hex');
    const target=path.join(cacheDir,key+(webp?'.webp':'.png')),marker=path.join(cacheDir,key+'.original');
    const wrap=(data,optimized=false,retryDisplay=false)=>{
      if(!data)return null;
      const variant=optimized?(webp?'webp-display':'png-lossless'):'original';
      return {data,mime:optimized&&webp?'image/webp':mime,etag:`"${key}-${variant}${optimized&&webp?'-'+crypto.createHash('sha256').update(data).digest('hex'):''}"`,variant,retryDisplay};
    };
    const original=async retryDisplay=>wrap(await loadOriginal(),false,retryDisplay);
    // Each policy shares one original-resolution result across reader widths.
    if(width==='original'||ext!=='.png')return original();
    if(pending.has(key))return pending.get(key);
    const task=(async()=>{
      const decision=decisions.get(key);
      if(decision?.until>Date.now())return original(webp&&decision.until!==Infinity);
      try{const stat=await fs.promises.lstat(target);
        if(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>=20&&stat.size<=MAX_INPUT_BYTES){
          const cached=await fs.promises.readFile(target);
          if(webp?sniffImageSize(cached,'.webp'):cached.subarray(0,8).equals(PNG))return wrap(cached,true);
        }
      }catch{}
      try{const st=await fs.promises.lstat(marker);if(st.isFile()&&!st.isSymbolicLink()){remember(key,{until:Infinity});return original();}}catch{}
      const result=await limited(async()=>{
        const data=await loadOriginal();
        if(!data)return null;
        try{
          const optimized=webp?await makeDisplayWebp(data,executable):await recompressPng(data);
          const use=!!optimized&&optimized.length<data.length;
          await fs.promises.mkdir(cacheDir,{recursive:true}).catch(()=>{});
          const destination=use?target:marker,temp=destination+'.'+process.pid+'.'+crypto.randomBytes(5).toString('hex')+'.tmp';
          try{await fs.promises.writeFile(temp,use?optimized:Buffer.alloc(0),{flag:'wx'});await fs.promises.rename(temp,destination);}
          catch{}finally{await fs.promises.rm(temp,{force:true}).catch(()=>{});}
          if(!use)remember(key,{until:Infinity});return wrap(use?optimized:data,use);
        }catch{remember(key,{until:Date.now()+60000});return wrap(data,false,webp);}
      });return result;
    })().catch(error=>{
      if(webp&&error.statusCode===503)return original(true);
      throw error;
    }).finally(()=>pending.delete(key));
    pending.set(key,task);return task;
  }return{get};
}
module.exports={createIllustratedImageOptimizer,IMAGE_VARIANT_VERSION,recompressPng,crc32,chunk};
