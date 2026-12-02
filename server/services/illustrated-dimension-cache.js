'use strict';
const path=require('node:path');
const {createComicReadBudget}=require('./comic-read-budget');
const {validSize,sniffImageSize,identifyImageSize}=require('./illustration-dimensions');
const MAX_IMAGE_BYTES=24*1024**2;
const JPEG_PREFIX=256*1024;
const CACHE_LIMIT=1024;
function layoutSize(value){
  const size=validSize(value?.width,value?.height);
  return size&&size.width*size.height<=80_000_000?size:null;
}
// Metadata is advisory; no image bytes/DOM are retained. A separate bounded
// admission queue prevents ordinary illustration probes from flooding CBZ reads.
function createIllustratedDimensionCache(readEntry){
  const cache=new Map(),jobs=new Map();
  const budget=createComicReadBudget({maxActive:2,maxBytes:48*1024**2,maxQueued:32,maxWaitMs:1500});
  const keyFor=(bundle,name)=>`${bundle.imageRevision}:${name}`;
  let headerReads=0,fullAvifReads=0,hits=0;
  function remember(bundle,name,value){
    const size=layoutSize(value),key=keyFor(bundle,name);
    if(cache.has(key))cache.delete(key);
    cache.set(key,size);
    while(cache.size>CACHE_LIMIT)cache.delete(cache.keys().next().value);
    return size;
  }
  function known(bundle,item){const key=keyFor(bundle,item.file);return !!layoutSize(item.dimensions)||cache.has(key)||jobs.has(key);}
  async function get(bundle,item){
    const manifestSize=layoutSize(item.dimensions);if(manifestSize)return manifestSize;
    const name=item.file,key=keyFor(bundle,name);
    if(cache.has(key)){const value=cache.get(key);cache.delete(key);cache.set(key,value);hits++;return value;}
    if(jobs.has(key)){hits++;return jobs.get(key);}
    const entry=bundle.entries.get(name);
    if(!entry||!entry.uncompressed||Math.max(entry.compressed,entry.uncompressed)>MAX_IMAGE_BYTES)return null;
    const ext=path.extname(name).toLowerCase(),avif=ext==='.avif',prefix=/^\.jpe?g$/.test(ext)?JPEG_PREFIX:64;
    // AVIF retains the previous bounded identify fallback rather than guessing
    // an aspect ratio from an arbitrary ISO box. All common formats use prefixes.
    const weight=avif?entry.compressed+entry.uncompressed:Math.min(entry.compressed,prefix===64?4096:JPEG_PREFIX)+Math.min(entry.uncompressed,prefix)+16384;
    if(jobs.size>=34)return null;
    const job=budget.run(weight,async()=>{
      if(avif){
        fullAvifReads++;
        const data=await readEntry(bundle.source,entry,MAX_IMAGE_BYTES,bundle.fingerprint);
        const size=layoutSize(await identifyImageSize(data,ext));
        return size?remember(bundle,name,size):null; // transient decoder failures retry later
      }
      headerReads++;
      const data=await readEntry(bundle.source,entry,MAX_IMAGE_BYTES,bundle.fingerprint,prefix);
      const size=layoutSize(sniffImageSize(data,ext));
      // Do not overwrite a full-read discovery that raced with this probe.
      if(cache.get(key))return cache.get(key);
      return remember(bundle,name,size);
    }).catch(err=>{if(err?.statusCode===409)throw err;return null;}).finally(()=>jobs.delete(key));
    jobs.set(key,job);return job;
  }
  return {known,get,remember,diagnostics:()=>({entries:cache.size,pending:jobs.size,headerReads,fullAvifReads,hits,...budget.diagnostics()})};
}
module.exports={createIllustratedDimensionCache,layoutSize};
