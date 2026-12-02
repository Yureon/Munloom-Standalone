import {captureSyncContext} from './sync/sync-context.mjs';
import { withReaderHardwareBlocked } from './hardware-reader-loading.mjs';
import { status, toast } from './ui/notifications.mjs';
import { findShortcutAction } from './settings/shortcut-match.mjs';
import { READER_KEYBOARD_NAV_ACTIONS } from './settings/shortcut-model.mjs';
import { installHardwareAccess } from './hardware-access.mjs';
import { installHardwareInput, hardwareActionBlocked } from './hardware-input.mjs';
import { createHardwareActionDispatcher } from './hardware-actions.mjs';
import { UI_ACTION_IDS, dispatchUiAction, hasGamepadModalContext } from './hardware-navigation.mjs';
import { dispatchKeyboardUiEvent } from './keyboard-modal-input.mjs';
import { ensureDeferredUi } from '../core/feature-fragments.mjs';
import { getStorageScopeRevision } from '../core/storage.mjs';
import {navigateLibrarySelectionToReader} from './library-navigation-actions.mjs';

export const LAZY_FEATURE_RUNTIME_PASS = 'v568-lazy-feature-runtime-pass';
export const LAZY_READER_INTENT_PRELOAD_PASS = 'v568-lazy-reader-intent-preload-pass';

const FEATURE_LABELS = {
  reader: '리더',
  search: '본문 검색',
  bookmarks: '북마크',
  readData: '독서 데이터',
  settings: '설정',
  devtools: '진단 도구'
};

function createRuntime(app) {
  const records = new Map();
  const runtime = {
    active:true,
    pass: LAZY_FEATURE_RUNTIME_PASS,
    records,
    isLoaded(name) {
      return runtime.active && app.lazyFeatures === runtime && records.get(name)?.status === 'loaded';
    },
    getApi(name) {
      return runtime.active && app.lazyFeatures === runtime ? records.get(name)?.api || null : null;
    },
    snapshot() {
      return Array.from(records.entries()).map(([name, record]) => ({
        name,
        status: record.status,
        startedAt: record.startedAt || 0,
        loadedAt: record.loadedAt || 0,
        durationMs: record.durationMs || 0,
        error: record.error || ''
      }));
    }
  };
  app.lazyFeatures = runtime;
  return runtime;
}

function featureLoader(app, runtime, name, importer, installer) {
  const isCurrent = () => runtime.active && app.lazyFeatures === runtime;
  const assertCurrent = () => {
    if (!isCurrent()) throw Object.assign(new Error('Feature runtime disposed'), { name:'AbortError' });
  };
  return async function ensureFeature() {
    assertCurrent();
    const current = runtime.records.get(name);
    if (current?.status === 'loaded') return current.api;
    if (current?.promise) return current.promise;

    const startedAt = Date.now();
    const startedPerf = globalThis.performance?.now?.() ?? startedAt;
    const record = {
      name,
      status: 'loading',
      startedAt,
      loadedAt: 0,
      durationMs: 0,
      api: null,
      error: '',
      promise: null
    };
    runtime.records.set(name, record);
    document.documentElement?.setAttribute?.(`data-feature-${name}`, 'loading');
    window.dispatchEvent?.(new CustomEvent('txt-reader:lazy-feature', { detail:{ name, status:'loading', pass:LAZY_FEATURE_RUNTIME_PASS } }));

    record.promise = Promise.resolve()
      .then(() => { assertCurrent(); return importer(); })
      .then(module => { assertCurrent(); return installer(module, assertCurrent); })
      .then(api => {
        assertCurrent();
        const loadedAt = Date.now();
        const loadedPerf = globalThis.performance?.now?.() ?? loadedAt;
        record.status = 'loaded';
        record.loadedAt = loadedAt;
        record.durationMs = Math.max(0, loadedPerf - startedPerf);
        record.api = api || true;
        record.promise = null;
        const perf = globalThis.__TXT_READER_PERF__;
        if (perf && typeof perf === 'object') {
          perf.resources ||= {};
          perf.resources[`feature:${name}`] = { durationMs:record.durationMs, loadedAt, pass:LAZY_FEATURE_RUNTIME_PASS };
        }
        document.documentElement?.setAttribute?.(`data-feature-${name}`, 'loaded');
        window.dispatchEvent?.(new CustomEvent('txt-reader:lazy-feature', { detail:{ name, status:'loaded', durationMs:record.durationMs, pass:LAZY_FEATURE_RUNTIME_PASS } }));
        return record.api;
      })
      .catch(error => {
        if (!isCurrent()) {
          record.status = 'cancelled';
          record.promise = null;
          assertCurrent();
        }
        record.status = 'error';
        record.error = error?.message || String(error);
        record.promise = null;
        document.documentElement?.setAttribute?.(`data-feature-${name}`, 'error');
        window.dispatchEvent?.(new CustomEvent('txt-reader:lazy-feature', { detail:{ name, status:'error', error:record.error, pass:LAZY_FEATURE_RUNTIME_PASS } }));
        toast(app, 'error', `${FEATURE_LABELS[name] || name} 불러오기 실패`, record.error);
        throw error;
      });
    return record.promise;
  };
}

