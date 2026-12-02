const express = require('express');
const path = require('path');
const { BUILD_ID } = require('./version-contract');
const { PORT, HOST, LIBRARY_PATH, DEPLOYMENT_MODE, REQUIRE_STRICT_ORIGIN, LIBRARY_DEEP_SIGNATURE_CHECK_TTL_MS, LIBRARY_DEEP_SIGNATURE_CHECK_MAX_TTL_MS, LIBRARY_SIGNATURE_CHECK_CONCURRENCY, LIBRARY_BUILD_SCAN_CONCURRENCY, LIBRARY_SIGNATURE_CHECK_SHARD_SIZE, LIBRARY_SIGNATURE_CHECK_SHARD_MIN_INTERVAL_MS, STATE_LIBRARY_ACCESS_CACHE_MAX_ENTRIES, STATE_LIBRARY_ACCESS_CACHE_MAX_REFS, STATE_LIBRARY_ACCESS_CACHE_MAX_APPROX_BYTES, MAX_TEXT_FILE_BYTES, CONTENT_FILE_CACHE_MAX_BYTES, CONTENT_FILE_CACHE_MAX_ENTRIES, CONTENT_WORKER_THREADS_ENABLED, CONTENT_WORKER_POOL_SIZE, CONTENT_WORKER_QUEUE_MAX, CONTENT_WORKER_IDLE_TTL_MS, CONTENT_MAIN_THREAD_FALLBACK_MAX_BYTES, CONTENT_DISK_CACHE_MIN_BYTES, FOLDER_BLOCK_MANIFEST_RADIUS, DISK_CACHE_AUTO_PRUNE_ENABLED, DISK_CACHE_PRUNE_USAGE_PCT, DISK_CACHE_PRUNE_TARGET_USAGE_PCT, DISK_CACHE_PRUNE_MIN_FREE_MB, DISK_CACHE_PRUNE_TARGET_FREE_MB, DISK_CACHE_PRUNE_INTERVAL_MS, DISK_CACHE_PRUNE_MIN_FILE_AGE_MS, DISK_CACHE_PRUNE_MAX_DELETE_PER_RUN, FILEOPS_MUTATION_QUEUE_MAX, FILEOPS_MUTATION_WAIT_TIMEOUT_MS, FILEOPS_MUTATION_WATCHDOG_MS, RUNTIME_HEALTH_SAMPLE_INTERVAL_MS, RUNTIME_HEALTH_MAX_SAMPLES, METADATA_FETCH_ENABLED, METADATA_PLAYWRIGHT_ENABLED, METADATA_PLAYWRIGHT_HEADLESS, METADATA_PLAYWRIGHT_NO_SANDBOX, METADATA_PLAYWRIGHT_EXECUTABLE_PATH, METADATA_PLAYWRIGHT_TIMEOUT_MS, METADATA_PLAYWRIGHT_SETTLE_MS, METADATA_PLAYWRIGHT_COLLECTOR_IDLE_TTL_MS, METADATA_REQUEST_TIMEOUT_MS, METADATA_RESPONSE_MAX_BYTES, METADATA_COVER_MAX_BYTES, METADATA_COVER_CACHE_MAX_BYTES, METADATA_COVER_ORPHAN_MIN_AGE_MS, METADATA_COVER_PRUNE_INTERVAL_MS, METADATA_COVER_PRUNE_MAX_DELETE_PER_RUN, METADATA_COVER_SHELF_THUMB_ENABLED, METADATA_COVER_SHELF_THUMB_WIDTH, METADATA_COVER_SHELF_THUMB_QUALITY, METADATA_COVER_SHELF_THUMB_CONCURRENCY, METADATA_COVER_SHELF_THUMB_BACKGROUND_CONCURRENCY, METADATA_COVER_SHELF_THUMB_MAX_PENDING, METADATA_COVER_SHELF_THUMB_TIMEOUT_MS, METADATA_COVER_SHELF_THUMB_CACHE_MAX_BYTES, METADATA_COVER_SHELF_THUMB_EXECUTABLE, METADATA_COVER_SHELF_THUMB_MEMORY_LIMIT_MIB, METADATA_COVER_SHELF_THUMB_MAP_LIMIT_MIB, METADATA_COVER_SHELF_THUMB_DISK_LIMIT_MIB, METADATA_COVER_SHELF_THUMB_THREAD_LIMIT, METADATA_REQUEST_INTERVAL_MS, METADATA_QUEUE_CONCURRENCY, METADATA_QUEUE_MAX, METADATA_AUTO_APPLY_THRESHOLD, resolveTrustProxyValue, assertProductionSecretPolicy } = require('./config/env');
const paths = require('./config/paths');
const { ensureRuntimeDirectories } = require('./config/runtime-dirs');
const { encodeStableId } = require('./utils/stable-id');
const { getAllowedOrigins } = require('./config/origins');
const { createSessionStore } = require('./services/session-store');
const { createAccountService } = require('./services/account-service');
const { readLibraryForRequest, findNovelForRequest } = require('./services/library-request-access');
const { createUserStateServiceManager } = require('./services/user-state-service');
const { createLoginLimiter, createApiWriteLimiter } = require('./services/rate-limit');
const {
  getSessionTokenFromReq,
  createAuthGate,
  createSameOriginMiddleware,
  createCsrfMiddleware
} = require('./middleware/auth');
const { applySecurityHeaders } = require('./middleware/security');
const { setNoStore, applyVersionedRebuildAssetCache } = require('./middleware/cache-policy');
const { createDynamicReleaseStaticMiddleware } = require('./middleware/release-static');
const { createAuthRouter } = require('./routes/auth-routes');
const { createStateRouter } = require('./routes/state-routes');
const { createThemeBootstrapRouter } = require('./routes/theme-bootstrap-routes');
const { createSyncStateService } = require('./services/sync-state-service');
const { createStateWriteService } = require('./services/state-write-service');
const { createSyncPolicyService } = require('./services/sync-policy-service');
const { createContentService } = require('./services/content-service');
const { createIllustratedBundleService } = require('./services/illustrated-bundle-service');
const { createEpubContentService } = require('./services/epub-content-service');
const { createLibraryService } = require('./services/library-service');
const { createLibraryContentFingerprintService } = require('./services/library-content-fingerprint-service');
const { createLibraryVariantPreferenceService } = require('./services/library-variant-preference-service');
const { createNovelsRouter } = require('./routes/novels-routes');
const { takePreparedMetadataStore, createConfiguredMetadataStore } = require('./services/metadata-startup-handoff');
const { createMetadataPlaywrightService } = require('./services/metadata-playwright-service');
const { getMetadataProvider } = require('./services/metadata-provider-registry');
const { createMetadataTransportService } = require('./services/metadata-transport-service');
const { createMetadataCoverService } = require('./services/metadata-cover-service');
const { createMetadataService } = require('./services/metadata-service');
const { createMetadataRouter } = require('./routes/metadata-routes');
const { createFileopsService } = require('./services/fileops-service');
const { flushBulkJournal } = require('./services/library-bulk-selection-token-service');
const { createFileopsRouter } = require('./routes/fileops-routes');
const { createFontService } = require('./services/font-service');
const { createFontRouter } = require('./routes/font-routes');
const { createRecoveryService } = require('./services/recovery-service');
const { createAuditLogService } = require('./services/audit-log-service');
const { createSignupCodeService } = require('./services/signup-code-service');
const { createAdminDiagnosticsService } = require('./services/admin-diagnostics-service');
const { createRecoveryRouter } = require('./routes/recovery-routes');
const { createDiagnosticsRouter } = require('./routes/diagnostics-routes');
const { createBlockManifestService } = require('./services/block-manifest-service');
const {readingWorkKey,allowedReadingWorkKeys}=require('./services/work-reading-identity');
const { createDiskCacheJanitorService } = require('./services/disk-cache-janitor-service');
const { createRuntimeDataMaintenanceService } = require('./services/runtime-data-maintenance-service');
const { createSystemRestartService } = require('./services/system-restart-service');
const { createSystemRestartRouter } = require('./routes/system-restart-routes');
const { createSearchPerformanceService } = require('./services/search-performance-service');
const { createRuntimeHealthMonitorService } = require('./services/runtime-health-monitor-service');
const { createSiteLanguageService } = require('./services/site-language-service');
const { createSiteNoticeService } = require('./services/site-notice-service');
const { createPersonalTrashService } = require('./services/personal-trash-service');
const { createLibraryAdultDisplayService } = require('./services/library-adult-display-service');
const { createLibraryAdultDisplayRouter } = require('./routes/library-adult-display-routes');
const { createSiteLanguageRouter } = require('./routes/site-language-routes');
const { createBlockManifestRouter } = require('./routes/block-manifest-routes');
const { createUserAccessRouter } = require('./routes/user-access-routes');
const { createAdminUsersRouter, requireOwnerSession } = require('./routes/admin-users-routes');
const { getUserLibraryAccessFromRequest, createAccessibleNovelIdSet, isNovelAllowed, filterDeviceProfileByLibraryAccess, filterProgressByAllowedNovelIds, filterSharedStatePatchByAllowedNovelIds, filterStateResponseByAllowedNovelIds } = require('./services/library-access-service');
const stateNormalizer = require('./services/state-normalizer');
const { createApiErrorMiddleware } = require('./utils/async-route');
const { createBudgetedSetLruCache, BUDGETED_SET_LRU_PASS } = require('./utils/budgeted-set-lru-cache');
const { settleShutdownOperations, settleNamedShutdownOperations } = require('./utils/shutdown');
const { createReleaseStateService } = require('./services/release-state-service');

