import {captureLogicalComicHalf} from './comic-logical-pages.mjs';
import { clamp } from '../../core/utils.mjs';
import { chunkCharToFileChar, chunkStateToDocumentRatio, fileCharToChunkAddress, fileCharToDocumentRatio, hasBlockManifest } from './coordinates.mjs';
import { upperBoundVirtual } from './virtual-layout-anchor-utils.mjs';
import { READER_VIRTUAL_VIEWPORT_PROGRESS_DIAGNOSTICS_MODULE_PASS, isProgrammaticReaderScrollEventCore, isProgrammaticSliderScrollEventCore, markProgrammaticReaderScrollCore, recordProgressPhaseReport, recordProgressStableWithoutManifest, recordSafeAreaBodyRowProgress, resolveRenderedBodyRowInfoAtAnchorCore } from './virtual-viewport-progress-diagnostics.mjs';

export const READER_VIRTUAL_VIEWPORT_CONTROLLER_PASS = 'v826-reader-virtual-viewport-controller-pass';
export { READER_VIRTUAL_VIEWPORT_PROGRESS_DIAGNOSTICS_MODULE_PASS };

const VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX = 36;
const READER_BOTTOM_PROGRESS_CLAMP_PASS = 'v357-reader-bottom-progress-clamp-pass';
const READER_TRUSTED_BOTTOM_PROGRESS_PASS = 'v378-reader-trusted-bottom-progress-pass';
const READER_MANIFEST_ADOPTION_GUARD_PASS = 'v448-reader-manifest-adoption-guard-pass';
const READER_FULL_FILE_CHAR_PROGRESS_DIRECT_PASS = 'v474-reader-full-file-char-progress-direct-pass';
const READER_MANIFEST_BLOCK_FALLBACK_PROGRESS_PASS = 'v481-reader-manifest-block-fallback-progress-pass';
const READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS = 'v484-reader-file-char-viewport-progress-pass';
const READER_ACTUAL_BOTTOM_PROGRESS_TRUST_PASS = 'v520-reader-actual-bottom-progress-trust-pass';
const READER_MULTI_FILE_GUARD_CLEANUP_PASS = 'v522-reader-multi-file-guard-cleanup-pass';

let runtime = null;

export function configureVirtualViewportController(nextRuntime = {}) {
  runtime = {
    ensureVirtualState: nextRuntime.ensureVirtualState,
    recalcVirtualLayout: nextRuntime.recalcVirtualLayout,
    isVirtualScrollActive: nextRuntime.isVirtualScrollActive,
    isUserScrollSource: nextRuntime.isUserScrollSource,
    resolveRecentForwardScrollBufferAppend: nextRuntime.resolveRecentForwardScrollBufferAppend,
    isAppendCorrectionGuardWindowActive: nextRuntime.isAppendCorrectionGuardWindowActive
  };
  for (const [name, fn] of Object.entries(runtime)) {
    if (typeof fn !== 'function') throw new TypeError(`virtual viewport runtime missing ${name}`);
  }
  return READER_VIRTUAL_VIEWPORT_CONTROLLER_PASS;
}

function requireRuntime() {
  if (!runtime) throw new Error('virtual viewport controller runtime is not configured');
  return runtime;
}
function ensureVirtualState(app) { return requireRuntime().ensureVirtualState(app); }
function recalcVirtualLayout(app) { return requireRuntime().recalcVirtualLayout(app); }
function isVirtualScrollActive(v, now = Date.now()) { return requireRuntime().isVirtualScrollActive(v, now); }
function isUserScrollSource(source = '') { return requireRuntime().isUserScrollSource(source); }
function resolveRecentForwardScrollBufferAppend(v, now = Date.now()) { return requireRuntime().resolveRecentForwardScrollBufferAppend(v, now); }
function isAppendCorrectionGuardWindowActive(v, now = Date.now()) { return requireRuntime().isAppendCorrectionGuardWindowActive(v, now); }

export function hasVirtualChunkRows(app, chunk) {
  const v = ensureVirtualState(app);
  const targetChunk = Math.max(1, Math.round(Number(chunk) || 0));
  const indexes = v.rowIndexesByChunk instanceof Map ? v.rowIndexesByChunk.get(targetChunk) : null;
  return Array.isArray(indexes) && indexes.length > 0;
}

