'use strict';
// Isolated, single-job decoder. No file paths or network access are accepted
// from jobs. The parent bounds input, output, lifetime and wall clock.
const sharp = require((process.env.MUNLOOM_SHARP_MODULE ?? process.env.TXT_READER_SHARP_MODULE) || 'sharp');
sharp.cache(false);
sharp.concurrency(1);
const {sniffImageSize} = require('./illustration-dimensions');
const MAX_INPUT = 24 * 1024 * 1024;
function knownRaster(data) {
  if (data[0]===255 && data[1]===216) return 'jpeg';
  if (data.length>=24 && data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return 'png';
  if (data.length>=12 && data.toString('ascii',0,4)==='RIFF' && data.toString('ascii',8,12)==='WEBP') return 'webp';
  return null;
}
async function render({kind,data,width,quality,maxOutputBytes,maxPixels}) {
  if (!Buffer.isBuffer(data) || !data.length || data.length>MAX_INPUT || !Number.isInteger(maxPixels) || maxPixels<1 || maxPixels>16*1024*1024 || !Number.isInteger(maxOutputBytes) || maxOutputBytes<1 || maxOutputBytes>MAX_INPUT) return null;
  if(kind==='dimensions') {
    // Require an AVIF/AV1 HEIF container, not an arbitrary sniffed format.
    if(data.length<16||data.toString('ascii',4,8)!=='ftyp')return null;
    const m=await sharp(data,{failOn:'warning',limitInputPixels:maxPixels}).metadata();
    if(m.format!=='heif'||m.compression!=='av1'||(m.pages||1)!==1||!Number.isInteger(m.width)||!Number.isInteger(m.height)||m.width<1||m.height<1||m.width>32768||m.height>32768||m.width*m.height>maxPixels)return null;
    const output=Buffer.alloc(8);output.writeUInt32LE(m.width);output.writeUInt32LE(m.height,4);return output;
  }
  const format=knownRaster(data);
  if (!format || (kind==='display' && format!=='png')) return null;
  const image=sharp(data,{failOn:'warning',limitInputPixels:maxPixels,sequentialRead:true,animated:false});
  const meta=await image.metadata();
  if (meta.format!==format || !meta.width || !meta.height || meta.width>8192 || meta.height>8192 || meta.width*meta.height>maxPixels || (meta.pages||1)!==1 || meta.icc || (meta.space!=='srgb' && meta.space!=='b-w') || meta.depth!=='uchar') return null;
  let result;
  if (kind==='cover') {
    if (!Number.isInteger(width)||width<160||width>1024||!Number.isInteger(quality)||quality<40||quality>90) return null;
    result=await image.autoOrient().resize({width,height:width*2,fit:'inside',withoutEnlargement:true,kernel:'lanczos3'}).webp({quality,effort:4,alphaQuality:100}).toBuffer({resolveWithObject:true});
    if(result.info.width>width||result.info.height>width*2) return null;
  } else if(kind==='comic-preview') {
    // Opt-in reading preview, never used for the archival/original response.
    if(![1200,2048,4096].includes(width)||meta.width<=width||meta.orientation&&meta.orientation!==1)return null;
    result=await image.resize({width,withoutEnlargement:true,kernel:'lanczos3'}).webp({quality:88,effort:3,alphaQuality:100}).toBuffer({resolveWithObject:true});
    if(result.info.width!==width||result.info.height!==Math.round(meta.height*width/meta.width))return null;
  } else if(kind==='display') {
    // Parent permits only static, simple 8-bit PNG chunks. Do not resize.
    if(meta.orientation && meta.orientation!==1) return null;
    result=await image.webp({quality:95,effort:3,alphaQuality:100}).toBuffer({resolveWithObject:true});
    if(result.info.width!==meta.width||result.info.height!==meta.height) return null;
  } else return null;
  const out=result.data, size=sniffImageSize(out,'.webp');
  if(!size||size.width!==result.info.width||size.height!==result.info.height||out.length>maxOutputBytes) return null;
  return out;
}
let busy=false;
process.on('message',async msg=>{
  if(busy) {process.exit(2);return;}
  busy=true;
  try {
    const data=await render(msg);
    busy=false;
    if(process.connected) process.send({id:msg.id,data,rss:process.memoryUsage().rss});
  } catch {busy=false;if(process.connected)process.send({id:msg.id,data:null,rss:process.memoryUsage().rss});}
});
process.on('disconnect',()=>process.exit(0));