assertProductionSecretPolicy();

const app = express();
// Preserve the existing Express 4 query parsing contract across a major update.
app.set('query parser', 'extended');
const resourceScheduler = require('./services/resource-scheduler').createResourceScheduler({
  enabled:process.env.RESOURCE_SCHEDULER_ENABLED !== '0',
  maxBackground:process.env.RESOURCE_SCHEDULER_BACKGROUND_MAX
});
app.disable('x-powered-by');
const KO_NUMERIC_COLLATOR = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });

const PUBLIC_ICON_ALIASES = new Map([
  ['/favicon.ico', 'icon/favicon.ico'],
  ['/apple-touch-icon.png', 'icon/apple-icon-180x180.png'],
  ['/apple-touch-icon-precomposed.png', 'icon/apple-icon-180x180.png']
]);
const PUBLIC_ICON_ALIAS_PASS = 'v524-public-icon-alias-before-auth-pass';

function sendPublicIconAlias(req, res, next) {
  const rel = PUBLIC_ICON_ALIASES.get(req.path);
  if (!rel) return next();
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('X-Public-Icon-Alias', PUBLIC_ICON_ALIAS_PASS);
  return res.sendFile(path.join(releaseStateService.getActivePublicDir(), rel));
}

const SESSION_STORE_PATH = paths.SESSION_STORE_PATH;
const CHUNK_INDEX_DIR = paths.CHUNK_INDEX_DIR;
const CONTENT_CHUNK_PAYLOAD_DIR = paths.CONTENT_CHUNK_PAYLOAD_DIR;
const NORMALIZED_CONTENT_CACHE_DIR = paths.NORMALIZED_CONTENT_CACHE_DIR;
const BLOCK_MANIFEST_CACHE_DIR = paths.BLOCK_MANIFEST_CACHE_DIR;
const SNAPSHOT_DIR = paths.SNAPSHOT_DIR;
const SYNC_SNAPSHOT_PREFIX = 'sync-state';

app.set('trust proxy', resolveTrustProxyValue(DEPLOYMENT_MODE));

ensureRuntimeDirectories();
const siteNoticeService = createSiteNoticeService(path.join(paths.DATA_DIR, 'site-notice.json'));
const loginBackgroundService = require('./services/login-background-service').createLoginBackgroundService(path.join(paths.DATA_DIR, 'login-background.jpg'));
const personalTrashService = createPersonalTrashService({userDataDir:paths.USER_DATA_DIR});
const libraryAdultDisplayService = createLibraryAdultDisplayService({ policyPath:path.join(paths.DATA_DIR, 'library-adult-tags.json'), userDataDir:paths.USER_DATA_DIR });

const releaseStateService = createReleaseStateService({
  dataDir:paths.DATA_DIR,
  packageBuild:BUILD_ID,
  packagePublicDir:paths.PUBLIC_DIR,
  bundledBaselinePacksDir:path.join(paths.ROOT_DIR, 'server', 'release'),
  existingInstallSignals:[paths.ACCOUNTS_PATH, paths.SESSION_STORE_PATH],
  logger:console
});
const releaseStartupStatus = releaseStateService.initialize();
console.log(`[system-update] package=${releaseStartupStatus.packageBuild} active=${releaseStartupStatus.activeBuild} pending=${releaseStartupStatus.pendingBuild || 'none'}`);

function sendActiveReleaseFile(res, rel) {
  return res.sendFile(path.join(releaseStateService.getActivePublicDir(), rel));
}

function sendReleaseBuildFile(res, build, rel) {
  const publicDir = releaseStateService.getPublicDirForBuild(build);
  if (!publicDir || !releaseStateService.canServeBuild(build)) return res.status(404).end();
  res.setHeader('X-TXT-Reader-Asset-Build', build);
  return res.sendFile(path.join(publicDir, rel));
}

// 보안 헤더는 body parser보다 먼저 적용해 malformed/oversized JSON 오류 응답도
// 동일한 CSP, HSTS, COOP 정책을 유지합니다.
app.use(applySecurityHeaders);

// 요청 본문 크기 제한: 기본값(100kb)이 CSS 80KB + 메타데이터를 충분히 수용하면서
// 대용량 페이로드를 통한 DoS 공격을 방어합니다.
// Complete shared language catalogs need more space than ordinary requests.
app.use('/api/admin/site-languages', express.json({ limit: '1mb' }));
app.use(express.json({ limit: '256kb' }));

// ─── 보안/세션/요청 제한 조립 ──────────────────────────────────────
const sessionStore = createSessionStore({
  storePath: SESSION_STORE_PATH,
  ttlMs: 7 * 24 * 60 * 60 * 1000,
  logger: console
});
sessionStore.load();
sessionStore.startCleanup();

const accountService = createAccountService({ accountsPath: paths.ACCOUNTS_PATH, logger: console });
accountService.load();

const auditLogService = createAuditLogService({ auditLogPath: paths.AUDIT_LOG_PATH, logger: console });
const signupCodeService = createSignupCodeService({ signupCodesPath: paths.SIGNUP_CODES_PATH, logger: console });
signupCodeService.load();
const siteLanguageService = createSiteLanguageService({
  siteLanguagesDir: paths.SITE_LANGUAGES_DIR,
  bundledSiteLanguagesDir: paths.SITE_LANGUAGE_PACKS_DIR,
  logger: console
});

const loginLimiter = createLoginLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
const loginIpLimiter = createLoginLimiter({ max: 60, windowMs: 15 * 60 * 1000 });
const registerLimiter = createLoginLimiter({ max: 8, windowMs: 15 * 60 * 1000 });
const registerIpLimiter = createLoginLimiter({ max: 30, windowMs: 15 * 60 * 1000 });
const passwordChangeLimiter = createLoginLimiter({ max: 5, windowMs: 15 * 60 * 1000 });
const passwordChangeIpLimiter = createLoginLimiter({ max: 20, windowMs: 15 * 60 * 1000 });
const apiWriteLimiter = createApiWriteLimiter();
const requireSameOrigin = createSameOriginMiddleware({ getAllowedOrigins, requireStrictOrigin: REQUIRE_STRICT_ORIGIN });
const requireCsrf = createCsrfMiddleware({ sessionStore });
const requireOwnerOnly = requireOwnerSession(sessionStore);
const opdsTokenService=require('./services/opds-token-service').createOpdsTokenService({dataDir:paths.DATA_DIR,accountService});
const txtDownloadService=require('./services/txt-download-quota-service').createTxtDownloadQuotaService({dataDir:paths.DATA_DIR,userDataDir:paths.USER_DATA_DIR,accountService});
app.use(require('./routes/txt-download-routes').createTxtDownloadAdminRouter({service:txtDownloadService,accountService,requireOwnerOnly,requireSameOrigin,requireCsrf,setNoStore,auditLogService}));

function checkApiWriteLimit(req, scope, maxCount, windowMs) {
  return apiWriteLimiter.check(req, scope, maxCount, windowMs);
}

function requireUserSession(req, res, next) {
  const token = getSessionTokenFromReq(req);
  const session = sessionStore.getSession(token);
  if (!session || session.kind !== 'user') {
    return res.status(403).json({ ok: false, error: 'reader_user_session_required', message: 'Reader API requires a normal user session.' });
  }
  req.userSession = session;
  return next();
}

