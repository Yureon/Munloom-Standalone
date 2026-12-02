import {localFontList,importLocalFont,deleteLocalFont} from './font-store.mjs';
import {setLocalFontPreferences} from './font-preferences.mjs';
import {ApiClient} from '../core/api.mjs';
import {createOfflineImageReadGate} from '../core/offline-store.mjs';
import {LOCAL_SCOPE,getLocalReaderSnapshot,getLocalBookRecord,readLocalRange,readLocalIllustration,localIllustrationRevision,loadLocalState,updateLocalState,localStorageWorkDiagnostics} from './library-store.mjs';
import {splitContentBlocks} from '../features/reader/text-blocks.mjs';
import {createLocalChapterParser,normalizeChapterPattern} from './chapter-parser.mjs';
import {rasterSize,AVIF_HEADER_LIMIT} from '../shared/comic-source-types.mjs';
import {mergeSharedPatch} from '../features/sync/shared-state-write.mjs';
const LOCAL_CHAPTER_INDEX_VERSION = 'local-raw-ep-v1:1';
const LOCAL_CHAPTER_INDEX_STATE = 'local-chapter-indexes.v1';
const LOCAL_CHAPTER_INDEX_LIMIT = 12;
export const LOCAL_ILLUSTRATION_PARITY_PASS='local-illustration-parity-v1213';
export const localSnapshot=()=>({userId:LOCAL_SCOPE,accessVersion:1,offlineRestored:true,localOnly:true,allNovelsAccessible:true,libraryAccess:{mode:'all'},featurePermissions:{},appPermissions:{},subAdminAllowed:false});
const bookRevision=book=>JSON.stringify([book.id,book.contentHash,book.segmentPrefix,book.segmentCount,book.metadataVersion||0,book.illustrationCount||0,book.hasLocalCover,book.localCoverKey,book.title,book.author,book.addedAt,book.mtime]);
const localImagePlacements=(manifest,start,end,chunk)=>manifest.illustrations?.flatMap(({offset,index},placement)=>offset>=start&&(offset<end||offset===end&&chunk===manifest.totalChunks)?[{id:'epub-'+placement,offset:offset-start,index}]:[])||[];
const failure=message=>Object.assign(new Error(message),{status:404,code:'LOCAL_UNAVAILABLE'});
export class LocalReaderApi extends ApiClient{
 attach(app){this.app=app;}
 storageWorkDiagnostics(){return localStorageWorkDiagnostics();}
 constructor(options){super(options);this.isLocal=true;this.disposed=false;this.loaded=null;this.loadedRevision=null;this.loading=null;this.headerRequests=new Map();this.requestedBookId=null;this.chapterRequests=new Map();this.chapterCache=new Map();this.imageUrls=new Map();this.imageRequests=new Map();this.illustrationLeases=new Set();this.legacyIllustrationKeys=new Set();this.illustrationRead=createOfflineImageReadGate(2);this.comicImages=new Map();this.comicThumbnails=new Map();this.comicThumbnailBytes=0;this.comicImageSequence=0;this.comicLeases=new Set();this.comicViewerPins=new Map();this.comicRead=createOfflineImageReadGate(1);}
 assertActive(signal){if(this.disposed||signal?.aborted)throw signal?.reason||new DOMException('취소됨','AbortError');}
 dispose(){this.disposed=true;this.loaded=null;this.loadedRevision=null;this.loading=null;this.requestedBookId=null;this.headerRequests.clear();this.chapterRequests.clear();this.chapterCache.clear();for(const item of this.imageUrls.values())URL.revokeObjectURL(item.src);this.imageUrls.clear();this.imageRequests.clear();this.illustrationLeases.clear();this.legacyIllustrationKeys.clear();for(const item of this.comicImages.values())URL.revokeObjectURL(item.src);this.comicImages.clear();this.comicThumbnails.clear();this.comicThumbnailBytes=0;this.comicLeases.clear();this.comicViewerPins.clear();this.app=null;}
 readIllustration(id,index,revision){return readLocalIllustration(id,index,revision);}
 // Explicit detached pagination: bounded raster headers only, no Blob URLs.
 measurementContent({novelId,chunk},options={}){
  return this.get(this.contentUrl({novelId,chunk}),{...options,measurementOnly:true});
 }
 async measurementIllustration(book,index,signal){
  this.assertActive(signal);
  const revision=localIllustrationRevision(book);
  const cached=this.imageUrls.get(JSON.stringify([revision,index]));
  if(cached?.width&&cached?.height)return {width:cached.width,height:cached.height};
  return this.illustrationRead(async()=>{
   this.assertActive(signal);
   const blob=await this.readIllustration(book.id,index,revision);this.assertActive(signal);
   if(!blob)return null;
   const mime=String(blob.type||'').toLowerCase(),limit=mime==='image/avif'?AVIF_HEADER_LIMIT:mime==='image/jpeg'?256*1024:64;
   const [width,height]=rasterSize(new Uint8Array(await blob.slice(0,limit).arrayBuffer()),mime);
   this.assertActive(signal);
   return Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&width<=32768&&height<=32768&&width*height<=80_000_000?{width,height}:null;
  },()=>!this.disposed&&!signal?.aborted);
 }
 // Blob URL and dimensions are published together; do not resize a figure
 // during decode. The bounded read gate covers IDB and header inspection.
 illustration(book,index,{managed=false}={}){
  const revision=localIllustrationRevision(book),key=JSON.stringify([revision,index]);
  if(!managed)this.legacyIllustrationKeys.add(key);
  if(this.imageUrls.has(key))return Promise.resolve(this.imageUrls.get(key));
  if(!this.imageRequests.has(key)){
   const task=this.illustrationRead(async()=>{
    const blob=await this.readIllustration(book.id,index,revision);
    if(!blob||this.disposed)return null;
    let size={};
    try{
     const mime=String(blob.type||'').toLowerCase(),limit=mime==='image/avif'?AVIF_HEADER_LIMIT:mime==='image/jpeg'?256*1024:64;
     const [width,height]=rasterSize(new Uint8Array(await blob.slice(0,limit).arrayBuffer()),mime);
     if(Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&width<=32768&&height<=32768&&width*height<=80_000_000)size={width,height};
    }catch{} // Unknown format: retain the existing stable-slot fallback.
    if(this.disposed)return null;
    const item={src:URL.createObjectURL(blob),...size};this.imageUrls.set(key,item);return item;
   },()=>!this.disposed).finally(()=>this.imageRequests.delete(key));
   this.imageRequests.set(key,task);
  }
  return this.imageRequests.get(key);
 }
 // General illustrated text uses the same commit/DOM/viewer ownership as CBZ.
 // Descriptors are safe to retain during preflight; the actual image revision
 // (including storage generation) must still match at materialization time.
 async prepareLocalIllustrationPayload(payload,{signal,current=()=>true}={}){
  const check=()=>{this.assertActive(signal);if(!current())throw new DOMException('Aborted','AbortError');};
  check();if(!payload?.__localIllustrations)return {data:payload,release(){}};
  const {book,manifest}=await this.book(payload.novelId,signal);check();
  const revision=localIllustrationRevision(book);
  if(book.contentHash!==payload.contentHash||revision!==payload.localIllustrationRevision)throw Object.assign(new Error('작품이 삭제되었거나 변경되었습니다.'),{status:409,code:'LOCAL_ILLUSTRATION_CHANGED'});
  const chunk=manifest.chunks[payload.currentChunk-1];
  if(!chunk||manifest.totalChunks!==payload.totalChunks||chunk.charStart!==payload.fileCharStart||chunk.charEnd!==payload.fileCharEnd)throw Object.assign(new Error('작품이 삭제되었거나 변경되었습니다.'),{status:409,code:'LOCAL_ILLUSTRATION_CHANGED'});
  const expected=localImagePlacements(manifest,chunk.charStart,chunk.charEnd,payload.currentChunk);
  if(JSON.stringify(expected)!==JSON.stringify(payload.illustrations))throw Object.assign(new Error('작품이 삭제되었거나 변경되었습니다.'),{status:409,code:'LOCAL_ILLUSTRATION_CHANGED'});
  const keys=new Set();this.illustrationLeases.add(keys);
  const release=()=>{this.illustrationLeases.delete(keys);this.sweepComicImages();};
  try{
   const illustrations=[];
   for(let i=0;i<expected.length;i+=2){
    check();const batch=expected.slice(i,i+2);
    for(const {index} of batch)keys.add(JSON.stringify([revision,index]));
    // Wait for both reads to settle even if one fails; a late successful
    // sibling must not publish an orphan URL after lease release.
    const results=await Promise.allSettled(batch.map(async({id,offset,index})=>({id,offset,...await this.illustration(book,index,{managed:true})})));
    check();for(const result of results){if(result.status==='rejected')throw result.reason;if(result.value.src)illustrations.push(result.value);}
   }
   return {data:{...payload,__localIllustrations:false,__localIllustrationsMaterialized:true,illustrations},release};
  }catch(error){release();throw error;}
 }
 // The content response carries physical page descriptors, not transient URLs.
 // A foreground commit holds a lease until the row/window has been installed.
 async prepareComicPayload(payload,{signal,current=()=>true,firstPage=0,visiblePages=Infinity}={}){
  const check=()=>{this.assertActive(signal);if(!current())throw new DOMException('Aborted','AbortError');};
  check();if(!payload?.__localComic)return {data:payload,release(){}};
  const {book,comic}=await this.book(payload.novelId,signal);check();
  if(!comic||book.contentHash!==payload.contentHash)throw failure('로컬 파일을 찾을 수 없습니다. 로컬 서재에서 다시 추가해 주세요.');
  const keys=new Set();this.comicLeases.add(keys);
  const release=()=>{this.comicLeases.delete(keys);this.sweepComicImages();};
  try{
   const pages=payload.illustrations;
   for(const page of pages){
    const index=page.localComicIndex;
    if(!Number.isSafeInteger(index)||index<0||index>=comic.count||page.id!=='cbz-page-'+(index+1))throw failure('로컬 파일을 찾을 수 없습니다. 로컬 서재에서 다시 추가해 주세요.');
   }
   const load=async(page,active,readSignal,priority=0)=>{
    const index=page.localComicIndex,key=JSON.stringify([book.id,book.contentHash,index]);
    return this.comicRead(async()=>{
     this.assertActive(readSignal);
     if(!active())throw new DOMException('Aborted','AbortError');
     if(this.comicImages.has(key))return this.comicImages.get(key);
     let result;
     try{result=await comic.readPage(index,readSignal,{withDimensions:true});}
     catch(error){this.assertActive(readSignal);if(!active())throw error;return null;}
     this.assertActive(readSignal);
     if(!active()||!result?.blob?.size)return null;
     const entry={src:URL.createObjectURL(result.blob),width:result.width,height:result.height,bytes:result.blob.size};
     this.comicImages.set(key,entry);
     return entry;
    },()=>!this.disposed&&!readSignal?.aborted&&active(),priority);
   };
   const illustrations=Array(pages.length), deferred=[];
   const focus=Math.min(Math.max(0,firstPage),Math.max(0,pages.length-1));
   const order=pages.map((_,i)=>i);
   order.push(...order.splice(0,focus).reverse());
   for(const [rank,i] of order.entries()){
    check();
    const page=pages[i],key=JSON.stringify([book.id,book.contentHash,page.localComicIndex]);
    const cached=this.comicImages.get(key);
    const dimensions=!cached&&rank>=visiblePages?await this.comicRead(()=>comic.readDimensions?.(page.localComicIndex,signal),()=>!this.disposed&&!signal?.aborted&&current(),1):null;
    check();
    if(dimensions){
     const state={token:String(++this.comicImageSequence),src:'',failed:false,bytes:0};
     illustrations[i]={id:page.id,offset:page.offset,src:'',...dimensions,deferredComic:state};
     deferred.push({page,state,key,load});
    }else{
     keys.add(key);
     const item=cached||await load(page,current,signal);
     check();
     illustrations[i]={id:page.id,offset:page.offset,src:item?.src||'',...(item?{width:item.width,height:item.height,encodedBytes:item.bytes}:{})};
    }
   }
   void comic.persistDimensions?.();
   return {data:{...payload,__localComic:false,illustrations,...(deferred.length?{__deferredComicPages:deferred}:{})},release};
  }catch(error){release();throw error;}
 }

