'use strict';

const { execFile } = require('node:child_process');
const { defaultImageMagickExecutable } = require('../utils/image-command');

const DISPLAY_JPEG_VERSION = 'display-jpeg-q95-v1';
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PIXELS = 16 * 1024 * 1024;

function eligiblePng(data) {
  if (data.length < 32 * 1024 || data.length > 24 * 1024 * 1024 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) return false;
  if (data.readUInt32BE(8) !== 13 || data.toString('ascii', 12, 16) !== 'IHDR' || data[24] !== 8) return false;
  const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
  if (!width || !height || width > 8192 || height > 8192 || width * height > MAX_PIXELS) return false;
  for (let offset = 8, chunks = 0; offset + 12 <= data.length && chunks < 4096; chunks++) {
    const end = offset + data.readUInt32BE(offset) + 12;
    if (end > data.length) return false;
    const type = data.toString('ascii', offset + 4, offset + 8);
    if (type === 'acTL' || type === 'tRNS') return false;
    if (type === 'IEND') return end === data.length;
    offset = end;
  }
  return false;
}

async function makeDisplayJpeg(data, executable = defaultImageMagickExecutable()) {
  if (!eligiblePng(data)) return null;
  const output = await new Promise((resolve, reject) => {
    // Report opacity before the JPEG bytes, using the same decode.
    const child = execFile(executable, [
      '-limit', 'thread', '1', '-limit', 'memory', '128MiB', '-limit', 'map', '128MiB', '-limit', 'disk', '0',
      '-regard-warnings', 'PNG:-', '-format', '%[opaque]\n', '-write', 'info:-',
      '-sampling-factor', '1x1', '-interlace', 'Plane', '-quality', '95', 'JPEG:-'
    ], { encoding:'buffer', timeout:5000, maxBuffer:data.length + 64, windowsHide:true }, (error, stdout) => {
      if (error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') resolve(null);
      else if (error) reject(error);
      else resolve(stdout);
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(data);
  });
  const lineEnd = output?.indexOf(10) ?? -1;
  if (lineEnd < 0 || output.toString('ascii', 0, lineEnd).trim().toLowerCase() !== 'true') return null;
  const jpeg = output.subarray(lineEnd + 1);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg.at(-2) !== 0xff || jpeg.at(-1) !== 0xd9) return null;
  return data.length - jpeg.length >= Math.max(4096, Math.ceil(data.length * 0.1)) ? jpeg : null;
}

module.exports = { DISPLAY_JPEG_VERSION, makeDisplayJpeg };
