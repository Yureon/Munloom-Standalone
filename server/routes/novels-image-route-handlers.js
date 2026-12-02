'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const {createIllustrationTransfer}=require('../services/illustration-transfer');
const {assertNovelAllowed}=require('../services/library-access-service');
const {appendVaryHeader,createRequestAbortContext}=require('../utils/novels-route-http-utils');
const {createComicResponseLimiter}=require('../services/comic-read-budget');
function createNovelsImageRouteHandlers({setNoStore,getAuthorizedNovelForRead,libraryPath,epubContentService,illustratedBundleService,sendRouteError}){
  const illustrationTransfer=createIllustrationTransfer();
  const comicResponses=createComicResponseLimiter();
  return {
    epubCover:async (req, res) => {
      setNoStore(res);
      try {
        const ctx = await getAuthorizedNovelForRead(req, res, req.params.novelId);
        if (!ctx) return;
        const novel = ctx.novel;
        if (!novel || novel.isMultiFile || !epubContentService?.isConvertedBookPath(novel.singlePath)) return res.status(404).end();
        assertNovelAllowed(ctx.auth.access, novel);
        const { coverType, coverPath } = await epubContentService.metadata(path.join(libraryPath, novel.singlePath));
        if (!/^image\/(?:png|jpeg|gif|webp)$/.test(coverType)) return res.status(404).end();
        const cover = await fs.readFile(coverPath).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
        if (!cover) return res.status(404).end();
        res.setHeader('Content-Type', coverType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(cover);
      } catch (error) { return sendRouteError(res, error); }
    },
    illustration:async (req, res) => {
      setNoStore(res);
      const abortContext=createRequestAbortContext(req,res),signal=abortContext.signal;
      try {
        if (!/^(0|[1-9]\d{0,5})$/.test(String(req.params.index || ''))) return res.status(404).end();
        const thumbnail=req.query?.format==='thumbnail',comicPreview=req.query?.format==='comic-preview';
        if(comicPreview&&(!['1200','2048','4096'].includes(String(req.query?.w))||! /^[a-f0-9]{64}$/.test(String(req.query?.rev||''))))return res.status(400).end();
        if (thumbnail && (String(req.query?.w)!=='160'||! /^[a-f0-9]{64}$/.test(String(req.query?.rev||'')))) return res.status(400).end();
        if (!thumbnail && req.query?.w != null && !['1200', '2048', '4096', 'original'].includes(String(req.query.w))) return res.status(400).end();
        const ctx = await getAuthorizedNovelForRead(req, res, req.params.novelId,{signal});
        signal.throwIfAborted();
        if (!ctx) return;
        const novel = ctx.novel;
        if (!novel || novel.isMultiFile) return res.status(404).end();
        assertNovelAllowed(ctx.auth.access, novel);
        const filePath = path.join(libraryPath, novel.singlePath);
        const isConverted = epubContentService?.isConvertedBookPath(filePath);
        const isComic = illustratedBundleService?.isComicArchive?.(filePath);
        if (!isConverted && !isComic && !illustratedBundleService?.isIllustratedBundle(filePath)) return res.status(404).end();
        const sendImage=async()=>{
        signal.throwIfAborted();
        if(thumbnail){
          if(!isComic||typeof illustratedBundleService.comicThumbnail!=='function')return res.status(404).end();
          const thumb=await illustratedBundleService.comicThumbnail(filePath,Number(req.params.index),req.query.rev,{signal});
          if(res.destroyed||res.writableEnded)return;
          if(!thumb)return res.status(404).end();
          // Intentionally separate from the offline original/display identity.
          res.setHeader('Content-Type','image/webp');res.setHeader('X-Content-Type-Options','nosniff');
          res.setHeader('X-Reader-Illustration-Variant','comic-thumbnail');
          return res.send(thumb.data);
        }
        if(comicPreview){
          if(!isComic||typeof illustratedBundleService.comicDisplayPreview!=='function')return res.status(404).end();
          const image=await illustratedBundleService.comicDisplayPreview(filePath,Number(req.params.index),Number(req.query.w),req.query.rev,{signal});
          if(res.destroyed||res.writableEnded)return;
          if(!image)return res.status(404).end();
          res.setHeader('Content-Type',image.mime);res.setHeader('X-Content-Type-Options','nosniff');
          res.setHeader('X-Reader-Illustration-Variant',image.variant);
          return res.send(image.data);
        }
        const width = req.query?.w === 'original' ? 'original' : Number(req.query?.w) || 1200;
        const index = Number(req.params.index), display=req.query?.format === 'display' && width !== 'original';
        const sourceImage = isConverted
          ? await epubContentService.image(filePath, index, { revision:req.query?.rev, display, width, signal })
          : await illustratedBundleService.image(filePath, index, width, { display, revision:req.query?.rev, signal });
        if(res.destroyed||res.writableEnded)return;
        signal.throwIfAborted();
        if (!sourceImage) return res.status(404).end();
        const image=isComic || isConverted&&!display ? sourceImage : await illustrationTransfer.encode(sourceImage,req.headers?.['accept-encoding']);
        signal.throwIfAborted();
        // Only URLs derived from the current bundle can be briefly fresh. An
        // old/unversioned URL still revalidates so live file replacement works.
        const revisionMatches = /^[a-f0-9]{64}$/.test(String(req.query?.rev || '')) && req.query.rev === image.revision;
        res.setHeader('Cache-Control', revisionMatches && !image.retryDisplay ? 'private, max-age=300, must-revalidate' : 'private, no-cache, must-revalidate');
        appendVaryHeader(res,'Cookie');
        appendVaryHeader(res,'Accept-Encoding');
        res.setHeader('ETag', image.etag);
        res.setHeader('Content-Type', image.mime);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Reader-Illustration-Variant', image.variant);
        if(image.encoding)res.setHeader('Content-Encoding',image.encoding);
        if (String(req.headers?.['if-none-match'] || '').split(',').some(value => value.trim() === image.etag)) return res.status(304).end();
        return res.send(image.data);
        };
        return await (isComic?comicResponses.run(res,sendImage):sendImage());
      } catch (err) { if(!signal.aborted&&!res.destroyed&&!res.writableEnded)sendRouteError(res, err); }
      finally {abortContext.cleanup();}
    },
  };
}
module.exports={createNovelsImageRouteHandlers};
