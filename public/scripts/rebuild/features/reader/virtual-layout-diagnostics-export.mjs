import { VIRTUAL_RENDER_WINDOW_POLICY, createVelocityBufferStats } from './virtual-render-window.mjs';
import { READER_ANCHOR_TRACE_LIMIT } from './virtual-anchor-trace.mjs';
import { buildVirtualLayoutDiagnosticsBoundary } from './virtual-layout-diagnostics.mjs';

export const READER_VIRTUAL_LAYOUT_DIAGNOSTICS_EXPORT_SPLIT_PASS = 'v793-reader-virtual-layout-diagnostics-export-split-pass';

const DIAGNOSTIC_CONSTANTS = Object.freeze({
  scrollBufferPass:'v147-reader-scroll-buffer-pass',
  velocityBufferPass:'v149-reader-velocity-buffer-pass',
  rowDomPoolPass:'v148-reader-row-dom-pool-pass',
  searchTargetResolutionPass:'v151-reader-search-target-resolution-pass',
  scrollStabilityPass:'v239-reader-virtual-scroll-stability-pass',
  multiFileBodyAnchorPass:'v443-reader-multi-file-body-anchor-pass',
  multiFileNativeExactAnchorPass:'v458-reader-multi-file-native-exact-anchor-pass',
  multiFileBottomAnchorNativeGuardPass:'v458-reader-multi-file-bottom-anchor-native-guard-pass',
  multiFileNativeScrollSettleExactAnchorPass:'v461-reader-multi-file-native-scroll-settle-exact-anchor-pass',
  scrollSettleExactAnchorRestorePass:'v463-reader-scroll-settle-exact-anchor-restore-pass',
  bodyAnchorInertiaRetainPass:'v445-reader-body-anchor-inertia-retain-pass',
  inertiaFixtureExpansionPass:'v446-reader-inertia-fixture-expansion-pass',
  anchorTracePass:'v444-reader-anchor-trace-export-pass',
  anchorTraceLowOverheadPass:'v450-reader-anchor-trace-low-overhead-pass',
  anchorTraceLimit:READER_ANCHOR_TRACE_LIMIT,
  ...VIRTUAL_RENDER_WINDOW_POLICY,
  maxRenderedRows:180,
  rowElementPoolMax:300,
  scrollActiveGraceMs:240,
  measureIdleGraceMs:180,
  rowMeasuredMarginHeightPass:'v519-reader-row-measured-margin-height-pass',
  scrollInputDiagnosticsPass:'v241-reader-scroll-input-diagnostics-pass',
  renderWindowAnchorPass:'v278-reader-render-window-anchor-pass',
  scrollSettleCompactionPass:'v288-reader-scroll-settle-compaction-pass',
  activeRenderPatchPass:'v289-reader-active-render-window-patch-pass',
  scrollSettleNativeFreezePass:'v290-reader-scroll-settle-native-freeze-pass',
  actualBottomProgressTrustPass:'v520-reader-actual-bottom-progress-trust-pass',
  lastActualBottomProgressTrust:null,
  multiFileGuardCleanupPass:'v522-reader-multi-file-guard-cleanup-pass',
  lastMultiFileGuardCleanup:null,
  nativeForwardScrollRetainPass:'v430-reader-native-forward-scroll-retain-pass',
  scrollAppendChunkWindowDeferPass:'v430-reader-scroll-append-chunk-window-defer-pass',
  activeForwardRenderAnchorSuppressPass:'v430-reader-active-forward-render-anchor-suppress-pass',
  nativeForwardSeamTransitLockPass:'v431-reader-native-forward-seam-transit-lock-pass',
  nativeForwardSeamRenderHoldPass:'v432-reader-native-forward-seam-render-hold-pass',
  seamTransitMeasureDeferPass:'v431-reader-seam-transit-measure-defer-pass',
  safeAreaBodyRowProgressPass:'v446-safe-area-body-row-progress-pass',
  progressStableWithoutManifestPass:'v447-reader-progress-stable-without-manifest-pass',
  progressPhaseReportPass:'v448-reader-progress-phase-report-pass',
  manifestAdoptionGuardPass:'v448-reader-manifest-adoption-guard-pass',
  appendSeam7085FixturePass:'v448-reader-append-seam-70-85-fixture-pass',
  scrollBufferAppendInertiaExtendPass:'v449-reader-scroll-buffer-append-inertia-extend-pass',
  appendMicroCorrectionDampPass:'v449-reader-append-micro-correction-damp-pass',
  ipadScrollCoastRetainPass:'v451-reader-ipad-scroll-coast-retain-pass',
  ipadTouchNativeScrollAnchorPass:'v454-reader-ipad-touch-native-scroll-anchor-pass',
  bufferAppendCurrentChunkRetainPass:'v447-reader-buffer-append-current-chunk-retain-pass',
  manifestBlockFallbackProgressPass:'v481-reader-manifest-block-fallback-progress-pass',
  episodeBottomAnchorStrictGatePass:'v481-reader-episode-bottom-anchor-strict-gate-pass',
  appendSeamProgressDiagnosticPass:'v484-reader-append-seam-progress-diagnostic-pass',
  appendSeamScrollTopDiagnosticPass:'v481-reader-append-seam-scrolltop-diagnostic-pass',
  prependSeamScrollTopDiagnosticPass:'v487-reader-prepend-seam-scrolltop-diagnostic-pass',
  nativeForwardMeasureFreezePass:'v483-reader-native-forward-measure-freeze-pass',
  nativeBackwardMeasureFreezePass:'v485-reader-native-backward-measure-freeze-pass'
});

function createRowElementPoolStats() {
  return { pass:DIAGNOSTIC_CONSTANTS.rowDomPoolPass, created:0, reused:0, updated:0, evicted:0, pruned:0, lastRenderReused:0, lastRenderCreated:0, lastRenderUpdated:0 };
}

export function getVirtualLayoutDiagnosticsExport(app) {
  return buildVirtualLayoutDiagnosticsBoundary({
    app,
    v:app?.state?.readerVirtual || null,
    content:app?.els?.content || null,
    reader:app?.els?.reader || null,
    constants:DIAGNOSTIC_CONSTANTS,
    createVelocityBufferStats,
    createRowElementPoolStats
  });
}

export function getVirtualLayoutDiagnosticsExportContract() {
  return { pass:READER_VIRTUAL_LAYOUT_DIAGNOSTICS_EXPORT_SPLIT_PASS, ...DIAGNOSTIC_CONSTANTS };
}
