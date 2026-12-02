'use strict';
const express=require('express'),crypto=require('node:crypto');
const {Readable}=require('node:stream'),{pipeline}=require('node:stream/promises');
const {zipEntries}=require('../utils/txt-batch-zip');
const {fail}=require('../services/txt-download-quota-service');
const {getUserLibraryAccessFromRequest,assertNovelAllowed,assertEpisodeAllowed}=require('../services/library-access-service');
const MAX_FILES=100,MAX_BYTES=2*1024**3;
const {sanitizeLibraryId}=require('../utils/library-identifiers');
function metadataOf(novel){const out={};for(const key of ['title','author','description','synopsis','genres','tags','publicationStatus','publicationYear','sourceLanguage','coverUrl','metadata'])if(novel[key]!==undefined)out[key]=novel[key];return out;}
// Stored entries have a 30-byte local header and a 46-byte central record.
// A known buffer already has a length and CRC in its local header.
function storedBatchBytes(entries){
 return entries.reduce((total,entry)=>total+76+(entry.store?0:16)+2*Buffer.byteLength(entry.name)+entry.bytes,22);
}
async function* skipZipPrefix(entries,offset,signal){
 for await(const chunk of zipEntries(entries,{store:true,signal})){
  if(offset>=chunk.length){offset-=chunk.length;continue;}
  yield offset?chunk.subarray(offset):chunk;
  offset=0;
 }
}
function registerTxtBatchDownloadRoutes({router,context,source,service,metadataService,coverService,sessionStore,accountService,requireSameOrigin,requireCsrf,setNoStore,errorResponse,acquire}){
 let preparing=0,streaming=0;
 async function prepare(req,res,keep=false){
  if(preparing>=2)throw fail(503,'DOWNLOAD_PREPARING_BUSY','다른 묶음 다운로드를 준비 중입니다. 잠시 후 다시 시도하세요.');preparing++;
  const opened=[],entries=[],files=[],coverNames=new Map();let userId,bytes=0,totalBytes=0;const rights=[];
  try{
   let selection;try{selection=typeof req.body?.items==='string'?JSON.parse(req.body.items):req.body?.items;}catch{throw fail(400,'DOWNLOAD_SELECTION_INVALID','선택한 작품을 확인하세요.');}
   if(!Array.isArray(selection)||!selection.length||selection.length>MAX_FILES)throw fail(400,'DOWNLOAD_SELECTION_INVALID','한 번에 1~100개 작품을 선택하세요.');
   const seen=new Set();
   for(const selected of selection){
    if(req.aborted||res.destroyed)throw fail(499,'DOWNLOAD_CANCELLED','다운로드가 취소되었습니다.');
    if(!selected||typeof selected.novelId!=='string'||sanitizeLibraryId(selected.novelId)!==selected.novelId||!selected.novelId)throw fail(400,'DOWNLOAD_SELECTION_INVALID','선택한 작품을 확인하세요.');
    const ctx=await context(req,res,selected.novelId);if(!ctx)throw fail(403,'DOWNLOAD_ACCESS_DENIED','다운로드 권한이 없습니다.');
    if(!userId){userId=ctx.auth.session.userId;if(!(await service.readQuota(userId)).enabled)throw fail(403,'DOWNLOAD_DISABLED','이 계정은 TXT 다운로드가 허용되지 않습니다.');}
    if(!ctx.novel.isMultiFile&&selected.episodeId)throw fail(400,'DOWNLOAD_EPISODE_INVALID','화수 선택을 확인하세요.');
    const novel=metadataService?.enrichNovel(ctx.novel)||ctx.novel,metadata=metadataOf(novel),applied=metadataService?.getAppliedRecord?.(ctx.novel);
    if(applied){metadata.appliedData=applied.data;metadata.fieldSources=applied.fieldSources;metadata.sourceUrl=applied.sourceUrl;}
    const episodes=ctx.novel.isMultiFile?(selected.episodeId?ctx.novel.episodes.filter(e=>String(e.id)===String(selected.episodeId)):ctx.novel.episodes):[{id:''}];
    if(!episodes?.length)throw fail(404,'DOWNLOAD_EPISODE_NOT_FOUND','다운로드할 화수를 찾을 수 없습니다.');
    let coverPath='';const assetId=/^\/api\/metadata\/covers\/([a-f0-9]{64})(?:\?|$)/.exec(metadata.coverUrl||'')?.[1];
    if(assetId&&coverService){
     if(coverNames.has(assetId))coverPath=coverNames.get(assetId);
     else{
      const asset=await coverService.openAssetForRead(assetId);
      if(asset){opened.push(asset);const coverBytes=Number(asset.stat.size);coverPath='covers/'+assetId+'.'+asset.ext;coverNames.set(assetId,coverPath);entries.push({name:coverPath,handle:asset.handle,bytes:coverBytes});totalBytes+=coverBytes;}
     }
    }
    for(const episode of episodes){
     const episodeId=ctx.novel.isMultiFile?String(episode.id):'',key=JSON.stringify([ctx.novel.id,episodeId]);if(seen.has(key))continue;seen.add(key);
     if(files.length>=MAX_FILES)throw fail(400,'DOWNLOAD_BATCH_TOO_MANY','회차를 포함해 한 번에 TXT 100개까지 받을 수 있습니다. 선택 범위를 줄여 주세요.');
     const file=await source(ctx,episodeId);opened.push(file);bytes+=file.bytes;totalBytes+=file.bytes;
     if(totalBytes>MAX_BYTES)throw fail(400,'DOWNLOAD_BATCH_TOO_LARGE','묶음 다운로드는 한 번에 원본 합계 2 GiB까지 지원합니다. 나누어 받아 주세요.');
     const name=String(files.length+1).padStart(3,'0')+'-'+file.filename;
     entries.push({name,handle:file.handle,bytes:file.bytes});rights.push({novel:ctx.novel,episode:ctx.novel.isMultiFile?episode:null});
     files.push({path:name,novelId:ctx.novel.id,episodeId,episodeTitle:ctx.novel.isMultiFile?episode.title||episode.fileName||episodeId:'',bytes:file.bytes,revision:file.revision,metadata,coverPath});
     if(!keep){await file.handle.close();file.handle=null;}
    }
   }
   const progressive=req.body?.resumeVersion===2;
   const buffer=Buffer.from(JSON.stringify({schemaVersion:1,files},null,2));
   const prefix=progressive?Buffer.from(JSON.stringify({
    schemaVersion:1,files,entries:entries.map(({name,bytes})=>({name,bytes}))
   })):null;
   if((keep&&prefix?prefix:buffer).length>4*1024**2)throw fail(400,'DOWNLOAD_METADATA_TOO_LARGE','메타데이터가 많습니다. 선택 범위를 줄여 주세요.');
   if(keep&&prefix)entries.unshift({name:'metadata.json',buffer:prefix,bytes:prefix.length,store:true});
   else entries.push({name:'metadata.json',buffer,bytes:buffer.length});
   const sourceBytes=totalBytes;
   totalBytes+=(keep&&prefix?prefix:buffer).length;
   if(totalBytes>MAX_BYTES)throw fail(400,'DOWNLOAD_BATCH_TOO_LARGE','묶음 크기가 2 GiB를 초과합니다. 선택 범위를 줄여 주세요.');
   const revision=crypto.createHash('sha256').update(buffer).digest('hex');
   const streamRevision=prefix&&prefix.length<=4*1024**2&&sourceBytes+prefix.length<=MAX_BYTES
    ?crypto.createHash('sha256').update('stored-batch-v2\0').update(prefix).digest('hex'):null;
   const quota=await service.readQuota(userId);
   return{entries,files,bytes,totalBytes,revision,streamRevision,quota,userId,rights,close:async()=>{await Promise.all(opened.map(f=>f.handle?.close().catch(()=>{})));}};
  }catch(error){await Promise.all(opened.map(f=>f.handle?.close().catch(()=>{})));throw error;}
  finally{preparing--;if(!keep)await Promise.all(opened.map(f=>f.handle?.close().catch(()=>{})));}
 }
 router.post('/novels/download-batch-info',requireSameOrigin,requireCsrf,async(req,res)=>{setNoStore(res);let batch;try{batch=await prepare(req,res);if(!batch)return;res.json({ok:true,files:batch.files.map(({path,bytes})=>({path,bytes})),bytes:batch.bytes,totalBytes:batch.totalBytes,revision:batch.revision,...(batch.streamRevision?{streamRevision:batch.streamRevision}:{}),quota:batch.quota,canDownload:batch.quota.enabled&&(batch.quota.remainingBytes===null||batch.bytes<=batch.quota.remainingBytes)});}catch(error){errorResponse(res,error);}finally{await batch?.close();}});
 const form=express.urlencoded({extended:false,limit:'80kb',parameterLimit:10});
 router.post('/novels/download-batch',form,requireSameOrigin,(req,res,next)=>{if(!req.get('x-csrf-token')&&typeof req.body?.csrfToken==='string')req.headers['x-csrf-token']=req.body.csrfToken;requireCsrf(req,res,next);},async(req,res)=>{
  setNoStore(res);let batch,release,slot=false;const abort=new AbortController();const cancel=()=>{if(!res.writableFinished)abort.abort();};res.once('close',cancel);
  res.setHeader('X-Frame-Options','SAMEORIGIN');const csp=res.getHeader('Content-Security-Policy');if(typeof csp==='string')res.setHeader('Content-Security-Policy',csp.replace(/frame-ancestors\s+'none'/,"frame-ancestors 'self'"));
  try{
   const progressive=req.body?.resumeVersion===2;
   const resumable=progressive||req.body?.resumeVersion===1;
   const hasRange=req.headers.range!==undefined;
   const start=hasRange&&resumable?/^bytes=(0|[1-9][0-9]{0,9})-$/.exec(req.headers.range):null;
   if(hasRange&&!start)throw fail(416,'DOWNLOAD_RANGE_UNSUPPORTED','다운로드 요청을 확인하세요.');
   if(streaming>=2)throw fail(429,'DOWNLOAD_BUSY','다른 묶음 다운로드가 진행 중입니다. 잠시 후 다시 시도하세요.');streaming++;slot=true;
   batch=await prepare(req,res,true);if(!batch)return;release=acquire(batch.userId);
   const revision=progressive?batch.streamRevision:batch.revision;
   if(!revision||req.body.expectedRevision!==revision)throw fail(409,'DOWNLOAD_FILE_CHANGED','파일이나 메타데이터가 변경되었습니다. 용량을 다시 확인하세요.');
   const offset=start?Number(start[1]):0,total=resumable?storedBatchBytes(batch.entries):0;
   if(resumable&&offset>=total){res.setHeader('Content-Range',`bytes */${total}`);throw fail(416,'DOWNLOAD_RANGE_INVALID','다운로드 요청을 확인하세요.');}
   const authorize=()=>{
    const fresh=getUserLibraryAccessFromRequest(req,{sessionStore,accountService});if(!fresh.ok)throw fail(403,'DOWNLOAD_ACCESS_DENIED','다운로드 권한이 변경되었습니다.');
    for(const item of batch.rights){assertNovelAllowed(fresh.access,item.novel);if(item.episode)assertEpisodeAllowed(fresh.access,item.novel,item.episode);}
    if(req.aborted||res.destroyed)throw fail(499,'DOWNLOAD_CANCELLED','다운로드가 취소되었습니다.');
   };
   const expected={day:req.body.expectedDay,sequence:Number(req.body.expectedSequence)},requestId=String(req.body.requestId||'');
   if(resumable)await service.chargeBatch(batch.userId,batch.bytes,requestId,authorize,expected,{offset,resume:hasRange,revision});
   else await service.charge(batch.userId,batch.bytes,requestId,authorize,expected);
   res.attachment('TXT-library.zip');res.setHeader('Content-Type','application/zip');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Accept-Ranges',resumable?'bytes':'none');
   if(resumable){
    res.setHeader('Cache-Control','no-store, no-transform');
    res.setHeader('Content-Length',total-offset);
    if(hasRange){res.status(206);res.setHeader('Content-Range',`bytes ${offset}-${total-1}/${total}`);}
   }
   const content=resumable?skipZipPrefix(batch.entries,offset,abort.signal):zipEntries(batch.entries,{store:req.body.store===true||req.body.store==='true',signal:abort.signal});
   await pipeline(Readable.from(content),res,{signal:abort.signal});
  }catch(error){errorResponse(res,error);}finally{res.removeListener('close',cancel);release?.();if(slot)streaming--;await batch?.close();}
 });
}
module.exports={registerTxtBatchDownloadRoutes,metadataOf};
