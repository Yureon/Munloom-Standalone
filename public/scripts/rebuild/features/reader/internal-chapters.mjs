import {newerProgressSnapshot} from '../sync/progress-freshness-merge.mjs';
import {readerAppearancePrefs} from './control-prefs.mjs';
import {chapterAt,chapterFileAddress,findResumeChapter,findWorkReadingSnapshot,locateChapterQuote} from './chapter-anchors.mjs';
import {captureReaderPageTextAnchor,resolveReaderPageInset} from './paged-page-geometry.mjs';
import {trustedChapterIndex} from './chapter-navigation.mjs';
import {chapterRenderedToSourceOffset} from './chapter-text-presentation.mjs';
import {showChoiceDialog} from '../ui/dialog-prompts.mjs';
import {t} from '../settings/site-language-runtime.mjs';
import {captureReaderCacheWrite} from './cache-store.mjs';
import {loadLocal,saveLocal,removeLocal} from '../../core/storage.mjs';

export function getChapterPattern(novel) {
  if(!novel?.id)return '';
  const value=loadLocal('chapter-pattern:'+novel.id,'');
  return typeof value==='string'?value:'';
}

export function saveChapterPattern(novel,pattern) {
  const key='chapter-pattern:'+novel.id;
  if(!pattern){removeLocal(key);return !loadLocal(key,'');}
  return saveLocal(key,pattern);
}
export function captureInternalChapterViewportAddress(app,index=app.state.current?.internalChapters) {
  const reader=app.els.reader;
  const inset=reader.classList?.contains('reader-spread')?resolveReaderPageInset(reader.clientHeight,readerAppearancePrefs(app).padV,reader.ownerDocument.defaultView.getComputedStyle(app.els.content).lineHeight,2):0;
  const glyph=captureReaderPageTextAnchor(reader,app.els.content,Math.max(36,inset));
  if (!glyph) return null;
  const row=app.state.readerVirtual?.rows?.find(row=>row.id===glyph.rowId);
  const chunk=Number(row?.chunk),start=index?.chunkBounds?.[chunk-1]?.[0];
  const loaded=app.state.loadedChunks?.get(chunk);
  if (!row || !Number.isFinite(start) || !loaded?.content?.length) return null;
  const image=row.illustrations?.[glyph.imageIndex];
  const illustrationAnchor=image && typeof image.id==='string' && image.id && image.id.length<=160
    ? {id:image.id,ratio:Math.max(0,Math.min(1,Number(glyph.imageRatio)||0))} : null;
  if (!illustrationAnchor && !Number.isFinite(glyph.offset)) return null;
  const offset=illustrationAnchor ? Number(image.offset) : chapterRenderedToSourceOffset(row,glyph.offset);
  if (!Number.isFinite(offset)) return null;
  const charIndex=Math.min(loaded.content.length-1,Math.max(0,Number(row.start)+offset));
  return {chunk,charIndex,fileCharIndex:start+charIndex,viewportY:glyph.viewportY,illustrationAnchor};
}

