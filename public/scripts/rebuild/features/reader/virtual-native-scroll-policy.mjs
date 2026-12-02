import { READER_VIRTUAL_SCROLL_STABILITY_PASS } from './virtual-scroll-stability.mjs';
import { createVirtualDiagnosticRecorder } from './virtual-diagnostic-recorder.mjs';
import { activeChapterView } from './chapter-view.mjs';

export const READER_VIRTUAL_NATIVE_SCROLL_POLICY_MODULE_PASS = 'v842-reader-virtual-native-scroll-policy-module-pass';
export const READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS = 'v290-reader-scroll-settle-native-freeze-pass';
export const READER_NATIVE_FORWARD_MEASURE_FREEZE_PASS = 'v483-reader-native-forward-measure-freeze-pass';
export const READER_NATIVE_BACKWARD_MEASURE_FREEZE_PASS = 'v485-reader-native-backward-measure-freeze-pass';
export const READER_MULTI_FILE_NATIVE_EXACT_ANCHOR_PASS = 'v458-reader-multi-file-native-exact-anchor-pass';
export const READER_MULTI_FILE_BOTTOM_ANCHOR_NATIVE_GUARD_PASS = 'v458-reader-multi-file-bottom-anchor-native-guard-pass';
export const READER_MULTI_FILE_NATIVE_SCROLL_SETTLE_EXACT_ANCHOR_PASS = 'v461-reader-multi-file-native-scroll-settle-exact-anchor-pass';
export const READER_SCROLL_SETTLE_EXACT_ANCHOR_RESTORE_PASS = 'v463-reader-scroll-settle-exact-anchor-restore-pass';

