export const CONTENT_BLOCK_SEGMENTATION_VERSION = 'v999-content-block-segmentation-2';
const MAX_BLOCK_CHARS = 1200;
const MIN_BLOCK_CHARS = 420;

export function splitContentBlocks(content) {
  const text = String(content || '').replace(/\r\n?/g, '\n');
  if (!text.trim()) return [{ index: 0, start: 0, end: 0, text: '(빈 블럭)' }];
  const blocks = [];
  const re = /\n{2,}/g;
  let last = 0;
  let match;
  let blockIndex = 0;
  const pushParagraph = (paragraph, offset) => {
    if (!paragraph.trim()) return;
    let pos = 0;
    while (pos < paragraph.length) {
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
  while ((match = re.exec(text))) {
    pushParagraph(text.slice(last, match.index), last);
    last = re.lastIndex;
  }
  pushParagraph(text.slice(last), last);
  return blocks.length ? blocks : [{ index: 0, start: 0, end: text.length, text }];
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

let graphemeSegmenter;
// Keep ordinary Korean/ASCII/CJK on the cheap path. Inspect a grapheme only at
// complex boundaries; pathological combining runs still retain bounded rows.
export function safeBlockEnd(text,start,end) {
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
