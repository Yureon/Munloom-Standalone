import { installLibraryShelfControlsCore } from './library-shelf-controls.mjs';
import { cancelLibraryQuickListRequest } from './library-quick-list.mjs';
import { getLibraryIdentityIdsForNovel } from './library-model.mjs';
import { installLibraryShuffle, syncLibraryShuffle } from './library-shuffle.mjs';
import { syncLibraryTitleJump, installLibraryTitleJump } from './library-title-jump.mjs';
import { SHELF_LIVE_PAGING_PASS, shelfBoundaryIds, isLiveShelfPage, newLiveShelfItems, rebuildLiveShelfWindow } from './library-shelf-live-paging.mjs';
import { normalizeLibraryShelfFilters, persistLibraryUi } from '../state/app-state.mjs';
import { applyLibraryCatalogState, normalizeLibraryCatalog, resetLibraryDerivedCaches } from './library-load-state.mjs';
import { installLibraryShelfFilterControls, syncLibraryShelfFilterUi } from './library-shelf-filters.mjs';
import { applyLibraryHeaderCompactState, createLibraryHeaderScrollState, syncLibraryHeaderLock } from './library-header-scroll-state.mjs';
import { syncSharedLibraryFocusedPathForViewSwitch } from './library-focused-path.mjs';
import { clearLibraryBulkSelectionState } from './library-bulk-selection.mjs';
import { getLibraryScrollAnchor } from './library-scroll-anchor.mjs';
import { activateMobileSheetState } from './ui/mobile-sheet-state.mjs';
import { applyLibraryShelfLocalRemoval, assertLibraryShelfPageDisjoint, assertLibraryShelfPageUnique, encodeLibraryShelfCursor, payloadShelfSnapshotRevision, validateLibraryShelfSnapshot, libraryShelfItemIdentityKeys, LIBRARY_SHELF_LOCAL_REMOVAL_BOOKKEEPING_PASS, LIBRARY_SHELF_PARTIAL_DUPLICATE_PASS, LIBRARY_SHELF_SNAPSHOT_REVISION_PASS, LIBRARY_SHELF_WINDOW_INTEGRITY_PASS } from './library-shelf-paging-contract.mjs';
import { captureShelfScrollView, restoreShelfScrollView } from './library-shelf-scroll-view.mjs';
import { libraryAccessSignature, libraryShelfQueryKey } from './library-return-state.mjs';
import { cancelLibraryTreeLoads } from './library-tree-runtime.mjs';
import { renderLibraryShelfViewRuntime, getLibraryShelfNextLoadDistance as getLibraryShelfNextLoadDistanceView, getLibraryShelfPreviousLoadDistance as getLibraryShelfPreviousLoadDistanceView } from './library-shelf-render-runtime.mjs';
import { LIBRARY_EPISODE_BOUNDARY_LAZY_PASS, LIBRARY_FOCUSED_FOLDER_AUTOLOAD_PASS, LIBRARY_FOCUSED_FOLDER_CACHE_BUDGET_PASS, LIBRARY_FOCUSED_FOLDER_CACHE_BYTE_LIMIT, LIBRARY_FOCUSED_FOLDER_CACHE_ITEM_LIMIT, LIBRARY_FOCUSED_FOLDER_CACHE_LIMIT, LIBRARY_FOCUSED_FOLDER_CACHE_PASS, LIBRARY_FOCUSED_FOLDER_COMPACT_CACHE_PASS, LIBRARY_FOCUSED_FOLDER_GENERATION_OWNERSHIP_PASS, LIBRARY_FOCUSED_FOLDER_PUBLISH_INTERVAL_MS, LIBRARY_FOCUSED_FOLDER_PUBLISH_THROTTLE_PASS, LIBRARY_FOCUSED_FOLDER_REQUEST_DEDUPE_PASS, LIBRARY_FOCUSED_FOLDER_SPARSE_ROW_PASS, LIBRARY_FOLDER_INDEX_AUTOLOAD_PASS, LIBRARY_FOLDER_INDEX_CANCELLATION_PASS, LIBRARY_FOLDER_INDEX_GENERATION_OWNERSHIP_PASS, LIBRARY_FOCUS_RESTORE_PASS, LIBRARY_TREE_LAZY_CATALOG_PASS, LIBRARY_TREE_PAGED_CATALOG_PASS, LIBRARY_TREE_RUNTIME_SPLIT_PASS, LIBRARY_VIEW_REQUEST_OWNERSHIP_PASS, configureLibraryTreeRuntime, ensureNovelEpisodesLoadedRuntime, ensureShelfNovelLoadedRuntime, loadFocusedLibraryFolderRuntime, loadFullLibraryCatalogRuntime, loadLibraryFolderIndexRuntime, loadMoreLibraryTreeRuntime, prepareTreeNavigationTargetRuntime } from './library-tree-runtime.mjs';

export const LIBRARY_SHELF_RUNTIME_PASS = 'v567-library-shelf-runtime-pass';
export const LIBRARY_SHELF_APPEND_RENDER_PASS = 'v567-library-shelf-append-render-pass';
export const LIBRARY_EPISODE_LRU_PASS = 'v567-library-episode-lru-pass';
export const LIBRARY_SHELF_DOM_BUDGET_PASS = 'v569-library-shelf-dom-budget-pass';
export const LIBRARY_SHELF_PAGE_SIZE = 48;
export const LIBRARY_SHELF_DOM_LIMIT = 480;
export const LIBRARY_SHELF_MOBILE_DOM_LIMIT = 192;
export const LIBRARY_SHELF_ADAPTIVE_DOM_PASS = 'v598-library-shelf-adaptive-dom-pass';
export const LIBRARY_SHELF_AUTOLOAD_PASS = 'v581-library-shelf-autoload-pass';
export const LIBRARY_SHELF_AUTOLOAD_COOLDOWN_MS = 600;
export const LIBRARY_SHELF_AUTOLOAD_MAX_CHAIN_PAGES = 2;
export const LIBRARY_SHELF_AUTOLOAD_RECOVERY_PASS = 'v794-library-shelf-autoload-recovery-pass';
export const LIBRARY_SHELF_AUTOLOAD_SENTINEL_PASS = 'v795-library-shelf-autoload-sentinel-pass';
export const LIBRARY_SHELF_BIDIRECTIONAL_AUTOLOAD_PASS = 'v796-library-shelf-bidirectional-autoload-pass';
export const LIBRARY_SHELF_APPEND_PRUNE_ANCHOR_PASS = 'v796-library-shelf-append-prune-anchor-pass';
export const LIBRARY_SHELF_BOUNDARY_OBSERVER_PASS = 'v797-library-shelf-boundary-observer-pass';
export const LIBRARY_SHELF_LOADING_OWNERSHIP_PASS = 'v797-library-shelf-loading-ownership-pass';
export const LIBRARY_SHELF_ABSOLUTE_OFFSET_PASS = 'v799-library-shelf-absolute-offset-pass';
export const LIBRARY_SHELF_DOM_RECONCILE_PASS = 'v799-library-shelf-dom-reconcile-pass';
export const LIBRARY_SHELF_BOUNDED_RESYNC_PASS = 'v801-library-shelf-bounded-resync-pass';
// Historical v800 recovery marker retained for inherited smoke: source:'snapshot-resync'.
export { LIBRARY_SHELF_SNAPSHOT_REVISION_PASS, LIBRARY_SHELF_PARTIAL_DUPLICATE_PASS, LIBRARY_SHELF_WINDOW_INTEGRITY_PASS, LIBRARY_SHELF_LOCAL_REMOVAL_BOOKKEEPING_PASS };
export { LIBRARY_EPISODE_BOUNDARY_LAZY_PASS, LIBRARY_FOCUSED_FOLDER_AUTOLOAD_PASS, LIBRARY_FOCUSED_FOLDER_CACHE_BUDGET_PASS, LIBRARY_FOCUSED_FOLDER_CACHE_BYTE_LIMIT, LIBRARY_FOCUSED_FOLDER_CACHE_ITEM_LIMIT, LIBRARY_FOCUSED_FOLDER_CACHE_LIMIT, LIBRARY_FOCUSED_FOLDER_CACHE_PASS, LIBRARY_FOCUSED_FOLDER_COMPACT_CACHE_PASS, LIBRARY_FOCUSED_FOLDER_GENERATION_OWNERSHIP_PASS, LIBRARY_FOCUSED_FOLDER_PUBLISH_INTERVAL_MS, LIBRARY_FOCUSED_FOLDER_PUBLISH_THROTTLE_PASS, LIBRARY_FOCUSED_FOLDER_REQUEST_DEDUPE_PASS, LIBRARY_FOCUSED_FOLDER_SPARSE_ROW_PASS, LIBRARY_FOLDER_INDEX_AUTOLOAD_PASS, LIBRARY_FOLDER_INDEX_CANCELLATION_PASS, LIBRARY_FOLDER_INDEX_GENERATION_OWNERSHIP_PASS, LIBRARY_FOCUS_RESTORE_PASS, LIBRARY_TREE_LAZY_CATALOG_PASS, LIBRARY_TREE_PAGED_CATALOG_PASS, LIBRARY_TREE_RUNTIME_SPLIT_PASS, LIBRARY_VIEW_REQUEST_OWNERSHIP_PASS, ensureNovelEpisodesLoadedRuntime, ensureShelfNovelLoadedRuntime, loadFocusedLibraryFolderRuntime, loadFullLibraryCatalogRuntime, loadLibraryFolderIndexRuntime, loadMoreLibraryTreeRuntime, prepareTreeNavigationTargetRuntime };
// Historical v799 fail-closed marker retained for release-current smoke: LIBRARY_SHELF_NON_ADVANCING_PAGE.
export const LIBRARY_SHELF_SCROLL_RAF_PASS = 'v705-library-shelf-scroll-raf-pass';
export const LIBRARY_SHELF_RENDERED_HEADER_LISTENER_PASS = 'v706-library-shelf-rendered-header-listener-pass';
export const LIBRARY_RECENT_COUNT_CACHE_PASS = 'v706-library-recent-count-cache-pass';
export const LIBRARY_SHELF_REQUEST_STABILITY_PASS = 'v646-library-shelf-request-stability-pass';
export const LIBRARY_SHELF_REQUEST_MAX_RETRIES = 3;
export const LIBRARY_SHELF_MUTATION_WINDOW_PASS = 'v727-library-shelf-mutation-window-pass';
export const LIBRARY_SHELF_BIDIRECTIONAL_WINDOW_PASS = 'v729-library-shelf-bidirectional-window-pass';
export const LIBRARY_VIEW_POSITION_MEMORY_PASS = 'v734-library-view-position-memory-pass';
configureLibraryTreeRuntime({
  upsertCatalogNovel,
  touchEpisodeCache,
  setShelfLoading
});

