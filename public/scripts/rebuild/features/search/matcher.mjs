import { escapeRegExp, limitMapSize } from '../../core/utils.mjs';
import { captureReaderCacheWrite, readChunkPayloadFromCache, writeChunkPayloadToCache, getSearchCacheManifestSnapshot, isReaderCacheAvailable, SEARCH_CACHE_MANIFEST_PASS } from '../reader/cache-store.mjs';
import { createSearchForegroundGate } from './foreground-gate.mjs';
import { chunkCharToDocumentRatio } from '../reader/coordinates.mjs';
import { SEARCH_SERVER_LOAD_MITIGATION_PASS, applySearchAdaptiveStats, loadSearchServerPerformanceProfile, recordSearchAdaptiveFeedback, resolveAdaptiveSearchConcurrency, resolveAdaptiveSearchWorkerBatchSize, searchAdaptiveNow, startSearchAdaptiveProfile } from './search-performance-profile.mjs';

export const MAX_RESULTS = 3000;
export const MAX_MATCHES_PER_CHUNK = MAX_RESULTS;
export const MAX_SEARCH_TEXT_CACHE = 120;
const SEARCH_STATUS_INTERVAL_MS = 160;
const SEARCH_RESULT_PROGRESS_INTERVAL_MS = 220;
const SEARCH_FULL_SCAN_CONCURRENCY_MAX = 3;
const SEARCH_LIVE_FULL_SCAN_CONCURRENCY_MAX = 3;
const SEARCH_MULTI_EPISODE_TARGET_CONCURRENCY_MAX = 2;
export { loadSearchServerPerformanceProfile };
const SEARCH_FAST_MULTI_EPISODE_SCAN_PASS = 'v367-search-fast-multi-episode-scan-pass';
const SEARCH_INCREMENTAL_RESULTS_PASS = 'v364-search-incremental-results-pass';
const SEARCH_CONCURRENT_FETCH_PASS = 'v364-search-concurrent-fetch-pass';
const SEARCH_CONTINUE_DURING_NAVIGATION_PASS = 'v365-search-continue-during-navigation-pass';
export const SEARCH_PERFORMANCE_PASS = 'v145-search-performance-pass';
export const SEARCH_RESULT_FILTER_CACHE_PASS = 'v145-search-result-filter-cache-pass';
export const SEARCH_ALL_CHUNKS_COMPLETE_SCAN_PASS = 'v149-search-all-chunks-complete-scan-pass';
export const SEARCH_FULL_SCAN_DIAGNOSTICS_PASS = 'v150-search-full-scan-diagnostics-pass';
export const SEARCH_RESULT_FIELD_VALIDATION_PASS = 'v151-search-result-field-validation-pass';
export const SEARCH_CACHE_ONLY_CLIENT_UX_PASS = 'v398-search-cache-only-client-ux-pass';
export const SEARCH_WORKER_CLIENT_PASS = 'v399-search-worker-client-pass';
export const SEARCH_WORKER_WARM_START_PASS = 'v453-search-worker-warm-start-pass';
export const SEARCH_WORKER_BATCH_PASS = 'v460-search-worker-batch-pass';
export const SEARCH_WORKER_BATCH_SCHEDULE_PASS = 'v467-search-worker-batch-schedule-pass';
export const SEARCH_FULL_SCAN_CONCURRENCY_TUNE_PASS = 'v509-search-full-scan-adaptive-concurrency-pass';
export const SEARCH_LIVE_FULL_SCAN_CONCURRENCY_PASS = 'v509-search-live-adaptive-concurrency-pass';
export const SEARCH_MULTI_EPISODE_TARGET_CONCURRENCY_PASS = 'v509-search-multi-episode-adaptive-concurrency-pass';
export const SEARCH_WORKER_BATCH_SIZE_TUNE_PASS = 'v509-search-worker-adaptive-batch-pass';
export const SEARCH_WORKER_ABORT_TERMINATE_PASS = 'v541-search-worker-abort-terminate-pass';
const SEARCH_WORKER_BATCH_SIZE_MAX = 5;
const SEARCH_SCAN_REQUEST_HEADER = 'X-Search-Scan';
const SEARCH_WORKER_SCRIPT_URL = '/scripts/rebuild/features/search/search-worker.js?v=rebuild-v1222';


const SEARCH_CHUNK_STAT_SET_PASS = 'v785-search-chunk-stat-set-pass';
const searchChunkStatSets = new WeakMap();

function markUniqueSearchChunk(stats, key, chunk) {
  if (!stats || !Array.isArray(stats[key])) return false;
  let keyed = searchChunkStatSets.get(stats);
  if (!keyed) { keyed = new Map(); searchChunkStatSets.set(stats,keyed); }
  let set = keyed.get(key);
  if (!set) { set = new Set(stats[key]); keyed.set(key,set); }
  if (set.has(chunk)) return false;
  set.add(chunk);
  stats[key].push(chunk);
  return true;
}


export function prewarmSearchWorker(app, reason = 'search-open') {
  const search = app?.state?.search;
  if (!search) return { pass: SEARCH_WORKER_WARM_START_PASS, warmed: false, reason: 'search state unavailable' };
  const startedAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  const client = getSearchWorkerClient(app, null);
  const elapsedMs = Math.max(0, ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - startedAt);
  const record = {
    pass: SEARCH_WORKER_WARM_START_PASS,
    warmed: !!client,
    reused: !!(client && search.workerClient === client && search.searchWorkerWarmStart),
    reason,
    elapsedMs,
    workerClientPass: client?.pass || '',
    unavailable: search.workerUnavailable || '',
    at: Date.now()
  };
  search.searchWorkerWarmStart = record;
  return record;
}

export function searchLoadedChunks(app, q) {
  if (!q) {
    app.state.search.results = [];
    app.state.search.stats = createSearchStats('loaded', 0);
    return;
  }
  const chunks = Array.from(app.state.loadedChunks.values()).map(chunk => ({ ...chunk, __searchSource: 'loaded' }));
  const stats = createSearchStats('loaded', chunks.length);
  stats.loadedChunks = chunks.length;
  stats.scannedChunks = chunks.length;
  stats.processedChunks = chunks.length;
  const matches = collectMatches(app, chunks, q, app.state.current, MAX_RESULTS + 1);
  stats.resultLimitReached = matches.length > MAX_RESULTS;
  app.state.search.results = matches.slice(0, MAX_RESULTS);
  stats.resultCount = app.state.search.results.length;
  stats.done = true;
  commitSearchStats(app, stats);
}

