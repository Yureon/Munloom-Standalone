import { normalizeLibraryCatalog, resetLibraryDerivedCaches } from './library-load-state.mjs';
import { getCategoryParts } from './library-model.mjs';
import { novelMatchesNavigationTarget } from './library-navigation-context.mjs';
import { getSharedLibraryFocusedPath, normalizeLibraryFocusedPath, setSharedLibraryFocusedPath } from './library-focused-path.mjs';
import { actionToast } from './ui.mjs';

export const LIBRARY_TREE_RUNTIME_SPLIT_PASS = 'v826-library-tree-runtime-split-pass';
export const LIBRARY_TREE_LAZY_CATALOG_PASS = 'v575-library-tree-lazy-catalog-pass';
export const LIBRARY_TREE_PAGED_CATALOG_PASS = 'v677-library-tree-paged-catalog-pass';
export const LIBRARY_FOCUSED_FOLDER_AUTOLOAD_PASS = 'v697-library-focused-folder-autoload-pass';
export const LIBRARY_FOLDER_INDEX_AUTOLOAD_PASS = 'v697-library-folder-index-autoload-pass';
export const LIBRARY_EPISODE_BOUNDARY_LAZY_PASS = 'v697-library-episode-boundary-lazy-pass';
export const LIBRARY_FOCUSED_FOLDER_CACHE_PASS = 'v697-library-focused-folder-cache-lru-pass';
export const LIBRARY_FOCUSED_FOLDER_CACHE_LIMIT = 12;
export const LIBRARY_FOCUSED_FOLDER_CACHE_ITEM_LIMIT = 24000;
export const LIBRARY_FOCUSED_FOLDER_CACHE_BYTE_LIMIT = 24 * 1024 * 1024;
export const LIBRARY_FOCUSED_FOLDER_CACHE_BUDGET_PASS = 'v701-library-focused-folder-cache-budget-pass';
export const LIBRARY_FOLDER_INDEX_CANCELLATION_PASS = 'v701-library-folder-index-cancellation-pass';
export const LIBRARY_FOCUSED_FOLDER_COMPACT_CACHE_PASS = 'v701-library-focused-folder-compact-cache-pass';
export const LIBRARY_FOCUSED_FOLDER_GENERATION_OWNERSHIP_PASS = 'v702-library-focused-folder-generation-ownership-pass';
export const LIBRARY_FOLDER_INDEX_GENERATION_OWNERSHIP_PASS = 'v702-library-folder-index-generation-ownership-pass';
export const LIBRARY_FOCUSED_FOLDER_REQUEST_DEDUPE_PASS = 'v702-library-focused-folder-request-dedupe-pass';
export const LIBRARY_FOCUSED_FOLDER_PUBLISH_THROTTLE_PASS = 'v702-library-focused-folder-publish-throttle-pass';
export const LIBRARY_FOCUSED_FOLDER_SPARSE_ROW_PASS = 'v702-library-focused-folder-sparse-row-pass';
export const LIBRARY_VIEW_REQUEST_OWNERSHIP_PASS = 'v702-library-view-request-ownership-pass';
export const LIBRARY_FOCUSED_FOLDER_PUBLISH_INTERVAL_MS = 160;
export const LIBRARY_FOCUS_RESTORE_PASS = 'v575-library-focus-restore-pass';

let runtime = null;
export function configureLibraryTreeRuntime(nextRuntime = {}) {
  runtime = {
    upsertCatalogNovel: nextRuntime.upsertCatalogNovel,
    touchEpisodeCache: nextRuntime.touchEpisodeCache,
    setShelfLoading: nextRuntime.setShelfLoading
  };
  for (const [name, fn] of Object.entries(runtime)) {
    if (typeof fn !== 'function') throw new TypeError(`library tree runtime missing ${name}`);
  }
  return LIBRARY_TREE_RUNTIME_SPLIT_PASS;
}
function requireRuntime() {
  if (!runtime) throw new Error('library tree runtime is not configured');
  return runtime;
}
function upsertCatalogNovel(app, incoming) { return requireRuntime().upsertCatalogNovel(app, incoming); }
function touchEpisodeCache(app, novel) { return requireRuntime().touchEpisodeCache(app, novel); }
function setShelfLoading(app, loading, error = '') { return requireRuntime().setShelfLoading(app, loading, error); }

