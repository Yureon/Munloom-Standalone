#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {performance}=require('node:perf_hooks');
const sharp=require(process.env.MUNLOOM_SHARP_MODULE||'sharp');
const {engine,createNativeImageEngine,simpleDisplayPng}=require('../../server/services/native-image-engine');
const {makeDisplayWebp}=require('../../server/services/illustration-display-webp');
const {sniffImageSize,identifyImageSize}=require('../../server/services/illustration-dimensions');
const {createMetadataCoverThumbnailService}=require('../../server/services/metadata-cover-thumbnail-service');
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
async function main(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'v1178-image-'));let service,handle;
 const fallback=createNativeImageEngine({workerPath:path.join(root,'missing.js'),idleMs:20});
 const slowPath=path.join(root,'slow.js');fs.writeFileSync(slowPath,"process.on('message',()=>{});\n");const slow=createNativeImageEngine({workerPath:slowPath,idleMs:20});
 try{
  const w=2400,h=1600,raw=Buffer.alloc(w*h*3);let seed=4123;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const i=(y*w+x)*3;raw[i]=(x/9+y/10+(seed>>>28))&255;raw[i+1]=(y/7+(seed>>>28))&255;raw[i+2]=(x/8+(seed>>>28))&255;}
  const input=await sharp(raw,{raw:{width:w,height:h,channels:3}}).jpeg({quality:93}).toBuffer();
  const png=await sharp(raw,{raw:{width:w,height:h,channels:3}}).png({compressionLevel:1}).toBuffer();
  const src=path.join(root,'source.jpg');fs.writeFileSync(src,input);handle=await fs.promises.open(src,'r');
  service=createMetadataCoverThumbnailService({coverDir:root,concurrency:1,logger:{warn(){}}});
  const timings={legacy:[],native:[]};
  for(let n=0;n<6;n++)for(const mode of (n%2?['native','legacy']:['legacy','native'])){
   process.env.IMAGE_NATIVE_ENGINE=mode==='native'?'sharp':'imagemagick';
   const id=(n*2+(mode==='native'?1:0)).toString(16).padStart(64,'0');
   const t=performance.now(),file=await service.ensureThumbnail(id,{handle});const ms=performance.now()-t;
   assert(file,'cover output');const m=await sharp(file).metadata();assert.equal(m.format,'webp');assert.equal(m.width,448);assert.equal(m.height,299);
   if(n)timings[mode].push(ms);
  }
  assert.equal(engine.getStatus().completed,6);assert.equal(engine.getStatus().starts,1,'warm jobs reuse process');
  const compare={legacy:[],native:[]};let output,legacyOutput;
  for(let n=0;n<3;n++)for(const mode of (n%2?['native','legacy']:['legacy','native'])){
   process.env.IMAGE_NATIVE_ENGINE=mode==='native'?'sharp':'imagemagick';
   const t=performance.now(),out=await makeDisplayWebp(png);compare[mode].push(performance.now()-t);
   assert(out);assert.deepEqual(sniffImageSize(out,'.webp'),{width:w,height:h});if(mode==='native')output=out;else legacyOutput=out;
  }
  assert(simpleDisplayPng(png));assert.equal(engine.getStatus().completed,9);
  const sourcePixels=await sharp(png).raw().toBuffer();
  const rmse=async out=>{const decoded=await sharp(out).raw().toBuffer();assert.equal(decoded.length,sourcePixels.length);let sum=0;for(let i=0;i<decoded.length;i++)sum+=(decoded[i]-sourcePixels[i])**2;return Math.sqrt(sum/decoded.length);};
  const displayRmse={legacy:await rmse(legacyOutput),native:await rmse(output)};assert(displayRmse.native<=displayRmse.legacy*1.1+0.1,'native fixture quality must not materially degrade');
  const rgba=Buffer.alloc(512*512*4);for(let i=0;i<rgba.length;i+=4){rgba[i]=i%251;rgba[i+1]=(i>>>4)%251;rgba[i+2]=100;rgba[i+3]=(i>>>2)%256;}
  const alphaPng=await sharp(rgba,{raw:{width:512,height:512,channels:4}}).png({compressionLevel:0}).toBuffer();
  const req={kind:'display',data:alphaPng,maxPixels:8*1024*1024,maxOutputBytes:alphaPng.length};
  process.env.IMAGE_NATIVE_ENGINE='sharp';
  const alpha=await engine.render(req,3500);assert(alpha);const alphaRaw=await sharp(alpha).ensureAlpha().raw().toBuffer();for(let i=3;i<rgba.length;i+=4)assert.equal(alphaRaw[i],rgba[i]);
  const first=engine.render(req,3500);assert.equal(await engine.render(req,3500),null);assert(await first);assert(engine.getStatus().busy>0);
  assert.equal(await engine.render({...req,maxPixels:100},3500),null);assert.equal(await engine.render({...req,data:Buffer.from('invalid')},3500),null);
  assert.equal(await fallback.render(req,1500),null);assert.equal(fallback.getStatus().failed,1);assert.equal(await slow.render(req,250),null);assert.equal(slow.getStatus().timeout,1);
  const avif=await sharp(input).resize(64,40).avif().toBuffer();assert.deepEqual(await identifyImageSize(avif,'.avif'),{width:64,height:40});
  const oriented=await sharp(raw,{raw:{width:w,height:h,channels:3}}).jpeg().withMetadata({orientation:6}).toBuffer();
  assert.equal(await engine.render({kind:'cover',data:oriented,width:448,quality:72,maxPixels:8*1024*1024,maxOutputBytes:768*1024},3500),null);
  const oldCompleted=engine.getStatus().completed;const cached=await service.ensureThumbnail('0'.repeat(64),{handle});assert(cached);assert.equal(engine.getStatus().completed,oldCompleted);
  await new Promise(r=>setTimeout(r,5200));assert.equal(engine.getStatus().running,false);
  const savedModule=process.env.MUNLOOM_SHARP_MODULE;
  process.env.MUNLOOM_SHARP_MODULE=path.join(root,'missing-sharp');
  try{const legacyFallback=await service.ensureThumbnail('f'.repeat(64),{handle});assert(legacyFallback);assert.equal((await sharp(legacyFallback).metadata()).format,'webp');assert(engine.getStatus().backoff);}
  finally{if(savedModule===undefined)delete process.env.MUNLOOM_SHARP_MODULE;else process.env.MUNLOOM_SHARP_MODULE=savedModule;}
  console.log(JSON.stringify({pass:'v1178-native-image-smoke',sharp:sharp.versions.sharp,vips:sharp.versions.vips,coverMs:{legacy:median(timings.legacy),native:median(timings.native)},displayMs:{legacy:median(compare.legacy),native:median(compare.native)},displayRmse,pngBytes:png.length,displayBytes:output.length,legacyDisplayBytes:legacyOutput.length,alphaPixels:512*512,status:engine.getStatus(),avif:true,cacheReuse:true},null,2));
 }finally{engine.stop();fallback.stop();slow.stop();if(service)await service.stop();if(handle)await handle.close();fs.rmSync(root,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