export function createInternalChapterAnchor(app,address) {
  const current=app.state.current,index=current?.internalChapters;if(!index?.chapters?.length || index.chapterPattern)return null;
  const chunk=Number(address.chunk || current.chunk),loaded=app.state.loadedChunks?.get(chunk),start=index.chunkBounds?.[chunk-1]?.[0];
  if(!loaded?.content?.length || !Number.isFinite(start) || !Number.isFinite(Number(address.charIndex)))return null;
  const visible=captureInternalChapterViewportAddress(app);
  const local=visible?.chunk===chunk ? visible.charIndex : Math.max(0,Math.min(loaded.content.length-1,Math.floor(Number(address.charIndex))));
  const illustration=visible?.chunk===chunk ? visible.illustrationAnchor : null;
  const position=start+local,chapter=chapterAt(index,position);if(!chapter)return null;
  const quoteStart=Math.max(0,local-32,chapter.start-start),quoteEnd=Math.min(Math.max(0,loaded.content.length-1),local+128,chapter.end-start);
  return {workKey:index.workKey,chapterAnchor:{version:1,number:chapter.number,title:chapter.title,
    offset:position-chapter.start,contentHash:index.contentHash,preprocessSignature:index.preprocessSignature,
    quote:loaded.content.slice(quoteStart,quoteEnd),quoteOffset:local-quoteStart,
    ...(visible?.chunk===chunk && Number.isFinite(visible.viewportY)?{viewportY:visible.viewportY}:{}),...(illustration?{illustration}:{})}};
}
export async function loadInternalChapters(app,novel,signal,{rebuild=false,chapterPattern=getChapterPattern(novel)}={}) {
  if(!novel || novel.isMultiFile || typeof app.api.chapters!=='function')return null;
  let index;
  for(let attempt=0;attempt<3;attempt++) {
    if(signal?.aborted)throw Object.assign(new Error('Aborted'),{name:'AbortError'});
    try {index=await app.api.chapters({novelId:novel.id,preprocess:app.state.prefs.preprocess,...(rebuild?{rebuild:true}:{}),...(chapterPattern?{chapterPattern}:{})},{signal});break;}
    catch(error) {
      if(error.name==='AbortError' || signal?.aborted || Number(error.status || error.statusCode)!==503 || attempt===2)throw error;
      app.state.lastReaderChapterIndexRecovery={phase:'retry',attempt:attempt+1,at:Date.now()};
      await waitChapterRetry(Math.max(1,Math.min(6,Number(error.retryAfterSeconds)||1))*1000,signal);
    }
  }
  if(index?.novelId!==novel.id || !Array.isArray(index?.chapters) || !Array.isArray(index?.chunkBounds))return null;
  if((index.chapterPattern || '')!==chapterPattern)return null;
  return index;
}
function waitChapterRetry(ms,signal) {
  return new Promise((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(Object.assign(new Error('Aborted'),{name:'AbortError'}));};
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  });
}