export async function searchAllChunks(app, q, runId, signal, options = {}) {
  const rootCurrent = app.state.current;
  const foreground=createSearchForegroundGate({signal,initialPaused:!!app.state.search.coveragePreviewPagePaused,validate:()=>assertSearchActive(app,rootCurrent,runId,signal)});
  try {
    await foreground.wait();
    const targets = buildSearchScopeContexts(rootCurrent);
    const cacheOnly = !!options.cacheOnly;
    const initialTotal = targets.reduce((sum, target) => sum + Math.max(1, Number(target.current?.totalChunks) || 1), 0);
    const stats = createSearchStats(cacheOnly ? 'cache-only' : 'all', initialTotal);
    stats.cacheOnlyClientUxPass = cacheOnly ? SEARCH_CACHE_ONLY_CLIENT_UX_PASS : '';
    stats.cacheOnly = cacheOnly;
    stats.completeScanPass = SEARCH_ALL_CHUNKS_COMPLETE_SCAN_PASS;
    stats.fullSearchDiagnosticsPass = SEARCH_FULL_SCAN_DIAGNOSTICS_PASS;
    stats.multiEpisodeSearchPass = targets.length > 1 ? 'v363-search-multi-episode-full-scan-pass' : '';
    stats.incrementalResultsPass = SEARCH_INCREMENTAL_RESULTS_PASS;
    stats.concurrentFetchPass = SEARCH_CONCURRENT_FETCH_PASS;
    stats.fullScanConcurrencyTunePass = SEARCH_FULL_SCAN_CONCURRENCY_TUNE_PASS;
    stats.liveFullScanConcurrencyPass = SEARCH_LIVE_FULL_SCAN_CONCURRENCY_PASS;
    stats.multiEpisodeTargetConcurrencyPass = SEARCH_MULTI_EPISODE_TARGET_CONCURRENCY_PASS;
    stats.workerBatchSizeTunePass = SEARCH_WORKER_BATCH_SIZE_TUNE_PASS;
    const adaptiveProfile = startSearchAdaptiveProfile(app);
    applySearchAdaptiveStats(stats, adaptiveProfile);
    stats.multiEpisodeTargetConcurrency = targets.length > 1 ? stats.multiEpisodeTargetConcurrency : 1;
    stats.workerBatchSizeMax = SEARCH_WORKER_BATCH_SIZE_MAX;
    stats.fastMultiEpisodeScanPass = targets.length > 1 ? SEARCH_FAST_MULTI_EPISODE_SCAN_PASS : '';
    stats.searchScope = targets.length > 1 ? 'novel-episodes' : 'current-episode';
    stats.episodeCount = targets.length;
    stats.expectedChunks = initialTotal;
    stats.plannedChunks = initialTotal;
    stats.firstPlannedChunk = initialTotal ? 1 : 0;
    stats.lastPlannedChunk = initialTotal;
    if (cacheOnly) {
      const preview = await buildSearchCoveragePreview(app, rootCurrent, { signal, maxChunks: Math.max(1, Number(rootCurrent?.totalChunks) || 1), cacheOnly: true, foreground });
      const rootTarget=targets.find(target=>target.current===rootCurrent);
      if(rootTarget)rootTarget.coverage=preview;
      stats.searchCacheManifestPass = preview.searchCacheManifestPass || SEARCH_CACHE_MANIFEST_PASS;
      stats.searchCacheManifestChunks = Number(preview.searchCacheManifestChunks) || 0;
      stats.searchCacheManifestMatchedChunks = Number(preview.searchCacheManifestMatchedChunks) || 0;
      app.state.search.coveragePreview = { ...preview, cacheOnly: true, updatedAt: Date.now() };
    }
    const results = [];
    commitSearchStats(app, stats);
    await scanSearchTargets(app, q, runId, signal, targets, { rootCurrent, results, stats, cacheOnly, foreground });
    await foreground.wait();
    stats.done = true;
    stats.completeScanDone = !cacheOnly && !stats.failedChunks && !stats.skippedOfflineChunks && Math.max(Number(stats.scannedChunks) || 0, Number(stats.processedChunks) || 0) >= Math.max(1, Number(stats.totalChunks) || 1);
    stats.searchCompletionSummary = buildSearchCompletionSummary(stats, results.length);
    stats.resultCount = results.length;
    stats.updatedAt = Date.now();
    commitSearchStats(app, stats, { force:true });
    if (runId === app.state.search.runId) commitSearchResults(app, results, runId, { force:true });
    if (app.els.nsearchStatus) app.els.nsearchStatus.textContent = formatSearchProgress(stats, app.state.search.results.length, true);
  } finally { foreground.dispose(); }
}

export async function searchSelectedChunks(app, q, runId, signal, chunks = [], { mode = 'retry', preserveResults = true } = {}) {
  const c = app.state.current;
  const foreground=createSearchForegroundGate({signal,initialPaused:!!app.state.search.coveragePreviewPagePaused,validate:()=>assertSearchActive(app,c,runId,signal)});
  try {
    await foreground.wait();
    const previous = app.state.search.stats;
    const contexts = new Map(buildSearchScopeContexts(c).map(({current}) => [current.episode?.id ?? null, current]));
    const groups = new Map();
    const selectedKeys = new Set();
    for (const item of chunks) {
      const target = typeof item === 'object' ? item : searchChunkTarget(c, Number(item));
      if (!target || target.novelId !== getSearchRootNovelId(c) || !Number.isSafeInteger(target.chunk) || target.chunk < 1) continue;
      const current = contexts.get(target.episodeId);
      const key = searchChunkKey(target);
      if (!current || selectedKeys.has(key)) continue;
      if (!groups.has(current)) groups.set(current, []);
      groups.get(current).push(target.chunk);
      selectedKeys.add(key);
    }
    const stats = createSearchStats(mode, selectedKeys.size);
    stats.retryChunks = chunks.slice();
    stats.searchScope = 'selected-chunks';
    stats.resultLimitReached = !!previous?.resultLimitReached;
    const results = preserveResults && Array.isArray(app.state.search.results) ? app.state.search.results.slice() : [];
    commitSearchStats(app, stats);
    try {
      for (const [current, selected] of groups) {
        await scanSearchChunks(app, q, runId, signal, selected.sort((a,b)=>a-b), { current, searchRootCurrent:c, results, stats, status:true, foreground, retryEdges:true });
      }
      await foreground.wait();
    } catch (error) {
      if (runId === app.state.search.runId && previous) commitSearchStats(app, previous, {force:true});
      throw error;
    }
    for (const [list, count, legacy] of [
      ['failedTargets', 'failedChunks', 'failedChunkList'],
      ['offlineTargets', 'skippedOfflineChunks', 'skippedOfflineChunkList']
    ]) {
      const targets = new Map((previous?.[list] || []).filter(target => !selectedKeys.has(searchChunkKey(target))).map(target => [searchChunkKey(target), target]));
      for (const target of stats[list]) targets.set(searchChunkKey(target), target);
      stats[list] = [...targets.values()];
      stats[count] = targets.size;
      stats[legacy] = [...new Set(stats[list].map(target => target.chunk))];
    }
    stats.skippedCacheOnlyChunks = previous?.skippedCacheOnlyChunks || 0;
    stats.skippedCacheOnlyChunkList = previous?.skippedCacheOnlyChunkList || [];
    stats.done = true;
    stats.resultCount = results.length;
    stats.updatedAt = Date.now();
    commitSearchStats(app, stats, { force:true });
    if (runId === app.state.search.runId) commitSearchResults(app, results, runId, { force:true });
    if (app.els.nsearchStatus) app.els.nsearchStatus.textContent = formatSearchProgress(stats, app.state.search.results.length, true);
    return stats;
  } finally { foreground.dispose(); }
}

export async function buildSearchCoveragePreview(app, current = app?.state?.current, { signal = null, maxChunks = 5000, cacheOnly = false, foreground } = {}) {
  let total = Math.max(1, Number(current?.totalChunks) || 1);
  const loadedSet = app?.state?.current === current ? (app.state.loadedChunks || new Map()) : new Map();
  const memoryCache = app?.state?.current === current ? (app.state.chunkTextCache || new Map()) : new Map();
  const manifest = await getSearchCacheManifestSnapshot(app, current, { signal });
  if (cacheOnly) {
    total = Math.max(total, Number(manifest?.totalChunks) || 0);
    for (const cache of [loadedSet, memoryCache]) {
      for (const chunk of cache.keys()) if (Number.isSafeInteger(chunk)) total = Math.max(total, chunk);
    }
  }
  const limit = cacheOnly ? total : Math.max(1, Math.min(total, Number(maxChunks) || total));
  const manifestSet = new Set(Array.isArray(manifest?.chunks) ? manifest.chunks.map(value => Math.max(1, Math.round(Number(value) || 0))).filter(Boolean) : []);
  const seen = new Set();
  const chunks = [];
  let loadedChunks = 0;
  let memoryChunks = 0;
  let cacheChunks = 0;
  // A v980 snapshot already enumerates actual IndexedDB keys. Missing keys do
  // not need thousands of individual payload reads or one yield per 40 holes.
  const enumerated = manifest?.available === true || !isReaderCacheAvailable() || app?.state?.prefs?.readerCache === false;
  const candidates = enumerated
    ? [...new Set([...loadedSet.keys(), ...memoryCache.keys(), ...manifestSet])].filter(chunk => Number.isSafeInteger(chunk) && chunk >= 1 && chunk <= limit).sort((a,b) => a-b)
    : Array.from({length:limit},(_,index) => index+1);
  let sampledChunks = enumerated ? limit : 0, checked = 0;
  if (signal?.aborted) throw new DOMException('검색 가능 범위 확인 취소', 'AbortError');
  for (const chunk of candidates) {
    if (checked % 40 === 0) await foreground?.wait();
    if (signal?.aborted) throw new DOMException('검색 가능 범위 확인 취소', 'AbortError');
    if (!enumerated) sampledChunks += 1;
    if (loadedSet.has(chunk)) {
      loadedChunks += 1;
      seen.add(chunk);
      chunks.push({ chunk, source: 'loaded' });
    } else if (memoryCache.has(chunk)) {
      memoryChunks += 1;
      seen.add(chunk);
      chunks.push({ chunk, source: 'memory' });
    } else if (manifestSet.has(chunk)) {
      cacheChunks += 1;
      seen.add(chunk);
      chunks.push({ chunk, source: 'search-manifest' });
    } else if (!enumerated) {
      await foreground?.wait();
      if (await readChunkPayloadFromCache(app, current, chunk, { touch:false })) {
        cacheChunks += 1;
        seen.add(chunk);
        chunks.push({ chunk, source: 'reader-cache' });
      }
    }
    if (++checked % 40 === 0) await sleepFrame();
  }
  const online = !!app.api?.isLocal || !isBrowserOffline();
  const cachedOrLoaded = seen.size;
  const serverFreeMissingChunks = Math.max(0, total - cachedOrLoaded);
  const searchableChunks = cacheOnly ? cachedOrLoaded : (online ? total : cachedOrLoaded);
  return {
    pass: cacheOnly ? SEARCH_CACHE_ONLY_CLIENT_UX_PASS : '',
    cacheOnly: !!cacheOnly,
    totalChunks: total,
    sampledChunks,
    truncated: limit < total,
    online,
    loadedChunks,
    memoryChunks,
    cacheChunks,
    cachedOrLoaded,
    searchableChunks,
    serverFreeMissingChunks,
    offlineMissingChunks: online ? 0 : serverFreeMissingChunks,
    searchCacheManifestPass: manifest?.pass || SEARCH_CACHE_MANIFEST_PASS,
    searchCacheManifestChunks: Number(manifest?.chunkCount) || manifestSet.size,
    searchCacheManifestMatchedChunks: chunks.filter(item => item.source === 'search-manifest').length,
    chunks
  };
}