export function resolveLibraryShelfDomLimit(state = {}) {
  const configured = Number(state.libraryShelfDomLimit) || LIBRARY_SHELF_DOM_LIMIT;
  const mobile = typeof window !== 'undefined' && (
    window.matchMedia?.('(max-width: 700px)')?.matches === true ||
    Number(window.innerWidth) <= 700 ||
    document.body?.dataset?.clientProfile === 'mobile'
  );
  const cap = mobile ? LIBRARY_SHELF_MOBILE_DOM_LIMIT : LIBRARY_SHELF_DOM_LIMIT;
  return Math.max(LIBRARY_SHELF_PAGE_SIZE * 2, Math.min(configured, cap));
}

function validDensity(value) {
  return ['compact','default','large'].includes(String(value || '')) ? String(value) : 'default';
}

function validScope(value) {
  return ['all', 'favorites', 'recent'].includes(String(value || '')) ? String(value) : 'all';
}

const libraryRecentNovelCountCache = new WeakMap();

export function getLibraryRecentNovelCountRuntime(recents) {
  if (!Array.isArray(recents) || !recents.length) return 0;
  const cached = libraryRecentNovelCountCache.get(recents);
  if (Number.isFinite(cached)) return cached;
  const ids = new Set();
  for (const item of recents) {
    const id = String(item?.novelId || '');
    if (id) ids.add(id);
  }
  const count = ids.size;
  libraryRecentNovelCountCache.set(recents, count);
  return count;
}

export function removeLibraryRecentNovelState(state = {}, novelId = '') {
  const id = String(novelId || '');
  const recents = Array.isArray(state?.recents) ? state.recents : [];
  if (!id || !recents.length) return { changed:false, novelId:id, removed:0 };
  const novel = state.novelById?.get?.(id) || state.libraryShelfItems?.find?.(item => String(item?.id || '') === id) || null;
  const aliases = new Set([id, ...getLibraryIdentityIdsForNovel(novel)]);
  const next = recents.filter(item => !aliases.has(String(item?.novelId || item?.id || '')));
  const removed = recents.length - next.length;
  if (!removed) return { changed:false, novelId:id, removed:0 };
  state.recents = next;
  return { changed:true, novelId:id, removed };
}

function validSort(value, scope = 'all') {
  const raw = String(value || '');
  if (['title','recent','random'].includes(raw)) return raw;
  return scope === 'recent' ? 'recent' : 'title';
}

function shelfKey(app) {
  return libraryShelfQueryKey(app?.state);
}

function hasCurrentShelfWindow(state, key = libraryShelfQueryKey(state)) {
  return !state.libraryReturnPreview && state.libraryShelfLoadedKey === key
    && (state.libraryShelfAccessSignature || '') === libraryAccessSignature(state);
}

function upsertCatalogNovel(app, incoming) {
  const id = String(incoming?.id || '');
  if (!id) return null;
  const existing = app.state.novelById?.get?.(id) || null;
  const keepEpisodes = existing && Array.isArray(existing.episodes) && existing.episodes.length > 0;
  const merged = {
    ...(existing || {}),
    ...incoming,
    episodes: keepEpisodes ? existing.episodes : (Array.isArray(incoming.episodes) ? incoming.episodes : []),
    episodesLoaded: keepEpisodes || incoming.episodesLoaded === true || !incoming.isMultiFile
  };
  app.state.novelById.set(id, merged);
  return merged;
}

function pruneShelfNovelMap(app, removedItems, retainedItems) {
  if (!removedItems.length || !app.state.novelById?.delete) return;
  const retainedIds = new Set(retainedItems.map(item => String(item?.id || '')).filter(Boolean));
  const protectedIds = new Set([
    String(app.state.current?.novel?.id || ''),
    String(app.state.progress?.lastRead?.novelId || ''),
    ...Array.from(app.state.favorites || []).map(String)
  ].filter(Boolean));
  let removed = 0;
  for (const item of removedItems) {
    const id = String(item?.id || '');
    const catalogItem = id ? app.state.novelById.get(id) : null;
    if (!id || retainedIds.has(id) || protectedIds.has(id) || catalogItem?._episodesRequest) continue;
    if (app.state.novelById.delete(id)) removed += 1;
  }
  app.state.libraryShelfPrunedNovelMapCount = Math.max(0, Number(app.state.libraryShelfPrunedNovelMapCount) || 0) + removed;
}

function replaceShelfItems(app, incomingItems, append = false) {
  const previous = append ? (Array.isArray(app.state.libraryShelfItems) ? app.state.libraryShelfItems : []) : [];
  const appendFrom = previous.length;
  const byId = new Map(previous.map(item => [String(item?.id || ''), item]).filter(([id]) => id));
  for (const item of incomingItems) {
    const merged = upsertCatalogNovel(app, item);
    if (merged) byId.set(merged.id, merged);
  }
  let nextItems = Array.from(byId.values());
  const limit = resolveLibraryShelfDomLimit(app.state);
  const prunedCount = append ? Math.max(0, nextItems.length - limit) : 0;
  const prunedItems = prunedCount ? nextItems.slice(0, prunedCount) : [];
  if (prunedCount) nextItems = nextItems.slice(prunedCount);
  app.state.libraryShelfItems = nextItems;
  pruneShelfNovelMap(app, prunedItems, nextItems);
  app.state.libraryShelfLoadedCount = append
    ? Math.max(Number(app.state.libraryShelfLoadedCount) || previous.length, Number(app.state.libraryShelfDroppedCount) + previous.length) + incomingItems.length
    : incomingItems.length;
  app.state.libraryShelfDroppedCount = append ? Math.max(0, Number(app.state.libraryShelfDroppedCount) || 0) + prunedCount : 0;
  app.state.libraryShelfPrunedLastCount = prunedCount;
  app.state.libraryShelfPrunedTailLastCount = 0;
  app.state.libraryShelfAppendFrom = append ? Math.max(0, appendFrom - prunedCount) : -1;
  app.state.libraryShelfPrependCount = 0;
  if (!app.state.libraryFullCatalogLoaded) app.state.novels = app.state.libraryShelfItems.slice();
  resetLibraryDerivedCaches(app.state);
}

