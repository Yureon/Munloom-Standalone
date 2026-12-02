import { readerControlPrefs } from './control-prefs.mjs';
import { deferPassiveSpreadAnchor } from './spread-anchor-ownership.mjs';
import {captureChapterSettleAnchor,restoreChapterSettleAnchor} from './chapter-settle-anchor.mjs';
import { clamp, createEl } from '../../core/utils.mjs';
import { decorateRowsWithGlobalBlocks, chunkCharToFileChar, fileCharToChunkAddress, READER_FULL_FILE_CHAR_PROGRESS_PASS } from './coordinates.mjs';
import { renderVirtualRow, SEARCH_TARGET_CLASS } from './virtual-row-renderer.mjs';
import { buildVirtualRowDomSignature } from './virtual-row-signature.mjs';
import { READER_MULTI_FILE_BODY_ANCHOR_PASS, READER_VIRTUAL_SCROLL_STABILITY_PASS, applyVirtualScrollAnchor, captureVirtualScrollAnchor } from './virtual-scroll-stability.mjs';
import { READER_RENDER_WINDOW_ANCHOR_PASS, captureVirtualRenderWindowAnchor, syncVirtualSpacerHeights } from './virtual-render-stability.mjs';
import { READER_ACTIVE_RENDER_WINDOW_PIN_PASS, resolveStableVirtualRenderRange } from './virtual-window-range-stability.mjs';
import { READER_VIRTUAL_ANCHOR_UTILS_PASS, estimateVirtualAnchorDeltaCore, pruneVirtualMeasureCacheByIds, pruneVirtualRowElementPoolByIds, resolveAnchorRowSnapshot, shiftRenderedIndex, pruneVirtualMeasureCacheState, pruneVirtualRowElementPoolState, readVirtualAnchorOffsetPx, isReaderNearVirtualBottom, resolveEpisodeBottomAnchorThreshold, capturePositionCorrectionScope, isPositionCorrectionScopeCurrent } from './virtual-layout-anchor-utils.mjs';
import { READER_ANCHOR_TRACE_EXPORT_PASS, READER_ANCHOR_TRACE_LOW_OVERHEAD_PASS, READER_ANCHOR_TRACE_LIMIT, READER_VIRTUAL_ANCHOR_TRACE_MODULE_PASS, nowForDiagnostics, traceAnchorResult, traceCapturedAnchor } from './virtual-anchor-trace.mjs';
import { READER_ROW_MEASURED_MARGIN_HEIGHT_PASS, READER_VIRTUAL_ROW_MEASUREMENT_MODULE_PASS, collectVirtualMeasureUpdates, estimateRowHeight } from './virtual-row-measurement.mjs';
import { READER_VELOCITY_BUFFER_PASS, READER_VIRTUAL_RENDER_WINDOW_MODULE_PASS, canReuseRenderedWindow, findVisibleRange, getVirtualOverscanPx } from './virtual-render-window.mjs';
import { READER_CONTAINED_VISIBLE_ROW_PROGRESS_PASS, READER_PROGRAMMATIC_SCROLL_ISOLATION_PASS, READER_SLIDER_PROGRAMMATIC_SCROLL_ISOLATION_PASS, READER_VIRTUAL_VIEWPORT_PROGRESS_DIAGNOSTICS_MODULE_PASS } from './virtual-viewport-progress-diagnostics.mjs';
import { READER_VIRTUAL_VIEWPORT_CONTROLLER_PASS, configureVirtualViewportController, getChunkBounds, getChunkViewportState, getViewportAddress as getViewportAddressCore, getVisibleChunk, getVisibleRow, hasVirtualChunkRows, isProgrammaticReaderScrollEvent, isProgrammaticSliderScrollEvent, markProgrammaticReaderScroll } from './virtual-viewport-controller.mjs';
import { READER_VIRTUAL_LAYOUT_STATE_MANAGER_PASS, configureVirtualLayoutStateManager, ensureVirtualStateCore, createScrollInputStatsCore, createRowElementPoolStatsCore, markVirtualLayoutDirtyCore, markVirtualLayoutSynchronizedCore, resetVirtualDocumentCore } from './virtual-layout-state-manager.mjs';
import { READER_VIRTUAL_TARGET_RESOLUTION_MODULE_PASS, resolveVirtualAddressCore, resolveNearestBodyRowByChar, estimateInRowOffset, cssEscape } from './virtual-target-resolution.mjs';
import { READER_VIRTUAL_ROW_INDEX_UTILS_PASS, buildRowsForLoadedEntry, collectRenderedChunkSet, rebuildVirtualRowIndexes, getLoadedChunkNumbers } from './virtual-row-index-utils.mjs';
import {activeChapterView,buildChapterViewRows,selectChapterView,getChapterViewportAddress} from './chapter-view.mjs';
import { READER_VIRTUAL_APPEND_POLICY_UTILS_PASS, isForwardScrollBufferAppendSourceCore, resolveRecentForwardScrollBufferAppendCore, isAppendCorrectionGuardWindowActiveCore, isVirtualScrollActiveCore, isUserScrollSourceCore, resolveRecentBackwardScrollBufferPrependCore } from './virtual-append-policy-utils.mjs';
import { READER_VIRTUAL_APPEND_MUTATION_UTILS_PASS, syncDeferredAppendSpacersCore, appendVirtualRowsDeltaCore } from './virtual-append-mutation-utils.mjs';
import { READER_VIRTUAL_DIAGNOSTIC_RECORDER_PASS, createVirtualDiagnosticRecorder } from './virtual-diagnostic-recorder.mjs';
import { READER_VIRTUAL_NATIVE_SCROLL_POLICY_MODULE_PASS, READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS, READER_NATIVE_FORWARD_MEASURE_FREEZE_PASS, READER_NATIVE_BACKWARD_MEASURE_FREEZE_PASS, READER_MULTI_FILE_NATIVE_EXACT_ANCHOR_PASS, READER_MULTI_FILE_BOTTOM_ANCHOR_NATIVE_GUARD_PASS, READER_MULTI_FILE_NATIVE_SCROLL_SETTLE_EXACT_ANCHOR_PASS, READER_SCROLL_SETTLE_EXACT_ANCHOR_RESTORE_PASS, createVirtualNativeScrollPolicy } from './virtual-native-scroll-policy.mjs';
import { READER_VIRTUAL_RENDER_MAINTENANCE_MODULE_PASS, READER_SCROLL_SETTLE_COMPACTION_PASS, READER_ACTIVE_RENDER_PATCH_PASS, READER_SETTLED_MEASURE_FLUSH_PASS, createVirtualRenderMaintenance } from './virtual-render-maintenance.mjs';

export { READER_ANCHOR_TRACE_EXPORT_PASS, READER_ANCHOR_TRACE_LOW_OVERHEAD_PASS, READER_VIRTUAL_ANCHOR_TRACE_MODULE_PASS, READER_VIRTUAL_ROW_MEASUREMENT_MODULE_PASS, READER_VIRTUAL_RENDER_WINDOW_MODULE_PASS, READER_VIRTUAL_VIEWPORT_PROGRESS_DIAGNOSTICS_MODULE_PASS, READER_VIRTUAL_VIEWPORT_CONTROLLER_PASS, getChunkBounds, getChunkViewportState, getVisibleChunk, getVisibleRow, hasVirtualChunkRows, isProgrammaticReaderScrollEvent, isProgrammaticSliderScrollEvent, markProgrammaticReaderScroll , READER_VIRTUAL_LAYOUT_STATE_MANAGER_PASS };
export function getViewportAddress(app) {
  return getChapterViewportAddress(app, getViewportAddressCore);
}
export const READER_BODY_ANCHOR_INERTIA_RETAIN_PASS = 'v445-reader-body-anchor-inertia-retain-pass';
export { READER_VIRTUAL_ANCHOR_UTILS_PASS, READER_VIRTUAL_TARGET_RESOLUTION_MODULE_PASS, READER_VIRTUAL_ROW_INDEX_UTILS_PASS };
export { READER_VIRTUAL_APPEND_POLICY_UTILS_PASS, READER_VIRTUAL_APPEND_MUTATION_UTILS_PASS, READER_VIRTUAL_DIAGNOSTIC_RECORDER_PASS, READER_VIRTUAL_NATIVE_SCROLL_POLICY_MODULE_PASS, READER_VIRTUAL_RENDER_MAINTENANCE_MODULE_PASS };
export const READER_INERTIA_FIXTURE_EXPANSION_PASS = 'v446-reader-inertia-fixture-expansion-pass';
const READER_SCROLL_BUFFER_PASS = 'v147-reader-scroll-buffer-pass';
const READER_CHUNK_WINDOW_BUFFER_PASS = 'v147-reader-chunk-window-buffer-pass';
const READER_ROW_DOM_POOL_PASS = 'v148-reader-row-dom-pool-pass';
export const READER_SEARCH_TARGET_RESOLUTION_PASS = 'v151-reader-search-target-resolution-pass';
const MAX_RENDERED_ROWS = 180;
const VIRTUAL_ACTIVE_RENDER_WINDOW_MAX_ROWS = 300;
const VIRTUAL_ACTIVE_RENDER_IDLE_COMPACT_GRACE_MS = 420;
const VIRTUAL_ROW_DOM_POOL_MAX = 300;
const HEIGHT_EPSILON = 2;
const VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX = 36;
const VIRTUAL_SCROLL_ACTIVE_GRACE_MS = 240;
const VIRTUAL_MEASURE_IDLE_GRACE_MS = 180;
const READER_SCROLL_INPUT_DIAGNOSTICS_PASS = 'v241-reader-scroll-input-diagnostics-pass';
const READER_PREPEND_ANCHOR_PRESERVE_PASS = 'v283-reader-prepend-anchor-preserve-pass';
const READER_PREPEND_ANCHOR_GATED_PASS = 'v284-reader-prepend-anchor-gated-pass';
const READER_APPEND_ANCHOR_GATED_PASS = 'v285-reader-append-anchor-gated-pass';
const READER_APPEND_INCREMENTAL_LAYOUT_PASS = 'v286-reader-append-incremental-layout-pass';
const READER_SCROLL_APPEND_RENDER_DEFER_PASS = 'v312-reader-scroll-append-render-defer-pass';
const READER_MULTI_EPISODE_APPEND_ANCHOR_PASS = 'v355-reader-multi-episode-append-anchor-pass';
const READER_APPEND_MEASURE_ANCHOR_PASS = 'v355-reader-append-measure-anchor-pass';
const READER_BOTTOM_PROGRESS_CLAMP_PASS = 'v357-reader-bottom-progress-clamp-pass';
const READER_SCROLL_BUFFER_PATCH_ANCHOR_PASS = 'v358-reader-scroll-buffer-patch-anchor-pass';
const READER_RATIO_SCROLL_TARGET_PASS = 'v359-reader-ratio-scroll-target-pass';
const READER_SLIDER_RATIO_SCROLL_ANCHOR_PASS = 'v464-reader-slider-ratio-scroll-anchor-pass';
const READER_SLIDER_BLOCK_DIRECT_ANCHOR_PASS = 'v465-reader-slider-block-direct-anchor-pass';
const READER_NAV_SLIDER_ANCHOR_OFFSET_TARGET_PASS = 'v516-reader-nav-slider-anchor-offset-target-pass';
const READER_SLIDER_CHAR_TARGET_ANCHOR_PASS = 'v474-reader-slider-nearest-char-anchor-pass';
const READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS = 'v475-reader-slider-measured-char-anchor-pass';
const READER_SLIDER_MEASURE_CORRECTION_MAX_TRIES = 3;
const READER_FULL_FILE_CHAR_PROGRESS_DIRECT_PASS = 'v474-reader-full-file-char-progress-direct-pass';
const READER_SLIDER_STALE_MEASURE_TARGET_CLEAR_PASS = 'v479-reader-slider-stale-measure-target-clear-pass';
const READER_MANIFEST_BLOCK_FALLBACK_PROGRESS_PASS = 'v481-reader-manifest-block-fallback-progress-pass';
const READER_EPISODE_BOTTOM_ANCHOR_STRICT_GATE_PASS = 'v481-reader-episode-bottom-anchor-strict-gate-pass';
const READER_APPEND_SEAM_SCROLLTOP_DIAGNOSTIC_PASS = 'v481-reader-append-seam-scrolltop-diagnostic-pass';
const READER_APPEND_NATIVE_UPWARD_RETAIN_PASS = 'v481-reader-append-native-upward-retain-pass';
const READER_APPEND_FILE_CHAR_ANCHOR_PASS = 'v482-reader-append-file-char-anchor-pass';
const READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS = 'v484-reader-file-char-viewport-progress-pass';
const READER_PREPEND_FILE_CHAR_ANCHOR_PASS = 'v485-reader-prepend-file-char-anchor-pass';
const READER_PREPEND_SEAM_SCROLLTOP_DIAGNOSTIC_PASS = 'v487-reader-prepend-seam-scrolltop-diagnostic-pass';
const READER_EPISODE_BOTTOM_ANCHOR_PASS = 'v360-reader-episode-bottom-anchor-pass';
const READER_APPEND_DEFERRED_SPACER_SYNC_PASS = 'v372-reader-append-deferred-spacer-sync-pass';
const READER_APPEND_SEAM_RENDER_PASS = 'v373-reader-append-seam-render-pass';
const READER_APPEND_UPWARD_CORRECTION_GUARD_PASS = 'v374-reader-append-upward-correction-guard-pass';
const READER_APPEND_CORRECTION_GUARD_PASS = 'v375-reader-append-correction-guard-pass';
const READER_PRUNE_EXACT_ANCHOR_PASS = 'v376-reader-prune-exact-anchor-pass';
const READER_ACTIVE_LEADING_RETAIN_PASS = 'v377-reader-active-leading-retain-pass';
const READER_TRUSTED_BOTTOM_PROGRESS_PASS = 'v378-reader-trusted-bottom-progress-pass';
const READER_MANIFEST_ADOPTION_GUARD_PASS = 'v448-reader-manifest-adoption-guard-pass';
const READER_MULTI_FILE_LATE_MANIFEST_HOLD_PASS = 'v504-reader-multi-file-late-manifest-hold-pass';
const READER_MOBILE_70_80_ANCHOR_HOLD_PASS = 'v472-reader-mobile-70-80-anchor-hold-pass';
const READER_SCROLL_BUFFER_APPEND_INERTIA_EXTEND_PASS = 'v449-reader-scroll-buffer-append-inertia-extend-pass';
const READER_APPEND_MICRO_CORRECTION_DAMP_PASS = 'v449-reader-append-micro-correction-damp-pass';
const READER_IPAD_SCROLL_COAST_RETAIN_PASS = 'v451-reader-ipad-scroll-coast-retain-pass';
const READER_IPAD_TOUCH_NATIVE_SCROLL_ANCHOR_PASS = 'v454-reader-ipad-touch-native-scroll-anchor-pass';
const READER_APPEND_INCREMENTAL_INDEX_DELTA_PASS = 'v460-reader-append-incremental-index-delta-pass';
const READER_APPEND_INCREMENTAL_INDEX_DELTA_V466_PASS = 'v466-reader-append-incremental-index-delta-pass';
const READER_PRUNE_PREFIX_DELTA_GUARD_PASS = 'v466-reader-prune-prefix-delta-guard-pass';
const READER_SMALL_EPISODE_CHUNK_BOUNDARY_PASS = 'v383-reader-small-episode-chunk-boundary-pass';
const READER_APPEND_SEAM_ANCHOR_CORRECTION_PASS = 'v390-reader-append-seam-anchor-correction-pass';
const READER_APPEND_SEAM_NATIVE_SCROLL_RETAIN_PASS = 'v429-reader-append-seam-native-scroll-retain-pass';
const READER_APPEND_SEAM_CHUNK_WINDOW_SOURCE_PASS = 'v429-reader-append-seam-chunk-window-source-pass';
const READER_NATIVE_FORWARD_SCROLL_RETAIN_PASS = 'v430-reader-native-forward-scroll-retain-pass';
const READER_SCROLL_APPEND_CHUNK_WINDOW_DEFER_PASS = 'v430-reader-scroll-append-chunk-window-defer-pass';
const READER_ACTIVE_FORWARD_RENDER_ANCHOR_SUPPRESS_PASS = 'v430-reader-active-forward-render-anchor-suppress-pass';
const READER_NATIVE_FORWARD_SEAM_TRANSIT_LOCK_PASS = 'v431-reader-native-forward-seam-transit-lock-pass';
const READER_SEAM_TRANSIT_MEASURE_DEFER_PASS = 'v431-reader-seam-transit-measure-defer-pass';
const READER_NATIVE_FORWARD_SEAM_RENDER_HOLD_PASS = 'v432-reader-native-forward-seam-render-hold-pass';
const READER_UNIFIED_APPEND_RESTORE_POLICY_PASS = 'v510-reader-unified-append-restore-policy-pass';
const READER_UNIFIED_APPEND_MEASURE_POLICY_PASS = 'v511-reader-unified-append-measure-policy-pass';
const READER_UNIFIED_VIEWPORT_RESTORE_POLICY_PASS = 'v513-reader-unified-viewport-restore-policy-pass';
const READER_MULTI_FILE_GUARD_CLEANUP_PASS = 'v522-reader-multi-file-guard-cleanup-pass';
const READER_ACTUAL_BOTTOM_PROGRESS_TRUST_PASS = 'v520-reader-actual-bottom-progress-trust-pass';
const VIRTUAL_APPEND_SEAM_EDGE_ROWS = 48;
const VIRTUAL_APPEND_SEAM_MIN_PX = 900;
const VIRTUAL_APPEND_SEAM_VIEWPORT_MULTIPLIER = 1.35;
const VIRTUAL_APPEND_MEASURE_ANCHOR_GRACE_MS = 720;
const VIRTUAL_APPEND_CORRECTION_GUARD_GRACE_MS = 1200;
const VIRTUAL_APPEND_CORRECTION_GUARD_SETTLE_MS = 520;
const VIRTUAL_APPEND_CORRECTION_GUARD_MIN_DELTA_PX = 1;
const VIRTUAL_APPEND_SEAM_ANCHOR_CORRECTION_GRACE_MS = 1400;
const VIRTUAL_ACTIVE_RENDER_PATCH_MAX_EDGE_ROWS = 72;
const VIRTUAL_ACTIVE_RETAIN_LEADING_GRACE_MS = 900;
const VIRTUAL_ACTIVE_RETAIN_LEADING_MAX_ROWS = 420;
const VIRTUAL_NATIVE_FORWARD_SEAM_TRANSIT_GRACE_MS = 1500;
const VIRTUAL_NATIVE_FORWARD_SEAM_TRANSIT_SETTLE_MS = 360;
const VIRTUAL_NATIVE_FORWARD_SEAM_RENDER_HOLD_MAX_ROWS = 960;
const VIRTUAL_SETTLED_MEASURE_FLUSH_GRACE_MS = 1200;
const VIRTUAL_SMALL_EPISODE_BOUNDARY_MAX_CHUNKS = 2;
const VIRTUAL_SMALL_EPISODE_BOUNDARY_MAX_ROWS = MAX_RENDERED_ROWS;
const VIRTUAL_BODY_ANCHOR_INERTIA_RETAIN_PX = 520;
const VIRTUAL_BODY_ANCHOR_INERTIA_SETTLE_MS = 420;
const VIRTUAL_SCROLL_BUFFER_APPEND_INERTIA_EXTEND_MS = 1250;
const VIRTUAL_APPEND_MICRO_CORRECTION_DAMP_MS = 1600;
const VIRTUAL_APPEND_MICRO_CORRECTION_DAMP_MIN_PX = 1;
const VIRTUAL_APPEND_MICRO_CORRECTION_DAMP_MAX_VIEWPORT_RATIO = 0.28;
const VIRTUAL_APPEND_MICRO_CORRECTION_DAMP_MAX_PX = 260;
export const READER_NATIVE_LARGE_CORRECTION_GUARD_PASS = 'v565-reader-native-large-correction-guard-pass';
export const READER_VIRTUAL_LAYOUT_CACHE_PASS = 'v565-reader-virtual-layout-cache-pass';
const VIRTUAL_NATIVE_LARGE_CORRECTION_SETTLE_MS = 1200;
const VIRTUAL_NATIVE_LARGE_CORRECTION_MIN_PX = 280;
const VIRTUAL_NATIVE_LARGE_CORRECTION_MAX_PX = 720;
const VIRTUAL_NATIVE_LARGE_CORRECTION_VIEWPORT_RATIO = 0.72;

configureVirtualLayoutStateManager({
  contracts: {
    READER_ACTIVE_FORWARD_RENDER_ANCHOR_SUPPRESS_PASS,
    READER_ACTIVE_LEADING_RETAIN_PASS,
    READER_ACTIVE_RENDER_PATCH_PASS,
    READER_ACTIVE_RENDER_WINDOW_PIN_PASS,
    READER_ANCHOR_TRACE_EXPORT_PASS,
    READER_ANCHOR_TRACE_LIMIT,
    READER_ANCHOR_TRACE_LOW_OVERHEAD_PASS,
    READER_APPEND_ANCHOR_GATED_PASS,
    READER_APPEND_CORRECTION_GUARD_PASS,
    READER_APPEND_DEFERRED_SPACER_SYNC_PASS,
    READER_APPEND_INCREMENTAL_INDEX_DELTA_PASS,
    READER_APPEND_INCREMENTAL_INDEX_DELTA_V466_PASS,
    READER_APPEND_INCREMENTAL_LAYOUT_PASS,
    READER_APPEND_MEASURE_ANCHOR_PASS,
    READER_APPEND_MICRO_CORRECTION_DAMP_PASS,
    READER_APPEND_SEAM_ANCHOR_CORRECTION_PASS,
    READER_APPEND_SEAM_CHUNK_WINDOW_SOURCE_PASS,
    READER_APPEND_SEAM_NATIVE_SCROLL_RETAIN_PASS,
    READER_APPEND_SEAM_RENDER_PASS,
    READER_APPEND_UPWARD_CORRECTION_GUARD_PASS,
    READER_BODY_ANCHOR_INERTIA_RETAIN_PASS,
    READER_BOTTOM_PROGRESS_CLAMP_PASS,
    READER_CONTAINED_VISIBLE_ROW_PROGRESS_PASS,
    READER_EPISODE_BOTTOM_ANCHOR_PASS,
    READER_INERTIA_FIXTURE_EXPANSION_PASS,
    READER_IPAD_SCROLL_COAST_RETAIN_PASS,
    READER_IPAD_TOUCH_NATIVE_SCROLL_ANCHOR_PASS,
    READER_MULTI_EPISODE_APPEND_ANCHOR_PASS,
    READER_MULTI_FILE_BODY_ANCHOR_PASS,
    READER_MULTI_FILE_BOTTOM_ANCHOR_NATIVE_GUARD_PASS,
    READER_MULTI_FILE_GUARD_CLEANUP_PASS,
    READER_MULTI_FILE_NATIVE_EXACT_ANCHOR_PASS,
    READER_MULTI_FILE_NATIVE_SCROLL_SETTLE_EXACT_ANCHOR_PASS,
    READER_NATIVE_BACKWARD_MEASURE_FREEZE_PASS,
    READER_NATIVE_FORWARD_SCROLL_RETAIN_PASS,
    READER_NATIVE_FORWARD_SEAM_RENDER_HOLD_PASS,
    READER_NATIVE_FORWARD_SEAM_TRANSIT_LOCK_PASS,
    READER_NATIVE_LARGE_CORRECTION_GUARD_PASS,
    READER_PREPEND_ANCHOR_GATED_PASS,
    READER_PREPEND_ANCHOR_PRESERVE_PASS,
    READER_PREPEND_FILE_CHAR_ANCHOR_PASS,
    READER_PREPEND_SEAM_SCROLLTOP_DIAGNOSTIC_PASS,
    READER_PROGRAMMATIC_SCROLL_ISOLATION_PASS,
    READER_PRUNE_EXACT_ANCHOR_PASS,
    READER_PRUNE_PREFIX_DELTA_GUARD_PASS,
    READER_RATIO_SCROLL_TARGET_PASS,
    READER_RENDER_WINDOW_ANCHOR_PASS,
    READER_ROW_DOM_POOL_PASS,
    READER_ROW_MEASURED_MARGIN_HEIGHT_PASS,
    READER_SCROLL_APPEND_CHUNK_WINDOW_DEFER_PASS,
    READER_SCROLL_APPEND_RENDER_DEFER_PASS,
    READER_SCROLL_BUFFER_APPEND_INERTIA_EXTEND_PASS,
    READER_SCROLL_BUFFER_PASS,
    READER_SCROLL_BUFFER_PATCH_ANCHOR_PASS,
    READER_SCROLL_INPUT_DIAGNOSTICS_PASS,
    READER_SCROLL_SETTLE_COMPACTION_PASS,
    READER_SCROLL_SETTLE_EXACT_ANCHOR_RESTORE_PASS,
    READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS,
    READER_SEAM_TRANSIT_MEASURE_DEFER_PASS,
    READER_SETTLED_MEASURE_FLUSH_PASS,
    READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS,
    READER_SLIDER_RATIO_SCROLL_ANCHOR_PASS,
    READER_SLIDER_STALE_MEASURE_TARGET_CLEAR_PASS,
    READER_SMALL_EPISODE_CHUNK_BOUNDARY_PASS,
    READER_TRUSTED_BOTTOM_PROGRESS_PASS,
    READER_VELOCITY_BUFFER_PASS,
    READER_VIRTUAL_LAYOUT_CACHE_PASS,
    READER_VIRTUAL_SCROLL_STABILITY_PASS,
  },
  rebuildVirtualRowIndexes,
  renderVirtual
});

