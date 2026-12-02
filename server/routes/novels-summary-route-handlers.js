'use strict';
const path = require('path');
const { assertNovelAllowed } = require('../services/library-access-service');

function createNovelsSummaryRouteHandlers({setNoStore,getAuthorizedLibrary,getAuthorizedNovelForRead,getVariantPresentationAsync,getSharedStateForAuth,serializeShelfNovel,withUserTags,buildWeakEtag,sendConditionalJson,LIBRARY_SHELF_API_PASS,LIBRARY_VARIANT_PRESENTATION_PASS,NOVEL_EPISODE_SUMMARY_API_PASS,shelfText,mutationPermissionPathForFilePath,enrichReaderNovel,sendRouteError}) {
  return {
    meta:async (req, res) => {
      setNoStore(res);
      try {
        const ctx = await getAuthorizedLibrary(req, res);
        if (!ctx) return;
        const presentation = await getVariantPresentationAsync(ctx.filtered);
        const novel = presentation.byAlias.get(String(req.params.novelId || '')) || null;
        if (!novel) return res.status(404).json({ error:'Novel not found' });
        const shared = getSharedStateForAuth(ctx.auth);
        const readerNovel = enrichReaderNovel ? await enrichReaderNovel(novel) : novel;
        const body = { ok:true, pass:LIBRARY_SHELF_API_PASS, variantPresentationPass:LIBRARY_VARIANT_PRESENTATION_PASS, novel:serializeShelfNovel(withUserTags(readerNovel, shared)) };
        const etag = buildWeakEtag({ pass:LIBRARY_SHELF_API_PASS, novel:body.novel, signature:String(res.getHeader('X-Library-Signature') || '') });
        return sendConditionalJson(req, res, body, etag, 'X-Library-Shelf-Api', LIBRARY_SHELF_API_PASS);
      } catch (err) { sendRouteError(res, err); }
    },
    variants:async (req, res) => {
      setNoStore(res);
      try {
        const ctx = await getAuthorizedLibrary(req, res);
        if (!ctx) return;
        const presentation = await getVariantPresentationAsync(ctx.filtered);
        const novel = presentation.byAlias.get(String(req.params.novelId || '')) || null;
        if (!novel) return res.status(404).json({ error:'Novel not found' });
        const serialized = serializeShelfNovel(novel);
        const body = { ok:true, pass:LIBRARY_VARIANT_PRESENTATION_PASS, novelId:serialized.id, variantGroupId:serialized.variantGroupId, hiddenVariantCount:serialized.hiddenVariantCount, variants:serialized.variants };
        const etag = buildWeakEtag({ pass:LIBRARY_VARIANT_PRESENTATION_PASS, body, signature:String(res.getHeader('X-Library-Signature') || '') });
        return sendConditionalJson(req, res, body, etag, 'X-Library-Variant-Presentation', LIBRARY_VARIANT_PRESENTATION_PASS);
      } catch (err) { sendRouteError(res, err); }
    },
    episodes:async (req, res) => {
      setNoStore(res);
      try {
        const ctx = await getAuthorizedNovelForRead(req, res, req.params.novelId, { filterEpisodes:true });
        if (!ctx) return;
        const novel = ctx.novel;
        if (!novel) return res.status(404).json({ error:'Novel not found' });
        assertNovelAllowed(ctx.auth.access, novel);
        const episodes = (novel.episodes || []).map(e => ({ id:e.id, title:e.title, fileName:path.basename(e.path || '', '.txt'), mutationPermissionPath:shelfText(mutationPermissionPathForFilePath(e.path), 720) }));
        const body = { ok:true, pass:NOVEL_EPISODE_SUMMARY_API_PASS, novelId:novel.id, episodes };
        const etag = buildWeakEtag({ pass:NOVEL_EPISODE_SUMMARY_API_PASS, novelId:novel.id, episodes, signature:String(res.getHeader('X-Library-Signature') || '') });
        return sendConditionalJson(req, res, body, etag, 'X-Novel-Episode-Summary-Api', NOVEL_EPISODE_SUMMARY_API_PASS);
      } catch (err) { sendRouteError(res, err); }
    },
  };
}
module.exports={createNovelsSummaryRouteHandlers};
