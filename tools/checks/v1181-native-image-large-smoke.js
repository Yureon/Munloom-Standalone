'use strict';
const assert=require('node:assert/strict');
const sharp=require(process.env.MUNLOOM_SHARP_MODULE||'sharp');
const {createNativeImageEngine}=require('../../server/services/native-image-engine');
const {sniffImageSize}=require('../../server/services/illustration-dimensions');
const {performance}=require('node:perf_hooks');
(async()=>{
  process.env.IMAGE_NATIVE_ENGINE='sharp';sharp.cache(false);sharp.concurrency(1);
  const e=createNativeImageEngine();
  try{
    // A near-limit 8MP RGB PNG with nontrivial gradients, and 16MP cover.
    const w=3072,h=2560,raw=Buffer.alloc(w*h*3);let r=13;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){r=(Math.imul(r,1664525)+1013904223)>>>0;const p=(y*w+x)*3;raw[p]=(x/12+y/20+(r>>>30))&255;raw[p+1]=(y/10+(r>>>30))&255;raw[p+2]=(x/13+(r>>>30))&255;}
    const png=await sharp(raw,{raw:{width:w,height:h,channels:3}}).png({compressionLevel:1}).toBuffer();
    assert(png.length<=24*1024*1024);let t=performance.now();const display=await e.render({kind:'display',data:png,maxPixels:8*1024*1024,maxOutputBytes:png.length},3500);const displayMs=performance.now()-t;
    assert(display,'near-limit display fixture must complete within budget');assert.deepEqual(sniffImageSize(display,'.webp'),{width:w,height:h});
    // Separate workers if the large job triggered normal post-job recycling.
    for(let i=0;i<100&&e.getStatus().retiring;i++)await new Promise(r=>setTimeout(r,20));
    const jpeg=await sharp(raw,{raw:{width:w,height:h,channels:3}}).resize(4096,4096,{fit:'fill'}).jpeg({quality:93}).toBuffer();
    assert(jpeg.length<=24*1024*1024);t=performance.now();const cover=await e.render({kind:'cover',data:jpeg,width:448,quality:72,maxPixels:16*1024*1024,maxOutputBytes:768*1024},3000);const coverMs=performance.now()-t;
    assert(cover,'16MP cover fixture must complete within budget');assert.deepEqual(sniffImageSize(cover,'.webp'),{width:448,height:448});
    const status=e.getStatus();assert.equal(status.memoryAborts,0);assert.equal(status.timeout,0);assert.equal(status.completed,2);assert(status.rssSamples>0);assert(status.peakWorkerRss<=status.rssLimitBytes);
    console.log(JSON.stringify({pass:'v1181-native-image-large-smoke',displayPixels:w*h,coverPixels:4096*4096,displayMs,coverMs,pngBytes:png.length,displayBytes:display.length,jpegBytes:jpeg.length,coverBytes:cover.length,status},null,2));
  }finally{e.stop();}
})().catch(e=>{console.error(e);process.exitCode=1;});
