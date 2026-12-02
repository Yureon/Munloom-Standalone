import { splitContentBlocks } from './text-blocks.mjs';
import { getVirtualChunkHeading } from './chunk-headings.mjs';

export const READER_VIRTUAL_ROW_INDEX_UTILS_PASS = 'v836-reader-virtual-row-index-utils-pass';

export function buildRowsForLoadedEntry(entry,{measurementOnly=false}={}) {
  if (!entry) return [];
  const chunk = Number(entry.chunk) || 0;
  const rows = [{
    id: `${chunk}:h`,
    type: 'header',
    chunk,
    blockIndex: -1,
    start: 0,
    end: 0,
    title: getVirtualChunkHeading(entry),
    totalChunks: entry.totalChunks
  }];
  const blocks = entry.blocks || splitContentBlocks(entry.content);
  const illustrations = Array.isArray(entry.illustrations) ? entry.illustrations : [];
  let imageIndex = 0;
  blocks.forEach((block, blockNumber) => {
    const images = [];
    while (imageIndex < illustrations.length) {
      const item = illustrations[imageIndex];
      const offset = Number(item?.offset);
      const src = String(item?.src || '');
      const supported = src.startsWith('/api/novels/') || src.startsWith(`blob:${globalThis.location?.origin}/`)
        || !src && (/^cbz-page-\d+$/.test(item?.id || '') || measurementOnly&&entry.measurementOnly===true&&/^epub-\d+$/.test(item?.id||'')&&Number.isSafeInteger(item.width)&&Number.isSafeInteger(item.height)&&item.width>0&&item.height>0);
      if (!Number.isSafeInteger(offset) || offset < 0 || !supported) { imageIndex++; continue; }
      if (offset >= block.end && blockNumber < blocks.length - 1) break;
      images.push({ id:item.id, src:item.src, ...(item.deferredComic?{deferredComic:item.deferredComic}:{}), offset:Math.max(0, Math.min(block.text.length, offset - block.start)),
        ...(Number.isSafeInteger(item.width)&&Number.isSafeInteger(item.height)&&item.width>0&&item.height>0?{width:item.width,height:item.height}:{}) });
      imageIndex++;
    }
    rows.push({
      id: `${chunk}:b:${block.index}`,
      type: 'body',
      chunk,
      blockIndex: block.index,
      start: block.start,
      end: block.end,
      text: block.text,
      illustrations: images,
      totalChunks: entry.totalChunks
    });
  });
  return rows;
}

export function collectRenderedChunkSet(rows) {
  const set = new Set();
  (rows || []).forEach(row => {
    const chunk = Number(row?.chunk);
    if (Number.isFinite(chunk) && chunk > 0) set.add(chunk);
  });
  return set;
}

export function rebuildVirtualRowIndexes(v) {
  v.rowIndexById = new Map();
  v.rowIndexByGlobalBlock = new Map();
  v.rowIndexByChunkBlock = new Map();
  v.rowIndexesByChunk = new Map();
  (v.rows || []).forEach((row, index) => {
    if (row?.id) v.rowIndexById.set(row.id, index);
    const chunk = Number(row?.chunk);
    if (Number.isFinite(chunk)) {
      if (!v.rowIndexesByChunk.has(chunk)) v.rowIndexesByChunk.set(chunk, []);
      v.rowIndexesByChunk.get(chunk).push(index);
    }
    if (row?.type === 'body') {
      const globalBlock = Number(row.globalBlockIndex);
      if (Number.isFinite(globalBlock) && globalBlock >= 0) v.rowIndexByGlobalBlock.set(globalBlock, index);
      const block = Number(row.blockIndex);
      if (Number.isFinite(chunk) && Number.isFinite(block) && block >= 0) v.rowIndexByChunkBlock.set(`${chunk}:${block}`, index);
    }
  });
}

export function getLoadedChunkNumbers(app) {
  return Array.from(app?.state?.loadedChunks?.keys?.() || []).map(Number).filter(Number.isFinite);
}