configureVirtualViewportController({
  ensureVirtualState,
  recalcVirtualLayout,
  isVirtualScrollActive,
  isUserScrollSource,
  resolveRecentForwardScrollBufferAppend,
  isAppendCorrectionGuardWindowActive
});

export function ensureVirtualState(app) {
  return ensureVirtualStateCore(app);
}

function createScrollInputStats() {
  return createScrollInputStatsCore();
}

function createRowElementPoolStats() {
  return createRowElementPoolStatsCore();
}

function markVirtualLayoutDirty(v, reason = 'layout-mutation') {
  return markVirtualLayoutDirtyCore(v, reason);
}

function markVirtualLayoutSynchronized(v, reason = 'incremental-layout') {
  return markVirtualLayoutSynchronizedCore(v, reason);
}

export function resetVirtualDocument(app, options = {}) {
  return resetVirtualDocumentCore(app, options);
}








export function rebuildVirtualRows(app, mode = 'replace', focusedChunk = 0, options = {}) {
  const v = ensureVirtualState(app);
  const prev = options.prev || snapshotVirtualScroll(app);
  const spreadOwns=(mode==='append'||mode==='prepend'||mode==='prune')&&deferPassiveSpreadAnchor(app,v);
  const appendAnchor = captureAppendRebuildAnchor(app, mode, options);
  const prependAnchor = capturePrependRebuildAnchor(app, mode, options);
  if (!activeChapterView(app.state.current) && tryAppendVirtualRowsIncrementally(app, mode, focusedChunk, { appendAnchor, options })) return;
  if (!activeChapterView(app.state.current) && tryPruneVirtualRowsIncrementally(app, mode, focusedChunk, { options })) return;
  const entries = Array.from(app.state.loadedChunks.values()).sort((a,b) => a.chunk - b.chunk);
  const rows = [];
  entries.forEach(entry => {
    rows.push(...buildChapterViewRows(app.state.current,entry));
  });
  v.rows = decorateRowsWithGlobalBlocks(app, rows);
  rebuildVirtualRowIndexes(v);
  pruneVirtualMeasureCache(app);
  pruneVirtualRowElementPool(app);
  markVirtualLayoutDirty(v, `rebuild-${mode}`);
  recalcVirtualLayout(app);

  if (mode === 'prepend' && prev && !spreadOwns) {
    if (prependAnchor) {
      restorePrependRebuildAnchor(app, prependAnchor, 'post-layout');
    } else {
      const delta = Math.max(0, v.totalHeight - prev.totalHeight);
      if (app.els.reader) app.els.reader.scrollTop = prev.scrollTop + delta;
    }
  } else if (mode === 'replace') {
    const target = options.searchIndex != null
      ? { chunk: focusedChunk, searchIndex: Number(options.searchIndex) || 0, query: options.query || app.state.search?.highlights?.query || '', matchLength: options.matchLength || app.state.search?.highlights?.matchLength || 0, source: options.source || '' }
      : options.targetAddress
        ? { ...options.targetAddress, chunk: focusedChunk, source: options.source || '' }
        : { chunk: focusedChunk, ratio: clamp(options.restoreRatio || 0, 0, 1), source: options.source || '' };
    scrollToVirtualTarget(app, target);
  } else if (mode === 'jump') {
    scrollToVirtualTarget(app, options.targetAddress ? { ...options.targetAddress, chunk: focusedChunk, source: options.source || '' } : { chunk: focusedChunk, ratio: clamp(options.restoreRatio || 0, 0, 1), source: options.source || '' });
  } else if (appendAnchor) {
    restoreAppendRebuildAnchor(app, appendAnchor, 'post-layout');
  }
  const forceRender = mode !== 'append';
  renderVirtual(app, { force: forceRender });
  if (appendAnchor) scheduleAppendRebuildAnchorRecheck(app, appendAnchor);
  if (prependAnchor) schedulePrependRebuildAnchorRecheck(app, prependAnchor);
}


function tryAppendVirtualRowsIncrementally(app, mode, focusedChunk, context = {}) {
  const v = ensureVirtualState(app);
  const startedAt = nowForDiagnostics();
  if (mode !== 'append' || context?.options?.incrementalLayout === false) {
    recordAppendIncrementalLayout(v, { applied: false, reason: 'not append mode', mode, startedAt });
    return false;
  }
  const chunk = Math.max(1, Number(focusedChunk) || 0);
  if (!chunk || !Array.isArray(v.rows) || !v.rows.length) {
    recordAppendIncrementalLayout(v, { applied: false, reason: 'no existing virtual rows', mode, chunk, startedAt });
    return false;
  }
  if (v.rowIndexesByChunk?.has(chunk)) {
    recordAppendIncrementalLayout(v, { applied: false, reason: 'chunk already indexed', mode, chunk, startedAt });
    return false;
  }
  const entries = Array.from(app.state.loadedChunks?.values?.() || []).sort((a, b) => Number(a.chunk) - Number(b.chunk));
  const appendedEntry = entries[entries.length - 1] || null;
  if (!appendedEntry || Number(appendedEntry.chunk) !== chunk) {
    recordAppendIncrementalLayout(v, { applied: false, reason: 'target chunk is not loaded window tail', mode, chunk, startedAt });
    return false;
  }
  const loadedBefore = new Set(entries.slice(0, -1).map(entry => Number(entry.chunk)).filter(Number.isFinite));
  const renderedChunks = collectRenderedChunkSet(v.rows);
  for (const renderedChunk of renderedChunks) {
    if (!loadedBefore.has(renderedChunk)) {
      recordAppendIncrementalLayout(v, { applied: false, reason: 'rendered chunk set is out of sync', mode, chunk, renderedChunk, startedAt });
      return false;
    }
  }
  for (const loadedChunk of loadedBefore) {
    if (!renderedChunks.has(loadedChunk)) {
      recordAppendIncrementalLayout(v, { applied: false, reason: 'loaded chunk missing from rendered rows', mode, chunk, loadedChunk, startedAt });
      return false;
    }
  }
  const rowsToAppend = buildRowsForLoadedEntry(appendedEntry);
  if (!rowsToAppend.length) {
    recordAppendIncrementalLayout(v, { applied: false, reason: 'appended entry has no rows', mode, chunk, startedAt });
    return false;
  }
  const beforeRows = v.rows.length;
  const beforeHeight = Number(v.totalHeight) || 0;
  const decoratedRows = decorateRowsWithGlobalBlocks(app, rowsToAppend);
  appendVirtualRowsDelta(app, decoratedRows, { chunk, beforeRows, beforeHeight, source: String(context?.options?.source || '') });
  let renderDefer = resolveAppendRenderDeferral(v, context?.options || {});
  const appendSeamRender = renderDefer.deferred
    ? resolveAppendSeamRenderGate(app, v, {
      chunk,
      source: String(context?.options?.source || ''),
      beforeRows,
      afterRows: v.rows.length,
      beforeHeight,
      afterHeight: Number(v.totalHeight) || 0
    })
    : recordAppendSeamRender(v, {
      immediate: false,
      skipped: true,
      reason: 'append render was not deferred',
      chunk,
      source: String(context?.options?.source || ''),
      beforeRows,
      afterRows: v.rows.length
    });
  if (renderDefer.deferred && appendSeamRender?.immediate) {
    renderDefer = {
      ...renderDefer,
      deferred: false,
      reason: 'append seam near viewport renders immediately',
      seamImmediate: true,
      seamReason: appendSeamRender.reason || '',
      seamPass: appendSeamRender.pass || READER_APPEND_SEAM_RENDER_PASS
    };
    recordAppendRenderDeferral(v, renderDefer);
  }
  const seamAnchorCorrection = resolveAppendSeamAnchorCorrectionGate(v, {
    phase: 'post-layout-incremental',
    anchorType: 'append',
    appendSeamRender
  });
  if (context.appendAnchor) restoreAppendRebuildAnchor(app, context.appendAnchor, 'post-layout-incremental');
  const deferredSpacerSync = renderDefer.deferred
    ? syncDeferredAppendSpacers(app, v, {
      chunk,
      source: String(context?.options?.source || ''),
      appendAnchor: !!context.appendAnchor,
      beforeHeight,
      afterHeight: Number(v.totalHeight) || 0
    })
    : null;
  if (renderDefer.deferred) scheduleVirtualRender(app);
  else renderVirtual(app, { force: false });
  if (context.appendAnchor) scheduleAppendRebuildAnchorRecheck(app, context.appendAnchor);
  recordAppendIncrementalLayout(v, {
    applied: true,
    reason: 'incremental append layout',
    mode,
    chunk,
    beforeRows,
    afterRows: v.rows.length,
    appendedRows: rowsToAppend.length,
    beforeHeight: Math.round(beforeHeight),
    afterHeight: Math.round(Number(v.totalHeight) || 0),
    durationMs: Math.round((nowForDiagnostics() - startedAt) * 10) / 10,
    source: String(context?.options?.source || ''),
    deferredRender: renderDefer.deferred,
    appendSeamImmediateRender: !!appendSeamRender?.immediate,
    appendSeamRenderPass: appendSeamRender?.pass || '',
    appendSeamRenderReason: appendSeamRender?.reason || '',
    appendSeamAnchorCorrection: !!seamAnchorCorrection?.allowCorrection,
    appendSeamAnchorCorrectionPass: seamAnchorCorrection?.pass || '',
    appendSeamAnchorCorrectionReason: seamAnchorCorrection?.reason || '',
    appendSeamNativeScrollRetainPass: seamAnchorCorrection?.nativeScrollRetainPass || '',
    appendSeamNativeScrollRetain: !!seamAnchorCorrection?.nativeScrollRetain,
    deferredSpacerSyncChanged: !!deferredSpacerSync?.changed,
    deferredSpacerSyncPass: deferredSpacerSync?.pass || '',
    renderDeferPass: renderDefer.pass,
    renderDeferReason: renderDefer.reason,
    startedAt
  });
  return true;
}


function resolveAppendSeamRenderGate(app, v, payload = {}) {
  const reader = app?.els?.reader || null;
  const beforeRows = Math.max(0, Math.round(Number(payload.beforeRows) || 0));
  const renderedEnd = Number.isFinite(Number(v?.renderedEnd)) ? Math.round(Number(v.renderedEnd)) : -1;
  const renderedStart = Number.isFinite(Number(v?.renderedStart)) ? Math.round(Number(v.renderedStart)) : -1;
  const oldTailStart = Math.max(0, beforeRows - VIRTUAL_APPEND_SEAM_EDGE_ROWS);
  const renderedTouchesTail = renderedEnd >= oldTailStart && renderedEnd <= beforeRows;
  const scrollTop = Math.max(0, Number(reader?.scrollTop) || 0);
  const clientHeight = Math.max(0, Number(reader?.clientHeight) || 0);
  const scrollBottom = scrollTop + clientHeight;
  const beforeHeight = Math.max(0, Number(payload.beforeHeight) || 0);
  const distanceToSeam = beforeHeight > 0 ? beforeHeight - scrollBottom : Infinity;
  const threshold = Math.max(VIRTUAL_APPEND_SEAM_MIN_PX, clientHeight * VIRTUAL_APPEND_SEAM_VIEWPORT_MULTIPLIER);
  const viewportNearSeam = Number.isFinite(distanceToSeam) && distanceToSeam <= threshold;
  const totalChunks = Math.max(1, Number(app?.state?.current?.totalChunks) || 1);
  const chunk = Math.max(1, Number(payload.chunk) || 1);
  const renderedRowCount = renderedEnd > renderedStart ? renderedEnd - Math.max(0, renderedStart) : 0;
  const wideRenderedTail = renderedStart <= 0 && renderedEnd >= beforeRows && renderedRowCount >= beforeRows;
  const smallEpisodeFinalAppend = totalChunks <= VIRTUAL_SMALL_EPISODE_BOUNDARY_MAX_CHUNKS
    && chunk === totalChunks
    && beforeRows <= VIRTUAL_SMALL_EPISODE_BOUNDARY_MAX_ROWS;
  const smallEpisodeBoundaryDefer = smallEpisodeFinalAppend && wideRenderedTail && renderedTouchesTail && !viewportNearSeam;
  const overscanTailOnly = renderedTouchesTail && !viewportNearSeam;
  const nativeForwardRetain = resolveNativeForwardScrollRetain(v, { source: String(payload.source || ''), phase: 'append-seam-render' });
  const seamTransitLock = resolveNativeForwardSeamTransitLock(v, { source: String(payload.source || ''), phase: 'append-seam-render' });
  const immediate = !!reader && beforeRows > 0 && viewportNearSeam && !nativeForwardRetain.retain && !seamTransitLock.locked;
  const reason = immediate
    ? 'viewport is near append seam'
    : seamTransitLock.locked
      ? 'native forward seam transit defers seam render until inertia settles'
      : nativeForwardRetain.retain
        ? 'native forward scroll append defers seam render to retain scrollTop'
      : !reader
        ? 'reader unavailable'
        : beforeRows <= 0
          ? 'previous row count unavailable'
          : smallEpisodeBoundaryDefer
            ? 'small episode boundary defers wide-tail seam render until viewport nears seam'
            : overscanTailOnly
              ? 'rendered tail is overscan-only; defer seam render until viewport nears seam'
              : 'append seam outside rendered window and viewport';
  return recordAppendSeamRender(v, {
    ...(payload || {}),
    immediate,
    reason,
    smallEpisodeBoundaryPass: READER_SMALL_EPISODE_CHUNK_BOUNDARY_PASS,
    smallEpisodeFinalAppend,
    smallEpisodeBoundaryDefer,
    overscanTailOnly,
    wideRenderedTail,
    totalChunks,
    chunk,
    renderedStart,
    renderedEnd,
    oldTailStart,
    renderedTouchesTail,
    viewportNearSeam,
    nativeForwardRetain: !!nativeForwardRetain.retain,
    nativeForwardRetainPass: nativeForwardRetain.pass || '',
    nativeForwardRetainReason: nativeForwardRetain.reason || '',
    seamTransitLock: !!seamTransitLock.locked,
    seamTransitLockPass: seamTransitLock.pass || '',
    seamTransitLockReason: seamTransitLock.reason || '',
    scrollTop: Math.round(scrollTop),
    scrollBottom: Math.round(scrollBottom),
    beforeHeight: Math.round(beforeHeight),
    distanceToSeam: Number.isFinite(distanceToSeam) ? Math.round(distanceToSeam) : null,
    threshold: Math.round(threshold)
  });
}

const recordAppendSeamRender = createVirtualDiagnosticRecorder({ pass:READER_APPEND_SEAM_RENDER_PASS, passField:'appendSeamRenderPass', lastField:'lastAppendSeamRender', missing:'null' });

function resolveAppendSeamAnchorCorrectionGate(v, context = {}, now = Date.now()) {
  const seam = context?.appendSeamRender || v?.lastAppendSeamRender || null;
  const ageMs = seam?.at ? Math.max(0, now - Number(seam.at)) : Infinity;
  const recent = Number.isFinite(ageMs) && ageMs <= VIRTUAL_APPEND_SEAM_ANCHOR_CORRECTION_GRACE_MS;
  const immediate = seam?.immediate === true;
  const viewportNearSeam = seam?.viewportNearSeam === true;
  const smallEpisodeBoundaryDefer = seam?.smallEpisodeBoundaryDefer === true;
  const append = resolveRecentForwardScrollBufferAppend(v, now);
  const appendWindow = isAppendCorrectionGuardWindowActive(v, now);
  const pending = !!v?.pendingScrollTarget;
  const userScrollSource = isUserScrollSource(v?.lastUserScrollSource);
  const seamTransitLock = resolveNativeForwardSeamTransitLock(v, { source: append.source, direction: append.direction, phase: context?.phase || '', anchorType: context?.anchorType || '' }, now);
  const nativeScrollRetain = !!(seamTransitLock.locked || (append.recent && appendWindow && !pending && userScrollSource));
  const wouldAllowCorrection = !!(immediate && viewportNearSeam && !smallEpisodeBoundaryDefer && recent && !nativeScrollRetain && !seamTransitLock.locked);
  const allowCorrection = false;
  const result = {
    pass: READER_APPEND_SEAM_ANCHOR_CORRECTION_PASS,
    nativeScrollRetainPass: READER_APPEND_SEAM_NATIVE_SCROLL_RETAIN_PASS,
    allowCorrection,
    nativeScrollRetain,
    cleanupPass: READER_MULTI_FILE_GUARD_CLEANUP_PASS,
    wouldAllowCorrection,
    reason: wouldAllowCorrection
      ? 'append seam correction exception disabled; unified native/explicit policies own scrollTop after v522 cleanup'
      : !seam
        ? 'append seam diagnostics unavailable'
        : seamTransitLock.locked
          ? 'native forward seam transit keeps native scrollTop at append seam'
          : nativeScrollRetain
            ? 'active forward scroll-buffer append keeps native scrollTop at append seam'
          : !recent
            ? 'append seam correction grace expired'
            : !immediate
              ? 'append seam did not render immediately'
              : smallEpisodeBoundaryDefer
                ? 'small episode boundary defers seam correction'
                : !viewportNearSeam
                  ? 'viewport is not near append seam'
                  : 'append seam correction unavailable',
    phase: String(context?.phase || ''),
    anchorType: String(context?.anchorType || ''),
    ageMs: Number.isFinite(ageMs) ? Math.round(ageMs) : null,
    immediate,
    viewportNearSeam,
    smallEpisodeBoundaryDefer,
    renderedTouchesTail: seam?.renderedTouchesTail === true,
    overscanTailOnly: seam?.overscanTailOnly === true,
    source: append.source,
    direction: append.direction,
    sourceMatchesForwardBuffer: !!append.sourceMatchesForwardBuffer,
    appendSeamChunkWindowSourcePass: append.chunkWindowSourcePass || '',
    appendWindow,
    pending,
    userScrollSource,
    seamTransitLock: !!seamTransitLock.locked,
    seamTransitLockPass: seamTransitLock.pass || '',
    seamTransitLockReason: seamTransitLock.reason || '',
    distanceToSeam: Number.isFinite(Number(seam?.distanceToSeam)) ? Math.round(Number(seam.distanceToSeam)) : null,
    threshold: Number.isFinite(Number(seam?.threshold)) ? Math.round(Number(seam.threshold)) : null
  };
  if (v) {
    v.appendSeamAnchorCorrectionPass = READER_APPEND_SEAM_ANCHOR_CORRECTION_PASS;
    v.appendSeamNativeScrollRetainPass = READER_APPEND_SEAM_NATIVE_SCROLL_RETAIN_PASS;
    v.appendSeamChunkWindowSourcePass = READER_APPEND_SEAM_CHUNK_WINDOW_SOURCE_PASS;
    v.lastAppendSeamAnchorCorrection = { ...result, at: now };
    v.multiFileGuardCleanupPass = READER_MULTI_FILE_GUARD_CLEANUP_PASS;
    v.lastMultiFileGuardCleanup = { pass: READER_MULTI_FILE_GUARD_CLEANUP_PASS, phase: result.phase, anchorType: result.anchorType, removedBehavior: 'append-seam-anchor-correction-allowance', wouldAllowCorrection, allowCorrection: false, reason: result.reason, at: now };
    v.lastAppendSeamNativeScrollRetain = {
      pass: READER_APPEND_SEAM_NATIVE_SCROLL_RETAIN_PASS,
      retain: nativeScrollRetain,
      reason: result.reason,
      phase: result.phase,
      anchorType: result.anchorType,
      source: append.source,
      direction: append.direction,
      sourceMatchesForwardBuffer: !!append.sourceMatchesForwardBuffer,
      appendSeamChunkWindowSourcePass: append.chunkWindowSourcePass || '',
      appendWindow,
      pending,
      userScrollSource,
      seamTransitLock: !!seamTransitLock.locked,
      seamTransitLockPass: seamTransitLock.pass || '',
      at: now
    };
  }
  return result;
}

function estimateVirtualAnchorDelta(reader = null, rows = [], prefix = [], anchor = null) {
  const offsetPx = readVirtualAnchorOffsetPx(anchor);
  return estimateVirtualAnchorDeltaCore(reader, rows, prefix, anchor, offsetPx, VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX);
}


const recordBodyAnchorInertiaRetain = createVirtualDiagnosticRecorder({ pass:READER_BODY_ANCHOR_INERTIA_RETAIN_PASS, passField:'bodyAnchorInertiaRetainPass', lastField:'lastBodyAnchorInertiaRetain', missing:'null' });

function resolveBodyAnchorInertiaRetain(app, v, reader, anchor, context = {}) {
  if (!v || !reader || !anchor?.bodyAnchorAdjusted) return { retain: false, pass: READER_BODY_ANCHOR_INERTIA_RETAIN_PASS, reason: 'not body-adjusted anchor' };
  const now = Date.now();
  const explicit = context?.explicit === true || context?.preserveAnchor === true;
  const pending = !!v.pendingScrollTarget;
  const phase = String(context?.phase || context?.reason || 'anchor-restore');
  const anchorType = String(context?.anchorType || 'viewport');
  const delta = estimateVirtualAnchorDelta(reader, v.rows, v.prefix, anchor);
  const deltaPx = Number(delta?.deltaPx) || 0;
  const absDeltaPx = Math.abs(deltaPx);
  const lastSource = String(v.lastUserScrollSource || '');
  const direction = String(context?.direction || v.lastScrollBufferDirection || v.lastAppendAnchorGate?.direction || '');
  const source = String(context?.source || v.lastAppendAnchorGate?.source || '');
  const activeUntil = Number(v.userScrollActiveUntil) || 0;
  const active = now < activeUntil;
  const append = resolveRecentForwardScrollBufferAppend(v, now);
  const recentGateAt = Number(v.lastAppendAnchorGate?.at) || 0;
  const recentGate = recentGateAt && (now - recentGateAt) <= VIRTUAL_BODY_ANCHOR_INERTIA_SETTLE_MS;
  const nativeScrollSource = isUserScrollSource(lastSource);
  const forwardIntent = direction !== 'backward';
  const viewportLimit = Math.max(VIRTUAL_BODY_ANCHOR_INERTIA_RETAIN_PX, Math.round((Number(reader.clientHeight) || 0) * 0.7));
  const smallCorrection = absDeltaPx >= 1 && absDeltaPx <= viewportLimit;
  const activeOrCoasting = active || append.recent || recentGate;
  const touchNativeSource = lastSource === 'touch-scroll' || lastSource === 'touch-coast';
  const retain = !explicit && !pending && nativeScrollSource && forwardIntent && activeOrCoasting && smallCorrection;
  if (touchNativeSource) recordIpadTouchNativeScrollAnchor(v, { phase, anchorType, source, direction, retain, reason: retain ? 'touch native scroll suppresses anchor correction during coast' : 'touch native scroll anchor guard evaluated', deltaPx: Math.round(deltaPx), active, appendRecent: !!append.recent, recentGate: !!recentGate });
  return {
    pass: READER_BODY_ANCHOR_INERTIA_RETAIN_PASS,
    retain,
    reason: retain
      ? 'body anchor correction suppressed to retain native scroll inertia'
      : explicit
        ? 'explicit restore may adjust scrollTop'
        : pending
          ? 'pending target may adjust scrollTop'
          : !nativeScrollSource
            ? 'no native scroll inertia source'
            : !forwardIntent
              ? 'backward scroll may preserve anchor'
              : !activeOrCoasting
                ? 'native scroll not active/coasting'
                : !smallCorrection
                  ? 'correction outside inertia retain window'
                  : 'body anchor inertia retain unavailable',
    phase,
    anchorType,
    source,
    direction,
    lastUserScrollSource: lastSource,
    active,
    appendRecent: !!append.recent,
    recentGate: !!recentGate,
    deltaPx: Math.round(deltaPx),
    absDeltaPx: Math.round(absDeltaPx),
    viewportLimit: Math.round(viewportLimit),
    rowId: anchor?.rowId || '',
    rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : -1,
    targetScrollTop: delta?.targetScrollTop ?? null,
    currentScrollTop: delta?.currentScrollTop ?? Math.round(Number(reader.scrollTop) || 0)
  };
}

