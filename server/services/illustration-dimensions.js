'use strict';

// Size metadata only: do not decode pixels or trust unbounded manifest dimensions.
const {spawn} = require('child_process');
const MAX_SIDE = 32768;
function validSize(width,height) {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height)
    && width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE
    ? {width,height} : null;
}
function jpegExifOrientation(data, from, length) {
  // Minimal EXIF tag 0x0112 reader. Modern browsers honor JPEG orientation.
  if (length < 14 || data.toString('ascii',from,from+6)!=='Exif\0\0') return 1;
  const t=from+6,end=from+length;
  const le=data.toString('ascii',t,t+2)==='II';
  if(!le && data.toString('ascii',t,t+2)!=='MM')return 1;
  const word=p=>p+2<=end?(le?data.readUInt16LE(p):data.readUInt16BE(p)):0;
  const dword=p=>p+4<=end?(le?data.readUInt32LE(p):data.readUInt32BE(p)):0;
  if(word(t+2)!==42)return 1;
  const ifd=t+dword(t+4);
  if(ifd<t+8||ifd+2>end)return 1;
  const count=Math.min(word(ifd),128);
  for(let i=0;i<count;i++){
    const at=ifd+2+i*12;if(at+12>end)break;
    if(word(at)===274 && word(at+2)===3 && dword(at+4)===1){
      const value=word(at+8);return value>=1&&value<=8?value:1;
    }
  }
  return 1;
}
function sniffImageSize(data, ext) {
  if (!Buffer.isBuffer(data)) return null;
  const kind=String(ext).toLowerCase();
  if (kind === '.png' && data.length >= 24 && data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))
      && data.toString('ascii',12,16) === 'IHDR') return validSize(data.readUInt32BE(16),data.readUInt32BE(20));
  if (kind === '.gif' && data.length >= 10 && /^GIF8[79]a$/.test(data.toString('ascii',0,6)))
    return validSize(data.readUInt16LE(6),data.readUInt16LE(8));
  if (kind === '.webp' && data.length >= 30 && data.toString('ascii',0,4)==='RIFF' && data.toString('ascii',8,12)==='WEBP') {
    const type=data.toString('ascii',12,16);
    if (type==='VP8X') return validSize(1+data.readUIntLE(24,3),1+data.readUIntLE(27,3));
    if (type==='VP8 ' && data[23]===0x9d && data[24]===0x01 && data[25]===0x2a)
      return validSize(data.readUInt16LE(26)&0x3fff,data.readUInt16LE(28)&0x3fff);
    if (type==='VP8L' && data[20]===0x2f)
      return validSize(1+data[21]+((data[22]&0x3f)<<8),1+((data[22]>>6)&3)+(data[23]<<2)+((data[24]&15)<<10));
  }
  if ((kind==='.jpg'||kind==='.jpeg') && data.length>=4 && data[0]===255 && data[1]===216) {
    let p=2,orientation=1,dimensions=null;const limit=Math.min(data.length,24*1024*1024);
    while(p+4<limit) {
      if(data[p++]!==255)return null;
      while(p<limit && data[p]===255)p++;
      const marker=data[p++];
      if (marker===217 || marker===218)break;
      if (marker===1 || marker>=208 && marker<=216)continue;
      if(p+2>limit)break;
      const len=data.readUInt16BE(p);
      if(len<2||p+len>limit)break;
      if(marker===225)orientation=jpegExifOrientation(data,p+2,len-2);
      if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker) && len>=7)
        dimensions=validSize(data.readUInt16BE(p+5),data.readUInt16BE(p+3));
      p+=len;
    }
    if(dimensions)return [5,6,7,8].includes(orientation)?{width:dimensions.height,height:dimensions.width}:dimensions;
  }
  return null;
}
// AVIF dimensions may be in nested ISO boxes. Use bounded out-of-process
// identify only if header sniffing cannot determine them; no browser decoder.
async function identifyImageSize(data, ext, executable=process.platform==='win32'?'magick':'identify') {
  if (!Buffer.isBuffer(data) || data.length > 24*1024*1024 || !/^\.(?:avif|png|gif|webp|jpe?g)$/i.test(String(ext))) return Promise.resolve(null);
  const deadline=Date.now()+2500;
  if(String(ext).toLowerCase()==='.avif'&&executable===(process.platform==='win32'?'magick':'identify')){
    const native=require('./native-image-engine');
    if(native.enabled()){
      const out=await native.engine.render({kind:'dimensions',data,maxPixels:16*1024*1024,maxOutputBytes:8},1200);
      if(out?.length===8){const size=validSize(out.readUInt32LE(0),out.readUInt32LE(4));if(size)return size;}
    }
  }
  return new Promise(resolve=>{
    let child;try{child=spawn(executable,[...(process.platform==='win32'&&executable==='magick'?['identify']:[]),'-ping','-limit','thread','1','-limit','memory','64MiB','-limit','map','128MiB','-limit','disk','128MiB','-format','%w %h',`${String(ext).replace('.','').toUpperCase()}:-`],{stdio:['pipe','pipe','ignore']});}
    catch{return resolve(null);}
    let output='';let settled=false;
    const finish=value=>{if(settled)return;settled=true;clearTimeout(timer);resolve(value);};
    const timer=setTimeout(()=>{child.kill();finish(null);},Math.max(1,deadline-Date.now()));
    child.stdout.on('data',data=>{if(output.length<64)output+=String(data).slice(0,64);});
    child.on('error',()=>finish(null));
    child.on('close',code=>{const match=code===0?output.trim().match(/^(\d+) (\d+)$/):null;finish(match?validSize(Number(match[1]),Number(match[2])):null);});
    child.stdin.on('error',()=>{});child.stdin.end(data);
  });
}
module.exports={validSize,sniffImageSize,identifyImageSize};
