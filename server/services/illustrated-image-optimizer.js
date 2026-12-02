'use strict';


// Bump when fidelity policy changes: invalidates both image variant ETags and bundle revisions.
const {createIllustratedImageOptimizer,IMAGE_VARIANT_VERSION}=require('./png-lossless-optimizer');
const IMAGE_WIDTHS = new Set([1200, 2048, 4096]);
function isWebp(data) {
  return data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP';
}

// Read dimensions from JPEG headers without starting an additional decoder.
// Invalid and exotic headers fall through to the existing conversion path.
function jpegDimensions(data) {
  if (!Buffer.isBuffer(data) || data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
  let p = 2;
  const limit = Math.min(data.length, 256 * 1024);
  while (p + 4 < limit) {
    if (data[p] !== 0xff) return null;
    while (p < limit && data[p] === 0xff) p++;
    const marker = data[p++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (p + 2 > limit) break;
    const size = data.readUInt16BE(p);
    if (size < 2 || p + size > limit) break;
    if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
      if (size < 7) return null;
      const height = data.readUInt16BE(p + 3);
      const width = data.readUInt16BE(p + 5);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    p += size;
  }
  return null;
}

// RIFF WebP headers can rule out most native images without starting ImageMagick.
// A missing/unknown header is conservative: the original is left unchanged.
function webpHeader(data) {
  if (!isWebp(data) || data.length < 30) return null;
  const type = data.toString('ascii', 12, 16);
  if (type === 'VP8X') {
    const flags = data[20];
    const width = 1 + data.readUIntLE(24, 3);
    const height = 1 + data.readUIntLE(27, 3);
    return {width,height, animated:!!(flags & 0x02), hasProfile:!!(flags & (0x20 | 0x08 | 0x04)), lossless:false};
  }
  if (type === 'VP8 ' && data.length >= 30 && data[23] === 0x9d && data[24] === 0x01 && data[25] === 0x2a)
    return {width:data.readUInt16LE(26)&0x3fff,height:data.readUInt16LE(28)&0x3fff,animated:false,hasProfile:false,lossless:false};
  if (type === 'VP8L' && data[20] === 0x2f) {
    const width = 1 + data[21] + ((data[22] & 0x3f) << 8);
    const height = 1 + ((data[22] >> 6)&3) + (data[23]<<2) + ((data[24]&15)<<10);
    return {width,height,animated:false,hasProfile:false,lossless:true};
  }
  return null;
}

module.exports = { createIllustratedImageOptimizer, IMAGE_VARIANT_VERSION, IMAGE_WIDTHS, jpegDimensions, webpHeader };
