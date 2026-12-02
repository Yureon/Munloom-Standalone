import { CURRENT_BUILD_ID } from '../version.mjs';

export const DEFERRED_SCROLL_TO_TOP_PASS = 'v873-reader-scroll-to-top-deferred-pass';

let installPromise = null;

function existing(selector) {
  try { return document.querySelector(selector); } catch (_) { return null; }
}

function ensureStyle() {
  if (existing('link[href*="/styles/scroll-to-top.css"]')) return Promise.resolve(true);
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `/styles/scroll-to-top.css?v=${CURRENT_BUILD_ID}`;
    link.dataset.readerScrollTopAsset = DEFERRED_SCROLL_TO_TOP_PASS;
    link.onload = () => resolve(true);
    link.onerror = () => { link.remove?.(); reject(new Error('scroll-to-top style load failed')); };
    (document.head || document.documentElement).append(link);
  });
}

function ensureScript() {
  if (existing('script[src*="/scripts/scroll-to-top.js"]')) return Promise.resolve(true);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `/scripts/scroll-to-top.js?v=${CURRENT_BUILD_ID}`;
    script.async = true;
    script.defer = true;
    script.dataset.readerScrollTopAsset = DEFERRED_SCROLL_TO_TOP_PASS;
    script.setAttribute('data-cfasync', 'false');
    script.onload = () => resolve(true);
    script.onerror = () => { script.remove?.(); reject(new Error('scroll-to-top script load failed')); };
    (document.head || document.documentElement).append(script);
  });
}

function record(startedAt, error = '') {
  const perf = globalThis.__TXT_READER_PERF__;
  if (!perf || typeof perf !== 'object') return;
  perf.resources ||= {};
  perf.resources.deferredUiScrollTop = {
    durationMs:Math.max(0, (globalThis.performance?.now?.() ?? Date.now()) - startedAt),
    pass:DEFERRED_SCROLL_TO_TOP_PASS,
    ...(error ? { error } : {})
  };
}

export function ensureScrollToTop() {
  if (installPromise) return installPromise;
  const startedAt = globalThis.performance?.now?.() ?? Date.now();
  // Keep ownership of both loads until both settle. Otherwise a retry after
  // one failure can mistake the other pending DOM node for a loaded asset.
  installPromise = Promise.allSettled([ensureStyle(), ensureScript()])
    .then(results => {
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
      document.documentElement.dataset.deferredScrollToTopPass = DEFERRED_SCROLL_TO_TOP_PASS;
      record(startedAt);
      return true;
    })
    .catch(error => {
      delete document.documentElement.dataset.deferredScrollToTopPass;
      record(startedAt, error?.message || String(error));
      return false;
    })
    .then(result => {
      // A loaded DOM asset is the cache; a later removal must be recoverable.
      installPromise = null;
      return result;
    });
  return installPromise;
}
