const { createAsyncSafeRouter } = require('../utils/async-route');
const {
  TXT_READER_MULTI_LIBRARY_API_ACL_PASS,
  getUserLibraryAccessFromRequest,
  getSessionFromRequest,
  filterLibraryByAccess
} = require('../services/library-access-service');
const { readLibraryForRequest } = require('../services/library-request-access');
const { hasSubAdminCapability } = require('../services/subadmin-capability-service');

const TXT_READER_MULTI_USER_ACCESS_SNAPSHOT_PASS = 'v491-user-access-folder-mutation-snapshot-pass';
const TXT_READER_MULTI_FULL_SEARCH_PERMISSION_SNAPSHOT_PASS = 'v551-user-full-search-permission-snapshot-pass';
const TXT_READER_MULTI_METADATA_ACCESS_PERMISSION_SNAPSHOT_PASS = 'v588-user-metadata-access-permission-snapshot-pass';
const TXT_READER_MULTI_LAZY_ACCESS_ID_SNAPSHOT_PASS = 'v612-lazy-access-id-snapshot-pass';
const TXT_READER_MULTI_TRASH_ACCESS_PERMISSION_SNAPSHOT_PASS = 'v711-user-trash-access-permission-snapshot-pass';
const TXT_READER_MULTI_TRASH_PERMANENT_DELETE_PERMISSION_SNAPSHOT_PASS = 'v789-user-trash-permanent-delete-permission-pass';
const {
  TXT_READER_MULTI_SYSTEM_UPDATE_PERMISSION_PASS,
  hasUsableLibraryAccess,
  systemUpdateAuthorizationForSession
} = require('../services/system-update-permission-service');

