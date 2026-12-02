export const READER_VIRTUAL_VIEWPORT_PROGRESS_DIAGNOSTICS_MODULE_PASS = 'v809-reader-viewport-progress-diagnostics-module-pass';
export const READER_FULL_FILE_VISIBLE_ROW_MEASURED_PROGRESS_PASS = 'v476-reader-full-file-visible-row-measured-progress-pass';
export const READER_CONTAINED_VISIBLE_ROW_PROGRESS_PASS = 'v477-reader-contained-visible-row-progress-pass';
export const READER_SLIDER_PROGRAMMATIC_SCROLL_ISOLATION_PASS = 'v477-reader-slider-programmatic-scroll-isolation-pass';
export const READER_PROGRAMMATIC_SCROLL_ISOLATION_PASS = 'v479-reader-programmatic-scroll-isolation-pass';
export const READER_APPEND_SEAM_PROGRESS_DIAGNOSTIC_PASS = 'v484-reader-append-seam-progress-diagnostic-pass';
export const READER_SAFE_AREA_BODY_ROW_PROGRESS_PASS = 'v446-safe-area-body-row-progress-pass';
export const READER_PROGRESS_STABLE_WITHOUT_MANIFEST_PASS = 'v447-reader-progress-stable-without-manifest-pass';
export const READER_PROGRESS_PHASE_REPORT_PASS = 'v448-reader-progress-phase-report-pass';
export const READER_APPEND_SEAM_70_85_FIXTURE_PASS = 'v448-reader-append-seam-70-85-fixture-pass';
export const READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS = 'v484-reader-file-char-viewport-progress-pass';

export function resolveRenderedBodyRowInfoAtAnchorCore(app, fallbackRowInfo = null, state = null, anchorOffsetPx = 36) {
  if (!state) return fallbackRowInfo;
  const reader = app?.els?.reader || null;
  const content = app?.els?.content || null;
  if (!reader || !content || !state?.rows?.length) return fallbackRowInfo;
  let readerRect = null;
  try { readerRect = reader.getBoundingClientRect?.(); } catch {}
  if (!readerRect) return fallbackRowInfo;
  const anchorClientY = Number(readerRect.top || 0) + Math.max(0, Number(anchorOffsetPx) || 0);
  let best = null;
  try {
    content.querySelectorAll?.('.reader-vrow-body[data-virtual-id]')?.forEach?.(el => {
      const id = String(el?.dataset?.virtualId || '');
      if (!id) return;
      const index = state.rowIndexById instanceof Map ? state.rowIndexById.get(id) : -1;
      if (!Number.isFinite(Number(index)) || Number(index) < 0) return;
      const row = state.rows[Number(index)];
      if (!row || row.type !== 'body') return;
      let rect = null;
      try { rect = el.getBoundingClientRect?.(); } catch {}
      const height = Math.max(0, Number(rect?.height) || 0);
      if (!rect || height <= 0) return;
      const topClient = Number(rect.top) || 0;
      const bottomClient = Number(rect.bottom) || topClient + height;
      const contains = anchorClientY >= topClient && anchorClientY <= bottomClient;
      if (!contains) return;
      const scrollTop = Math.max(0, Number(reader.scrollTop) || 0);
      const top = scrollTop + topClient - Number(readerRect.top || 0);
      best = { row, index:Number(index), top, bottom:top + height, measured:true, contains:true, distance:0, height };
    });
  } catch {}
  if (!best) {
    state.containedVisibleRowProgressPass = READER_CONTAINED_VISIBLE_ROW_PROGRESS_PASS;
    state.lastContainedVisibleRowProgress = {
      pass:READER_CONTAINED_VISIBLE_ROW_PROGRESS_PASS,
      applied:false,
      fallbackRowId:fallbackRowInfo?.row?.id || '',
      reason:'rendered-row progress is limited to a row that actually contains the reader anchor; nearest-row fallback is disabled to avoid progress jumps',
      at:Date.now()
    };
    return fallbackRowInfo;
  }
  state.fullFileVisibleRowMeasuredProgressPass = READER_FULL_FILE_VISIBLE_ROW_MEASURED_PROGRESS_PASS;
  state.containedVisibleRowProgressPass = READER_CONTAINED_VISIBLE_ROW_PROGRESS_PASS;
  state.lastContainedVisibleRowProgress = {
    pass:READER_CONTAINED_VISIBLE_ROW_PROGRESS_PASS,
    applied:true,
    rowId:best.row?.id || '',
    chunk:Number(best.row?.chunk) || 0,
    blockIndex:Number(best.row?.blockIndex) || 0,
    containsAnchor:true,
    measuredHeight:Math.round(Number(best.height) || Math.max(1, best.bottom - best.top)),
    fallbackRowId:fallbackRowInfo?.row?.id || '',
    reason:'progress may use actual rendered body row bounds only while a programmatic slider seek is settling and only when the row contains the reader anchor',
    at:Date.now()
  };
  state.lastFullFileVisibleRowMeasuredProgress = {
    pass:READER_FULL_FILE_VISIBLE_ROW_MEASURED_PROGRESS_PASS,
    containedPass:READER_CONTAINED_VISIBLE_ROW_PROGRESS_PASS,
    rowId:best.row?.id || '',
    chunk:Number(best.row?.chunk) || 0,
    blockIndex:Number(best.row?.blockIndex) || 0,
    containsAnchor:true,
    distancePx:0,
    measuredHeight:Math.round(Number(best.height) || Math.max(1, best.bottom - best.top)),
    fallbackRowId:fallbackRowInfo?.row?.id || '',
    reason:'progress uses actual rendered body row bounds only for contained slider-settle rows; no measureCache write is performed from progress reads',
    at:Date.now()
  };
  return best;
}

