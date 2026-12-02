import { splitContentBlocks } from './text-blocks.mjs';
import { getVirtualChunkHeading } from './chunk-headings.mjs';

export const READER_VIRTUAL_LAYOUT_ROW_UTILS_PASS = 'v836-reader-virtual-layout-row-utils-pass';

export function buildRowsForLoadedEntry(entry) {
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
  (entry.blocks || splitContentBlocks(entry.content)).forEach(block => {
    rows.push({
      id: `${chunk}:b:${block.index}`,
      type: 'body',
      chunk,
      blockIndex: block.index,
      start: block.start,
      end: block.end,
      text: block.text,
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
