const { epoch: shelfDisplayEpoch } = require('./shelf-display-patch-proof');
const { createNovelsSerializers } = require('./novels-serializers');
const path = require('path');
const { isIllustratedBundle } = require('../services/illustrated-bundle-service');
const { createAsyncSafeRouter, getPublicApiError } = require('../utils/async-route');
const { sha256, stableHash, appendVaryHeader, clientHasMatchingEtag, buildWeakEtag, sendConditionalJson, sendConditionalPreparedJson, sendConditionalContentJson, createRequestAbortContext, isAbortError } = require('../utils/novels-route-http-utils');
const { getUserLibraryAccessFromRequest, filterLibraryByAccess } = require('../services/library-access-service');
const { readLibraryForRequest } = require('../services/library-request-access');
const { metadataProviderMatchesFilter, metadataProviderIdFromApplied } = require('../services/metadata-filter-service');
const { buildAuthCacheScopeMemoized, AUTH_CACHE_SCOPE_MEMO_PASS } = require('../utils/auth-cache-scope');
const { LIBRARY_BULK_SELECTION_TOKEN_PASS, authKeyFromSession:bulkSelectionAuthKey, createSelection:createBulkSelectionToken, waitForSelectionDurability:waitForBulkSelectionDurability, refreshSelection:refreshBulkSelectionToken, releaseSelection:releaseBulkSelectionToken, pageSelection:pageBulkSelectionToken } = require('../services/library-bulk-selection-token-service');
const { createShelfStateRevisionBuilder, LIBRARY_SHELF_REVISION_MEMO_PASS } = require('../utils/shelf-state-revision-cache');
const { hashTreePageItems, LIBRARY_TREE_BODY_HASH_FAST_PATH_PASS } = require('../utils/tree-page-hash');
const { LIBRARY_VARIANT_GROUPING_PASS, LIBRARY_VARIANT_PRESENTATION_PASS } = require('../services/library-variant-service');
const { LIBRARY_VARIANT_PRESENTATION_ENGINE_PASS, createLibraryVariantPresentationManager } = require('../services/library-variant-presentation-manager');
const { LIBRARY_SHELF_SEARCH_INDEX_PASS, createLibraryShelfSearchIndex } = require('../services/library-shelf-search-index');
const { createNovelsCatalogRouteHandlers } = require('./novels-catalog-route-handlers');
const { createNovelsContentRouteHandlers } = require('./novels-content-route-handlers');
const { createNovelsVariantRouteHandlers } = require('./novels-variant-route-handlers');
const createNovelsRouteCursorUtils = require('./novels-route-cursor-utils');
const { NOVELS_SHELF_RUNTIME_PASS, createNovelsShelfRuntime } = require('./novels-shelf-runtime');
const { readFacetContext, buildContextualShelfFacets } = require('./novels-shelf-contextual-facets');
const { NOVELS_SHELF_QUERY_HELPERS_PASS, createNovelsShelfQueryHelpers, normalizeFolderFacetPathWith, folderFacetPrefixesWith } = require('./novels-shelf-query');
const { createLibraryShuffleService } = require('../services/library-shuffle-service');
const { hasFeaturePermission } = require('../services/feature-permissions');
const { normalizeTitleInitial } = require('./novels-shelf-title-index');
const { NOVELS_SHELF_RESPONSE_ASSEMBLY_PASS, buildShelfResponseCacheKey, buildShelfResponseBody, prepareShelfJsonResponse, SHELF_CARD_WIRE, SHELF_VARIANT_DETAILS, SHELF_VARIANT_MEMBERS, packShelfCardBody, preserveShelfCompressionThreshold } = require('./novels-shelf-response');
const { SHELF_LIVE_PAGING_PASS, normalizeLivePaging, livePagingScope, resolveLiveShelfPage } = require('./novels-shelf-live-paging');

const NOVELS_CONDITIONAL_CACHE_PASS = 'v434-novels-conditional-cache-pass';
const CONTENT_CHUNK_CONDITIONAL_CACHE_PASS = 'v434-content-chunk-conditional-cache-pass';
const LIBRARY_CATALOG_PERFORMANCE_PASS = 'v453-library-catalog-performance-pass';
const NOVELS_API_PAYLOAD_BUDGET_PASS = 'v453-novels-api-payload-budget-pass';
const NOVELS_API_RESPONSE_CACHE_BUDGET_PASS = 'v453-novels-api-response-cache-budget-pass';
const CONTENT_FULL_SEARCH_PERMISSION_PASS = 'v551-content-full-search-permission-pass';
const LIBRARY_SHELF_API_PASS = 'v566-library-shelf-api-pass';
const LIBRARY_SHELF_SELECTION_API_PASS = 'v746-library-shelf-selection-api-pass';
const LIBRARY_SHELF_SELECTION_TOKEN_API_PASS = 'v748-library-shelf-selection-token-lifecycle-api-pass';
const LIBRARY_SHELF_CURSOR_PASS = 'v566-library-shelf-cursor-pass';
const NOVEL_EPISODE_SUMMARY_API_PASS = 'v566-novel-episode-summary-api-pass';
const LIBRARY_TARGETED_NOVEL_READ_PASS = 'v812-library-targeted-novel-read-pass';
const LEGACY_NOVELS_PAGINATION_PASS = 'v815-legacy-novels-pagination-pass';
const LIBRARY_SHELF_QUERY_CACHE_PASS = 'v567-library-shelf-query-cache-pass';
const LIBRARY_SHELF_SELECTION_SNAPSHOT_CACHE_PASS = 'v803-library-shelf-selection-snapshot-cache-pass';
const CONTENT_WORKER_OVERLOAD_PASS = 'v567-content-worker-overload-pass';
const LIBRARY_SEPARATE_PAGE_PASS = 'v574-library-separate-page-pass';
const LIBRARY_TREE_API_PASS = 'v575-library-tree-api-pass';
const LIBRARY_TREE_CURSOR_PASS = 'v677-library-tree-cursor-pass';
const LIBRARY_STATE_REVISION_SPLIT_PASS = 'v677-library-state-revision-split-pass';
const LIBRARY_FOLDER_FILTER_CURSOR_PASS = 'v677-library-folder-filter-cursor-pass';
const LIBRARY_SHELF_FILTERS_PASS = 'v575-library-shelf-filters-pass';
const LIBRARY_SHELF_FACET_PAGE_PASS = 'v736-library-shelf-facet-page-pass';
const LIBRARY_SHELF_TAG_PAGE_PASS = 'v602-library-shelf-tag-page-pass';
const LIBRARY_SHELF_TAG_CURSOR_PASS = 'v602-library-shelf-tag-cursor-pass';
const LIBRARY_SHELF_FOCUS_PASS = 'v575-library-shelf-focus-pass';
const LIBRARY_SHELF_STABILITY_PASS = 'v646-library-shelf-stability-pass';
const LIBRARY_SHELF_SNAPSHOT_REVISION_PASS = 'v800-library-shelf-snapshot-revision-pass';
const LIBRARY_SHELF_HOT_PATH_PASS = 'v673-library-shelf-hot-path-pass';
const LIBRARY_SHELF_LAZY_USER_TAGS_PASS = 'v683-library-shelf-lazy-user-tags-pass';
const LIBRARY_SHELF_STATE_HASH_CACHE_PASS = 'v683-library-shelf-state-hash-cache-pass';
const LIBRARY_SHELF_MEMBERSHIP_CACHE_PASS = 'v683-library-shelf-membership-cache-pass';
const LIBRARY_VARIANT_VIEW_CONTRACT_PASS = 'v693-library-variant-view-contract-pass';
const LIBRARY_VARIANT_INCREMENTAL_METADATA_PASS = 'v814-library-variant-incremental-metadata-pass';
const LIBRARY_VARIANT_LOCAL_REGROUP_PASS = 'v817-library-variant-local-regroup-pass';
const LIBRARY_AUTHORIZED_CACHE_BUDGET_PASS = 'v814-library-authorized-cache-budget-pass';
const LIBRARY_VARIANT_REPRESENTATIVE_ROUTE_PASS = 'v693-library-variant-representative-route-pass';
const LIBRARY_VARIANT_MANUAL_GROUP_ROUTE_PASS = 'v721-library-variant-manual-group-route-pass';
const LIBRARY_VARIANT_CANDIDATE_ROUTE_PASS = 'v721-library-variant-candidate-route-pass';
const LIBRARY_VARIANT_UNDO_ROUTE_PASS = 'v725-library-variant-undo-route-pass';
const LIBRARY_VARIANT_COMPARE_ROUTE_PASS = 'v725-library-variant-compare-route-pass';
const LIBRARY_FOCUSED_FOLDER_AUTOLOAD_PASS = 'v697-library-focused-folder-autoload-pass';
const LIBRARY_EPISODE_BOUNDARY_PAYLOAD_PASS = 'v697-library-episode-boundary-payload-pass';
const LIBRARY_FOCUSED_FOLDER_COMPACT_PAYLOAD_PASS = 'v701-library-focused-folder-compact-payload-pass';

function sendAclFailure(res, auth) {
  return res.status(auth && auth.status || 403).json({
    ok: false,
    error: auth && auth.error || 'library_access_denied',
    message: auth && auth.error === 'reader_user_session_required'
      ? 'Reader API requires a normal user session. Owner sessions are limited to the management console.'
      : 'Library access denied for this user.'
  });
}

function sendRouteError(res, err) {
  if(res.destroyed||res.writableEnded)return;
  if(err?.code==='SHELF_FACET_CONTEXT_INVALID')return res.status(400).json({ok:false,error:'invalid_facet_context',message:err.message});
  if (err && ['CONTENT_WORKER_TASK_TIMEOUT','LIBRARY_VARIANT_PRESENTATION_TASK_TIMEOUT','LIBRARY_SHELF_TASK_TIMEOUT'].includes(err.code)) {
    const publicError = getPublicApiError(err);
    res.setHeader('Retry-After', String(publicError.retryAfterSeconds));
    return res.status(publicError.status).json({ok:false,error:publicError.error,message:publicError.message,retryAfterSeconds:publicError.retryAfterSeconds});
  }
  if (err && err.code === 'ILLUSTRATED_BUNDLE_INVALID') return res.status(Number(err.statusCode) || 422).json({ ok:false, error:'illustrated_bundle_invalid', message:err.message, entry:err.entry || '', size:err.size || 0, maxBytes:err.maxBytes || 0 });
  if (err?.code === 'EPUB_READ_FAILED') return res.status(err.statusCode).json({ ok:false, error:'epub_read_failed', message:err.message });
  if (err && (err.code === 'TEXT_FILE_TOO_LARGE' || Number(err.status || err.statusCode) === 413)) {
    return res.status(413).json({ ok: false, error: 'text_file_too_large', message: 'TXT 파일이 MAX_TEXT_FILE_BYTES 한도를 초과했습니다.', maxBytes: err.maxBytes || 0, size: err.size || 0, pass: err.pass || '' });
  }
  if (err && err.code === 'CONTENT_WORKER_QUEUE_FULL') {
    res.setHeader('Retry-After', String(Math.max(1, Number(err.retryAfterSeconds) || 1)));
    return res.status(503).json({ ok:false, error:'content_worker_busy', message:'대용량 TXT 처리 대기열이 가득 찼습니다. 잠시 후 다시 시도해 주세요.', pass:err.pass || CONTENT_WORKER_OVERLOAD_PASS, maxQueuedTasks:Math.max(0, Number(err.maxQueuedTasks) || 0) });
  }
  if (err && err.code === 'CONTENT_WORKER_LARGE_FILE_FAILED') {
    res.setHeader('Retry-After', String(Math.max(1, Number(err.retryAfterSeconds) || 2)));
    return res.status(503).json({ ok:false, error:'content_worker_failed', message:'대용량 TXT 처리 워커가 실패해 안전상 메인 스레드 재처리를 중단했습니다.', pass:err.pass || CONTENT_WORKER_OVERLOAD_PASS, size:Math.max(0, Number(err.size) || 0) });
  }
  if (err && (err.code === 'LIBRARY_COLD_BUILD_PENDING' || err.code === 'LIBRARY_COLD_BUILD_BACKOFF' || err.code === 'LIBRARY_COLD_BUILD_FAILED' || err.code === 'LIBRARY_SHELF_BUSY')) {
    const retryAfter = Math.max(1, Number(err.retryAfterSeconds) || 1);
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(503).json({
      ok:false,
      error:err.code === 'LIBRARY_SHELF_BUSY' ? 'library_shelf_busy' : 'library_warming',
      message:err.code === 'LIBRARY_SHELF_BUSY'
        ? '서재 요청이 몰려 현재 요청을 제한했습니다. 잠시 후 다시 시도해 주세요.'
        : ['LIBRARY_COLD_BUILD_BACKOFF','LIBRARY_COLD_BUILD_FAILED'].includes(err.code)
          ? '서재 저장소 연결이 불안정해 반복 전체 스캔을 잠시 중단했습니다. 마지막 정상 목록을 복구하거나 잠시 후 다시 시도해 주세요.'
          : '서재 색인을 준비하고 있습니다. 잠시 후 다시 시도해 주세요.',
      retryAfterSeconds:retryAfter,
      pass:err.pass || LIBRARY_SHELF_STABILITY_PASS
    });
  }
  if (err && err.code === 'LIBRARY_SHELF_SNAPSHOT_CHANGED') {
    return res.status(409).json({
      ok:false,
      error:'library_shelf_snapshot_changed',
      message:err.message || '서재 데이터 세대가 페이지 요청 사이에 변경되었습니다. 현재 화면 기준으로 다시 동기화합니다.',
      expectedSnapshotRevision:String(err.expectedSnapshotRevision || '').slice(0,160),
      snapshotRevision:String(err.snapshotRevision || '').slice(0,160),
      pass:err.pass || LIBRARY_SHELF_SNAPSHOT_REVISION_PASS
    });
  }
  if (err && (err.code === 'LIBRARY_ACCESS_DENIED' || Number(err.status || err.statusCode) === 403)) {
    return res.status(403).json({ ok: false, error: 'library_access_denied', message: 'Library access denied for this user.' });
  }
  console.error(err);
  return res.status(500).json({ error:'internal_server_error', message:'request failed' });
}

function buildAuthCacheScope(auth, accountService) {
  const scope = auth?.metadataView ? {...buildAuthCacheScopeMemoized(auth, accountService),metadataView:true,accessSig:stableHash(auth.access)} : buildAuthCacheScopeMemoized(auth, accountService);
  return auth?.personalTrashRevision ? {...scope,personalTrashRevision:auth.personalTrashRevision} : scope;
}