export function collectMatches(app, chunks, q, current, limit = MAX_RESULTS) {
  if (!q || limit <= 0) return [];
  const re = new RegExp(escapeRegExp(q), 'gi');
  const out = [];
  chunks.forEach(chunk => {
    if (out.length >= limit) return;
    const text = String(chunk.content || '');
    const chunkNumber = Math.max(1, Math.round(Number(chunk.chunk) || 1));
    const totalChunks = Math.max(1, Number(chunk.totalChunks) || Number(current?.totalChunks) || chunkNumber);
    const novelId = chunk.novelId || current?.novel?.id || '';
    const episodeId = Object.prototype.hasOwnProperty.call(chunk, 'episodeId') ? chunk.episodeId : (current?.episode?.id || null);
    const episodeIndex = Number.isFinite(Number(chunk.episodeIndex)) ? Math.max(0, Math.round(Number(chunk.episodeIndex))) : Math.max(0, Number(current?.episodeIdx) || 0);
    const episodeCount = Math.max(1, Number(chunk.episodeCount) || Number(current?.novel?.episodes?.length) || 1);
    const title = chunk.title || current?.title || '';
    let match;
    re.lastIndex = 0;
    while (out.length < limit && (match = re.exec(text))) {
      const idx = Math.max(0, Number(match.index) || 0);
      const start = Math.max(0, idx - 70);
      const end = Math.min(text.length, idx + q.length + 90);
      out.push({
        novelId,
        episodeId,
        episodeTitle: chunk.episodeTitle || current?.episode?.title || '',
        episodeIndex,
        episodeCount,
        chunk: chunkNumber,
        totalChunks,
        index: idx,
        title,
        excerpt: text.slice(start, end),
        query: q,
        matchLength: q.length,
        source: chunk.__searchSource || chunk.source || '',
        textLength: text.length,
        resultFieldValidationPass: SEARCH_RESULT_FIELD_VALIDATION_PASS,
        documentRatio: resolveSearchDocumentRatio(app, current, { episodeId, episodeIndex, episodeCount, chunkNumber, totalChunks, index: idx, textLength: text.length })
      });
      if (match.index === re.lastIndex) re.lastIndex += 1;
    }
  });
  return out;
}

export function createSearchStats(mode = 'all', totalChunks = 0) {
  return {
    mode,
    totalChunks: Math.max(0, Number(totalChunks) || 0),
    processedChunks: 0,
    scannedChunks: 0,
    memoryChunks: 0,
    loadedChunks: 0,
    cacheChunks: 0,
    networkChunks: 0,
    skippedOfflineChunks: 0,
    failedChunks: 0,
    resultCount: 0,
    lastFailedChunk: 0,
    lastSkippedChunk: 0,
    lastError: '',
    failedChunkList: [],
    failedTargets: [],
    offlineTargets: [],
    skippedOfflineChunkList: [],
    skippedCacheOnlyChunks: 0,
    skippedCacheOnlyChunkList: [],
    cacheOnly: false,
    cacheOnlyAvailableChunks: 0,
    cacheOnlyMissingChunks: 0,
    cacheOnlyClientUxPass: '',
    retryChunks: [],
    startedAt: Date.now(),
    updatedAt: Date.now(),
    done: false,
    statCommitEvents: 0,
    statCommitCoalesced: 0,
    completeScanPass: SEARCH_ALL_CHUNKS_COMPLETE_SCAN_PASS,
    fullSearchDiagnosticsPass: SEARCH_FULL_SCAN_DIAGNOSTICS_PASS,
    resultFieldValidationPass: SEARCH_RESULT_FIELD_VALIDATION_PASS,
    expectedChunks: Math.max(0, Number(totalChunks) || 0),
    plannedChunks: Math.max(0, Number(totalChunks) || 0),
    firstPlannedChunk: totalChunks ? 1 : 0,
    lastPlannedChunk: Math.max(0, Number(totalChunks) || 0),
    expansionEvents: 0,
    expandedTotalChunksFrom: 0,
    expandedTotalChunksTo: 0,
    lastScannedChunk: 0,
    resultLimitReached: false,
    resultLimitReachedAtChunk: 0,
    completeScanDone: false,
    searchCompletionSummary: '',
    searchWorkerClientPass: '',
    workerChunks: 0,
    workerMatches: 0,
    workerFallbacks: 0,
    workerUnavailable: '',
    workerBatchPass: SEARCH_WORKER_BATCH_PASS,
    workerBatchSchedulePass: SEARCH_WORKER_BATCH_SCHEDULE_PASS,
    workerBatches: 0,
    workerBatchChunks: 0,
    workerMaxBatchSize: SEARCH_WORKER_BATCH_SIZE_MAX,
    fullScanConcurrencyTunePass: SEARCH_FULL_SCAN_CONCURRENCY_TUNE_PASS,
    liveFullScanConcurrencyPass: SEARCH_LIVE_FULL_SCAN_CONCURRENCY_PASS,
    multiEpisodeTargetConcurrencyPass: SEARCH_MULTI_EPISODE_TARGET_CONCURRENCY_PASS,
    workerBatchSizeTunePass: SEARCH_WORKER_BATCH_SIZE_TUNE_PASS,
    fullScanConcurrency: SEARCH_FULL_SCAN_CONCURRENCY_MAX,
    liveFullScanConcurrency: SEARCH_LIVE_FULL_SCAN_CONCURRENCY_MAX,
    multiEpisodeTargetConcurrency: 1,
    workerBatchSize: SEARCH_WORKER_BATCH_SIZE_MAX,
    searchServerLoadMitigationPass: SEARCH_SERVER_LOAD_MITIGATION_PASS,
    searchScanRequestHeader: SEARCH_SCAN_REQUEST_HEADER,
    searchScanContentRequests: 0,
    searchBlockManifestPolicyPass: 'v537-search-block-manifest-lazy-pass',
    searchBlockManifestPolicy: 'lazy-on-reader-jump',
    searchCacheManifestPass: '',
    searchCacheManifestChunks: 0,
    searchCacheManifestMatchedChunks: 0,
    searchWorkerAbortTerminatePass: ''
  };
}
export function searchSourceGroup(source = '') {
  const value = String(source || '').trim();
  if (value === 'network') return 'network';
  if (value === 'reader-cache' || value === 'loaded' || value === 'memory') return 'cache';
  return 'unknown';
}

export function searchResultMatchesFilter(result, filter = 'all') {
  const mode = normalizeSearchSourceFilter(filter);
  if (mode === 'all') return true;
  return searchSourceGroup(result?.source) === mode;
}

export function normalizeSearchSourceFilter(filter = 'all') {
  const value = String(filter || 'all').trim();
  return value === 'cache' || value === 'network' || value === 'unknown' ? value : 'all';
}

export function getSearchResultFilterSnapshot(app, results = [], filter = 'all') {
  const search = app?.state?.search || null;
  const list = Array.isArray(results) ? results : [];
  const mode = normalizeSearchSourceFilter(filter);
  const cache = search?.resultFilterSnapshotCache || null;
  if (cache && cache.pass === SEARCH_RESULT_FILTER_CACHE_PASS && cache.resultsRef === list && cache.filter === mode && cache.length === list.length) {
    return cache.snapshot;
  }
  const snapshot = buildSearchResultFilterSnapshot(list, mode);
  if (search) {
    const serial = (Number(search.resultFilterSnapshotSerial) || 0) + 1;
    search.resultFilterSnapshotSerial = serial;
    snapshot.serial = serial;
    search.resultFilterSnapshotCache = {
      pass: SEARCH_RESULT_FILTER_CACHE_PASS,
      resultsRef: list,
      filter: mode,
      length: list.length,
      snapshot
    };
  }
  return snapshot;
}