export function recordSafeAreaBodyRowProgress(state, rowInfo, progressRowInfo, ratio) {
  if (!state) return null;
  state.safeAreaBodyRowProgressPass = READER_SAFE_AREA_BODY_ROW_PROGRESS_PASS;
  state.lastSafeAreaBodyRowProgress = {
    pass:READER_SAFE_AREA_BODY_ROW_PROGRESS_PASS,
    capturedRowId:rowInfo?.row?.id || '', capturedRowType:rowInfo?.row?.type || '',
    rowId:progressRowInfo?.row?.id || '', rowType:progressRowInfo?.row?.type || '',
    chunk:Number(progressRowInfo?.row?.chunk) || Number(rowInfo?.row?.chunk) || 0,
    ratio:Number.isFinite(Number(ratio)) ? Number(ratio) : null,
    bodyRowAdjusted:!!(rowInfo?.row && progressRowInfo?.row && rowInfo.row.id !== progressRowInfo.row.id),
    at:Date.now()
  };
  return state.lastSafeAreaBodyRowProgress;
}

export function recordProgressStableWithoutManifest(state, payload = {}) {
  if (!state) return null;
  const exactManifest = payload?.exactManifest === true;
  const guard = payload?.guard || null;
  state.progressStableWithoutManifestPass = READER_PROGRESS_STABLE_WITHOUT_MANIFEST_PASS;
  state.lastProgressStableWithoutManifest = {
    pass:READER_PROGRESS_STABLE_WITHOUT_MANIFEST_PASS,
    exactManifest,
    mode:guard?.mode || (exactManifest ? 'manifest-block-ratio' : 'chunk-ratio-fallback'),
    rowId:payload?.row?.id || '', rowType:payload?.row?.type || '',
    capturedRowId:payload?.capturedRow?.id || '', capturedRowType:payload?.capturedRow?.type || '',
    chunk:Math.max(1, Number(payload?.chunk) || 1),
    bodyChunkRatio:Number.isFinite(Number(payload?.bodyChunkRatio)) ? Number(payload.bodyChunkRatio) : null,
    fileCharIndex:Number.isFinite(Number(payload?.fileCharIndex)) ? Math.round(Number(payload.fileCharIndex)) : null,
    fileCharDocumentRatio:Number.isFinite(Number(payload?.fileCharDocumentRatio)) ? Number(payload.fileCharDocumentRatio) : null,
    chunkStateRatio:Number.isFinite(Number(payload?.chunkStateRatio)) ? Number(payload.chunkStateRatio) : null,
    fallbackDocumentRatio:Number.isFinite(Number(payload?.fallbackDocumentRatio)) ? Number(payload.fallbackDocumentRatio) : null,
    manifestDocumentRatio:Number.isFinite(Number(payload?.manifestDocumentRatio)) ? Number(payload.manifestDocumentRatio) : null,
    documentRatio:Number.isFinite(Number(payload?.documentRatio)) ? Number(payload.documentRatio) : null,
    heldByManifestAdoptionGuard:guard?.held === true,
    delta:Number.isFinite(Number(guard?.delta)) ? Number(guard.delta) : null,
    at:Date.now()
  };
  return state.lastProgressStableWithoutManifest;
}

