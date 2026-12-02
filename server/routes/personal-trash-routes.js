'use strict';
const { getUserLibraryAccessFromRequest, isLibraryRelativePathAllowed, isNovelAllowed } = require('../services/library-access-service');
const { getSelection, authKeyFromSession } = require('../services/library-bulk-selection-token-service');
const {sanitizeLibraryId}=require('../utils/library-identifiers');

function registerPersonalTrashRoutes({ router, service, sessionStore, accountService, getAuthorizedLibrary, getPresentation, aliases, requireSameOrigin, requireCsrf, setNoStore, checkApiWriteLimit }) {
  if (!service) return;
  const fail = (message, statusCode = 400) => Object.assign(new Error(message), {statusCode});
  function auth(req) {
    const value = getUserLibraryAccessFromRequest(req, {sessionStore, accountService});
    const current = accountService.getUserAccessSnapshot?.(value.session?.userId);
    if (!require('../services/feature-permissions').hasFeaturePermission(value.session,accountService,'personalTrash') || !value.ok || current?.enabled === false || value.access.mode === 'none' || value.access.mode === 'folders' && !value.access.folders.length) throw fail('Library access required.', value.session ? 403 : 401);
    return value;
  }
  const visible = (entry, access) => access.mode === 'all' || entry.paths.some(value => isLibraryRelativePathAllowed(access, value));
  const handle = operation => async (req, res) => {
    setNoStore(res);
    try { const current = auth(req); res.json({ok:true, ...await operation(req, current, res)}); }
    catch (error) { res.status(error.statusCode || 503).json({ok:false,error:'personal_trash_failed',message:error.statusCode ? error.message : 'Personal trash storage is unavailable.'}); }
  };
  router.get('/library/personal-trash', handle(async (req, current) => {
    const record = await service.read(current.session.userId);
    const query = String(req.query.query || '').trim().toLocaleLowerCase().slice(0, 240);
    const offset = Math.max(0, Math.floor(Number(req.query.offset) || 0));
    const limit = Math.max(1, Math.min(200, Math.floor(Number(req.query.limit) || 80)));
    const rows = record.items.filter(item => visible(item, current.access) && (!query || `${item.title} ${item.categoryPath}`.toLocaleLowerCase().includes(query)));
    const items = rows.slice().reverse().slice(offset, offset + limit).map(({id,title,categoryPath,deletedAt}) => ({id,title,categoryPath,deletedAt}));
    return {items,total:rows.length,nextOffset:offset + items.length < rows.length ? offset + items.length : null,revision:record.revision,personal:true};
  }));
  router.post('/library/personal-trash/hide', requireSameOrigin, requireCsrf, handle(async (req, current, res) => {
    if (!checkApiWriteLimit(req, 'personal-trash-hide', 30, 60000)) throw fail('Too many requests.', 429);
    const ctx = await getAuthorizedLibrary(req, res);
    const presentation = await getPresentation(ctx);
    const raw = new Map(ctx.filtered.map(novel => [String(novel.id), novel]));
    const body = req.body || {};
    let ids = body.novelIds;
    if (body.selectionToken) {
      const selection = getSelection(body.selectionToken, authKeyFromSession(current.session));
      if (!selection) throw fail('Selection expired or unavailable.',404);
      if (!Array.isArray(body.excludeNovelIds || []) || (body.excludeNovelIds || []).length > 5000) throw fail('Invalid exclusions.');
      const excluded = new Set(body.excludeNovelIds || []);
      ids = selection.ids.filter(id => !excluded.has(id));
    } else if (body.folderKey !== undefined) {
      if (typeof body.folderKey !== 'string' || !body.folderKey.trim() || body.folderKey.length > 1000) throw fail('Invalid folder.');
      const key = body.folderKey.split('>').map(value => value.trim()).filter(Boolean).join(' > ');
      ids = ctx.filtered.filter(novel => isNovelAllowed({mode:'folders',folders:[key.split(' > ').join('/')]},novel)).map(novel => String(novel.id));
    } else if (!Array.isArray(ids) || ids.length > 5000 || ids.some(id => typeof id !== 'string' || !id || sanitizeLibraryId(id)!==id)) throw fail('Invalid works.');
    const entries = [], seen = new Set(); let skippedCount=0;
    for (const id of ids) {
      const novel = presentation.byId.get(id) || presentation.byAlias.get(id);
      if (!novel) {if(body.selectionToken || body.folderKey !== undefined){skippedCount++;continue;}throw fail('Library access required.',403);}
      if (seen.has(String(novel.id))) continue;
      seen.add(String(novel.id));
      const members = [...new Set([String(novel.id), ...aliases(novel)])].filter(value => raw.has(value));
      if (!members.length) throw fail('Work unavailable.',409);
      entries.push({id:String(novel.id),novelIds:members,title:String(novel.title || novel.fileName || '').slice(0,500),categoryPath:String(novel.categoryPath || '').slice(0,1000),
        paths:members.flatMap(value => {const source=raw.get(value); return source.singlePath ? [source.singlePath] : (source.episodes || []).map(episode => episode.path).filter(Boolean);})});
    }
    const authorize = () => { const fresh=auth(req); return entries.every(entry => entry.novelIds.every(id => isNovelAllowed(fresh.access,raw.get(id)))); };
    const record = await service.hide(current.session.userId, entries, authorize);
    return {count:entries.length,skippedCount,revision:record.revision,personal:true};
  }));
  router.post('/library/personal-trash/restore', requireSameOrigin, requireCsrf, handle(async (req, current) => {
    if (!checkApiWriteLimit(req, 'personal-trash-restore', 60, 60000)) throw fail('Too many requests.',429);
    const ids=req.body?.ids;
    if (!Array.isArray(ids) || ids.length > 5000 || ids.some(value => typeof value !== 'string' || value.length > 200)) throw fail('Invalid trash entries.');
    const record=await service.read(current.session.userId), wanted=new Set(ids);
    const authorize=()=>record.items.filter(item=>wanted.has(item.id)).every(item=>visible(item,auth(req).access));
    const updated=await service.restore(current.session.userId,ids,authorize);
    return {revision:updated.revision,personal:true};
  }));
}
module.exports = { registerPersonalTrashRoutes };