// The library service keeps a stable catalog array for a snapshot generation.
// Cache the O(catalog) known/allowed id sets by that array identity so repeated
// user-state reads do not rebuild two large Sets on every request.
const STATE_LIBRARY_ACCESS_CACHE_PASS = 'v819-state-library-access-budget-pass';
const stateLibraryAccessSetCache = new WeakMap();
function stateLibraryAccessCacheKey(access = {}) {
  const mode = String(access && access.mode || 'none');
  const folders = Array.isArray(access && access.folders)
    ? access.folders.map(value => String(value || '').replace(/\\/g, '/').trim()).filter(Boolean).sort()
    : [];
  return JSON.stringify([mode, folders]);
}
function createStateLibraryAccessSnapshotCache(library) {
  return {
    pass:STATE_LIBRARY_ACCESS_CACHE_PASS,
    lruPass:BUDGETED_SET_LRU_PASS,
    knownNovelIds:new Set(library.map(novel => novel && novel.id).filter(Boolean)),
    byAccess:createBudgetedSetLruCache({
      maxEntries:STATE_LIBRARY_ACCESS_CACHE_MAX_ENTRIES,
      maxRefs:STATE_LIBRARY_ACCESS_CACHE_MAX_REFS,
      maxApproxBytes:STATE_LIBRARY_ACCESS_CACHE_MAX_APPROX_BYTES
    })
  };
}
function getCachedStateLibraryAccessSets(library, access) {
  if (!Array.isArray(library)) return { allowedNovelIds:new Set(), knownNovelIds:new Set() };
  let cached = stateLibraryAccessSetCache.get(library);
  if (!cached) {
    cached = createStateLibraryAccessSnapshotCache(library);
    stateLibraryAccessSetCache.set(library, cached);
  }
  const key = stateLibraryAccessCacheKey(access);
  let allowedNovelIds = cached.byAccess.get(key);
  if (!allowedNovelIds) {
    allowedNovelIds = createAccessibleNovelIdSet(library, access);
    cached.byAccess.set(key, allowedNovelIds);
  }
  return { allowedNovelIds, knownNovelIds:cached.knownNovelIds };
}

async function getStateLibraryAccessContext(req) {
  if (req && req.stateLibraryAccessContextPromise) return req.stateLibraryAccessContextPromise;
  const resolveContext = async () => {
    const auth = getUserLibraryAccessFromRequest(req, { sessionStore, accountService });
    if (!auth.ok) return { unrestricted:false,access:auth.access,allowedNovelIds:new Set(),knownNovelIds:new Set() };
    if (auth.access.mode === 'all') return { unrestricted:true, access:auth.access, allowedNovelIds:null, knownNovelIds:null };
    if (auth.access.mode === 'none') return { unrestricted:false, access:auth.access, allowedNovelIds:new Set(), knownNovelIds:new Set() };
    const library = await readLibraryForRequest(libraryService);
    const cachedSets = getCachedStateLibraryAccessSets(library, auth.access);
    return { unrestricted:false, access:auth.access, allowedNovelIds:cachedSets.allowedNovelIds, knownNovelIds:cachedSets.knownNovelIds, allowedWorkKeys:()=>allowedReadingWorkKeys(library,cachedSets.allowedNovelIds) };
  };
  const promise = resolveContext();
  if (req) req.stateLibraryAccessContextPromise = promise;
  return promise;
}

async function filterStateForCurrentLibraryAccess(req, response) {
  const context = await getStateLibraryAccessContext(req);
  if (context.unrestricted) return response;
  return filterStateResponseByAllowedNovelIds(response, context.allowedNovelIds, context.access, context.knownNovelIds, context.allowedWorkKeys);
}

async function filterStateInputForCurrentLibraryAccess(req, kind, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  if (kind === 'progress-delta') {
    const snapshot = body.snapshot && typeof body.snapshot === 'object' && !Array.isArray(body.snapshot) ? body.snapshot : null;
    const novelId = String(snapshot?.novelId || '');
    if (!snapshot || !novelId) return { ...body, snapshot:null, _accessDenied:true };
    const auth = getUserLibraryAccessFromRequest(req, { sessionStore, accountService });
    if (!auth.ok || auth.access.mode === 'none') return { ...body, snapshot:null, _accessDenied:true };
    if(snapshot.chapterAnchor) {
      const target=await findNovelForRequest(libraryService,novelId);
      if(!target || snapshot.workKey!==readingWorkKey(target))return {...body,snapshot:null,_accessDenied:true};
    }
    if (auth.access.mode === 'all') return body;
    const novel = await findNovelForRequest(libraryService, novelId);
    return novel && isNovelAllowed(auth.access, novel) ? body : { ...body, snapshot:null, _accessDenied:true };
  }
  const context = await getStateLibraryAccessContext(req);
  if (context.unrestricted) return body;
  if (kind === 'shared') return filterSharedStatePatchByAllowedNovelIds(body, context.allowedNovelIds, context.knownNovelIds, context.allowedWorkKeys);
  if (kind === 'progress') {
    return Object.prototype.hasOwnProperty.call(body, 'progress')
      ? { ...body, progress:filterProgressByAllowedNovelIds(body.progress || {}, context.allowedNovelIds, context.knownNovelIds, context.allowedWorkKeys) }
      : body;
  }
  if (kind === 'device') return filterDeviceProfileByLibraryAccess(body, context.access);
  return body;
}

// ─── 보안 인증 미들웨어 ─────────────────────────────────────────────
// login.html 자체는 무조건 접근 허용하되 보안 헤더는 먼저 적용합니다.
app.get('/login.html', (req, res) => {
  setNoStore(res);
  return sendActiveReleaseFile(res, 'login.html');
});

// Login visitors can read only a currently published notice. Drafts remain
// behind the owner session endpoint.
app.get('/api/site-notice', async (req, res) => {
  setNoStore(res);
  try {
    const notice = siteNoticeService.read();
    const background = await loginBackgroundService.status().catch(() => ({enabled:false}));
    return res.json({ ok:true, notice:notice.enabled ? notice : null, background });
  } catch (error) { console.error('site notice read failed:', error); return res.status(503).json({ ok:false, error:'site_notice_unavailable' }); }
});

// Public login visitors may read only the single published raster image.
app.get('/api/login-background', async (req,res) => {
  setNoStore(res);
  try {const bytes=await loginBackgroundService.read();if(!bytes)return res.status(404).end();return res.type('image/jpeg').send(bytes);}
  catch {return res.status(503).end();}
});

let serverStopping = false;
app.get('/healthz', (req, res) => {
  setNoStore(res);
  const release = releaseStateService.status();
  const runtime = systemRestartService.status();
  return res.status(200).json({ ok:true, status:'ok', instanceId:runtime.instanceId, restarting:serverStopping || runtime.pending, build:release.activeBuild, activeBuild:release.activeBuild, activeAssetRevision:releaseStateService.getActiveAssetRevision(), pendingBuild:release.pendingBuild || '', packageBuild:BUILD_ID, releasePass:release.pass });
});


function sendReleaseServiceWorker(res, build) {
  const target = build || releaseStateService.status().activeBuild;
  setNoStore(res);
  res.setHeader('Service-Worker-Allowed', '/');
  res.type('text/javascript; charset=utf-8');
  return sendReleaseBuildFile(res, target, 'sw.js');
}

app.get('/sw.js', (req, res) => sendReleaseServiceWorker(res));
app.get(/^\/sw-(rebuild-v\d+)\.js$/, (req, res) => sendReleaseServiceWorker(res, String(req.params[0] || '')));

// Keep the update coordinator outside /scripts/. An older active Service Worker
// intercepts versioned /scripts requests and can otherwise block the very code
// that installs and activates the next worker.
app.get('/service-worker-register.js', (req, res) => {
  setNoStore(res);
  res.type('text/javascript; charset=utf-8');
  const revision=req.query.localRevision;
  if(revision!==undefined){
    if(typeof revision!=='string'||!/^[a-f0-9]{12}$/.test(revision)
      ||req.query.v!==releaseStateService.status().activeBuild||revision!==releaseStateService.getActiveAssetRevision()){
      return res.status(409).end();
    }
    res.setHeader('X-TXT-Reader-Asset-Revision',revision);
    return sendActiveReleaseFile(res,path.join('scripts','service-worker-register.js'));
  }
  return res.sendFile(path.join(releaseStateService.getCoordinatorPublicDir(), 'scripts', 'service-worker-register.js'));
});

