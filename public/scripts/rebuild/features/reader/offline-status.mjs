import { setNetworkBadge, setUiText, setUiAttribute } from '../ui.mjs';
import { getReaderCacheCoverage, getReaderCacheContextSignature } from './cache-store.mjs';
import { getAdaptivePrefetchRadius, getReaderPrefetchSnapshot } from './prefetch-queue.mjs';
import { buildOfflinePanelViewModel, normalizeOfflineFailedChunks } from './offline-status-formatters.mjs';
import { recordRuntimeError } from '../../core/runtime-errors.mjs';

const COVERAGE_REFRESH_MS = 900;
const PREFETCH_COVERAGE_REFRESH_MS = 1400;
const PREFETCH_BUSY_MAX_REFRESH_MS = 8000; // Bound stale badge time during long prefetch runs.
const OFFLINE_COVERAGE_COALESCE_PASS = 'v144-offline-coverage-coalescing-pass';
export const OFFLINE_COVERAGE_BATTERY_PASS = 'v1032-offline-coverage-idb-batch-pass';

// Pure decision helper: only fetch coverage after a batch settles, or periodically
// during prolonged prefetch. Never defer a completed batch indefinitely.
export function shouldRefreshPrefetchCoverage({ changed, dirty, running, pending, elapsedMs }) {
  if (!changed && !dirty) return false;
  return (!running && !pending) || (changed && elapsedMs >= PREFETCH_BUSY_MAX_REFRESH_MS);
}

export function installOfflineStatus(app, { on } = {}) {
  if (app.offlineStatus?.installed) return app.offlineStatus;
  const bind = typeof on === 'function'
    ? on
    : (target, type, handler, options) => target?.addEventListener(type, handler, options);
  const disposers = [];
  let disposed = false, pagePaused = false, resumeNeeded = document.hidden, visibilityGeneration = 0;
  const initialPrefetch = getReaderPrefetchSnapshot(app);
  let lastFetched = initialPrefetch.fetched, lastRunning = !!initialPrefetch.running;
  let prefetchCoverageDirty = false;
  const active = () => !disposed && !pagePaused && !document.hidden;
  const listen = (target, type, handler, options) => {
    bind(target, type, handler, options);
    disposers.push(() => target?.removeEventListener(type, handler, options));
  };
  const refreshCoverage = (reason = 'manual') => disposed ? Promise.resolve(null) : requestOfflineCoverageRefresh(app, reason);
  const update = (reason = '') => { if (!disposed) updateOfflineStatus(app, { reason }); };
  const pause = () => {
    // Resume always refreshes coverage; drop any pending prefetch batch.
    prefetchCoverageDirty = false;
    resumeNeeded = true;
    visibilityGeneration++;
    window.clearTimeout(app.state.offlineCoverageRefreshTimer || 0);
    app.state.offlineCoverageRefreshTimer = 0;
    app.state.offlineCoverageRefreshPendingReason = '';
  };
  const resume = () => {
    if (!active() || !resumeNeeded) return;
    resumeNeeded = false;
    update('resume');
    refreshCoverage('resume');
  };

  listen(app.els.offlineDownloadStatusMinimize, 'click', () => minimizeOfflinePanel(app));
  listen(app.els.offlineDownloadStatusClose, 'click', () => closeOfflinePanel(app, { abort: false }));
  listen(app.els.offlineDownloadStatusCancel, 'click', () => app.state.offlineDownloadAbort?.abort?.());
  listen(app.els.offlineDownloadStatusRetryFailed, 'click', () => retryFailedOfflineChunks(app));
  listen(app.els.offlineDownloadStatusDock, 'click', () => showOfflinePanel(app));
  listen(window, 'online', () => { update('online'); refreshCoverage('online'); });
  listen(window, 'offline', () => { update('offline'); refreshCoverage('offline'); });
  const connection = getConnection();
  listen(connection, 'change', () => { update('connection'); refreshCoverage('connection'); });
  listen(window, 'txt-reader-prefetch-state', event => {
    const running = !!event.detail?.running;
    if (running !== lastRunning) {
      lastRunning = running;
      if (active()) update('prefetch');
    }
    if (!active()) return;
    const fetched = Number(event.detail?.fetched);
    const changed = Number.isFinite(fetched) && fetched !== lastFetched;
    if (changed) { lastFetched = fetched; prefetchCoverageDirty = true; }
    const refresh = shouldRefreshPrefetchCoverage({
      changed, dirty:prefetchCoverageDirty,
      running, pending:Number(event.detail?.pending) || 0,
      elapsedMs:Date.now() - (Number(app.state.offlineCoverageLastRefreshAt) || 0)
    });
    if (refresh) { prefetchCoverageDirty = false; refreshCoverage('prefetch'); }
  });
  listen(document, 'visibilitychange', () => { if (document.hidden) pause(); else resume(); });
  listen(window, 'pagehide', () => { pagePaused = true; pause(); });
  listen(window, 'pageshow', () => { if (pagePaused) { pagePaused = false; resume(); } });

  app.offlineStatus = {
    installed: true,
    get visibilityGeneration() { return visibilityGeneration; },
    coverageCoalescePass: OFFLINE_COVERAGE_COALESCE_PASS,
    isActive: active,
    update,
    refreshCoverage,
    showPanel: () => showOfflinePanel(app),
    minimizePanel: () => minimizeOfflinePanel(app),
    closePanel: options => closeOfflinePanel(app, options || {}),
    dispose: () => {
      disposed = true;
      pause();
      disposers.splice(0).forEach(dispose => dispose());
      if (app.offlineStatus) app.offlineStatus.installed = false;
      app.offlineStatus = null;
    }
  };
  update('install');
  refreshCoverage('install');
  return app.offlineStatus;
}

