import {readerControlType,readerControlPrefs,imageDisplayPrefs,normalizeComicHalfCursor} from './control-prefs.mjs';

// Physical rows, source offsets and resource URLs are never duplicated in the
// data model. Only the bounded mounted row contains logical display leaves.
export function comicLogicalMode(app){
  if(!comicSplitEnabled(app))return '';
  const p=readerControlPrefs(app);
  return p.readerReadingMode==='paged'?(Number(p.readerPageCount)===2?'spread':''):'scroll';
}
export function comicSplitEnabled(app){
  return readerControlType(app)==='image'&&imageDisplayPrefs(app).imageSplit&&!!app.els?.reader?.ownerDocument?.defaultView?.CSS?.supports('object-view-box','inset(1%)');
}
export function comicImageDimensions(image){
  const width=Number(image?.width),height=Number(image?.height);
  return Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&width<=32768&&height<=32768&&width*height<=80_000_000?{width,height}:null;
}
export function comicSplitSides(image,direction='ltr'){
  const size=comicImageDimensions(image);
  if(!/^cbz-page-[0-9]{1,10}$/.test(image?.id||'')||!size||size.width/size.height<1.2)return [];
  return direction==='rtl'?['right','left']:['left','right'];
}
export function comicLogicalLeaves(app,image){
  if((!image?.src&&!image?.deferredComic)||!comicLogicalMode(app))return [];
  return comicSplitSides(image,imageDisplayPrefs(app).imageDirection).map((side,index)=>({side,index,width:Number(image.width)/2,height:Number(image.height)}));
}
// A bounded whole-work index, built only on explicit navigation. No Blob URLs
// or image bytes in this array. Do not pretend incomplete dimensions are exact.
export function buildComicPageIndex(pages,revision,{split=true,direction='ltr'}={}){
  if(!Array.isArray(pages)||pages.length<1||pages.length>2000||! /^[a-f0-9]{64}$/.test(revision||''))return null;
  const leaves=[],first=[];
  for(let block=0;block<pages.length;block++){
    const page=pages[block];if(page?.id!=='cbz-page-'+(block+1)||split&&!comicImageDimensions(page))return null;
    first.push(leaves.length);
    const sides=split?comicSplitSides(page,direction):[];
    for(const side of sides.length?sides:[''])leaves.push({block,number:leaves.length+1,side,cursor:side?{id:page.id,contentHash:revision,side}:null});
  }
  return {revision,direction,split,physicalCount:pages.length,leaves,first};
}
const pageIndexes=new WeakMap(),partialPageIndexes=new WeakMap();
function indexScope(app){return {current:app.state.current,session:app.state.readerSessionId,novelId:app.state.current?.novel?.id,api:app.api,identity:app.api?.sessionIdentity,revision:app.state.current?.contentHash,split:comicSplitEnabled(app),direction:imageDisplayPrefs(app).imageDirection};}
function sameIndexWork(a,b){return !!a&&!!b.novelId&&a.novelId===b.novelId&&a.api===b.api&&a.identity===b.identity&&!b.api?.sessionChanged&&a.revision===b.revision&&a.split===b.split&&a.direction===b.direction;}
function matchesIndexScope(a,b){return sameIndexWork(a,b)&&a.current===b.current&&a.session===b.session;}
export function cachedComicPageIndex(app){const cached=pageIndexes.get(app);return cached&&sameIndexWork(cached.scope,indexScope(app))?cached.index:null;}
export async function loadComicPageIndex(app,count,revision,{signal,onProgress}={}){
  const scope=indexScope(app),cached=cachedComicPageIndex(app);
  if(!Number.isSafeInteger(count)||count<1||count>2000||scope.revision!==revision||! /^[a-f0-9]{64}$/.test(revision||''))return null;
  if(cached?.physicalCount===count)return cached;
  let partial=partialPageIndexes.get(app);
  if(!partial||!sameIndexWork(partial.scope,scope)||partial.pages.length!==count){partial={scope,pages:Array(count).fill(null)};partialPageIndexes.set(app,partial);}
  const pages=partial.pages;
  if(!scope.split){for(let i=0;i<count;i++)pages[i]={id:'cbz-page-'+(i+1)};}
  else {
    let complete=pages.filter(Boolean).length;
    onProgress?.(complete,count);
    for(let start=0;start<count;){
      signal?.throwIfAborted();if(!matchesIndexScope(scope,indexScope(app)))return null;
      if(pages[start]){start++;continue;}
      let end=start+1;while(end<count&&end-start<64&&!pages[end])end++;
      const batch=await app.api.comicPageIndex({novelId:scope.current.novel.id,revision,start,count:end-start},{signal,timeoutMs:30000});
      signal?.throwIfAborted();
      if(!matchesIndexScope(scope,indexScope(app))||batch?.contentHash!==revision||batch.total!==count||batch.start!==start||!Array.isArray(batch.pages)||batch.pages.length!==end-start)return null;
      for(let i=start;i<end;i++){const page=batch.pages[i-start];if(page?.id==='cbz-page-'+(i+1)&&comicImageDimensions(page)&&!pages[i]){pages[i]=page;complete++;}}
      onProgress?.(complete,count);start=end;
    }
  }
  const index=buildComicPageIndex(pages,revision,scope);
  if(index&&matchesIndexScope(scope,indexScope(app)))pageIndexes.set(app,{scope,index});
  return index;
}
export function comicLogicalPageAt(index,block,cursor){
  const start=index?.first?.[block];if(!Number.isSafeInteger(start))return null;
  const half=normalizeComicHalfCursor(cursor),first=index.leaves[start],next=index.leaves[start+1];
  return half&&half.contentHash===index.revision&&half.id==='cbz-page-'+(block+1)&&next?.block===block&&next.side===half.side?next:first;
}
// Projection row geometry and source coordinates survive cloning. Ignore
// hidden/deferred/transition images and verify physical marker identity.
export function secondaryComicBookmark(app){
  const current=app.state.current,reader=app.els?.reader;
  if(current?.novel?.isComic!==true||!reader||readerControlPrefs(app).readerReadingMode!=='paged'||Number(readerControlPrefs(app).readerPageCount)!==2)return null;
  const plane=reader.querySelector?.('.reader-page-second:not([hidden])');if(!plane)return null;
  const bounds=plane.getBoundingClientRect();if(bounds.width<=0||bounds.height<=0)return null;
  const win=reader.ownerDocument?.defaultView;
  for(const figure of plane.querySelectorAll('.reader-comic-page[data-illustration-id]')){
    const image=figure.querySelector('img[src]'),row=figure.closest('.reader-vrow');
    if(!image||!row||figure.classList.contains('reader-page-illustration-deferred')||win?.getComputedStyle?.(image).visibility==='hidden'||win?.getComputedStyle?.(figure).visibility==='hidden')continue;
    const box=figure.getBoundingClientRect();if(box.height<=0||box.width<=0||box.bottom<=bounds.top||box.top>=bounds.bottom||box.right<=bounds.left||box.left>=bounds.right)continue;
    const id=figure.dataset.illustrationId,match=/^cbz-page-([1-9][0-9]{0,9})$/.exec(id||'');
    const chunk=Number(row.dataset.chunk),blockIndex=Number(row.dataset.block),globalBlockIndex=Number(match?.[1])-1;
    if(row.dataset.fileCharExact!=='1'||!match||!Number.isSafeInteger(chunk)||chunk<1||chunk>current.totalChunks||!Number.isSafeInteger(blockIndex)||blockIndex<0||!Number.isSafeInteger(globalBlockIndex)||globalBlockIndex<0||globalBlockIndex>=2000||Number(row.dataset.globalBlock)!==globalBlockIndex)continue;
    const fileChar=Number(figure.dataset.fileChar);if(figure.dataset.fileChar===''||!Number.isSafeInteger(fileChar)||fileChar!==globalBlockIndex*3)continue;
    const cursor=normalizeComicHalfCursor({id,contentHash:current.contentHash,side:figure.dataset.comicLogicalSide});
    return {chunk,blockIndex,globalBlockIndex,charIndex:blockIndex*3,fileCharIndex:fileChar,comicHalfCursor:cursor};
  }
  return null;
}
export function comicLogicalSignature(app,row){
  const mode=comicLogicalMode(app);
  return mode&&row?.illustrations?.some(image=>comicLogicalLeaves(app,image).length)?`${mode}:${imageDisplayPrefs(app).imageDirection}:${row.fileCharStart}:${row.fileCharEnd}:${row.globalBlockEstimated}`:'';
}
export function captureLogicalComicHalf(app,address){
  if(!address||!Number.isSafeInteger(address.chunk)||!Number.isSafeInteger(address.blockIndex)||!comicLogicalMode(app))return null;
  const reader=app.els.reader, origin=reader.getBoundingClientRect().top;
  const inset=Number.parseFloat(reader.style?.getPropertyValue('--reader-page-inset-top'))||0;
  const y=origin+Math.max(36,inset+1);
  for(const figure of app.els.content?.querySelectorAll?.(`.reader-vrow[data-chunk="${address.chunk}"][data-block="${address.blockIndex}"] .reader-comic-page[data-comic-logical-side]`)||[]){
    const row=figure.closest('.reader-vrow');
    if(Number(row?.dataset.chunk)!==address.chunk||Number(row?.dataset.block)!==address.blockIndex)continue;
    const box=figure.getBoundingClientRect();
    if(box.height>0&&box.top<=y&&box.bottom>y)return normalizeComicHalfCursor({id:figure.dataset.illustrationId,contentHash:app.state.current?.contentHash,side:figure.dataset.comicLogicalSide});
  }
  return null;
}
export function logicalComicRestoreTarget(app,value){
  const cursor=normalizeComicHalfCursor(value);
  if(!comicLogicalMode(app)||!cursor||cursor.contentHash!==app.state.current?.contentHash)return null;
  const reader=app.els.reader;
  for(const figure of app.els.content?.querySelectorAll?.('.reader-comic-page[data-comic-logical-side]')||[]){
    if(figure.dataset.illustrationId!==cursor.id||figure.dataset.comicLogicalSide!==cursor.side)continue;
    const box=figure.getBoundingClientRect();if(box.height<=0)continue;
    const inset=Number.parseFloat(reader.style?.getPropertyValue('--reader-page-inset-top'))||0;
    const target=Math.max(0,reader.scrollTop+box.top-reader.getBoundingClientRect().top-(comicLogicalMode(app)==='spread'?inset:0));
    // At the end of a short scroll document, don't report an exact restore
    // if the browser cannot actually align the selected half.
    if(comicLogicalMode(app)==='scroll'&&Number.isFinite(reader.scrollHeight)&&Number.isFinite(reader.clientHeight)&&target>reader.scrollHeight-reader.clientHeight+1)return null;
    return target;
  }
  return null;
}
