import { createVelocityBufferStats } from './virtual-render-window.mjs';

export const READER_VIRTUAL_LAYOUT_STATE_MANAGER_PASS = 'v828-reader-virtual-layout-state-manager-pass';

const runtime = {
  contracts: null,
  rebuildVirtualRowIndexes: null,
  renderVirtual: null
};

export function configureVirtualLayoutStateManager(next = {}) {
  if (next && typeof next === 'object') Object.assign(runtime, next);
  return READER_VIRTUAL_LAYOUT_STATE_MANAGER_PASS;
}

function requireContracts() {
  if (!runtime.contracts || typeof runtime.contracts !== 'object') throw new Error('virtual layout state manager contracts are not configured');
  return runtime.contracts;
}

function requireRuntimeFunction(name) {
  const fn = runtime[name];
  if (typeof fn !== 'function') throw new Error(`virtual layout state manager runtime callback missing: ${name}`);
  return fn;
}

export function ensureVirtualStateCore(app) {
  const c = requireContracts();
  if (!app.state.readerVirtual) {
    app.state.readerVirtual = {
      rows: [],
      heights: [],
      prefix: [0],
      totalHeight: 0,
      renderedStart: -1,
      renderedEnd: -1,
      measureCache: new Map(),
      renderRaf: 0,
      measureRaf: 0,
      layoutRevision: 0,
      layoutComputedRevision: -1,
      layoutCacheHits: 0,
      layoutRecalcCount: 0,
      layoutDirtyReason: 'initial-state',
      virtualLayoutCachePass: c.READER_VIRTUAL_LAYOUT_CACHE_PASS,
      nativeLargeCorrectionGuardPass: c.READER_NATIVE_LARGE_CORRECTION_GUARD_PASS,
      lastNativeLargeCorrectionGuard: null,
      rowElementPool: new Map(),
      rowElementPoolClock: 0,
      rowElementPoolPass: c.READER_ROW_DOM_POOL_PASS,
      velocityBufferPass: c.READER_VELOCITY_BUFFER_PASS,
      velocityBufferStats: createVelocityBufferStats(),
      rowElementPoolStats: createRowElementPoolStatsCore(),
      rowMeasuredMarginHeightPass: c.READER_ROW_MEASURED_MARGIN_HEIGHT_PASS,
      lastRowMeasuredMarginHeight: null,
      pendingScrollTarget: null,
      pendingFocusRaf: 0,
      pendingFocusTries: 0,
      pendingSliderMeasureTarget: null,
      pendingSliderMeasureTries: 0,
      sliderMeasuredCharAnchorPass: c.READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS,
      lastSliderMeasuredCharAnchor: null,
      sliderProgrammaticScrollUntil: 0,
      sliderProgrammaticScrollTop: null,
      lastSliderProgrammaticScrollIsolation: null,
      sliderStaleMeasureTargetClearPass: c.READER_SLIDER_STALE_MEASURE_TARGET_CLEAR_PASS,
      lastSliderStaleMeasureTargetClear: null,
      programmaticScrollIsolationPass: c.READER_PROGRAMMATIC_SCROLL_ISOLATION_PASS,
      programmaticScrollUntil: 0,
      programmaticScrollTop: null,
      programmaticScrollSource: '',
      lastProgrammaticScrollIsolation: null,
      containedVisibleRowProgressPass: c.READER_CONTAINED_VISIBLE_ROW_PROGRESS_PASS,
      lastContainedVisibleRowProgress: null,
      extending: false,
      rowIndexById: new Map(),
      rowIndexByGlobalBlock: new Map(),
      rowIndexByChunkBlock: new Map(),
      rowIndexesByChunk: new Map(),
      bufferPass: c.READER_SCROLL_BUFFER_PASS,
      scrollStabilityPass: c.READER_VIRTUAL_SCROLL_STABILITY_PASS,
      multiFileBodyAnchorPass: c.READER_MULTI_FILE_BODY_ANCHOR_PASS,
      multiFileNativeExactAnchorPass: c.READER_MULTI_FILE_NATIVE_EXACT_ANCHOR_PASS,
      multiFileBottomAnchorNativeGuardPass: c.READER_MULTI_FILE_BOTTOM_ANCHOR_NATIVE_GUARD_PASS,
      multiFileNativeScrollSettleExactAnchorPass: c.READER_MULTI_FILE_NATIVE_SCROLL_SETTLE_EXACT_ANCHOR_PASS,
      lastMultiFileNativeScrollSettleExactAnchor: null,
      scrollSettleExactAnchorRestorePass: c.READER_SCROLL_SETTLE_EXACT_ANCHOR_RESTORE_PASS,
      lastScrollSettleExactAnchorRestore: null,
      sliderRatioScrollAnchorPass: c.READER_SLIDER_RATIO_SCROLL_ANCHOR_PASS,
      appendIncrementalIndexDeltaV466Pass: c.READER_APPEND_INCREMENTAL_INDEX_DELTA_V466_PASS,
      prunePrefixDeltaGuardPass: c.READER_PRUNE_PREFIX_DELTA_GUARD_PASS,
      lastPrunePrefixDeltaGuard: null,
      bodyAnchorInertiaRetainPass: c.READER_BODY_ANCHOR_INERTIA_RETAIN_PASS,
      inertiaFixtureExpansionPass: c.READER_INERTIA_FIXTURE_EXPANSION_PASS,
      anchorTracePass: c.READER_ANCHOR_TRACE_EXPORT_PASS,
      anchorTraceLowOverheadPass: c.READER_ANCHOR_TRACE_LOW_OVERHEAD_PASS,
      anchorTrace: [],
      anchorTraceSequence: 0,
      anchorTraceStats: { pushed: 0, dropped: 0, maxEvents: c.READER_ANCHOR_TRACE_LIMIT },
      lastAnchorTraceEvent: null,
      lastScrollStability: null,
      userScrollActiveUntil: 0,
      lastUserScrollSource: '',
      measureIdleTimer: 0,
      measureDeferralCount: 0,
      renderReuseCount: 0,
      lastRenderReuse: null,
      renderWindowAnchorPass: c.READER_RENDER_WINDOW_ANCHOR_PASS,
      lastRenderWindowStability: null,
      activeRenderWindowPinPass: c.READER_ACTIVE_RENDER_WINDOW_PIN_PASS,
      lastActiveRenderWindowPin: null,
      activeRenderWindowIdleTimer: 0,
      activeRenderWindowIdleCompacting: false,
      lastRenderScrollTop: 0,
      scrollInputDiagnosticsPass: c.READER_SCROLL_INPUT_DIAGNOSTICS_PASS,
      scrollInputStats: createScrollInputStatsCore(),
      scrollCoastChunkWindowPass: '',
      lastScrollCoastChunkWindow: null,
      lastScrollCoastPrune: null,
      scrollCoastPruneTimer: 0,
      prependAnchorPreservePass: c.READER_PREPEND_ANCHOR_PRESERVE_PASS,
      lastPrependScrollStability: null,
      prependAnchorRecheckRaf: 0,
      prependAnchorGatedPass: c.READER_PREPEND_ANCHOR_GATED_PASS,
      lastPrependAnchorGate: null,
      prependFileCharAnchorPass: c.READER_PREPEND_FILE_CHAR_ANCHOR_PASS,
      lastPrependFileCharAnchorCapture: null,
      lastPrependFileCharAnchorRestore: null,
      lastPrependAnchorRestoredAt: 0,
      prependSeamScrollTopDiagnosticPass: c.READER_PREPEND_SEAM_SCROLLTOP_DIAGNOSTIC_PASS,
      lastPrependSeamScrollTopDiagnostic: null,
      nativeBackwardMeasureFreezePass: c.READER_NATIVE_BACKWARD_MEASURE_FREEZE_PASS,
      lastNativeBackwardMeasureFreeze: null,
      appendAnchorGatedPass: c.READER_APPEND_ANCHOR_GATED_PASS,
      lastAppendAnchorGate: null,
      appendIncrementalLayoutPass: c.READER_APPEND_INCREMENTAL_LAYOUT_PASS,
      appendIncrementalIndexDeltaPass: c.READER_APPEND_INCREMENTAL_INDEX_DELTA_PASS,
      lastAppendIncrementalIndexDelta: null,
      lastAppendIncrementalLayout: null,
      scrollSettleCompactionPass: c.READER_SCROLL_SETTLE_COMPACTION_PASS,
      lastScrollSettleCompaction: null,
      activeRenderPatchPass: c.READER_ACTIVE_RENDER_PATCH_PASS,
      lastActiveRenderPatch: null,
      scrollSettleNativeFreezePass: c.READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS,
      lastScrollSettleNativeFreeze: null,
      scrollAppendRenderDeferPass: c.READER_SCROLL_APPEND_RENDER_DEFER_PASS,
      lastScrollAppendRenderDefer: null,
      appendDeferredSpacerSyncPass: c.READER_APPEND_DEFERRED_SPACER_SYNC_PASS,
      lastAppendDeferredSpacerSync: null,
      appendSeamRenderPass: c.READER_APPEND_SEAM_RENDER_PASS,
      lastAppendSeamRender: null,
      appendUpwardCorrectionGuardPass: c.READER_APPEND_UPWARD_CORRECTION_GUARD_PASS,
      lastAppendUpwardCorrectionGuard: null,
      appendCorrectionGuardPass: c.READER_APPEND_CORRECTION_GUARD_PASS,
      lastAppendCorrectionGuard: null,
      multiEpisodeAppendAnchorPass: c.READER_MULTI_EPISODE_APPEND_ANCHOR_PASS,
      appendMeasureAnchorPass: c.READER_APPEND_MEASURE_ANCHOR_PASS,
      bottomProgressClampPass: c.READER_BOTTOM_PROGRESS_CLAMP_PASS,
      episodeBottomAnchorPass: c.READER_EPISODE_BOTTOM_ANCHOR_PASS,
      lastEpisodeBottomAnchor: null,
      episodeBottomAnchorRecheckRaf: 0,
      scrollBufferPatchAnchorPass: c.READER_SCROLL_BUFFER_PATCH_ANCHOR_PASS,
      lastScrollBufferPatchAnchor: null,
      lastAppendAnchorRestoredAt: 0,
      lastAppendMeasureAnchorBypass: null,
      pruneExactAnchorPass: c.READER_PRUNE_EXACT_ANCHOR_PASS,
      lastPruneExactAnchor: null,
      activeLeadingRetainPass: c.READER_ACTIVE_LEADING_RETAIN_PASS,
      lastActiveLeadingRetain: null,
      settledMeasureFlushPass: c.READER_SETTLED_MEASURE_FLUSH_PASS,
      lastSettledMeasureFlush: null,
      trustedBottomProgressPass: c.READER_TRUSTED_BOTTOM_PROGRESS_PASS,
      lastTrustedBottomProgress: null,
      smallEpisodeChunkBoundaryPass: c.READER_SMALL_EPISODE_CHUNK_BOUNDARY_PASS,
      appendSeamAnchorCorrectionPass: c.READER_APPEND_SEAM_ANCHOR_CORRECTION_PASS,
      lastAppendSeamAnchorCorrection: null,
      appendSeamNativeScrollRetainPass: c.READER_APPEND_SEAM_NATIVE_SCROLL_RETAIN_PASS,
      appendSeamChunkWindowSourcePass: c.READER_APPEND_SEAM_CHUNK_WINDOW_SOURCE_PASS,
      nativeForwardScrollRetainPass: c.READER_NATIVE_FORWARD_SCROLL_RETAIN_PASS,
      lastNativeForwardScrollRetain: null,
      scrollAppendChunkWindowDeferPass: c.READER_SCROLL_APPEND_CHUNK_WINDOW_DEFER_PASS,
      activeForwardRenderAnchorSuppressPass: c.READER_ACTIVE_FORWARD_RENDER_ANCHOR_SUPPRESS_PASS,
      nativeForwardSeamTransitLockPass: c.READER_NATIVE_FORWARD_SEAM_TRANSIT_LOCK_PASS,
      lastNativeForwardSeamTransitLock: null,
      seamTransitMeasureDeferPass: c.READER_SEAM_TRANSIT_MEASURE_DEFER_PASS,
      nativeForwardSeamRenderHoldPass: c.READER_NATIVE_FORWARD_SEAM_RENDER_HOLD_PASS,
      lastNativeForwardSeamRenderHold: null,
      lastSeamTransitMeasureDefer: null,
      lastAppendSeamNativeScrollRetain: null,
      scrollBufferAppendInertiaExtendPass: c.READER_SCROLL_BUFFER_APPEND_INERTIA_EXTEND_PASS,
      lastScrollBufferAppendInertiaExtend: null,
      appendMicroCorrectionDampPass: c.READER_APPEND_MICRO_CORRECTION_DAMP_PASS,
      lastAppendMicroCorrectionDamp: null,
      ipadScrollCoastRetainPass: c.READER_IPAD_SCROLL_COAST_RETAIN_PASS,
      ipadTouchNativeScrollAnchorPass: c.READER_IPAD_TOUCH_NATIVE_SCROLL_ANCHOR_PASS,
      lastIpadTouchNativeScrollAnchor: null,
      lastIpadScrollCoastRetain: null
    };
  }
  if (app.els.reader && !app.els.reader.classList.contains('reader-virtualized')) app.els.reader.classList.add('reader-virtualized');
  if (app.els.content && !app.els.content.classList.contains('reader-virtual-content')) app.els.content.classList.add('reader-virtual-content');
  return app.state.readerVirtual;
}