function createReaderFacade(app, ensureReader, runtime) {
  const asyncMethods = [
    'openNovel', 'reloadCurrent', 'loadChunk', 'goRelative', 'goSearchResult', 'goBlock', 'goPercent',
    'goEpisode', 'debugGoChunk', 'goPosition', 'ensureBlockManifest', 'ensureFolderBlockManifest',
    'prepareOfflineChunks', 'loadManualDiagnostics', 'recordManualDiagnostics', 'clearManualDiagnostics', 'exportManualDiagnostics',
    'importManualDiagnostics'
  ];
  const facade = {};
  asyncMethods.forEach(method => {
    facade[method] = (...args) => {
      if(method==='openNovel' && app.profile==='library'){
        const [novel,options={}]=args;
        return Promise.resolve(navigateLibrarySelectionToReader(app,novel,options.episodeId || '',{openOptions:options}));
      }
      const run=()=>ensureReader().then(reader => reader?.[method]?.(...args));
      return method==='openNovel'?withReaderHardwareBlocked(app,run):run();
    };
  });
  facade.getViewportAddress = () => runtime.getApi('reader')?.getViewportAddress?.() || null;
  facade.updateProgress = () => runtime.getApi('reader')?.updateProgress?.();
  facade.persistProgress = () => runtime.getApi('reader')?.persistProgress?.();
  facade.invalidateLayout = () => runtime.getApi('reader')?.invalidateLayout?.();
  facade.__lazy = true;
  return facade;
}

function createBookmarksFacade(ensureBookmarks, runtime) {
  const facade = {};
  ['addCurrent', 'render', 'persist', 'goto'].forEach(method => {
    facade[method] = (...args) => ensureBookmarks().then(bookmarks => bookmarks?.[method]?.(...args));
  });
  facade.__lazy = true;
  return facade;
}

function createSearchFacade(ensureSearch, runtime) {
  const facade = {};
  ['open', 'run', 'move'].forEach(method => {
    facade[method] = (...args) => ensureSearch().then(search => search?.[method]?.(...args));
  });
  ['close', 'updateRemote', 'resetSession', 'resetForReaderChange'].forEach(method => {
    facade[method] = (...args) => runtime.getApi('search')?.[method]?.(...args);
  });
  facade.__lazy = true;
  return facade;
}

function captureLazyIntent(app, runtime, { bookScoped = true } = {}) {
  const state = app.state, current = state.current, session = state.readerSessionId, scope = getStorageScopeRevision();
  return () => runtime.active && app.lazyFeatures === runtime && app.state === state &&
    (!bookScoped || (state.current === current && state.readerSessionId === session)) && scope === getStorageScopeRevision();
}

function createClickReplay(target, isLoaded, ensure, { prepareShell, openShell, onReady, captureContext = () => () => true } = {}) {
  let disposed = false, pending = null;
  const finish = token => {
    if (pending !== token) return;
    pending = null;
    target.disabled = token.disabled;
    onReady?.();
  };
  const handler = event => {
    if (disposed || isLoaded()) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
    if (pending) return;
    const token = { disabled:target.disabled, isCurrent:captureContext() };
    pending = token;
    const valid = () => !disposed && pending === token && target.isConnected &&
      !target.closest?.('[inert],[aria-hidden="true"]') && token.isCurrent();
    target.disabled = true;
    let shellOpened = false;
    if (prepareShell && openShell) {
      Promise.resolve().then(() => { if (valid()) return prepareShell(); }).then(() => {
        if (valid() && !isLoaded()) shellOpened = openShell() === true;
      }).catch(() => {});
    }
    Promise.resolve().then(ensure)
      .then(() => {
        const replay = valid();
        finish(token);
        if (!replay) return;
        if (!shellOpened) target.click();
      })
      .catch(() => finish(token));
  };
  return { handler, dispose() { disposed = true; if (pending) finish(pending); } };
}