export function buildSearchResultFilterSnapshot(results = [], filter = 'all') {
  const list = Array.isArray(results) ? results : [];
  const mode = normalizeSearchSourceFilter(filter);
  const entries = [];
  const indexes = [];
  const sourceCounts = { all:0, cache:0, network:0, unknown:0 };
  list.forEach((result, index) => {
    sourceCounts.all += 1;
    const group = searchSourceGroup(result?.source);
    sourceCounts[group] = (sourceCounts[group] || 0) + 1;
    if (mode === 'all' || group === mode) {
      entries.push({ result, index });
      indexes.push(index);
    }
  });
  return {
    pass: SEARCH_RESULT_FILTER_CACHE_PASS,
    filter: mode,
    length: list.length,
    entries,
    indexes,
    sourceCounts,
    serial: 0
  };
}


export function formatSearchProgress(stats, resultCount = 0, done = false) {
  if (!stats) return '';
  const total = Math.max(0, Number(stats.totalChunks) || 0);
  const processed = getSearchProcessedCount(stats);
  const prefix = done ? (stats.failedChunks || stats.skippedOfflineChunks ? '일부 구간 미검색' : '검색 완료') : '검색 중';
  const modeLabel = getSearchModeLabel(stats);
  const percent = total ? `${Math.min(100, Math.round((processed / total) * 100))}%` : '';
  const pieces = [`${prefix}${modeLabel ? `(${modeLabel})` : ''}${percent ? ` ${percent}` : ''}`];
  if (total) pieces.push(`처리 ${processed}/${total}`);
  pieces.push(`결과 ${resultCount}`);
  if (Number(stats.episodeCount) > 1) pieces.push(`화 ${stats.currentEpisodeIndex || '-'} / ${stats.episodeCount}`);
  const warnings = [];
  if (stats.failedChunks) warnings.push(`실패 ${stats.failedChunks}`);
  if (stats.skippedOfflineChunks) warnings.push(`오프라인 누락 ${stats.skippedOfflineChunks}`);
  if (stats.skippedCacheOnlyChunks) warnings.push(`캐시 외 ${stats.skippedCacheOnlyChunks}`);
  if (stats.resultLimitReached) warnings.push(`${MAX_RESULTS}건 이후 결과 있음`);
  if (warnings.length) pieces.push(warnings.join(' · '));
  return pieces.join(' · ');
}

export function getSearchProcessedCount(stats = {}) {
  return Math.max(0, Number(stats.processedChunks) || (Number(stats.scannedChunks) || 0) + (Number(stats.skippedOfflineChunks) || 0) + (Number(stats.failedChunks) || 0));
}

export function getSearchModeLabel(stats = {}) {
  const mode = String(stats.mode || '');
  if (mode === 'all') return '전체/네트워크';
  if (mode === 'cache-only') return '캐시 검색';
  if (mode === 'loaded') return '표시중';
  if (mode.startsWith('retry')) return '재검색';
  return '';
}

export function buildSearchCompletionSummary(stats = {}, resultCount = 0) {
  const total = Math.max(0, Number(stats.totalChunks) || 0);
  const processed = getSearchProcessedCount(stats);
  const scanned = Math.max(0, Number(stats.scannedChunks) || 0);
  const failed = Math.max(0, Number(stats.failedChunks) || 0);
  const offlineMissing = Math.max(0, Number(stats.skippedOfflineChunks) || 0);
  const cacheOnlySkipped = Math.max(0, Number(stats.skippedCacheOnlyChunks) || 0);
  const cacheOnly = String(stats.mode || '') === 'cache-only';
  const complete = !!stats.completeScanDone || (cacheOnly && processed >= total);
  const planned = Math.max(0, Number(stats.plannedChunks) || total);
  const modeLabel = getSearchModeLabel(stats) || '검색';
  const pieces = [`${modeLabel} 요약`, complete ? (cacheOnly ? '캐시 범위 스캔 완료' : '전체 스캔 완료') : (cacheOnly ? '캐시 범위 스캔 미완료' : '전체 스캔 미완료'), `처리 ${processed}/${total || planned}`];
  if (scanned) pieces.push(`스캔 ${scanned}`);
  if (failed) pieces.push(`실패 ${failed}`);
  if (offlineMissing) pieces.push(`오프라인 누락 ${offlineMissing}`);
  if (cacheOnlySkipped) pieces.push(`캐시 외 제외 ${cacheOnlySkipped}`);
  if (stats.resultLimitReached) pieces.push(`${MAX_RESULTS}건 이후 결과 있음`);
  if (stats.expansionEvents) pieces.push(`chunk 수 확장 ${stats.expandedTotalChunksFrom || '-'}→${stats.expandedTotalChunksTo || total}`);
  if (stats.lastScannedChunk) pieces.push(`마지막 스캔 ${stats.lastScannedChunk}`);
  pieces.push(`결과 ${resultCount}`);
  return pieces.join(' · ');
}


function buildSearchScopeContexts(current) {
  if (!current) return [];
  const novel = current.novel || {};
  const episodes = Array.isArray(novel.episodes) ? novel.episodes : [];
  if (!current.episode || episodes.length <= 1) {
    return [{ current, episodeIndex: Number(current.episodeIdx) || 0, episodeTitle: current.episode?.title || current.title || '' }];
  }
  return episodes.map((episode, index) => {
    const sameEpisode = String(episode?.id || '') === String(current.episode?.id || '');
    const nextCurrent = sameEpisode ? current : {
      ...current,
      episode,
      episodeIdx: index,
      chunk: 1,
      totalChunks: Math.max(1, Number(episode?.totalChunks) || 1),
      title: `${novel.title || current.title || ''} · ${episode?.title || episode?.fileName || `화 ${index + 1}`}`
    };
    return {
      current: nextCurrent,
      episodeIndex: index,
      episodeTitle: episode?.title || episode?.fileName || `화 ${index + 1}`
    };
  });
}

function isLiveReaderSearchContext(app, current = null) {
  const live = app?.state?.current || null;
  if (!live || !current) return false;
  const liveNovelId = String(live?.novel?.id || '');
  const currentNovelId = String(current?.novel?.id || '');
  const liveEpisodeId = live?.episode?.id == null ? '' : String(live.episode.id);
  const currentEpisodeId = current?.episode?.id == null ? '' : String(current.episode.id);
  return !!liveNovelId && liveNovelId === currentNovelId && liveEpisodeId === currentEpisodeId;
}

function resolveSearchDocumentRatio(app, current, meta = {}) {
  const episodeCount = Math.max(1, Number(meta.episodeCount) || 1);
  if (episodeCount <= 1 || isLiveReaderSearchContext(app, current)) {
    return chunkCharToDocumentRatio(app, meta.chunkNumber, meta.index, meta.textLength);
  }
  const chunkPart = (Math.max(1, Number(meta.chunkNumber) || 1) - 1 + clamp01((Number(meta.index) || 0) / Math.max(1, Number(meta.textLength) || 1))) / Math.max(1, Number(meta.totalChunks) || 1);
  return clamp01((Math.max(0, Number(meta.episodeIndex) || 0) + chunkPart) / episodeCount);
}

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}


// A single per-run permit pool prevents episode concurrency multiplying chunk
// concurrency. Waiting reads revalidate the search before acquiring data.
function createSearchReadGate(limit, signal, foreground) {
  let active = 0;
  const waiting = [];
  return async function read(task) {
    while (active >= limit) await new Promise(resolve => waiting.push(resolve));
    active++;
    try { await foreground?.wait(); signal?.throwIfAborted(); return await task(); }
    finally { active--; waiting.shift()?.(); }
  };
}