export async function prepareTreeNavigationTargetRuntime(app, isCurrent = () => true) {
  const target = app?.state?.libraryNavigationTarget || null;
  if (!target?.treePending || !target.novelId) return { prepared:false, reason:'no-target' };
  const ownsTarget = () => isCurrent() && app.state.libraryNavigationTarget === target && target.treePending;
  let novel = app.state.novelById?.get?.(String(target.novelId)) || null;
  if (!novel) {
    novel = (app.state.novels || []).find(item => novelMatchesNavigationTarget(item, target)) || null;
  }
  if (!novel) return { prepared:false, reason:'not-found' };
  const expandEpisodes = target.episodeId && novel.isMultiFile;
  let episode = null;
  if (expandEpisodes) {
    try { await ensureNovelEpisodesLoadedRuntime(app, novel); }
    catch (error) { if (ownsTarget()) throw error; }
    episode = (novel.episodes || []).find(item => String(item?.id || '') === String(target.episodeId)) || null;
  }
  if (!ownsTarget()) return { prepared:false, reason:'superseded' };
  const parts = getCategoryParts(novel);
  for (let index = 1; index <= parts.length; index += 1) app.state.collapsedFolders.delete(parts.slice(0, index).join('>'));
  if (expandEpisodes) app.state.expandedEpisodeNovels.add(novel.id);
  app.state.current = { novel, episode, novelId:novel.id, episodeId:episode?.id || '', path:'' };
  target.treePending = false;
  return { prepared:true, novel, episode, pass:LIBRARY_FOCUS_RESTORE_PASS };
}

function normalizeLibraryFolderKey(value = '') {
  return normalizeLibraryFocusedPath(value);
}

function libraryFolderApiPath(value = '') {
  return normalizeLibraryFolderKey(value).replaceAll('>', '/');
}

function focusedFolderYield() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function focusedFolderCacheValues(entry) {
  if (entry instanceof Map) return entry.values();
  if (Array.isArray(entry)) return entry.values();
  return [][Symbol.iterator]();
}

function focusedFolderCacheCount(entry) {
  if (entry instanceof Map) return entry.size;
  if (Array.isArray(entry)) return entry.length;
  return 0;
}

function estimateFocusedFolderItemBytes(item = {}) {
  let chars = 0;
  for (const field of ['id','title','fileName','categoryPath']) {
    chars += String(item?.[field] || '').length;
  }
  for (const field of ['progressAliases']) {
    const values = Array.isArray(item?.[field]) ? item[field] : [];
    for (const value of values) chars += String(value || '').length;
  }
  // JS string storage + object/array/map-entry overhead. This is deliberately
  // conservative and is used for eviction policy/diagnostics, not accounting.
  return 176 + chars * 2 + (Array.isArray(item?.progressAliases) ? item.progressAliases.length * 24 : 0);
}

function focusedFolderCacheBudget(app) {
  const cache = app.state.libraryFocusedFolderCache instanceof Map ? app.state.libraryFocusedFolderCache : new Map();
  let items = 0;
  let bytes = 0;
  for (const entry of cache.values()) {
    for (const item of focusedFolderCacheValues(entry)) {
      items += 1;
      bytes += estimateFocusedFolderItemBytes(item);
    }
  }
  return { items, bytes };
}

function focusedFolderCacheMetrics(app) {
  if (!app.state.libraryFocusedFolderCacheMetrics || typeof app.state.libraryFocusedFolderCacheMetrics !== 'object') {
    app.state.libraryFocusedFolderCacheMetrics = { hits:0, misses:0, deduped:0, evictions:0, partialDiscards:0, pages:0, pageItems:0, aborted:0, failures:0, staleIgnored:0, publishes:0, publishSkips:0, cachedItems:0, estimatedBytes:0, overBudget:false };
  }
  return app.state.libraryFocusedFolderCacheMetrics;
}

function syncFocusedFolderCacheMetrics(app) {
  const metrics = focusedFolderCacheMetrics(app);
  const budget = focusedFolderCacheBudget(app);
  const itemLimit = Math.max(1000, Number(app.state.libraryFocusedFolderCacheItemLimit) || LIBRARY_FOCUSED_FOLDER_CACHE_ITEM_LIMIT);
  const byteLimit = Math.max(4 * 1024 * 1024, Number(app.state.libraryFocusedFolderCacheByteLimit) || LIBRARY_FOCUSED_FOLDER_CACHE_BYTE_LIMIT);
  metrics.cachedItems = budget.items;
  metrics.estimatedBytes = budget.bytes;
  metrics.overBudget = budget.items > itemLimit || budget.bytes > byteLimit;
  return { ...budget, itemLimit, byteLimit, overBudget:metrics.overBudget };
}