const {
  encodeShelfCursor, decodeShelfCursor, encodeTreeCursor, decodeTreeCursor,
  encodeFolderFilterCursor, decodeFolderFilterCursor, normalizeShelfTagQuery,
  encodeShelfTagCursor, decodeShelfTagCursor, eligibleShelfTagCount
} = createNovelsRouteCursorUtils({
  LIBRARY_SHELF_CURSOR_PASS, LIBRARY_TREE_CURSOR_PASS,
  LIBRARY_FOLDER_FILTER_CURSOR_PASS, LIBRARY_SHELF_TAG_CURSOR_PASS
});

function buildNovelsEtag(body, auth, accountService, librarySignature, options = {}) {
  const scope = options.scope || buildAuthCacheScope(auth, accountService);
  const bodyHash = options.bodyHash || stableHash(body || []);
  return buildWeakEtag({
    pass: NOVELS_CONDITIONAL_CACHE_PASS,
    scope,
    librarySignature: String(librarySignature || ''),
    bodyHash
  });
}



function isSearchScanRequest(req) {
  const header = typeof req.get === 'function' ? req.get('X-Search-Scan') : '';
  const query = req && req.query ? req.query.searchScan : '';
  return String(header || query || '').trim() === '1' || String(header || query || '').toLowerCase() === 'true';
}

function isFullSearchAllowedForAuth(auth, accountService) {
  if (!auth || !auth.session) return false;
  if (auth.session.userId === '__test__') return true;
  if (accountService && typeof accountService.canUserFullSearch === 'function') return accountService.canUserFullSearch(auth.session.userId);
  const snapshot = accountService && typeof accountService.getUserAccessSnapshot === 'function' ? accountService.getUserAccessSnapshot(auth.session.userId) : null;
  return !snapshot || !snapshot.appPermissions || snapshot.appPermissions.fullSearch !== false;
}

function sendFullSearchDenied(res) {
  res.setHeader('X-Full-Search-Permission', CONTENT_FULL_SEARCH_PERMISSION_PASS);
  return res.status(403).json({ ok:false, error:'full_search_permission_denied', message:'전체검색 권한이 없습니다.', pass:CONTENT_FULL_SEARCH_PERMISSION_PASS });
}

function buildContentChunkEtag(body, auth, accountService, scope) {
  return buildWeakEtag({
    pass: CONTENT_CHUNK_CONDITIONAL_CACHE_PASS,
    scope: buildAuthCacheScope(auth, accountService),
    novelId: scope && scope.novelId || '',
    episodeId: scope && scope.episodeId || '',
    singleFile: !!(scope && scope.singleFile),
    chunkIndex: Number(scope && scope.chunkIndex || 1),
    totalChunks: Number(scope && scope.totalChunks || 1),
    fileStatSig: String(scope && scope.fileStatSig || ''),
    fileTextHash: String(scope && scope.fileTextHash || ''),
    preprocessSig: String(scope && scope.preprocessSig || ''),
    bodyHash: stableHash(body || {})
  });
}

