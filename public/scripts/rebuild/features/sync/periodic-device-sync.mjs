export const PERIODIC_DEVICE_SYNC_REFACTOR_PASS = 'v622-periodic-device-sync-diagnostics-pass';
export const PERIODIC_DEVICE_SYNC_DIRTY_CHECK_PASS = 'v457-periodic-device-sync-dirty-check-smoke-pass';
export const PERIODIC_DEVICE_SYNC_VISIBILITY_GUARD_PASS = 'v565-periodic-device-sync-visibility-guard-pass';
export const PERIODIC_DEVICE_SYNC_LAZY_UI_PASS = 'v568-periodic-device-sync-lazy-ui-pass';
export const PERIODIC_DEVICE_SYNC_BATTERY_EVENT_PASS = 'v1031-event-driven-device-sync-battery-pass';
export const DEVICE_SYNC_DIRTY_EVENT = 'txt-reader:device-sync-dirty';
const IDLE_RECONCILE_MS = 5 * 60_000;
const DEVICE_CHANGE_DEBOUNCE_MS = 1200;


function maybeRefreshLoadedSyncUi(app, summary, options = {}) {
  const context = captureSyncContext(app);
  if (!summary) return;
  if (app.lazyFeatures?.isLoaded?.('devtools')) {
    app.ensureDevtools?.().then(() => {
      if (!context.isCurrent() || options.isCurrent?.() === false) return;
      window.dispatchEvent?.(new CustomEvent('txt-reader:sync-policy-updated', { detail:{ summary, notify:!!options.notify, pass:PERIODIC_DEVICE_SYNC_LAZY_UI_PASS } }));
    }).catch(() => {});
  }
}

