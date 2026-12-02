const { createLibraryEpisodeNameHelpers, isStandaloneBook } = require('./library-episode-names');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { reuseLibraryCatalog } = require('./library-catalog-reuse');
const { sourceIdentity, statMtimeMs } = require('./metadata-source-identity');
const { PASS:LIBRARY_INCREMENTAL_SCAN_PASS, directorySignature, buildDirectoryReuseIndex, retryFullScan } = require('./library-incremental-scan');
const {resolveTrashRoot}=require('./library-trash-path');
const { loadJsonWithBackup, atomicWriteJsonAsync } = require('../repositories/json-file-store');
const { LIBRARY_TRASH_DIRNAME, LIBRARY_TRASH_MARKER, LIBRARY_TRASH_SCHEMA, LIBRARY_TRASH_PASS } = require('./library-trash-store');
const {
  LIBRARY_ASYNC_SIGNATURE_CHECK_PASS, LIBRARY_SIGNATURE_BACKOFF_PASS, LIBRARY_SIGNATURE_SHARD_ROTATION_PASS,
  LIBRARY_SIGNATURE_RECENT_PRIORITY_PASS, LIBRARY_SIGNATURE_ROOT_ONCE_PER_SWEEP_PASS,
  createLibrarySignatureCoordinator
} = require('./library-signature-coordinator');
const { LIBRARY_DURABLE_CATALOG_PASS, createLibraryDurableCatalogManager } = require('./library-durable-catalog-manager');
const { createLibrarySnapshotCoordinator } = require('./library-snapshot-coordinator');
const { createLibraryRuntimeMemoryStatus } = require('./library-runtime-memory-status');
const { LIBRARY_BUILD_CLASSIFICATION_PASS, classifyLibraryBuildEntries:classifyLibraryBuildEntriesRaw } = require('./library-build-classifier');
const { isIllustratedBundle, inspectImageZip, readZipIndex } = require('./illustrated-bundle-service');
const { isImageZipPath, stripSuffix, catalogSignature, match:matchPreset, ruleRevision } = require('./illustrated-presets');

const LIBRARY_CACHE_STRATEGY_PASS = 'v439-library-cache-strategy-pass';
const LIBRARY_CATALOG_PERFORMANCE_PASS = 'v453-library-catalog-performance-pass';
const NOVELS_API_PAYLOAD_BUDGET_PASS = 'v453-novels-api-payload-budget-pass';
const NOVELS_API_RESPONSE_CACHE_BUDGET_PASS = 'v453-novels-api-response-cache-budget-pass';
const LIBRARY_STALE_WHILE_REVALIDATE_PASS = 'v567-library-stale-while-revalidate-pass';
const LIBRARY_SHELF_INDEX_PASS = 'v567-library-shelf-index-pass';
const LIBRARY_COMPLETE_SCAN_PASS = 'v573-library-complete-scan-pass';
const LIBRARY_EPISODE_SEQUENCE_GROUPING_PASS = 'v628-library-episode-sequence-grouping-pass';
const LIBRARY_ASYNC_BUILD_PASS = 'v591-library-async-build-pass';
const LIBRARY_REQUEST_STABILITY_PASS = 'v646-library-request-stability-pass';
const LIBRARY_REQUEST_ABORT_PASS = 'v844-library-request-abort-pass';
const LIBRARY_BUILD_BOUNDED_SCAN_PASS = 'v847-library-build-bounded-scan-pass';
const LIBRARY_COLD_FAILURE_BACKOFF_PASS = 'v646-library-cold-failure-backoff-pass';
const LIBRARY_DURABLE_MUTATION_STATE_SCHEMA = 2;
const LIBRARY_DURABLE_MUTATION_STATE_PASS = 'v649-library-catalog-mutation-journal-pass';
const LIBRARY_INVALIDATION_STABILITY_PASS = 'v649-library-invalidation-stability-pass';
const LIBRARY_MUTATION_PREFLIGHT_PASS = 'v649-library-mutation-preflight-pass';
const LIBRARY_ASYNC_MUTATION_JOURNAL_PASS = 'v671-library-async-mutation-journal-pass';
const LIBRARY_SYNC_COLD_GUARD_PASS = 'v648-library-sync-cold-guard-pass';
const LIBRARY_INDEXED_LOOKUP_PASS = 'v707-library-indexed-lookup-pass';
const LIBRARY_MUTATION_OVERLAY_PASS = 'v802-library-mutation-overlay-pass';

function normalizeShelfSearchKey(novel) {
  return [novel && novel.title, novel && novel.categoryPath, ...(Array.isArray(novel && novel.category) ? novel.category : [])]
    .map(value => String(value || '').trim())
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase('ko-KR');
}