export function getChunkBounds(app, chunk) {
  const v = recalcVirtualLayout(app);
  const indexes = v.rowIndexesByChunk?.get(Number(chunk)) || [];
  if (!indexes.length) return null;
  const first = indexes[0];
  const last = indexes[indexes.length - 1];
  const top = v.prefix[first] || 0;
  const bottom = v.prefix[last + 1] || top;
  return { first, last, top, bottom, height: Math.max(1, bottom - top) };
}

export function getVisibleRow(app) {
  const reader = app.els.reader;
  if (!reader) return null;
  const v = recalcVirtualLayout(app);
  if (!v.rows.length) return null;
  const target = reader.scrollTop + 36;
  const index = Math.max(0, Math.min(v.rows.length - 1, upperBoundVirtual(v.prefix, target, 0, v.rows.length) - 1));
  return { row: v.rows[index], index, top: v.prefix[index] || 0, bottom: v.prefix[index + 1] || 0 };
}

export function getVisibleChunk(app) {
  return Number(getVisibleRow(app)?.row?.chunk) || Number(app.state.current?.chunk) || 1;
}

function shouldUseRenderedBodyRowProgress(app, v = null) {
  const state = v || ensureVirtualState(app);
  const now = Date.now();
  return !!(
    state?.pendingSliderMeasureTarget ||
    (Number(state?.sliderProgrammaticScrollUntil) || 0) >= now
  );
}

function resolveRenderedBodyRowInfoAtAnchor(app, fallbackRowInfo = null, v = null) {
  const state = v || ensureVirtualState(app);
  if (!shouldUseRenderedBodyRowProgress(app, state)) return fallbackRowInfo;
  return resolveRenderedBodyRowInfoAtAnchorCore(app, fallbackRowInfo, state, VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX);
}

export function isProgrammaticSliderScrollEvent(app) {
  const v = ensureVirtualState(app);
  return isProgrammaticSliderScrollEventCore(v, app?.els?.reader || null);
}

export function markProgrammaticReaderScroll(app, meta = {}) {
  const v = ensureVirtualState(app);
  return markProgrammaticReaderScrollCore(v, app?.els?.reader || null, meta);
}

export function isProgrammaticReaderScrollEvent(app) {
  const v = ensureVirtualState(app);
  return isProgrammaticReaderScrollEventCore(v, app?.els?.reader || null);
}

