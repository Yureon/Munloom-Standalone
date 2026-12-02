export const READER_VIRTUAL_ANCHOR_UTILS_PASS = 'v800-reader-virtual-anchor-utils-pass';

export function estimateVirtualAnchorDeltaCore(reader = null, rows = [], prefix = [], anchor = null, offsetPx = 0, anchorOffsetDefaultPx = 36) {
  if (!reader || !anchor || !Array.isArray(rows) || !rows.length || !Array.isArray(prefix) || prefix.length < 2) return null;
  const rowId = String(anchor?.rowId || '');
  let rowIndex = rowId ? rows.findIndex(row => row?.id === rowId) : -1;
  if (rowIndex < 0) rowIndex = Math.round(Number(anchor?.rowIndex) || 0);
  if (rowIndex < 0 || rowIndex >= rows.length) return null;
  const rowTop = Number(prefix[rowIndex]) || 0;
  const anchorOffsetPx = Math.max(0, Number(anchor?.anchorOffsetPx) || Math.max(0, Number(anchorOffsetDefaultPx) || 0));
  const targetScrollTop = Math.max(0, Math.round(rowTop + (Number(offsetPx) || 0) - anchorOffsetPx));
  const currentScrollTop = Math.max(0, Number(reader.scrollTop) || 0);
  return {
    rowId,
    rowIndex,
    targetScrollTop,
    currentScrollTop: Math.round(currentScrollTop),
    deltaPx: Math.round(targetScrollTop - currentScrollTop)
  };
}

export function resolveAnchorRowSnapshot(v = null, anchor = null) {
  const rows = Array.isArray(v?.rows) ? v.rows : [];
  let rowIndex = -1;
  const rowId = String(anchor?.rowId || '');
  if (rowId) {
    const indexed = v?.rowIndexById?.get?.(rowId);
    rowIndex = Number.isInteger(indexed) && rows[indexed]?.id === rowId
      ? indexed : rows.findIndex(row => row?.id === rowId);
  }
  if (rowIndex < 0 && Number.isFinite(Number(anchor?.rowIndex))) rowIndex = Math.round(Number(anchor.rowIndex));
  const row = rowIndex >= 0 && rowIndex < rows.length ? rows[rowIndex] : null;
  const capturedRowIndex = Number.isFinite(Number(anchor?.capturedRowIndex)) ? Math.round(Number(anchor.capturedRowIndex)) : -1;
  const capturedRow = capturedRowIndex >= 0 && capturedRowIndex < rows.length ? rows[capturedRowIndex] : null;
  return {
    row,
    rowIndex: row ? rowIndex : -1,
    rowType: row ? String(row.type || '') : '',
    capturedRow,
    capturedRowIndex: capturedRow ? capturedRowIndex : -1,
    capturedRowType: capturedRow ? String(capturedRow.type || '') : ''
  };
}

export function shiftRenderedIndex(value, removedBefore, rowCount) {
  const index = Math.round(Number(value));
  if (!Number.isFinite(index) || index < 0) return -1;
  const next = index - Math.max(0, Number(removedBefore) || 0);
  return Math.max(0, Math.min(Math.max(0, Number(rowCount) || 0), next));
}

export function pruneVirtualMeasureCacheByIds(v, ids) {
  if (!(v?.measureCache instanceof Map) || !(ids instanceof Set) || !ids.size) return 0;
  let pruned = 0;
  ids.forEach(id => { if (v.measureCache.delete(id)) pruned += 1; });
  return pruned;
}

export function pruneVirtualRowElementPoolByIds(v, ids) {
  if (!(v?.rowElementPool instanceof Map) || !(ids instanceof Set) || !ids.size) return 0;
  let pruned = 0;
  ids.forEach(id => { if (v.rowElementPool.delete(id)) pruned += 1; });
  if (pruned && v.rowElementPoolStats) v.rowElementPoolStats.pruned = Math.max(0, Number(v.rowElementPoolStats.pruned) || 0) + pruned;
  return pruned;
}

export function findVirtualStartIndex(v, top) {
  let lo = 0;
  let hi = Array.isArray(v?.rows) ? v.rows.length : 0;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((v?.prefix?.[mid + 1] || 0) < top) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, Math.min(Math.max(0, (v?.rows?.length || 0) - 1), lo));
}

