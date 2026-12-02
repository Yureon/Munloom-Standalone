const crypto = require('crypto');
const { createAsyncSafeRouter } = require('../utils/async-route');
const { getSessionTokenFromReq } = require('../middleware/auth');
const { OWNER_SESSION_KIND, USER_SESSION_KIND } = require('../services/account-service');
const { isLibraryRelativePathAllowed } = require('../services/library-access-service');
const { hasSubAdminCapability, hasLibraryManagementPermission } = require('../services/subadmin-capability-service');
const {
  LIBRARY_BULK_SERVER_JOB_PASS,
  authKeyFromSession:bulkSelectionAuthKey,
  getSelection:getBulkSelectionToken,
  createSelection:createBulkSelectionToken,
  waitForSelectionDurability:waitForBulkSelectionDurability,
  createJob:createBulkServerJob,
  getJobByRequest:getBulkJobByRequest,
  findRequestJob:findBulkRequestJob,
  waitForJobDurability:waitForBulkJobDurability,
  retryJobDurability:retryBulkJobDurability,
  resumeJob:resumeBulkServerJob,
  getJob:getBulkServerJob,
  listJobs:listBulkServerJobs,
  listInterruptedJobs:listInterruptedBulkServerJobs,
  cancelJob:cancelBulkServerJob,
  addJobFailure:addBulkJobFailure,
  pageJobFailures:pageBulkJobFailures,
  streamJobFailureReport:streamBulkJobFailureReport,
  collectJobFailureNovelIds:collectBulkJobFailureNovelIds,
  publicJob:publicBulkServerJob
} = require('../services/library-bulk-selection-token-service');

const FILEOPS_CONFIRMATION_PASS = 'v344-fileops-action-confirmation-pass';
const FOLDER_MUTATION_ACCESS_PASS = 'v493-folder-mutation-access-policy-pass';
const FILEOPS_AUDIT_COMPLETENESS_PASS = 'v661-fileops-audit-completeness-pass';
const FILEOPS_REQUEST_ABORT_PASS = 'v661-fileops-request-abort-pass';
const FILEOPS_BATCH_MUTATION_PASS = 'v723-fileops-batch-mutation-pass';
const FILEOPS_SELECTION_JOB_PASS = 'v748-fileops-selection-job-recovery-pass';
const TRASH_PERMANENT_DELETE_PASS = 'v789-trash-permanent-delete-pass';
const TRASH_SELECTION_REVISION_PASS = 'v795-trash-selection-revision-pass';
const TRASH_BATCH_RESTORE_PASS = 'v795-trash-batch-restore-pass';
const TRASH_PAGE_SNAPSHOT_CACHE_PASS = 'v803-trash-page-snapshot-cache-pass';
const FILEOPS_BATCH_MAX_ITEMS = 100;
const FILEOPS_CONFIRM_ACTIONS = Object.freeze({
  rename: 'fileops-rename',
  move: 'fileops-move',
  delete: 'fileops-delete',
  restore: 'fileops-restore',
  trashPermanentDelete: 'fileops-trash-permanent-delete'
});


function sendFolderMutationDenied(res, reason) {
  return res.status(403).json({
    ok: false,
    error: 'folder_mutation_access_denied',
    reason: reason || 'permission_denied',
    pass: FOLDER_MUTATION_ACCESS_PASS
  });
}

function getRequestSession(req, sessionStore) {
  if (!sessionStore || typeof sessionStore.getSession !== 'function') return null;
  const token = getSessionTokenFromReq(req);
  return token ? sessionStore.getSession(token) : null;
}

function normalizeFolderAclPath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\s*>\s*/g, '/').split('/').map(x => x.trim()).filter(Boolean).join('/');
}

function isFolderPermissionAllowed(folders, categoryPath) {
  return isLibraryRelativePathAllowed({ mode: 'folders', folders: folders || [] }, normalizeFolderAclPath(categoryPath));
}

function isMoveTargetAllowed(libraryAccess, targetCategoryPath) {
  const access = libraryAccess || { mode: 'none', folders: [] };
  const target = normalizeFolderAclPath(targetCategoryPath);
  if (!target) return access.mode === 'all';
  return isLibraryRelativePathAllowed(access, target);
}

function isSourceInsideLibraryAccess(libraryAccess, categoryPath) {
  const source = normalizeFolderAclPath(categoryPath);
  return !!source && isLibraryRelativePathAllowed(libraryAccess || { mode: 'none', folders: [] }, source);
}

function expectedFolderDeleteConfirmText(req) {
  if (req && req.userSession) return 'DELETE:' + String(req.body && req.body.categoryPath || '').trim();
  return 'DELETE';
}

function auditActorFromFileopsRequest(req) {
  if (req && req.userSession) return { kind:req.userSession.kind, userId:req.userSession.userId, username:req.userSession.username || '', role:req.userSession.role || 'reader' };
  if (req && req.ownerSession) return { kind:req.ownerSession.kind, userId:req.ownerSession.userId, username:req.ownerSession.username || '', role:req.ownerSession.role || 'owner' };
  return { kind:'unknown' };
}

function appendFileMutationAudit(auditLogService, req, eventType, target = {}, details = {}) {
  if (!req || (!req.userSession && !req.ownerSession) || !auditLogService || typeof auditLogService.appendEvent !== 'function') return { ok:false, skipped:true };
  return auditLogService.appendEvent(eventType, { actor:auditActorFromFileopsRequest(req), target, details:{ ...details, pass:FILEOPS_AUDIT_COMPLETENESS_PASS } });
}


function requireFolderMutationSession(action, options = {}) {
  const { sessionStore, accountService, requireOwnerSession } = options;
  const key = action === 'delete' ? 'deleteFolders' : 'moveFolders';
  return function folderMutationSession(req, res, next) {
    const session = getRequestSession(req, sessionStore);
    if (session && session.kind === OWNER_SESSION_KIND) {
      req.ownerSession = session;
      return next();
    }
    if (!sessionStore || !accountService) return requireOwnerSession(req, res, next);
    if (!session || session.kind !== USER_SESSION_KIND) return sendFolderMutationDenied(res, 'user_session_required');
    if (!hasLibraryManagementPermission(session, accountService)) return sendFolderMutationDenied(res, 'subadmin_permission_required');
    const mutationAccess = typeof accountService.getUserFolderMutationAccess === 'function'
      ? accountService.getUserFolderMutationAccess(session.userId)
      : { moveFolders: [], deleteFolders: [] };
    const categoryPath = req.body && req.body.categoryPath;
    const libraryAccess = typeof accountService.getUserLibraryAccess === 'function'
      ? accountService.getUserLibraryAccess(session.userId)
      : (session.libraryAccess || { mode: 'none', folders: [] });
    if (!isFolderPermissionAllowed(mutationAccess[key], categoryPath)) return sendFolderMutationDenied(res, action + '_folder_not_allowed');
    if (!isSourceInsideLibraryAccess(libraryAccess, categoryPath)) return sendFolderMutationDenied(res, action + '_source_not_in_library_access');
    req.folderMutationAuthorization = { action, sourceAllowedByMutation:true, sourceAllowedByLibraryAccess:true };
    if (action === 'move') {
      const targetCategoryPath = req.body && typeof req.body.targetCategoryPath === 'string' ? req.body.targetCategoryPath : '';
      if (!isMoveTargetAllowed(libraryAccess, targetCategoryPath)) return sendFolderMutationDenied(res, 'move_target_not_allowed');
      req.folderMutationAuthorization.targetAllowedByLibraryAccess = true;
    }
    req.userSession = session;
    return next();
  };
}