export function getViewportAddress(app) {
  const rowInfo = getVisibleRow(app);
  if (!rowInfo?.row) return { chunk: Number(app.state.current?.chunk) || 1, blockIndex: 0, globalBlockIndex: 0, charIndex: 0, fileCharIndex: null, ratio: 0, documentRatio: 0 };
  const reader = app.els.reader;
  const v = ensureVirtualState(app);
  const coarseProgressRowInfo = resolveVisibleBodyRowInfo(app, rowInfo, v) || rowInfo;
  const progressRowInfo = resolveRenderedBodyRowInfoAtAnchor(app, coarseProgressRowInfo, v) || coarseProgressRowInfo;
  const row = progressRowInfo.row || rowInfo.row;
  const rowHeight = Math.max(1, Number(progressRowInfo.bottom) - Number(progressRowInfo.top) || 1);
  const rowRatio = clamp(((reader?.scrollTop || 0) + VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX - Number(progressRowInfo.top || 0)) / rowHeight, 0, 1);
  const start = Number(row.start) || 0;
  const end = Math.max(start, Number(row.end) || start);
  // Both halves belong to the same physical source block. Do not interpolate
  // a new fileChar from the taller two-leaf display box.
  const logicalHalf=row.type==='body'&&captureLogicalComicHalf(app,{chunk:Number(row.chunk),blockIndex:Number(row.blockIndex)});
  const localCharIndex = row.type === 'body' ? logicalHalf?start:Math.round(start + (end - start) * rowRatio) : 0;
  const chunkState = getChunkViewportState(app);
  const chunk = Number(row.chunk) || Number(rowInfo.row.chunk) || Number(app.state.current?.chunk) || 1;
  const blockIndex = row.type === 'body' ? Number(row.blockIndex) || 0 : -1;
  const globalBlockIndex = row.type === 'body' ? Number(row.globalBlockIndex) || 0 : -1;
  const exactManifest = hasBlockManifest(app);
  const fileCharProgress = row.type === 'body' && exactManifest ? resolveViewportFileCharProgress(app, row, logicalHalf?0:rowRatio, localCharIndex) : null;
  const bodyChunkRatio = row.type === 'body' ? resolveVisibleBodyChunkRatio(app, progressRowInfo, v) : null;
  const stableChunkRatio = Number.isFinite(Number(fileCharProgress?.chunkRatio))
    ? Number(fileCharProgress.chunkRatio)
    : Number.isFinite(Number(bodyChunkRatio))
      ? Number(bodyChunkRatio)
      : chunkState.ratio;
  const fallbackDocumentRatio = chunkRatioFallbackToDocumentRatio(app, chunk, stableChunkRatio);
  const manifestDocumentRatio = row.type === 'body' && exactManifest
    ? (Number.isFinite(Number(fileCharProgress?.documentRatio))
      ? Number(fileCharProgress.documentRatio)
      : chunkStateToDocumentRatio(app, chunk, stableChunkRatio))
    : null;
  if (row.type === 'body' && exactManifest) {
    v.manifestBlockFallbackProgressPass = READER_MANIFEST_BLOCK_FALLBACK_PROGRESS_PASS;
    v.fileCharViewportProgressPass = READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS;
    v.lastManifestBlockFallbackProgress = {
      pass: READER_MANIFEST_BLOCK_FALLBACK_PROGRESS_PASS,
      fileCharViewportProgressPass: READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS,
      chunk,
      stableChunkRatio,
      localCharIndex,
      fileCharIndex: Number.isFinite(Number(fileCharProgress?.fileCharIndex)) ? Math.round(Number(fileCharProgress.fileCharIndex)) : null,
      documentRatio: manifestDocumentRatio,
      reason: 'manifest progress prefers stable file char coordinates before block/chunk ratio fallbacks',
      at: Date.now()
    };
    v.lastFileCharViewportProgress = {
      pass: READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS,
      chunk,
      blockIndex,
      globalBlockIndex,
      charIndex: localCharIndex,
      fileCharIndex: Number.isFinite(Number(fileCharProgress?.fileCharIndex)) ? Math.round(Number(fileCharProgress.fileCharIndex)) : null,
      chunkRatio: Number.isFinite(Number(fileCharProgress?.chunkRatio)) ? Number(fileCharProgress.chunkRatio) : stableChunkRatio,
      documentRatio: manifestDocumentRatio,
      source: fileCharProgress?.source || 'fallback',
      reason: 'viewport progress is based on fileCharIndex / totalFileChars when manifest char ranges are available',
      at: Date.now()
    };
  }
  const guarded = resolveManifestAdoptionDocumentRatio(app, {
    row,
    capturedRow: rowInfo.row,
    chunk,
    exactManifest,
    manifestDocumentRatio,
    fallbackDocumentRatio,
    bodyChunkRatio,
    fileCharIndex: fileCharProgress?.fileCharIndex ?? null,
    fileCharDocumentRatio: manifestDocumentRatio,
    chunkStateRatio: chunkState.ratio
  });
  const rowDocumentRatio = guarded.documentRatio;
  if (exactManifest && row.type === 'body') {
    v.fullFileCharProgressDirectPass = READER_FULL_FILE_CHAR_PROGRESS_DIRECT_PASS;
    v.lastFullFileCharProgressDirect = {
      pass: READER_FULL_FILE_CHAR_PROGRESS_DIRECT_PASS,
      fileCharViewportProgressPass: READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS,
      chunk,
      charIndex: localCharIndex,
      fileCharIndex: Number.isFinite(Number(fileCharProgress?.fileCharIndex)) ? Math.round(Number(fileCharProgress.fileCharIndex)) : null,
      documentRatio: rowDocumentRatio,
      mode: guarded.mode,
      reason: 'visible body row file char position is the progress source; no terminal 100% clamp',
      at: Date.now()
    };
  }
  const progressPayload = {
    row,
    capturedRow: rowInfo.row,
    chunk,
    exactManifest,
    bodyChunkRatio,
    fileCharIndex: fileCharProgress?.fileCharIndex ?? null,
    fileCharDocumentRatio: manifestDocumentRatio,
    chunkStateRatio: chunkState.ratio,
    fallbackDocumentRatio,
    manifestDocumentRatio,
    documentRatio: rowDocumentRatio,
    guard: guarded
  };
  recordProgressStableWithoutManifest(v, progressPayload);
  recordProgressPhaseReport(v, progressPayload, { appendSeamActive: resolveRecentForwardScrollBufferAppend(v).recent || isAppendCorrectionGuardWindowActive(v) });
  return {
    chunk,
    blockIndex,
    globalBlockIndex,
    charIndex: localCharIndex,
    fileCharIndex: Number.isFinite(Number(fileCharProgress?.fileCharIndex)) ? Math.round(Number(fileCharProgress.fileCharIndex)) : null,
    ratio: stableChunkRatio,
    documentRatio: rowDocumentRatio,
    guardedDocumentRatio: rowDocumentRatio,
    fileCharDocumentRatio: manifestDocumentRatio != null && Number.isFinite(Number(manifestDocumentRatio)) ? clamp(Number(manifestDocumentRatio), 0, 1) : null,
    manifestDocumentRatio: manifestDocumentRatio != null && Number.isFinite(Number(manifestDocumentRatio)) ? clamp(Number(manifestDocumentRatio), 0, 1) : null,
    fallbackDocumentRatio: Number.isFinite(Number(fallbackDocumentRatio)) ? clamp(Number(fallbackDocumentRatio), 0, 1) : null,
    progressGuardMode: guarded.mode || ''
  };
}