export function createVirtualNativeScrollPolicy(options = {}) {
  const ensureVirtualState = options.ensureVirtualState;
  const isVirtualScrollActive = options.isVirtualScrollActive;
  const isUserScrollSource = options.isUserScrollSource;
  const isAppendCorrectionGuardWindowActive = options.isAppendCorrectionGuardWindowActive;
  const resolveAppendSeamAnchorCorrectionGate = options.resolveAppendSeamAnchorCorrectionGate;
  const resolveNativeForwardSeamTransitLock = options.resolveNativeForwardSeamTransitLock;
  const resolveRecentForwardScrollBufferAppend = options.resolveRecentForwardScrollBufferAppend;
  const resolveRecentBackwardScrollBufferPrepend = options.resolveRecentBackwardScrollBufferPrepend;
  const activeRetainLeadingGraceMs = Math.max(0, Number(options.activeRetainLeadingGraceMs) || 0);

  if (typeof ensureVirtualState !== 'function') throw new TypeError('ensureVirtualState is required');
  if (typeof isVirtualScrollActive !== 'function') throw new TypeError('isVirtualScrollActive is required');
  if (typeof isUserScrollSource !== 'function') throw new TypeError('isUserScrollSource is required');
  if (typeof isAppendCorrectionGuardWindowActive !== 'function') throw new TypeError('isAppendCorrectionGuardWindowActive is required');
  if (typeof resolveAppendSeamAnchorCorrectionGate !== 'function') throw new TypeError('resolveAppendSeamAnchorCorrectionGate is required');
  if (typeof resolveNativeForwardSeamTransitLock !== 'function') throw new TypeError('resolveNativeForwardSeamTransitLock is required');
  if (typeof resolveRecentForwardScrollBufferAppend !== 'function') throw new TypeError('resolveRecentForwardScrollBufferAppend is required');
  if (typeof resolveRecentBackwardScrollBufferPrepend !== 'function') throw new TypeError('resolveRecentBackwardScrollBufferPrepend is required');

  const recordNativeForwardMeasureFreeze = createVirtualDiagnosticRecorder({
    pass:READER_NATIVE_FORWARD_MEASURE_FREEZE_PASS,
    passField:'nativeForwardMeasureFreezePass',
    lastField:'lastNativeForwardMeasureFreeze',
    missing:'payload'
  });
  const recordNativeBackwardMeasureFreeze = createVirtualDiagnosticRecorder({
    pass:READER_NATIVE_BACKWARD_MEASURE_FREEZE_PASS,
    passField:'nativeBackwardMeasureFreezePass',
    lastField:'lastNativeBackwardMeasureFreeze',
    missing:'payload'
  });

  function isMultiFileReader(app = null) {
    const current = app?.state?.current || null;
    // Trusted EP windows use the same chunk attach/settle contract as files.
    // A TOC alone must not change the legacy whole-document scroll policy.
    return !!((current?.novel?.isMultiFile && current?.episode) || activeChapterView(current));
  }

  function resolveMultiFileNativeExactAnchorState(app = null, v = null, now = Date.now()) {
    const activeUntil = Number(v?.userScrollActiveUntil) || 0;
    const active = now < activeUntil;
    const settledForMs = activeUntil > 0 ? Math.max(0, now - activeUntil) : Infinity;
    const recentNativeSettle = activeUntil > 0 && settledForMs <= activeRetainLeadingGraceMs;
    const source = String(v?.lastUserScrollSource || '');
    const userScrollSource = isUserScrollSource(source);
    const appendWindow = isAppendCorrectionGuardWindowActive(v, now);
    const pending = !!v?.pendingScrollTarget;
    const multiFile = isMultiFileReader(app);
    const exact = !!(multiFile && !pending && userScrollSource && (active || recentNativeSettle || appendWindow));
    return {
      pass: READER_MULTI_FILE_NATIVE_SCROLL_SETTLE_EXACT_ANCHOR_PASS,
      exact,
      multiFile,
      pending,
      userScrollSource,
      source,
      active,
      recentNativeSettle,
      appendWindow,
      activeUntil,
      settledForMs: Number.isFinite(settledForMs) ? Math.round(settledForMs) : null,
      reason: exact
        ? 'multi-file native scroll/settle keeps captured row exact'
        : !multiFile
          ? 'single-file reader may use body-row remap'
          : pending
            ? 'pending target may remap to body row'
            : !userScrollSource
              ? 'last input is not native scroll'
              : !(active || recentNativeSettle || appendWindow)
                ? 'native scroll exact-anchor window expired'
                : 'multi-file exact anchor unavailable'
    };
  }

  function shouldCaptureExactNativeAnchor(app = null, v = null, now = Date.now()) {
    return resolveMultiFileNativeExactAnchorState(app, v, now).exact;
  }

  function resolveScrollSettleExactAnchorRestore(app = null, v = null, context = {}, now = Date.now()) {
    const state = resolveMultiFileNativeExactAnchorState(app, v, now);
    const restore = !!(state.exact && !state.active && state.multiFile && state.userScrollSource && !state.pending && !activeChapterView(app?.state?.current));
    return {
      pass: READER_SCROLL_SETTLE_EXACT_ANCHOR_RESTORE_PASS,
      restore,
      ...state,
      phase: String(context?.phase || ''),
      anchorType: String(context?.anchorType || ''),
      reason: restore
        ? 'native inertia just settled; keep exact captured row for delayed measure/render restore'
        : state.reason
    };
  }

  function recordScrollSettleExactAnchorRestore(v = null, payload = {}) {
    if (!v) return payload;
    v.scrollSettleExactAnchorRestorePass = READER_SCROLL_SETTLE_EXACT_ANCHOR_RESTORE_PASS;
    v.lastScrollSettleExactAnchorRestore = {
      pass: READER_SCROLL_SETTLE_EXACT_ANCHOR_RESTORE_PASS,
      ...payload,
      at: Date.now()
    };
    return v.lastScrollSettleExactAnchorRestore;
  }

  function recordMultiFileNativeExactAnchor(v = null, payload = {}) {
    if (!v) return payload;
    v.multiFileNativeExactAnchorPass = READER_MULTI_FILE_NATIVE_EXACT_ANCHOR_PASS;
    v.multiFileNativeScrollSettleExactAnchorPass = READER_MULTI_FILE_NATIVE_SCROLL_SETTLE_EXACT_ANCHOR_PASS;
    v.lastMultiFileNativeExactAnchor = {
      pass: READER_MULTI_FILE_NATIVE_EXACT_ANCHOR_PASS,
      ...payload,
      at: Date.now()
    };
    v.lastMultiFileNativeScrollSettleExactAnchor = {
      pass: READER_MULTI_FILE_NATIVE_SCROLL_SETTLE_EXACT_ANCHOR_PASS,
      ...payload,
      at: Date.now()
    };
    return v.lastMultiFileNativeExactAnchor;
  }

  function recordMultiFileBottomAnchorNativeGuard(v = null, payload = {}) {
    if (!v) return payload;
    v.multiFileBottomAnchorNativeGuardPass = READER_MULTI_FILE_BOTTOM_ANCHOR_NATIVE_GUARD_PASS;
    v.lastMultiFileBottomAnchorNativeGuard = {
      pass: READER_MULTI_FILE_BOTTOM_ANCHOR_NATIVE_GUARD_PASS,
      ...payload,
      at: Date.now()
    };
    return v.lastMultiFileBottomAnchorNativeGuard;
  }

  function resolveNativeScrollSettleFreeze(app, options = {}) {
    const v = ensureVirtualState(app);
    const explicit = options?.explicit === true;
    const now = Date.now();
    const activeUntil = Number(v.userScrollActiveUntil) || 0;
    const active = isVirtualScrollActive(v, now);
    const pending = !!v.pendingScrollTarget;
    const userScrollSource = isUserScrollSource(v.lastUserScrollSource);
    const seamAnchorCorrection = resolveAppendSeamAnchorCorrectionGate(v, {
      phase: String(options?.reason || 'native-scroll-settle'),
      anchorType: String(options?.anchorType || '')
    }, now);
    const seamAllowsCorrection = seamAnchorCorrection?.allowCorrection === true;
    const seamTransitLock = resolveNativeForwardSeamTransitLock(v, {
      phase: String(options?.reason || 'native-scroll-settle'),
      anchorType: String(options?.anchorType || '')
    }, now);
    const freeze = !explicit && !pending && userScrollSource && activeUntil > 0 && (seamTransitLock.locked || (!active && !seamAllowsCorrection));
    return {
      pass: READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS,
      freeze,
      reason: seamTransitLock.locked
        ? 'native forward seam transit freeze'
        : seamAllowsCorrection
          ? 'append seam correction exception disabled during native settle'
          : String(options?.reason || 'native-scroll-settle'),
      explicit,
      pending,
      active,
      userScrollSource,
      lastUserScrollSource: String(v.lastUserScrollSource || ''),
      activeUntil,
      settledForMs: activeUntil > 0 ? Math.max(0, Math.round(now - activeUntil)) : 0,
      scrollTop: Math.round(Number(app?.els?.reader?.scrollTop) || 0),
      anchorType: String(options?.anchorType || ''),
      appendSeamAnchorCorrectionPass: seamAnchorCorrection?.pass || '',
      appendSeamAnchorCorrection: seamAllowsCorrection,
      appendSeamAnchorCorrectionReason: seamAnchorCorrection?.reason || '',
      seamTransitLock: !!seamTransitLock.locked,
      seamTransitLockPass: seamTransitLock.pass || '',
      seamTransitLockReason: seamTransitLock.reason || ''
    };
  }

  function recordNativeScrollSettleFreeze(v, gate = {}, extra = {}) {
    if (!v) return gate;
    v.scrollSettleNativeFreezePass = READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS;
    v.lastScrollSettleNativeFreeze = {
      pass: READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS,
      ...(gate || {}),
      ...(extra || {}),
      at: Date.now()
    };
    return v.lastScrollSettleNativeFreeze;
  }

  function shouldFreezeNativeSettledScroll(app, options = {}) {
    const v = ensureVirtualState(app);
    const gate = resolveNativeScrollSettleFreeze(app, options);
    if (gate.freeze || options.record === true) recordNativeScrollSettleFreeze(v, gate, options.extra || null);
    return !!gate.freeze;
  }

  function resolveNativeForwardMeasureCommitFreeze(app = null, v = null, context = {}, now = Date.now()) {
    const pending = !!(v?.pendingScrollTarget || v?.pendingSliderMeasureTarget);
    const multiFile = isMultiFileReader(app);
    const source = String(v?.lastUserScrollSource || '');
    const userScrollSource = isUserScrollSource(source);
    const append = resolveRecentForwardScrollBufferAppend(v, now);
    const direction = String(append?.direction || v?.lastScrollBufferDirection || '');
    const forward = direction !== 'backward';
    const activeUntil = Number(v?.userScrollActiveUntil) || 0;
    const active = activeUntil > 0 && now < activeUntil;
    const settledForMs = activeUntil > 0 ? Math.max(0, now - activeUntil) : Infinity;
    const recentNativeSettle = activeUntil > 0 && settledForMs <= activeRetainLeadingGraceMs;
    const appendWindow = isAppendCorrectionGuardWindowActive(v, now);
    const recentAppendAnchor = context?.recentAppendAnchor === true;
    const settleExactRestore = context?.settleExactMeasureAnchorRestore === true;
    const freeze = !!(
      multiFile &&
      !pending &&
      userScrollSource &&
      forward &&
      (append.recent || (appendWindow && (active || recentNativeSettle)) || recentAppendAnchor) &&
      (active || recentNativeSettle || recentAppendAnchor || settleExactRestore)
    );
    return recordNativeForwardMeasureFreeze(v, {
      freeze,
      reason: freeze
        ? 'native forward append/settle keeps scrollTop while measured heights are adopted'
        : pending
          ? 'pending target allows measure correction'
          : !multiFile
            ? 'single-file reader keeps existing measure anchor behavior'
            : !userScrollSource
              ? 'last input is not native scroll'
              : !forward
                ? 'backward scroll keeps existing measure anchor behavior'
                : !(append.recent || appendWindow || recentAppendAnchor)
                  ? 'no recent forward append measure window'
                  : 'native forward measure freeze unavailable',
      phase: String(context?.phase || ''),
      anchorType: String(context?.anchorType || ''),
      source,
      direction,
      active,
      recentNativeSettle,
      settledForMs: Number.isFinite(settledForMs) ? Math.round(settledForMs) : null,
      appendRecent: !!append.recent,
      appendWindow,
      recentAppendAnchor,
      settleExactMeasureAnchorRestore: settleExactRestore
    });
  }

  function resolveNativeBackwardMeasureCommitFreeze(app = null, v = null, context = {}, now = Date.now()) {
    const pending = !!(v?.pendingScrollTarget || v?.pendingSliderMeasureTarget);
    const multiFile = isMultiFileReader(app);
    const source = String(v?.lastUserScrollSource || '');
    const userScrollSource = isUserScrollSource(source);
    const prepend = resolveRecentBackwardScrollBufferPrepend(v, now);
    const activeUntil = Number(v?.userScrollActiveUntil) || 0;
    const active = activeUntil > 0 && now < activeUntil;
    const settledForMs = activeUntil > 0 ? Math.max(0, now - activeUntil) : Infinity;
    const recentNativeSettle = activeUntil > 0 && settledForMs <= activeRetainLeadingGraceMs;
    const recentPrependAnchor = context?.recentPrependAnchor === true;
    const freeze = !!(
      multiFile &&
      !pending &&
      userScrollSource &&
      prepend.recent &&
      (active || recentNativeSettle || recentPrependAnchor)
    );
    return recordNativeBackwardMeasureFreeze(v, {
      freeze,
      reason: freeze
        ? 'native backward prepend/settle keeps scrollTop while measured heights are adopted'
        : pending
          ? 'pending target allows measure correction'
          : !multiFile
            ? 'single-file reader keeps existing measure anchor behavior'
            : !userScrollSource
              ? 'last input is not native scroll'
              : !prepend.recent
                ? 'no recent backward prepend measure window'
                : 'native backward measure freeze unavailable',
      phase: String(context?.phase || ''),
      anchorType: String(context?.anchorType || ''),
      source,
      direction: prepend.direction,
      active,
      recentNativeSettle,
      settledForMs: Number.isFinite(settledForMs) ? Math.round(settledForMs) : null,
      prependRecent: !!prepend.recent,
      prependAgeMs: prepend.ageMs,
      recentPrependAnchor
    });
  }

  function recordSuppressedScrollStability(v, payload = {}) {
    const result = {
      pass: READER_VIRTUAL_SCROLL_STABILITY_PASS,
      applied: false,
      reason: 'native scroll settle freeze',
      freezePass: payload.freezePass || READER_SCROLL_SETTLE_NATIVE_FREEZE_PASS,
      rowId: payload.rowId || '',
      rowIndex: Number.isFinite(Number(payload.rowIndex)) ? Number(payload.rowIndex) : -1,
      deltaPx: 0,
      phase: payload.phase || '',
      anchorType: payload.anchorType || '',
      fallbackDeltaPx: Math.round(Number(payload.fallbackDeltaPx) || 0)
    };
    if (v) {
      v.scrollStabilityPass = READER_VIRTUAL_SCROLL_STABILITY_PASS;
      v.lastScrollStability = result;
    }
    return result;
  }

  return Object.freeze({
    isMultiFileReader,
    resolveMultiFileNativeExactAnchorState,
    shouldCaptureExactNativeAnchor,
    resolveScrollSettleExactAnchorRestore,
    recordScrollSettleExactAnchorRestore,
    recordMultiFileNativeExactAnchor,
    recordMultiFileBottomAnchorNativeGuard,
    resolveNativeScrollSettleFreeze,
    recordNativeScrollSettleFreeze,
    shouldFreezeNativeSettledScroll,
    resolveNativeForwardMeasureCommitFreeze,
    resolveNativeBackwardMeasureCommitFreeze,
    recordSuppressedScrollStability
  });
}