export function createScrollInputStatsCore() {
  const c = requireContracts();
  return {
    pass: c.READER_SCROLL_INPUT_DIAGNOSTICS_PASS,
    total: 0,
    bySource: {},
    lastSource: '',
    lastDurationMs: 0,
    lastMarkedAt: 0,
    lastActiveUntil: 0
  };
}


export function createRowElementPoolStatsCore() {
  const c = requireContracts();
  return {
    pass: c.READER_ROW_DOM_POOL_PASS,
    created: 0,
    reused: 0,
    updated: 0,
    evicted: 0,
    pruned: 0,
    lastRenderReused: 0,
    lastRenderCreated: 0,
    lastRenderUpdated: 0
  };
}


export function resetRowElementPoolStatsCore(v) {
  v.rowElementPoolStats = createRowElementPoolStatsCore();
}


export function markVirtualLayoutDirtyCore(v, reason = 'layout-mutation') {
  if (!v) return 0;
  v.layoutRevision = Math.max(0, Number(v.layoutRevision) || 0) + 1;
  v.layoutDirtyReason = String(reason || 'layout-mutation');
  return v.layoutRevision;
}


export function markVirtualLayoutSynchronizedCore(v, reason = 'incremental-layout') {
  const revision = markVirtualLayoutDirtyCore(v, reason);
  v.layoutComputedRevision = revision;
  return revision;
}


