'use strict';

const { loadContentWasm } = require('./content-text-wasm');

const MIN_RUST_INPUT = 4096;
const MAX_RUST_INPUT = 1_048_576;
const NORMALIZATION_CHARS = /[\r\t\u200B-\u200D\u2060]/;
const DENSE_PROBE = /[.!?…][가-힣A-Z"'(\[]/;
const DENSE_LEGACY = /([.!?…]|[다요죠니다]\.)((?:[가-힣A-Z"'(\[]))/g;
let wasm = (process.env.MUNLOOM_RUST ?? process.env.TXT_READER_RUST) === '0' || process.env.CONTENT_TEXT_RUST === '0' ? null : undefined;

function canRunTextKernel(text) {
  return wasm !== null && text.length >= MIN_RUST_INPUT && text.length <= MAX_RUST_INPUT;
}

function runTextKernel(text, normalize, previous = 0) {
  try {
    wasm ??= loadContentWasm();
    const input = wasm.text_input(text.length);
    if (!input) throw new Error('Content text input buffer unavailable');
    const bytes = text.length * 2;
    Buffer.from(wasm.memory.buffer, input, bytes).write(text, 0, bytes, 'utf16le');
    let count = 0;
    if (normalize) {
      wasm.text_normalize();
    } else {
      count = wasm.text_split_dense(previous);
      if (count === 0) return { text, count };
    }
    const length = wasm.text_output_len();
    if (length > text.length * 2) throw new Error('Invalid content text length');
    const output = Buffer.from(wasm.memory.buffer, wasm.text_output(), length * 2);
    return { text: output.toString('utf16le'), count };
  } catch {
    wasm = null;
    return null;
  }
}

function normalizeDecodedText(text) {
  if (!NORMALIZATION_CHARS.test(text)) return text;
  const result = canRunTextKernel(text) ? runTextKernel(text, true) : null;
  return result ? result.text : text.replace(/\r\n?/g, '\n')
    .replace(/[\u200B-\u200D\u2060]/g, '').replace(/\t/g, '  ');
}

function trySplitDenseText(text, previousUnit = 0) {
  if (!canRunTextKernel(text)) return null;
  const boundary = previousUnit === 0x2e || previousUnit === 0x21 || previousUnit === 0x3f || previousUnit === 0x2026;
  if (!boundary && !DENSE_PROBE.test(text)) return { text, count: 0 };
  return runTextKernel(text, false, previousUnit);
}

function splitDenseText(text, stats) {
  const accelerated = trySplitDenseText(text);
  if (accelerated) {
    stats.splitDenseSentences += accelerated.count;
    return accelerated.text;
  }
  return text.replace(DENSE_LEGACY, (_match, punctuation, next) => {
    stats.splitDenseSentences += 1;
    return punctuation + ' ' + next;
  });
}

// Optional fused ABI. Old WASM builds remain usable for the individual kernels.
// Flags: normalize CR/tabs/zero-width (1), trim line ends (2), dense split (4).
let fusedAvailable;
function prepareKernelStatus() {
  if ((process.env.MUNLOOM_RUST ?? process.env.TXT_READER_RUST) === '0' || process.env.CONTENT_TEXT_RUST === '0' || process.env.CONTENT_PREPARE_RUST === '0' || wasm === null) return 'javascript';
  if (fusedAvailable === undefined) {
    try { wasm ??= loadContentWasm(); fusedAvailable = typeof wasm.text_prepare === 'function'; }
    catch { fusedAvailable = false; }
  }
  return fusedAvailable ? 'rust-wasm' : 'javascript';
}

function tryPrepareText(text, flags) {
  if (!canRunTextKernel(text) || prepareKernelStatus() !== 'rust-wasm') return null;
  try {
    const input = wasm.text_input(text.length);
    if (!input) throw new Error('Content prepare input unavailable');
    const bytes = text.length * 2;
    Buffer.from(wasm.memory.buffer, input, bytes).write(text, 0, bytes, 'utf16le');
    const count = wasm.text_prepare(flags);
    const length = wasm.text_output_len();
    if (length > text.length * 2 || count > text.length) throw new Error('Invalid prepare output');
    return { text: Buffer.from(wasm.memory.buffer, wasm.text_output(), length * 2).toString('utf16le'), count };
  } catch {
    fusedAvailable = false;
    return null;
  }
}

// Compatible with the shipped, pre-v1174 WASM ABI. Chain normalization and
// dense splitting in linear memory, without materializing the normalized
// intermediate JS string. The input/output Vecs are disjoint; refresh memory
// views after each operation because Wasm may grow its linear memory.
function tryNormalizeDenseInWasm(text) {
  if (process.env.CONTENT_PREPARE_RUST === '0' || !canRunTextKernel(text) || !NORMALIZATION_CHARS.test(text)) return null;
  try {
    wasm ??= loadContentWasm();
    const input = wasm.text_input(text.length);
    if (!input) throw new Error('Content chained input unavailable');
    const bytes = text.length * 2;
    Buffer.from(wasm.memory.buffer, input, bytes).write(text, 0, bytes, 'utf16le');
    wasm.text_normalize();
    const length = wasm.text_output_len();
    if (length > text.length * 2) throw new Error('Invalid normalized text length');
    if (length === 0) return { text: '', count: 0 };
    if (length > MAX_RUST_INPUT) return null;
    const from = wasm.text_output();
    const nextInput = wasm.text_input(length);
    if (!nextInput) throw new Error('Content chained buffer unavailable');
    const view = new Uint8Array(wasm.memory.buffer);
    if (from + length * 2 > view.length || nextInput + length * 2 > view.length) throw new Error('Invalid chained buffer range');
    view.copyWithin(nextInput, from, from + length * 2);
    const count = wasm.text_split_dense(0);
    if (count > length) throw new Error('Invalid dense split count');
    const outputLength = count ? wasm.text_output_len() : length;
    if (outputLength > length * 2) throw new Error('Invalid dense output length');
    const output = count ? wasm.text_output() : nextInput;
    return { text: Buffer.from(wasm.memory.buffer, output, outputLength * 2).toString('utf16le'), count };
  } catch {
    wasm = null;
    return null;
  }
}

const NOISE = /(?:https?:\/\/|www\.|open\.kakao|discord|telegram|t\.me|blog\.naver|cafe\.naver|txt\s*공유|무단\s*배포|다운로드\s*링크|후원\s*링크|광고)/i;
const AGGRESSIVE = /(?:작가\s*후기|공지사항|외부\s*링크|배포\s*안내|감사합니다\s*후원)/i;
const LINE_END_SPACES = /[ \u00A0]+$/gm;

// Noise matching is line-local. A whole-text negative probe is safe, but a
// positive probe is only a hint (\s can match across lines). Keep exact legacy
// filtering/marker ordering on that path; never join retained lines if unchanged.
function prepareNovelText(value, opts, stats, preservePositionMarkers = false) {
  let text = String(value || '').replace(/^\uFEFF/, '');
  const hasNoise = opts.removeNoise || opts.aggressive;
  // CR/LF and tab normalization change only whitespace. For these specific
  // non-anchored noise patterns, a negative raw probe remains negative after
  // that normalization. Removing zero-width units can expose a hidden token,
  // so do not make that assumption in their presence or for marker lines.
  const safeWithoutNoise = !hasNoise || (!/[\u200B-\u200D\u2060]/.test(text)
    && !(preservePositionMarkers && text.includes('\uE000'))
    && !(opts.removeNoise && NOISE.test(text)) && !(opts.aggressive && AGGRESSIVE.test(text)));
  if (safeWithoutNoise) {
    const fused = tryPrepareText(text, 3 | (opts.splitDense ? 4 : 0));
    if (fused) { stats.splitDenseSentences += fused.count; return fused.text; }
    // Inserting a space before a non-whitespace target cannot change trailing
    // line-end whitespace removal. Safe to trim after the chained kernels.
    const chained = opts.splitDense ? tryNormalizeDenseInWasm(text) : null;
    if (chained) { stats.splitDenseSentences += chained.count; return chained.text.replace(LINE_END_SPACES, ''); }
  }
  text = normalizeDecodedText(text);
  const possibleNoise = !safeWithoutNoise && ((opts.removeNoise && NOISE.test(text)) || (opts.aggressive && AGGRESSIVE.test(text)));
  // Marker removal can expose a match hidden by a marker. Never bypass this
  // path merely because the original string has no matching noise token.
  const markerPass = hasNoise && preservePositionMarkers && text.includes('\uE000');
  if (!safeWithoutNoise && !possibleNoise && !markerPass && hasNoise) {
    const fused = tryPrepareText(text, 2 | (opts.splitDense ? 4 : 0));
    if (fused) { stats.splitDenseSentences += fused.count; return fused.text; }
  }
  text = text.replace(LINE_END_SPACES, '');
  if (possibleNoise || markerPass) {
    const lines = text.split('\n');
    let kept = 0;
    let changed = false;
    for (let i = 0; i < lines.length; i += 1) {
      let line = lines[i];
      if (markerPass) {
        const markers = line.match(/\uE000[0-9a-z]+\uE001/g);
        if (markers) {
          const plain = line.replace(/\uE000[0-9a-z]+\uE001/g, '').trim();
          if ((opts.removeNoise && NOISE.test(plain)) || (opts.aggressive && AGGRESSIVE.test(plain))) {
            stats.removedNoiseLines += 1;
            line = markers.join(''); changed = true;
          }
        }
      }
      const trimmed = line.trim();
      if (trimmed && ((opts.removeNoise && NOISE.test(trimmed)) || (opts.aggressive && AGGRESSIVE.test(trimmed)))) {
        stats.removedNoiseLines += 1; changed = true; continue;
      }
      lines[kept++] = line;
    }
    if (changed) { lines.length = kept; text = lines.join('\n'); }
  }
  return opts.splitDense ? splitDenseText(text, stats) : text;
}

module.exports = { normalizeDecodedText, splitDenseText, trySplitDenseText, prepareNovelText, prepareKernelStatus, tryPrepareText, tryNormalizeDenseInWasm };