async function scanSearchTargets(app, q, runId, signal, targets = [], { rootCurrent = null, results, stats, cacheOnly = false, foreground } = {}) {
  const list = Array.isArray(targets) ? targets : [];
  const concurrency = list.length > 1 ? resolveAdaptiveSearchConcurrency(app, { multiEpisode: true, noNetwork: cacheOnly }) : 1;
  stats.multiEpisodeTargetConcurrencyPass = SEARCH_MULTI_EPISODE_TARGET_CONCURRENCY_PASS;
  applySearchAdaptiveStats(stats, app?.state?.search?.adaptiveProfile || null);
  stats.multiEpisodeTargetConcurrency = concurrency;
  const readGate = list.length > 1 ? createSearchReadGate(resolveSearchConcurrency(app, false, cacheOnly), signal, foreground) : null;
  if (list.length <= 1 || concurrency <= 1) {
    for (const target of list) await scanSearchTarget(app, q, runId, signal, target, { rootCurrent, results, stats, cacheOnly, foreground, readGate });
    return;
  }
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, list.length) }, async () => {
    while (index < list.length) {
      const target = list[index++];
      await scanSearchTarget(app, q, runId, signal, target, { rootCurrent, results, stats, cacheOnly, foreground, readGate });
    }
  });
  await Promise.all(workers);
}

async function scanSearchTarget(app, q, runId, signal, target, { rootCurrent = null, results, stats, cacheOnly = false, foreground, readGate } = {}) {
  assertSearchActive(app, rootCurrent, runId, signal);
  const c = target.current;
  stats.currentEpisodeIndex = Number(target.episodeIndex) + 1;
  stats.currentEpisodeTitle = target.episodeTitle || c.title || '';
  let total = Math.max(1, Number(c.totalChunks) || 1);
  let scannedThrough = 0;
  const boundary = {};
  let chunks;
  if(cacheOnly){
    const preview=target.coverage || await buildSearchCoveragePreview(app,c,{signal,maxChunks:total,cacheOnly:true,foreground});
    const actualTotal = Math.max(total, preview.totalChunks || 0);
    stats.totalChunks += actualTotal - total;
    stats.expectedChunks = stats.plannedChunks = stats.totalChunks;
    total = c.totalChunks = actualTotal;
    chunks=preview.chunks.map(item=>item.chunk);
    const missing=total-chunks.length;
    stats.cacheOnlyAvailableChunks+=chunks.length;
    stats.cacheOnlyMissingChunks+=missing;
    if(missing){
      stats.skippedCacheOnlyChunks+=missing;
      stats.processedChunks+=missing;
      // Retain the detailed list without scheduling reads for the missing chunks.
      const cached=new Set(chunks);
      for(let n=1;n<=total;n++)if(!cached.has(n)){
        markUniqueSearchChunk(stats,'skippedCacheOnlyChunkList',n);stats.lastSkippedChunk=n;
      }
    }
  }else chunks=buildSequentialChunkList(1,total);
  do {
    assertSearchActive(app, rootCurrent, runId, signal);
    chunks = chunks.filter(chunk => chunk > scannedThrough);
    if (chunks.length) {
      await scanSearchChunks(app, q, runId, signal, chunks, { current: c, searchRootCurrent: rootCurrent, results, stats, status: true, noNetwork: cacheOnly, foreground, boundary, readGate });
      scannedThrough = Math.max(scannedThrough, chunks[chunks.length - 1] || scannedThrough);
    }
    const nextTotal = Math.max(total, Number(c.totalChunks) || 0, Number(stats.totalChunksByEpisode?.[String(c.episode?.id || 'single')]) || 0);
    if (cacheOnly || nextTotal <= total) break;
    stats.expansionEvents = (Number(stats.expansionEvents) || 0) + 1;
    stats.expandedTotalChunksFrom = Math.max(Number(stats.expandedTotalChunksFrom) || 0, stats.totalChunks);
    stats.totalChunks += nextTotal - total;
    stats.expectedChunks = stats.totalChunks;
    stats.plannedChunks = stats.totalChunks;
    stats.expandedTotalChunksTo = stats.totalChunks;
    total = nextTotal;
    c.totalChunks = total;
    chunks = buildSequentialChunkList(scannedThrough + 1, total);
    stats.lastPlannedChunk = total;
    commitSearchStats(app, stats);
  } while (chunks.length);
}

function searchBoundaryMatch(app, c, q, previous, item) {
  const text = String(item.text || '');
  if (!previous || previous.chunk + 1 !== item.chunk || !previous.textLength || !text.length ||
      (previous.hash && item.hash && previous.hash !== item.hash) ||
      (previous.end != null && item.start != null && previous.end !== item.start)) return null;
  const join = previous.content.length;
  const content = previous.content + text.slice(0, q.length - 1);
  const crossing = collectMatches(app, [{ ...previous, content }], q, c, q.length)
    .find(hit => hit.index < join && hit.index + hit.matchLength > join);
  if (!crossing) return null;
  const index = previous.textLength - join + crossing.index;
  return {...crossing, index, textLength:previous.textLength,
    documentRatio:resolveSearchDocumentRatio(app,c,{...crossing,index,chunkNumber:previous.chunk,textLength:previous.textLength})};
}

async function scanSearchChunks(app, q, runId, signal, chunks, { current, searchRootCurrent = null, results, stats, status = false, noNetwork = false, foreground, boundary = {}, readGate = null, retryEdges = false } = {}) {
  const c = current || app.state.current;
  const guardCurrent = searchRootCurrent || app.state.current;
  const useLiveMemory = isLiveReaderSearchContext(app, c);
  const writeToken = noNetwork ? null : await captureReaderCacheWrite(app);
  const selected = retryEdges ? new Set(chunks) : null;
  const retryResultKeys = retryEdges ? new Set(results.map(searchResultKey)) : null;
  let lastStatusAt = 0;
  for (let offset = 0; offset < chunks.length;) {
    await foreground?.wait();
    const batchSize = resolveSearchConcurrency(app, useLiveMemory, noNetwork);
    assertSearchActive(app, guardCurrent, runId, signal);
    const batch = chunks.slice(offset, offset + batchSize);
    const firstChunk = batch[0];
    const now = Date.now();
    if (status && app.els.nsearchStatus && (firstChunk === chunks[0] || now - lastStatusAt >= SEARCH_STATUS_INTERVAL_MS)) {
      app.els.nsearchStatus.textContent = formatSearchProgress(stats, results.length, false);
      lastStatusAt = now;
    }
    const fetchStartedAt = searchAdaptiveNow();
    // Start every read together, but publish the leading chunk without
    // holding its first result behind a slower request in the same batch.
    const read = chunk => resolveSearchChunkText(app, c, chunk, { useLiveMemory, noNetwork, signal, writeToken });
    const pending = batch.map(chunk => readGate ? readGate(() => read(chunk)) : read(chunk));
    const completed = Promise.all(pending).then(values => ({values}), error => ({error}));
    offset += batch.length;
    let consumed = 0;
    if (!results.length && pending.length > 1) {
      const first = await pending[0];
      await foreground?.wait();
      await consume([first]);
      consumed = 1;
    }
    const outcome = await completed;
    if (outcome.error) throw outcome.error;
    await foreground?.wait();
    const fetchElapsedMs = searchAdaptiveNow() - fetchStartedAt;
    applySearchAdaptiveStats(stats, recordSearchAdaptiveFeedback(app, { kind:'fetch', elapsedMs: fetchElapsedMs, count: batch.length }));
    if(consumed < batch.length) await consume(outcome.values.slice(consumed));
    await yieldToUi(app, guardCurrent, runId, signal);
  }

  async function consume(resolved) {
    const matchPayloads = [], boundaryMatches = [];
    for (const item of resolved) {
      assertSearchActive(app, guardCurrent, runId, signal);
      const chunk = Math.max(1, Number(item.chunk) || 1);
      if (item.skip === 'cache-only') { recordCacheOnlySkip(stats, chunk); continue; }
      if (item.skip === 'offline') { recordOfflineSkip(stats, chunk, c); continue; }
      if (item.error) { recordFailedChunk(stats, chunk, item.error, c); continue; }
      const text = String(item.text || '');
      const source = item.source || 'memory';
      c.totalChunks = Math.max(Number(c.totalChunks) || 1, Number(item.totalChunks) || 0) || c.totalChunks;
      stats.totalChunksByEpisode = stats.totalChunksByEpisode || {};
      stats.totalChunksByEpisode[String(c.episode?.id || 'single')] = Math.max(Number(stats.totalChunksByEpisode[String(c.episode?.id || 'single')]) || 0, Number(c.totalChunks) || 0);
      if (stats.searchScope !== 'novel-episodes' && stats.searchScope !== 'selected-chunks') { stats.totalChunks = Math.max(Number(stats.totalChunks) || 0, Number(c.totalChunks) || 0); stats.expectedChunks = stats.totalChunks; }
      recordSearchSource(stats, source);
      if (source === 'network') stats.searchScanContentRequests = (Number(stats.searchScanContentRequests) || 0) + 1;
      stats.scannedChunks += 1;
      stats.processedChunks += 1;
      stats.lastScannedChunk = chunk;
      stats.updatedAt = Date.now();
      if (!stats.resultLimitReached) {
        const payload = { chunk, title:c.title, content:text, totalChunks:c.totalChunks, novelId:c.novel?.id || '', episodeId:c.episode?.id || null, episodeTitle:c.episode?.title || '', episodeIndex:Number(c.episodeIdx) || 0, episodeCount:Math.max(1, Number(c.novel?.episodes?.length) || 1), __searchSource:source };
        if (q.length > 1) {
          const previous = boundary.previous;
          const currentBoundary = { ...payload, content:text.slice(1 - q.length), textLength:text.length, hash:item.hash, end:item.end };
          const crossing = searchBoundaryMatch(app,c,q,previous,item);
          if (crossing) boundaryMatches.push(crossing);
          if (retryEdges) {
            // The previous scan may have failed on either side of this chunk.
            // Fetch only adjacent non-selected chunks; never count these as
            // newly scanned or rescan their internal matches.
            const probe = async n => {
              await foreground?.wait();
              assertSearchActive(app,guardCurrent,runId,signal);
              const value = await resolveSearchChunkText(app,c,n,{useLiveMemory,noNetwork,signal,writeToken});
              assertSearchActive(app,guardCurrent,runId,signal);
              if (value.error || value.skip) {
                if(value.skip==='offline') recordOfflineSkip(stats,n,c,false);
                else recordFailedChunk(stats,n,value.error || new Error('boundary context unavailable'),c,false);
                return null;
              }
              return value;
            };
            if(chunk>1 && previous?.chunk!==chunk-1 && !selected.has(chunk-1)) {
              const left=await probe(chunk-1);
              if(left){const hit=searchBoundaryMatch(app,c,q,{...payload,chunk:left.chunk,content:left.text.slice(1-q.length),textLength:left.text.length,hash:left.hash,end:left.end,__searchSource:left.source},item);if(hit)boundaryMatches.push(hit);}
            }
            if(chunk<c.totalChunks && !selected.has(chunk+1)) {
              const right=await probe(chunk+1);
              if(right){const hit=searchBoundaryMatch(app,c,q,currentBoundary,right);if(hit)boundaryMatches.push(hit);}
            }
          }
          boundary.previous = currentBoundary;
        }
        matchPayloads.push(payload);
      }
    }
    if (matchPayloads.length && !stats.resultLimitReached) {
      const remaining = MAX_RESULTS - results.length;
      const workerResults = await collectMatchesBatchWithOptionalWorker(app, matchPayloads, q, c, retryEdges ? MAX_RESULTS + 1 : remaining + 1, stats, signal, foreground);
      await foreground?.wait();
      assertSearchActive(app, guardCurrent, runId, signal);
      let matches = boundaryMatches.length ? [...boundaryMatches, ...workerResults] : workerResults;
      if(retryResultKeys) matches=matches.filter(hit=>{const key=searchResultKey(hit);if(retryResultKeys.has(key))return false;retryResultKeys.add(key);return true;});
      // Another episode can publish while this batch is in the worker.
      const available = MAX_RESULTS - results.length;
      results.push(...matches.slice(0, available));
      stats.resultCount = results.length;
      if (matches.length > available && !stats.resultLimitReached) {
        stats.resultLimitReached = true;
        stats.resultLimitReachedAtChunk = matches[available].chunk;
      }
    }
    const firstResult=results.length && !app.state.search.resultCount;
    commitSearchStats(app, stats);
    if(status && firstResult && app.els.nsearchStatus) app.els.nsearchStatus.textContent=formatSearchProgress(stats,results.length,false);
    commitSearchResults(app, results, runId);
  }
}