export function upperBoundVirtual(values, target, min = 0, max = values.length - 1) {
  let lo = Math.max(0, min);
  let hi = Math.max(lo, Math.min(values.length - 1, max));
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((values[mid] || 0) <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function pruneVirtualMeasureCacheState(v) {
  if (!(v.measureCache instanceof Map) || !v.measureCache.size) return;
  const liveIds = new Set(v.rows.map(row => row.id));
  for (const key of Array.from(v.measureCache.keys())) {
    if (!liveIds.has(key)) v.measureCache.delete(key);
  }
}

export function pruneVirtualRowElementPoolState(v, maxRows, createRowElementPoolStats, maxDetachedRows=Infinity, maxDetachedDecodedBytes=Infinity) {
  if (!(v.rowElementPool instanceof Map) || !v.rowElementPool.size) return;
  const stats = v.rowElementPoolStats || createRowElementPoolStats();
  const liveIds = new Set((v.rows || []).map(row => row?.id).filter(Boolean));
  for (const key of Array.from(v.rowElementPool.keys())) {
    if (!liveIds.has(key)) {
      v.rowElementPool.delete(key);
      stats.pruned += 1;
    }
  }
  if(Number.isFinite(maxDetachedRows)){
    const detached=[];let decodedBytes=0;
    for(const [id,entry] of v.rowElementPool){
      if(entry?.el?.isConnected!==false)continue;
      let cost=0;
      if(Number.isFinite(maxDetachedDecodedBytes))for(const image of entry.el.querySelectorAll?.('img')||[]){
        const w=Number(image.naturalWidth||image.getAttribute?.('width')),h=Number(image.naturalHeight||image.getAttribute?.('height'));
        cost+=(w>0&&h>0?w*h:2*1024**2)*4;
      }
      decodedBytes+=cost;detached.push({id,lastUsed:Number(entry.lastUsed)||0,cost});
    }
    if(detached.length>maxDetachedRows||decodedBytes>maxDetachedDecodedBytes){
      detached.sort((a,b)=>a.lastUsed-b.lastUsed);
      for(let i=0;i<detached.length&&(detached.length-i>maxDetachedRows||decodedBytes>maxDetachedDecodedBytes);i++){
        v.rowElementPool.delete(detached[i].id);decodedBytes-=detached[i].cost;stats.evicted+=1;
      }
    }
  }
  while (v.rowElementPool.size > maxRows) {
    let victimKey = '';
    let oldest = Number.POSITIVE_INFINITY;
    for (const [key, entry] of v.rowElementPool.entries()) {
      const lastUsed = Number(entry?.lastUsed) || 0;
      if (lastUsed < oldest) { oldest = lastUsed; victimKey = key; }
    }
    if (!victimKey) break;
    v.rowElementPool.delete(victimKey);
    stats.evicted += 1;
  }
  v.rowElementPoolStats = stats;
}

// Pure anchor geometry; state mutations and scroll correction remain in virtual-layout.
const VIRTUAL_EPISODE_BOTTOM_ANCHOR_MIN_PX = 900;
const VIRTUAL_EPISODE_BOTTOM_ANCHOR_VIEWPORT_MULTIPLIER = 2.2;
const VIRTUAL_EPISODE_BOTTOM_ANCHOR_CHUNK_RATIO = 0.12;
const VIRTUAL_EPISODE_BOTTOM_ANCHOR_MAX_PX = 4200;

export function readVirtualAnchorOffsetPx(anchor = null) {
  const offset = Number(anchor?.offsetPx);
  if (!Number.isFinite(offset)) return 0;
  return anchor?.bodyAnchorAdjusted ? offset : Math.max(0, offset);
}

export function isReaderNearVirtualBottom(reader) {
  const scrollHeight = Math.max(0, Number(reader?.scrollHeight) || 0);
  const scrollTop = Math.max(0, Number(reader?.scrollTop) || 0);
  const clientHeight = Math.max(1, Number(reader?.clientHeight) || 1);
  return scrollHeight - scrollTop - clientHeight < Math.max(240, clientHeight * 0.5);
}

export function resolveEpisodeBottomAnchorThreshold(reader, bounds = null) {
  const viewport = Math.max(1, Number(reader?.clientHeight) || 1);
  const chunkHeight = Math.max(1, Number(bounds?.height) || 1);
  const dynamic = Math.max(
    VIRTUAL_EPISODE_BOTTOM_ANCHOR_MIN_PX,
    viewport * VIRTUAL_EPISODE_BOTTOM_ANCHOR_VIEWPORT_MULTIPLIER,
    chunkHeight * VIRTUAL_EPISODE_BOTTOM_ANCHOR_CHUNK_RATIO
  );
  return Math.max(VIRTUAL_EPISODE_BOTTOM_ANCHOR_MIN_PX, Math.min(VIRTUAL_EPISODE_BOTTOM_ANCHOR_MAX_PX, dynamic));
}

// Identity fence for deferred scroll correction (no mutation or scheduling).
export function capturePositionCorrectionScope(app) {
  return { current:app.state.current, session:app.state.readerSessionId, chapter:app.state.current?.chapterView, input:Number(app.state.readerPositionInputVersion)||0 };
}

export function isPositionCorrectionScopeCurrent(app, scope) {
  return app.state.current === scope.current && app.state.readerSessionId === scope.session && app.state.current?.chapterView === scope.chapter && (Number(app.state.readerPositionInputVersion)||0)===scope.input;
}