function applyFocusedFolderCatalogState(app) {
  const cache = app.state.libraryFocusedFolderCache instanceof Map
    ? app.state.libraryFocusedFolderCache
    : (app.state.libraryFocusedFolderCache = new Map());
  const previous = app.state.novelById instanceof Map ? app.state.novelById : new Map();
  const nextMap = new Map();
  const nextNovels = [];
  for (const folderItems of cache.values()) {
    for (const incoming of focusedFolderCacheValues(folderItems)) {
      const id = String(incoming?.id || '');
      if (!id || nextMap.has(id)) continue;
      const existing = previous.get(id) || null;
      const keepEpisodes = existing && Array.isArray(existing.episodes) && existing.episodes.length > 0;
      // The focused folder loader reapplies the catalog after every cursor page.
      // Reuse the normalized object for the common no-episode case instead of
      // cloning every previously loaded row on every page (quadratic churn).
      const merged = keepEpisodes
        ? {
            ...(existing || {}),
            ...incoming,
            episodes:existing.episodes,
            episodesLoaded:true
          }
        : incoming;
      if (!keepEpisodes) merged.episodesLoaded = incoming.episodesLoaded === true || !incoming.isMultiFile;
      nextMap.set(id, merged);
      nextNovels.push(merged);
    }
  }
  const currentNovel = app.state.current?.novel;
  const currentId = String(currentNovel?.id || '');
  if (currentId && !nextMap.has(currentId)) {
    nextMap.set(currentId, currentNovel);
    nextNovels.push(currentNovel);
  }
  app.state.novelById = nextMap;
  app.state.novels = nextNovels;
  app.state.libraryCatalogMode = 'tree';
  app.state.libraryFullCatalogLoaded = false;
  app.state.libraryTreeNextCursor = '';
  resetLibraryDerivedCaches(app.state);
  return nextNovels;
}

function addSelectedFolderAncestors(indexMap, selected = '') {
  const parts = normalizeLibraryFolderKey(selected).split('>').filter(Boolean);
  for (let index = 1; index <= parts.length; index += 1) {
    const key = parts.slice(0, index).join('>');
    if (!indexMap.has(key)) indexMap.set(key, { path:key, value:key.replaceAll('>', '/'), count:0, synthetic:true });
  }
}

export async function loadLibraryFolderIndexRuntime(app, options = {}, deps = {}) {
  if (app.state.libraryViewMode === 'shelf') return app.state.libraryFolderIndexItems || [];
  if (app.state.libraryFolderIndexLoaded && !options.force) return app.state.libraryFolderIndexItems || [];
  if (app.state.libraryFolderIndexRequest && !options.force) return app.state.libraryFolderIndexRequest;
  if (options.force) app.state.libraryFolderIndexAbortController?.abort?.();
  const selected = normalizeLibraryFolderKey(options.selectedFolder ?? getSharedLibraryFocusedPath(app.state, { mode:app.state.libraryViewMode }));
  const controller = typeof AbortController === 'function' ? new AbortController() : { signal:undefined, abort(){} };
  const generation = Math.max(0, Number(app.state.libraryFolderIndexGeneration) || 0) + 1;
  app.state.libraryFolderIndexGeneration = generation;
  app.state.libraryFolderIndexAbortController = controller;
  const metrics = app.state.libraryFolderIndexMetrics && typeof app.state.libraryFolderIndexMetrics === 'object'
    ? app.state.libraryFolderIndexMetrics
    : (app.state.libraryFolderIndexMetrics = { requests:0, pages:0, aborts:0, failures:0, staleIgnored:0 });
  metrics.requests += 1;
  const request = (async () => {
    app.state.libraryFolderIndexLoading = true;
    app.state.libraryFolderIndexLoaded = false;
    const byPath = new Map();
    addSelectedFolderAncestors(byPath, selected);
    // Keep one published array for the whole request. v701 rebuilt an ever-growing
    // Array.from(byPath.values()) on every 500-item page, which amplified allocation
    // for very large folder indexes. Entries are updated in place instead.
    const indexItems = Array.from(byPath.values());
    app.state.libraryFolderIndexItems = indexItems;
    app.state.libraryTreeModelCache = null;
    let cursor = '';
    let total = 0;
    try {
      do {
        if (generation !== app.state.libraryFolderIndexGeneration || app.state.libraryViewMode === 'shelf') {
          const error = new Error('library folder index superseded');
          error.name = 'AbortError';
          throw error;
        }
        const payload = await app.api.novelShelfFilterFolders({ cursor, limit:500, selected:libraryFolderApiPath(selected) }, { signal:controller.signal });
        if (generation !== app.state.libraryFolderIndexGeneration || app.state.libraryViewMode === 'shelf') {
          const error = new Error('library folder index superseded');
          error.name = 'AbortError';
          throw error;
        }
        metrics.pages += 1;
        total = Math.max(total, Number(payload?.total) || 0);
        for (const item of Array.isArray(payload?.items) ? payload.items : []) {
          const path = normalizeLibraryFolderKey(item?.value || '');
          if (!path) continue;
          const value = String(item?.value || '').replace(/\\/g, '/');
          const count = Math.max(0, Number(item?.count) || 0);
          const existing = byPath.get(path);
          if (existing) {
            existing.value = value;
            existing.count = count;
            if (Object.prototype.hasOwnProperty.call(existing, 'synthetic')) delete existing.synthetic;
          } else {
            const entry = { path, value, count };
            byPath.set(path, entry);
            indexItems.push(entry);
          }
        }
        app.state.libraryFolderIndexTotal = total;
        app.state.libraryTreeModelCache = null;
        cursor = String(payload?.nextCursor || '');
        if (cursor) await focusedFolderYield();
      } while (cursor);
      app.state.libraryFolderIndexItems = indexItems;
      app.state.libraryFolderIndexTotal = total;
      app.state.libraryFolderIndexLoaded = true;
      app.state.libraryTreeModelCache = null;
      if (app.state.libraryViewMode !== 'shelf') deps.renderLibrary?.(app, { source:'folder-index-autoload-complete', resetScroll:false, followActive:false });
      return app.state.libraryFolderIndexItems;
    } catch (error) {
      if (error?.name === 'AbortError' || generation !== app.state.libraryFolderIndexGeneration || app.state.libraryViewMode === 'shelf') {
        metrics.aborts += 1;
        // A stale generation no longer owns the published index. Never let a late
        // abort/error erase pages already published by a replacement request.
        if (generation === app.state.libraryFolderIndexGeneration) {
          app.state.libraryFolderIndexLoaded = false;
          const retained = new Map();
          addSelectedFolderAncestors(retained, selected);
          app.state.libraryFolderIndexItems = Array.from(retained.values());
          app.state.libraryFolderIndexTotal = 0;
          app.state.libraryTreeModelCache = null;
        } else {
          metrics.staleIgnored = Math.max(0, Number(metrics.staleIgnored) || 0) + 1;
        }
        return app.state.libraryFolderIndexItems;
      }
      metrics.failures += 1;
      if (generation === app.state.libraryFolderIndexGeneration) app.state.libraryFolderIndexLoaded = false;
      throw error;
    } finally {
      if (generation === app.state.libraryFolderIndexGeneration) {
        app.state.libraryFolderIndexLoading = false;
        if (app.state.libraryFolderIndexRequest === request) app.state.libraryFolderIndexRequest = null;
        if (app.state.libraryFolderIndexAbortController === controller) app.state.libraryFolderIndexAbortController = null;
      }
    }
  })();
  app.state.libraryFolderIndexRequest = request;
  return request;
}