function resolveNativeLargeCorrectionGuard(v, reader, anchor, context = {}) {
  const now = Date.now();
  const anchorType = String(context?.anchorType || 'viewport');
  const phase = String(context?.phase || context?.reason || 'anchor-restore');
  const explicit = context?.explicit === true || context?.preserveAnchor === true;
  const pending = !!v?.pendingScrollTarget || !!v?.pendingSliderMeasureTarget;
  const nativeSource = isUserScrollSource(v?.lastUserScrollSource);
  const activeUntil = Number(v?.userScrollActiveUntil) || 0;
  const recentNativeScroll = nativeSource && activeUntil > 0 && now <= activeUntil + VIRTUAL_NATIVE_LARGE_CORRECTION_SETTLE_MS;
  const guardedAnchorType = anchorType === 'measure' || anchorType === 'render-window';
  const delta = estimateVirtualAnchorDelta(reader, v?.rows || [], v?.prefix || [0], anchor);
  const deltaPx = Number(delta?.deltaPx) || 0;
  const absDeltaPx = Math.abs(deltaPx);
  const viewport = Math.max(0, Number(reader?.clientHeight) || 0);
  const thresholdPx = Math.max(
    VIRTUAL_NATIVE_LARGE_CORRECTION_MIN_PX,
    Math.min(VIRTUAL_NATIVE_LARGE_CORRECTION_MAX_PX, Math.round(viewport * VIRTUAL_NATIVE_LARGE_CORRECTION_VIEWPORT_RATIO))
  );
  const suppress = !explicit && !pending && guardedAnchorType && recentNativeScroll && absDeltaPx > thresholdPx;
  const result = {
    pass: READER_NATIVE_LARGE_CORRECTION_GUARD_PASS,
    suppress,
    reason: suppress
      ? 'large delayed layout correction suppressed after native scrolling'
      : explicit
        ? 'explicit anchor restore bypasses large-correction guard'
        : pending
          ? 'pending navigation target bypasses large-correction guard'
          : !guardedAnchorType
            ? 'anchor type is not a delayed layout correction'
            : !recentNativeScroll
              ? 'native scroll settle window expired'
              : 'correction is within continuity threshold',
    phase,
    anchorType,
    deltaPx: Math.round(deltaPx),
    absDeltaPx: Math.round(absDeltaPx),
    thresholdPx: Math.round(thresholdPx),
    lastUserScrollSource: String(v?.lastUserScrollSource || ''),
    activeUntil,
    rowId: anchor?.rowId || '',
    rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : -1,
    at: now
  };
  if (v) {
    v.nativeLargeCorrectionGuardPass = READER_NATIVE_LARGE_CORRECTION_GUARD_PASS;
    v.lastNativeLargeCorrectionGuard = result;
  }
  return result;
}

function applyVirtualScrollAnchorWithInertiaGuard(app, v, reader, anchor, context = {}) {
  const retain = resolveBodyAnchorInertiaRetain(app, v, reader, anchor, context);
  if (retain.retain) {
    recordBodyAnchorInertiaRetain(v, retain);
    return {
      applied: false,
      reason: retain.reason,
      pass: READER_BODY_ANCHOR_INERTIA_RETAIN_PASS,
      suppressedBy: READER_BODY_ANCHOR_INERTIA_RETAIN_PASS,
      rowId: retain.rowId,
      rowIndex: retain.rowIndex,
      deltaPx: retain.deltaPx,
      bodyAnchorAdjusted: true
    };
  }
  const largeCorrectionGuard = resolveNativeLargeCorrectionGuard(v, reader, anchor, context);
  if (largeCorrectionGuard.suppress) {
    return {
      applied: false,
      reason: largeCorrectionGuard.reason,
      pass: READER_NATIVE_LARGE_CORRECTION_GUARD_PASS,
      suppressedBy: READER_NATIVE_LARGE_CORRECTION_GUARD_PASS,
      rowId: largeCorrectionGuard.rowId,
      rowIndex: largeCorrectionGuard.rowIndex,
      deltaPx: largeCorrectionGuard.deltaPx
    };
  }
  return applyVirtualScrollAnchor({ reader, rows: v.rows, prefix: v.prefix, anchor });
}


const recordIpadTouchNativeScrollAnchor = createVirtualDiagnosticRecorder({ pass:READER_IPAD_TOUCH_NATIVE_SCROLL_ANCHOR_PASS, passField:'ipadTouchNativeScrollAnchorPass', lastField:'lastIpadTouchNativeScrollAnchor', missing:'payload' });

function isForwardScrollBufferAppendSource(source = '') {
  return isForwardScrollBufferAppendSourceCore(source, READER_SCROLL_BUFFER_PASS, READER_CHUNK_WINDOW_BUFFER_PASS);
}

function resolveRecentForwardScrollBufferAppend(v, now = Date.now()) {
  return resolveRecentForwardScrollBufferAppendCore(v, now, {
    scrollBufferPass:READER_SCROLL_BUFFER_PASS,
    chunkWindowBufferPass:READER_CHUNK_WINDOW_BUFFER_PASS,
    correctionGraceMs:VIRTUAL_APPEND_CORRECTION_GUARD_GRACE_MS,
    chunkWindowSourcePass:READER_APPEND_SEAM_CHUNK_WINDOW_SOURCE_PASS
  });
}

const recordNativeForwardScrollRetain = createVirtualDiagnosticRecorder({ pass:READER_NATIVE_FORWARD_SCROLL_RETAIN_PASS, passField:'nativeForwardScrollRetainPass', lastField:'lastNativeForwardScrollRetain', missing:'payload' });

function resolveNativeForwardScrollRetain(v, context = {}, now = Date.now()) {
  const source = String(context?.source || v?.lastAppendAnchorGate?.source || '');
  const direction = String(context?.direction || v?.lastAppendAnchorGate?.direction || v?.lastScrollBufferDirection || '');
  const lastUserScrollSource = String(v?.lastUserScrollSource || '');
  const pending = !!v?.pendingScrollTarget;
  const activeUntil = Number(v?.userScrollActiveUntil) || 0;
  const active = now < activeUntil;
  const userScrollSource = isUserScrollSource(lastUserScrollSource);
  const append = resolveRecentForwardScrollBufferAppend(v, now);
  const appendSource = isForwardScrollBufferAppendSource(source) || append.sourceMatchesForwardBuffer;
  const appendWindow = isAppendCorrectionGuardWindowActive(v, now);
  const recentUserScroll = userScrollSource && activeUntil > 0 && now - activeUntil <= VIRTUAL_ACTIVE_RETAIN_LEADING_GRACE_MS;
  const forward = direction !== 'backward' && append.direction !== 'backward';
  const phase = String(context?.phase || '');
  const renderWindowPhase = phase.startsWith('render-window');
  const retain = !pending && userScrollSource && forward && (active || appendWindow || recentUserScroll) && (appendSource || append.recent || renderWindowPhase);
  return recordNativeForwardScrollRetain(v, {
    pass: READER_NATIVE_FORWARD_SCROLL_RETAIN_PASS,
    retain,
    reason: retain
      ? 'native forward scroll owns scrollTop during active virtual render'
      : pending
        ? 'pending target allows virtual anchor correction'
        : !userScrollSource
          ? 'last input is not native scroll'
          : !forward
            ? 'backward scroll uses prepend/anchor handling'
            : !(active || appendWindow || recentUserScroll)
              ? 'native scroll retain window expired'
              : 'source is not forward scroll-buffer append',
    phase: String(context?.phase || ''),
    anchorType: String(context?.anchorType || ''),
    source,
    direction,
    lastUserScrollSource,
    active,
    appendWindow,
    recentUserScroll,
    appendRecent: !!append.recent,
    sourceMatchesForwardBuffer: !!appendSource,
    activeUntil
  });
}


const recordNativeForwardSeamTransitLock = createVirtualDiagnosticRecorder({ pass:READER_NATIVE_FORWARD_SEAM_TRANSIT_LOCK_PASS, passField:'nativeForwardSeamTransitLockPass', lastField:'lastNativeForwardSeamTransitLock', missing:'payload' });

function resolveNativeForwardSeamTransitLock(v, context = {}, now = Date.now()) {
  const append = resolveRecentForwardScrollBufferAppend(v, now);
  const source = String(context?.source || append.source || v?.lastAppendAnchorGate?.source || '');
  const direction = String(context?.direction || append.direction || v?.lastScrollBufferDirection || '');
  const pending = !!v?.pendingScrollTarget;
  const userScrollSource = isUserScrollSource(v?.lastUserScrollSource);
  const activeUntil = Number(v?.userScrollActiveUntil) || 0;
  const active = now < activeUntil;
  const appendAt = Number(append?.gate?.at) || 0;
  const settleUntil = activeUntil > 0 ? activeUntil + VIRTUAL_NATIVE_FORWARD_SEAM_TRANSIT_SETTLE_MS : 0;
  const appendUntil = appendAt > 0 ? appendAt + VIRTUAL_NATIVE_FORWARD_SEAM_TRANSIT_GRACE_MS : 0;
  const lockUntil = Math.max(settleUntil, appendUntil);
  const forward = direction !== 'backward' && append.direction !== 'backward';
  const sourceMatchesForwardBuffer = isForwardScrollBufferAppendSource(source) || append.sourceMatchesForwardBuffer;
  const activeOrSettling = active || (activeUntil > 0 && now <= settleUntil);
  const appendWindow = appendAt > 0 && now <= appendUntil;
  const locked = !pending && userScrollSource && forward && sourceMatchesForwardBuffer && append.recent && (activeOrSettling || appendWindow) && now <= lockUntil;
  return recordNativeForwardSeamTransitLock(v, {
    locked,
    reason: locked
      ? 'native forward seam transit owns scrollTop until inertia settles'
      : pending
        ? 'pending target allows seam correction'
        : !userScrollSource
          ? 'last input is not native scroll'
          : !forward
            ? 'backward scroll leaves seam transit lock'
            : !sourceMatchesForwardBuffer
              ? 'source is not forward scroll-buffer append'
              : !append.recent
                ? 'no recent forward seam append'
                : !(activeOrSettling || appendWindow)
                  ? 'native seam transit window expired'
                  : 'native seam transit lock unavailable',
    phase: String(context?.phase || ''),
    anchorType: String(context?.anchorType || ''),
    source,
    appendSource: append.source,
    direction,
    lastUserScrollSource: String(v?.lastUserScrollSource || ''),
    active,
    activeUntil,
    settleUntil,
    appendAt,
    appendUntil,
    lockUntil,
    remainingMs: locked ? Math.max(0, Math.round(lockUntil - now)) : 0,
    appendRecent: !!append.recent,
    sourceMatchesForwardBuffer: !!sourceMatchesForwardBuffer
  });
}



function resolveUnifiedAppendRestorePolicy(app, v, reader, anchor = null, context = {}, now = Date.now()) {
  const phase = String(context?.phase || 'append-anchor');
  const explicit = context?.explicit === true || String(anchor?.appendAnchorGateReason || '') === 'explicit preserveAnchor';
  const multiFile = isMultiFileReader(app);
  const pending = !!v?.pendingScrollTarget;
  const source = String(context?.source || anchor?.sourceAtCapture || v?.lastAppendAnchorGate?.source || v?.lastScrollBufferAppendInertiaExtend?.source || '');
  const direction = String(context?.direction || anchor?.directionAtCapture || v?.lastAppendAnchorGate?.direction || v?.lastScrollBufferAppendInertiaExtend?.direction || v?.lastScrollBufferDirection || '');
  const lastUserScrollSource = String(context?.lastUserScrollSource || anchor?.lastUserScrollSourceAtCapture || v?.lastScrollBufferAppendInertiaExtend?.lastUserScrollSource || v?.lastUserScrollSource || '');
  const userScrollSource = isUserScrollSource(lastUserScrollSource);
  const active = isVirtualScrollActive(v, now);
  const append = resolveRecentForwardScrollBufferAppend(v, now);
  const appendWindow = isAppendCorrectionGuardWindowActive(v, now);
  const nativeForwardRetain = resolveNativeForwardScrollRetain(v, { source, direction, phase, anchorType: context?.anchorType || 'append' }, now);
  const seamTransitLock = resolveNativeForwardSeamTransitLock(v, { source, direction, phase, anchorType: context?.anchorType || 'append' }, now);
  const rowSnapshot = resolveAnchorRowSnapshot(v, anchor);
  const suppress = !!(reader && multiFile && !explicit && !pending && userScrollSource && direction !== 'backward' && (nativeForwardRetain.retain || seamTransitLock.locked || (append.recent && active)));
  const result = {
    pass: READER_UNIFIED_APPEND_RESTORE_POLICY_PASS,
    suppress,
    reason: suppress
      ? 'multi-file native forward append keeps scrollTop until active chunk attach settles'
      : explicit
        ? 'explicit append anchor restore may adjust scrollTop'
        : pending
          ? 'pending target owns append restore'
          : !multiFile
            ? 'single-file append keeps legacy restore policy'
            : !userScrollSource
              ? 'last input is not native scroll'
              : direction === 'backward'
                ? 'backward scroll uses prepend policy'
                : 'append restore policy allows anchor correction',
    phase,
    source,
    direction,
    lastUserScrollSource,
    anchorType: String(context?.anchorType || 'append'),
    multiFile,
    explicit,
    pending,
    active,
    appendRecent: !!append.recent,
    appendWindow,
    nativeForwardRetain: !!nativeForwardRetain.retain,
    nativeForwardRetainPass: nativeForwardRetain.pass || '',
    seamTransitLock: !!seamTransitLock.locked,
    seamTransitLockPass: seamTransitLock.pass || '',
    rowType: rowSnapshot.rowType || '',
    capturedRowType: rowSnapshot.capturedRowType || '',
    rowId: anchor?.rowId || '',
    rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : -1
  };
  if (v) {
    v.unifiedAppendRestorePolicyPass = READER_UNIFIED_APPEND_RESTORE_POLICY_PASS;
    v.lastUnifiedAppendRestorePolicy = { ...result, at: now };
  }
  return result;
}

const recordNativeForwardSeamRenderHold = createVirtualDiagnosticRecorder({ pass:READER_NATIVE_FORWARD_SEAM_RENDER_HOLD_PASS, passField:'nativeForwardSeamRenderHoldPass', lastField:'lastNativeForwardSeamRenderHold', missing:'payload' });

function resolveNativeForwardSeamRenderHold(v, context = {}, now = Date.now()) {
  const lock = resolveNativeForwardSeamTransitLock(v, { ...(context || {}), phase: context?.phase || 'render-range-hold', anchorType: context?.anchorType || 'render-window' }, now);
  const previousStart = Number.isFinite(Number(context?.previousStart)) ? Math.round(Number(context.previousStart)) : -1;
  const requestedStart = Number.isFinite(Number(context?.requestedStart)) ? Math.round(Number(context.requestedStart)) : -1;
  const previousEnd = Number.isFinite(Number(context?.previousEnd)) ? Math.round(Number(context.previousEnd)) : -1;
  const requestedEnd = Number.isFinite(Number(context?.requestedEnd)) ? Math.round(Number(context.requestedEnd)) : -1;
  const rowCount = Math.max(0, Math.round(Number(context?.rowCount) || 0));
  const canHoldStart = lock.locked && previousStart >= 0 && previousEnd > previousStart && requestedStart > previousStart;
  let start = requestedStart;
  let end = requestedEnd;
  let retainedRows = 0;
  let truncated = false;
  if (canHoldStart) {
    start = previousStart;
    end = Math.max(requestedEnd, previousEnd);
    const maxRows = Math.max(VIRTUAL_ACTIVE_RETAIN_LEADING_MAX_ROWS, VIRTUAL_NATIVE_FORWARD_SEAM_RENDER_HOLD_MAX_ROWS);
    if (end - start > maxRows) {
      truncated = true;
      end = Math.min(rowCount, Math.max(requestedEnd, start + maxRows));
    }
    retainedRows = Math.max(0, requestedStart - start);
  }
  return recordNativeForwardSeamRenderHold(v, {
    hold: !!canHoldStart,
    locked: !!lock.locked,
    reason: canHoldStart
      ? 'native forward seam transit keeps rendered leading rows and top spacer stable'
      : lock.locked
        ? 'native forward seam transit active but render start did not advance'
        : lock.reason || 'native forward seam render hold unavailable',
    phase: String(context?.phase || ''),
    anchorType: String(context?.anchorType || ''),
    previousStart,
    previousEnd,
    requestedStart,
    requestedEnd,
    start,
    end,
    retainedRows,
    truncated,
    rowCount,
    maxRows: VIRTUAL_NATIVE_FORWARD_SEAM_RENDER_HOLD_MAX_ROWS,
    seamTransitLockPass: lock.pass || '',
    remainingMs: Math.round(Number(lock.remainingMs) || 0)
  });
}

function isAppendCorrectionGuardWindowActive(v, now = Date.now()) {
  return isAppendCorrectionGuardWindowActiveCore(v, now, {
    scrollBufferPass:READER_SCROLL_BUFFER_PASS,
    chunkWindowBufferPass:READER_CHUNK_WINDOW_BUFFER_PASS,
    correctionGraceMs:VIRTUAL_APPEND_CORRECTION_GUARD_GRACE_MS,
    correctionSettleMs:VIRTUAL_APPEND_CORRECTION_GUARD_SETTLE_MS,
    chunkWindowSourcePass:READER_APPEND_SEAM_CHUNK_WINDOW_SOURCE_PASS
  });
}

export function resolveAppendCorrectionGuard(app, anchor = null, context = {}) {
  const reader = app?.els?.reader || null;
  const v = ensureVirtualState(app);
  const now = Date.now();
  const append = resolveRecentForwardScrollBufferAppend(v, now);
  const activeWindow = isAppendCorrectionGuardWindowActive(v, now);
  const pending = !!v?.pendingScrollTarget;
  const nativeScrollSource = isUserScrollSource(v?.lastUserScrollSource);
  const delta = context?.delta || estimateVirtualAnchorDelta(reader, v?.rows || [], v?.prefix || [], anchor);
  const deltaPx = Number(delta?.deltaPx) || 0;
  const magnitude = Math.abs(deltaPx);
  const seamAnchorCorrection = resolveAppendSeamAnchorCorrectionGate(v, {
    phase: context?.phase || '',
    anchorType: context?.anchorType || '',
    appendSeamRender: context?.appendSeamRender || null
  }, now);
  const seamAllowsCorrection = seamAnchorCorrection?.allowCorrection === true;
  const suppress = !!reader
    && !pending
    && nativeScrollSource
    && append.recent
    && activeWindow
    && !seamAllowsCorrection
    && magnitude > VIRTUAL_APPEND_CORRECTION_GUARD_MIN_DELTA_PX;
  return recordAppendCorrectionGuard(v, {
    pass: READER_APPEND_CORRECTION_GUARD_PASS,
    suppress,
    reason: suppress
      ? 'recent forward scroll-buffer append keeps native scrollTop during correction grace'
      : seamAllowsCorrection
        ? 'append seam correction exception disabled during append grace'
        : pending
          ? 'pending target allows correction'
          : !nativeScrollSource
            ? 'last input is not native scroll'
            : !append.recent
              ? 'no recent forward scroll-buffer append'
            : !activeWindow
              ? 'append correction grace expired'
              : 'correction delta below threshold',
    phase: String(context?.phase || ''),
    anchorType: String(context?.anchorType || ''),
    source: append.source,
    direction: append.direction,
    explicit: append.explicit,
    nativeScrollSource,
    sourceMatchesForwardBuffer: !!append.sourceMatchesForwardBuffer,
    appendSeamChunkWindowSourcePass: append.chunkWindowSourcePass || '',
    ageMs: Number.isFinite(append.ageMs) ? Math.round(append.ageMs) : null,
    activeUntil: Number(v?.userScrollActiveUntil) || 0,
    fallbackDeltaPx: Math.round(Number(context?.fallbackDeltaPx) || 0),
    appendSeamAnchorCorrectionPass: seamAnchorCorrection?.pass || '',
    appendSeamAnchorCorrection: seamAllowsCorrection,
    appendSeamAnchorCorrectionReason: seamAnchorCorrection?.reason || '',
    ...(delta || {})
  });
}

const recordAppendCorrectionGuard = createVirtualDiagnosticRecorder({ pass:READER_APPEND_CORRECTION_GUARD_PASS, passField:'appendCorrectionGuardPass', lastField:'lastAppendCorrectionGuard', missing:'payload' });

export function resolveAppendPruneDeferral(app, options = {}) {
  const v = ensureVirtualState(app);
  const now = Date.now();
  const append = resolveRecentForwardScrollBufferAppend(v, now);
  const pending = !!v?.pendingScrollTarget;
  const activeUntil = Number(v?.userScrollActiveUntil) || 0;
  const appendAt = Number(append?.gate?.at) || 0;
  const targetAt = Math.max(activeUntil + VIRTUAL_APPEND_CORRECTION_GUARD_SETTLE_MS, appendAt + VIRTUAL_APPEND_CORRECTION_GUARD_GRACE_MS);
  const remainingMs = Math.max(0, targetAt - now);
  const defer = !options.force && !pending && append.recent && remainingMs > 0;
  const delayMs = defer ? Math.max(120, Math.min(900, Math.round(remainingMs))) : 0;
  return recordAppendCorrectionGuard(v, {
    pass: READER_APPEND_CORRECTION_GUARD_PASS,
    suppress: defer,
    defer,
    reason: defer
      ? 'recent forward scroll-buffer append defers chunk-window prune'
      : pending
        ? 'pending target allows prune'
        : !append.recent
          ? 'no recent forward scroll-buffer append'
          : 'append prune grace expired',
    phase: String(options?.phase || 'chunk-window-prune'),
    anchorType: 'prune',
    source: append.source,
    direction: append.direction,
    explicit: append.explicit,
    sourceMatchesForwardBuffer: !!append.sourceMatchesForwardBuffer,
    appendSeamChunkWindowSourcePass: append.chunkWindowSourcePass || '',
    ageMs: Number.isFinite(append.ageMs) ? Math.round(append.ageMs) : null,
    delayMs,
    activeUntil,
    loadedChunks: Math.round(Number(options?.loadedChunks) || 0),
    maxLoadedChunks: Math.round(Number(options?.maxLoadedChunks) || 0),
    removedBeforeHeight: Math.round(Number(options?.removedBeforeHeight) || 0)
  });
}

function resolveNativeScrollTransitionState(v, now = Date.now()) {
  const activeUntil = Number(v?.userScrollActiveUntil) || 0;
  const active = now < activeUntil;
  const userScrollSource = isUserScrollSource(v?.lastUserScrollSource);
  const settledForMs = activeUntil > 0 ? Math.max(0, now - activeUntil) : Infinity;
  const appendWindow = isAppendCorrectionGuardWindowActive(v, now);
  const recentUserScroll = userScrollSource && activeUntil > 0 && settledForMs <= VIRTUAL_ACTIVE_RETAIN_LEADING_GRACE_MS;
  const direction = String(v?.lastScrollBufferDirection || '');
  return {
    active,
    userScrollSource,
    activeUntil,
    settledForMs: Number.isFinite(settledForMs) ? Math.round(settledForMs) : null,
    appendWindow,
    recentUserScroll,
    direction,
    forward: direction !== 'backward'
  };
}

function resolveActiveLeadingRetain(v, range = {}) {
  const now = Date.now();
  const state = resolveNativeScrollTransitionState(v, now);
  const previousStart = Math.round(Number(range.previousStart));
  const previousEnd = Math.round(Number(range.previousEnd));
  const requestedStart = Math.round(Number(range.start));
  const requestedEnd = Math.round(Number(range.end));
  const rowCount = Math.max(0, Math.round(Number(range.rowCount) || 0));
  const canRetain = previousStart >= 0
    && previousEnd > previousStart
    && requestedStart > previousStart
    && rowCount > 0
    && !v?.pendingScrollTarget
    && state.userScrollSource
    && state.forward
    && (state.active || state.appendWindow || state.recentUserScroll);
  let start = requestedStart;
  let end = requestedEnd;
  let retainedRows = 0;
  let truncated = false;
  if (canRetain) {
    start = previousStart;
    end = Math.max(requestedEnd, previousEnd);
    const maxRows = Math.max(VIRTUAL_ACTIVE_RENDER_WINDOW_MAX_ROWS, VIRTUAL_ACTIVE_RETAIN_LEADING_MAX_ROWS);
    if (end - start > maxRows) {
      truncated = true;
      end = Math.min(rowCount, start + maxRows);
      if (end < requestedEnd) {
        end = Math.min(rowCount, requestedEnd);
        start = Math.max(0, end - maxRows);
      }
    }
    retainedRows = Math.max(0, requestedStart - start);
  }
  const result = {
    pass: READER_ACTIVE_LEADING_RETAIN_PASS,
    retain: !!canRetain && start < requestedStart,
    reason: canRetain ? 'native forward scroll retains leading rows until settle' : 'no leading retain needed',
    previousStart,
    previousEnd,
    requestedStart,
    requestedEnd,
    start,
    end,
    retainedRows,
    truncated,
    active: state.active,
    appendWindow: state.appendWindow,
    recentUserScroll: state.recentUserScroll,
    direction: state.direction,
    settledForMs: state.settledForMs
  };
  recordActiveLeadingRetain(v, result);
  return result;
}