app.get('/offline.html', (req, res) => {
  setNoStore(res);
  const requested = String(req.query && req.query.v || '');
  if (releaseStateService.canServeBuild(requested)) return sendReleaseBuildFile(res, requested, 'offline.html');
  return sendActiveReleaseFile(res, 'offline.html');
});

// 브라우저/PWA가 로그인 전에도 관례 경로 아이콘을 요청할 수 있으므로 auth gate 전에 정확한 alias만 허용합니다.
app.use(sendPublicIconAlias);

app.use('/api/opds', (req, res) => novelsRouter.opdsRouter(req, res, error => res.status(error ? 400 : 404).end()));
app.use(createAuthGate({ sessionStore, accountService }));
app.use(resourceScheduler.middleware);
app.use(require('./routes/opds-routes').createOpdsTokenRouter({tokenService:opdsTokenService,accountService,requireUserSession,requireSameOrigin,requireCsrf,setNoStore,checkApiWriteLimit}));

app.get('/api/admin/site-notice', requireOwnerSession(sessionStore), (req, res) => {
  setNoStore(res);
  try { return res.json({ ok:true, notice:siteNoticeService.read() }); }
  catch (error) { console.error('site notice read failed:', error); return res.status(503).json({ ok:false, error:'site_notice_unavailable' }); }
});
app.put('/api/admin/site-notice', requireOwnerSession(sessionStore), requireSameOrigin, requireCsrf, (req, res) => {
  setNoStore(res);
  try { return res.json({ ok:true, notice:siteNoticeService.update(req.body) }); }
  catch (error) {
    if (error.statusCode === 400) return res.status(400).json({ ok:false, error:'invalid_site_notice', message:error.message });
    console.error('site notice write failed:', error);
    return res.status(503).json({ ok:false, error:'site_notice_unavailable' });
  }
});

// Owner mutation endpoints are authenticated before reading the image payload.
function backgroundError(res,error) {
  const status=Number(error.statusCode)||503;
  if(status>=500) console.error('login background operation failed:', error.code||'IO_ERROR');
  return res.status(status).json({ok:false,error:status>=500?'login_background_unavailable':error.code});
}
app.get('/api/admin/login-background', requireOwnerOnly, async (req,res) => {
  setNoStore(res);try{return res.json(await loginBackgroundService.status());}catch(error){return backgroundError(res,error);}
});
app.put('/api/admin/login-background', requireOwnerOnly, requireSameOrigin, requireCsrf,
  (req,res,next)=>{setNoStore(res);if(!checkApiWriteLimit(req,'login-background',8,60000))return res.status(429).json({ok:false,error:'rate_limited'});next();},
  express.raw({type:'application/octet-stream',limit:'8mb',inflate:false}), async (req,res)=>{
    try{return res.json(await loginBackgroundService.replace(req.body));}catch(error){return backgroundError(res,error);}
});
app.delete('/api/admin/login-background', requireOwnerOnly, requireSameOrigin, requireCsrf, async (req,res)=>{
  setNoStore(res);try{return res.json(await loginBackgroundService.remove());}catch(error){return backgroundError(res,error);}
});

// ─── 인증 API ──────────────────────────────────────────────────────
app.use('/api', createAuthRouter({
  sessionStore,
  loginLimiter,
  loginIpLimiter,
  registerLimiter,
  registerIpLimiter,
  passwordChangeLimiter,
  passwordChangeIpLimiter,
  requireSameOrigin,
  requireCsrf,
  setNoStore,
  accountService,
  signupCodeService,
  auditLogService
}));

// Login responses use build-unique entry paths so even an old cached login page
// is forced onto current HTML immediately after authentication.
app.get(/^\/library-(rebuild-v\d+)\.html$/, (req, res) => {
  setNoStore(res);
  const requested = String(req.params[0] || '');
  const active = releaseStateService.status().activeBuild;
  if (requested !== active) return res.redirect(307, `/library-${active}.html`);
  res.setHeader('X-TXT-Reader-Asset-Revision', releaseStateService.getActiveAssetRevision());
  return sendActiveReleaseFile(res, 'library.html');
});

app.get(/^\/admin\/users-(rebuild-v\d+)\.html$/, (req, res) => {
  const token = getSessionTokenFromReq(req);
  const session = sessionStore.getSession ? sessionStore.getSession(token) : null;
  setNoStore(res);
  if (!session || session.kind !== 'owner') return res.redirect('/login.html');
  const requested = String(req.params[0] || '');
  const active = releaseStateService.status().activeBuild;
  if (requested !== active) return res.redirect(307, `/admin/users-${active}.html`);
  return sendActiveReleaseFile(res, path.join('admin', 'users.html'));
});

app.get('/admin/users.html', (req, res) => {
  const token = getSessionTokenFromReq(req);
  const session = sessionStore.getSession ? sessionStore.getSession(token) : null;
  setNoStore(res);
  if (!session || session.kind !== 'owner') return res.redirect('/login.html');
  return sendActiveReleaseFile(res, path.join('admin', 'users.html'));
});

app.get('/metadata.html', (req, res) => {
  const token = getSessionTokenFromReq(req);
  const session = sessionStore.getSession ? sessionStore.getSession(token) : null;
  setNoStore(res);
  const allowed = !!(session && (session.kind === 'owner' || (session.kind === 'user' && typeof accountService.canUserMetadataAccess === 'function' && accountService.canUserMetadataAccess(session.userId))));
  if (!allowed) return res.redirect(303, '/library.html?notice=metadata_access_required');
  return sendActiveReleaseFile(res, 'metadata.html');
});

// These entry assets must remain reachable while an older worker controls the page.
app.get([
  '/entry-assets/styles/entry-router.css',
  '/entry-assets/scripts/entry-router.js',
  '/entry-assets/styles/skeleton-v675.css',
  '/entry-assets/styles/update-banner.css'
], (req,res) => {
  setNoStore(res);
  return sendActiveReleaseFile(res, req.path.slice('/entry-assets/'.length));
});

app.use(applyVersionedRebuildAssetCache);
app.use(createDynamicReleaseStaticMiddleware(releaseStateService));

// ─── 라이브러리/본문 서비스 ────────────────────────────────────────
const illustratedPresetRegistry = require('./services/illustrated-presets').openRegistry(path.join(paths.DATA_DIR,'illustrated-presets.json'));
const illustratedBundleService = createIllustratedBundleService({ cacheDir:path.join(paths.DATA_DIR, 'illustrated-cache'), libraryPath:LIBRARY_PATH });
const epubCacheDir = path.join(paths.DATA_DIR, 'epub-cache');
const epubContentService = createEpubContentService({ cacheDir:epubCacheDir, libraryPath:LIBRARY_PATH, imageOptimizer:illustratedBundleService.imageOptimizer });
const contentService = createContentService({
  illustratedBundleService,
  epubContentService,
  chunkIndexDir: CHUNK_INDEX_DIR,
  chunkPayloadDir: CONTENT_CHUNK_PAYLOAD_DIR,
  normalizedContentDir: NORMALIZED_CONTENT_CACHE_DIR,
  maxTextFileBytes: MAX_TEXT_FILE_BYTES,
  fileCacheMaxBytes: CONTENT_FILE_CACHE_MAX_BYTES,
  fileCacheMax: CONTENT_FILE_CACHE_MAX_ENTRIES,
  workerThreadsEnabled: CONTENT_WORKER_THREADS_ENABLED,
  workerPoolSize: CONTENT_WORKER_POOL_SIZE,
  workerQueueMax: CONTENT_WORKER_QUEUE_MAX,
  workerIdleTtlMs: CONTENT_WORKER_IDLE_TTL_MS,
  mainThreadFallbackMaxBytes: CONTENT_MAIN_THREAD_FALLBACK_MAX_BYTES,
  diskCacheMinBytes: CONTENT_DISK_CACHE_MIN_BYTES
});
const libraryService = createLibraryService({
  resourceScheduler,
  libraryPath: LIBRARY_PATH,
  encodeStableId,
  collator: KO_NUMERIC_COLLATOR,
  contentService,
  libraryDeepSignatureCheckTtlMs: LIBRARY_DEEP_SIGNATURE_CHECK_TTL_MS,
  libraryDeepSignatureCheckMaxTtlMs: LIBRARY_DEEP_SIGNATURE_CHECK_MAX_TTL_MS,
  librarySignatureCheckConcurrency: LIBRARY_SIGNATURE_CHECK_CONCURRENCY,
  libraryBuildScanConcurrency: LIBRARY_BUILD_SCAN_CONCURRENCY,
  libraryFullScanIntervalMs: process.env.LIBRARY_FULL_SCAN_INTERVAL_MS,
  librarySignatureCheckShardSize: LIBRARY_SIGNATURE_CHECK_SHARD_SIZE,
  librarySignatureCheckShardMinIntervalMs: LIBRARY_SIGNATURE_CHECK_SHARD_MIN_INTERVAL_MS,
  libraryRequestColdWaitMs: process.env.LIBRARY_REQUEST_COLD_WAIT_MS,
  catalogCachePath:paths.LIBRARY_CATALOG_CACHE_PATH,
  catalogStorage:process.env.LIBRARY_CATALOG_STORAGE || 'sqlite',
  catalogCacheCompressionLevel:process.env.LIBRARY_CATALOG_CACHE_COMPRESSION_LEVEL,
  catalogCacheWriteDelayMs:process.env.LIBRARY_CATALOG_CACHE_WRITE_DELAY_MS,
  coldFailureBackoffBaseMs:process.env.LIBRARY_COLD_FAILURE_BACKOFF_BASE_MS,
  coldFailureBackoffMaxMs:process.env.LIBRARY_COLD_FAILURE_BACKOFF_MAX_MS,
  allowSynchronousColdBuild:false
});
app.use(require('./routes/illustrated-preset-routes').createIllustratedPresetRouter({registry:illustratedPresetRegistry,illustratedBundleService,libraryService,libraryPath:LIBRARY_PATH,requireOwnerOnly,requireUserSession,requireSameOrigin,requireCsrf,setNoStore}));
const stopContentFirstChunkWarmup = process.env.CONTENT_FIRST_CHUNK_WARMUP_ENABLED !== '0' && resourceScheduler.enabled
  ? require('./services/content-first-chunk-warmup').createContentFirstChunkWarmup({ libraryService, contentService, resourceScheduler })
  : async () => {};