export function resetVirtualDocumentCore(app, { clearMeasures = false } = {}) {
  const c = requireContracts();
  const v = ensureVirtualStateCore(app);
  v.rows = [];
  v.heights = [];
  requireRuntimeFunction('rebuildVirtualRowIndexes')(v);
  v.prefix = [0];
  v.totalHeight = 0;
  v.renderedStart = -1;
  v.renderedEnd = -1;
  v.pendingScrollTarget = null;
  v.pendingSliderMeasureTarget = null;
  v.pendingSliderMeasureTries = 0;
  v.sliderProgrammaticScrollUntil = 0;
  v.sliderProgrammaticScrollTop = null;
  v.programmaticScrollUntil = 0;
  v.programmaticScrollTop = null;
  v.programmaticScrollSource = '';
  v.extending = false;
  if (clearMeasures) v.measureCache.clear();
  if (v.rowElementPool instanceof Map) v.rowElementPool.clear();
  v.rowElementPoolClock = 0;
  v.velocityBufferPass = c.READER_VELOCITY_BUFFER_PASS;
  v.velocityBufferStats = createVelocityBufferStats();
  v.lastScrollBufferVelocityPxMs = 0;
  v.scrollStabilityPass = c.READER_VIRTUAL_SCROLL_STABILITY_PASS;
  v.multiFileBodyAnchorPass = c.READER_MULTI_FILE_BODY_ANCHOR_PASS;
  v.multiFileNativeExactAnchorPass = c.READER_MULTI_FILE_NATIVE_EXACT_ANCHOR_PASS;
  v.multiFileBottomAnchorNativeGuardPass = c.READER_MULTI_FILE_BOTTOM_ANCHOR_NATIVE_GUARD_PASS;
  v.multiFileNativeScrollSettleExactAnchorPass = c.READER_MULTI_FILE_NATIVE_SCROLL_SETTLE_EXACT_ANCHOR_PASS;
  v.scrollSettleExactAnchorRestorePass = c.READER_SCROLL_SETTLE_EXACT_ANCHOR_RESTORE_PASS;
  v.lastScrollSettleExactAnchorRestore = null;
  v.lastMultiFileNativeExactAnchor = null;
  v.lastMultiFileBottomAnchorNativeGuard = null;
  v.lastMultiFileNativeScrollSettleExactAnchor = null;
  v.bodyAnchorInertiaRetainPass = c.READER_BODY_ANCHOR_INERTIA_RETAIN_PASS;
  v.lastBodyAnchorInertiaRetain = null;
  v.anchorTracePass = c.READER_ANCHOR_TRACE_EXPORT_PASS;
  v.anchorTraceLowOverheadPass = c.READER_ANCHOR_TRACE_LOW_OVERHEAD_PASS;
  v.anchorTrace = [];
  v.anchorTraceSequence = 0;
  v.anchorTraceStats = { pushed: 0, dropped: 0, maxEvents: c.READER_ANCHOR_TRACE_LIMIT };
  v.lastAnchorTraceEvent = null;
  v.lastScrollStability = null;
  v.userScrollActiveUntil = 0;
  v.lastUserScrollSource = '';
  v.measureDeferralCount = 0;
  v.renderReuseCount = 0;
  v.lastRenderReuse = null;
  v.renderWindowAnchorPass = c.READER_RENDER_WINDOW_ANCHOR_PASS;
  v.lastRenderWindowStability = null;
  v.activeRenderWindowPinPass = c.READER_ACTIVE_RENDER_WINDOW_PIN_PASS;
  v.lastActiveRenderWindowPin = null;
  v.activeRenderWindowIdleCompacting = false;
  v.lastRenderScrollTop = 0;
  v.scrollInputDiagnosticsPass = c.READER_SCROLL_INPUT_DIAGNOSTICS_PASS;
  v.scrollInputStats = createScrollInputStatsCore();
  v.scrollCoastChunkWindowPass = '';
  v.lastScrollCoastChunkWindow = null;
  v.lastScrollCoastPrune = null;
  v.prependAnchorPreservePass = c.READER_PREPEND_ANCHOR_PRESERVE_PASS;
  v.lastPrependScrollStability = null;
  v.prependAnchorGatedPass = c.READER_PREPEND_ANCHOR_GATED_PASS;
  v.lastPrependAnchorGate = null;
  v.prependSeamScrollTopDiagnosticPass = c.READER_PREPEND_SEAM_SCROLLTOP_DIAGNOSTIC_PASS;
  v.lastPrependSeamScrollTopDiagnostic = null;
  v.appendAnchorGatedPass = c.READER_APPEND_ANCHOR_GATED_PASS;
  v.lastAppendAnchorGate = null;
  v.appendIncrementalLayoutPass = c.READER_APPEND_INCREMENTAL_LAYOUT_PASS;
  v.appendIncrementalIndexDeltaPass = c.READER_APPEND_INCREMENTAL_INDEX_DELTA_PASS;
  v.appendIncrementalIndexDeltaV466Pass = c.READER_APPEND_INCREMENTAL_INDEX_DELTA_V466_PASS;
  v.lastAppendIncrementalIndexDelta = null;
  v.prunePrefixDeltaGuardPass = c.READER_PRUNE_PREFIX_DELTA_GUARD_PASS;
  v.lastPrunePrefixDeltaGuard = null;
  v.lastAppendIncrementalLayout = null;
  v.scrollSettleCompactionPass = c.READER_SCROLL_SETTLE_COMPACTION_PASS;
  v.lastScrollSettleCompaction = null;
  v.activeRenderPatchPass = c.READER_ACTIVE_RENDER_PATCH_PASS;
  v.lastActiveRenderPatch = null;
  v.scrollSettleNativeFreezePass = c.READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS;
  v.lastScrollSettleNativeFreeze = null;
  v.nativeForwardScrollRetainPass = c.READER_NATIVE_FORWARD_SCROLL_RETAIN_PASS;
  v.lastNativeForwardScrollRetain = null;
  v.scrollAppendRenderDeferPass = c.READER_SCROLL_APPEND_RENDER_DEFER_PASS;
  v.scrollAppendChunkWindowDeferPass = c.READER_SCROLL_APPEND_CHUNK_WINDOW_DEFER_PASS;
  v.lastScrollAppendRenderDefer = null;
  v.activeForwardRenderAnchorSuppressPass = c.READER_ACTIVE_FORWARD_RENDER_ANCHOR_SUPPRESS_PASS;
  v.nativeForwardSeamTransitLockPass = c.READER_NATIVE_FORWARD_SEAM_TRANSIT_LOCK_PASS;
  v.lastNativeForwardSeamTransitLock = null;
  v.seamTransitMeasureDeferPass = c.READER_SEAM_TRANSIT_MEASURE_DEFER_PASS;
  v.nativeForwardSeamRenderHoldPass = c.READER_NATIVE_FORWARD_SEAM_RENDER_HOLD_PASS;
  v.lastNativeForwardSeamRenderHold = null;
  v.lastSeamTransitMeasureDefer = null;
  v.appendDeferredSpacerSyncPass = c.READER_APPEND_DEFERRED_SPACER_SYNC_PASS;
  v.lastAppendDeferredSpacerSync = null;
  v.appendSeamRenderPass = c.READER_APPEND_SEAM_RENDER_PASS;
  v.lastAppendSeamRender = null;
  v.smallEpisodeChunkBoundaryPass = c.READER_SMALL_EPISODE_CHUNK_BOUNDARY_PASS;
  v.appendSeamAnchorCorrectionPass = c.READER_APPEND_SEAM_ANCHOR_CORRECTION_PASS;
  v.lastAppendSeamAnchorCorrection = null;
  v.appendSeamNativeScrollRetainPass = c.READER_APPEND_SEAM_NATIVE_SCROLL_RETAIN_PASS;
  v.appendSeamChunkWindowSourcePass = c.READER_APPEND_SEAM_CHUNK_WINDOW_SOURCE_PASS;
  v.scrollBufferAppendInertiaExtendPass = c.READER_SCROLL_BUFFER_APPEND_INERTIA_EXTEND_PASS;
  v.lastScrollBufferAppendInertiaExtend = null;
  v.appendMicroCorrectionDampPass = c.READER_APPEND_MICRO_CORRECTION_DAMP_PASS;
  v.lastAppendMicroCorrectionDamp = null;
  v.ipadTouchNativeScrollAnchorPass = c.READER_IPAD_TOUCH_NATIVE_SCROLL_ANCHOR_PASS;
  v.lastIpadTouchNativeScrollAnchor = null;
  v.lastAppendSeamNativeScrollRetain = null;
  v.multiFileGuardCleanupPass = c.READER_MULTI_FILE_GUARD_CLEANUP_PASS;
  v.lastMultiFileGuardCleanup = null;
  v.appendUpwardCorrectionGuardPass = c.READER_APPEND_UPWARD_CORRECTION_GUARD_PASS;
  v.lastAppendUpwardCorrectionGuard = null;
  v.lastAppendCorrectionGuard = null;
  v.multiEpisodeAppendAnchorPass = c.READER_MULTI_EPISODE_APPEND_ANCHOR_PASS;
  v.appendMeasureAnchorPass = c.READER_APPEND_MEASURE_ANCHOR_PASS;
  v.scrollBufferPatchAnchorPass = c.READER_SCROLL_BUFFER_PATCH_ANCHOR_PASS;
  v.lastScrollBufferPatchAnchor = null;
  v.ratioScrollTargetPass = c.READER_RATIO_SCROLL_TARGET_PASS;
  v.lastRatioScrollTarget = null;
  v.lastAppendAnchorRestoredAt = 0;
  v.lastAppendMeasureAnchorBypass = null;
  v.pruneExactAnchorPass = c.READER_PRUNE_EXACT_ANCHOR_PASS;
  v.lastPruneExactAnchor = null;
  resetRowElementPoolStatsCore(v);
  window.cancelAnimationFrame(v.renderRaf);
  window.cancelAnimationFrame(v.measureRaf);
  window.cancelAnimationFrame(v.pendingFocusRaf);
  window.cancelAnimationFrame(v.appendAnchorRecheckRaf || 0);
  window.cancelAnimationFrame(v.prependAnchorRecheckRaf || 0);
  window.cancelAnimationFrame(v.renderWindowAnchorRecheckRaf || 0);
  window.cancelAnimationFrame(v.episodeBottomAnchorRecheckRaf || 0);
  window.clearTimeout(v.measureIdleTimer || 0);
  window.clearTimeout(v.activeRenderWindowIdleTimer || 0);
  window.clearTimeout(v.scrollCoastPruneTimer || 0);
  v.renderRaf = 0;
  v.measureRaf = 0;
  v.measureIdleTimer = 0;
  v.measureIdleTimerDeadline = 0;
  v.measureIdleTimerArmedAt = 0;
  v.activeRenderWindowIdleTimer = 0;
  v.activeRenderWindowIdleTimerDeadline = 0;
  v.activeRenderWindowIdleTimerArmedAt = 0;
  v.scrollCoastPruneTimer = 0;
  v.pagePruneDeferred = false;
  v.pendingFocusRaf = 0;
  v.appendAnchorRecheckRaf = 0;
  v.prependAnchorRecheckRaf = 0;
  v.renderWindowAnchorRecheckRaf = 0;
  v.episodeBottomAnchorRecheckRaf = 0;
  v.pendingFocusTries = 0;
  markVirtualLayoutSynchronizedCore(v, 'reset-virtual-document');
  requireRuntimeFunction('renderVirtual')(app, { force: true });
}

