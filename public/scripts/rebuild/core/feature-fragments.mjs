import { collectElements } from '../features/ui/elements.mjs';

const BUILD = 'rebuild-v1222';
const DEFERRED_UI_BASE = ['/local-reader.html','/local-library.html'].includes(globalThis.location?.pathname) ? new URL('../../../fragments/deferred',import.meta.url).pathname : '/fragments/deferred';
const DEFERRED_STYLE_BASE = new URL('../../../styles/deferred', import.meta.url).pathname;
export const DEFERRED_UI_FRAGMENT_PASS = 'v805-deferred-ui-feature-fragment-pass';
export const DEFERRED_UI_STYLE_PASS = 'v645-deferred-ui-style-recovery-pass';
export const DEFERRED_UI_EDGE_RECOVERY_PASS = 'v662-deferred-ui-edge-recovery-pass';
export const DEFERRED_UI_RUNTIME_CACHE_PASS = 'v805-deferred-ui-runtime-cache-pass';

export const DEFERRED_UI_FEATURES = Object.freeze({
  bookmarks:Object.freeze({
    fragment:`${DEFERRED_UI_BASE}/bookmarks.html?v=${BUILD}`,
    styles:Object.freeze(['common','bookmarks']),
    requiredIds:Object.freeze(['bookmark-overlay'])
  }),
  search:Object.freeze({
    fragment:`${DEFERRED_UI_BASE}/search.html?v=${BUILD}`,
    styles:Object.freeze(['common','search']),
    requiredIds:Object.freeze(['nsearch-overlay','nsearch-panel','nsearch-hide-keyboard','nsearch-coverage-toggle','search-nav-remote'])
  }),
  'read-data':Object.freeze({
    fragment:`${DEFERRED_UI_BASE}/read-data.html?v=${BUILD}`,
    styles:Object.freeze(['common','read-data']),
    requiredIds:Object.freeze(['read-data-overlay'])
  }),
  settings:Object.freeze({
    fragment:`${DEFERRED_UI_BASE}/settings.html?v=${BUILD}&ui=sharing-labels`,
    styles:Object.freeze(['common','settings','hardware-controls']),
    requiredIds:Object.freeze([
      'setting-sharing-ui-marker','shared-font-file','settings-overlay','settings-panel','clear-keyboard-shortcuts-btn','clear-gamepad-shortcuts-btn','custom-css-overlay','custom-css-panel',
      'ui-font-modal-overlay','ui-font-modal','ui-font-file','ui-font-modal-close',
      'site-language-editor-overlay','site-language-editor-modal','shortcut-overlay','account-password-overlay',
      'account-password-modal','shortcut-panel','preprocess-editor-overlay','preprocess-editor-modal',
      'font-modal-overlay','font-modal','theme-editor-overlay','theme-editor-modal','reader-illustrations-toggle','reader-illustration-size-section','reader-illustration-size-slider','reader-illustration-size-val','reader-illustration-size-presets'
    ])
  }),
  devtools:Object.freeze({
    fragment:`${DEFERRED_UI_BASE}/devtools.html?v=${BUILD}&ui=sharing-policy-2`,
    styles:Object.freeze(['common','devtools']),
    requiredIds:Object.freeze([
      'sync-theme-scope-toggle','sync-shortcuts-scope-toggle','recovery-import-file','device-management-overlay','device-management-modal','recovery-center-overlay',
      'recovery-center-modal','devdbg-modal-overlay','devdbg-modal'
    ])
  })
});

const DEFERRED_FEATURE_ORDER = Object.freeze(['bookmarks','search','read-data','settings','devtools']);
const deferredUiPromises = new Map();
const deferredStylePromises = new Map();

function assertCurrentBuildResponse(r){if(r?.headers?.get?.('X-TXT-Reader-Reload-Required')!=='1')return;globalThis.__TXT_READER_REQUIRE_UPDATE__?.({source:'deferred-ui-build-mismatch'});globalThis.dispatchEvent?.(new CustomEvent('txt-reader:build-update-required',{detail:{source:'deferred-ui-build-mismatch'}}));throw Error('TXT_READER_BUILD_MISMATCH')}

function perfStore() {
  if (!globalThis.__TXT_READER_PERF__ || typeof globalThis.__TXT_READER_PERF__ !== 'object') {
    globalThis.__TXT_READER_PERF__ = { version:BUILD, phases:{}, resources:{}, longTasks:[] };
  }
  return globalThis.__TXT_READER_PERF__;
}

function now() { return globalThis.performance?.now?.() ?? Date.now(); }

const DEFERRED_ASSET_RETRYABLE_STATUS = new Set([502,503,504,520,521,522,523,524,525,526,530]);
const DEFERRED_ASSET_RETRY_DELAYS_MS = Object.freeze([0, 900, 2200]);

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, Math.max(0, Number(ms) || 0))); }
function deferredRetryUrl(url, attempt) { return attempt === 0 ? url : `${url}&edge_retry=${attempt}-${Date.now()}`; }