export function installPeriodicDeviceSync(app) {
  if (app.deviceSync?.installed) return app.deviceSync;
  const state = {
    installed: true,
    inFlight: false,
    intervalId: 0,
    initialTimer: 0,
    dirtyTimer: 0,
    dirtyRequested: false,
    eventDrivenPushes: 0,
    idleReconcileChecks: 0,
    idleReconcileMs: IDLE_RECONCILE_MS,
    batteryPass: PERIODIC_DEVICE_SYNC_BATTERY_EVENT_PASS,
    beforeUnloadHandler: null,
    visibilityHandler: null,
    onlineHandler: null,
    lastSuccessfulPayloadHash: '',
    skippedUnchangedPushes: 0,
    skippedHiddenPushes: 0,
    skippedOfflinePushes: 0,
    consecutiveFailures: 0,
    lastFailureAt: 0,
    lastError: '',
    lastErrorCode: '',
    nextRetryAt: 0,
    lastSuccessAt: 0,
    dirtyCheckPass: PERIODIC_DEVICE_SYNC_DIRTY_CHECK_PASS,
    visibilityGuardPass: PERIODIC_DEVICE_SYNC_VISIBILITY_GUARD_PASS,
    lazyUiPass: PERIODIC_DEVICE_SYNC_LAZY_UI_PASS
  };
  const push = async (options = {}) => {
    if(!state.installed)return {ok:true,skipped:true,reason:'stopped'};
    if (state.inFlight) return null;
    if (state.context && !state.context.isCurrent()) {
      state.lastSuccessfulPayloadHash = '';
      state.consecutiveFailures = 0;
      state.nextRetryAt = 0;
    }
    const context = captureSyncContext(app);
    state.context = context;
    const isCurrent = () => state.installed && context.isCurrent();
    if (state.nextRetryAt && Date.now() < state.nextRetryAt && options?.force !== true) {
      state.lastSkip = { reason:'failure-backoff', skippedAt:Date.now(), nextRetryAt:state.nextRetryAt };
      return { ok:false, skipped:true, reason:'failure-backoff', nextRetryAt:state.nextRetryAt };
    }
    const force = options === true || options?.force === true;
    const allowBackground = options?.allowBackground === true;
    if (!allowBackground && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      state.skippedHiddenPushes += 1;
      state.lastSkip = { pass: PERIODIC_DEVICE_SYNC_VISIBILITY_GUARD_PASS, reason: 'document hidden', skippedAt: Date.now() };
      return { ok: true, skipped: true, pass: PERIODIC_DEVICE_SYNC_VISIBILITY_GUARD_PASS, reason: 'hidden' };
    }
    if (!allowBackground && typeof navigator !== 'undefined' && navigator.onLine === false) {
      state.skippedOfflinePushes += 1;
      state.lastSkip = { pass: PERIODIC_DEVICE_SYNC_VISIBILITY_GUARD_PASS, reason: 'offline', skippedAt: Date.now() };
      return { ok: true, skipped: true, pass: PERIODIC_DEVICE_SYNC_VISIBILITY_GUARD_PASS, reason: 'offline' };
    }
    window.clearTimeout(state.initialTimer); state.initialTimer = 0;
    cancelDirty();
    state.dirtyRequested = false;
    state.inFlight = true;
    try {
      if (app.state.serverStateHydrated !== true) {
        const { hydrateServerState } = await import('./server-state-hydration.mjs');
        if (!isCurrent()) return abortedSyncResult();
        if (!await hydrateServerState(app, { silent:true, isCurrent })) {
          return { ok:false, skipped:true, reason:'server-state-not-hydrated' };
        }
      }
      const { buildPeriodicSyncEnvelope, pushPeriodicState } = await import('./periodic-state-push.mjs');
      if (!isCurrent()) return abortedSyncResult();
      const envelope = buildPeriodicSyncEnvelope(app);
      const payloadHash = envelope.payloadHash;
      if (!force && state.lastSuccessfulPayloadHash && payloadHash === state.lastSuccessfulPayloadHash) {
        state.skippedUnchangedPushes += 1;
        state.lastSkip = { pass: PERIODIC_DEVICE_SYNC_DIRTY_CHECK_PASS, reason: 'unchanged payload', skippedAt: Date.now() };
        return { ok: true, skipped: true, pass: PERIODIC_DEVICE_SYNC_DIRTY_CHECK_PASS };
      }
      const res = await pushPeriodicState(app, envelope, { isCurrent });
      if (!isCurrent()) return abortedSyncResult();
      if (res?.synced === true) {
        state.lastSuccessfulPayloadHash = payloadHash;
        state.consecutiveFailures = 0;
        state.lastFailureAt = 0;
        state.lastError = '';
        state.lastErrorCode = '';
        state.nextRetryAt = 0;
        state.lastSuccessAt = Date.now();
        if (res.syncPolicySummary) maybeRefreshLoadedSyncUi(app, res.syncPolicySummary, { notify:true, isCurrent });
      } else if (!res?.skipped || res?.synced === false) {
        // Not every failed write throws (e.g. deferred device writes). Keep
        // retrying on the old bounded 30-second recovery cadence, not just
        // the five-minute idle reconciliation cadence.
        state.nextRetryAt = Math.max(Date.now() + 30_000, Number(res?.nextRetryAt) || 0);
        armPeriodic();
      }
      return res || null;
    } catch (error) {
      if (!isCurrent()) return abortedSyncResult();
      state.consecutiveFailures += 1;
      state.lastFailureAt = Date.now();
      state.lastError = String(error?.message || error || 'periodic sync failed').slice(0, 600);
      state.lastErrorCode = String(error?.code || 'PERIODIC_SYNC_FAILED').slice(0, 120);
      const backoffMs = Math.min(5 * 60_000, 30_000 * (2 ** Math.min(4, Math.max(0, state.consecutiveFailures - 1))));
      state.nextRetryAt = Date.now() + backoffMs;
      armPeriodic();
      app.state.syncDiagnostics = {
        pass:PERIODIC_DEVICE_SYNC_REFACTOR_PASS,
        consecutiveFailures:state.consecutiveFailures,
        lastFailureAt:state.lastFailureAt,
        lastError:state.lastError,
        lastErrorCode:state.lastErrorCode,
        nextRetryAt:state.nextRetryAt,
        deviceError:String(error?.deviceError || '').slice(0, 500),
        sharedError:String(error?.sharedError || '').slice(0, 500)
      };
      window.dispatchEvent?.(new CustomEvent('txt-reader:periodic-sync-error', { detail:app.state.syncDiagnostics }));
      if (state.consecutiveFailures === 1 || state.consecutiveFailures % 5 === 0) console.warn('[periodic-sync]', state.lastErrorCode, state.lastError);
      return { ok:false, error:state.lastErrorCode, message:state.lastError, nextRetryAt:state.nextRetryAt };
    } finally {
      state.inFlight = false;
      if (state.dirtyRequested && active()) armDirty();
    }
  };
  state.beforeUnloadHandler = () => { state.lastPageExitAt = Date.now(); };
  let pagePaused = false;
  const active = () => state.installed && !pagePaused && document.visibilityState !== 'hidden' && navigator.onLine !== false;
  const cancelDirty = () => { window.clearTimeout(state.dirtyTimer); state.dirtyTimer = 0; };
  // Device-only preferences are already persisted locally when edited. Delay
  // the network write until rapid sliders/toggles settle; never poll per frame.
  const armDirty = (delay = DEVICE_CHANGE_DEBOUNCE_MS) => {
    cancelDirty();
    if (!state.dirtyRequested || !active() || state.inFlight) return;
    state.dirtyTimer = window.setTimeout(async () => {
      state.dirtyTimer = 0;
      if (!active() || state.inFlight) return;
      state.dirtyRequested = false;
      state.eventDrivenPushes += 1;
      const result = await push();
      // push() flushes newer edits after the pending request settles.
      if (result?.reason === 'failure-backoff') armPeriodic();
    }, delay);
  };
  const dirtyHandler = () => { state.dirtyRequested = true; armDirty(); };
  const armPeriodic = () => {
    window.clearTimeout(state.intervalId); state.intervalId = 0;
    if (!active()) return;
    const backoffRemaining = state.nextRetryAt > Date.now() ? state.nextRetryAt - Date.now() : 0;
    const delay = backoffRemaining > 0 ? Math.min(IDLE_RECONCILE_MS, Math.max(1000, backoffRemaining)) : IDLE_RECONCILE_MS;
    state.intervalId = window.setTimeout(async () => {
      state.intervalId = 0;
      if (!active()) return;
      state.idleReconcileChecks += 1;
      try { await push(); } finally { armPeriodic(); }
    }, delay);
  };
  state.visibilityHandler = () => {
    if (active()) {
      // Foreground/online return reconciles edits made while suspended.
      cancelDirty();
      if (state.inFlight) state.dirtyRequested = true;
      else if (!state.initialTimer) { state.dirtyRequested = false; void push(); }
    } else {
      window.clearTimeout(state.initialTimer); state.initialTimer = 0;
      cancelDirty();
    }
    armPeriodic();
  };
  state.onlineHandler = () => {
    state.visibilityHandler();
    const pending=app.state.progress?.lastRead;
    if(!active()||app.isLocalLibrary||!app.state.current||!Number.isSafeInteger(pending?.progressBaseVersion))return;
    void import('../reader/progress.mjs').then(({syncProgressState})=>{
      if(active()&&app.state.progress?.lastRead===pending&&!app.state.progressPendingSyncFingerprint&&!app.state.progressLifecycleSyncFingerprint){
        return syncProgressState(app,{snapshot:pending});
      }
    }).catch(()=>{});
  };
  const pause = () => { pagePaused = true; state.visibilityHandler(); };
  const resume = () => { if (!pagePaused) return; pagePaused = false; state.visibilityHandler(); };
  window.addEventListener('beforeunload', state.beforeUnloadHandler);
  window.addEventListener(DEVICE_SYNC_DIRTY_EVENT, dirtyHandler);
  document.addEventListener('visibilitychange', state.visibilityHandler);
  window.addEventListener('online', state.onlineHandler);
  window.addEventListener('txt-reader:server-reconnected',state.onlineHandler);
  window.addEventListener('offline', state.visibilityHandler);
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', resume);
  armPeriodic();
  maybeRefreshLoadedSyncUi(app, app.state.syncPolicySummary, { notify:false });
  state.initialTimer = active() ? window.setTimeout(() => {
    state.initialTimer = 0;
    return push({ force:true });
  }, DEVICE_CHANGE_DEBOUNCE_MS) : 0;
  app.deviceSync = {
    installed: true,
    push,
    stop: () => {
      window.clearTimeout(state.intervalId);
      window.clearTimeout(state.initialTimer);
      cancelDirty();
      if (state.beforeUnloadHandler) window.removeEventListener('beforeunload', state.beforeUnloadHandler);
      window.removeEventListener(DEVICE_SYNC_DIRTY_EVENT, dirtyHandler);
      if (state.visibilityHandler) document.removeEventListener('visibilitychange', state.visibilityHandler);
      if (state.onlineHandler) window.removeEventListener('online', state.onlineHandler);
      window.removeEventListener('txt-reader:server-reconnected',state.onlineHandler);
      window.removeEventListener('offline', state.visibilityHandler);
      window.removeEventListener('pagehide', pause);
      window.removeEventListener('pageshow', resume);
      state.installed = false;
      if (app.deviceSync?.state === state) app.deviceSync = null;
    },
    state
  };
  return app.deviceSync;
}
import { captureSyncContext, abortedSyncResult } from './sync-context.mjs';