function requestOfflineCoverageRefresh(app, reason = 'manual') {
  if (!app?.state || !canRefreshCoverage(app)) return Promise.resolve(app?.state?.offlineCacheCoverage || null);
  app.state.offlineCoverageCoalescePass = OFFLINE_COVERAGE_COALESCE_PASS;
  const now = Date.now();
  const interval = reason === 'prefetch' ? PREFETCH_COVERAGE_REFRESH_MS : COVERAGE_REFRESH_MS;
  const elapsed = now - (Number(app.state.offlineCoverageLastRefreshAt) || 0);
  const delay = Math.max(0, interval - elapsed);
  if (app.state.offlineCoverageRefreshRunning) {
    app.state.offlineCoverageRefreshPendingReason = reason || 'pending';
    return Promise.resolve(app.state.offlineCacheCoverage || null);
  }
  window.clearTimeout(app.state.offlineCoverageRefreshTimer || 0);
  if (delay <= 0 || reason === 'install' || reason === 'online' || reason === 'offline' || reason === 'resume') {
    return runOfflineCoverageRefresh(app, reason);
  }
  app.state.offlineCoverageRefreshTimer = window.setTimeout(() => runOfflineCoverageRefresh(app, reason), delay);
  return Promise.resolve(app.state.offlineCacheCoverage || null);
}

function runOfflineCoverageRefresh(app, reason = 'manual') {
  app.state.offlineCoverageRefreshTimer = 0;
  if (!canRefreshCoverage(app)) return Promise.resolve(app.state.offlineCacheCoverage || null);
  if (app.state.offlineCoverageRefreshRunning) {
    app.state.offlineCoverageRefreshPendingReason = reason || 'pending';
    return Promise.resolve(app.state.offlineCacheCoverage || null);
  }
  app.state.offlineCoverageRefreshRunning = true;
  app.state.offlineCoverageRefreshReason = reason;
  return refreshOfflineCoverage(app)
    .catch(error => {
      recordRuntimeError(app, { area:'offline-coverage', message:error?.message || String(error), at:Date.now(), pass:OFFLINE_COVERAGE_COALESCE_PASS });
      return null;
    })
    .finally(() => {
      app.state.offlineCoverageLastRefreshAt = Date.now();
      app.state.offlineCoverageRefreshRunning = false;
      const pending = app.state.offlineCoverageRefreshPendingReason;
      app.state.offlineCoverageRefreshPendingReason = '';
      if (pending && app.offlineStatus?.installed) requestOfflineCoverageRefresh(app, pending);
    });
}