void libraryService.warmLibraryCache().catch(error => {
  console.warn('library async warm-up failed:', error && error.message || error);
});

const libraryContentFingerprintService = createLibraryContentFingerprintService({
  illustratedBundleService,
  resourceScheduler,
  cachePath:paths.LIBRARY_CONTENT_FINGERPRINT_PATH,
  libraryService,
  concurrency:process.env.LIBRARY_FINGERPRINT_CONCURRENCY,
  queueMax:process.env.LIBRARY_FINGERPRINT_QUEUE_MAX,
  sampleBytes:process.env.LIBRARY_FINGERPRINT_SAMPLE_BYTES,
  sampleChars:process.env.LIBRARY_FINGERPRINT_SAMPLE_CHARS,
  maxEntries:process.env.LIBRARY_FINGERPRINT_MAX_ENTRIES,
  freshnessMs:process.env.LIBRARY_FINGERPRINT_FRESHNESS_MS,
  staleWhileRevalidateMs:process.env.LIBRARY_FINGERPRINT_STALE_WHILE_REVALIDATE_MS,
  backgroundBatch:process.env.LIBRARY_FINGERPRINT_BACKGROUND_BATCH,
  backgroundWalkerEnabled:process.env.LIBRARY_FINGERPRINT_BACKGROUND_WALKER_ENABLED !== '0',
  backgroundWalkerStartDelayMs:process.env.LIBRARY_FINGERPRINT_BACKGROUND_WALKER_START_DELAY_MS,
  backgroundWalkerIntervalMs:process.env.LIBRARY_FINGERPRINT_BACKGROUND_WALKER_INTERVAL_MS,
  backgroundWalkerQueueTarget:process.env.LIBRARY_FINGERPRINT_BACKGROUND_WALKER_QUEUE_TARGET,
  slowIoThresholdMs:process.env.LIBRARY_FINGERPRINT_SLOW_IO_THRESHOLD_MS,
  contentActivitySnapshot:() => typeof contentService.getRuntimeMemoryStatus === 'function' ? contentService.getRuntimeMemoryStatus() : {},
  semanticRevisionMaxDelayMs:process.env.LIBRARY_FINGERPRINT_REVISION_MAX_DELAY_MS,
  shardCount:process.env.LIBRARY_FINGERPRINT_SHARD_COUNT,
  compressionLevel:process.env.LIBRARY_FINGERPRINT_COMPRESSION_LEVEL,
  logger:console
});
const libraryVariantPreferenceService = createLibraryVariantPreferenceService({
  storePath:paths.LIBRARY_VARIANT_PREFERENCE_PATH,
  logger:console
});

const userStateServiceManager = createUserStateServiceManager({ userDataDir: paths.USER_DATA_DIR, logger: console });

const metadataStoreService = takePreparedMetadataStore() || createConfiguredMetadataStore();
// Snapshot reconciliation is server maintenance. A view-only request may have
// triggered the scan; its request-local edit grant must not block this repair.
const {withMetadataWriteAuthority}=require('./services/metadata-write-authority');
const reconcileMetadataSources=data=>withMetadataWriteAuthority(()=>true,()=>metadataStoreService.reconcileSourceBindings(data));
const stopMetadataSourceBinding=libraryService.subscribeLibrarySnapshot(data=>{
  void reconcileMetadataSources(data).catch(error=>console.warn('metadata source binding failed:',error?.message||error));
});
const restoredMetadataLibrary=libraryService.getShelfTitleCatalog();
if(restoredMetadataLibrary.length)void reconcileMetadataSources(restoredMetadataLibrary).catch(error=>console.warn('metadata source binding failed:',error?.message||error));
let metadataService = null;
const metadataPlaywrightService = createMetadataPlaywrightService({
  profilesDir:paths.METADATA_BROWSER_PROFILE_DIR,
  statePath:paths.METADATA_BROWSER_PROFILE_STATE_PATH,
  providerResolver:id => metadataService ? metadataService.getRuntimeProvider(id) : getMetadataProvider(id),
  enabled:METADATA_PLAYWRIGHT_ENABLED,
  headless:METADATA_PLAYWRIGHT_HEADLESS,
  noSandbox:METADATA_PLAYWRIGHT_NO_SANDBOX,
  executablePath:METADATA_PLAYWRIGHT_EXECUTABLE_PATH || undefined,
  timeoutMs:METADATA_PLAYWRIGHT_TIMEOUT_MS,
  settleMs:METADATA_PLAYWRIGHT_SETTLE_MS,
  collectorIdleTtlMs:METADATA_PLAYWRIGHT_COLLECTOR_IDLE_TTL_MS,
  maxBytes:METADATA_RESPONSE_MAX_BYTES,
  logger:console
});
const metadataTransportService = createMetadataTransportService({
  timeoutMs: METADATA_REQUEST_TIMEOUT_MS,
  maxBytes: METADATA_RESPONSE_MAX_BYTES,
  maxImageBytes: METADATA_COVER_MAX_BYTES
});
const metadataCoverService = createMetadataCoverService({
  resourceScheduler,
  coverDir: paths.METADATA_COVER_DIR,
  transport: metadataTransportService,
  playwrightService: metadataPlaywrightService,
  isAssetReferenced: assetId => metadataStoreService.hasCoverAsset(assetId),
  maxCacheBytes: METADATA_COVER_CACHE_MAX_BYTES,
  minOrphanAgeMs: METADATA_COVER_ORPHAN_MIN_AGE_MS,
  pruneIntervalMs: METADATA_COVER_PRUNE_INTERVAL_MS,
  maxDeletePerRun: METADATA_COVER_PRUNE_MAX_DELETE_PER_RUN,
  manualUploadMaxBytes: METADATA_COVER_MAX_BYTES,
  thumbnailEnabled: METADATA_COVER_SHELF_THUMB_ENABLED,
  thumbnailWidth: METADATA_COVER_SHELF_THUMB_WIDTH,
  thumbnailQuality: METADATA_COVER_SHELF_THUMB_QUALITY,
  thumbnailConcurrency: METADATA_COVER_SHELF_THUMB_CONCURRENCY,
  thumbnailBackgroundConcurrency: METADATA_COVER_SHELF_THUMB_BACKGROUND_CONCURRENCY,
  thumbnailMaxPending: METADATA_COVER_SHELF_THUMB_MAX_PENDING,
  thumbnailTimeoutMs: METADATA_COVER_SHELF_THUMB_TIMEOUT_MS,
  thumbnailMaxCacheBytes: METADATA_COVER_SHELF_THUMB_CACHE_MAX_BYTES,
  thumbnailExecutable: METADATA_COVER_SHELF_THUMB_EXECUTABLE,
  thumbnailMemoryLimitMiB: METADATA_COVER_SHELF_THUMB_MEMORY_LIMIT_MIB,
  thumbnailMapLimitMiB: METADATA_COVER_SHELF_THUMB_MAP_LIMIT_MIB,
  thumbnailDiskLimitMiB: METADATA_COVER_SHELF_THUMB_DISK_LIMIT_MIB,
  thumbnailThreadLimit: METADATA_COVER_SHELF_THUMB_THREAD_LIMIT,
  logger: console
});
metadataService = createMetadataService({
  resourceScheduler,
  authorizeJob:job => require('./services/feature-permissions').canRunMetadataJob(job,accountService),
  store: metadataStoreService,
  transport: metadataTransportService,
  coverService: metadataCoverService,
  playwrightService:metadataPlaywrightService,
  queuePath: paths.METADATA_QUEUE_PATH,
  bulkDir: paths.METADATA_BULK_DIR,
  enabled: METADATA_FETCH_ENABLED,
  requestIntervalMs: METADATA_REQUEST_INTERVAL_MS,
  concurrency: METADATA_QUEUE_CONCURRENCY,
  maxJobs: METADATA_QUEUE_MAX,
  autoApplyThreshold: METADATA_AUTO_APPLY_THRESHOLD,
  logger: console
});