async function resolveSearchChunkText(app, c, chunk, { useLiveMemory = false, noNetwork = false, signal = null, writeToken = null } = {}) {
  const safeChunk = Math.max(1, Number(chunk) || 1);
  try {
    signal?.throwIfAborted();
    const liveCache = useLiveMemory ? app.state.chunkTextCache : null;
    const loaded = useLiveMemory ? app.state.loadedChunks?.get?.(safeChunk) : null;
    let text = useLiveMemory ? app.state.chunkTextCache.get(safeChunk) : null;
    let source = text == null ? '' : 'memory';

    if (useLiveMemory && text == null && loaded && loaded.content != null) {
      text = String(loaded.content || '');
      source = 'loaded';
      app.state.chunkTextCache.set(safeChunk, text);
      limitMapSize(app.state.chunkTextCache, MAX_SEARCH_TEXT_CACHE, Array.from(app.state.loadedChunks.keys()));
    }

    let totalChunks = Number(c?.totalChunks) || safeChunk;
    let payload = loaded;
    if (text == null) {
      let data = await readChunkPayloadFromCache(app, c, safeChunk);
      signal?.throwIfAborted();
      if (data) {
        source = 'reader-cache';
      } else {
        if (noNetwork) return { chunk:safeChunk, skip:'cache-only' };
        if (isBrowserOffline() && !app.api?.isLocal) return { chunk:safeChunk, skip:'offline' };
        data = await app.api.content({ novelId:c.novel.id, episodeId:c.episode?.id || null, chunk:safeChunk, preprocess:app.state.prefs.preprocess }, { signal, headers: { [SEARCH_SCAN_REQUEST_HEADER]: '1' } });
        signal?.throwIfAborted();
        source = 'network';
        writeChunkPayloadToCache(app, c, Number(data.currentChunk) || safeChunk, data, null, writeToken).catch(() => {});
      }
      payload = data;
      text = String(data.content || '');
      totalChunks = Number(data.totalChunks) || totalChunks;
      if (liveCache && app.state.chunkTextCache===liveCache && isLiveReaderSearchContext(app,c)) {
        liveCache.set(safeChunk, text);
        limitMapSize(app.state.chunkTextCache, MAX_SEARCH_TEXT_CACHE, Array.from(app.state.loadedChunks.keys()));
      }
    }
    return { chunk:safeChunk, text, source, totalChunks, hash:payload?.contentHash, start:payload?.fileCharStart, end:payload?.fileCharEnd };
  } catch (error) {
    if (error && error.name === 'AbortError') throw error;
    return { chunk:safeChunk, error };
  }
}

function resolveSearchConcurrency(app, useLiveMemory = false, noNetwork = false) {
  return resolveAdaptiveSearchConcurrency(app, { useLiveMemory, noNetwork });
}


async function collectMatchesBatchWithOptionalWorker(app, chunkPayloads, q, current, limit, stats, signal, foreground) {
  const chunks = (Array.isArray(chunkPayloads) ? chunkPayloads : []).filter(Boolean);
  if (limit <= 0 || !chunks.length) return [];
  const out = [];
  let client;
  for (let offset = 0; offset < chunks.length && out.length < limit;) {
    await foreground?.wait();
    if (client === undefined) client = getSearchWorkerClient(app, stats);
    const adaptiveBatchSize = Math.max(1, resolveAdaptiveSearchWorkerBatchSize(app));
    const capped = chunks.slice(offset, offset + adaptiveBatchSize);
    offset += adaptiveBatchSize;
    const remaining = Math.max(0, limit - out.length);
    const fallback = () => collectMatches(app, capped, q, current, remaining);
    if (!client) {
      out.push(...fallback());
      continue;
    }
    try {
      const workerStartedAt = searchAdaptiveNow();
      const raw = await client.match({ chunks: capped, query:q, limit:remaining }, signal);
      const workerElapsedMs = Number(raw?.elapsedMs) || (searchAdaptiveNow() - workerStartedAt);
      await foreground?.wait();
      applySearchAdaptiveStats(stats, recordSearchAdaptiveFeedback(app, { kind:'worker', elapsedMs: workerElapsedMs, count: capped.length }));
      const workerResults = normalizeWorkerMatchResults(app, current, Array.isArray(raw?.results) ? raw.results : []);
      stats.searchWorkerClientPass = SEARCH_WORKER_CLIENT_PASS;
      stats.workerBatchPass = SEARCH_WORKER_BATCH_PASS;
      stats.workerBatchSchedulePass = SEARCH_WORKER_BATCH_SCHEDULE_PASS;
      stats.workerBatches = (Number(stats.workerBatches) || 0) + 1;
      stats.workerBatchChunks = (Number(stats.workerBatchChunks) || 0) + capped.length;
      stats.workerMaxBatchSize = Math.max(Number(stats.workerMaxBatchSize) || 0, capped.length);
      if (app?.state?.search?.searchWorkerWarmStart) stats.searchWorkerWarmStart = app.state.search.searchWorkerWarmStart;
      stats.workerChunks = (Number(stats.workerChunks) || 0) + capped.length;
      stats.workerMatches = (Number(stats.workerMatches) || 0) + workerResults.length;
      out.push(...workerResults.slice(0, remaining));
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw error;
      await foreground?.wait();
      stats.workerFallbacks = (Number(stats.workerFallbacks) || 0) + capped.length;
      stats.workerUnavailable = error?.message || String(error || 'worker unavailable');
      out.push(...fallback());
    }
  }
  return out;
}

