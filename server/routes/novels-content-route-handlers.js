'use strict';
const {normalizeChapterPattern}=require('../services/internal-chapter-parser');
const { createNovelsSummaryRouteHandlers } = require('./novels-summary-route-handlers');

const path = require('path');
const {sendComicDimensions}=require('./novels-comic-dimensions');
const {createNovelsImageRouteHandlers}=require('./novels-image-route-handlers');
const {readingWorkKey}=require('../services/work-reading-identity');
const { assertNovelAllowed, assertEpisodeAllowed } = require('../services/library-access-service');

const NOVELS_CONTENT_ROUTE_HANDLERS_PASS = 'v830-novels-content-route-handlers-pass';

function createNovelsContentRouteHandlers(deps = {}) {
  const {
    setNoStore,
    getAuthorizedLibrary,
    getAuthorizedNovelForRead,
    getVariantPresentation,
    getVariantPresentationAsync:providedGetVariantPresentationAsync,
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
    epubContentService,
    createRequestAbortContext,
    isSearchScanRequest,
    isFullSearchAllowedForAuth,
    accountService,
    sendFullSearchDenied,
    buildContentChunkEtag,
    CONTENT_CHUNK_CONDITIONAL_CACHE_PASS,
    isAbortError,
    sendRouteError
  } = deps;

  const getVariantPresentationAsync=typeof providedGetVariantPresentationAsync==='function'?providedGetVariantPresentationAsync:async filtered=>getVariantPresentation(filtered);

  async function enrichReaderNovel(novel) {
    if (!epubContentService?.isConvertedBookPath(novel.singlePath)) return novel;
    const { metadata, coverType } = await epubContentService.metadata(path.join(libraryPath, novel.singlePath));
    return { ...novel,
      title:novel.metadata ? novel.title : metadata.title || novel.title,
      author:novel.author || metadata.author,
      description:novel.description || metadata.description,
      sourceLanguage:novel.sourceLanguage || metadata.sourceLanguage,
      tags:novel.tags?.length ? novel.tags : metadata.tags,
      coverUrl:novel.coverUrl || (coverType ? `/api/novels/${encodeURIComponent(novel.id)}/epub-cover` : '')
    };
  }

  return {
    pass:NOVELS_CONTENT_ROUTE_HANDLERS_PASS,
    ...createNovelsSummaryRouteHandlers({setNoStore,getAuthorizedLibrary,getAuthorizedNovelForRead,getVariantPresentationAsync,getSharedStateForAuth,serializeShelfNovel,withUserTags,buildWeakEtag,sendConditionalJson,LIBRARY_SHELF_API_PASS,LIBRARY_VARIANT_PRESENTATION_PASS,NOVEL_EPISODE_SUMMARY_API_PASS,shelfText,mutationPermissionPathForFilePath,enrichReaderNovel,sendRouteError}),
    ...createNovelsImageRouteHandlers({setNoStore,getAuthorizedNovelForRead,libraryPath,epubContentService,illustratedBundleService,sendRouteError}),
    chapters:async (req,res)=>{
      setNoStore(res);const abortContext=createRequestAbortContext(req,res);
      try {
        const ctx=await getAuthorizedNovelForRead(req,res,req.params.novelId,{signal:abortContext.signal});
        if(!ctx)return;
        const novel=ctx.novel;if(!novel)return res.status(404).json({error:'Not found'});
        if(novel.isMultiFile)return res.status(400).json({error:'Use episode endpoint'});
        assertNovelAllowed(ctx.auth.access,novel);
        const prefs=contentService.parsePreprocessOptionsFromQuery(req.query);
        let chapterPattern;
        try {chapterPattern=normalizeChapterPattern(req.query.chapterPattern);}
        catch(error){return res.status(400).json({error:'invalid_chapter_pattern',message:error.message});}
        const index=await contentService.getInternalChapterIndexAsync(path.join(libraryPath,novel.singlePath),prefs,{signal:abortContext.signal,rebuild:req.query.rebuild==='1',chapterPattern});
        const body={...index,novelId:novel.id,workKey:readingWorkKey(novel)};
        return await sendConditionalContentJson(req,res,body,buildWeakEtag(body),'X-Chapter-Index-Conditional-Cache','v1000-chapter-index-conditional-cache');
      } catch(error){if(error.name==='AbortError' && abortContext.signal.aborted)return;sendRouteError(res,error);}
      finally {abortContext.cleanup();}
    },
    content:async (req, res) => {
      setNoStore(res);
      const abortContext=createRequestAbortContext(req,res);
      try {
        const ctx=await getAuthorizedNovelForRead(req,res,req.params.novelId,{signal:abortContext.signal});
        if (!ctx) return;
        const novel=ctx.novel;
        if (!novel) return res.status(404).json({ error:'Not found' });
        if (novel.isMultiFile) return res.status(400).json({ error:'Use episode endpoint' });
        assertNovelAllowed(ctx.auth.access, novel);
        const filePath=path.join(libraryPath,novel.singlePath);
        const preprocessOptions=contentService.parsePreprocessOptionsFromQuery(req.query);
        const preprocessSig=contentService.serializePreprocessOptions(preprocessOptions);
        let chunkIdx=parseInt(req.query.chunk,10)||1;
        const searchScan=isSearchScanRequest(req);
        const prefetch=!searchScan&&req.headers?.['x-reader-prefetch']==='1';
        if(!searchScan&&!prefetch) libraryService.touchLibrarySignaturePriority?.(filePath);
        if (searchScan && !isFullSearchAllowedForAuth(ctx.auth, accountService)) return sendFullSearchDenied(res);
        const converted = epubContentService?.isConvertedBookPath(filePath) ? await epubContentService.prepare(filePath) : null;
        const comic = illustratedBundleService?.isComicArchive?.(filePath) ? await illustratedBundleService.loadComic(filePath) : null;
        if(req.query.comicDimensions==='1')return await sendComicDimensions(req,res,comic,searchScan,illustratedBundleService,abortContext.signal);
        const chunkPayload = await contentService.getContentChunkAsync(converted?.bookPath || filePath, preprocessOptions, chunkIdx, { searchScan, priority:prefetch?'prefetch':undefined,signal:abortContext.signal, comicEntry:comic?.entry });
        if (searchScan) res.setHeader('X-Content-Search-Scan', 'v537-search-scan-content-load-mitigation-pass');
        chunkIdx = Math.max(1, Number(chunkPayload.currentChunk) || 1);
        const totalChunks = Math.max(1, Number(chunkPayload.totalChunks) || 1);
        const body = { title:converted ? undefined : novel.title, content:chunkPayload.content || '', currentChunk:chunkIdx, totalChunks, formatted:true, fileCharStart:chunkPayload.start,fileCharEnd:chunkPayload.end,contentHash:chunkPayload.textHash,preprocessSignature:preprocessSig, preprocessOptions, formatStats:chunkPayload.formatStats || {} };
        const illustrationService = converted ? epubContentService : illustratedBundleService?.isIllustratedBundle(filePath) ? illustratedBundleService : null;
        if ((comic || illustrationService) && !searchScan) {
          abortContext.signal.throwIfAborted();
          const srcBase = `/api/novels/${encodeURIComponent(novel.id)}/illustrations`;
          body.illustrations = comic ? await illustratedBundleService.comicPagesForChunk(comic, chunkPayload, srcBase,{signal:abortContext.signal,priority:prefetch?1:2})
            : await illustrationService.forChunk(converted || filePath, chunkPayload, contentService.formatNovelText, preprocessOptions, srcBase,{signal:abortContext.signal});
          body.illustrationVersion = comic?'v1200-comic-layout-dimensions-1':converted?'v1041-illustration-layout-dimensions-1':'v1210-illustration-layout-dimensions-2';
        }
        const etag = buildContentChunkEtag(body, ctx.auth, accountService, { novelId:req.params.novelId, episodeId:'', singleFile:true, chunkIndex:chunkIdx, totalChunks, fileStatSig:chunkPayload.statSig, fileTextHash:chunkPayload.textHash, preprocessSig });
        return await sendConditionalContentJson(req, res, body, etag, 'X-Content-Chunk-Conditional-Cache', CONTENT_CHUNK_CONDITIONAL_CACHE_PASS);
      } catch (err) {
        if (isAbortError(err) && abortContext.signal.aborted) return;
        sendRouteError(res, err);
      } finally { abortContext.cleanup(); }
    },
    episodeContent:async (req, res) => {
      setNoStore(res);
      const abortContext=createRequestAbortContext(req,res);
      try {
        const ctx=await getAuthorizedNovelForRead(req,res,req.params.novelId,{signal:abortContext.signal});
        if (!ctx) return;
        const novel=ctx.novel;
        if (!novel) return res.status(404).json({ error:'Novel not found' });
        const episode = (novel.episodes || []).find(e => e.id === req.params.episodeId);
        if (!episode) return res.status(404).json({ error:'Episode not found' });
        assertEpisodeAllowed(ctx.auth.access, novel, episode);
        const filePath=path.join(libraryPath,episode.path);
        const preprocessOptions=contentService.parsePreprocessOptionsFromQuery(req.query);
        const preprocessSig=contentService.serializePreprocessOptions(preprocessOptions);
        let chunkIdx=parseInt(req.query.chunk,10)||1;
        const searchScan=isSearchScanRequest(req);
        const prefetch=!searchScan&&req.headers?.['x-reader-prefetch']==='1';
        if(!searchScan&&!prefetch) libraryService.touchLibrarySignaturePriority?.(filePath);
        if (searchScan && !isFullSearchAllowedForAuth(ctx.auth, accountService)) return sendFullSearchDenied(res);
        const chunkPayload = await contentService.getContentChunkAsync(filePath, preprocessOptions, chunkIdx, { searchScan, priority:prefetch?'prefetch':undefined,signal: abortContext.signal });
        if (searchScan) res.setHeader('X-Content-Search-Scan', 'v537-search-scan-content-load-mitigation-pass');
        chunkIdx = Math.max(1, Number(chunkPayload.currentChunk) || 1);
        const totalChunks = Math.max(1, Number(chunkPayload.totalChunks) || 1);
        const body = { title:episode.title, novelTitle:novel.title, content:chunkPayload.content || '', currentChunk:chunkIdx, totalChunks, formatted:true, fileCharStart:chunkPayload.start,fileCharEnd:chunkPayload.end,contentHash:chunkPayload.textHash,preprocessSignature:preprocessSig, preprocessOptions, formatStats:chunkPayload.formatStats || {} };
        const etag = buildContentChunkEtag(body, ctx.auth, accountService, { novelId:req.params.novelId, episodeId:req.params.episodeId, singleFile:false, chunkIndex:chunkIdx, totalChunks, fileStatSig:chunkPayload.statSig, fileTextHash:chunkPayload.textHash, preprocessSig });
        return await sendConditionalContentJson(req, res, body, etag, 'X-Content-Chunk-Conditional-Cache', CONTENT_CHUNK_CONDITIONAL_CACHE_PASS);
      } catch (err) {
        if (isAbortError(err) && abortContext.signal.aborted) return;
        sendRouteError(res, err);
      } finally { abortContext.cleanup(); }
    }
  };
}

module.exports = { NOVELS_CONTENT_ROUTE_HANDLERS_PASS, createNovelsContentRouteHandlers };