 finishDeferredComicPages(pages,chunk,signal){
  if(!pages?.length)return;
  const app=this.app;
  const active=()=>!this.disposed&&!signal?.aborted&&app?.state.loadedChunks.get(chunk.chunk)===chunk;
  const run=async()=>{
   for(const {page,state,key,load} of pages){
    if(!active())break;
    const lease=new Set([key]);this.comicLeases.add(lease);
    try{
     const item=await load(page,active,signal,1);
     if(!active())break;
     state.src=item?.src||'';
     state.bytes=item?.bytes||0;
     state.failed=!item;
     const selector='img[data-local-comic-token="'+state.token+'"]';
     const images=new Set(app.els.reader?.querySelectorAll(selector)||[]);
     for(const row of app.state.readerVirtual?.rowElementPool?.values()||[]){
      for(const image of row.el?.querySelectorAll(selector)||[])images.add(image);
     }
     for(const image of images){
      if(item){image.dataset.readerImageSource=item.src;image.src=item.src;}
      else image.alt='#'+(page.localComicIndex+1)+' · 이미지를 불러오지 못했습니다.';
     }
    }catch(error){if(active())console.warn('[txt-reader] local comic page unavailable',error);}
    finally{this.comicLeases.delete(lease);this.sweepComicImages();}
   }
  };
  // Let the committed page paint before processing the other pages.
  const win=app?.els.reader?.ownerDocument?.defaultView;
  if(win?.requestAnimationFrame)win.requestAnimationFrame(()=>win.setTimeout(run,0));
  else void run();
 }
 pinComicImage(src){
  if(![this.comicImages,this.imageUrls].some(map=>[...map.values()].some(item=>item.src===src)))return ()=>{};
  const token={};this.comicViewerPins.set(token,src);return ()=>{this.comicViewerPins.delete(token);this.sweepComicImages();};
 }
 // Only revoke URLs no longer owned by a commit, loaded chunk, pooled row,
 // mounted projection/animation, or open original viewer. No polling timer.
 sweepComicImages(){
  if(!this.comicImages?.size&&!this.imageUrls?.size)return 0;
  const app=this.app;if(!app)return 0;
  const urls=new Set(this.comicViewerPins.values()),keys=new Set();
  for(const lease of this.comicLeases)for(const key of lease)keys.add(key);
  for(const chunk of app.state?.loadedChunks?.values?.()||[])for(const page of chunk.illustrations||[]){const src=page.src||page.deferredComic?.src;if(src)urls.add(src);}
  const collect=root=>{for(const image of root?.querySelectorAll?.('img')||[]){for(const url of [image.getAttribute('src'),image.currentSrc,image.dataset?.readerImageSource,image.dataset?.readerImageOriginal])if(url?.startsWith('blob:'))urls.add(url);}};
  collect(app.els?.reader);
  for(const row of app.state?.readerVirtual?.rowElementPool?.values?.()||[])collect(row.el);
  for(const image of app.els?.reader?.ownerDocument?.querySelectorAll?.('.reader-image-viewer-image')||[]){if(image.src)urls.add(image.src);if(image.currentSrc)urls.add(image.currentSrc);}
  let removed=0;for(const [key,item] of this.comicImages)if(!keys.has(key)&&!urls.has(item.src)){this.comicImages.delete(key);URL.revokeObjectURL(item.src);removed++;}
  const illustrationKeys=new Set(this.legacyIllustrationKeys);
  for(const lease of this.illustrationLeases)for(const key of lease)illustrationKeys.add(key);
  for(const [key,item] of this.imageUrls)if(!illustrationKeys.has(key)&&!urls.has(item.src)){this.imageUrls.delete(key);URL.revokeObjectURL(item.src);removed++;}
  return removed;
 }
 illustrationImageDiagnostics(){return {urls:this.imageUrls.size,leases:this.illustrationLeases.size,legacyKeys:this.legacyIllustrationKeys.size};}
 comicImageDiagnostics(){let bytes=0;for(const item of this.comicImages.values())bytes+=item.bytes;return {urls:this.comicImages.size,bytes,leases:this.comicLeases.size};}
 // Read one requested page without creating a retained original Blob URL.
 async comicPreview(id,index,revision,signal){
  const {book,comic}=await this.book(id,signal);this.assertActive(signal);
  if(!comic||book.contentHash!==revision||!Number.isSafeInteger(index)||index<0||index>=comic.count)return null;
  const key=JSON.stringify([book.id,revision,index]),cached=this.comicThumbnails.get(key);
  if(cached){this.comicThumbnails.delete(key);this.comicThumbnails.set(key,cached);return cached;}
  const result=await this.comicRead(async()=>{
   const queuedCached=this.comicThumbnails.get(key);
   if(queuedCached){this.comicThumbnails.delete(key);this.comicThumbnails.set(key,queuedCached);return queuedCached;}
   const page=await comic.readPage(index,signal,{maxPixels:8*1024*1024,withDimensions:true});this.assertActive(signal);
   const blob=page?.blob||page;if(!(blob instanceof Blob))return null;
   if(typeof globalThis.createImageBitmap!=='function'||typeof globalThis.OffscreenCanvas!=='function'||!page.width||!page.height)return blob;
   const scale=Math.min(1,192/Math.max(page.width,page.height)),w=Math.max(1,Math.round(page.width*scale)),h=Math.max(1,Math.round(page.height*scale));let bitmap;
   try{
    bitmap=await globalThis.createImageBitmap(blob,{resizeWidth:w,resizeHeight:h,resizeQuality:'low'});this.assertActive(signal);
    const canvas=new globalThis.OffscreenCanvas(w,h);const context=canvas.getContext('2d');if(!context)return blob;
    context.drawImage(bitmap,0,0,w,h);const thumb=await canvas.convertToBlob({type:'image/webp',quality:0.7});this.assertActive(signal);
    if(!thumb.size||thumb.size>128*1024)return blob;
    this.comicThumbnails.set(key,thumb);this.comicThumbnailBytes+=thumb.size;
    while(this.comicThumbnails.size>64||this.comicThumbnailBytes>2*1024*1024){const first=this.comicThumbnails.keys().next().value;this.comicThumbnailBytes-=this.comicThumbnails.get(first).size;this.comicThumbnails.delete(first);}
    return thumb;
   }catch(error){this.assertActive(signal);return blob;}finally{bitmap?.close();}
  },()=>!this.disposed&&!signal?.aborted,2);this.assertActive(signal);return result||null;
 }
 uploadFont(file,family){return importLocalFont(file,family);}
 deleteFont(filename){return deleteLocalFont(filename);}
 setLocalFontPrefs(patch){return setLocalFontPreferences(patch);}
 readBookRecord(id){return getLocalBookRecord(id);}
 async book(id,signal){
  const check=()=>this.assertActive(signal);check();this.requestedBookId=id;
  let header=this.headerRequests.get(id);
  if(!header){header=Promise.resolve().then(()=>this.readBookRecord(id)).finally(()=>{if(this.headerRequests.get(id)===header)this.headerRequests.delete(id);});this.headerRequests.set(id,header);}
  const record=await header;check();
  if(!record){if(this.loaded?.book.id===id){this.loaded=null;this.loadedRevision=null;}if(this.loading?.id===id)this.loading=null;throw failure('로컬 파일을 찾을 수 없습니다. 로컬 서재에서 다시 추가해 주세요.');}
  if(this.requestedBookId!==id){const value=await this.readBook(id);check();return value;}
  const revision=bookRevision(record);
  if(this.loaded?.book.id===id&&this.loadedRevision===revision)return this.loaded;
  if(this.loading?.id!==id||this.loading.revision!==revision){
   const request={id,revision};this.loaded=null;this.loadedRevision=null;this.loading=request;
   request.promise=this.readBook(id).then(value=>{if(this.loading===request&&this.requestedBookId===id){this.loaded=value;this.loadedRevision=bookRevision(value.book);}return value;}).finally(()=>{if(this.loading===request)this.loading=null;});
  }
  const request=this.loading,value=await request.promise;check();return value;
 }
 async readBook(id,signal){
  this.assertActive(signal);
  // The book, metadata and matching backing representation share one IDB
  // snapshot. Never pair an old header with a new manifest after a tab edit.
  const snapshot=await getLocalReaderSnapshot(id,{rangeComic:true});
  this.assertActive(signal);
  if(!snapshot)throw failure('로컬 파일을 찾을 수 없습니다. 로컬 서재에서 다시 추가해 주세요.');
  const {book,text,manifest:storedManifest,archive}=snapshot;
  if(book.isComic){
   if(!archive)throw failure('로컬 이미지 압축 원본을 찾을 수 없습니다.');
   const {openLocalComic,localComicContent}=await import('./cbz-import.mjs');
   const comic=await openLocalComic(archive,{signal,imageZip:book.comicExtension==='zip',dimensionRevision:book.contentHash});
   this.assertActive(signal);
   if(comic.count!==book.pageCount)throw failure('로컬 이미지 페이지 정보가 일치하지 않습니다.');
   return {book,comic,...localComicContent(book,comic.count)};
  }
  if(book.segmentPrefix){
   if(!storedManifest)throw failure('로컬 파일의 본문 인덱스가 없습니다.');
   return {book,manifest:storedManifest};
  }
  if(text===null)throw failure('로컬 파일을 찾을 수 없습니다. 로컬 서재에서 다시 추가해 주세요.');
  const boundaries=[0];let cursor=0;
  while(cursor+24000<text.length){let end=text.lastIndexOf('\n\n',cursor+24000);if(end<=cursor+12000)end=cursor+24000;else end+=2;if(/[\uD800-\uDBFF]/.test(text[end-1]))end--;boundaries.push(end);cursor=end;}
  boundaries.push(text.length);const chunks=[];let blockStart=0;
  for(let i=0;i<boundaries.length-1;i++){
   const charStart=boundaries[i],charEnd=boundaries[i+1],blocks=splitContentBlocks(text.slice(charStart,charEnd));
   chunks.push({chunk:i+1,charStart,charEnd,blockStart,blockCount:blocks.length,blocks:blocks.map(b=>({index:b.index,localCharStart:b.start,localCharEnd:b.end,charStart:charStart+b.start,charEnd:charStart+b.end}))});blockStart+=blocks.length;
  }
  const manifest={version:1,novelId:id,sourceType:'single',totalChunks:chunks.length,totalBlocks:blockStart,totalChars:text.length,contentHash:book.contentHash,chunks};
  return {book,text,manifest};
 }
 async localChapters(id,signal,pattern='',{rebuild=false}={}){
  pattern=normalizeChapterPattern(pattern);
  const {book,manifest,text}=await this.book(id,signal);
  const key=JSON.stringify([id,book.contentHash,manifest.totalChars,manifest.totalChunks,pattern,LOCAL_CHAPTER_INDEX_VERSION]);
  if(!rebuild&&this.chapterCache.has(key))return this.chapterCache.get(key);
  // A caller's AbortSignal must not cancel another reader request. Only
  // coalesce scans without a caller-owned signal.
  if(!rebuild&&!signal && this.chapterRequests.has(key))return this.chapterRequests.get(key);
  const work=async()=>{
   const bounds=()=>manifest.chunks.map(chunk=>[chunk.charStart,chunk.charEnd]);
   if(!rebuild){
    const stored=await loadLocalState(LOCAL_CHAPTER_INDEX_STATE).catch(()=>null);
    this.assertActive(signal);
    const cached=stored?.entries?.find(entry=>entry.key===key);
    if(cached&&Array.isArray(cached.index?.chapters)){
     const index={...cached.index,chunkBounds:bounds()};
     this.chapterCache.set(key,index);
     while(this.chapterCache.size>2)this.chapterCache.delete(this.chapterCache.keys().next().value);
     return index;
    }
   }
   const parser=createLocalChapterParser(pattern);
   const STEP=64*1024;
   for(let start=0;start<manifest.totalChars;start+=STEP){
    this.assertActive(signal);
    const end=Math.min(manifest.totalChars,start+STEP);
    // Legacy books already carry a coherent full-text snapshot. Reading each
    // span from IDB would clone that entire legacy string once per span.
    // Segmented books retain bounded range reads and never build a full string.
    const part=text!==undefined?text.slice(start,end):await readLocalRange(id,start,end,book);
    this.assertActive(signal);
    if(part==null || part.length!==end-start)throw failure('로컬 TXT 인덱스를 생성하는 중 본문이 변경됐습니다.');
    parser.append(part);
    // Prevent a long chapter scan from blocking reader input and rendering.
    if((start/STEP)%8===7)await new Promise(resolve=>setTimeout(resolve,0));
   }
   this.assertActive(signal);
   const result=parser.finish();
   if(result.totalChars!==manifest.totalChars)throw failure('로컬 TXT 문자 좌표가 일치하지 않습니다.');
   const index={version:1,novelId:id,workKey:id,pass:'v1125-local-chapter-index',
    contentHash:book.contentHash,preprocessSignature:'local-raw-ep-v1',totalChars:result.totalChars,
    totalChunks:manifest.totalChunks,chapters:result.chapters,truncated:result.truncated,chapterPattern:pattern};
   await updateLocalState(LOCAL_CHAPTER_INDEX_STATE,state=>({entries:[
    {key,index:{...index}},...(state.entries||[]).filter(entry=>entry.key!==key).slice(0,LOCAL_CHAPTER_INDEX_LIMIT-1)
   ]})).catch(()=>{});
   this.assertActive(signal);
   index.chunkBounds=bounds();
   this.chapterCache.set(key,index);
   while(this.chapterCache.size>2)this.chapterCache.delete(this.chapterCache.keys().next().value);
   return index;
  };
  if(signal||rebuild)return work();
  const promise=work().finally(()=>{if(this.chapterRequests.get(key)===promise)this.chapterRequests.delete(key);});
  this.chapterRequests.set(key,promise);return promise;
 }
 async request(path,options={}){
  this.assertActive(options.signal);
  const url=new URL(path,location.origin),method=String(options.method||'GET').toUpperCase();
  if(url.origin!==location.origin)throw failure('로컬 리더에서는 외부 요청을 지원하지 않습니다.');
  if(url.pathname==='/api/user-state/read-data-cleanup'&&method==='POST')return(await import('./read-data-cleanup.mjs')).cleanupLocalReadData(this,options.body||{});
  if(url.pathname==='/api/user-state/recovery-import'&&method==='PUT')return updateLocalState('reader-state',current=>({...current,success:true,...(options.body?.shared?{shared:mergeSharedPatch(current.shared,options.body.shared),sharedVersion:(current.sharedVersion||0)+1}:{}),...(options.body?.device?{device:{...current.device,...options.body.device},deviceVersion:(current.deviceVersion||0)+1}:{})}));
  if(url.pathname==='/api/user-access/snapshot')return localSnapshot();
  if(['/api/user-state','/api/user-state/bootstrap'].includes(url.pathname))return{success:true,...await loadLocalState('reader-state'),stateBootstrapPass:'v850-user-state-bootstrap-pass'};
  if(url.pathname.startsWith('/api/user-state/progress/')&&method==='GET')return{shared:{progress:{}},sharedVersion:0};
  if(['/api/user-state/shared','/api/user-state/device'].includes(url.pathname)&&method==='PUT'){
   return updateLocalState('reader-state',current=>{
    const key=url.pathname.endsWith('shared')?'shared':'device',version=key+'Version';
    return{...current,success:true,[key]:mergeSharedPatch(current[key],options.body||{}),[version]:(current[version]||0)+1};
   });
  }
  if(url.pathname==='/api/fonts'&&method==='GET')return localFontList();
  if(url.pathname==='/api/search-performance-profile')return{};
  const match=/^\/api\/novels\/(local-[a-f0-9]{64})\/(meta|content|block-manifest|chapters)$/.exec(url.pathname);
  if(match&&method==='GET'){
   if(match[2]==='chapters')return this.localChapters(match[1],options.signal,url.searchParams.get('chapterPattern')||'',{rebuild:url.searchParams.get('rebuild')==='1'});
   const {book,text,manifest,comic}=await this.book(match[1],options.signal);
   if(options.signal?.aborted)throw options.signal.reason||new DOMException('Aborted','AbortError');
   if(match[2]==='meta')return{novel:book};
   if(match[2]==='block-manifest')return manifest;
   if(url.searchParams.get('comicDimensions')==='1'){
    const start=Number(url.searchParams.get('start')),count=Number(url.searchParams.get('count'));
    if(!comic||book.contentHash!==url.searchParams.get('rev')||!url.searchParams.has('start')||!url.searchParams.has('count')||!Number.isSafeInteger(start)||start<0||start>=comic.count||!Number.isSafeInteger(count)||count<1||count>64)throw failure('이미지 페이지 정보가 일치하지 않습니다.');
    const pages=[];for(let i=start;i<Math.min(start+count,comic.count);i++){
     this.assertActive(options.signal);
     const d=await this.comicRead(()=>comic.readDimensions(i,options.signal),()=>!this.disposed&&!options.signal?.aborted,3);
     pages.push({id:'cbz-page-'+(i+1),width:d?.width||0,height:d?.height||0});
    }
    this.assertActive(options.signal);await comic.persistDimensions?.(true);this.assertActive(options.signal);return {contentHash:book.contentHash,total:comic.count,start,pages};
   }
   const requested=Math.floor(Number(url.searchParams.get('chunk')||1))||1;
   // Like the server content API, -1 addresses the LAST chunk, not the
   // entire document. Never materialize a segmented book into one string.
   const chunk=manifest.chunks[requested===-1?manifest.chunks.length-1:Math.max(0,Math.min(manifest.chunks.length-1,requested-1))];
   const content=chunk?(text!==undefined?text.slice(chunk.charStart,chunk.charEnd):await readLocalRange(book.id,chunk.charStart,chunk.charEnd,book)):(text!==undefined?text:await readLocalRange(book.id,0,book.chars,book));
   if(options.signal?.aborted)throw options.signal.reason||new DOMException('Aborted','AbortError');
   if(content===null)throw failure('로컬 본문을 불러오지 못했습니다.');
   const start=chunk?.charStart||0,end=chunk?.charEnd||book.chars,currentChunk=chunk?.chunk||1;
   // Full-document search uses the same text-only contract as the server.
   // No illustration Blob reads, object URLs, or comic extraction on a scan.
   const scan=String(new Headers(options.headers).get('X-Search-Scan')||url.searchParams.get('searchScan')||'').trim().toLowerCase();
   if(scan==='1'||scan==='true')return {novelId:book.id,title:book.title,currentChunk,totalChunks:manifest.totalChunks,content,contentHash:book.contentHash,fileCharStart:start,fileCharEnd:end,illustrations:[],searchScanLoadMitigationPass:LOCAL_ILLUSTRATION_PARITY_PASS};
   if(comic){
    const illustrations=[];
    for(const block of chunk.blocks){
     this.assertActive(options.signal);
     const index=chunk.blockStart+block.index;
     illustrations.push({id:'cbz-page-'+(index+1),offset:block.localCharStart,localComicIndex:index});
    }
    this.assertActive(options.signal);
    return{novelId:book.id,title:book.title,currentChunk,totalChunks:manifest.totalChunks,content,contentHash:book.contentHash,fileCharStart:start,fileCharEnd:end,illustrations,__localComic:true};
   }
   const images=localImagePlacements(manifest,start,end,currentChunk);
   const illustrations=[];
   if(options.measurementOnly===true){
    for(const {id,offset,index} of images){
     this.assertActive(options.signal);
     const size=await this.measurementIllustration(book,index,options.signal);
     if(!size)throw Error('measurement illustration dimensions unavailable');
     illustrations.push({id,offset,...size});
    }
    return {novelId:book.id,title:book.title,currentChunk,totalChunks:manifest.totalChunks,content,contentHash:book.contentHash,fileCharStart:start,fileCharEnd:end,illustrations,measurementOnly:true,measurementPass:'local-illustration-measurement-v1222-same-version'};
   }
   if(options.deferLocalIllustrations===true&&images.length)return {novelId:book.id,title:book.title,currentChunk,totalChunks:manifest.totalChunks,content,contentHash:book.contentHash,fileCharStart:start,fileCharEnd:end,illustrations:images,__localIllustrations:true,localIllustrationRevision:localIllustrationRevision(book)};
   // Queue only the next small batch, rather than retaining promises for
   // every embedded image in the chapter after a cancelled request.
   for(let i=0;i<images.length;i+=2){
    this.assertActive(options.signal);
    const items=await Promise.all(images.slice(i,i+2).map(async({id,offset,index})=>({id,offset,...await this.illustration(book,index)})));
    this.assertActive(options.signal);illustrations.push(...items.filter(image=>image.src));
   }
   return{novelId:book.id,title:book.title,currentChunk,totalChunks:manifest.totalChunks,content,contentHash:book.contentHash,fileCharStart:start,fileCharEnd:end,illustrations};
  }
  throw failure('이 기능은 서버 서재에서 사용할 수 있습니다. 로컬 파일과 설정은 이 기기에만 저장됩니다.');
 }
}