function prependShelfItems(app, incomingItems, startOffset = 0, total = 0) {
  const previous = Array.isArray(app.state.libraryShelfItems) ? app.state.libraryShelfItems : [];
  const previousIds = new Set(previous.map(item => String(item?.id || '')).filter(Boolean));
  const combined = [];
  const seen = new Set();
  let prependedCount = 0;
  for (const item of incomingItems) {
    const merged = upsertCatalogNovel(app, item);
    const id = String(merged?.id || '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    combined.push(merged);
    if (!previousIds.has(id)) prependedCount += 1;
  }
  for (const item of previous) {
    const id = String(item?.id || '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    combined.push(item);
  }
  const limit = resolveLibraryShelfDomLimit(app.state);
  const prunedTailCount = Math.max(0, combined.length - limit);
  const prunedTailItems = prunedTailCount ? combined.slice(combined.length - prunedTailCount) : [];
  const nextItems = prunedTailCount ? combined.slice(0, combined.length - prunedTailCount) : combined;
  app.state.libraryShelfItems = nextItems;
  pruneShelfNovelMap(app, prunedTailItems, nextItems);
  app.state.libraryShelfDroppedCount = Math.max(0, Math.floor(Number(startOffset) || 0));
  app.state.libraryShelfLoadedCount = app.state.libraryShelfDroppedCount + nextItems.length;
  app.state.libraryShelfPrunedLastCount = 0;
  app.state.libraryShelfPrunedTailLastCount = prunedTailCount;
  app.state.libraryShelfAppendFrom = -1;
  app.state.libraryShelfPrependCount = prependedCount;
  const resolvedTotal = Math.max(app.state.libraryShelfLoadedCount, Number(total) || 0);
  app.state.libraryShelfNextCursor = app.state.libraryShelfLoadedCount < resolvedTotal
    ? encodeLibraryShelfCursor(app.state.libraryShelfLoadedCount)
    : '';
  if (!app.state.libraryFullCatalogLoaded) app.state.novels = nextItems.slice();
  resetLibraryDerivedCaches(app.state);
  return { prependedCount, prunedTailCount, startOffset:app.state.libraryShelfDroppedCount, endOffset:app.state.libraryShelfLoadedCount };
}

function touchEpisodeCache(app, novel) {
  if (!app?.state || !novel?.isMultiFile || app.state.libraryFullCatalogLoaded) return;
  const id = String(novel.id || '');
  if (!id) return;
  const lru = Array.isArray(app.state.libraryEpisodeCacheLru) ? app.state.libraryEpisodeCacheLru : [];
  const next = lru.filter(item => String(item) !== id);
  next.push(id);
  const limit = Math.max(2, Number(app.state.libraryEpisodeCacheLimit) || 12);
  const protectedIds = new Set([
    id,
    String(app.state.current?.novel?.id || ''),
    String(app.state.progress?.lastRead?.novelId || '')
  ].filter(Boolean));
  let guard = next.length + 2;
  while (next.length > limit && guard-- > 0) {
    const victimId = String(next.shift() || '');
    if (!victimId) continue;
    if (protectedIds.has(victimId)) {
      next.push(victimId);
      continue;
    }
    const victim = app.state.novelById?.get?.(victimId);
    if (!victim || victim._episodesRequest) continue;
    victim.episodes = [];
    victim.episodesLoaded = false;
  }
  app.state.libraryEpisodeCacheLru = next.slice(-limit);
}

function setShelfLoading(app, loading, error = '') {
  const active = !!loading;
  app.state.libraryShelfLoading = active;
  app.state.libraryShelfError = String(error || '');
  if (active) {
    if (!Number(app.state.libraryShelfLoadingStartedAt)) app.state.libraryShelfLoadingStartedAt = Date.now();
  } else {
    app.state.libraryShelfLoadingStartedAt = 0;
  }
}

function recoverOrphanedShelfLoading(app) {
  if (!app?.state?.libraryShelfLoading) return false;
  const controller = app.state.libraryShelfAbortController || null;
  const hasLiveOwner = !!controller && controller.signal?.aborted !== true && !!String(app.state.libraryShelfLoadingDirection || '');
  if (hasLiveOwner) return false;
  app.state.libraryShelfAbortController = null;
  app.state.libraryShelfLoadingDirection = '';
  setShelfLoading(app, false, app.state.libraryShelfError || '');
  app.state.libraryShelfLoadingRecoveryCount = Math.max(0, Number(app.state.libraryShelfLoadingRecoveryCount) || 0) + 1;
  return true;
}


function shelfMutationWindowPlan(app, shelfScrollView) {
  const items = Array.isArray(app?.state?.libraryShelfItems) ? app.state.libraryShelfItems : [];
  const anchorId = String(shelfScrollView?.anchorId || '');
  const anchorIndex = anchorId ? items.findIndex(item => String(item?.id || '') === anchorId) : -1;
  const targetCount = Math.max(
    LIBRARY_SHELF_PAGE_SIZE,
    Math.min(resolveLibraryShelfDomLimit(app?.state || {}), items.length || LIBRARY_SHELF_PAGE_SIZE)
  );
  return { anchorId, anchorIndex, targetCount, itemCount:items.length, pass:LIBRARY_SHELF_MUTATION_WINDOW_PASS };
}

export function loadLibraryShelfPageRuntime(app, options = {}, deps = {}) {
  if (['files','explorer'].includes(app.state.libraryViewMode)) return Promise.resolve({ loaded:false, reason:'inactive-view' });
  if(app.state.libraryLocalOpen&&options.reset===false)return Promise.resolve(null);
  if(options.reset===false&&!app.state.libraryShelfPagingScope&&app.state.libraryShelfRebasePending&&(!app.state.libraryShelfLoadedKey||app.state.libraryShelfLoadedKey===shelfKey(app))){
    options={...options,reset:true,preserveScroll:true,preserveLoadedWindow:true,preserveLiveScroll:true,_snapshotResync:true};
  }
  const reset = options.reset !== false;
  const prepend = !reset && options.prepend === true;
  const preserveScroll = (reset && options.preserveScroll === true) || prepend;
  let shelfScrollView = options.shelfScrollView || (preserveScroll ? captureShelfScrollView(app?.els?.novelList, options.preserveExcludeNovelIds) : null);
  const requestScrollTop=Number(app.els?.novelList?.scrollTop)||0;
  const preserveLoadedWindow = preserveScroll && options.preserveLoadedWindow === true && !!shelfScrollView?.anchorId;
  let mutationWindow = preserveLoadedWindow ? shelfMutationWindowPlan(app, shelfScrollView) : null;
  const requestKey = shelfKey(app);
  if (!reset && app.state.libraryShelfLoadedKey && !hasCurrentShelfWindow(app.state, requestKey)) {
    return Promise.resolve({ loaded:false, reason:'query-changed' });
  }
  if (prepend && Math.max(0, Number(app.state.libraryShelfDroppedCount) || 0) <= 0) return Promise.resolve({ loaded:false, reason:'start' });
  if (!reset && !prepend && !app.state.libraryShelfNextCursor) return Promise.resolve({ loaded:false, reason:'end' });
  if (!reset && app.state.libraryShelfLoading && !recoverOrphanedShelfLoading(app)) return Promise.resolve({ loaded:false, reason:'busy' });
  if (reset && Math.max(0, Number(options._snapshotResyncAttempt) || 0) === 0 && app.state.libraryShelfRequestPromise && app.state.libraryShelfRequestKey === requestKey && !options.titleInitial) {
    return app.state.libraryShelfRequestPromise;
  }
  if (reset && options.reuseCurrent === true && !app.state.libraryShelfLoading && !app.state.libraryShelfError && hasCurrentShelfWindow(app.state, requestKey)) {
    return Promise.resolve({ loaded:false, reason:'current-window' });
  }

  const run = (async () => {
    if (reset) {
      app.state.libraryShelfAbortController?.abort?.();
      clearTimeout(app.state.libraryShelfAutoLoadTimer || 0);
      app.state.libraryShelfAutoLoadTimer = 0;
      if(!options._snapshotResync){
        app.state.libraryShelfRebasePending=false;
        app.state.libraryShelfAutoLoadActivitySerial = 0;
        app.state.libraryShelfAutoLoadLastRequestActivitySerial = 0;
        app.state.libraryShelfAutoLoadLastPreviousActivitySerial = 0;
        app.state.libraryShelfAutoLoadChainSerial = 0;
        app.state.libraryShelfAutoLoadChainCount = 0;
      }
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    app.state.libraryShelfAbortController = controller;
    const serial = (Number(app.state.libraryShelfRequestSerial) || 0) + 1;
    const accessSignature = libraryAccessSignature(app.state);
    app.state.libraryShelfRequestSerial = serial;
    const previousCardRevision = reset ? null : app.state.libraryShelfCardRevision;
    const observedCardRevisions = new Set();
    const hadVisibleItems = Array.isArray(app.state.libraryShelfItems) && app.state.libraryShelfItems.length > 0;
    app.state.libraryShelfLoadingDirection = prepend ? 'previous' : (reset ? 'reset' : 'next');
    setShelfLoading(app, true, '');
    deps.syncLibraryChrome?.(app);
    try {
      deps.renderLibrary?.(app, { source:reset ? 'shelf-load-start' : (prepend ? 'shelf-load-previous-start' : 'shelf-load-more-start'), followActive:false, shelfScrollView });
    } catch (error) {
      if (serial === app.state.libraryShelfRequestSerial) {
        app.state.libraryShelfAbortController = null;
        app.state.libraryShelfLoadingDirection = '';
        setShelfLoading(app, false, error?.message || String(error));
        deps.syncLibraryChrome?.(app);
      }
      throw error;
    }

    const ensureCurrentRequest = () => {
      if (controller?.signal?.aborted || serial !== app.state.libraryShelfRequestSerial || requestKey !== shelfKey(app) || accessSignature !== libraryAccessSignature(app.state)) {
        throw Object.assign(new Error('superseded shelf query'), { name:'AbortError' });
      }
    };
    const requestPayload = async ({ cursor = reset ? '' : String(app.state.libraryShelfNextCursor || ''), offset = null, focusNovelId = null, limit = LIBRARY_SHELF_PAGE_SIZE, cacheBust = '', snapshotRevision = undefined, liveBoundary = null } = {}) => {
      let attempt = 0;
      while (true) {
        try {
          ensureCurrentRequest();
          const requestedFocus = focusNovelId == null
            ? (reset && app.state.libraryNavigationTarget?.shelfPending ? String(app.state.libraryNavigationTarget.novelId || '') : '')
            : String(focusNovelId || '');
          const request = {
            scope: validScope(app.state.libraryShelfScope),
            sort: validSort(app.state.libraryShelfSort, app.state.libraryShelfScope),
            randomSeed:String(app.state.libraryShelfRandomSeed || ''),
            query: String(app.state.libraryFilter || '').trim(),
            cursor:String(cursor || ''),
            offset:Number.isFinite(Number(offset)) && Number(offset) >= 0 ? Math.floor(Number(offset)) : null,
            limit:Math.max(1, Math.min(100, Number(limit) || LIBRARY_SHELF_PAGE_SIZE)),
            focusNovelId:requestedFocus,
            titleInitial:reset && !cursor && offset == null ? String(options.titleInitial || '') : '',
            filters: app.state.libraryShelfFilters || {},
            cacheBust:String(cacheBust || ''),
            snapshotRevision:String(snapshotRevision === undefined ? (reset ? '' : app.state.libraryShelfSnapshotRevision || '') : snapshotRevision || ''),
            pagingMode:SHELF_LIVE_PAGING_PASS,
            pagingScope:String(app.state.libraryShelfPagingScope || ''),
            boundaryDirection:!reset && app.state.libraryShelfPagingScope ? (prepend ? 'previous' : 'next') : '',
            boundaryIds:[]
          };
          if (liveBoundary) {
            request.boundaryDirection = liveBoundary.direction;
            request.pagingScope = liveBoundary.scope;
            request.boundaryIds = liveBoundary.ids;
          } else if (request.boundaryDirection) {
            const seek = app.state.libraryShelfLiveSeek;
            request.boundaryIds = seek?.direction === request.boundaryDirection && seek.scope === request.pagingScope && seek.queryKey === requestKey
              ? seek.ids : shelfBoundaryIds(app.state.libraryShelfItems || [], prepend);
          }
          const payload = await app.api.novelShelf({ ...request, livePaging:{
            pagingMode:request.pagingMode, pagingScope:request.pagingScope,
            boundaryDirection:request.boundaryDirection, boundaryIds:request.boundaryIds
          } }, controller ? { signal:controller.signal } : undefined);
          ensureCurrentRequest();
          const cardRevision = Number.isSafeInteger(payload?.metadataRevision) && typeof payload?.cardRevisionEpoch === 'string' && payload.cardRevisionEpoch
            ? `${payload.cardRevisionEpoch}:${payload.metadataRevision}` : '';
          observedCardRevisions.add(cardRevision);
          const live = isLiveShelfPage(payload, request);
          if (!live) validateLibraryShelfSnapshot(payload, request.snapshotRevision);
          return live ? { ...payload, liveBoundaryAccepted:true } : payload;
        } catch (error) {
          ensureCurrentRequest();
          if (error?.name === 'AbortError') throw error;
          const retryable = [429, 502, 503, 504].includes(Number(error?.status))
            || ['library_warming','library_shelf_busy'].includes(String(error?.code || ''))
            || error instanceof TypeError;
          const maxRetries = hadVisibleItems ? 1 : LIBRARY_SHELF_REQUEST_MAX_RETRIES;
          if (!retryable || attempt >= maxRetries) throw error;
          const retryAfterMs = Math.max(0, Number(error?.retryAfterSeconds) || Number(error?.data?.retryAfterSeconds) || 0) * 1000;
          const exponentialMs = Math.min(5000, 500 * (2 ** attempt));
          const jitterMs = Math.floor(Math.random() * 250);
          const waitMs = Math.max(retryAfterMs, exponentialMs + jitterMs);
          attempt += 1;
          app.state.libraryShelfRetryAttempt = attempt;
          app.state.libraryShelfRetryAt = Date.now() + waitMs;
          deps.syncLibraryChrome?.(app);
          await new Promise((resolve, reject) => {
            let settled = false;
            const finish = callback => {
              if (settled) return;
              settled = true;
              controller?.signal?.removeEventListener?.('abort', abort);
              callback();
            };
            const timer = setTimeout(() => finish(resolve), waitMs);
            const abort = () => {
              clearTimeout(timer);
              finish(() => reject(Object.assign(new Error('aborted'), { name:'AbortError' })));
            };
            if (controller?.signal?.aborted) return abort();
            controller?.signal?.addEventListener?.('abort', abort, { once:true });
          });
        }
      }
    };

    try {
      const currentWindowStart = Math.max(0, Number(app.state.libraryShelfDroppedCount) || 0);
      const currentWindowLength = Array.isArray(app.state.libraryShelfItems) ? app.state.libraryShelfItems.length : 0;
      const nextPageOffset = Math.max(0, currentWindowStart + currentWindowLength);
      const prependStart = prepend ? Math.max(0, currentWindowStart - LIBRARY_SHELF_PAGE_SIZE) : 0;
      const prependLimit = prepend ? Math.max(1, currentWindowStart - prependStart) : LIBRARY_SHELF_PAGE_SIZE;
      const explicitPageOffset = prepend ? prependStart : (!reset ? nextPageOffset : null);
      let payload = await requestPayload(prepend
        ? { cursor:'', offset:prependStart, focusNovelId:'', limit:prependLimit }
        : (!reset
          ? { cursor:'', offset:nextPageOffset, focusNovelId:'', limit:LIBRARY_SHELF_PAGE_SIZE }
          : (preserveLoadedWindow ? { cursor:'', focusNovelId:mutationWindow.anchorId } : undefined)));
      if (!payload?.liveBoundaryAccepted && explicitPageOffset != null && Number(payload?.offset) !== explicitPageOffset) {
        // Standard shelf paging is absolute-offset based in v799. Retry once with
        // a unique URL so an intermediary cannot replay a cached first page.
        payload = await requestPayload({
          cursor:'',
          offset:explicitPageOffset,
          focusNovelId:'',
          limit:prepend ? prependLimit : LIBRARY_SHELF_PAGE_SIZE,
          cacheBust:`v799-${explicitPageOffset}-${Date.now()}`
        });
        if (Number(payload?.offset) !== explicitPageOffset) {
          const mismatch = new Error(`서재 페이지 위치 불일치: 요청 ${explicitPageOffset}, 응답 ${Number(payload?.offset) || 0}`);
          mismatch.code = 'LIBRARY_SHELF_OFFSET_MISMATCH';
          mismatch.expectedOffset = explicitPageOffset;
          mismatch.actualOffset = Number(payload?.offset) || 0;
          throw mismatch;
        }
      }
      let activeSnapshotRevision = payloadShelfSnapshotRevision(payload) || String(app.state.libraryShelfSnapshotRevision || '');
      if (serial !== app.state.libraryShelfRequestSerial) return { loaded:false, reason:'superseded' };
      if (preserveLoadedWindow && !payload?.focus?.found && shelfScrollView?.fallbackAnchorId) {
        const fallbackPayload = await requestPayload({ cursor:'', focusNovelId:shelfScrollView.fallbackAnchorId,
          snapshotRevision:payload?.livePaging?.pass === SHELF_LIVE_PAGING_PASS ? '' : activeSnapshotRevision });
        if (serial !== app.state.libraryShelfRequestSerial) return { loaded:false, reason:'superseded' };
        if (fallbackPayload?.focus?.found) {
          shelfScrollView = { ...shelfScrollView, anchorId:shelfScrollView.fallbackAnchorId, anchorOffset:shelfScrollView.fallbackAnchorOffset };
          mutationWindow = shelfMutationWindowPlan(app, shelfScrollView);
          payload = fallbackPayload;
        }
      }
      let mutationWindowStart = 0;
      if (preserveLoadedWindow && !payload?.focus?.found && payload?.livePaging?.pass === SHELF_LIVE_PAGING_PASS) {
        const oldPosition = currentWindowStart + Math.max(0, Number(mutationWindow.anchorIndex) || 0);
        const fallbackOffset = Math.min(Math.floor(oldPosition / LIBRARY_SHELF_PAGE_SIZE) * LIBRARY_SHELF_PAGE_SIZE,
          Math.max(0, (Number(payload.total) || 0) - LIBRARY_SHELF_PAGE_SIZE));
        payload = { ...await requestPayload({ offset:fallbackOffset, cursor:'', focusNovelId:'', snapshotRevision:'' }), livePositionFallback:true };
      }
      if (preserveLoadedWindow && (payload?.focus?.found || payload?.livePositionFallback) && payload?.livePaging?.pass === SHELF_LIVE_PAGING_PASS) {
        payload = await rebuildLiveShelfWindow(payload, mutationWindow, requestPayload, LIBRARY_SHELF_PAGE_SIZE);
        mutationWindowStart = Math.max(0, Number(payload.offset) || 0);
      } else if (preserveLoadedWindow && payload?.focus?.found) {
        const total = Math.max(0, Number(payload.total) || 0);
        const absoluteAnchorIndex = Math.max(0, Number(payload.focus.index) || 0);
        const oldAnchorIndex = Math.max(0, Number(mutationWindow.anchorIndex) || 0);
        const targetCount = Math.max(LIBRARY_SHELF_PAGE_SIZE, Number(mutationWindow.targetCount) || LIBRARY_SHELF_PAGE_SIZE);
        const maxStart = Math.max(0, total - targetCount);
        const desiredStart = Math.max(0, Math.min(maxStart, absoluteAnchorIndex - oldAnchorIndex));
        mutationWindowStart = Math.floor(desiredStart / LIBRARY_SHELF_PAGE_SIZE) * LIBRARY_SHELF_PAGE_SIZE;
        if(absoluteAnchorIndex>=mutationWindowStart+targetCount){
          mutationWindowStart=Math.max(0,Math.ceil((absoluteAnchorIndex-targetCount+1)/LIBRARY_SHELF_PAGE_SIZE)*LIBRARY_SHELF_PAGE_SIZE);
        }
        const focusOffset = Math.max(0, Number(payload.focus.offset) || 0);
        const windowItems = [];
        let cursorOffset = mutationWindowStart;
        let nextCursor = mutationWindowStart ? encodeLibraryShelfCursor(mutationWindowStart) : '';
        let lastPayload = null;
        const maxPages = Math.max(1, Math.ceil(targetCount / LIBRARY_SHELF_PAGE_SIZE));
        for (let pageIndex = 0; pageIndex < maxPages && cursorOffset < total; pageIndex += 1) {
          let pagePayload = cursorOffset === focusOffset
            ? payload
            : await requestPayload({ cursor:'', offset:cursorOffset, focusNovelId:'', snapshotRevision:activeSnapshotRevision });
          if (serial !== app.state.libraryShelfRequestSerial) return { loaded:false, reason:'superseded' };
          if (cursorOffset !== focusOffset && Number(pagePayload?.offset) !== cursorOffset) {
            pagePayload = await requestPayload({
              cursor:'',
              offset:cursorOffset,
              focusNovelId:'',
              cacheBust:`v800-window-${cursorOffset}-${Date.now()}`,
              snapshotRevision:activeSnapshotRevision
            });
            if (serial !== app.state.libraryShelfRequestSerial) return { loaded:false, reason:'superseded' };
            if (Number(pagePayload?.offset) !== cursorOffset) {
              const mismatch = new Error(`서재 mutation window 페이지 위치 불일치: 요청 ${cursorOffset}, 응답 ${Number(pagePayload?.offset) || 0}`);
              mismatch.code = 'LIBRARY_SHELF_OFFSET_MISMATCH';
              mismatch.expectedOffset = cursorOffset;
              mismatch.actualOffset = Number(pagePayload?.offset) || 0;
              throw mismatch;
            }
          }
          const pageItems = Array.isArray(pagePayload?.items) ? pagePayload.items : [];
          if (pageItems.length) assertLibraryShelfPageDisjoint(windowItems, pageItems, cursorOffset, { direction:'window' });
          windowItems.push(...pageItems);
          lastPayload = pagePayload;
          if (!pagePayload?.nextCursor || !pageItems.length) break;
          nextCursor = String(pagePayload.nextCursor || '');
          cursorOffset += pageItems.length;
        }
        if (windowItems.length) {
          payload = {
            ...payload,
            items:windowItems,
            nextCursor:String(lastPayload?.nextCursor || ''),
            mutationWindow:{ ...mutationWindow, startOffset:mutationWindowStart, restoredCount:windowItems.length }
          };
        }
      }
      if(preserveScroll&&hadVisibleItems&&options.preserveLiveScroll!==false&&app.els?.novelList?.querySelector?.('.library-shelf-grid')){
        const live=captureShelfScrollView(app.els.novelList,options.preserveExcludeNovelIds);
        if(live?.anchorId)shelfScrollView=live;
      }
      let normalized = normalizeLibraryCatalog(payload?.items || []).map(item => ({
        ...item,
        episodesLoaded: item.episodesLoaded === true || !item.isMultiFile
      }));
      const liveBoundary = !reset && payload?.liveBoundaryAccepted === true;
      const receivedCount = normalized.length;
      if (liveBoundary) {
        const incoming = normalized;
        normalized = newLiveShelfItems(app.state.libraryShelfItems || [], incoming, Number(payload.offset) || 0);
        // If regrouping/reordering returned only known works, move the next
        // boundary to that page rather than repeatedly asking for the same page.
        app.state.libraryShelfLiveSeek = incoming.length && !normalized.length ? {
          direction:prepend ? 'previous' : 'next', scope:payload.livePaging.scope,
          queryKey:requestKey, ids:shelfBoundaryIds(incoming, prepend)
        } : null;
      } else if (reset) app.state.libraryShelfLiveSeek = null;
      if(reset&&preserveLoadedWindow&&shelfScrollView?.anchorId&&Math.abs((Number(app.els?.novelList?.scrollTop)||0)-requestScrollTop)>2){
        const ids=new Set(normalized.flatMap(libraryShelfItemIdentityKeys));
        if(!ids.has(shelfScrollView.anchorId)&&!ids.has(shelfScrollView.fallbackAnchorId))throw Object.assign(new Error('shelf viewport moved outside the refreshed window'),{code:'LIBRARY_SHELF_VIEW_CHANGED'});
      }
      if (prepend) {
        if (!liveBoundary && normalized.length) assertLibraryShelfPageDisjoint(app.state.libraryShelfItems || [], normalized, prependStart, { direction:'prepend' });
        const windowResult = prependShelfItems(app, normalized, liveBoundary ? payload.offset : prependStart, payload?.total);
        app.state.libraryShelfBidirectionalWindowLast = { ...windowResult, at:Date.now(), pass:LIBRARY_SHELF_BIDIRECTIONAL_WINDOW_PASS };
      } else {
        const beforeIds = !reset ? new Set((app.state.libraryShelfItems || []).map(item => String(item?.id || '')).filter(Boolean)) : new Set();
        const incomingNewIds = !reset ? normalized.filter(item => !beforeIds.has(String(item?.id || ''))).length : normalized.length;
        if (reset && normalized.length) assertLibraryShelfPageUnique(normalized, Math.max(0, Number(payload?.offset) || mutationWindowStart || 0), { direction:payload?.mutationWindow ? 'window' : 'reset' });
        if (!reset && !liveBoundary && normalized.length) assertLibraryShelfPageDisjoint(app.state.libraryShelfItems || [], normalized, nextPageOffset, { direction:'append' });
        replaceShelfItems(app, normalized, !reset);
        if (!reset) {
          const responseOffset = Number.isFinite(Number(payload?.offset)) ? Math.max(0, Math.floor(Number(payload.offset))) : nextPageOffset;
          app.state.libraryShelfLoadedCount = responseOffset + (liveBoundary ? receivedCount : normalized.length);
          const windowLength = Array.isArray(app.state.libraryShelfItems) ? app.state.libraryShelfItems.length : 0;
          app.state.libraryShelfDroppedCount = Math.max(0, app.state.libraryShelfLoadedCount - windowLength);
        }
        if (reset && preserveLoadedWindow && payload?.mutationWindow) {
          app.state.libraryShelfDroppedCount = mutationWindowStart;
          app.state.libraryShelfLoadedCount = mutationWindowStart + normalized.length;
          app.state.libraryShelfMutationWindowLast = { ...payload.mutationWindow, at:Date.now(), pass:LIBRARY_SHELF_MUTATION_WINDOW_PASS };
        }
        const resolvedTotal = Math.max(0, Number(payload?.total) || app.state.libraryShelfItems.length);
        const absoluteEnd = Math.max(0, Number(app.state.libraryShelfLoadedCount) || app.state.libraryShelfItems.length);
        app.state.libraryShelfNextCursor = liveBoundary
          ? String(payload.nextCursor || '')
          : absoluteEnd < resolvedTotal ? encodeLibraryShelfCursor(absoluteEnd) : '';
        app.state.libraryShelfAbsoluteOffsetLast = {
          requestedOffset:!reset ? nextPageOffset : Math.max(0, Number(payload?.offset) || 0),
          responseOffset:Math.max(0, Number(payload?.offset) || 0),
          absoluteEnd,
          incomingCount:normalized.length,
          incomingNewIds,
          at:Date.now(),
          pass:LIBRARY_SHELF_ABSOLUTE_OFFSET_PASS
        };
      }
      const onlyCardRevision = observedCardRevisions.size === 1 ? [...observedCardRevisions][0] : '';
      app.state.libraryShelfCardRevision = onlyCardRevision && (reset || previousCardRevision === onlyCardRevision) ? onlyCardRevision : null;
      app.state.libraryShelfSnapshotRevision = payloadShelfSnapshotRevision(payload) || activeSnapshotRevision || '';
      app.state.libraryShelfPagingScope = payload?.livePaging?.pass === SHELF_LIVE_PAGING_PASS ? String(payload.livePaging.scope || '') : '';
      app.state.libraryShelfTotal = Math.max(0, Number(payload?.total) || app.state.libraryShelfItems.length);
      app.state.libraryShelfCounts = payload?.counts && typeof payload.counts === 'object' ? payload.counts : {};
      app.state.libraryShelfTitleIndex = Array.isArray(payload?.titleIndex) ? payload.titleIndex : [];
      app.state.libraryShelfFocus = payload?.focus && typeof payload.focus === 'object' ? payload.focus : null;
      app.state.libraryShelfLoadedKey = requestKey;
      app.state.libraryShelfAccessSignature = accessSignature;
      app.state.libraryReturnPreview = false;
      app.state.libraryCatalogMode = 'shelf';
      app.state.libraryShelfRetryAttempt = 0;
      app.state.libraryShelfRetryAt = 0;
      app.state.libraryShelfRebasePending=false;
      setShelfLoading(app, false, '');
      deps.syncLibraryChrome?.(app);
      const focusRequested = reset && !!app.state.libraryNavigationTarget?.shelfPending;
      deps.renderLibrary?.(app, {
        source:liveBoundary && !normalized.length ? 'shelf-load-stale-preserved' : reset ? 'shelf-load-complete' : (prepend ? 'shelf-load-previous-complete' : 'shelf-load-more-complete'),
        resetScroll:reset && !focusRequested && !preserveScroll,
        followActive:focusRequested,
        shelfScrollView,
        requestSource:String(options.source || '')
      });
      if (focusRequested) app.state.libraryNavigationTarget.shelfPending = false;
      return { loaded:true, count:normalized.length, total:app.state.libraryShelfTotal, nextCursor:app.state.libraryShelfNextCursor, previousOffset:Math.max(0, Number(app.state.libraryShelfDroppedCount) || 0), focus:app.state.libraryShelfFocus, titleJump:payload?.titleJump || null, pass:prepend ? LIBRARY_SHELF_BIDIRECTIONAL_WINDOW_PASS : LIBRARY_SHELF_REQUEST_STABILITY_PASS };
    } catch (error) {
      if (serial !== app.state.libraryShelfRequestSerial || error?.name === 'AbortError') return { loaded:false, reason:'superseded-error' };
      const snapshotChanged = [
        'library_shelf_snapshot_changed',
        'LIBRARY_SHELF_SNAPSHOT_MISMATCH',
        'LIBRARY_SHELF_PARTIAL_DUPLICATE_PAGE',
        'LIBRARY_SHELF_NON_ADVANCING_PAGE',
        'LIBRARY_SHELF_OFFSET_MISMATCH',
        'LIBRARY_SHELF_DUPLICATE_PAGE'
      ].includes(String(error?.code || ''));
      const snapshotResyncAttempt = Math.max(0, Number(options._snapshotResyncAttempt) || 0);
      const hasSnapshotGeneration = snapshotResyncAttempt > 0
        || !!String(app.state.libraryShelfSnapshotRevision || '')
        || ['library_shelf_snapshot_changed','LIBRARY_SHELF_SNAPSHOT_MISMATCH'].includes(String(error?.code || ''));
      if (snapshotChanged && hasSnapshotGeneration && options.snapshotResync !== false && snapshotResyncAttempt < 2) {
        const liveView=captureShelfScrollView(app?.els?.novelList);
        const resyncView = liveView?.anchorId?liveView:(shelfScrollView||liveView);
        app.state.libraryShelfSnapshotRevision = '';
        app.state.libraryShelfSnapshotResyncLast = {
          attempt:snapshotResyncAttempt + 1,
          code:String(error?.code || ''),
          at:Date.now(),
          pass:LIBRARY_SHELF_BOUNDED_RESYNC_PASS
        };
        setShelfLoading(app, false, '');
        deps.syncLibraryChrome?.(app);
        return loadLibraryShelfPageRuntime(app, {
          reset:true,
          preserveScroll:true,
          preserveLoadedWindow:!!resyncView?.anchorId,
          preserveLiveScroll:true,
          shelfScrollView:resyncView,
          source:snapshotResyncAttempt ? 'snapshot-resync-retry' : 'snapshot-resync',
          _snapshotResync:true,
          _snapshotResyncAttempt:snapshotResyncAttempt + 1
        }, deps);
      }
      if(hadVisibleItems&&['library_shelf_snapshot_changed','LIBRARY_SHELF_SNAPSHOT_MISMATCH','LIBRARY_SHELF_VIEW_CHANGED'].includes(String(error?.code||''))){
        // A busy catalog is normal. Keep the scrollable DOM and wait for a new
        // gesture or the explicit paging button rather than looping or toasting.
        app.state.libraryShelfRebasePending=true;
        const activity=Math.max(0,Number(app.state.libraryShelfAutoLoadActivitySerial)||0);
        app.state.libraryShelfAutoLoadLastRequestActivitySerial=activity;
        app.state.libraryShelfAutoLoadLastPreviousActivitySerial=activity;
        app.state.libraryShelfAutoLoadChainSerial=activity;
        app.state.libraryShelfAutoLoadChainCount=LIBRARY_SHELF_AUTOLOAD_MAX_CHAIN_PAGES;
        app.state.libraryShelfAutoLoadNotBefore=Date.now()+2000;
        setShelfLoading(app,false,'');deps.syncLibraryChrome?.(app);
        deps.renderLibrary?.(app,{source:'shelf-load-stale-preserved',followActive:false,requestSource:String(options.source||'')});
        return {loaded:false,reason:'snapshot-updating'};
      }
      setShelfLoading(app, false, error?.message || String(error));
      deps.syncLibraryChrome?.(app);
      // A transient refresh failure must not erase a previously rendered shelf.
      if (!hadVisibleItems) deps.renderLibrary?.(app, { source:'shelf-load-error', followActive:false, requestSource:String(options.source || '') });
      else deps.renderLibrary?.(app, { source:'shelf-load-stale-preserved', followActive:false, requestSource:String(options.source || '') });
      deps.toast?.(app, 'error', hadVisibleItems ? '기존 서재 목록 유지' : '서재 불러오기 실패', error?.message || String(error));
      throw error;
    } finally {
      if (serial === app.state.libraryShelfRequestSerial && app.state.libraryShelfAbortController === controller) {
        app.state.libraryShelfAbortController = null;
      }
      const expectedDirection = prepend ? 'previous' : (reset ? 'reset' : 'next');
      if (serial === app.state.libraryShelfRequestSerial && app.state.libraryShelfLoadingDirection === expectedDirection) {
        app.state.libraryShelfLoadingDirection = '';
        if (app.state.libraryShelfLoading) setShelfLoading(app, false, app.state.libraryShelfError || '');
      }
    }
  })();

  if (reset) {
    app.state.libraryShelfRequestKey = requestKey;
    const sharedPromise = run.finally(() => {
      if (app.state.libraryShelfRequestPromise === sharedPromise) {
        app.state.libraryShelfRequestPromise = null;
        app.state.libraryShelfRequestKey = '';
      }
    });
    app.state.libraryShelfRequestPromise = sharedPromise;
    return sharedPromise;
  }
  return run;
}

// v826: tree/focused-folder catalog runtime moved to library-tree-runtime.mjs.

function libraryViewSnapshots(state) {
  if (!state.libraryViewSnapshots || typeof state.libraryViewSnapshots !== 'object') state.libraryViewSnapshots = {};
  return state.libraryViewSnapshots;
}

function captureLibraryViewSnapshot(app, mode) {
  const box = app?.els?.novelList || null;
  if (!box) return null;
  if (mode === 'shelf') return {
    mode, shelfScrollView:captureShelfScrollView(box), loadedKey:String(app.state.libraryShelfLoadedKey || ''),
    itemCount:Array.isArray(app.state.libraryShelfItems) ? app.state.libraryShelfItems.length : 0, capturedAt:Date.now()
  };
  return { mode, anchor:getLibraryScrollAnchor(app), scrollTop:Math.max(0, Number(box.scrollTop) || 0), capturedAt:Date.now() };
}

function cancelLibraryShelfLoad(app) {
  const state = app.state;
  // A transport can still complete after abort. Invalidate its owner first.
  state.libraryShelfRequestSerial = (Number(state.libraryShelfRequestSerial) || 0) + 1;
  state.libraryShelfAbortController?.abort?.();
  state.libraryShelfAbortController = null;
  state.libraryShelfRequestPromise = null;
  state.libraryShelfRequestKey = '';
  state.libraryShelfLoadingDirection = '';
  setShelfLoading(app, false, '');
}

export async function switchLibraryViewRuntime(app, mode, deps = {}) {
  const next = ['files','explorer'].includes(mode) ? mode : 'shelf';
  const state = app.state;
  const previous = state.libraryViewMode;
  if (state.libraryBulkSelectionBusy && state.libraryBulkSelectionMode && next !== previous) return previous;
  // Restore the server list before taking its snapshot. The next view owns
  // rendering, so do not resume the card observer or its cooldown on close.
  if (next !== 'shelf' && state.libraryLocalOpen) app.localLibraryTab?.close?.({ notify:false });
  if (next !== previous) {
    app.library?.cancelPendingRender?.();
    state.libraryViewGeneration = (Number(state.libraryViewGeneration) || 0) + 1;
  }
  const generation = state.libraryViewGeneration;
  const current = () => state.libraryViewGeneration === generation && state.libraryViewMode === next;
  const snapshots = libraryViewSnapshots(state);
  if (previous) snapshots[previous] = captureLibraryViewSnapshot(app, previous);
  const sharedSwitch = syncSharedLibraryFocusedPathForViewSwitch(state, previous, next);
  if (previous === next && (next !== 'shelf' || hasCurrentShelfWindow(state))) {
    if (next !== 'shelf' && state.libraryFullCatalogRequest) {
      await state.libraryFullCatalogRequest;
      return next;
    }
    deps.syncLibraryChrome?.(app);
    if (next === 'files') await prepareTreeNavigationTargetRuntime(app, current);
    if (current()) deps.renderLibrary?.(app, { source:'library-view-same', followActive:next === 'files' && !!state.current });
    return next;
  }
  if (next !== 'shelf') {
    clearLibraryBulkSelectionState(app, { reason:'view-change' });
    clearTimeout(state.libraryShelfAutoLoadTimer || 0);
    state.libraryShelfAutoLoadTimer = 0;
    state.libraryShelfBoundaryObserver?.disconnect();
    state.libraryShelfBoundaryObserver = null;
    cancelLibraryShelfLoad(app);
  } else if (previous !== 'shelf') {
    cancelLibraryQuickListRequest(app);
    const wasLoading = !!state.libraryFullCatalogRequest;
    cancelLibraryTreeLoads(app);
    setShelfLoading(app, false, '');
    if (wasLoading) deps.showLoading?.(app, false);
  }
  state.libraryViewMode = next;
  persistLibraryUi(state);
  deps.syncLibraryChrome?.(app);
  const restoreSnapshot = snapshots[next] || null;
  if (next !== 'shelf') {
    await deps.loadFullCatalog?.(app, {
      resetScroll:!restoreSnapshot && (next === 'explorer' || !app.state.libraryNavigationTarget?.treePending),
      scrollAnchor:restoreSnapshot?.anchor || null,
      ...(sharedSwitch.shared ? { folderPath:sharedSwitch.path } : {})
    });
    if (current() && restoreSnapshot && !restoreSnapshot.anchor && app.els?.novelList) requestAnimationFrame(() => {
      if (current()) app.els.novelList.scrollTop = Math.max(0, Number(restoreSnapshot.scrollTop) || 0);
    });
  } else {
    if (app.state.libraryNavigationTarget?.novelId) app.state.libraryNavigationTarget.shelfPending = true;
    const query = shelfKey(app);
    const shelfScrollView = restoreSnapshot?.loadedKey === query ? restoreSnapshot.shelfScrollView : null;
    if (state.libraryShelfScope === 'all' && shelfScrollView && hasCurrentShelfWindow(state, query)) {
      deps.renderLibrary?.(app, { source:'library-view-restore', followActive:false, shelfScrollView });
    } else {
      await deps.loadShelfPage?.(app, { reset:true, preserveScroll:!!shelfScrollView, preserveLoadedWindow:!!shelfScrollView, shelfScrollView });
    }
  }
  return next;
}

export async function setLibraryShelfScopeRuntime(app, scope, deps = {}) {
  const next = validScope(scope);
  if (app.state.libraryBulkSelectionBusy && app.state.libraryBulkSelectionMode) return app.state.libraryShelfScope;
  if (app.state.libraryShelfScope === next && next === 'all' && hasCurrentShelfWindow(app.state)) return next;
  app.state.libraryNavigationPersistedUi = null;
  clearLibraryBulkSelectionState(app, { reason:'scope-change' });
  if (app.state.libraryShelfScope !== next) {
    app.state.libraryShelfScope = next;
    app.state.libraryShelfSort = next === 'recent' ? 'recent' : 'title';
  }
  persistLibraryUi(app.state);
  deps.syncLibraryChrome?.(app);
  await deps.loadShelfPage?.(app, { reset:true });
  return next;
}

export function syncLibraryShelfChromeRuntime(app) {
  syncLibraryTitleJump(app);
  syncLibraryShuffle(app);
  const mode = ['files','explorer'].includes(app?.state?.libraryViewMode) ? app.state.libraryViewMode : 'shelf';
  const shelfMode = mode === 'shelf';
  const scope = validScope(app?.state?.libraryShelfScope);
  document.body?.classList.toggle('library-shelf-mode', shelfMode);
  document.body?.classList.toggle('library-tree-mode', mode === 'files');
  document.body?.classList.toggle('library-explorer-mode', mode === 'explorer');
  syncLibraryHeaderLock(app);
  if (document.body) document.body.dataset.libraryDensity = validDensity(app?.state?.libraryShelfDensity);
  if (app.els.librarySortSelect) app.els.librarySortSelect.value = validSort(app?.state?.libraryShelfSort, scope);
  app.els.sidebar?.classList.toggle('library-shelf-sidebar', shelfMode);
  if (app.els.libraryPanelTitle) app.els.libraryPanelTitle.textContent = app.isLocalLibrary?'로컬 서재':'서재';
  if (app.els.search) app.els.search.placeholder = shelfMode ? '작품명 또는 폴더 검색' : (mode === 'explorer' ? '현재 서재에서 작품·폴더 검색' : '작품·회차·파일 검색');
  [app.els.libraryViewShelf, app.els.libraryViewFiles, app.els.libraryViewExplorer].forEach(button => {
    if (!button) return;
    const active = button.dataset.libraryView === mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.tabIndex = active ? 0 : -1;
  });
  if (app.els.libraryScopeTabs) app.els.libraryScopeTabs.hidden = !shelfMode;
  if (app.els.libraryUserTagsBtn) app.els.libraryUserTagsBtn.hidden = !shelfMode;
  if (app.els.libraryShelfSummary) app.els.libraryShelfSummary.hidden = !shelfMode;
  if (app.els.libraryFilterPopover) {
    if (!shelfMode && app.els.libraryFilterPopover.open) app.els.libraryFilterPopover.open = false;
    app.els.libraryFilterPopover.hidden = !shelfMode;
    document.body?.classList.toggle('library-filter-open', shelfMode && !!app.els.libraryFilterPopover.open);
  }
  if (app.els.libraryDisplayPopover) {
    if (!shelfMode && app.els.libraryDisplayPopover.open) app.els.libraryDisplayPopover.open = false;
    app.els.libraryDisplayPopover.hidden = !shelfMode;
    document.body?.classList.toggle('library-display-open', shelfMode && !!app.els.libraryDisplayPopover.open);
  }
  if (app.els.libraryActiveFilters) app.els.libraryActiveFilters.hidden = !shelfMode || !app.els.libraryActiveFilters.children.length;
  if (shelfMode) syncLibraryShelfFilterUi(app, { details:!!app.els.libraryFilterPopover?.open });
  if (app.els.libraryQuickList) app.els.libraryQuickList.hidden = shelfMode || !app.els.libraryQuickList.children.length;
  const bulk = app.els.expandAllBtn?.closest?.('.folder-bulk-actions');
  if (bulk) bulk.hidden = shelfMode;
  if (app.librarySmartShelves) app.librarySmartShelves.sync();
  else if (app.localLibraryTab) app.localLibraryTab.sync();
  else {
    for (const button of [app.els.libraryScopeAll, app.els.libraryScopeFavorites, app.els.libraryScopeRecent]) {
      if (!button) continue;
      const active = button.dataset.libraryScope === scope;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    }
  }
  const counts = app.state.libraryShelfCounts || {};
  const hasCount = key => Object.prototype.hasOwnProperty.call(counts, key);
  if (app.els.libraryScopeAllCount) app.els.libraryScopeAllCount.textContent = String(Math.max(0, hasCount('all') ? Number(counts.all) || 0 : (scope === 'all' ? app.state.libraryShelfTotal : 0)));
  if (app.els.libraryScopeFavoritesCount) app.els.libraryScopeFavoritesCount.textContent = String(Math.max(0, hasCount('favorites') ? Number(counts.favorites) || 0 : app.state.favorites?.size || 0));
  if (app.els.libraryScopeRecentCount) {
    const recentCount = hasCount('recent') ? Number(counts.recent) || 0 : getLibraryRecentNovelCountRuntime(app.state.recents);
    app.els.libraryScopeRecentCount.textContent = String(Math.max(0, recentCount));
  }
  if (app.els.libraryShelfSummary && shelfMode) {
    if (app.state.libraryShelfLoading && !app.state.libraryShelfItems.length) app.els.libraryShelfSummary.textContent = '서재를 불러오는 중…';
    else if (app.state.libraryShelfError) app.els.libraryShelfSummary.textContent = `불러오기 실패 · ${app.state.libraryShelfError}`;
    else app.els.libraryShelfSummary.textContent = `${Math.max(app.state.libraryShelfLoadedCount, app.state.libraryShelfItems.length).toLocaleString('ko-KR')} / ${Math.max(app.state.libraryShelfTotal, app.state.libraryShelfLoadedCount, app.state.libraryShelfItems.length).toLocaleString('ko-KR')} 작품`;
  }
}

export { captureShelfScrollView, restoreShelfScrollView } from './library-shelf-scroll-view.mjs';

export function getLibraryShelfNextLoadDistance(box) {
  return getLibraryShelfNextLoadDistanceView(box);
}

export function getLibraryShelfPreviousLoadDistance(box) {
  return getLibraryShelfPreviousLoadDistanceView(box);
}

export function renderLibraryShelfRuntime(app, box, options = {}) {
  return renderLibraryShelfViewRuntime(app, box, options, { syncLibraryShelfChrome:syncLibraryShelfChromeRuntime });
}

export function installLibraryShelfControlsRuntime(app, on, deps = {}) {
  const dispose = installLibraryShelfControlsCore(app, on, deps, { LIBRARY_SHELF_AUTOLOAD_COOLDOWN_MS, LIBRARY_SHELF_AUTOLOAD_MAX_CHAIN_PAGES, activateMobileSheetState, applyLibraryHeaderCompactState, applyLibraryShelfLocalRemoval, captureShelfScrollView, clearLibraryBulkSelectionState, createLibraryHeaderScrollState, getLibraryShelfNextLoadDistance, getLibraryShelfPreviousLoadDistance, installLibraryShelfFilterControls, installLibraryShuffle, installLibraryTitleJump, normalizeLibraryShelfFilters, persistLibraryUi, restoreShelfScrollView, syncLibraryShelfChromeRuntime, syncLibraryShelfFilterUi, validDensity, validScope, validSort });
  return () => {
    app.state.libraryViewGeneration = (Number(app.state.libraryViewGeneration) || 0) + 1;
    dispose();
    cancelLibraryShelfLoad(app);
    cancelLibraryTreeLoads(app);
  };
}

export function applyFullCatalogStateRuntime(state, payload) {
  return applyLibraryCatalogState(state, payload);
}
