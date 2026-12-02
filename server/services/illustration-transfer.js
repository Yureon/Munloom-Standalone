'use strict';
const zlib=require('zlib'),{promisify}=require('util');
const {acceptedContentEncodings}=require('../utils/http-content-encoding');
const gzip=promisify(zlib.gzip),brotli=promisify(zlib.brotliCompress);
// A bounded LRU stores both beneficial and negative decisions; simultaneous
// requests join one task. No periodic sweep or synchronous image compression.
function createIllustrationTransfer({maxBytes=16*1024*1024,maxEntries=256}={}){
  const cache=new Map(),pending=new Map();let bytes=0,active=0;
  const touch=(key,value)=>{if(cache.has(key))bytes-=cache.get(key).data?.length||0;cache.delete(key);cache.set(key,value);bytes+=value.data?.length||0;
    while(bytes>maxBytes||cache.size>maxEntries){const first=cache.keys().next().value;bytes-=cache.get(first).data?.length||0;cache.delete(first);}};
  async function encode(image,header){
    // Display WebP is already compressed. Serve it without another CPU pass.
    if(image.variant==='webp-display')return image;
    for(const encoding of acceptedContentEncodings(header)){
      const key=image.etag+':'+encoding;
      let hit=cache.get(key);
      if(hit){touch(key,hit);if(hit.data)return{...image,data:hit.data,encoding,etag:image.etag.replace(/"$/, '-'+encoding+'"')};continue;}
      if(pending.has(key))hit=await pending.get(key);
      else{
        if(active>=2||image.data.length<1024||image.data.length>24*1024*1024)continue;
        const task=(async()=>{active++;try{
          const compressed=encoding==='br'?await brotli(image.data,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:4}}):await gzip(image.data,{level:6});
          const decision={data:image.data.length-compressed.length>=65?compressed:null};touch(key,decision);return decision;
        }catch{return{data:null};}finally{active--;pending.delete(key);}})();
        pending.set(key,task);hit=await task;
      }
      if(hit.data)return{...image,data:hit.data,encoding,etag:image.etag.replace(/"$/, '-'+encoding+'"')};
    }return image;
  }return{encode,status:()=>({entries:cache.size,bytes,pending:pending.size,active})};
}
module.exports={createIllustrationTransfer};