export function recordProgressPhaseReport(state, payload = {}, options = {}) {
  if (!state) return null;
  const guard = payload?.guard || null;
  const report = {
    pass:READER_PROGRESS_PHASE_REPORT_PASS,
    phase:guard?.held ? 'manifest-adoption-held' : (payload?.exactManifest === true ? 'manifest-adoption' : 'fallback-progress'),
    mode:guard?.mode || '', chunk:Math.max(1, Number(payload?.chunk) || 1),
    rowId:payload?.row?.id || '', rowType:payload?.row?.type || '',
    capturedRowId:payload?.capturedRow?.id || '', capturedRowType:payload?.capturedRow?.type || '',
    bodyChunkRatio:Number.isFinite(Number(payload?.bodyChunkRatio)) ? Number(payload.bodyChunkRatio) : null,
    fileCharIndex:Number.isFinite(Number(payload?.fileCharIndex)) ? Math.round(Number(payload.fileCharIndex)) : null,
    fileCharDocumentRatio:Number.isFinite(Number(payload?.fileCharDocumentRatio)) ? Number(payload.fileCharDocumentRatio) : null,
    chunkStateRatio:Number.isFinite(Number(payload?.chunkStateRatio)) ? Number(payload.chunkStateRatio) : null,
    fallbackDocumentRatio:Number.isFinite(Number(payload?.fallbackDocumentRatio)) ? Number(payload.fallbackDocumentRatio) : null,
    manifestDocumentRatio:Number.isFinite(Number(payload?.manifestDocumentRatio)) ? Number(payload.manifestDocumentRatio) : null,
    documentRatio:Number.isFinite(Number(payload?.documentRatio)) ? Number(payload.documentRatio) : null,
    heldByManifestAdoptionGuard:guard?.held === true,
    activeUserScroll:guard?.activeUserScroll === true,
    at:Date.now()
  };
  state.progressPhaseReportPass = READER_PROGRESS_PHASE_REPORT_PASS;
  state.lastProgressPhaseReport = report;
  if (options.appendSeamActive === true && payload?.exactManifest === true) {
    state.appendSeamProgressDiagnosticPass = READER_APPEND_SEAM_PROGRESS_DIAGNOSTIC_PASS;
    state.lastAppendSeamProgressDiagnostic = {
      pass:READER_APPEND_SEAM_PROGRESS_DIAGNOSTIC_PASS,
      phase:report.phase, mode:report.mode, chunk:report.chunk,
      fileCharViewportProgressPass:READER_FILE_CHAR_VIEWPORT_PROGRESS_PASS,
      fileCharIndex:report.fileCharIndex, fileCharDocumentRatio:report.fileCharDocumentRatio,
      fallbackDocumentRatio:report.fallbackDocumentRatio, manifestDocumentRatio:report.manifestDocumentRatio,
      documentRatio:report.documentRatio, heldByManifestAdoptionGuard:report.heldByManifestAdoptionGuard,
      reason:'append/seam progress diagnostic records file-char ratio against fallback/manifest ratios',
      at:report.at
    };
  }
  return report;
}