function normalizeWorkerMatchResults(app, current, results = []) {
  return (Array.isArray(results) ? results : []).map(result => {
    const chunkNumber = Math.max(1, Math.round(Number(result?.chunk) || 1));
    const totalChunks = Math.max(1, Number(result?.totalChunks) || Number(current?.totalChunks) || chunkNumber);
    const episodeIndex = Number.isFinite(Number(result?.episodeIndex)) ? Math.max(0, Math.round(Number(result.episodeIndex))) : Math.max(0, Number(current?.episodeIdx) || 0);
    const episodeCount = Math.max(1, Number(result?.episodeCount) || Number(current?.novel?.episodes?.length) || 1);
    const textLength = Math.max(0, Number(result?.textLength) || 0);
    const index = Math.max(0, Number(result?.index) || 0);
    return {
      ...result,
      chunk: chunkNumber,
      totalChunks,
      episodeIndex,
      episodeCount,
      index,
      textLength,
      resultFieldValidationPass: result?.resultFieldValidationPass || SEARCH_RESULT_FIELD_VALIDATION_PASS,
      searchWorkerClientPass: SEARCH_WORKER_CLIENT_PASS,
      documentRatio: resolveSearchDocumentRatio(app, current, {
        episodeId: Object.prototype.hasOwnProperty.call(result || {}, 'episodeId') ? result.episodeId : (current?.episode?.id || null),
        episodeIndex,
        episodeCount,
        chunkNumber,
        totalChunks,
        index,
        textLength
      })
    };
  });
}

function getSearchWorkerClient(app, stats = null) {
  const search = app?.state?.search || null;
  if (!search) return null;
  if (search.workerDisabled) return null;
  if (search.workerClient?.pass === SEARCH_WORKER_CLIENT_PASS && typeof search.workerClient.match === 'function') return search.workerClient;
  if (typeof Worker === 'undefined') {
    if (stats) stats.workerUnavailable = 'Worker API unavailable';
    return null;
  }
  try {
    let nextId = 0;
    const pending = new Map();
    const workerUrl = app?.isLocalLibrary ? new URL('./search-worker.js', import.meta.url).href : SEARCH_WORKER_SCRIPT_URL;
    const worker = new Worker(workerUrl, { name:'txt-reader-search-worker' });
    const rejectAll = error => {
      for (const entry of pending.values()) entry.reject(error);
      pending.clear();
    };
    const client = {
      pass: SEARCH_WORKER_CLIENT_PASS,
      match(payload, signal = null) {
        if (signal?.aborted) return Promise.reject(new DOMException('검색 취소', 'AbortError'));
        const id = ++nextId;
        return new Promise((resolve, reject) => {
          const cleanup = () => signal?.removeEventListener?.('abort', onAbort);
          const onAbort = () => {
            pending.delete(id);
            cleanup();
            reject(new DOMException('검색 취소', 'AbortError'));
            if (pending.size === 0) {
              search.searchWorkerAbortTerminatePass = SEARCH_WORKER_ABORT_TERMINATE_PASS;
              try { worker.terminate?.(); } catch {}
              if (search.workerClient === client) search.workerClient = null;
            }
          };
          pending.set(id, {
            resolve(value) { cleanup(); resolve(value); },
            reject(error) { cleanup(); reject(error); }
          });
          signal?.addEventListener?.('abort', onAbort, { once:true });
          worker.postMessage({ id, type:'match', ...payload });
        });
      },
      terminate() {
        rejectAll(new Error('search worker terminated'));
        worker.terminate?.();
      }
    };
    const requestBuildReload = () => {
      globalThis.__TXT_READER_REQUIRE_UPDATE__?.({ source:'search-worker-build-mismatch' });
      globalThis.dispatchEvent?.(new CustomEvent('txt-reader:build-update-required', { detail:{ source:'search-worker-build-mismatch' } }));
    };
    worker.onmessage = event => {
      const data = event?.data || {};
      if (data.type === 'TXT_READER_BUILD_MISMATCH') {
        requestBuildReload();
        rejectAll(new Error('TXT_READER_BUILD_MISMATCH'));
        try { worker.terminate?.(); } catch {}
        return;
      }
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      if (data.ok) entry.resolve(data);
      else entry.reject(new Error(data.error || 'search worker failed'));
    };
    worker.onerror = event => {
      const message = event?.message || 'search worker error';
      if (String(message).includes('TXT_READER_BUILD_MISMATCH')) requestBuildReload();
      search.workerDisabled = true;
      search.workerUnavailable = message;
      rejectAll(new Error(message));
      try { worker.terminate?.(); } catch {}
    };
    search.workerClient = client;
    search.searchWorkerClientPass = SEARCH_WORKER_CLIENT_PASS;
    return client;
  } catch (error) {
    search.workerDisabled = true;
    search.workerUnavailable = error?.message || String(error || 'search worker unavailable');
    if (stats) stats.workerUnavailable = search.workerUnavailable;
    return null;
  }
}

const publishedSearchResults = new WeakMap();
function commitSearchResults(app, results, runId, options = {}) {
  const search = app?.state?.search;
  if (!search || runId !== search.runId) return;
  const now = Date.now();
  const force = !!options.force;
  const lastAt = Number(search.lastResultEventAt) || 0;
  if (!force && lastAt && now - lastAt < SEARCH_RESULT_PROGRESS_INTERVAL_MS
    && !(results.length && !search.resultCount)) return;
  const published=publishedSearchResults.get(search);
  if (!force && published?.results?.deref()===results && published.length===results.length) return;
  // The scan only appends to its private result buffer. Merge its newly
  // appended suffix with the previous sorted snapshot; keep stable ties and
  // dedupe AFTER merging (a later duplicate may sort before an older one).
  const appendOnly=published?.results?.deref()===results && published.runId===runId && published.length<=results.length && published.sorted===search.results;
  search.results = appendOnly ? mergeSearchResultRuns(published.sorted, results.slice(published.length)) : sortAndDedupeResults(results);
  if(typeof WeakRef==='function')publishedSearchResults.set(search,{results:new WeakRef(results),length:results.length,runId,sorted:search.results});
  search.resultCount = search.results.length;
  search.incrementalResultsPass = SEARCH_INCREMENTAL_RESULTS_PASS;
  search.concurrentFetchPass = SEARCH_CONCURRENT_FETCH_PASS;
  search.lastResultEventAt = now;
  try {
    window.dispatchEvent(new CustomEvent('txt-reader-search-results', { detail: { count: search.results.length, pass: SEARCH_INCREMENTAL_RESULTS_PASS } }));
  } catch {}
}

function commitSearchStats(app, stats, options = {}) {
  if (!app?.state?.search) return;
  const now = Date.now();
  const force = !!options.force || !!stats.done;
  const lastEventAt = Number(app.state.search.lastStatsEventAt) || 0;
  stats.statCommitEvents = Number(stats.statCommitEvents) || 0;
  stats.statCommitCoalesced = Number(stats.statCommitCoalesced) || 0;
  if (!force && lastEventAt && now - lastEventAt < SEARCH_STATUS_INTERVAL_MS) {
    stats.statCommitCoalesced += 1;
    // Keep scalar progress current for callers that read between UI events.
    // Lists are append-only within a scan; reuse immutable snapshots when
    // their identity and length have not changed.
    app.state.search.stats = cloneStats(stats);
    return;
  }
  stats.statCommitEvents += 1;
  app.state.search.lastStatsEventAt = now;
  app.state.search.stats = cloneStats(stats);
  try {
    window.dispatchEvent(new CustomEvent('txt-reader-search-stats', { detail: app.state.search.stats }));
  } catch {}
}