function touchFocusedFolderCache(app, key = '') {
  const folderKey = normalizeLibraryFolderKey(key);
  const cache = app.state.libraryFocusedFolderCache instanceof Map
    ? app.state.libraryFocusedFolderCache
    : (app.state.libraryFocusedFolderCache = new Map());
  const loaded = app.state.libraryFocusedFolderLoaded instanceof Set
    ? app.state.libraryFocusedFolderLoaded
    : (app.state.libraryFocusedFolderLoaded = new Set());
  const loading = app.state.libraryFocusedFolderLoading instanceof Set
    ? app.state.libraryFocusedFolderLoading
    : (app.state.libraryFocusedFolderLoading = new Set());
  const lru = Array.isArray(app.state.libraryFocusedFolderCacheLru) ? app.state.libraryFocusedFolderCacheLru : [];
  const next = lru.filter(item => normalizeLibraryFolderKey(item) !== folderKey);
  // Root is a valid cache key. Empty-string truthiness must never exclude it.
  next.push(folderKey);
  const limit = Math.max(2, Number(app.state.libraryFocusedFolderCacheLimit) || LIBRARY_FOCUSED_FOLDER_CACHE_LIMIT);
  const itemLimit = Math.max(1000, Number(app.state.libraryFocusedFolderCacheItemLimit) || LIBRARY_FOCUSED_FOLDER_CACHE_ITEM_LIMIT);
  const byteLimit = Math.max(4 * 1024 * 1024, Number(app.state.libraryFocusedFolderCacheByteLimit) || LIBRARY_FOCUSED_FOLDER_CACHE_BYTE_LIMIT);
  const protectedKeys = new Set([folderKey]);
  const focusedPath = normalizeLibraryFolderKey(getSharedLibraryFocusedPath(app.state, { mode:app.state.libraryViewMode }));
  if (focusedPath || folderKey === '') protectedKeys.add(focusedPath);
  // The active reader novel itself is retained separately by
  // applyFocusedFolderCatalogState(). Keeping its entire previous folder protected
  // defeats the item/byte budget when the user browses elsewhere.
  const metrics = focusedFolderCacheMetrics(app);

  const evictVictim = () => {
    const scans = next.length;
    for (let i = 0; i < scans; i += 1) {
      const victim = normalizeLibraryFolderKey(next.shift());
      if (protectedKeys.has(victim) || loading.has(victim)) {
        next.push(victim);
        continue;
      }
      const existed = cache.delete(victim);
      loaded.delete(victim);
      if (existed) metrics.evictions += 1;
      return existed;
    }
    return false;
  };

  let guard = Math.max(8, next.length * 3 + 8);
  while (next.length > limit && guard-- > 0) {
    if (!evictVictim()) break;
  }
  let budget = focusedFolderCacheBudget(app);
  guard = Math.max(8, next.length * 3 + 8);
  while ((budget.items > itemLimit || budget.bytes > byteLimit) && guard-- > 0) {
    if (!evictVictim()) break;
    budget = focusedFolderCacheBudget(app);
  }
  app.state.libraryFocusedFolderCacheLru = next.slice(-Math.max(limit, protectedKeys.size));
  const synced = syncFocusedFolderCacheMetrics(app);
  return { pass:LIBRARY_FOCUSED_FOLDER_CACHE_PASS, budgetPass:LIBRARY_FOCUSED_FOLDER_CACHE_BUDGET_PASS, cached:cache.size, limit, ...synced };
}

