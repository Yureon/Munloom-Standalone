'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const crypto=require('node:crypto');
const {loadJsonWithBackupAsync,atomicWriteJsonAsync}=require('../repositories/json-file-store');
const {hasFeaturePermission}=require('../services/feature-permissions');
const {assertNovelAllowed,getUserLibraryAccessFromRequest}=require('../services/library-access-service');
const {normalizeChapterPattern}=require('../services/internal-chapter-parser');
const {trustedChapterIndex}=require('../../public/scripts/rebuild/features/reader/chapter-navigation.mjs');
const fail=(message,statusCode)=>Object.assign(new Error(message),{statusCode});
const keyFor=id=>crypto.createHash('sha256').update(String(id)).digest('hex');
function createSharedChapterStore(dataDir){
  const pending=new Set();
  const file=id=>path.join(dataDir,'shared-chapters',keyFor(id)+'.json');
  async function read(id){
    const result=await loadJsonWithBackupAsync(file(id),null,{strictIO:true});
    if(!result.ok){
      // Do not overwrite a damaged record when both primary and backup fail.
      for(const candidate of [file(id),file(id)+'.bak']){
        try{await fs.lstat(candidate);throw fail('Shared chapter storage is damaged.',503);}catch(error){if(error.code!=='ENOENT')throw error;}
      }
      return null;
    }
    const value=result.data;
    if(!value||value.novelId!==id||typeof value.revision!=='string'||typeof value.pattern!=='string'||!Array.isArray(value.preview))throw fail('Shared chapter storage is invalid.',503);
    return value;
  }
  async function write(id,expected,record,authorize){
    if(pending.has(id))throw fail('Shared chapter update is busy.',409);
    pending.add(id);
    try{
      const old=await read(id);
      if((old?.revision||'')!==expected)throw fail('Shared chapter has changed. Reload and try again.',409);
      if(!authorize())throw fail('Permission denied.',403);
      const next={...record,novelId:id,revision:crypto.randomUUID(),updatedAt:Date.now()};
      await atomicWriteJsonAsync(file(id),next,{strictIO:true});return next;
    }finally{pending.delete(id);}
  }
  return {read,write};
}
function registerSharedChapterRoutes({router,dataDir,libraryPath,contentService,getAuthorizedNovelForRead,sessionStore,accountService,setNoStore,requireSameOrigin,requireCsrf,checkApiWriteLimit,createRequestAbortContext}){
  if(!dataDir)return;
  const store=createSharedChapterStore(dataDir),url='/novels/:novelId/shared-chapters';
  const canPublish=session=>hasFeaturePermission(session,accountService,'metadataEdit');
  async function sourceRevision(file){
    const st=await fs.stat(file,{bigint:true});if(!st.isFile())throw fail('Source file unavailable.',404);
    return crypto.createHash('sha256').update([st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join(':')).digest('hex');
  }
  const summary=(index,pattern)=>({pattern,contentHash:index.contentHash,preprocessSignature:index.preprocessSignature,chapterCount:index.chapters.length,preview:index.chapters.slice(0,8).map(({number,title})=>({number,title}))});
  const valid=(novel,index)=>!!trustedChapterIndex({novel,contentHash:index.contentHash,totalChunks:index.totalChunks,internalChapters:index});
  const publicRecord=record=>{const {sourceRevision,...rest}=record;return rest;};
  const handle=write=>async(req,res)=>{
    setNoStore(res);const abort=createRequestAbortContext(req,res);
    try{
      const ctx=await getAuthorizedNovelForRead(req,res,req.params.novelId,{signal:abort.signal});if(!ctx)return;
      const novel=ctx.novel;if(!novel)throw fail('Not found.',404);
      assertNovelAllowed(ctx.auth.access,novel);
      if(novel.isMultiFile||novel.isComic||!novel.singlePath)throw fail('Shared chapters require a single text file.',400);
      const filePath=path.join(libraryPath,novel.singlePath),prefs=contentService.parsePreprocessOptionsFromQuery(req.query);
      if(!write){
        const record=await store.read(novel.id),base={canPublish:canPublish(ctx.auth.session),revision:record?.revision||'',shared:null};
        if(!record)return res.json(base);
        if(await sourceRevision(filePath)!==record.sourceRevision)return res.json(base);
        // A different preprocessing configuration gets its own verified preview,
        // not the publisher's character offsets or blindly copied chapter titles.
        if(contentService.serializePreprocessOptions(prefs)!==record.preprocessSignature){
          const index=await contentService.getInternalChapterIndexAsync(filePath,prefs,{signal:abort.signal,chapterPattern:record.pattern});
          if(!valid(novel,index)||await sourceRevision(filePath)!==record.sourceRevision)return res.json(base);
          return res.json({...base,shared:{...publicRecord(record),...summary(index,record.pattern)}});
        }
        return res.json({...base,shared:publicRecord(record)});
      }
      if(!canPublish(ctx.auth.session))throw fail('Metadata edit permission required.',403);
      if(!checkApiWriteLimit(req,'shared-chapter-publish',15,60000))throw fail('Too many requests.',429);
      let pattern;try{pattern=normalizeChapterPattern(req.body?.pattern);}catch(error){throw fail(error.message,400);}
      const expected=req.body?.revision;
      if(!pattern||typeof expected!=='string'||expected.length>80||typeof req.body?.contentHash!=='string')throw fail('Invalid shared chapter request.',400);
      const revision=await sourceRevision(filePath);
      const index=await contentService.getInternalChapterIndexAsync(filePath,prefs,{signal:abort.signal,chapterPattern:pattern});
      if(await sourceRevision(filePath)!==revision)throw fail('Source file changed.',409);
      if(index.contentHash!==req.body.contentHash||index.preprocessSignature!==req.body.preprocessSignature)throw fail('File content or preprocessing changed.',409);
      if(!valid(novel,index))throw fail('At least two valid chapters are required.',400);
      abort.signal.throwIfAborted();
      const authorize=()=>{
        const fresh=getUserLibraryAccessFromRequest(req,{sessionStore,accountService});
        if(!fresh.ok||!canPublish(fresh.session)||abort.signal.aborted)return false;
        try{assertNovelAllowed(fresh.access,novel);return true;}catch{return false;}
      };
      const shared=await store.write(novel.id,expected,{...summary(index,pattern),sourceRevision:revision},authorize);
      return res.json({canPublish:true,revision:shared.revision,shared:publicRecord(shared)});
    }catch(error){if(abort.signal.aborted)return;const status=Number(error.statusCode||error.status)||500;return res.status(status).json({error:'shared_chapter_failed',message:status<500?error.message:'Shared chapter storage or indexing unavailable.'});}
    finally{abort.cleanup();}
  };
  router.get(url,handle(false));router.put(url,requireSameOrigin,requireCsrf,handle(true));
}
module.exports={createSharedChapterStore,registerSharedChapterRoutes};
