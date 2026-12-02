import {sampleReaderOpenFrames,waitForReaderMeasurementFonts} from './reader/open-frame-timing.mjs';
import { bindAnnotationSelection } from './reader/annotation-selection.mjs';
import { readerControlPrefs, applyImageReaderDisplay, applyReaderAppearance, applyReaderTypography, imageHorizontalDirection, comicAutoCropForImage, setComicPinchPreview, imageDisplayPrefs, comicPanOrigin, createComicZoomMemory } from './reader/control-prefs.mjs';
import { withReaderHardwareBlocked } from './hardware-reader-loading.mjs';
import { hydrateOfflineIllustrations, retainOfflineIllustrationsForNovel } from '../core/offline-store.mjs';
import { cancelReaderPositionCorrections, classifyPagedReaderScroll, clearPagedNativeScrollActivity } from './reader/page-intent.mjs';
import { clamp, debounce, formatPercent, throttle } from '../core/utils.mjs';
import { persistProgress } from '../state/app-state.mjs';
import { actionToast, setToolbarTitle, showReader, status, toast } from './ui.mjs';
import { recordRuntimeError } from '../core/runtime-errors.mjs';
import {
  ensureVirtualState,
  resetVirtualDocument,
  rebuildVirtualRows,
  snapshotVirtualScroll,
  scheduleVirtualRender,
  pauseVirtualIdleWork,
  resumeVirtualIdleWork,
  renderVirtual,
  scrollToVirtualTarget,
  captureVirtualViewportAnchor,
  restoreVirtualViewportAnchor,
  isProgrammaticSliderScrollEvent,
  isProgrammaticReaderScrollEvent,
  markProgrammaticReaderScroll,
  clearPendingSliderMeasureTarget,
  getVisibleChunk,
  getViewportAddress,
  getChunkViewportState,
  invalidateVirtualLayout as invalidateVirtualLayoutCore,
  hasVirtualChunkRows,
  markVirtualScrollActivity
} from './reader/virtual-layout.mjs';
import { installJumpPanel } from './reader/jump-panel.mjs';
import {captureInternalChapterViewportAddress,prepareInternalChapterOpen,warmInternalChapters,jumpInternalChapter,loadInternalChapters,prepareInternalChapterRecovery,getChapterPattern,saveChapterPattern} from './reader/internal-chapters.mjs';
import {trustedChapterIndex,navigateRelativeChapter} from './reader/chapter-navigation.mjs';
import {activeChapterView,selectChapterView,chapterViewChunks,chapterViewNeighbors,chapterSliderPosition} from './reader/chapter-view.mjs';
import {chapterScanRangeAllowed,chapterScanBudget,CHAPTER_SCAN_MAX_CHARS} from './reader/chapter-pagination-budget.mjs';
import {splitContentBlocks} from './reader/text-blocks.mjs';
import {installInternalChapterControls} from './reader/internal-chapter-controls.mjs';
import {createReaderChromeAnchor} from './reader/chrome-anchor.mjs';
import {captureReaderPageTextAnchor,measureReaderPageAnchor} from './reader/paged-page-geometry.mjs';
import { prepareOffline, prepareOfflineChunks, setChunkLoading, toggleFullscreen } from './reader/dom-actions.mjs';
import { chunkKey, maybeExtendChunks, warmAdjacentChunks, scheduleChunkEdgeIntent, schedulePruneChunkWindow } from './reader/chunk-window.mjs';
import { rememberRecent, saveProgress, updateProgressFromViewport, updateNav, checkRemoteProgressOnResume, cancelRemoteProgressProbe, clearProgressConflictNotice } from './reader/progress.mjs';
import { createReaderScrollSideEffectScheduler } from './reader/scroll-side-effects.mjs';
import { applyBlockManifest, applyFolderBlockManifest, hasBlockManifest, hasFolderBlockManifest, resetCoordinateState, resolveGlobalBlock, ratioToChunkTarget } from './reader/coordinates.mjs';
import { captureReaderCacheWrite, readChunkPayloadFromCache } from './reader/cache-store.mjs';
import { installPrefetchQueue, abortReaderPrefetch } from './reader/prefetch-queue.mjs';
import { installOfflineStatus, resetOfflineDownloadStatus } from './reader/offline-status.mjs';
import { commitLoadedChunk, reportChunkLoadFailure, waitForReaderConnection } from './reader/load-chunk-side-effects.mjs';
import { buildReaderManifestFailureReport, rememberReaderFailureReport } from './reader/failure-reporting.mjs';
import { buildReaderChunkNavigationIntent, buildReaderOpenNovelLoadIntent } from './reader/navigation-intent.mjs';
import { buildReaderOpenCurrentState, clearReaderOpenDeferredTimers, resetReaderOpenRuntimeState } from './reader/open-state.mjs';
import { isReaderRequestCurrent, manifestRequestKey, resetReaderRequestScope as resetReaderRequestScopeCore, resolveReaderChunkLoadJoin } from './reader/request-guards.mjs';
import { createReaderKeyboardNavigation } from './reader/keyboard-navigation.mjs';
import { installReaderPagedBridge, isReaderPaged } from './reader/paged-mode-bridge.mjs';

let readerManualDiagnosticsModulePromise = null;
function loadReaderManualDiagnosticsModule() {
  if (!readerManualDiagnosticsModulePromise) {
    readerManualDiagnosticsModulePromise = import('./reader/manual-diagnostics-storage.mjs').catch(error => {
      readerManualDiagnosticsModulePromise = null;
      throw error;
    });
  }
  return readerManualDiagnosticsModulePromise;
}

async function runReaderManualDiagnosticsAction(app, method, ...args) {
  const module = await loadReaderManualDiagnosticsModule();
  module.loadReaderManualDiagnosticsHistory?.(app);
  return module?.[method]?.(app, ...args);
}

const READER_INTERACTION_PASS = 'v143-reader-interaction-pass';
const READER_CACHE_WARMUP_PASS = 'v144-reader-cache-warmup-pass';
const READER_MOBILE_STABILITY_PASS = 'v146-mobile-interaction-stability-pass';
const READER_SCROLL_BUFFER_PASS = 'v147-reader-scroll-buffer-pass';
const READER_VELOCITY_BUFFER_PASS = 'v149-reader-velocity-buffer-pass';
const READER_SEARCH_JUMP_STABILITY_PASS = 'v151-reader-search-jump-stability-pass';
const READER_TAP_ZONE_PASS = 'v281-reader-third-tap-zone-pass';
const READER_EPISODE_BOUNDARY_SCROLL_BEYOND_PASS = 'v357-reader-episode-scroll-beyond-pass';
const READER_EPISODE_BOUNDARY_LOCK_PASS = 'v359-reader-episode-boundary-lock-pass';
const READER_JUMP_PANEL_EPISODE_SELECT_PASS = 'v362-reader-jump-panel-episode-select-pass';
const READER_SEARCH_MULTI_EPISODE_JUMP_PASS = 'v363-reader-search-multi-episode-jump-pass';
const READER_MULTI_FILE_LOCAL_SLIDER_PASS = 'v380-reader-multi-file-local-slider-pass';
const READER_MANIFEST_TOTAL_CHUNKS_NAV_REFRESH_PASS = 'v424-reader-manifest-total-chunks-nav-refresh-pass';
const READER_LOADED_CHUNK_APPEND_NOOP_PASS = 'v456-reader-loaded-chunk-append-noop-pass';
const READER_LIVE_SCROLL_PROGRESS_PASS = 'v464-reader-live-scroll-progress-pass';
const READER_SLIDER_RATIO_SCROLL_ANCHOR_PASS = 'v464-reader-slider-ratio-scroll-anchor-pass';
const READER_SLIDER_BLOCK_DIRECT_ANCHOR_PASS = 'v465-reader-slider-block-direct-anchor-pass';
const READER_EPISODE_BOUNDARY_PULL_CONFIRM_PASS = 'v471-reader-episode-boundary-pull-confirm-pass';
const READER_EPISODE_BOUNDARY_PULL_INDICATOR_PASS = 'v471-reader-episode-boundary-pull-indicator-pass';
const READER_EPISODE_BOUNDARY_PREV_PULL_PASS = 'v472-reader-episode-boundary-prev-pull-pass';
const READER_FULL_FILE_CHAR_PROGRESS_PASS = 'v472-reader-full-file-char-progress-pass';
const READER_PREV_BOUNDARY_TOP_INDICATOR_PASS = 'v473-reader-prev-boundary-top-indicator-pass';
const READER_SLIDER_CHAR_TARGET_ANCHOR_PASS = 'v474-reader-slider-nearest-char-anchor-pass';
const READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS = 'v475-reader-slider-measured-char-anchor-pass';
const READER_NAV_SLIDER_RELEASE_COMMIT_PASS = 'v515-reader-nav-slider-release-commit-pass';
const READER_NAV_SLIDER_IN_WINDOW_JUMP_PASS = 'v520-reader-nav-slider-in-window-jump-pass';
const READER_FOLDER_MANIFEST_WINDOW_PASS = 'v542-reader-folder-manifest-window-pass';
export const CONTENT_WORKER_RETRY_UX_PASS = 'v569-content-worker-retry-ux-pass';
const READER_VIEWPORT_TRANSITION_ANCHOR_PASS = 'v521-reader-viewport-transition-anchor-pass';
const READER_EPISODE_BOUNDARY_PULL_THRESHOLD_PX = 88;
export const READER_TRANSACTIONAL_OPEN_PASS = 'v765-reader-transactional-open-pass';