const statListSnapshots=new WeakMap();
function snapshotStatList(list){
  if(!Array.isArray(list))return [];
  const old=statListSnapshots.get(list);
  if(old?.length===list.length)return old.copy;
  const copy=list.slice();statListSnapshots.set(list,{length:list.length,copy});return copy;
}
function cloneStats(stats) {
  return {
    ...stats,
    failedTargets: snapshotStatList(stats.failedTargets),
    offlineTargets: snapshotStatList(stats.offlineTargets),
    failedChunkList: snapshotStatList(stats.failedChunkList),
    skippedOfflineChunkList: snapshotStatList(stats.skippedOfflineChunkList),
    skippedCacheOnlyChunkList: snapshotStatList(stats.skippedCacheOnlyChunkList),
    retryChunks: snapshotStatList(stats.retryChunks),
    completeScanPass: stats.completeScanPass || SEARCH_ALL_CHUNKS_COMPLETE_SCAN_PASS,
    fullSearchDiagnosticsPass: stats.fullSearchDiagnosticsPass || SEARCH_FULL_SCAN_DIAGNOSTICS_PASS,
    resultFieldValidationPass: stats.resultFieldValidationPass || SEARCH_RESULT_FIELD_VALIDATION_PASS,
    searchWorkerClientPass: stats.searchWorkerClientPass || '',
    workerChunks: Number(stats.workerChunks) || 0,
    workerMatches: Number(stats.workerMatches) || 0,
    workerFallbacks: Number(stats.workerFallbacks) || 0,
    workerUnavailable: stats.workerUnavailable || '',
    workerBatchPass: stats.workerBatchPass || SEARCH_WORKER_BATCH_PASS,
    workerBatchSchedulePass: stats.workerBatchSchedulePass || SEARCH_WORKER_BATCH_SCHEDULE_PASS,
    workerBatches: Number(stats.workerBatches) || 0,
    workerBatchChunks: Number(stats.workerBatchChunks) || 0,
    workerMaxBatchSize: Number(stats.workerMaxBatchSize) || SEARCH_WORKER_BATCH_SIZE_MAX,
    fullScanConcurrencyTunePass: stats.fullScanConcurrencyTunePass || SEARCH_FULL_SCAN_CONCURRENCY_TUNE_PASS,
    liveFullScanConcurrencyPass: stats.liveFullScanConcurrencyPass || SEARCH_LIVE_FULL_SCAN_CONCURRENCY_PASS,
    multiEpisodeTargetConcurrencyPass: stats.multiEpisodeTargetConcurrencyPass || SEARCH_MULTI_EPISODE_TARGET_CONCURRENCY_PASS,
    workerBatchSizeTunePass: stats.workerBatchSizeTunePass || SEARCH_WORKER_BATCH_SIZE_TUNE_PASS,
    fullScanConcurrency: Number(stats.fullScanConcurrency) || SEARCH_FULL_SCAN_CONCURRENCY_MAX,
    liveFullScanConcurrency: Number(stats.liveFullScanConcurrency) || SEARCH_LIVE_FULL_SCAN_CONCURRENCY_MAX,
    multiEpisodeTargetConcurrency: Number(stats.multiEpisodeTargetConcurrency) || 1,
    workerBatchSize: Number(stats.workerBatchSize) || SEARCH_WORKER_BATCH_SIZE_MAX,
    adaptiveSearchProfilePass: stats.adaptiveSearchProfilePass || '',
    adaptiveSearchFeedbackPass: stats.adaptiveSearchFeedbackPass || '',
    adaptiveSearchInputPressurePass: stats.adaptiveSearchInputPressurePass || '',
    adaptiveSearchClientTier: stats.adaptiveSearchClientTier || '',
    adaptiveSearchPressureEvents: Number(stats.adaptiveSearchPressureEvents) || 0,
    adaptiveSearchFeedbackEvents: Number(stats.adaptiveSearchFeedbackEvents) || 0,
    adaptiveSearchLastFeedback: stats.adaptiveSearchLastFeedback || null,
    adaptiveSearchLastAdjustment: stats.adaptiveSearchLastAdjustment || null,
    searchCacheManifestPass: stats.searchCacheManifestPass || '',
    searchCacheManifestChunks: Number(stats.searchCacheManifestChunks) || 0,
    searchCacheManifestMatchedChunks: Number(stats.searchCacheManifestMatchedChunks) || 0,
    searchWorkerWarmStartPass: SEARCH_WORKER_WARM_START_PASS,
    searchWorkerWarmStart: stats.searchWorkerWarmStart || null,
    searchWorkerAbortTerminatePass: stats.searchWorkerAbortTerminatePass || ''
  };
}

function recordSearchSource(stats, source) {
  if (source === 'loaded') stats.loadedChunks += 1;
  else if (source === 'reader-cache') stats.cacheChunks += 1;
  else if (source === 'network') stats.networkChunks += 1;
  else stats.memoryChunks += 1;
}

function searchChunkTarget(current, chunk) {
  return { novelId:getSearchRootNovelId(current), episodeId:current?.episode?.id ?? null,
    episodeLabel:current?.episode ? current.episode.title || `${(Number(current.episodeIdx) || 0) + 1}화` : '', chunk };
}

export function searchChunkKey({ novelId, episodeId, chunk }) {
  return JSON.stringify([novelId, episodeId, chunk]);
}

function recordOfflineSkip(stats, chunk, current, processed=true) {
  stats.offlineTargets.push(searchChunkTarget(current, chunk));
  stats.skippedOfflineChunks += 1;
  if(processed)stats.processedChunks += 1;
  stats.lastSkippedChunk = chunk;
  markUniqueSearchChunk(stats, 'skippedOfflineChunkList', chunk);
  stats.updatedAt = Date.now();
}

function recordCacheOnlySkip(stats, chunk) {
  stats.skippedCacheOnlyChunks += 1;
  stats.processedChunks += 1;
  stats.lastSkippedChunk = chunk;
  markUniqueSearchChunk(stats, 'skippedCacheOnlyChunkList', chunk);
  stats.updatedAt = Date.now();
}

function recordFailedChunk(stats, chunk, error, current, processed=true) {
  stats.failedTargets.push(searchChunkTarget(current, chunk));
  stats.failedChunks += 1;
  if(processed)stats.processedChunks += 1;
  stats.lastError = error?.message || String(error);
  stats.lastFailedChunk = chunk;
  markUniqueSearchChunk(stats, 'failedChunkList', chunk);
  stats.updatedAt = Date.now();
}

function searchResultKey(item){return JSON.stringify([item.novelId||'',item.episodeId||'',item.chunk||0,item.index||0,item.query||'']);}

const compareSearchResults=(a,b)=>(Number(a.episodeIndex)||0)-(Number(b.episodeIndex)||0)||(Number(a.chunk)||0)-(Number(b.chunk)||0)||(Number(a.index)||0)-(Number(b.index)||0);
function dedupeSortedResults(results){
  const seen=new Set();return results.filter(item=>{const key=searchResultKey(item);if(seen.has(key))return false;seen.add(key);return true;});
}
function sortAndDedupeResults(results) {
  return dedupeSortedResults((Array.isArray(results)?results:[]).slice().sort(compareSearchResults));
}
export function mergeSearchResultRuns(previous, appended){
  if(!appended.length)return previous;
  const next=appended.slice().sort(compareSearchResults),merged=[];let i=0,j=0;
  while(i<previous.length&&j<next.length)merged.push(compareSearchResults(previous[i],next[j])<=0?previous[i++]:next[j++]);
  while(i<previous.length)merged.push(previous[i++]);while(j<next.length)merged.push(next[j++]);
  return dedupeSortedResults(merged);
}

function buildSequentialChunkList(start, end) {
  const first = Math.max(1, Math.round(Number(start) || 1));
  const last = Math.max(first - 1, Math.round(Number(end) || 0));
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
}

function isBrowserOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function sleepFrame() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function getSearchRootNovelId(current = null) {
  return String(current?.novel?.id || current?.novelId || '');
}

function isSameSearchRoot(app, rootCurrent = null) {
  const rootNovelId = getSearchRootNovelId(rootCurrent);
  if (!rootNovelId) return rootCurrent === app?.state?.current;
  return rootNovelId === getSearchRootNovelId(app?.state?.current);
}

function assertSearchActive(app, current, runId, signal) {
  if (signal?.aborted || runId !== app.state.search.runId || !isSameSearchRoot(app, current)) {
    throw new DOMException('검색 취소', 'AbortError');
  }
  if (app?.state?.search) app.state.search.continueDuringNavigationPass = SEARCH_CONTINUE_DURING_NAVIGATION_PASS;
}

function yieldToUi(app, current, runId, signal) {
  return new Promise((resolve, reject) => {
    const finish = () => {
      try {
        assertSearchActive(app, current, runId, signal);
        resolve();
      } catch (error) {
        reject(error);
      }
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('검색 취소', 'AbortError'));
    };
    let timer = 0;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      cleanup();
      finish();
    }, 0);
  });
}
