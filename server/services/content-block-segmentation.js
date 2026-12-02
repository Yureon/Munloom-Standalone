const { loadContentWasm } = require('./content-text-wasm');

const MAX_BLOCK_CHARS = 1200;
const MIN_BLOCK_CHARS = 420;
const CONTENT_BLOCK_SEGMENTATION_VERSION = 'v999-content-block-segmentation-2';
const MAX_RUST_INPUT = 262_144;
let rustRanges = (process.env.MUNLOOM_RUST ?? process.env.TXT_READER_RUST) === '0' || process.env.CONTENT_BLOCK_RANGES_RUST === '0' ? null : undefined;

function loadRustRanges() {
  const { memory, block_input, block_build, block_output } = loadContentWasm();
  return (text, utf16Buffer) => {
    const input = block_input(text.length);
    if (!input) throw new Error('Content block input buffer unavailable');
    const bytes = text.length * 2;
    const target = Buffer.from(memory.buffer, input, bytes);
    if (Buffer.isBuffer(utf16Buffer) && utf16Buffer.length === bytes) utf16Buffer.copy(target);
    else target.write(text, 0, bytes, 'utf16le');
    const count = block_build();
    if (count === -1) return null;
    if (count < 1 || count > text.length) throw new Error('Invalid content block count');
    const offsets = Buffer.from(memory.buffer, block_output(), count * 8);
    const ranges = new Array(count);
    for (let i = 0; i < count; i += 1) {
      ranges[i] = [offsets.readUInt32LE(i * 8), offsets.readUInt32LE(i * 8 + 4)];
    }
    return ranges;
  };
}

function createAbortError() {
  const err = new Error('content block segmentation aborted');
  err.name = 'AbortError';
  err.code = 'ABORT_ERR';
  return err;
}

function assertNotAborted(signal) {
  if (signal && signal.aborted) throw createAbortError();
}

function findSplitPoint(text, start, hardEnd) {
  const slice = text.slice(start, hardEnd);
  const candidates = ['\n', '다.', '요.', '까.', '죠.', '!”', '!"', '?"', '. ', '! ', '? ', ' '];
  let best = -1;
  for (const token of candidates) {
    const idx = slice.lastIndexOf(token);
    if (idx > best) best = idx + token.length;
    if (best >= MIN_BLOCK_CHARS) break;
  }
  return best >= MIN_BLOCK_CHARS ? best : hardEnd - start;
}

function splitContentBlocks(content, signal = null) {
  assertNotAborted(signal);
  const text = String(content || '').replace(/\r\n?/g, '\n');
  return splitNormalizedContentBlocks(text, signal);
}

function splitNormalizedContentBlocks(text, signal, firstLineBreak = 0) {
  if (!text.trim()) return [{ index: 0, start: 0, end: 0, text: '(빈 블럭)' }];
  const blocks = [];
  const re = /\n{2,}/g;
  re.lastIndex = Math.max(firstLineBreak, 0);
  let last = 0;
  let match;
  let blockIndex = 0;
  const pushParagraph = (paragraph, offset) => {
    assertNotAborted(signal);
    if (!paragraph.trim()) return;
    let pos = 0;
    while (pos < paragraph.length) {
      assertNotAborted(signal);
      const remaining = paragraph.length - pos;
      let cut = remaining <= MAX_BLOCK_CHARS ? remaining : findSplitPoint(paragraph, pos, Math.min(paragraph.length, pos + MAX_BLOCK_CHARS));
      if (cut < MIN_BLOCK_CHARS && remaining > MAX_BLOCK_CHARS) cut = Math.min(MAX_BLOCK_CHARS, remaining);
      cut = safeBlockEnd(paragraph, pos, pos + cut) - pos;
      const part = paragraph.slice(pos, pos + cut);
      blocks.push({ index: blockIndex++, start: offset + pos, end: offset + pos + part.length, text: part });
      pos += cut;
      while (paragraph[pos] === '\n') pos += 1;
    }
  };
  while (firstLineBreak >= 0 && (match = re.exec(text))) {
    assertNotAborted(signal);
    pushParagraph(text.slice(last, match.index), last);
    last = re.lastIndex;
  }
  pushParagraph(text.slice(last), last);
  return blocks.length ? blocks : [{ index: 0, start: 0, end: text.length, text }];
}

function compactBlockRanges(content, signal = null, trustedUtf16Buffer = null) {
  assertNotAborted(signal);
  const text = String(content || '').replace(/\r\n?/g, '\n');
  if (!text) return [[0, 0]];
  let firstLineBreak = 0;
  if (rustRanges !== null && !signal && text.length <= MAX_RUST_INPUT) {
    firstLineBreak = text.indexOf('\n');
    // Skip the WASM copy if the opening or closing paragraph is already too long.
    if (firstLineBreak >= 0 && firstLineBreak <= MAX_BLOCK_CHARS
        && text.indexOf('\n', Math.max(0, text.length - MAX_BLOCK_CHARS - 1)) >= 0) {
      try {
        rustRanges ??= loadRustRanges();
        const ranges = rustRanges(text, text === content ? trustedUtf16Buffer : null);
        if (ranges) return ranges;
      } catch {
        rustRanges = null;
      }
    }
  }
  return splitNormalizedContentBlocks(text, signal, firstLineBreak).map(block => [
    Math.max(0, Number(block.start) || 0),
    Math.max(0, Number(block.end) || 0)
  ]);
}

module.exports = {
  MAX_BLOCK_CHARS,
  MIN_BLOCK_CHARS,
  CONTENT_BLOCK_SEGMENTATION_VERSION,
  splitContentBlocks,
  compactBlockRanges,
  findSplitPoint,
  safeBlockEnd
};

let graphemeSegmenter;
// Keep ordinary Korean/ASCII/CJK on the cheap path. Inspect a grapheme only at
// complex boundaries; pathological combining runs still retain bounded rows.
function safeBlockEnd(text,start,end) {
  if(end>=text.length)return text.length;
  const before=text.charCodeAt(end-1),after=text.charCodeAt(end);
  const simple=code=>code<=0x7f || code>=0xac00&&code<=0xd7a3 || code>=0x4e00&&code<=0x9fff;
  if(simple(before)&&simple(after))return end;
  if(graphemeSegmenter===undefined)graphemeSegmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('und',{granularity:'grapheme'}):null;
  // A small window prevents a malformed, enormous combining sequence from
  // making every block boundary rescan the whole paragraph.
  const from=Math.max(start,end-64),to=Math.min(text.length,end+64);
  const segment=graphemeSegmenter?.segment(text.slice(from,to)).containing(end-from);
  if(segment && (segment.index>0 || from===start) && from+segment.index>start)return from+segment.index;
  if(before>=0xd800&&before<=0xdbff&&after>=0xdc00&&after<=0xdfff)return end-1>start?end-1:end+1;
  return end;
}