function canRefreshCoverage(app) {
  return !globalThis.document?.hidden && app.offlineStatus?.isActive?.() !== false;
}


export function getNetworkProfile() {
  const connection = getConnection();
  const effectiveType = String(connection?.effectiveType || '').toLowerCase();
  const saveData = !!connection?.saveData;
  const downlink = Number(connection?.downlink) || 0;
  const rtt = Number(connection?.rtt) || 0;
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  let mode = 'normal';
  let label = '온라인';
  let detail = '일반 네트워크 정책';
  if (!online) {
    mode = 'offline';
    label = '오프라인';
    detail = '서버 요청 대신 준비된 캐시만 사용할 수 있습니다.';
  } else if (saveData) {
    mode = 'degraded';
    label = '절약';
    detail = 'Save-Data 환경으로 프리패치 반경을 줄입니다.';
  } else if (effectiveType.includes('2g')) {
    mode = 'slow';
    label = '저속';
    detail = '2G 계열 연결로 프리패치를 최소화합니다.';
  } else if (effectiveType.includes('3g')) {
    mode = 'degraded';
    label = '제한';
    detail = '3G 계열 연결로 프리패치 반경을 줄입니다.';
  } else if (effectiveType.includes('4g') || downlink >= 3) {
    mode = 'fast';
    label = '빠름';
    detail = '인접 구간 프리패치를 적극적으로 사용할 수 있습니다.';
  }
  return { online, saveData, effectiveType, downlink, rtt, mode, label, detail };
}

export function getOfflineRange(app, current = app?.state?.current) {
  if (!current) return null;
  const chunk = Math.max(1, Number(current.chunk) || 1);
  const total = Math.max(1, Number(current.totalChunks) || 1);
  const radius = getAdaptivePrefetchRadius(app);
  const backward = Math.max(2, Math.ceil(radius / 2));
  const forward = Math.max(4, radius + 2);
  return {
    start: Math.max(1, chunk - backward),
    end: Math.min(total, chunk + forward),
    center: chunk,
    radius,
    totalChunks: total
  };
}

export function updateOfflineStatus(app, { reason = '' } = {}) {
  if (!canRefreshCoverage(app)) return;
  const profile = getNetworkProfile();
  const prefetch = getReaderPrefetchSnapshot(app);
  const coverage = app.state.offlineCacheCoverage || null;
  const download = currentOfflineDownloadStatus(app);
  const mode = profile.mode;
  const label = profile.label;
  const cacheDetail = coverage?.total ? ` · 캐시 ${coverage.cached || 0}/${coverage.total}` : '';
  const activityDetail = download?.running ? ' · 오프라인 저장 중' : (prefetch.running ? ' · 프리패치 중' : '');
  setNetworkBadge(app, mode, label, `${profile.detail}${cacheDetail}${activityDetail}`);
  updateOfflineButton(app, { profile, prefetch, coverage, download, reason });
  updateOfflinePanelText(app, { profile, prefetch, coverage, download });
}

export async function refreshOfflineCoverage(app) {
  if (!canRefreshCoverage(app)) return null;
  const current = app?.state?.current;
  const context = getReaderCacheContextSignature(app, current);
  const status = app.offlineStatus;
  const visibilityGeneration = status?.visibilityGeneration;
  if (!current) {
    app.state.offlineCacheCoverage = null;
    updateOfflineStatus(app, { reason: 'coverage-empty' });
    return null;
  }
  const range = getOfflineRange(app, current);
  if (!range) return null;
  const coverage = await getReaderCacheCoverage(app, current, range);
  if (current !== app.state.current || context !== getReaderCacheContextSignature(app, current)
      || app.offlineStatus !== status || status?.visibilityGeneration !== visibilityGeneration
      || !canRefreshCoverage(app) || coverage.contextValid === false) return null;
  coverage.radius = range.radius;
  coverage.center = range.center;
  app.state.offlineCacheCoverage = coverage;
  updateOfflineStatus(app, { reason: 'coverage' });
  return coverage;
}

