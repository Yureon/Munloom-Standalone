import { ApiClient } from './core/api.mjs';
try { globalThis.performance?.setResourceTimingBufferSize?.(2048); } catch {}
import { REBUILD_VERSION, stableDeviceId, getPreprocessSignature } from './core/utils.mjs';
import { createState } from './state/app-state.mjs';
import { openOptionsFromSnapshot } from './features/library-paths.mjs';
import { installUi, showReader, toast } from './features/ui.mjs';
import { installClientPerformanceMetrics, markPerformancePhase, finalizeBootPerformance } from './core/performance-metrics.mjs';
import {scheduleForegroundIdle} from './core/foreground-idle.mjs';

export const MAIN_LAZY_BOOT_PASS = 'v568-main-lazy-boot-pass';
export const MAIN_PERFORMANCE_PHASE_PASS = 'v569-main-performance-phase-pass';
export const SEPARATE_LIBRARY_READER_PAGE_PASS = 'v574-separate-library-reader-page-pass';
export const LIBRARY_NAVIGATION_RESTORE_PASS = 'v575-library-navigation-restore-pass';
export const BOOT_PROMISE_RECOVERY_PASS = 'v610-boot-promise-recovery-pass';
export const READER_COLD_OPEN_WATERFALL_PASS = 'v870-reader-cold-open-waterfall-pass';

let activeBootPromise = null;

export function normalizeProfile(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'mobile') return 'mobile';
  if (raw === 'library') return 'library';
  return 'site';
}

export function boot(options = {}) {
  if (window.__TXT_READER_REBUILD_BOOT_OK__ && window.TxtReaderRebuild) return Promise.resolve(window.TxtReaderRebuild);
  if (activeBootPromise) return activeBootPromise;
  activeBootPromise = runBoot(options).catch(async (error) => {
    try {
      const { cleanupFailedBoot } = await import('./core/boot-recovery.mjs');
      cleanupFailedBoot(window.TxtReaderRebuild);
    } catch {}
    window.__TXT_READER_REBUILD_BOOT_STARTED__ = false;
    window.__TXT_READER_REBUILD_BOOT_OK__ = false;
    window.TxtReaderRebuild = null;
    throw error;
  }).finally(() => {
    activeBootPromise = null;
  });
  return activeBootPromise;
}