const recordActiveLeadingRetain = createVirtualDiagnosticRecorder({ pass:READER_ACTIVE_LEADING_RETAIN_PASS, passField:'activeLeadingRetainPass', lastField:'lastActiveLeadingRetain', missing:'payload' });

function resolveAppendUpwardCorrectionGuard(app, v, reader, anchor, context = {}) {
  const gate = v?.lastAppendAnchorGate || null;
  const source = String(gate?.source || '');
  const direction = String(gate?.direction || '');
  const explicit = String(gate?.reason || '') === 'explicit preserveAnchor';
  const ageMs = gate?.at ? Math.max(0, Date.now() - Number(gate.at)) : Infinity;
  const recentForwardBufferAppend = isForwardScrollBufferAppendSource(source)
    && direction !== 'backward'
    && !explicit
    && ageMs <= VIRTUAL_APPEND_MEASURE_ANCHOR_GRACE_MS;
  const delta = estimateVirtualAnchorDelta(reader, v?.rows || [], v?.prefix || [], anchor);
  const upward = !!delta && Number(delta.deltaPx) < -1;
  const active = isVirtualScrollActive(v);
  const activeWindow = isAppendCorrectionGuardWindowActive(v);
  const activeUntil = Number(v?.userScrollActiveUntil) || 0;
  const settledForMs = activeUntil > 0 ? Math.max(0, Date.now() - activeUntil) : Infinity;
  const recentNativeSettle = activeUntil > 0 && settledForMs <= VIRTUAL_ACTIVE_RETAIN_LEADING_GRACE_MS;
  const nativeScrollSource = isUserScrollSource(v?.lastUserScrollSource);
  const nativeForwardRetain = !!(nativeScrollSource && (active || activeWindow || recentNativeSettle));
  const seamAnchorCorrection = resolveAppendSeamAnchorCorrectionGate(v, {
    phase: context?.phase || '',
    anchorType: context?.anchorType || ''
  });
  const seamAllowsCorrection = seamAnchorCorrection?.allowCorrection === true;
  const suppress = !!reader && !v?.pendingScrollTarget && recentForwardBufferAppend && upward && nativeForwardRetain;
  const result = recordAppendUpwardCorrectionGuard(v, {
    pass: READER_APPEND_UPWARD_CORRECTION_GUARD_PASS,
    suppress,
    reason: suppress
      ? 'recent forward scroll-buffer append suppresses upward anchor correction after chunk attach'
      : seamAllowsCorrection
        ? 'append seam correction exception disabled for upward correction'
        : !recentForwardBufferAppend
          ? 'no recent forward scroll-buffer append'
          : !upward
            ? 'anchor correction is not upward'
            : !nativeForwardRetain
              ? 'no native forward scroll retain window for upward correction'
              : 'reader unavailable or pending target',
    phase: String(context?.phase || ''),
    anchorType: String(context?.anchorType || ''),
    source,
    direction,
    explicit,
    ageMs: Number.isFinite(ageMs) ? Math.round(ageMs) : null,
    active,
    activeWindow,
    nativeScrollSource,
    recentNativeSettle,
    nativeForwardRetain,
    appendNativeUpwardRetainPass: READER_APPEND_NATIVE_UPWARD_RETAIN_PASS,
    appendSeamAnchorCorrectionPass: seamAnchorCorrection?.pass || '',
    appendSeamAnchorCorrection: seamAllowsCorrection,
    appendSeamAnchorCorrectionReason: seamAnchorCorrection?.reason || '',
    ...(delta || {})
  });
  if (v) {
    v.appendNativeUpwardRetainPass = READER_APPEND_NATIVE_UPWARD_RETAIN_PASS;
    v.lastAppendNativeUpwardRetain = {
      pass: READER_APPEND_NATIVE_UPWARD_RETAIN_PASS,
      suppress: !!result.suppress,
      reason: result.reason,
      phase: result.phase,
      anchorType: result.anchorType,
      deltaPx: Math.round(Number(result.deltaPx) || 0),
      source,
      direction,
      nativeForwardRetain,
      appendSeamAnchorCorrection: seamAllowsCorrection,
      at: Date.now()
    };
  }
  return result;
}

const recordAppendUpwardCorrectionGuard = createVirtualDiagnosticRecorder({ pass:READER_APPEND_UPWARD_CORRECTION_GUARD_PASS, passField:'appendUpwardCorrectionGuardPass', lastField:'lastAppendUpwardCorrectionGuard', missing:'payload' });

function resolveAppendRenderDeferral(v, options = {}) {
  const source = String(options?.source || '');
  const active = isVirtualScrollActive(v);
  const pending = !!v?.pendingScrollTarget;
  const userScrollSource = isUserScrollSource(v?.lastUserScrollSource);
  const scrollBufferAppend = isForwardScrollBufferAppendSource(source);
  const deferred = scrollBufferAppend && active && userScrollSource && !pending;
  const reason = deferred
    ? (source === READER_CHUNK_WINDOW_BUFFER_PASS ? 'active chunk-window scroll buffer append render scheduled' : 'active scroll buffer append render scheduled')
    : pending
      ? 'pending scroll target renders immediately'
      : active && userScrollSource
        ? 'non-buffer active append renders immediately'
        : 'idle append renders immediately';
  const result = {
    pass: READER_SCROLL_APPEND_RENDER_DEFER_PASS,
    deferred,
    reason,
    source,
    scrollBufferAppend,
    chunkWindowDeferPass: source === READER_CHUNK_WINDOW_BUFFER_PASS ? READER_SCROLL_APPEND_CHUNK_WINDOW_DEFER_PASS : '',
    active,
    userScrollSource,
    pending,
    activeUntil: Number(v?.userScrollActiveUntil) || 0
  };
  recordAppendRenderDeferral(v, result);
  return result;
}

function recordAppendRenderDeferral(v, payload = {}) {
  if (!v) return;
  v.scrollAppendRenderDeferPass = READER_SCROLL_APPEND_RENDER_DEFER_PASS;
  v.scrollAppendChunkWindowDeferPass = READER_SCROLL_APPEND_CHUNK_WINDOW_DEFER_PASS;
  v.lastScrollAppendRenderDefer = {
    pass: READER_SCROLL_APPEND_RENDER_DEFER_PASS,
    ...payload,
    at: Date.now()
  };
}

function syncDeferredAppendSpacers(app, v, payload = {}) {
  return syncDeferredAppendSpacersCore({
    app,
    v,
    payload,
    resolveNativeForwardSeamTransitLock,
    syncRenderedVirtualSpacers,
    deferredSpacerSyncPass:READER_APPEND_DEFERRED_SPACER_SYNC_PASS
  });
}

function recordAppendIncrementalLayout(v, payload = {}) {
  if (!v) return;
  v.appendIncrementalLayoutPass = READER_APPEND_INCREMENTAL_LAYOUT_PASS;
  v.lastAppendIncrementalLayout = {
    pass: READER_APPEND_INCREMENTAL_LAYOUT_PASS,
    ...payload,
    at: Date.now()
  };
}

function appendVirtualRowsDelta(app, rowsToAppend = [], context = {}) {
  const v = ensureVirtualState(app);
  return appendVirtualRowsDeltaCore({
    app,
    v,
    rowsToAppend,
    context,
    getRowHeight,
    markVirtualLayoutSynchronized,
    incrementalIndexDeltaPass:READER_APPEND_INCREMENTAL_INDEX_DELTA_PASS,
    incrementalIndexDeltaVersionPass:READER_APPEND_INCREMENTAL_INDEX_DELTA_V466_PASS
  });
}

function tryPruneVirtualRowsIncrementally(app, mode, focusedChunk, context = {}) {
  const v = ensureVirtualState(app);
  const startedAt = nowForDiagnostics();
  const prunedChunks = Array.isArray(context?.options?.prunedChunks)
    ? context.options.prunedChunks.map(Number).filter(Number.isFinite)
    : [];
  const removedSet = new Set(prunedChunks);
  if (mode !== 'prune' || !removedSet.size || context?.options?.incrementalPrune === false) {
    recordPrunePrefixDeltaGuard(v, { applied: false, reason: mode !== 'prune' ? 'not prune mode' : !removedSet.size ? 'no pruned chunks supplied' : 'incremental prune disabled', mode, focusedChunk, startedAt });
    return false;
  }
  if (!Array.isArray(v.rows) || !v.rows.length || !Array.isArray(v.prefix) || v.prefix.length !== v.rows.length + 1) {
    recordPrunePrefixDeltaGuard(v, { applied: false, reason: 'virtual rows or prefix unavailable', mode, focusedChunk, prunedChunks, startedAt });
    return false;
  }
  const firstKeptIndex = v.rows.findIndex(row => !removedSet.has(Number(row?.chunk)));
  if (firstKeptIndex < 0) {
    recordPrunePrefixDeltaGuard(v, { applied: false, reason: 'prune would remove every row', mode, focusedChunk, prunedChunks, startedAt });
    return false;
  }
  let lastKeptIndex = -1;
  for (let i = v.rows.length - 1; i >= 0; i -= 1) {
    if (!removedSet.has(Number(v.rows[i]?.chunk))) { lastKeptIndex = i; break; }
  }
  if (lastKeptIndex < firstKeptIndex) {
    recordPrunePrefixDeltaGuard(v, { applied: false, reason: 'kept row range invalid', mode, focusedChunk, prunedChunks, startedAt });
    return false;
  }
  for (let i = firstKeptIndex; i <= lastKeptIndex; i += 1) {
    if (removedSet.has(Number(v.rows[i]?.chunk))) {
      recordPrunePrefixDeltaGuard(v, { applied: false, reason: 'removed chunk is inside kept range', mode, focusedChunk, prunedChunks, firstKeptIndex, lastKeptIndex, startedAt });
      return false;
    }
  }
  const loadedChunks = new Set(Array.from(app.state.loadedChunks?.keys?.() || []).map(Number).filter(Number.isFinite));
  for (const row of v.rows.slice(firstKeptIndex, lastKeptIndex + 1)) {
    const chunk = Number(row?.chunk);
    if (Number.isFinite(chunk) && !loadedChunks.has(chunk)) {
      recordPrunePrefixDeltaGuard(v, { applied: false, reason: 'kept row chunk is no longer loaded', mode, focusedChunk, prunedChunks, missingChunk: chunk, startedAt });
      return false;
    }
  }
  const beforeRows = v.rows.length;
  const beforeHeight = Math.round(Number(v.totalHeight) || Number(v.prefix[v.prefix.length - 1]) || 0);
  const topDelta = Math.max(0, Number(v.prefix[firstKeptIndex]) || 0);
  const nextRows = v.rows.slice(firstKeptIndex, lastKeptIndex + 1);
  const nextHeights = Array.isArray(v.heights) && v.heights.length === beforeRows
    ? v.heights.slice(firstKeptIndex, lastKeptIndex + 1)
    : nextRows.map(row => getRowHeight(app, row));
  const nextPrefix = [];
  for (let i = firstKeptIndex; i <= lastKeptIndex + 1; i += 1) {
    nextPrefix.push(Math.max(0, (Number(v.prefix[i]) || 0) - topDelta));
  }
  const removedRows = v.rows.filter(row => removedSet.has(Number(row?.chunk)));
  const removedIds = new Set(removedRows.map(row => row?.id).filter(Boolean));
  pruneVirtualMeasureCacheByIds(v, removedIds);
  pruneVirtualRowElementPoolByIds(v, removedIds);
  v.rows = nextRows;
  v.heights = nextHeights;
  v.prefix = nextPrefix;
  v.totalHeight = Math.max(0, Number(nextPrefix[nextPrefix.length - 1]) || 0);
  v.renderedStart = shiftRenderedIndex(v.renderedStart, firstKeptIndex, nextRows.length);
  v.renderedEnd = shiftRenderedIndex(v.renderedEnd, firstKeptIndex, nextRows.length);
  if (v.renderedStart >= v.renderedEnd) { v.renderedStart = -1; v.renderedEnd = -1; }
  rebuildVirtualRowIndexes(v);
  markVirtualLayoutSynchronized(v, 'prune-prefix-delta');
  renderVirtual(app, { force: true });
  recordPrunePrefixDeltaGuard(v, { applied: true, reason: 'edge prune kept prefix delta without rebuilding rows from loaded chunks', mode, focusedChunk, prunedChunks, beforeRows, afterRows: nextRows.length, removedRows: removedRows.length, beforeHeight, afterHeight: Math.round(Number(v.totalHeight) || 0), topDelta: Math.round(topDelta), firstKeptIndex, lastKeptIndex, source: String(context?.options?.source || ''), durationMs: Math.round((nowForDiagnostics() - startedAt) * 10) / 10, startedAt });
  return true;
}


function recordPrunePrefixDeltaGuard(v, payload = {}) {
  if (!v) return null;
  v.prunePrefixDeltaGuardPass = READER_PRUNE_PREFIX_DELTA_GUARD_PASS;
  v.lastPrunePrefixDeltaGuard = { pass: READER_PRUNE_PREFIX_DELTA_GUARD_PASS, ...(payload || {}), at: Date.now() };
  return v.lastPrunePrefixDeltaGuard;
}

function captureAppendRebuildAnchor(app, mode, options = {}) {
  if (mode !== 'append' || options.preserveAnchor === false || deferPassiveSpreadAnchor(app,null,{notify:false})) return null;
  const reader = app?.els?.reader || null;
  if (!reader) return null;
  const v = recalcVirtualLayout(app);
  if (v.pendingScrollTarget) return null;
  const gate = resolveAppendAnchorGate(reader, v, options);
  recordAppendAnchorGate(v, gate);
  if (!gate.allowed) return null;
  const exactNativeAnchor = shouldCaptureExactNativeAnchor(app, v);
  recordMultiFileNativeExactAnchor(v, {
    ...resolveMultiFileNativeExactAnchorState(app, v),
    phase: 'append-capture',
    anchorType: 'append',
    preferBodyRows: !exactNativeAnchor,
    source: String(v.lastUserScrollSource || '')
  });
  const anchor = enrichAppendAnchorWithFileChar(app, v, traceCapturedAnchor(app, v, reader, 'append-capture', captureVirtualScrollAnchor({
    reader,
    rows: v.rows,
    prefix: v.prefix,
    anchorOffsetPx: VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX,
    preferBodyRows: !exactNativeAnchor
  }), { anchorType: 'append', source: options?.source || '', direction: v?.lastScrollBufferDirection || '' }));
  if (!anchor) return null;
  return {
    ...anchor,
    appendPreservePass: 'v277-reader-append-anchor-preserve-pass',
    appendAnchorGatedPass: READER_APPEND_ANCHOR_GATED_PASS,
    appendAnchorGateReason: gate.reason,
    capturedScrollHeight: Number(reader.scrollHeight) || 0,
    capturedClientHeight: Number(reader.clientHeight) || 0,
    activeAtCapture: !!gate.activeUserScroll,
    nearBottomAtCapture: !!gate.nearBottom,
    sourceAtCapture: gate.source,
    directionAtCapture: gate.direction,
    lastUserScrollSourceAtCapture: gate.lastUserScrollSource
  };
}


function enrichAppendAnchorWithFileChar(app, v, anchor = null) {
  if (!anchor || !v?.rows?.length) return anchor;
  const rowIndex = Number.isFinite(Number(anchor.rowIndex)) ? Math.round(Number(anchor.rowIndex)) : -1;
  const row = rowIndex >= 0 ? v.rows[rowIndex] : null;
  if (!row || row.type !== 'body') return anchor;
  const rowTop = Number(v.prefix?.[rowIndex]) || 0;
  const rowBottom = Number(v.prefix?.[rowIndex + 1]) || rowTop;
  const rowHeight = Math.max(1, rowBottom - rowTop);
  const rowRatio = clamp((Number(anchor.offsetPx) || 0) / rowHeight, 0, 1);
  const localStart = Math.max(0, Number(row.start) || 0);
  const localEnd = Math.max(localStart, Number(row.end) || localStart);
  const localCharIndex = Math.round(localStart + (localEnd - localStart) * rowRatio);
  const fileCharIndex = Number.isFinite(Number(row.fileCharStart)) && Number.isFinite(Number(row.fileCharEnd))
    ? Math.round(Number(row.fileCharStart) + (Math.max(Number(row.fileCharStart), Number(row.fileCharEnd)) - Number(row.fileCharStart)) * rowRatio)
    : chunkCharToFileChar(app, row.chunk, localCharIndex);
  if (!Number.isFinite(Number(fileCharIndex))) return anchor;
  v.appendFileCharAnchorPass = READER_APPEND_FILE_CHAR_ANCHOR_PASS;
  v.lastAppendFileCharAnchorCapture = {
    pass: READER_APPEND_FILE_CHAR_ANCHOR_PASS,
    blockCharRangesPass: row.manifestBlockCharRangesPass || '',
    rowId: row.id || '',
    rowIndex,
    chunk: Number(row.chunk) || 0,
    blockIndex: Number(row.blockIndex) || 0,
    localCharIndex,
    fileCharIndex: Math.max(0, Math.round(Number(fileCharIndex))),
    rowRatio,
    reason: 'append anchor captured stable file char coordinate before chunk attach',
    at: Date.now()
  };
  return {
    ...anchor,
    fileCharAnchorPass: READER_APPEND_FILE_CHAR_ANCHOR_PASS,
    blockCharRangesPass: row.manifestBlockCharRangesPass || '',
    fileCharIndex: Math.max(0, Math.round(Number(fileCharIndex))),
    charIndex: localCharIndex,
    charAnchorRatio: rowRatio,
    anchorRowChunk: Number(row.chunk) || 0,
    anchorBlockIndex: Number(row.blockIndex) || 0
  };
}


function enrichPrependAnchorWithFileChar(app, v, anchor = null) {
  if (!anchor || !v?.rows?.length) return anchor;
  const rowIndex = Number.isFinite(Number(anchor.rowIndex)) ? Math.round(Number(anchor.rowIndex)) : -1;
  const row = rowIndex >= 0 ? v.rows[rowIndex] : null;
  if (!row || row.type !== 'body') return anchor;
  const rowTop = Number(v.prefix?.[rowIndex]) || 0;
  const rowBottom = Number(v.prefix?.[rowIndex + 1]) || rowTop;
  const rowHeight = Math.max(1, rowBottom - rowTop);
  const rowRatio = clamp((Number(anchor.offsetPx) || 0) / rowHeight, 0, 1);
  const localStart = Math.max(0, Number(row.start) || 0);
  const localEnd = Math.max(localStart, Number(row.end) || localStart);
  const localCharIndex = Math.round(localStart + (localEnd - localStart) * rowRatio);
  const fileCharIndex = Number.isFinite(Number(row.fileCharStart)) && Number.isFinite(Number(row.fileCharEnd))
    ? Math.round(Number(row.fileCharStart) + (Math.max(Number(row.fileCharStart), Number(row.fileCharEnd)) - Number(row.fileCharStart)) * rowRatio)
    : chunkCharToFileChar(app, row.chunk, localCharIndex);
  if (!Number.isFinite(Number(fileCharIndex))) return anchor;
  v.prependFileCharAnchorPass = READER_PREPEND_FILE_CHAR_ANCHOR_PASS;
  v.lastPrependFileCharAnchorCapture = {
    pass: READER_PREPEND_FILE_CHAR_ANCHOR_PASS,
    blockCharRangesPass: row.manifestBlockCharRangesPass || '',
    rowId: row.id || '',
    rowIndex,
    chunk: Number(row.chunk) || 0,
    blockIndex: Number(row.blockIndex) || 0,
    localCharIndex,
    fileCharIndex: Math.max(0, Math.round(Number(fileCharIndex))),
    rowRatio,
    reason: 'prepend anchor captured stable file char coordinate before chunk attach',
    at: Date.now()
  };
  return {
    ...anchor,
    fileCharAnchorPass: READER_PREPEND_FILE_CHAR_ANCHOR_PASS,
    blockCharRangesPass: row.manifestBlockCharRangesPass || '',
    fileCharIndex: Math.max(0, Math.round(Number(fileCharIndex))),
    charIndex: localCharIndex,
    charAnchorRatio: rowRatio,
    anchorRowChunk: Number(row.chunk) || 0,
    anchorBlockIndex: Number(row.blockIndex) || 0
  };
}

function resolveAppendAnchorGate(reader, v, options = {}) {
  const source = String(options?.source || '');
  const direction = String(v?.lastScrollBufferDirection || '');
  const lastUserScrollSource = String(v?.lastUserScrollSource || '');
  const explicit = options?.preserveAnchor === true;
  const active = isVirtualScrollActive(v);
  const activeUserScroll = active && isUserScrollSource(lastUserScrollSource);
  const bufferAppend = isForwardScrollBufferAppendSource(source);
  const forwardIntent = direction !== 'backward';
  const nearBottom = isReaderNearVirtualBottom(reader);
  const shouldPreserve = explicit || active || nearBottom;
  const nativeBottomGrowth = activeUserScroll && bufferAppend && forwardIntent && !explicit;
  const allowed = nativeBottomGrowth ? false : shouldPreserve;
  let reason = 'append anchor not needed';
  if (explicit) reason = 'explicit preserveAnchor';
  else if (nativeBottomGrowth) reason = 'active forward buffer append keeps native scrollTop without append anchor';
  else if (allowed && activeUserScroll) reason = 'active non-buffer append anchor preserve';
  else if (allowed && nearBottom) reason = 'near-bottom append anchor preserve';
  else if (allowed) reason = 'append anchor preserve';
  return {
    pass: READER_APPEND_ANCHOR_GATED_PASS,
    allowed,
    reason,
    active,
    activeUserScroll,
    nearBottom,
    source,
    direction,
    lastUserScrollSource,
    nativeBottomGrowth,
    multiEpisodeAppendAnchorPass: READER_MULTI_EPISODE_APPEND_ANCHOR_PASS,
    scrollTop: Math.round(Number(reader?.scrollTop) || 0),
    remainingBottom: Math.round(Math.max(0, (Number(reader?.scrollHeight) || 0) - (Number(reader?.scrollTop) || 0) - (Number(reader?.clientHeight) || 0)))
  };
}

function recordAppendAnchorGate(v, gate) {
  if (!v || !gate) return;
  v.appendAnchorGatedPass = READER_APPEND_ANCHOR_GATED_PASS;
  v.lastAppendAnchorGate = { ...gate, at: Date.now() };
}


const recordAppendMicroCorrectionDamp = createVirtualDiagnosticRecorder({ pass:READER_APPEND_MICRO_CORRECTION_DAMP_PASS, passField:'appendMicroCorrectionDampPass', lastField:'lastAppendMicroCorrectionDamp', missing:'payload' });

