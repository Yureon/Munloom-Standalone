import { clamp } from '../../core/utils.mjs';

export const READER_VIRTUAL_TARGET_RESOLUTION_MODULE_PASS = 'v834-reader-virtual-target-resolution-module-pass';

export function resolveNearestBodyRowByChar(v, chunk, charIndex) {
  const indexes = (v?.rowIndexesByChunk?.get(chunk) || []).filter(index => v?.rows?.[index]?.type === 'body');
  if (!indexes.length || charIndex == null) return null;
  let best = null;
  for (const index of indexes) {
    const row = v.rows[index];
    const start = Number(row.start) || 0;
    const end = Math.max(start, Number(row.end) || start);
    if (start <= charIndex && charIndex < end) return { rowIndex:index, charIndex:clamp(charIndex, start, end), nearest:false, reason:'charIndex is inside body row' };
    if (start <= charIndex && charIndex <= end) return { rowIndex:index, charIndex:clamp(charIndex, start, end), nearest:false, reason:'charIndex is on body row boundary' };
    const clamped = clamp(charIndex, start, end);
    const distance = Math.abs(charIndex - clamped);
    if (!best || distance < best.distance) {
      best = { rowIndex:index, charIndex:clamped, distance, nearest:true, reason:'charIndex fell between reachable body rows; nearest body row was used before block/global fallback' };
    }
  }
  return best;
}

export function estimateInRowOffset(row, charIndex, rowHeight) {
  const start = Number(row?.start) || 0;
  const end = Math.max(start + 1, Number(row?.end) || start + 1);
  const index = clamp(Number(charIndex) || start, start, end);
  const ratio = clamp((index - start) / Math.max(1, end - start), 0, 1);
  return Math.max(0, Math.min(rowHeight * 0.85, rowHeight * ratio));
}

export function resolveVirtualAddressCore(v, currentChunk, target = {}, options = {}) {
  if (!v || !Array.isArray(v.rows) || !v.rows.length) return null;
  const chunk = Number(target.chunk) || Number(currentChunk) || 1;
  let rowIndex = -1;
  let charIndex = Number.isFinite(Number(target.charIndex)) ? Number(target.charIndex) : null;
  if (target.searchIndex != null) charIndex = Number(target.searchIndex) || 0;
  const charAnchorTarget = target.charAnchor === true && charIndex != null;
  if (charAnchorTarget) {
    const resolved = resolveNearestBodyRowByChar(v, chunk, charIndex);
    rowIndex = Number.isFinite(Number(resolved?.rowIndex)) ? Number(resolved.rowIndex) : -1;
    if (rowIndex >= 0) charIndex = Number(resolved.charIndex);
    if (rowIndex >= 0 && target.sliderCharTargetPass) {
      const sliderCharTargetPass = String(options.sliderCharTargetPass || '');
      if (sliderCharTargetPass) v.sliderCharTargetAnchorPass = sliderCharTargetPass;
      v.lastSliderCharTargetAnchor = {
        pass:sliderCharTargetPass,
        chunk,
        charIndex,
        rowIndex,
        nearestCharAnchor:resolved.nearest === true,
        reason:resolved.reason || 'nav slider resolves row by target char before block/global fallback',
        at:Date.now()
      };
    }
  }
  if (rowIndex < 0 && target.globalBlockIndex != null) {
    const globalBlockIndex = Math.max(0, Math.round(Number(target.globalBlockIndex) || 0));
    rowIndex = v.rowIndexByGlobalBlock?.get(globalBlockIndex) ?? -1;
  }
  if (rowIndex < 0 && target.blockIndex != null) {
    const blockIndex = Math.max(0, Number(target.blockIndex) || 0);
    rowIndex = v.rowIndexByChunkBlock?.get(`${chunk}:${blockIndex}`) ?? -1;
    if (rowIndex < 0) {
      const indexes = (v.rowIndexesByChunk?.get(chunk) || []).filter(index => v.rows[index]?.type === 'body');
      if (indexes.length) rowIndex = indexes[Math.min(blockIndex, indexes.length - 1)];
    }
  }
  if (rowIndex < 0 && target.globalBlockIndex != null) {
    const globalBlockIndex = Math.max(0, Math.round(Number(target.globalBlockIndex) || 0));
    let bestIndex = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const [globalBlock, index] of (v.rowIndexByGlobalBlock || new Map()).entries()) {
      const distance = Math.abs(Number(globalBlock) - globalBlockIndex);
      if (distance < bestDistance) { bestDistance = distance; bestIndex = index; }
    }
    rowIndex = bestIndex;
  }
  if (rowIndex < 0 && charIndex != null) {
    const indexes = v.rowIndexesByChunk?.get(chunk) || [];
    rowIndex = indexes.find(index => {
      const row = v.rows[index];
      return row?.type === 'body' && row.start <= charIndex && charIndex < row.end;
    }) ?? -1;
    if (rowIndex < 0) rowIndex = indexes.find(index => {
      const row = v.rows[index];
      return row?.type === 'body' && row.start <= charIndex && charIndex <= row.end;
    }) ?? -1;
  }
  if (rowIndex < 0) rowIndex = (v.rowIndexesByChunk?.get(chunk) || []).find(index => v.rows[index]?.type === 'body') ?? -1;
  if (rowIndex < 0) rowIndex = (v.rowIndexesByChunk?.get(chunk) || [])[0] ?? -1;
  if (rowIndex < 0) rowIndex = 0;
  const row = v.rows[rowIndex];
  if (charIndex == null && row?.type === 'body') charIndex = Number(row.start) || 0;
  return {
    chunk:Number(row?.chunk) || chunk,
    rowIndex,
    rowId:row?.id || '',
    blockIndex:row?.type === 'body' ? Number(row.blockIndex) || 0 : -1,
    globalBlockIndex:row?.type === 'body' ? Number(row.globalBlockIndex) || 0 : -1,
    charIndex:charIndex == null ? 0 : clamp(charIndex, Number(row?.start) || 0, Number(row?.end) || charIndex)
  };
}

export function cssEscape(value) {
  if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(String(value));
  return String(value).replace(/[^a-zA-Z0-9_-]/g, ch => `\\${ch}`);
}
