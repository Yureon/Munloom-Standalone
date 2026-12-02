'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const sharp=require(process.env.MUNLOOM_SHARP_MODULE||process.env.TXT_READER_SHARP_MODULE||'sharp');
const {engine}=require('../../server/services/native-image-engine');
const {createIllustratedBundleService}=require('../../server/services/illustrated-bundle-service');
(async()=>{
 const {zip}=await import('../test-fixtures/illustrated-zip.mjs');const root=fs.mkdtempSync(path.join(os.tmpdir(),'comic-native-'));const prev=process.env.IMAGE_NATIVE_ENGINE;process.env.IMAGE_NATIVE_ENGINE='sharp';
 try{
  const w=1600,h=1200,raw=Buffer.alloc(w*h*3);let seed=123;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const i=(y*w+x)*3;raw[i]=(x/9+y/10+(seed>>>27))&255;raw[i+1]=(y/7+(seed>>>27))&255;raw[i+2]=(x/8+(seed>>>27))&255;}
  const jpeg=await sharp(raw,{raw:{width:w,height:h,channels:3}}).jpeg({quality:95}).toBuffer();const file=path.join(root,'comic.cbz');fs.writeFileSync(file,zip({'page-1.jpg':jpeg}));const svc=createIllustratedBundleService({cacheDir:path.join(root,'cache')});const comic=await svc.loadComic(file),rev=comic.imageRevision;
  const [thumb,duplicateThumb]=await Promise.all([svc.comicThumbnail(file,0,rev),svc.comicThumbnail(file,0,rev)]);assert.equal(thumb,duplicateThumb);assert(thumb);assert.equal(thumb.variant,'comic-thumbnail');const tm=await sharp(thumb.data).metadata();assert.equal(tm.width,160);assert.equal(tm.height,120);assert(thumb.data.length<=128*1024);assert.equal(await svc.comicThumbnail(file,0,rev),thumb);
  const [preview,duplicatePreview]=await Promise.all([svc.comicDisplayPreview(file,0,1200,rev),svc.comicDisplayPreview(file,0,1200,rev)]);assert.equal(preview,duplicatePreview);assert(preview);assert.equal(preview.variant,'comic-preview');const pm=await sharp(preview.data).metadata();assert.equal(pm.width,1200);assert.equal(pm.height,900);assert(preview.data.length<jpeg.length);assert.equal(await svc.comicDisplayPreview(file,0,1200,rev),preview);
  assert.deepEqual((await svc.image(file,0,'original',{revision:rev})).data,jpeg);assert.deepEqual((await svc.comicDisplayPreview(file,0,2048,rev)).data,jpeg);assert.equal(await svc.comicThumbnail(file,0,'0'.repeat(64)),null);assert.equal(await svc.comicDisplayPreview(file,0,1200,'0'.repeat(64)),null);
  process.env.IMAGE_NATIVE_ENGINE='imagemagick';assert.equal(await svc.comicThumbnail(file,0,rev),null);assert.deepEqual((await svc.comicDisplayPreview(file,0,1200,rev)).data,jpeg);
  console.log(JSON.stringify({pass:'v1192-comic-native',sharp:sharp.versions.sharp,originalBytes:jpeg.length,previewBytes:preview.data.length,thumbnailBytes:thumb.data.length,originalUnchanged:true,cacheReuse:true,concurrentVariantReuse:true,disabledFallback:true}));
 }finally{engine.stop();if(prev===undefined)delete process.env.IMAGE_NATIVE_ENGINE;else process.env.IMAGE_NATIVE_ENGINE=prev;fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