function resolveAppendMicroCorrectionDamp(app, v, reader, anchor, context = {}) {
  const now = Date.now();
  const gate = v?.lastAppendAnchorGate || null;
  const inertia = v?.lastScrollBufferAppendInertiaExtend || null;
  const gateAgeMs = gate?.at ? Math.max(0, now - Number(gate.at)) : Infinity;
  const inertiaAgeMs = inertia?.at ? Math.max(0, now - Number(inertia.at)) : Infinity;
  const source = String(gate?.source || inertia?.source || '');
  const direction = String(gate?.direction || inertia?.direction || '');
  const explicit = context?.explicit === true || String(gate?.reason || '') === 'explicit preserveAnchor';
  const pending = !!v?.pendingScrollTarget;
  const recentForwardBufferAppend = isForwardScrollBufferAppendSource(source)
    && direction !== 'backward'
    && !explicit
    && Math.min(gateAgeMs, inertiaAgeMs) <= VIRTUAL_APPEND_MICRO_CORRECTION_DAMP_MS;
  const delta = estimateVirtualAnchorDelta(reader, v?.rows || [], v?.prefix || [], anchor);
  const deltaPx = Number(delta?.deltaPx) || 0;
  const magnitude = Math.abs(deltaPx);
  const viewportLimit = Math.max(96, Math.min(VIRTUAL_APPEND_MICRO_CORRECTION_DAMP_MAX_PX, Math.round((Number(reader?.clientHeight) || 0) * VIRTUAL_APPEND_MICRO_CORRECTION_DAMP_MAX_VIEWPORT_RATIO)));
  const smallCorrection = magnitude >= VIRTUAL_APPEND_MICRO_CORRECTION_DAMP_MIN_PX && magnitude <= viewportLimit;
  const nativeScrollSource = isUserScrollSource(v?.lastUserScrollSource);
  const suppress = !!reader && !pending && recentForwardBufferAppend && nativeScrollSource && smallCorrection;
  return recordAppendMicroCorrectionDamp(v, {
    suppress,
    reason: suppress
      ? 'recent forward buffer append dampens sub-block anchor correction'
      : pending
        ? 'pending target allows micro correction'
        : !recentForwardBufferAppend
          ? 'no recent forward buffer append for micro correction damp'
          : !nativeScrollSource
            ? 'no native scroll source for micro correction damp'
            : !smallCorrection
              ? 'correction outside micro damp window'
              : 'micro correction damp unavailable',
    phase: String(context?.phase || ''),
    anchorType: String(context?.anchorType || ''),
    source,
    direction,
    explicit,
    gateAgeMs: Number.isFinite(gateAgeMs) ? Math.round(gateAgeMs) : null,
    inertiaAgeMs: Number.isFinite(inertiaAgeMs) ? Math.round(inertiaAgeMs) : null,
    viewportLimit: Math.round(viewportLimit),
    deltaPx: Math.round(deltaPx),
    magnitude: Math.round(magnitude),
    rowId: anchor?.rowId || '',
    rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : -1,
    ...(delta || {})
  });
}


function resolveFileCharAnchorBodyRow(v, address = null) {
  if (!v || !address) return null;
  const chunk = Math.max(1, Number(address.chunk) || 1);
  const charIndex = Number(address.charIndex);
  if (!Number.isFinite(charIndex)) return null;
  const exact = resolveNearestBodyRowByChar(v, chunk, charIndex);
  if (!exact || !Number.isFinite(Number(exact.rowIndex)) || Number(exact.rowIndex) < 0) return null;
  const row = v.rows[Number(exact.rowIndex)] || null;
  if (!row || row.type !== 'body') return null;
  return { row, rowIndex: Number(exact.rowIndex), charIndex: Number(exact.charIndex), nearest: exact.nearest === true, reason: exact.reason || '' };
}

function applyAppendFileCharAnchor(app, v, reader, anchor, context = {}) {
  if (!reader || !v || !anchor || !Number.isFinite(Number(anchor.fileCharIndex))) return null;
  const address = fileCharToChunkAddress(app, anchor.fileCharIndex);
  const target = resolveFileCharAnchorBodyRow(v, address);
  if (!target) return null;
  const rowTop = Number(v.prefix?.[target.rowIndex]) || 0;
  const rowBottom = Number(v.prefix?.[target.rowIndex + 1]) || rowTop;
  const rowHeight = Math.max(1, rowBottom - rowTop);
  const blockOffset = estimateInRowOffset(target.row, target.charIndex, rowHeight);
  const anchorOffsetPx = Math.max(0, Number(anchor.anchorOffsetPx) || VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX);
  const targetScrollTop = Math.max(0, Math.round(rowTop + blockOffset - anchorOffsetPx));
  const currentScrollTop = Math.max(0, Number(reader.scrollTop) || 0);
  const deltaPx = targetScrollTop - currentScrollTop;
  const result = {
    pass: READER_APPEND_FILE_CHAR_ANCHOR_PASS,
    bodyAnchorPass: anchor?.bodyAnchorPass || READER_MULTI_FILE_BODY_ANCHOR_PASS,
    blockCharRangesPass: address.blockCharRangesPass || anchor.blockCharRangesPass || '',
    applied: false,
    reason: '',
    rowId: target.row?.id || '',
    rowIndex: target.rowIndex,
    deltaPx: Math.round(deltaPx),
    fileCharIndex: Math.max(0, Math.round(Number(anchor.fileCharIndex))),
    charIndex: Math.max(0, Math.round(Number(target.charIndex))),
    chunk: Number(target.row?.chunk) || Number(address.chunk) || 0,
    blockIndex: Number(target.row?.blockIndex) || Number(address.blockIndex) || 0,
    globalBlockIndex: Number(target.row?.globalBlockIndex) || Number(address.globalBlockIndex) || 0,
    nearest: target.nearest === true,
    phase: String(context?.phase || '')
  };
  if (!Number.isFinite(deltaPx) || Math.abs(deltaPx) < 1) {
    result.reason = 'file char anchor already within threshold';
  } else {
    reader.scrollTop = targetScrollTop;
    result.applied = true;
    result.reason = target.nearest
      ? 'append restore used nearest body row from stable file char coordinate'
      : 'append restore used stable file char coordinate';
  }
  v.appendFileCharAnchorPass = READER_APPEND_FILE_CHAR_ANCHOR_PASS;
  v.lastAppendFileCharAnchorRestore = {
    ...result,
    reason: result.reason,
    at: Date.now()
  };
  return result;
}


function applyPrependFileCharAnchor(app, v, reader, anchor, context = {}) {
  if (!reader || !v || !anchor || !Number.isFinite(Number(anchor.fileCharIndex))) return null;
  const address = fileCharToChunkAddress(app, anchor.fileCharIndex);
  const target = resolveFileCharAnchorBodyRow(v, address);
  if (!target) return null;
  const rowTop = Number(v.prefix?.[target.rowIndex]) || 0;
  const rowBottom = Number(v.prefix?.[target.rowIndex + 1]) || rowTop;
  const rowHeight = Math.max(1, rowBottom - rowTop);
  const blockOffset = estimateInRowOffset(target.row, target.charIndex, rowHeight);
  const anchorOffsetPx = Math.max(0, Number(anchor.anchorOffsetPx) || VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX);
  const targetScrollTop = Math.max(0, Math.round(rowTop + blockOffset - anchorOffsetPx));
  const currentScrollTop = Math.max(0, Number(reader.scrollTop) || 0);
  const deltaPx = targetScrollTop - currentScrollTop;
  const result = {
    pass: READER_PREPEND_FILE_CHAR_ANCHOR_PASS,
    bodyAnchorPass: anchor?.bodyAnchorPass || READER_MULTI_FILE_BODY_ANCHOR_PASS,
    blockCharRangesPass: address.blockCharRangesPass || anchor.blockCharRangesPass || '',
    applied: false,
    reason: '',
    rowId: target.row?.id || '',
    rowIndex: target.rowIndex,
    deltaPx: Math.round(deltaPx),
    fileCharIndex: Math.max(0, Math.round(Number(anchor.fileCharIndex))),
    charIndex: Math.max(0, Math.round(Number(target.charIndex))),
    chunk: Number(target.row?.chunk) || Number(address.chunk) || 0,
    blockIndex: Number(target.row?.blockIndex) || Number(address.blockIndex) || 0,
    globalBlockIndex: Number(target.row?.globalBlockIndex) || Number(address.globalBlockIndex) || 0,
    nearest: target.nearest === true,
    phase: String(context?.phase || '')
  };
  if (!Number.isFinite(deltaPx) || Math.abs(deltaPx) < 1) {
    result.reason = 'file char prepend anchor already within threshold';
  } else {
    reader.scrollTop = targetScrollTop;
    result.applied = true;
    result.reason = target.nearest
      ? 'prepend restore used nearest body row from stable file char coordinate'
      : 'prepend restore used stable file char coordinate';
  }
  v.prependFileCharAnchorPass = READER_PREPEND_FILE_CHAR_ANCHOR_PASS;
  v.lastPrependFileCharAnchorRestore = {
    ...result,
    reason: result.reason,
    at: Date.now()
  };
  return result;
}

// Report why an already captured anchor was not applied, without changing
// the correction policy or the caller's return value.
function traceDeferredSpreadRestore(app, anchor, phase, anchorType) {
  if (!anchor) return false;
  if (!deferPassiveSpreadAnchor(app)) return false;
  traceAnchorResult(app, app.state.readerVirtual, app.els?.reader, phase, anchor,
    {applied:false, reason:'committed spread owns position', suppressedBy:'spread-anchor-ownership'}, {anchorType});
  return true;
}

function restoreAppendRebuildAnchor(app, anchor, phase = 'post-layout') {
  if (!anchor || traceDeferredSpreadRestore(app, anchor, `append-${phase}`, 'append')) return null;
  const reader = app?.els?.reader || null;
  const v = recalcVirtualLayout(app);
  const scrollTopBefore = Math.round(Number(reader?.scrollTop) || 0);
  if (!reader || v.pendingScrollTarget) return null;
  const explicit = anchor?.appendAnchorGateReason === 'explicit preserveAnchor';
  if (shouldFreezeNativeSettledScroll(app, { reason: `append-anchor-${phase}`, explicit, anchorType: 'append' })) {
    return recordSuppressedScrollStability(v, { phase, anchorType: 'append', rowId: anchor?.rowId || '', rowIndex: anchor?.rowIndex });
  }
  const restorePolicy = resolveUnifiedAppendRestorePolicy(app, v, reader, anchor, { phase, anchorType: 'append', explicit });
  const correctionGuard = restorePolicy?.suppress ? null : resolveAppendCorrectionGuard(app, anchor, { phase, anchorType: 'append' });
  const microDamp = restorePolicy?.suppress || correctionGuard?.suppress ? null : resolveAppendMicroCorrectionDamp(app, v, reader, anchor, { phase, anchorType: 'append', explicit });
  const upwardGuard = restorePolicy?.suppress || correctionGuard?.suppress || microDamp?.suppress ? null : resolveAppendUpwardCorrectionGuard(app, v, reader, anchor, { phase, anchorType: 'append' });
  const result = restorePolicy?.suppress
    ? { applied: false, reason: restorePolicy.reason, pass: READER_UNIFIED_APPEND_RESTORE_POLICY_PASS, rowId: restorePolicy.rowId || '', rowIndex: Number(restorePolicy.rowIndex) || -1, deltaPx: 0, suppressedBy: READER_UNIFIED_APPEND_RESTORE_POLICY_PASS }
    : correctionGuard?.suppress
      ? { applied: false, reason: correctionGuard.reason, pass: READER_APPEND_CORRECTION_GUARD_PASS, rowId: correctionGuard.rowId || '', rowIndex: Number(correctionGuard.rowIndex) || -1, deltaPx: Number(correctionGuard.deltaPx) || 0, suppressedBy: READER_APPEND_CORRECTION_GUARD_PASS }
      : microDamp?.suppress
        ? { applied: false, reason: microDamp.reason, pass: READER_APPEND_MICRO_CORRECTION_DAMP_PASS, rowId: microDamp.rowId || '', rowIndex: Number(microDamp.rowIndex) || -1, deltaPx: Number(microDamp.deltaPx) || 0, suppressedBy: READER_APPEND_MICRO_CORRECTION_DAMP_PASS }
        : upwardGuard?.suppress
          ? { applied: false, reason: upwardGuard.reason, pass: READER_APPEND_UPWARD_CORRECTION_GUARD_PASS, rowId: upwardGuard.rowId || '', rowIndex: Number(upwardGuard.rowIndex) || -1, deltaPx: Number(upwardGuard.deltaPx) || 0, suppressedBy: READER_APPEND_UPWARD_CORRECTION_GUARD_PASS }
          : (applyAppendFileCharAnchor(app, v, reader, anchor, { phase, anchorType: 'append', explicit })
            || applyVirtualScrollAnchorWithInertiaGuard(app, v, reader, anchor, { phase, anchorType: 'append', explicit }));
  traceAnchorResult(app, v, reader, `append-${phase}`, anchor, result, { anchorType: 'append', bodyAnchorAdjusted: !!anchor?.bodyAnchorAdjusted });
  v.scrollStabilityPass = READER_VIRTUAL_SCROLL_STABILITY_PASS;
  v.lastAppendScrollStability = {
    ...(result || {}),
    phase,
    appendPreservePass: anchor.appendPreservePass || '',
    appendAnchorGatedPass: anchor.appendAnchorGatedPass || READER_APPEND_ANCHOR_GATED_PASS,
    appendAnchorGateReason: anchor.appendAnchorGateReason || '',
    activeAtCapture: !!anchor.activeAtCapture,
    nearBottomAtCapture: !!anchor.nearBottomAtCapture,
    sourceAtCapture: anchor.sourceAtCapture || '',
    directionAtCapture: anchor.directionAtCapture || '',
    lastUserScrollSourceAtCapture: anchor.lastUserScrollSourceAtCapture || ''
  };
  recordAppendSeamScrollTopDiagnostic(v, {
    phase,
    applied: result?.applied === true,
    reason: String(result?.reason || ''),
    suppressedBy: String(result?.suppressedBy || ''),
    rowId: anchor?.rowId || result?.rowId || '',
    rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : Number(result?.rowIndex) || -1,
    fileCharAnchorPass: anchor?.fileCharAnchorPass || result?.pass === READER_APPEND_FILE_CHAR_ANCHOR_PASS ? READER_APPEND_FILE_CHAR_ANCHOR_PASS : '',
    fileCharIndex: Number.isFinite(Number(anchor?.fileCharIndex)) ? Math.round(Number(anchor.fileCharIndex)) : null,
    scrollTopBefore,
    scrollTopAfter: Math.round(Number(reader.scrollTop) || 0),
    deltaPx: Math.round((Number(reader.scrollTop) || 0) - scrollTopBefore),
    sourceAtCapture: anchor.sourceAtCapture || '',
    directionAtCapture: anchor.directionAtCapture || '',
    lastUserScrollSourceAtCapture: anchor.lastUserScrollSourceAtCapture || ''
  });
  if (result?.applied) {
    v.lastScrollStability = result;
    v.lastAppendAnchorRestoredAt = Date.now();
  }
  return result;
}

const recordAppendSeamScrollTopDiagnostic = createVirtualDiagnosticRecorder({ pass:READER_APPEND_SEAM_SCROLLTOP_DIAGNOSTIC_PASS, passField:'appendSeamScrollTopDiagnosticPass', lastField:'lastAppendSeamScrollTopDiagnostic', missing:'payload' });

function hasRecentAppendAnchorRestore(v, now = Date.now()) {
  const restoredAt = Number(v?.lastAppendAnchorRestoredAt) || 0;
  return restoredAt > 0 && now - restoredAt <= VIRTUAL_APPEND_MEASURE_ANCHOR_GRACE_MS;
}

function resolveScrollBufferPatchAnchorGate(v, now = Date.now()) {
  const gate = v?.lastAppendAnchorGate || null;
  const source = String(gate?.source || '');
  const direction = String(gate?.direction || '');
  const ageMs = gate?.at ? Math.max(0, now - Number(gate.at)) : Infinity;
  const appendRestored = hasRecentAppendAnchorRestore(v, now);
  const recentScrollBufferAppend = isForwardScrollBufferAppendSource(source) && direction !== 'backward' && ageMs <= VIRTUAL_APPEND_MEASURE_ANCHOR_GRACE_MS;
  const nativeForwardRetain = resolveNativeForwardScrollRetain(v, { source, direction, phase: 'scroll-buffer-patch-anchor' }, now);
  const allowed = !v?.pendingScrollTarget && !nativeForwardRetain.retain && (appendRestored || recentScrollBufferAppend);
  return {
    pass: READER_SCROLL_BUFFER_PATCH_ANCHOR_PASS,
    allowed,
    reason: allowed
      ? 'scroll-buffer append window patch anchor restore'
      : nativeForwardRetain.retain
        ? 'native forward scroll keeps scrollTop without patch anchor restore'
        : v?.pendingScrollTarget
          ? 'pending target blocks patch anchor restore'
          : 'no recent scroll-buffer append anchor',
    source,
    direction,
    nativeForwardRetain: !!nativeForwardRetain.retain,
    nativeForwardRetainPass: nativeForwardRetain.pass || '',
    appendRestored,
    recentScrollBufferAppend,
    ageMs: Number.isFinite(ageMs) ? Math.round(ageMs) : null
  };
}

const recordScrollBufferPatchAnchor = createVirtualDiagnosticRecorder({ pass:READER_SCROLL_BUFFER_PATCH_ANCHOR_PASS, passField:'scrollBufferPatchAnchorPass', lastField:'lastScrollBufferPatchAnchor', missing:'null' });

const recordAppendMeasureAnchorBypass = createVirtualDiagnosticRecorder({ pass:READER_APPEND_MEASURE_ANCHOR_PASS, passField:'appendMeasureAnchorPass', lastField:'lastAppendMeasureAnchorBypass', missing:'null' });

function scheduleAppendRebuildAnchorRecheck(app, anchor) {
  const v = ensureVirtualState(app);
  if (!anchor || v.appendAnchorRecheckRaf) return;
  const scope = capturePositionCorrectionScope(app);
  v.appendAnchorRecheckRaf = window.requestAnimationFrame(() => {
    v.appendAnchorRecheckRaf = 0;
    if (!isPositionCorrectionScopeCurrent(app, scope)) return;
    restoreAppendRebuildAnchor(app, anchor, 'post-render');
  });
}

function capturePrependRebuildAnchor(app, mode, options = {}) {
  if (mode !== 'prepend' || options.preserveAnchor === false || deferPassiveSpreadAnchor(app,null,{notify:false})) return null;
  const reader = app?.els?.reader || null;
  if (!reader) return null;
  const v = recalcVirtualLayout(app);
  if (v.pendingScrollTarget) return null;
  const gate = resolvePrependAnchorGate(reader, v, options);
  recordPrependAnchorGate(v, gate);
  if (!gate.allowed) return null;
  const exactNativeAnchor = shouldCaptureExactNativeAnchor(app, v);
  recordMultiFileNativeExactAnchor(v, {
    ...resolveMultiFileNativeExactAnchorState(app, v),
    phase: 'prepend-capture',
    anchorType: 'prepend',
    preferBodyRows: !exactNativeAnchor,
    source: String(v.lastUserScrollSource || '')
  });
  const anchor = enrichPrependAnchorWithFileChar(app, v, traceCapturedAnchor(app, v, reader, 'prepend-capture', captureVirtualScrollAnchor({
    reader,
    rows: v.rows,
    prefix: v.prefix,
    anchorOffsetPx: VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX,
    preferBodyRows: !exactNativeAnchor
  }), { anchorType: 'prepend', source: options?.source || '', direction: v?.lastScrollBufferDirection || '' }));
  if (!anchor) return null;
  return {
    ...anchor,
    prependPreservePass: READER_PREPEND_ANCHOR_PRESERVE_PASS,
    prependAnchorGatedPass: READER_PREPEND_ANCHOR_GATED_PASS,
    prependAnchorGateReason: gate.reason,
    capturedScrollHeight: Number(reader.scrollHeight) || 0,
    capturedClientHeight: Number(reader.clientHeight) || 0,
    activeAtCapture: !!gate.activeUserScroll,
    nearTopAtCapture: !!gate.nearTop,
    sourceAtCapture: gate.source,
    directionAtCapture: gate.direction,
    lastUserScrollSourceAtCapture: gate.lastUserScrollSource
  };
}

function resolvePrependAnchorGate(reader, v, options = {}) {
  const source = String(options?.source || '');
  const direction = String(v?.lastScrollBufferDirection || '');
  const lastUserScrollSource = String(v?.lastUserScrollSource || '');
  const explicit = options?.preserveAnchor === true;
  const scrollTop = Math.max(0, Number(reader?.scrollTop) || 0);
  const clientHeight = Math.max(1, Number(reader?.clientHeight) || 1);
  const nearTopLimit = Math.max(240, clientHeight * 0.75);
  const nearTop = scrollTop <= nearTopLimit;
  const active = isVirtualScrollActive(v);
  const activeUserScroll = active && isUserScrollSource(lastUserScrollSource);
  const bufferPrepend = source === READER_SCROLL_BUFFER_PASS;
  const backwardIntent = direction === 'backward';
  const allowed = explicit || (activeUserScroll && nearTop && bufferPrepend && backwardIntent);
  let reason = 'idle prepend uses height-delta fallback';
  if (explicit) reason = 'explicit preserveAnchor';
  else if (!activeUserScroll) reason = active ? 'non-scroll prepend uses height-delta fallback' : 'idle prepend uses height-delta fallback';
  else if (!nearTop) reason = 'prepend away from top uses height-delta fallback';
  else if (!bufferPrepend) reason = 'non-buffer prepend uses height-delta fallback';
  else if (!backwardIntent) reason = 'non-backward prepend uses height-delta fallback';
  else reason = 'active upward edge prepend anchor preserve';
  return {
    pass: READER_PREPEND_ANCHOR_GATED_PASS,
    allowed,
    reason,
    active,
    activeUserScroll,
    nearTop,
    nearTopLimit: Math.round(nearTopLimit),
    scrollTop: Math.round(scrollTop),
    source,
    direction,
    lastUserScrollSource
  };
}

function recordPrependAnchorGate(v, gate) {
  if (!v || !gate) return;
  v.prependAnchorGatedPass = READER_PREPEND_ANCHOR_GATED_PASS;
  v.lastPrependAnchorGate = { ...gate, at: Date.now() };
}

function restorePrependRebuildAnchor(app, anchor, phase = 'post-layout') {
  if (!anchor || traceDeferredSpreadRestore(app, anchor, `prepend-${phase}`, 'prepend')) return null;
  const reader = app?.els?.reader || null;
  const v = recalcVirtualLayout(app);
  const scrollTopBefore = Math.round(Number(reader?.scrollTop) || 0);
  if (!reader || v.pendingScrollTarget) return null;
  const explicit = anchor?.prependAnchorGateReason === 'explicit preserveAnchor';
  if (shouldFreezeNativeSettledScroll(app, { reason: `prepend-anchor-${phase}`, explicit, anchorType: 'prepend' })) {
    const suppressed = recordSuppressedScrollStability(v, { phase, anchorType: 'prepend', rowId: anchor?.rowId || '', rowIndex: anchor?.rowIndex });
    recordPrependSeamScrollTopDiagnostic(v, {
      phase,
      applied: false,
      reason: String(suppressed?.reason || 'native settled scroll freeze suppressed prepend restore'),
      suppressedBy: String(suppressed?.suppressedBy || READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS),
      rowId: anchor?.rowId || '',
      rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : -1,
      fileCharAnchorPass: anchor?.fileCharAnchorPass || '',
      fileCharIndex: Number.isFinite(Number(anchor?.fileCharIndex)) ? Math.round(Number(anchor.fileCharIndex)) : null,
      scrollTopBefore,
      scrollTopAfter: Math.round(Number(reader.scrollTop) || 0),
      deltaPx: Math.round((Number(reader.scrollTop) || 0) - scrollTopBefore),
      sourceAtCapture: anchor.sourceAtCapture || '',
      directionAtCapture: anchor.directionAtCapture || '',
      lastUserScrollSourceAtCapture: anchor.lastUserScrollSourceAtCapture || ''
    });
    return suppressed;
  }
  const result = applyPrependFileCharAnchor(app, v, reader, anchor, { phase, anchorType: 'prepend', explicit })
    || applyVirtualScrollAnchorWithInertiaGuard(app, v, reader, anchor, { phase, anchorType: 'prepend', explicit });
  traceAnchorResult(app, v, reader, `prepend-${phase}`, anchor, result, { anchorType: 'prepend', bodyAnchorAdjusted: !!anchor?.bodyAnchorAdjusted });
  v.scrollStabilityPass = READER_VIRTUAL_SCROLL_STABILITY_PASS;
  v.prependAnchorPreservePass = READER_PREPEND_ANCHOR_PRESERVE_PASS;
  v.lastPrependScrollStability = {
    ...(result || {}),
    phase,
    prependPreservePass: anchor.prependPreservePass || READER_PREPEND_ANCHOR_PRESERVE_PASS,
    prependAnchorGatedPass: anchor.prependAnchorGatedPass || READER_PREPEND_ANCHOR_GATED_PASS,
    prependAnchorGateReason: anchor.prependAnchorGateReason || '',
    activeAtCapture: !!anchor.activeAtCapture,
    nearTopAtCapture: !!anchor.nearTopAtCapture,
    sourceAtCapture: anchor.sourceAtCapture || '',
    directionAtCapture: anchor.directionAtCapture || '',
    lastUserScrollSourceAtCapture: anchor.lastUserScrollSourceAtCapture || '',
    fileCharAnchorPass: anchor.fileCharAnchorPass || result?.pass === READER_PREPEND_FILE_CHAR_ANCHOR_PASS ? READER_PREPEND_FILE_CHAR_ANCHOR_PASS : '',
    fileCharIndex: Number.isFinite(Number(anchor?.fileCharIndex)) ? Math.round(Number(anchor.fileCharIndex)) : null,
    capturedScrollHeight: Number(anchor.capturedScrollHeight) || 0,
    currentScrollHeight: Math.round(Number(reader.scrollHeight) || 0)
  };
  recordPrependSeamScrollTopDiagnostic(v, {
    phase,
    applied: result?.applied === true,
    reason: String(result?.reason || ''),
    suppressedBy: String(result?.suppressedBy || ''),
    rowId: anchor?.rowId || result?.rowId || '',
    rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : Number(result?.rowIndex) || -1,
    fileCharAnchorPass: anchor?.fileCharAnchorPass || result?.pass === READER_PREPEND_FILE_CHAR_ANCHOR_PASS ? READER_PREPEND_FILE_CHAR_ANCHOR_PASS : '',
    fileCharIndex: Number.isFinite(Number(anchor?.fileCharIndex)) ? Math.round(Number(anchor.fileCharIndex)) : null,
    scrollTopBefore,
    scrollTopAfter: Math.round(Number(reader.scrollTop) || 0),
    deltaPx: Math.round((Number(reader.scrollTop) || 0) - scrollTopBefore),
    sourceAtCapture: anchor.sourceAtCapture || '',
    directionAtCapture: anchor.directionAtCapture || '',
    lastUserScrollSourceAtCapture: anchor.lastUserScrollSourceAtCapture || ''
  });
  if (result?.applied) {
    v.lastScrollStability = result;
    v.lastPrependAnchorRestoredAt = Date.now();
  }
  return v.lastPrependScrollStability;
}