app.use('/api', createSiteLanguageRouter({
  sessionStore,
  siteLanguageService,
  defaultLanguageFile:path.join(paths.SITE_LANGUAGES_DIR,'.default-language.conf'),
  setNoStore,
  requireSameOrigin,
  requireCsrf,
  auditLogService
}));

const adminUsersRouter=createAdminUsersRouter({
  sessionStore,
  accountService,
  libraryService,
  setNoStore,
  requireSameOrigin,
  requireCsrf,
  userStateServiceManager,
  auditLogService,
  signupCodeService,
  metadataService,
  libraryContentFingerprintService,
  libraryVariantPreferenceService,
  getFileopsService:() => fileopsService,
  cleanupJournalPath:path.join(paths.DATA_DIR,'library-cleanup-job.json'),
  libraryFingerprintEntryDelayMs:process.env.LIBRARY_FINGERPRINT_ENTRY_DELAY_MS
});
app.use('/api',adminUsersRouter);

const blockManifestService = createBlockManifestService({
  libraryPath: LIBRARY_PATH,
  libraryService,
  contentService,
  manifestDiskCacheDir: BLOCK_MANIFEST_CACHE_DIR,
  folderSignatureCacheTtlMs: 5000,
  folderManifestHotCacheTtlMs: 5000,
  folderBlockManifestRadius: FOLDER_BLOCK_MANIFEST_RADIUS,
  episodeDiskCacheDuringFolderBuild: true
});

const searchPerformanceService = createSearchPerformanceService({ env: process.env });

const diskCacheJanitorService = createDiskCacheJanitorService({
  resourceScheduler,
  dataDir: paths.DATA_DIR,
  cacheDirs: [
    { label: 'chunk_indexes', dir: CHUNK_INDEX_DIR },
    { label: 'content_chunks', dir: CONTENT_CHUNK_PAYLOAD_DIR },
    { label: 'normalized_content', dir: NORMALIZED_CONTENT_CACHE_DIR },
    { label: 'block_manifests', dir: BLOCK_MANIFEST_CACHE_DIR },
    { label: 'reader_images', dir: path.join(paths.DATA_DIR, 'illustrated-cache', 'reader-images') },
    { label: 'epub', dir:epubCacheDir }
  ],
  enabled: DISK_CACHE_AUTO_PRUNE_ENABLED,
  usagePct: DISK_CACHE_PRUNE_USAGE_PCT,
  targetUsagePct: DISK_CACHE_PRUNE_TARGET_USAGE_PCT,
  minFreeMb: DISK_CACHE_PRUNE_MIN_FREE_MB,
  targetFreeMb: DISK_CACHE_PRUNE_TARGET_FREE_MB,
  intervalMs: DISK_CACHE_PRUNE_INTERVAL_MS,
  minFileAgeMs: DISK_CACHE_PRUNE_MIN_FILE_AGE_MS,
  maxDeletePerRun: DISK_CACHE_PRUNE_MAX_DELETE_PER_RUN,
  isPathProtected: (candidatePath) => contentService.isDiskCachePathInUse(candidatePath) || epubContentService.isCachePathInUse(candidatePath),
  logger: console
});

const runtimeDataMaintenanceService = createRuntimeDataMaintenanceService({
  resourceScheduler,
  dataDir:paths.DATA_DIR,
  enabled:process.env.RUNTIME_DATA_CLEANUP_ENABLED !== '0',
  intervalMs:process.env.RUNTIME_DATA_CLEANUP_INTERVAL_MS,
  cacheMaxAgeMs:process.env.RUNTIME_DATA_CACHE_MAX_AGE_MS,
  tempMaxAgeMs:process.env.RUNTIME_DATA_TEMP_MAX_AGE_MS,
  orphanMinAgeMs:process.env.RUNTIME_DATA_ORPHAN_MIN_AGE_MS,
  batchMaxAgeMs:process.env.RUNTIME_DATA_BATCH_MAX_AGE_MS,
  maxEntriesPerRun:process.env.RUNTIME_DATA_CLEANUP_MAX_ENTRIES,
  maxDeletePerRun:process.env.RUNTIME_DATA_CLEANUP_MAX_DELETE,
  runBudgetMs:process.env.RUNTIME_DATA_CLEANUP_BUDGET_MS,
  isBatchReferenced:id => metadataService.isBulkBatchReferenced(id),
  isThumbnailOrphan:id => metadataCoverService.isThumbnailOrphan(id),
  isCoverOrphan:id => metadataCoverService.isCoverOrphan(id),
  onCoverRemoved:name => metadataCoverService.forgetRemovedCover(name),
  onThumbnailRemoved:id => metadataCoverService.forgetRemovedThumbnail(id),
  isPathProtected:candidate => contentService.isDiskCachePathInUse(candidate)
    || illustratedBundleService.isCachePathInUse(candidate)
    || epubContentService.isCachePathInUse(candidate)
    || metadataCoverService.isMaintenancePathProtected(candidate)
    || (path.dirname(candidate)===paths.METADATA_BULK_DIR && metadataService.isBulkBatchReferenced(path.basename(candidate).slice(0,27))),
  isIoBusy:() => {
    const activity=contentService.getRuntimeMemoryStatus();
    return ['fileCacheInflightEntries','statSignatureInflightEntries','chunkPayloadWritesInflight','chunkIndexPending','activeWorkers','queuedWorkerTasks','terminatingWorkers'].some(key=>Number(activity[key])>0);
  }
});

const fileopsService = createFileopsService({
  libraryService,
  logger: console,
  onMutation: () => blockManifestService.clearManifestCache(),
  mutationQueueMax: FILEOPS_MUTATION_QUEUE_MAX,
  mutationWaitTimeoutMs: FILEOPS_MUTATION_WAIT_TIMEOUT_MS,
  mutationWatchdogMs: FILEOPS_MUTATION_WATCHDOG_MS
});

app.use('/api', createFileopsRouter({
  fileopsService,
  requireSameOrigin,
  requireCsrf,
  requireOwnerSession: requireOwnerOnly,
  sessionStore,
  accountService,
  auditLogService
}));

// ─── 공유 폰트 라이브러리 API ─────────────────────────────────────
const fontService = createFontService({
  fontDir: paths.FONT_DIR,
  fontMetaPath: paths.FONT_META_PATH,
  userDataDir: paths.USER_DATA_DIR,
  legacyFontDir: paths.LEGACY_FONT_DIR,
  legacyFontMetaPath: paths.LEGACY_FONT_META_PATH,
  getFontPermissions: scope => {
    const keys = ['fontCountUnlimited','fontFileSizeUnlimited','fontStorageUnlimited'];
    if (!scope.userScoped) return Object.fromEntries(keys.map(key=>[key,true]));
    const snapshot = accountService.getUserAccessSnapshot(scope.ownerId);
    if (!snapshot?.enabled) {
      throw Object.assign(new Error('font account unavailable'), {status:403});
    }
    const {allows} = require('./services/feature-permissions');
    return Object.fromEntries(keys.map(key=>[key,allows(snapshot.appPermissions,key)]));
  }
});