export function installReader(app) {
  app.readerCleanup?.();
  const disposers = [];
  const on = (target, type, handler, options) => {
    if (!target) return;
    target.addEventListener(type, handler, options);
    disposers.push(() => target.removeEventListener(type, handler, options));
  };
  const saveProgressDebounced = debounce(() => saveProgress(app), 650);
  const scrollSideEffects = createReaderScrollSideEffectScheduler(app, {
    updateProgressFromViewport,
    saveProgressDebounced,
    minProgressIntervalMs: app.isMobileProfile ? 96 : 0,
    maybeExtendChunks: (targetApp, loader) => { if (!document.hidden) return maybeExtendChunks(targetApp, loader); },
    loadChunk: (chunk, mode, options) => loadChunk(app, chunk, mode, options)
  });
  app.state.scrollSideEffects = scrollSideEffects;
  app.state.readerSaveProgressDebounced = saveProgressDebounced;
  app.readerChromeAnchor=createReaderChromeAnchor(app,{
    beforeCorrection:target=>{
      const v=ensureVirtualState(app);v.pendingScrollTarget=null;v.pendingFocusTries=0;
      clearPendingSliderMeasureTarget(app,{phase:'reader-chrome',clearProgrammaticScroll:true});
      markProgrammaticReaderScroll(app,{source:'reading-mode',durationMs:250,scrollTop:target});
    },
    onCorrection:()=>{scheduleVirtualRender(app);app.readerPages?.refresh?.();},
    onSettled:()=>{updateProgressFromViewport(app);saveProgressDebounced();}
  });
  disposers.push(()=>{app.readerChromeAnchor?.dispose();app.readerChromeAnchor=null;});
  const onScroll = throttle(() => {
    if (document.hidden || app.state.readerPassiveWorkPaused) return;
    // The spread transaction already renders its staging window and commits
    // progress in onMove. Do not persist or extend a provisional viewport.
    const pagedScroll=classifyPagedReaderScroll(app);
    if(pagedScroll==='staging')return;
    if(pagedScroll){
      // A committed page is authoritative. Let its controller reconcile
      // native clamping before exporting progress from the viewport.
      app.readerPages?.refresh?.();
      scheduleVirtualRender(app);
      if(pagedScroll!=='committed'){updateProgressFromViewport(app);saveProgressDebounced();}
      return;
    }
    if(app.readerPages?.ownsActiveSpreadPosition?.())return;
    app.readerPages?.refresh?.();
    if (isProgrammaticSliderScrollEvent(app) || isProgrammaticReaderScrollEvent(app)) {
      scheduleVirtualRender(app);
      updateProgressFromViewport(app);
      saveProgressDebounced();
      if (app.state) app.state.readerLiveScrollProgressPass = READER_LIVE_SCROLL_PROGRESS_PASS;
      return;
    }
    markVirtualScrollActivity(app, { source: 'scroll' });
    scheduleVirtualRender(app);
    scrollSideEffects.schedule();
    if (app.state) app.state.readerLiveScrollProgressPass = READER_LIVE_SCROLL_PROGRESS_PASS;
  }, 32);
  const onResize = debounce(() => invalidateVirtualLayout(app, { reason: 'window-resize', preserveViewportAnchor: true }), 160);
  const captureViewportTransitionAnchor = (reason, options = {}) => captureReaderViewportTransitionAnchor(app, reason, options);
  const restoreViewportTransitionAnchor = reason => restoreReaderViewportTransitionAnchor(app, reason);
  const handleViewportTransition = (reason, options = {}) => {
    if (options.capture !== false) captureViewportTransitionAnchor(reason);
    clearPendingSliderMeasureTarget(app, { phase: 'viewport-transition', reason, clearProgrammaticScroll: true });
    restoreViewportTransitionAnchor(reason);
  };
  const toggleFullscreenWithAnchor = trigger => {
    app.readerChromeAnchor?.cancel();
    captureViewportTransitionAnchor(`fullscreen-toggle-${trigger || 'unknown'}`, { force: true });
    return toggleFullscreen();
  };
  const keyboardNavigation = createReaderKeyboardNavigation(app, {
    scrollPage:(dir, source, options) => scrollReaderByPage(app, dir, source, options),
    cancelScroll:() => cancelReaderTapAnimation(app, { preserveSpreadPosition:true }),
    toggleFullscreen:() => toggleFullscreenWithAnchor('shortcut'),
    toggleChrome:() => toggleReaderChrome(app),
    openLibrary:() => app.openSidebar?.(),
    onBoundary:dir => {
      const chunks = Array.from(app.state.loadedChunks?.keys?.() || []).map(Number);
      const atTop = dir < 0 && chunks.length && Math.min(...chunks) <= chapterViewChunks(app.state.current).first && isReaderAtEpisodeTop(app);
      const atBottom = dir > 0 && isReaderAtEpisodeBottom(app);
      if (!atTop && !atBottom) return false;
      const opening = atTop ? openPrevEpisodeFromBoundary(app, 'keyboard') : openNextEpisodeFromBoundary(app, 'keyboard');
      opening.catch(error => recordRuntimeError(app, { area:'reader-keyboard-boundary', message:error?.message || String(error) }));
      return true;
    }
  });
  const onKeyDown = keyboardNavigation.handle;

  app.reader = {
    hardwareAction:actionId => keyboardNavigation.handle({target:app.els.reader,preventDefault(){},repeat:false},actionId),
    hardwareChapter:dir => navigateReaderButton(app,dir),
    openNovel: (novel, opts = {}) => openNovel(app, novel, opts),
    reloadCurrent: () => reloadCurrent(app),
    loadChunk: (chunk, mode = 'replace', options = {}) => loadChunk(app, chunk, mode, options),
    goRelative: dir => goRelative(app, dir),
    goSearchResult: result => goSearchResult(app, result),
    goBlock: (globalBlockIndex = 0, options = {}) => goBlock(app, globalBlockIndex, options),
    goPercent: (ratio = 0, options = {}) => goPercent(app, ratio, options),
    goEpisode: (episodeId, options = {}) => goEpisode(app, episodeId, options),
    refreshInternalChapters:()=>refreshInternalChapters(app),
    prepareChapterEndPagination:()=>prepareChapterEndPagination(app),
    getChapterPattern:()=>getChapterPattern(app.state.current?.novel),
    setChapterPattern:(pattern,signal)=>setChapterPattern(app,pattern,signal),
    openChapterList:()=>app.internalChapterControls?.open(),
    goInternalChapter:(id,options={})=>jumpInternalChapter(app,id,address=>goPosition(app,address),options),
    debugGoChunk: (chunk, options = {}) => goChunkInternal(app, chunk, options),
    goPosition: address => goPosition(app, address),
    ensureBlockManifest: options => ensureBlockManifest(app, options),
    ensureFolderBlockManifest: options => ensureFolderBlockManifest(app, options),
    prepareOfflineChunks: (chunks, options = {}) => prepareOfflineChunks(app, chunks, options),
    getViewportAddress: () => getViewportAddress(app),
    updateProgress: () => { updateProgressFromViewport(app); saveProgressDebounced(); },
    persistProgress: () => saveProgress(app, { immediate:true }),
    invalidateLayout: () => invalidateVirtualLayout(app),
    applyImageCropLayout: change => {
      const reason = 'comic-crop';
      captureViewportTransitionAnchor(reason,{force:true});
      change();
      invalidateVirtualLayout(app,{reason});
      restoreViewportTransitionAnchor(reason);
    },
    syncReadingMode: () => app.readerPages?.sync?.(),
    loadManualDiagnostics: () => runReaderManualDiagnosticsAction(app, 'loadReaderManualDiagnosticsHistory'),
    recordManualDiagnostics: (entry = {}, promptFn = null) => runReaderManualDiagnosticsAction(app, 'promptAndAppendReaderManualDiagnosticsSnapshot', entry, promptFn),
    clearManualDiagnostics: () => runReaderManualDiagnosticsAction(app, 'clearReaderManualDiagnosticsHistory'),
    exportManualDiagnostics: () => runReaderManualDiagnosticsAction(app, 'exportReaderManualDiagnosticsHistory'),
    importManualDiagnostics: (payload = null) => runReaderManualDiagnosticsAction(app, 'importReaderManualDiagnosticsHistory', payload)
  };

  const pageMode = installReaderPagedBridge(app, {
    prepareFrame:({force}={})=>renderVirtual(app,{force:force===true}),
    chapterPagination:()=>{const c=app.state.current;if(!c||c.novel?.isComic)return null;const view=activeChapterView(c);if(!view&&Number(c.totalChunks)>1&&!hasBlockManifest(app))return null;return {...chapterViewChunks(c),origin:view?.start??0};},
    capture:(textAnchor, { columnsChanged } = {}) => {
      const viewport = captureVirtualViewportAnchor(app, { source:'reading-mode' });
      if (!columnsChanged) return {viewport};
      const address = app.state.current ? getViewportAddress(app) : null;
      const row = textAnchor?.rowId && app.state.readerVirtual?.rows?.find(item => item.id === textAnchor.rowId);
      if (row && address && Number.isFinite(textAnchor.offset)) Object.assign(address,{chunk:row.chunk,blockIndex:row.blockIndex,
        globalBlockIndex:row.globalBlockIndex,charIndex:(Number(row.start)||0)+textAnchor.offset});
      return {viewport,address};
    },
    relayout:anchor => {
      invalidateVirtualLayoutCore(app);
      if (anchor?.address?.blockIndex >= 0) scrollToVirtualTarget(app,{...anchor.address,source:'nav-slider',directScroll:true,charAnchor:true});
      else if (anchor?.viewport) restoreVirtualViewportAnchor(app, anchor.viewport, { source:'reading-mode', explicit:true });
      updateProgressFromViewport(app);
    },
    extend:async dir => {
      const c = app.state.current, reader = app.els.reader;
      const range=chapterViewChunks(c);
      const chunks = Array.from(app.state.loadedChunks?.keys?.() || []).map(Number).filter(chunk=>chunk>=range.first && chunk<=range.last);
      if (!c || !chunks.length) return;
      const min = Math.min(...chunks), max = Math.max(...chunks);
      if (dir > 0 && reader.scrollHeight-reader.scrollTop-reader.clientHeight < reader.clientHeight*(Number(readerControlPrefs(app).readerPageCount) === 2 ? 3 : 1)+8 && max < range.last)
        await loadChunk(app, max+1, 'append', { source:'page-navigation' });
      else if (dir < 0 && reader.scrollTop < reader.clientHeight+8 && min > range.first)
        await loadChunk(app, min-1, 'prepend', { source:'page-navigation' });
    },
    readMeasurementChunk:(chunk,options)=>readChapterMeasurementChunk(app,chunk,options),
    stageMeasurementTerminal:async(entries,{valid,restore,signal}={})=>{
      for(const entry of [...entries].reverse()){
        if(!valid?.())return false;
        if(app.state.loadedChunks.has(entry.chunk))continue;
        let data=entry.measurementOnly ? await app.api.content({novelId:app.state.current.novel.id,chunk:entry.chunk,preprocess:app.state.prefs.preprocess},{signal,deferLocalIllustrations:true}) : await hydrateOfflineIllustrations({...entry,currentChunk:entry.chunk,__blocks:entry.blocks,__fromReaderCache:true},{signal});
        if(data?.contentHash!==entry.contentHash||Number(data.currentChunk)!==entry.chunk||Number(data.totalChunks)!==entry.totalChunks||data.measurementOnly===true||data.fileCharStart!==entry.fileCharStart||data.content!==entry.content)return false;
        let lease;
        try{
          if(data.__localIllustrations){lease=await app.api.prepareLocalIllustrationPayload(data,{signal,current:valid});data=lease.data;}
          if(entry.measurementOnly){
            const geometry=items=>JSON.stringify((items||[]).map(({id,offset,width,height})=>[id,offset,width,height]));
            if(geometry(data.illustrations)!==geometry(entry.illustrations))return false;
          }
          if(!valid())return false;
          const loaded=await loadChunk(app,entry.chunk,'prepend',{source:'chapter-independent-end-index',prefetchedData:data,canCommit:valid,incrementalLayout:false});
          if(!loaded||!valid()||!restore?.())return false;
        }finally{lease?.release();}
      }
      return valid?.()===true;
    },
    recoverGap:async (chunk,{valid,direction=1}={})=>{
      const c=app.state.current,range=chapterViewChunks(c);
      if(!valid?.()||c?.novel?.isComic||!Number.isSafeInteger(chunk)||chunk<range.first||chunk>range.last||app.state.loadingChunks?.size)return null;
      return loadChunk(app,chunk,direction<0?'prepend':'append',{source:'page-gap-recovery',incrementalLayout:false,canCommit:valid});
    },
    beforeTurn:source => {
      scrollSideEffects.cancel();
      clearPagedNativeScrollActivity(app);
      cancelReaderPositionCorrections(app);
      clearPendingSliderMeasureTarget(app,{phase:'page-intent',reason:source,clearProgrammaticScroll:true});
    },
    beforeMove:(target,source) => {
      cancelReaderTapAnimation(app, { keepPageIntent:true });
      clearPendingSliderMeasureTarget(app, { phase:'page-navigation', reason:source, clearProgrammaticScroll:true });
      markProgrammaticReaderScroll(app, { source:'page-navigation', durationMs:180, scrollTop:target });
    },
    onMove:(dir,source) => {
      scheduleVirtualRender(app);
      updateProgressFromViewport(app); saveProgressDebounced();
      scrollSideEffects.schedule(); scheduleReaderInteractionWarmup(app, dir, source);
      app.restoreComicInlineZoom?.();
      app.api?.sweepComicImages?.();
    },
    onTurnRollback:()=>{updateProgressFromViewport(app);saveProgressDebounced();},
    onTurnFinished:({repaired}={})=>{const v=ensureVirtualState(app);if(repaired||v.pagePruneDeferred){v.pagePruneDeferred=false;schedulePruneChunkWindow(app,{source:'page-recovery-finished'});}},
    onComicHalfMove:() => { updateProgressFromViewport(app);saveProgressDebounced();app.restoreComicInlineZoom?.(); },
    onMeasure:() => updateProgressFromViewport(app),
    beforeAnchorRestore:target => {
      clearPendingSliderMeasureTarget(app,{phase:'reading-mode',reason:'restore measured character',clearProgrammaticScroll:true});
      markProgrammaticReaderScroll(app,{source:'reading-mode',durationMs:250,scrollTop:target});
    },
    onAnchorRestored:() => { updateProgressFromViewport(app);saveProgressDebounced(); },
    isAtStart:() => isReaderAtEpisodeTop(app),
    onBoundary:(dir,source) => {
      if (!['page-button','keyboard','tap'].includes(source) && getReaderEpisodeBoundaryMode(app) !== 'scrollBeyond') return false;
      const boundarySource=source==='tap'?'tap-boundary':'page-boundary';
      if (dir < 0 && isReaderAtEpisodeTop(app)) return openPrevEpisodeFromBoundary(app, boundarySource);
      if (dir > 0 && (isReaderAtEpisodeBottom(app) || (pageMode.isAtEnd() && Math.max(...Array.from(app.state.loadedChunks?.keys?.() || [0]).map(Number)) >= app.state.current.totalChunks))) return openNextEpisodeFromBoundary(app, boundarySource);
      return false;
    },
    onError:error => toast(app, 'error', '페이지 이동 실패', error.message || String(error))
  });

  app.internalChapterControls=installInternalChapterControls(app,{jump:id=>app.reader.goInternalChapter(id),beforeCorrection:target=>{
    const v=ensureVirtualState(app);v.pendingScrollTarget=null;v.pendingFocusTries=0;
    clearPendingSliderMeasureTarget(app,{phase:'internal-chapter',clearProgrammaticScroll:true});
    markProgrammaticReaderScroll(app,{source:'reading-mode',durationMs:250,scrollTop:target});
  },onSettled:()=>{updateProgressFromViewport(app);saveProgressDebounced();}});
  let appearanceGestures = null;
  let appearanceGesturesDisposed = false;
  import('./reader/appearance-gestures.mjs').then(module => {
    if (appearanceGesturesDisposed) return;
    appearanceGestures = module.installReaderAppearanceGestures(app, {
      onBegin:() => {
        keyboardNavigation.cancel();
        resetEpisodeBoundaryPull(app, { hide:true, reason:'appearance-gesture' });
        clearPendingSliderMeasureTarget(app, { phase:'appearance-gesture', clearProgrammaticScroll:true });
        return captureVirtualViewportAnchor(app, { source:'appearance-gesture' });
      },
      apply:(patch, anchor) => {
        const layoutChanged = 'readerFontSize' in patch || 'lineHeight' in patch;
        if ('readerFontSize' in patch) app.els.content.style.fontSize = `${patch.readerFontSize}px`;
        if ('lineHeight' in patch) app.els.content.style.lineHeight = String(patch.lineHeight);
        if ('brightness' in patch) applyReaderAppearance(app);
        if (layoutChanged) {
          invalidateVirtualLayoutCore(app);
          restoreVirtualViewportAnchor(app, anchor, { source:'appearance-gesture', explicit:true });
          app.reader.updateProgress();
        }
      },
      tap:(x,y) => { handleReaderTap(app,x,y); markReaderSuppressNextClick(app,500); },
      swipe:(dx,dy,duration) => {
        const moved = handleReaderSwipe(app, { dx,dy,duration,pointerType:'touch' });
        if (moved) markReaderSuppressNextClick(app,500);
        return moved;
      }
    });
  }).catch(error => recordRuntimeError(app, { area:'reader-appearance-gestures', message:error?.message || String(error) }));
  ensureVirtualState(app);
  installPrefetchQueue(app);
  installOfflineStatus(app, { on });
  installReaderInteractionControls(app, { on });
  disposers.push(bindAnnotationSelection(app,on));
  on(document, 'fullscreenchange', () => handleViewportTransition('fullscreenchange', { capture: false }));
  on(document, 'webkitfullscreenchange', () => handleViewportTransition('webkitfullscreenchange', { capture: false }));
  on(window, 'txt-reader-pseudo-fullscreen-change', () => handleViewportTransition('pseudo-fullscreen-change', { capture: false }));
  on(window, 'txt-reader-viewport-fit', () => restoreViewportTransitionAnchor('viewport-fit'));
  if (window.visualViewport) {
    on(window.visualViewport, 'resize', () => handleViewportTransition('visual-viewport-resize', { capture: false }), { passive: true });
  }
  on(app.els.prevBtn, 'click', () => navigateReaderButton(app, -1));
  on(app.els.nextBtn, 'click', () => navigateReaderButton(app, 1));
  let blockedGesture = false;
  let blockedGestureUntil = 0;
  let sliderValueBeforeGesture = '';
  let sliderTouchStart = null;
  let sliderTouchHorizontal = false;
  const gestureStartsAtSystemEdge = (x, y) => {
    const width = window.visualViewport?.width || window.innerWidth;
    const height = window.visualViewport?.height || window.innerHeight;
    return x < 32 || x > width - 32 || y > height - 18;
  };
  const blockEdgeGesture = ev => {
    const touch = ev.touches?.[0];
    if (ev.pointerType && ev.pointerType !== 'touch' && ev.pointerType !== 'pen') return;
    if (!touch && !ev.pointerType) return;
    const x = touch ? touch.clientX : ev.clientX;
    const y = touch ? touch.clientY : ev.clientY;
    if (!gestureStartsAtSystemEdge(x, y)) {
      if (!blockedGesture) {
        blockedGestureUntil = 0;
        if (!sliderTouchStart) {
          sliderTouchStart = { x, y };
          sliderTouchHorizontal = false;
          sliderValueBeforeGesture = app.els.navSlider.value;
        }
        markNavSliderSeeking(app, true);
      }
      return;
    }
    blockedGesture = true;
    blockedGestureUntil = Date.now() + 700;
    sliderTouchStart = null;
    app.state.navSliderPendingCommit = false;
    sliderValueBeforeGesture = app.els.navSlider.value;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  };
  on(app.els.navSlider, 'pointerdown', blockEdgeGesture, { capture:true });
  on(app.els.navSlider, 'touchstart', blockEdgeGesture, { capture:true, passive:false });
  on(app.els.navSlider, 'touchmove', ev => {
    const touch = ev.touches?.[0];
    if (!touch || !sliderTouchStart || blockedGesture) return;
    const dx = Math.abs(touch.clientX - sliderTouchStart.x);
    const dy = Math.abs(touch.clientY - sliderTouchStart.y);
    if (dy > 12 && dy > dx * 1.2) {
      blockedGesture = true;
      blockedGestureUntil = Date.now() + 700;
      app.state.navSliderPendingCommit = false;
      app.els.navSlider.value = sliderValueBeforeGesture;
      markNavSliderSeeking(app, false);
    } else if (dx > 12 && dx > dy) sliderTouchHorizontal = true;
  }, { passive:true });
  on(app.els.navSlider, 'pointerdown', () => { if (!blockedGesture) markNavSliderSeeking(app, true); });
  const rejectBlockedSliderChange = ev => {
    if (!blockedGesture && Date.now() > blockedGestureUntil) return false;
    ev.preventDefault();
    app.els.navSlider.value = sliderValueBeforeGesture;
    return true;
  };
  on(app.els.navSlider, 'input', ev => {
    if (rejectBlockedSliderChange(ev)) return;
    const ratio = (Number(ev.target.value) || 0) / 1000;
    markNavSliderSeeking(app, true);
    rememberNavSliderPendingCommit(app, ratio, 'input');
    // Touch sliders commit after release. Vertical system gestures must never
    // preview (which would already move the reader before cancellation).
    if (!sliderTouchStart || sliderTouchHorizontal) previewSliderPosition(app, ratio);
  });
  on(app.els.navSlider, 'change', ev => {
    if (rejectBlockedSliderChange(ev)) return;
    rememberNavSliderPendingCommit(app, (Number(ev.target.value) || 0) / 1000, 'change');
    commitNavSliderPosition(app, (Number(ev.target.value) || 0) / 1000, 'change');
  });
  const releaseSlider = trigger => {
    if (blockedGesture || Date.now() <= blockedGestureUntil) {
      app.els.navSlider.value = sliderValueBeforeGesture;
      blockedGesture = false;
      sliderTouchStart = null;
      sliderTouchHorizontal = false;
      markNavSliderSeeking(app, false);
      return;
    }
    sliderTouchStart = null;
    sliderTouchHorizontal = false;
    commitNavSliderRelease(app, trigger);
  };
  on(app.els.navSlider, 'pointerup', () => releaseSlider('pointerup'));
  on(app.els.navSlider, 'touchend', () => releaseSlider('touchend'), { passive:true });
  on(app.els.navSlider, 'pointercancel', () => releaseSlider('pointercancel'));
  on(app.els.navSlider, 'blur', () => commitNavSliderRelease(app, 'blur'));
  on(app.els.reader, 'scroll', onScroll, { passive: true });
  on(app.els.reader, 'wheel', ev => {
    if (isReaderPaged(app) || ev.ctrlKey || ev.metaKey || !ev.deltaY) return;
    app.state.readerTouchBoundaryLanding = null;
    if (maybeOpenEpisodeFromWheelBoundary(app, ev)) {
      ev.preventDefault();
      return;
    }
    takeNativeReaderScrollIntent(app);
    scheduleChunkEdgeIntent(app,Math.sign(ev.deltaY));
  }, { passive: false });
  on(app.els.reader, 'wheel', keyboardNavigation.cancel, { passive:true });
  on(app.els.reader, 'touchstart', keyboardNavigation.cancel, { passive:true });
  // Capture load from canonical and projected pages without a timer or observer.
  on(app.els.reader,'load',ev=>{if(ev.target?.tagName==='IMG')comicAutoCropForImage(app,ev.target);},true);
  on(app.els.reader, 'pointerdown', keyboardNavigation.cancel, { passive:true });
  installReaderBottomTouchBoundary(app, { on });
  on(app.els.fsBtn, 'click', () => toggleFullscreenWithAnchor('button'));
  on(app.els.offlineReadyBtn,'click',async()=>{
    const current=app.state.current;if(app.isLocalLibrary||!current?.novel||app.state.readerDownloadOpening)return;app.state.readerDownloadOpening=true;
    try{const {openTxtDownload}=await import('./txt-download.mjs');if(app.state.current===current&&!app.api.sessionChanged)await openTxtDownload(app,{type:current.episode?'episode':'novel',novel:current.novel,episode:current.episode,title:current.title});}
    catch(error){toast(app,'error','다운로드 준비 실패',error.message);}finally{app.state.readerDownloadOpening=false;}
  });
  on(document,'click',event=>{if(event.target.closest?.('#reader-offline-prepare-btn')&&!app.isLocalLibrary){app.els.settingsClose?.click();void prepareOffline(app);}});
  installJumpPanel(app, {
    goBlock: (globalBlockIndex, options) => goBlock(app, globalBlockIndex, options),
    // The navigation slider already anchors the requested percent to a file
    // character and corrects it after row heights are measured. Reuse that
    // path for typed percent jumps instead of a chunk-height approximation.
    goPercent: (ratio) => goSliderPosition(app, ratio, { trigger:'jump-panel' }),
    goEpisode: (episodeId, options) => goEpisode(app, episodeId, options)
  });
  on(window, 'resize', onResize);
  on(window, 'keydown', onKeyDown);
  on(window, 'blur', keyboardNavigation.cancel);
  let readerPagePaused = false;
  const pauseReaderWork = reason => {
    app.state.readerPassiveWorkPaused = true;
    cancelRemoteProgressProbe(app);
    onScroll.cancel?.();
    scrollSideEffects.pause();
    pauseVirtualIdleWork(app);
    cancelReaderTapAnimation(app);
    abortReaderPrefetch(app);
    flushReaderProgressBeforeContextChange(app, reason);
  };
  const resumeReaderWork = () => {
    if (readerPagePaused || document.hidden || !app.state.readerPassiveWorkPaused) return;
    app.state.readerPassiveWorkPaused = false;
    resumeVirtualIdleWork(app);
    scrollSideEffects.resume();
    if (app.state.current) {void checkRemoteProgressOnResume(app);app.readerPrefetch?.warm(app.state.current.chunk);}
  };
  app.state.readerPassiveWorkPaused = document.hidden;
  if(document.hidden){scrollSideEffects.pause();pauseVirtualIdleWork(app);}
  else resumeVirtualIdleWork(app);
  on(window, 'pagehide', () => {readerPagePaused=true;pauseReaderWork('pagehide');});
  on(document, 'visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      keyboardNavigation.cancel();
      pauseReaderWork('visibility-hidden');
    } else resumeReaderWork();
  });
  on(window, 'offline', () => abortReaderPrefetch(app));
  on(window, 'online', () => { if (app.state.current&&!app.state.readerPassiveWorkPaused) {void checkRemoteProgressOnResume(app);app.readerPrefetch?.warm(app.state.current.chunk);} });
  on(window, 'pageshow', event => { if (readerPagePaused || event.persisted) {readerPagePaused=false;resumeReaderWork();} });
  app.readerCleanup = () => {
    clearProgressConflictNotice(app);
    app.clearComicInlineZoom?.();
    delete app.clearComicInlineZoom;
    delete app.releaseDetachedComicInlineZoom;
    delete app.restoreComicInlineZoom;
    app.closeIllustrationViewer?.();
    pageMode.dispose();
    app.internalChapterControls?.dispose();
    app.state.readerChapterOpenAbort?.abort();
    appearanceGesturesDisposed = true;
    appearanceGestures?.dispose();
    flushReaderProgressBeforeContextChange(app, 'reader-cleanup');
    disposers.splice(0).forEach(dispose => dispose());
    onScroll.cancel?.();
    onResize.cancel?.();
    saveProgressDebounced.cancel?.();
    scrollSideEffects.pause();
    scrollSideEffects.cancel?.();
    app.state.readerPassiveWorkPaused=true;
    pauseVirtualIdleWork(app,{discard:true});
    app.state.scrollSideEffects = null;
    app.state.readerSaveProgressDebounced = null;
    window.clearTimeout(app.state.offlineCoverageRefreshTimer || 0);
    clearReaderOpenDeferredTimers(app);
    cancelReaderTapAnimation(app);
    app.state.readerNavigationAnimation?.cancel();
    resetEpisodeBoundaryPull(app, { hide: true, reason: 'cleanup' });
    app.state.chunkFetchAbort?.abort?.();
    app.state.readerManifestRequest = null;
    app.jumpPanelCleanup?.();
    app.offlineStatus?.dispose?.();
    abortReaderPrefetch(app);
  };
}



function clearReaderInteractionTimers(app) {
  for (const key of ['readerTapNavSaveTimer','readerInteractionWarmupTimer']) {
    if (app.state[key]) window.clearTimeout(app.state[key]);
    app.state[key] = 0;
  }
}

function flushReaderProgressBeforeContextChange(app, reason = 'reader-context-change') {
  clearReaderInteractionTimers(app);
  const current = app?.state?.current;
  if (!current) return null;
  app.state.readerSaveProgressDebounced?.cancel?.();
  try {
    updateProgressFromViewport(app);
    const request = saveProgress(app, { keepalive:true, lifecycle:true });
    app.state.lastReaderContextProgressFlush = {
      pass: 'v607-reader-context-progress-flush-pass',
      reason: String(reason || 'reader-context-change'),
      novelId: String(current?.novel?.id || ''),
      episodeId: current?.episode?.id || null,
      at: Date.now()
    };
    return request;
  } catch (error) {
    recordRuntimeError(app, { area:'reader-progress-flush', message:error?.message || String(error), at:Date.now() });
    return null;
  }
}