export function getChunkViewportState(app) {
  const c = app.state.current;
  const reader = app.els.reader;
  if (!c || !reader) return { chunk: 1, ratio: 0 };
  const totalChunks = Math.max(1, Number(c.totalChunks) || 1);
  const v = recalcVirtualLayout(app);
  const scrollTop = Math.max(0, Number(reader.scrollTop) || 0);
  const scrollHeight = Math.max(0, Number(reader.scrollHeight) || 0);
  const clientHeight = Math.max(0, Number(reader.clientHeight) || 0);
  const maxTop = Math.max(0, scrollHeight - clientHeight);
  const remainingBottom = Math.max(0, maxTop - scrollTop);
  const virtualMaxTop = Math.max(0, (Number(v.totalHeight) || scrollHeight) - clientHeight);
  const virtualRemainingBottom = Math.max(0, virtualMaxTop - scrollTop);
  const loadedChunks = Array.from(app.state.loadedChunks?.keys?.() || []).map(Number).filter(Number.isFinite);
  const maxLoadedChunk = loadedChunks.length ? Math.max(...loadedChunks) : Number(c.chunk) || 1;
  const rowInfo = getVisibleRow(app);
  const coarseProgressRowInfo = resolveVisibleBodyRowInfo(app, rowInfo, v) || rowInfo;
  const progressRowInfo = resolveRenderedBodyRowInfoAtAnchor(app, coarseProgressRowInfo, v) || coarseProgressRowInfo;
  const chunk = Number(progressRowInfo?.row?.chunk) || Number(rowInfo?.row?.chunk) || Number(c.chunk) || 1;
  const bounds = getChunkBounds(app, chunk);
  const terminal = resolveTrustedBottomProgress(app, {
    chunk,
    totalChunks,
    maxLoadedChunk,
    remainingBottom,
    virtualRemainingBottom,
    rowIndex: progressRowInfo?.index ?? rowInfo?.index,
    rowCount: v.rows.length,
    rowId: progressRowInfo?.row?.id || rowInfo?.row?.id || ''
  });
  if (terminal.trusted) {
    v.bottomProgressClampPass = READER_BOTTOM_PROGRESS_CLAMP_PASS;
    v.lastBottomProgressClamp = {
      pass: READER_BOTTOM_PROGRESS_CLAMP_PASS,
      trustedBottomProgressPass: terminal.pass,
      chunk: totalChunks,
      remainingBottom: Math.round(remainingBottom),
      virtualRemainingBottom: Math.round(virtualRemainingBottom),
      rowIndex: Number.isFinite(Number(progressRowInfo?.index ?? rowInfo?.index)) ? Math.round(Number(progressRowInfo?.index ?? rowInfo.index)) : -1,
      rowCount: v.rows.length,
      at: Date.now()
    };
    return { chunk: totalChunks, ratio: 1 };
  }
  if (!bounds) return { chunk, ratio: 0 };
  const chunkProgressRow = progressRowInfo?.row || null;
  const progressRowHeight = Math.max(1, Number(progressRowInfo?.bottom) - Number(progressRowInfo?.top) || 1);
  const progressRowRatio = chunkProgressRow?.type === 'body'
    ? clamp((scrollTop + VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX - Number(progressRowInfo.top || 0)) / progressRowHeight, 0, 1)
    : null;
  const start = Number(chunkProgressRow?.start) || 0;
  const end = Math.max(start, Number(chunkProgressRow?.end) || start);
  const progressLocalChar = chunkProgressRow?.type === 'body' && progressRowRatio != null ? Math.round(start + (end - start) * progressRowRatio) : null;
  const fileCharProgress = chunkProgressRow?.type === 'body' && hasBlockManifest(app) ? resolveViewportFileCharProgress(app, chunkProgressRow, progressRowRatio, progressLocalChar) : null;
  let ratio = Number.isFinite(Number(fileCharProgress?.chunkRatio)) ? Number(fileCharProgress.chunkRatio) : resolveVisibleBodyChunkRatio(app, progressRowInfo, v);
  recordSafeAreaBodyRowProgress(v, rowInfo, progressRowInfo, ratio);
  if (ratio == null) ratio = clamp((scrollTop - bounds.top) / Math.max(1, bounds.height), 0, 1);
  if (Number.isFinite(Number(fileCharProgress?.fileCharIndex))) {
    v.fileCharViewportProgressPass = READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS;
    v.lastChunkViewportFileCharProgress = {
      pass: READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS,
      chunk,
      ratio,
      fileCharIndex: Math.round(Number(fileCharProgress.fileCharIndex)),
      source: fileCharProgress.source || '',
      reason: 'chunk viewport state uses stable file char coordinate before body-count chunk ratio',
      at: Date.now()
    };
  }
  return { chunk, ratio };
}