app.use('/api', createFontRouter({
  fontService,
  requireSameOrigin,
  requireCsrf,
  checkApiWriteLimit,
  sessionStore,
  getSessionTokenFromReq,
  requireOwnerSession: requireOwnerOnly,
  auditLogService
}));

// ─── 동기화(Sync) API ──────────────────────────────────────────────
const fsSyncPath = paths.SYNC_DATA_PATH;

const syncStateService = createSyncStateService({
  syncPath: fsSyncPath,
  legacySyncPath: paths.LEGACY_SYNC_DATA_PATH,
  snapshotDir: SNAPSHOT_DIR,
  snapshotPrefix: SYNC_SNAPSHOT_PREFIX,
  createEmptyState: stateNormalizer.createEmptyUserState,
  normalizeState: stateNormalizer.normalizeUserState,
  applyProgressJournalEntry: stateNormalizer.applyProgressJournalEntry,
  logger: console
});

const syncPolicyService = createSyncPolicyService({
  normalizer: stateNormalizer
});

const stateWriteService = createStateWriteService({
  syncStateService,
  normalizer: stateNormalizer,
  syncPolicyService
});

app.use('/api', createThemeBootstrapRouter({
  setNoStore,
  sessionStore,
  getSessionTokenFromReq,
  userStateServiceManager
}));

app.use('/api', createStateRouter({
  libraryService,
  setNoStore,
  requireSameOrigin,
  requireCsrf,
  checkApiWriteLimit,
  stateWriteService,
  requireUserSession,
  filterStateResponse: filterStateForCurrentLibraryAccess,
  filterStateInput: filterStateInputForCurrentLibraryAccess,
  resolveStateWriteService: (req) => {
    const token = getSessionTokenFromReq(req);
    const session = sessionStore.getSession(token);
    return userStateServiceManager.getForSession(session);
  }
}));


app.use('/api', createUserAccessRouter({
  setNoStore,
  sessionStore,
  accountService,
  libraryService,
  releaseStateService,
  requireSameOrigin,
  requireCsrf,
  checkApiWriteLimit,
  prepareLibraryPresentation:() => novelsRouter.prepareLibraryPresentation(),
  getLibraryPreparationStatus:() => novelsRouter.variantPresentationManager.getPreparationStatus()
}));

const novelsRouter = createNovelsRouter({
  dataDir:paths.DATA_DIR,
  opdsTokenService,
  txtDownloadService,
  coverService:metadataCoverService,
  personalTrashService,
  libraryAdultDisplayService,
  setNoStore,
  libraryPath: LIBRARY_PATH,
  libraryService,
  contentService,
  illustratedBundleService,
  epubContentService,
  sessionStore,
  accountService,
  userStateServiceManager,
  metadataService,
  libraryContentFingerprintService,
  libraryVariantPreferenceService,
  requireSameOrigin,
  requireCsrf,
  checkApiWriteLimit,
  libraryFingerprintEntryDelayMs:process.env.LIBRARY_FINGERPRINT_ENTRY_DELAY_MS,
  libraryVariantWorkerCount:process.env.LIBRARY_VARIANT_WORKER_COUNT,
  libraryVariantWorkerMaxPending:process.env.LIBRARY_VARIANT_WORKER_MAX_PENDING,
  libraryVariantWorkerIdleTtlMs:process.env.LIBRARY_VARIANT_WORKER_IDLE_TTL_MS,
  libraryVariantSnapshotCachePath:path.join(paths.DATA_DIR, 'library-variant-presentation-v849.json.gz'),
  libraryVariantSnapshotCacheEnabled:process.env.LIBRARY_VARIANT_SNAPSHOT_CACHE_ENABLED !== '0',
  libraryVariantSnapshotCompressionLevel:process.env.LIBRARY_VARIANT_SNAPSHOT_COMPRESSION_LEVEL,
  libraryVariantSnapshotWriteDelayMs:process.env.LIBRARY_VARIANT_SNAPSHOT_WRITE_DELAY_MS,
  libraryShelfBuildConcurrency:process.env.LIBRARY_SHELF_BUILD_CONCURRENCY,
  libraryShelfBuildMaxPending:process.env.LIBRARY_SHELF_BUILD_MAX_PENDING,
  shelfSelectionSnapshotCacheMaxRefs:process.env.LIBRARY_SHELF_SELECTION_SNAPSHOT_CACHE_MAX_REFS,
  shelfFacetDatasetCacheMaxRefs:process.env.LIBRARY_SHELF_FACET_DATASET_CACHE_MAX_REFS,
  folderFacetDatasetCacheMaxRefs:process.env.LIBRARY_FOLDER_FACET_DATASET_CACHE_MAX_REFS
});
resourceScheduler.observe(() => {
  const content=contentService.getRuntimeMemoryStatus();
  if (['fileCacheInflightEntries','statSignatureInflightEntries','chunkPayloadWritesInflight','activeWorkers','queuedWorkerTasks','terminatingWorkers'].some(k=>Number(content[k])>0)) return true;
  const shelf=novelsRouter.getRuntimeMemoryStatus();
  return ['variantActiveTasks','variantPendingTasks','variantTerminatingWorkers'].some(k=>Number(shelf[k])>0);
});
app.use('/api', novelsRouter);
app.use('/api', createLibraryAdultDisplayRouter({ service:libraryAdultDisplayService, sessionStore, requireSameOrigin, requireCsrf, setNoStore }));

const runtimeHealthMonitorService = createRuntimeHealthMonitorService({
  sampleIntervalMs:RUNTIME_HEALTH_SAMPLE_INTERVAL_MS,
  maxSamples:RUNTIME_HEALTH_MAX_SAMPLES,
  attributionSnapshot:() => {
    const content = typeof contentService.getRuntimeMemoryStatus === 'function' ? contentService.getRuntimeMemoryStatus() : {};
    const metadata = typeof metadataService.runtimeMemoryStatus === 'function' ? metadataService.runtimeMemoryStatus() : {};
    const library = typeof libraryService.getRuntimeMemoryStatus === 'function' ? libraryService.getRuntimeMemoryStatus() : {};
    const fingerprint = typeof libraryContentFingerprintService.getStatus === 'function' ? libraryContentFingerprintService.getStatus() : {};
    const shelf = typeof novelsRouter.getRuntimeMemoryStatus === 'function' ? novelsRouter.getRuntimeMemoryStatus() : {};
    const playwright = typeof metadataPlaywrightService.getRuntimeMemoryStatus === 'function' ? metadataPlaywrightService.getRuntimeMemoryStatus() : {};
    const manifest = typeof blockManifestService.getCacheStatus === 'function' ? blockManifestService.getCacheStatus() : {};
    return {
      contentFileCacheBytes:content.fileCacheBytes,
      contentFileCacheEntries:content.fileCacheEntries,
      contentInflightEntries:content.fileCacheInflightEntries,
      contentChunkIndexPending:content.chunkIndexPending,
      contentWorkers:content.workers,
      contentWorkerQueued:content.queuedWorkerTasks,
      metadataResidentCandidateBytes:metadata.residentCandidateLogicalBytes,
      metadataResidentCandidateCount:metadata.residentCandidateCount,
      metadataCandidateIndexEntries:metadata.candidateIndexEntries,
      metadataAppliedSynopsisBytes:metadata.appliedSynopsisBytes,
      metadataAppliedSynopsisCount:metadata.appliedSynopsisCount,
      metadataQueueTotalJobs:metadata.queueTotalJobs,
      metadataQueueActiveJobs:metadata.queueActiveJobs,
      libraryNovelCount:library.novelCount,
      libraryAliasIndexCount:library.aliasIndexCount,
      libraryTitleIndexCount:library.titleIndexCount,
      libraryDirectorySignatureCount:library.directorySignatureCount,
      fingerprintEntryCount:fingerprint.entryCount,
      fingerprintQueueLength:fingerprint.queueLength,
      fingerprintPendingSemanticChanges:fingerprint.pendingSemanticChanges,
      fingerprintJournalSize:fingerprint.semanticChangeJournalSize,
      shelfResponseCacheBytes:shelf.novelsResponseCacheBytes,
      shelfResponseCacheEntries:shelf.novelsResponseCacheEntries,
      shelfSelectionSnapshotRefs:shelf.selectionSnapshotRefs,
      shelfFacetDatasetRefs:shelf.facetDatasetRefs,
      shelfFolderFacetDatasetRefs:shelf.folderFacetDatasetRefs,
      shelfPendingTasks:shelf.pendingTasks,
      variantWorkers:shelf.variantWorkers,
      variantPendingTasks:shelf.variantPendingTasks,
      playwrightContexts:playwright.contexts,
      playwrightPages:playwright.pages,
      playwrightProviderLocks:playwright.providerLocks,
      blockManifestCacheEntries:manifest.manifestCacheEntries,
      blockManifestHotEntries:manifest.folderManifestHotCacheEntries,
      blockManifestInflightEntries:(Number(manifest.folderManifestInflightEntries) || 0) + (Number(manifest.episodeManifestInflightEntries) || 0)
    };
  }
});
runtimeHealthMonitorService.start();