export function discardPartialFocusedFolder(app, key = '', expectedEntry = null) {
  const folderKey = normalizeLibraryFolderKey(key);
  if (expectedEntry && app.state.libraryFocusedFolderCache?.get?.(folderKey) !== expectedEntry) return false;
  if (app.state.libraryFocusedFolderLoaded instanceof Set && app.state.libraryFocusedFolderLoaded.has(folderKey)) return false;
  const removed = app.state.libraryFocusedFolderCache?.delete?.(folderKey) === true;
  if (Array.isArray(app.state.libraryFocusedFolderCacheLru)) {
    app.state.libraryFocusedFolderCacheLru = app.state.libraryFocusedFolderCacheLru.filter(item => normalizeLibraryFolderKey(item) !== folderKey);
  }
  if (removed) focusedFolderCacheMetrics(app).partialDiscards += 1;
  syncFocusedFolderCacheMetrics(app);
  return removed;
}

function focusedFolderInitialPath(app, options = {}) {
  if (options.folderPath != null) return normalizeLibraryFolderKey(options.folderPath);
  if (app.state.libraryViewMode === 'explorer') return normalizeLibraryFolderKey(getSharedLibraryFocusedPath(app.state, { mode:'explorer' }));
  const targetId = String(app.state.libraryNavigationTarget?.novelId || '');
  const targetNovel = targetId ? app.state.novelById?.get?.(targetId) : null;
  return normalizeLibraryFolderKey(
    targetNovel?.categoryPath
    || app.state.current?.novel?.categoryPath
    || getSharedLibraryFocusedPath(app.state, { mode:'files' })
    || app.state.libraryTreeFocusPath
    || ''
  );
}