function createNovelsRouter(options = {}) {
  const router = createAsyncSafeRouter();
  const setNoStore = options.setNoStore || (() => {});
  const libraryPath = options.libraryPath;
  const libraryService = options.libraryService;
  const contentService = options.contentService;
  const illustratedBundleService = options.illustratedBundleService || null;
  const sessionStore = options.sessionStore || { getSession: () => ({ kind: 'user', userId: '__test__' }) };
  const accountService = options.accountService || { getUserLibraryAccess: () => ({ mode: 'all', folders: [] }) };
  const userStateServiceManager = options.userStateServiceManager || null;
  const metadataService = options.metadataService || null;
  const libraryContentFingerprintService = options.libraryContentFingerprintService || null;
  const libraryVariantPreferenceService = options.libraryVariantPreferenceService || null;
  const requireSameOrigin = options.requireSameOrigin || ((_req, _res, next) => next());
  const requireCsrf = options.requireCsrf || ((_req, _res, next) => next());
  const checkApiWriteLimit = options.checkApiWriteLimit || (() => true);
  router.use(require('../middleware/feature-permissions').createFeaturePermissionGate({sessionStore,accountService}));
  const aclBypassForStructureSmoke = !options.sessionStore && !options.accountService;
  const libraryShuffle = createLibraryShuffleService();
  const shuffleIdentity = auth => ({actor:String(auth.session?.userId || auth.session?.id || ''),exempt:hasFeaturePermission(auth.session,accountService,'shuffleCooldownBypass')});
  const novelsResponseCache = new Map();
  const authorizedLibraryCache = new WeakMap();
  const AUTHORIZED_LIBRARY_CACHE_MAX = Math.max(1, Math.min(32, Number(options.authorizedLibraryCacheMax) || 12));
  const AUTHORIZED_LIBRARY_CACHE_MAX_REFS = Math.max(1000, Math.min(4_000_000, Number(options.authorizedLibraryCacheMaxRefs) || 480_000));
  const treeCatalogCache = new WeakMap();
  const shelfFacetCache = new WeakMap();
  const shelfStaticFacetCache = new WeakMap();
  const shelfStateRevisionBuilder = createShelfStateRevisionBuilder({
    stableHash,
    stateRevisionPass:LIBRARY_STATE_REVISION_SPLIT_PASS,
    hashCachePass:LIBRARY_SHELF_STATE_HASH_CACHE_PASS,
    revisionMemoPass:LIBRARY_SHELF_REVISION_MEMO_PASS
  });
  const shelfSelectionMembershipCache = new WeakMap();
  const shelfVariantIdsCache = new WeakMap();
  const shelfSearchIndex = createLibraryShelfSearchIndex({
    getAliases:novel => variantIdsForNovel(novel),
    getMetadataChanges:revision=>metadataService?.getPresentationChangesSince?.(revision),
    maxQueriesPerCatalog:options.shelfSearchPrefixCacheMax
  });
  const NOVELS_RESPONSE_CACHE_MAX = Math.max(0, Number(options.novelsResponseCacheMax) || 128);
  const NOVELS_RESPONSE_CACHE_MAX_BYTES = Math.max(0, Number(options.novelsResponseCacheMaxBytes) || 16 * 1024 * 1024);
  const NOVELS_RESPONSE_CACHE_ENTRY_MAX_BYTES = Math.max(0, Number(options.novelsResponseCacheEntryMaxBytes) || 2 * 1024 * 1024);
  const LEGACY_NOVELS_MAX_UNPAGED = Math.max(100, Math.min(20000, Number(options.legacyNovelsMaxUnpaged) || 5000));
  const LEGACY_NOVELS_PAGE_MAX = Math.max(100, Math.min(2000, Number(options.legacyNovelsPageMax) || 1000));
  let novelsResponseCacheBytes = 0;
  const LIBRARY_FINGERPRINT_ENTRY_DELAY_MS = Math.max(1000, Math.min(120000, Number(options.libraryFingerprintEntryDelayMs) || 15000));
  const shelfRuntime = createNovelsShelfRuntime({
    responseCacheMax:options.shelfResponseCacheMax,
    responseCacheMaxBytes:options.shelfResponseCacheMaxBytes,
    selectionSnapshotCacheMax:options.shelfSelectionSnapshotCacheMax,
    selectionSnapshotCacheMaxRefs:options.shelfSelectionSnapshotCacheMaxRefs,
    facetResponseCacheMax:options.shelfFacetResponseCacheMax,
    facetResponseCacheMaxBytes:options.shelfFacetResponseCacheMaxBytes,
    facetDatasetCacheMax:options.shelfFacetDatasetCacheMax,
    facetDatasetCacheMaxRefs:options.shelfFacetDatasetCacheMaxRefs,
    folderFacetDatasetCacheMax:options.folderFacetDatasetCacheMax,
    folderFacetDatasetCacheMaxRefs:options.folderFacetDatasetCacheMaxRefs,
    presentationConcurrency:options.libraryShelfBuildConcurrency,
    presentationMaxPending:options.libraryShelfBuildMaxPending,
    taskTimeoutMs:options.libraryShelfTaskTimeoutMs,
    busyPass:LIBRARY_SHELF_STABILITY_PASS
  });
  const {
    getShelfResponseCache,
    setShelfResponseCache,
    getShelfSelectionSnapshotCache,
    setShelfSelectionSnapshotCache,
    getShelfFacetResponseCache,
    setShelfFacetResponseCache,
    getShelfFacetDatasetCache,
    setShelfFacetDatasetCache,
    getFolderFacetDatasetCache,
    setFolderFacetDatasetCache,
    runLibraryPresentationTask
  } = shelfRuntime;
  async function runRequestPresentationTask(res,key,task){
    const context=createRequestAbortContext(null,res);
    try{if(res.destroyed)throw Object.assign(new Error('Aborted'),{name:'AbortError'});return await runLibraryPresentationTask(key,task,{signal:context.signal});}
    finally{context.cleanup();}
  }




  if (!libraryPath) throw new Error('libraryPath is required');
  if (!libraryService) throw new Error('libraryService is required');
  if (!contentService) throw new Error('contentService is required');

  function getMetadataRevision() {
    if (metadataService && typeof metadataService.getPresentationRevision === 'function') return Math.max(0, Number(metadataService.getPresentationRevision()) || 0);
    return metadataService && typeof metadataService.getRevision === 'function' ? Math.max(0, Number(metadataService.getRevision()) || 0) : 0;
  }

  function enrichNovel(novel) {
    return metadataService && typeof metadataService.enrichNovel === 'function' ? metadataService.enrichNovel(novel) : novel;
  }



  async function getAuthorizedLibrary(req, res, opdsAuth = null) {
    const auth = opdsAuth || (aclBypassForStructureSmoke ? { ok: true, session: { kind: 'user', userId: '__test__' }, access: { mode: 'all', folders: [] } } : getUserLibraryAccessFromRequest(req, { sessionStore, accountService }));
    if (!auth.ok) {
      sendAclFailure(res, auth);
      return null;
    }
    if (/^\/novels\/shelf(?:\/|$)/.test(String(req.path || ''))) appendVaryHeader(res,'X-Metadata-View');
    if (!opdsAuth && req.get?.('X-Metadata-View') === '1' && /^\/novels\/shelf(?:\/|$)/.test(String(req.path || ''))) {
      if (!(auth.session?.kind==='owner'||require('../services/feature-permissions').currentPermissions(auth.session,accountService)?.metadataAccess===true)) {sendAclFailure(res,{status:403,error:'metadata_access_required'});return null;}
      auth.access={mode:'all',folders:[]}; auth.metadataView=true;
    }
    const library = await readLibraryForRequest(libraryService);
    libraryService.setLibraryMetaHeaders(res);
    if (!Array.isArray(library)) return { auth, library:[], filtered:[] };
    if (auth.access && auth.access.mode === 'all') return applyAdultDisplayFilter(req, res, { auth, library, filtered:library }, !!opdsAuth);
    const accessSig = stableHash(auth.access || {});
    let cache = authorizedLibraryCache.get(library);
    if (!cache) {
      cache = { entries:new Map(), refs:0, pass:LIBRARY_AUTHORIZED_CACHE_BUDGET_PASS };
      authorizedLibraryCache.set(library, cache);
    }
    let entry = cache.entries.get(accessSig);
    let filtered = entry && entry.filtered;
    if (filtered) {
      cache.entries.delete(accessSig);
      cache.entries.set(accessSig, entry);
    } else {
      filtered = filterLibraryByAccess(library, auth.access);
      entry = { filtered, refs:Math.max(0, filtered.length) };
      cache.entries.set(accessSig, entry);
      cache.refs += entry.refs;
      while (cache.entries.size > 1 && (cache.entries.size > AUTHORIZED_LIBRARY_CACHE_MAX || cache.refs > AUTHORIZED_LIBRARY_CACHE_MAX_REFS)) {
        const oldestKey = cache.entries.keys().next().value;
        const oldest = cache.entries.get(oldestKey);
        cache.entries.delete(oldestKey);
        cache.refs = Math.max(0, cache.refs - Math.max(0, Number(oldest && oldest.refs) || 0));
      }
    }
    return applyAdultDisplayFilter(req, res, { auth, library, filtered }, !!opdsAuth);
  }

  async function applyAdultDisplayFilter(req, res, ctx, force = false) {
    if (ctx.auth.metadataView) return ctx;
    const catalogRequest = force || /^\/novels(?:\/(?:shelf|tree)(?:\/|$).*)?$/.test(String(req.path || ''));
    if (options.personalTrashService && catalogRequest) {
      const record = await options.personalTrashService.read(ctx.auth.session.userId);
      ctx.auth.personalTrashRevision = record.revision;
      ctx.filtered = options.personalTrashService.filter(ctx.filtered, record);
      res.setHeader('X-Library-Signature', `${res.getHeader('X-Library-Signature') || ''}:personal:${record.revision}`);
    }
    const service = options.libraryAdultDisplayService;
    if (!service || !catalogRequest) return ctx;
    const [preference, policy] = await Promise.all([service.readPreference(ctx.auth.session.userId), service.readPolicy(ctx.auth.session.userId)]);
    const shared = preference.showAdultWorks ? {} : getSharedStateForAuth(ctx.auth);
    const tagRevision = preference.showAdultWorks ? '' : buildShelfStateRevisions(shared).tree;
    const metadataRevision = getMetadataRevision();
    const tags = createUserTagContext(shared);
    // Keep the public signature unchanged. Only the internal selection scope may
    // ignore metadata revisions when adult filtering cannot change membership.
    if (preference.showAdultWorks) ctx.selectionLibrarySignature = stableHash([String(res.getHeader('X-Library-Signature') || ''), preference.revision, policy.revision, policy.tags]);
    const displayRevision = stableHash([preference.revision, preference.showAdultWorks, policy.revision, policy.tags, metadataRevision, tagRevision]);
    res.setHeader('X-Library-Signature', `${res.getHeader('X-Library-Signature') || ''}:${displayRevision}`);
    ctx.adultDisplay = { source:ctx.filtered, preference, policy, metadataRevision, tagRevision, tags };
    if (!preference.showAdultWorks) ctx.filtered = await runRequestPresentationTask(res,`adult-display:${displayRevision}:${String(res.getHeader('X-Library-Signature'))}:${stableHash(buildAuthCacheScope(ctx.auth, accountService))}`,
      () => service.filter(ctx.filtered, { preference, policy, enrichNovel, userTags:novel => userTagsForNovel(tags, novel), metadataRevision, tagRevision }));
    ctx.displayFiltered = !preference.showAdultWorks;
    return ctx;
  }

  const adultSourceIndexes = new WeakMap();
  const adultPresentationViews = new WeakMap();
  async function getDisplayVariantPresentation(ctx, presentationOptions = {}) {
    const display = ctx.adultDisplay;
    const presentation = await getVariantPresentationAsync(display?.source || ctx.filtered, presentationOptions);
    if (!display || display.preference.showAdultWorks) return presentation;
    let index = adultSourceIndexes.get(display.source);
    if (!index) { index = new Map(display.source.map(novel => [String(novel.id), novel])); adultSourceIndexes.set(display.source, index); }
    const items = await options.libraryAdultDisplayService.filter(presentation.items, {
      ...display, enrichNovel:novel => novel,
      tagRevision:`${display.tagRevision}:${presentation.fingerprintRevision}:${presentation.preferenceRevision}`,
      userTags:novel => [...userTagsForNovel(display.tags, novel), ...variantIdsForNovel(novel).flatMap(id => {
        const raw = index.get(id); if (!raw) return [];
        const value = enrichNovel(raw);
        return [value.tags, value.genres].flatMap(tags => Array.isArray(tags) ? tags : []);
      })]
    });
    if (items.length === presentation.items.length) return presentation;
    const revision = `${presentation.metadataRevision}:${presentation.fingerprintRevision}:${presentation.preferenceRevision}`;
    const cached = adultPresentationViews.get(items);
    if (cached?.source === presentation && cached.revision === revision) return cached.value;
    const value = { ...presentation, items, byAlias:new Map(items.flatMap(novel => variantIdsForNovel(novel).map(id => [id, novel]))),
      byId:new Map(items.map(novel => [String(novel.id), novel])), hiddenVariantCount:items.reduce((sum, novel) => sum + (Number(novel.hiddenVariantCount) || 0), 0) };
    adultPresentationViews.set(items, { source:presentation, revision, value });
    return value;
  }

  async function getAuthorizedNovelForRead(req, res, novelId, options = {}) {
    const auth = aclBypassForStructureSmoke ? { ok:true, session:{ kind:'user', userId:'__test__' }, access:{ mode:'all', folders:[] } } : getUserLibraryAccessFromRequest(req, { sessionStore, accountService });
    if (!auth.ok) {
      sendAclFailure(res, auth);
      return null;
    }
    let novel = null;
    if (libraryService && typeof libraryService.getNovelByIdCachedAsync === 'function') {
      novel = await libraryService.getNovelByIdCachedAsync(novelId, options);
      libraryService.setLibraryMetaHeaders(res);
    } else {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return null;
      novel = getNovelFromAuthorizedContext(ctx, novelId);
      return { auth:ctx.auth, novel, pass:LIBRARY_TARGETED_NOVEL_READ_PASS, fallback:true };
    }
    if (!novel) return { auth, novel:null, pass:LIBRARY_TARGETED_NOVEL_READ_PASS };
    if (options.filterEpisodes === true && novel.isMultiFile && !(auth.access && auth.access.mode === 'all')) {
      novel = filterLibraryByAccess([novel], auth.access)[0] || null;
    }
    return { auth, novel, pass:LIBRARY_TARGETED_NOVEL_READ_PASS, fallback:false };
  }



  function getNovelFromAuthorizedContext(ctx, novelId) {
    const id = String(novelId || '').trim();
    if (!id || !ctx) return null;
    if (libraryService && typeof libraryService.getNovelByIdCached === 'function') {
      return libraryService.getNovelByIdCached(id, ctx.library);
    }
    return (Array.isArray(ctx.library) ? ctx.library : []).find(novel => novel && String(novel.id || '') === id) || null;
  }

  function deleteNovelsResponseCacheEntry(cacheKey) {
    if (!novelsResponseCache.has(cacheKey)) return;
    const current = novelsResponseCache.get(cacheKey);
    novelsResponseCache.delete(cacheKey);
    novelsResponseCacheBytes = Math.max(0, novelsResponseCacheBytes - Math.max(0, Number(current && current.payloadBytes) || 0));
  }

  function trimNovelsResponseCache() {
    while (novelsResponseCache.size > NOVELS_RESPONSE_CACHE_MAX || (NOVELS_RESPONSE_CACHE_MAX_BYTES > 0 && novelsResponseCacheBytes > NOVELS_RESPONSE_CACHE_MAX_BYTES)) {
      const oldestKey = novelsResponseCache.keys().next().value;
      if (!oldestKey) break;
      deleteNovelsResponseCacheEntry(oldestKey);
    }
  }

  function setNovelsResponseCacheEntry(cacheKey, entry) {
    const payloadBytes = Math.max(0, Number(entry && entry.payloadBytes) || 0);
    if (NOVELS_RESPONSE_CACHE_MAX <= 0 || NOVELS_RESPONSE_CACHE_MAX_BYTES <= 0) return 'cache-budget-disabled';
    if (NOVELS_RESPONSE_CACHE_ENTRY_MAX_BYTES > 0 && payloadBytes > NOVELS_RESPONSE_CACHE_ENTRY_MAX_BYTES) return 'entry-too-large';
    deleteNovelsResponseCacheEntry(cacheKey);
    novelsResponseCache.set(cacheKey, entry);
    novelsResponseCacheBytes += payloadBytes;
    trimNovelsResponseCache();
    return '';
  }

  function getSerializedNovelsBody(filtered, auth, librarySignature, libraryBuildCount = 0) {
    const scope = buildAuthCacheScope(auth, accountService);
    const metadataRevision = getMetadataRevision();
    const cacheKey = stableHash({ pass: LIBRARY_CATALOG_PERFORMANCE_PASS, scope, librarySignature: String(librarySignature || ''), libraryBuildCount: Number(libraryBuildCount) || 0, metadataRevision });
    const cached = novelsResponseCache.get(cacheKey);
    if (cached && Array.isArray(cached.body)) {
      deleteNovelsResponseCacheEntry(cacheKey);
      novelsResponseCache.set(cacheKey, cached);
      novelsResponseCacheBytes += Math.max(0, Number(cached.payloadBytes) || 0);
      if (libraryService && typeof libraryService.recordNovelsApiPayloadMetrics === 'function') {
        libraryService.recordNovelsApiPayloadMetrics({ cacheHit: true, serialized: false, serializeMs: 0, payloadBytes: cached.payloadBytes, novelCount: cached.body.length, responseCacheBytes: novelsResponseCacheBytes });
      }
      return { body: cached.body, bodyHash: cached.bodyHash, payloadBytes: cached.payloadBytes, scope, cacheHit: true, serializeMs: 0, responseCacheBytes: novelsResponseCacheBytes, cacheSkipped: false, cacheSkipReason: '' };
    }
    const startedAt = process.hrtime.bigint();
    const body = filtered.map(enrichNovel).map(serializeNovelMeta);
    const json = JSON.stringify(body);
    const serializeMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const payloadBytes = Buffer.byteLength(json);
    const bodyHash = sha256(json);
    const entry = { body, bodyHash, payloadBytes, createdAt: Date.now() };
    const cacheSkipReason = setNovelsResponseCacheEntry(cacheKey, entry);
    const cacheSkipped = !!cacheSkipReason;
    if (libraryService && typeof libraryService.recordNovelsApiPayloadMetrics === 'function') {
      libraryService.recordNovelsApiPayloadMetrics({ cacheHit: false, serialized: true, serializeMs, payloadBytes, novelCount: body.length, responseCacheBytes: novelsResponseCacheBytes, cacheSkipped, cacheSkipReason });
    }
    return { body, bodyHash, payloadBytes, scope, cacheHit: false, serializeMs, responseCacheBytes: novelsResponseCacheBytes, cacheSkipped, cacheSkipReason };
  }

  const { mutationPermissionPathForFilePath, novelMutationPermissionPath, serializeNovelMeta, shelfText, normalizeFacetText, shelfGroupKind, shelfPublicationStatus, shelfCategories, shelfFilterTags, deriveShelfFacets, serializeTreeNovel, serializeShelfNovel, serializeVariantCandidateNovel } = createNovelsSerializers({ LIBRARY_EPISODE_BOUNDARY_PAYLOAD_PASS, LIBRARY_VARIANT_VIEW_CONTRACT_PASS, LIBRARY_FOCUSED_FOLDER_COMPACT_PAYLOAD_PASS, LIBRARY_VARIANT_GROUPING_PASS, LIBRARY_VARIANT_COMPARE_ROUTE_PASS });

  const normalizeFolderFacetPath = value => normalizeFolderFacetPathWith(normalizeFacetText, value);
  const folderFacetPrefixes = novel => folderFacetPrefixesWith(normalizeFacetText, novel);

  function treeDuplicateInfoForNovel(presentation, novel) {
    const id = String(novel && novel.id || '');
    if (!id || !presentation || !(presentation.byAlias instanceof Map)) return null;
    const group = presentation.byAlias.get(id);
    if (!group || !group.isVariantGroup || Math.max(0, Number(group.hiddenVariantCount) || 0) < 1) return null;
    const relation = (Array.isArray(group.variants) ? group.variants : []).find(item => String(item && item.id || '') === id)?.relation || '';
    const aliases = Array.from(new Set([
      group.id,
      ...(Array.isArray(group.progressAliases) ? group.progressAliases : []),
      ...(Array.isArray(group.variantMemberIds) ? group.variantMemberIds : [])
    ].map(value => String(value || '')).filter(Boolean)));
    return {
      groupId:String(group.variantGroupId || ''),
      count:Math.max(2, Number(group.variantCount) || aliases.length || 2),
      representativeId:String(group.id || ''),
      relation:String(relation || ''),
      progressAliases:aliases,
      variantMemberIds:aliases
    };
  }

  function getTreeCatalogSource(ctx) {
    if (ctx && !ctx.displayFiltered && ctx.auth && ctx.auth.access && ctx.auth.access.mode === 'all' && typeof libraryService.getShelfTitleCatalog === 'function') {
      const titleCatalog = libraryService.getShelfTitleCatalog();
      if (Array.isArray(titleCatalog) && titleCatalog.length === ctx.library.length) return titleCatalog;
    }
    return Array.isArray(ctx && ctx.filtered) ? ctx.filtered : [];
  }

  function getTreeCatalogPage(source, offset = 0, limit = 1000, presentation = null, options = {}) {
    if (!Array.isArray(source)) return { items:[], bodyHash:hashTreePageItems([]), total:0, offset:0, nextOffset:0 };
    const metadataRevision = getMetadataRevision();
    const total = source.length;
    const safeOffset = Math.max(0, Math.min(total, Number(offset) || 0));
    const safeLimit = Math.max(100, Math.min(2000, Number(limit) || 1000));
    // Tree/explorer is a raw file catalog. Only the requested page is enriched
    // and serialized; card shelf variant grouping remains on its existing
    // presentation path. This prevents a tree request from duplicating all
    // 80k catalog objects in memory before sending the first page.
    const items = source.slice(safeOffset, safeOffset + safeLimit)
      .map(novel => {
        const enriched = enrichNovel(novel);
        return serializeTreeNovel(enriched, treeDuplicateInfoForNovel(presentation, enriched), options);
      });
    return { items, bodyHash:hashTreePageItems(items), total, offset:safeOffset, nextOffset:safeOffset + items.length, metadataRevision };
  }



  function getFocusedTreeCatalogSource(source, folderPath = '') {
    if (!Array.isArray(source)) return [];
    let byFolder = treeCatalogCache.get(source);
    if (!byFolder) {
      byFolder = new Map();
      for (const novel of source) {
        const key = normalizeFolderFacetPath(novel && novel.categoryPath);
        const bucket = byFolder.get(key) || [];
        bucket.push(novel);
        byFolder.set(key, bucket);
      }
      treeCatalogCache.set(source, byFolder);
    }
    return byFolder.get(normalizeFolderFacetPath(folderPath)) || [];
  }

  // Catalog IDs are opaque encoded paths, not display text. Never truncate them:
  // a long Unicode path can exceed 200 characters and share that prefix with another file.
  const variantPresentationManager = options.variantPresentationManager || createLibraryVariantPresentationManager({
    metadataService,
    libraryService,
    libraryContentFingerprintService,
    libraryVariantPreferenceService,
    enrichNovel,
    getMetadataRevision,
    libraryFingerprintEntryDelayMs:LIBRARY_FINGERPRINT_ENTRY_DELAY_MS,
    incrementalMetadataPass:LIBRARY_VARIANT_INCREMENTAL_METADATA_PASS,
    localRegroupPass:LIBRARY_VARIANT_LOCAL_REGROUP_PASS,
    variantWorkerCount:options.libraryVariantWorkerCount,
    variantWorkerMaxPending:options.libraryVariantWorkerMaxPending,
    variantWorkerIdleTtlMs:options.libraryVariantWorkerIdleTtlMs,
    variantSnapshotCachePath:options.libraryVariantSnapshotCachePath,
    variantSnapshotCacheEnabled:options.libraryVariantSnapshotCacheEnabled,
    variantSnapshotCompressionLevel:options.libraryVariantSnapshotCompressionLevel,
    variantSnapshotWriteDelayMs:options.libraryVariantSnapshotWriteDelayMs
  });
  const getVariantPresentation = variantPresentationManager.getVariantPresentation;
  const getVariantPresentationAsync = variantPresentationManager.getVariantPresentationAsync;
  const getCachedVariantPresentation = variantPresentationManager.getCachedVariantPresentation;

  require('./personal-trash-routes').registerPersonalTrashRoutes({router,service:options.personalTrashService,sessionStore,accountService,getAuthorizedLibrary,getPresentation:getDisplayVariantPresentation,aliases:variantIdsForNovel,requireSameOrigin,requireCsrf,setNoStore,checkApiWriteLimit});

  function variantIdsForNovel(novel) {
    if (novel && typeof novel === 'object') {
      const cached = shelfVariantIdsCache.get(novel);
      if (cached) return cached;
      const values = Array.isArray(novel.progressAliases) ? novel.progressAliases : [novel.id];
      const ids = Object.freeze(values.map(value => String(value || '')).filter(Boolean));
      shelfVariantIdsCache.set(novel, ids);
      return ids;
    }
    return [];
  }

  function createUserTagContext(shared = {}) {
    const assignments = shared.novelUserTags && typeof shared.novelUserTags === 'object' && !Array.isArray(shared.novelUserTags) ? shared.novelUserTags : {};
    const definitions = new Map((Array.isArray(shared.userTags) ? shared.userTags : []).map(value => {
      const tag = normalizeFacetText(value, 40);
      return [tag.toLocaleLowerCase('ko-KR'), tag];
    }).filter(([key, value]) => key && value));
    return { assignments, definitions, pass:LIBRARY_SHELF_HOT_PATH_PASS };
  }

  function userTagsForNovel(context = {}, novel = {}) {
    const assignments = context.assignments && typeof context.assignments === 'object' && !Array.isArray(context.assignments) ? context.assignments : {};
    const definitions = context.definitions instanceof Map ? context.definitions : new Map();
    const out = [];
    const seen = new Set();
    for (const id of variantIdsForNovel(novel)) {
      for (const value of (Array.isArray(assignments[id]) ? assignments[id] : [])) {
        const key = normalizeFacetText(value, 40).toLocaleLowerCase('ko-KR');
        const tag = definitions.get(key);
        if (!tag || seen.has(key)) continue;
        seen.add(key);
        out.push(tag);
        if (out.length >= 20) return out;
      }
    }
    return out;
  }

  function withUserTags(novel, shared = {}, options = {}) {
    const userTagContext = options.userTagContext || createUserTagContext(shared);
    const userTags = userTagsForNovel(userTagContext, novel);
    const metadataTags = Array.isArray(novel && novel.tags) ? novel.tags : [];
    const tags = [];
    const seen = new Set();
    for (const value of [...metadataTags, ...userTags]) {
      const tag = normalizeFacetText(value, 100);
      const key = tag.toLocaleLowerCase('ko-KR');
      if (!tag || seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
      if (tags.length >= 40) break;
    }
    const shelfSearchKey = options.includeSearchKey === false ? '' : [
      String(novel && novel.shelfSearchKey || ''),
      novel && novel.title,
      novel && novel.author,
      novel && novel.description,
      novel && novel.synopsis,
      novel && novel.categoryPath,
      ...(Array.isArray(novel && novel.category) ? novel.category : []),
      ...tags,
      ...(Array.isArray(novel && novel.genres) ? novel.genres : []),
      ...userTags
    ]
      .map(value => normalizeFacetText(value, 4000))
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 32768)
      .toLocaleLowerCase('ko-KR');
    return { ...novel, tags, userTags, shelfSearchKey };
  }

  function decorateSerializedNovelWithUserTags(novel, shared = {}, userTagContext = createUserTagContext(shared)) {
    const decorated = withUserTags(novel, shared, { userTagContext, includeSearchKey:false });
    return {
      ...novel,
      tags: decorated.tags,
      userTags: decorated.userTags
    };
  }

  function getSharedStateForAuth(auth) {
    const userId = String(auth && auth.session && auth.session.userId || '');
    if (!userId || userId === '__test__' || !userStateServiceManager) return { favorites: [], recents: [], userTags: [], novelUserTags: {}, sharedVersion:0, sharedUpdatedAt:0 };
    try {
      if (typeof userStateServiceManager.readShelfStateForUserId === 'function') {
        const shelf = userStateServiceManager.readShelfStateForUserId(userId) || {};
        return {
          favorites: Array.isArray(shelf.favorites) ? shelf.favorites : [],
          recents: Array.isArray(shelf.recents) ? shelf.recents : [],
          userTags: Array.isArray(shelf.userTags) ? shelf.userTags : [],
          novelUserTags: shelf.novelUserTags && typeof shelf.novelUserTags === 'object' && !Array.isArray(shelf.novelUserTags) ? shelf.novelUserTags : {},
          sharedVersion:Math.max(0, Number(shelf.sharedVersion) || 0),
          sharedUpdatedAt:Math.max(0, Number(shelf.sharedUpdatedAt) || 0)
        };
      }
      const readState = userStateServiceManager.readNormalizedStateForUserId || userStateServiceManager.getNormalizedStateForUserId;
      if (typeof readState !== 'function') return { favorites: [], recents: [], userTags: [], novelUserTags: {}, sharedVersion:0, sharedUpdatedAt:0 };
      const normalized = readState.call(userStateServiceManager, userId);
      const shared = normalized && normalized.state && normalized.state.shared || {};
      return {
        favorites: Array.isArray(shared.favorites) ? shared.favorites : [],
        recents: Array.isArray(shared.recents) ? shared.recents : [],
        userTags: Array.isArray(shared.userTags) ? shared.userTags : [],
        novelUserTags: shared.novelUserTags && typeof shared.novelUserTags === 'object' && !Array.isArray(shared.novelUserTags) ? shared.novelUserTags : {},
        sharedVersion:Math.max(0, Number(normalized?.state && normalized.state.syncMeta && normalized.state.syncMeta.sharedVersion) || 0),
        sharedUpdatedAt:Math.max(0, Number(normalized?.state && normalized.state.syncMeta && normalized.state.syncMeta.sharedUpdatedAt) || 0)
      };
    } catch {
      return { favorites: [], recents: [], userTags: [], novelUserTags: {}, sharedVersion:0, sharedUpdatedAt:0 };
    }
  }

  function buildShelfStateRevisions(shared = {}) {
    return shelfStateRevisionBuilder.build(shared);
  }

  function shelfStateCacheRevision(shared = {}, scope = 'all', revisions = null) {
    const built = revisions || buildShelfStateRevisions(shared);
    const kind = String(scope || 'all');
    if (kind === 'tree' || kind === 'facets') return built.tree;
    if (kind === 'favorites') return built.favorites;
    if (kind === 'recents') return built.recents;
    return built.all;
  }

  function shelfPresentationRevisionBundle(ctx, res, shared, stateRevisions = null) {
    const revisions = stateRevisions || buildShelfStateRevisions(shared);
    const librarySignature = String(res.getHeader('X-Library-Signature') || '');
    const authScope = buildAuthCacheScope(ctx.auth, accountService);
    const metadataRevision = getMetadataRevision();
    const fingerprintRevision = libraryContentFingerprintService && typeof libraryContentFingerprintService.getRevision === 'function'
      ? Math.max(0, Number(libraryContentFingerprintService.getRevision()) || 0)
      : 0;
    const preferenceRevision = libraryVariantPreferenceService && typeof libraryVariantPreferenceService.getRevision === 'function'
      ? Math.max(0, Number(libraryVariantPreferenceService.getRevision()) || 0)
      : 0;
    const snapshotRevision = stableHash({
      pass:LIBRARY_SHELF_SNAPSHOT_REVISION_PASS,
      librarySignature,
      authScope,
      metadataRevision,
      fingerprintRevision,
      preferenceRevision,
      stateRevision:revisions.all
    });
    const selectionScope = stableHash({ pass:'v1222-selection-scope',
      librarySignature:ctx.selectionLibrarySignature || librarySignature, authScope,
      fingerprintRevision, preferenceRevision, stateRevision:revisions.all });
    return { revisions, librarySignature, authScope, metadataRevision, fingerprintRevision, preferenceRevision, snapshotRevision, selectionScope };
  }

  function shelfSnapshotChangedError(expectedSnapshotRevision, snapshotRevision) {
    return Object.assign(new Error('서재 데이터 세대가 presentation 생성 전에 변경되었습니다. 현재 화면 기준으로 다시 동기화합니다.'), {
      code:'LIBRARY_SHELF_SNAPSHOT_CHANGED',
      statusCode:409,
      expectedSnapshotRevision:String(expectedSnapshotRevision || '').slice(0,160),
      snapshotRevision:String(snapshotRevision || '').slice(0,160),
      pass:LIBRARY_SHELF_SNAPSHOT_REVISION_PASS
    });
  }

  function summarizeTagDistribution(entries = []) {
    const histogram = new Map();
    let totalUsage = 0;
    for (const entry of Array.isArray(entries) ? entries : []) {
      const count = Math.max(0, Math.floor(Number(entry && entry.count) || 0));
      if (count < 1) continue;
      totalUsage += count;
      histogram.set(count, (histogram.get(count) || 0) + 1);
    }
    return {
      distinct:Array.isArray(entries) ? entries.length : 0,
      totalUsage,
      histogram:Array.from(histogram, ([count, tags]) => ({ count, tags })).sort((a, b) => b.count - a.count)
    };
  }

  function sortedFacetEntries(map) {
    return Array.from(map, ([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'ko', { numeric:true, sensitivity:'base' }));
  }

  function getShelfStaticFacetIndex(items) {
    if (!Array.isArray(items)) return null;
    const metadataRevision = getMetadataRevision();
    const cached = shelfStaticFacetCache.get(items);
    if (cached && cached.metadataRevision === metadataRevision) return cached;
    // Keep compact previous contributions for a bounded number of applied
    // metadata records. Non-grouping tag/genre/status edits can then subtract
    // the old contribution and add the new one without recounting every work.
    const contribution = (values, maxLength = 160) => {
      const seen = new Set();
      const result = [];
      for (const raw of Array.isArray(values) ? values : [values]) {
        const value = normalizeFacetText(raw, maxLength);
        if (!value) continue;
        const key = value.toLocaleLowerCase('ko-KR');
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(value);
      }
      return result;
    };
    const isFacetDeltaField = field => field === 'tags' || field === 'genres' || field === 'publicationStatus' || field === '$metadata';
    const safeFacetFields = field => isFacetDeltaField(field) || field === 'publicationYear' || field === 'sourceLanguage';
    const journalValid = delta => delta?.complete === true
      && Number(delta.fromRevision) === cached?.metadataRevision
      && Number(delta.toRevision) === metadataRevision && Array.isArray(delta.changes)
      && delta.changes.every(change => change && change.groupingSensitive === false && change.groupLocal === false
        && change.presenceChanged === false && Array.isArray(change.changedFields));
    const deltaForCache = () => {
      if (!cached || metadataRevision <= cached.metadataRevision
        || typeof metadataService?.getPresentationChangesSince !== 'function') return null;
      try { return metadataService.getPresentationChangesSince(cached.metadataRevision); } catch { return null; }
    };
    const delta = deltaForCache();
    if (journalValid(delta) && delta.changes.every(change => change.changedFields.every(field => field === 'publicationYear' || field === 'sourceLanguage'))) {
      cached.metadataRevision = metadataRevision;
      return cached;
    }
    if (journalValid(delta) && delta.changes.length > 0 && delta.changes.length <= 64
      && delta.changes.every(change => change.changedFields.every(safeFacetFields))
      && cached.contributions instanceof Map && cached.publicationStatusCounts instanceof Map && cached.providerCounts instanceof Map) {
      const affected = new Set();
      let eligible = true;
      for (const change of delta.changes) {
        if (!change.changedFields.some(isFacetDeltaField)) continue;
        // A multi-alias or grouped record can represent multiple presentation
        // items. Never assume its changed contribution maps to only one work.
        const ids = Array.isArray(change.novelIds) ? change.novelIds : [];
        const id = ids.length === 1 ? String(ids[0] || '') : '';
        if (!id || !cached.contributions.get(id)?.item?.metadata) { eligible = false; break; }
        affected.add(id);
      }
      if (eligible && affected.size) {
        const nextTags = new Map(cached.tagCounts);
        const nextStatuses = new Map(cached.publicationStatusCounts);
        const nextProviders = new Map(cached.providerCounts);
        const updates = [];
        const adjust = (map, values, step) => {
          for (const value of values) {
            const count = (map.get(value) || 0) + step;
            if (count <= 0) map.delete(value);
            else map.set(value, count);
          }
        };
        for (const id of affected) {
          const old = cached.contributions.get(id);
          const derived = deriveShelfFacets(old.item, { userTags:null });
          const tags = contribution(derived.filterTags);
          const statuses = contribution(derived.publicationStatus);
          const providers = contribution(metadataProviderIdFromApplied(old.item.metadata));
          adjust(nextTags, old.tags, -1);
          adjust(nextTags, tags, 1);
          adjust(nextStatuses, old.statuses, -1);
          adjust(nextStatuses, statuses, 1);
          adjust(nextProviders, old.providers, -1);
          adjust(nextProviders, providers, 1);
          updates.push({id, item:old.item, tags, statuses, providers});
        }
        const tagEntries = sortedFacetEntries(nextTags);
        cached.tagCounts = nextTags;
        cached.publicationStatusCounts = nextStatuses;
        cached.providerCounts = nextProviders;
        const providerEntries = sortedFacetEntries(nextProviders);
        cached.baseBundle = {
          ...cached.baseBundle,
          facets:{...cached.baseBundle.facets,
            tags:tagEntries.slice(0, 500),
            publicationStatuses:sortedFacetEntries(nextStatuses).slice(0, 8),
            metadataProviderIds:providerEntries.slice(0, 64)},
          facetEntries:{...cached.baseBundle.facetEntries, metadataProviderIds:providerEntries},
          tagEntries,
          tagDistribution:summarizeTagDistribution(tagEntries)
        };
        for (const row of updates) cached.contributions.set(row.id, row);
        cached.metadataRevision = metadataRevision;
        return cached;
      }
    }
    const maps = {
      authors:new Map(),
      categories:new Map(),
      folders:new Map(),
      tags:new Map(),
      publicationStatuses:new Map(),
      groupKinds:new Map(),
      metadataStatuses:new Map(),
      metadataProviderIds:new Map()
    };
    // Avoid building and then discarding 16,384 contribution snapshots when
    // metadata coverage is above the cap. For smaller catalogs, the item count
    // itself proves that the cap cannot be exceeded, so skip this preflight.
    // A full recount remains the safe fallback for over-budget catalogs.
    const MAX_TRACKED_FACET_ITEMS = 16384;
    let trackContributions = true;
    if (items.length > MAX_TRACKED_FACET_ITEMS) {
      let applied = 0;
      for (const item of items) {
        if (item?.metadata && typeof item.metadata === 'object'
          && ++applied > MAX_TRACKED_FACET_ITEMS) {
          trackContributions = false;
          break;
        }
      }
    }
    let contributions = trackContributions ? new Map() : null;
    const addValues = (target, values, maxLength = 160) => {
      const count = raw => {
        const value = normalizeFacetText(raw, maxLength);
        if (value) target.set(value, (target.get(value) || 0) + 1);
      };
      if (!Array.isArray(values)) { count(values); return; }
      if (values.length === 1) { count(values[0]); return; }
      if (values.length < 2) return;
      const countedForItem = new Set();
      for (const raw of values) {
        const value = normalizeFacetText(raw, maxLength);
        const key = value.toLocaleLowerCase('ko-KR');
        if (!value || countedForItem.has(key)) continue;
        countedForItem.add(key);
        target.set(value, (target.get(value) || 0) + 1);
      }
    };
    for (const item of items) {
      const derived = deriveShelfFacets(item, { userTags:null });
      if (contributions && item?.metadata && typeof item.metadata === 'object') {
        const id = String(item.id || '');
        if (!id || contributions.has(id) || contributions.size >= MAX_TRACKED_FACET_ITEMS) contributions = null;
        else contributions.set(id, {
          item,
          tags:contribution(derived.filterTags),
          statuses:contribution(derived.publicationStatus),
          providers:contribution(metadataProviderIdFromApplied(item.metadata))
        });
      }
      addValues(maps.authors, derived.author);
      addValues(maps.categories, derived.categories);
      addValues(maps.folders, folderFacetPrefixes(item), 480);
      addValues(maps.tags, derived.filterTags);
      addValues(maps.publicationStatuses, derived.publicationStatus);
      if (item?.hasIllustrations === true || (!item?.isMultiFile && isIllustratedBundle(item?.singlePath))
        || item?.variants?.some(variant => !variant?.isMultiFile && isIllustratedBundle(variant?.relativePath))) addValues(maps.publicationStatuses, 'illustrated');
      addValues(maps.groupKinds, derived.groupKind);
      const metadata = item && item.metadata && typeof item.metadata === 'object' ? item.metadata : null;
      addValues(maps.metadataStatuses, metadata ? 'applied' : 'missing');
      if (metadata) addValues(maps.metadataProviderIds, metadataProviderIdFromApplied(metadata));
    }
    const authorEntries = sortedFacetEntries(maps.authors);
    const categoryEntries = sortedFacetEntries(maps.categories);
    const metadataProviderEntries = sortedFacetEntries(maps.metadataProviderIds);
    const tagEntries = sortedFacetEntries(maps.tags);
    const folderEntries = sortedFacetEntries(maps.folders);
    const value = {
      metadataRevision,
      tagCounts:maps.tags,
      publicationStatusCounts:maps.publicationStatuses,
      providerCounts:maps.metadataProviderIds,
      contributions,
      baseBundle:{
        facets:{
          authors:authorEntries.slice(0, 120),
          categories:categoryEntries.slice(0, 160),
          folders:folderEntries.slice(0, 500),
          tags:tagEntries.slice(0, 500),
          publicationStatuses:sortedFacetEntries(maps.publicationStatuses).slice(0, 8),
          groupKinds:sortedFacetEntries(maps.groupKinds).slice(0, 8),
          metadataStatuses:sortedFacetEntries(maps.metadataStatuses).slice(0, 4),
          metadataProviderIds:metadataProviderEntries.slice(0, 64)
        },
        facetEntries:{
          authors:authorEntries,
          categories:categoryEntries,
          metadataProviderIds:metadataProviderEntries,
          folderPaths:folderEntries
        },
        tagEntries,
        folderEntries,
        tagDistribution:summarizeTagDistribution(tagEntries)
      }
    };
    shelfStaticFacetCache.set(items, value);
    return value;
  }

  function getShelfFacets(items, options = {}) {
    if (!Array.isArray(items)) return { facets:{ authors:[], categories:[], folders:[], tags:[], publicationStatuses:[], groupKinds:[], metadataStatuses:[], metadataProviderIds:[] }, tagDistribution:{ distinct:0, totalUsage:0, histogram:[] } };
    const metadataRevision = getMetadataRevision();
    const userTagContext = options.userTagContext || null;
    const cached = userTagContext ? null : shelfFacetCache.get(items);
    if (cached && cached.metadataRevision === metadataRevision) return cached.bundle;
    const staticIndex = getShelfStaticFacetIndex(items);
    if (!staticIndex) return { facets:{ authors:[], categories:[], folders:[], tags:[], publicationStatuses:[], groupKinds:[], metadataStatuses:[], metadataProviderIds:[] }, tagDistribution:{ distinct:0, totalUsage:0, histogram:[] } };
    if (!userTagContext) {
      shelfFacetCache.set(items, { metadataRevision, bundle:staticIndex.baseBundle });
      return staticIndex.baseBundle;
    }

    // A user with no tag definitions or assignments has no per-work delta.
    // Reuse the static facet bundle rather than visiting every work again.
    if (!userTagContext.definitions?.size || !Object.keys(userTagContext.assignments || {}).length) return staticIndex.baseBundle;

    // Most works have no user tags. Only allocate per-item de-duplication
    // sets when there is a real user-tag delta to merge.
    const tagCounts = new Map(staticIndex.tagCounts);
    const assignedIds = new Set(Object.keys(userTagContext.assignments || {}));
    for (const item of items) {
      if (!variantIdsForNovel(item).some(id => assignedIds.has(id))) continue;
      let staticKeys;
      let countedUserKeys;
      for (const raw of userTagsForNovel(userTagContext, item)) {
        const value = normalizeFacetText(raw, 100);
        if (!value) continue;
        const key = value.toLocaleLowerCase('ko-KR');
        if (!staticKeys) {
          staticKeys = new Set(shelfFilterTags(item, null)
            .map(tag => normalizeFacetText(tag, 100).toLocaleLowerCase('ko-KR'))
            .filter(Boolean));
          countedUserKeys = new Set();
        }
        if (staticKeys.has(key) || countedUserKeys.has(key)) continue;
        countedUserKeys.add(key);
        tagCounts.set(value, (tagCounts.get(value) || 0) + 1);
      }
    }
    const tagEntries = sortedFacetEntries(tagCounts);
    return {
      facets:{ ...staticIndex.baseBundle.facets, tags:tagEntries.slice(0, 500) },
      facetEntries:staticIndex.baseBundle.facetEntries,
      tagEntries,
      folderEntries:staticIndex.baseBundle.folderEntries,
      tagDistribution:summarizeTagDistribution(tagEntries)
    };
  }


  function getShelfSelectionMembership(filtered, shared, stateRevisions = buildShelfStateRevisions(shared)) {
    if (!Array.isArray(filtered)) return { favoriteIds:new Set(), recentOrder:new Map(), favoriteCount:0, recentCount:0, pass:LIBRARY_SHELF_MEMBERSHIP_CACHE_PASS };
    let byState = shelfSelectionMembershipCache.get(filtered);
    if (!byState) {
      byState = new Map();
      shelfSelectionMembershipCache.set(filtered, byState);
    }
    const cacheKey = `${stateRevisions.favorites}:${stateRevisions.recents}`;
    const cached = byState.get(cacheKey);
    if (cached) {
      byState.delete(cacheKey);
      byState.set(cacheKey, cached);
      return cached;
    }
    const favoriteIds = new Set((Array.isArray(shared.favorites) ? shared.favorites : []).map(String));
    const recentOrder = new Map();
    (Array.isArray(shared.recents) ? shared.recents : [])
      .slice()
      .sort((a, b) => (Number(b && b.ts) || 0) - (Number(a && a.ts) || 0))
      .forEach((item, index) => {
        const id = String(item && item.novelId || '');
        if (id && !recentOrder.has(id)) recentOrder.set(id, index);
      });
    let favoriteCount = 0;
    let recentCount = 0;
    if(favoriteIds.size || recentOrder.size) for (const novel of filtered) {
      const ids = variantIdsForNovel(novel);
      if (favoriteIds.size && ids.some(id => favoriteIds.has(id))) favoriteCount += 1;
      if (recentOrder.size && ids.some(id => recentOrder.has(id))) recentCount += 1;
    }
    const value = { favoriteIds, recentOrder, favoriteCount, recentCount, pass:LIBRARY_SHELF_MEMBERSHIP_CACHE_PASS };
    byState.set(cacheKey, value);
    while (byState.size > 8) byState.delete(byState.keys().next().value);
    return value;
  }

  const { normalizeShelfQuery, prepareShelfFacetQuery, matchesShelfFacets, selectShelfNovels, getOrBuildShelfSelectionSnapshot, getIndexedFacetMembership, getShelfFacetIndexStatus, getShelfSelectionReuseStatus } = createNovelsShelfQueryHelpers({ indexedFacets:true, getMetadataChanges:revision=>metadataService?.getPresentationChangesSince?.(revision), getMetadataCollectionState:novel => metadataService?.getCollectionState?.(novel) || {}, getMetadataCollectionRevision:() => metadataService?.getCollectionRevision?.() || "", normalizeFacetText, shelfText, shelfPublicationStatus, shelfCategories, shelfFilterTags, shelfGroupKind, metadataProviderMatchesFilter, variantIdsForNovel, userTagsForNovel, createUserTagContext, getSharedStateForAuth, buildShelfStateRevisions, shelfSearchIndex, getShelfSelectionMembership, stableHash, selectionSnapshotPass:LIBRARY_SHELF_SELECTION_SNAPSHOT_CACHE_PASS, getShelfSelectionSnapshotCache, setShelfSelectionSnapshotCache });

  router.post('/novels/shelf/shuffle', requireSameOrigin, requireCsrf, async (req,res) => {
    setNoStore(res);
    const ctx = await getAuthorizedLibrary(req,res);
    if (!ctx) return;
    if (!checkApiWriteLimit(req,'library-shuffle',60,60*1000)) return res.status(429).json({ok:false,error:'too_many_shuffle_requests'});
    const {actor,exempt} = shuffleIdentity(ctx.auth);
    const result = libraryShuffle.shuffle(actor,exempt);
    if (!result.ok) {
      const retryAfter = result.busy ? 5 : Math.max(1,Math.ceil(result.shuffle.remainingMs/1000));
      res.setHeader('Retry-After',String(retryAfter));
      return res.status(result.busy ? 503 : 429).json({...result,error:result.busy ? 'library_shuffle_busy' : 'library_shuffle_cooldown',retryAfterSeconds:retryAfter});
    }
    return res.json(result);
  });

  router.get('/novels/shelf', async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const limit = Math.max(12, Math.min(100, Number(req.query && req.query.limit) || 48));
      const rawRequestedOffset = req.query && req.query.offset;
      const requestedOffset = rawRequestedOffset != null && rawRequestedOffset !== '' && Number.isFinite(Number(rawRequestedOffset))
        ? Math.max(0, Math.floor(Number(rawRequestedOffset)))
        : decodeShelfCursor(req.query && req.query.cursor || '');
      const normalizedQuery = normalizeShelfQuery(req.query || {});
      const cardWire = req.query?.cardWire === SHELF_CARD_WIRE ? SHELF_CARD_WIRE : '';
      const variantDetails = cardWire && [SHELF_VARIANT_DETAILS,SHELF_VARIANT_MEMBERS].includes(req.query?.variantDetails) ? req.query.variantDetails : '';
      if (normalizedQuery.sort === 'random') {
        const {actor,exempt} = shuffleIdentity(ctx.auth);
        res.setHeader('X-Library-Shuffle-State',JSON.stringify(libraryShuffle.status(actor,exempt)));
      }
      const titleInitial = normalizedQuery.sort === 'title' ? normalizeTitleInitial(req.query?.titleInitial) : '';
      const shared = getSharedStateForAuth(ctx.auth);
      const stateRevisions = buildShelfStateRevisions(shared);
      const collectionSnapshot = bundle => normalizedQuery.metadataCollectionRevision == null ? bundle : { ...bundle, snapshotRevision:stableHash([bundle.snapshotRevision, String(metadataService?.getCollectionRevision?.() || '')]) };
      const revisionBundle = collectionSnapshot(shelfPresentationRevisionBundle(ctx, res, shared, stateRevisions));
      const { librarySignature, authScope, metadataRevision, fingerprintRevision, preferenceRevision, snapshotRevision } = revisionBundle;
      const expectedSnapshotRevision = String(req.query && req.query.snapshotRevision || '').trim().slice(0,160);
      const livePaging = normalizeLivePaging(req.query || {});
      const pagingScope = livePagingScope(stableHash, authScope, normalizedQuery, ctx.adultDisplay);
      const boundaryPaging = !!(livePaging?.direction && livePaging.ids.length && livePaging.scope === pagingScope);
      // Live continuation is authorized against the current account/query, not
      // against the revision of every unrelated file in the catalog.
      if (livePaging?.direction && !boundaryPaging) throw shelfSnapshotChangedError(livePaging.scope, pagingScope);
      const validatePageRevision=body=>{if(!boundaryPaging&&expectedSnapshotRevision&&expectedSnapshotRevision!==body.snapshotRevision)throw shelfSnapshotChangedError(expectedSnapshotRevision,body.snapshotRevision);};
      const responseKey = (revisions, shared, stateRevisions) => buildShelfResponseCacheKey({
        stableHash,
        queryCachePass:LIBRARY_SHELF_QUERY_CACHE_PASS,
        librarySignature:revisions.librarySignature,
        authScope:revisions.authScope,
        metadataRevision:revisions.metadataRevision,
        fingerprintRevision:revisions.fingerprintRevision,
        preferenceRevision:revisions.preferenceRevision,
        collectionSnapshot:normalizedQuery.metadataCollectionRevision == null ? undefined : revisions.snapshotRevision,
        sharedRevision:shelfStateCacheRevision(shared, normalizedQuery.scope === 'favorites' ? 'favorites' : normalizedQuery.scope === 'recent' ? 'recents' : 'all', stateRevisions),
        favoriteRevision:shelfStateCacheRevision(shared, 'favorites', stateRevisions),
        recentRevision:shelfStateCacheRevision(shared, 'recents', stateRevisions),
        tagRevision:shelfStateCacheRevision(shared, 'tree', stateRevisions),
        normalizedQuery,
        cardWire,
        variantDetails,
        titleInitial,
        livePaging,
        requestedOffset,
        limit
      });
      const cacheKey = responseKey(revisionBundle, shared, stateRevisions);
      const cached = getShelfResponseCache(cacheKey);
      if (cached) {
        validatePageRevision(cached);
        res.setHeader('X-Library-Shelf-Cache', 'hit');
        res.setHeader('X-Library-Shelf-Query-Cache', LIBRARY_SHELF_QUERY_CACHE_PASS);
        return sendConditionalPreparedJson(req, res, cached, 'X-Library-Shelf-Api', LIBRARY_SHELF_API_PASS);
      }

      const built = await runRequestPresentationTask(res,`shelf:${cacheKey}`, async () => {
        const revalidated = getShelfResponseCache(cacheKey);
        if (revalidated) return { ...revalidated, source:'joined-cache' };
        const taskShared = getSharedStateForAuth(ctx.auth);
        const taskStateRevisions=buildShelfStateRevisions(taskShared);
        const taskRevisionBundle = collectionSnapshot(shelfPresentationRevisionBundle(ctx, res, taskShared,taskStateRevisions));
        const presentation = await getDisplayVariantPresentation(ctx, { allowStale:true });
        const presentationRevisions = Object.fromEntries(['metadataRevision','fingerprintRevision','preferenceRevision']
          .map(key => [key, presentation[key] ?? taskRevisionBundle[key]]));
        const currentPresentation = Object.keys(presentationRevisions)
          .every(key => String(presentationRevisions[key]) === String(taskRevisionBundle[key]));
        // A newer request can join an older in-flight worker. Its finished view
        // is usable, but must not poison the newer request's response/selection
        // cache or make stale search data appear to have the newest revision.
        const selectionRevisionBundle = currentPresentation ? taskRevisionBundle : {
          ...taskRevisionBundle, ...presentationRevisions, selectionScope:null,
          snapshotRevision:stableHash([taskRevisionBundle.snapshotRevision, presentationRevisions])
        };
        const selectionSnapshot = getOrBuildShelfSelectionSnapshot(presentation, ctx.auth, normalizedQuery, {
          shared:taskShared,
          stateRevisions:taskStateRevisions,
          revisionBundle:selectionRevisionBundle
        });
        const selected = selectionSnapshot.selected;
        const livePage = !titleInitial && boundaryPaging ? resolveLiveShelfPage(selected.items, livePaging, requestedOffset, limit, variantIdsForNovel) : null;
        const titleGroup = titleInitial ? selected.titleIndex.find(group => group.key === titleInitial) : null;
        const offset = titleGroup ? titleGroup.index : livePage ? livePage.offset : requestedOffset > 0 || !selected.focusNovelId || selected.focusIndex < 0
          ? requestedOffset
          : Math.floor(selected.focusIndex / limit) * limit;
        const page = selected.items.slice(offset, livePage ? livePage.end : offset + limit)
          .map(novel => withUserTags(novel, {}, { userTagContext:selected.userTagContext, includeSearchKey:false }))
          .map(novel => serializeShelfNovel(novel,{deferVariantDetails:!!variantDetails,deferVariantMembers:variantDetails===SHELF_VARIANT_MEMBERS}));
        const body = buildShelfResponseBody({
          titleInitial,
          titleGroup,
          apiPass:LIBRARY_SHELF_API_PASS,
          stabilityPass:LIBRARY_SHELF_STABILITY_PASS,
          hotPathPass:LIBRARY_SHELF_HOT_PATH_PASS,
          lazyUserTagsPass:LIBRARY_SHELF_LAZY_USER_TAGS_PASS,
          membershipCachePass:LIBRARY_SHELF_MEMBERSHIP_CACHE_PASS,
          queryCachePass:LIBRARY_SHELF_QUERY_CACHE_PASS,
          selectionSnapshotCachePass:LIBRARY_SHELF_SELECTION_SNAPSHOT_CACHE_PASS,
          searchIndexPass:LIBRARY_SHELF_SEARCH_INDEX_PASS,
          variantPresentationPass:LIBRARY_VARIANT_PRESENTATION_PASS,
          focusPass:LIBRARY_SHELF_FOCUS_PASS,
          snapshotPass:LIBRARY_SHELF_SNAPSHOT_REVISION_PASS,
          presentation,
          selected,
          page,
          offset,
          limit,
          encodeShelfCursor,
          metadataRevision:selectionRevisionBundle.metadataRevision,
          snapshotRevision:stableHash({pass:'v990-shelf-page-membership-pass',authScope,orderRevision:selectionSnapshot.orderRevision})
        });
        if (livePaging) body.livePaging = { pass:SHELF_LIVE_PAGING_PASS, scope:pagingScope,
          direction:livePaging.direction, boundaryIds:livePaging.ids, requestedOffset,
          boundaryFound:livePage?.boundaryFound ?? null };
        if (cardWire) body.cardRevisionEpoch = shelfDisplayEpoch;
        const wireBody = cardWire ? packShelfCardBody(body) : body;
        const etag = buildWeakEtag({
          pass: LIBRARY_SHELF_API_PASS,
          scope: authScope,
          librarySignature,
          query: { ...selected.filters, offset, limit },
          body:wireBody
        });
        const prepared = prepareShelfJsonResponse(wireBody, etag);
        // Compact pages can cross below the legacy 32KiB compression threshold.
        // Keep compression available for these negotiated pages.
        preserveShelfCompressionThreshold(prepared, body, wireBody);
        // A queued task can start with newer user/metadata revisions than its
        // original request; never store that response under an older cache key.
        if (currentPresentation && responseKey(taskRevisionBundle, taskShared, taskStateRevisions) === cacheKey) setShelfResponseCache(cacheKey, prepared);
        return { ...prepared, source:'built' };
      });
      validatePageRevision(built);
      res.setHeader('X-Library-Shelf-Cache', built.source === 'built' ? 'miss' : 'joined');
      res.setHeader('X-Library-Shelf-Stability', LIBRARY_SHELF_STABILITY_PASS);
      res.setHeader('X-Library-Shelf-Query-Cache', LIBRARY_SHELF_QUERY_CACHE_PASS);
      return sendConditionalPreparedJson(req, res, built, 'X-Library-Shelf-Api', LIBRARY_SHELF_API_PASS);
    } catch (err) {
      sendRouteError(res, err);
    }
  });


  router.get('/novels/shelf/selection', async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const limit = Math.max(12, Math.min(2000, Number(req.query && req.query.limit) || 2000));
      const requestedOffset = decodeShelfCursor(req.query && req.query.cursor || '');
      const normalizedQuery = normalizeShelfQuery(req.query || {});
      const shared = getSharedStateForAuth(ctx.auth);
      const stateRevisions = buildShelfStateRevisions(shared);
      const revisionBundle = shelfPresentationRevisionBundle(ctx, res, shared, stateRevisions);
      const presentation = await getDisplayVariantPresentation(ctx);
      const selected = getOrBuildShelfSelectionSnapshot(presentation, ctx.auth, normalizedQuery, {
        shared,
        stateRevisions,
        revisionBundle
      }).selected;
      const page = selected.items.slice(requestedOffset, requestedOffset + limit).map(novel => ({
        id:String(novel && novel.id || ''),
        title:shelfText(novel && (novel.title || novel.fileName), 240),
        fileName:shelfText(novel && novel.fileName, 240),
        categoryPath:shelfText(novel && novel.categoryPath, 480),
        mutationPermissionPath:shelfText(novelMutationPermissionPath(novel), 720),
        isMultiFile:!!(novel && novel.isMultiFile),
        progressAliases:variantIdsForNovel(novel)
      }));
      const nextOffset = requestedOffset + page.length;
      return res.status(200).json({
        ok:true,
        pass:LIBRARY_SHELF_SELECTION_API_PASS,
        items:page,
        total:selected.items.length,
        nextCursor:nextOffset < selected.items.length ? encodeShelfCursor(nextOffset) : '',
        scope:selected.scope,
        sort:selected.sort,
        filters:selected.filters
      });
    } catch (err) {
      sendRouteError(res, err);
    }
  });

  router.post('/novels/shelf/selection-token', requireSameOrigin, requireCsrf, async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const normalizedQuery = normalizeShelfQuery(req.body || {});
      const shared = getSharedStateForAuth(ctx.auth);
      const stateRevisions = buildShelfStateRevisions(shared);
      const revisionBundle = shelfPresentationRevisionBundle(ctx, res, shared, stateRevisions);
      const presentation = await getDisplayVariantPresentation(ctx);
      const selected = getOrBuildShelfSelectionSnapshot(presentation, ctx.auth, normalizedQuery, {
        shared,
        stateRevisions,
        revisionBundle
      }).selected;
      const authKey = bulkSelectionAuthKey(ctx.auth && ctx.auth.session);
      const selection = createBulkSelectionToken({
        authKey,
        ids:selected.items.map(novel => String(novel && novel.id || '')).filter(Boolean),
        metadata:{ scope:selected.scope, sort:selected.sort, filters:selected.filters, createdFrom:'shelf-filter' }
      });
      const durability = await waitForBulkSelectionDurability(selection);
      if (!durability?.ok) {
        const error = durability?.error || new Error('selection journal unavailable');
        error.code ||= 'LIBRARY_BULK_SELECTION_JOURNAL_UNAVAILABLE';
        error.statusCode ||= 503;
        throw error;
      }
      const preview = selected.items.slice(0, 12).map(novel => ({
        id:String(novel && novel.id || ''),
        title:shelfText(novel && (novel.title || novel.fileName), 240),
        fileName:shelfText(novel && novel.fileName, 240),
        categoryPath:shelfText(novel && novel.categoryPath, 480),
        mutationPermissionPath:shelfText(novelMutationPermissionPath(novel), 720),
        isMultiFile:!!(novel && novel.isMultiFile),
        progressAliases:variantIdsForNovel(novel)
      }));
      return res.status(201).json({
        ok:true,
        pass:LIBRARY_SHELF_SELECTION_TOKEN_API_PASS,
        tokenPass:LIBRARY_BULK_SELECTION_TOKEN_PASS,
        selectionToken:selection.token,
        total:selection.total,
        expiresAt:new Date(selection.expiresAt).toISOString(),
        preview,
        scope:selected.scope,
        sort:selected.sort,
        filters:selected.filters
      });
    } catch (err) { sendRouteError(res, err); }
  });

  router.get('/novels/shelf/selection-token/:selectionToken/items', async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const authKey = bulkSelectionAuthKey(ctx.auth && ctx.auth.session);
      const offset = Math.max(0, Math.floor(Number(req.query && req.query.offset) || 0));
      const limit = Math.max(1, Math.min(2000, Math.floor(Number(req.query && req.query.limit) || 500)));
      const rawExcluded = req.query && req.query.exclude;
      const excluded = [...new Set((Array.isArray(rawExcluded) ? rawExcluded : [rawExcluded]).map(value => String(value || '').trim()).filter(Boolean))].slice(0, 5000);
      const page = pageBulkSelectionToken(req.params.selectionToken, authKey, { offset, limit, excludeIds:excluded });
      if (!page) return res.status(404).json({ ok:false, error:'library_selection_token_not_found' });
      const presentation = await getDisplayVariantPresentation(ctx);
      const byId = presentation.byId instanceof Map ? presentation.byId : new Map(presentation.items.map(novel => [String(novel && novel.id || ''), novel]));
      const items = page.ids.map(id => byId.get(id)).filter(Boolean).map(novel => ({
        id:String(novel && novel.id || ''),
        title:shelfText(novel && (novel.title || novel.fileName), 240),
        fileName:shelfText(novel && novel.fileName, 240),
        categoryPath:shelfText(novel && novel.categoryPath, 480),
        mutationPermissionPath:shelfText(novelMutationPermissionPath(novel), 720),
        isMultiFile:!!(novel && novel.isMultiFile),
        progressAliases:variantIdsForNovel(novel)
      }));
      return res.status(200).json({
        ok:true,
        pass:LIBRARY_SHELF_SELECTION_TOKEN_API_PASS,
        items,
        total:page.total,
        nextOffset:page.nextOffset
      });
    } catch (err) { sendRouteError(res, err); }
  });

  router.post('/novels/shelf/selection-token/:selectionToken/refresh', requireSameOrigin, requireCsrf, async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const authKey = bulkSelectionAuthKey(ctx.auth && ctx.auth.session);
      const selection = refreshBulkSelectionToken(req.params.selectionToken, authKey);
      if (!selection) return res.status(404).json({ ok:false, error:'library_selection_token_not_found' });
      const durability = await waitForBulkSelectionDurability(selection);
      if (!durability?.ok) {
        const error = durability?.error || new Error('selection journal unavailable');
        error.code ||= 'LIBRARY_BULK_SELECTION_JOURNAL_UNAVAILABLE';
        error.statusCode ||= 503;
        throw error;
      }
      return res.status(200).json({ ok:true, selectionToken:selection.token, total:selection.total, expiresAt:new Date(selection.expiresAt).toISOString(), pass:LIBRARY_SHELF_SELECTION_TOKEN_API_PASS });
    } catch (err) { sendRouteError(res, err); }
  });

  router.post('/novels/shelf/selection-token/:selectionToken/release', requireSameOrigin, requireCsrf, async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const authKey = bulkSelectionAuthKey(ctx.auth && ctx.auth.session);
      return res.status(200).json({ ok:true, released:await releaseBulkSelectionToken(req.params.selectionToken, authKey), pass:LIBRARY_SHELF_SELECTION_TOKEN_API_PASS });
    } catch (err) { sendRouteError(res, err); }
  });

  router.get('/novels/tree', async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const librarySignature = String(res.getHeader('X-Library-Signature') || '');
      const treeRevision = stableHash({ signature:librarySignature, metadataRevision:getMetadataRevision(), fingerprintRevision:libraryContentFingerprintService && typeof libraryContentFingerprintService.getRevision === 'function' ? libraryContentFingerprintService.getRevision() : 0, preferenceRevision:libraryVariantPreferenceService && typeof libraryVariantPreferenceService.getRevision === 'function' ? libraryVariantPreferenceService.getRevision() : 0 });
      const decoded = decodeTreeCursor(req.query && req.query.cursor || '');
      const limit = Math.max(100, Math.min(2000, Number(req.query && req.query.limit) || 1000));
      const requestedFocus = String(req.query && (req.query.focusNovelId || req.query.focus) || '').trim();
      const focusedScope = String(req.query && req.query.scope || '') === 'focus';
      const focusFolder = focusedScope ? normalizeFolderFacetPath(req.query && (req.query.folderPath || req.query.folder) || '') : '';
      if (focusedScope && focusFolder && typeof libraryService.touchLibrarySignaturePriority === 'function') libraryService.touchLibrarySignaturePriority(focusFolder);
      const cursorScopeMatches = !focusedScope || (decoded.scope === 'focus' && decoded.focusFolder === focusFolder);
      let offset = decoded.valid && cursorScopeMatches && (!decoded.revision || decoded.revision === treeRevision) ? decoded.offset : 0;
      const rawTreeSource = getTreeCatalogSource(ctx);
      const treeSource = focusedScope ? getFocusedTreeCatalogSource(rawTreeSource, focusFolder) : rawTreeSource;
      if (!focusedScope && !decoded.valid && requestedFocus) {
        const focusIndex = treeSource.findIndex(novel => variantIdsForNovel(novel).includes(requestedFocus));
        if (focusIndex >= 0) offset = Math.floor(focusIndex / limit) * limit;
      }
      const treeTaskKey = stableHash({ pass:LIBRARY_SHELF_STABILITY_PASS, kind:focusedScope ? 'tree-focused-page' : 'tree-page', scope:buildAuthCacheScope(ctx.auth, accountService), signature:librarySignature, treeRevision, focusFolder, focusedScope, offset, limit });
      const catalog = await runRequestPresentationTask(res,`tree:${treeTaskKey}`, () => {
        // Tree/explorer keeps every raw catalog entry visible. Variant analysis is
        // consulted only to attach a compact duplicate hint; it never replaces
        // the raw item list with grouped representatives. Focused-folder mode
        // returns only direct entries of the selected folder and never serializes
        // the TXT children of a multi-episode directory.
        // Tree/Explorer must not trigger the expensive whole-library variant build.
        // Reuse duplicate hints only when the shelf presentation is already warm;
        // otherwise return the raw requested page immediately.
        const presentation = typeof getCachedVariantPresentation === 'function'
          ? getCachedVariantPresentation(ctx.filtered)
          : null;
        return getTreeCatalogPage(treeSource, offset, limit, presentation, { includeEpisodeSearchText:!focusedScope, focusedCompact:focusedScope });
      });
      const shared = getSharedStateForAuth(ctx.auth);
      const sharedRevision = shelfStateCacheRevision(shared, 'tree');
      const etag = buildWeakEtag({ pass:LIBRARY_TREE_API_PASS, cursorPass:LIBRARY_TREE_CURSOR_PASS, scope:buildAuthCacheScope(ctx.auth, accountService), signature:librarySignature, treeRevision, catalogBodyHash:catalog.bodyHash, sharedRevision, focusFolder, focusedScope, offset:catalog.offset, limit });
      if (clientHasMatchingEtag(req, etag)) return sendConditionalJson(req, res, null, etag, 'X-Library-Tree-Api', LIBRARY_TREE_API_PASS);
      const userTagContext = createUserTagContext(shared);
      // Focused Tree/Explorer rows do not render tag facets. Keep the transport
      // compact and resolve tag editing from shared user state when requested.
      const items = focusedScope
        ? catalog.items
        : catalog.items.map(item => decorateSerializedNovelWithUserTags(item, shared, userTagContext));
      const nextCursor = catalog.nextOffset < catalog.total ? encodeTreeCursor(catalog.nextOffset, treeRevision, focusFolder, focusedScope ? 'focus' : '') : '';
      const body = { ok:true, pass:LIBRARY_TREE_API_PASS, cursorPass:LIBRARY_TREE_CURSOR_PASS, stateRevisionPass:LIBRARY_STATE_REVISION_SPLIT_PASS, hotPathPass:LIBRARY_SHELF_HOT_PATH_PASS, variantViewContractPass:LIBRARY_VARIANT_VIEW_CONTRACT_PASS, focusedFolderAutoloadPass:focusedScope ? LIBRARY_FOCUSED_FOLDER_AUTOLOAD_PASS : '', episodeBoundaryPass:focusedScope ? LIBRARY_EPISODE_BOUNDARY_PAYLOAD_PASS : '', compactPayloadPass:focusedScope ? LIBRARY_FOCUSED_FOLDER_COMPACT_PAYLOAD_PASS : '', focused:focusedScope, focusFolder:focusedScope ? focusFolder : '', items, total:catalog.total, offset:catalog.offset, limit, nextCursor, hasMore:!!nextCursor, partial:!!nextCursor || catalog.offset > 0 };
      return sendConditionalJson(req, res, body, etag, 'X-Library-Tree-Api', LIBRARY_TREE_API_PASS);
    } catch (err) { sendRouteError(res, err); }
  });

  const variantRouteHandlers = createNovelsVariantRouteHandlers({
    accountService,
    setNoStore,
    checkApiWriteLimit,
    libraryVariantPreferenceService,
    getAuthorizedLibrary,
    shelfText,
    getVariantPresentation,
    getVariantPresentationAsync,
    serializeShelfNovel,
    serializeVariantCandidateNovel,
    libraryContentFingerprintService,
    libraryService,
    sendRouteError,
    LIBRARY_VARIANT_REPRESENTATIVE_ROUTE_PASS,
    LIBRARY_VARIANT_MANUAL_GROUP_ROUTE_PASS,
    LIBRARY_VARIANT_CANDIDATE_ROUTE_PASS,
    LIBRARY_VARIANT_UNDO_ROUTE_PASS,
    LIBRARY_VARIANT_COMPARE_ROUTE_PASS,
    variantUndoTtlMs:options.variantUndoTtlMs,
    variantUndoMax:options.variantUndoMax
  });

  router.post('/novels/:novelId/variant-representative', requireSameOrigin, requireCsrf, variantRouteHandlers.representative);
  router.get('/novels/:novelId/variant-candidates', variantRouteHandlers.candidates);
  router.post('/novels/:novelId/variant-merge', requireSameOrigin, requireCsrf, variantRouteHandlers.merge);
  router.post('/novels/:novelId/variant-separate', requireSameOrigin, requireCsrf, variantRouteHandlers.separate);
  router.post('/novels/:novelId/variant-exclude', requireSameOrigin, requireCsrf, variantRouteHandlers.exclude);
  router.post('/novels/:novelId/variant-undo', requireSameOrigin, requireCsrf, variantRouteHandlers.undo);

  function shelfFacetCacheIdentity(ctx, res, shared, metadataRevision, facetQuery) {
    const fingerprintRevision = libraryContentFingerprintService && typeof libraryContentFingerprintService.getRevision === 'function'
      ? Math.max(0, Number(libraryContentFingerprintService.getRevision()) || 0)
      : 0;
    const preferenceRevision = libraryVariantPreferenceService && typeof libraryVariantPreferenceService.getRevision === 'function'
      ? Math.max(0, Number(libraryVariantPreferenceService.getRevision()) || 0)
      : 0;
    return stableHash({
      pass:LIBRARY_SHELF_FILTERS_PASS,
      facetQuery,
      membershipRevision:facetQuery?.scope==='favorites'?shelfStateCacheRevision(shared,'favorites'):facetQuery?.scope==='recent'?shelfStateCacheRevision(shared,'recents'):'',
      scope:buildAuthCacheScope(ctx.auth, accountService),
      signature:String(res.getHeader('X-Library-Signature') || ''),
      metadataRevision,
      fingerprintRevision,
      preferenceRevision,
      sharedRevision:shelfStateCacheRevision(shared, 'facets')
    });
  }

  async function getOrBuildShelfFacetDataset(ctx, res, shared, metadataRevision, facetQuery = null) {
    const cacheKey = shelfFacetCacheIdentity(ctx, res, shared, metadataRevision, facetQuery);
    let dataset = getShelfFacetDatasetCache(cacheKey);
    if (!dataset) {
      dataset = await runRequestPresentationTask(res,`facets:${cacheKey}`, async () => {
        const revalidated = getShelfFacetDatasetCache(cacheKey);
        if (revalidated) return revalidated;
        const presentation = await getDisplayVariantPresentation(ctx);
        // Facet tasks are keyed by the generation at dispatch. If the view
        // changes while awaiting presentation, never publish it under that
        // older key (nor spend CPU aggregating an already-stale catalog).
        const assertFacetGeneration = () => {
          const currentKey = shelfFacetCacheIdentity(ctx, res, shared, getMetadataRevision(), facetQuery);
          if (currentKey !== cacheKey) throw shelfSnapshotChangedError(cacheKey, currentKey);
        };
        assertFacetGeneration();
        const userTagContext = createUserTagContext(shared);
        const contextual=facetQuery && (facetQuery.scope!=='all' || facetQuery.search || Object.values(facetQuery).some(value=>Array.isArray(value) && value.length));
        const baseQuery=contextual ? {...facetQuery,publicationStatuses:[],excludedPublicationStatuses:[],tags:[],excludedTags:[],folders:[],excludedFolders:[]} : null;
        const baseItems=baseQuery?selectShelfNovels(presentation.items,ctx.auth,baseQuery,{shared,userTagContext,titleCatalog:presentation.items,searchRevision:String(metadataRevision)}).items:presentation.items;
        const built = contextual ? buildContextualShelfFacets(baseItems,facetQuery,{
          normalize:normalizeShelfQuery,prepare:prepareShelfFacetQuery,matches:matchesShelfFacets,describe:deriveShelfFacets,
          groupMembership:query=>baseItems.length>=128?getIndexedFacetMembership(presentation.items,query,userTagContext,String(metadataRevision)):null,
          userTags:item=>userTagsForNovel(userTagContext,item),folderPrefixes:folderFacetPrefixes,
          providerId:metadataProviderIdFromApplied,text:normalizeFacetText,sorted:sortedFacetEntries,summarize:summarizeTagDistribution,
          illustrated:item=>item?.hasIllustrations===true || (!item?.isMultiFile && isIllustratedBundle(item?.singlePath)) || !!item?.variants?.some(variant=>!variant?.isMultiFile && isIllustratedBundle(variant?.relativePath))
        }) : { total:presentation.items.length, facetBundle:getShelfFacets(presentation.items, { userTagContext }) };
        assertFacetGeneration();
        setShelfFacetDatasetCache(cacheKey, built);
        return built;
      });
    }
    return { cacheKey, dataset };
  }

  async function getOrBuildFolderFacetDataset(ctx, res) {
    const cacheKey = stableHash({
      pass:LIBRARY_FOLDER_FILTER_CURSOR_PASS,
      scope:buildAuthCacheScope(ctx.auth, accountService),
      signature:String(res.getHeader('X-Library-Signature') || '')
    });
    let dataset = getFolderFacetDatasetCache(cacheKey);
    if (!dataset) {
      dataset = await runRequestPresentationTask(res,`folder-facets:${cacheKey}`, () => {
        const revalidated = getFolderFacetDatasetCache(cacheKey);
        if (revalidated) return revalidated;
        const counts = new Map();
        for (const novel of Array.isArray(ctx.filtered) ? ctx.filtered : []) {
          // folderFacetPrefixes already returns a unique ancestor chain.
          for (const value of folderFacetPrefixes(novel)) counts.set(value, (counts.get(value) || 0) + 1);
        }
        const entries = Array.from(counts, ([value,count]) => ({ value, count }))
          .sort((a,b) => b.count - a.count || a.value.localeCompare(b.value, 'ko', { numeric:true, sensitivity:'base' }));
        const built = { entries, totalNovels:Array.isArray(ctx.filtered) ? ctx.filtered.length : 0 };
        setFolderFacetDatasetCache(cacheKey, built);
        return built;
      });
    }
    return { cacheKey, dataset };
  }

  router.get('/novels/shelf/filters', async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const shared = getSharedStateForAuth(ctx.auth);
      const metadataRevision = getMetadataRevision();
      const facetQuery = req.query?.facetContext ? readFacetContext(req.query.facetContext,normalizeShelfQuery) : null;
      const facetCacheKey = shelfFacetCacheIdentity(ctx, res, shared, metadataRevision, facetQuery);
      let prepared = getShelfFacetResponseCache(facetCacheKey);
      if (!prepared) {
        const { dataset } = await getOrBuildShelfFacetDataset(ctx, res, shared, metadataRevision, facetQuery);
        const { facetBundle } = dataset;
        const body = {
          ok:true,
          pass:LIBRARY_SHELF_FILTERS_PASS,
          metadataRevision,
          total:Math.max(0, Number(dataset.total) || 0),
          userTags:(Array.isArray(shared.userTags) ? shared.userTags : []).map(value => normalizeFacetText(value, 40)).filter(Boolean).slice(0, 100),
          facets:facetBundle.facets,
          facetTotals:{
            authors:Array.isArray(facetBundle.facetEntries?.authors) ? facetBundle.facetEntries.authors.length : facetBundle.facets.authors.length,
            categories:Array.isArray(facetBundle.facetEntries?.categories) ? facetBundle.facetEntries.categories.length : facetBundle.facets.categories.length,
            metadataProviderIds:Array.isArray(facetBundle.facetEntries?.metadataProviderIds) ? facetBundle.facetEntries.metadataProviderIds.length : facetBundle.facets.metadataProviderIds.length,
            folderPaths:Array.isArray(facetBundle.folderEntries) ? facetBundle.folderEntries.length : facetBundle.facets.folders.length
          },
          tagDistribution:facetBundle.tagDistribution,
          folderPage:{
            loaded:facetBundle.facets.folders.length,
            total:facetBundle.folderEntries.length,
            nextCursor:facetBundle.facets.folders.length < facetBundle.folderEntries.length ? encodeFolderFilterCursor(facetBundle.facets.folders.length, facetCacheKey, '') : '',
            hasMore:facetBundle.facets.folders.length < facetBundle.folderEntries.length
          },
          tagPage:{
            loaded:facetBundle.facets.tags.length,
            total:facetBundle.tagEntries.length,
            nextCursor:facetBundle.facets.tags.length < facetBundle.tagEntries.length ? encodeShelfTagCursor(facetBundle.facets.tags.length, { revision:facetCacheKey, minCount:1 }) : '',
            hasMore:facetBundle.facets.tags.length < facetBundle.tagEntries.length
          }
        };
        const etag = buildWeakEtag({ pass:LIBRARY_SHELF_FILTERS_PASS, scope:buildAuthCacheScope(ctx.auth, accountService), signature:String(res.getHeader('X-Library-Signature') || ''), body });
        prepared = prepareShelfJsonResponse(body, etag);
        setShelfFacetResponseCache(facetCacheKey, prepared);
        res.setHeader('X-Library-Shelf-Filters-Cache', 'miss');
      } else {
        res.setHeader('X-Library-Shelf-Filters-Cache', 'hit');
      }
      return sendConditionalPreparedJson(req, res, prepared, 'X-Library-Shelf-Filters', LIBRARY_SHELF_FILTERS_PASS);
    } catch (err) {
      sendRouteError(res, err);
    }
  });

  router.get('/novels/shelf/filter-facets', async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const shared = getSharedStateForAuth(ctx.auth);
      const metadataRevision = getMetadataRevision();
      const { cacheKey:facetCacheKey, dataset } = await getOrBuildShelfFacetDataset(ctx, res, shared, metadataRevision, req.query?.facetContext ? readFacetContext(req.query.facetContext,normalizeShelfQuery) : null);
      const kind = String(req.query && req.query.kind || '').trim();
      const supported = new Set(['authors', 'categories', 'metadataProviderIds', 'folderPaths']);
      if (!supported.has(kind)) return res.status(400).json({ error:'Unsupported shelf facet kind' });
      const rawQuery = String(req.query && (req.query.q || req.query.query) || '').trim();
      const query = (kind === 'folderPaths' ? normalizeFolderFacetPath(rawQuery) : normalizeFacetText(rawQuery, 160)).toLocaleLowerCase('ko-KR');
      const offset = Math.max(0, Math.floor(Number(req.query && req.query.offset) || 0));
      const limit = Math.max(1, Math.min(200, Math.floor(Number(req.query && req.query.limit) || 120)));
      const source = kind === 'folderPaths'
        ? (Array.isArray(dataset.facetBundle.folderEntries) ? dataset.facetBundle.folderEntries : [])
        : (Array.isArray(dataset.facetBundle.facetEntries?.[kind]) ? dataset.facetBundle.facetEntries[kind] : []);
      const matching = query
        ? source.filter(item => String(item && item.value || '').toLocaleLowerCase('ko-KR').includes(query))
        : source;
      const safeOffset = Math.min(offset, matching.length);
      const items = matching.slice(safeOffset, safeOffset + limit);
      const nextOffset = safeOffset + items.length;
      const body = {
        ok:true,
        pass:LIBRARY_SHELF_FACET_PAGE_PASS,
        kind,
        query,
        offset:safeOffset,
        total:matching.length,
        items,
        nextOffset:nextOffset < matching.length ? nextOffset : null,
        hasMore:nextOffset < matching.length
      };
      const etag = buildWeakEtag({ pass:LIBRARY_SHELF_FACET_PAGE_PASS, scope:buildAuthCacheScope(ctx.auth, accountService), revision:facetCacheKey, metadataRevision, kind, query, offset:safeOffset, limit, body });
      return sendConditionalJson(req, res, body, etag, 'X-Library-Shelf-Facet-Page', LIBRARY_SHELF_FACET_PAGE_PASS);
    } catch (err) {
      sendRouteError(res, err);
    }
  });

  router.get('/novels/shelf/filter-folders', async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const contextual=req.query?.facetContext
        ? await getOrBuildShelfFacetDataset(ctx,res,getSharedStateForAuth(ctx.auth),getMetadataRevision(),readFacetContext(req.query.facetContext,normalizeShelfQuery)) : null;
      const { cacheKey:facetCacheKey, dataset } = contextual
        ? {cacheKey:contextual.cacheKey,dataset:{entries:contextual.dataset.facetBundle.folderEntries}}
        : await getOrBuildFolderFacetDataset(ctx,res);
      const query = normalizeFolderFacetPath(req.query && (req.query.q || req.query.query) || '').toLocaleLowerCase('ko-KR');
      const selected = normalizeFolderFacetPath(req.query && req.query.selected || '');
      const decoded = decodeFolderFilterCursor(req.query && req.query.cursor || '');
      const offset = decoded.valid && decoded.revision === facetCacheKey && decoded.query === query ? decoded.offset : 0;
      const limit = Math.max(1, Math.min(500, Number(req.query && req.query.limit) || 500));
      let entries = Array.isArray(dataset.entries) ? dataset.entries : [];
      if (query) entries = entries.filter(item => String(item && item.value || '').toLocaleLowerCase('ko-KR').includes(query));
      let page = entries.slice(offset, offset + limit);
      if (selected && !page.some(item => String(item && item.value || '') === selected)) {
        const selectedEntry = (Array.isArray(dataset.entries) ? dataset.entries : []).find(item => String(item && item.value || '') === selected);
        if (selectedEntry) page = [selectedEntry, ...page].slice(0, limit);
      }
      const nextOffset = offset + Math.min(limit, Math.max(0, entries.length - offset));
      const body = { ok:true, pass:LIBRARY_FOLDER_FILTER_CURSOR_PASS, items:page, total:entries.length, nextCursor:nextOffset < entries.length ? encodeFolderFilterCursor(nextOffset, facetCacheKey, query) : '', hasMore:nextOffset < entries.length, query, selected };
      const etag = buildWeakEtag({ pass:LIBRARY_FOLDER_FILTER_CURSOR_PASS, scope:buildAuthCacheScope(ctx.auth, accountService), revision:facetCacheKey, offset, limit, query, selected, body });
      return sendConditionalJson(req, res, body, etag, 'X-Library-Folder-Filters', LIBRARY_FOLDER_FILTER_CURSOR_PASS);
    } catch (err) { sendRouteError(res, err); }
  });

  router.get('/novels/shelf/filter-tags', async (req, res) => {
    setNoStore(res);
    try {
      const ctx = await getAuthorizedLibrary(req, res);
      if (!ctx) return;
      const shared = getSharedStateForAuth(ctx.auth);
      const metadataRevision = getMetadataRevision();
      const { cacheKey:facetCacheKey, dataset } = await getOrBuildShelfFacetDataset(ctx, res, shared, metadataRevision, req.query?.facetContext ? readFacetContext(req.query.facetContext,normalizeShelfQuery) : null);
      const minCount = Math.max(1, Math.min(1000000, Math.floor(Number(req.query.minCount) || 1)));
      const query = normalizeShelfTagQuery(req.query.q);
      const eligibleCount = eligibleShelfTagCount(dataset.facetBundle.tagEntries, minCount);
      const eligibleEntries = dataset.facetBundle.tagEntries.slice(0, eligibleCount);
      const matchingEntries = query
        ? eligibleEntries.filter(item => String(item && item.value || '').toLocaleLowerCase('ko-KR').includes(query))
        : eligibleEntries;
      const decodedCursor = decodeShelfTagCursor(req.query.cursor);
      const cursorMatches = decodedCursor.valid && decodedCursor.revision === facetCacheKey && decodedCursor.minCount === minCount && decodedCursor.query === query;
      const requestedOffset = cursorMatches ? decodedCursor.offset : 0;
      const offset = Math.min(matchingEntries.length, requestedOffset);
      const limit = Math.max(1, Math.min(500, Math.floor(Number(req.query.limit) || 500)));
      const items = matchingEntries.slice(offset, Math.min(matchingEntries.length, offset + limit));
      const nextOffset = offset + items.length;
      const body = {
        ok:true,
        pass:LIBRARY_SHELF_TAG_PAGE_PASS,
        minCount,
        query,
        total:matchingEntries.length,
        items,
        cursorReset:!!req.query.cursor && !cursorMatches,
        nextCursor:nextOffset < matchingEntries.length ? encodeShelfTagCursor(nextOffset, { revision:facetCacheKey, minCount, query }) : '',
        hasMore:nextOffset < matchingEntries.length
      };
      const etag = buildWeakEtag({ pass:LIBRARY_SHELF_TAG_PAGE_PASS, scope:buildAuthCacheScope(ctx.auth, accountService), signature:String(res.getHeader('X-Library-Signature') || ''), metadataRevision, facetCacheKey, minCount, query, offset, limit, body });
      return sendConditionalJson(req, res, body, etag, 'X-Library-Shelf-Tag-Page', LIBRARY_SHELF_TAG_PAGE_PASS);
    } catch (err) {
      sendRouteError(res, err);
    }
  });

  const contentRouteHandlers = createNovelsContentRouteHandlers({
    setNoStore,
    getAuthorizedLibrary,
    getAuthorizedNovelForRead,
    getVariantPresentation,
    getVariantPresentationAsync,
    getSharedStateForAuth,
    serializeShelfNovel,
    withUserTags,
    buildWeakEtag,
    sendConditionalJson,
    sendConditionalContentJson,
    LIBRARY_SHELF_API_PASS,
    LIBRARY_VARIANT_PRESENTATION_PASS,
    NOVEL_EPISODE_SUMMARY_API_PASS,
    shelfText,
    mutationPermissionPathForFilePath,
    libraryPath,
    libraryService,
    contentService,
    illustratedBundleService,
    epubContentService:options.epubContentService,
    createRequestAbortContext,
    isSearchScanRequest,
    isFullSearchAllowedForAuth,
    accountService,
    sendFullSearchDenied,
    buildContentChunkEtag,
    CONTENT_CHUNK_CONDITIONAL_CACHE_PASS,
    isAbortError,
    sendRouteError
  });
  const catalogRouteHandlers = createNovelsCatalogRouteHandlers({
    setNoStore,
    getAuthorizedLibrary,
    LEGACY_NOVELS_PAGE_MAX,
    LEGACY_NOVELS_MAX_UNPAGED,
    LEGACY_NOVELS_PAGINATION_PASS,
    enrichNovel,
    serializeNovelMeta,
    sha256,
    LIBRARY_CATALOG_PERFORMANCE_PASS,
    buildAuthCacheScope,
    accountService,
    buildNovelsEtag,
    sendConditionalJson,
    NOVELS_CONDITIONAL_CACHE_PASS,
  NOVELS_SHELF_QUERY_HELPERS_PASS,
  NOVELS_SHELF_RESPONSE_ASSEMBLY_PASS,
  NOVELS_SHELF_RUNTIME_PASS,
    NOVELS_API_PAYLOAD_BUDGET_PASS,
    NOVELS_API_RESPONSE_CACHE_BUDGET_PASS,
    getSerializedNovelsBody,
    sendRouteError
  });

  const downloads = require('./txt-download-routes').registerTxtDownloadRoutes({router,service:options.txtDownloadService,libraryPath,illustratedBundleService,epubContentService:options.epubContentService,getAuthorizedNovelForRead,sessionStore,accountService,requireSameOrigin,requireCsrf,setNoStore,metadataService,coverService:options.coverService});

  router.get('/novels/:novelId/meta', contentRouteHandlers.meta);
  router.get('/novels/:novelId/variants', contentRouteHandlers.variants);
  router.get('/novels/:novelId/episodes', contentRouteHandlers.episodes);
  router.get('/novels', catalogRouteHandlers.list);
  router.get('/novels/:novelId/chapters', contentRouteHandlers.chapters);
  require('./shared-chapter-routes').registerSharedChapterRoutes({router,dataDir:options.dataDir,libraryPath,contentService,getAuthorizedNovelForRead,sessionStore,accountService,setNoStore,requireSameOrigin,requireCsrf,checkApiWriteLimit,createRequestAbortContext});
  router.get('/novels/:novelId/epub-cover', contentRouteHandlers.epubCover);
  router.get('/novels/:novelId/content', contentRouteHandlers.content);
  router.get('/novels/:novelId/illustrations/:index', contentRouteHandlers.illustration);
  router.get('/novels/:novelId/episodes/:episodeId', contentRouteHandlers.episodeContent);

  router.opdsRouter = require('./opds-routes').createOpdsRouter({
    tokenService:options.opdsTokenService, accountService, quotaService:options.txtDownloadService, downloads, getAuthorizedLibrary, enrichNovel, setNoStore
  });
  router.variantPresentationManager = variantPresentationManager;
  router.prepareLibraryPresentation = () => variantPresentationManager.prepareLibraryPresentation();
  // Metadata bulk actions reuse the exact shelf search/facet semantics instead
  // of maintaining a second, subtly different filter implementation.
  router.selectShelfNovelsForMetadata = (presentation, session, query = {}) => {
    const normalized = normalizeShelfQuery({ ...query, scope:'all', sort:'title' });
    const auth = { session };
    const shared = getSharedStateForAuth(auth);
    return selectShelfNovels(Array.isArray(presentation?.items) ? presentation.items : [], auth, normalized, {
      shared, stateRevisions:buildShelfStateRevisions(shared),
      titleCatalog:Array.isArray(presentation?.items) ? presentation.items : [],
      searchRevision:Number.isSafeInteger(presentation?.metadataRevision) && presentation.metadataRevision>=0 ? String(presentation.metadataRevision) : `metadata-bulk-${Date.now()}-${Math.random()}`
    }).items;
  };
  router.getRuntimeMemoryStatus = () => {
    const shelf = typeof shelfRuntime.getRuntimeMemoryStatus === 'function' ? shelfRuntime.getRuntimeMemoryStatus() : {};
    const variant = variantPresentationManager && typeof variantPresentationManager.getVariantWorkerStatus === 'function'
      ? variantPresentationManager.getVariantWorkerStatus()
      : {};
    const variantWorker = variant && variant.worker || variant || {};
    return {
      pass:'v858-novels-runtime-memory-status-pass',
      shelfFacetIndex:getShelfFacetIndexStatus(),
      shelfSelectionReuse:getShelfSelectionReuseStatus(),
      shelfSearchIndex:shelfSearchIndex.getStatus(),
      novelsResponseCacheEntries:novelsResponseCache.size,
      novelsResponseCacheBytes:novelsResponseCacheBytes,
      ...shelf,
      variantWorkers:Math.max(0, Number(variantWorker.workers) || 0),
      variantActiveTasks:Math.max(0, Number(variantWorker.active) || 0),
      variantPendingTasks:Math.max(0, Number(variantWorker.queueLength) || 0),
      variantTaskTimeoutMs:Math.max(0, Number(variantWorker.taskTimeoutMs) || 0),
      variantOldestTaskAgeMs:Math.max(0, Number(variantWorker.oldestTaskAgeMs) || 0),
      variantTerminatingWorkers:Math.max(0, Number(variantWorker.terminatingWorkers) || 0),
      variantTimeoutMetrics:{ timedOutQueued:Number(variantWorker.metrics?.timedOutQueued) || 0, timedOutRunning:Number(variantWorker.metrics?.timedOutRunning) || 0, lastTaskTimeoutAt:Number(variantWorker.metrics?.lastTaskTimeoutAt) || 0 }
    };
  };
  return router;
}