function parseRetryAfterMs(response) {
  const raw = String(response?.headers?.get?.('Retry-After') || '').trim();
  if (!raw) return 0;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.min(10000, Math.max(0, seconds * 1000));
  const date = Date.parse(raw);
  return Number.isFinite(date) ? Math.min(10000, Math.max(0, date - Date.now())) : 0;
}

function cloudflareErrorCode(body = '') {
  const text = String(body || '');
  const match = text.match(/(?:Error\s*|error[_ -]?code[^0-9]*|<span[^>]*class=["']code["'][^>]*>\s*)(10\d{2})\b/i);
  return match ? match[1] : '';
}

function deferredAssetError(url, response, body = '') {
  const statusCode = Number(response?.status) || 0;
  const cfCode = cloudflareErrorCode(body);
  const ray = String(response?.headers?.get?.('cf-ray') || '').trim();
  const details = [statusCode ? `HTTP ${statusCode}` : '네트워크 오류'];
  if (cfCode) details.push(`Cloudflare ${cfCode}`);
  if (ray) details.push(`Ray ${ray}`);
  const error = new Error(`지연 UI 리소스를 불러오지 못했습니다: ${details.join(' · ')}`);
  error.status = statusCode;
  error.cloudflareCode = cfCode;
  error.cfRay = ray;
  error.resourceUrl = url;
  return error;
}

async function fetchDeferredAsset(url, { accept, asText = false } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt < DEFERRED_ASSET_RETRY_DELAYS_MS.length; attempt += 1) {
    const baseDelay = DEFERRED_ASSET_RETRY_DELAYS_MS[attempt];
    if (baseDelay) await sleep(baseDelay);
    const requestUrl = deferredRetryUrl(url, attempt);
    let response = null;
    try {
      response = await fetch(requestUrl, {
        credentials:'same-origin',
        cache:attempt === 0 ? 'force-cache' : 'no-store',
        headers:{ Accept:accept || '*/*' }
      });
      assertCurrentBuildResponse(response);
      const body = asText || !response.ok ? await response.text() : '';
      if (response.ok) return asText ? body : true;
      lastError = deferredAssetError(url, response, body);
      if (!DEFERRED_ASSET_RETRYABLE_STATUS.has(Number(response.status))) throw lastError;
      const retryAfter = parseRetryAfterMs(response);
      if (retryAfter) await sleep(retryAfter);
    } catch (error) {
      if (error?.message === 'TXT_READER_BUILD_MISMATCH') throw error;
      lastError = error?.status ? error : deferredAssetError(url, response, '');
      const status = Number(lastError?.status) || 0;
      if (status && !DEFERRED_ASSET_RETRYABLE_STATUS.has(status)) throw lastError;
    }
  }
  throw lastError || new Error('지연 UI 리소스를 불러오지 못했습니다.');
}

function styleUrl(key) { return `${DEFERRED_STYLE_BASE}/${key}.css?v=${BUILD}`; }

function ensureDeferredStyle(key) {
  // Panels share common CSS. Reuse its pending load before touching the DOM.
  if (deferredStylePromises.has(key)) return deferredStylePromises.get(key);
  const url = styleUrl(key);
  const selector = `link[data-deferred-ui-style-key="${key}"][data-deferred-ui-style-pass="${DEFERRED_UI_STYLE_PASS}"]`;
  const existing = document.querySelector(selector);
  if (existing?.dataset?.deferredUiStyleLoaded === '1') return Promise.resolve(true);
  if (existing) existing.remove();
  const startedAt = now();
  const promise = (async () => {
    let lastError = null;
    for (let attempt = 0; attempt < DEFERRED_ASSET_RETRY_DELAYS_MS.length; attempt += 1) {
      const baseDelay = DEFERRED_ASSET_RETRY_DELAYS_MS[attempt];
      if (baseDelay) await sleep(baseDelay);
      const href = deferredRetryUrl(url, attempt);
      try {
        await new Promise((resolve, reject) => {
          const link = document.createElement('link');
          link.rel = 'stylesheet';
          link.href = href;
          link.dataset.deferredUiStylePass = DEFERRED_UI_STYLE_PASS;
          link.dataset.deferredUiStyleKey = key;
          link.dataset.deferredUiStyleAttempt = String(attempt);
          link.onload = () => { link.dataset.deferredUiStyleLoaded = '1'; resolve(true); };
          link.onerror = () => { link.remove(); reject(deferredAssetError(url, null, '')); };
          document.head.append(link);
        });
        perfStore().resources[`deferredUiCss:${key}`] = {
          durationMs:Math.max(0, now() - startedAt), href, attempts:attempt + 1
        };
        return true;
      } catch (error) { lastError = error; }
    }
    throw lastError || new Error(`지연 UI 스타일 적용 실패: ${key}`);
  })().then(result => {
    // The connected, loaded link owns the cache after completion. Keeping a
    // resolved promise here would prevent recovery if that link is removed.
    deferredStylePromises.delete(key);
    return result;
  }, error => {
    deferredStylePromises.delete(key);
    throw error;
  });
  deferredStylePromises.set(key, promise);
  return promise;
}

function refreshElements(app) {
  // Old settings markup nests deferred layers inside its transformed/scrolling
  // body. Fixed-position dialogs must be body children, just like fresh roots.
  const settings=document.getElementById('settings-panel');
  if(settings){
    const ids=[...DEFERRED_UI_FEATURES.settings.requiredIds,'settings-adult-tags-overlay'];
    for(const id of ids){
      if(id==='settings-panel'||!(/(?:-overlay|-modal|-panel)$/.test(id)||id==='shared-font-file'||id==='ui-font-file'))continue;
      const node=document.getElementById(id);
      if(node&&settings.contains(node))document.body.append(node);
    }
  }

  // Same-version clients may reuse a cached settings fragment from before the
  // page-motion policy was retired. Remove its obsolete row before binding UI.
  document.getElementById('reader-page-respect-reduced-motion')?.closest?.('.toggle-row')?.remove?.();
  const fresh = collectElements();
  app.els = Object.assign(app.els || {}, fresh);
  app.refreshDeferredUiBindings?.();
  return app.els;
}

function featureConfig(feature) {
  const key = String(feature || '').trim();
  const config = DEFERRED_UI_FEATURES[key];
  if (!config) throw new Error(`알 수 없는 지연 UI 기능: ${key || '(empty)'}`);
  return { key, config };
}

function hasCompleteFeature(config) {
  return config.requiredIds.every(id => !!document.getElementById(id));
}

async function ensureDeferredUiFeature(app, feature) {
  const { key, config } = featureConfig(feature);
  // Reader entrypoints omit global scroll-to-top assets from cold boot.
  // Pages that already own the eager control must not fetch the lazy loader.
  if (!document.querySelector('script[src*="/scripts/scroll-to-top.js"]')) {
    void import('./scroll-to-top-loader.mjs')
      .then(module => module.ensureScrollToTop())
      .catch(() => {});
  }
  if (deferredUiPromises.has(key)) return deferredUiPromises.get(key);
  const startedAt = now();
  const promise = (async () => {
    const stylesReady = Promise.all(config.styles.map(ensureDeferredStyle));
    const alreadyPresent = hasCompleteFeature(config);
    // Fetch the fragment while CSS loads; the former sequential waterfall held
    // the first settings click behind both network trips.
    const htmlReady = alreadyPresent ? null : fetchDeferredAsset(config.fragment, { accept:'text/html', asText:true });
    const [, html] = await Promise.all([stylesReady, htmlReady]);
    if (hasCompleteFeature(config)) {
      refreshElements(app);
      document.documentElement.dataset.deferredUiStyleRecoveryPass = DEFERRED_UI_STYLE_PASS;
      document.documentElement.dataset.deferredUiEdgeRecoveryPass = DEFERRED_UI_EDGE_RECOVERY_PASS;
      document.documentElement.dataset.deferredUiRuntimeCachePass = DEFERRED_UI_RUNTIME_CACHE_PASS;
      return true;
    }
    {
      const missingIds = config.requiredIds.filter(id => !html.includes(`id="${id}"`));
      if (missingIds.length) throw new Error(`지연 UI 조각이 올바르지 않습니다(${key}): ${missingIds.join(', ')}`);
      const template = document.createElement('template');
      template.innerHTML = html;
      for (const node of Array.from(template.content.children)) {
        const id = node.id || '';
        if (id && document.getElementById(id)) continue;
        document.body.append(node.cloneNode(true));
      }
      if (!hasCompleteFeature(config)) throw new Error(`지연 UI 조각 복구가 완료되지 않았습니다: ${key}`);
      refreshElements(app);
      perfStore().resources[`deferredUiHtml:${key}`] = {
        durationMs:Math.max(0, now() - startedAt),
        bytes:new Blob([html]).size,
        href:config.fragment
      };
      document.documentElement.dataset.deferredUiFragmentPass = DEFERRED_UI_FRAGMENT_PASS;
      document.documentElement.dataset.deferredUiRuntimeCachePass = DEFERRED_UI_RUNTIME_CACHE_PASS;
      window.dispatchEvent?.(new CustomEvent('txt-reader:deferred-ui-ready', { detail:{ pass:DEFERRED_UI_FRAGMENT_PASS, feature:key } }));
      return true;
    }
  })()
    .then(result => { deferredUiPromises.delete(key); return result; })
    .catch(error => {
      deferredUiPromises.delete(key);
      throw error;
    });
  deferredUiPromises.set(key, promise);
  return promise;
}

export async function ensureDeferredUi(app, feature = 'all') {
  if (feature === 'all') {
    await Promise.all(DEFERRED_FEATURE_ORDER.map(key => ensureDeferredUiFeature(app, key)));
    return true;
  }
  return ensureDeferredUiFeature(app, feature);
}