export function loadFocusedLibraryFolderRuntime(app, folderPath = '', options = {}, deps = {}) {
  const key = normalizeLibraryFolderKey(folderPath);
  const loaded = app.state.libraryFocusedFolderLoaded instanceof Set
    ? app.state.libraryFocusedFolderLoaded
    : (app.state.libraryFocusedFolderLoaded = new Set());
  const loading = app.state.libraryFocusedFolderLoading instanceof Set
    ? app.state.libraryFocusedFolderLoading
    : (app.state.libraryFocusedFolderLoading = new Set());
  const cache = app.state.libraryFocusedFolderCache instanceof Map
    ? app.state.libraryFocusedFolderCache
    : (app.state.libraryFocusedFolderCache = new Map());
  const metrics = focusedFolderCacheMetrics(app);
  if (loaded.has(key) && !options.force) {
    metrics.hits += 1;
    setSharedLibraryFocusedPath(app.state, key, { mode:app.state.libraryViewMode });
    touchFocusedFolderCache(app, key);
    applyFocusedFolderCatalogState(app);
    deps.renderLibrary?.(app, { source:'focused-folder-cache', resetScroll:!!options.resetScroll, followActive:false });
    return Promise.resolve({ loaded:true, cached:true, folderPath:key, count:focusedFolderCacheCount(cache.get(key)), pass:LIBRARY_FOCUSED_FOLDER_AUTOLOAD_PASS, compactCachePass:LIBRARY_FOCUSED_FOLDER_COMPACT_CACHE_PASS, generationOwnershipPass:LIBRARY_FOCUSED_FOLDER_GENERATION_OWNERSHIP_PASS, dedupePass:LIBRARY_FOCUSED_FOLDER_REQUEST_DEDUPE_PASS, sparseRowPass:LIBRARY_FOCUSED_FOLDER_SPARSE_ROW_PASS });
  }
  if (!options.force && app.state.libraryFocusedFolderRequest === key && app.state.libraryFocusedFolderRequestPromise) {
    metrics.deduped = Math.max(0, Number(metrics.deduped) || 0) + 1;
    return app.state.libraryFocusedFolderRequestPromise;
  }
  metrics.misses += 1;

  app.state.libraryFocusedFolderAbortController?.abort?.();
  const controller = typeof AbortController === 'function' ? new AbortController() : { signal:undefined, abort(){} };
  app.state.libraryFocusedFolderAbortController = controller;
  const generation = Math.max(0, Number(app.state.libraryFocusedFolderGeneration) || 0) + 1;
  app.state.libraryFocusedFolderGeneration = generation;
  app.state.libraryFocusedFolderRequest = key;
  const loadingGeneration = app.state.libraryFocusedFolderLoadingGeneration instanceof Map
    ? app.state.libraryFocusedFolderLoadingGeneration
    : (app.state.libraryFocusedFolderLoadingGeneration = new Map());
  loadingGeneration.set(key, generation);
  loading.add(key);
  loaded.delete(key);
  setSharedLibraryFocusedPath(app.state, key, { mode:app.state.libraryViewMode });
  if (options.reset !== false) cache.set(key, new Map());
  let folderMap = cache.get(key) instanceof Map ? cache.get(key) : new Map((Array.isArray(cache.get(key)) ? cache.get(key) : []).map(item => [String(item?.id || ''), item]));
  cache.set(key, folderMap);
  app.state.libraryTreeModelCache = null;
  deps.renderLibrary?.(app, { source:'focused-folder-autoload-start', resetScroll:!!options.resetScroll, followActive:false });

  let cursor = '';
  let total = 0;
  let completed = false;
  let finalRendered = false;
  const request = (async () => {
  try {
    let pageNumber = 0;
    do {
      const payload = await app.api.novelTree({
        cursor,
        limit:Math.max(100, Number(app.state.libraryTreePageSize) || 1000),
        folderPath:key,
        scope:'focus'
      }, { signal:controller.signal });
      if (generation !== app.state.libraryFocusedFolderGeneration || app.state.libraryViewMode === 'shelf') {
        discardPartialFocusedFolder(app, key);
        metrics.aborted += 1;
        return { loaded:false, reason:'superseded', folderPath:key };
      }
      const normalized = normalizeLibraryCatalog(payload?.items || [], { compactFocused:true });
      pageNumber += 1;
      metrics.pages += 1;
      metrics.pageItems += normalized.length;
      for (const item of normalized) folderMap.set(String(item.id || ''), item);
      total = Math.max(total, Number(payload?.total) || folderMap.size);
      app.state.libraryTreeTotal = total;
      app.state.libraryTreeLoadedCount = folderMap.size;
      app.state.libraryTreeNextCursor = '';
      cursor = String(payload?.nextCursor || '');
      const now = Date.now();
      const lastPublishAt = Math.max(0, Number(app.state.libraryFocusedFolderLastPublishAt) || 0);
      const shouldPublish = pageNumber === 1 || (cursor && now - lastPublishAt >= LIBRARY_FOCUSED_FOLDER_PUBLISH_INTERVAL_MS);
      if (shouldPublish) {
        applyFocusedFolderCatalogState(app);
        app.state.libraryFocusedFolderLastPublishAt = now;
        metrics.publishes = Math.max(0, Number(metrics.publishes) || 0) + 1;
        deps.syncLibraryChrome?.(app);
        deps.renderLibrary?.(app, { source:'focused-folder-autoload-page', resetScroll:false, followActive:false, scrollAnchor:options.scrollAnchor || null });
      } else {
        metrics.publishSkips = Math.max(0, Number(metrics.publishSkips) || 0) + 1;
      }
      deps.status?.(app, 'sync', cursor
        ? `현재 폴더 ${folderMap.size.toLocaleString()} / ${total.toLocaleString()}개 자동 로드 중…`
        : `현재 폴더 ${folderMap.size.toLocaleString()}개 로드 완료`);
      if (cursor) await focusedFolderYield();
    } while (cursor);
    // Map is efficient while merging pages, but an immutable array has materially
    // lower resident overhead once the folder has completed loading.
    cache.set(key, Array.from(folderMap.values()));
    folderMap = null;
    loaded.add(key);
    const cacheState = touchFocusedFolderCache(app, key);
    applyFocusedFolderCatalogState(app);
    deps.syncLibraryChrome?.(app);
    deps.renderLibrary?.(app, { source:'focused-folder-autoload-complete', resetScroll:false, followActive:false, scrollAnchor:options.scrollAnchor || null });
    finalRendered = true;
    completed = true;
    return { loaded:true, cached:false, folderPath:key, count:focusedFolderCacheCount(cache.get(key)), total, pass:LIBRARY_FOCUSED_FOLDER_AUTOLOAD_PASS, episodeBoundaryPass:LIBRARY_EPISODE_BOUNDARY_LAZY_PASS, cachePass:cacheState.pass, budgetPass:cacheState.budgetPass, compactCachePass:LIBRARY_FOCUSED_FOLDER_COMPACT_CACHE_PASS, generationOwnershipPass:LIBRARY_FOCUSED_FOLDER_GENERATION_OWNERSHIP_PASS, dedupePass:LIBRARY_FOCUSED_FOLDER_REQUEST_DEDUPE_PASS, publishThrottlePass:LIBRARY_FOCUSED_FOLDER_PUBLISH_THROTTLE_PASS, sparseRowPass:LIBRARY_FOCUSED_FOLDER_SPARSE_ROW_PASS, cacheItems:cacheState.items, cacheBytes:cacheState.bytes, cacheOverBudget:cacheState.overBudget };
  } catch (error) {
    if (error?.name === 'AbortError' || generation !== app.state.libraryFocusedFolderGeneration || app.state.libraryViewMode === 'shelf') {
      const discarded = discardPartialFocusedFolder(app, key, folderMap);
      if (!discarded && generation !== app.state.libraryFocusedFolderGeneration) metrics.staleIgnored = Math.max(0, Number(metrics.staleIgnored) || 0) + 1;
      metrics.aborted += 1;
      return { loaded:false, reason:'superseded', folderPath:key };
    }
    // Never retain incomplete maps outside the LRU/budget after ordinary I/O,
    // SMB, 503, or network failures. A later visit starts from a clean cursor.
    discardPartialFocusedFolder(app, key, folderMap);
    metrics.failures += 1;
    deps.toast?.(app, 'error', '폴더 자동 로드 실패', error?.message || String(error));
    throw error;
  } finally {
    if (loadingGeneration.get(key) === generation) {
      loadingGeneration.delete(key);
      loading.delete(key);
    }
    syncFocusedFolderCacheMetrics(app);
    if (generation === app.state.libraryFocusedFolderGeneration) {
      if (app.state.libraryFocusedFolderRequestPromise === request) {
        app.state.libraryFocusedFolderRequest = null;
        app.state.libraryFocusedFolderRequestPromise = null;
      }
      if (app.state.libraryFocusedFolderAbortController === controller) app.state.libraryFocusedFolderAbortController = null;
      app.state.libraryTreeModelCache = null;
      deps.syncLibraryChrome?.(app);
      if (!finalRendered && app.state.libraryViewMode !== 'shelf') deps.renderLibrary?.(app, { source:completed ? 'focused-folder-autoload-complete' : 'focused-folder-autoload-finish', resetScroll:false, followActive:false });
    }
  }
  })();
  app.state.libraryFocusedFolderRequestPromise = request;
  return request;
}

