'use strict';

const { execFile } = require('node:child_process');
const { defaultImageMagickExecutable } = require('../utils/image-command');
const nativeImage = require('./native-image-engine');
const { sniffImageSize } = require('./illustration-dimensions');

const DISPLAY_WEBP_VERSION = 'display-webp-q95-v1';
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PIXELS = 32 * 1024 * 1024;

function staticPngSize(data) {
  if (data.length < 32 * 1024 || data.length > 24 * 1024 * 1024 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  if (data.readUInt32BE(8) !== 13) return null;
  const size = sniffImageSize(data, '.png');
  if (!size || size.width > 8192 || size.height > 8192 || size.width * size.height > MAX_PIXELS) return null;
  for (let offset = 8, chunks = 0; offset + 12 <= data.length && chunks < 4096; chunks++) {
    const end = offset + data.readUInt32BE(offset) + 12;
    if (end > data.length) return null;
    const type = data.toString('ascii', offset + 4, offset + 8);
    if (type === 'acTL') return null;
    if (type === 'IEND') return end === data.length ? size : null;
    offset = end;
  }
  return null;
}

async function makeDisplayWebp(data, executable = defaultImageMagickExecutable()) {
  const size = staticPngSize(data);
  if (!size) return null;
  const deadline=Date.now()+12000;
  if(nativeImage.enabled()&&executable===defaultImageMagickExecutable()&&size.width*size.height<=8*1024*1024&&nativeImage.simpleDisplayPng(data)){
    const candidate=await nativeImage.engine.render({kind:'display',data,maxPixels:8*1024*1024,maxOutputBytes:data.length},Math.min(3500,deadline-Date.now()-500));
    if(candidate&&data.length-candidate.length>=Math.max(4096,Math.ceil(data.length*0.1))){
      const result=sniffImageSize(candidate,'.webp');
      if(result?.width===size.width&&result.height===size.height)return candidate;
    }
  }
  const output = await new Promise((resolve, reject) => {
    const child = execFile(executable, [
      '-limit', 'thread', '1', '-limit', 'memory', '160MiB', '-limit', 'map', '192MiB', '-limit', 'disk', '256MiB',
      '-regard-warnings', 'PNG:-', '-define', 'webp:alpha-quality=100',
      '-define', 'webp:method=3', '-quality', '95', 'WEBP:-'
    ], { encoding:'buffer', timeout:Math.max(1,deadline-Date.now()), maxBuffer:data.length, windowsHide:true }, (error, stdout) => {
      if (error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') resolve(null);
      else if (error) reject(error);
      else resolve(stdout);
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(data);
  });
  if (!output || data.length - output.length < Math.max(4096, Math.ceil(data.length * 0.1))) return null;
  const result = sniffImageSize(output, '.webp');
  if (result?.width !== size.width || result.height !== size.height) return null;
  return output;
}

module.exports = { DISPLAY_WEBP_VERSION, makeDisplayWebp };