function installReaderInteractionControls(app, { on } = {}) {
  const reader = app.els.reader;
  if (!reader || !reader.dataset) return;
  reader.dataset.readerInteractionPass = READER_INTERACTION_PASS;
  reader.dataset.readerCacheWarmupPass = READER_CACHE_WARMUP_PASS;
  reader.dataset.readerMobileStabilityPass = READER_MOBILE_STABILITY_PASS;
  reader.dataset.readerScrollBufferPass = READER_SCROLL_BUFFER_PASS;
  reader.dataset.readerVelocityBufferPass = READER_VELOCITY_BUFFER_PASS;
  reader.dataset.readerSearchJumpStabilityPass = READER_SEARCH_JUMP_STABILITY_PASS;
  reader.dataset.readerTapZonePass = READER_TAP_ZONE_PASS;
  let pointer = null;
  let touchScroll = null;
  const listen = typeof on === 'function'
    ? on
    : (target, type, handler, options) => target?.addEventListener(type, handler, options);

  const resetPointer = () => {
    if (pointer?.dragging) {
      reader.classList.remove('reader-drag-panning');
      document.body?.classList.remove('reader-drag-panning-active');
    }
    pointer = null;
  };


  // One active comic image owns pinch/pan. In scroll or single-page inline mode,
  // keep a bounded paint transform after release, with no measured row resize.
  // All physical page turns, context changes and hidden states clear it.
  let comicPinch=null, inlineZoom=null;
  let inlineUpgrade=null;
  const zoomMemory=createComicZoomMemory(app);
  let restoreFrame=0, restorePending=null;
  const clearPinchPaint=g=>{if(!g)return;if(g.frame)cancelAnimationFrame(g.frame);g.frame=0;setComicPinchPreview(g.image,1);};
  const pinchCurrent=g=>app.state.current===g.current&&app.state.readerSessionId===g.session&&app.state.current?.chapterView===g.chapter&&g.image.isConnected;
  const allowInline=()=>app.state.current?.novel?.isComic===true&&imageDisplayPrefs(app).imageInlineZoom;
  const validZoom=()=>inlineZoom&&pinchCurrent(inlineZoom)&&allowInline();
  const clearInline=()=>{inlineUpgrade?.controller.clear();inlineUpgrade=null;clearPinchPaint(inlineZoom);inlineZoom=null;};
  const upgradeInline=(g)=>{
    if(!g||!imageDisplayPrefs(app).imageAdaptive||app.api?.isLocal||g.image.dataset.readerImagePreview!=='1')return;
    if(inlineUpgrade?.image===g.image){void inlineUpgrade.controller.upgrade(g.ratio);return;}
    inlineUpgrade?.controller.clear();inlineUpgrade=null;
    // Import only for a completed zoom gesture on an adaptive server image.
    void import('./reader/illustration-viewer.mjs').then(m=>{
      if(!validZoom()||inlineZoom.image!==g.image||!pinchCurrent(g))return;
      if(!inlineUpgrade)inlineUpgrade={image:g.image,controller:m.createInlineComicPreviewUpgrade(app,g.image,()=>validZoom()&&inlineZoom.image===g.image)};
      if(inlineUpgrade.image===g.image)void inlineUpgrade.controller.upgrade(inlineZoom.ratio);
    }).catch(()=>{});
  };
  const queuePinchPaint=g=>{if(g.frame)return;g.frame=requestAnimationFrame(()=>{g.frame=0;if(comicPinch===g&&!g.cancelled&&pinchCurrent(g))setComicPinchPreview(g.image,g.ratio,g.x,g.y);else clearPinchPaint(g);});};
  const pinchDistance=touches=>Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY);
  const claimPinch=ev=>{if(ev.cancelable)ev.preventDefault();ev.stopImmediatePropagation?.();markReaderSuppressNextClick(app);};
  const blocked=()=>document.body.classList.contains('modal-layer-open')||document.body.classList.contains('settings-page-active')||isMobileLibraryOverlayOpen(app);
  const targetImage=touch=>touch?.target?.closest?.('.reader-comic-page img');
  listen(reader,'touchstart',ev=>{
    if(restorePending)cancelRestore();
    if(inlineZoom&&!validZoom())clearInline();
    if(app.state.current?.novel?.isComic!==true||!ev.cancelable||blocked())return;
    const active=validZoom()?inlineZoom:null;
    if(ev.touches.length===1&&active&&targetImage(ev.touches[0])===active.image){
      const touch=ev.touches[0];resetPointer();touchScroll=null;
      comicPinch={...active,kind:'pan',frame:0,startX:touch.clientX,startY:touch.clientY,originX:active.x,originY:active.y,moved:false};
      claimPinch(ev);return;
    }
    if(ev.touches.length!==2){if(comicPinch){comicPinch.cancelled=true;clearPinchPaint(comicPinch);clearInline();claimPinch(ev);}return;}
    const a=targetImage(ev.touches[0]),b=targetImage(ev.touches[1]),distance=pinchDistance(ev.touches);
    if(!a||a!==b||!a.complete||!a.naturalWidth||distance<24){if(comicPinch){comicPinch.cancelled=true;claimPinch(ev);}return;}
    if(comicPinch?.frame)cancelAnimationFrame(comicPinch.frame);
    if(active&&active.image!==a)clearInline();
    const base=active?.image===a?active:null;
    const bounds=a.getBoundingClientRect();if(!bounds.width||!bounds.height)return;
    const midX=(ev.touches[0].clientX+ev.touches[1].clientX)/2,midY=(ev.touches[0].clientY+ev.touches[1].clientY)/2;
    const x=base?.x??(midX-bounds.left)*100/bounds.width,y=base?.y??(midY-bounds.top)*100/bounds.height;
    resetPointer();touchScroll=null;resetEpisodeBoundaryPull(app,{hide:true,reason:'comic-pinch'});
    comicPinch={kind:'pinch',image:a,current:app.state.current,session:app.state.readerSessionId,chapter:app.state.current?.chapterView,distance,baseRatio:base?.ratio||1,ratio:base?.ratio||1,x,y,frame:0,inline:allowInline()};claimPinch(ev);
  },{capture:true,passive:false});
  listen(reader,'touchmove',ev=>{
    const g=comicPinch;if(!g)return;claimPinch(ev);
    if(g.cancelled||!pinchCurrent(g)){g.cancelled=true;clearPinchPaint(g);clearInline();return;}
    if(g.ending)return;
    if(g.kind==='pan'&&ev.touches.length===1){
      const dx=ev.touches[0].clientX-g.startX,dy=ev.touches[0].clientY-g.startY;
      if(Math.hypot(dx,dy)>5)g.moved=true;
      if(g.moved){g.x=comicPanOrigin(g.originX,dx,g.image.offsetWidth,g.ratio);g.y=comicPanOrigin(g.originY,dy,g.image.offsetHeight,g.ratio);queuePinchPaint(g);}return;
    }
    if(g.kind==='pinch'&&ev.touches.length===2){g.ratio=Math.max(1,Math.min(4,g.baseRatio*pinchDistance(ev.touches)/g.distance));queuePinchPaint(g);return;}
    g.ending=true;
  },{capture:true,passive:false});
  listen(reader,'touchend',ev=>{
    const g=comicPinch;if(!g)return;claimPinch(ev);
    if(ev.touches.length){g.ending=true;return;}
    comicPinch=null;if(g.frame)cancelAnimationFrame(g.frame);g.frame=0;resetPointer();
    if(g.cancelled||!pinchCurrent(g)||blocked()){clearPinchPaint(g);clearInline();return;}
    if((g.kind==='pan'||g.inline)&&allowInline()){
      if(g.ratio<1.12||(g.kind==='pan'&&!g.moved)){zoomMemory.clear();clearPinchPaint(g);clearInline();return;}
      inlineZoom={image:g.image,current:g.current,session:g.session,chapter:g.chapter,ratio:g.ratio,x:g.x,y:g.y,frame:0};
      zoomMemory.remember(g.ratio);setComicPinchPreview(g.image,g.ratio,g.x,g.y);if(g.kind!=='pan')upgradeInline(inlineZoom);return;
    }
    clearPinchPaint(g);clearInline();
    if(g.ratio>=1.12)void import('./reader/illustration-viewer.mjs').then(m=>{if(pinchCurrent(g))return m.openIllustrationViewer(app,g.image,{initialZoom:g.ratio,useDisplayed:true});});
  },{capture:true,passive:false});
  function cancelRestore(){if(restoreFrame)cancelAnimationFrame(restoreFrame);restoreFrame=0;restorePending=null;}
  const cancelComicPinch=({preserveMemory=false}={})=>{
    cancelRestore();if(!preserveMemory)zoomMemory.clear();
    if(!comicPinch&&!inlineZoom)return;clearPinchPaint(comicPinch);comicPinch=null;clearInline();resetPointer();
  };
  // One visible, decoded canonical leaf only. Never enlarge a hidden row or
  // retain a reference to all decoded pages. A matching load event may retry.
  function restoreZoom(){
    const job=restorePending;if(!job)return;
    if(job.current!==app.state.current||job.session!==app.state.readerSessionId||job.chapter!==job.current.chapterView||!isReaderPaged(app)||!allowInline()||document.hidden||blocked()||Math.abs(reader.scrollTop-job.top)>1||comicPinch){cancelRestore();return;}
    const ratio=zoomMemory.read();if(ratio<1.12){cancelRestore();return;}
    const rect=reader.getBoundingClientRect();let chosen=null,best=0;
    for(const figure of (app.els.content||reader).querySelectorAll('.reader-comic-page')){
      if(figure.classList.contains('reader-page-illustration-deferred'))continue;
      const box=figure.getBoundingClientRect(),area=Math.max(0,Math.min(rect.bottom,box.bottom)-Math.max(rect.top,box.top))*Math.max(0,Math.min(rect.right,box.right)-Math.max(rect.left,box.left));
      if(area>best&&area>=Math.min(rect.height,box.height)*Math.min(rect.width,box.width)*.85){chosen=figure.querySelector('img');best=area;}
    }
    if(!chosen?.complete||!chosen.naturalWidth)return;
    clearInline();inlineZoom={image:chosen,current:job.current,session:job.session,chapter:job.chapter,ratio,x:50,y:50,frame:0,restoredTop:job.top};
    setComicPinchPreview(chosen,ratio,50,50);cancelRestore();upgradeInline(inlineZoom);
  }
  app.restoreComicInlineZoom=()=>{
    cancelRestore();if(!isReaderPaged(app)||zoomMemory.read()<1.12||!allowInline())return;
    const current=app.state.current;restorePending={current,session:app.state.readerSessionId,chapter:current.chapterView,top:reader.scrollTop};
    restoreFrame=requestAnimationFrame(()=>{restoreFrame=0;restoreZoom();});
  };
  listen(reader,'load',ev=>{if(restorePending&&ev.target?.closest?.('.reader-comic-page')&&(!app.els.content||app.els.content.contains(ev.target)))restoreZoom();},true);
  listen(reader,'touchcancel',ev=>{if(comicPinch){claimPinch(ev);cancelComicPinch();}},{capture:true,passive:false});
  app.clearComicInlineZoom=cancelComicPinch;
  app.releaseDetachedComicInlineZoom=()=>{if(inlineZoom&&!pinchCurrent(inlineZoom))cancelComicPinch();};
  listen(reader,'scroll',()=>{
    if(restorePending&&Math.abs(reader.scrollTop-restorePending.top)<=1)return;
    if(inlineZoom?.restoredTop!=null&&Math.abs(reader.scrollTop-inlineZoom.restoredTop)<=1&&!comicPinch)return;
    if(inlineZoom||comicPinch||restorePending)cancelComicPinch();
  },{passive:true});
  listen(globalThis,'resize',cancelComicPinch);listen(globalThis,'pagehide',cancelComicPinch);
  listen(document,'visibilitychange',()=>{if(document.hidden)cancelComicPinch();});

  listen(reader, 'touchstart', ev => {
    if (isReaderPaged(app) || readerControlPrefs(app).textSelectionMode === true) { touchScroll = null; return; }
    const touch = ev.changedTouches?.[0] || ev.touches?.[0] || null;
    touchScroll = touch ? { startY: touch.clientY, lastY: touch.clientY, moved: false, at: Date.now() } : null;
  }, { passive: true });

  listen(reader, 'touchmove', ev => {
    const touch = ev.changedTouches?.[0] || ev.touches?.[0] || null;
    if (!touchScroll || !touch) return;
    const moved = Math.abs(touch.clientY - touchScroll.startY);
    touchScroll.lastY = touch.clientY;
    if (moved > 5) {
      if (!touchScroll.moved) takeNativeReaderScrollIntent(app);
      touchScroll.moved = true;
      markVirtualScrollActivity(app, { source: 'touch-scroll', durationMs: Math.max(520, Math.round(resolveReaderTouchCoastRetainMs(app, moved) * 0.55)) });
    }
  }, { passive: true });

  listen(reader, 'touchend', ev => {
    const touch = ev.changedTouches?.[0] || null;
    const current = touchScroll;
    touchScroll = null;
    if (!current) return;
    const moved = touch ? Math.abs(touch.clientY - current.startY) : Math.abs(Number(current.lastY) - Number(current.startY));
    if (current.moved || moved > 6) {
      markVirtualScrollActivity(app, { source: 'touch-coast', durationMs: resolveReaderTouchCoastRetainMs(app, moved) });
    }
  }, { passive: true });

  listen(reader, 'touchcancel', () => { touchScroll = null; }, { passive: true });

  listen(reader, 'pointerdown', ev => {
    if (comicPinch || (validZoom() && ev.pointerType==='touch' && ev.target?.closest?.('.reader-comic-page img')===inlineZoom.image)) return;
    if (readerControlPrefs(app).textSelectionMode === true) return;
    if (!shouldHandleReaderPointer(app, ev)) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    cancelReaderTapAnimation(app, { keepPageIntent:true });
    pointer = {
      id: ev.pointerId,
      type: ev.pointerType || 'mouse',
      chapterEdge: ev.pointerType === 'touch' && app.internalChapterControls?.isGestureStart?.(ev) === true,
      illustration: ev.target?.closest?.('.reader-illustration img') || null,
      startX: ev.clientX,
      startY: ev.clientY,
      lastX: ev.clientX,
      lastY: ev.clientY,
      startTop: reader.scrollTop,
      startLeft: reader.scrollLeft,
      at: Date.now(),
      dragging: false,
      moved: false,
      cancelled: false
    };
    try { reader.setPointerCapture?.(ev.pointerId); } catch {}
  }, { passive: true });

  listen(reader, 'pointermove', ev => {
    if (!pointer || ev.pointerId !== pointer.id) return;
    const dx = ev.clientX - pointer.startX;
    const dy = ev.clientY - pointer.startY;
    const moved = Math.hypot(dx, dy);
    pointer.lastX = ev.clientX;
    pointer.lastY = ev.clientY;
    if (moved > 5) pointer.moved = true;
    if (pointer.type === 'mouse' && pointer.moved && !isReaderPaged(app)) {
      if (!pointer.dragging) takeNativeReaderScrollIntent(app);
      pointer.dragging = true;
      reader.classList.add('reader-drag-panning');
      document.body?.classList.add('reader-drag-panning-active');
      markVirtualScrollActivity(app, { source: 'drag-pan', durationMs: 220 });
      reader.scrollTop = pointer.startTop - dy;
      reader.scrollLeft = pointer.startLeft - dx;
      ev.preventDefault?.();
    }
  }, { passive: false });

  listen(reader, 'pointerup', ev => {
    if (!pointer || ev.pointerId !== pointer.id) return;
    const current = pointer;
    const dx = ev.clientX - current.startX;
    const dy = ev.clientY - current.startY;
    const duration = Date.now() - current.at;
    const moved = Math.hypot(dx, dy);
    const wasDragPanning = !!current.dragging;
    resetPointer();
    if (!app.state.current || current.cancelled || app.state.readerChapterGestureActive || app.state.readerAppearanceGestureActive || Date.now() < (app.state.readerAppearanceGestureSuppressUntil || 0)) return;
    // Edge-start drags belong to chapters for the entire contact. A short,
    // reversed or cancelled drawer drag must never fall through to page swipe,
    // even when pointerup arrives before touchend. Stationary taps still work.
    if (current.chapterEdge && moved > 12) {
      markReaderSuppressNextClick(app);
      return;
    }
    if (handleReaderSwipe(app, { dx, dy, duration, pointerType: current.type })) {
      markReaderSuppressNextClick(app);
      ev.preventDefault?.();
      return;
    }
    if (current.type === 'touch' && moved > 6) {
      markVirtualScrollActivity(app, { source: 'touch-coast', durationMs: resolveReaderTouchCoastRetainMs(app, moved) });
    }
    if (wasDragPanning || moved > 12 || duration > 700) {
      markReaderSuppressNextClick(app);
      return;
    }
    if (current.illustration?.isConnected && moved <= 12) {
      markReaderSuppressNextClick(app);
      ev.preventDefault?.();
      void import('./reader/illustration-viewer.mjs').then(m => m.openIllustrationViewer(app,current.illustration));
      return;
    }
    if (handleReaderTap(app, ev.clientX, ev.clientY)) {
      markReaderSuppressNextClick(app);
      ev.preventDefault?.();
    }
  }, { passive: false });

  listen(reader, 'pointercancel', ev => {
    if (!pointer || ev.pointerId !== pointer.id) return;
    pointer.cancelled = true;
    resetPointer();
  }, { passive: true });

  listen(reader, 'lostpointercapture', ev => {
    if (!pointer || ev.pointerId !== pointer.id) return;
    if (pointer.dragging) resetPointer();
  }, { passive: true });

  listen(reader, 'keydown', ev => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const image = ev.target?.closest?.('.reader-illustration img');
    if (!image || !app.state.current) return;
    ev.preventDefault?.();
    void import('./reader/illustration-viewer.mjs').then(m => m.openIllustrationViewer(app,image));
  });

  listen(reader, 'click', ev => {
    if (!shouldSuppressReaderClick(app)) return;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    ev.stopImmediatePropagation?.();
  }, { capture: true });
}


function isMobileLibraryOverlayOpen(app) {
  const body = document.body;
  if (!body?.classList?.contains('mobile-library-overlay')) return false;
  return !!(body.classList.contains('library-open') || app?.els?.sidebar?.classList?.contains('open') || app?.els?.overlay?.classList?.contains('open'));
}

function markReaderSuppressNextClick(app, timeout = 360) {
  if (!app?.state) return;
  app.state.readerSuppressNextClickUntil = Date.now() + Math.max(80, Number(timeout) || 360);
}

function resolveReaderTouchCoastRetainMs(app, moved = 0) {
  const viewport = Math.max(0, Number(app?.els?.reader?.clientHeight) || 0);
  const viewportMs = viewport > 0 ? Math.round(viewport * 0.95) : 900;
  const moveMs = Math.min(420, Math.round(Math.max(0, Number(moved) || 0) * 3));
  return clamp(Math.max(900, viewportMs + moveMs), 900, 1900);
}

function shouldSuppressReaderClick(app) {
  const until = Number(app?.state?.readerSuppressNextClickUntil) || 0;
  if (!until) return false;
  if (Date.now() <= until) return true;
  if (app?.state) app.state.readerSuppressNextClickUntil = 0;
  return false;
}

function shouldHandleReaderPointer(app, ev) {
  const reader = app.els.reader;
  if (!reader || reader.style.display === 'none' || !app.state.current) return false;
  if (isMobileLibraryOverlayOpen(app)) return false;
  if (!ev.isPrimary) return false;
  if (document.body?.classList.contains('modal-layer-open')) return false;
  const target = ev.target;
  if (!target || typeof target.closest !== 'function') return true;
  if (target.closest('button,input,select,textarea,a,label,[contenteditable="true"],.reader-jump-panel,.reader-jump-overlay,#chunk-loading')) return false;
  if (target.closest('#search-nav-remote,#toast-wrap,#ui-status-dock,#offline-download-status,#offline-download-status-dock')) return false;
  return true;
}

function handleReaderTap(app, clientX, clientY) {
  if (readerControlPrefs(app).textSelectionMode === true) return false;
  const reader = app.els.reader;
  const rect = reader?.getBoundingClientRect?.();
  if (!reader || !rect || rect.width <= 0 || rect.height <= 0) return false;
  const yRatio = clamp((clientY - rect.top) / rect.height, 0, 1);
  const controls = readerControlPrefs(app);
  const horizontal = isReaderPaged(app) || controls.tapDirection === 'horizontal';
  const zone = resolveReaderTapZone(horizontal ? clamp((clientX - rect.left) / rect.width, 0, 1) : yRatio);
  app.state.lastReaderTapZone = {
    pass: READER_TAP_ZONE_PASS,
    zone,
    yRatio: Math.round(yRatio * 1000) / 1000,
    at: Date.now()
  };
  if (zone === 'middle') {
    toggleReaderChrome(app);
    return true;
  }
  if (controls.tapNavEnabled === false) return false;
  const direction=zone === 'top' ? -1 : 1;
  scrollReaderByPage(app, horizontal?imageHorizontalDirection(app,direction):direction, 'tap');
  return true;
}

function resolveReaderTapZone(yRatio) {
  if (yRatio < 1 / 3) return 'top';
  if (yRatio > 2 / 3) return 'bottom';
  return 'middle';
}

function handleReaderSwipe(app, { dx = 0, dy = 0, duration = 0, pointerType = '' } = {}) {
  if (readerControlPrefs(app).textSelectionMode === true) return false;
  if (readerControlPrefs(app).swipeNav === false) return false;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  const threshold = clamp(readerControlPrefs(app).swipeThreshold ?? 50, 24, 100);
  const quickEnough = !duration || duration < 900;
  if (!quickEnough) return false;
  if (absX >= threshold && absX >= absY * 1.35) {
    scrollReaderByPage(app, imageHorizontalDirection(app,dx < 0 ? 1 : -1), pointerType === 'mouse' ? 'mouse-swipe' : 'swipe');
    return true;
  }
  return false;
}

function takeNativeReaderScrollIntent(app) {
  const v = app.state.readerVirtual;
  if (!v) return;
  app.state.readerPositionInputVersion = (Number(app.state.readerPositionInputVersion) || 0) + 1;
  if (v.pendingViewportTransitionAnchor || v.pendingScrollTarget || app.state.readerPositionAnchorOwner) cancelReaderPositionCorrections(app);
  if (v.pendingSliderMeasureTarget || v.sliderProgrammaticScrollUntil) {
    clearPendingSliderMeasureTarget(app, { phase:'native-scroll', clearProgrammaticScroll:true });
  }
  // The first wheel/touch movement can land close to the expected programmatic
  // position. End that isolation before the browser delivers its scroll event.
  v.programmaticScrollUntil = 0;
  v.programmaticScrollTop = null;
}