export function cancelLibraryTreeLoads(app) {
  const state = app.state;
  state.libraryFullCatalogGeneration = (Number(state.libraryFullCatalogGeneration) || 0) + 1;
  state.libraryFocusedFolderGeneration = (Number(state.libraryFocusedFolderGeneration) || 0) + 1;
  state.libraryFolderIndexGeneration = (Number(state.libraryFolderIndexGeneration) || 0) + 1;
  state.libraryFullCatalogAbortController?.abort();
  state.libraryFocusedFolderAbortController?.abort?.();
  state.libraryFolderIndexAbortController?.abort?.();
  if (state.libraryFocusedFolderRequest != null) discardPartialFocusedFolder(app, state.libraryFocusedFolderRequest);
  state.libraryFocusedFolderLoading?.clear?.();
  state.libraryFocusedFolderLoadingGeneration?.clear?.();
  state.libraryFocusedFolderRequest = null;
  state.libraryFocusedFolderRequestPromise = null;
  state.libraryFocusedFolderAbortController = null;
  if (!state.libraryFolderIndexLoaded) {
    state.libraryFolderIndexItems = [];
    state.libraryFolderIndexTotal = 0;
    state.libraryTreeModelCache = null;
  }
  state.libraryFolderIndexRequest = null;
  state.libraryFolderIndexAbortController = null;
  state.libraryFolderIndexLoading = false;
  state.libraryFullCatalogRequest = null;
  state.libraryFullCatalogAbortController = null;
}