module.exports = {
  NOVELS_CONDITIONAL_CACHE_PASS,
  LIBRARY_CATALOG_PERFORMANCE_PASS,
  NOVELS_API_PAYLOAD_BUDGET_PASS,
  CONTENT_CHUNK_CONDITIONAL_CACHE_PASS,
  CONTENT_FULL_SEARCH_PERMISSION_PASS,
  LIBRARY_SHELF_API_PASS,
  LIBRARY_SHELF_SELECTION_TOKEN_API_PASS,
  NOVEL_EPISODE_SUMMARY_API_PASS,
  LIBRARY_TARGETED_NOVEL_READ_PASS,
  LEGACY_NOVELS_PAGINATION_PASS,
  LIBRARY_SHELF_QUERY_CACHE_PASS,
  LIBRARY_SHELF_SELECTION_SNAPSHOT_CACHE_PASS,
  CONTENT_WORKER_OVERLOAD_PASS,
  LIBRARY_SEPARATE_PAGE_PASS,
  LIBRARY_TREE_API_PASS,
  LIBRARY_TREE_CURSOR_PASS,
  LIBRARY_STATE_REVISION_SPLIT_PASS,
  LIBRARY_FOLDER_FILTER_CURSOR_PASS,
  LIBRARY_SHELF_FILTERS_PASS,
  LIBRARY_SHELF_FACET_PAGE_PASS,
  LIBRARY_SHELF_FOCUS_PASS,
  LIBRARY_SHELF_HOT_PATH_PASS,
  LIBRARY_SHELF_LAZY_USER_TAGS_PASS,
  LIBRARY_SHELF_STATE_HASH_CACHE_PASS,
  LIBRARY_SHELF_MEMBERSHIP_CACHE_PASS,
  LIBRARY_VARIANT_GROUPING_PASS,
  LIBRARY_VARIANT_PRESENTATION_PASS,
  LIBRARY_VARIANT_LOCAL_REGROUP_PASS,
  LIBRARY_VARIANT_PRESENTATION_ENGINE_PASS,
  LIBRARY_FOCUSED_FOLDER_AUTOLOAD_PASS,
  LIBRARY_EPISODE_BOUNDARY_PAYLOAD_PASS,
  LIBRARY_FOCUSED_FOLDER_COMPACT_PAYLOAD_PASS,
  LIBRARY_TREE_BODY_HASH_FAST_PATH_PASS,
  LIBRARY_SHELF_REVISION_MEMO_PASS,
  AUTH_CACHE_SCOPE_MEMO_PASS,
  createNovelsRouter,
  buildNovelsEtag,
  buildContentChunkEtag,
  buildAuthCacheScope,
  clientHasMatchingEtag
};