function requireItemMutationSession(action, itemType, options = {}) {
  const { sessionStore, accountService, requireOwnerSession, fileopsService } = options;
  const key = action === 'delete' ? 'deleteFolders' : 'moveFolders';
  return function itemMutationSession(req, res, next) {
    const session = getRequestSession(req, sessionStore);
    if (session && session.kind === OWNER_SESSION_KIND) {
      req.ownerSession = session;
      return next();
    }
    if (!sessionStore || !accountService) return requireOwnerSession(req, res, next);
    if (!session || session.kind !== USER_SESSION_KIND) return sendFolderMutationDenied(res, 'user_session_required');
    if (!hasLibraryManagementPermission(session, accountService)) return sendFolderMutationDenied(res, 'subadmin_permission_required');
    if (!fileopsService || typeof fileopsService.getMutationPermissionPath !== 'function') {
      return sendFolderMutationDenied(res, 'item_permission_resolver_unavailable');
    }
    const mutationAccess = typeof accountService.getUserFolderMutationAccess === 'function'
      ? accountService.getUserFolderMutationAccess(session.userId)
      : { moveFolders: [], deleteFolders: [] };
    const libraryAccess = typeof accountService.getUserLibraryAccess === 'function'
      ? accountService.getUserLibraryAccess(session.userId)
      : (session.libraryAccess || { mode: 'none', folders: [] });
    const sourceInput = { type:itemType, novelId:req.params && req.params.novelId, episodeId:req.params && req.params.episodeId };
    Promise.resolve(fileopsService.getMutationPermissionPath(sourceInput)).then((sourcePermissionPath) => {
      const sourcePath = normalizeFolderAclPath(sourcePermissionPath);
      if (!sourcePath) return sendFolderMutationDenied(res, action + '_root_item_not_allowed');
      if (!isFolderPermissionAllowed(mutationAccess[key], sourcePath)) return sendFolderMutationDenied(res, action + '_item_not_allowed');
      if (!isSourceInsideLibraryAccess(libraryAccess, sourcePath)) return sendFolderMutationDenied(res, action + '_source_not_in_library_access');
      req.folderMutationAuthorization = { action, sourceType:itemType, sourcePermissionPath:sourcePath, sourceAllowedByMutation:true, sourceAllowedByLibraryAccess:true };
      if (action === 'move') {
        const targetCategoryPath = req.body && typeof req.body.targetCategoryPath === 'string' ? req.body.targetCategoryPath : '';
        if (!isMoveTargetAllowed(libraryAccess, targetCategoryPath)) return sendFolderMutationDenied(res, 'move_target_not_allowed');
        req.folderMutationAuthorization.targetAllowedByLibraryAccess = true;
      }
      req.userSession = session;
      return next();
    }).catch(next);
  };
}

function requireBatchMutationSession(action, options = {}) {
  const { sessionStore, accountService, requireOwnerSession } = options;
  return function batchMutationSession(req, res, next) {
    const session = getRequestSession(req, sessionStore);
    if (session && session.kind === OWNER_SESSION_KIND) {
      req.ownerSession = session;
      req.batchMutationAuthorization = {
        action,
        owner:true,
        session,
        libraryAccess:{ mode:'all', folders:[] },
        mutationAccess:{ moveFolders:['*'], deleteFolders:['*'] }
      };
      return next();
    }
    if (!sessionStore || !accountService) {
      return requireOwnerSession(req, res, (error) => {
        if (error) return next(error);
        req.batchMutationAuthorization = {
          action,
          owner:true,
          session:req.ownerSession || null,
          libraryAccess:{ mode:'all', folders:[] },
          mutationAccess:{ moveFolders:['*'], deleteFolders:['*'] }
        };
        return next();
      });
    }
    if (!session || session.kind !== USER_SESSION_KIND) return sendFolderMutationDenied(res, 'user_session_required');
    if (!hasLibraryManagementPermission(session, accountService)) return sendFolderMutationDenied(res, 'subadmin_permission_required');
    const mutationAccess = typeof accountService.getUserFolderMutationAccess === 'function'
      ? accountService.getUserFolderMutationAccess(session.userId)
      : { moveFolders: [], deleteFolders: [] };
    const libraryAccess = typeof accountService.getUserLibraryAccess === 'function'
      ? accountService.getUserLibraryAccess(session.userId)
      : (session.libraryAccess || { mode:'none', folders:[] });
    req.userSession = session;
    req.batchMutationAuthorization = { action, owner:false, session, libraryAccess, mutationAccess };
    return next();
  };
}

function createBatchRequestError(message, code = 'FILEOPS_BATCH_INVALID_REQUEST', statusCode = 400) {
  return Object.assign(new Error(message), { code, statusCode });
}

function normalizeBatchItems(body, action) {
  const source = Array.isArray(body && body.items) ? body.items : [];
  if (!source.length) throw createBatchRequestError('batch items are required');
  if (source.length > FILEOPS_BATCH_MAX_ITEMS) throw createBatchRequestError(`batch item limit exceeded (${FILEOPS_BATCH_MAX_ITEMS})`, 'FILEOPS_BATCH_ITEM_LIMIT', 413);
  const seen = new Set();
  const out = [];
  for (const raw of source) {
    const novelId = String(raw && raw.novelId || '').trim();
    if (!novelId || seen.has(novelId)) continue;
    seen.add(novelId);
    const item = { novelId };
    if (action === 'move') item.targetCategoryPath = typeof raw?.targetCategoryPath === 'string' ? raw.targetCategoryPath : '';
    out.push(item);
  }
  if (!out.length) throw createBatchRequestError('batch contains no valid novel ids');
  return out;
}

async function authorizeBatchNovelItem(req, item, options = {}) {
  const { fileopsService } = options;
  const context = req.batchMutationAuthorization || {};
  if (context.owner) return { ok:true, authorizedPermissionPath:undefined };
  if (!fileopsService || typeof fileopsService.getMutationPermissionPath !== 'function') {
    return { ok:false, status:403, reason:'item_permission_resolver_unavailable' };
  }
  const action = context.action === 'delete' ? 'delete' : 'move';
  const key = action === 'delete' ? 'deleteFolders' : 'moveFolders';
  const sourcePermissionPath = normalizeFolderAclPath(await fileopsService.getMutationPermissionPath({ type:'novel', novelId:item.novelId }));
  if (!sourcePermissionPath) return { ok:false, status:403, reason:`${action}_root_item_not_allowed` };
  if (!isFolderPermissionAllowed(context.mutationAccess?.[key], sourcePermissionPath)) return { ok:false, status:403, reason:`${action}_item_not_allowed` };
  if (!isSourceInsideLibraryAccess(context.libraryAccess, sourcePermissionPath)) return { ok:false, status:403, reason:`${action}_source_not_in_library_access` };
  if (action === 'move' && !isMoveTargetAllowed(context.libraryAccess, item.targetCategoryPath || '')) return { ok:false, status:403, reason:'move_target_not_allowed' };
  return { ok:true, authorizedPermissionPath:sourcePermissionPath };
}

function batchMutationErrorResult(novelId, error) {
  const message = String(error && error.message || 'library file operation failed');
  let status = Number(error && (error.statusCode || error.status)) || 0;
  if (!status) {
    if (message === 'Novel not found' || message === 'Path not found') status = 404;
    else if (message === 'Target already exists') status = 409;
    else if (error && (error.code === 'EACCES' || error.code === 'EPERM')) status = 403;
    else status = 500;
  }
  const rawCode = String(error && error.code || '').trim();
  const code = /^[A-Z][A-Z0-9_]{2,80}$/.test(rawCode) ? rawCode : (status >= 500 ? 'internal_server_error' : 'library_file_operation_failed');
  return {
    novelId,
    ok:false,
    status,
    error:code,
    message:status < 500 ? message : 'library file operation failed',
    retryAfterSeconds:Math.max(0, Number(error && error.retryAfterSeconds) || 0)
  };
}

function getTrashSessionContext(req, { sessionStore, accountService } = {}) {
  const session = getRequestSession(req, sessionStore);
  if (!session) return { ok:false, reason:'session_required' };
  if (session.kind === OWNER_SESSION_KIND) return { ok:true, owner:true, trashPermanentDeleteAllowed:true, session, libraryAccess:{ mode:'all', folders:[] }, mutationAccess:{ moveFolders:['*'], deleteFolders:['*'] } };
  if (session.kind !== USER_SESSION_KIND || !accountService) return { ok:false, reason:'user_session_required' };
  if (!hasLibraryManagementPermission(session, accountService)) return { ok:false, session, reason:'subadmin_permission_required' };
  const libraryAccess = typeof accountService.getUserLibraryAccess === 'function'
    ? accountService.getUserLibraryAccess(session.userId)
    : (session.libraryAccess || { mode:'none', folders:[] });
  const mutationAccess = typeof accountService.getUserFolderMutationAccess === 'function'
    ? accountService.getUserFolderMutationAccess(session.userId)
    : { moveFolders:[], deleteFolders:[] };
  const trashPermanentDeleteAllowed = hasSubAdminCapability(session, accountService, 'trashPermanentDelete');
  const hasMutationPermission = (mutationAccess.moveFolders || []).length > 0 || (mutationAccess.deleteFolders || []).length > 0;
  return { ok:trashPermanentDeleteAllowed || hasMutationPermission, owner:false, trashPermanentDeleteAllowed, session, libraryAccess, mutationAccess, reason:trashPermanentDeleteAllowed || hasMutationPermission ? '' : 'trash_file_permission_required' };
}

function trashItemPermissionPath(item) {
  return normalizeFolderAclPath(item && (item.permissionPath || item.originalCategoryPath) || '');
}

function trashSelectionRevision(items = []) {
  const hash = crypto.createHash('sha256');
  for (const item of Array.isArray(items) ? items : []) hash.update(String(item?.id || '')).update('\0');
  return hash.digest('hex').slice(0, 24);
}

