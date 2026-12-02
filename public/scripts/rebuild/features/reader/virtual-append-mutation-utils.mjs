export const READER_VIRTUAL_APPEND_MUTATION_UTILS_PASS = 'v838-reader-virtual-append-mutation-utils-pass';

export function recordAppendDeferredSpacerSyncCore(v, payload = {}, pass = '') {
  if (!v) return null;
  if (pass) v.appendDeferredSpacerSyncPass = pass;
  v.lastAppendDeferredSpacerSync = { pass:pass || READER_VIRTUAL_APPEND_MUTATION_UTILS_PASS, ...(payload || {}), at:Date.now() };
  return v.lastAppendDeferredSpacerSync;
}

export function syncDeferredAppendSpacersCore(options = {}) {
  const { app, v, payload = {}, resolveNativeForwardSeamTransitLock, syncRenderedVirtualSpacers, deferredSpacerSyncPass = '' } = options;
  const content = app?.els?.content || null;
  const renderedStart = Number.isFinite(Number(v?.renderedStart)) ? Number(v.renderedStart) : -1;
  const renderedEnd = Number.isFinite(Number(v?.renderedEnd)) ? Number(v.renderedEnd) : -1;
  let result = { changed:false, topChanged:false, bottomChanged:false, reason:'' };
  if (!content || renderedStart < 0 || renderedEnd <= renderedStart) {
    result.reason = 'rendered window unavailable';
  } else {
    const seamTransitLock = resolveNativeForwardSeamTransitLock(v, { source:String(payload?.source || ''), phase:'deferred-spacer-sync' });
    if (seamTransitLock.locked) {
      const bottom = content.querySelector?.('.reader-virtual-bottom') || null;
      const desiredBottom = Math.max(0, Math.round(Number(v.totalHeight) - (Number(v.prefix[renderedEnd]) || 0)));
      const currentBottom = Math.max(0, Math.round(parseFloat(String(bottom?.style?.height || '0')) || 0));
      const nextBottom = `${Math.max(currentBottom, desiredBottom)}px`;
      const bottomChanged = !!bottom && bottom.style.height !== nextBottom;
      if (bottomChanged) bottom.style.height = nextBottom;
      result = { changed:bottomChanged, topChanged:false, bottomChanged, reason:'native seam transit syncs bottom spacer monotonically', seamTransitLock:true, seamTransitLockPass:seamTransitLock.pass || '', desiredBottom, currentBottom };
    } else {
      result = { ...syncRenderedVirtualSpacers(app, v, content), reason:'deferred append spacer sync' };
    }
  }
  return recordAppendDeferredSpacerSyncCore(v, { ...(payload || {}), ...result, renderedStart, renderedEnd, totalHeight:Math.round(Number(v?.totalHeight) || 0) }, deferredSpacerSyncPass);
}

export function recordAppendIncrementalIndexDeltaCore(v, payload = {}, pass = '', versionPass = '') {
  if (!v) return null;
  if (pass) v.appendIncrementalIndexDeltaPass = pass;
  if (versionPass) v.appendIncrementalIndexDeltaV466Pass = versionPass;
  v.lastAppendIncrementalIndexDelta = { pass:pass || READER_VIRTUAL_APPEND_MUTATION_UTILS_PASS, ...(versionPass ? { v466Pass:versionPass } : {}), ...payload, at:Date.now() };
  return v.lastAppendIncrementalIndexDelta;
}

export function appendVirtualRowsDeltaCore(options = {}) {
  const { app, v, rowsToAppend = [], context = {}, getRowHeight, markVirtualLayoutSynchronized, incrementalIndexDeltaPass = '', incrementalIndexDeltaVersionPass = '' } = options;
  if (!v) return null;
  const rows = Array.isArray(rowsToAppend) ? rowsToAppend : [];
  const record = payload => recordAppendIncrementalIndexDeltaCore(v, payload, incrementalIndexDeltaPass, incrementalIndexDeltaVersionPass);
  const startIndex = Array.isArray(v.rows) ? v.rows.length : 0;
  if (!rows.length) return record({ applied:false, reason:'no rows to append', ...context });
  if (!Array.isArray(v.rows)) v.rows = [];
  if (!Array.isArray(v.heights)) v.heights = [];
  if (!Array.isArray(v.prefix) || !v.prefix.length) v.prefix = [0];
  if (!(v.rowIndexById instanceof Map)) v.rowIndexById = new Map();
  if (!(v.rowIndexByGlobalBlock instanceof Map)) v.rowIndexByGlobalBlock = new Map();
  if (!(v.rowIndexByChunkBlock instanceof Map)) v.rowIndexByChunkBlock = new Map();
  if (!(v.rowIndexesByChunk instanceof Map)) v.rowIndexesByChunk = new Map();
  let total = Number(v.totalHeight);
  if (!Number.isFinite(total)) total = Number(v.prefix[v.prefix.length - 1]) || 0;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const index = startIndex + i;
    v.rows.push(row);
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
    const h = getRowHeight(app, row);
    v.heights[index] = h;
    total += h;
    v.prefix[index + 1] = total;
  }
  v.totalHeight = total;
  markVirtualLayoutSynchronized(v, 'append-virtual-rows-delta');
  return record({ applied:true, reason:'append rows indexed by delta without full reindex or full prefix recompute', ...(incrementalIndexDeltaVersionPass ? { v466Pass:incrementalIndexDeltaVersionPass, appendIncrementalIndexDeltaV466Pass:incrementalIndexDeltaVersionPass } : {}), startIndex, appendedRows:rows.length, beforeHeight:Math.round(Number(context.beforeHeight) || 0), afterHeight:Math.round(total), ...context });
}