export function isProgrammaticSliderScrollEventCore(state, reader, now = Date.now()) {
  if (!state) return false;
  const until = Number(state.sliderProgrammaticScrollUntil) || 0;
  const top = Math.round(Number(reader?.scrollTop) || 0);
  const expectedTop = Number.isFinite(Number(state.sliderProgrammaticScrollTop)) ? Math.round(Number(state.sliderProgrammaticScrollTop)) : null;
  const active = until >= now && (expectedTop == null || Math.abs(top - expectedTop) <= Math.max(96, Math.round((Number(reader?.clientHeight) || 0) * 0.25)));
  if (active) {
    state.sliderProgrammaticScrollIsolationPass = READER_SLIDER_PROGRAMMATIC_SCROLL_ISOLATION_PASS;
    state.lastSliderProgrammaticScrollIsolation = {
      pass:READER_SLIDER_PROGRAMMATIC_SCROLL_ISOLATION_PASS, active:true, scrollTop:top, expectedTop,
      remainingMs:Math.max(0, Math.round(until - now)),
      reason:'nav-slider programmatic scroll updates render/progress without marking native user scroll or extending chunk window', at:now
    };
  }
  return active;
}

export function markProgrammaticReaderScrollCore(state, reader, meta = {}) {
  if (!state) return null;
  const durationMs = Math.max(80, Math.min(1200, Number(meta?.durationMs) || 180));
  state.programmaticScrollIsolationPass = READER_PROGRAMMATIC_SCROLL_ISOLATION_PASS;
  state.programmaticScrollUntil = Date.now() + durationMs;
  state.programmaticScrollTop = Number.isFinite(Number(meta?.scrollTop)) ? Math.round(Number(meta.scrollTop)) : (reader ? Math.round(Number(reader.scrollTop) || 0) : null);
  state.programmaticScrollSource = String(meta?.source || 'programmatic');
  state.lastProgrammaticScrollIsolation = {
    pass:READER_PROGRAMMATIC_SCROLL_ISOLATION_PASS, active:true, source:state.programmaticScrollSource,
    scrollTop:state.programmaticScrollTop, durationMs,
    reason:'programmatic reader scroll is isolated from native user-scroll side effects and chunk-window extension', at:Date.now()
  };
  return state.lastProgrammaticScrollIsolation;
}

export function isProgrammaticReaderScrollEventCore(state, reader, now = Date.now()) {
  if (!state) return false;
  const until = Number(state.programmaticScrollUntil) || 0;
  const top = Math.round(Number(reader?.scrollTop) || 0);
  const expectedTop = Number.isFinite(Number(state.programmaticScrollTop)) ? Math.round(Number(state.programmaticScrollTop)) : null;
  const active = until >= now && (expectedTop == null || Math.abs(top - expectedTop) <= Math.max(96, Math.round((Number(reader?.clientHeight) || 0) * 0.30)));
  if (active) {
    state.programmaticScrollIsolationPass = READER_PROGRAMMATIC_SCROLL_ISOLATION_PASS;
    state.lastProgrammaticScrollIsolation = {
      pass:READER_PROGRAMMATIC_SCROLL_ISOLATION_PASS, active:true, source:String(state.programmaticScrollSource || 'programmatic'),
      scrollTop:top, expectedTop, remainingMs:Math.max(0, Math.round(until - now)),
      reason:'programmatic reader scroll updates render/progress without marking native user scroll or extending chunk window', at:now
    };
  }
  return active;
}