function scrollReaderByPage(app, dir = 1, source = 'tap', options = {}) {
  const reader = app.els.reader;
  if (!reader) return;
  if (isReaderPaged(app)) { void app.readerPages?.turn(dir, source); return; }
  cancelReaderPositionCorrections(app);
  if(source==='tap' && trustedChapterIndex(app.state.current)) {
    if(dir<0 && isReaderAtEpisodeTop(app)){void openPrevEpisodeFromBoundary(app,'tap-boundary');return;}
    if(dir>0 && isReaderAtEpisodeBottom(app)){void openNextEpisodeFromBoundary(app,'tap-boundary');return;}
  }
  const percent = clamp(readerControlPrefs(app).tapScrollPercent ?? 90, 30, 100) / 100;
  const requestedDelta = Math.max(120, Math.round(reader.clientHeight * percent)) * (dir < 0 ? -1 : 1);
  const delta = Number.isFinite(options.targetTop) ? options.targetTop - reader.scrollTop : requestedDelta;
  clearPendingSliderMeasureTarget(app, { phase:'page-navigation', reason:source, clearProgrammaticScroll:true });
  const duration = clamp(readerControlPrefs(app).tapSpeed ?? 400, 100, 800);
  if (readerControlPrefs(app).tapAnim === false) {
    cancelReaderTapAnimation(app);
    markProgrammaticReaderScroll(app, { source, durationMs: 180, scrollTop: reader.scrollTop + delta });
    reader.scrollTop += delta;
  } else {
    animateReaderScrollBy(app, delta, duration, source === 'keyboard' ? 'keyboard' : 'tap-animation');
  }
  const current=app.state.current, session=app.state.readerSessionId, chapter=current?.chapterView;
  window.clearTimeout(app.state.readerTapNavSaveTimer || 0);
  app.state.readerTapNavSaveTimer = window.setTimeout(() => {
    app.state.readerTapNavSaveTimer = 0;
    if (document.hidden || app.state.current!==current || app.state.readerSessionId!==session || current?.chapterView!==chapter) return;
    updateProgressFromViewport(app);
    saveProgress(app, { immediate: true });
    app.state.scrollSideEffects?.schedule();
  }, readerControlPrefs(app).tapAnim === false ? 80 : duration + 80);
  app.offlineStatus?.update?.(source);
  scheduleReaderInteractionWarmup(app, dir, source);
}

function scheduleReaderInteractionWarmup(app, dir = 1, source = 'tap') {
  const current = app.state.current;
  if (!current || document.hidden || app.state.readerPassiveWorkPaused || !app.readerPrefetch?.warm) return;
  const session=app.state.readerSessionId, chapter=current.chapterView;
  window.clearTimeout(app.state.readerInteractionWarmupTimer || 0);
  app.state.readerInteractionWarmupTimer = window.setTimeout(() => {
    app.state.readerInteractionWarmupTimer = 0;
    if (document.hidden || app.state.readerPassiveWorkPaused || app.state.current!==current || app.state.readerSessionId!==session
        || current.chapterView!==chapter || !app.readerPrefetch?.warm) return;
    const centerChunk = getVisibleChunk(app) || current.chunk;
    const direction = dir < 0 ? 'backward' : 'forward';
    app.readerPrefetch.warm(centerChunk, { direction, source, pass: READER_CACHE_WARMUP_PASS });
  }, 120);
}

function animateReaderScrollBy(app, delta = 0, duration = 400, source = 'tap-animation') {
  const reader = app.els.reader;
  if (!reader || !Number.isFinite(delta)) return;
  cancelReaderTapAnimation(app);
  if (!delta) return;
  const current = app.state.current;
  const sessionId = app.state.readerSessionId;
  const chapter = current?.chapterView;
  const viewportWidth=reader.clientWidth,viewportHeight=reader.clientHeight;
  const startTop = reader.scrollTop;
  const maxTop = Math.max(0, reader.scrollHeight - reader.clientHeight);
  const targetTop = clamp(startTop + delta, 0, maxTop);
  const startAt = performance.now();
  const ease = t => 1 - Math.pow(1 - t, 3);
  let lastTop = startTop;
  const step = now => {
    const doc=reader.ownerDocument;
    if (app.state.current !== current || app.state.readerSessionId !== sessionId || current?.chapterView!==chapter ||
        reader.clientWidth!==viewportWidth || reader.clientHeight!==viewportHeight || isReaderPaged(app) || doc?.hidden ||
        doc?.body?.classList?.contains('modal-layer-open') || doc?.body?.classList?.contains('settings-page-active') ||
        Math.abs(reader.scrollTop - lastTop) > 2) {
      cancelReaderTapAnimation(app);
      return;
    }
    const ratio = clamp((now - startAt) / duration, 0, 1);
    const nextTop = startTop + (targetTop - startTop) * ease(ratio);
    markVirtualScrollActivity(app, { source: 'tap-animation', durationMs: 120 });
    markProgrammaticReaderScroll(app, { source: 'tap-animation', durationMs: 180, scrollTop: nextTop });
    reader.scrollTop = nextTop;
    lastTop = reader.scrollTop;
    if (ratio < 1) {
      app.state.readerTapNavAnimationFrame = requestAnimationFrame(step);
    } else {
      app.state.readerTapNavAnimationFrame = 0;
      app.state.readerTapNavAnimationSource = '';
    }
  };
  app.state.readerTapNavAnimationSource = source;
  app.state.readerTapNavAnimationFrame = requestAnimationFrame(step);
}

function cancelReaderTapAnimation(app, options = {}) {
  if (options.keepPageIntent !== true) app.readerPages?.cancel?.({preserveSpreadPosition:options.preserveSpreadPosition===true});
  app.state.readerTapNavAnimationSource = '';
  if (app.state.readerTapNavAnimationFrame) {
    cancelAnimationFrame(app.state.readerTapNavAnimationFrame);
    app.state.readerTapNavAnimationFrame = 0;
  }
}

function toggleReaderChrome(app, force = null) {
  const body = document.body;
  const nextHidden = force == null ? !body?.classList.contains('reader-bars-hidden') : !!force;
  if(body?.classList.contains('reader-bars-hidden')===nextHidden)return;
  cancelReaderTapAnimation(app, { preserveSpreadPosition:true });
  resetEpisodeBoundaryPull(app,{hide:true,reason:'reader-chrome'});
  const anchor=app.readerChromeAnchor?.capture();
  body?.classList.toggle('reader-bars-hidden', nextHidden);
  app.els.navBar?.setAttribute('aria-hidden', nextHidden ? 'true' : 'false');
  if(nextHidden && [app.els.toolbar,app.els.navBar].some(bar=>bar?.contains?.(document.activeElement))){
    if(!app.els.reader.hasAttribute('tabindex'))app.els.reader.tabIndex=-1;
    app.els.reader.focus({preventScroll:true});
  }
  app.readerChromeAnchor?.restore(anchor);
  scheduleVirtualRender(app);
  app.readerPages?.refresh?.({layout:true});
  status(app, 'reader', nextHidden ? '상단/하단바 숨김' : '상단/하단바 표시', 1200);
}

function resetReaderRequestScope(app) {
  app.clearComicInlineZoom?.();
  clearReaderInteractionTimers(app);
  app.state.readerFolderManifestRequest = null;
  return resetReaderRequestScopeCore(app, { abortReaderPrefetch });
}

export async function prefetchReaderOpenPayload(app, novel, opts = {}) {
  if (!novel) return null;
  const openState = buildReaderOpenCurrentState(novel, opts);
  const targetChunk = Number(openState.current.chunk) === -1 ? -1 : Math.max(1, Number(openState.current.chunk) || 1);
  return loadChunkPayload(app, openState.current, targetChunk, opts.signal || null, {
    mode:'replace',
    source:'reader-open-early-prefetch',
    preprocess:opts.preprocess
  });
}

function applyInternalChapterView(app,current,replacement=null) {
  const address=getViewportAddress(app);
  const scrolled = app.els.reader.scrollTop > 1;
  const scrollMode = !isReaderPaged(app);
  const atBookStart = replacement ? replacement.atBookStart : scrollMode && !scrolled && address.chunk === 1 && !activeChapterView(current);
  const exact = replacement ? replacement.exact : scrollMode && scrolled && !activeChapterView(current) && trustedChapterIndex(current)
    ? captureInternalChapterViewportAddress(app) : null;
  const target = exact || replacement?.address || address;
  if(selectChapterView(current,target) || replacement) {
    const v=ensureVirtualState(app);v.renderedStart=-1;v.renderedEnd=-1;v.pendingScrollTarget=null;v.pendingFocusTries=0;
    clearPendingSliderMeasureTarget(app,{phase:'chapter-recovery',reason:'chapter view restored',clearProgrammaticScroll:true});
    app.readerPages?.cancel?.();
    // Keep the heading visible at the start. During reading, remount around
    // the actual glyph or illustration and restore its viewport offset before paint.
    if (atBookStart) rebuildVirtualRows(app,'replace',1);
    else rebuildVirtualRows(app,'jump',target.chunk,{targetAddress:target});
    if (exact) app.internalChapterControls?.align(exact, { immediate:true });
    app.state.scrollSideEffects?.scheduleExtend?.();app.readerPages?.refresh?.();
  }
  updateNav(app);app.state.readerSaveProgressDebounced?.();
}
async function setChapterPattern(app,chapterPattern,signal) {
  const current=app.state.current;
  if(!current || current.novel.isMultiFile || current.novel.isComic)return false;
  const session=app.state.readerSessionId,sessionSignal=app.state.chunkFetchAbort?.signal;
  const index=await loadInternalChapters(app,current.novel,signal ?? sessionSignal,{chapterPattern});
  if(app.state.current!==current || app.state.readerSessionId!==session || sessionSignal?.aborted || signal?.aborted)return false;
  if(!index || index.contentHash!==current.contentHash || index.totalChunks!==current.totalChunks)
    throw new Error('목차와 본문이 일치하지 않습니다. 작품을 다시 열고 시도하세요.');
  if(chapterPattern && !trustedChapterIndex({...current,internalChapters:index}))
    throw new Error('구분 문구와 일치하는 회차가 2개 이상 필요합니다.');
  const address=getViewportAddress(app);
  const view=activeChapterView(current);
  const atBookStart=address.chunk===1 && app.els.reader.scrollTop<=1 && (!view || view.start===0);
  const exact=atBookStart?null:captureInternalChapterViewportAddress(app,index);
  if(!saveChapterPattern(current.novel,chapterPattern))throw new Error('이 기기에 회차 구분 문구를 저장하지 못했습니다.');
  cancelReaderPositionCorrections(app);
  app.internalChapterControls?.cancelNavigation();
  current.internalChapters=index;
  if(index.workKey)current.novel.workKey=index.workKey;
  app.state.internalChapterIndexError='';
  applyInternalChapterView(app,current,{address,exact,atBookStart});
  app.internalChapterControls?.updateButton?.();
  return true;
}
async function refreshInternalChapters(app) {
  const current=app.state.current;if(!current || current.novel.isMultiFile)return false;
  const session=app.state.readerSessionId,signal=app.state.chunkFetchAbort?.signal;
  const active=()=>app.state.current===current && app.state.readerSessionId===session && !signal?.aborted;
  const index=await loadInternalChapters(app,current.novel,signal,{rebuild:true});
  if(!active())return false;
  if(!trustedChapterIndex({...current,totalChunks:index?.totalChunks,contentHash:index?.contentHash,internalChapters:index}))
    throw new Error('이 본문에서 유효한 회차 목차를 찾지 못했습니다.');
  if(current.contentHash===index.contentHash && current.totalChunks===index.totalChunks) {
    current.internalChapters=index;if(index.workKey)current.novel.workKey=index.workKey;
    applyInternalChapterView(app,current);
  } else {
    const view=current.chapterView,top=app.els.reader.scrollTop,address=getViewportAddress(app);
    const opts=await prepareInternalChapterRecovery(app,current,index,address,signal);
    if(!active())return false;
    if(current.chapterView!==view || Math.abs(app.els.reader.scrollTop-top)>2)throw new Error('읽기 위치가 바뀌어 목차 복원을 취소했습니다. 잠시 멈춘 뒤 다시 시도해 주세요.');
    if(!await openNovel(app,current.novel,opts))return false;
  }
  app.state.internalChapterIndexError='';
  app.state.lastReaderChapterIndexRecovery={phase:'recovered',chapters:index.chapters.length,at:Date.now()};
  app.internalChapterControls?.updateButton?.();return true;
}

async function openNovel(app, novel, opts = {}) {
  return withReaderHardwareBlocked(app,()=>openNovelReady(app,novel,opts));
}

async function openNovelReady(app, novel, opts = {}) {
  if (!novel) return null;
  const openStartedAt=performance.now();
  // A CBZ page has a fixed chunk and local block. An estimated global
  // block count must not redirect a saved page when the manifest is offline.
  if(novel.isComic && opts.chunk != null && opts.blockIndex != null) {
    opts = { ...opts, globalBlockIndex:undefined };
  }
  app.readerChromeAnchor?.cancel();
  if(opts.source!=='internal-chapter-jump')app.internalChapterControls?.cancelNavigation?.();
  flushReaderProgressBeforeContextChange(app, 'reader-context-change');
  const previousReaderContext = app.state.current || null;
  app.internalChapterControls?.close();
  app.state.readerChapterOpenAbort?.abort();app.state.readerOpenPreflightAbort?.abort?.();
  const chapterController=new AbortController();app.state.readerChapterOpenAbort=chapterController;
  let chapterOpen={opts,index:null};
  try {chapterOpen=await prepareInternalChapterOpen(app,novel,opts,chapterController.signal);}
  catch(error) {
    if(error.name==='AbortError' || chapterController.signal.aborted)return null;
    toast(app,'warning','회차 위치 확인 실패','기존 읽기 위치로 열었습니다. '+String(error.message || error));
  }
  if(chapterController.signal.aborted || app.state.readerChapterOpenAbort!==chapterController)return null;
  opts=chapterOpen.opts;
  const openState = buildReaderOpenCurrentState(novel, opts);
  openState.current.internalChapters=chapterOpen.index;
  const preflightTargetChunk = Number(openState.current.chunk) === -1 ? -1 : Math.max(1, Number(openState.current.chunk) || 1);

  // v765: do not destroy the currently readable document until the target's first
  // content payload has actually been obtained. This keeps transient SMB/network/
  // worker failures from turning a failed navigation into a blank reader.
  let prefetchedData = opts.prefetchedData && Number(opts.prefetchedData.currentChunk) === preflightTargetChunk
    ? opts.prefetchedData
    : null;
  if(chapterOpen.index && prefetchedData?.contentHash!==chapterOpen.index.contentHash)prefetchedData=null;
  const preflightController = prefetchedData ? null : new AbortController();
  const previousPreflight = app.state.readerOpenPreflightAbort;
  previousPreflight?.abort?.();
  app.state.readerOpenPreflightAbort = preflightController;
  app.state.lastReaderTransactionalOpen = {
    pass: READER_TRANSACTIONAL_OPEN_PASS,
    phase: 'preflight',
    novelId: String(openState.current?.novel?.id || ''),
    episodeId: String(openState.current?.episode?.id || ''),
    chunk: preflightTargetChunk,
    preservedNovelId: String(previousReaderContext?.novel?.id || ''),
    at: Date.now()
  };
  status(app, 'sync', prefetchedData ? '본문을 여는 중…' : '본문을 확인하는 중…', 1200);
  if (!prefetchedData) {
    try {
      prefetchedData = await loadChunkPayload(app, openState.current, preflightTargetChunk, preflightController.signal, {
        mode:'replace',
        source:'reader-open-preflight'
      });
    } catch (error) {
      if (app.state.readerOpenPreflightAbort === preflightController) app.state.readerOpenPreflightAbort = null;
      if (error?.name === 'AbortError') return null;
      app.state.lastReaderTransactionalOpen = {
        pass: READER_TRANSACTIONAL_OPEN_PASS,
        phase: 'preflight-failed-preserved',
        novelId: String(openState.current?.novel?.id || ''),
        episodeId: String(openState.current?.episode?.id || ''),
        chunk: preflightTargetChunk,
        preservedNovelId: String(previousReaderContext?.novel?.id || ''),
        error: String(error?.message || error || ''),
        at: Date.now()
      };
      reportChunkLoadFailure(app, error, { targetChunk:preflightTargetChunk, mode:'replace', source:'reader-open-preflight' });
      return null;
    } finally {
      if (app.state.readerOpenPreflightAbort === preflightController) app.state.readerOpenPreflightAbort = null;
    }
  }

  if(chapterController.signal.aborted || app.state.readerChapterOpenAbort!==chapterController)return null;
  if(chapterOpen.index && prefetchedData?.contentHash && prefetchedData.contentHash!==chapterOpen.index.contentHash) {
    toast(app,'warning','파일 갱신 감지','회차 위치 확인 중 파일이 다시 바뀌었습니다. 작품을 다시 열어 주세요.');return null;
  }
  let openingComicLease;
  try {
  // Retain the old reader until the target comic's first images have been
  // prepared. A superseded preflight releases its lease in the outer finally.
  if(app.api?.isLocal&&(prefetchedData?.__localComic||prefetchedData?.__localIllustrations)){
    try{
      const comicOptions=localComicFirstPaint(app,prefetchedData,'replace',buildReaderOpenNovelLoadIntent(opts));
      openingComicLease=await app.api[prefetchedData.__localComic?'prepareComicPayload':'prepareLocalIllustrationPayload'](prefetchedData,{...comicOptions,signal:chapterController.signal,current:()=>app.state.readerChapterOpenAbort===chapterController});
      prefetchedData=openingComicLease.data;
    }catch(error){if(error?.name!=='AbortError')reportChunkLoadFailure(app,error,{targetChunk:preflightTargetChunk,mode:'replace',source:'reader-open-preflight'});return null;}
    if(chapterController.signal.aborted||app.state.readerChapterOpenAbort!==chapterController)return null;
  }
  if (!opts.preserveSearchSession) app.search?.resetForReaderChange?.({ novel, episode: openState.episode }, previousReaderContext);
  const preserveFolderManifest = shouldPreserveFolderManifestForOpen(app, openState.current);
  app.clearComicInlineZoom?.();
  const openSessionId = resetReaderRequestScope(app);
  app.closeIllustrationViewer?.();
  if(opts.progressConflictBase?.novelId===novel.id && app.state.progressRestoreSource===previousReaderContext){
    const known=app.state.progress.byNovel[novel.id];
    if(Number(known?.serverProgressVersion||known?.progressBaseVersion||0)<=Number(opts.progressConflictBase.serverProgressVersion||opts.progressConflictBase.progressBaseVersion||0))app.state.progress.byNovel[novel.id]=opts.progressConflictBase;
  }
  clearProgressConflictNotice(app);
  app.state.current = openState.current;
  resetOfflineDownloadStatus(app);
  const openCurrent = app.state.current;
  const imageReader = openCurrent.novel.isComic === true;
  if (previousReaderContext?.novel?.id !== openCurrent.novel.id) delete app.state.readerControlEditingType;
  app.els.reader?.classList.toggle('reader-comic-book', imageReader);
  applyReaderAppearance(app);
  applyReaderTypography(app);
  applyImageReaderDisplay(app,{relayout:false});
  if (app.els.novelSearchBtn) app.els.novelSearchBtn.hidden = imageReader;
  document.body?.classList.toggle('reader-text-selection-mode', readerControlPrefs(app).textSelectionMode === true);
  openCurrent.internalChapters=chapterOpen.index;
  if(chapterOpen.index?.workKey)openCurrent.novel.workKey=chapterOpen.index.workKey;
  const openSignal = app.state.chunkFetchAbort?.signal || null;
  resetReaderOpenRuntimeState(app, {
    resetCoordinateState,
    resetCoordinateOptions: { preserveFolderManifest },
    resetVirtualDocument,
    setToolbarTitle,
    showReader
  });
  if ((previousReaderContext?.novel?.isComic === true) !== imageReader) app.reader.syncReadingMode();
  retainOfflineIllustrationsForNovel(openCurrent.novel.id);
  if (opts.keepHighlight && opts.query) {
    app.state.search.highlights = {
      chunk: Math.max(1, Number(opts.chunk) || 1),
      query: String(opts.query || ''),
      index: Math.max(0, Number(opts.searchIndex) || 0),
      matchLength: Math.max(1, Number(opts.matchLength) || String(opts.query || '').length)
    };
  }
  const folderManifestPromise = ensureFolderBlockManifest(app, { signal: openSignal });
  folderManifestPromise?.catch?.(() => {});
  const needsManifestBeforeOpen = opts.globalBlockIndex != null;
  let manifest = null;
  if (needsManifestBeforeOpen) {
    manifest = await ensureBlockManifest(app, { signal: openSignal }).catch(() => null);
    if (!isReaderRequestCurrent(app, { signal: openSignal, sessionId: openSessionId, current: openCurrent })) return null;
    if (manifest) {
      ensureVirtualState(app).lastFullFileCharProgress = {
        pass: READER_FULL_FILE_CHAR_PROGRESS_PASS,
        source: 'open-novel-manifest-ready',
        totalChunks: Number(manifest.totalChunks) || 0,
        totalChars: Number(manifest.totalChars) || 0,
        at: Date.now()
      };
    }
  }
  if (opts.globalBlockIndex != null && (hasBlockManifest(app) || opts.totalChunks)) {
    const target = resolveGlobalBlock(app, opts.globalBlockIndex);
    app.state.current.chunk = target.chunk;
  }
  const openLoadOptions = buildReaderOpenNovelLoadIntent({
    ...opts,
    ratio: openCurrent.ratio
  });
  if (prefetchedData && Number(openCurrent.chunk) === (Number(prefetchedData.currentChunk) || preflightTargetChunk)) {
    openLoadOptions.prefetchedData = prefetchedData;
    openLoadOptions.transactionalOpenPass = READER_TRANSACTIONAL_OPEN_PASS;
  }
  const openedChunk = await loadChunk(app, openCurrent.chunk, 'replace', openLoadOptions);
  if (!openedChunk) return null;
  const firstContentReadyMs=Math.round(performance.now()-openStartedAt);
  // Observe a short, bounded burst only after an explicit open. Stop on a
  // stale/hidden reader, and report callback gaps rather than paint claims.
  const frameDoc=app.els.reader?.ownerDocument,frameWin=frameDoc?.defaultView;
  const frameValid=()=>!frameDoc?.hidden&&isReaderRequestCurrent(app,{signal:openSignal,sessionId:openSessionId,current:openCurrent});
  const frameTiming=sampleReaderOpenFrames(frameWin,{valid:frameValid,hasContent:()=>!!app.els.content?.querySelector('.reader-vrow-body'),startedAt:openStartedAt});
  // Legacy physical navigation is authoritative. Restore an optional half
  // only after that page is mounted and the revision has been verified.
  if(imageReader&&opts.comicHalfCursor&&opts.align!=='end'&&isReaderRequestCurrent(app,{signal:openSignal,sessionId:openSessionId,current:openCurrent}))
    {const restored=await app.readerPages?.restoreComicHalf?.(opts.comicHalfCursor);if(restored&&app.state.current===openCurrent){const v=ensureVirtualState(app);v.pendingScrollTarget=null;v.pendingFocusTries=0;}}
  if(!isReaderRequestCurrent(app,{signal:openSignal,sessionId:openSessionId,current:openCurrent}))return null;
  if((opts.source==='internal-chapter-resume' || opts.source==='internal-chapter-jump') && opts.align!=='end')app.internalChapterControls?.align(opts);
  if((opts.source==='internal-chapter-jump' && opts.align==='end')||(!imageReader&&preflightTargetChunk===-1&&isReaderPaged(app))){
    // Multi-file previous-episode navigation used ratio=1, not the same
    // chapter-end owner as internal chapters. Route both through one policy.
    const endInput=app.state.readerPositionInputVersion,endView=openCurrent.chapterView;
    if(!imageReader&&isReaderPaged(app))await prepareChapterEndPagination(app);
    if(!isReaderRequestCurrent(app,{signal:openSignal,sessionId:openSessionId,current:openCurrent}))return null;
    if(endInput===app.state.readerPositionInputVersion&&endView===openCurrent.chapterView)await app.internalChapterControls?.alignEnd?.(opts);
  }
  if(!isReaderRequestCurrent(app,{signal:openSignal,sessionId:openSessionId,current:openCurrent}))return null;
  app.state.lastReaderTransactionalOpen = {
    pass: READER_TRANSACTIONAL_OPEN_PASS,
    phase: 'committed',
    firstContentReadyMs,
    frameTiming,
    openCommitMs:Math.round(performance.now()-openStartedAt),
    novelId: String(openCurrent?.novel?.id || ''),
    episodeId: String(openCurrent?.episode?.id || ''),
    chunk: Number(openCurrent?.chunk) || 1,
    at: Date.now()
  };
  if (!isReaderRequestCurrent(app, { signal: openSignal, sessionId: openSessionId, current: openCurrent })) return null;
  if (!needsManifestBeforeOpen) {
    // v814: the first readable chunk must not wait for the whole-file block manifest.
    // Build the manifest only after the transactional open has committed, so a cold
    // 20-50MB TXT can paint immediately while exact block coordinates warm in the background.
    ensureBlockManifest(app, { signal: openSignal }).then(backgroundManifest => {
      if (!backgroundManifest || !isReaderRequestCurrent(app, { signal: openSignal, sessionId: openSessionId, current: openCurrent })) return;
      ensureVirtualState(app).lastFullFileCharProgress = {
        pass: READER_FULL_FILE_CHAR_PROGRESS_PASS,
        source: 'open-novel-manifest-background',
        totalChunks: Number(backgroundManifest.totalChunks) || 0,
        totalChars: Number(backgroundManifest.totalChars) || 0,
        at: Date.now()
      };
    }).catch(() => {});
  }
  warmInternalChapters(app,openCurrent,()=>applyInternalChapterView(app,openCurrent));
  if(opts.source!=='internal-chapter-jump'&&previousReaderContext?.novel?.id!==novel.id)void import('./reader/shared-chapters.mjs').then(m=>m.offerSharedChapters(app,openCurrent)).catch(()=>{});
  if(chapterOpen.notice)toast(app,'info','이어읽기 위치 보정',chapterOpen.notice);
  warmAdjacentChunks(app, (chunk, mode, options) => loadChunk(app, chunk, mode, options), { centerChunk: openCurrent.chunk, direction: 'forward' });
  rememberRecent(app);
  app.library.render({ source:'reader-open', followActive:true });
  return openCurrent;
  } finally {openingComicLease?.release();}
}