function canAccessTrashItem(context, item) {
  if (!context?.ok) return false;
  if (context.owner) return true;
  const permissionPath = trashItemPermissionPath(item);
  if (!permissionPath) return context.libraryAccess?.mode === 'all';
  if (!isLibraryRelativePathAllowed(context.libraryAccess || { mode:'none', folders:[] }, permissionPath)) return false;
  if (context.trashPermanentDeleteAllowed) return true;
  return isFolderPermissionAllowed(context.mutationAccess?.moveFolders, permissionPath)
    || isFolderPermissionAllowed(context.mutationAccess?.deleteFolders, permissionPath);
}

function requireTrashSession(options = {}) {
  return function trashSession(req, res, next) {
    const context = getTrashSessionContext(req, options);
    if (!context.ok) return sendFolderMutationDenied(res, context.reason || 'trash_access_denied');
    req.trashAuthorization = context;
    if (context.owner) req.ownerSession = context.session;
    else req.userSession = context.session;
    return next();
  };
}

function canPermanentlyDeleteTrash(context, accountService) {
  if (!context?.session) return false;
  if (context.owner || context.session.kind === OWNER_SESSION_KIND) return true;
  return hasSubAdminCapability(context.session, accountService, 'trashPermanentDelete');
}

function requireTrashPermanentDeleteSessionFactory(options = {}) {
  const { sessionStore, accountService } = options;
  return function trashPermanentDeleteSession(req, res, next) {
    const context = getTrashSessionContext(req, { sessionStore, accountService });
    if (!context.session) return res.status(401).json({ ok:false, error:'session_required', pass:TRASH_PERMANENT_DELETE_PASS });
    if (!canPermanentlyDeleteTrash(context, accountService)) {
      return res.status(403).json({ ok:false, error:'trash_permanent_delete_permission_required', pass:TRASH_PERMANENT_DELETE_PASS });
    }
    req.trashAuthorization = context;
    if (context.owner) req.ownerSession = context.session;
    else req.userSession = context.session;
    return next();
  };
}

function requireFileopsConfirmation(expectedAction, options = {}) {
  return (req, res, next) => {
    const actualAction = String(req.get('X-Confirm-Action') || '').trim();
    if (actualAction !== expectedAction) {
      return res.status(428).json({
        error: 'file operation confirmation required',
        expectedConfirmAction: expectedAction,
        pass: FILEOPS_CONFIRMATION_PASS
      });
    }
    const expectedConfirmText = typeof options.confirmText === 'function' ? options.confirmText(req) : options.confirmText;
    if (expectedConfirmText && (!req.body || req.body.confirmText !== expectedConfirmText)) {
      return res.status(428).json({
        error: 'file operation confirmation text required',
        expectedConfirmText,
        pass: FILEOPS_CONFIRMATION_PASS
      });
    }
    return next();
  };
}


function requireBulkJobSession(options = {}) {
  const { sessionStore } = options;
  return function bulkJobSession(req, res, next) {
    const session = getRequestSession(req, sessionStore);
    if (!session || ![OWNER_SESSION_KIND, USER_SESSION_KIND].includes(session.kind)) return sendFolderMutationDenied(res, 'user_session_required');
    req.bulkJobSession = session;
    if (session.kind === OWNER_SESSION_KIND) req.ownerSession = session;
    else req.userSession = session;
    next();
  };
}

function normalizeBulkJobExclusions(value) {
  const source = Array.isArray(value) ? value : [];
  return Array.from(new Set(source.map(item => String(item || '').trim()).filter(Boolean))).slice(0, 5000);
}