function createLibraryService(options = {}) {
  const LIBRARY_PATH = options.libraryPath;
  const encodeStableId = options.encodeStableId;
  const collator = options.collator || new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
  const contentService = options.contentService || null;
  const { isTxtDirEntry, sanitizeNodeName, normalizeTxtBaseName, isLikelyEpisodeFileName, normalizeDerivedEpisodeTitle, classifyDerivedEpisodeGroups } = createLibraryEpisodeNameHelpers({ collator });

  if (!LIBRARY_PATH) {
    throw new Error('libraryPath is required');
  }
  if (typeof encodeStableId !== 'function') {
    throw new Error('encodeStableId is required');
  }

  const configuredTrashRoot=resolveTrashRoot(LIBRARY_PATH,options.libraryTrashPath);
  async function isManagedTrashRootAsync() {
    const managed=new Set();
    for(const root of new Set([path.join(LIBRARY_PATH,LIBRARY_TRASH_DIRNAME),configuredTrashRoot])){
      try{const stat=await fs.promises.lstat(root);if(stat.isSymbolicLink()||!stat.isDirectory())continue;
        const markerPath=path.join(root,LIBRARY_TRASH_MARKER),markerStat=await fs.promises.lstat(markerPath);
        if(!markerStat.isFile()||markerStat.isSymbolicLink())continue;
        const marker=JSON.parse(await fs.promises.readFile(markerPath,'utf8'));
        if(Number(marker?.schemaVersion)===LIBRARY_TRASH_SCHEMA&&marker?.pass===LIBRARY_TRASH_PASS&&marker?.managed===true)managed.add(path.resolve(root));
      }catch{}
    }
    return managed;
  }

  function isVisibleLibraryDirectoryEntry(currentDir, entry, hideManagedTrash) {
    if (!entry || !entry.isDirectory || !entry.isDirectory()) return false;
    if (hideManagedTrash instanceof Set && hideManagedTrash.has(path.resolve(currentDir,entry.name))) return false;
    return true;
  }

  // libraryCacheTtlMs is retained as a compatibility alias, but it now controls
  // change-check cadence rather than forcing a full catalog rebuild.
  const LIBRARY_CHANGE_CHECK_TTL = Number.isFinite(Number(options.libraryChangeCheckTtlMs ?? options.libraryCacheTtlMs))
    ? Math.max(0, Number(options.libraryChangeCheckTtlMs ?? options.libraryCacheTtlMs))
    : 30000;
  const LIBRARY_DEEP_SIGNATURE_CHECK_TTL = Number.isFinite(Number(options.libraryDeepSignatureCheckTtlMs))
    ? Math.max(0, Number(options.libraryDeepSignatureCheckTtlMs))
    : LIBRARY_CHANGE_CHECK_TTL;
  const LIBRARY_DEEP_SIGNATURE_CHECK_MAX_TTL = Number.isFinite(Number(options.libraryDeepSignatureCheckMaxTtlMs))
    ? Math.max(LIBRARY_DEEP_SIGNATURE_CHECK_TTL, Number(options.libraryDeepSignatureCheckMaxTtlMs))
    : Math.max(LIBRARY_DEEP_SIGNATURE_CHECK_TTL, 300000);
  const LIBRARY_SIGNATURE_CHECK_CONCURRENCY = Number.isFinite(Number(options.librarySignatureCheckConcurrency))
    ? Math.max(1, Math.min(32, Number(options.librarySignatureCheckConcurrency)))
    : 8;
  const LIBRARY_BUILD_SCAN_CONCURRENCY = Number.isFinite(Number(options.libraryBuildScanConcurrency))
    ? Math.max(1, Math.min(16, Math.floor(Number(options.libraryBuildScanConcurrency))))
    : 4;
  // Full audits detect in-place edits which do not change directory mtime.
  // Demand-driven only; zero disables incremental reuse and automatic audits.
  const LIBRARY_FULL_SCAN_INTERVAL_MS = Number.isFinite(Number(options.libraryFullScanIntervalMs))
    ? Math.max(0, Math.min(7 * 86400000, Math.floor(Number(options.libraryFullScanIntervalMs))))
    : 3600000;
  const serviceStartedAt = Date.now();
  const LIBRARY_SIGNATURE_CHECK_SHARD_SIZE = Number.isFinite(Number(options.librarySignatureCheckShardSize))
    ? Math.max(8, Math.min(4096, Math.floor(Number(options.librarySignatureCheckShardSize))))
    : 256;
  const LIBRARY_SIGNATURE_CHECK_SHARD_MIN_INTERVAL_MS = Number.isFinite(Number(options.librarySignatureCheckShardMinIntervalMs))
    ? Math.max(10, Math.min(10000, Math.floor(Number(options.librarySignatureCheckShardMinIntervalMs))))
    : 100;
  const LIBRARY_SIGNATURE_PRIORITY_MAX = Number.isFinite(Number(options.librarySignaturePriorityMax))
    ? Math.max(1, Math.min(64, Math.floor(Number(options.librarySignaturePriorityMax))))
    : 8;
  const LIBRARY_SIGNATURE_PRIORITY_TTL_MS = Number.isFinite(Number(options.librarySignaturePriorityTtlMs))
    ? Math.max(1000, Math.min(30 * 60 * 1000, Math.floor(Number(options.librarySignaturePriorityTtlMs))))
    : 2 * 60 * 1000;
  const LIBRARY_REQUEST_COLD_WAIT_MS = Number.isFinite(Number(options.libraryRequestColdWaitMs))
    ? Math.max(500, Math.min(30000, Number(options.libraryRequestColdWaitMs)))
    : 4000;
  const LIBRARY_CATALOG_CACHE_PATH = String(options.catalogCachePath || '').trim();
  const LIBRARY_CATALOG_STATE_PATH = String(options.catalogStatePath || (LIBRARY_CATALOG_CACHE_PATH ? `${LIBRARY_CATALOG_CACHE_PATH}.state.json` : '')).trim();
  const ALLOW_SYNCHRONOUS_COLD_BUILD = false;
  const LIBRARY_CATALOG_CACHE_COMPRESSION_LEVEL = Number.isFinite(Number(options.catalogCacheCompressionLevel))
    ? Math.max(1, Math.min(9, Number(options.catalogCacheCompressionLevel)))
    : 6;
  const LIBRARY_CATALOG_CACHE_WRITE_DELAY_MS = Number.isFinite(Number(options.catalogCacheWriteDelayMs))
    ? Math.max(0, Math.min(60000, Number(options.catalogCacheWriteDelayMs)))
    : 5000;
  const writeMutationStateAsync = typeof options.writeMutationStateAsync === 'function'
    ? options.writeMutationStateAsync
    : atomicWriteJsonAsync;
  const LIBRARY_COLD_FAILURE_BACKOFF_BASE_MS = Number.isFinite(Number(options.coldFailureBackoffBaseMs))
    ? Math.max(1000, Math.min(60000, Number(options.coldFailureBackoffBaseMs)))
    : 5000;
  const LIBRARY_COLD_FAILURE_BACKOFF_MAX_MS = Number.isFinite(Number(options.coldFailureBackoffMaxMs))
    ? Math.max(LIBRARY_COLD_FAILURE_BACKOFF_BASE_MS, Math.min(600000, Number(options.coldFailureBackoffMaxMs)))
    : 120000;
  const LIBRARY_ROOT_HASH = crypto.createHash('sha256').update(path.resolve(LIBRARY_PATH)).digest('hex');
  const libraryCacheMetrics = {
    rootSignatureCalls: 0,
    directorySignatureCalls: 0,
    deepSignatureChecks: 0,
    libraryCacheHits: 0,
    libraryCacheMisses: 0,
    dirScanCacheHits: 0,
    dirScanCacheMisses: 0,
    dirScanCacheEvictions: 0,
    staleSnapshotServes: 0,
    backgroundRefreshScheduled: 0,
    backgroundRefreshCompleted: 0,
    backgroundRefreshFailed: 0,
    asyncSignatureChecksScheduled: 0,
    asyncSignatureChecksCompleted: 0,
    asyncSignatureChecksFailed: 0,
    asyncSignatureChangesDetected: 0,
    signatureShardsChecked: 0,
    signatureSweepsCompleted: 0,
    signatureSweepDirectoriesChecked: 0,
    signaturePriorityTouches: 0,
    signaturePriorityTargetsChecked: 0,
    signatureSweepRootTargetsChecked: 0,
    asyncBuildsStarted: 0,
    asyncBuildsCompleted: 0,
    asyncBuildsFailed: 0,
    asyncBuildInflightJoins: 0,
    synchronousColdBuilds: 0,
    requestColdWaits: 0,
    requestColdTimeouts: 0,
    requestColdAborts: 0,
    requestColdBackoffRejects: 0,
    durableCatalogLoads: 0,
    durableCatalogLoadFailures: 0,
    durableCatalogWrites: 0,
    durableCatalogWriteFailures: 0,
    durableCatalogWriteCoalesces: 0,
    mutationStateLoads: 0,
    mutationStateWrites: 0,
    mutationStateWriteFailures: 0,
    invalidations: 0,
    tombstonesApplied: 0,
    tombstoneMatcherBuilds: 0,
    mutationOverlayBuilds: 0,
    deferredMutationInvalidations: 0,
    deferredMutationRefreshFlushes: 0,
    synchronousColdBuildRejects: 0,
    buildDirectoriesClassified: 0,
    buildEntriesClassified: 0,
    buildEpisodeSorts: 0
  };
  const novelsApiMetrics = {
    marker: LIBRARY_CATALOG_PERFORMANCE_PASS,
    payloadBudgetPass: NOVELS_API_PAYLOAD_BUDGET_PASS,
    responseCacheBudgetPass: NOVELS_API_RESPONSE_CACHE_BUDGET_PASS,
    requests: 0,
    serialized: 0,
    responseCacheHits: 0,
    responseCacheMisses: 0,
    responseCacheSkips: 0,
    responseCacheBytes: 0,
    lastCacheSkipReason: '',
    lastSerializeMs: 0,
    lastPayloadBytes: 0,
    lastNovelCount: 0,
    maxPayloadBytes: 0,
    maxSerializeMs: 0,
    lastAt: 0
  };
  let mutationJournalTail = Promise.resolve();
  const libraryCache = {
    data: null,
    time: 0,
    signature: '',
    buildCount: 0,
    lastBuildMs: 0,
    lastBuildAt: 0,
    buildProgress: null,
    lastFullScanAt: 0,
    lastFullScanAttemptAt: 0,
    directorySignatures: new Map(),
    titleData: [],
    novelById: new Map(),
    novelByAlias: null,
    aliasIndexBuilds: 0,
    lastDeepSignatureCheckAt: 0,
    refreshScheduled: false,
    refreshInProgress: false,
    refreshHandle: null,
    lastRefreshReason: '',
    lastRefreshError: '',
    signatureCheckScheduled: false,
    signatureCheckInProgress: false,
    signatureCheckPromise: null,
    signatureCheckHandle: null,
    signatureGeneration: 0,
    signatureCheckCursor: 0,
    signaturePriorityPaths: new Map(),
    lastSignaturePriorityTouchAt: 0,
    lastSignaturePriorityPath: '',
    lastSignaturePriorityTargetCount: 0,
    signatureSweepStartedAt: 0,
    signatureSweepIoMs: 0,
    signatureSweepCheckedCount: 0,
    signatureSweepShardCount: 0,
    signatureSweepNextAt: 0,
    lastSignatureSweepTargetCount: 0,
    lastSignatureSweepShardCount: 0,
    lastSignatureSweepCheckedCount: 0,
    lastSignatureSweepDurationMs: 0,
    effectiveDeepSignatureCheckTtlMs: LIBRARY_DEEP_SIGNATURE_CHECK_TTL,
    lastSignatureCheckStartedAt: 0,
    lastSignatureCheckCompletedAt: 0,
    lastSignatureCheckDurationMs: 0,
    lastSignatureCheckTargetCount: 0,
    lastSignatureChangedPath: '',
    lastSignatureCheckError: '',
    buildPromise: null,
    durableCatalogLoaded: false,
    durableCatalogSource: 'none',
    durableCatalogLoadedAt: 0,
    durableCatalogWrittenAt: 0,
    durableCatalogJsonBytes: 0,
    durableCatalogCompressedBytes: 0,
    durableCatalogLastError: '',
    coldFailureCount: 0,
    coldFailureBackoffUntil: 0,
    lastColdFailureAt: 0,
    lastColdFailureCode: '',
    catalogGeneration: 0,
    mutationGeneration: 0,
    committedGeneration: 0,
    catalogDirty: false,
    mutationStateLoaded: false,
    mutationTombstones: [],
    mutationStateLastError: '',
    refreshAfterBuild: false,
    mutationTombstoneRevision: 0,
    mutationMatcherKey: '',
    mutationMatcher: null,
    visibleDataKey: '',
    visibleData: null,
    visibleTitleDataKey: '',
    visibleTitleData: null,
    deferredMutationRefreshPending: false
  };
  function resolveCachedDirectoryPath(relativePath) {
    const root = path.resolve(LIBRARY_PATH);
    const normalized = String(relativePath == null ? '' : relativePath).replace(/\\/g, '/');
    if (normalized === '') return root;
    if (normalized.startsWith('/') || normalized.split('/').includes('..')) return '';
    const resolved = path.resolve(root, normalized);
    return resolved.startsWith(root + path.sep) ? resolved : '';
  }

  function normalizeCategoryPath(value) {
    return String(value || '').split('>').map(part => part.trim()).filter(Boolean).join(' > ');
  }

  function normalizeRelativeLibraryPath(value) {
    const normalized = String(value || '').replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(part => part && part !== '.').join('/');
    return normalized.split('/').includes('..') ? '' : normalized;
  }

  function normalizeMutationValues(values, normalizer = value => String(value || '').trim()) {
    return Array.from(new Set((Array.isArray(values) ? values : [values]).map(normalizer).filter(Boolean)));
  }

  function normalizeMutationTombstone(input = {}, generation = 0) {
    return {
      id:String(input.id || `mutation-${Math.max(0, Number(generation) || 0)}-${crypto.randomBytes(6).toString('hex')}`).slice(0, 160),
      generation:Math.max(0, Number(generation) || 0),
      at:Math.max(0, Number(input.at) || Date.now()),
      reason:String(input.reason || 'library-mutation').slice(0, 160),
      pending:input.pending === true,
      novelIds:normalizeMutationValues(Array.isArray(input.novelIds) ? input.novelIds : input.novelId),
      categoryPaths:normalizeMutationValues(Array.isArray(input.categoryPaths) ? input.categoryPaths : input.categoryPath, normalizeCategoryPath),
      paths:normalizeMutationValues(Array.isArray(input.paths) ? input.paths : input.path, normalizeRelativeLibraryPath)
    };
  }

  function invalidateMutationOverlayCaches() {
    libraryCache.mutationTombstoneRevision += 1;
    libraryCache.mutationMatcherKey = '';
    libraryCache.mutationMatcher = null;
    libraryCache.visibleDataKey = '';
    libraryCache.visibleData = null;
    libraryCache.visibleTitleDataKey = '';
    libraryCache.visibleTitleData = null;
  }

  function mutationPrefixMatches(value, prefixes, delimiter) {
    const normalized = String(value || '');
    if (!normalized || !(prefixes instanceof Set) || !prefixes.size) return false;
    if (prefixes.has(normalized)) return true;
    let cursor = normalized.length;
    while (cursor > 0) {
      const next = normalized.lastIndexOf(delimiter, cursor - 1);
      if (next < 0) break;
      if (prefixes.has(normalized.slice(0, next))) return true;
      cursor = next;
    }
    return false;
  }

  function buildMutationMatcher(catalogGeneration = 0) {
    const generation = Math.max(0, Number(catalogGeneration) || 0);
    const key = `${generation}:${libraryCache.mutationTombstoneRevision}`;
    if (libraryCache.mutationMatcherKey === key && libraryCache.mutationMatcher) return libraryCache.mutationMatcher;
    const novelIds = new Set();
    const categoryPaths = new Set();
    const paths = new Set();
    for (const tombstone of libraryCache.mutationTombstones || []) {
      if (Number(tombstone && tombstone.generation) <= generation) continue;
      for (const value of tombstone.novelIds || []) novelIds.add(String(value || ''));
      for (const value of tombstone.categoryPaths || []) categoryPaths.add(normalizeCategoryPath(value));
      for (const value of tombstone.paths || []) paths.add(normalizeRelativeLibraryPath(value));
    }
    novelIds.delete(''); categoryPaths.delete(''); paths.delete('');
    const matcher = { novelIds, categoryPaths, paths, empty:novelIds.size === 0 && categoryPaths.size === 0 && paths.size === 0, key };
    libraryCache.mutationMatcherKey = key;
    libraryCache.mutationMatcher = matcher;
    libraryCacheMetrics.tombstoneMatcherBuilds += 1;
    return matcher;
  }

  function novelMatchesMutationMatcher(novel, matcher) {
    if (!novel || !matcher || matcher.empty) return false;
    const novelId = String(novel.id || '');
    if (novelId && matcher.novelIds.has(novelId)) return true;
    const categoryPath = normalizeCategoryPath(novel.categoryPath || '');
    if (mutationPrefixMatches(categoryPath, matcher.categoryPaths, ' > ')) return true;
    // The common id/category-only tombstone needs no path normalization.
    if (!matcher.paths.size) return false;
    if (mutationPrefixMatches(normalizeRelativeLibraryPath(novel.singlePath), matcher.paths, '/')) return true;
    if (mutationPrefixMatches(normalizeRelativeLibraryPath(novel.path), matcher.paths, '/')) return true;
    if (mutationPrefixMatches(normalizeRelativeLibraryPath(novel.fileName), matcher.paths, '/')) return true;
    // Do not allocate and normalize the entire episode list unless needed.
    if (Array.isArray(novel.episodes)) for (const episode of novel.episodes) {
      if (mutationPrefixMatches(normalizeRelativeLibraryPath(episode && episode.path), matcher.paths, '/')) return true;
    }
    return false;
  }

  function currentMutationOverlayKey() {
    return `${Math.max(0, Number(libraryCache.catalogGeneration) || 0)}:${libraryCache.mutationTombstoneRevision}`;
  }

  function getVisibleLibraryData() {
    if (!Array.isArray(libraryCache.data)) return libraryCache.data;
    const matcher = buildMutationMatcher(libraryCache.catalogGeneration);
    if (matcher.empty) return libraryCache.data;
    const key = currentMutationOverlayKey();
    if (libraryCache.visibleDataKey === key && Array.isArray(libraryCache.visibleData)) return libraryCache.visibleData;
    const filtered = libraryCache.data.filter(novel => !novelMatchesMutationMatcher(novel, matcher));
    libraryCacheMetrics.tombstonesApplied += Math.max(0, libraryCache.data.length - filtered.length);
    libraryCacheMetrics.mutationOverlayBuilds += 1;
    libraryCache.visibleDataKey = key;
    libraryCache.visibleData = filtered;
    return filtered;
  }

  function getVisibleTitleData() {
    const source = Array.isArray(libraryCache.titleData) && libraryCache.titleData.length
      ? libraryCache.titleData
      : (Array.isArray(libraryCache.data) ? libraryCache.data : []);
    const matcher = buildMutationMatcher(libraryCache.catalogGeneration);
    if (matcher.empty) return source;
    const key = currentMutationOverlayKey();
    if (libraryCache.visibleTitleDataKey === key && Array.isArray(libraryCache.visibleTitleData)) return libraryCache.visibleTitleData;
    // Preserve title order while reusing the already evaluated catalog overlay.
    // Both views contain the same novel objects (titleData is a sorted copy).
    const visible = getVisibleLibraryData();
    const accepted = new Set(visible);
    const filtered = source.filter(novel => accepted.has(novel));
    libraryCache.visibleTitleDataKey = key;
    libraryCache.visibleTitleData = filtered;
    return filtered;
  }

  function compactMutationTombstones(items = libraryCache.mutationTombstones, committedGeneration = libraryCache.committedGeneration) {
    const active = (Array.isArray(items) ? items : [])
      .map(item => normalizeMutationTombstone(item, item && item.generation))
      .filter(item => item.generation > Math.max(0, Number(committedGeneration) || 0));
    const pending = [];
    const novelIds = new Set();
    const categoryPaths = new Set();
    const paths = new Set();
    let maxGeneration = 0;
    let earliestAt = Date.now();
    for (const item of active) {
      maxGeneration = Math.max(maxGeneration, item.generation);
      earliestAt = Math.min(earliestAt, item.at || earliestAt);
      if (item.pending) { pending.push(item); continue; }
      for (const value of item.novelIds) novelIds.add(value);
      for (const value of item.categoryPaths) categoryPaths.add(value);
      for (const value of item.paths) paths.add(value);
    }
    const compacted = [];
    if (novelIds.size || categoryPaths.size || paths.size) {
      compacted.push(normalizeMutationTombstone({
        id:`committed-${maxGeneration}`,
        generation:maxGeneration,
        at:earliestAt,
        reason:'compacted-library-mutations',
        pending:false,
        novelIds:[...novelIds],
        categoryPaths:[...categoryPaths],
        paths:[...paths]
      }, maxGeneration));
    }
    return compacted.concat(pending).sort((left, right) => left.generation - right.generation || left.id.localeCompare(right.id));
  }

  function loadCatalogMutationState() {
    if (!LIBRARY_CATALOG_STATE_PATH) return false;
    try {
      const loaded = loadJsonWithBackup(LIBRARY_CATALOG_STATE_PATH, null);
      const state = loaded && loaded.ok ? loaded.data : null;
      if (!state || ![1, LIBRARY_DURABLE_MUTATION_STATE_SCHEMA].includes(Number(state.schemaVersion)) || !['v648-library-catalog-mutation-state-pass', LIBRARY_DURABLE_MUTATION_STATE_PASS].includes(state.pass)) return false;
      if (String(state.libraryRootHash || '') !== LIBRARY_ROOT_HASH) return false;
      libraryCache.mutationGeneration = Math.max(0, Number(state.mutationGeneration) || 0);
      libraryCache.committedGeneration = Math.max(0, Number(state.committedGeneration) || 0);
      libraryCache.catalogDirty = libraryCache.mutationGeneration > libraryCache.committedGeneration;
      libraryCache.mutationTombstones = compactMutationTombstones(Array.isArray(state.tombstones) ? state.tombstones : [], libraryCache.committedGeneration);
      libraryCache.mutationStateLoaded = true;
      libraryCacheMetrics.mutationStateLoads += 1;
      return true;
    } catch (error) {
      libraryCache.mutationStateLastError = error && error.message || String(error || 'catalog mutation state load failed');
      return false;
    }
  }

  function buildCatalogMutationStatePayload(overrides = {}) {
    const mutationGeneration = Math.max(0, Number(
      Object.prototype.hasOwnProperty.call(overrides, 'mutationGeneration')
        ? overrides.mutationGeneration
        : libraryCache.mutationGeneration
    ) || 0);
    const committedGeneration = Math.max(0, Number(
      Object.prototype.hasOwnProperty.call(overrides, 'committedGeneration')
        ? overrides.committedGeneration
        : libraryCache.committedGeneration
    ) || 0);
    const sourceTombstones = Object.prototype.hasOwnProperty.call(overrides, 'tombstones')
      ? overrides.tombstones
      : libraryCache.mutationTombstones;
    const tombstones = compactMutationTombstones(Array.isArray(sourceTombstones) ? sourceTombstones : [], committedGeneration);
    return {
      schemaVersion:LIBRARY_DURABLE_MUTATION_STATE_SCHEMA,
      pass:LIBRARY_DURABLE_MUTATION_STATE_PASS,
      preflightPass:LIBRARY_MUTATION_PREFLIGHT_PASS,
      asyncJournalPass:LIBRARY_ASYNC_MUTATION_JOURNAL_PASS,
      libraryRootHash:LIBRARY_ROOT_HASH,
      mutationGeneration,
      committedGeneration,
      dirty:mutationGeneration > committedGeneration,
      tombstones,
      writtenAt:Date.now()
    };
  }

  async function persistCatalogMutationStateAsync(payload = buildCatalogMutationStatePayload()) {
    if (!LIBRARY_CATALOG_STATE_PATH) return true;
    try {
      await writeMutationStateAsync(LIBRARY_CATALOG_STATE_PATH, payload);
      libraryCache.mutationStateLastError = '';
      libraryCacheMetrics.mutationStateWrites += 1;
      return true;
    } catch (error) {
      libraryCache.mutationStateLastError = error && error.message || String(error || 'catalog mutation state write failed');
      libraryCacheMetrics.mutationStateWriteFailures += 1;
      throw error;
    }
  }

  function runMutationJournalOperation(task) {
    const run = mutationJournalTail.catch(() => {}).then(task);
    mutationJournalTail = run.then(() => undefined, () => undefined);
    return run;
  }

  function mutationStateUnavailableError(cause = null) {
    const error = new Error('library mutation journal could not be persisted');
    error.code = 'LIBRARY_MUTATION_STATE_UNAVAILABLE';
    error.status = 503;
    error.statusCode = 503;
    error.retryAfterSeconds = 5;
    error.pass = LIBRARY_MUTATION_PREFLIGHT_PASS;
    error.asyncJournalPass = LIBRARY_ASYNC_MUTATION_JOURNAL_PASS;
    if (cause) error.cause = cause;
    return error;
  }

  function beginLibraryMutation(options = {}) {
    return runMutationJournalOperation(async () => {
      const nextGeneration = Math.max(libraryCache.mutationGeneration || 0, libraryCache.catalogGeneration || 0) + 1;
      const tombstone = normalizeMutationTombstone({ ...options, pending:true }, nextGeneration);
      const nextTombstones = libraryCache.mutationTombstones.slice().concat(tombstone);
      const payload = buildCatalogMutationStatePayload({
        mutationGeneration:nextGeneration,
        tombstones:nextTombstones
      });
      try {
        await persistCatalogMutationStateAsync(payload);
      } catch (error) {
        throw mutationStateUnavailableError(error);
      }
      libraryCache.mutationGeneration = nextGeneration;
      libraryCache.catalogDirty = true;
      libraryCache.mutationTombstones = payload.tombstones;
      invalidateMutationOverlayCaches();
      return {
        pass:LIBRARY_MUTATION_PREFLIGHT_PASS,
        asyncJournalPass:LIBRARY_ASYNC_MUTATION_JOURNAL_PASS,
        id:tombstone.id,
        generation:tombstone.generation,
        tombstone,
        deferRefresh:options.deferRefresh === true
      };
    });
  }

  function abortLibraryMutation(token) {
    return runMutationJournalOperation(async () => {
      const id = String(token && token.id || '');
      if (!id) return false;
      const before = libraryCache.mutationTombstones.slice();
      const nextTombstones = before.filter(item => String(item && item.id || '') !== id);
      if (nextTombstones.length === before.length) return false;
      const nextDirty = libraryCache.mutationGeneration > libraryCache.committedGeneration && nextTombstones.length > 0;
      const payload = buildCatalogMutationStatePayload({ tombstones:nextTombstones });
      try {
        await persistCatalogMutationStateAsync(payload);
      } catch (_error) {
        libraryCache.catalogDirty = true;
        return false;
      }
      libraryCache.mutationTombstones = payload.tombstones;
      libraryCache.catalogDirty = nextDirty;
      invalidateMutationOverlayCaches();
      return true;
    });
  }

  function buildNovelIndexes(data, { ids = true, aliases: includeAliases = true } = {}) {
    const byId = ids ? new Map() : null;
    const byAlias = includeAliases ? new Map() : null;
    const ambiguousAliases = includeAliases ? new Set() : null;
    for (const novel of Array.isArray(data) ? data : []) {
      if (!novel || typeof novel !== 'object') continue;
      const id = String(novel.id || '').trim();
      if (id && byId) byId.set(id, novel);
      if (!includeAliases) continue;
      const aliases = new Set([
        id,
        ...(Array.isArray(novel.progressAliases) ? novel.progressAliases : []),
        ...(Array.isArray(novel.episodes) ? novel.episodes.map(episode => episode && episode.id) : [])
      ].map(value => String(value || '').trim()).filter(Boolean));
      for (const alias of aliases) {
        if (ambiguousAliases.has(alias)) continue;
        const current = byAlias.get(alias);
        if (!current || current === novel) byAlias.set(alias, novel);
        else {
          byAlias.delete(alias);
          ambiguousAliases.add(alias);
        }
      }
    }
    return { byId, byAlias, ambiguousAliases };
  }

  function refreshNovelIndexes(data = libraryCache.data) {
    // Keep canonical lookup hot; defer metadata alias lookup until requested.
    const indexes = buildNovelIndexes(data, { aliases:false });
    libraryCache.novelById = indexes.byId;
    libraryCache.novelByAlias = null;
    return indexes;
  }

  function applyCommittedMutationInvalidation(token) {
    libraryCacheMetrics.invalidations += 1;
    libraryCache.signatureGeneration += 1;
    resetLibrarySignatureSweep();
    libraryCache.catalogDirty = true;
    clearLibrarySignatureCheckHandle();
    libraryCache.signatureCheckInProgress = false;
    libraryCache.signatureCheckPromise = null;
    libraryCache.lastDeepSignatureCheckAt = 0;
    libraryCache.effectiveDeepSignatureCheckTtlMs = LIBRARY_DEEP_SIGNATURE_CHECK_TTL;
    libraryCache.lastSignatureCheckStartedAt = 0;
    libraryCache.lastSignatureCheckCompletedAt = 0;
    libraryCache.lastSignatureCheckDurationMs = 0;
    libraryCache.lastSignatureCheckTargetCount = 0;
    libraryCache.lastSignatureChangedPath = '';
    libraryCache.lastSignatureCheckError = '';
    invalidateMutationOverlayCaches();
    const deferRefresh = token && token.deferRefresh === true;
    if (!deferRefresh && Array.isArray(libraryCache.data)) {
      const previousData = libraryCache.data;
      const nextData = applyMutationTombstones(previousData, libraryCache.catalogGeneration);
      // A committed deletion/move only removes catalog entries; surviving objects
      // retain the established title ordering. Filter the already-sorted title
      // index instead of sorting 80k works again after every non-bulk mutation.
      if (Array.isArray(libraryCache.titleData)
          && libraryCache.titleData.length === previousData.length) {
        const retained = new Set(nextData);
        libraryCache.titleData = libraryCache.titleData.filter(novel => retained.has(novel));
      } else {
        // Cold/legacy catalogs without a complete title index still have a safe path.
        libraryCache.titleData = nextData.slice().sort((a, b) => {
          const titleCmp = collator.compare(a.title || '', b.title || '');
          return titleCmp || collator.compare(a.categoryPath || '', b.categoryPath || '');
        });
      }
      libraryCache.data = nextData;
      refreshNovelIndexes(libraryCache.data);
      libraryCache.time = Date.now();
      invalidateMutationOverlayCaches();
    }
    if (deferRefresh) {
      libraryCache.deferredMutationRefreshPending = true;
      libraryCacheMetrics.deferredMutationInvalidations += 1;
      return;
    }
    libraryCache.deferredMutationRefreshPending = false;
    if (libraryCache.buildPromise || libraryCache.refreshInProgress) libraryCache.refreshAfterBuild = true;
    else scheduleLibraryRefresh(`explicit-invalidation:${token && token.tombstone && token.tombstone.reason || 'library-mutation'}`);
  }

  function flushDeferredMutationInvalidation(reason = 'bulk-library-mutation') {
    if (!libraryCache.deferredMutationRefreshPending) return false;
    libraryCache.deferredMutationRefreshPending = false;
    libraryCacheMetrics.deferredMutationRefreshFlushes += 1;
    if (libraryCache.buildPromise || libraryCache.refreshInProgress) libraryCache.refreshAfterBuild = true;
    else scheduleLibraryRefresh(`deferred-invalidation:${String(reason || 'bulk-library-mutation').slice(0, 160)}`);
    return true;
  }

  function commitLibraryMutation(token) {
    return runMutationJournalOperation(async () => {
      const id = String(token && token.id || '');
      const index = libraryCache.mutationTombstones.findIndex(item => String(item && item.id || '') === id);
      if (index < 0) throw Object.assign(new Error('library mutation token is no longer active'), { code:'LIBRARY_MUTATION_TOKEN_INVALID', statusCode:409 });
      const nextTombstones = libraryCache.mutationTombstones.slice();
      nextTombstones[index] = { ...nextTombstones[index], pending:false };
      const payload = buildCatalogMutationStatePayload({ tombstones:nextTombstones });
      try {
        await persistCatalogMutationStateAsync(payload);
      } catch (error) {
        // Keep the in-memory token pending to match the last durable state. The
        // filesystem operation has already happened, so the caller receives a
        // recovery-required 503 and the pending tombstone remains protective.
        libraryCache.catalogDirty = true;
        throw error;
      }
      libraryCache.mutationTombstones = payload.tombstones;
      applyCommittedMutationInvalidation(token);
      return {
        pass:LIBRARY_INVALIDATION_STABILITY_PASS,
        preflightPass:LIBRARY_MUTATION_PREFLIGHT_PASS,
        asyncJournalPass:LIBRARY_ASYNC_MUTATION_JOURNAL_PASS,
        mutationGeneration:libraryCache.mutationGeneration,
        retainedCount:Array.isArray(libraryCache.data) ? libraryCache.data.length : 0,
        tombstone:token && token.tombstone || null,
        statePersisted:true
      };
    });
  }

  function applyMutationTombstones(data, catalogGeneration = 0) {
    if (!Array.isArray(data)) return data;
    const matcher = buildMutationMatcher(catalogGeneration);
    if (matcher.empty) return data;
    const filtered = data.filter(novel => !novelMatchesMutationMatcher(novel, matcher));
    libraryCacheMetrics.tombstonesApplied += Math.max(0, data.length - filtered.length);
    return filtered;
  }

  function markCatalogGenerationCommitted(generation) {
    return runMutationJournalOperation(async () => {
      const committed = Math.max(libraryCache.committedGeneration || 0, Math.max(0, Number(generation) || 0));
      const nextTombstones = libraryCache.mutationGeneration <= committed
        ? []
        : (libraryCache.mutationTombstones || []).filter(item => Number(item && item.generation) > committed);
      const payload = buildCatalogMutationStatePayload({
        committedGeneration:committed,
        tombstones:nextTombstones
      });
      try {
        await persistCatalogMutationStateAsync(payload);
      } catch (error) {
        throw mutationStateUnavailableError(error);
      }
      libraryCache.committedGeneration = committed;
      libraryCache.mutationTombstones = payload.tombstones;
      libraryCache.catalogDirty = libraryCache.mutationGeneration > committed;
      invalidateMutationOverlayCaches();
      return true;
    });
  }

  const snapshotListeners = new Set();
  function subscribeLibrarySnapshot(listener) {
    if (typeof listener !== 'function') throw new TypeError('library snapshot listener must be a function');
    snapshotListeners.add(listener);
    return () => snapshotListeners.delete(listener);
  }
  function notifyLibrarySnapshot(data) {
    for (const listener of snapshotListeners) {
      try { listener(data); } catch { /* Preparation must not invalidate a committed catalog. */ }
    }
  }
  let snapshotCoordinator = null;
  const signatureCoordinator = createLibrarySignatureCoordinator({
    resourceScheduler:options.resourceScheduler,
    libraryPath:LIBRARY_PATH,
    libraryCache,
    metrics:libraryCacheMetrics,
    resolveCachedDirectoryPath,
    scheduleLibraryRefresh:(...args) => snapshotCoordinator ? snapshotCoordinator.scheduleLibraryRefresh(...args) : false,
    baseTtlMs:LIBRARY_DEEP_SIGNATURE_CHECK_TTL,
    maxTtlMs:LIBRARY_DEEP_SIGNATURE_CHECK_MAX_TTL,
    concurrency:LIBRARY_SIGNATURE_CHECK_CONCURRENCY,
    shardSize:LIBRARY_SIGNATURE_CHECK_SHARD_SIZE,
    shardMinIntervalMs:LIBRARY_SIGNATURE_CHECK_SHARD_MIN_INTERVAL_MS,
    priorityMax:LIBRARY_SIGNATURE_PRIORITY_MAX,
    priorityTtlMs:LIBRARY_SIGNATURE_PRIORITY_TTL_MS
  });
  const {
    getLibraryRootSignature,
    clearLibrarySignatureCheckHandle,
    resetLibrarySignatureSweep,
    touchLibrarySignaturePriority,
    scheduleLibrarySignatureCheck
  } = signatureCoordinator;

  const durableCatalogManager = createLibraryDurableCatalogManager({
    libraryPath:LIBRARY_PATH,
    cachePath:LIBRARY_CATALOG_CACHE_PATH,
    storage:options.catalogStorage || 'json',
    compressionLevel:LIBRARY_CATALOG_CACHE_COMPRESSION_LEVEL,
    writeDelayMs:LIBRARY_CATALOG_CACHE_WRITE_DELAY_MS,
    libraryRootHash:LIBRARY_ROOT_HASH,
    fileTypeSignature:catalogSignature(),
    catalogTrashRoot:configuredTrashRoot,
    libraryCache,
    metrics:libraryCacheMetrics,
    collator,
    resolveCachedDirectoryPath,
    applyMutationTombstones,
    refreshNovelIndexes,
    markCatalogGenerationCommitted,
    waitForMutationJournal:() => mutationJournalTail.catch(() => {})
  });
  const {
    restoreDurableCatalogSnapshot,
    persistDurableCatalogNow,
    scheduleDurableCatalogPersist,
    closeDurableCatalogCache
  } = durableCatalogManager;

  snapshotCoordinator = createLibrarySnapshotCoordinator({
    resourceScheduler:options.resourceScheduler,
    libraryPath:LIBRARY_PATH,
    libraryCache,
    metrics:libraryCacheMetrics,
    buildLibraryDetailedAsync,
    refreshNovelIndexes,
    invalidateMutationOverlayCaches,
    clearLibrarySignatureCheckHandle,
    resetLibrarySignatureSweep,
    getLibraryRootSignature,
    scheduleDurableCatalogPersist,
    onSnapshotCommitted:notifyLibrarySnapshot,
    deepSignatureBaseTtlMs:LIBRARY_DEEP_SIGNATURE_CHECK_TTL,
    coldFailureBackoffBaseMs:LIBRARY_COLD_FAILURE_BACKOFF_BASE_MS,
    coldFailureBackoffMaxMs:LIBRARY_COLD_FAILURE_BACKOFF_MAX_MS
  });
  const {
    refreshLibraryCacheAsync,
    scheduleLibraryRefresh
  } = snapshotCoordinator;

  function createColdBuildBackoffError(now = Date.now()) {
    const remainingMs = Math.max(0, (Number(libraryCache.coldFailureBackoffUntil) || 0) - now);
    const error = new Error('library catalog cold build is in failure backoff');
    error.code = 'LIBRARY_COLD_BUILD_BACKOFF';
    error.status = 503;
    error.retryAfterSeconds = Math.max(1, Math.min(10, Math.ceil(remainingMs / 1000)));
    error.pass = LIBRARY_COLD_FAILURE_BACKOFF_PASS;
    return error;
  }

  function createColdBuildFailedError(cause) {
    const now = Date.now();
    const remainingMs = Math.max(0, (Number(libraryCache.coldFailureBackoffUntil) || now + LIBRARY_COLD_FAILURE_BACKOFF_BASE_MS) - now);
    const error = new Error('library catalog cold build failed; retry is temporarily delayed');
    error.code = 'LIBRARY_COLD_BUILD_FAILED';
    error.status = 503;
    error.retryAfterSeconds = Math.max(1, Math.min(10, Math.ceil(remainingMs / 1000)));
    error.pass = LIBRARY_COLD_FAILURE_BACKOFF_PASS;
    error.cause = cause;
    error.storageCode = String(cause && cause.code || '').slice(0, 120);
    return error;
  }

  async function readDirEntriesForLibraryBuildAsync(dirPath, signatureMap, identities) {
    try {
      // Root mounts may be symlinks, but child directory symlinks were never
      // part of the library tree. Check the actual child before/after readdir.
      const statDirectory = path.resolve(dirPath) === path.resolve(LIBRARY_PATH)
        ? fs.promises.stat : fs.promises.lstat;
      const before = await statDirectory(dirPath, { bigint:true });
      if (!before.isDirectory()) throw Object.assign(new Error('library scan target is not a directory'),{code:'LIBRARY_SCAN_NOT_DIRECTORY'});
      const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
      const stat = await statDirectory(dirPath, { bigint:true });
      if (directorySignature(before) !== directorySignature(stat)) {
        const error = new Error('directory changed during enumeration');
        error.code = 'LIBRARY_SCAN_CHANGED';
        throw error;
      }
      if (!stat || !stat.isDirectory || !stat.isDirectory()) {
        const error = new Error('library scan target is not a directory');
        error.code = 'LIBRARY_SCAN_NOT_DIRECTORY';
        throw error;
      }
      if (signatureMap) {
        signatureMap.set(path.resolve(dirPath), directorySignature(stat));
      }
      identities?.set(path.resolve(dirPath), sourceIdentity(stat,LIBRARY_ROOT_HASH,'directory'));
      return entries;
    } catch (error) {
      const wrapped = new Error(`library scan failed (${String(error && error.code || 'UNKNOWN')})`);
      wrapped.name = 'LibraryScanError';
      wrapped.code = 'LIBRARY_SCAN_INCOMPLETE';
      wrapped.causeCode = String(error && error.code || 'UNKNOWN');
      wrapped.cause = error;
      throw wrapped;
    }
  }

  function classifyLibraryBuildEntries(entries, currentDir, hideManagedTrash) {
    const classification = classifyLibraryBuildEntriesRaw(
      entries, currentDir, hideManagedTrash,
      isVisibleLibraryDirectoryEntry, isTxtDirEntry, isLikelyEpisodeFileName
    );
    libraryCacheMetrics.buildDirectoriesClassified += 1;
    libraryCacheMetrics.buildEntriesClassified += classification.entryCount;
    return classification;
  }


  function shouldTreatDirectoryAsEpisodeNovel(entriesOrClassification) {
    const classification = entriesOrClassification && entriesOrClassification.pass === LIBRARY_BUILD_CLASSIFICATION_PASS
      ? entriesOrClassification
      : classifyLibraryBuildEntries(entriesOrClassification, '', false);
    const episodeFiles = classification.txtEntries.filter(entry => !isStandaloneBook(entry.name));
    if (classification.overrideMode === 'episodes') return episodeFiles.length > 0;
    if (classification.overrideMode === 'folder') return false;
    if (classification.dirEntries.length) return false;
    if (episodeFiles.length < 2) return false;
    return classification.episodeLikeCount === episodeFiles.length;
  }

  const imageZipChecks = new Map();
  const imageZipFingerprint = stat => [stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');
  async function includeImageZip(filePath) {
    const stat = await fs.promises.lstat(filePath);
    if(!stat.isFile() || stat.isSymbolicLink())return false;
    const signature = imageZipFingerprint(stat), cached = imageZipChecks.get(filePath);
    imageZipChecks.delete(filePath);
    if(cached?.signature===signature){imageZipChecks.set(filePath,cached);return cached.include;}
    let include = false;
    try {
      const preset=matchPreset(filePath);
      const zip = preset ? await readZipIndex(filePath,{preset}) : await inspectImageZip(filePath);
      if(imageZipFingerprint(zip.stat)!==signature)return false;
      include = true;
    } catch(error) {
      if(error.code!=='ILLUSTRATED_BUNDLE_INVALID')throw error;
    }
    imageZipChecks.set(filePath,{signature,include});
    if(imageZipChecks.size>4096)imageZipChecks.delete(imageZipChecks.keys().next().value);
    return include;
  }

  async function buildLibraryDetailedAsync(reason = 'manual-refresh') {
    const now = Date.now();
    const autoChange = String(reason).startsWith('async-signature-changed:');
    const eligible = autoChange && LIBRARY_FULL_SCAN_INTERVAL_MS > 0 && !libraryCache.catalogDirty
      && Array.isArray(libraryCache.data) && libraryCache.lastFullScanAt > 0
      && now >= libraryCache.lastFullScanAt && now - libraryCache.lastFullScanAt < LIBRARY_FULL_SCAN_INTERVAL_MS;
    const reuseTree = eligible ? buildDirectoryReuseIndex(LIBRARY_PATH, libraryCache.directorySignatures, libraryCache.data) : null;
    if (reuseTree) {
      try { return await scanLibraryDetailedAsync(reuseTree); }
      catch (error) {
        if (error?.code !== 'LIBRARY_INCREMENTAL_RETRY_FULL') throw error;
      }
    }
    libraryCache.lastFullScanAttemptAt = Date.now();
    return scanLibraryDetailedAsync(null);
  }

  async function scanLibraryDetailedAsync(reuseTree) {
    const progress = libraryCache.buildProgress = { phase:'scanning', mode:reuseTree?'incremental':'full', startedAt:Date.now(), directories:0, files:0, reused:0, directoriesChecked:0, directoriesReused:0, novelsReusedWithoutStat:0 };
    const novelMap = new Map();
    const buildDirectorySignatures = new Map();
    const buildSourceIdentities = new Map();
    const reusedNovels = [];
    const hideManagedTrash = await isManagedTrashRootAsync();
    const forceRead = new Set();
    if (reuseTree) {
      // Managed trash visibility can change through a marker inside a hidden
      // directory without touching its parent's mtime. Re-enumerate that parent.
      for (const candidate of new Set([path.join(LIBRARY_PATH,LIBRARY_TRASH_DIRNAME),configuredTrashRoot])) {
        const absolute = path.resolve(candidate), parent = path.dirname(absolute);
        if (!reuseTree.has(parent)) continue;
        if (hideManagedTrash.has(absolute)) {
          if (reuseTree.has(absolute)) forceRead.add(parent);
        } else if (!reuseTree.has(absolute)) {
          try { if ((await fs.promises.lstat(absolute)).isDirectory()) forceRead.add(parent); }
          catch (error) { if (error?.code !== 'ENOENT') throw error; }
        }
      }
    }
    let activeBuildScans = 0;
    const buildScanWaiters = [];
    async function withBuildScanSlot(task) {
      // Transfer the slot directly to the next waiter. Decrementing before
      // waking a waiter briefly exposes an unreserved slot to new arrivals,
      // which can exceed the configured SMB I/O limit under contention.
      if (activeBuildScans >= LIBRARY_BUILD_SCAN_CONCURRENCY) {
        await new Promise(resolve => buildScanWaiters.push(resolve));
      } else activeBuildScans += 1;
      try { return await task(); }
      finally {
        const next = buildScanWaiters.shift();
        if (next) next();
        else activeBuildScans = Math.max(0, activeBuildScans - 1);
      }
    }
    async function visitBuildChildren(entries, visit) {
      // The I/O semaphore limits reads, but Promise.all over thousands of
      // sibling directories still allocates one waiting task per directory.
      const workerCount=Math.min(entries.length, Math.max(1, LIBRARY_BUILD_SCAN_CONCURRENCY * 4));
      let cursor=0;
      // Wait for sibling tasks to drain before any incremental-to-full retry.
      let failed = false, failure;
      await Promise.all(Array.from({length:workerCount},async () => {
        while(!failed && cursor<entries.length) {
          try { await visit(entries[cursor++]); }
          catch (error) { if (!failed) { failed = true; failure = error; } }
        }
      }));
      if (failed) throw failure;
    }
    function readBuildDirEntries(dirPath) {
      return withBuildScanSlot(async () => {
        const entries = await readDirEntriesForLibraryBuildAsync(dirPath, buildDirectorySignatures, buildSourceIdentities);
        progress.directories += 1;
        const needsProbe=name=>isImageZipPath(name)||!!ruleRevision(matchPreset(name));
        if(!entries.some(entry=>entry.isFile()&&needsProbe(entry.name)))return entries;
        const supported = [];
        for(const entry of entries) {
          if(!entry.isFile() || !needsProbe(entry.name) || await includeImageZip(path.join(dirPath,entry.name)))supported.push(entry);
        }
        return supported;
      });
    }

    async function reuseDirectory(dirPath, categoryParts) {
      const absolute = path.resolve(dirPath), old = reuseTree?.get(absolute);
      if (!old || forceRead.has(absolute)) return false;
      let stat;
      try {
        stat = await withBuildScanSlot(() => absolute === path.resolve(LIBRARY_PATH)
          ? fs.promises.stat(absolute,{bigint:true}) : fs.promises.lstat(absolute,{bigint:true}));
      } catch (error) {
        if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') throw retryFullScan('cached directory disappeared');
        throw error;
      }
      progress.directoriesChecked += 1;
      if (!stat.isDirectory()) throw retryFullScan('cached directory changed type');
      if (directorySignature(stat) !== old.signature) return false;
      buildDirectorySignatures.set(absolute,old.signature);
      progress.directoriesReused += 1;
      progress.novelsReusedWithoutStat += old.novels.length;
      for (const novel of old.novels) reusedNovels.push(novel);
      await visitBuildChildren(old.children, child => walkBuildChild(child,categoryParts.concat(path.basename(child)),categoryParts));
      return true;
    }

    function upsertSingleFileNovel(filePath, categoryParts) {
      const rel = path.relative(LIBRARY_PATH, filePath);
      const novelKey = rel;
      if (!novelMap.has(novelKey)) {
        novelMap.set(novelKey, {
          id: encodeStableId(novelKey),
          title: isIllustratedBundle(rel) ? stripSuffix(path.basename(rel)) : path.basename(rel, isStandaloneBook(rel) ? path.extname(rel) : '.txt'),
          category: categoryParts.slice(),
          categoryPath: categoryParts.join(' > '),
          episodes: [],
          isMultiFile: false,
          singlePath: rel,
        });
      }
    }

    function upsertEpisodeNovel(dirPath, txtEntries, categoryParts) {
      const novelTitle = path.basename(dirPath);
      const novelKey = categoryParts.length ? (categoryParts.join('/') + '/' + novelTitle) : novelTitle;
      if (!novelMap.has(novelKey)) {
        novelMap.set(novelKey, {
          id: encodeStableId(novelKey),
          title: novelTitle,
          sourceIdentity:buildSourceIdentities.get(path.resolve(dirPath)) || '',
          category: categoryParts.slice(),
          categoryPath: categoryParts.join(' > '),
          episodes: [],
          isMultiFile: true,
          singlePath: null,
        });
      }
      const novel = novelMap.get(novelKey);
      (Array.isArray(txtEntries) ? txtEntries : []).forEach((entry) => {
        const absPath = path.join(dirPath, entry.name);
        const episodePath = path.relative(LIBRARY_PATH, absPath);
        novel.episodes.push({
          id: encodeStableId(episodePath),
          title: path.basename(entry.name, '.txt'),
          path: episodePath,
        });
      });
    }

    function upsertDerivedEpisodeNovel(dirPath, group, categoryParts) {
      const relDir = path.relative(LIBRARY_PATH, dirPath).replace(/\\/g, '/');
      const sourceKey = `derived-episode:${group.kind}:${relDir}:${normalizeDerivedEpisodeTitle(group.title)}`;
      const novel = {
        id: encodeStableId(sourceKey),
        title: group.title,
        category: categoryParts.slice(),
        categoryPath: categoryParts.join(' > '),
        episodes: [],
        isMultiFile: true,
        isVirtualEpisodeGroup: true,
        episodeGroupingKind: group.kind,
        episodeGroupingPass: LIBRARY_EPISODE_SEQUENCE_GROUPING_PASS,
        sourceIdentity:buildSourceIdentities.get(path.resolve(dirPath)) ? crypto.createHash('sha256').update(`${buildSourceIdentities.get(path.resolve(dirPath))}:${group.kind}:${normalizeDerivedEpisodeTitle(group.title)}`).digest('hex') : '',
        singlePath: null,
      };
      group.entries.forEach(entry => {
        const episodePath = path.relative(LIBRARY_PATH, path.join(dirPath, entry.name));
        novel.episodes.push({
          id: encodeStableId(episodePath),
          title: path.basename(entry.name, '.txt'),
          path: episodePath,
        });
      });
      novelMap.set(sourceKey, novel);
    }

    async function walkBuildChild(childDir, childParts, parentParts) {
      if (await reuseDirectory(childDir,childParts)) return;
      const childEntries = await readBuildDirEntries(childDir);
      if (!childEntries.length) return;
      const childClassification = classifyLibraryBuildEntries(childEntries, childDir, hideManagedTrash);
      if (shouldTreatDirectoryAsEpisodeNovel(childClassification)) {
        upsertEpisodeNovel(childDir, childClassification.txtEntries.filter(file => !isStandaloneBook(file.name)), parentParts);
        childClassification.txtEntries.filter(file => isStandaloneBook(file.name)).forEach(file => upsertSingleFileNovel(path.join(childDir, file.name), childParts));
        return;
      }
      await walkCategoryDir(childDir, childParts, childEntries, childClassification);
    }

    async function walkCategoryDir(currentDir, categoryParts, preloadedEntries, preclassifiedEntries) {
      const entries = Array.isArray(preloadedEntries)
        ? preloadedEntries
        : await readBuildDirEntries(currentDir);
      if (!entries.length) return;
      const classification = preclassifiedEntries && preclassifiedEntries.pass === LIBRARY_BUILD_CLASSIFICATION_PASS
        ? preclassifiedEntries
        : classifyLibraryBuildEntries(entries, currentDir, hideManagedTrash);
      const { txtEntries, dirEntries } = classification;

      const derivedGroups = classifyDerivedEpisodeGroups(txtEntries);
      derivedGroups.groups.forEach(group => upsertDerivedEpisodeNovel(currentDir, group, categoryParts));
      txtEntries.forEach((entry) => {
        if (!derivedGroups.claimed.has(entry.name)) upsertSingleFileNovel(path.join(currentDir, entry.name), categoryParts);
      });

      await visitBuildChildren(dirEntries, entry => walkBuildChild(path.join(currentDir,entry.name),categoryParts.concat(entry.name),categoryParts));
    }

    if (!await reuseDirectory(LIBRARY_PATH,[])) await walkCategoryDir(LIBRARY_PATH, []);

    // Capture filesystem timestamps once per catalog generation. Directory groups
    // use their newest episode; reading history never affects this value.
    const datedNovels = Array.from(novelMap.values());
    progress.phase = 'dates';
    for (let start = 0; start < datedNovels.length; start += 128) {
      await Promise.all(datedNovels.slice(start, start + 128).map(async novel => {
        let latest = 0;
        async function inspectFile(relative) {
          if (!relative) return;
          try {
            const stat = await withBuildScanSlot(() => fs.promises.stat(path.join(LIBRARY_PATH, relative), { bigint:true }));
            if (stat.isFile()) latest = Math.max(latest, statMtimeMs(stat));
            if (!novel.isMultiFile) {
              novel.sourceIdentity = sourceIdentity(stat,LIBRARY_ROOT_HASH);
              if (stat.isFile()) novel.sourceSizeBytes = Number(stat.size);
            }
          } catch (error) { if (error?.code !== 'ENOENT') throw error; }
          progress.files += 1;
        }
        // Stream episode paths instead of allocating a temporary array for a
        // single work containing thousands of chapters.
        if (novel.isMultiFile) {
          for (const episode of novel.episodes || []) await inspectFile(episode?.path);
        } else await inspectFile(novel.singlePath);
        novel.modifiedAt = Math.floor(latest);
      }));
    }

    for (const novel of novelMap.values()) {
      if (novel.episodes.length > 1) {
        novel.episodes.sort((a, b) => collator.compare(a.title, b.title));
        libraryCacheMetrics.buildEpisodeSorts += 1;
      }
      novel.shelfSearchKey = normalizeShelfSearchKey(novel);
    }

    progress.phase = 'sorting';
    const scanned = Array.from(novelMap.values()).concat(reusedNovels);
    if (reuseTree && new Set(scanned.map(novel=>novel.id)).size !== scanned.length) throw retryFullScan('duplicate reused novel identity');
    // Preserve the previous ordering for collator-equivalent titles/categories
    // regardless of which branch was reused or which I/O task finished first.
    let oldOrder;
    scanned.sort((a, b) => {
      const catCmp = collator.compare(a.categoryPath, b.categoryPath);
      if (catCmp !== 0) return catCmp;
      const titleCmp = collator.compare(a.title, b.title);
      if (titleCmp !== 0) return titleCmp;
      oldOrder ||= new Map((libraryCache.data || []).map((novel,index)=>[novel.id,index]));
      const oldA = oldOrder.get(a.id) ?? Infinity, oldB = oldOrder.get(b.id) ?? Infinity;
      if (oldA !== oldB) return oldA < oldB ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    const reuse = reuseLibraryCatalog(libraryCache.data, scanned);
    const library = reuse.data;
    progress.reused = reuse.reused;
    const titleData = reuse.unchanged ? libraryCache.titleData : library.slice().sort((a, b) => {
      const titleCmp = collator.compare(a.title, b.title);
      if (titleCmp !== 0) return titleCmp;
      return collator.compare(a.categoryPath, b.categoryPath);
    });
    return { data: library, directorySignatures: buildDirectorySignatures, titleData, catalogUnchanged:reuse.unchanged, fullScan:!reuseTree };
  }


  async function getLibraryCachedAsync() {
    if (!libraryCache.data) {
      const now = Date.now();
      if (!libraryCache.buildPromise && now < Math.max(0, Number(libraryCache.coldFailureBackoffUntil) || 0)) {
        libraryCacheMetrics.requestColdBackoffRejects += 1;
        throw createColdBuildBackoffError(now);
      }
      libraryCacheMetrics.libraryCacheMisses += 1;
      try {
        return await refreshLibraryCacheAsync('async-cold-build');
      } catch (error) {
        if (error && error.code === 'LIBRARY_SCAN_STALE') {
          const retryNow = Date.now();
          if (retryNow < Math.max(0, Number(libraryCache.coldFailureBackoffUntil) || 0)) throw createColdBuildBackoffError(retryNow);
          return refreshLibraryCacheAsync('async-cold-build-retry');
        }
        if (!libraryCache.data && error && !['LIBRARY_COLD_BUILD_BACKOFF','LIBRARY_COLD_BUILD_FAILED'].includes(error.code)) {
          throw createColdBuildFailedError(error);
        }
        throw error;
      }
    }
    return getLibraryCached();
  }

  function getLibraryCached() {
    const now = Date.now();
    if (!libraryCache.data) {
      libraryCacheMetrics.libraryCacheMisses += 1;
      libraryCacheMetrics.synchronousColdBuildRejects += 1;
      scheduleLibraryRefresh('sync-cold-guard');
      const error = new Error('synchronous cold library build is disabled');
      error.code = 'LIBRARY_SYNC_COLD_BUILD_DISABLED';
      error.status = 503;
      error.retryAfterSeconds = Math.max(1, Math.ceil(LIBRARY_REQUEST_COLD_WAIT_MS / 1000));
      error.pass = LIBRARY_SYNC_COLD_GUARD_PASS;
      throw error;
    }

    const effectiveTtl = Math.max(0, Number(libraryCache.effectiveDeepSignatureCheckTtlMs) || LIBRARY_DEEP_SIGNATURE_CHECK_TTL);
    const signatureCheckDue = effectiveTtl === 0 || now - (libraryCache.lastDeepSignatureCheckAt || 0) >= effectiveTtl;
    const auditDue = LIBRARY_FULL_SCAN_INTERVAL_MS > 0
      && now - (libraryCache.lastFullScanAt || serviceStartedAt) >= LIBRARY_FULL_SCAN_INTERVAL_MS
      && now - libraryCache.lastFullScanAttemptAt >= Math.min(30000, LIBRARY_FULL_SCAN_INTERVAL_MS);
    if (auditDue && !libraryCache.signatureCheckInProgress && !libraryCache.signatureCheckScheduled) scheduleLibraryRefresh('full-scan-audit');
    else if (signatureCheckDue) scheduleLibrarySignatureCheck('request-cache-hit');

    // Signature I/O never runs on the request path. The last known-good
    // snapshot remains available while the bounded asynchronous check and any
    // subsequent rebuild complete in the background.
    libraryCache.time = now;
    libraryCacheMetrics.libraryCacheHits += 1;
    if (libraryCache.signatureCheckScheduled || libraryCache.signatureCheckInProgress || libraryCache.refreshScheduled || libraryCache.refreshInProgress) {
      libraryCacheMetrics.staleSnapshotServes += 1;
    }
    return getVisibleLibraryData();
  }



  function createLibraryRequestAbortError() {
    const error = new Error('library request was cancelled');
    error.name = 'AbortError';
    error.code = 'ABORT_ERR';
    error.status = 499;
    error.pass = LIBRARY_REQUEST_ABORT_PASS;
    return error;
  }

  function assertLibraryRequestNotAborted(signal) {
    if (signal && signal.aborted) throw createLibraryRequestAbortError();
  }

  async function getLibraryCachedForRequestAsync(options = {}) {
    const signal = options && options.signal || null;
    assertLibraryRequestNotAborted(signal);
    if (libraryCache.data) return getLibraryCached();
    const now = Date.now();
    if (!libraryCache.buildPromise && now < Math.max(0, Number(libraryCache.coldFailureBackoffUntil) || 0)) {
      libraryCacheMetrics.requestColdBackoffRejects += 1;
      throw createColdBuildBackoffError(now);
    }
    libraryCacheMetrics.requestColdWaits += 1;
    const waitMs = Number.isFinite(Number(options.waitMs))
      ? Math.max(250, Math.min(30000, Number(options.waitMs)))
      : LIBRARY_REQUEST_COLD_WAIT_MS;
    const build = refreshLibraryCacheAsync('request-cold-build');
    let timer = null;
    let abortListener = null;
    try {
      const waiters = [
        build,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            libraryCacheMetrics.requestColdTimeouts += 1;
            const error = new Error('library catalog is still warming');
            error.code = 'LIBRARY_COLD_BUILD_PENDING';
            error.status = 503;
            error.retryAfterSeconds = Math.max(1, Math.ceil(waitMs / 1000));
            error.pass = LIBRARY_REQUEST_STABILITY_PASS;
            reject(error);
          }, waitMs);
          timer.unref?.();
        })
      ];
      if (signal) {
        waiters.push(new Promise((_, reject) => {
          abortListener = () => {
            libraryCacheMetrics.requestColdAborts += 1;
            reject(createLibraryRequestAbortError());
          };
          signal.addEventListener('abort', abortListener, { once:true });
        }));
      }
      const library = await Promise.race(waiters);
      assertLibraryRequestNotAborted(signal);
      return library;
    } catch (error) {
      if (error && (error.name === 'AbortError' || error.code === 'ABORT_ERR')) throw error;
      if (!libraryCache.data && error && !['LIBRARY_COLD_BUILD_PENDING','LIBRARY_COLD_BUILD_BACKOFF','LIBRARY_COLD_BUILD_FAILED'].includes(error.code)) {
        throw createColdBuildFailedError(error);
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      if (signal && abortListener) signal.removeEventListener('abort', abortListener);
    }
  }

  function getNovelByIdCached(novelId, libraryInput = null) {
    const id = String(novelId || '').trim();
    if (!id) return null;
    const library = Array.isArray(libraryInput) ? libraryInput : libraryCache.data;
    if (library === libraryCache.data && libraryCache.novelById instanceof Map) {
      const novel = libraryCache.novelById.get(id) || null;
      if (!novel) return null;
      return novelMatchesMutationMatcher(novel, buildMutationMatcher(libraryCache.catalogGeneration)) ? null : novel;
    }
    return (Array.isArray(library) ? library : []).find(novel => novel && String(novel.id || '') === id) || null;
  }

  async function getNovelByIdCachedAsync(novelId, options = {}) {
    const id = String(novelId || '').trim();
    if (!id) return null;
    if (!libraryCache.data) await getLibraryCachedForRequestAsync(options);
    else assertLibraryRequestNotAborted(options && options.signal);
    return getNovelByIdCached(id, libraryCache.data);
  }

  function getNovelByAliasCached(alias, libraryInput = null) {
    const key = String(alias || '').trim();
    if (!key) return null;
    const library = Array.isArray(libraryInput) ? libraryInput : libraryCache.data;
    if (library === libraryCache.data && Array.isArray(library)) {
      if (!libraryCache.novelByAlias) {
        libraryCache.novelByAlias = buildNovelIndexes(library, { ids:false }).byAlias;
        libraryCache.aliasIndexBuilds += 1;
      }
      const novel = libraryCache.novelByAlias.get(key) || null;
      if (!novel) return null;
      return novelMatchesMutationMatcher(novel, buildMutationMatcher(libraryCache.catalogGeneration)) ? null : novel;
    }
    const indexes = buildNovelIndexes(library, { ids:false });
    return indexes.byAlias.get(key) || null;
  }

  async function getNovelByAliasCachedAsync(alias, options = {}) {
    const key = String(alias || '').trim();
    if (!key) return null;
    if (!libraryCache.data) await getLibraryCachedForRequestAsync(options);
    else assertLibraryRequestNotAborted(options && options.signal);
    return getNovelByAliasCached(key, libraryCache.data);
  }

  function getShelfTitleCatalog() {
    return getVisibleTitleData();
  }



  function recordNovelsApiPayloadMetrics(metrics = {}) {
    novelsApiMetrics.requests += 1;
    if (metrics.cacheHit) novelsApiMetrics.responseCacheHits += 1;
    else novelsApiMetrics.responseCacheMisses += 1;
    if (metrics.serialized) novelsApiMetrics.serialized += 1;
    if (metrics.cacheSkipped) novelsApiMetrics.responseCacheSkips += 1;
    novelsApiMetrics.responseCacheBytes = Math.max(0, Number(metrics.responseCacheBytes) || 0);
    novelsApiMetrics.lastCacheSkipReason = metrics.cacheSkipReason ? String(metrics.cacheSkipReason) : '';
    novelsApiMetrics.lastSerializeMs = Math.max(0, Number(metrics.serializeMs) || 0);
    novelsApiMetrics.lastPayloadBytes = Math.max(0, Number(metrics.payloadBytes) || 0);
    novelsApiMetrics.lastNovelCount = Math.max(0, Number(metrics.novelCount) || 0);
    novelsApiMetrics.maxPayloadBytes = Math.max(novelsApiMetrics.maxPayloadBytes || 0, novelsApiMetrics.lastPayloadBytes);
    novelsApiMetrics.maxSerializeMs = Math.max(novelsApiMetrics.maxSerializeMs || 0, novelsApiMetrics.lastSerializeMs);
    novelsApiMetrics.lastAt = Date.now();
  }

  async function invalidateLibraryCache(options = {}) {
    const token = await beginLibraryMutation(options);
    return commitLibraryMutation(token);
  }

  function setLibraryMetaHeaders(res) {
    try {
      // Response caches must change after nested edits and immediate mutation overlays.
      res.setHeader('X-Library-Signature', `${libraryCache.signature || ''}:${libraryCache.catalogSnapshotId || ''}:${libraryCache.mutationTombstoneRevision || 0}`);
      res.setHeader('X-Library-Build-Count', String(libraryCache.buildCount || 0));
      res.setHeader('X-Library-Build-Ms', String(libraryCache.lastBuildMs || 0));
      res.setHeader('X-Library-Build-At', String(libraryCache.lastBuildAt || 0));
      res.setHeader('X-Library-Refresh-Pending', libraryCache.refreshScheduled || libraryCache.refreshInProgress ? '1' : '0');
      res.setHeader('X-Library-Activity', getLibraryActivityStatus().phase);
    } catch (e) {}
  }

  function safeJoinUnderLibrary(relPath) {
    const resolved = path.resolve(LIBRARY_PATH, relPath || '');
    const root = path.resolve(LIBRARY_PATH);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      throw new Error('Invalid path');
    }
    return resolved;
  }

  function ensureExists(targetPath) {
    if (!fs.existsSync(targetPath)) {
      throw new Error('Path not found');
    }
  }

  function ensureNotExists(targetPath) {
    if (fs.existsSync(targetPath)) {
      throw new Error('Target already exists');
    }
  }

  function ensureDirExists(targetPath) {
    if (!fs.existsSync(targetPath)) {
      fs.mkdirSync(targetPath, { recursive: true });
    }
  }

  function cleanupEmptyParents(startDir) {
    const root = path.resolve(LIBRARY_PATH);
    let cur = path.resolve(startDir);

    while (cur.startsWith(root) && cur !== root) {
      try {
        const entries = fs.readdirSync(cur);
        if (entries.length > 0) break;
        fs.rmdirSync(cur);
        cur = path.dirname(cur);
      } catch (e) {
        break;
      }
    }
  }

  function categoryPathToRelDir(categoryPath) {
    const parts = String(categoryPath || '')
      .split('>')
      .map(s => s.trim())
      .filter(Boolean);

    for (const p of parts) {
      if (!sanitizeNodeName(p)) throw new Error('Invalid category path');
    }

    return parts.join(path.sep);
  }

  function sendFsError(res, err) {
    const msg = String((err && err.message) || 'Unknown error');

    if (
      msg === 'Invalid path' ||
      msg === 'Invalid request' ||
      msg === 'Invalid title' ||
      msg === 'Invalid category path'
    ) {
      return res.status(400).json({ error: msg });
    }

    if (msg === 'Path not found' || msg === 'Novel not found') {
      return res.status(404).json({ error: msg });
    }

    if (msg === 'Target already exists') {
      return res.status(409).json({ error: msg });
    }

    if (err && (err.code === 'EROFS' || /read-only file system|EROFS/i.test(msg))) {
      return res.status(423).json({
        error: 'READ_ONLY_LIBRARY',
        message: 'Library path is read-only. Mount the library volume as writable to rename, move, or delete files.'
      });
    }

    if (err && (err.code === 'EACCES' || err.code === 'EPERM')) {
      return res.status(403).json({ error: 'LIBRARY_PERMISSION_DENIED', message: 'Library path is not writable.' });
    }

    const requestedStatus = Number(err && (err.statusCode || err.status));
    const statusCode = Number.isInteger(requestedStatus) && requestedStatus >= 400 && requestedStatus <= 599
      ? requestedStatus
      : 500;
    const retryAfterSeconds = Math.max(0, Math.min(3600, Number(err && err.retryAfterSeconds) || 0));
    if (retryAfterSeconds > 0) {
      if (typeof res.setHeader === 'function') res.setHeader('Retry-After', String(Math.ceil(retryAfterSeconds)));
      else if (typeof res.set === 'function') res.set('Retry-After', String(Math.ceil(retryAfterSeconds)));
    }
    const rawCode = String(err && err.code || '').trim();
    const publicCode = /^[A-Z][A-Z0-9_]{2,80}$/.test(rawCode) ? rawCode : (statusCode >= 500 ? 'internal_server_error' : 'library_file_operation_failed');
    const exposeMessage = statusCode < 500 || [
      'FILEOPS_MUTATION_QUEUE_FULL',
      'FILEOPS_MUTATION_WAIT_TIMEOUT',
      'FILEOPS_REQUEST_ABORTED',
      'LIBRARY_MUTATION_STATE_UNAVAILABLE',
      'LIBRARY_MUTATION_COMMIT_PERSIST_FAILED',
      'LIBRARY_MUTATION_ABORT_PERSIST_FAILED',
      'LIBRARY_MUTATION_DIRECTORY_FSYNC_FAILED'
    ].includes(publicCode);
    const safeConflictDetails = statusCode === 409 && /^LIBRARY_TRASH_RESTORE_(?:PARENT_)?CONFLICT$/.test(publicCode)
      ? {
          conflictRelativePath:String(err?.conflictRelativePath || '').slice(0, 2000),
          conflictKind:String(err?.conflictKind || '').slice(0, 32),
          conflictAt:String(err?.conflictAt || '').slice(0, 32)
        }
      : {};
    return res.status(statusCode).json({
      error: publicCode,
      message: exposeMessage ? msg : 'library file operation failed',
      retryable: retryAfterSeconds > 0,
      recoveryRequired:err && err.recoveryRequired === true,
      operationApplied:err && err.operationApplied === true,
      fileOperationApplied:err && err.fileOperationApplied === true,
      ...safeConflictDetails,
      pass:String(err && err.pass || '')
    });
  }

  function invalidatePathCaches(filePath) {
    if (contentService && typeof contentService.invalidatePathCaches === 'function') {
      contentService.invalidatePathCaches(filePath);
    }
  }

  function clearAllFileCache() {
    if (contentService && typeof contentService.clearAllFileCache === 'function') {
      contentService.clearAllFileCache();
    }
  }

  function clearFileCachePath(filePath) {
    if (contentService && typeof contentService.clearFileCachePath === 'function') {
      contentService.clearFileCachePath(filePath);
    }
  }

  function isSubPath(parentAbs, childAbs) {
    const parent = path.resolve(parentAbs);
    const child = path.resolve(childAbs);
    return child === parent || child.startsWith(parent + path.sep);
  }

  function getNovelStorageInfo(novel) {
    if (!novel) throw new Error('Novel not found');

    if (novel.isMultiFile) {
      if (novel.isVirtualEpisodeGroup) {
        const error = new Error('Derived episode groups must be managed by individual episode files.');
        error.code = 'VIRTUAL_EPISODE_GROUP_MUTATION_UNSUPPORTED';
        throw error;
      }
      const eps = Array.isArray(novel.episodes) ? novel.episodes : [];
      if (!eps.length) throw new Error('Path not found');

      const firstEpisodeAbs = safeJoinUnderLibrary(eps[0].path);
      const folderAbs = path.dirname(firstEpisodeAbs);

      return {
        type: 'folder',
        absPath: folderAbs,
        name: path.basename(folderAbs)
      };
    }

    if (!novel.singlePath) throw new Error('Path not found');

    const singleAbs = safeJoinUnderLibrary(novel.singlePath);
    return {
      type: 'file',
      absPath: singleAbs,
      name: path.basename(singleAbs)
    };
  }

  function getEpisodeStorageInfo(novel, episodeId) {
    if (!novel || !novel.isMultiFile) throw new Error('Path not found');
    const eps = Array.isArray(novel.episodes) ? novel.episodes : [];
    const ep = eps.find(e => e && e.id === episodeId);
    if (!ep || !ep.path) throw new Error('Path not found');

    const absPath = safeJoinUnderLibrary(ep.path);
    return {
      type: 'file',
      absPath,
      name: path.basename(absPath)
    };
  }

  function clearNovelCachesByInfo(info) {
    if (!info) return;

    if (info.type === 'file') {
      invalidatePathCaches(info.absPath);
      return;
    }

    // Folder-backed novels can contain thousands of files on SMB or external
    // storage. Walking the entire folder synchronously only to clear entries is
    // redundant because a folder mutation invalidates the global content cache
    // immediately afterwards. Clear the cache now so in-flight builders are
    // aborted before the filesystem mutation without a recursive pre-scan.
    clearAllFileCache();
  }

  function getLibraryActivityStatus() {
    const phase = libraryCache.refreshScheduled || libraryCache.refreshInProgress || libraryCache.buildPromise
      ? 'scanning' : libraryCache.signatureCheckScheduled || libraryCache.signatureCheckInProgress ? 'checking' : 'idle';
    return { pending:phase !== 'idle', phase, usingCachedCatalog:Array.isArray(libraryCache.data) };
  }

  function getCacheStatus() {
    return {
      marker: LIBRARY_CACHE_STRATEGY_PASS,
      libraryCache: {
        count: Array.isArray(libraryCache.data) ? libraryCache.data.length : 0,
        buildCount: libraryCache.buildCount || 0,
        lastBuildMs: libraryCache.lastBuildMs || 0,
        lastBuildAt: libraryCache.lastBuildAt || 0,
        lastCatalogChangeAt:libraryCache.lastCatalogChangeAt || 0,
        buildProgress:libraryCache.buildProgress ? { ...libraryCache.buildProgress } : null,
        signature: libraryCache.signature || '',
        directorySignatureCount: libraryCache.directorySignatures ? libraryCache.directorySignatures.size : 0,
        lastDeepSignatureCheckAt: libraryCache.lastDeepSignatureCheckAt || 0,
        deepSignatureCheckTtlMs: LIBRARY_DEEP_SIGNATURE_CHECK_TTL,
        effectiveDeepSignatureCheckTtlMs: libraryCache.effectiveDeepSignatureCheckTtlMs || LIBRARY_DEEP_SIGNATURE_CHECK_TTL,
        deepSignatureCheckMaxTtlMs: LIBRARY_DEEP_SIGNATURE_CHECK_MAX_TTL,
        signatureCheckConcurrency: LIBRARY_SIGNATURE_CHECK_CONCURRENCY,
        buildScanConcurrency: LIBRARY_BUILD_SCAN_CONCURRENCY,
        incrementalScanPass: LIBRARY_INCREMENTAL_SCAN_PASS,
        fullScanIntervalMs: LIBRARY_FULL_SCAN_INTERVAL_MS,
        lastFullScanAt: libraryCache.lastFullScanAt,
        buildBoundedScanPass: LIBRARY_BUILD_BOUNDED_SCAN_PASS,
        buildClassificationPass: LIBRARY_BUILD_CLASSIFICATION_PASS,
        signatureCheckShardSize: LIBRARY_SIGNATURE_CHECK_SHARD_SIZE,
        signatureCheckShardMinIntervalMs: LIBRARY_SIGNATURE_CHECK_SHARD_MIN_INTERVAL_MS,
        signaturePriorityMax: LIBRARY_SIGNATURE_PRIORITY_MAX,
        signaturePriorityTtlMs: LIBRARY_SIGNATURE_PRIORITY_TTL_MS,
        signatureRecentPriorityPass: LIBRARY_SIGNATURE_RECENT_PRIORITY_PASS,
        signatureRootOncePerSweepPass: LIBRARY_SIGNATURE_ROOT_ONCE_PER_SWEEP_PASS,
        signatureShardRotationPass: LIBRARY_SIGNATURE_SHARD_ROTATION_PASS,
        asyncSignatureCheckPass: LIBRARY_ASYNC_SIGNATURE_CHECK_PASS,
        signatureBackoffPass: LIBRARY_SIGNATURE_BACKOFF_PASS,
        completeScanPass: LIBRARY_COMPLETE_SCAN_PASS,
        asyncBuildPass: LIBRARY_ASYNC_BUILD_PASS,
        requestStabilityPass: LIBRARY_REQUEST_STABILITY_PASS,
        requestAbortPass: LIBRARY_REQUEST_ABORT_PASS,
        durableCatalogPass: LIBRARY_DURABLE_CATALOG_PASS,
        coldFailureBackoffPass: LIBRARY_COLD_FAILURE_BACKOFF_PASS,
        requestColdWaitMs: LIBRARY_REQUEST_COLD_WAIT_MS,
        catalogCachePath:LIBRARY_CATALOG_CACHE_PATH ? path.basename(LIBRARY_CATALOG_CACHE_PATH) : '',
        catalogStorage:options.catalogStorage || 'json',
        catalogSqlitePath:options.catalogStorage === 'sqlite' && LIBRARY_CATALOG_CACHE_PATH ? path.basename(LIBRARY_CATALOG_CACHE_PATH)+'.sqlite' : '',
        durableCatalogSqliteLastWrite:libraryCache.durableCatalogSqliteLastWrite || null,
        catalogCacheCompressionLevel:LIBRARY_CATALOG_CACHE_COMPRESSION_LEVEL,
        catalogCacheWriteDelayMs:LIBRARY_CATALOG_CACHE_WRITE_DELAY_MS,
        durableCatalogLoaded:!!libraryCache.durableCatalogLoaded,
        durableCatalogSource:libraryCache.durableCatalogSource,
        durableCatalogLoadedAt:libraryCache.durableCatalogLoadedAt,
        durableCatalogWrittenAt:libraryCache.durableCatalogWrittenAt,
        durableCatalogJsonBytes:libraryCache.durableCatalogJsonBytes,
        durableCatalogCompressedBytes:libraryCache.durableCatalogCompressedBytes,
        durableCatalogLastError:libraryCache.durableCatalogLastError,
        coldFailureCount:libraryCache.coldFailureCount,
        coldFailureBackoffUntil:libraryCache.coldFailureBackoffUntil,
        lastColdFailureAt:libraryCache.lastColdFailureAt,
        lastColdFailureCode:libraryCache.lastColdFailureCode,
        catalogSnapshotId:String(libraryCache.catalogSnapshotId || ''),
        catalogGeneration:libraryCache.catalogGeneration,
        mutationGeneration:libraryCache.mutationGeneration,
        committedGeneration:libraryCache.committedGeneration,
        catalogDirty:!!libraryCache.catalogDirty,
        mutationTombstoneCount:Array.isArray(libraryCache.mutationTombstones) ? libraryCache.mutationTombstones.length : 0,
        mutationStateLoaded:!!libraryCache.mutationStateLoaded,
        mutationStateLastError:libraryCache.mutationStateLastError || '',
        allowSynchronousColdBuild:ALLOW_SYNCHRONOUS_COLD_BUILD,
        signatureCheckScheduled: !!libraryCache.signatureCheckScheduled,
        signatureCheckInProgress: !!libraryCache.signatureCheckInProgress,
        signatureGeneration: libraryCache.signatureGeneration || 0,
        lastSignatureCheckStartedAt: libraryCache.lastSignatureCheckStartedAt || 0,
        lastSignatureCheckCompletedAt: libraryCache.lastSignatureCheckCompletedAt || 0,
        lastSignatureCheckDurationMs: libraryCache.lastSignatureCheckDurationMs || 0,
        lastSignatureCheckTargetCount: libraryCache.lastSignatureCheckTargetCount || 0,
        signatureCheckCursor: libraryCache.signatureCheckCursor || 0,
        signaturePriorityCount: libraryCache.signaturePriorityPaths ? libraryCache.signaturePriorityPaths.size : 0,
        lastSignaturePriorityTouchAt: libraryCache.lastSignaturePriorityTouchAt || 0,
        lastSignaturePriorityPath: libraryCache.lastSignaturePriorityPath || '',
        lastSignaturePriorityTargetCount: libraryCache.lastSignaturePriorityTargetCount || 0,
        signatureSweepStartedAt: libraryCache.signatureSweepStartedAt || 0,
        signatureSweepNextAt: libraryCache.signatureSweepNextAt || 0,
        signatureSweepCheckedCount: libraryCache.signatureSweepCheckedCount || 0,
        signatureSweepShardCount: libraryCache.signatureSweepShardCount || 0,
        lastSignatureSweepTargetCount: libraryCache.lastSignatureSweepTargetCount || 0,
        lastSignatureSweepCheckedCount: libraryCache.lastSignatureSweepCheckedCount || 0,
        lastSignatureSweepShardCount: libraryCache.lastSignatureSweepShardCount || 0,
        lastSignatureSweepDurationMs: libraryCache.lastSignatureSweepDurationMs || 0,
        lastSignatureChangedPath: libraryCache.lastSignatureChangedPath || '',
        lastSignatureCheckError: libraryCache.lastSignatureCheckError || '',
        changeCheckTtlMs: LIBRARY_CHANGE_CHECK_TTL,
        staleWhileRevalidatePass: LIBRARY_STALE_WHILE_REVALIDATE_PASS,
        shelfIndexPass: LIBRARY_SHELF_INDEX_PASS,
        indexedLookupPass: LIBRARY_INDEXED_LOOKUP_PASS,
        mutationOverlayPass: LIBRARY_MUTATION_OVERLAY_PASS,
        deferredMutationRefreshPending: !!libraryCache.deferredMutationRefreshPending,
        titleIndexCount: Array.isArray(libraryCache.titleData) ? libraryCache.titleData.length : 0,
        aliasIndexCount: libraryCache.novelByAlias instanceof Map ? libraryCache.novelByAlias.size : 0,
        aliasIndexDeferred: libraryCache.novelByAlias === null,
        aliasIndexBuilds: libraryCache.aliasIndexBuilds,
        refreshScheduled: !!libraryCache.refreshScheduled,
        refreshInProgress: !!libraryCache.refreshInProgress,
        asyncBuildInProgress: !!libraryCache.buildPromise,
        lastRefreshReason: libraryCache.lastRefreshReason || '',
        lastRefreshError: libraryCache.lastRefreshError || ''
      },
      dirScanCacheEntries: 0,
      metrics: Object.assign({}, libraryCacheMetrics),
      novelsApi: Object.assign({}, novelsApiMetrics)
    };
  }

  const getRuntimeMemoryStatus = createLibraryRuntimeMemoryStatus({ libraryCache });

  loadCatalogMutationState();
  const durableCatalogRestored = restoreDurableCatalogSnapshot();
  if (durableCatalogRestored && libraryCache.durableCatalogSource === 'backup') scheduleDurableCatalogPersist();
  if (durableCatalogRestored && libraryCache.catalogDirty) scheduleLibraryRefresh('durable-catalog-dirty');

  return {
    getLibraryCached,
    getLibraryCachedAsync,
    getLibraryCachedForRequestAsync,
    flushDurableCatalogCache:() => durableCatalogManager.flushDurableCatalogCache(),
    closeDurableCatalogCache,
    warmLibraryCache: getLibraryCachedAsync,
    getLibraryActivityStatus,
    subscribeLibrarySnapshot,
    getShelfTitleCatalog,
    getNovelByIdCached,
    getNovelByIdCachedAsync,
    getNovelByAliasCached,
    getNovelByAliasCachedAsync,
    scheduleLibraryRefresh,
    scheduleLibrarySignatureCheck,
    touchLibrarySignaturePriority,
    refreshLibraryCacheAsync,
    invalidateLibraryCache,
    beginLibraryMutation,
    commitLibraryMutation,
    abortLibraryMutation,
    flushDeferredMutationInvalidation,
    setLibraryMetaHeaders,
    sanitizeNodeName,
    normalizeTxtBaseName,
    safeJoinUnderLibrary,
    ensureExists,
    ensureNotExists,
    ensureDirExists,
    cleanupEmptyParents,
    categoryPathToRelDir,
    sendFsError,
    invalidatePathCaches,
    clearFileCachePath,
    clearAllFileCache,
    isSubPath,
    getNovelStorageInfo,
    getEpisodeStorageInfo,
    clearNovelCachesByInfo,
    getCacheStatus,
    getRuntimeMemoryStatus,
    recordNovelsApiPayloadMetrics
  };
}