async function runBoot(options = {}) {
  const profile = normalizeProfile(
    options.profile ||
    window.__TXT_READER_CLIENT_PROFILE__ ||
    document.body?.dataset.clientProfile ||
    'site'
  );

  window.__TXT_READER_REBUILD_BOOT_STARTED__ = true;
  markPerformancePhase('bootStart', { pass:MAIN_PERFORMANCE_PHASE_PASS, profile });
  document.documentElement.dataset.clientProfile = profile;
  document.documentElement.dataset.mainLazyBootPass = MAIN_LAZY_BOOT_PASS;
  document.body?.setAttribute('data-client-profile', profile);
  document.body?.classList.add(`reader-${profile}`);

  const deviceId = stableDeviceId();
  const isLocalLibrary=options.local===true && ['/local-reader.html','/local-library.html'].includes(location.pathname);
  const api = isLocalLibrary ? (profile==='library'?new (await import('./local/library-api.mjs')).LocalLibraryApi({deviceId}):new (await import('./local/reader-api.mjs')).LocalReaderApi({deviceId})) : new ApiClient({ deviceId });
  let scopeBootstrap;
  try{scopeBootstrap = isLocalLibrary
    ? {snapshot:await api.userAccessSnapshot(),scope:(await import('./core/storage.mjs')).setStorageScope('',{localDevice:true}),migration:null}
    : await import('./core/user-scope-bootstrap.mjs').then(module => module.bootstrapUserScope(api));
  }catch(error){api.dispose?.();throw error;}
  // Fetch after authentication, but overlap transport with local initialization.
  // Apply the response only at the existing hydration boundary (after ACL work).
  const serverStateRequest = (typeof api.userStateBootstrap === 'function' ? api.userStateBootstrap({timeoutMs:8000}) : api.userState({timeoutMs:8000})).then(data => ({ data }), error => ({ error }));
  // Fetch the boot-only appearance runtime while server state is in flight. Applying it
  // still waits for the existing server-state hydration boundary below.
  const appearanceRuntimeRequest = import('./features/settings/appearance-runtime.mjs');
  const serverLanguageRequest = isLocalLibrary ? Promise.resolve(null) : import('./features/settings/site-language-runtime.mjs').then(m=>m.fetchServerDefaultLanguage());
  const state = createState({ profile });
  if(isLocalLibrary){state.prefs.readerCache=false;state.prefs.preprocess={};state.isLocalReader=true;document.body.dataset.localReader='true';}
  state.userId = String(scopeBootstrap?.snapshot?.userId || '');
  state.userAccessSnapshot = scopeBootstrap?.snapshot || null;
  state.userStorageScope = scopeBootstrap?.scope || 'anonymous';
  state.userStorageMigration = scopeBootstrap?.migration || null;
  const app = {
    isLocalLibrary,
    profile,
    isMobileProfile: profile === 'mobile',
    isLibraryProfile: profile === 'library',
    separateLibraryReaderPages: true,
    state,
    api,
    els: {},
    closeSidebar: null,
    openLayer: null,
    closeLayer: null,
    reader: null,
    library: null,
    bookmarks: null,
    search: null
  };
  window.TxtReaderRebuild = app;
  api.attach?.(app);
  installClientPerformanceMetrics(app);
  const progressHydrationRequest = import('./core/progress-hydration.mjs').then(m=>m.hydratePersistedProgress(app, { bootstrapOnly:true })).catch(error=>{
    if (profile !== 'library') throw error;
    app.state.progressPersistenceHydrated = {ok:false,error:error?.message || String(error),at:Date.now()};
  });
  if (profile !== 'library') await progressHydrationRequest;

  const earlyReaderTarget = profile === 'library' ? { novelId:'', episodeId:'', source:'' } : readReaderTargetFromLocation();
  const hasReaderRestoreIntent = profile !== 'library' && !!(earlyReaderTarget.novelId || app.state.progress.lastRead?.novelId);
  if (hasReaderRestoreIntent) startReaderModulePrefetch(app, earlyReaderTarget.novelId ? 'url-target' : 'last-read');

  installUi(app);
  await import('./features/control-layout.mjs').then(m=>m.installControlLayout(app));
  markPerformancePhase('uiInstalled');
  await import('./features/lazy-features.mjs').then(module => module.installLazyFeatureRuntime(app));
  let libraryStartupRequest = null;
  if (profile === 'library') {
    await import('./features/library.mjs').then(module => module.installLibrary(app));
    const startup = await import('./features/library-page-startup.mjs');
    libraryStartupRequest = startup.startLibraryPageStartup(app);
  } else {
    await import('./features/reader-library-bridge.mjs').then(module => module.installReaderLibraryBridge(app));
  }

  await import('./core/user-scope-bootstrap.mjs').then(module => module.initializeAccessBootstrap(app, scopeBootstrap, { deferRestrictedDetails:profile === 'library' }));
  if (profile !== 'library' && hasReaderRestoreIntent) {
    const restoreSnap = app.state.progress.lastRead || null;
    const targetNovelId = earlyReaderTarget.novelId || restoreSnap?.novelId || '';
    const targetReason = earlyReaderTarget.novelId ? 'url-target' : 'last-read';
    const contextPrefetch = startReaderTargetContextPrefetch(app, targetNovelId, targetReason);
    startReaderFirstChunkPrefetch(app, contextPrefetch, {
      novelId:targetNovelId,
      episodeId:earlyReaderTarget.episodeId || (String(restoreSnap?.novelId || '') === String(targetNovelId) ? String(restoreSnap?.episodeId || '') : ''),
      chunk:String(restoreSnap?.novelId || '') === String(targetNovelId) ? restoreSnap?.chunk : null
    }, targetReason);
  }
  await import('./core/progress-storage.mjs').then(module => module.deleteLegacyUnscopedProgressState()).catch(() => false);
  await import('./features/sync/server-state-hydration.mjs').then(module => module.hydrateServerState(app, { serverStateRequest, deferPendingWrites:!isLocalLibrary }));
  if(isLocalLibrary){const localBookData=await import('./local/book-data.mjs');app.localBookEdit=localBookData.persistLocalBookEdit;state.localBookDataBaseline=localBookData.localBookSnapshot(state);await localBookData.recoverLocalBookEdits(app);}
  if(isLocalLibrary){state.prefs.readerCache=false;state.prefs.preprocess={};}
  const languageRuntime=await import('./features/settings/site-language-runtime.mjs');
  state.serverDefaultLanguage=(await serverLanguageRequest)?.language||languageRuntime.readCachedServerDefaultLanguage();
  if(isLocalLibrary){
    // Use the last settings used on this *browser/device* even when no network
    // or account session exists. Device switches never alter local reading data.
    const {readBridgedDeviceSettings}=await import('./local/device-preferences-bridge.mjs');
    const deviceSettings=readBridgedDeviceSettings();
    (await import('./core/appearance-history.mjs')).applyLocalReaderAppearance(app,deviceSettings);
    if(deviceSettings.gamepad||deviceSettings.gamepadBindings){
      const {applySharedGamepadBindings,sharedGamepadBindings}=await import('./features/settings/gamepad-model.mjs');
      state.prefs.gamepad=applySharedGamepadBindings(state.prefs.gamepad,deviceSettings.gamepadBindings);
      state.prefs.gamepadBindings=sharedGamepadBindings(state.prefs.gamepad);
    }
    state.localReaderDevicePrefsHydrated=true;
    state.prefs.readerCache=false;state.prefs.preprocess={};
    // Offline reader must apply the same device override as the offline shelf.
    // Do not persist this temporary override into account-synced preferences.
    try{
      const override=localStorage.getItem('txtReaderOfflineLanguage');
      const last=localStorage.getItem('txtReaderLastAccountLanguage');
      const fallback=last&&last!=='auto'?last:state.serverDefaultLanguage;
      const chosen=override&&override!=='follow'?override:fallback;
      if(chosen){
        state.prefs.siteLanguage=(await import('./features/settings/site-language-runtime.mjs')).normalizeSiteLanguage(chosen);
        if(state.prefs.siteLanguage.startsWith('site:')){
          const code=state.prefs.siteLanguage.slice(5);
          try{
            // Resolve the separately cached language asset at runtime.
            const url=new URL(`../offline-language/${code}.mjs`,import.meta.url);
            const {default:pack}=await import(url.href);
            const fallbackCode=code==='ja'?await import('../standalone-language-ja.mjs')
              :code.startsWith('zh-')?await import('../standalone-language-zh.mjs'):null;
            const fallback=code==='ja'?fallbackCode?.JAPANESE_STANDALONE_PACK:fallbackCode?.CHINESE_STANDALONE_PACKS?.find(item=>item.id===code);
            state.siteLanguages=[{...pack,map:{...(fallback?.map||{}),...pack.map}}];
          }catch{} // Unbundled owner packs can still be fetched when online.
        }
      }
    }catch{}
  }
  markPerformancePhase('serverStateHydrated');
  await appearanceRuntimeRequest.then(module => module.applyRuntimePrefs(app));
  const fontPreparation=appearanceRuntimeRequest.then(module => module.prepareReaderFont(app));
  if (isLocalLibrary || profile !== 'library' || /^['"]/.test(app.state.prefs.uiFontFamily || '')) await fontPreparation;
  if(isLocalLibrary){const [fonts,appearance]=await Promise.all([import('./local/font-runtime.mjs'),appearanceRuntimeRequest]);fonts.installLocalFontRuntime(app,appearance.applyRuntimePrefs);}
  if(isLocalLibrary)(await import('./local/input-preferences-runtime.mjs')).installLocalInputPreferences(app);
  markPerformancePhase('appearanceApplied', { pass:READER_COLD_OPEN_WATERFALL_PASS });
  if (profile === 'library') {
    await libraryStartupRequest;
    await progressHydrationRequest;
    // Apply hydrated badges/preferences without sending another catalog request.
    const shelfScrollView = app.state.libraryViewMode === 'shelf'
      ? (await import('./features/library-shelf-scroll-view.mjs')).captureShelfScrollView(app.els.novelList) : null;
    const scrollAnchor = app.state.libraryViewMode !== 'shelf' ? app.library.captureScrollAnchor?.() : null;
    app.library.render({source:'library-settings-ready',resetScroll:false,followActive:false,shelfScrollView,scrollAnchor});
    markPerformancePhase('libraryReady', { count:app.state.libraryShelfItems?.length || 0, pass:SEPARATE_LIBRARY_READER_PAGE_PASS });
  } else {
    showReader(app, 'empty');
    const target = earlyReaderTarget;
    if (target.novelId) {
      try {
        await openReaderTarget(app, target);
      } catch (error) {
        showReader(app, 'empty');
        window.__TXT_READER_ENTRY_FAILED__?.(error);
        toast(app, 'error', '작품 열기 실패', error?.message || String(error));
      }
    } else await restoreLastRead(app);
    markPerformancePhase('lastReadRestoreComplete', { restored:!!app.state.current, target:target.novelId || '' });
  }
  if(!isLocalLibrary)await import('./features/sync/periodic-device-sync.mjs').then(module => module.installPeriodicDeviceSync(app));
  window.__TXT_READER_REBUILD_BOOT_OK__ = true;
  finalizeBootPerformance();
  if (profile !== 'library') {
    app.settingsWarmupCleanup?.();
    app.settingsWarmupCleanup=scheduleForegroundIdle(()=>app.warmSettingsShell?.(),{isCurrent:()=>window.TxtReaderRebuild===app&&app.lazyFeatures?.active!==false});
  }
  console.info(`[txt-reader] ${REBUILD_VERSION} ${profile} boot ok · ${MAIN_LAZY_BOOT_PASS}`);
  return app;
}

function startReaderTargetContextPrefetch(app, novelId, reason = 'restore') {
  const id = String(novelId || '').trim();
  if (!id || typeof app.library?.ensureNovelLoaded !== 'function') return null;
  if (app.readerTargetContextPrefetchPromise && app.readerTargetContextPrefetchNovelId === id) return app.readerTargetContextPrefetchPromise;
  app.readerTargetContextPrefetchNovelId = id;
  markPerformancePhase('readerTargetContextPrefetchStarted', { novelId:id, reason, pass:READER_COLD_OPEN_WATERFALL_PASS });
  const request = Promise.resolve(app.library.ensureNovelLoaded(id)).then(async novel => {
    if (novel?.isMultiFile && typeof app.library?.ensureNovelEpisodes === 'function') await app.library.ensureNovelEpisodes(novel);
    markPerformancePhase('readerTargetContextPrefetchReady', { novelId:id, reason, multi:!!novel?.isMultiFile, pass:READER_COLD_OPEN_WATERFALL_PASS });
    return novel;
  }, error => {
    markPerformancePhase('readerTargetContextPrefetchReady', { novelId:id, reason, error:error?.message || String(error), pass:READER_COLD_OPEN_WATERFALL_PASS });
    throw error;
  });
  app.readerTargetContextPrefetchPromise = request;
  request.catch(() => {});
  return request;
}

function readerFirstChunkPrefetchKey(novelId, episodeId, chunk) {
  return `${String(novelId || '')}::${String(episodeId || '')}::${Number(chunk) === -1 ? -1 : Math.max(1, Number(chunk) || 1)}`;
}

function startReaderFirstChunkPrefetch(app, novelPromise, target = {}, reason = 'restore') {
  if (!novelPromise || !target.novelId) return null;
  app.readerFirstChunkPrefetch?.controller.abort();
  const controller = new AbortController();
  const pending = { novelId:String(target.novelId), key:'', promise:null, controller };
  pending.promise = Promise.resolve(novelPromise).then(async novel => {
    if (!novel || controller.signal.aborted) return null;
    const { findProgressSnapshotForNovel } = await import('./features/library-model.mjs');
    if (controller.signal.aborted) return null;
    const provisional = findProgressSnapshotForNovel(app.state, novel);
    const episodeId = String(target.episodeId || provisional?.episodeId || (novel.isMultiFile ? novel.episodes?.[0]?.id || '' : ''));
    const chunk = Number(target.chunk) === -1 ? -1 : Math.max(1, Number(target.chunk || provisional?.chunk) || 1);
    const key = readerFirstChunkPrefetchKey(novel.id, episodeId, chunk);
    const readerModule = await (app.readerModulePrefetchPromise || import('./features/reader.mjs'));
    if (controller.signal.aborted) return null;
    const preprocess = { ...app.state.prefs.preprocess };
    pending.key = key;
    pending.preprocessSignature = getPreprocessSignature(preprocess);
    markPerformancePhase('readerFirstChunkPrefetchStarted', { novelId:String(novel.id || ''), episodeId, chunk, reason, pass:READER_COLD_OPEN_WATERFALL_PASS });
    const payload = await readerModule.prefetchReaderOpenPayload(app, novel, { episodeId, chunk, preprocess, signal:controller.signal });
    if (controller.signal.aborted) return null;
    markPerformancePhase('readerFirstChunkPrefetchReady', { novelId:String(novel.id || ''), episodeId, chunk, reason, pass:READER_COLD_OPEN_WATERFALL_PASS });
    return { key, novelId:String(novel.id || ''), episodeId, chunk, payload };
  }, () => null).catch(error => {
    if (!controller.signal.aborted) markPerformancePhase('readerFirstChunkPrefetchReady', { novelId:String(target.novelId || ''), reason, error:error?.message || String(error), pass:READER_COLD_OPEN_WATERFALL_PASS });
    return null;
  });
  app.readerFirstChunkPrefetch = pending;
  return pending.promise;
}

async function resolveReaderFirstChunkPrefetch(app, novel, options = {}) {
  const pending = app.readerFirstChunkPrefetch;
  if (!pending) return null;
  const episodeId = String(options.episodeId || (novel?.isMultiFile ? novel.episodes?.[0]?.id || '' : ''));
  const chunk = Number(options.chunk) === -1 ? -1 : Math.max(1, Number(options.chunk) || 1);
  const expectedKey = readerFirstChunkPrefetchKey(novel?.id, episodeId, chunk);
  // Progress hydration may select another episode or chunk. Its open must
  // never wait for an obsolete speculative request to finish.
  const currentSignature = () => getPreprocessSignature(app.state.prefs.preprocess);
  if (pending.novelId !== String(novel?.id || '') || pending.key !== expectedKey || pending.preprocessSignature !== currentSignature()) {
    pending.controller.abort();
    app.readerFirstChunkPrefetch = null;
    return null;
  }
  const result = await pending.promise.catch(() => null);
  if (app.readerFirstChunkPrefetch === pending) app.readerFirstChunkPrefetch = null;
  return result?.key === expectedKey && pending.preprocessSignature === currentSignature() ? result.payload || null : null;
}

function startReaderModulePrefetch(app, reason = 'restore') {
  if (app.readerModulePrefetchPromise) return app.readerModulePrefetchPromise;
  markPerformancePhase('readerModulePrefetchStarted', { reason, pass:READER_COLD_OPEN_WATERFALL_PASS });
  const request = import('./features/reader.mjs').then(module => {
    markPerformancePhase('readerModulePrefetchReady', { reason, pass:READER_COLD_OPEN_WATERFALL_PASS });
    return module;
  }, error => {
    markPerformancePhase('readerModulePrefetchReady', { reason, error:error?.message || String(error), pass:READER_COLD_OPEN_WATERFALL_PASS });
    throw error;
  });
  // Keep this as a fetch/parse warm-up only. The lazy feature runtime remains the
  // sole owner of installReader(), ACL-sensitive open order, and retry/error UI.
  app.readerModulePrefetchPromise = request;
  request.catch(() => {});
  return request;
}

function readReaderTargetFromLocation(locationObject = globalThis.location) {
  try {
    const url = new URL(locationObject?.href || '', globalThis.location?.origin || 'http://local.invalid');
    return {
      novelId:String(url.searchParams.get('novelId') || '').trim(),
      episodeId:String(url.searchParams.get('episodeId') || '').trim(),
      openIntent:String(url.searchParams.get('openIntent') || '').slice(0,100),
      source:String(url.searchParams.get('from') || '').trim()
    };
  } catch {
    return { novelId:'', episodeId:'', source:'' };
  }
}

async function openReaderTarget(app, target = {}) {
  const routeIntent=target.openIntent ? await import('./features/reader-route-intent.mjs') : null;
  const explicit=routeIntent?.readReaderOpenIntent(String(target.novelId || ''),String(target.openIntent || ''));
  let novel = app.state.novelById.get(target.novelId);
  if (!novel && app.readerTargetContextPrefetchNovelId === String(target.novelId || '') && app.readerTargetContextPrefetchPromise) {
    try { novel = await app.readerTargetContextPrefetchPromise; } catch {}
  }
  if (!novel && typeof app.library?.ensureNovelLoaded === 'function') novel = await app.library.ensureNovelLoaded(target.novelId);
  if (!novel) throw new Error('선택한 작품을 찾을 수 없습니다.');
  markPerformancePhase('readerProgressHydrationStarted', { novelId:String(novel.id || ''), pass:READER_COLD_OPEN_WATERFALL_PASS });
  const progressPromise = import('./core/progress-novel-hydration.mjs').then(module => module.hydrateProgressForNovel(app, novel, { episodeId:String(target.episodeId || '') }));
  const episodesPromise = novel.isMultiFile && typeof app.library?.ensureNovelEpisodes === 'function'
    ? app.library.ensureNovelEpisodes(novel)
    : Promise.resolve(novel);
  await Promise.all([progressPromise, episodesPromise]);
  markPerformancePhase('readerProgressHydrationReady', { novelId:String(novel.id || ''), pass:READER_COLD_OPEN_WATERFALL_PASS });
  const snap = await import('./features/library-model.mjs').then(module => module.findProgressSnapshotForNovel(app.state, novel));
  const explicitEpisodeId = String(target.episodeId || '');
  // Library selection resumes directly. The separate continue/restart prompt was
  // redundant with saved progress and added an extra step on every library open.
  const episodeId = explicitEpisodeId || snap?.episodeId || null;
  const openOptions = {...openOptionsFromSnapshot({ episodeId }, snap),...(explicit || {})};
  openOptions.prefetchedData = await resolveReaderFirstChunkPrefetch(app, novel, openOptions);
  const opened = await app.reader.openNovel(novel, openOptions);
  if (!opened) throw new Error('본문을 열지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.');
  routeIntent?.finishReaderOpenIntent(String(target.novelId || ''),String(target.openIntent || ''));
}

async function restoreLastRead(app) {
  const bootstrapSnap = app.state.progress.lastRead || null;
  if (!bootstrapSnap || !bootstrapSnap.novelId) return;
  let novel = app.state.novelById.get(bootstrapSnap.novelId);
  if (!novel && typeof app.library?.ensureNovelLoaded === 'function') {
    try { novel = await app.library.ensureNovelLoaded(bootstrapSnap.novelId); } catch {}
  }
  if (!novel) return;
  try {
    markPerformancePhase('readerProgressHydrationStarted', { novelId:String(novel.id || ''), restore:true, pass:READER_COLD_OPEN_WATERFALL_PASS });
    const progressPromise = import('./core/progress-novel-hydration.mjs').then(module => module.hydrateProgressForNovel(app, novel, { episodeId:String(bootstrapSnap.episodeId || '') }));
    const episodesPromise = novel.isMultiFile && typeof app.library?.ensureNovelEpisodes === 'function'
      ? app.library.ensureNovelEpisodes(novel)
      : Promise.resolve(novel);
    await Promise.all([progressPromise, episodesPromise]);
    markPerformancePhase('readerProgressHydrationReady', { novelId:String(novel.id || ''), restore:true, pass:READER_COLD_OPEN_WATERFALL_PASS });
    const snap = await import('./features/library-model.mjs').then(module => module.findProgressSnapshotForNovel(app.state, novel)) || bootstrapSnap;
    const openOptions = openOptionsFromSnapshot({ episodeId: snap.episodeId || null }, snap);
    openOptions.prefetchedData = await resolveReaderFirstChunkPrefetch(app, novel, openOptions);
    await app.reader.openNovel(novel, openOptions);
  } catch (e) {
    toast(app, 'info', '자동 복원 실패', e.message || String(e));
  }
}