function currentOfflineDownloadStatus(app) {
  const download = app.state.offlineDownloadStatus;
  const current = app.state.current;
  return download && current && download.context===getReaderCacheContextSignature(app,current) ? download : null;
}

export function resetOfflineDownloadStatus(app) {
  const controller = app.state.offlineDownloadAbort;
  if (!controller && !app.state.offlineDownloadStatus) return;
  app.state.offlineDownloadAbort = null;
  app.state.offlineDownloadStatus = null;
  controller?.abort();
  app.els.offlineDownloadStatus?.setAttribute('hidden','');
  app.els.offlineDownloadStatusDock?.setAttribute('hidden','');
}

export function setOfflineDownloadStatus(app, patch = {}) {
  const prev = app.state.offlineDownloadStatus || {};
  app.state.offlineDownloadStatus = { ...prev, ...patch, updatedAt: Date.now() };
  updateOfflineStatus(app, { reason: 'download' });
}

function updateOfflineButton(app, info) {
  const btn = app.els.offlineReadyBtn;
  if (!btn) return;
  const novel=app.state.current?.novel;
  const label=novel?.isComic ? novel.comicExtension==='zip'?'ZIP 다운로드':'CBZ 다운로드' : novel?.sourceExtension ? '다운로드' : 'TXT 다운로드';
  btn.classList.remove('is-busy');setUiAttribute(btn,'title',label);setUiAttribute(btn,'aria-label',label);
}

function updateOfflinePanelText(app, { profile, prefetch, coverage, download }) {
  const panel = app.els.offlineDownloadStatus;
  if (!panel || panel.hasAttribute('hidden')) return;
  const view = buildOfflinePanelViewModel({ profile, prefetch, coverage, download });
  const title = panel.querySelector('.offline-download-status__title');
  const meta = app.els.offlineDownloadStatusText;
  const stats = app.els.offlineDownloadStatusStats;
  const fill = app.els.offlineDownloadStatusFill;
  const cancelBtn = app.els.offlineDownloadStatusCancel;
  const retryBtn = app.els.offlineDownloadStatusRetryFailed;
  setUiText(title, view.title);
  if (fill && fill.style.width !== `${view.fillPercent}%`) fill.style.width = `${view.fillPercent}%`;
  setUiText(meta, view.meta);
  setUiText(stats, view.stats);
  if (cancelBtn && cancelBtn.hidden !== !view.cancelVisible) cancelBtn.hidden = !view.cancelVisible;
  if (retryBtn) {
    if (retryBtn.hidden !== !view.retryVisible) retryBtn.hidden = !view.retryVisible;
    setUiText(retryBtn, view.failedChunks.length ? `실패 ${view.failedChunks.length}개 재시도` : '실패 재시도');
  }
}

function retryFailedOfflineChunks(app) {
  const download = currentOfflineDownloadStatus(app);
  if (!download || download.running) return;
  const failedChunks = normalizeOfflineFailedChunks(download.failedChunks);
  if (!failedChunks.length) return;
  app.reader?.prepareOfflineChunks?.(failedChunks, { label: '실패 재시도', confirmLarge: false });
}

function showOfflinePanel(app) {
  app.els.offlineDownloadStatus?.removeAttribute('hidden');
  app.els.offlineDownloadStatusDock?.setAttribute('hidden', '');
  updateOfflineStatus(app, { reason: 'panel-open' });
}

function minimizeOfflinePanel(app) {
  app.els.offlineDownloadStatus?.setAttribute('hidden', '');
  app.els.offlineDownloadStatusDock?.removeAttribute('hidden');
}

function closeOfflinePanel(app, { abort = false } = {}) {
  const running = !!currentOfflineDownloadStatus(app)?.running;
  if (abort) app.state.offlineDownloadAbort?.abort?.();
  app.els.offlineDownloadStatus?.setAttribute('hidden', '');
  if (running && !abort) app.els.offlineDownloadStatusDock?.removeAttribute('hidden');
  else app.els.offlineDownloadStatusDock?.setAttribute('hidden', '');
  updateOfflineStatus(app, { reason: running && !abort ? 'panel-dismiss-running' : 'panel-close' });
}

function getConnection() {
  if (typeof navigator === 'undefined') return null;
  return navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
}