function createFileopsRouter({ fileopsService, requireSameOrigin, requireCsrf, requireOwnerSession = (_req, res) => res.status(403).json({ok:false,error:'owner_session_required'}), sessionStore = null, accountService = null, auditLogService = null } = {}) {
  if (!fileopsService) throw new Error('fileopsService is required');
  if (typeof requireSameOrigin !== 'function') throw new Error('requireSameOrigin middleware is required');
  if (typeof requireCsrf !== 'function') throw new Error('requireCsrf middleware is required');
  if (typeof requireOwnerSession !== 'function') throw new Error('requireOwnerSession middleware is required');

  const router = createAsyncSafeRouter();
  router.use(require('../middleware/feature-permissions').createFeaturePermissionGate({sessionStore,accountService}));
  
  const requireFolderRenameSession = requireFolderMutationSession('rename', { sessionStore, accountService, requireOwnerSession });
  const requireNovelRenameSession = requireItemMutationSession('rename', 'novel', { sessionStore, accountService, requireOwnerSession, fileopsService });
  const requireEpisodeRenameSession = requireItemMutationSession('rename', 'episode', { sessionStore, accountService, requireOwnerSession, fileopsService });
  const requireFolderMoveSession = requireFolderMutationSession('move', { sessionStore, accountService, requireOwnerSession });
  const requireFolderDeleteSession = requireFolderMutationSession('delete', { sessionStore, accountService, requireOwnerSession });
  const requireNovelMoveSession = requireItemMutationSession('move', 'novel', { sessionStore, accountService, requireOwnerSession, fileopsService });
  const requireNovelDeleteSession = requireItemMutationSession('delete', 'novel', { sessionStore, accountService, requireOwnerSession, fileopsService });
  const requireEpisodeMoveSession = requireItemMutationSession('move', 'episode', { sessionStore, accountService, requireOwnerSession, fileopsService });
  const requireEpisodeDeleteSession = requireItemMutationSession('delete', 'episode', { sessionStore, accountService, requireOwnerSession, fileopsService });
  const requireBatchNovelMoveSession = requireBatchMutationSession('move', { sessionStore, accountService, requireOwnerSession, fileopsService });
  const requireBatchNovelDeleteSession = requireBatchMutationSession('delete', { sessionStore, accountService, requireOwnerSession, fileopsService });
  const requireBulkJobReadSession = requireBulkJobSession({ sessionStore });
  const requireTrashAccessSession = requireTrashSession({ sessionStore, accountService });
  const requireTrashPermanentDeleteSession = requireTrashPermanentDeleteSessionFactory({ sessionStore, accountService });

  async function assertTrashMutationAccess(req,trashId,permanent = false) {
    const context = getTrashSessionContext(req,{ sessionStore,accountService });
    if (!context.ok || permanent && !canPermanentlyDeleteTrash(context,accountService)) throw createBatchRequestError('trash permission denied','TRASH_PERMISSION_REVOKED',403);
    const listed = typeof fileopsService.getTrashEntriesByIds === 'function' ? await fileopsService.getTrashEntriesByIds([trashId]) : await fileopsService.listTrashEntries();
    const item = (listed.items || []).find(value => String(value.id) === String(trashId));
    if (!item || !canAccessTrashItem(context,item)) throw createBatchRequestError('trash entry inaccessible','TRASH_SCOPE_FORBIDDEN',403);
  }

  const trashPageSnapshotCache = new Map();
  const TRASH_PAGE_SNAPSHOT_CACHE_MAX = 12;

  function trashAccessSnapshotKey(context = {}) {
    const session = context.session || {};
    const libraryAccess = context.libraryAccess || { mode:'none', folders:[] };
    const mutationAccess = context.mutationAccess || { moveFolders:[], deleteFolders:[] };
    return JSON.stringify({
      owner:!!context.owner,
      permanent:!!context.trashPermanentDeleteAllowed,
      session:`${String(session.kind || '')}:${String(session.userId || session.username || '')}`,
      library:{ mode:String(libraryAccess.mode || 'none'), folders:(Array.isArray(libraryAccess.folders) ? libraryAccess.folders : []).map(String).sort() },
      move:(Array.isArray(mutationAccess.moveFolders) ? mutationAccess.moveFolders : []).map(String).sort(),
      delete:(Array.isArray(mutationAccess.deleteFolders) ? mutationAccess.deleteFolders : []).map(String).sort()
    });
  }

  function getTrashPageSnapshotCache(key) {
    const hit = trashPageSnapshotCache.get(key);
    if (!hit) return null;
    trashPageSnapshotCache.delete(key);
    trashPageSnapshotCache.set(key, hit);
    return hit;
  }

  function setTrashPageSnapshotCache(key, value) {
    if (!key || !value) return;
    if (trashPageSnapshotCache.has(key)) trashPageSnapshotCache.delete(key);
    trashPageSnapshotCache.set(key, value);
    while (trashPageSnapshotCache.size > TRASH_PAGE_SNAPSHOT_CACHE_MAX) {
      const oldest = trashPageSnapshotCache.keys().next().value;
      if (!oldest) break;
      trashPageSnapshotCache.delete(oldest);
    }
  }

  async function getTrashPageSnapshot(context, query, sort) {
    const revisionInfo = typeof fileopsService.getTrashRevision === 'function'
      ? await fileopsService.getTrashRevision()
      : { revision:0 };
    const cacheKey = crypto.createHash('sha256').update(JSON.stringify({
      pass:TRASH_PAGE_SNAPSHOT_CACHE_PASS,
      revision:Math.max(0, Number(revisionInfo && revisionInfo.revision) || 0),
      access:trashAccessSnapshotKey(context),
      query,
      sort
    })).digest('hex');
    const cached = getTrashPageSnapshotCache(cacheKey);
    if (cached) return { ...cached, cacheHit:true };
    const listed = await fileopsService.listTrashEntries();
    let visible = (listed.items || []).filter(item => canAccessTrashItem(context, item));
    if (query) visible = visible.filter(item => `${item.title || ''} ${item.originalRelativePath || ''}`.toLocaleLowerCase('ko-KR').includes(query));
    if (sort === 'deleted_asc') visible.sort((a,b)=>Number(a.deletedAt||0)-Number(b.deletedAt||0));
    else if (sort === 'title') visible.sort((a,b)=>String(a.title||a.originalRelativePath||'').localeCompare(String(b.title||b.originalRelativePath||''),'ko-KR'));
    else if (sort === 'path') visible.sort((a,b)=>String(a.originalRelativePath||'').localeCompare(String(b.originalRelativePath||''),'ko-KR'));
    else visible.sort((a,b)=>Number(b.deletedAt||0)-Number(a.deletedAt||0));
    const value = {
      visible,
      selectionRevision:trashSelectionRevision(visible),
      listedPass:listed.pass,
      storeRevision:Math.max(0, Number(revisionInfo && revisionInfo.revision) || 0),
      createdAt:Date.now()
    };
    setTrashPageSnapshotCache(cacheKey, value);
    return { ...value, cacheHit:false };
  }

  function wrap(handler, audit = null) {
    return async (req, res) => {
      const controller = new AbortController();
      const abortRequest = () => {
        if (res.writableEnded) return;
        controller.abort(Object.assign(new Error('file mutation request was cancelled'), { code:'FILEOPS_REQUEST_ABORTED', statusCode:499, pass:FILEOPS_REQUEST_ABORT_PASS }));
      };
      req.fileopsSignal = controller.signal;
      req.once?.('aborted', abortRequest);
      res.once?.('close', abortRequest);
      try {
        const result = await handler(req);
        if (audit && result && result.skipped !== true) {
          const descriptor = typeof audit === 'function' ? audit(req, result) : audit;
          if (descriptor && descriptor.type) appendFileMutationAudit(auditLogService, req, descriptor.type, descriptor.target || {}, descriptor.details || {});
        }
        return res.json(result);
      } catch (error) {
        console.error(error);
        if (audit) {
          const descriptor = typeof audit === 'function' ? audit(req, null, error) : audit;
          if (descriptor && descriptor.type) appendFileMutationAudit(auditLogService, req, `${descriptor.type}.failed`, descriptor.target || {}, {
            ...(descriptor.details || {}),
            errorCode:String(error && error.code || 'FILE_OPERATION_FAILED'),
            statusCode:Number(error && (error.statusCode || error.status)) || 500
          });
        }
        return fileopsService.sendFsError(res, error);
      } finally {
        req.removeListener?.('aborted', abortRequest);
        res.removeListener?.('close', abortRequest);
      }
    };
  }

  function renameAuthority(req, type) {
    return async () => {
      const session=getRequestSession(req,sessionStore);
      if(session?.kind==='owner'||req.ownerSession?.kind==='owner')return;
      if(!hasLibraryManagementPermission(session,accountService,type==='folder'?'folderRename':'fileRename'))throw Object.assign(new Error('subadmin_permission_required'),{statusCode:403});
      const paths=await fileopsService.getRenamePermissionPaths({...req.body,type,novelId:req.params.novelId,episodeId:req.params.episodeId});
      if(!hasLibraryManagementPermission(session,accountService,type==='folder'?'folderRename':'fileRename'))throw Object.assign(new Error('subadmin_permission_required'),{statusCode:403});
      const access=accountService.getUserLibraryAccess(session.userId), mutation=accountService.getUserFolderMutationAccess(session.userId);
      if(!isFolderPermissionAllowed(mutation.moveFolders,paths.source)||!isSourceInsideLibraryAccess(access,paths.source)||!isMoveTargetAllowed(access,paths.target))throw Object.assign(new Error('rename_folder_not_allowed'),{statusCode:403});
    };
  }

  router.patch('/folders/rename', requireFolderRenameSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.rename), wrap((req) => {
    return fileopsService.renameFolder({
      categoryPath: req.body && req.body.categoryPath,
      newName: req.body && req.body.newName,
      authorize:renameAuthority(req,'folder'),
      signal:req.fileopsSignal
    });
  }, (req, result) => ({ type:'library.folder.rename', target:{ categoryPath:req.body && req.body.categoryPath }, details:{ newName:req.body && req.body.newName, result } })));

  router.patch('/novels/:novelId/rename', requireNovelRenameSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.rename), wrap((req) => {
    return fileopsService.renameNovel({
      novelId: req.params.novelId,
      title: req.body && req.body.title,
      authorize:renameAuthority(req,'novel'),
      signal:req.fileopsSignal
    });
  }, (req, result) => ({ type:'library.novel.rename', target:{ novelId:req.params.novelId }, details:{ title:req.body && req.body.title, result } })));

  router.delete('/novels/:novelId', requireNovelDeleteSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.delete, { confirmText: 'DELETE' }), wrap((req) => {
    return fileopsService.deleteNovel({ novelId:req.params.novelId, authorizedPermissionPath:req.folderMutationAuthorization?.sourcePermissionPath, signal:req.fileopsSignal });
  }, (req, result) => ({ type:'library.novel.delete', target:{ novelId:req.params.novelId }, details:{ ...(req.folderMutationAuthorization || {}), result } })));

  router.patch('/novels/:novelId/move', requireNovelMoveSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.move), wrap((req) => {
    return fileopsService.moveNovel({
      novelId:req.params.novelId,
      targetCategoryPath:req.body && typeof req.body.targetCategoryPath === 'string' ? req.body.targetCategoryPath : '',
      authorizedPermissionPath:req.folderMutationAuthorization?.sourcePermissionPath,
      signal:req.fileopsSignal
    });
  }, (req, result) => ({ type:'library.novel.move', target:{ novelId:req.params.novelId }, details:{ ...(req.folderMutationAuthorization || {}), targetCategoryPath:req.body && req.body.targetCategoryPath || '', result } })));

  router.post('/novels/batch/move', requireBatchNovelMoveSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.move), wrap(async (req) => {
    const items = normalizeBatchItems(req.body, 'move');
    const results = [];
    try {
      for (const item of items) {
        if (req.fileopsSignal?.aborted) throw createBatchRequestError('file mutation request was cancelled', 'FILEOPS_REQUEST_ABORTED', 499);
        let authorization;
        try {
          const fresh = authorizationContextForRecoveredJob(bulkSelectionAuthKey(req.userSession || req.ownerSession),req.batchMutationAuthorization.action);
          if (!fresh) throw createBatchRequestError('file mutation permission revoked','FILEOPS_PERMISSION_REVOKED',403);
          req.batchMutationAuthorization = fresh.context;
          authorization = await authorizeBatchNovelItem(req, item, { fileopsService });
        } catch (error) {
          const failed = batchMutationErrorResult(item.novelId, error);
          results.push(failed);
          appendFileMutationAudit(auditLogService, req, 'library.novel.move.failed', { novelId:item.novelId }, { targetCategoryPath:item.targetCategoryPath || '', ...failed });
          continue;
        }
        if (!authorization.ok) {
          const failed = { novelId:item.novelId, ok:false, status:authorization.status || 403, error:'folder_mutation_access_denied', reason:authorization.reason || 'permission_denied' };
          results.push(failed);
          appendFileMutationAudit(auditLogService, req, 'library.novel.move.failed', { novelId:item.novelId }, { targetCategoryPath:item.targetCategoryPath || '', ...failed });
          continue;
        }
        try {
          const result = await fileopsService.moveNovel({
            novelId:item.novelId,
            targetCategoryPath:item.targetCategoryPath || '',
            authorizedPermissionPath:authorization.authorizedPermissionPath,
            signal:req.fileopsSignal,
            deferCatalogRefresh:true
          });
          const succeeded = { novelId:item.novelId, ok:true, skipped:result?.skipped === true, result };
          results.push(succeeded);
          appendFileMutationAudit(auditLogService, req, 'library.novel.move', { novelId:item.novelId }, { sourcePermissionPath:authorization.authorizedPermissionPath || '', targetCategoryPath:item.targetCategoryPath || '', result });
        } catch (error) {
          const failed = batchMutationErrorResult(item.novelId, error);
          results.push(failed);
          appendFileMutationAudit(auditLogService, req, 'library.novel.move.failed', { novelId:item.novelId }, { sourcePermissionPath:authorization.authorizedPermissionPath || '', targetCategoryPath:item.targetCategoryPath || '', ...failed });
        }
      }
    } finally {
      fileopsService.flushDeferredCatalogRefresh?.('batch-move');
    }
    const successCount = results.filter(item => item.ok && !item.skipped).length;
    const skippedCount = results.filter(item => item.ok && item.skipped).length;
    const failureCount = results.length - successCount - skippedCount;
    return { ok:failureCount === 0, action:'move', successCount, skippedCount, failureCount, results, pass:FILEOPS_BATCH_MUTATION_PASS };
  }));

  router.post('/novels/batch/delete', requireBatchNovelDeleteSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.delete, { confirmText:'DELETE' }), wrap(async (req) => {
    const items = normalizeBatchItems(req.body, 'delete');
    const results = [];
    try {
      for (const item of items) {
        if (req.fileopsSignal?.aborted) throw createBatchRequestError('file mutation request was cancelled', 'FILEOPS_REQUEST_ABORTED', 499);
        let authorization;
        try {
          const fresh = authorizationContextForRecoveredJob(bulkSelectionAuthKey(req.userSession || req.ownerSession),req.batchMutationAuthorization.action);
          if (!fresh) throw createBatchRequestError('file mutation permission revoked','FILEOPS_PERMISSION_REVOKED',403);
          req.batchMutationAuthorization = fresh.context;
          authorization = await authorizeBatchNovelItem(req, item, { fileopsService });
        } catch (error) {
          const failed = batchMutationErrorResult(item.novelId, error);
          results.push(failed);
          appendFileMutationAudit(auditLogService, req, 'library.novel.delete.failed', { novelId:item.novelId }, failed);
          continue;
        }
        if (!authorization.ok) {
          const failed = { novelId:item.novelId, ok:false, status:authorization.status || 403, error:'folder_mutation_access_denied', reason:authorization.reason || 'permission_denied' };
          results.push(failed);
          appendFileMutationAudit(auditLogService, req, 'library.novel.delete.failed', { novelId:item.novelId }, failed);
          continue;
        }
        try {
          const result = await fileopsService.deleteNovel({ novelId:item.novelId, authorizedPermissionPath:authorization.authorizedPermissionPath, signal:req.fileopsSignal, deferCatalogRefresh:true });
          const succeeded = { novelId:item.novelId, ok:true, skipped:result?.skipped === true, result };
          results.push(succeeded);
          appendFileMutationAudit(auditLogService, req, 'library.novel.delete', { novelId:item.novelId }, { sourcePermissionPath:authorization.authorizedPermissionPath || '', result });
        } catch (error) {
          const failed = batchMutationErrorResult(item.novelId, error);
          results.push(failed);
          appendFileMutationAudit(auditLogService, req, 'library.novel.delete.failed', { novelId:item.novelId }, { sourcePermissionPath:authorization.authorizedPermissionPath || '', ...failed });
        }
      }
    } finally {
      fileopsService.flushDeferredCatalogRefresh?.('batch-delete');
    }
    const successCount = results.filter(item => item.ok && !item.skipped).length;
    const skippedCount = results.filter(item => item.ok && item.skipped).length;
    const failureCount = results.length - successCount - skippedCount;
    return { ok:failureCount === 0, action:'delete', successCount, skippedCount, failureCount, results, pass:FILEOPS_BATCH_MUTATION_PASS };
  }));


  function authorizationContextForRecoveredJob(authKey, action) {
    const [kind, ...rest] = String(authKey || '').split(':');
    const userId = rest.join(':');
    if (kind === OWNER_SESSION_KIND) {
      return {
        context:{ action, owner:true, session:{ kind:OWNER_SESSION_KIND, userId:userId || 'owner', username:userId || 'owner', role:'owner' }, libraryAccess:{ mode:'all', folders:[] }, mutationAccess:{ moveFolders:['*'], deleteFolders:['*'] } },
        auditReq:{ ownerSession:{ kind:OWNER_SESSION_KIND, userId:userId || 'owner', username:userId || 'owner', role:'owner' }, userSession:null }
      };
    }
    if (kind !== USER_SESSION_KIND || !accountService || !userId) return null;
    const snapshot = typeof accountService.getUserAccessSnapshot === 'function' ? accountService.getUserAccessSnapshot(userId) : null;
    const user = typeof accountService.getUserAccessSnapshot === 'function' ? (snapshot ? { ...snapshot,id:snapshot.userId || userId } : null) : (typeof accountService.listUsers === 'function' ? accountService.listUsers().find(item => item.id === userId || item.username === userId) : null);
    if (!user || user.enabled === false || !hasLibraryManagementPermission({ kind:USER_SESSION_KIND,userId:user.id },accountService,action==='move'?'fileMove':'fileDelete')) return null;
    const libraryAccess = snapshot?.libraryAccess || (typeof accountService.getUserLibraryAccess === 'function' ? accountService.getUserLibraryAccess(user.id) : (user.libraryAccess || { mode:'none', folders:[] }));
    const mutationAccess = snapshot?.folderMutationAccess || (typeof accountService.getUserFolderMutationAccess === 'function' ? accountService.getUserFolderMutationAccess(user.id) : { moveFolders:[], deleteFolders:[] });
    const session = { kind:USER_SESSION_KIND, userId:user.id, username:user.username || user.id, role:'reader', libraryAccess };
    return { context:{ action, owner:false, session, libraryAccess, mutationAccess }, auditReq:{ userSession:session, ownerSession:null } };
  }

  function createSelectionJobRunner({ authKey, action, selection, excludedIds = null, targetCategoryPath = '', watchNovelId = '', authorizationContext, auditReq, recovered = false }) {
    return async (jobState, update, signal) => {
      const authReq = { batchMutationAuthorization:authorizationContext };
      const ids = Array.isArray(selection?.ids) ? selection.ids : [];
      const excluded = excludedIds instanceof Set ? excludedIds : new Set(normalizeBulkJobExclusions(excludedIds));
      const startIndex = Math.max(0, Math.min(ids.length, Number(jobState.cursor) || 0));
      let lastCheckpointCompleted = Math.max(0, Number(jobState.completed) || 0);
      try {
        for (let index = startIndex; index < ids.length; index += 1) {
          if (signal.aborted || jobState.cancelRequested) break;
          jobState.cursor = index + 1;
          const novelId = ids[index];
          if (excluded.has(novelId)) continue;
          const item = { novelId, ...(action === 'move' ? { targetCategoryPath } : {}) };
          let result = null;
          try {
            const fresh = authorizationContextForRecoveredJob(authKey, action);
            if (!fresh) throw createBatchRequestError('file mutation permission revoked','FILEOPS_PERMISSION_REVOKED',403);
            authReq.batchMutationAuthorization = fresh.context;
            const episodeSource = selection.metadata?.source === 'metadata-filter' ? selection.metadata?.episodeTargets?.[novelId] : null;
            const authorization = await authorizeBatchNovelItem(authReq, item, { fileopsService:episodeSource ? { getMutationPermissionPath:async () => episodeSource.permissionPath } : fileopsService });
            if (!authorization.ok) {
              result = { novelId, ok:false, status:authorization.status || 403, error:'folder_mutation_access_denied', reason:authorization.reason || 'permission_denied' };
            } else if (action === 'move') {
              const moved = await require('../services/file-operation-authority').withFileOperationAuthority(()=>!!authorizationContextForRecoveredJob(authKey,action),async()=>episodeSource
                ? await fileopsService.moveMetadataEpisodeFile({ source:episodeSource,targetCategoryPath,authorizedPermissionPath:authorization.authorizedPermissionPath,signal })
                : await fileopsService.moveNovel({ novelId, targetCategoryPath, authorizedPermissionPath:authorization.authorizedPermissionPath, signal, deferCatalogRefresh:true }));
              result = { novelId, ok:true, skipped:moved?.skipped === true };
              appendFileMutationAudit(auditLogService, auditReq, 'library.novel.move', { novelId }, { sourcePermissionPath:authorization.authorizedPermissionPath || '', targetCategoryPath, result:moved, recovered, pass:FILEOPS_SELECTION_JOB_PASS });
            } else {
              const deleted = await require('../services/file-operation-authority').withFileOperationAuthority(()=>!!authorizationContextForRecoveredJob(authKey,action),()=>fileopsService.deleteNovel({ novelId, authorizedPermissionPath:authorization.authorizedPermissionPath, signal, deferCatalogRefresh:true }));
              result = { novelId, ok:true, skipped:deleted?.skipped === true };
              appendFileMutationAudit(auditLogService, auditReq, 'library.novel.delete', { novelId }, { sourcePermissionPath:authorization.authorizedPermissionPath || '', result:deleted, recovered, pass:FILEOPS_SELECTION_JOB_PASS });
            }
          } catch (error) {
            if (signal.aborted) break;
            result = batchMutationErrorResult(novelId, error);
            if (recovered && result.status === 404) result = { novelId, ok:true, skipped:true, recovered:true, reason:'already_applied_or_missing_after_restart' };
          }
          if (!result) continue;
          jobState.completed += 1;
          if (result.ok && result.skipped) jobState.skipped += 1;
          else if (result.ok) jobState.succeeded += 1;
          else {
            jobState.failed += 1;
            await addBulkJobFailure(jobState, result);
            appendFileMutationAudit(auditLogService, auditReq, `library.novel.${action}.failed`, { novelId }, { ...result, recovered, pass:FILEOPS_SELECTION_JOB_PASS });
          }
          if (watchNovelId && novelId === watchNovelId && result.ok && !result.skipped) jobState.watchAffected = true;
          if (jobState.completed - lastCheckpointCompleted >= 5 || jobState.completed === jobState.total) {
            lastCheckpointCompleted = jobState.completed;
            update({
              cursor:jobState.cursor,
              completed:jobState.completed,
              succeeded:jobState.succeeded,
              skipped:jobState.skipped,
              failed:jobState.failed,
              recentFailures:jobState.recentFailures,
              failureCount:jobState.failureCount,
              watchAffected:jobState.watchAffected,
              message:`${jobState.completed} / ${jobState.total} 처리 중${recovered ? ' · 재시작 복구' : ''}`
            });
          }
        }
        if (jobState.cursor !== startIndex && (jobState.completed !== lastCheckpointCompleted || jobState.cursor < ids.length || excluded.size)) {
          update({ cursor:jobState.cursor, completed:jobState.completed, succeeded:jobState.succeeded, skipped:jobState.skipped, failed:jobState.failed, recentFailures:jobState.recentFailures, failureCount:jobState.failureCount, watchAffected:jobState.watchAffected });
        }
      } finally {
        fileopsService.flushDeferredCatalogRefresh?.(`bulk-${action}`);
      }
    };
  }

  function resumeInterruptedBulkJobs() {
    const interrupted = listInterruptedBulkServerJobs();
    interrupted.forEach(job => {
      const selection = getBulkSelectionToken(job.selectionToken, job.authKey);
      const recoveredAuth = authorizationContextForRecoveredJob(job.authKey, job.action);
      if (!selection || !recoveredAuth) {
        resumeBulkServerJob(job.id, job.authKey, async () => { throw new Error(!selection ? '서버 재시작 후 선택 범위를 복구하지 못했습니다.' : '서버 재시작 후 현재 권한을 확인할 수 없습니다.'); });
        return;
      }
      const excluded = new Set(normalizeBulkJobExclusions(job.metadata?.excludedNovelIds));
      const targetCategoryPath = job.action === 'move' ? String(job.metadata?.targetCategoryPath || '') : '';
      const watchNovelId = String(job.metadata?.watchNovelId || '');
      resumeBulkServerJob(job.id, job.authKey, createSelectionJobRunner({ authKey:job.authKey, action:job.action, selection, excludedIds:excluded, targetCategoryPath, watchNovelId, authorizationContext:recoveredAuth.context, auditReq:recoveredAuth.auditReq, recovered:true }));
    });
  }

  async function startSelectionJob(req, action) {
    const session = req.userSession || req.ownerSession || req.bulkJobSession || null;
    const authKey = bulkSelectionAuthKey(session);
    const selectionToken = String(req.body && req.body.selectionToken || '').trim();
    const requestId=String(req.body?.requestId||'');
    const excluded = new Set(normalizeBulkJobExclusions(req.body && req.body.excludeNovelIds));
    const targetCategoryPath = action === 'move' && typeof req.body?.targetCategoryPath === 'string' ? req.body.targetCategoryPath : '';
    const watchNovelId = String(req.body && req.body.watchNovelId || '').trim();
    const jobMetadata = {
      targetCategoryPath:action === 'move' ? targetCategoryPath : '',
      excludedCount:excluded.size,
      excludedNovelIds:[...excluded],
      watchNovelId
    };
    const existing=findBulkRequestJob({requestId,authKey,selectionToken,action,metadata:jobMetadata});
    if(existing){await waitForBulkJobDurability(existing);return {ok:true,job:publicBulkServerJob(existing),reused:true,pass:FILEOPS_SELECTION_JOB_PASS};}
    const selection = getBulkSelectionToken(selectionToken, authKey);
    if (!selection) throw createBatchRequestError('selection token not found or expired', 'LIBRARY_SELECTION_TOKEN_NOT_FOUND', 404);
    let actionableCount = 0;
    for (const id of selection.ids) if (!excluded.has(id)) actionableCount += 1;
    if (!actionableCount) throw createBatchRequestError('selection contains no actionable novels', 'LIBRARY_SELECTION_EMPTY', 400);
    const authorizationContext = {
      ...(req.batchMutationAuthorization || {}),
      libraryAccess:req.batchMutationAuthorization?.libraryAccess ? { ...req.batchMutationAuthorization.libraryAccess, folders:[...(req.batchMutationAuthorization.libraryAccess.folders || [])] } : undefined,
      mutationAccess:req.batchMutationAuthorization?.mutationAccess ? {
        moveFolders:[...(req.batchMutationAuthorization.mutationAccess.moveFolders || [])],
        deleteFolders:[...(req.batchMutationAuthorization.mutationAccess.deleteFolders || [])]
      } : undefined
    };
    const auditReq = { userSession:req.userSession || null, ownerSession:req.ownerSession || null };
    const job = createBulkServerJob({
      requestId,authKey,
      selectionToken,
      action,
      total:actionableCount,
      metadata:jobMetadata,
      runner:createSelectionJobRunner({ authKey, action, selection, excludedIds:excluded, targetCategoryPath, watchNovelId, authorizationContext, auditReq, recovered:false })
    });
    const durable = await waitForBulkJobDurability(job);
    if (!durable?.ok) {
      throw createBatchRequestError('bulk job recovery journal could not be persisted; destructive job was not started', 'LIBRARY_BULK_JOURNAL_REQUIRED', 507);
    }
    return { ok:true, job:publicBulkServerJob(job), pass:FILEOPS_SELECTION_JOB_PASS, jobPass:LIBRARY_BULK_SERVER_JOB_PASS };
  }

  router.post('/novels/bulk-jobs/move', requireBatchNovelMoveSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.move), async (req, res) => {
    try { res.status(202).json(await startSelectionJob(req, 'move')); }
    catch (error) { fileopsService.sendFsError(res, error); }
  });

  router.post('/novels/bulk-jobs/delete', requireBatchNovelDeleteSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.delete, { confirmText:'DELETE' }), async (req, res) => {
    try { res.status(202).json(await startSelectionJob(req, 'delete')); }
    catch (error) { fileopsService.sendFsError(res, error); }
  });

  router.get('/novels/bulk-jobs', requireBulkJobReadSession, (req, res) => {
    const authKey = bulkSelectionAuthKey(req.bulkJobSession);
    const activeOnly = String(req.query?.status || '') === 'active';
    const jobs = listBulkServerJobs(authKey, { activeOnly, limit:req.query?.limit });
    return res.json({ ok:true, jobs:jobs.map(publicBulkServerJob), pass:FILEOPS_SELECTION_JOB_PASS });
  });

  router.get('/novels/bulk-jobs/by-request/:requestId',requireBulkJobReadSession,(req,res)=>{
    const job=getBulkJobByRequest(req.params.requestId,bulkSelectionAuthKey(req.bulkJobSession));
    if(!job)return res.status(404).json({ok:false,error:'library_bulk_job_not_found'});
    return res.json({ok:true,job:publicBulkServerJob(job),pass:FILEOPS_SELECTION_JOB_PASS});
  });

  router.get('/novels/bulk-jobs/:jobId/failures', requireBulkJobReadSession, async (req, res) => {
    const authKey = bulkSelectionAuthKey(req.bulkJobSession);
    const page = await pageBulkJobFailures(req.params.jobId, authKey, { offset:req.query?.offset, limit:req.query?.limit });
    if (!page) return res.status(404).json({ ok:false, error:'library_bulk_job_not_found' });
    return res.json({ ok:true, items:page.items, total:page.total, nextOffset:page.nextOffset, pass:page.pass });
  });

  router.get('/novels/bulk-jobs/:jobId/failures/download', requireBulkJobReadSession, async (req, res) => {
    const authKey = bulkSelectionAuthKey(req.bulkJobSession);
    const job = getBulkServerJob(req.params.jobId, authKey);
    if (!job) return res.status(404).json({ ok:false, error:'library_bulk_job_not_found' });
    const safeJobId = String(job.id || 'job').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 128) || 'job';
    res.status(200);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="txt-reader-bulk-failures-${safeJobId}.json"`);
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Bulk-Failure-Stream', 'v803-library-bulk-failure-stream-pass');
    try {
      const result = await streamBulkJobFailureReport(req.params.jobId, authKey, res);
      if (!result) {
        if (!res.headersSent) return res.status(404).json({ ok:false, error:'library_bulk_job_not_found' });
        return res.end();
      }
      if (!res.writableEnded) res.end();
    } catch (error) {
      if (!res.headersSent) return res.status(500).json({ ok:false, error:'library_bulk_failure_stream_failed' });
      res.destroy(error);
    }
  });

  router.post('/novels/bulk-jobs/:jobId/failure-selection', requireBulkJobReadSession, requireSameOrigin, requireCsrf, async (req, res) => {
    const authKey = bulkSelectionAuthKey(req.bulkJobSession);
    const job = getBulkServerJob(req.params.jobId, authKey);
    if (!job) return res.status(404).json({ ok:false, error:'library_bulk_job_not_found' });
    const ids = await collectBulkJobFailureNovelIds(job);
    if (!ids.length) return res.status(400).json({ ok:false, error:'library_bulk_job_has_no_failures' });
    const selection = createBulkSelectionToken({ authKey, ids, metadata:{ createdFrom:'bulk-job-failures', sourceJobId:job.id } });
    const durability = await waitForBulkSelectionDurability(selection);
    if (!durability?.ok) {
      const error = durability?.error || new Error('selection journal unavailable');
      error.code ||= 'LIBRARY_BULK_SELECTION_JOURNAL_UNAVAILABLE';
      error.statusCode ||= 503;
      throw error;
    }
    return res.status(201).json({ ok:true, selectionToken:selection.token, total:selection.total, expiresAt:new Date(selection.expiresAt).toISOString(), pass:FILEOPS_SELECTION_JOB_PASS });
  });

  router.get('/novels/bulk-jobs/:jobId', requireBulkJobReadSession, (req, res) => {
    const authKey = bulkSelectionAuthKey(req.bulkJobSession);
    const job = getBulkServerJob(req.params.jobId, authKey);
    if (!job) return res.status(404).json({ ok:false, error:'library_bulk_job_not_found' });
    return res.json({ ok:true, job:publicBulkServerJob(job), pass:FILEOPS_SELECTION_JOB_PASS });
  });

  router.post('/novels/bulk-jobs/:jobId/cancel', requireBulkJobReadSession, requireSameOrigin, requireCsrf, async (req, res) => {
    const authKey = bulkSelectionAuthKey(req.bulkJobSession);
    const job = cancelBulkServerJob(req.params.jobId, authKey);
    if (!job) return res.status(404).json({ ok:false, error:'library_bulk_job_not_found' });
    const durability = job.cancelDurabilityPromise ? await job.cancelDurabilityPromise : { ok:job.durabilityStatus === 'healthy' };
    if (!durability?.ok) {
      return res.status(503).json({ ok:false, error:'library_bulk_cancel_journal_failed', message:'취소 요청을 복구 저널에 저장하지 못했습니다.', job:publicBulkServerJob(job), pass:FILEOPS_SELECTION_JOB_PASS });
    }
    return res.json({ ok:true, job:publicBulkServerJob(job), pass:FILEOPS_SELECTION_JOB_PASS });
  });

  router.post('/novels/bulk-jobs/:jobId/retry-journal', requireBulkJobReadSession, requireSameOrigin, requireCsrf, async (req, res) => {
    if (!hasLibraryManagementPermission(req.bulkJobSession,accountService)) return sendFolderMutationDenied(res,'subadmin_permission_required');
    const authKey = bulkSelectionAuthKey(req.bulkJobSession);
    const job = await retryBulkJobDurability(req.params.jobId, authKey);
    if (!job) return res.status(404).json({ ok:false, error:'library_bulk_job_not_found' });
    return res.json({ ok:true, job:publicBulkServerJob(job), pass:FILEOPS_SELECTION_JOB_PASS });
  });

  router.patch('/episodes/:novelId/:episodeId/move', requireEpisodeMoveSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.move), wrap((req) => {
    return fileopsService.moveEpisode({
      novelId:req.params.novelId,
      episodeId:req.params.episodeId,
      targetCategoryPath:req.body && typeof req.body.targetCategoryPath === 'string' ? req.body.targetCategoryPath : '',
      authorizedPermissionPath:req.folderMutationAuthorization?.sourcePermissionPath,
      signal:req.fileopsSignal
    });
  }, (req, result) => ({ type:'library.episode.move', target:{ novelId:req.params.novelId, episodeId:req.params.episodeId }, details:{ ...(req.folderMutationAuthorization || {}), targetCategoryPath:req.body && req.body.targetCategoryPath || '', result } })));

  router.patch('/folders/move', requireFolderMoveSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.move), wrap(async (req) => {
    const categoryPath = req.body && req.body.categoryPath;
    const targetCategoryPath = req.body && typeof req.body.targetCategoryPath === 'string' ? req.body.targetCategoryPath : '';
    return fileopsService.moveFolder({ categoryPath, targetCategoryPath, signal:req.fileopsSignal });
  }, (req, result) => ({ type:'library.folder.move', target:{ categoryPath:req.body && req.body.categoryPath, targetCategoryPath:req.body && req.body.targetCategoryPath || '' }, details:{ ...(req.folderMutationAuthorization || {}), result } })));

  router.patch('/novels/:novelId/episodes/:episodeId/rename', requireEpisodeRenameSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.rename), wrap((req) => {
    return fileopsService.renameEpisode({ novelId:req.params.novelId, episodeId:req.params.episodeId, title:req.body && req.body.title, authorize:renameAuthority(req,'episode'), signal:req.fileopsSignal });
  }, (req, result) => ({ type:'library.episode.rename', target:{ novelId:req.params.novelId, episodeId:req.params.episodeId }, details:{ title:req.body && req.body.title, result } })));

  router.delete('/novels/:novelId/episodes/:episodeId', requireEpisodeDeleteSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.delete, { confirmText: 'DELETE' }), wrap((req) => {
    return fileopsService.deleteEpisode({ novelId:req.params.novelId, episodeId:req.params.episodeId, authorizedPermissionPath:req.folderMutationAuthorization?.sourcePermissionPath, signal:req.fileopsSignal });
  }, (req, result) => ({ type:'library.episode.delete', target:{ novelId:req.params.novelId, episodeId:req.params.episodeId }, details:{ ...(req.folderMutationAuthorization || {}), result } })));

  router.delete('/folders', requireFolderDeleteSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.delete, { confirmText: expectedFolderDeleteConfirmText }), wrap(async (req) => {
    const categoryPath = req.body && req.body.categoryPath;
    return fileopsService.deleteFolder({ categoryPath, signal:req.fileopsSignal });
  }, (req, result) => ({ type:'library.folder.delete', target:{ categoryPath:req.body && req.body.categoryPath }, details:{ ...(req.folderMutationAuthorization || {}), result } })));

  router.get('/trash', requireTrashAccessSession, wrap(async (req) => {
    const context = req.trashAuthorization;
    const query = String(req.query?.q || '').trim().toLocaleLowerCase('ko-KR').slice(0,160);
    const sort = String(req.query?.sort || 'deleted_desc');
    const offset = Math.max(0, Math.floor(Number(req.query?.offset) || 0));
    const limit = Math.max(20, Math.min(200, Math.floor(Number(req.query?.limit) || 80)));
    const snapshot = await getTrashPageSnapshot(context, query, sort);
    const visible = snapshot.visible;
    const items = visible.slice(offset, offset + limit);
    return {
      success:true,
      items,
      total:visible.length,
      offset,
      nextOffset:offset + items.length < visible.length ? offset + items.length : null,
      query,
      sort,
      revision:snapshot.selectionRevision,
      revisionPass:TRASH_SELECTION_REVISION_PASS,
      snapshotCachePass:TRASH_PAGE_SNAPSHOT_CACHE_PASS,
      snapshotCacheHit:snapshot.cacheHit,
      storeRevision:snapshot.storeRevision,
      pass:'v748-library-trash-page-search-pass'
    };
  }));

  router.get('/trash/usage', requireTrashAccessSession, wrap(async (req) => {
    const context = req.trashAuthorization;
    const requestedRaw = req.query?.id;
    const requested = new Set((Array.isArray(requestedRaw) ? requestedRaw : requestedRaw ? [requestedRaw] : []).map(value => String(value || '')).filter(Boolean));
    const listed = requested.size && typeof fileopsService.getTrashEntriesByIds === 'function'
      ? await fileopsService.getTrashEntriesByIds([...requested])
      : await fileopsService.listTrashEntries();
    const visible = (listed.items || []).filter(item => canAccessTrashItem(context, item) && (!requested.size || requested.has(String(item.id || ''))));
    return fileopsService.getTrashUsage(visible.map(item => item.id), { signal:req.fileopsSignal });
  }));

  router.patch('/trash/:trashId/restore', requireTrashAccessSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.restore, { confirmText:(req) => `RESTORE:${String(req.params?.trashId || '')}` }), wrap(async (req) => {
    const listed = typeof fileopsService.getTrashEntriesByIds === 'function'
      ? await fileopsService.getTrashEntriesByIds([req.params.trashId])
      : await fileopsService.listTrashEntries();
    const item = (listed.items || []).find(candidate => candidate.id === req.params.trashId);
    if (!item) {
      const error = Object.assign(new Error('trash entry not found'), { code:'LIBRARY_TRASH_ENTRY_NOT_FOUND', statusCode:404 });
      throw error;
    }
    if (!canAccessTrashItem(req.trashAuthorization, item)) {
      const error = Object.assign(new Error('trash restore permission denied'), { code:'LIBRARY_TRASH_RESTORE_FORBIDDEN', statusCode:403 });
      throw error;
    }
    await assertTrashMutationAccess(req,req.params.trashId);
    return fileopsService.restoreTrashEntry({ trashId:req.params.trashId, signal:req.fileopsSignal });
  }, (req, result) => ({ type:'library.trash.restore', target:{ trashId:req.params.trashId }, details:{ originalRelativePath:result?.originalRelativePath || '', result } })));

  router.post('/trash/batch/restore', requireTrashAccessSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.restore, { confirmText:'RESTORE' }), wrap(async (req) => {
    const ids = [...new Set((Array.isArray(req.body?.trashIds) ? req.body.trashIds : []).map(value => String(value || '').trim()).filter(Boolean))];
    if (!ids.length || ids.length > FILEOPS_BATCH_MAX_ITEMS) {
      const error = Object.assign(new Error('trashIds must contain 1-100 entries'), { code:'TRASH_RESTORE_BATCH_INVALID', statusCode:400, pass:TRASH_BATCH_RESTORE_PASS });
      throw error;
    }
    const context = req.trashAuthorization;
    const listed = typeof fileopsService.getTrashEntriesByIds === 'function'
      ? await fileopsService.getTrashEntriesByIds(ids)
      : await fileopsService.listTrashEntries();
    const itemById = new Map((listed.items || []).map(item => [String(item?.id || ''), item]));
    const results = [];
    try {
      for (const trashId of ids) {
        if (req.fileopsSignal?.aborted) throw createBatchRequestError('file mutation request was cancelled', 'FILEOPS_REQUEST_ABORTED', 499);
        try {
          const item = itemById.get(trashId) || null;
          if (!item) {
            results.push({ trashId, ok:false, status:404, error:'LIBRARY_TRASH_ENTRY_NOT_FOUND', message:'trash entry not found' });
            continue;
          }
          if (!canAccessTrashItem(context, item)) {
            results.push({ trashId, ok:false, status:403, error:'LIBRARY_TRASH_RESTORE_FORBIDDEN', message:'trash restore permission denied' });
            continue;
          }
          await assertTrashMutationAccess(req,trashId);
          const result = await fileopsService.restoreTrashEntry({ trashId, signal:req.fileopsSignal, deferCatalogRefresh:true });
          results.push({ trashId, ok:true, result });
          appendFileMutationAudit(auditLogService, req, 'library.trash.restore', { trashId }, { originalRelativePath:result?.originalRelativePath || '', result, batch:true, pass:TRASH_BATCH_RESTORE_PASS });
        } catch (error) {
          const status = Number(error?.statusCode || error?.status) || 500;
          const failed = { trashId, ok:false, status, error:String(error?.code || 'TRASH_RESTORE_FAILED'), message:status < 500 ? String(error?.message || 'trash restore failed') : 'library file operation failed' };
          results.push(failed);
          appendFileMutationAudit(auditLogService, req, 'library.trash.restore.failed', { trashId }, { ...failed, batch:true, pass:TRASH_BATCH_RESTORE_PASS });
        }
      }
    } finally {
      fileopsService.flushDeferredCatalogRefresh?.('trash-batch-restore');
    }
    const successCount = results.filter(item => item.ok).length;
    const failureCount = results.length - successCount;
    return { ok:failureCount === 0 && results.length === ids.length, action:'trash-restore', successCount, failureCount, requestedCount:ids.length, results, pass:TRASH_BATCH_RESTORE_PASS };
  }));

  router.delete('/trash/:trashId', requireTrashPermanentDeleteSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.trashPermanentDelete, { confirmText:(req) => `PERMANENT_DELETE:${String(req.params?.trashId || '')}` }), wrap(async (req) => {
    if (!canPermanentlyDeleteTrash(req.trashAuthorization, accountService)) {
      const error = Object.assign(new Error('trash permanent delete permission required'), { code:'TRASH_PERMANENT_DELETE_FORBIDDEN', statusCode:403, pass:TRASH_PERMANENT_DELETE_PASS });
      throw error;
    }
    await assertTrashMutationAccess(req,req.params.trashId,true);
    return fileopsService.permanentlyDeleteTrashEntry({ trashId:req.params.trashId, signal:req.fileopsSignal });
  }, (req, result) => ({ type:'library.trash.permanent-delete', target:{ trashId:req.params.trashId }, details:{ originalRelativePath:result?.originalRelativePath || '', result, pass:TRASH_PERMANENT_DELETE_PASS } })));

  router.post('/trash/batch/permanent-delete', requireTrashPermanentDeleteSession, requireSameOrigin, requireCsrf, requireFileopsConfirmation(FILEOPS_CONFIRM_ACTIONS.trashPermanentDelete, { confirmText:'PERMANENT_DELETE' }), wrap(async (req) => {
    const ids = [...new Set((Array.isArray(req.body?.trashIds) ? req.body.trashIds : []).map(value => String(value || '').trim()).filter(Boolean))];
    if (!ids.length || ids.length > FILEOPS_BATCH_MAX_ITEMS) {
      const error = Object.assign(new Error('trashIds must contain 1-100 entries'), { code:'TRASH_PERMANENT_DELETE_BATCH_INVALID', statusCode:400, pass:TRASH_PERMANENT_DELETE_PASS });
      throw error;
    }
    const context = req.trashAuthorization;
    const results = [];
    for (const trashId of ids) {
      if (req.fileopsSignal?.aborted) throw createBatchRequestError('file mutation request was cancelled', 'FILEOPS_REQUEST_ABORTED', 499);
      if (!hasSubAdminCapability(context.session, accountService, 'trashPermanentDelete') && !context.owner) {
        results.push({ trashId, ok:false, status:403, error:'trash_permanent_delete_permission_required' });
        break;
      }
      try {
        await assertTrashMutationAccess(req,trashId,true);
        const result = await fileopsService.permanentlyDeleteTrashEntry({ trashId, signal:req.fileopsSignal });
        results.push({ trashId, ok:true, result });
        appendFileMutationAudit(auditLogService, req, 'library.trash.permanent-delete', { trashId }, { originalRelativePath:result?.originalRelativePath || '', result, batch:true, pass:TRASH_PERMANENT_DELETE_PASS });
      } catch (error) {
        const status = Number(error?.statusCode || error?.status) || 500;
        const failed = { trashId, ok:false, status, error:String(error?.code || 'TRASH_PERMANENT_DELETE_FAILED'), message:status < 500 ? String(error?.message || 'trash permanent delete failed') : 'library file operation failed' };
        results.push(failed);
        appendFileMutationAudit(auditLogService, req, 'library.trash.permanent-delete.failed', { trashId }, { ...failed, batch:true, pass:TRASH_PERMANENT_DELETE_PASS });
      }
    }
    const successCount = results.filter(item => item.ok).length;
    const failureCount = results.length - successCount;
    return { ok:failureCount === 0 && results.length === ids.length, action:'trash-permanent-delete', successCount, failureCount, requestedCount:ids.length, results, pass:TRASH_PERMANENT_DELETE_PASS };
  }));

  setImmediate(resumeInterruptedBulkJobs);

  return router;
}

module.exports = {
  FILEOPS_CONFIRMATION_PASS,
  FILEOPS_CONFIRM_ACTIONS,
  FOLDER_MUTATION_ACCESS_PASS,
  FILEOPS_AUDIT_COMPLETENESS_PASS,
  FILEOPS_REQUEST_ABORT_PASS,
  FILEOPS_BATCH_MUTATION_PASS,
  FILEOPS_SELECTION_JOB_PASS,
  TRASH_PERMANENT_DELETE_PASS,
  TRASH_SELECTION_REVISION_PASS,
  TRASH_BATCH_RESTORE_PASS,
  TRASH_PAGE_SNAPSHOT_CACHE_PASS,
  FILEOPS_BATCH_MAX_ITEMS,
  requireFileopsConfirmation,
  requireFolderMutationSession,
  requireItemMutationSession,
  requireBatchMutationSession,
  authorizeBatchNovelItem,
  normalizeBatchItems,
  requireTrashSession,
  requireTrashPermanentDeleteSession:requireTrashPermanentDeleteSessionFactory,
  canAccessTrashItem,
  canPermanentlyDeleteTrash,
  createFileopsRouter
};