export async function loadFullLibraryCatalogRuntime(app, options = {}, deps = {}) {
  if (app.state.libraryViewMode === 'shelf') return app.state.novels;
  if (app.state.libraryFullCatalogRequest && !options.force) return app.state.libraryFullCatalogRequest;
  const generation = Math.max(0, Number(app.state.libraryFullCatalogGeneration) || 0) + 1;
  app.state.libraryFullCatalogGeneration = generation;
  app.state.libraryFullCatalogAbortController?.abort();
  const controller = new AbortController();
  app.state.libraryFullCatalogAbortController = controller;
  const current = () => generation === app.state.libraryFullCatalogGeneration && app.state.libraryViewMode !== 'shelf';
  setShelfLoading(app, true, '');
  deps.syncLibraryChrome?.(app);
  deps.showLoading?.(app, true);
  const request = Promise.resolve().then(async () => {
    try {
      if (!current()) return app.state.novels;
      if (app.state.libraryNavigationTarget?.novelId && !app.state.novelById?.has?.(String(app.state.libraryNavigationTarget.novelId))) {
        await ensureShelfNovelLoadedRuntime(app, app.state.libraryNavigationTarget.novelId, { signal:controller.signal }).catch(() => null);
      }
      if (!current()) return app.state.novels;
      const focusPath = focusedFolderInitialPath(app, options);
      // The folder index is intentionally independent from the focused catalog.
      // It autoloads in the background so Explorer/Tree can expose the whole
      // directory skeleton without materializing every novel row.
      loadLibraryFolderIndexRuntime(app, { selectedFolder:focusPath, force:!!options.force }, deps).catch(error => {
        if (current() && error?.name !== 'AbortError') {
          deps.status?.(app, 'sync', '작품 목록은 사용할 수 있지만 폴더 색인 일부를 불러오지 못했습니다.');
          actionToast(app, 'error', '폴더 색인 불러오기 실패', '작품 목록은 계속 사용할 수 있습니다. 폴더 색인만 다시 불러올 수 있습니다.', {
            label:'다시 불러오기', timeout:12000,
            onAction:() => loadLibraryFolderIndexRuntime(app, { selectedFolder:focusPath, force:true }, deps).catch(nextError => deps.status?.(app, 'sync', nextError?.message || '폴더 색인 다시 불러오기에 실패했습니다.'))
          });
        }
      });
      const result = await loadFocusedLibraryFolderRuntime(app, focusPath, { force:!!options.force, resetScroll:options.resetScroll !== false, scrollAnchor:options.scrollAnchor || null }, deps);
      if (!current() || result?.loaded === false) return app.state.novels;
      await prepareTreeNavigationTargetRuntime(app, current);
      if (!current()) return app.state.novels;
      setShelfLoading(app, false, '');
      deps.syncLibraryChrome?.(app);
      deps.renderLibrary?.(app, { source:'focused-folder-ready', resetScroll:options.resetScroll !== false && !app.state.current, followActive:!!app.state.current, scrollAnchor:options.scrollAnchor || null });
      return app.state.novels;
    } catch (error) {
      if (!current() || error?.name === 'AbortError') return app.state.novels;
      setShelfLoading(app, false, error?.message || String(error));
      deps.syncLibraryChrome?.(app);
      deps.status?.(app, 'sync', '파일 탐색 폴더 불러오기 실패');
      throw error;
    } finally {
      // A superseded Tree/Explorer request must not hide the spinner or clear the
      // promise owned by a newer view-entry request.
      if (generation === app.state.libraryFullCatalogGeneration && app.state.libraryFullCatalogRequest === request) {
        deps.showLoading?.(app, false);
        app.state.libraryFullCatalogRequest = null;
        app.state.libraryFullCatalogAbortController = null;
      }
    }
  });
  app.state.libraryFullCatalogRequest = request;
  return request;
}

export async function loadMoreLibraryTreeRuntime(app) {
  // v697+: focused folders consume every cursor page automatically. The legacy
  // manual pager entry point remains as a no-op compatibility shim.
  app.state.libraryTreeNextCursor = '';
  app.state.libraryTreeLoadingMore = false;
  return { loaded:0, hasMore:false, automatic:true, pass:LIBRARY_FOCUSED_FOLDER_AUTOLOAD_PASS };
}

export async function ensureShelfNovelLoadedRuntime(app, novelId, options) {
  const id = String(novelId || '');
  if (!id) return null;
  const existing = app.state.novelById?.get?.(id) || null;
  if (existing) return existing;
  const payload = await app.api.novelMeta(id, options);
  if (options?.signal?.aborted) return null;
  const normalized = normalizeLibraryCatalog(payload?.novel ? [payload.novel] : [])[0] || null;
  if (!normalized) return null;
  normalized.episodesLoaded = normalized.episodesLoaded === true || !normalized.isMultiFile;
  const merged = upsertCatalogNovel(app, normalized);
  if (merged && !app.state.libraryFullCatalogLoaded && !app.state.novels.some(item => item.id === merged.id)) app.state.novels.push(merged);
  return merged;
}

export async function ensureNovelEpisodesLoadedRuntime(app, novelOrId) {
  const id = typeof novelOrId === 'string' ? novelOrId : String(novelOrId?.id || '');
  let novel = typeof novelOrId === 'object' && novelOrId ? novelOrId : app.state.novelById?.get?.(id) || null;
  if (!novel) novel = await ensureShelfNovelLoadedRuntime(app, id);
  if (!novel || !novel.isMultiFile) return novel;
  if (novel.episodesLoaded === true && Array.isArray(novel.episodes) && novel.episodes.length) {
    touchEpisodeCache(app, novel);
    return novel;
  }
  if (novel._episodesRequest) return novel._episodesRequest;
  novel._episodesRequest = (async () => {
    const payload = await app.api.novelEpisodes(novel.id);
    const normalized = normalizeLibraryCatalog([{ ...novel, episodes:payload?.episodes || [], episodesLoaded:true }])[0];
    novel.episodes = normalized?.episodes || [];
    novel.episodeCount = Number(normalized?.episodeCount || novel.episodeCount || novel.episodes.length) || novel.episodes.length;
    novel.episodesLoaded = true;
    delete novel._episodesRequest;
    resetLibraryDerivedCaches(app.state);
    touchEpisodeCache(app, novel);
    return novel;
  })().catch(error => {
    delete novel._episodesRequest;
    throw error;
  });
  return novel._episodesRequest;
}
