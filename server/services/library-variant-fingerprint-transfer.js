'use strict';

// Task-local columnar transport. No persisted schema or shared mutable memory.
const { projectFingerprintForVariantWorker } = require('./library-variant-worker-payload');
const MAX_SKETCH_BYTES = 64 * 1024 * 1024;
const FIELDS = ['prefixSketch', 'middleSketch'];
const FORMAT = 1;
const LITTLE_ENDIAN = require('node:os').endianness() === 'LE';

function packVariantFingerprints(raw) {
  const legacy = () => ({ fingerprints:raw.map(projectFingerprintForVariantWorker), transferList:[] });
  let count = 0;
  let capacity = 0;
  for (const fingerprint of raw) {
    if (!fingerprint || typeof fingerprint !== 'object') continue;
    count++;
    for (const key of FIELDS) capacity += Math.floor(Buffer.byteLength(String(fingerprint[key] ?? ''), 'base64') / 4);
    if (capacity * 4 > MAX_SKETCH_BYTES) return legacy();
  }
  if (!count) return { fingerprints:[], transferList:[] };
  const rows = new Uint32Array(raw.length); // 0 = absent; otherwise dense row + 1
  const numbers = new Float64Array(count * 3);
  const offsets = new Uint32Array(count * 2 + 1);
  const sketches = new Uint32Array(capacity);
  const bytes = Buffer.from(sketches.buffer);
  const hashes = new Array(count * 2);
  let row = 0;
  let cursor = 0;
  for (let i = 0; i < raw.length; i++) {
    const fp = projectFingerprintForVariantWorker(raw[i]);
    if (!fp) continue;
    rows[i] = row + 1;
    numbers[row * 3] = fp.bytes;
    numbers[row * 3 + 1] = fp.mtimeMs;
    numbers[row * 3 + 2] = fp.replacementRatio;
    hashes[row * 2] = fp.prefixHash;
    hashes[row * 2 + 1] = fp.middleHash;
    for (let k = 0; k < FIELDS.length; k++) {
      offsets[row * 2 + k] = cursor;
      const value = fp[FIELDS[k]];
      const limit = Math.floor(Buffer.byteLength(value, 'base64') / 4) * 4;
      if (cursor * 4 + limit > bytes.length) return legacy();
      // Decode directly into the dedicated buffer, discarding partial words
      // just as the legacy decoder does. Native swap32 converts in one pass.
      if (limit) cursor += Math.floor(bytes.write(value, cursor * 4, limit, 'base64') / 4);
    }
    row++;
  }
  offsets[count * 2] = cursor;
  if (LITTLE_ENDIAN && cursor) bytes.subarray(0, cursor * 4).swap32();
  const packedFingerprints = { format:FORMAT, rows, numbers, offsets, sketches:sketches.subarray(0, cursor), hashes };
  return { packedFingerprints, transferList:[rows.buffer, numbers.buffer, offsets.buffer, sketches.buffer] };
}

function unpackVariantFingerprints(packed, sourceLength) {
  const { format, rows, numbers, offsets, sketches, hashes } = packed;
  if (format !== FORMAT || !(rows instanceof Uint32Array) || rows.length !== sourceLength
    || !(numbers instanceof Float64Array) || numbers.length % 3 !== 0
    || !(offsets instanceof Uint32Array) || !(sketches instanceof Uint32Array) || !Array.isArray(hashes)) {
    throw new Error('Invalid packed variant fingerprint payload');
  }
  const count = numbers.length / 3;
  if (hashes.length !== count * 2 || offsets.length !== count * 2 + 1
    || offsets[0] !== 0 || offsets[offsets.length - 1] !== sketches.length) throw new Error('Invalid packed variant fingerprint columns');
  for (let i = 1; i < offsets.length; i++) if (offsets[i] < offsets[i - 1]) throw new Error('Invalid packed variant fingerprint offsets');
  let next = 1;
  const result = Array.from(rows, index => {
    if (!index) return null;
    if (index !== next++ || index > count) throw new Error('Invalid packed variant fingerprint row');
    const row = index - 1;
    const sketch = k => offsets[k] === offsets[k + 1] ? '' : sketches.subarray(offsets[k], offsets[k + 1]);
    return { bytes:numbers[row * 3], mtimeMs:numbers[row * 3 + 1], replacementRatio:numbers[row * 3 + 2],
      prefixHash:hashes[row * 2], middleHash:hashes[row * 2 + 1],
      prefixSketch:sketch(row * 2), middleSketch:sketch(row * 2 + 1) };
  });
  if (next !== count + 1) throw new Error('Missing packed variant fingerprint row');
  return result;
}

module.exports = { packVariantFingerprints, unpackVariantFingerprints };
