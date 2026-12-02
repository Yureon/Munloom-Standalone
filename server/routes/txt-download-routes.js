'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{pipeline}=require('node:stream/promises');
const express=require('express');
const {assertNovelAllowed,assertEpisodeAllowed,isEpisodeAllowed,getUserLibraryAccessFromRequest}=require('../services/library-access-service');
const {fail}=require('../services/txt-download-quota-service');
const {Readable}=require('node:stream');
const {zipEntries}=require('../utils/txt-batch-zip');
const {loadEpub,prepareEpub,planIllustratedEpub,stageIllustratedEpub}=require('../services/epub-download-service');
const {hasFeaturePermission}=require('../services/feature-permissions');
const ILLUSTRATED_EPUB='epub-illustrated';
const {documentSourceExtension}=require('../../public/scripts/rebuild/shared/document-source-types.mjs');
const {comicArchiveExtension}=require('../services/illustrated-presets');
function errorResponse(res,error){if(res.headersSent||res.destroyed)return;if(error.statusCode>=500||!error.statusCode)console.error('[txt-download]',error);res.removeHeader('Content-Disposition');res.removeHeader('Content-Length');return res.status(Number(error.statusCode||error.status)||500).json({ok:false,error:error.code||'DOWNLOAD_FAILED',message:error.statusCode&&(error.statusCode<500||error.code==='EPUB_STORAGE_FULL')?error.message:'다운로드를 준비하지 못했습니다. 잠시 후 다시 시도하세요.'});}
const signature=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');
function filename(title){return Array.from(String(title||'download').normalize('NFC').replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g,'_')).slice(0,100).join('').replace(/[ .]+$/,'').replace(/\.txt$/i,'')+'.txt';}
function registerTxtDownloadRoutes({router,service,libraryPath,illustratedBundleService,epubContentService,getAuthorizedNovelForRead,sessionStore,accountService,requireSameOrigin,requireCsrf,setNoStore,metadataService,coverService}){
  if(!service)return;
  let active=0,preparing=0,activeEpub=0;const byUser=new Map();
  async function context(req,res,novelId=req.params.novelId){const ctx=await getAuthorizedNovelForRead(req,res,novelId,{filterEpisodes:true});if(!ctx)return null;if(!ctx.novel)throw fail(404,'DOWNLOAD_NOT_FOUND','파일을 찾을 수 없습니다.');assertNovelAllowed(ctx.auth.access,ctx.novel);return ctx;}
  async function source(ctx,episodeId,format){if(preparing>=4)throw fail(503,'DOWNLOAD_PREPARING_BUSY','다른 다운로드 파일을 준비 중입니다. 잠시 후 다시 시도하세요.');preparing++;try{return await openSource(ctx,episodeId,format);}finally{preparing--;}}
  function assertIllustratedEpubAllowed(session){
    if(!hasFeaturePermission(session,accountService,'illustratedEpubDownload'))
      throw fail(403,'EPUB_ILLUSTRATION_DENIED','삽화 포함 EPUB을 다운로드하려면 Owner의 권한이 필요합니다.');
  }
  async function openSource(ctx,episodeId,format){
    const illustrated=format===ILLUSTRATED_EPUB;
    if(illustrated)assertIllustratedEpubAllowed(ctx.auth.session);
    const novel=ctx.novel;let relative,title=novel.title;
    if(novel.isMultiFile){const episode=(novel.episodes||[]).find(item=>String(item.id)===episodeId);if(!episode)throw fail(404,'DOWNLOAD_EPISODE_NOT_FOUND','다운로드할 화수를 선택하세요.');assertEpisodeAllowed(ctx.auth.access,novel,episode);relative=episode.path;title=novel.title+' - '+(episode.title||episode.fileName||episode.id);}
    else{if(episodeId)throw fail(400,'DOWNLOAD_EPISODE_INVALID','화수 선택을 확인하세요.');relative=novel.singlePath;}
    const root=await fs.promises.realpath(libraryPath),target=path.resolve(libraryPath,relative||'');
    if(!target.startsWith(path.resolve(libraryPath)+path.sep))throw fail(403,'DOWNLOAD_PATH_DENIED','파일 접근이 거부되었습니다.');
    const canonical=await fs.promises.realpath(target),stat=await fs.promises.lstat(target);
    if(!canonical.startsWith(root+path.sep)||!stat.isFile()||stat.isSymbolicLink())throw fail(403,'DOWNLOAD_PATH_DENIED','파일 접근이 거부되었습니다.');
    const bundled=!!illustratedBundleService?.isIllustratedBundle(target);
    const sourceEpub=!!epubContentService?.isEpubPath(target), nativeEpub=sourceEpub&&format==='epub';
    const comicExtension=illustratedBundleService?.isComicArchive?.(target)?comicArchiveExtension(target):'';
    const sourceExtension=epubContentService?.isConvertedBookPath(target)?documentSourceExtension(target):'';
    const nativeSource=!!sourceExtension&&format==='source';
    if(comicExtension&&format!==comicExtension)throw fail(400,'DOWNLOAD_FORMAT_UNSUPPORTED','이미지 작품 원본은 작품 메뉴에서 개별 다운로드할 수 있습니다.');
    if(['cbz','zip'].includes(format)&&format!==comicExtension)throw fail(400,'DOWNLOAD_FORMAT_UNSUPPORTED','다운로드할 이미지 작품 형식을 확인하세요.');
    if(!nativeSource&&format==='source')throw fail(400,'DOWNLOAD_FORMAT_UNSUPPORTED','원본을 내려받을 수 있는 문서를 선택하세요.');
    if(!bundled&&!sourceEpub&&!comicExtension&&!sourceExtension&&!/\.txt$/i.test(target))throw fail(400,'DOWNLOAD_FORMAT_UNSUPPORTED','지원하는 파일 형식을 확인하세요.');
    const supportsIllustratedEpub=bundled||sourceExtension==='fb2';
    if(illustrated&&!supportsIllustratedEpub)
      throw fail(400,'DOWNLOAD_FORMAT_UNSUPPORTED','삽화 포함 EPUB은 TXT+일러스트 ZIP과 FB2 작품에서 만들 수 있습니다.');
    if(comicExtension==='zip')await illustratedBundleService.loadComic(target);
    const bundle=bundled&&illustrated?await illustratedBundleService.load(target):null;
    const receipt=illustrated&&sourceExtension==='fb2'?await epubContentService.metadata(target):null;
    const file=bundle?.bookPath||receipt?.bookPath||(bundled?await illustratedBundleService.materialize(target)
      :(sourceEpub&&!nativeEpub||sourceExtension&&!nativeSource)?await epubContentService.materialize(target):canonical);
    const handle=await fs.promises.open(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
    try{const info=await handle.stat();if(!info.isFile()||!Number.isSafeInteger(info.size)||info.size<0)throw fail(400,'DOWNLOAD_FILE_INVALID','다운로드 파일을 확인하세요.');
      // Recheck the library source after extraction/opening. Stream the opened
      // descriptor so replacing a path later cannot substitute another file.
      const [latest,currentPath]=await Promise.all([fs.promises.lstat(target),fs.promises.realpath(target)]);if(signature(latest)!==signature(stat)||latest.isSymbolicLink()||currentPath!==canonical||(file===canonical&&signature(info)!==signature(stat)))throw fail(409,'DOWNLOAD_FILE_CHANGED','파일이 변경되었습니다. 용량을 다시 확인하세요.');
      let illustrationPlan;
      if(illustrated){
        illustrationPlan=bundle
          ?await planIllustratedEpub(bundle.illustrations,item=>item.file,name=>illustratedBundleService.epubIllustration(bundle,name))
          :await planIllustratedEpub(receipt.illustrations,item=>item.index,index=>{
            const image=receipt.images[index];
            if(!image?.size)return null;
            return {type:image.mime,size:image.size,async read(){
              return (await epubContentService.image(target,index,{revision:receipt.key}))?.data;
            }};
          });
      }
      const accountCreatedAt=accountService.findUserById?.(ctx.auth.session.userId)?.createdAt||'legacy';
      const revisionParts=[novel.id,episodeId,canonical,signature(stat),signature(info),ctx.auth.session.userId,accountCreatedAt,nativeEpub,nativeSource];
      if(illustrated)revisionParts.push(ILLUSTRATED_EPUB);
      const revision=crypto.createHash('sha256').update(revisionParts.join('|')).digest('hex');
      const suffix=comicExtension?'.'+comicExtension:nativeSource?'.'+sourceExtension:'.txt';
      return{handle,bytes:info.size,chargeBytes:info.size+(illustrationPlan?.imageBytes||0),illustrationPlan,supportsIllustratedEpub,revision,filename:filename(title).replace(/\.txt$/i,suffix),illustrationsExcluded:bundled||sourceEpub||sourceExtension==='fb2'&&!nativeSource,sourceEpub,nativeEpub,comicExtension,sourceExtension,nativeSource,modified:stat.mtimeMs,
        async isCurrent(){
          const [opened,original,currentPath]=await Promise.all([handle.stat(),fs.promises.lstat(target),fs.promises.realpath(target)]);
          return signature(opened)===signature(info)&&signature(original)===signature(stat)&&currentPath===canonical;
        }};
    }catch(error){await handle.close();throw error;}
  }
  function acquire(userId){if(active>=16||(byUser.get(userId)||0)>=2)throw fail(429,'DOWNLOAD_BUSY','진행 중인 다운로드가 많습니다.');active++;byUser.set(userId,(byUser.get(userId)||0)+1);return()=>{active--;const count=(byUser.get(userId)||1)-1;if(count)byUser.set(userId,count);else byUser.delete(userId);};}
  require('./txt-batch-download-routes').registerTxtBatchDownloadRoutes({router,context,source,service,metadataService,coverService,sessionStore,accountService,requireSameOrigin,requireCsrf,setNoStore,errorResponse,acquire});
  router.get('/novels/:novelId/download-info',async(req,res)=>{setNoStore(res);let file;
    try{const ctx=await context(req,res);if(!ctx)return;const quota=await service.readQuota(ctx.auth.session.userId),episodeId=String(req.query.episodeId||'');if(!quota.enabled)return res.json({ok:true,blocked:true,quota,canDownload:false});
      if(ctx.novel.isMultiFile&&!episodeId){const offset=Number(req.query.offset||0);if(!Number.isSafeInteger(offset)||offset<0)throw fail(400,'DOWNLOAD_OFFSET_INVALID','화수 목록을 확인하세요.');const all=(ctx.novel.episodes||[]).filter(episode=>isEpisodeAllowed(ctx.auth.access,episode));const page=all.slice(offset,offset+100);return res.json({ok:true,selectionRequired:true,title:ctx.novel.title,episodes:page.map(e=>({id:e.id,title:e.title||e.fileName||e.id})),nextOffset:offset+page.length<all.length?offset+page.length:null,quota});}
      const requested=String(req.query.format||'');
      const epub=requested==='epub'||requested===ILLUSTRATED_EPUB;
      file=await source(ctx,episodeId,epub||['cbz','zip','source'].includes(requested)?requested:'txt');
      const limit=requested==='epub'&&!file.nativeEpub?await loadEpub():null;
      const formatError=limit&&file.bytes>limit.MAX_EPUB_TEXT_BYTES?limit.EPUB_TEXT_LIMIT:'';
      return res.json({ok:true,selectionRequired:false,filename:epub?file.filename.replace(/\.txt$/i,'.epub'):file.filename,bytes:file.chargeBytes,revision:file.revision,episodeId,illustrationsExcluded:file.illustrationsExcluded&&!file.illustrationPlan,quota,
        canExportIllustratedEpub:file.supportsIllustratedEpub&&hasFeaturePermission(ctx.auth.session,accountService,'illustratedEpubDownload'),
        ...(epub?{format:requested,formatError}:file.comicExtension?{format:file.comicExtension}:file.nativeSource?{format:'source'}:{}),
        ...(file.sourceEpub?{sourceEpub:true,nativeEpub:file.nativeEpub}:{}),
        ...(file.sourceExtension?{sourceExtension:file.sourceExtension,nativeSource:file.nativeSource}:{}),
        canDownload:!formatError&&quota.enabled&&(quota.remainingBytes===null||file.chargeBytes<=quota.remainingBytes)});
    }catch(error){errorResponse(res,error);}finally{await file?.handle.close();}
  });
  const form=express.urlencoded({extended:false,limit:'2kb',parameterLimit:8});
  router.post('/novels/:novelId/download',(req,res,next)=>{
    // Only this attachment endpoint may report JSON errors in the site's own
    // hidden download frame. Other pages keep their DENY/ancestors-none policy.
    res.setHeader('X-Frame-Options','SAMEORIGIN');const csp=res.getHeader('Content-Security-Policy');if(typeof csp==='string')res.setHeader('Content-Security-Policy',csp.replace(/frame-ancestors\s+'none'/,"frame-ancestors 'self'"));next();
  },form,requireSameOrigin,(req,res,next)=>{if(!req.get('x-csrf-token')&&typeof req.body?.csrfToken==='string'&&req.body.csrfToken.length<=256)req.headers['x-csrf-token']=req.body.csrfToken;requireCsrf(req,res,next);},async(req,res)=>{
    setNoStore(res);let file,userId,stagedEpub,acquired=false,epubSlot=false;
    try{if(req.headers.range)throw fail(416,'DOWNLOAD_RANGE_UNSUPPORTED','이어받기는 지원하지 않습니다. 용량을 다시 확인한 뒤 내려받으세요.');
      const ctx=await context(req,res);if(!ctx)return;userId=ctx.auth.session.userId;
      if(active>=16||(byUser.get(userId)||0)>=2)throw fail(429,'DOWNLOAD_BUSY','진행 중인 다운로드가 많습니다. 잠시 후 다시 시도하세요.');
      active++;byUser.set(userId,(byUser.get(userId)||0)+1);acquired=true;
      file=await source(ctx,String(req.body?.episodeId||''),req.body?.format);
      if(req.body?.expectedRevision!==file.revision)throw fail(409,'DOWNLOAD_FILE_CHANGED','파일이 변경되었습니다. 용량을 다시 확인하세요.');
      if(req.aborted||res.destroyed)return;
      let epub;
      if(file.illustrationPlan||req.body.format==='epub'&&!file.nativeEpub){
        if(activeEpub>=2)throw fail(429,'DOWNLOAD_BUSY','다른 EPUB 다운로드를 준비 중입니다. 잠시 후 다시 시도하세요.');
        activeEpub++;epubSlot=true;
        const available=await service.readQuota(userId);
        if(!available.enabled)throw fail(403,'DOWNLOAD_DISABLED','이 계정은 다운로드가 허용되지 않습니다.');
        if(available.remainingBytes!==null&&file.chargeBytes>available.remainingBytes)throw fail(429,'DOWNLOAD_DAILY_LIMIT','오늘 남은 다운로드 용량이 부족합니다.');
        const abort=new AbortController();
        const cancel=()=>abort.abort();
        res.once('close',cancel);
        try{
          epub=await prepareEpub(file,ctx.novel,String(req.body.episodeId||''),{metadataService,coverService,signal:abort.signal});
          if(file.illustrationPlan)stagedEpub=await stageIllustratedEpub(epub,abort.signal,file.illustrationPlan.imageBytes);
        }
        finally{res.off('close',cancel);}
        if(req.aborted||res.destroyed)return;
      }
      const quota=await service.charge(userId,file.chargeBytes,String(req.body?.requestId||''),async()=>{
        if(file.illustrationPlan&&!await file.isCurrent())throw fail(409,'DOWNLOAD_FILE_CHANGED','파일이 변경되었습니다. 용량을 다시 확인하세요.');
        const fresh=getUserLibraryAccessFromRequest(req,{sessionStore,accountService});
        if(!fresh.ok)throw fail(403,'DOWNLOAD_ACCESS_DENIED','다운로드 권한이 변경되었습니다.');
        assertNovelAllowed(fresh.access,ctx.novel);
        if(ctx.novel.isMultiFile)assertEpisodeAllowed(fresh.access,ctx.novel,(ctx.novel.episodes||[]).find(e=>String(e.id)===String(req.body.episodeId)));
        if(file.illustrationPlan)assertIllustratedEpubAllowed(fresh.session);
        if(req.aborted||res.destroyed)throw fail(499,'DOWNLOAD_CANCELLED','다운로드가 취소되었습니다.');
      },{day:req.body?.expectedDay,sequence:Number(req.body?.expectedSequence)});
      if(epub){
        res.attachment(file.filename.replace(/\.txt$/i,'.epub'));res.setHeader('Content-Type','application/epub+zip');res.setHeader('Accept-Ranges','none');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Download-Used-Bytes',String(quota.usedBytes));
        if(stagedEpub){
          res.setHeader('Content-Length',String(stagedEpub.size));
          await pipeline(stagedEpub.handle.createReadStream({autoClose:false}),res);
        }else await pipeline(Readable.from(zipEntries(epub)),res);
        return;
      }
      res.attachment(file.nativeEpub?file.filename.replace(/\.txt$/i,'.epub'):file.filename);res.setHeader('Content-Type',file.nativeEpub?'application/epub+zip':file.comicExtension==='cbz'?'application/vnd.comicbook+zip':file.comicExtension==='zip'?'application/zip':'application/octet-stream');res.setHeader('Content-Length',String(file.bytes));res.setHeader('Accept-Ranges','none');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Download-Used-Bytes',String(quota.usedBytes));res.flushHeaders();
      if(file.bytes===0){res.end();return;}
      const stream=file.handle.createReadStream({start:0,end:file.bytes-1,autoClose:false});await pipeline(stream,res);
    }catch(error){errorResponse(res,error);}finally{await stagedEpub?.close().catch(()=>{});await file?.handle.close().catch(()=>{});if(epubSlot)activeEpub--;if(acquired){active--;const n=(byUser.get(userId)||1)-1;if(n)byUser.set(userId,n);else byUser.delete(userId);}}
  });
  return {source,acquire};
}
function registerTxtDownloadAdminRoutes({app,service,accountService,requireOwnerOnly,requireSameOrigin,requireCsrf,setNoStore,auditLogService}){
  app.get('/api/admin/download-policy',requireOwnerOnly,async(req,res)=>{setNoStore(res);try{const policy=await service.policy();res.json({ok:true,policy,period:service.period(),users:accountService.listUsers().map(u=>({id:u.id,username:u.username,createdAt:u.createdAt,enabled:u.enabled,subAdmin:u.appPermissions?.subAdmin===true}))});}catch(error){errorResponse(res,error);}});
  app.get('/api/admin/download-policy/users/:userId',requireOwnerOnly,async(req,res)=>{setNoStore(res);try{res.json({ok:true,quota:await service.readQuota(req.params.userId,{allowDisabled:true})});}catch(error){errorResponse(res,error);}});
  app.put('/api/admin/download-policy',requireOwnerOnly,requireSameOrigin,requireCsrf,async(req,res)=>{setNoStore(res);try{const policy=await service.update(req.body);auditLogService?.appendEvent('admin.download_policy.update',{actor:{kind:'owner'},target:{userId:req.body.userId||''},details:{scope:req.body.roles?'roles':'user',revision:policy.revision}});res.json({ok:true,policy});}catch(error){errorResponse(res,error);}});
}
function createTxtDownloadAdminRouter(options){
  const {createAsyncSafeRouter}=require('../utils/async-route');
  const router=createAsyncSafeRouter();
  registerTxtDownloadAdminRoutes({...options,app:router});
  return router;
}
module.exports={registerTxtDownloadRoutes,registerTxtDownloadAdminRoutes,createTxtDownloadAdminRouter,filename};