export function replayClickAfterLoad(target, isLoaded, ensure, options = {}) {
  if (!target) return () => {};
  const replay = createClickReplay(target, isLoaded, ensure, options);
  const handler = replay.handler;
  target.addEventListener('click', handler, { capture:true });
  return () => { target.removeEventListener('click', handler, { capture:true }); replay.dispose(); };
}

function preloadOnIntent(target, ensure) {
  if (!target) return () => {};
  let requested = false;
  const start = () => {
    if (requested) return;
    requested = true;
    ensure().catch(() => { requested = false; });
  };
  target.addEventListener('pointerover', start, { passive:true });
  target.addEventListener('focusin', start, { passive:true });
  return () => {
    target.removeEventListener('pointerover', start);
    target.removeEventListener('focusin', start);
  };
}



export const NAVIGATION_MODULE_WARMUP_PASS = 'v876-navigation-module-warmup-pass';
const READER_MODULE_PRELOAD_HREF = '/scripts/rebuild/features/reader.mjs';
const LIBRARY_MODULE_PRELOAD_HREF = '/scripts/rebuild/features/library.mjs';

function preloadModuleGraph(href, marker = '') {
  const url = String(href || '');
  if (!url || typeof document === 'undefined') return false;
  const key = `modulepreload:${url}`;
  if (Array.from(document.head?.querySelectorAll?.('link[data-navigation-warmup-key]') || []).some(node => node.dataset?.navigationWarmupKey === key)) return true;
  const link = document.createElement('link');
  link.rel = 'modulepreload';
  link.href = url;
  link.dataset.navigationWarmupKey = key;
  if (marker) link.dataset.navigationWarmupPass = marker;
  document.head?.appendChild?.(link);
  return true;
}

function installReaderLibraryNavigationWarmup(app) {
  const disposers = [];
  const bind = (target, warm) => {
    if (!target) return;
    let started = false;
    const run = () => { if (started) return; started = true; warm(); };
    for (const type of ['pointerover','pointerdown','focusin','touchstart']) target.addEventListener(type, run, { passive:true, capture:type === 'pointerdown' || type === 'touchstart' });
    disposers.push(() => { for (const type of ['pointerover','pointerdown','focusin','touchstart']) target.removeEventListener(type, run, { capture:type === 'pointerdown' || type === 'touchstart' }); });
  };
  if (app?.profile === 'library') {
    const target = app.els?.novelList;
    if (target) {
      let started = false;
      const warmReader = event => {
        if (started) return;
        const element = event?.target instanceof Element ? event.target : null;
        if (!element?.closest?.('.library-shelf-card,.novel-item,.episode-item,[data-library-open]')) return;
        started = true;
        document.documentElement?.setAttribute?.('data-navigation-module-warmup-pass', NAVIGATION_MODULE_WARMUP_PASS);
        preloadModuleGraph(READER_MODULE_PRELOAD_HREF, NAVIGATION_MODULE_WARMUP_PASS);
      };
      for (const type of ['pointerover','pointerdown','focusin','touchstart']) target.addEventListener(type, warmReader, { passive:true, capture:type === 'pointerdown' || type === 'touchstart' });
      disposers.push(() => { for (const type of ['pointerover','pointerdown','focusin','touchstart']) target.removeEventListener(type, warmReader, { capture:type === 'pointerdown' || type === 'touchstart' }); });
    }
  } else {
    const warmLibrary = () => {
      document.documentElement?.setAttribute?.('data-navigation-module-warmup-pass', NAVIGATION_MODULE_WARMUP_PASS);
      preloadModuleGraph(LIBRARY_MODULE_PRELOAD_HREF, NAVIGATION_MODULE_WARMUP_PASS);
    };
    bind(app.els?.menuBtn, warmLibrary);
    bind(document.getElementById?.('empty-library-open'), warmLibrary);
  }
  return () => disposers.forEach(dispose => { try { dispose(); } catch {} });
}

