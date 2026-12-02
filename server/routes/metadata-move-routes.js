'use strict';
const { isLibraryRelativePathAllowed } = require('../services/library-access-service');
const { authorizeBatchNovelItem } = require('./fileops-routes');
const { createSelection, authKeyFromSession, waitForSelectionDurability } = require('../services/library-bulk-selection-token-service');

const fail = (message, statusCode = 403) => Object.assign(new Error(message), { statusCode });
function normalizeFolder(value) {
  if (typeof value !== 'string' || value.length > 480) throw fail('Invalid folder path',400);
  const parts = value ? value.split('>').map(part => part.trim()) : [];
  if (parts.some(part => !part || part === '.' || part === '..' || /[\\/\x00-\x1f]/u.test(part) || part.startsWith('.'))) throw fail('Invalid folder path',400);
  return parts.join(' > ');
}
function registerMetadataMoveRoutes({ router, accountService, fileopsService, requireViewer, requireViewerLight, requireSameOrigin, requireCsrf, writeGuard, resolveScopedCollection, sendError, auditLogService }) {
  function moveError(res,error) {
    const status = error.code === 'EEXIST' || error.message === 'Target already exists' ? 409 : Number(error.statusCode || error.status);
    if ([400,403,404,409,507].includes(status)) return res.status(status).json({ ok:false,error:error.code || 'METADATA_MOVE_ERROR',message:error.message });
    return sendError(res,error);
  }
  function capability(ctx) {
    const owner = ctx.session?.kind === 'owner';
    const mutationAccess = owner ? { moveFolders:['*'] } : accountService.getUserFolderMutationAccess?.(ctx.session?.userId) || {};
    const canMove = !!fileopsService && (owner || ctx.session?.kind === 'user' && require('../services/feature-permissions').hasFeaturePermission(ctx.session,accountService,'fileMove')) && mutationAccess.moveFolders?.length > 0;
    return { canMove:!!canMove, owner, mutationAccess, accountKey:authKeyFromSession(ctx.session) };
  }
  function context(req) {
    const ctx = req.metadataContext, permission = capability(ctx);
    if (!permission.canMove) throw fail('파일 이동 권한이 없습니다.');
    return { ...ctx, ...permission, access:permission.owner ? {mode:'all',folders:[]} : accountService.getUserLibraryAccess?.(ctx.session.userId) || {mode:'none',folders:[]} };
  }
  const relative = value => value.split(' > ').join('/');
  const allowed = (ctx, value) => ctx.owner || isLibraryRelativePathAllowed(ctx.access,relative(value));
  function visible(ctx, value) {
    const rel = relative(value);
    return allowed(ctx,value) || (ctx.access?.folders || []).some(folder => String(folder).replace(/\\/g,'/').startsWith(rel + '/'));
  }
  router.get('/metadata/move-capability', requireViewerLight, (req,res) => {
    res.setHeader('Cache-Control','no-store');
    const { canMove, accountKey } = capability(req.metadataContext);
    res.json({ ok:true,canMove,canCreateFolder:require('../services/feature-permissions').hasFeaturePermission(req.metadataContext.session,accountService,'folderCreate'),accountKey });
  });
  router.get('/metadata/move-folders', requireViewerLight, async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    try {
      const ctx = context(req), categoryPath = normalizeFolder(req.query.categoryPath || '');
      if (categoryPath && !visible(ctx,categoryPath)) throw fail('대상 폴더 접근 권한이 없습니다.');
      const offset = Math.max(0,Math.min(1000000,Number(req.query.offset) || 0));
      const result = await fileopsService.listMoveFolders({ categoryPath,offset,visible:value => visible(ctx,value) });
      res.json({ ok:true,...result,categoryPath,canSelect:allowed(ctx,categoryPath),accountKey:ctx.accountKey });
    } catch (error) { moveError(res,error); }
  });
  router.post('/metadata/move-folders', requireSameOrigin, requireCsrf, writeGuard('metadata-create-folder',20), requireViewerLight, async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    try {
      const ctx = context(req), categoryPath = normalizeFolder(req.body?.categoryPath || '');
      if (!allowed(ctx,categoryPath)) throw fail('대상 폴더 접근 권한이 없습니다.');
      const result = await fileopsService.createMoveFolder({ categoryPath,name:req.body?.name });
      auditLogService?.appendEvent?.('library.folder.create',{ actor:{ kind:ctx.session.kind,userId:ctx.session.userId },target:result });
      res.status(201).json({ ok:true,...result,accountKey:ctx.accountKey });
    } catch (error) { moveError(res,error); }
  });
  router.post('/metadata/move-selection', requireSameOrigin, requireCsrf, writeGuard('metadata-move-selection',20), requireViewer, async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    try {
      const ctx = context(req), targetCategoryPath = normalizeFolder(req.body?.targetCategoryPath || '');
      if (!allowed(ctx,targetCategoryPath)) throw fail('대상 폴더 접근 권한이 없습니다.');
      // Validate the destination without creating it or scanning its contents.
      await fileopsService.listMoveFolders({ categoryPath:targetCategoryPath,limit:0,visible:() => true });
      const scope=req.body?.scope===undefined?'filtered':req.body.scope;
      const selected = await resolveScopedCollection(ctx,{...req.body,scope});
      const raw = new Map(ctx.filtered.map(item => [String(item.id),item]));
      const ids = new Set(), episodeTargets = {}; let skippedCount = 0;
      for (const work of selected.items) {
        const members = Array.isArray(work.variants) && work.variants.length ? work.variants : [work];
        for (const member of members) {
          const id = String(member.id || '');
          if (!raw.has(id) || ids.has(id)) continue;
          if (raw.get(id).isVirtualEpisodeGroup) {
            for (const episode of raw.get(id).episodes || []) {
              const episodeKey = 'episode:' + episode.id;
              if (ids.has(episodeKey)) continue;
              const source = await fileopsService.snapshotMetadataMoveFile(episode.path,id);
              const checked = await authorizeBatchNovelItem({ batchMutationAuthorization:{ action:'move',owner:ctx.owner,session:ctx.session,libraryAccess:ctx.access,mutationAccess:ctx.mutationAccess } },{ novelId:id,targetCategoryPath },{ fileopsService:{ getMutationPermissionPath:async () => source.permissionPath } });
              if (checked.ok) { ids.add(episodeKey); episodeTargets[episodeKey] = source; } else skippedCount++;
            }
            continue;
          }
          const authorization = await authorizeBatchNovelItem({ batchMutationAuthorization:{ action:'move',owner:ctx.owner,session:ctx.session,libraryAccess:ctx.access,mutationAccess:ctx.mutationAccess } },{ novelId:id,targetCategoryPath },{ fileopsService });
          if (authorization.ok) ids.add(id); else skippedCount++;
        }
      }
      const selection = ids.size ? createSelection({ authKey:ctx.accountKey,ids:[...ids],metadata:{ source:scope==='selected'?'metadata-selected':'metadata-filter',targetCategoryPath,episodeTargets } }) : null;
      if (selection && !(await waitForSelectionDurability(selection)).ok) throw fail('이동 목록 저장에 실패했습니다.',507);
      res.json({ ok:true,selectionToken:selection?.token || '',count:ids.size,workCount:selected.count,skippedCount,accountKey:ctx.accountKey });
    } catch (error) { moveError(res,error); }
  });
}
module.exports = { registerMetadataMoveRoutes, normalizeFolder };