function createUserAccessRouter(options = {}) {
  const { sessionStore, accountService, libraryService, releaseStateService = null, requireSameOrigin = (_req,_res,next)=>next(), requireCsrf = (_req,_res,next)=>next(), checkApiWriteLimit = null, setNoStore = () => {} } = options;
  if (!sessionStore || !accountService || !libraryService) {
    throw new Error('createUserAccessRouter requires sessionStore/accountService/libraryService');
  }
  const router = createAsyncSafeRouter();
  router.use(require('../middleware/feature-permissions').createFeaturePermissionGate({sessionStore,accountService}));
  let refreshTask = null;
  let refreshError = '';
  let refreshPhase = 'idle';
  let refreshCards = null;
  // Read-only and independent of catalog loading; no global counts or paths.
  router.get('/library/activity', (req, res) => {
    setNoStore(res);
    const session = getSessionFromRequest(req, sessionStore);
    if (session?.kind !== 'owner') {
      const auth = getUserLibraryAccessFromRequest(req, { sessionStore, accountService });
      if (!auth.ok || !hasUsableLibraryAccess(auth.access)) return res.status(auth.ok ? 403 : auth.status || 403).json({ ok:false, error:auth.error || 'library_access_required' });
    }
    const activity = libraryService.getLibraryActivityStatus?.() || { pending:false, phase:'idle', usingCachedCatalog:false };
    const preparing = ['preparing','saving'].includes(options.getLibraryPreparationStatus?.()?.phase);
    res.json({ ok:true, ...activity, pending:activity.pending || !!refreshTask || preparing,
      phase:activity.pending ? activity.phase : refreshTask || preparing ? 'preparing' : 'idle' });
  });
  function libraryRefreshAccess(req, res, next) {
    const session = getSessionFromRequest(req, sessionStore);
    if (!session) return res.status(401).json({ ok:false, error:'login_required' });
    if (!hasSubAdminCapability(session, accountService, 'libraryRefresh')) return res.status(403).json({ ok:false, error:'library_refresh_permission_required' });
    req.libraryRefreshSession = session;
    next();
  }
  router.get('/library/refresh/status', libraryRefreshAccess, (_req, res) => {
    setNoStore(res);
    const cache = libraryService.getCacheStatus()?.libraryCache || {};
    const activity = libraryService.getLibraryActivityStatus?.();
    res.json({ ok:true, pending:!!refreshTask || !!activity?.pending, phase:refreshTask ? refreshPhase : activity?.pending ? activity.phase : refreshPhase,
      progress:cache.buildProgress || null, cards:refreshCards, catalogSnapshotId:String(cache.catalogSnapshotId || ''), error:refreshError, count:cache.count || 0, buildCount:cache.buildCount || 0, lastBuildAt:cache.lastBuildAt || 0 });
  });
  router.post('/library/refresh', requireSameOrigin, requireCsrf, libraryRefreshAccess, (req, res) => {
    setNoStore(res);
    if (typeof checkApiWriteLimit === 'function' && !checkApiWriteLimit(req, 'library-manual-refresh', 3, 60_000)) {
      return res.status(429).set('Retry-After', '60').json({ ok:false, error:'rate_limited' });
    }
    if (!refreshTask) {
      refreshError = ''; refreshCards = null; refreshPhase = 'scanning';
      refreshTask = Promise.resolve().then(() => libraryService.refreshLibraryCacheAsync('operator-request'))
        .then(async () => {
          refreshPhase = 'preparing';
          if (typeof options.prepareLibraryPresentation === 'function') refreshCards = await options.prepareLibraryPresentation();
          else if (typeof libraryService.flushDurableCatalogCache === 'function') await libraryService.flushDurableCatalogCache();
          refreshPhase = 'completed';
        })
        .catch(error => { refreshPhase = 'failed'; refreshError = String(error?.message || error); })
        .finally(() => { refreshTask = null; });
    }
    res.status(202).json({ ok:true, pending:true, buildCount:libraryService.getCacheStatus()?.libraryCache?.buildCount || 0 });
  });
  router.get('/system-update/authorization', (req, res) => {
    setNoStore(res);
    const session = getSessionFromRequest(req, sessionStore);
    const authorization = systemUpdateAuthorizationForSession(session, accountService);
    const status = session ? 200 : 401;
    const release = releaseStateService && typeof releaseStateService.status === 'function' ? releaseStateService.status() : null;
    return res.status(status).json({
      ok:authorization.allowed,
      allowed:authorization.allowed,
      reason:authorization.reason,
      subAdminAllowed:authorization.subAdminAllowed,
      subAdminCapabilities:authorization.subAdminCapabilities || [],
      subAdminCapabilityPass:authorization.subAdminCapabilityPass || '',
      libraryAccessAllowed:authorization.libraryAccessAllowed,
      metadataAccessAllowed:authorization.metadataAccessAllowed,
      activeBuild:release && release.activeBuild || '',
      activeAssetRevision:releaseStateService?.getActiveAssetRevision?.() || '',
      pendingBuild:authorization.allowed && release ? (release.pendingBuild || '') : '',
      packageBuild:release && release.packageBuild || '',
      updateAvailable:!!(authorization.allowed && release && release.pendingBuild && release.pendingBuild !== release.activeBuild),
      releasePass:release && release.pass || '',
      pass:TXT_READER_MULTI_SYSTEM_UPDATE_PERMISSION_PASS
    });
  });

  router.post('/system-update/activate', requireSameOrigin, requireCsrf, (req, res) => {
    setNoStore(res);
    const session = getSessionFromRequest(req, sessionStore);
    const authorization = systemUpdateAuthorizationForSession(session, accountService);
    if (!authorization.allowed) {
      return res.status(session ? 403 : 401).json({
        ok:false,
        error:'system_update_permission_required',
        reason:authorization.reason,
        pass:TXT_READER_MULTI_SYSTEM_UPDATE_PERMISSION_PASS
      });
    }
    if (!releaseStateService || typeof releaseStateService.activatePending !== 'function') {
      return res.status(503).json({ ok:false, error:'release_state_unavailable' });
    }
    if (typeof checkApiWriteLimit === 'function') {
      const allowedWrite = checkApiWriteLimit(req, 'system-update-activate', 6, 60 * 1000);
      if (!allowedWrite) {
        return res.status(429).set('Retry-After', '60').json({ ok:false, error:'rate_limited' });
      }
    }
    try {
      const targetBuild = String(req.body && req.body.build || '');
      const result = releaseStateService.activatePending({
        targetBuild,
        actor:session && (session.userId || session.kind) || 'unknown'
      });
      return res.json({
        ...result,
        systemUpdatePermissionPass:TXT_READER_MULTI_SYSTEM_UPDATE_PERMISSION_PASS
      });
    } catch (error) {
      const code = String(error && error.code || 'SYSTEM_UPDATE_ACTIVATION_FAILED');
      const statusCode = code === 'PENDING_RELEASE_MISMATCH' ? 409
        : ['PENDING_RELEASE_HEALTH_FAILED','RELEASE_ACTIVATION_ROLLED_BACK','RELEASE_ACTIVATION_ROLLBACK_PERSIST_FAILED','RELEASE_ACTIVATION_COMMIT_PERSIST_FAILED'].includes(code) ? 503
        : 500;
      return res.status(statusCode).json({
        ok:false,
        error:code.toLowerCase(),
        message:String(error && error.message || 'system update activation failed'),
        health:error && error.health || null,
        release:releaseStateService.status(),
        systemUpdatePermissionPass:TXT_READER_MULTI_SYSTEM_UPDATE_PERMISSION_PASS
      });
    }
  });

  router.get('/user-access/snapshot', async (req, res) => {
    setNoStore(res);
    try {
      const auth = getUserLibraryAccessFromRequest(req, { sessionStore, accountService });
      if (!auth.ok) {
        return res.status(auth.status || 403).json({
          ok: false,
          error: auth.error || 'reader_user_session_required'
        });
      }
      const accountSnapshot = typeof accountService.getUserAccessSnapshot === 'function'
        ? accountService.getUserAccessSnapshot(auth.session.userId)
        : null;
      const folderMutationAccess = typeof accountService.getUserFolderMutationAccess === 'function'
        ? accountService.getUserFolderMutationAccess(auth.session.userId)
        : { moveFolders: [], deleteFolders: [] };
      const appPermissions = accountSnapshot && accountSnapshot.appPermissions
        ? accountSnapshot.appPermissions
        : (typeof accountService.getUserAppPermissions === 'function'
          ? accountService.getUserAppPermissions(auth.session.userId)
          : { fullSearch: true, metadataAccess: false, subAdmin:false });
      const allNovelsAccessible = String(auth.access && auth.access.mode || '') === 'all';
      const subAdminAuthorization = systemUpdateAuthorizationForSession(auth.session, accountService);
      const subAdminCapabilities = subAdminAuthorization.subAdminCapabilities || [];
      const trashPermanentDeleteAllowed = subAdminCapabilities.includes('trashPermanentDelete');
      const trashAccessAllowed = appPermissions.subAdmin === true && (trashPermanentDeleteAllowed || (hasUsableLibraryAccess(auth.access)
        && ((Array.isArray(folderMutationAccess.moveFolders) && folderMutationAccess.moveFolders.length > 0)
          || (Array.isArray(folderMutationAccess.deleteFolders) && folderMutationAccess.deleteFolders.length > 0))));
      let totalNovelCount = null;
      let accessibleNovelCount = null;
      let accessibleNovelIds = null;
      const includeNovelIds = String(req.query?.includeNovelIds || '') === '1';
      if (allNovelsAccessible) {
        const cacheStatus = typeof libraryService.getCacheStatus === 'function' ? libraryService.getCacheStatus() : null;
        const cachedCount = Number(cacheStatus && cacheStatus.libraryCache && cacheStatus.libraryCache.count);
        const cacheBuildCount = Number(cacheStatus && cacheStatus.libraryCache && cacheStatus.libraryCache.buildCount);
        if (Number.isFinite(cachedCount) && Number.isFinite(cacheBuildCount) && cacheBuildCount > 0) totalNovelCount = accessibleNovelCount = Math.max(0, cachedCount);
      } else if (includeNovelIds) {
        const library = await readLibraryForRequest(libraryService);
        const filtered = filterLibraryByAccess(library, auth.access);
        totalNovelCount = Array.isArray(library) ? library.length : 0;
        accessibleNovelCount = filtered.length;
        accessibleNovelIds = filtered.map(novel => novel && novel.id).filter(Boolean);
      }
      return res.json({
        ok: true,
        pass: TXT_READER_MULTI_USER_ACCESS_SNAPSHOT_PASS,
        aclPass: TXT_READER_MULTI_LIBRARY_API_ACL_PASS,
        userId: auth.session.userId,
        accessVersion: accountSnapshot ? accountSnapshot.accessVersion : 1,
        libraryAccess: auth.access,
        folderMutationAccess,
        appPermissions,
        fullSearchAllowed: appPermissions.fullSearch !== false && hasUsableLibraryAccess(auth.access),
        metadataAccessAllowed: appPermissions.metadataAccess === true,
        subAdminAllowed: appPermissions.subAdmin === true,
        subAdminCapabilities,
        trashAccessAllowed,
        personalTrashAccessAllowed:hasUsableLibraryAccess(auth.access)&&require('../services/feature-permissions').hasFeaturePermission(auth.session,accountService,'personalTrash'),
        featurePermissions:require('../services/feature-permissions').allowedFeatures(auth.session,accountService),
        trashPermanentDeleteAllowed,
        trashPermissionPass:TXT_READER_MULTI_TRASH_ACCESS_PERMISSION_SNAPSHOT_PASS,
        trashPermanentDeletePermissionPass:TXT_READER_MULTI_TRASH_PERMANENT_DELETE_PERMISSION_SNAPSHOT_PASS,
        systemUpdateAllowed:subAdminAuthorization.allowed===true,
        systemUpdatePermissionPass:TXT_READER_MULTI_SYSTEM_UPDATE_PERMISSION_PASS,
        permissionPass: TXT_READER_MULTI_FULL_SEARCH_PERMISSION_SNAPSHOT_PASS,
        metadataPermissionPass: TXT_READER_MULTI_METADATA_ACCESS_PERMISSION_SNAPSHOT_PASS,
        totalNovelCount,
        accessibleNovelCount,
        allNovelsAccessible,
        accessSignature:`${auth.session.userId}:${accountSnapshot ? accountSnapshot.accessVersion : 1}:${String(auth.access && auth.access.mode || 'none')}`,
        accessibleNovelIds,
        accessibleNovelIdsIncluded:Array.isArray(accessibleNovelIds),
        lazyAccessIdSnapshotPass:TXT_READER_MULTI_LAZY_ACCESS_ID_SNAPSHOT_PASS
      });
    } catch (error) {
      console.error(error);
      return res.status(503).json({
        ok: false,
        error: 'internal_server_error',
        message: 'library unavailable'
      });
    }
  });
  return router;
}

module.exports = {
  TXT_READER_MULTI_USER_ACCESS_SNAPSHOT_PASS,
  TXT_READER_MULTI_FULL_SEARCH_PERMISSION_SNAPSHOT_PASS,
  TXT_READER_MULTI_METADATA_ACCESS_PERMISSION_SNAPSHOT_PASS,
  TXT_READER_MULTI_LAZY_ACCESS_ID_SNAPSHOT_PASS,
  TXT_READER_MULTI_TRASH_ACCESS_PERMISSION_SNAPSHOT_PASS,
  TXT_READER_MULTI_TRASH_PERMANENT_DELETE_PERMISSION_SNAPSHOT_PASS,
  TXT_READER_MULTI_SYSTEM_UPDATE_PERMISSION_PASS,
  hasUsableLibraryAccess,
  systemUpdateAuthorizationForSession,
  createUserAccessRouter
};
