import { resolveAnchorRowSnapshot } from './virtual-layout-anchor-utils.mjs';

export const READER_ANCHOR_TRACE_EXPORT_PASS = 'v444-reader-anchor-trace-export-pass';
export const READER_ANCHOR_TRACE_LOW_OVERHEAD_PASS = 'v450-reader-anchor-trace-low-overhead-pass';
export const READER_ANCHOR_TRACE_LIMIT = 32;
export const READER_VIRTUAL_ANCHOR_TRACE_MODULE_PASS = 'v806-reader-virtual-anchor-trace-module-pass';

export function nowForDiagnostics() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function resolveReaderAnchorTraceMode(app = null) {
  const current = app?.state?.current || null;
  return current?.novel?.isMultiFile && current?.episode ? 'multi-file' : 'single-file';
}

function buildReaderAnchorTraceContext(app = null, v = null, reader = null, extra = {}) {
  const current = app?.state?.current || null;
  const episodeCount = Array.isArray(current?.novel?.episodes) ? current.novel.episodes.length : 0;
  return {
    mode: resolveReaderAnchorTraceMode(app),
    phase: String(extra.phase || ''),
    anchorType: String(extra.anchorType || ''),
    source: String(extra.source || ''),
    direction: String(extra.direction || v?.lastScrollBufferDirection || ''),
    chunk: Math.max(1, Math.round(Number(current?.chunk) || 1)),
    totalChunks: Math.max(1, Math.round(Number(current?.totalChunks) || 1)),
    episodeIdx: Number.isFinite(Number(current?.episodeIdx)) ? Number(current.episodeIdx) : -1,
    episodeCount,
    hasEpisode: !!current?.episode,
    loadedChunks: app?.state?.loadedChunks?.size || 0,
    rowCount: Array.isArray(v?.rows) ? v.rows.length : 0,
    renderedStart: Number.isFinite(Number(v?.renderedStart)) ? Number(v.renderedStart) : -1,
    renderedEnd: Number.isFinite(Number(v?.renderedEnd)) ? Number(v.renderedEnd) : -1,
    layoutRevision: Number(v?.layoutRevision) || 0,
    scrollTop: Math.round(Number(reader?.scrollTop) || 0),
    clientHeight: Math.round(Number(reader?.clientHeight) || 0),
    scrollHeight: Math.round(Math.max(Number(v?.totalHeight) || 0, Number(reader?.clientHeight) || 0)),
    scrollHeightSource: 'virtual-total-height',
    lowOverheadPass: READER_ANCHOR_TRACE_LOW_OVERHEAD_PASS
  };
}

function pushReaderAnchorTrace(app = null, v = null, payload = {}) {
  if (!v) return payload;
  const seq = Math.max(0, Number(v.anchorTraceSequence) || 0) + 1;
  v.anchorTraceSequence = seq;
  v.anchorTracePass = READER_ANCHOR_TRACE_EXPORT_PASS;
  const event = {
    pass: READER_ANCHOR_TRACE_EXPORT_PASS,
    seq,
    at: Date.now(),
    ...(payload || {})
  };
  if (!Array.isArray(v.anchorTrace)) v.anchorTrace = [];
  if (!v.anchorTraceStats || typeof v.anchorTraceStats !== 'object') {
    v.anchorTraceStats = { pushed: 0, dropped: 0, maxEvents: READER_ANCHOR_TRACE_LIMIT };
  }
  if (v.anchorTrace.length >= READER_ANCHOR_TRACE_LIMIT) {
    v.anchorTrace.shift();
    v.anchorTraceStats.dropped = Math.max(0, Number(v.anchorTraceStats.dropped) || 0) + 1;
  }
  v.anchorTrace.push(event);
  v.anchorTraceStats.pushed = Math.max(0, Number(v.anchorTraceStats.pushed) || 0) + 1;
  v.anchorTraceStats.maxEvents = READER_ANCHOR_TRACE_LIMIT;
  v.anchorTraceLowOverheadPass = READER_ANCHOR_TRACE_LOW_OVERHEAD_PASS;
  v.lastAnchorTraceEvent = event;
  return event;
}

export function traceCapturedAnchor(app = null, v = null, reader = null, phase = '', anchor = null, extra = {}) {
  if (!anchor || !v) return anchor;
  const context = buildReaderAnchorTraceContext(app, v, reader, { ...(extra || {}), phase, anchorType: extra.anchorType || anchor.anchorType || '' });
  const traceId = String(anchor.traceId || `${Date.now().toString(36)}-${Math.max(0, Number(v.anchorTraceSequence) || 0) + 1}`);
  const tracedAnchor = {
    ...anchor,
    traceId,
    anchorTracePass: READER_ANCHOR_TRACE_EXPORT_PASS,
    traceMode: context.mode,
    tracePhase: phase,
    traceAnchorType: context.anchorType
  };
  const rowSnapshot = resolveAnchorRowSnapshot(v, tracedAnchor);
  pushReaderAnchorTrace(app, v, {
    event: 'capture',
    traceId,
    ...context,
    rowId: tracedAnchor.rowId || '',
    rowIndex: Number.isFinite(Number(tracedAnchor.rowIndex)) ? Number(tracedAnchor.rowIndex) : -1,
    rowType: rowSnapshot.rowType,
    capturedRowId: tracedAnchor.capturedRowId || '',
    capturedRowIndex: Number.isFinite(Number(tracedAnchor.capturedRowIndex)) ? Number(tracedAnchor.capturedRowIndex) : -1,
    capturedRowType: rowSnapshot.capturedRowType,
    bodyAnchorAdjusted: tracedAnchor.bodyAnchorAdjusted === true,
    offsetPx: Math.round(Number(tracedAnchor.offsetPx) || 0),
    anchorOffsetPx: Math.round(Number(tracedAnchor.anchorOffsetPx) || 0)
  });
  return tracedAnchor;
}

export function traceAnchorResult(app = null, v = null, reader = null, phase = '', anchor = null, result = null, extra = {}) {
  if (!v) return result;
  const context = buildReaderAnchorTraceContext(app, v, reader, { ...(extra || {}), phase, anchorType: extra.anchorType || anchor?.traceAnchorType || '' });
  const rowSnapshot = resolveAnchorRowSnapshot(v, anchor);
  pushReaderAnchorTrace(app, v, {
    event: 'restore',
    traceId: String(anchor?.traceId || ''),
    ...context,
    applied: result?.applied === true,
    reason: String(result?.reason || ''),
    rowId: result?.rowId || anchor?.rowId || '',
    rowIndex: Number.isFinite(Number(result?.rowIndex)) ? Number(result.rowIndex) : (Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : -1),
    rowType: rowSnapshot.rowType,
    capturedRowId: anchor?.capturedRowId || '',
    capturedRowIndex: rowSnapshot.capturedRowIndex,
    capturedRowType: rowSnapshot.capturedRowType,
    deltaPx: Math.round(Number(result?.deltaPx) || 0),
    suppressedBy: String(result?.suppressedBy || '')
  });
  return result;
}
