export const READER_SCROLL_SIDE_EFFECTS_PASS = 'v242-reader-scroll-side-effects-pass';
export const READER_SCROLL_EDGE_EARLY_EXTEND_PASS = 'v285-reader-scroll-edge-early-extend-pass';
export const READER_LIVE_SCROLL_PROGRESS_PASS = 'v464-reader-live-scroll-progress-pass';

export function createReaderScrollSideEffectScheduler(app, handlers = {}) {
  let progressTimer = 0;
  let progressRaf = 0;
  let extendTimer = 0;
  let lastSaveRefreshAt = -Infinity;
  let lastProgressAt = -Infinity;
  let paused = false;
  let deferredExtend = false;
  const active = () => !paused && !globalThis.document?.hidden;
  const minProgressIntervalMs = Math.max(0,Math.min(200,Number(handlers.minProgressIntervalMs)||0));
  const saveRefreshIntervalMs = Math.max(100, Math.min(600, Number(handlers.saveRefreshIntervalMs) || 384));
  const progressDelayMs = Math.max(32, Number(handlers.progressDelayMs) || 96);
  const extendDelayMs = Math.max(32, Number(handlers.extendDelayMs) || 56);
  const runProgress = (forceSave = false) => {
    progressTimer = 0;
    progressRaf = 0;
    if(!active() || app.readerPages?.ownsActiveSpreadPosition?.())return;
    lastProgressAt=Date.now();
    handlers.updateProgressFromViewport?.(app);
    // The 650 ms trailing save timer already reads the final viewport when it
    // fires. During a scrolling gesture it only needs re-arming often enough
    // to avoid a premature write, not at every progress animation frame.
    const now = Date.now();
    if (forceSave === true || now - lastSaveRefreshAt >= saveRefreshIntervalMs) {
      handlers.saveProgressDebounced?.();
      lastSaveRefreshAt = now;
    }
    if (app?.state) app.state.lastReaderLiveScrollProgress = { pass: READER_LIVE_SCROLL_PROGRESS_PASS, at: Date.now() };
  };
  const runExtend = () => {
    extendTimer = 0;
    if(!active()){deferredExtend=true;return;}
    if(app.readerPages?.ownsActiveSpreadPosition?.())return;
    Promise.resolve(handlers.maybeExtendChunks?.(app, (chunk, mode, options) => handlers.loadChunk?.(chunk, mode, options))).catch(error=>handlers.onExtendError?.(error));
  };
  const scheduleProgress = () => {
    if (!active() || progressRaf || progressTimer) return;
    const wait = minProgressIntervalMs - (Date.now() - lastProgressAt);
    if (wait > 0) { progressTimer = window.setTimeout(runProgress, wait); return; }
    progressRaf = window.requestAnimationFrame?.(runProgress) || 0;
    if (!progressRaf) progressTimer = window.setTimeout(runProgress, progressDelayMs);
  };
  const scheduleExtend = () => {
    if(!active()){deferredExtend=true;return;}
    if(typeof window==='undefined'){runExtend();return;}
    // Continuous scrolling must not postpone the edge check indefinitely.
    if(!extendTimer)extendTimer=window.setTimeout(runExtend,extendDelayMs);
  };
  const clearScheduled = () => {
    if (typeof window !== 'undefined') {
      if (progressRaf) window.cancelAnimationFrame?.(progressRaf);
      window.clearTimeout(progressTimer);
      window.clearTimeout(extendTimer);
    }
    progressRaf = progressTimer = extendTimer = 0;
    lastSaveRefreshAt = lastProgressAt = -Infinity;
  };
  return {
    pause() {
      paused=true;
      deferredExtend=deferredExtend||!!extendTimer;
      clearScheduled();
    },
    resume() {
      paused=false;
      if(active()&&deferredExtend){deferredExtend=false;scheduleExtend();}
    },
    schedule() {
      if (typeof window === 'undefined') {
        runProgress();
        runExtend();
        return;
      }
      scheduleProgress();
      scheduleExtend();
    },
    scheduleExtend,
    flush() {
      const hadProgress = !!(progressRaf || progressTimer);
      const hadExtend = !!extendTimer;
      if (typeof window !== 'undefined') {
        if (progressRaf) window.cancelAnimationFrame?.(progressRaf);
        window.clearTimeout(progressTimer);
        window.clearTimeout(extendTimer);
      }
      progressRaf = 0;
      progressTimer = 0;
      extendTimer = 0;
      if (hadProgress) runProgress(true);
      if (hadExtend) runExtend();
    },
    cancel() {
      clearScheduled();
      deferredExtend=false;
    }
  };
}