app.use('/api', createMetadataRouter({
  auditLogService,
  fileopsService,
  metadataService,
  coverService: metadataCoverService,
  libraryService,
  sessionStore,
  accountService,
  requireSameOrigin,
  requireCsrf,
  checkApiWriteLimit,
  playwrightService:metadataPlaywrightService,
  libraryContentFingerprintService,
  libraryVariantPreferenceService,
  variantPresentationManager:novelsRouter.variantPresentationManager,
  selectShelfNovelsForMetadata:novelsRouter.selectShelfNovelsForMetadata
}));

// ─── 블럭 매니페스트 API ──────────────────────────────────────────
app.use('/api', createBlockManifestRouter({
  blockManifestService,
  libraryService,
  setNoStore,
  sessionStore,
  accountService
}));


// ─── 복구/진단 API ──────────────────────────────────────────────────
const recoveryService = createRecoveryService({
  syncDataPath: fsSyncPath,
  sessionStorePath: SESSION_STORE_PATH,
  fontMetaPath: paths.FONT_META_PATH,
  snapshotDir: SNAPSHOT_DIR,
  snapshotPrefix: SYNC_SNAPSHOT_PREFIX,
  libraryService,
  contentService,
  syncStateService
});

app.use('/api', createRecoveryRouter({
  recoveryService,
  setNoStore,
  requireOwnerSession: requireOwnerOnly
}));

const adminDiagnosticsService = createAdminDiagnosticsService({
  resourceScheduler,
  contentWarmupStatus:()=>stopContentFirstChunkWarmup.getStatus?.()||{enabled:false},
  libraryTasksSnapshot:() => novelsRouter.getRuntimeMemoryStatus(),
  paths,
  env: require('./config/env'),
  sessionStore,
  accountService,
  auditLogService,
  libraryService,
  contentService,
  blockManifestService,
  diskCacheJanitorService,
  runtimeDataMaintenanceService,
  libraryContentFingerprintService,
  libraryVariantPreferenceService,
  metadataService,
  runtimeHealthMonitorService
});

app.use('/api', createDiagnosticsRouter({
  setNoStore,
  requireOwnerSession: requireOwnerOnly,
  adminDiagnosticsService,
  auditLogService,
  searchPerformanceService
}));

// Keep API failures JSON-shaped, including rejected async handlers under Express 4.
const systemRestartService=createSystemRestartService({
  enabled:process.env.SYSTEM_RESTART_ENABLED==='1' && require('fs').existsSync('/.dockerenv'),
  isReady:()=>process.listenerCount('SIGTERM')>0,
  statePath:path.join(paths.DATA_DIR,'system-restart.json'),
  audit:async actor=>{const queued=auditLogService.appendEvent('system.restart.request',{actor,target:{kind:'current-container'}});if(!queued.ok || !(await auditLogService.flush()).ok)throw new Error('restart audit persistence failed');},
  logger:console
});
app.use('/api',createSystemRestartRouter({sessionStore,accountService,service:systemRestartService,requireSameOrigin,requireCsrf,setNoStore}));
app.use('/api', createApiErrorMiddleware({ logger: console }));

// ───────────────────────────────────────────────────────────────────

diskCacheJanitorService.start();
runtimeDataMaintenanceService.start();

const fileCachePruneTimer = setInterval(() => {
  try { contentService.pruneFileCache(false); } catch (e) {}
}, 5 * 60 * 1000);
if (typeof fileCachePruneTimer.unref === 'function') fileCachePruneTimer.unref();

function start(port = PORT, host = HOST) {
  const listenHost = String(host || '').trim();
  const onListen = () => {
    const bindLabel = listenHost || '0.0.0.0/default';
    console.log(`📚 웹소설 리더 실행 중: http://${listenHost || 'localhost'}:${port}`);
    console.log(`🌐 배포 모드: ${DEPLOYMENT_MODE} · bind: ${bindLabel}`);
    console.log(`📁 라이브러리 경로: ${LIBRARY_PATH}`);
  };
  return listenHost ? app.listen(port, listenHost, onListen) : app.listen(port, onListen);
}

async function stop() {
  serverStopping = true;
  // Mark maintenance stopped before closing the stores it consults.
  const maintenanceStop = Promise.resolve().then(() => runtimeDataMaintenanceService.stop());
  // Observe immediately while cleanup drains; the named operation below still
  // records and reports the original rejection with all other shutdown results.
  maintenanceStop.catch(() => {});
  clearInterval(fileCachePruneTimer);
  try { sessionStore.stopCleanup(); } catch {}
  const cleanupResults=await settleShutdownOperations([()=>adminUsersRouter.stopLibraryCleanup()]);
  const operations = [
    ['content-worker-pool', async () => { await stopContentFirstChunkWarmup(); const closed = await contentService.closeWorkerPool(); await contentService.flushChunkIndexWrites(); return closed; }],
    ['disk-cache-janitor', () => diskCacheJanitorService.stop()],
    ['runtime-health-monitor', () => runtimeHealthMonitorService.stop()],
    ['metadata-source-binding', () => stopMetadataSourceBinding()],
    ['metadata', () => metadataService.stop()],
    ['metadata-cover', () => metadataCoverService.stop()],
    ['native-image-engine', () => require('./services/native-image-engine').engine.stop()],
    ['session-store', () => sessionStore.close()],
    ['sync-state', async () => {
      if (stateWriteService && typeof stateWriteService.flushPendingJournalBatches === 'function') await stateWriteService.flushPendingJournalBatches();
      return syncStateService.close();
    }],
    ['user-state', () => userStateServiceManager.closeAll()],
    ['library-catalog-cache', async () => { await novelsRouter.variantPresentationManager.close(); return libraryService.closeDurableCatalogCache(); }],
    ['library-trash-index', () => fileopsService.closeTrashIndex()],
    ['library-bulk-journal', () => flushBulkJournal()],
    ['library-fingerprint', () => libraryContentFingerprintService.stop()],
    ['library-variant-preference', () => libraryVariantPreferenceService.stop()],
    ['audit-log', () => auditLogService.stop()],
    ['runtime-data-maintenance', () => maintenanceStop]
  ];
  // Deferring each call ensures a synchronous throw is captured without preventing
  // the remaining persistence and worker shutdown operations from running.
  const primaryResults = await settleNamedShutdownOperations(operations);
  // Active metadata jobs may still use a collector context while metadataService.stop()
  // drains the queue. Close Playwright only after that drain has settled.
  const [playwrightResult] = await settleShutdownOperations([() => metadataPlaywrightService.stop()]);
  const results = [...primaryResults, { ...playwrightResult,name:'metadata-playwright' }];
  const failures = cleanupResults.filter(result=>result.status==='rejected').map(result=>({name:'library-cleanup',error:String(result.reason?.message||result.reason)}));
  results.forEach(result => {
    const name = result.name;
    if (result.status === 'rejected') {
      failures.push({ name, error:String(result.reason && result.reason.message || result.reason) });
      return;
    }
    const value = result.value;
    if (value === false || (value && value.ok === false) || (name === 'content-worker-pool' && value && Number(value.terminationFailures) > 0)) failures.push({ name, error:String(value && (value.error || (value.terminationFailures ? `${value.terminationFailures} worker termination(s) failed` : '')) || 'shutdown flush failed') });
    if (name === 'user-state' && Array.isArray(value)) {
      value.filter(item => item && item.success === false).forEach(item => failures.push({ name:`user-state:${item.owner || 'unknown'}`, error:String(item.error || 'shutdown flush failed') }));
    }
  });
  if (failures.length) {
    const error = new Error(`shutdown persistence failed: ${failures.map(item => `${item.name}=${item.error}`).join('; ')}`);
    error.code = 'SHUTDOWN_PERSISTENCE_FAILED';
    error.failures = failures;
    throw error;
  }
  return results;
}

module.exports = {
  app,
  start,
  stop
};