function resolveVisibleBodyRowInfo(app, rowInfo, v = null) {
  const state = v || ensureVirtualState(app);
  const row = rowInfo?.row || null;
  if (!row) return null;
  if (row.type === 'body') return rowInfo;
  const indexes = state.rowIndexesByChunk?.get(Number(row.chunk) || 0) || [];
  const currentIndex = Number.isFinite(Number(rowInfo?.index)) ? Number(rowInfo.index) : -1;
  let best = -1;
  for (const index of indexes) {
    if (index > currentIndex && state.rows[index]?.type === 'body') { best = index; break; }
  }
  if (best < 0) {
    for (let i = indexes.length - 1; i >= 0; i -= 1) {
      const index = indexes[i];
      if (index < currentIndex && state.rows[index]?.type === 'body') { best = index; break; }
    }
  }
  if (best < 0) return null;
  return { row: state.rows[best], index: best, top: state.prefix[best] || 0, bottom: state.prefix[best + 1] || state.prefix[best] || 0 };
}


function chunkRatioFallbackToDocumentRatio(app, chunk, ratio = 0) {
  const current = app?.state?.current || null;
  const totalChunks = Math.max(1, Number(current?.totalChunks) || 1);
  const idx = clamp(Number(chunk) || Number(current?.chunk) || 1, 1, totalChunks);
  return clamp(((idx - 1) + clamp(Number(ratio) || 0, 0, 1)) / totalChunks, 0, 1);
}

function resolveViewportFileCharProgress(app, row = null, rowRatio = 0, localCharIndex = 0) {
  if (!row || row.type !== 'body') return null;
  const chunk = Math.max(1, Number(row.chunk) || Number(app?.state?.current?.chunk) || 1);
  const safeRatio = clamp(Number(rowRatio) || 0, 0, 1);
  const fileStart = Number(row.fileCharStart);
  const fileEnd = Number(row.fileCharEnd);
  let fileCharIndex = null;
  let source = '';
  if (Number.isFinite(fileStart) && Number.isFinite(fileEnd) && fileEnd >= fileStart) {
    fileCharIndex = fileStart + Math.max(0, fileEnd - fileStart) * safeRatio;
    source = row.manifestBlockCharRangesPass ? 'manifest-block-char-range' : 'manifest-chunk-char-range';
  } else {
    const absolute = chunkCharToFileChar(app, chunk, localCharIndex);
    if (Number.isFinite(Number(absolute))) {
      fileCharIndex = Number(absolute);
      source = 'chunk-char';
    }
  }
  if (!Number.isFinite(Number(fileCharIndex))) return null;
  const documentRatio = fileCharToDocumentRatio(app, fileCharIndex);
  if (documentRatio == null || !Number.isFinite(Number(documentRatio))) return null;
  const address = fileCharToChunkAddress(app, fileCharIndex);
  const chunkRatio = Number(address?.chunk) === chunk && Number.isFinite(Number(address?.ratio))
    ? clamp(Number(address.ratio), 0, 1)
    : safeRatio;
  return {
    pass: READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS,
    fileCharIndex: Math.max(0, Math.round(Number(fileCharIndex))),
    documentRatio,
    chunkRatio,
    source
  };
}