const recordPrependSeamScrollTopDiagnostic = createVirtualDiagnosticRecorder({ pass:READER_PREPEND_SEAM_SCROLLTOP_DIAGNOSTIC_PASS, passField:'prependSeamScrollTopDiagnosticPass', lastField:'lastPrependSeamScrollTopDiagnostic', missing:'payload' });

function schedulePrependRebuildAnchorRecheck(app, anchor) {
  const v = ensureVirtualState(app);
  if (!anchor || v.prependAnchorRecheckRaf) return;
  const scope = capturePositionCorrectionScope(app);
  v.prependAnchorRecheckRaf = window.requestAnimationFrame(() => {
    v.prependAnchorRecheckRaf = 0;
    if (!isPositionCorrectionScopeCurrent(app, scope)) return;
    restorePrependRebuildAnchor(app, anchor, 'post-render');
  });
}


export function snapshotVirtualScroll(app) {
  const v = ensureVirtualState(app);
  recalcVirtualLayout(app);
  return {
    scrollTop: app.els.reader?.scrollTop || 0,
    totalHeight: v.totalHeight || 0
  };
}

export function captureVirtualViewportAnchor(app, options = {}) {
  const reader = app?.els?.reader || null;
  if (!reader) return null;
  const v = recalcVirtualLayout(app);
  const exactNativeAnchor = shouldCaptureExactNativeAnchor(app, v);
  recordMultiFileNativeExactAnchor(v, {
    ...resolveMultiFileNativeExactAnchorState(app, v),
    phase: options.reason || options.source || 'viewport-capture',
    anchorType: 'viewport',
    preferBodyRows: !exactNativeAnchor,
    source: String(v.lastUserScrollSource || '')
  });
  return traceCapturedAnchor(app, v, reader, options.reason || options.source || 'viewport-capture', captureVirtualScrollAnchor({
    reader,
    rows: v.rows,
    prefix: v.prefix,
    anchorOffsetPx: options.anchorOffsetPx || VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX,
    preferBodyRows: !exactNativeAnchor
  }), { anchorType: 'viewport', source: options.source || '' });
}

export function restoreVirtualViewportAnchor(app, anchor = null, options = {}) {
  const reader = app?.els?.reader || null;
  const v = recalcVirtualLayout(app);
  if (!reader) return null;
  if(deferPassiveSpreadAnchor(app,v)){
    const result={applied:false,reason:'committed spread owns position'};
    if(anchor)traceAnchorResult(app,v,reader,options.reason || options.source || 'viewport-anchor',anchor,
      {...result,suppressedBy:'spread-anchor-ownership'}, {anchorType:'viewport',source:options.source || ''});
    return result;
  }
  v.scrollStabilityPass = READER_VIRTUAL_SCROLL_STABILITY_PASS;
  if (shouldFreezeNativeSettledScroll(app, { reason: options.reason || options.source || 'viewport-anchor', explicit: options.explicit === true, anchorType: 'viewport' })) {
    return recordSuppressedScrollStability(v, { phase: options.reason || options.source || 'viewport-anchor', anchorType: 'viewport', rowId: anchor?.rowId || '', rowIndex: anchor?.rowIndex, fallbackDeltaPx: Math.round(Number(options.fallbackDeltaPx) || 0) });
  }
  const fallbackDeltaPx = Math.round(Number(options.fallbackDeltaPx) || 0);
  const fallbackGuardDelta = fallbackDeltaPx > 0
    ? {
        rowId: anchor?.rowId || '',
        rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : -1,
        currentScrollTop: Math.round(Number(reader.scrollTop) || 0),
        targetScrollTop: Math.max(0, Math.round((Number(reader.scrollTop) || 0) - fallbackDeltaPx)),
        deltaPx: -fallbackDeltaPx
      }
    : null;
  const viewportRestorePolicy = resolveUnifiedAppendRestorePolicy(app, v, reader, anchor, {
    phase: options.reason || options.source || 'viewport-anchor',
    anchorType: 'viewport',
    explicit: options.explicit === true,
    source: options.source || anchor?.sourceAtCapture || v?.lastAppendAnchorGate?.source || v?.lastScrollBufferAppendInertiaExtend?.source || '',
    direction: anchor?.directionAtCapture || v?.lastAppendAnchorGate?.direction || v?.lastScrollBufferAppendInertiaExtend?.direction || v?.lastScrollBufferDirection || '',
    lastUserScrollSource: anchor?.lastUserScrollSourceAtCapture || v?.lastScrollBufferAppendInertiaExtend?.lastUserScrollSource || v?.lastUserScrollSource || ''
  });
  if (viewportRestorePolicy?.suppress) {
    v.lastScrollStability = { applied: false, reason: viewportRestorePolicy.reason, pass: READER_UNIFIED_VIEWPORT_RESTORE_POLICY_PASS, rowId: viewportRestorePolicy.rowId || '', rowIndex: Number(viewportRestorePolicy.rowIndex) || -1, deltaPx: 0, fallbackDeltaPx, suppressedBy: READER_UNIFIED_APPEND_RESTORE_POLICY_PASS };
    traceAnchorResult(app, v, reader, options.reason || options.source || 'viewport-anchor', anchor, v.lastScrollStability, { anchorType: 'viewport', source: options.source || '', bodyAnchorAdjusted: !!anchor?.bodyAnchorAdjusted });
    return v.lastScrollStability;
  }
  const correctionGuard = resolveAppendCorrectionGuard(app, anchor, {
    phase: options.reason || options.source || 'viewport-anchor',
    anchorType: 'viewport',
    fallbackDeltaPx,
    delta: fallbackGuardDelta || null
  });
  if (correctionGuard?.suppress) {
    v.lastScrollStability = { applied: false, reason: correctionGuard.reason, pass: READER_APPEND_CORRECTION_GUARD_PASS, rowId: correctionGuard.rowId || '', rowIndex: Number(correctionGuard.rowIndex) || -1, deltaPx: Number(correctionGuard.deltaPx) || 0, fallbackDeltaPx, suppressedBy: READER_APPEND_CORRECTION_GUARD_PASS };
    return v.lastScrollStability;
  }
  const microDamp = resolveAppendMicroCorrectionDamp(app, v, reader, anchor, { phase: options.reason || options.source || 'viewport-anchor', anchorType: 'viewport', explicit: options.explicit === true });
  if (microDamp?.suppress) {
    v.lastScrollStability = { applied: false, reason: microDamp.reason, pass: READER_APPEND_MICRO_CORRECTION_DAMP_PASS, rowId: microDamp.rowId || '', rowIndex: Number(microDamp.rowIndex) || -1, deltaPx: Number(microDamp.deltaPx) || 0, fallbackDeltaPx, suppressedBy: READER_APPEND_MICRO_CORRECTION_DAMP_PASS };
    return v.lastScrollStability;
  }
  const result = applyVirtualScrollAnchorWithInertiaGuard(app, v, reader, anchor, { phase: options.reason || options.source || 'viewport-restore', anchorType: 'viewport', source: options.source || '', explicit: options.explicit === true });
  traceAnchorResult(app, v, reader, options.reason || options.source || 'viewport-restore', anchor, result, { anchorType: 'viewport', source: options.source || '', bodyAnchorAdjusted: !!anchor?.bodyAnchorAdjusted });
  if (result?.applied) {
    v.lastScrollStability = result;
    return result;
  }
  if (String(anchor?.rowId || '') && result?.reason === 'anchor row missing') {
    v.pruneExactAnchorPass = READER_PRUNE_EXACT_ANCHOR_PASS;
    v.lastPruneExactAnchor = {
      pass: READER_PRUNE_EXACT_ANCHOR_PASS,
      applied: false,
      reason: 'exact anchor row missing; fallback skipped',
      rowId: anchor?.rowId || '',
      rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : -1,
      fallbackDeltaPx,
      source: options.source || options.reason || 'viewport-anchor',
      at: Date.now()
    };
    v.lastScrollStability = { ...(result || {}), reason: v.lastPruneExactAnchor.reason, fallbackDeltaPx, suppressedBy: READER_PRUNE_EXACT_ANCHOR_PASS };
    return v.lastScrollStability;
  }
  if (fallbackDeltaPx > 0) {
    const previousTop = Math.max(0, Number(reader.scrollTop) || 0);
    const targetTop = Math.max(0, previousTop - fallbackDeltaPx);
    if (Math.abs(targetTop - previousTop) >= 1) {
      reader.scrollTop = targetTop;
      v.lastScrollStability = {
        pass: READER_VIRTUAL_SCROLL_STABILITY_PASS,
        applied: true,
        reason: 'fallback delta adjusted',
        rowId: anchor?.rowId || '',
        rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : -1,
        deltaPx: Math.round(targetTop - previousTop),
        fallbackDeltaPx
      };
      return v.lastScrollStability;
    }
  }
  v.lastScrollStability = result || { pass: READER_VIRTUAL_SCROLL_STABILITY_PASS, applied: false, reason: 'unavailable' };
  return v.lastScrollStability;
}

export function recalcVirtualLayout(app) {
  const v = ensureVirtualState(app);
  const revision = Math.max(0, Number(v.layoutRevision) || 0);
  const cacheValid = Number(v.layoutComputedRevision) === revision
    && Array.isArray(v.heights) && v.heights.length === v.rows.length
    && Array.isArray(v.prefix) && v.prefix.length === v.rows.length + 1
    && Number.isFinite(Number(v.totalHeight));
  if (cacheValid) {
    v.layoutCacheHits = Math.max(0, Number(v.layoutCacheHits) || 0) + 1;
    return v;
  }
  const heights = new Array(v.rows.length);
  const prefix = [0];
  let total = 0;
  v.rows.forEach((row, idx) => {
    const h = getRowHeight(app, row);
    heights[idx] = h;
    total += h;
    prefix.push(total);
  });
  v.heights = heights;
  v.prefix = prefix;
  v.totalHeight = total;
  v.layoutComputedRevision = revision;
  v.layoutRecalcCount = Math.max(0, Number(v.layoutRecalcCount) || 0) + 1;
  v.virtualLayoutCachePass = READER_VIRTUAL_LAYOUT_CACHE_PASS;
  return v;
}

function getRowHeight(app, row) {
  const v = ensureVirtualState(app);
  const measured = v.measureCache.get(row.id);
  if (Number.isFinite(measured) && measured > 0) return measured;
  return estimateRowHeight(app, row);
}


export function extendScrollBufferAppendInertia(app, context = {}) {
  const v = ensureVirtualState(app);
  const now = Date.now();
  const direction = String(context?.direction || 'forward');
  const lastSource = String(v.lastUserScrollSource || '');
  const userScrollSource = isUserScrollSource(lastSource);
  const forward = direction !== 'backward';
  const requestedMs = Math.max(VIRTUAL_SCROLL_BUFFER_APPEND_INERTIA_EXTEND_MS, Number(context?.durationMs) || 0);
  const until = now + requestedMs;
  const extended = !!(userScrollSource && forward && !v.pendingScrollTarget);
  if (extended) v.userScrollActiveUntil = Math.max(Number(v.userScrollActiveUntil) || 0, until);
  v.scrollBufferAppendInertiaExtendPass = READER_SCROLL_BUFFER_APPEND_INERTIA_EXTEND_PASS;
  v.lastScrollBufferAppendInertiaExtend = {
    pass: READER_SCROLL_BUFFER_APPEND_INERTIA_EXTEND_PASS,
    extended,
    reason: extended
      ? 'forward scroll-buffer append extends native inertia protection until chunk commit settles'
      : !userScrollSource
        ? 'no native scroll source for append inertia extension'
        : !forward
          ? 'backward append inertia extension skipped'
          : v.pendingScrollTarget
            ? 'pending target skips append inertia extension'
            : 'append inertia extension unavailable',
    source: String(context?.source || ''),
    direction,
    targetChunk: Number.isFinite(Number(context?.targetChunk)) ? Math.round(Number(context.targetChunk)) : null,
    remainingBottom: Number.isFinite(Number(context?.remainingBottom)) ? Math.round(Number(context.remainingBottom)) : null,
    edgePx: Number.isFinite(Number(context?.edgePx)) ? Math.round(Number(context.edgePx)) : null,
    activeUntil: Number(v.userScrollActiveUntil) || 0,
    requestedMs: Math.round(requestedMs),
    lastUserScrollSource: lastSource,
    at: now
  };
  return v.lastScrollBufferAppendInertiaExtend;
}

export function markVirtualScrollActivity(app, { source = 'scroll', durationMs = VIRTUAL_SCROLL_ACTIVE_GRACE_MS } = {}) {
  const v = ensureVirtualState(app);
  const now = Date.now();
  const sourceLabel = String(source || 'scroll');
  const requested = Math.max(60, Number(durationMs) || VIRTUAL_SCROLL_ACTIVE_GRACE_MS);
  const until = now + requested;
  v.userScrollActiveUntil = Math.max(Number(v.userScrollActiveUntil) || 0, until);
  v.lastUserScrollSource = sourceLabel;
  const stats = v.scrollInputStats || createScrollInputStats();
  stats.pass = READER_SCROLL_INPUT_DIAGNOSTICS_PASS;
  stats.total = (Number(stats.total) || 0) + 1;
  stats.bySource = stats.bySource && typeof stats.bySource === 'object' ? stats.bySource : {};
  stats.bySource[sourceLabel] = (Number(stats.bySource[sourceLabel]) || 0) + 1;
  stats.lastSource = sourceLabel;
  stats.lastDurationMs = requested;
  stats.lastMarkedAt = now;
  stats.lastActiveUntil = v.userScrollActiveUntil;
  v.scrollInputStats = stats;
  if (sourceLabel === 'touch-coast' || sourceLabel === 'touch-scroll') {
    v.ipadScrollCoastRetainPass = READER_IPAD_SCROLL_COAST_RETAIN_PASS;
    v.lastIpadScrollCoastRetain = {
      pass: READER_IPAD_SCROLL_COAST_RETAIN_PASS,
      source: sourceLabel,
      retained: true,
      requestedMs: Math.round(requested),
      activeUntil: Number(v.userScrollActiveUntil) || 0,
      viewport: Math.round(Number(app?.els?.reader?.clientHeight) || 0),
      reason: 'touch native scroll coast keeps virtual render and measure writes in active-scroll mode',
      at: now
    };
  }
  return v.userScrollActiveUntil;
}

function isVirtualScrollActive(v, now = Date.now()) {
  return isVirtualScrollActiveCore(v, now);
}

function isUserScrollSource(source = '') {
  return isUserScrollSourceCore(source);
}

function hasRecentPrependAnchorRestore(v, now = Date.now()) {
  const restoredAt = Number(v?.lastPrependAnchorRestoredAt) || 0;
  return restoredAt > 0 && now - restoredAt <= VIRTUAL_APPEND_MEASURE_ANCHOR_GRACE_MS;
}

function resolveRecentBackwardScrollBufferPrepend(v = null, now = Date.now()) {
  return resolveRecentBackwardScrollBufferPrependCore(v, now, {
    scrollBufferPass:READER_SCROLL_BUFFER_PASS,
    measureAnchorGraceMs:VIRTUAL_APPEND_MEASURE_ANCHOR_GRACE_MS
  });
}

const virtualNativeScrollPolicy = createVirtualNativeScrollPolicy({
  ensureVirtualState,
  isVirtualScrollActive,
  isUserScrollSource,
  isAppendCorrectionGuardWindowActive,
  resolveAppendSeamAnchorCorrectionGate,
  resolveNativeForwardSeamTransitLock,
  resolveRecentForwardScrollBufferAppend,
  resolveRecentBackwardScrollBufferPrepend,
  activeRetainLeadingGraceMs:VIRTUAL_ACTIVE_RETAIN_LEADING_GRACE_MS
});

const {
  isMultiFileReader,
  resolveMultiFileNativeExactAnchorState,
  shouldCaptureExactNativeAnchor,
  resolveScrollSettleExactAnchorRestore,
  recordScrollSettleExactAnchorRestore,
  recordMultiFileNativeExactAnchor,
  recordMultiFileBottomAnchorNativeGuard,
  resolveNativeForwardMeasureCommitFreeze,
  resolveNativeBackwardMeasureCommitFreeze,
  recordSuppressedScrollStability
} = virtualNativeScrollPolicy;

export function shouldFreezeNativeSettledScroll(app, options = {}) {
  return virtualNativeScrollPolicy.shouldFreezeNativeSettledScroll(app, options);
}


const recordSeamTransitMeasureDefer = createVirtualDiagnosticRecorder({ pass:READER_SEAM_TRANSIT_MEASURE_DEFER_PASS, passField:'seamTransitMeasureDeferPass', lastField:'lastSeamTransitMeasureDefer', missing:'payload' });

const virtualRenderMaintenance = createVirtualRenderMaintenance({
  ensureVirtualState,
  resolveNativeScrollTransitionState,
  resolveNativeForwardSeamTransitLock,
  recordSeamTransitMeasureDefer,
  collectVirtualMeasureUpdates,
  markVirtualLayoutDirty,
  recalcVirtualLayout,
  resolveNativeForwardSeamRenderHold,
  getPooledVirtualRow,
  syncVirtualSpacerHeights,
  scheduleMeasure,
  renderVirtual,
  heightEpsilon:HEIGHT_EPSILON,
  settledMeasureFlushGraceMs:VIRTUAL_SETTLED_MEASURE_FLUSH_GRACE_MS,
  measureIdleGraceMs:VIRTUAL_MEASURE_IDLE_GRACE_MS,
  activeRenderPatchMaxEdgeRows:VIRTUAL_ACTIVE_RENDER_PATCH_MAX_EDGE_ROWS,
  activeRenderIdleCompactGraceMs:VIRTUAL_ACTIVE_RENDER_IDLE_COMPACT_GRACE_MS,
  nativeForwardSeamRenderHoldPass:READER_NATIVE_FORWARD_SEAM_RENDER_HOLD_PASS
});

const {
  flushRenderedMeasureCacheForSettle,
  scheduleIdleMeasure,
  pauseIdleWork,
  resumeIdleWork,
  patchActiveVirtualRenderWindow,
  recordActiveRenderPatch,
  recordScrollSettleCompaction,
  syncRenderedVirtualSpacers,
  scheduleActiveRenderWindowIdleCompaction
} = virtualRenderMaintenance;


export function pauseVirtualIdleWork(app,options) { pauseIdleWork(app,options); }
export function resumeVirtualIdleWork(app) { resumeIdleWork(app); }

export function scheduleVirtualRender(app) {
  const v = ensureVirtualState(app);
  if (v.renderRaf) return;
  v.renderRaf = window.requestAnimationFrame(() => {
    v.renderRaf = 0;
    renderVirtual(app);
  });
}

export function renderVirtual(app, { force = false } = {}) {
  const reader = app.els.reader;
  const content = app.els.content;
  if (!reader || !content) return;
  const v = recalcVirtualLayout(app);
  if (!content.classList.contains('reader-virtual-content')) content.classList.add('reader-virtual-content');
  if (!v.rows.length) {
    const nodes = [];
    if (app.els.chunkLoading) nodes.push(app.els.chunkLoading);
    content.replaceChildren(...nodes);
    app.releaseDetachedComicInlineZoom?.();
    return;
  }

  const chapterSettleAnchor = captureChapterSettleAnchor(app, v, {force, locked:resolveNativeForwardSeamTransitLock(v, {phase:'chapter-settle-capture'}).locked});
  flushRenderedMeasureCacheForSettle(app, v, content, { phase: force ? 'force-render' : 'render-before-range' });
  const currentScrollTop = Math.max(0, Number(reader.scrollTop) || 0);
  const previousRenderScrollTop = Number.isFinite(Number(v.lastRenderScrollTop)) ? Number(v.lastRenderScrollTop) : currentScrollTop;
  v.lastRenderScrollTop = currentScrollTop;
  const previousStart = Number.isFinite(Number(v.renderedStart)) ? Number(v.renderedStart) : -1;
  const previousEnd = Number.isFinite(Number(v.renderedEnd)) ? Number(v.renderedEnd) : -1;
  const episodeBottomAnchor = captureEpisodeBottomAnchor(app, { phase: 'render-capture', force });
  const renderAnchor = episodeBottomAnchor ? null : captureRenderWindowAnchor(app, v, reader, { force });
  if (!force && canReuseRenderedWindow(v, reader)) {
    const syncResult = syncRenderedVirtualSpacers(app, v, content);
    if (syncResult.changed && episodeBottomAnchor) {
      restoreEpisodeBottomAnchor(app, episodeBottomAnchor, 'spacer-sync');
      scheduleEpisodeBottomAnchorRecheck(app, episodeBottomAnchor, 'spacer-sync-raf');
    } else if (renderAnchor && syncResult.changed) {
      restoreRenderWindowAnchor(app, renderAnchor, 'spacer-sync');
      scheduleRenderWindowAnchorRecheck(app, renderAnchor, 'spacer-sync-raf');
    }
    restoreChapterSettleAnchor(app, v, chapterSettleAnchor, markProgrammaticReaderScroll);
    return;
  }

  const overscanPx = app.state.readerChapterPaginationProbe ? Math.max(resolveVirtualOverscanPx(app,reader),reader.clientHeight*6) : resolveVirtualOverscanPx(app, reader);
  const viewportTop = Math.max(0, currentScrollTop - overscanPx);
  const viewportBottom = currentScrollTop + reader.clientHeight + overscanPx;
  const naturalRange = findVisibleRange(v, viewportTop, viewportBottom, MAX_RENDERED_ROWS);
  const transitionState = resolveNativeScrollTransitionState(v);
  const seamRenderLock = resolveNativeForwardSeamTransitLock(v, { phase: 'render-range', anchorType: 'render-window' });
  const activeWindowMaxRows = seamRenderLock.locked
    ? VIRTUAL_NATIVE_FORWARD_SEAM_RENDER_HOLD_MAX_ROWS
    : (transitionState.active || transitionState.appendWindow || transitionState.recentUserScroll)
      ? VIRTUAL_ACTIVE_RETAIN_LEADING_MAX_ROWS
      : VIRTUAL_ACTIVE_RENDER_WINDOW_MAX_ROWS;
  const stableRange = resolveStableVirtualRenderRange({
    force,
    active: isVirtualScrollActive(v) || seamRenderLock.locked,
    naturalStart: naturalRange.start,
    naturalEnd: naturalRange.end,
    renderedStart: v.renderedStart,
    renderedEnd: v.renderedEnd,
    rowCount: v.rows.length,
    maxRows: activeWindowMaxRows,
    scrollTop: currentScrollTop,
    previousScrollTop: previousRenderScrollTop
  });
  const leadingRetain = resolveActiveLeadingRetain(v, { previousStart, previousEnd, start: stableRange.start, end: stableRange.end, rowCount: v.rows.length });
  let { start, end } = stableRange;
  if (leadingRetain?.retain) {
    start = leadingRetain.start;
    end = leadingRetain.end;
  }
  const seamRenderHold = resolveNativeForwardSeamRenderHold(v, {
    phase: 'render-range',
    anchorType: 'render-window',
    previousStart,
    previousEnd,
    requestedStart: start,
    requestedEnd: end,
    rowCount: v.rows.length
  });
  if (seamRenderHold?.hold) {
    start = seamRenderHold.start;
    end = seamRenderHold.end;
  }
  v.activeRenderWindowPinPass = READER_ACTIVE_RENDER_WINDOW_PIN_PASS;
  v.lastActiveRenderWindowPin = {
    ...stableRange,
    scrollTop: Math.round(currentScrollTop),
    previousScrollTop: Math.round(previousRenderScrollTop),
    activeUntil: Number(v.userScrollActiveUntil) || 0,
    requestedStart: stableRange.start,
    requestedEnd: stableRange.end,
    leadingRetainPass: leadingRetain?.pass || '',
    leadingRetained: !!leadingRetain?.retain,
    leadingRetainedRows: Math.round(Number(leadingRetain?.retainedRows) || 0),
    activeWindowMaxRows,
    seamRenderLockPass: seamRenderLock?.pass || '',
    seamRenderLocked: !!seamRenderLock?.locked,
    seamRenderHoldPass: seamRenderHold?.pass || '',
    seamRenderHeld: !!seamRenderHold?.hold,
    seamRenderHeldRows: Math.round(Number(seamRenderHold?.retainedRows) || 0)
  };
  if (stableRange.pinned || leadingRetain?.retain) scheduleActiveRenderWindowIdleCompaction(app);
  if (!force && start === v.renderedStart && end === v.renderedEnd) return;
  const topHeight = v.prefix[start] || 0;
  const bottomHeight = Math.max(0, v.totalHeight - (v.prefix[end] || 0));
  const stats = v.rowElementPoolStats || createRowElementPoolStats();
  stats.lastRenderReused = 0;
  stats.lastRenderCreated = 0;
  stats.lastRenderUpdated = 0;
  v.rowElementPoolStats = stats;

  const patched = !force && (isVirtualScrollActive(v) || seamRenderLock.locked) && patchActiveVirtualRenderWindow(app, v, content, {
    previousStart,
    previousEnd,
    start,
    end,
    topHeight,
    bottomHeight
  });
  v.renderedStart = start;
  v.renderedEnd = end;

  if (!patched) {
    const fragment = document.createDocumentFragment();
    fragment.append(createEl('div', { class:'reader-virtual-spacer reader-virtual-top', style:`height:${Math.max(0, Math.round(topHeight))}px` }));
    for (let i = start; i < end; i += 1) fragment.append(getPooledVirtualRow(app, v.rows[i]));
    fragment.append(createEl('div', { class:'reader-virtual-spacer reader-virtual-bottom', style:`height:${Math.max(0, Math.round(bottomHeight))}px` }));
    if (app.els.chunkLoading) fragment.append(app.els.chunkLoading);
    content.replaceChildren(fragment);
    app.releaseDetachedComicInlineZoom?.();
    recordActiveRenderPatch(v, {
      applied: false,
      reason: 'full replace',
      active: isVirtualScrollActive(v),
      previousStart,
      previousEnd,
      start,
      end,
      rows: Math.max(0, end - start)
    });
  }
  if(app.state.current?.novel?.isComic===true){
    pruneVirtualRowElementPool(app,{afterRender:true});
    if(patched)app.releaseDetachedComicInlineZoom?.();
  }
  if (episodeBottomAnchor) {
    restoreEpisodeBottomAnchor(app, episodeBottomAnchor, patched ? 'window-patch-bottom' : 'window-replace-bottom');
    scheduleEpisodeBottomAnchorRecheck(app, episodeBottomAnchor, patched ? 'window-patch-bottom-raf' : 'window-replace-bottom-raf');
  } else if (renderAnchor) {
    const patchAnchorGate = patched ? resolveScrollBufferPatchAnchorGate(v) : null;
    const shouldRestore = !patched || !!patchAnchorGate?.allowed;
    if (shouldRestore) {
      const phase = patched ? 'window-patch' : 'window-replace';
      const result = restoreRenderWindowAnchor(app, renderAnchor, phase);
      if (patched) recordScrollBufferPatchAnchor(v, { ...(patchAnchorGate || {}), result });
      scheduleRenderWindowAnchorRecheck(app, renderAnchor, patched ? 'window-patch-raf' : 'window-replace-raf');
    } else if (patched) {
      recordScrollBufferPatchAnchor(v, { ...(patchAnchorGate || {}), result: { applied: false, reason: 'patch anchor gate blocked' } });
    }
  }
  restoreChapterSettleAnchor(app, v, chapterSettleAnchor, markProgrammaticReaderScroll);
  scheduleMeasure(app);
  scheduleResolvePendingTarget(app);
}