async function relocate(index,anchor,readChunk,signal,{pickMatch=false}={}) {
  const chapter=findResumeChapter(index,anchor);
  if(!chapter)return {position:null,reason:'회차를 확인하지 못해 첫 위치에서 열었습니다.'};
  if(anchor.contentHash===index.contentHash && anchor.preprocessSignature===index.preprocessSignature)
    return {position:chapter.start+Math.min(Math.max(0,chapter.end-chapter.start-1),anchor.offset),reason:''};
  const first=chapterFileAddress(index,chapter.start).chunk,last=chapterFileAddress(index,chapter.end-1).chunk;
  let carry='',scanned=0;const matches=new Set();
  for(let chunk=first;chunk<=last && chunk<first+128;chunk++) {
    if(signal?.aborted)throw Object.assign(new Error('Aborted'),{name:'AbortError'});
    const payload=await readChunk(chunk);
    if(payload.contentHash && payload.contentHash!==index.contentHash)throw new Error('회차 색인을 만드는 동안 파일이 변경되었습니다. 다시 열어 주세요.');
    const chunkStart=index.chunkBounds[chunk-1][0],from=Math.max(0,chapter.start-chunkStart),to=Math.min(payload.content.length,chapter.end-chunkStart);
    const part=payload.content.slice(from,to),combined=carry+part,base=chunkStart+from-carry.length;
    for(const match of locateChapterQuote(combined,anchor))matches.add(base+match);
    if(matches.size>1){
      if(!pickMatch)return {position:chapter.start,reason:'같은 본문이 반복되어 해당 화 처음부터 열었습니다.'};
      const choices=[...matches].slice(0,3).map(value=>({
        value,label:[chapter.title,t('위치')+' '+(value-chapter.start+1)].filter(Boolean).join(' · ')
      }));
      const position=await showChoiceDialog({title:'북마크',choices,signal});
      if(position===null)throw new DOMException('Aborted','AbortError');
      return {position,reason:'',chosen:true};
    }
    scanned+=part.length;if(scanned>2*1024*1024)return {position:chapter.start,reason:'본문 변경 위치를 확정하지 못해 해당 화 처음부터 열었습니다.'};
    carry=combined.slice(-512);
    if(chunk===last) {
      if(matches.size===1)return {position:[...matches][0],reason:''};
      return {position:chapter.start,reason:'읽던 문장이 변경되어 해당 화 처음부터 열었습니다.'};
    }
  }
  return {position:chapter.start,reason:'본문 변경 위치를 확정하지 못해 해당 화 처음부터 열었습니다.'};
}
export async function prepareInternalChapterOpen(app,novel,opts,signal) {
  if(novel.isMultiFile || novel.isComic || opts.source==='internal-chapter-jump')return {opts,index:opts.internalChapterIndex || null};
  const saved=opts.chapterAnchor?opts:findWorkReadingSnapshot(app.state.progress,novel);
  const explicit=opts.searchIndex!=null || opts.query || opts.source || (!opts.chapterAnchor && (opts.chunk!=null || opts.globalBlockIndex!=null || opts.charIndex!=null));
  // Old snapshots keep their existing block coordinates until a chapter anchor
  // has been saved; there is no reliable way to infer a deleted old file's text.
  if(explicit || !saved?.chapterAnchor)return {opts,index:null};
  const index=await loadInternalChapters(app,novel,signal);if(!index?.chapters?.length)return {opts,index};
  // A device's custom chapter numbering may differ from synced chapter anchors.
  if(index.chapterPattern) {
    if(saved.novelId!==novel.id || saved.chapterAnchor.contentHash!==index.contentHash || !Number.isSafeInteger(saved.fileCharIndex))return {opts,index};
    const target=chapterFileAddress(index,saved.fileCharIndex);
    return {index,opts:{...opts,...target,globalBlockIndex:undefined,blockIndex:undefined,ratio:0,totalChunks:index.totalChunks,source:'internal-chapter-resume'}};
  }
  const remote=index.resumeSnapshot;
  const snapshot=!opts.bookmarkJump && !opts.progressConflictBase && remote?.chapterAnchor?newerProgressSnapshot(remote,saved):saved;
  const result=await relocate(index,snapshot.chapterAnchor,chunk=>app.api.content({novelId:novel.id,chunk,preprocess:app.state.prefs.preprocess},{signal,deferLocalIllustrations:true}),signal,{pickMatch:opts.bookmarkJump});
  const target=chapterFileAddress(index,result.position ?? 0);
  return {index,notice:result.reason,opts:{...opts,...target,globalBlockIndex:undefined,blockIndex:undefined,ratio:0,totalChunks:index.totalChunks,source:'internal-chapter-resume',illustrationAnchor:result.reason||result.chosen?null:snapshot.chapterAnchor.illustration,viewportY:result.reason||result.chosen?undefined:snapshot.chapterAnchor.viewportY}};
}
export function warmInternalChapters(app,current,onReady) {
  if(current.novel.isMultiFile || current.novel.isComic)return Promise.resolve(null);
  const session=app.state.readerSessionId,signal=app.state.chunkFetchAbort?.signal,indexAtStart=current.internalChapters;
  const inScope=()=>app.state.current===current && app.state.readerSessionId===session && !signal?.aborted;
  const active=()=>inScope() && current.internalChapters===indexAtStart;
  if(trustedChapterIndex(current)){onReady?.();return Promise.resolve(current.internalChapters);}
  return loadInternalChapters(app,current.novel,signal).then(index=>{
    if(!active())return null;
    if(!current.contentHash || (index?.contentHash && current.contentHash!==index.contentHash)) {
      app.state.internalChapterIndexError='캐시 본문과 목차가 일치하지 않습니다. 목차 버튼으로 다시 불러오세요.';
      app.state.lastReaderChapterIndexRecovery={phase:'needs-refresh',reason:'content-hash',at:Date.now()};return null;
    }
    current.internalChapters=index;
    if(index?.workKey)current.novel.workKey=index.workKey;
    app.state.internalChapterIndexError='';
    app.state.lastReaderChapterIndexRecovery={phase:'ready',chapters:index?.chapters?.length || 0,at:Date.now()};
    onReady?.();return index;
  }).catch(error=>{if(active() && error.name!=='AbortError'){app.state.internalChapterIndexError=String(error.message || error);app.state.lastReaderChapterIndexRecovery={phase:'failed',at:Date.now()};}return null;});
}