function resolveManifestAdoptionDocumentRatio(app, payload = {}) {
  const v = ensureVirtualState(app);
  const exactManifest = payload?.exactManifest === true;
  const fallback = clamp(Number(payload?.fallbackDocumentRatio) || 0, 0, 1);
  const rawManifest = payload?.manifestDocumentRatio;
  const manifestValue = rawManifest == null ? NaN : Number(rawManifest);
  const manifest = Number.isFinite(manifestValue) ? clamp(manifestValue, 0, 1) : null;
  const current = app?.state?.current || null;
  const now = Date.now();
  const activeUserScroll = isVirtualScrollActive(v, now) && isUserScrollSource(v.lastUserScrollSource);
  const inSeamBand = fallback >= 0.68 && fallback <= 0.86;
  const delta = manifest == null ? 0 : manifest - fallback;
  const significantBackward = delta <= -0.02;
  const significantJump = Math.abs(delta) >= 0.04;
  const multiFile = !!(current?.novel?.isMultiFile && current?.episode);
  const mobileMultiFile = !!(multiFile && typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)')?.matches || Math.min(window.innerWidth || 9999, window.innerHeight || 9999) <= 900));
  const lateActiveManifestHold = !!(multiFile && fallback > 0.86 && fallback < 0.985 && significantBackward);
  const legacyWouldHold = !!(exactManifest && manifest != null && activeUserScroll && ((inSeamBand && (significantBackward || significantJump || mobileMultiFile)) || lateActiveManifestHold));
  const shouldHold = false;
  const result = {
    pass: READER_MANIFEST_ADOPTION_GUARD_PASS,
    cleanupPass: READER_MULTI_FILE_GUARD_CLEANUP_PASS,
    legacyWouldHold,
    mode: !exactManifest || manifest == null
      ? 'chunk-ratio-fallback'
      : shouldHold
        ? 'manifest-adoption-held-fallback'
        : 'manifest-block-ratio',
    exactManifest,
    held: shouldHold,
    activeUserScroll,
    inSeamBand,
    lateActiveManifestHold,
    cleanupReason: legacyWouldHold ? 'legacy multi-file seam-band manifest hold disabled; file-char/manifest coordinates are now adopted directly' : '',
    chunk: Math.max(1, Number(payload?.chunk) || Number(current?.chunk) || 1),
    fallbackDocumentRatio: fallback,
    manifestDocumentRatio: manifest,
    documentRatio: shouldHold || manifest == null ? fallback : manifest,
    delta: manifest == null ? null : delta,
    rowId: payload?.row?.id || '',
    rowType: payload?.row?.type || '',
    capturedRowId: payload?.capturedRow?.id || '',
    capturedRowType: payload?.capturedRow?.type || '',
    episodeId: current?.episode?.id || null,
    multiFile,
    at: now
  };
  v.manifestAdoptionGuardPass = READER_MANIFEST_ADOPTION_GUARD_PASS;
  v.lastManifestAdoptionGuard = result;
  if (legacyWouldHold) {
    v.multiFileGuardCleanupPass = READER_MULTI_FILE_GUARD_CLEANUP_PASS;
    v.lastMultiFileGuardCleanup = { pass: READER_MULTI_FILE_GUARD_CLEANUP_PASS, phase: 'manifest-adoption', removedBehavior: 'multi-file-seam-band-manifest-hold', fallbackDocumentRatio: fallback, manifestDocumentRatio: manifest, documentRatio: result.documentRatio, inSeamBand, lateActiveManifestHold, at: now };
  }
  return result;
}