function captureRenderWindowAnchor(app, v, reader, { force = false } = {}) {
  if (force || v.pendingScrollTarget || deferPassiveSpreadAnchor(app,v,{notify:false})) return null;
  const active = isVirtualScrollActive(v);
  const seamTransitLock = resolveNativeForwardSeamTransitLock(v, { phase: 'render-window-capture', anchorType: 'render-window' });
  if (seamTransitLock.locked) return null;
  const nativeForwardRetain = resolveNativeForwardScrollRetain(v, { phase: 'render-window-capture', anchorType: 'render-window' });
  if (nativeForwardRetain.retain) return null;
  const settleExactRenderAnchor = resolveScrollSettleExactAnchorRestore(app, v, { phase: 'render-window-capture', anchorType: 'render-window' });
  const nativeFreeze = shouldFreezeNativeSettledScroll(app, { reason: 'render-window-capture', anchorType: 'render-window' });
  if (nativeFreeze && !settleExactRenderAnchor.restore) return null;
  if (v.activeRenderWindowIdleCompacting) {
    recordScrollSettleCompaction(v, {
      skippedAnchor: !settleExactRenderAnchor.restore,
      reason: settleExactRenderAnchor.restore
        ? 'idle compaction captures exact native-settle anchor'
        : 'idle compaction keeps native scrollTop',
      active,
      scrollSettleExactAnchorRestore: !!settleExactRenderAnchor.restore,
      scrollTop: Math.round(Number(reader?.scrollTop) || 0),
      renderedStart: Number.isFinite(Number(v.renderedStart)) ? Number(v.renderedStart) : -1,
      renderedEnd: Number.isFinite(Number(v.renderedEnd)) ? Number(v.renderedEnd) : -1
    });
    if (!settleExactRenderAnchor.restore) return null;
  }
  const exactNativeAnchor = shouldCaptureExactNativeAnchor(app, v) || !!settleExactRenderAnchor.restore;
  recordMultiFileNativeExactAnchor(v, {
    ...resolveMultiFileNativeExactAnchorState(app, v),
    phase: 'render-window-capture',
    active: exactNativeAnchor,
    preferBodyRows: !exactNativeAnchor,
    source: String(v.lastUserScrollSource || '')
  });
  const anchor = traceCapturedAnchor(app, v, reader, 'render-window-capture', captureVirtualRenderWindowAnchor({
    reader,
    rows: v.rows,
    prefix: v.prefix,
    pendingScrollTarget: v.pendingScrollTarget,
    active: active || !!settleExactRenderAnchor.restore,
    anchorOffsetPx: VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX,
    preferBodyRows: !exactNativeAnchor
  }), { anchorType: 'render-window' });
  if (anchor && settleExactRenderAnchor.restore) {
    anchor.scrollSettleExactAnchorRestorePass = READER_SCROLL_SETTLE_EXACT_ANCHOR_RESTORE_PASS;
    recordScrollSettleExactAnchorRestore(v, {
      ...settleExactRenderAnchor,
      captured: true,
      rowId: anchor.rowId || '',
      rowIndex: Number.isFinite(Number(anchor.rowIndex)) ? Number(anchor.rowIndex) : -1
    });
  }
  return anchor;
}

function restoreRenderWindowAnchor(app, anchor, phase = 'post-render') {
  if (!anchor || traceDeferredSpreadRestore(app, anchor, `render-window-${phase}`, 'render-window')) return null;
  const reader = app?.els?.reader || null;
  const v = recalcVirtualLayout(app);
  if (!reader || v.pendingScrollTarget) return null;
  const seamTransitLock = resolveNativeForwardSeamTransitLock(v, { phase: `render-window-${phase}`, anchorType: 'render-window' });
  if (seamTransitLock.locked) {
    const result = { applied: false, reason: seamTransitLock.reason, phase, renderWindowAnchorPass: READER_RENDER_WINDOW_ANCHOR_PASS, suppressedBy: READER_NATIVE_FORWARD_SEAM_TRANSIT_LOCK_PASS, rowId: anchor?.rowId || '', rowIndex: Number(anchor?.rowIndex) || -1, deltaPx: 0 };
    v.renderWindowAnchorPass = READER_RENDER_WINDOW_ANCHOR_PASS;
    v.activeForwardRenderAnchorSuppressPass = READER_ACTIVE_FORWARD_RENDER_ANCHOR_SUPPRESS_PASS;
    v.lastRenderWindowStability = result;
    return result;
  }
  const nativeForwardRetain = resolveNativeForwardScrollRetain(v, { phase: `render-window-${phase}`, anchorType: 'render-window' });
  if (nativeForwardRetain.retain) {
    const result = { applied: false, reason: nativeForwardRetain.reason, phase, renderWindowAnchorPass: READER_RENDER_WINDOW_ANCHOR_PASS, suppressedBy: READER_ACTIVE_FORWARD_RENDER_ANCHOR_SUPPRESS_PASS, rowId: anchor?.rowId || '', rowIndex: Number(anchor?.rowIndex) || -1, deltaPx: 0 };
    v.renderWindowAnchorPass = READER_RENDER_WINDOW_ANCHOR_PASS;
    v.activeForwardRenderAnchorSuppressPass = READER_ACTIVE_FORWARD_RENDER_ANCHOR_SUPPRESS_PASS;
    v.lastRenderWindowStability = result;
    return result;
  }
  const settleExactRestoreAnchor = anchor?.scrollSettleExactAnchorRestorePass === READER_SCROLL_SETTLE_EXACT_ANCHOR_RESTORE_PASS;
  if (shouldFreezeNativeSettledScroll(app, { reason: `render-window-${phase}`, anchorType: 'render-window' }) && !settleExactRestoreAnchor) {
    return recordSuppressedScrollStability(v, { phase, anchorType: 'render-window', rowId: anchor?.rowId || '', rowIndex: anchor?.rowIndex });
  }
  if (settleExactRestoreAnchor) {
    recordScrollSettleExactAnchorRestore(v, {
      phase: `render-window-${phase}`,
      anchorType: 'render-window',
      restore: true,
      reason: 'render window restore bypasses native-settle freeze for exact anchor',
      rowId: anchor?.rowId || '',
      rowIndex: Number.isFinite(Number(anchor?.rowIndex)) ? Number(anchor.rowIndex) : -1
    });
  }
  const correctionGuard = resolveAppendCorrectionGuard(app, anchor, { phase, anchorType: 'render-window' });
  const microDamp = correctionGuard?.suppress ? null : resolveAppendMicroCorrectionDamp(app, v, reader, anchor, { phase, anchorType: 'render-window' });
  const upwardGuard = correctionGuard?.suppress || microDamp?.suppress ? null : resolveAppendUpwardCorrectionGuard(app, v, reader, anchor, { phase, anchorType: 'render-window' });
  const result = correctionGuard?.suppress
    ? { applied: false, reason: correctionGuard.reason, phase, renderWindowAnchorPass: READER_RENDER_WINDOW_ANCHOR_PASS, rowId: correctionGuard.rowId || '', rowIndex: Number(correctionGuard.rowIndex) || -1, deltaPx: Number(correctionGuard.deltaPx) || 0, suppressedBy: READER_APPEND_CORRECTION_GUARD_PASS }
    : microDamp?.suppress
      ? { applied: false, reason: microDamp.reason, phase, renderWindowAnchorPass: READER_RENDER_WINDOW_ANCHOR_PASS, rowId: microDamp.rowId || '', rowIndex: Number(microDamp.rowIndex) || -1, deltaPx: Number(microDamp.deltaPx) || 0, suppressedBy: READER_APPEND_MICRO_CORRECTION_DAMP_PASS }
      : upwardGuard?.suppress
        ? { applied: false, reason: upwardGuard.reason, phase, renderWindowAnchorPass: READER_RENDER_WINDOW_ANCHOR_PASS, rowId: upwardGuard.rowId || '', rowIndex: Number(upwardGuard.rowIndex) || -1, deltaPx: Number(upwardGuard.deltaPx) || 0, suppressedBy: READER_APPEND_UPWARD_CORRECTION_GUARD_PASS }
        : applyVirtualScrollAnchorWithInertiaGuard(app, v, reader, anchor, { phase, anchorType: 'render-window' });
  traceAnchorResult(app, v, reader, `render-window-${phase}`, anchor, result, { anchorType: 'render-window', bodyAnchorAdjusted: !!anchor?.bodyAnchorAdjusted });
  v.renderWindowAnchorPass = READER_RENDER_WINDOW_ANCHOR_PASS;
  v.lastRenderWindowStability = result;
  if (result?.applied) v.lastScrollStability = result;
  return result;
}

function scheduleRenderWindowAnchorRecheck(app, anchor, phase = 'post-render-raf') {
  const v = ensureVirtualState(app);
  if (!anchor || v.renderWindowAnchorRecheckRaf) return;
  const scope = capturePositionCorrectionScope(app);
  v.renderWindowAnchorRecheckRaf = window.requestAnimationFrame(() => {
    v.renderWindowAnchorRecheckRaf = 0;
    if (!isPositionCorrectionScopeCurrent(app, scope)) return;
    restoreRenderWindowAnchor(app, anchor, phase);
  });
}

function resolveVirtualOverscanPx(app, reader) {
  return getVirtualOverscanPx(ensureVirtualState(app), reader,{comic:app.state.current?.novel?.isComic===true,lowMemory:app.isMobileProfile===true||Number(globalThis.navigator?.deviceMemory||8)<=4});
}



function getPooledVirtualRow(app, row) {
  const v = ensureVirtualState(app);
  if (!(v.rowElementPool instanceof Map)) v.rowElementPool = new Map();
  const stats = v.rowElementPoolStats || createRowElementPoolStats();
  v.rowElementPoolStats = stats;
  const id = row?.id || '';
  if (!id) {
    stats.created += 1;
    stats.lastRenderCreated += 1;
    return renderVirtualRow(app, row);
  }
  const signature = buildVirtualRowDomSignature({ app, row, rowDomPoolPass: READER_ROW_DOM_POOL_PASS });
  const cached = v.rowElementPool.get(id);
  if (cached?.el && cached.signature === signature) {
    cached.lastUsed = ++v.rowElementPoolClock;
    stats.reused += 1;
    stats.lastRenderReused += 1;
    return cached.el;
  }
  const el = renderVirtualRow(app, row);
  v.rowElementPool.set(id, { el, signature, lastUsed: ++v.rowElementPoolClock });
  if (cached?.el) {
    stats.updated += 1;
    stats.lastRenderUpdated += 1;
  } else {
    stats.created += 1;
    stats.lastRenderCreated += 1;
  }
  // Comic pool pressure is measured once after mounting the window, not for
  // every row created in the temporary fragment (where isConnected is false).
  if(app.state.current?.novel?.isComic!==true||v.rowElementPool.size>VIRTUAL_ROW_DOM_POOL_MAX)pruneVirtualRowElementPool(app);
  return el;
}


function captureEpisodeBottomAnchor(app, options = {}) {
  const v = ensureVirtualState(app);
  const reader = app?.els?.reader || null;
  const current = app?.state?.current || null;
  if (!reader || !current || v.pendingScrollTarget || options?.force || deferPassiveSpreadAnchor(app,v,{notify:false})) return null;
  const totalChunks = Math.max(1, Number(current.totalChunks) || 1);
  const loadedChunks = getLoadedChunkNumbers(app);
  const maxLoadedChunk = loadedChunks.length ? Math.max(...loadedChunks) : Number(current.chunk) || 1;
  if (maxLoadedChunk < totalChunks) return null;
  const bounds = getChunkBounds(app, totalChunks);
  if (!bounds) return null;
  const scrollTop = Math.max(0, Number(reader.scrollTop) || 0);
  // A short chapter can initially fit the viewport. Its start must not become
  // a bottom-distance anchor when illustrations finish changing its height.
  if (activeChapterView(current) && scrollTop <= 1) return null;
  const clientHeight = Math.max(1, Number(reader.clientHeight) || 1);
  const scrollHeight = Math.max(0, Number(reader.scrollHeight) || 0);
  const maxTop = Math.max(0, scrollHeight - clientHeight);
  const viewportBottom = scrollTop + clientHeight;
  if (viewportBottom < bounds.top) return null;
  const remainingBottom = Math.max(0, maxTop - scrollTop);
  const virtualRemainingBottom = Math.max(0, (Number(bounds.bottom) || 0) - viewportBottom);
  const nativeBottomGuard = shouldCaptureExactNativeAnchor(app, v) && remainingBottom > 2;
  if (nativeBottomGuard) {
    recordMultiFileBottomAnchorNativeGuard(v, {
      phase: String(options?.phase || ''),
      suppressed: true,
      reason: 'multi-file native scroll has not reached actual bottom',
      remainingBottom: Math.round(remainingBottom),
      virtualRemainingBottom: Math.round(virtualRemainingBottom),
      source: String(v.lastUserScrollSource || '')
    });
    return null;
  }
  const thresholdPx = resolveEpisodeBottomAnchorThreshold(reader, bounds);
  const strictGate = resolveEpisodeBottomAnchorStrictGate(app, v, {
    phase: String(options?.phase || ''),
    remainingBottom,
    virtualRemainingBottom,
    thresholdPx,
    clientHeight,
    totalChunks,
    maxLoadedChunk,
    source: String(v.lastUserScrollSource || '')
  });
  if (!strictGate.allowed) return null;
  return {
    pass: READER_EPISODE_BOTTOM_ANCHOR_PASS,
    phase: String(options?.phase || ''),
    chunk: totalChunks,
    remainingBottom,
    virtualRemainingBottom,
    thresholdPx,
    scrollTop,
    scrollHeight,
    clientHeight,
    maxTop,
    chunkTop: Number(bounds.top) || 0,
    chunkBottom: Number(bounds.bottom) || 0,
    totalHeight: Number(v.totalHeight) || 0,
    at: Date.now()
  };
}

function resolveEpisodeBottomAnchorStrictGate(app, v, payload = {}) {
  const current = app?.state?.current || null;
  const clientHeight = Math.max(1, Number(payload.clientHeight) || Number(app?.els?.reader?.clientHeight) || 1);
  const remainingBottom = Math.max(0, Number(payload.remainingBottom) || 0);
  const virtualRemainingBottom = Math.max(0, Number(payload.virtualRemainingBottom) || 0);
  const legacyThresholdPx = Math.max(0, Number(payload.thresholdPx) || 0);
  const actualThresholdPx = Math.max(96, Math.min(640, Math.round(clientHeight * 0.35)));
  const virtualThresholdPx = Math.max(128, Math.min(900, Math.round(clientHeight * 0.5)));
  const legacyBottomZone = remainingBottom <= legacyThresholdPx || virtualRemainingBottom <= legacyThresholdPx;
  const strictBottomZone = remainingBottom <= actualThresholdPx && virtualRemainingBottom <= virtualThresholdPx;
  const allowed = legacyBottomZone && strictBottomZone;
  const result = {
    pass: READER_EPISODE_BOTTOM_ANCHOR_STRICT_GATE_PASS,
    allowed,
    reason: allowed
      ? 'actual and virtual bottom are both within strict bottom zone'
      : !legacyBottomZone
        ? 'outside legacy episode bottom anchor zone'
        : remainingBottom > actualThresholdPx
          ? 'actual DOM bottom is not close enough for bottom-distance restore'
          : 'virtual bottom is not close enough for bottom-distance restore',
    phase: String(payload.phase || ''),
    multiFile: !!(current?.novel?.isMultiFile && current?.episode),
    chunk: Math.max(1, Number(payload.maxLoadedChunk) || Number(current?.chunk) || 1),
    totalChunks: Math.max(1, Number(payload.totalChunks) || Number(current?.totalChunks) || 1),
    remainingBottom: Math.round(remainingBottom),
    virtualRemainingBottom: Math.round(virtualRemainingBottom),
    legacyThresholdPx: Math.round(legacyThresholdPx),
    actualThresholdPx,
    virtualThresholdPx,
    source: String(payload.source || ''),
    at: Date.now()
  };
  v.episodeBottomAnchorStrictGatePass = READER_EPISODE_BOTTOM_ANCHOR_STRICT_GATE_PASS;
  v.lastEpisodeBottomAnchorStrictGate = result;
  return result;
}

function restoreEpisodeBottomAnchor(app, anchor = null, phase = 'episode-bottom') {
  const v = ensureVirtualState(app);
  const reader = app?.els?.reader || null;
  if (!reader || !anchor || v.pendingScrollTarget || deferPassiveSpreadAnchor(app,v)) return recordEpisodeBottomAnchor(v, anchor, { applied: false, reason: 'unavailable, pending target or spread-owned', phase });
  if (activeChapterView(app.state.current) && reader.scrollTop <= 1) return recordEpisodeBottomAnchor(v, anchor, { applied: false, reason: 'chapter start takes priority', phase });
  const clientHeight = Math.max(1, Number(reader.clientHeight) || Number(anchor.clientHeight) || 1);
  const scrollHeight = Math.max(0, Number(reader.scrollHeight) || 0);
  const maxTop = Math.max(0, scrollHeight - clientHeight);
  const remainingBottom = Math.max(0, Number(anchor.remainingBottom) || 0);
  const targetTop = Math.max(0, Math.round(maxTop - remainingBottom));
  const currentTop = Math.max(0, Number(reader.scrollTop) || 0);
  const deltaPx = targetTop - currentTop;
  const applied = Number.isFinite(deltaPx) && Math.abs(deltaPx) >= 1;
  if (applied) reader.scrollTop = targetTop;
  return recordEpisodeBottomAnchor(v, anchor, {
    applied,
    reason: applied ? 'bottom distance restored' : 'below threshold',
    phase,
    targetTop,
    currentTop,
    deltaPx,
    currentScrollHeight: scrollHeight,
    currentClientHeight: clientHeight
  });
}

function recordEpisodeBottomAnchor(v, anchor = null, result = {}) {
  if (!v) return result;
  v.episodeBottomAnchorPass = READER_EPISODE_BOTTOM_ANCHOR_PASS;
  v.lastEpisodeBottomAnchor = {
    pass: READER_EPISODE_BOTTOM_ANCHOR_PASS,
    ...(anchor || {}),
    ...(result || {}),
    remainingBottom: Math.round(Number(anchor?.remainingBottom) || 0),
    virtualRemainingBottom: Math.round(Number(anchor?.virtualRemainingBottom) || 0),
    thresholdPx: Math.round(Number(anchor?.thresholdPx) || 0),
    targetTop: Math.round(Number(result?.targetTop) || 0),
    deltaPx: Math.round(Number(result?.deltaPx) || 0),
    at: Date.now()
  };
  return v.lastEpisodeBottomAnchor;
}



function scheduleEpisodeBottomAnchorRecheck(app, anchor = null, phase = 'episode-bottom-raf') {
  const v = ensureVirtualState(app);
  if (!anchor || v.episodeBottomAnchorRecheckRaf) return;
  const scope = capturePositionCorrectionScope(app);
  v.episodeBottomAnchorRecheckRaf = window.requestAnimationFrame(() => {
    v.episodeBottomAnchorRecheckRaf = 0;
    if (!isPositionCorrectionScopeCurrent(app, scope)) return;
    restoreEpisodeBottomAnchor(app, anchor, phase);
  });
}

function scheduleMeasure(app) {
  const v = ensureVirtualState(app);
  if (v.measureRaf) return;
  v.measureRaf = window.requestAnimationFrame(() => {
    v.measureRaf = 0;
    if (!v.pendingScrollTarget && !v.pendingSliderMeasureTarget && isVirtualScrollActive(v)) {
      scheduleIdleMeasure(app);
      return;
    }
    const updates = collectVirtualMeasureUpdates(app);
    if (updates.size) {
      commitVirtualMeasureUpdates(app, updates);
    } else if (v.pendingSliderMeasureTarget) {
      clearPendingSliderMeasureTarget(app, { phase: 'measure-noop', reason: 'measure produced no changed row heights' });
    }
  });
}

