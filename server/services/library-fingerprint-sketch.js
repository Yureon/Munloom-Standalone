'use strict';

const crypto = require('crypto');
const fs = require('node:fs');
const path = require('node:path');

const LIBRARY_FINGERPRINT_SKETCH_PASS = 'v642-library-fingerprint-sketch-pass';
const DEFAULT_SKETCH_SIZE = 48;
const MAX_RUST_INPUT = 64_000;
let rustSketch = (process.env.MUNLOOM_RUST ?? process.env.TXT_READER_RUST) === '0' || process.env.LIBRARY_FINGERPRINT_RUST === '0' ? null : undefined;

function loadRustSketch() {
  const file = path.join(__dirname, '../native/library-fingerprint/library-fingerprint.wasm');
  const module = new WebAssembly.Module(fs.readFileSync(file));
  const { memory, fingerprint_input, fingerprint_build, fingerprint_output } = new WebAssembly.Instance(module).exports;
  return (value, limit) => {
    const input = fingerprint_input(value.length);
    if (!input) throw new Error('Fingerprint input buffer unavailable');
    const inputBytes = value.length * 2;
    Buffer.from(memory.buffer, input, inputBytes).write(value, 0, inputBytes, 'utf16le');
    const count = fingerprint_build(limit);
    if (count > limit) throw new Error('Fingerprint output exceeds its limit');
    const hashes = Buffer.from(memory.buffer, fingerprint_output(), count * 4);
    const result = Buffer.allocUnsafe(hashes.length);
    for (let offset = 0; offset < result.length; offset += 4) {
      result.writeUInt32BE(hashes.readUInt32LE(offset), offset);
    }
    return result.toString('base64');
  };
}

function getSketchBackend() {
  if (rustSketch === undefined) return 'pending';
  return rustSketch ? 'rust-wasm' : 'javascript';
}

function buildSketch(text, size = DEFAULT_SKETCH_SIZE) {
  const value = String(text || '').toLocaleLowerCase('ko-KR').replace(/[^\p{L}\p{N}]+/gu, '');
  if (!value) return '';
  const limit = Math.min(value.length, Math.trunc(Math.max(8, Number(size) || DEFAULT_SKETCH_SIZE)));
  if (value.length <= MAX_RUST_INPUT && rustSketch !== null) {
    try {
      rustSketch ??= loadRustSketch();
      return rustSketch(value, limit);
    } catch {
      rustSketch = null;
    }
  }
  const hashes = [];
  const seen = new Set();
  const width = value.length < 64 ? 2 : 4;
  for (let index = 0; index <= value.length - width; index += 1) {
    const gram = value.slice(index, index + width);
    if (seen.has(gram)) continue;
    seen.add(gram);
    const digest = crypto.hash('sha1', gram, 'buffer');
    hashes.push(digest.readUInt32BE(0));
  }
  hashes.sort((a, b) => a - b);
  const selected = hashes.slice(0, limit);
  const buffer = Buffer.allocUnsafe(selected.length * 4);
  selected.forEach((entry, index) => buffer.writeUInt32BE(entry >>> 0, index * 4));
  return buffer.toString('base64');
}

function decodeSketch(value) {
  try {
    const buffer = Buffer.from(String(value || ''), 'base64');
    const out = [];
    for (let index = 0; index + 3 < buffer.length; index += 4) out.push(buffer.readUInt32BE(index));
    return out;
  } catch (_error) {
    return [];
  }
}

// Keep the persisted/base64 representation and public decodeSketch contract unchanged.
// Internal callers can reuse a packed representation for a complete grouping pass.
function decodeSketchPacked(value) {
  if (value instanceof Uint32Array) return value; // Worker-owned binary sketch; no second decode.
  try {
    const buffer = Buffer.from(String(value || ''), 'base64');
    const out = new Uint32Array(Math.floor(buffer.length / 4));
    for (let index = 0; index < out.length; index += 1) out[index] = buffer.readUInt32BE(index * 4);
    return out;
  } catch (_error) {
    return new Uint32Array(0);
  }
}

function sketchSimilarity(left, right) {
  return decodedSketchSimilarity(decodeSketchPacked(left), decodeSketchPacked(right));
}

function decodedSketchSimilarity(a, b) {
  if (!a.length || !b.length) return null;
  let ai = 0;
  let bi = 0;
  let intersection = 0;
  while (ai < a.length && bi < b.length) {
    if (a[ai] === b[bi]) { intersection += 1; ai += 1; bi += 1; }
    else if (a[ai] < b[bi]) ai += 1;
    else bi += 1;
  }
  return intersection / Math.max(1, Math.min(a.length, b.length));
}

module.exports = {
  LIBRARY_FINGERPRINT_SKETCH_PASS,
  DEFAULT_SKETCH_SIZE,
  buildSketch,
  getSketchBackend,
  decodeSketch,
  decodeSketchPacked,
  decodedSketchSimilarity,
  sketchSimilarity
};