module.exports = { LIBRARY_BUILD_BOUNDED_SCAN_PASS, LIBRARY_BUILD_CLASSIFICATION_PASS, LIBRARY_REQUEST_ABORT_PASS, LIBRARY_SIGNATURE_ROOT_ONCE_PER_SWEEP_PASS, LIBRARY_SIGNATURE_RECENT_PRIORITY_PASS, LIBRARY_SIGNATURE_SHARD_ROTATION_PASS, LIBRARY_ASYNC_MUTATION_JOURNAL_PASS, LIBRARY_MUTATION_OVERLAY_PASS, createLibraryService, LIBRARY_CACHE_STRATEGY_PASS, LIBRARY_EPISODE_SEQUENCE_GROUPING_PASS, LIBRARY_CATALOG_PERFORMANCE_PASS, NOVELS_API_PAYLOAD_BUDGET_PASS, NOVELS_API_RESPONSE_CACHE_BUDGET_PASS, LIBRARY_STALE_WHILE_REVALIDATE_PASS, LIBRARY_SHELF_INDEX_PASS, LIBRARY_ASYNC_SIGNATURE_CHECK_PASS, LIBRARY_SIGNATURE_BACKOFF_PASS, LIBRARY_COMPLETE_SCAN_PASS, LIBRARY_ASYNC_BUILD_PASS, LIBRARY_REQUEST_STABILITY_PASS, LIBRARY_DURABLE_CATALOG_PASS, LIBRARY_COLD_FAILURE_BACKOFF_PASS };