// Read-only measurement payload. Do not insert it in loadedChunks, change
// current.chunk, update the toolbar/progress, or write the reader cache.
async function readChapterMeasurementChunk(app,chunk,{signal,valid}={}){
  const c=app.state.current,sessionId=app.state.readerSessionId,hash=c?.contentHash;
  const live=()=>valid?.()===true&&isReaderRequestCurrent(app,{signal,sessionId,current:c})&&c?.contentHash===hash;
  if(!live()||!hash||c.novel?.isComic)return null;
  const meta=app.state.readerCoordinates?.manifestByChunk?.get(chunk);
  if(!meta?.exact)return null;
  const entry=app.state.loadedChunks.get(chunk);
  if(entry&&entry.fileCharStart===meta.charStart){
    // A detached scan can outlive eviction of a real loaded chunk. Retain
    // only local illustration geometry, not a transient URL to be replayed.
    if(app.api?.isLocal&&entry.illustrations?.length)return {...entry,contentHash:hash,measurementOnly:true,illustrations:entry.illustrations.map(({id,offset,width,height})=>({id,offset,width,height}))};
    return {...entry,contentHash:hash};
  }
  // Local measurement uses metadata-only image reads, never Blob URLs.
  let data=app.api?.isLocal?await app.api.measurementContent({novelId:c.novel.id,chunk},{signal}):await readChunkPayloadFromCache(app,c,chunk,{touch:false});
  if(!live())return null;
  if(!app.api?.isLocal&&(!data||data.contentHash!==hash||Number(data.totalChunks)!==Number(c.totalChunks)||data.__illustrationsNeedRefresh&&globalThis.navigator?.onLine!==false)){
    data=await app.api.content({novelId:c.novel.id,episodeId:c.episode?.id||null,chunk,preprocess:app.state.prefs.preprocess},{signal});
  }
  if(!live()||Number(data?.currentChunk)!==chunk||Number(data.totalChunks)!==Number(c.totalChunks)||data.contentHash!==hash||data.fileCharStart!==meta.charStart)return null;
  const content=String(data.content||'');
  return {chunk,measurementOnly:data.measurementOnly===true,totalChunks:Number(data.totalChunks),contentHash:hash,title:data.title,content,fileCharStart:data.fileCharStart,blocks:Array.isArray(data.__blocks)?data.__blocks:splitContentBlocks(content),illustrations:Array.isArray(data.illustrations)?data.illustrations:[]};
}

// Explicit previous-chapter end only. Ordinary opening/paging never loads a
// full chapter just to construct the origin index. Keep existing chunk and
// image budgets; missing data or a large chapter takes the compatible path.
async function prepareChapterEndPagination(app){
  const c=app.state.current;if(!c||c.novel?.isComic||!isReaderPaged(app))return false;
  const range=chapterViewChunks(c),sessionId=app.state.readerSessionId,view=c.chapterView,sessionSignal=app.state.chunkFetchAbort?.signal;
  const scan=new AbortController();
  const signal=scan.signal;
  const inputVersion=app.state.readerPositionInputVersion;
  const valid=()=>isReaderRequestCurrent(app,{signal,sessionId,current:c})&&c.chapterView===view&&app.state.readerPositionInputVersion===inputVersion&&chapterViewChunks(c).first===range.first&&chapterViewChunks(c).last===range.last;
  const fallback=reason=>{if(valid()){toast(app,'info','회차 끝 이동',`${reason} 마지막 본문 기준 이동을 시도합니다.`);}return false;};
  if(sessionSignal?.aborted||!valid())return false;
  const abortForSession=()=>scan.abort();
  sessionSignal?.addEventListener('abort',abortForSession,{once:true});
  let progress=null,message='마지막 본문을 준비하는 중…',lastPaint=0;
  const stop=()=>{
    if(valid())app.state.readerPositionInputVersion=(Number(app.state.readerPositionInputVersion)||0)+1;
    scan.abort();
  };
  const timer=setTimeout(()=>{
    if(valid())progress=actionToast(app,'info','회차 끝으로 이동',message,{timeout:0,label:'중단',onAction:stop});
  },500);
  const onProgress=({chunks,totalChunks})=>{
    const now=Date.now();
    if(now-lastPaint<250&&chunks!==totalChunks)return;
    lastPaint=now;
    const percent=Math.min(100,Math.floor(100*chunks/Math.max(1,totalChunks)));
    message=`페이지 경계를 계산하는 중 · ${chunks}/${totalChunks} (${percent}%)`;
    const label=progress?.element?.querySelector('.toast-msg');
    if(label)label.textContent=message;
  };
  try{
    // A failed preflight can leave the final chunk absent. Recover it once
    // within the same navigation intent before any terminal alignment.
    if(!app.state.loadedChunks.has(range.last)){
      await loadChunk(app,range.last,'append',{source:'chapter-end-terminal-recovery',canCommit:valid,signal}).catch(()=>null);
      if(!valid())return false;
      if(!app.state.loadedChunks.has(range.last))return fallback('마지막 청크를 준비하지 못했습니다.');
    }
    const manifest=await ensureBlockManifest(app,{signal}).catch(()=>null);if(!valid())return false;
    // The existing manifest updates coordinate metadata, not already-rendered
    // row attributes. Re-decorate those rows before the exact source probe.
    if(manifest)rebuildVirtualRows(app,'chapter-scope');
    if(!chapterScanRangeAllowed(range)||!chapterScanBudget(range,app.state.loadedChunks,app.state.readerCoordinates?.manifestByChunk).ok){
      if(!valid())return false;
      if(!c.contentHash||!manifest||manifest.contentHash!==c.contentHash)return fallback('본문 페이지 정보를 확인하지 못했습니다.');
      if(!await waitForReaderMeasurementFonts(app.els.reader?.ownerDocument,{signal,valid}))return fallback('글꼴 로딩 중 정확한 페이지 경계를 확인하지 못했습니다.');
      if(!valid())return false;
      const ready=await app.readerPages?.prepareIndependentChapterEnd?.({valid,signal,onProgress})??false;
      return ready||(!signal.aborted&&fallback('정확한 페이지 경계를 확인하지 못했습니다.'));
    }
    let chars=0;
    for(let i=range.last;i>=range.first;i--){
      if(!valid())return false;
      let loaded=app.state.loadedChunks.get(i)||await loadChunk(app,i,'prepend',{source:'chapter-origin-end-index',canCommit:valid,signal}).catch(()=>null);
      if(!loaded&&valid())loaded=await loadChunk(app,i,'prepend',{source:'chapter-origin-end-retry',canCommit:valid,signal}).catch(()=>null);
      if(!valid())return false;
      if(!loaded)return fallback('일부 본문을 불러오지 못했습니다.');
      chars+=String(loaded.content||'').length;
      if(chars>CHAPTER_SCAN_MAX_CHARS||!chapterScanBudget(range,app.state.loadedChunks,app.state.readerCoordinates?.manifestByChunk).ok)return fallback('페이지 계산 한도에 도달했습니다.');
    }
    return true;
  }finally{
    clearTimeout(timer);
    sessionSignal?.removeEventListener('abort',abortForSession);
    progress?.close();
  }
}

async function reloadCurrent(app) {
  const c = app.state.current;
  if (!c) return;
  const visible = getChunkViewportState(app);
  if(activeChapterView(c)) {
    const address=getViewportAddress(app);
    await openNovel(app,c.novel,{chunk:address.chunk,charIndex:address.charIndex});return;
  }
  await openNovel(app, c.novel, { episodeId: c.episode?.id || null, chunk: visible.chunk || c.chunk, ratio: visible.ratio ?? c.ratio });
}

function recordLoadedChunkAppendNoop(app, payload = {}) {
  const v = ensureVirtualState(app);
  const rowsReady = payload.rowsReady === true;
  v.loadedChunkAppendNoopPass = READER_LOADED_CHUNK_APPEND_NOOP_PASS;
  v.lastLoadedChunkAppendNoop = {
    pass: READER_LOADED_CHUNK_APPEND_NOOP_PASS,
    chunk: Number(payload.chunk) || 0,
    mode: String(payload.mode || ''),
    rowsReady,
    rebuiltMissingRows: !rowsReady,
    source: String(payload.source || ''),
    at: Date.now(),
    reason: rowsReady ? 'already-loaded chunk kept virtual rows without rebuild' : 'already-loaded chunk rebuilt missing virtual rows'
  };
}

async function loadChunk(app, chunk, mode = 'replace', options = {}) {
  if(!app.state.current)return null;
  const run=()=>loadChunkReady(app,chunk,mode,options);
  return mode==='replace' || mode==='jump'?withReaderHardwareBlocked(app,run):run();
}

function localComicFirstPaint(app,data,mode,options){
  if(!data.__localComic)return {};
  const count=data.illustrations.length,address=options.targetAddress;
  const prefs=readerControlPrefs(app,'image');
  const visiblePages=prefs.readerReadingMode==='paged'&&Number(prefs.readerPageCount)===2?2:1;
  let firstPage=mode==='prepend'?Math.max(0,count-visiblePages):Math.round((Number(options.restoreRatio)||0)*Math.max(0,count-1));
  if(Number.isSafeInteger(address?.globalBlockIndex)){
    const base=data.illustrations[0]?.localComicIndex||0;
    firstPage=address.globalBlockIndex-base;
    if(firstPage<0||firstPage>=count)return {};
  }else if(Number.isSafeInteger(address?.blockIndex))firstPage=address.blockIndex;
  return {firstPage,visiblePages};
}

async function loadChunkReady(app, chunk, mode = 'replace', options = {}) {
  const c = app.state.current;
  if (!c || (options.canCommit && !options.canCommit())) return null;
  const targetChunk = Number(chunk) === -1 ? -1 : Math.max(1, Number(chunk) || 1);
  const range=chapterViewChunks(c);
  if((mode==='append' || mode==='prepend') && (targetChunk<range.first || targetChunk>range.last))return null;
  const key = chunkKey(c, targetChunk);
  const loadedChunk = app.state.loadedChunks.get(targetChunk);
  if (loadedChunk && mode !== 'replace') {
    const rowsReady = hasVirtualChunkRows(app, targetChunk);
    if (!rowsReady) {
      rebuildVirtualRows(app, mode, targetChunk, options);
    }
    recordLoadedChunkAppendNoop(app, { chunk: targetChunk, mode, rowsReady, source: String(options?.source || '') });
    return loadedChunk;
  }
  const sessionId = app.state.readerSessionId;
  const signal=options.signal || app.state.chunkFetchAbort?.signal || null;
  const prev = snapshotVirtualScroll(app);
  app.state.loadingChunkOwners ||= new Map();
  if (app.state.loadingChunks.has(key)) {
    const existingOwner = app.state.loadingChunkOwners.get(key);
    const join = resolveReaderChunkLoadJoin(existingOwner, { sessionId, current: c, mode });
    if (join.action === 'join' || join.action === 'promote') {
      const loaded = await existingOwner.promise;
      if (options.canCommit && !options.canCommit()) return null;
      if (join.action !== 'promote' || !isReaderRequestCurrent(app, { signal, sessionId, current: c, data: loaded })) return loaded || null;
      // A local image payload is no longer valid after its owning chunk has
      // been evicted. Reload the source rather than promoting a revoked URL.
      if(app.api?.isLocal&&loaded.illustrations?.length&&app.state.loadedChunks.get(loaded.chunk)!==loaded)return loadChunkReady(app,targetChunk,mode,{...options,prefetchedData:undefined});
      app.state.lastReaderChunkLoadJoin = { pass:join.pass, action:join.action, key, fromMode:existingOwner.mode, mode, at:Date.now() };
      return commitLoadedChunk(app, {
        current: c,
        targetChunk,
        data: { ...loaded, currentChunk:loaded.chunk, __blocks:loaded.blocks, __fromReaderCache:true },
        mode,
        options,
        prev,
        resetVirtualDocument
      });
    }
    app.state.loadingChunks.delete(key);
    if (app.state.loadingChunkOwners.get(key) === existingOwner) app.state.loadingChunkOwners.delete(key);
  }
  const loadOwner = { key, sessionId, current:c, mode, promise:null };
  const requestedView=c.chapterView;
  let committed=false;
  app.state.loadingChunks.add(key);
  app.state.loadingChunkOwners.set(key, loadOwner);
  setChunkLoading(app, true);
  const operation = (async () => {
    let comicLease;
    try {
      const prefetchedData = options?.prefetchedData || null;
      let data = prefetchedData || await loadChunkPayload(app, c, targetChunk, signal, { mode, source:String(options?.source || '') });
      if ((options.canCommit && !options.canCommit()) || !isReaderRequestCurrent(app, { signal, sessionId, current: c, data })) return null;
      if(app.api?.isLocal&&(data.__localComic||data.__localIllustrations)){
        const comicOptions=localComicFirstPaint(app,data,mode,options);
        comicLease=await app.api[data.__localComic?'prepareComicPayload':'prepareLocalIllustrationPayload'](data,{...comicOptions,signal,current:()=>isReaderRequestCurrent(app,{signal,sessionId,current:c,data})});
        data=comicLease.data;
        if(!isReaderRequestCurrent(app,{signal,sessionId,current:c,data}))return null;
      }
      const commitOptions = prefetchedData ? { ...options, prefetchedData:undefined } : options;
      const result=await commitLoadedChunk(app, {
        current: c,
        targetChunk,
        data,
        mode,
        options:commitOptions,
        prev,
        resetVirtualDocument
      });
      committed=!!result;
      if(result&&data.__deferredComicPages)app.api.finishDeferredComicPages(data.__deferredComicPages,result,signal);
      return result;
    } catch (e) {
      if ((options.canCommit && !options.canCommit()) || !reportChunkLoadFailure(app, e, { targetChunk, mode })) return null;
      throw e;
    } finally {
      if (app.state.loadingChunkOwners?.get?.(key) === loadOwner) {
        app.state.loadingChunkOwners.delete(key);
        app.state.loadingChunks.delete(key);
      }
      comicLease?.release();
      app.api?.sweepComicImages?.();
      if (!app.state.loadingChunks.size) setChunkLoading(app, false);
      if((committed || c.chapterView!==requestedView) && app.state.current===c && app.state.readerSessionId===sessionId)app.state.scrollSideEffects?.scheduleExtend?.();
    }
  })();
  loadOwner.promise = operation;
  return operation;
}