function commitVirtualMeasureUpdates(app, updates) {
  const v = ensureVirtualState(app);
  if (!(updates instanceof Map) || !updates.size) return false;
  if (!v.pendingScrollTarget && !v.pendingSliderMeasureTarget && isVirtualScrollActive(v)) {
    scheduleIdleMeasure(app);
    return false;
  }
  const seamTransitLock = resolveNativeForwardSeamTransitLock(v, { phase: 'measure-commit', anchorType: 'measure' });
  if (!v.pendingScrollTarget && seamTransitLock.locked) {
    recordSeamTransitMeasureDefer(v, {
      changed: false,
      reason: 'native forward seam transit defers measure commit',
      phase: 'measure-commit',
      updates: updates.size,
      seamTransitLock: true,
      seamTransitLockPass: seamTransitLock.pass || '',
      remainingMs: Math.round(Number(seamTransitLock.remainingMs) || 0)
    });
    scheduleIdleMeasure(app);
    return false;
  }
  const reader = app.els.reader;
  const nativeFreezeRequested = shouldFreezeNativeSettledScroll(app, { reason: 'measure-commit', anchorType: 'measure' });
  const recentAppendAnchor = hasRecentAppendAnchorRestore(v);
  const recentPrependAnchor = hasRecentPrependAnchorRestore(v);
  const settleExactMeasureAnchor = resolveScrollSettleExactAnchorRestore(app, v, { phase: 'measure-commit', anchorType: 'measure' });
  const nativeForwardMeasureFreeze = resolveNativeForwardMeasureCommitFreeze(app, v, { phase: 'measure-commit', anchorType: 'measure', recentAppendAnchor, settleExactMeasureAnchorRestore: !!settleExactMeasureAnchor.restore });
  const nativeBackwardMeasureFreeze = resolveNativeBackwardMeasureCommitFreeze(app, v, { phase: 'measure-commit', anchorType: 'measure', recentPrependAnchor, settleExactMeasureAnchorRestore: !!settleExactMeasureAnchor.restore });
  const freezeNativeScroll = (nativeFreezeRequested && !recentAppendAnchor && !recentPrependAnchor && !settleExactMeasureAnchor.restore) || nativeForwardMeasureFreeze.freeze || nativeBackwardMeasureFreeze.freeze;
  if (nativeFreezeRequested && recentAppendAnchor && !nativeForwardMeasureFreeze.freeze) {
    recordAppendMeasureAnchorBypass(v, {
      reason: 'recent append anchor keeps measure correction enabled',
      graceMs: VIRTUAL_APPEND_MEASURE_ANCHOR_GRACE_MS,
      restoredAgoMs: Math.max(0, Date.now() - (Number(v.lastAppendAnchorRestoredAt) || 0))
    });
  }
  if (nativeFreezeRequested && settleExactMeasureAnchor.restore && !nativeForwardMeasureFreeze.freeze) {
    recordScrollSettleExactAnchorRestore(v, {
      ...settleExactMeasureAnchor,
      reason: 'measure commit uses exact native-settle anchor instead of frozen scrollTop'
    });
  }
  const spreadOwns=deferPassiveSpreadAnchor(app,v,{notify:false});
  const episodeBottomAnchor = !spreadOwns && !v.pendingScrollTarget && !v.pendingSliderMeasureTarget && !nativeForwardMeasureFreeze.freeze && !nativeBackwardMeasureFreeze.freeze
    ? captureEpisodeBottomAnchor(app, { phase: 'measure-capture' })
    : null;
  const exactNativeMeasureAnchor = shouldCaptureExactNativeAnchor(app, v) || !!settleExactMeasureAnchor.restore;
  if (!episodeBottomAnchor && !freezeNativeScroll && !v.pendingScrollTarget && !v.pendingSliderMeasureTarget) {
    recordMultiFileNativeExactAnchor(v, {
      ...resolveMultiFileNativeExactAnchorState(app, v),
      phase: 'measure-capture',
      active: exactNativeMeasureAnchor,
      preferBodyRows: !exactNativeMeasureAnchor,
      source: String(v.lastUserScrollSource || '')
    });
  }
  const anchor = !spreadOwns && !episodeBottomAnchor && !freezeNativeScroll && !v.pendingScrollTarget && !v.pendingSliderMeasureTarget
    ? traceCapturedAnchor(app, v, reader, 'measure-capture', captureVirtualScrollAnchor({ reader, rows: v.rows, prefix: v.prefix, anchorOffsetPx: VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX, preferBodyRows: !exactNativeMeasureAnchor }), { anchorType: 'measure' })
    : null;
  let changed = false;
  for (const [id, measured] of updates.entries()) {
    const old = v.measureCache.get(id);
    if (!Number.isFinite(old) || Math.abs(old - measured) > HEIGHT_EPSILON) {
      v.measureCache.set(id, measured);
      changed = true;
    }
  }
  if (!changed) return false;
  markVirtualLayoutDirty(v, 'measure-commit');
  recalcVirtualLayout(app);
  if (applyPendingSliderMeasureTarget(app, v, { phase: 'measure-commit' })) {
    scheduleVirtualRender(app);
  } else if (v.pendingScrollTarget && v.pendingFocusTries < 10) {
    scrollToVirtualTarget(app, v.pendingScrollTarget, { fromMeasure: true });
  } else if (spreadOwns) {
    deferPassiveSpreadAnchor(app,v);
    scheduleVirtualRender(app);
  } else if (episodeBottomAnchor) {
    restoreEpisodeBottomAnchor(app, episodeBottomAnchor, 'measure-commit-bottom');
    scheduleVirtualRender(app);
    scheduleEpisodeBottomAnchorRecheck(app, episodeBottomAnchor, 'measure-commit-bottom-raf');
  } else if (freezeNativeScroll) {
    recordSuppressedScrollStability(v, { phase: 'measure-commit', anchorType: 'measure', freezePass: nativeForwardMeasureFreeze.freeze ? READER_NATIVE_FORWARD_MEASURE_FREEZE_PASS : nativeBackwardMeasureFreeze.freeze ? READER_NATIVE_BACKWARD_MEASURE_FREEZE_PASS : READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS });
    scheduleVirtualRender(app);
  } else {
    v.scrollStabilityPass = READER_VIRTUAL_SCROLL_STABILITY_PASS;
    const unifiedMeasurePolicy = resolveUnifiedAppendRestorePolicy(app, v, reader, anchor, {
      phase: 'measure-commit',
      anchorType: 'measure',
      source: v?.lastAppendAnchorGate?.source || v?.lastScrollBufferAppendInertiaExtend?.source || '',
      direction: v?.lastAppendAnchorGate?.direction || v?.lastScrollBufferAppendInertiaExtend?.direction || v?.lastScrollBufferDirection || '',
      lastUserScrollSource: anchor?.lastUserScrollSourceAtCapture || v?.lastScrollBufferAppendInertiaExtend?.lastUserScrollSource || v?.lastUserScrollSource || ''
    });
    const correctionGuard = unifiedMeasurePolicy?.suppress ? null : resolveAppendCorrectionGuard(app, anchor, { phase: 'measure-commit', anchorType: 'measure' });
    const microDamp = unifiedMeasurePolicy?.suppress || correctionGuard?.suppress ? null : resolveAppendMicroCorrectionDamp(app, v, reader, anchor, { phase: 'measure-commit', anchorType: 'measure' });
    const upwardGuard = unifiedMeasurePolicy?.suppress || correctionGuard?.suppress || microDamp?.suppress ? null : resolveAppendUpwardCorrectionGuard(app, v, reader, anchor, { phase: 'measure-commit', anchorType: 'measure' });
    v.lastScrollStability = unifiedMeasurePolicy?.suppress
      ? { applied: false, reason: unifiedMeasurePolicy.reason, pass: READER_UNIFIED_APPEND_MEASURE_POLICY_PASS, rowId: unifiedMeasurePolicy.rowId || '', rowIndex: Number(unifiedMeasurePolicy.rowIndex) || -1, deltaPx: 0, suppressedBy: READER_UNIFIED_APPEND_RESTORE_POLICY_PASS }
      : correctionGuard?.suppress
        ? { applied: false, reason: correctionGuard.reason, pass: READER_APPEND_CORRECTION_GUARD_PASS, rowId: correctionGuard.rowId || '', rowIndex: Number(correctionGuard.rowIndex) || -1, deltaPx: Number(correctionGuard.deltaPx) || 0, suppressedBy: READER_APPEND_CORRECTION_GUARD_PASS }
        : microDamp?.suppress
          ? { applied: false, reason: microDamp.reason, pass: READER_APPEND_MICRO_CORRECTION_DAMP_PASS, rowId: microDamp.rowId || '', rowIndex: Number(microDamp.rowIndex) || -1, deltaPx: Number(microDamp.deltaPx) || 0, suppressedBy: READER_APPEND_MICRO_CORRECTION_DAMP_PASS }
          : upwardGuard?.suppress
            ? { applied: false, reason: upwardGuard.reason, pass: READER_APPEND_UPWARD_CORRECTION_GUARD_PASS, rowId: upwardGuard.rowId || '', rowIndex: Number(upwardGuard.rowIndex) || -1, deltaPx: Number(upwardGuard.deltaPx) || 0, suppressedBy: READER_APPEND_UPWARD_CORRECTION_GUARD_PASS }
            : applyVirtualScrollAnchorWithInertiaGuard(app, v, reader, anchor, { phase: 'measure-commit', anchorType: 'measure' });
    traceAnchorResult(app, v, reader, 'measure-commit', anchor, v.lastScrollStability, { anchorType: 'measure', bodyAnchorAdjusted: !!anchor?.bodyAnchorAdjusted });
    scheduleVirtualRender(app);
  }
  return true;
}




export function clearPendingSliderMeasureTarget(app, meta = {}) {
  const state = ensureVirtualState(app);
  const target = state.pendingSliderMeasureTarget || null;
  if (!target) return false;
  state.pendingSliderMeasureTarget = null;
  state.pendingSliderMeasureTries = 0;
  if (meta?.clearProgrammaticScroll === true) {
    state.sliderProgrammaticScrollUntil = 0;
    state.sliderProgrammaticScrollTop = null;
  }
  state.sliderStaleMeasureTargetClearPass = READER_SLIDER_STALE_MEASURE_TARGET_CLEAR_PASS;
  state.lastSliderStaleMeasureTargetClear = {
    pass: READER_SLIDER_STALE_MEASURE_TARGET_CLEAR_PASS,
    phase: String(meta?.phase || ''),
    reason: String(meta?.reason || 'pending slider measured target cleared before it can be applied stale'),
    chunk: Number(target.chunk) || 0,
    charIndex: Number.isFinite(Number(target.charIndex)) ? Number(target.charIndex) : null,
    clearedProgrammaticScroll: meta?.clearProgrammaticScroll === true,
    at: Date.now()
  };
  return true;
}

function applyPendingSliderMeasureTarget(app, v = null, meta = {}) {
  const state = v || ensureVirtualState(app);
  const target = state.pendingSliderMeasureTarget;
  if (!target) return false;
  const tries = Math.max(0, Number(state.pendingSliderMeasureTries) || 0);
  if (tries >= READER_SLIDER_MEASURE_CORRECTION_MAX_TRIES) {
    state.pendingSliderMeasureTarget = null;
    state.pendingSliderMeasureTries = 0;
    state.lastSliderMeasuredCharAnchor = { pass: READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS, applied: false, reason: 'maximum measured correction tries exhausted', tries, phase: String(meta?.phase || ''), at: Date.now() };
    return false;
  }
  const reader = app?.els?.reader || null;
  const beforeTop = Math.max(0, Number(reader?.scrollTop) || 0);
  state.pendingSliderMeasureTries = tries + 1;
  state.sliderMeasuredCharAnchorPass = READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS;
  scrollToVirtualTarget(app, target, { fromMeasure: true, sliderMeasureCorrection: true });
  const afterTop = Math.max(0, Number(reader?.scrollTop) || 0);
  state.pendingSliderMeasureTarget = null;
  state.pendingSliderMeasureTries = 0;
  state.lastSliderMeasuredCharAnchor = { pass: READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS, applied: true, done: true, tries: tries + 1, phase: String(meta?.phase || ''), chunk: Number(target.chunk) || 0, charIndex: Number.isFinite(Number(target.charIndex)) ? Number(target.charIndex) : null, beforeTop: Math.round(beforeTop), afterTop: Math.round(afterTop), deltaPx: Math.round(afterTop - beforeTop), reason: 'nav-slider char target is re-applied after measured row heights update; pendingScrollTarget/scrollIntoView is not used', at: Date.now() };
  return true;
}

export function scrollToVirtualTarget(app, target = {}, meta = {}) {
  const reader = app.els.reader;
  if (!reader) return;
  if(!meta.fromMeasure && selectChapterView(app.state.current,target,app.state.loadedChunks?.get(Number(target.chunk || app.state.current?.chunk)))) {
    app.readerPages?.cancel?.();
    const previousState = ensureVirtualState(app);
    previousState.pendingScrollTarget = null;
    previousState.pendingFocusTries = 0;
    // Native scrolling and its retained rows belong to the previous chapter.
    previousState.userScrollActiveUntil = 0;
    previousState.lastUserScrollSource = '';
    previousState.renderedStart = -1;
    previousState.renderedEnd = -1;
    if (app.state.readerSliderCoastThumbSettleTimer) {
      clearTimeout(app.state.readerSliderCoastThumbSettleTimer);
      app.state.readerSliderCoastThumbSettleTimer = 0;
    }
    clearPendingSliderMeasureTarget(app, { phase:'chapter-scope', reason:'chapter changed', clearProgrammaticScroll:true });
    rebuildVirtualRows(app,'chapter-scope');
    app.state.scrollSideEffects?.scheduleExtend?.();
  }
  const chapterEndTarget=target.source==='internal-chapter-jump' && target.align==='end' && !!activeChapterView(app.state.current);
  const address = resolveVirtualAddress(app, chapterEndTarget?{...target,charAnchor:true}:target);
  if (!address) return;
  if(!meta.fromMeasure&&app.readerPages?.ownsCommittedSpreadPosition?.())app.readerPages.cancel();
  if (target.searchIndex != null) {
    const vState = ensureVirtualState(app);
    vState.searchTargetResolutionPass = READER_SEARCH_TARGET_RESOLUTION_PASS;
    vState.lastSearchTargetResolution = { pass: READER_SEARCH_TARGET_RESOLUTION_PASS, chunk: Number(address.chunk) || 0, rowIndex: Number(address.rowIndex) || 0, charIndex: Number(address.charIndex) || 0, at: Date.now() };
  }
  const v = recalcVirtualLayout(app);
  const source = String(target.source || '');
  if (source === 'nav-slider') {
    v.userScrollActiveUntil = 0;
    v.lastUserScrollSource = 'programmatic-slider';
    v.sliderRatioScrollAnchorPass = READER_SLIDER_RATIO_SCROLL_ANCHOR_PASS;
  }
  const row = v.rows[address.rowIndex];
  const rowTop = v.prefix[address.rowIndex] || 0;
  const rowHeight = Math.max(1, v.heights[address.rowIndex] || getRowHeight(app, row));
  const viewport = Math.max(1, reader.clientHeight || 1);
  const pureRatioTarget = target.ratio != null && target.blockIndex == null && target.searchIndex == null && target.charIndex == null && target.globalBlockIndex == null;
  const directBlockScrollTarget = source === 'nav-slider' && target.directScroll === true && (target.globalBlockIndex != null || target.blockIndex != null);
  const chapter=activeChapterView(app.state.current);
  const chapterPosition=target.fileCharIndex ?? (chapter?.index.chunkBounds[Number(target.chunk || app.state.current?.chunk)-1]?.[0]+Number(target.charIndex));
  const chapterStartTarget=source==='internal-chapter-jump' && target.align==='start' && chapter && chapterPosition===chapter.start;
  let targetTop;
  if (chapterStartTarget) {
    targetTop=0;
    v.pendingScrollTarget=null;
    v.pendingFocusTries=0;
    markProgrammaticReaderScroll(app,{source:'internal-chapter-jump',scrollTop:0,durationMs:250});
  } else if (directBlockScrollTarget) {
    const terminalSliderTarget = target.sliderTerminal === true || Number(target.documentRatio) >= 0.999 || Number(target.ratio) >= 0.999;
    const alignOffset = VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX;
    const blockOffset = row?.type === 'body' ? estimateInRowOffset(row, address.charIndex, rowHeight) : 0;
    targetTop = terminalSliderTarget ? Math.max(0, (Number(v.totalHeight) || rowTop + rowHeight) - viewport) : rowTop + blockOffset - alignOffset;
    v.pendingScrollTarget = null;
    v.pendingFocusTries = 0;
    if (!meta.sliderMeasureCorrection && target.charAnchor === true) {
      v.pendingSliderMeasureTarget = { ...target, source: 'nav-slider', directScroll: true, charAnchor: true, sliderMeasuredCharAnchorPass: READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS };
      v.pendingSliderMeasureTries = 0;
    }
    v.sliderBlockDirectAnchorPass = READER_SLIDER_BLOCK_DIRECT_ANCHOR_PASS;
    v.navSliderAnchorOffsetTargetPass = READER_NAV_SLIDER_ANCHOR_OFFSET_TARGET_PASS;
    v.lastSliderBlockDirectAnchor = { pass: READER_SLIDER_BLOCK_DIRECT_ANCHOR_PASS, navSliderAnchorOffsetTargetPass: READER_NAV_SLIDER_ANCHOR_OFFSET_TARGET_PASS, measuredCharAnchorPass: READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS, fullFileCharProgressPass: READER_FULL_FILE_CHAR_PROGRESS_PASS, source, chunk: Number(address.chunk) || 0, blockIndex: Number(address.blockIndex) || 0, globalBlockIndex: Number(address.globalBlockIndex) || 0, charIndex: Number(address.charIndex) || 0, anchorOffsetPx: alignOffset, targetTop: Math.round(targetTop), pendingSliderMeasureTarget: !!v.pendingSliderMeasureTarget, terminalSliderTarget, reason: terminalSliderTarget ? 'slider terminal target uses measured virtual bottom and keeps char anchor correction pending' : 'slider manifest block target aligns the target char to the same viewport anchor used by progress measurement', at: Date.now() };
  } else if (pureRatioTarget) {
    const bounds = getChunkBounds(app, address.chunk);
    const ratio = clamp(target.ratio || 0, 0, 1);
    const chunkTop = bounds ? bounds.top : rowTop;
    const chunkHeight = bounds ? Math.max(1, bounds.height) : rowHeight;
    const ratioAnchorOffset = source === 'nav-slider' ? VIRTUAL_SCROLL_STABILITY_ANCHOR_OFFSET_PX : 0;
    targetTop = ratio >= 0.999
      ? Math.max(0, chunkTop + chunkHeight - viewport)
      : chunkTop + chunkHeight * ratio - ratioAnchorOffset;
    v.pendingScrollTarget = null;
    v.pendingFocusTries = 0;
    v.ratioScrollTargetPass = READER_RATIO_SCROLL_TARGET_PASS;
    v.lastRatioScrollTarget = {
      pass: READER_RATIO_SCROLL_TARGET_PASS,
      chunk: Number(address.chunk) || 0,
      ratio,
      source,
      targetTop: Math.round(targetTop),
      pendingTarget: false,
      reason: ratio >= 0.999 ? 'bottom ratio uses direct scroll without row scrollIntoView' : 'ratio target uses direct scroll without row scrollIntoView',
      at: Date.now()
    };
    if (source === 'nav-slider') {
      v.lastSliderRatioScrollAnchor = {
        pass: READER_SLIDER_RATIO_SCROLL_ANCHOR_PASS,
        source,
        chunk: Number(address.chunk) || 0,
        ratio,
        navSliderAnchorOffsetTargetPass: source === 'nav-slider' ? READER_NAV_SLIDER_ANCHOR_OFFSET_TARGET_PASS : '',
        anchorOffsetPx: source === 'nav-slider' ? ratioAnchorOffset : null,
        targetTop: Math.round(targetTop),
        pendingTarget: false,
        at: Date.now()
      };
    }
  } else {
    const blockOffset = row.type === 'body' ? estimateInRowOffset(row, address.charIndex, rowHeight) : 0;
    const align = target.align || (target.searchIndex != null ? 'center' : 'start');
    const alignOffset = align === 'center' ? viewport * 0.42 : 96;
    targetTop = rowTop + blockOffset - alignOffset;
    v.pendingScrollTarget = {
      ...address,
      ...(chapterEndTarget?{chapterEnd:true,source:target.source,charAnchor:true}:{}),
      query: target.query || app.state.search?.highlights?.query || '',
      matchLength: target.matchLength || app.state.search?.highlights?.matchLength || 0,
      align: target.align || 'center'
    };
    v.pendingFocusTries = meta.fromMeasure ? v.pendingFocusTries : 0;
  }
  const appliedTop = Math.max(0, Math.round(targetTop));
  reader.scrollTop = appliedTop;
  const initialTop = reader.scrollTop;
  if (source === 'nav-slider') {
    v.sliderProgrammaticScrollIsolationPass = READER_SLIDER_PROGRAMMATIC_SCROLL_ISOLATION_PASS;
    v.sliderProgrammaticScrollUntil = Date.now() + (meta.sliderMeasureCorrection ? 180 : 260);
    v.sliderProgrammaticScrollTop = appliedTop;
    v.lastSliderProgrammaticScrollIsolation = {
      pass: READER_SLIDER_PROGRAMMATIC_SCROLL_ISOLATION_PASS,
      active: true,
      phase: meta.sliderMeasureCorrection ? 'measure-correction-scroll' : 'initial-slider-scroll',
      scrollTop: appliedTop,
      reason: 'nav-slider scroll is isolated from native user-scroll side effects until the synthetic scroll event is consumed',
      at: Date.now()
    };
  }
  renderVirtual(app, { force: true });
  // On a fresh document the virtual spacers do not exist until this render.
  // The browser can clamp the first scroll to zero, leaving a distant text
  // anchor outside the rendered rows. Retry once after the range is mounted.
  if (initialTop + 1 < appliedTop) {
    const reachableTop = Math.max(0, Math.min(appliedTop, reader.scrollHeight - reader.clientHeight));
    if (reader.scrollTop + 1 < reachableTop) {
      reader.scrollTop = reachableTop;
      renderVirtual(app, { force: true });
    }
  }
}

function resolveVirtualAddress(app, target = {}) {
  const v = recalcVirtualLayout(app);
  return resolveVirtualAddressCore(v, Number(app.state.current?.chunk) || 1, target, {
    sliderCharTargetPass: READER_SLIDER_CHAR_TARGET_ANCHOR_PASS
  });
}

function scheduleResolvePendingTarget(app) {
  const v = ensureVirtualState(app);
  if (!v.pendingScrollTarget || v.pendingFocusRaf) return;
  v.pendingFocusRaf = window.requestAnimationFrame(() => {
    v.pendingFocusRaf = 0;
    resolvePendingTarget(app);
  });
}

function resolvePendingTarget(app) {
  const v = ensureVirtualState(app);
  const target = v.pendingScrollTarget;
  if (!target) return;
  v.pendingFocusTries += 1;
  const content = app.els.content;
  const reader = app.els.reader;
  const rowEl = target.rowId ? content?.querySelector(`[data-virtual-id="${cssEscape(target.rowId)}"]`) : null;
  if (target.chapterEnd && rowEl) {
    if(readerControlPrefs(app).readerReadingMode==='paged')app.readerPages?.alignEnd?.();
    else reader.scrollTop=Math.max(0,reader.scrollHeight-reader.clientHeight);
    v.pendingScrollTarget=null;v.pendingFocusTries=0;
    app.readerPages?.refresh?.();
    return;
  }
  const mark = content?.querySelector(`.${SEARCH_TARGET_CLASS}`);
  if (mark) {
    mark.scrollIntoView({ block: target.align || 'center', inline: 'nearest', behavior: 'auto' });
    v.pendingScrollTarget = null;
    v.pendingFocusTries = 0;
    return;
  }
  if (rowEl && target.query === '') {
    rowEl.scrollIntoView({ block: target.align || 'start', inline: 'nearest', behavior: 'auto' });
    v.pendingScrollTarget = null;
    v.pendingFocusTries = 0;
    return;
  }
  if (reader && v.pendingFocusTries < 8) {
    scheduleVirtualRender(app);
    scheduleResolvePendingTarget(app);
  } else {
    v.pendingScrollTarget = null;
    v.pendingFocusTries = 0;
  }
}

// v826: viewport/progress APIs moved to virtual-viewport-controller.mjs and re-exported below.

export function invalidateVirtualLayout(app) {
  const v = ensureVirtualState(app);
  v.measureCache.clear();
  v.renderedStart = -1;
  v.renderedEnd = -1;
  markVirtualLayoutDirty(v, 'invalidate-virtual-layout');
  recalcVirtualLayout(app);
  scheduleVirtualRender(app);
}

export function pruneVirtualMeasureCache(app) {
  return pruneVirtualMeasureCacheState(ensureVirtualState(app));
}

export function pruneVirtualRowElementPool(app,{afterRender=false}={}) {
  const comic=app.state.current?.novel?.isComic===true;
  const lowMemory=app.isMobileProfile===true||Number(globalThis.navigator?.deviceMemory||8)<=4;
  return pruneVirtualRowElementPoolState(ensureVirtualState(app), VIRTUAL_ROW_DOM_POOL_MAX, createRowElementPoolStats,comic&&afterRender?(lowMemory?8:16):Infinity,comic&&afterRender?(lowMemory?32:64)*1024**2:Infinity);
}