function isEditableTarget(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

function installLazyShortcutBridge(app) {
  const dispatch=id=>Promise.resolve(app.dispatchHardwareAction?.(id)).catch(()=>{});
  const libraryTools={librarySettingsOpen:'settingsOpen',libraryBookmarksOpen:'bookmarksOpen',libraryThemeToggle:'themeToggle'};
  const tools=app.isLibraryProfile?Object.keys(libraryTools):['readerChapterNext','readerChapterPrev','searchOpen','searchNext','searchPrev','settingsOpen','bookmarksOpen','themeToggle'];
  const actions=[...tools,...(app.isLibraryProfile?[]:READER_KEYBOARD_NAV_ACTIONS),...UI_ACTION_IDS];
  const handler = event => {
    if(event.defaultPrevented || event.isComposing || event.keyCode===229 || event.isTrusted===false)return;
    // The topmost modal exclusively handles UI actions. Never let a reader,
    // search or shelf hotkey leak through to the screen behind the modal.
    if(hasGamepadModalContext(document)){
      dispatchKeyboardUiEvent(app,event,app.state.prefs.shortcuts);
      return;
    }
    if(event.repeat || isEditableTarget(event.target))return;
    if(hardwareActionBlocked(app,event.target))return;
    const id=findShortcutAction(app,actions,event);
    if(tools.includes(id)){event.preventDefault();void dispatch(libraryTools[id]||id);return;}
    if(UI_ACTION_IDS.includes(id)&&dispatchUiAction(app,id))event.preventDefault();
  };
  window.addEventListener('keydown', handler);
  app.lazyShortcutRuntimeInstalled = true;
  return () => {
    window.removeEventListener('keydown', handler);
    app.lazyShortcutRuntimeInstalled = false;
  };
}


function installDeferredFeatureIntentBridge(app, runtime, loaders) {
  const replays = new Map();
  const mapping = new Map([
    ['open-read-data-btn', 'readData'],
    ['open-read-data-advanced-btn', 'readData'],
    ['open-dev-debug-btn', 'devtools'],
    ['open-device-management-btn', 'devtools'],
    ['open-device-management-advanced-btn', 'devtools'],
    ['open-custom-css-btn', 'settings'],
    ['open-custom-css-advanced-btn', 'settings'],
    ['open-shortcut-btn', 'settings'],
    ['open-theme-editor-btn', 'settings'],
    ['open-preprocess-editor-btn', 'settings'],
    ['font-modal-btn', 'settings']
  ]);
  const handler = event => {
    const element = event.target instanceof Element ? event.target.closest('[id]') : null;
    const feature = mapping.get(element?.id || '');
    const ensure = loaders[feature];
    if (!feature || !ensure || runtime.isLoaded(feature)) return;
    if (!replays.has(element)) replays.set(element, createClickReplay(element, () => runtime.isLoaded(feature), ensure, {
      captureContext:() => captureLazyIntent(app, runtime, { bookScoped:feature !== 'settings' })
    }));
    replays.get(element).handler(event);
  };
  document.addEventListener('click', handler, { capture:true });
  return () => {
    document.removeEventListener('click', handler, { capture:true });
    replays.forEach(replay => replay.dispose());
    replays.clear();
  };
}

function installReaderIntentPreload(app, ensureReader) {
  if (app?.profile === 'library') return () => {};
  const target = app.els?.novelList;
  if (!target) return () => {};
  const maybePreload = event => {
    const element = event.target instanceof Element ? event.target : null;
    if (!element?.closest?.('.library-shelf-card,.novel-item,.episode-item,[data-library-open]')) return;
    document.documentElement?.setAttribute?.('data-reader-intent-preload-pass', LAZY_READER_INTENT_PRELOAD_PASS);
    ensureReader().catch(() => {});
  };
  target.addEventListener('pointerdown', maybePreload, { passive:true, capture:true });
  target.addEventListener('focusin', maybePreload, { passive:true, capture:true });
  return () => {
    target.removeEventListener('pointerdown', maybePreload, { capture:true });
    target.removeEventListener('focusin', maybePreload, { capture:true });
  };
}

export function installLazyFeatureRuntime(app) {
  app.lazyFeatureCleanup?.();
  const runtime = createRuntime(app);
  const disposers = [];

  const ensureReader = featureLoader(app, runtime, 'reader',
    () => import('./reader.mjs'),
    module => {
      module.installReader(app);
      const api = app.reader;
      status(app, 'sync', '리더 준비 완료', 900);
      return api;
    }
  );
  const ensureBookmarks = featureLoader(app, runtime, 'bookmarks',
    () => ensureDeferredUi(app, 'bookmarks').then(() => import('./bookmarks.mjs')),
    module => {
      module.installBookmarks(app);
      return app.bookmarks;
    }
  );
  const ensureSearch = featureLoader(app, runtime, 'search',
    () => ensureDeferredUi(app, 'search').then(() => import('./search.mjs')),
    module => {
      module.installSearch(app);
      return app.search;
    }
  );
  const ensureReadData = featureLoader(app, runtime, 'readData',
    () => ensureDeferredUi(app, 'read-data').then(() => import('./bookmarks/read-data-modal.mjs')),
    module => {
      module.installReadDataModal(app);
      return module;
    }
  );
  const ensureSettings = featureLoader(app, runtime, 'settings',
    () => ensureDeferredUi(app, 'settings').then(() => import('./theme-settings.mjs')),
    module => {
      module.installThemeAndSettings(app);
      return module;
    }
  );
  const ensureDevtools = featureLoader(app, runtime, 'devtools',
    () => ensureDeferredUi(app, 'devtools').then(() => import('./sync-devtools.mjs')),
    async (module, assertCurrent) => {
      await app.library?.preloadDiagnostics?.();
      assertCurrent();
      module.installDevtools(app);
      return module;
    }
  );

  app.ensureReader = ensureReader;
  app.ensureBookmarks = ensureBookmarks;
  app.ensureSearch = ensureSearch;
  app.ensureReadData = ensureReadData;
  app.ensureSettings = ensureSettings;
  app.ensureDevtools = ensureDevtools;
  app.ensureFeature = name => ({ reader:ensureReader, bookmarks:ensureBookmarks, search:ensureSearch, readData:ensureReadData, settings:ensureSettings, devtools:ensureDevtools }[name]?.());
  app.dispatchHardwareAction=createHardwareActionDispatcher(app,{ensureReader,ensureSettings,ensureSearch,ensureBookmarks});
  const hardware=installHardwareInput(app,app.dispatchHardwareAction);
  disposers.push(()=>hardware.dispose());
  disposers.push(installHardwareAccess(app,{openSettings:async()=>{
    const context=captureSyncContext(app);
    await ensureSettings();
    if(context.isCurrent()&&runtime.active&&app.lazyFeatures===runtime){if(typeof app.openHardwareSettings!=='function')throw new Error('Shortcut dialog unavailable');app.openHardwareSettings();}
  }}));

  app.reader = createReaderFacade(app, ensureReader, runtime);
  app.bookmarks = createBookmarksFacade(ensureBookmarks, runtime);
  app.search = createSearchFacade(ensureSearch, runtime);
  const lazyOpenRecoveryCenter = async options => {
    await ensureDevtools();
    const handler = app.openRecoveryCenter;
    if (typeof handler !== 'function' || handler === lazyOpenRecoveryCenter) return null;
    return handler(options);
  };
  app.openRecoveryCenter = lazyOpenRecoveryCenter;

  const replayClick = (target, feature, ensure, options = {}) => replayClickAfterLoad(target, () => runtime.isLoaded(feature), ensure, {
    ...options, captureContext:() => captureLazyIntent(app, runtime, { bookScoped:feature !== 'settings' })
  });
  disposers.push(replayClick(app.els?.settingsBtn, 'settings', ensureSettings, {
    prepareShell:() => ensureDeferredUi(app, 'settings'),
    openShell:() => {
      const opened = app.openReaderSettings?.();
      if (opened && app.els.settingsPanel) app.els.settingsPanel.dataset.settingsHydrating = 'true';
      return opened;
    },
    onReady:() => { if (app.els.settingsPanel) delete app.els.settingsPanel.dataset.settingsHydrating; }
  }));
  disposers.push(replayClick(app.els?.librarySettingsPageBtn, 'settings', ensureSettings));
  disposers.push(replayClick(app.els?.bookmarkBtn, 'bookmarks', ensureBookmarks));
  disposers.push(replayClick(app.els?.novelSearchBtn, 'search', ensureSearch));
  disposers.push(replayClick(app.els?.openReadDataBtn, 'readData', ensureReadData));
  disposers.push(replayClick(app.els?.openReadDataAdvancedBtn, 'readData', ensureReadData));
  disposers.push(replayClick(app.els?.openDevDebugBtn, 'devtools', ensureDevtools));
  disposers.push(replayClick(app.els?.openDeviceManagementAdvancedBtn, 'devtools', ensureDevtools));
  disposers.push(replayClick(app.els?.themeToggleBtn, 'settings', ensureSettings));

  disposers.push(preloadOnIntent(app.els?.settingsBtn, ensureSettings));
  disposers.push(preloadOnIntent(app.els?.librarySettingsPageBtn, ensureSettings));
  disposers.push(installReaderIntentPreload(app, ensureReader));
  disposers.push(installReaderLibraryNavigationWarmup(app));
  disposers.push(installLazyShortcutBridge(app));
  disposers.push(installDeferredFeatureIntentBridge(app, runtime, { settings:ensureSettings, readData:ensureReadData, devtools:ensureDevtools }));

  app.lazyFeatureCleanup = () => {
    runtime.active = false;
    disposers.splice(0).forEach(dispose => { try { dispose(); } catch {} });
  };
  app.warmSettingsShell = () => ensureDeferredUi(app, 'settings').catch(() => {});
  return runtime;
}