async function ensureBlockManifest(app, options = {}) {
  const c = app.state.current;
  if (!c || typeof app.api.blockManifest !== 'function') return null;
  if (hasBlockManifest(app)) return app.state.readerCoordinates?.manifest || null;
  const key = manifestRequestKey(app, c);
  if (app.state.readerManifestRequest?.key === key && app.state.readerManifestRequest.promise) {
    return app.state.readerManifestRequest.promise;
  }
  const sessionId = app.state.readerSessionId;
  const signal = options.signal || app.state.chunkFetchAbort?.signal || null;
  const request = { key, promise: null, sessionId, current:c };
  const promise = app.api.blockManifest({
    novelId: c.novel.id,
    episodeId: c.episode?.id || null,
    preprocess: app.state.prefs.preprocess
  }, { signal }).then(manifest => {
    if (!isReaderRequestCurrent(app, { signal, sessionId, current:c, data:manifest })) return null;
    if (manifestRequestKey(app, app.state.current) !== key) return null;
    const applied = applyBlockManifest(app, manifest);
    if (applied && Number(manifest.totalChunks) > 0) {
      const previousTotalChunks = Math.max(1, Number(app.state.current.totalChunks) || 1);
      const nextTotalChunks = Math.max(1, Number(manifest.totalChunks) || app.state.current.totalChunks || 1);
      app.state.current.totalChunks = nextTotalChunks;
      if (nextTotalChunks !== previousTotalChunks) {
        app.state.lastReaderManifestTotalChunksRefresh = {
          pass: READER_MANIFEST_TOTAL_CHUNKS_NAV_REFRESH_PASS,
          previousTotalChunks,
          totalChunks: nextTotalChunks,
          at: Date.now()
        };
        updateProgressFromViewport(app);
      }
    }
    return applied;
  }).catch(error => {
    if (error && error.name === 'AbortError') return null;
    rememberReaderFailureReport(app, buildReaderManifestFailureReport(app, error, { key }));
    console.warn('[txt-reader] block manifest unavailable; using estimated coordinates', error);
    return null;
  }).finally(() => {
    if (app.state.readerManifestRequest === request) app.state.readerManifestRequest = null;
  });
  request.promise = promise;
  app.state.readerManifestRequest = request;
  return promise;
}

function folderManifestRequestKey(app, current) {
  const base = manifestRequestKey(app, current).split('::');
  base[1] = 'multi-window';
  base.push(String(current?.episode?.id || ''));
  return base.join('::');
}

function currentPreprocessSignature(app) {
  const preprocess = app.state.prefs?.preprocess || {};
  return [
    preprocess.removeNoise ? 'rn1' : 'rn0',
    preprocess.chapterSpacing ? 'cs1' : 'cs0',
    preprocess.collapseBreaks ? 'cb1' : 'cb0',
    preprocess.splitDense ? 'sd1' : 'sd0',
    preprocess.dialogueBreak ? 'db1' : 'db0',
    preprocess.paragraphOptimize ? 'po1' : 'po0',
    preprocess.aggressive ? 'ag1' : 'ag0'
  ].join('-');
}

function folderManifestHasEpisode(app, episodeId) {
  return !!app.state.readerCoordinates?.folderManifestByEpisode?.has?.(String(episodeId || ''));
}

function folderManifestPayloadHasEpisode(manifest, episodeId) {
  const target = String(episodeId || '');
  return !!target && Array.isArray(manifest?.episodes) && manifest.episodes.some(row => String(row?.episodeId || '') === target);
}

function shouldPreserveFolderManifestForOpen(app, current) {
  if (!current?.novel?.isMultiFile || !current.episode) return false;
  const coords = app.state.readerCoordinates || null;
  const manifest = coords?.folderManifest || null;
  if (!manifest || !coords?.folderManifestByEpisode?.size) return false;
  if (String(manifest.novelId || '') !== String(current.novel.id || '')) return false;
  const manifestSignature = String(manifest.preprocessSignature || '');
  if (manifestSignature && manifestSignature !== currentPreprocessSignature(app)) return false;
  return coords.folderManifestByEpisode.has(String(current.episode.id || ''));
}

function shouldRefreshFolderManifestWindow(app, current, manifest) {
  if (!current?.novel?.isMultiFile || !current.episode || !manifest || manifest.partial !== true) return false;
  if (!folderManifestHasEpisode(app, current.episode.id)) return true;
  const index = Math.max(0, Number(current.episodeIdx) || 0);
  const start = Math.max(0, Number(manifest.windowStartIndex) || 0);
  const end = Math.max(start, Number(manifest.windowEndIndex) || start);
  const radius = Math.max(0, Number(manifest.radius) || 0);
  const edgeThreshold = Math.max(1, Math.min(3, Math.ceil(Math.max(1, radius) / 3)));
  return index - start <= edgeThreshold || end - index <= edgeThreshold;
}

async function ensureFolderBlockManifest(app, options = {}) {
  const c = app.state.current;
  if (!c?.novel?.isMultiFile || !c.episode || typeof app.api.blockManifest !== 'function') return null;
  const currentEpisodeId = String(c.episode.id || '');
  const existingFolderManifest = app.state.readerCoordinates?.folderManifest || null;
  if (hasFolderBlockManifest(app) && folderManifestHasEpisode(app, currentEpisodeId) && !shouldRefreshFolderManifestWindow(app, c, existingFolderManifest)) return existingFolderManifest;
  const key = folderManifestRequestKey(app, c);
  if (app.state.readerFolderManifestRequest?.key === key && app.state.readerFolderManifestRequest.promise) {
    return app.state.readerFolderManifestRequest.promise;
  }
  const sessionId = app.state.readerSessionId;
  const signal = options.signal || app.state.chunkFetchAbort?.signal || null;
  const request = { key, promise: null, sessionId, current:c };
  const promise = app.api.blockManifest({
    novelId: c.novel.id,
    episodeId: null,
    preprocess: app.state.prefs.preprocess,
    centerEpisodeId: c.episode.id,
    centerEpisodeIndex: c.episodeIdx,
    folderManifestScope: 'window'
  }, { signal }).then(manifest => {
    if (!isReaderRequestCurrent(app, { signal, sessionId, current:c, data:manifest })) return null;
    const activeEpisodeId = String(app.state.current?.episode?.id || '');
    if (folderManifestRequestKey(app, app.state.current) !== key && !folderManifestPayloadHasEpisode(manifest, activeEpisodeId)) return null;
    const applied = applyFolderBlockManifest(app, manifest);
    if (applied) {
      app.state.lastMultiFileFolderManifest = {
        pass: READER_MULTI_FILE_LOCAL_SLIDER_PASS,
        windowPass: READER_FOLDER_MANIFEST_WINDOW_PASS,
        mode: applied.partial ? 'folder-window-manifest-available' : 'folder-manifest-available',
        scope: applied.scope || '',
        partial: applied.partial === true,
        totalEpisodes: applied.totalEpisodes,
        manifestedEpisodes: applied.manifestedEpisodes,
        windowStartIndex: applied.windowStartIndex,
        windowEndIndex: applied.windowEndIndex,
        centerEpisodeIndex: applied.centerEpisodeIndex,
        radius: applied.radius,
        totalBlocks: applied.totalBlocks,
        totalChars: applied.totalChars,
        at: Date.now()
      };
      updateProgressFromViewport(app);
    }
    return applied;
  }).catch(error => {
    if (error && error.name === 'AbortError') return null;
    console.warn('[txt-reader] multi-file block manifest unavailable; using episode-count progress', error);
    return null;
  }).finally(() => {
    if (app.state.readerFolderManifestRequest === request) app.state.readerFolderManifestRequest = null;
  });
  request.promise = promise;
  app.state.readerFolderManifestRequest = request;
  return promise;
}

async function loadChunkPayload(app, current, targetChunk, signal, context = {}) {
  if (signal?.aborted) throw new DOMException('Aborted','AbortError');
  let illustrationFallback = null;
  if (Number(targetChunk) !== -1) {
    const cached = await readChunkPayloadFromCache(app, current, targetChunk);
    if (signal?.aborted) throw new DOMException('Aborted','AbortError');
    if (cached && (!current.internalChapters?.contentHash || cached.contentHash===current.internalChapters.contentHash)) {
      if (!cached.__illustrationsNeedRefresh || globalThis.navigator?.onLine === false) return hydrateOfflineIllustrations(cached,{signal});
      illustrationFallback = cached;
    }
  }
  const writeToken = await captureReaderCacheWrite(app);
  const request = async () => {
    if (signal?.aborted) throw new DOMException('Aborted','AbortError');
    const payload = await app.api.content({
      novelId: current.novel.id,
      episodeId: current.episode?.id || null,
      chunk: targetChunk,
      preprocess: context.preprocess ?? app.state.prefs.preprocess
    }, { signal, deferLocalIllustrations:true });
    if (signal?.aborted) throw new DOMException('Aborted','AbortError');
    return hydrateOfflineIllustrations({ ...payload, __readerCacheWriteToken:writeToken },{signal});
  };
  try {
    return await request();
  } catch (error) {
    // A one-time illustration metadata repair must not remove offline text.
    if (illustrationFallback && error?.name !== 'AbortError' && !signal?.aborted
        && (!Number(error?.status || error?.statusCode) || Number(error?.status || error?.statusCode) >= 500)) return hydrateOfflineIllustrations(illustrationFallback,{signal});
    const workerBusy = error?.code === 'content_worker_busy' || error?.data?.error === 'content_worker_busy';
    const foreground = context.mode === 'replace' || context.mode === 'jump';
    if (!workerBusy) {
      const interrupted = error?.name === 'TypeError' || error?.code === 'REQUEST_TIMEOUT' || [502,503,504].includes(error?.status);
      const visibleRead = context.source === 'page-navigation' ||
        (context.source === 'reader-open-preflight' && app.state.current);
      if (!app.api.isLocal && interrupted && visibleRead && await waitForReaderConnection(signal)) return request();
      if (signal?.aborted) signal.throwIfAborted();
      throw error;
    }
    if (!foreground || signal?.aborted) throw error;
    const retryAfterSeconds = Math.max(1, Math.min(6, Number(error.retryAfterSeconds) || 1));
    app.state.contentWorkerRetry = {
      pass:CONTENT_WORKER_RETRY_UX_PASS,
      chunk:Number(targetChunk) || 1,
      retryAfterSeconds,
      source:String(context.source || ''),
      at:Date.now()
    };
    status(app, 'sync', `서버가 큰 파일을 처리 중입니다 · ${retryAfterSeconds}초 후 재시도`, Math.max(1800, retryAfterSeconds * 1000));
    await waitForContentWorkerRetry(retryAfterSeconds * 1000, signal);
    return request();
  }
}

function waitForContentWorkerRetry(delayMs, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort);
      resolve();
    }, Math.max(0, Number(delayMs) || 0));
    const onAbort = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener?.('abort', onAbort, { once:true });
  });
}


function getReaderEpisodeBoundaryMode(app) {
  const raw = String(app?.state?.prefs?.readerEpisodeBoundaryMode || 'manual');
  if (raw === 'scrollBeyond' || raw === 'scroll-beyond' || raw === 'scroll') return 'scrollBeyond';
  return 'manual';
}

function hasNextEpisode(current) {
  const chapters=chapterViewNeighbors(current);if(chapters)return !!chapters.next;
  return !!(current?.episode && Array.isArray(current?.novel?.episodes) && current.episodeIdx < current.novel.episodes.length - 1);
}

function hasPrevEpisode(current) {
  const chapters=chapterViewNeighbors(current);if(chapters)return !!chapters.previous;
  return !!(current?.episode && Array.isArray(current?.novel?.episodes) && current.episodeIdx > 0);
}

function isReaderAtEpisodeTop(app, tolerancePx = 2) {
  if(app.readerPages?.canStepComicHalf?.(-1)===true)return false;
  const reader = app?.els?.reader || null;
  const c = app?.state?.current || null;
  if (!reader || !c || !hasPrevEpisode(c)) return false;
  if (app.state.readerEpisodeBoundaryOpening) return false;
  const range=chapterViewChunks(c);
  const chunks=Array.from(app.state.loadedChunks?.keys?.() || []).filter(chunk=>chunk>=range.first && chunk<=range.last);
  if(!chunks.length || Math.min(...chunks)>range.first)return false;
  const tolerance=Math.max(0,Number(tolerancePx)||0);
  if(Math.max(0,Number(reader.scrollTop)||0)<=tolerance)return true;
  const view=activeChapterView(c);
  if(!view)return false;
  const first=app.state.readerVirtual?.rows?.find(row=>row.type==='body' && Number(row.chunk)===range.first);
  const element=first && Array.from(app.els.content?.querySelectorAll?.('.reader-vrow-body') || []).find(el=>el.dataset.virtualId===first.id);
  const body=element?.querySelector('.reader-block-text') || element;
  // Legacy positions can sit below the heading but above the first body line.
  return !!body && body.getBoundingClientRect().top-reader.getBoundingClientRect().top>=-tolerance;
}

function isReaderAtEpisodeBottom(app, tolerancePx = 2) {
  if(app.readerPages?.canStepComicHalf?.(1)===true)return false;
  const reader = app?.els?.reader || null;
  const c = app?.state?.current || null;
  if (!reader || !c || !hasNextEpisode(c)) return false;
  if (app.state.readerEpisodeBoundaryOpening) return false;
  const range=chapterViewChunks(c);
  const chunks = Array.from(app.state.loadedChunks?.keys?.() || []).map(Number).filter(chunk=>Number.isFinite(chunk) && chunk>=range.first && chunk<=range.last);
  const maxLoadedChunk = chunks.length ? Math.max(...chunks) : Number(c.chunk) || 1;
  const totalChunks = chapterViewChunks(c).last;
  if (maxLoadedChunk < totalChunks) return false;
  if(isReaderPaged(app) && Number(readerControlPrefs(app).readerPageCount)===2)return app.readerPages?.isAtEnd?.()===true;
  if(activeChapterView(c) && isReaderPaged(app) && app.readerPages?.isAtEnd?.())return true;
  const maxTop = Math.max(0, (Number(reader.scrollHeight) || 0) - (Number(reader.clientHeight) || 0));
  return Math.max(0, maxTop - (Number(reader.scrollTop) || 0)) <= Math.max(0, Number(tolerancePx) || 0);
}

function isEpisodeBoundaryTransitionLocked(app) {
  const until = Number(app?.state?.readerEpisodeBoundaryCooldownUntil) || 0;
  return !!app?.state?.readerEpisodeBoundaryOpening || Date.now() < until || Date.now() < (Number(app?.state?.readerViewportTransitionUntil) || 0);
}

function recordEpisodeBoundaryTransitionBlocked(app, payload = {}) {
  const v = ensureVirtualState(app);
  v.episodeBoundaryLockPass = READER_EPISODE_BOUNDARY_LOCK_PASS;
  v.lastEpisodeBoundaryLock = {
    pass: READER_EPISODE_BOUNDARY_LOCK_PASS,
    ...payload,
    at: Date.now()
  };
}

async function openNextEpisodeFromBoundary(app, source = 'boundary') {
  const c = app.state.current;
  if (!hasNextEpisode(c)) return false;
  if(activeChapterView(c))return openChapterFromBoundary(app,1,source);
  const v = ensureVirtualState(app);
  const key = `${c.novel.id}:${c.episode?.id || 'single'}:${c.episodeIdx}:next`;
  if (isEpisodeBoundaryTransitionLocked(app)) {
    recordEpisodeBoundaryTransitionBlocked(app, { key, source: String(source || 'boundary'), reason: 'transition already opening or cooling down' });
    return false;
  }
  if (v.episodeBoundaryOpenKey === key && Date.now() - (Number(v.episodeBoundaryOpenAt) || 0) < 1600) {
    recordEpisodeBoundaryTransitionBlocked(app, { key, source: String(source || 'boundary'), reason: 'same episode boundary duplicate' });
    return false;
  }
  app.state.readerEpisodeBoundaryOpening = true;
  app.state.readerEpisodeBoundaryCooldownUntil = Date.now() + 1800;
  v.episodeBoundaryOpenKey = key;
  v.episodeBoundaryOpenAt = Date.now();
  v.episodeBoundaryModePass = READER_EPISODE_BOUNDARY_SCROLL_BEYOND_PASS;
  v.episodeBoundaryLockPass = READER_EPISODE_BOUNDARY_LOCK_PASS;
  v.lastEpisodeBoundaryOpen = {
    pass: READER_EPISODE_BOUNDARY_SCROLL_BEYOND_PASS,
    lockPass: READER_EPISODE_BOUNDARY_LOCK_PASS,
    mode: getReaderEpisodeBoundaryMode(app),
    source: String(source || 'boundary'),
    fromEpisodeId: c.episode?.id || '',
    fromEpisodeIdx: Number(c.episodeIdx) || 0,
    at: Date.now()
  };
  const nextEp = c.novel.episodes[c.episodeIdx + 1];
  status(app, 'reader', '다음 화로 이동');
  try {
    await animateReaderMove(app,1,()=>openNovel(app,c.novel,{episodeId:nextEp.id,chunk:1}));
    return true;
  } finally {
    app.state.readerEpisodeBoundaryOpening = false;
    app.state.readerEpisodeBoundaryCooldownUntil = Date.now() + 1800;
  }
}

async function openPrevEpisodeFromBoundary(app, source = 'boundary') {
  const c = app.state.current;
  if (!hasPrevEpisode(c)) return false;
  if(activeChapterView(c))return openChapterFromBoundary(app,-1,source);
  const v = ensureVirtualState(app);
  const key = `${c.novel.id}:${c.episode?.id || 'single'}:${c.episodeIdx}:prev`;
  if (isEpisodeBoundaryTransitionLocked(app)) {
    recordEpisodeBoundaryTransitionBlocked(app, { key, source: String(source || 'boundary'), reason: 'transition already opening or cooling down' });
    return false;
  }
  if (v.episodeBoundaryOpenKey === key && Date.now() - (Number(v.episodeBoundaryOpenAt) || 0) < 1600) {
    recordEpisodeBoundaryTransitionBlocked(app, { key, source: String(source || 'boundary'), reason: 'same episode boundary duplicate' });
    return false;
  }
  app.state.readerEpisodeBoundaryOpening = true;
  app.state.readerEpisodeBoundaryCooldownUntil = Date.now() + 1800;
  v.episodeBoundaryOpenKey = key;
  v.episodeBoundaryOpenAt = Date.now();
  v.episodeBoundaryPrevPullPass = READER_EPISODE_BOUNDARY_PREV_PULL_PASS;
  v.episodeBoundaryModePass = READER_EPISODE_BOUNDARY_SCROLL_BEYOND_PASS;
  v.episodeBoundaryLockPass = READER_EPISODE_BOUNDARY_LOCK_PASS;
  v.lastEpisodeBoundaryOpen = {
    pass: READER_EPISODE_BOUNDARY_PREV_PULL_PASS,
    legacyPass: READER_EPISODE_BOUNDARY_SCROLL_BEYOND_PASS,
    lockPass: READER_EPISODE_BOUNDARY_LOCK_PASS,
    mode: getReaderEpisodeBoundaryMode(app),
    source: String(source || 'boundary'),
    fromEpisodeId: c.episode?.id || '',
    fromEpisodeIdx: Number(c.episodeIdx) || 0,
    direction: 'prev',
    at: Date.now()
  };
  const prevEp = c.novel.episodes[c.episodeIdx - 1];
  status(app, 'reader', '이전 화로 이동');
  try {
    await animateReaderMove(app,-1,()=>openNovel(app,c.novel,{episodeId:prevEp.id,chunk:-1,ratio:1}));
    return true;
  } finally {
    app.state.readerEpisodeBoundaryOpening = false;
    app.state.readerEpisodeBoundaryCooldownUntil = Date.now() + 1800;
  }
}

async function openChapterFromBoundary(app,direction,source) {
  const explicitTap=source==='tap-boundary';
  if(isEpisodeBoundaryTransitionLocked(app) && !(explicitTap && !app.state.readerEpisodeBoundaryOpening && Date.now()>=(Number(app.state.readerViewportTransitionUntil)||0)))return false;
  app.state.readerEpisodeBoundaryOpening=true;
  try {return await navigateReaderRelative(app,direction,{chapterEdge:direction<0?'end':'start',chapterBoundary:true});}
  finally {app.state.readerEpisodeBoundaryOpening=false;app.state.readerEpisodeBoundaryCooldownUntil=Date.now()+1800;}
}