function resolveVisibleBodyChunkRatio(app, rowInfo, v = null) {
  const state = v || ensureVirtualState(app);
  const row = rowInfo?.row || null;
  if (!row || row.type !== 'body') return null;
  const chunk = Number(row.chunk) || Number(app?.state?.current?.chunk) || 1;
  const indexes = state.rowIndexesByChunk?.get(chunk) || [];
  let bodyCount = 0;
  for (const index of indexes) if (state.rows[index]?.type === 'body') bodyCount += 1;
  const blockIndex = Math.max(0, Number(row.blockIndex) || 0);
  if (!bodyCount) return null;
  const reader = app?.els?.reader || null;
  const rowHeight = Math.max(1, Number(rowInfo.bottom) - Number(rowInfo.top) || 1);
  const rowRatio = clamp(((Number(reader?.scrollTop) || 0) + VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX - Number(rowInfo.top || 0)) / rowHeight, 0, 1);
  return clamp((Math.min(blockIndex, bodyCount - 1) + rowRatio) / Math.max(1, bodyCount), 0, 1);
}



function resolveTrustedBottomProgress(app, payload = {}) {
  const v = ensureVirtualState(app);
  const totalChunks = Math.max(1, Number(payload.totalChunks) || 1);
  const maxLoadedChunk = Math.max(1, Number(payload.maxLoadedChunk) || 1);
  const chunk = Math.max(1, Number(payload.chunk) || 1);
  const rowCount = Math.max(0, Number(payload.rowCount) || 0);
  const rowIndex = Number.isFinite(Number(payload.rowIndex)) ? Math.round(Number(payload.rowIndex)) : -1;
  const remainingBottom = Math.max(0, Number(payload.remainingBottom) || 0);
  const virtualRemainingBottom = Math.max(0, Number(payload.virtualRemainingBottom) || 0);
  const terminalRowsRemaining = rowIndex >= 0 && rowCount > 0 ? Math.max(0, rowCount - rowIndex - 1) : Infinity;
  const terminal = maxLoadedChunk >= totalChunks && chunk >= totalChunks;
  const actualBottom = terminal && remainingBottom <= 2;
  const virtualBottom = virtualRemainingBottom <= 2;
  const viewportAnchorTerminal = virtualBottom && terminalRowsRemaining <= 1;
  const trusted = terminal && actualBottom && (virtualBottom || viewportAnchorTerminal || terminalRowsRemaining >= 0);
  const trustMode = trusted
    ? (virtualBottom && terminalRowsRemaining <= 1 ? 'actual-virtual-terminal-row' : 'actual-dom-terminal-bottom')
    : '';
  if (trusted && trustMode === 'actual-dom-terminal-bottom') {
    v.actualBottomProgressTrustPass = READER_ACTUAL_BOTTOM_PROGRESS_TRUST_PASS;
    v.lastActualBottomProgressTrust = {
      pass: READER_ACTUAL_BOTTOM_PROGRESS_TRUST_PASS,
      remainingBottom: Math.round(remainingBottom),
      virtualRemainingBottom: Math.round(virtualRemainingBottom),
      rowIndex,
      rowCount,
      terminalRowsRemaining: Number.isFinite(terminalRowsRemaining) ? terminalRowsRemaining : null,
      reason: 'actual DOM bottom is authoritative for terminal progress; viewport anchor row may still be above the last body row on tall screens',
      at: Date.now()
    };
  }
  const result = {
    pass: READER_TRUSTED_BOTTOM_PROGRESS_PASS,
    actualBottomProgressTrustPass: trusted && trustMode === 'actual-dom-terminal-bottom' ? READER_ACTUAL_BOTTOM_PROGRESS_TRUST_PASS : '',
    trustMode,
    trusted,
    reason: trusted
      ? (trustMode === 'actual-dom-terminal-bottom' ? 'actual DOM bottom reached at terminal chunk' : 'dom and virtual bottoms agree at terminal row')
      : !terminal
        ? 'not terminal chunk or final chunk not loaded'
        : remainingBottom > 2
          ? 'dom bottom still has remaining space'
          : virtualRemainingBottom > 2
            ? 'actual bottom reached but virtual bottom accounting still has remaining space'
            : 'visible row is not terminal enough for 100% clamp',
    chunk,
    totalChunks,
    maxLoadedChunk,
    remainingBottom: Math.round(remainingBottom),
    virtualRemainingBottom: Math.round(virtualRemainingBottom),
    rowIndex,
    rowCount,
    terminalRowsRemaining: Number.isFinite(terminalRowsRemaining) ? terminalRowsRemaining : null,
    rowId: String(payload.rowId || '')
  };
  v.trustedBottomProgressPass = READER_TRUSTED_BOTTOM_PROGRESS_PASS;
  v.lastTrustedBottomProgress = { ...result, at: Date.now() };
  return result;
}