export async function prepareInternalChapterRecovery(app,current,index,address,signal) {
  const anchor=createInternalChapterAnchor(app,address)?.chapterAnchor || findWorkReadingSnapshot(app.state.progress,current.novel)?.chapterAnchor;
  let position,illustrationAnchor,viewportY;
  if(anchor) {
    const result=await relocate(index,anchor,chunk=>app.api.content({novelId:current.novel.id,chunk,preprocess:app.state.prefs.preprocess},{signal,deferLocalIllustrations:true}),signal);
    position=result.position;if(!result.reason){illustrationAnchor=anchor.illustration;viewportY=anchor.viewportY;}
  }
  else {
    const ratio=Number(address.documentRatio ?? current.ratio) || 0;
    position=Math.round(Math.max(0,Math.min(1,ratio))*Math.max(0,index.totalChars-1));
  }
  const target=chapterFileAddress(index,position ?? 0);
  const writeToken=await captureReaderCacheWrite(app);
  if(signal?.aborted)throw signal.reason || new DOMException('Aborted','AbortError');
  const data=await app.api.content({novelId:current.novel.id,chunk:target.chunk,preprocess:app.state.prefs.preprocess},{signal,deferLocalIllustrations:true});
  if(data.contentHash!==index.contentHash)throw new Error('목차를 다시 불러오는 동안 본문이 변경되었습니다. 다시 시도해 주세요.');
  return {...target,illustrationAnchor,viewportY,source:'internal-chapter-jump',internalChapterIndex:index,prefetchedData:{...data,__readerCacheWriteToken:writeToken}};
}
export function cancelInternalChapterJump(app) {app.state.readerChapterJumpIntent=null;}
export async function jumpInternalChapter(app,id,goPosition,{edge='start',boundary=false}={}) {
  const current=app.state.current,index=current?.internalChapters,chapter=index?.chapters?.find(row=>row.id===id);
  if(!chapter || !current)return false;
  const intent={current,session:app.state.readerSessionId,view:current.chapterView};
  app.state.readerChapterJumpIntent=intent;
  const startedAt=Date.now(),useCurrentIndex=boundary && trustedChapterIndex(current)===index;
  const timing={pass:'v944-chapter-jump-timing',chapterId:id,edge,boundary,indexPolicy:useCurrentIndex?'current-document':'server',phase:'index',startedAt};
  app.state.lastReaderChapterJumpTiming=timing;
  const valid=()=>app.state.readerChapterJumpIntent===intent && app.state.current===current &&
    app.state.readerSessionId===intent.session && current.chapterView===intent.view && current.internalChapters===index && !signal?.aborted;
  const signal=app.state.chunkFetchAbort?.signal;
  // A boundary belongs to the currently displayed, hash-matched document.
  // Even a same-chunk move used to wait for a full index round trip here.
  // Explicit TOC jumps still revalidate; new chunk commits reject hash changes.
  const fresh=useCurrentIndex ? index :
    await loadInternalChapters(app,current.novel,signal).catch(error=>{if(!valid())return null;throw error;});
  timing.indexMs=Date.now()-startedAt;
  if(!valid())return false;
  if(fresh && fresh.contentHash!==index.contentHash) {
    const next=findResumeChapter(fresh,chapter);if(!next)throw new Error('갱신된 파일에서 해당 EP를 찾지 못했습니다.');
    const target={...chapterFileAddress(fresh,edge==='end'?next.end-1:next.start),align:edge==='end'?'end':'start'};
    timing.phase='updated-content';
    const writeToken=await captureReaderCacheWrite(app);
    if(!valid())return false;
    const data=await app.api.content({novelId:current.novel.id,chunk:target.chunk,preprocess:app.state.prefs.preprocess},{signal,deferLocalIllustrations:true}).catch(error=>{if(!valid())return null;throw error;});
    if(!valid())return false;
    const moved=!!await app.reader.openNovel(current.novel,{...target,source:'internal-chapter-jump',internalChapterIndex:fresh,prefetchedData:{...data,__readerCacheWriteToken:writeToken}});
    timing.phase=moved?'complete':'cancelled';timing.totalMs=Date.now()-startedAt;
    return moved;
  }
  const address=chapterFileAddress(index,edge==='end'?chapter.end-1:chapter.start);if(!address)return false;
  const target={...address,align:edge==='end'?'end':'start'};
  timing.phase='position';const positionAt=Date.now();
  await goPosition({...target,source:'internal-chapter-jump'});
  if(app.state.readerChapterJumpIntent===intent && app.state.current===current && edge==='end'){const input=app.state.readerPositionInputVersion,view=current.chapterView;await app.reader?.prepareChapterEndPagination?.();if(app.state.readerChapterJumpIntent===intent&&app.state.current===current&&input===app.state.readerPositionInputVersion&&view===current.chapterView)await app.internalChapterControls?.alignEnd?.(target);}
  if(app.state.readerChapterJumpIntent===intent && app.state.current===current && edge!=='end')app.internalChapterControls?.align(target);
  timing.positionMs=Date.now()-positionAt;timing.totalMs=Date.now()-startedAt;timing.phase=app.state.current===current?'complete':'cancelled';
  return app.state.current===current;
}