function maybeOpenNextEpisodeFromBottomOverscroll(app, event = null) {
  if (getReaderEpisodeBoundaryMode(app) !== 'scrollBeyond') return false;
  const deltaY = Number(event?.deltaY) || 0;
  if (deltaY <= 0) return false;
  if (!isReaderAtEpisodeBottom(app, 2)) return false;
  openNextEpisodeFromBoundary(app, 'bottom-overscroll-wheel');
  return true;
}

function maybeOpenPrevEpisodeFromTopOverscroll(app, event = null) {
  if (getReaderEpisodeBoundaryMode(app) !== 'scrollBeyond') return false;
  const deltaY = Number(event?.deltaY) || 0;
  if (deltaY >= 0) return false;
  if (!isReaderAtEpisodeTop(app, 2)) return false;
  openPrevEpisodeFromBoundary(app, 'top-overscroll-wheel');
  return true;
}

function maybeOpenEpisodeFromWheelBoundary(app, event = null) {
  if (getReaderEpisodeBoundaryMode(app) !== 'scrollBeyond') return false;
  const now=Date.now(),direction=Math.sign(Number(event?.deltaY) || 0);
  if(!direction)return false;
  let burst=app.state.readerEpisodeBoundaryWheelBurst;
  if(!burst || now-burst.at>240 || burst.direction!==direction)burst=app.state.readerEpisodeBoundaryWheelBurst={direction,consumed:false};
  burst.at=now;
  // The wheel gesture that opened the chapter belongs to the old scroll range.
  // Block its default scrolling until the wheel pauses or changes direction.
  if(burst.openedEpisode)return true;
  if(burst.consumed)return false;
  const body=app.els.reader?.ownerDocument?.body;
  if(app.state.readerChapterGestureActive || body?.classList.contains('modal-layer-open') || body?.classList.contains('settings-page-active') || isEpisodeBoundaryTransitionLocked(app)) {burst.consumed=true;return false;}
  const moved=maybeOpenPrevEpisodeFromTopOverscroll(app,event) || maybeOpenNextEpisodeFromBottomOverscroll(app,event);
  if(moved)burst.openedEpisode=true;
  return moved;
}

function ensureEpisodeBoundaryPullIndicator(app) {
  let dock = document.getElementById('episode-boundary-pull-indicator');
  if (dock) return dock;
  dock = document.createElement('div');
  dock.id = 'episode-boundary-pull-indicator';
  dock.dataset.readerOverlayPass = READER_EPISODE_BOUNDARY_PULL_INDICATOR_PASS;
  dock.dataset.readerOverlayRole = 'episode-boundary-pull-indicator';
  dock.dataset.boundaryPullPass = READER_EPISODE_BOUNDARY_PULL_CONFIRM_PASS;
  dock.dataset.prevBoundaryTopIndicatorPass = READER_PREV_BOUNDARY_TOP_INDICATOR_PASS;
  dock.setAttribute('aria-hidden', 'true');
  dock.innerHTML = '<div class="boundary-pull-card"><div class="boundary-pull-ring" aria-hidden="true"><div class="boundary-pull-ring-inner">↓</div></div><div class="boundary-pull-copy"><div class="boundary-pull-title">→ 다음화로</div><div class="boundary-pull-meta">조금 더 끌어당긴 뒤 손을 떼세요</div></div></div>';
  document.body.appendChild(dock);
  return dock;
}

function resetEpisodeBoundaryPull(app, options = {}) {
  if (!app?.state) return;
  app.state.readerEpisodeBoundaryPull = {
    active: false,
    engaged: false,
    startY: 0,
    currentY: 0,
    progress: 0,
    armed: false,
    thresholdPx: READER_EPISODE_BOUNDARY_PULL_THRESHOLD_PX,
    reason: String(options.reason || 'reset')
  };
  if (options.hide !== false) {
    const dock = document.getElementById('episode-boundary-pull-indicator');
    if (dock) {
      dock.dataset.state = 'hidden';
      dock.dataset.armed = 'false';
      dock.style.removeProperty('--boundary-pull-progress');
      dock.setAttribute('aria-hidden', 'true');
    }
  }
}

function updateEpisodeBoundaryPullIndicator(app, progress = 0, armed = false, direction = 'next') {
  const dock = ensureEpisodeBoundaryPullIndicator(app);
  const dir = direction === 'prev' ? 'prev' : 'next';
  dock.dataset.state = progress > 0 ? 'visible' : 'hidden';
  dock.dataset.armed = armed ? 'true' : 'false';
  dock.dataset.direction = dir;
  dock.dataset.prevBoundaryTopIndicatorPass = READER_PREV_BOUNDARY_TOP_INDICATOR_PASS;
  dock.style.setProperty('--boundary-pull-progress', String(clamp(progress, 0, 1)));
  const title = dock.querySelector('.boundary-pull-title');
  const icon = dock.querySelector('.boundary-pull-ring-inner');
  const meta = dock.querySelector('.boundary-pull-meta');
  if (title) title.textContent = dir === 'prev' ? '← 이전화로' : '→ 다음화로';
  if (icon) icon.textContent = dir === 'prev' ? '↑' : '↓';
  if (meta) meta.textContent = armed ? `손을 떼면 ${dir === 'prev' ? '이전' : '다음'} 화로 이동합니다` : '조금 더 끌어당긴 뒤 손을 떼세요';
  dock.setAttribute('aria-hidden', progress > 0 ? 'false' : 'true');
}

function installReaderBottomTouchBoundary(app, { on } = {}) {
  const reader = app?.els?.reader || null;
  if (!reader || typeof on !== 'function') return;
  resetEpisodeBoundaryPull(app, { hide: true, reason: 'install' });
  const touch = { y: 0, at: 0, startY: 0,current:null,session:null,view:null,edgeRefillAttempted:false };
  const clearLanding = () => { app.state.readerTouchBoundaryLanding = null; };
  function restoreLanding() {
    const landing = app.state.readerTouchBoundaryLanding;
    if (!landing?.destination) return;
    const {current,view,session} = landing.destination;
    if (current !== app.state.current || view !== current.chapterView || session !== app.state.readerSessionId ||
        Date.now() >= landing.until || isReaderPaged(app)) {
      clearLanding();
      return;
    }
    const top = landing.previous ? Math.max(0, reader.scrollHeight - reader.clientHeight) : 0;
    if (Math.abs(reader.scrollTop - top) <= 1) return;
    markProgrammaticReaderScroll(app, { source:'touch-episode-boundary', scrollTop:top });
    reader.scrollTop = top;
  }
  function openFromPull(previous) {
    const landing = { previous };
    const coastMs = resolveReaderTouchCoastRetainMs(app, Math.abs(touch.y - touch.startY));
    const current = app.state.current, view = current.chapterView;
    app.state.readerTouchBoundaryLanding = landing;
    const opening = previous ? openPrevEpisodeFromBoundary(app, 'top-pull-release') : openNextEpisodeFromBoundary(app, 'bottom-pull-release');
    void opening.then(moved => {
      if (app.state.readerTouchBoundaryLanding !== landing) return;
      const destination = app.state.current;
      if (!moved || !destination || destination.novel.id !== current.novel.id ||
          (destination === current && destination.chapterView === view)) {
        clearLanding();
        return;
      }
      landing.destination = { current:destination, view:destination.chapterView, session:app.state.readerSessionId };
      landing.until = Date.now() + coastMs;
      restoreLanding();
    }).catch(error => {
      if (app.state.readerTouchBoundaryLanding === landing) clearLanding();
      recordRuntimeError(app, { area:'reader-touch-boundary', message:error?.message || String(error) });
    });
  }
  const validTouch=()=>touch.current===app.state.current && touch.session===app.state.readerSessionId && touch.view===app.state.current?.chapterView &&
    !app.state.readerChapterGestureActive && !isEpisodeBoundaryTransitionLocked(app) &&
    !reader.ownerDocument?.body?.classList.contains('modal-layer-open') && !reader.ownerDocument?.body?.classList.contains('settings-page-active');
  const finishPull = () => {
    const state = app?.state?.readerEpisodeBoundaryPull || null;
    const armed = !!state?.armed;
    const direction = String(state?.direction || 'next');
    resetEpisodeBoundaryPull(app, { hide: true, reason: 'touch-end' });
    if (isReaderPaged(app) || !armed || !validTouch() || getReaderEpisodeBoundaryMode(app) !== 'scrollBeyond') return;
    if (direction === 'prev' && isReaderAtEpisodeTop(app, 2)) {
      openFromPull(true);
    } else if (direction === 'next' && isReaderAtEpisodeBottom(app, 2)) {
      openFromPull(false);
    }
  };
  on(reader, 'touchstart', ev => {
    clearLanding();
    if (isReaderPaged(app)) return;
    const first = ev.touches?.[0] || ev.changedTouches?.[0];
    const y = Number(first?.clientY) || 0;
    touch.y = y;
    touch.startY = y;
    touch.at = Date.now();
    touch.edgeRefillAttempted=false;
    touch.current=ev.touches?.length>1?null:app.state.current;touch.session=app.state.readerSessionId;touch.view=app.state.current?.chapterView;
    resetEpisodeBoundaryPull(app, { hide: true, reason: 'touch-start' });
  }, { passive: true });
  on(reader, 'touchmove', ev => {
    if (isReaderPaged(app)) return;
    if(!validTouch() || ev.touches?.length>1){resetEpisodeBoundaryPull(app,{hide:true,reason:'touch-context-changed'});return;}
    const first = ev.touches?.[0] || ev.changedTouches?.[0];
    const y = Number(first?.clientY) || 0;
    const deltaY = touch.y - y;
    touch.y = y;
    if (Date.now() - touch.at > 5000) {
      resetEpisodeBoundaryPull(app, { hide: true, reason: 'expired' });
      return;
    }
    const direction = deltaY > 0 ? 'next' : deltaY < 0 ? 'prev' : '';
    if (!direction) return;
    if(!touch.edgeRefillAttempted)touch.edgeRefillAttempted=scheduleChunkEdgeIntent(app,deltaY);
    if (getReaderEpisodeBoundaryMode(app) !== 'scrollBeyond') {
      resetEpisodeBoundaryPull(app, { hide: true, reason: 'mode-disabled' });
      return;
    }
    const validBoundary = direction === 'prev'
      ? hasPrevEpisode(app?.state?.current) && isReaderAtEpisodeTop(app, 2)
      : hasNextEpisode(app?.state?.current) && isReaderAtEpisodeBottom(app, 2);
    if (!validBoundary) {
      resetEpisodeBoundaryPull(app, { hide: true, reason: direction === 'prev' ? 'not-top' : 'not-bottom' });
      return;
    }
    const pull = app.state.readerEpisodeBoundaryPull || (app.state.readerEpisodeBoundaryPull = {});
    if (pull.active && pull.direction && pull.direction !== direction) {
      resetEpisodeBoundaryPull(app, { hide: true, reason: 'direction-changed' });
      return;
    }
    if (!pull.active) {
      pull.active = true;
      pull.engaged = true;
      pull.direction = direction;
      pull.startY = y;
      pull.thresholdPx = READER_EPISODE_BOUNDARY_PULL_THRESHOLD_PX;
    }
    pull.currentY = y;
    const pullDistance = direction === 'prev' ? Math.max(0, y - Number(pull.startY)) : Math.max(0, Number(pull.startY) - y);
    const progress = clamp(pullDistance / Math.max(1, pull.thresholdPx || READER_EPISODE_BOUNDARY_PULL_THRESHOLD_PX), 0, 1);
    pull.progress = progress;
    pull.armed = progress >= 0.999;
    ensureVirtualState(app).lastEpisodeBoundaryPullConfirm = {
      pass: direction === 'prev' ? READER_EPISODE_BOUNDARY_PREV_PULL_PASS : READER_EPISODE_BOUNDARY_PULL_CONFIRM_PASS,
      source: 'touchmove',
      direction,
      pullDistance: Math.round(pullDistance),
      thresholdPx: pull.thresholdPx,
      progress,
      armed: !!pull.armed,
      at: Date.now()
    };
    updateEpisodeBoundaryPullIndicator(app, progress, !!pull.armed, direction);
  }, { passive: true });
  on(reader, 'touchend', finishPull, { passive: true });
  on(reader, 'touchcancel', () => resetEpisodeBoundaryPull(app,{hide:true,reason:'touch-cancel'}), { passive: true });
  // A released drag can still deliver native scroll updates. Correct them before
  // the progress handler sees the viewport. Fresh input releases this landing.
  on(reader, 'scroll', restoreLanding, { capture:true, passive:true });
  const win=reader.ownerDocument?.defaultView;
  if (win) on(win, 'pointerdown', clearLanding, { capture:true, passive:true });
}


function markNavSliderSeeking(app, active) {
  if (!app?.state) return;
  app.state.navSliderSeeking = !!active;
  if (app.els?.navSlider?.dataset) app.els.navSlider.dataset.navSliderSeeking = active ? 'true' : 'false';
}

function rememberNavSliderPendingCommit(app, ratio = 0, trigger = 'input') {
  if (!app?.state) return;
  const safeRatio = clamp(ratio, 0, 1);
  app.state.navSliderPendingCommit = true;
  app.state.navSliderPendingRatio = safeRatio;
  app.state.lastNavSliderPendingCommit = {
    pass: READER_NAV_SLIDER_RELEASE_COMMIT_PASS,
    trigger,
    ratio: safeRatio,
    bucket: Math.round(safeRatio * 1000),
    at: Date.now()
  };
}

function commitNavSliderRelease(app, trigger = 'release') {
  if (!app?.state) return;
  const pending = app.state.navSliderPendingCommit === true;
  const ratio = Number.isFinite(Number(app.state.navSliderPendingRatio))
    ? Number(app.state.navSliderPendingRatio)
    : (Number(app.els?.navSlider?.value) || 0) / 1000;
  if (pending) {
    commitNavSliderPosition(app, ratio, trigger);
    return;
  }
  markNavSliderSeeking(app, false);
}

async function commitNavSliderPosition(app, ratio = 0, trigger = 'change') {
  if (!app?.state) return;
  const safeRatio = clamp(ratio, 0, 1);
  const bucket = Math.round(safeRatio * 1000);
  const inFlight = app.state.navSliderCommitInFlight || null;
  if (inFlight) {
    app.state.navSliderQueuedCommit = {
      pass: READER_NAV_SLIDER_RELEASE_COMMIT_PASS,
      trigger,
      ratio: safeRatio,
      bucket,
      at: Date.now()
    };
    app.state.navSliderPendingCommit = false;
    return;
  }
  app.state.navSliderPendingCommit = false;
  app.state.navSliderCommitInFlight = {
    pass: READER_NAV_SLIDER_RELEASE_COMMIT_PASS,
    trigger,
    ratio: safeRatio,
    bucket,
    at: Date.now()
  };
  app.state.lastNavSliderReleaseCommit = {
    pass: READER_NAV_SLIDER_RELEASE_COMMIT_PASS,
    phase: 'start',
    trigger,
    ratio: safeRatio,
    bucket,
    at: Date.now()
  };
  try {
    await goSliderPosition(app, safeRatio, { trigger });
  } finally {
    const queued = app.state.navSliderQueuedCommit || null;
    app.state.navSliderCommitInFlight = null;
    app.state.navSliderQueuedCommit = null;
    app.state.lastNavSliderReleaseCommit = {
      pass: READER_NAV_SLIDER_RELEASE_COMMIT_PASS,
      phase: 'finish',
      trigger,
      ratio: safeRatio,
      bucket,
      queued: !!queued,
      at: Date.now()
    };
    if (queued && Math.abs(Number(queued.ratio) - safeRatio) > 0.0015) {
      commitNavSliderPosition(app, queued.ratio, queued.trigger || 'queued');
    }
  }
}

function previewSliderPosition(app, ratio = 0) {
  const safeRatio = clamp(ratio, 0, 1);
  const c = app.state.current;
  const chapter=activeChapterView(c);
  if (app.els.navSlider) {
    app.els.navSlider.title = c?.episode || chapter ? `현재 화 위치 ${formatPercent(safeRatio, 1)}` : `위치 ${formatPercent(safeRatio, 1)}`;
    app.els.navSlider.dataset.readerSliderRatioAnchorPass = READER_SLIDER_RATIO_SCROLL_ANCHOR_PASS;
  }
  if (!c || !app.els.navInfo) return;
  const prefix = c.episode ? `${c.episodeIdx + 1}/${c.novel.episodes.length}화 · ` : chapter?.number!=null?`EP.${chapter.number} · `:'';
  app.els.navInfo.textContent = `${prefix}현재 위치 ${formatPercent(safeRatio, 1)}`;
  app.state.lastNavSliderPreview = { pass: 'v367-nav-slider-live-preview-pass', ratio: safeRatio, mode: c?.episode ? 'current-episode' : 'single', at: Date.now() };
}

async function goSliderPosition(app, ratio = 0, meta = {}) {
  const safeRatio = clamp(ratio, 0, 1);
  const c = app.state.current;
  const v = ensureVirtualState(app);
  v.sliderRatioScrollAnchorPass = READER_SLIDER_RATIO_SCROLL_ANCHOR_PASS;
  v.lastSliderRatioScrollAnchor = { pass: READER_SLIDER_RATIO_SCROLL_ANCHOR_PASS, releaseCommitPass: READER_NAV_SLIDER_RELEASE_COMMIT_PASS, directAnchorPass: READER_SLIDER_BLOCK_DIRECT_ANCHOR_PASS, source: 'nav-slider', trigger: String(meta?.trigger || ''), ratio: safeRatio, at: Date.now() };
  if (c?.episode && c?.novel?.isMultiFile) {
    v.multiFileLocalSliderPass = READER_MULTI_FILE_LOCAL_SLIDER_PASS;
    v.lastMultiFileLocalSlider = { pass: READER_MULTI_FILE_LOCAL_SLIDER_PASS, releaseCommitPass: READER_NAV_SLIDER_RELEASE_COMMIT_PASS, episodeId: c.episode.id, trigger: String(meta?.trigger || ''), ratio: safeRatio, at: Date.now() };
  }
  markNavSliderSeeking(app, true);
  try {
    const chapterTarget=meta.trigger==='jump-panel'?null:chapterSliderPosition(c,safeRatio);
    await goPercent(app, chapterTarget?.documentRatio ?? safeRatio, { source: 'nav-slider', forceBlockTarget: true, directBlockScroll: true,chapterSliderRatio:chapterTarget?.localRatio,chapterSliderAddress:chapterTarget?.address });
  } finally {
    markNavSliderSeeking(app, false);
    if (v.pendingSliderMeasureTarget) {
      app.state.lastNavSliderMeasuredProgressRefresh = { pass: READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS, pending: true, ratio: safeRatio, at: Date.now() };
      window.clearTimeout(app.state.readerSliderMeasureRefreshTimer || 0);
      const refreshSessionId = app.state.readerSessionId;
      const refreshCurrent = app.state.current;
      app.state.readerSliderMeasureRefreshTimer = window.setTimeout(() => {
        app.state.readerSliderMeasureRefreshTimer = 0;
        if (refreshSessionId === app.state.readerSessionId && refreshCurrent === app.state.current) updateProgressFromViewport(app);
      }, 80);
    } else {
      updateProgressFromViewport(app);
    }
  }
}

async function goRelative(app, dir,options={}) {
  app.readerChromeAnchor?.cancel();
  const c = app.state.current;
  if (!c) return;
  const chapterMove=await navigateRelativeChapter(app,dir,id=>app.reader.goInternalChapter(id,{edge:options.chapterEdge || (dir<0?'end':'start'),boundary:options.chapterBoundary===true}));
  if(chapterMove.handled)return chapterMove.moved;
  if(app.state.current!==c)return false;
  let nextChunk = (getVisibleChunk(app) || c.chunk) + dir;
  if (nextChunk < 1 && c.episode && c.episodeIdx > 0) {
    const prevEp = c.novel.episodes[c.episodeIdx - 1];
    await openNovel(app, c.novel, { episodeId: prevEp.id, chunk: -1 });
    return;
  }
  if (nextChunk > c.totalChunks && c.episode && c.episodeIdx < c.novel.episodes.length - 1) {
    const nextEp = c.novel.episodes[c.episodeIdx + 1];
    await openNovel(app, c.novel, { episodeId: nextEp.id, chunk: 1 });
    return;
  }
  nextChunk = clamp(nextChunk, 1, c.totalChunks);
  await goChunkInternal(app, nextChunk);
}

function navigateReaderRelative(app,dir,options={}) {
  return animateReaderMove(app,dir,()=>goRelative(app,dir,options));
}

function animateReaderMove(app,dir,move) {
  if(!isReaderPaged(app))return move();
  app.state.readerNavigationAnimation?.cancel();
  const prefs=readerControlPrefs(app),selected=Number(prefs.readerPageCount)===2?prefs.readerSpreadPageAnimation:prefs.readerSinglePageAnimation;
  if(prefs.readerPageAnimationMs===0 || selected==='none')return move();
  const reader=app.els.reader,doc=reader.ownerDocument,win=doc.defaultView;
  const current=app.state.current,session=app.state.readerSessionId,chapter=current?.chapterView,top=reader.scrollTop;
  const width=reader.clientWidth,height=reader.clientHeight,count=Number(readerControlPrefs(app).readerPageCount||1);
  let cancelled=false,closed=false,finish;
  const stopped=new Promise(resolve=>{finish=resolve;});
  const events=['pointerdown','touchstart','wheel','keydown','pagehide','resize','orientationchange'];
  const cleanup=()=>{
    if(closed)return;closed=true;
    for(const event of events)win.removeEventListener(event,cancel,true);
    doc.removeEventListener('visibilitychange',visibility);
    if(app.state.readerNavigationAnimation===handle)app.state.readerNavigationAnimation=null;
  };
  const cancel=()=>{cancelled=true;finish(null);cleanup();};
  const visibility=()=>{if(doc.hidden)cancel();};
  const handle={cancel};app.state.readerNavigationAnimation=handle;
  for(const event of events)win.addEventListener(event,cancel,{capture:true,passive:true});
  doc.addEventListener('visibilitychange',visibility);
  const valid=()=>!cancelled&&!doc.hidden&&app.state.readerNavigationAnimation===handle&&isReaderPaged(app)&&
    app.state.current===current&&app.state.readerSessionId===session&&current?.chapterView===chapter&&Math.abs(reader.scrollTop-top)<=1&&
    Number(readerControlPrefs(app).readerPageCount||1)===count&&Math.abs(reader.clientWidth-width)<1&&Math.abs(reader.clientHeight-height)<1&&
    !doc.body.classList.contains('modal-layer-open')&&!doc.body.classList.contains('settings-page-active');
  return Promise.race([import('./reader/navigation-page-animation.mjs'),stopped]).then(module=>{
    const ready=module&&valid();cleanup();
    return ready?module.animateReaderNavigation(app,dir,move):false;
  },error=>{const report=valid();cleanup();if(report)throw error;return false;});
}

function navigateReaderButton(app,dir) {
  if(!trustedChapterIndex(app.state.current) && isReaderPaged(app))return scrollReaderByPage(app,dir,'page-button');
  return navigateReaderRelative(app,dir,{chapterEdge:'start'}).catch(error=>toast(app,'error','이동 실패',String(error.message || error)));
}

async function goChunkInternal(app, chunk, options = {}) {
  app.readerChromeAnchor?.cancel();
  if(options.source!=='internal-chapter-jump')app.internalChapterControls?.cancelNavigation?.();
  const c = app.state.current;
  if (!c) return;
  resetReaderRequestScope(app);
  app.state.loadedChunks.clear();
  if (!options.keepHighlight) app.state.search.highlights = null;
  resetVirtualDocument(app, { clearMeasures: false });
  const intent = buildReaderChunkNavigationIntent(chunk, options);
  await loadChunk(app, intent.chunk, 'replace', intent.loadOptions);
  status(app, 'reader', intent.statusMessage);
  warmAdjacentChunks(app, (nextChunk, mode, nextOptions) => loadChunk(app, nextChunk, mode, nextOptions), { centerChunk: app.state.current?.chunk, direction: intent.warmDirection });
}

async function goBlock(app, globalBlockIndex = 0, options = {}) {
  app.readerChromeAnchor?.cancel();app.internalChapterControls?.cancelNavigation?.();
  app.readerPages?.cancel?.();
  await ensureBlockManifest(app);
  const target = resolveGlobalBlock(app, globalBlockIndex);
  if (!app.state.loadedChunks.has(target.chunk)) {
    await goChunkInternal(app, target.chunk, {
      targetAddress: { globalBlockIndex: target.globalBlockIndex, blockIndex: target.blockIndex, charIndex: options.charIndex, align: options.align || 'start' }
    });
    return;
  }
  scrollToVirtualTarget(app, {
    chunk: target.chunk,
    globalBlockIndex: target.globalBlockIndex,
    blockIndex: target.blockIndex,
    charIndex: options.charIndex,
    align: options.align || 'start'
  });
  status(app, 'reader', `블럭 ${target.globalBlockIndex + 1}로 이동`);
}

async function goEpisode(app, episodeId, options = {}) {
  const c = app.state.current;
  if (!c || !c.episode || !Array.isArray(c.novel?.episodes)) return;
  const targetEpisodeId = String(episodeId || '').trim();
  const targetEpisode = c.novel.episodes.find(episode => episode.id === targetEpisodeId);
  if (!targetEpisode) return toast(app, 'error', '위치 이동', '화 정보를 찾을 수 없습니다.');
  if (targetEpisode.id === c.episode.id) {
    if (options.globalBlockIndex != null) {
      await goBlock(app, options.globalBlockIndex, options);
      return;
    }
    if (options.source === 'percent-jump') await goSliderPosition(app, options.ratio ?? 0, { trigger:'jump-panel-episode' });
    else await goPercent(app, options.ratio ?? 0, options);
    return;
  }
  const v = ensureVirtualState(app);
  v.jumpPanelEpisodeSelectPass = READER_JUMP_PANEL_EPISODE_SELECT_PASS;
  v.lastJumpPanelEpisodeSelect = {
    pass: READER_JUMP_PANEL_EPISODE_SELECT_PASS,
    fromEpisodeId: c.episode?.id || '',
    toEpisodeId: targetEpisode.id,
    mode: options.globalBlockIndex != null ? 'block' : 'ratio',
    at: Date.now()
  };
  const precisePercentJump = options.source === 'percent-jump' && options.globalBlockIndex == null;
  const opened = await openNovel(app, c.novel, {
    episodeId: targetEpisode.id,
    chunk: 1,
    ratio: precisePercentJump ? 0 : clamp(options.ratio ?? 0, 0, 1),
    globalBlockIndex: options.globalBlockIndex,
    charIndex: options.charIndex,
    align: options.align || 'start'
  });
  if (!opened || app.state.current?.episode?.id !== targetEpisode.id) return;
  if (precisePercentJump) await goSliderPosition(app, options.ratio ?? 0, { trigger:'jump-panel-episode' });
  status(app, 'reader', `${targetEpisode.title || '선택한 화'}로 이동`);
}

async function goPercent(app, ratio = 0, options = {}) {
  app.readerChromeAnchor?.cancel();app.internalChapterControls?.cancelNavigation?.();
  app.readerPages?.cancel?.();
  const startedCurrent=app.state.current,startedView=activeChapterView(startedCurrent),startedSession=app.state.readerSessionId;
  await ensureBlockManifest(app);
  if(startedView && (app.state.current!==startedCurrent || app.state.readerSessionId!==startedSession || activeChapterView(app.state.current)!==startedView))return false;
  const safeRatio = clamp(ratio, 0, 1);
  const current = app.state.current;
  const source = options.source || 'percent';
  const target = {...ratioToChunkTarget(app, safeRatio),...(options.chapterSliderAddress || {})};
  const useBlockTarget = options.forceBlockTarget === true;
  const navSliderCharTarget = source === 'nav-slider' && useBlockTarget && Number.isFinite(Number(target.globalBlockIndex));
  if (safeRatio >= 0.999 && current && !navSliderCharTarget) {
    await goChunkInternal(app, Math.max(1, Number(current.totalChunks) || 1), {
      ratio: 1,
      keepHighlight: !!options.keepHighlight,
      statusMessage: '마지막 위치로 이동',
      source
    });
    return;
  }
  if (Number.isFinite(Number(target.globalBlockIndex)) && useBlockTarget) {
    const targetAddress = {
      globalBlockIndex: target.globalBlockIndex,
      blockIndex: target.blockIndex,
      charIndex: target.charIndex,
      charAnchor: source === 'nav-slider' && Number.isFinite(Number(target.charIndex)),
      sliderCharTargetPass: source === 'nav-slider' ? READER_SLIDER_CHAR_TARGET_ANCHOR_PASS : '',
      sliderMeasuredCharAnchorPass: source === 'nav-slider' ? READER_SLIDER_MEASURED_CHAR_ANCHOR_PASS : '',
      sliderTerminal: source === 'nav-slider' && (options.chapterSliderRatio!=null ? options.chapterSliderRatio>=0.999 && activeChapterView(current)?.end===current.internalChapters.totalChars : safeRatio>=0.999),
      documentRatio: target.documentRatio,
      ratio: safeRatio,
      align: options.align || (source === 'nav-slider' && safeRatio >= 0.999 ? 'end' : 'start'),
      directScroll: options.directBlockScroll === true,
      directAnchorPass: options.directBlockScroll === true ? READER_SLIDER_BLOCK_DIRECT_ANCHOR_PASS : ''
    };
    const targetChunk = Math.max(1, Number(target.chunk) || Number(current?.chunk) || 1);
    const loaded = !!app.state.loadedChunks?.has?.(targetChunk);
    const rowsReady = loaded && hasVirtualChunkRows(app, targetChunk);
    if (source === 'nav-slider' && rowsReady) {
      const v = ensureVirtualState(app);
      v.navSliderInWindowJumpPass = READER_NAV_SLIDER_IN_WINDOW_JUMP_PASS;
      v.lastNavSliderInWindowJump = {
        pass: READER_NAV_SLIDER_IN_WINDOW_JUMP_PASS,
        chunk: targetChunk,
        ratio: safeRatio,
        globalBlockIndex: Number.isFinite(Number(target.globalBlockIndex)) ? Math.round(Number(target.globalBlockIndex)) : null,
        charIndex: Number.isFinite(Number(target.charIndex)) ? Math.round(Number(target.charIndex)) : null,
        reason: 'nav slider uses in-window virtual target when the target chunk is already loaded, avoiding replace-load guards resetting to the first block',
        at: Date.now()
      };
      scrollToVirtualTarget(app, { ...targetAddress, chunk: targetChunk, source });
      return;
    }
    await goChunkInternal(app, targetChunk, {
      targetAddress,
      keepHighlight: !!options.keepHighlight,
      source
    });
    return;
  }
  await goChunkInternal(app, target.chunk, {
    ratio: target.ratio,
    keepHighlight: !!options.keepHighlight,
    align: options.align || 'start',
    source
  });
}

async function goPosition(app, address = {}) {
  app.readerChromeAnchor?.cancel();
  if(address.source!=='internal-chapter-jump')app.internalChapterControls?.cancelNavigation?.();
  app.internalChapterControls?.cancelAnchor();
  app.readerPages?.cancel?.();
  if (address.globalBlockIndex != null && address.chunk == null) {
    await goBlock(app, address.globalBlockIndex, { charIndex: address.charIndex, align: address.align || 'center' });
    return;
  }
  const targetChunk = Number(address.chunk) || Number(app.state.current?.chunk) || 1;
  const loaded = app.state.loadedChunks.has(targetChunk);
  const rowsReady = loaded && hasVirtualChunkRows(app, targetChunk);
  if (!loaded || !rowsReady) {
    app.state.lastReaderSearchJump = {
      pass: READER_SEARCH_JUMP_STABILITY_PASS,
      targetChunk,
      loaded,
      rowsReady,
      mode: 'replace-load',
      at: Date.now()
    };
    await goChunkInternal(app, targetChunk, {
      keepHighlight: !!address.keepHighlight,
      searchIndex: address.searchIndex,
      query: address.query,
      globalBlockIndex: address.globalBlockIndex,
      blockIndex: address.blockIndex,
      charIndex: address.charIndex,
      source: address.source,
      align: address.align || 'center'
    });
    return;
  }
  app.state.lastReaderSearchJump = {
    pass: READER_SEARCH_JUMP_STABILITY_PASS,
    targetChunk,
    loaded,
    rowsReady,
    mode: 'in-window-scroll',
    at: Date.now()
  };
  const previousChapter = app.state.current?.chapterView;
  scrollToVirtualTarget(app, address);
  if (app.state.current?.chapterView !== previousChapter) app.reader.updateProgress();
}

async function goSearchResult(app, result) {
  app.readerPages?.cancel?.();
  if (!result) return;
  const current = app.state.current || null;
  const query = String(result.query || app.state.search.query || '');
  const targetEpisodeId = result.episodeId == null ? null : String(result.episodeId);
  const currentEpisodeId = current?.episode?.id == null ? null : String(current.episode.id);
  const targetChunk = Math.max(1, Number(result.chunk) || 1);
  const searchIndex = Math.max(0, Number(result.index) || 0);
  const matchLength = Number(result.matchLength) || query.length;
  app.state.search.highlights = {
    chunk: targetChunk,
    query,
    index: searchIndex,
    matchLength
  };
  if (targetEpisodeId && current?.episode && targetEpisodeId !== currentEpisodeId && Array.isArray(current?.novel?.episodes)) {
    const targetEpisode = current.novel.episodes.find(episode => String(episode?.id || '') === targetEpisodeId) || null;
    if (!targetEpisode) return;
    const v = ensureVirtualState(app);
    v.searchMultiEpisodeJumpPass = READER_SEARCH_MULTI_EPISODE_JUMP_PASS;
    v.lastSearchMultiEpisodeJump = {
      pass: READER_SEARCH_MULTI_EPISODE_JUMP_PASS,
      fromEpisodeId: currentEpisodeId || '',
      toEpisodeId: targetEpisodeId,
      chunk: targetChunk,
      searchIndex,
      at: Date.now()
    };
    await openNovel(app, current.novel, {
      episodeId: targetEpisode.id,
      chunk: targetChunk,
      searchIndex,
      query,
      matchLength,
      keepHighlight: true,
      preserveSearchSession: true,
      align: 'center'
    });
    return;
  }
  await goPosition(app, {
    chunk: targetChunk,
    searchIndex,
    query,
    matchLength,
    keepHighlight: true,
    align: 'center'
  });
}

function invalidateVirtualLayout(app, options = {}) {
  app.readerPages?.refresh?.({ layout:true });
  const reason = String(options.reason || 'reader layout invalidated by resize or viewport transition');
  if (options.preserveViewportAnchor === true) captureReaderViewportTransitionAnchor(app, reason);
  clearPendingSliderMeasureTarget(app, { phase: 'viewport-transition', reason, clearProgrammaticScroll: true });
  invalidateVirtualLayoutCore(app);
  if (options.preserveViewportAnchor === true) restoreReaderViewportTransitionAnchor(app, reason);
  app.readerPages?.sync?.();
  updateProgressFromViewport(app);
}

function captureReaderViewportTransitionAnchor(app, reason = 'viewport-transition', options = {}) {
  const v = ensureVirtualState(app);
  if (!app?.state?.current || !app?.els?.reader) return null;
  if(app.readerPages?.ownsCommittedSpreadPosition?.()){for(const timer of v.viewportTransitionTimers||[])window.clearTimeout(timer);v.viewportTransitionTimers=[];v.pendingViewportTransitionAnchor=null;return null;}
  if (options.force !== true && Date.now() < (Number(app.state.readerViewportTransitionUntil) || 0)) return null;
  if (options.force !== true && Date.now() < v.userScrollActiveUntil) return null;
  const pending = v.pendingViewportTransitionAnchor || null;
  const pendingAge = pending?.createdAt ? Date.now() - Number(pending.createdAt) : Infinity;
  if (pending?.anchor && options.force !== true && pendingAge <= 1800 && pending.current===app.state.current && pending.session===app.state.readerSessionId && pending.chapter===app.state.current.chapterView) return pending.anchor;
  const anchor = captureVirtualViewportAnchor(app, { source: 'viewport-transition', reason });
  if (!anchor) return null;
  v.viewportTransitionAnchorPass = READER_VIEWPORT_TRANSITION_ANCHOR_PASS;
  v.pendingViewportTransitionAnchor = {
    pass: READER_VIEWPORT_TRANSITION_ANCHOR_PASS,
    anchor,
    domAnchor: isReaderPaged(app) ? null : captureReaderPageTextAnchor(app.els.reader, app.els.content),
    current:app.state.current,session:app.state.readerSessionId,chapter:app.state.current.chapterView,
    reason: String(reason || 'viewport-transition'),
    createdAt: Date.now(),
    restoreCount: 0,
    restoreTicket: 0
  };
  v.lastViewportTransitionAnchor = {
    pass: READER_VIEWPORT_TRANSITION_ANCHOR_PASS,
    phase: 'capture',
    reason: String(reason || 'viewport-transition'),
    rowId: anchor.rowId || '',
    rowIndex: Number.isFinite(Number(anchor.rowIndex)) ? Number(anchor.rowIndex) : -1,
    offsetPx: Math.round(Number(anchor.offsetPx) || 0),
    scrollTop: Math.round(Number(app.els.reader.scrollTop) || 0),
    at: Date.now()
  };
  return anchor;
}

function restoreReaderViewportTransitionAnchor(app, reason = 'viewport-transition') {
  const v = ensureVirtualState(app);
  const pending = v.pendingViewportTransitionAnchor || null;
  if (!pending?.anchor) return false;
  const valid=entry=>!entry.current || (entry.current===app.state.current && entry.session===app.state.readerSessionId && entry.chapter===app.state.current?.chapterView);
  if(!valid(pending)){v.pendingViewportTransitionAnchor=null;return false;}
  const createdAt = Number(pending.createdAt) || 0;
  if (createdAt && Date.now() - createdAt > 1800) {
    v.pendingViewportTransitionAnchor = null;
    v.lastViewportTransitionAnchor = {
      pass: READER_VIEWPORT_TRANSITION_ANCHOR_PASS,
      phase: 'expired',
      reason: String(reason || pending.reason || 'viewport-transition'),
      at: Date.now()
    };
    return false;
  }
  const ticket = Date.now() + Math.random();
  pending.restoreTicket = ticket;
  const delays = [0, 80, 180, 360];
  for (const timer of v.viewportTransitionTimers || []) window.clearTimeout(timer);
  v.viewportTransitionTimers = delays.map((delay, index) => window.setTimeout(() => {
      const active = v.pendingViewportTransitionAnchor || null;
      if (!active?.anchor || active.restoreTicket !== ticket) return;
      if(!valid(active)){v.pendingViewportTransitionAnchor=null;return;}
      if(app.readerPages?.deferPassiveSpreadAnchor?.()){v.pendingViewportTransitionAnchor=null;return;}
      scheduleVirtualRender(app);
      const reader = app.els.reader;
      const point = active.domAnchor ? measureReaderPageAnchor(reader, app.els.content, active.domAnchor) : null;
      let result;
      if (point != null) {
        const delta = point - reader.getBoundingClientRect().top - active.domAnchor.viewportY;
        const target = clamp(reader.scrollTop + delta, 0, Math.max(0, reader.scrollHeight - reader.clientHeight));
        const applied = Math.abs(target - reader.scrollTop) > 0.5;
        if (applied) {
          markProgrammaticReaderScroll(app, { source:'viewport-transition', scrollTop:target });
          reader.scrollTop = target;
        }
        result = { applied, reason:'measured viewport anchor' };
      } else {
        result = restoreVirtualViewportAnchor(app, active.anchor, {
          source: 'viewport-transition',
          reason: String(reason || active.reason || 'viewport-transition'),
          explicit: true
        });
      }
      active.restoreCount = Math.max(0, Number(active.restoreCount) || 0) + 1;
      v.lastViewportTransitionAnchor = {
        pass: READER_VIEWPORT_TRANSITION_ANCHOR_PASS,
        phase: 'restore',
        reason: String(reason || active.reason || 'viewport-transition'),
        delayMs: delay,
        restoreCount: active.restoreCount,
        applied: result?.applied === true,
        resultReason: String(result?.reason || ''),
        rowId: active.anchor.rowId || '',
        rowIndex: Number.isFinite(Number(active.anchor.rowIndex)) ? Number(active.anchor.rowIndex) : -1,
        scrollTop: Math.round(Number(app?.els?.reader?.scrollTop) || 0),
        at: Date.now()
      };
      if (index === delays.length - 1) {
        v.pendingViewportTransitionAnchor = null;
        v.viewportTransitionTimers = [];
      }
    }, delay));
  return true;
}
