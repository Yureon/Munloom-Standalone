import {comicLogicalMode,logicalComicRestoreTarget,captureLogicalComicHalf} from './comic-logical-pages.mjs';
import {imageDisplayPrefs} from './control-prefs.mjs';
import { readerControlPrefs, readerAppearancePrefs, createComicHalfNavigator } from './control-prefs.mjs';
import { REBUILD_VERSION } from '../../core/utils.mjs';
import { collectReaderPageBoxes, resolveReaderSpreadBoundary, resolveReaderPageInset, resolveReaderPageStartCorrection, resolveReaderPageEndStart } from './paged-page-geometry.mjs';
import { createReaderPageSurface, PAGE_ANIMATION_MAX_SOURCE_ELEMENTS, PAGE_ANIMATION_MAX_SOURCE_CHARS } from './paged-page-surface.mjs';
import { classifyPageIllustrationBox } from './paged-illustration-visibility.mjs';
import { createPageConsumptionLedger } from './paged-consumption-ledger.mjs';
import { resolveSpreadContentPlan, resolveTerminalIllustrationStart, terminalSpreadImagesConsumed, capSpreadToVisitedEdge } from './paged-spread-cursor-transaction.mjs';
import { resolveVirtualCursorMountHint } from './paged-virtual-cursor-index.mjs';
import { ensureVirtualState } from './virtual-layout.mjs';
import { createPageCursorMeasurementContext, capturePageContentCursor, comparePageContentCursor, validatePageCursorAdvance, resolvePageContentCursorScrollTop, resolveForwardSpreadCursorTarget } from './paged-content-cursor.mjs';
import { createReadingModeAnchorGuard } from './reading-mode-anchor.mjs';
import { animateReaderPageTurn, resolveReaderPageAnimationDuration, resolveReaderPageAnimationStyle } from './paged-page-animation.mjs';
import { createReaderPageLayoutSettler } from './page-layout-settler.mjs';
import {createChapterSpreadIndex,measureChapterSpread,measureSinglePagePlan} from './chapter-spread-index.mjs';
import {scanIndependentChapter,CHAPTER_INDEPENDENT_LIMITS} from './chapter-measurement-window.mjs';
import {chapterStreamingScanRange,chapterEdgeCoverage,chapterEdgeEvidence,CHAPTER_GAP_RECOVERY_PASS,PAGE_BOUNDARY_RECOVERY_PASS,stampPageBoundary,pageBoundaryRecoveryEvidence,createVisitedPageBoundaries} from './chapter-pagination-budget.mjs';
import { isIgnorableReaderSourceMutation } from './paged-mutation-filter.mjs';

let styleLoad = null;
export function ensureReaderPageStyles() {
  if (!styleLoad) styleLoad = new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = `${new URL('../../../../styles/deferred/reader-pages.css', import.meta.url).pathname}?v=${REBUILD_VERSION}`;
    link.dataset.readerPagesStyle = 'true';
    const timer = setTimeout(() => failed(), 12000);
    const failed = () => { clearTimeout(timer); link.remove(); styleLoad = null; reject(Error('페이지 읽기 스타일을 불러오지 못했습니다. 설정을 다시 선택해 주세요.')); };
    link.onload = () => { clearTimeout(timer); resolve(); };
    link.onerror = failed;
    document.head.appendChild(link);
  });
  return styleLoad;
}

export function createReaderPageController(app, options = {}) {
  const reader = app.els.reader, content = app.els.content;
  let enabled = false, disposed = false, activeTurn = null, frame = 0, overlay = null, animation = null;
  let history = [], reverseTrail=[], expectedTop = null, context = null, layoutKey = '', nextTop = null;
  let lastCursorTurn=null;
  let chapterIndex=createChapterSpreadIndex();const visitedBoundaries=createVisitedPageBoundaries();
  let independentScan=null,independentStage=null,lastIndependentScan=null,paginationGeometryRevision=0;
  let chapterScanAttempts=0,chapterScanStatus='not requested',lastChapterScanWindow=null;
  let terminalGap=null,lastGapRecovery=null,lastGapFailure=null;
  const chapterImageBoxes=new Map(),CHAPTER_SCAN_MAX_ATTEMPTS=24;
  const chapterImageKey=image=>{const figure=image?.closest?.('.reader-illustration'),row=figure?.closest?.('.reader-vrow');return figure&&row?`${row.dataset.virtualId}:${figure.dataset.fileChar}:${figure.dataset.illustrationId}:${figure.dataset.illustrationOrder||0}`:null;};
  function rememberChapterImageBox(image,rect){
    const key=chapterImageKey(image);if(!key||rect.width<=0||rect.height<=0)return;
    const old=chapterImageBoxes.get(key);
    if(old&&(Math.abs(old.width-rect.width)>=0.5||Math.abs(old.height-rect.height)>=0.5))invalidateChapterImage(image);
    chapterImageBoxes.set(key,{width:rect.width,height:rect.height});if(chapterImageBoxes.size>256)chapterImageBoxes.delete(chapterImageBoxes.keys().next().value);
  }
  const chapterFigureRect=image=>image?.closest?.('.reader-illustration')?.getBoundingClientRect?.()||image?.getBoundingClientRect?.();
  function rememberChapterImageBoxes(){for(const image of content.querySelectorAll?.('.reader-illustration img')||[]){const box=chapterFigureRect(image);if(box)rememberChapterImageBox(image,box);}}
  function invalidateChapterImage(image){
    const key=chapterImageKey(image),old=key&&chapterImageBoxes.get(key),rect=chapterFigureRect(image);
    if(old&&rect&&Math.abs(old.width-rect.width)<0.5&&Math.abs(old.height-rect.height)<0.5)return;
    const figure=image?.closest?.('.reader-illustration'),raw=figure?.dataset?.fileChar;
    paginationGeometryRevision++;independentScan?.abort();
    chapterIndex.invalidateFrom(raw!==undefined&&raw!==''?Number(raw):null);visitedBoundaries.invalidateFrom(raw!==undefined&&raw!==''?Number(raw):null);chapterScanAttempts=0;
    if(key&&rect&&rect.width>0&&rect.height>0){chapterImageBoxes.set(key,{width:rect.width,height:rect.height});if(chapterImageBoxes.size>256)chapterImageBoxes.delete(chapterImageBoxes.keys().next().value);}
  }
  function pageSourceScope(){
    const current=app.state.current,range=options.chapterPagination?.();
    if(!current||current.novel?.isComic||!range||!Number.isSafeInteger(range.origin)||range.origin<0||!Number.isSafeInteger(range.first)||!Number.isSafeInteger(range.last)||range.first<1||range.last<range.first)return null;
    const style=win.getComputedStyle(content);
    const layout=[currentLayout(),style.fontFamily,style.fontSize,style.fontWeight,style.fontStyle,style.lineHeight,style.letterSpacing,style.wordSpacing,style.textIndent,style.whiteSpace,style.wordBreak,style.overflowWrap,style.textAlign].join(':');
    return {current,session:app.state.readerSessionId,chapter:current.chapterView,hash:current.contentHash,layout,origin:range.origin,first:range.first,last:range.last};
  }
  function chapterScope(){return pageSourceScope();}
  const samePaginationScope=(a,b)=>!!a&&!!b&&['current','session','chapter','hash','layout','origin','first','last'].every(k=>a[k]===b[k]);
  const stagingIndependent=()=>!!independentStage&&!independentStage.abort.signal.aborted&&samePaginationScope(independentStage.scope,chapterScope());
  async function prepareIndependentChapterEnd({valid=()=>true,signal,onProgress}={}){
    if(!enabled||disposed||pagePaused||doc.hidden||activeTurn||!options.readMeasurementChunk||!options.stageMeasurementTerminal)return false;
    const scope=chapterScope(),startIntent=intent,startRevision=paginationGeometryRevision;
    if(!scope?.hash||!valid())return false;
    independentScan?.abort();const abort=new AbortController();independentScan=abort;
    const stop=()=>abort.abort();signal?.addEventListener('abort',stop,{once:true});
    const active=()=>independentScan===abort&&!abort.signal.aborted&&!signal?.aborted&&enabled&&!disposed&&!pagePaused&&!doc.hidden&&intent===startIntent&&paginationGeometryRevision===startRevision&&valid()&&samePaginationScope(scope,chapterScope());
    const timer=win.setTimeout(stop,CHAPTER_INDEPENDENT_LIMITS.ms);
    try{
      const result=await scanIndependentChapter(app,scope,{read:(chunk,opts)=>options.readMeasurementChunk(chunk,{...opts,valid:active}),valid:active,signal:abort.signal,insetTop,insetBottom,pages:pageCount,onProgress,
        limits:onProgress ? {...CHAPTER_INDEPENDENT_LIMITS,chunks:scope.last-scope.first+1,chars:Number.MAX_SAFE_INTEGER,pages:Number.MAX_SAFE_INTEGER}
          : CHAPTER_INDEPENDENT_LIMITS
      });
      lastIndependentScan=result.stats;
      if(!active()||!result.index?.last())return false;
      const origin=capturePageContentCursor(content,reader,insetTop);
      if(!origin)return false;
      const stage={scope,abort};independentStage=stage;
      try{
        const staged=await options.stageMeasurementTerminal(result.entries,{valid:active,signal:abort.signal,restore:()=>{
          if(!active())return false;
          alignTurnDestination(origin,{allowRemount:true,silent:true});
          options.prepareFrame?.({force:true,reason:'independent-origin-restore'});
          alignTurnDestination(origin,{allowRemount:true,silent:true});
          if(sameSourceCursor(origin,capturePageContentCursor(content,reader,insetTop)))return true;
          // A former window-leading padding is not a source margin after
          // prepending real rows. Preserve the row identity, not that gap.
          if(origin.kind==='row-start'&&origin.beforePx>0){
            alignTurnDestination({...origin,beforePx:0},{allowRemount:true,silent:true});
          }
          return sameSourceCursor(origin,capturePageContentCursor(content,reader,insetTop));
        }});
        if(!staged||!active())return false;
      }finally{if(independentStage===stage)independentStage=null;if(active())expectedTop=reader.scrollTop;}
      const terminal=result.index.last();
      if(!stampPageBoundary(scope,ensureVirtualState(app),terminal))return false;
      chapterIndex=result.index;chapterScanAttempts=0;chapterScanStatus='independent terminal prepared';return true;
    }catch(error){if(active())options.onError?.(error);return false;}
    finally{win.clearTimeout(timer);signal?.removeEventListener('abort',stop);if(independentScan===abort)independentScan=null;}
  }
  const sameSourceCursor=(a,b)=>!!a&&!!b&&a.rowId===b.rowId&&comparePageContentCursor(a,b)===0;
  function chapterRowsReady(scope){
    if(!scope||!options.prepareFrame)return null;
    return chapterStreamingScanRange(scope,ensureVirtualState(app),app.state.loadedChunks,chapterIndex.tail());
  }
  // Synchronous bounded probe: intermediate scroll offsets never paint or
  // become saved progress. Restore the visible source before yielding.
  function scanChapterEnd(scope){
    lastChapterScanWindow=null;
    const scanRange=chapterRowsReady(scope);
    if(!scanRange){chapterScanStatus='chapter source incomplete or exceeds scan budget';return 'unavailable';}
    lastChapterScanWindow=scanRange;
    const originalTop=reader.scrollTop,original=capturePageContentCursor(content,reader,insetTop);
    const v=ensureVirtualState(app),oldProbe=app.state.readerChapterPaginationProbe;
    app.state.readerChapterPaginationProbe=true;
    const started=win.performance.now();let result='pending';
    try {
      const place=cursor=>{
        if(!cursor){reader.scrollTop=0;options.prepareFrame?.({force:true,reason:'chapter-origin-probe'});reader.scrollTop=0;return capturePageContentCursor(content,reader,insetTop);}
        alignTurnDestination(cursor,{allowRemount:true,silent:true});
        options.prepareFrame?.({force:false,reason:'chapter-index-probe'});
        alignTurnDestination(cursor,{allowRemount:true,silent:true});
        return capturePageContentCursor(content,reader,insetTop);
      };
      let cursor=chapterIndex.tail();
      if(!cursor){cursor=place(null);const first=v.rows.find(r=>r.type==='body');if(!cursor||cursor.rowId!==first?.id||!chapterIndex.seed(stampPageBoundary(scope,v,cursor)||cursor)){chapterScanStatus='origin unresolved';return 'unavailable';}}
      for(let step=0;step<24;step++){
        if(step>0&&win.performance.now()-started>32)break;
        const observed=place(cursor);
        if(!sameSourceCursor(observed,cursor)){chapterScanStatus='indexed source unresolved';return 'unavailable';}
        let sample=measureChapterSpread(content,reader,{insetTop,insetBottom,first:scope.first,last:scope.last,loadedChunks:app.state.loadedChunks,pages:pageCount});
        for(let retry=0;retry<3&&!sample.terminal&&!sample.plan?.ok;retry++){options.prepareFrame?.({force:true,reason:'chapter-index-lookahead'});alignTurnDestination(cursor,{allowRemount:true,silent:true});sample=measureChapterSpread(content,reader,{insetTop,insetBottom,first:scope.first,last:scope.last,loadedChunks:app.state.loadedChunks,pages:pageCount});}
        rememberChapterImageBoxes();
        const {start,plan,terminal}=sample;
        if(!sameSourceCursor(start,cursor)){chapterScanStatus='probe start changed';return 'unavailable';}
        if(terminal&&chapterIndex.finish(cursor)){chapterScanStatus='complete';result='complete';break;}
        if(!plan?.ok||!sameSourceCursor(plan.start,cursor)||chapterEdgeCoverage(scope,v,app.state.loadedChunks,cursor,plan.end)!=='verified'||!chapterIndex.record(stampPageBoundary(scope,v,cursor)||cursor,stampPageBoundary(scope,v,plan.end)||plan.end)){chapterScanStatus=plan?.reason||'non-advancing edge';return 'unavailable';}
        cursor=plan.end;
      }
      if(result==='pending')chapterScanStatus='bounded scan pending';
      return result;
    } finally {
      try{reader.scrollTop=originalTop;options.prepareFrame?.({force:true,reason:'chapter-probe-restore'});
        if(original)alignTurnDestination(original,{allowRemount:true,silent:true});
      }finally{app.state.readerChapterPaginationProbe=oldProbe;expectedTop=reader.scrollTop;options.beforeAnchorRestore?.(reader.scrollTop);}
    }
  }
  let measuredSession=null,measuredChapter=null,measuredLogicalTopology='';
  let insetTop=0,insetBottom=0;
  let documentEnd=0,animationStyle='';
  let intent = 0, pageCount = 1, surface = null, bounds = null, atEnd = false, warmKey = '';
  let warmGeneration=0,warmScope=null,warmPending=null;
  const sameWarmScope=scope=>scope && scope.current===app.state.current && scope.session===app.state.readerSessionId && scope.chapter===app.state.current?.chapterView && scope.generation===warmGeneration;
  let wheelAmount = 0, wheelAt = -Infinity, wheelTurnAt = -Infinity, wheelLocked = false;
  const win = reader.ownerDocument.defaultView;
  const doc = reader.ownerDocument;
  let pagePaused = false;
  let geometryKey='',preparing=false;
  let sourceRevision=0;
  // A completed forward turn owns its destination until the next explicit
  // navigation. Late image/virtual-window measurement cannot re-snap backward.
  let forwardCommit=null;
  let turnFrame=0,finishTurnFrame=null,settling=null;
  // Preserve a small number of deliberate page-turn inputs while a prior
  // navigation or delayed illustration layout is still settling.
  const pendingTurns=[];
  let queuedTurnScheduled=false,imageLayoutPending=false,positionReflowPending=false,fontLayoutPending=false;
  // Keep only mounted illustration geometry. A decoded, dimension-reserved
  // image must not wake the page layout pipeline if it occupied the same box.
  let imageGeometry = new WeakMap(), imageGeometryScrollHeight = 0;
  let imageHeavyTurn=false,animationSkipReason="";
  // The source left leaf is clipped via #content; hide partial figures there
  // as well as in right-page clones. This never alters measured box sizes.
  const syncCanonicalImageVisibility = clip => {
    partialIllustrationCount=0;
    if (pageCount!==2) {
      // Leaving spread mode must not leave previously deferred illustrations
      // invisible in the single-page reading surface.
      for (const figure of content.querySelectorAll?.('.reader-illustration.reader-page-illustration-deferred') || [])
        figure.classList?.remove('reader-page-illustration-deferred');
      return;
    }
    const readerTop=reader.getBoundingClientRect().top;
    const top=readerTop+insetTop;
    const bottom=readerTop+reader.clientHeight-insetBottom-clip;
    const changes=[];
    for(const figure of content.querySelectorAll?.('.reader-illustration') || []){
      const image=figure.querySelector?.('img');
      if(!image?.getBoundingClientRect)continue;
      const rect=figure.getBoundingClientRect?.() || image.getBoundingClientRect();
      const deferred=classifyPageIllustrationBox(rect.top,rect.bottom,top,bottom)==='partial';
      if(deferred)partialIllustrationCount++;
      if(figure.classList.contains('reader-page-illustration-deferred')!==deferred) changes.push([figure,deferred]);
    }
    // The marker changes visibility only. Batch writes after all geometry reads.
    for(const [figure,deferred] of changes) figure.classList.toggle('reader-page-illustration-deferred',deferred);
  };
  const turnHasIllustration = () => {
    if(pageCount!==2)return false;
    const rect=reader.getBoundingClientRect(),lo=rect.top-reader.clientHeight*0.2,hi=rect.bottom+reader.clientHeight*2.1;
    for(const image of content.querySelectorAll?.('.reader-illustration img') || []){
      if(!image?.getBoundingClientRect)continue;
      const box=image.getBoundingClientRect();
      if(box.height>0 && box.width>0 && box.bottom>=lo && box.top<=hi)return true;
    }
    return false;
  };
  const sameImageBox = (image) => {
    const old = imageGeometry.get(image);
    if (!old || !image?.getBoundingClientRect) return false;
    const box = image.getBoundingClientRect();
    return Math.abs(box.width-old.width)<0.5 && Math.abs(box.height-old.height)<0.5
      && Math.abs(reader.scrollHeight-imageGeometryScrollHeight)<1;
  };
  const captureImageBoxes = (indexScope=null) => {
    // No image geometry is retained across a scope/layout switch. Limit this
    // optional observation to the mounted virtual window, not the library.
    const images=content.querySelectorAll?.('.reader-illustration img') || [];
    imageGeometryScrollHeight=reader.scrollHeight;
    for(let i=0;i<Math.min(images.length,128);i++){
      const image=images[i];if(!image?.getBoundingClientRect)continue;
      const box=image.getBoundingClientRect();
      imageGeometry.set(image,{width:box.width,height:box.height});
      if(indexScope){const atomicBox=chapterFigureRect(image);if(atomicBox)rememberChapterImageBox(image,atomicBox);}
    }
  };
  const comicHalves=createComicHalfNavigator(app,{reader,content});
  const settler=createReaderPageLayoutSettler(win);
  const anchors=createReadingModeAnchorGuard(app,{
    beforeCorrection:target=>options.beforeAnchorRestore?.(target),
    onCorrection:()=>refresh(),onSettled:()=>options.onAnchorRestored?.()
  });
  const logicalTopology=()=>{const mode=comicLogicalMode(app);return mode?`${mode}:${imageDisplayPrefs(app).imageDirection}`:'';};
  const currentLayout = () => {const appearance=readerAppearancePrefs(app);return [reader.clientWidth,reader.clientHeight,app.state.prefs.readerFontSize,
    app.state.prefs.lineHeight,appearance.width,appearance.padH,appearance.padV,
    app.state.prefs.fontFamily,app.state.prefs.fontFamilyShared,app.state.prefs.fontFamilyDevice,app.state.prefs.showIllustrations,appearance.readerIllustrationWidthPercent,readerControlPrefs(app).readerPageCount,logicalTopology(),app.state.current?.chapterView?.id].join(':');};
  // Page geometry styles need no DOM mutation while their value is unchanged.
  const setPageStyle = (name, value) => {
    if (reader.style.getPropertyValue?.(name) !== value) reader.style.setProperty(name, value);
  };
  const cancelAnimation = () => { animation?.cancel(); animation = null; overlay?.remove(); overlay = null; };
  function waitTurnFrame() {
    return new Promise(resolve=>{finishTurnFrame=resolve;turnFrame=win.requestAnimationFrame(()=>{turnFrame=0;finishTurnFrame=null;resolve(true);});});
  }
  const pageLedger=createPageConsumptionLedger();
  let committedCursor=null,spreadPlan=null,lastTurnFailure=null,failedTurnGate=null;
  const ownsCommittedSpread=()=>pageCount===2 && !!committedCursor &&
    committedCursor.current===app.state.current && committedCursor.session===app.state.readerSessionId &&
    committedCursor.chapter===app.state.current?.chapterView;
  const ownsActiveSpread=()=>(pageCount===2||activeTurn?.recoveryActive===true)&&!!activeTurn?.scope&&activeTurn.scope.current===app.state.current&&activeTurn.scope.session===app.state.readerSessionId&&activeTurn.scope.chapter===app.state.current?.chapterView;
  const stagingSpread=()=>stagingIndependent()||app.state.readerChapterPaginationProbe===true||ownsActiveSpread()&&!!(activeTurn.destinationCursor||activeTurn.recoveryActive)&&!activeTurn.committed;
  const recentSpreadTurns=[];
  const pageTurnTimings=[];
  function pageTurnLatency(){
    const values=pageTurnTimings.filter(t=>t.ok).map(t=>t.ms).sort((a,b)=>a-b);
    return {samples:values.length,p95Ms:values.length?values[Math.ceil(values.length*.95)-1]:null,recent:pageTurnTimings.slice()};
  }
  let partialIllustrationCount=0, lastSettleFrames=0, droppedQueuedTurns=0, pendingEndMeasure=false;
  let sourceRebaseAttempts=0,sourceRebaseId='';
  let terminalTailMounted=false, spreadRebaseUnresolved=false;
  // Fast, geometry-free canary for older/virtual DOM providers which update
  // source metadata without emitting a MutationObserver record. The observer
  // remains the primary signal for content mutations.
  const mountedSourceSignature = () => {
    const rows=content.querySelectorAll?.('.reader-vrow') || [];
    let key=String(rows.length);
    // Bound the check even for pathological virtual windows. Sample the
    // beginning, end and a few intermediate rows; observer covers the rest.
    const stride=Math.max(1,Math.ceil(rows.length/16));
    for(let i=0;i<rows.length;i+=stride){
      const d=rows[i]?.dataset || {};
      key+=`|${d.virtualId||''}:${d.fileCharExact||''}:${d.fileCharStart||''}:${d.fileCharEnd||''}`;
    }
    if(rows.length>1){
      const d=rows[rows.length-1]?.dataset||{};
      key+=`|${d.virtualId||''}:${d.fileCharExact||''}:${d.fileCharStart||''}:${d.fileCharEnd||''}`;
    }
    return key;
  };
  const discardPendingTurns=()=>{while(pendingTurns.length){droppedQueuedTurns++;pendingTurns.shift().resolve(false);}return false;};
  const blocked=()=>doc.body?.classList?.contains('modal-layer-open') || doc.body?.classList?.contains('settings-page-active') ||
    app.state.readerEpisodeBoundaryOpening || app.state.readerChapterNavigationPending?.current===app.state.current;
  const cancel = ({ preserveAnchor=false, preserveTurns=false, preserveSpreadPosition=false } = {}) => {
    independentScan?.abort();
    warmGeneration++;forwardCommit=null;lastCursorTurn=null;spreadPlan=null;
    if(!preserveSpreadPosition){history=[];reverseTrail=[];committedCursor=null;pageLedger.reset();visitedBoundaries.reset();}
    imageHeavyTurn=false;failedTurnGate=null;lastGapFailure=null;pendingEndMeasure=false;spreadRebaseUnresolved=false;sourceRebaseAttempts=0;sourceRebaseId='';
    if(!preserveTurns)discardPendingTurns();
    queuedTurnScheduled=false;imageLayoutPending=false;positionReflowPending=false;fontLayoutPending=false;
    const previous=activeTurn;activeTurn=null;preparing=false;previous?.cancel();
    intent++;if(turnFrame)win.cancelAnimationFrame(turnFrame);turnFrame=0;
    const finish=finishTurnFrame;finishTurnFrame=null;finish?.(false);
    settling=null;settler.cancel();cancelAnimation();if(!preserveAnchor)anchors.cancel();
  };
  function measure({ project=true, turnStart=false }={}) {
    if (!enabled || disposed || pagePaused || doc.hidden || !reader.clientHeight || !app.state.current || stagingIndependent()) return;
    const key = currentLayout();
    const previousTop = expectedTop;
    const canRebase = !activeTurn || turnStart;
    const keepPositionForReflow = canRebase && positionReflowPending;
    const changedLayout = layoutKey !== key;
    const topology=logicalTopology(),changedTopology=measuredLogicalTopology!==topology;
    if(changedTopology){history=[];reverseTrail=[];committedCursor=null;forwardCommit=null;pageLedger.reset();measuredLogicalTopology=topology;}
    const changedSource = context!==app.state.current || measuredSession!==app.state.readerSessionId ||
      measuredChapter!==app.state.current.chapterView;
    if(canRebase)positionReflowPending=false;
    if(changedSource||changedTopology)spreadRebaseUnresolved=false;
    if (changedSource || changedLayout) {
      surface?.invalidate();forwardCommit=null;spreadPlan=null;
      if(changedSource || !ownsCommittedSpread())history=[];
      reverseTrail=[];
      if(changedSource){committedCursor=null;pageLedger.reset();}
      imageGeometry=new WeakMap();
    }
    context = app.state.current; layoutKey = key; expectedTop = reader.scrollTop;
    pageLedger.ensure({current:context,session:app.state.readerSessionId,chapter:context.chapterView,layout:key});
    measuredSession=app.state.readerSessionId;measuredChapter=app.state.current.chapterView;
    const pageScope=pageSourceScope(),indexScope=pageScope;
    visitedBoundaries.ensure(pageScope);
    if(changedSource||changedLayout||changedTopology){chapterScanAttempts=0;chapterScanStatus='scope changed';lastChapterScanWindow=null;chapterImageBoxes.clear();}
    if(chapterIndex.ensure(indexScope)){chapterScanAttempts=0;chapterScanStatus='scope changed';lastChapterScanWindow=null;chapterImageBoxes.clear();lastGapRecovery=null;}
    setPageStyle('--reader-page-height', `${reader.clientHeight}px`);
    const contentStyle=win.getComputedStyle(content);
    insetTop=insetBottom=resolveReaderPageInset(reader.clientHeight,readerAppearancePrefs(app).padV,contentStyle.lineHeight,pageCount);
    setPageStyle('--reader-page-inset-top',`${insetTop}px`);
    // Keep the committed start and the reverse trail in the same source scope
    // when illustration geometry, fonts, or the viewport change.
    let sourcePositionRebased=false,sourceAlignmentTop=null;
    const endOwner=app.state.readerPositionAnchorOwner;
    const endOwnsAlignment=endOwner?.kind==='chapter-end' && endOwner.isInScope?.();
    // A passive scroll event can be native clamping after a spacer shrank.
    // Once committed, re-resolve the same source instead of accepting its pixels.
    if ((keepPositionForReflow || changedLayout || spreadRebaseUnresolved || (previousTop!==null&&Math.abs(previousTop-reader.scrollTop)>0.5)) && canRebase && ownsCommittedSpread() && !endOwnsAlignment) {
      let resolved=resolvePageContentCursorScrollTop(content,reader,committedCursor.cursor,insetTop);
      // A virtualized source edge may have been unmounted during reflow.
      // Prefix pixels are ONLY a staging hint; rebase becomes authoritative
      // after the exact source glyph or illustration is mounted and verified.
      if(!Number.isFinite(resolved)) {
        const id=[committedCursor.cursor.rowId,committedCursor.cursor.fileChar,
          committedCursor.cursor.phase,key].join(':');
        if(id!==sourceRebaseId){sourceRebaseId=id;sourceRebaseAttempts=0;}
        if(sourceRebaseAttempts<2){
          const hint=resolveVirtualCursorMountHint(ensureVirtualState(app),committedCursor.cursor);
          if(hint){
            sourceRebaseAttempts++;
            const provisional=Math.min(Math.max(0,hint.top),Math.max(0,reader.scrollHeight-reader.clientHeight));
            options.beforeAnchorRestore?.(provisional);
            reader.scrollTop=provisional;
            options.prepareFrame?.({force:true,reason:'source-cursor-rebase'});
            resolved=resolvePageContentCursorScrollTop(content,reader,committedCursor.cursor,insetTop);
            if(!Number.isFinite(resolved) && sourceRebaseAttempts<2){
              positionReflowPending=true;
              refresh();
            }
          }
        }
      } else {sourceRebaseAttempts=0;sourceRebaseId='';}
      sourcePositionRebased=Number.isFinite(resolved);
      sourceAlignmentTop=sourcePositionRebased?resolved:null;
      spreadRebaseUnresolved=!sourcePositionRebased;
      if(sourcePositionRebased && Math.abs(resolved-reader.scrollTop)>0.5) {
        const max=Math.max(0,reader.scrollHeight-reader.clientHeight);
        const exact=Math.max(0,Math.min(max,resolved));
        options.beforeAnchorRestore?.(exact);reader.scrollTop=exact;expectedTop=reader.scrollTop;
      }
    }
    let boxes=collectReaderPageBoxes(reader,content,pageCount);
    // Resizing, a loaded font or an explicit position jump can leave a line
    // across the top edge even though the previous page boundary was complete.
    const correction=resolveReaderPageStartCorrection(boxes.map(box=>({...box,top:box.top-insetTop,bottom:box.bottom-insetTop})),0,reader.clientHeight-insetTop-insetBottom);
    if (correction < -0.5 && reader.scrollTop > 0) {
      const target=Math.max(0,Math.floor(reader.scrollTop+correction));
      // Never rewind an explicit forward turn to the start of an image or
      // paragraph crossing the viewport after asynchronous layout settlement.
      // The current turn's page boundary takes precedence over a late snap.
      const backwardAcrossTurn=(activeTurn?.forwardFloor != null && target < activeTurn.forwardFloor) ||
        (forwardCommit && forwardCommit.context===app.state.current && forwardCommit.session===app.state.readerSessionId &&
          forwardCommit.chapter===app.state.current?.chapterView && forwardCommit.layout===key &&
          win.performance.now()-forwardCommit.at < 1200 && target < forwardCommit.top-0.5);
      const ownsSpreadPosition=(pageCount===2||activeTurn?.recoveryActive) && (committedCursor || activeTurn?.destinationCursor);
      if (!keepPositionForReflow && !backwardAcrossTurn && !ownsSpreadPosition && !app.readerChromeAnchor?.isCurrent()) {
        options.beforeAnchorRestore?.(target);
        reader.scrollTop=target;expectedTop=reader.scrollTop;
        boxes=collectReaderPageBoxes(reader,content,pageCount);
      }
    }
    bounds = resolveReaderSpreadBoundary(boxes, reader.clientHeight, pageCount, {top:insetTop,bottom:insetBottom});
    // One synchronous layout pass: source runs and geometry are immutable until
    // this call returns. Never reuse this cache after yielding to the browser.
    const cursorMeasurement = pageCount===2 ? createPageCursorMeasurementContext(content,reader) : null;
    spreadPlan = pageCount===2 ? resolveSpreadContentPlan(content,reader,bounds,insetTop,cursorMeasurement) : null;
    const moved=previousTop!==null && Math.abs(reader.scrollTop-previousTop)>3;
    if(canRebase && !positionReflowPending && (moved || sourcePositionRebased)){
      const observed=spreadPlan?.start ?? capturePageContentCursor(content,reader,insetTop,cursorMeasurement);
      const original=committedCursor?.cursor;
      let preserved=ownsCommittedSpread()&&comparePageContentCursor(observed,original)===0;
      // A width/font change can put the original character inside a new
      // wrapped line. Both characters must resolve to the same actual line
      // in the same row; do not mistake an earlier paragraph for a match.
      if(!preserved&&ownsCommittedSpread()&&sourceAlignmentTop!==null&&Math.abs(reader.scrollTop-sourceAlignmentTop)<=1&&observed?.rowId===original?.rowId&&observed?.kind==='text-glyph'&&original?.kind==='text-glyph'){
        const observedTop=resolvePageContentCursorScrollTop(content,reader,observed,insetTop,cursorMeasurement);
        preserved=Number.isFinite(observedTop)&&Math.abs(observedTop-sourceAlignmentTop)<=1;
      }
      // Remount or integer scroll rounding may temporarily prevent exact
      // capture. Do not silently adopt an unrelated page as the new anchor.
      if(preserved)spreadRebaseUnresolved=false;
      else if(ownsCommittedSpread()&&!endOwnsAlignment&&(keepPositionForReflow||changedLayout||sourcePositionRebased||spreadRebaseUnresolved))spreadRebaseUnresolved=true;
      else{history=[];reverseTrail=[];forwardCommit=null;committedCursor=null;spreadRebaseUnresolved=false;}
    }
    if(spreadPlan?.ok && Math.abs(spreadPlan.secondOffset-bounds.secondOffset)>0.5){
      bounds=resolveReaderSpreadBoundary(boxes,reader.clientHeight,2,
        {top:insetTop,bottom:insetBottom,secondOffset:spreadPlan.secondOffset});
      spreadPlan=resolveSpreadContentPlan(content,reader,bounds,insetTop,cursorMeasurement);
    }
    if(indexScope&&reader.scrollTop<=0.5&&app.state.loadedChunks?.has(indexScope.first)){
      const first=ensureVirtualState(app).rows?.find(r=>r.type==='body');
      const origin=spreadPlan?.start||capturePageContentCursor(content,reader,insetTop,cursorMeasurement);
      if(first&&origin?.rowId===first.id&&Number(first.chunk)===indexScope.first)chapterIndex.seed(stampPageBoundary(indexScope,ensureVirtualState(app),origin)||origin);
    }
    // Use source positions, not geometry deltas, for navigation and the
    // projected right leaf whenever exact edges are available.
    if(spreadPlan?.ok) {
      const canonicalNext=chapterIndex.next(spreadPlan.start);
      if(canonicalNext){
        const capped=capSpreadToVisitedEdge(spreadPlan,{from:spreadPlan.start,to:canonicalNext},content,reader,boxes,insetTop,cursorMeasurement);
        // Never force a stale edge beyond the natural complete consumption.
        // A changed edge invalidates the suffix instead of skipping content.
        if(sameSourceCursor(capped.end,canonicalNext))spreadPlan=capped;
        else if(pageBoundaryRecoveryEvidence(indexScope,ensureVirtualState(app),app.state.loadedChunks,spreadPlan.start,canonicalNext).coverage!=='gap')chapterIndex.invalidateFrom(spreadPlan.start.fileChar);
      }else if(chapterIndex.find(spreadPlan.start)<0){const visited=visitedBoundaries.next(spreadPlan.start);spreadPlan=capSpreadToVisitedEdge(spreadPlan,visited?{from:spreadPlan.start,to:visited}:reverseTrail.at(-1),content,reader,boxes,insetTop,cursorMeasurement);}
      bounds.secondOffset=spreadPlan.secondOffset;
      bounds.next=spreadPlan.nextTop-reader.scrollTop;
      const usable=reader.clientHeight-insetTop-insetBottom;
      bounds.firstClip=Math.max(bounds.firstClip,usable-bounds.secondOffset,0);
      bounds.secondClip=Math.max(bounds.secondClip,usable-(bounds.next-bounds.secondOffset),0);
    }
    geometryKey=JSON.stringify([reader.scrollTop,reader.scrollHeight,bounds,boxes]);
    nextTop = reader.scrollTop + bounds.next;
    // The trailing reading cushion is not another blank book page.
    documentEnd = reader.scrollHeight - reader.clientHeight - (Number.parseFloat(contentStyle.paddingBottom)||0);
    // Virtual rows are direct children. Walk back past the bottom spacer,
    // avoiding a full descendant query on each page measurement.
    let lastRow=content.lastElementChild;
    if (lastRow) {
      while (lastRow && !lastRow.classList?.contains('reader-vrow')) lastRow=lastRow.previousElementSibling;
    } else {
      // Permit simplified/legacy DOM implementations without sibling APIs.
      const rows=content.querySelectorAll('.reader-vrow');lastRow=rows[rows.length-1];
    }
    const bottomSpacer=content.querySelector?.('.reader-virtual-bottom');
    const bandEnd=reader.getBoundingClientRect().bottom+reader.clientHeight*(pageCount===2?2:1)+8;
    // Paragraph margins and fractional line boxes are not another empty page.
    // Only use the final glyph when the actual mounted end is in the measured
    // band; an unmounted virtual tail must retain its full document extent.
    const lastChunk=Number(context.chapterView?.lastChunk || context.totalChunks);
    terminalTailMounted=!!lastRow && (!Number.isSafeInteger(lastChunk)||lastChunk<1||app.state.loadedChunks?.has?.(lastChunk)!==false) &&
      (!bottomSpacer || bottomSpacer.getBoundingClientRect().height<=1);
    if (boxes.length && terminalTailMounted && lastRow.getBoundingClientRect().bottom<=bandEnd) {
      documentEnd=Math.min(documentEnd,reader.scrollTop+Math.max(...boxes.map(box=>box.bottom)));
    }
    let terminal=!spreadRebaseUnresolved && !chapterIndex.next(spreadPlan?.start) && nextTop+insetTop>=documentEnd-1 && (pageCount!==2 ||
      (terminalTailMounted && terminalSpreadImagesConsumed(boxes,bounds,reader.clientHeight,insetTop,insetBottom)));
    // Even the last spread must consume a continuous source span. The tail
    // row's end is used only as evidence for coverage, never as a page cursor.
    terminalGap=null;
    if(pageScope&&terminal){
      const start=spreadPlan?.start||capturePageContentCursor(content,reader,insetTop,cursorMeasurement);
      const tail=lastRow?.dataset,evidence=tail?.fileCharExact==='1'&&tail.fileCharEnd!==''&&Number(tail.chunk)===pageScope.last
        ?chapterEdgeEvidence(pageScope,ensureVirtualState(app),app.state.loadedChunks,start,{rowId:tail.virtualId,fileChar:Number(tail.fileCharEnd)})
        :{coverage:'unknown'};
      if(evidence.coverage==='gap'){terminal=false;terminalGap={...evidence,start};}
      else if(indexScope&&evidence.coverage==='verified')chapterIndex.finish(start);
    }
    const endChanged=atEnd!==terminal;
    atEnd=terminal;
    setPageStyle('--reader-page-bottom-clip', `${bounds.firstClip}px`);
    const contentTop = content.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop;
    setPageStyle('--reader-page-start', `${Math.max(0,reader.scrollTop+insetTop-contentTop)}px`);
    setPageStyle('--reader-page-end', `${Math.max(0,reader.scrollTop+reader.clientHeight-insetBottom-bounds.firstClip-contentTop)}px`);
    // Settle samples need logical geometry but not side-effecting visibility
    // markers, image box baselines or projection clones. Paint only after
    // the final settled measure, once, with the current source coordinates.
    if(project){
      syncCanonicalImageVisibility(bounds.firstClip);
      surface?.showSecond({offset:bounds.secondOffset,clip:bounds.secondClip,
        insetTop,insetBottom,visible:pageCount === 2 && reader.scrollTop+bounds.secondOffset+insetTop < documentEnd-1});
    }
    // Fill the second page across a loaded-window seam without advancing position.
    const warm = [app.state.current.novel?.id, app.state.readerSessionId, reader.scrollTop, reader.scrollHeight, key].join(':');
    if (!activeTurn && pageCount === 2 && documentEnd-reader.scrollTop < reader.clientHeight*3+8 && (warm !== warmKey || !sameWarmScope(warmScope)) && !sameWarmScope(warmPending)) {
      warmKey = warm;
      const before = reader.scrollHeight;
      const task={current:app.state.current,session:app.state.readerSessionId,chapter:app.state.current.chapterView,generation:warmGeneration};
      warmScope=warmPending=task;
      const valid=()=>enabled && !disposed && !pagePaused && !doc.hidden && pageCount===2 && sameWarmScope(task);
      Promise.resolve().then(() => {
        if (valid()) return options.extend?.(1);
      }).then(() => {
        if (valid() && reader.scrollHeight !== before) refresh();
      }).catch(error => {if(valid())options.onError?.(error);}).finally(()=>{if(warmPending===task)warmPending=null;});
    }
    let halfChanged=false;
    if(project){
      if(!activeTurn){const before=comicHalves.diagnostics();comicHalves.sync();const after=comicHalves.diagnostics();halfChanged=before?.id!==after?.id||before?.index!==after?.index||before?.direction!==after?.direction;}
      captureImageBoxes(indexScope);
      app.releaseDetachedComicInlineZoom?.();
    }
    if (!project && endChanged) pendingEndMeasure=true;
    if (project && (endChanged || pendingEndMeasure || halfChanged)) {
      pendingEndMeasure=false;
      if(!stagingSpread())options.onMeasure?.();
    }
  }
  function refresh({ layout = false, image = false, preserveTurns = false } = {}) {
    if (image) {
      // Image decode/load is NOT an explicit navigation or reader-geometry
      // preference change. A dimension-reserved image normally has identical
      // layout before and after decoding; its load event must not discard the
      // previously visited page starts or re-activate a stale text anchor.
      positionReflowPending=true;
      surface?.invalidate();
    }
    if (layout) {
      app.clearComicInlineZoom?.();
      // Explicit geometry-affecting updates invalidate a failed source edge.
      sourceRevision++;
      const preserveSpreadPosition=ownsCommittedSpread()&&measuredLogicalTopology===logicalTopology();
      if(!image && !preserveSpreadPosition)history=[];
      surface?.invalidate();
      if (!image && (!preparing || context!==app.state.current || layoutKey!==currentLayout())){
        cancel({preserveAnchor:true,preserveTurns,preserveSpreadPosition});
      }
      if(preserveSpreadPosition)positionReflowPending=true;
      if(!pagePaused && !doc.hidden && !(pageCount===2 && committedCursor))anchors.recheck();
    }
    // The settling loop already measures each preparation frame. Observed
    // mutations in this same layout do not need a second measurement loop.
    if (preparing && context===app.state.current && layoutKey===currentLayout()) return;
    if (!enabled || frame || disposed || pagePaused || doc.hidden) return;
    frame = win.requestAnimationFrame(() => { frame = 0; if(activeTurn?.destinationCursor){imageLayoutPending=true;return;} measure(); });
  }
  function snapshot({cover=false}={}) {
    cancelAnimation();
    if (!resolveReaderPageAnimationDuration(readerControlPrefs(app),pageCount)) return;
    overlay = surface?.snapshot({count:pageCount,offset:bounds?.secondOffset || 0,
      firstClip:bounds?.firstClip || 0,secondClip:bounds?.secondClip || 0,insetTop,insetBottom,
      maxSourceElements:PAGE_ANIMATION_MAX_SOURCE_ELEMENTS,maxSourceChars:PAGE_ANIMATION_MAX_SOURCE_CHARS});
    if (!overlay) return;
  }
  function alignTurnDestination(cursor,{allowRemount=false,silent=false}={}) {
    if(!cursor)return false;
    let remounted=false;
    const clampTop=top=>Math.max(0,Math.min(top,reader.scrollHeight-reader.clientHeight));
    let target=resolvePageContentCursorScrollTop(content,reader,cursor,insetTop);
    if(!Number.isFinite(target) && allowRemount){
      const hint=resolveVirtualCursorMountHint(ensureVirtualState(app),cursor);
      if(hint){
        remounted=true;
        const provisional=clampTop(hint.top);
        if(!silent)options.beforeMove?.(provisional,'page-virtual-cursor-stage');
        reader.scrollTop=provisional;
        options.prepareFrame?.({force:true,reason:'page-destination-remount'});
        target=resolvePageContentCursorScrollTop(content,reader,cursor,insetTop);
      }
    }
    // The source edge is still authoritative after a reflow, even if its new
    // pixel offset is smaller than the old spread's scrollTop.
    if(Number.isFinite(target)){
      target=clampTop(target);
      if(Math.abs(target-reader.scrollTop)>0.5){
        if(!silent)options.beforeMove?.(target,'page-filechar-reconcile');
        reader.scrollTop=target;expectedTop=reader.scrollTop;
      }
    }
    return remounted;
  }
  async function settleLayout(valid) {
    const current=app.state.current,session=app.state.readerSessionId,chapter=current?.chapterView;
    const token=intent,key=currentLayout();
    if(settling && settling.current===current && settling.session===session && settling.chapter===chapter && settling.token===token && settling.key===key && settling.preparing===preparing)return settling.promise;
    const inScope=()=>enabled&&!disposed&&!pagePaused&&!doc.hidden&&current===app.state.current&&session===app.state.readerSessionId&&chapter===current?.chapterView&&token===intent&&(!valid||valid());
    const transaction={current,session,chapter,token,key,preparing,promise:null};
    settling=transaction;
    let first=true, frames=0, correctionSerial=0;
    // Join callers for this layout instead of cancelling each other's settling.
    transaction.promise=Promise.resolve().then(()=>{
      if(settling!==transaction || !inScope())return false;
      return settler.wait({valid:inScope,prepare:()=>{
        frames++;
        // Reuse the mounted destination while measuring stability. Reconcile
        // its exact cursor around each virtual height/spacer update; only
        // force a remount if the source row has actually gone missing.
        const destination=activeTurn?.destinationCursor;
        if(destination){
          const before=reader.scrollTop;alignTurnDestination(destination);
          if(Math.abs(reader.scrollTop-before)>0.5)correctionSerial++;
        }
        options.prepareFrame?.({force:first});first=false;
        if(destination){
          const before=reader.scrollTop;
          const remounted=alignTurnDestination(destination,{allowRemount:true});
          if(remounted||Math.abs(reader.scrollTop-before)>0.5)correctionSerial++;
          // The post-render measurement must use the exact destination, not
          // stale pixels obtained before spacer/row height adoption.
        }
        // Layout settle may take several samples. Never clone full illustrated
        // projection trees on each sample; paint once after stable geometry.
        measure({project:false});
      },signature:()=>`${geometryKey}|${correctionSerial}`});
    }).then(ok=>{
      lastSettleFrames=frames;
      if(ok && inScope() && !activeTurn?.destinationCursor)measure();
      return ok;
    }).finally(()=>{if(settling===transaction)settling=null;});
    return transaction.promise;
  }
  function playAnimation(direction) {
    if (!overlay) return;
    const duration=resolveReaderPageAnimationDuration(readerControlPrefs(app),pageCount);
    const style=resolveReaderPageAnimationStyle(readerControlPrefs(app),pageCount);
    if (!duration || style==='none') { cancelAnimation();return; }
    const target=overlay;
    const incoming=surface.snapshot({count:pageCount,offset:bounds?.secondOffset || 0,
      firstClip:bounds?.firstClip || 0,secondClip:bounds?.secondClip || 0,insetTop,insetBottom,
      maxSourceElements:PAGE_ANIMATION_MAX_SOURCE_ELEMENTS,maxSourceChars:PAGE_ANIMATION_MAX_SOURCE_CHARS});
    // The destination can become more expensive after asynchronous layout.
    // Never animate with a missing incoming leaf; movement already committed.
    if (!incoming) { animationSkipReason=surface?.getDiagnostics?.().lastAnimationWork?.reason||"snapshot-unavailable";cancelAnimation(); return; }
    const handle=animateReaderPageTurn(target,incoming,{direction:reader.dataset?.comicDirection==='rtl'&&reader.classList.contains('reader-comic-book')?-direction:direction,width:reader.clientWidth,count:pageCount,
      duration,style,
      onFinish:()=>{if(overlay===target){animation=null;overlay=null;}}});
    if (overlay===target) animation=handle;
  }
  function previousMeasuredCursor(){
    let cursor=capturePageContentCursor(content,reader,(bounds?.previous||0)+insetTop);
    if(cursor?.kind==='illustration'){const {imageRatio,...edge}=cursor;cursor={...edge,phase:0,kind:'illustration-before'};}
    return cursor;
  }
  function savedBoundary(start,dir){
    if(!start)return null;
    if(dir<0)return chapterIndex.previous(start)||visitedBoundaries.previous(start)||null;
    return chapterIndex.next(start)||visitedBoundaries.next(start)||null;
  }
  function gapForDirection(start,plan,dir){
    const scope=pageSourceScope(),v=ensureVirtualState(app),loaded=app.state.loadedChunks;
    if(!scope||!loaded||chapterEdgeEvidence(scope,v,loaded,start,start).coverage!=='verified')return null;
    const saved=savedBoundary(start,dir);
    const savedEvidence=pageBoundaryRecoveryEvidence(scope,v,loaded,start,saved);
    if(savedEvidence.coverage==='gap')return savedEvidence;
    if(dir<0&&savedEvidence.coverage==='verified')return null;
    const measured=dir<0?previousMeasuredCursor():pageCount===2?(plan?.ok&&sameSourceCursor(plan.start,start)?plan.end:null):capturePageContentCursor(content,reader,(bounds?.next||0)+insetTop);
    const measuredEvidence=pageBoundaryRecoveryEvidence(scope,v,loaded,start,measured);
    if(measuredEvidence.coverage==='gap')return measuredEvidence;
    if(dir>0&&sameSourceCursor(terminalGap?.start,start))return terminalGap;
    // The projected geometry may stop at the truncated loaded window, with
    // no destination row to measure yet. Request only its adjacent chunk.
    if(saved&&stampPageBoundary(scope,v,saved))return null;
    const nearEdge=dir<0?reader.scrollTop+(bounds?.previous||0)<=1:reader.scrollTop+(bounds?.next||0)+insetTop>=documentEnd-1;
    if(!nearEdge)return null;
    const row=dir<0?v.rows?.find(r=>r.type==='body'):v.rows?.findLast(r=>r.type==='body');
    const chunk=Number(row?.chunk),missing=chunk+dir;
    if(Number.isSafeInteger(chunk)&&missing>=scope.first&&missing<=scope.last&&!loaded.has(missing)&&loaded.has(chunk))return {coverage:'gap',missing};
    return null;
  }
  async function turn(direction, source = 'page') {
    independentScan?.abort();
    if (!enabled || disposed || pagePaused || !app.state.current || reader.clientHeight <= 0 || reader.hidden || reader.style.display === 'none' || reader.ownerDocument.hidden || blocked()) return discardPendingTurns();
    if (activeTurn || queuedTurnScheduled) {
      // Rapid taps previously disappeared while the first turn was awaiting
      // a frame, extension, or an image-dependent layout settlement.
      // Retain quick multi-turn input, but do not build a long chain of
      // image-heavy layout work on constrained mobile WebKit devices.
      if (pendingTurns.length >= (imageHeavyTurn ? 2 : 4)) return false;
      const current=app.state.current,session=app.state.readerSessionId,chapter=current.chapterView;
      return new Promise(resolve=>pendingTurns.push({direction,source,current,session,chapter,resolve}));
    }
    // A burst of taps at an unresolved image/source edge must not launch
    // identical multi-frame measurement transactions repeatedly.
    const failed=failedTurnGate;
    if(failed && (pageCount===2||failed.retryGap) && failed.direction===Math.sign(direction) &&
        failed.context===app.state.current && failed.session===app.state.readerSessionId &&
        failed.chapter===app.state.current?.chapterView && failed.layout===currentLayout() &&
        Math.abs(failed.top-reader.scrollTop)<1 && failed.geometry===geometryKey &&
        failed.sourceRevision===sourceRevision && failed.sourceSignature===mountedSourceSignature() &&
        (!failed.retryGap || win.performance.now()-failed.at<1000)) return false;
    const startedAt=win.performance.now();
    let stop;
    const operation={stopped:new Promise(resolve=>{stop=resolve;}),cancel:()=>stop(),forwardFloor:null};
    activeTurn=operation;
    let turnSucceeded=false;
    lastTurnFailure=null;lastSettleFrames=0;
    // Release callers on cancellation even while the underlying fetch continues.
    const wait=work=>Promise.race([Promise.resolve(work),operation.stopped]);
    const current = app.state.current, session = app.state.readerSessionId, token = ++intent;
    const chapter=current.chapterView;
    operation.scope={current,session,chapter};
    const valid=()=>activeTurn===operation&&token===intent&&enabled&&!disposed&&!pagePaused&&!doc.hidden&&!blocked()&&current===app.state.current&&session===app.state.readerSessionId&&chapter===current.chapterView;
    let rollback=null;
    try {
      options.beforeTurn?.(source);
      app.clearComicInlineZoom?.({preserveMemory:true});
      app.state.readerPositionAnchorOwner?.cancel?.();
      anchors.cancel();
      const dir = direction < 0 ? -1 : 1;
      if(comicHalves.step(dir)){cancelAnimation();options.onComicHalfMove?.(dir,source);turnSucceeded=true;failedTurnGate=null;lastTurnFailure=null;return true;}
      const preflight=pageSourceScope()&&options.recoverGap?capturePageContentCursor(content,reader,insetTop):null;
      if(!preflight||!gapForDirection(preflight,spreadPlan,dir))await wait(options.extend?.(dir));
      if(!valid() || !await waitTurnFrame() || !valid())return false;
      if(spreadRebaseUnresolved){sourceRebaseAttempts=0;sourceRebaseId='';}
      measure({turnStart:true});
      if(pageCount===2&&spreadRebaseUnresolved){lastTurnFailure={reason:'committed-source-unresolved',at:win.performance.now()};return false;}
      // A heading-only offset is still the chapter start, not another page.
      const checkedStart=dir<0 && options.isAtStart?.()&&!gapForDirection(capturePageContentCursor(content,reader,insetTop),spreadPlan,dir);
      if(checkedStart && await wait(options.onBoundary?.(dir,source)))return false;
      if(!valid())return false;
      let from = reader.scrollTop;
      imageHeavyTurn=turnHasIllustration();
      let beforeCursor=pageCount===2||pageSourceScope() ? capturePageContentCursor(content,reader,insetTop) : null;
      rollback={from,cursor:beforeCursor};
      operation.originCursor=beforeCursor;
      // Capture the exact beginning of the next spread while the outgoing
      // virtual rows are still mounted. This survives image decoding and a
      // later recomputation of page pixel heights when its source is exact.
      let plan=pageCount===2 ? spreadPlan : (chapterScope()?measureSinglePagePlan(content,reader,bounds,insetTop):null);
      // Older than the rolling boundary window: replay only from a verified
      // sparse checkpoint and accept only an exact match to the current edge.
      if(dir<0&&beforeCursor&&!savedBoundary(beforeCursor,dir)&&options.readMeasurementChunk){
        const scope=chapterScope(),checkpoint=chapterIndex.checkpointBefore(beforeCursor);
        if(scope&&checkpoint){
          const abort=new AbortController();operation.stopped.then(()=>abort.abort());
          const revision=paginationGeometryRevision;
          const replayValid=()=>valid()&&revision===paginationGeometryRevision&&samePaginationScope(scope,chapterScope());
          const timer=win.setTimeout(()=>abort.abort(),15000);
          let replay;try{replay=await wait(scanIndependentChapter(app,scope,{read:(chunk,opts)=>options.readMeasurementChunk(chunk,{...opts,valid:replayValid}),valid:replayValid,signal:abort.signal,insetTop,insetBottom,pages:pageCount,checkpoint,target:beforeCursor,limits:{...CHAPTER_INDEPENDENT_LIMITS,chunks:64,pages:128,chars:2_000_000,ms:15000}}));}finally{win.clearTimeout(timer);abort.abort();}
          if(!replayValid())return false;
          lastIndependentScan=replay?.stats||null;
          const stamped=stampPageBoundary(scope,ensureVirtualState(app),beforeCursor);
          if(replay?.previous&&stamped)visitedBoundaries.record(replay.previous,stamped);
        }
      }
      // Explicit turns repair at most one proven gap in either direction.
      const gap=gapForDirection(beforeCursor,plan,dir);
      if(gap){
        const missing=gap.missing,scope=pageSourceScope(),origin=beforeCursor;
        const repairValid=()=>{
          if(!valid()||!scope)return false;
          const live=pageSourceScope();
          return !!live&&live.layout===scope.layout&&live.hash===scope.hash&&live.first===scope.first&&live.last===scope.last&&live.origin===scope.origin;
        };
        const failedGap=lastGapFailure;
        const sameFailedGap=failedGap&&failedGap.missing===missing&&failedGap.dir===dir&&sameSourceCursor(failedGap.origin,origin)&&
          ['current','session','chapter','hash','layout','origin','first','last'].every(k=>failedGap.scope?.[k]===scope?.[k]);
        if(sameFailedGap&&win.performance.now()-failedGap.at<1000){
          lastTurnFailure={reason:'chapter-source-gap',at:win.performance.now()};return false;
        }
        const rememberGapFailure=()=>{lastGapFailure={scope,origin,missing,dir,at:win.performance.now()};};
        const attempt=lastGapRecovery={pass:CHAPTER_GAP_RECOVERY_PASS,boundaryPass:PAGE_BOUNDARY_RECOVERY_PASS,chunk:missing,direction:dir,status:'requested'};
        if(!scope||!options.recoverGap||!repairValid()){
          attempt.status='unavailable';rememberGapFailure();lastTurnFailure={reason:'chapter-source-gap',at:win.performance.now()};return false;
        }
        // Pin the outgoing source throughout the insertion and settlement.
        operation.recoveryActive=true;operation.destinationCursor=origin;
        let loaded=false;
        try{loaded=await wait(options.recoverGap(missing,{valid:repairValid,direction:dir}));}
        catch(error){if(repairValid())options.onError?.(error);}
        if(!repairValid()){attempt.status='cancelled';return false;}
        preparing=true;
        alignTurnDestination(origin,{allowRemount:true});
        const settled=await settleLayout(repairValid);
        if(!repairValid()){attempt.status='cancelled';return false;}
        alignTurnDestination(origin,{allowRemount:true});
        const observed=capturePageContentCursor(content,reader,insetTop);
        preparing=false;operation.destinationCursor=null;
        if(!settled||!sameSourceCursor(origin,observed)){
          attempt.status='origin-unresolved';lastTurnFailure={reason:'chapter-gap-origin-unresolved',at:win.performance.now()};return false;
        }
        // Rollback now uses the exact re-aligned pixel position, not the old
        // pre-insertion offset. A failed request is not a page move.
        from=reader.scrollTop;beforeCursor=observed;rollback={from,cursor:origin};
        measure({turnStart:true});plan=pageCount===2?spreadPlan:measureSinglePagePlan(content,reader,bounds,insetTop);imageHeavyTurn=turnHasIllustration();
        if(!sameSourceCursor(origin,capturePageContentCursor(content,reader,insetTop))){
          attempt.status='origin-unresolved';lastTurnFailure={reason:'chapter-gap-origin-unresolved',at:win.performance.now()};return false;
        }
        if(!loaded||!app.state.loadedChunks?.has(missing)||gapForDirection(beforeCursor,plan,dir)){
          attempt.status=loaded&&app.state.loadedChunks?.has(missing)?'another-gap':'not-loaded';
          if(attempt.status==='not-loaded')rememberGapFailure();
          lastTurnFailure={reason:'chapter-source-gap',at:win.performance.now()};return false;
        }
        attempt.status='recovered';lastGapFailure=null;
      }
      // A source-identity-only spread may be committed. Never claim a
      // successful turn using a guessed pixel target in two-page mode.
      if(pageCount===2 && dir>0 && !atEnd && (!plan?.ok || !beforeCursor ||
           comparePageContentCursor(plan.start,beforeCursor)!==0)) {
        lastTurnFailure={reason:plan?.reason||'unresolved-start',at:win.performance.now()};
        return false;
      }
      const forwardCursor=dir>0&&!atEnd&&plan?.ok&&sameSourceCursor(plan.start,beforeCursor)&&
        (pageCount===2||chapterEdgeCoverage(chapterScope(),ensureVirtualState(app),app.state.loadedChunks,beforeCursor,plan.end)==='verified')?plan.end:null;
      if(forwardCursor&&chapterEdgeCoverage(chapterScope(),ensureVirtualState(app),app.state.loadedChunks,beforeCursor,forwardCursor)==='gap'){
        lastTurnFailure={reason:'chapter-source-gap',at:win.performance.now()};return false;
      }
      let target,reverseCursor=null,reverseEntry=null;
      if (dir < 0)forwardCommit=null;
      const indexedPrevious=dir<0?savedBoundary(beforeCursor,dir):null;
      if (dir < 0 && (indexedPrevious||history.length)) {
        const saved=indexedPrevious?{cursor:indexedPrevious}:history.at(-1);
        reverseEntry=indexedPrevious?(sameSourceCursor(history.at(-1)?.cursor,indexedPrevious)?history.at(-1):null):saved;
        if(indexedPrevious&&!reverseEntry)history=[];
        reverseCursor=saved?.cursor||null;
        const exactReverse=!!saved?.cursor&&(pageCount===2||!!indexedPrevious);
        if(exactReverse&&pageCount!==2)operation.recoveryActive=true;
        let restored=exactReverse
          ? resolvePageContentCursorScrollTop(content,reader,saved.cursor,insetTop) : null;
        // If a previously visited row was unmounted, stage only its indexed
        // virtual-row position; then confirm the *exact* cursor in fresh DOM.
        // Prefix pixels are never committed as a logical page destination.
        if(exactReverse && !Number.isFinite(restored)) {
          operation.destinationCursor=saved.cursor;
          const hint=resolveVirtualCursorMountHint(ensureVirtualState(app),saved.cursor);
          if(hint) {
            const provisional=Math.min(Math.max(0,hint.top),Math.max(0,reader.scrollHeight-reader.clientHeight));
            options.beforeMove?.(provisional,'page-virtual-cursor-stage');
            reader.scrollTop=provisional;
            if(!await settleLayout(valid) || !valid()){
              if(valid())lastTurnFailure={reason:'layout-not-settled',at:win.performance.now()};
              return false;
            }
            restored=resolvePageContentCursorScrollTop(content,reader,saved.cursor,insetTop);
          }
        }
        if((pageCount===2||exactReverse) && !Number.isFinite(restored)) {
          lastTurnFailure={reason:'unresolved-reverse-cursor',at:win.performance.now()};return false;
        }
        target=Number.isFinite(restored)?restored:(typeof saved==='number'?saved:saved?.top);
      }
      else if (dir > 0) {
        const exact=forwardCursor ? resolveForwardSpreadCursorTarget(content,reader,forwardCursor,insetTop,
          {from,geometryTarget:nextTop,maxDeviation:reader.clientHeight*2}) : null;
        if(pageCount===2 && !atEnd && !Number.isFinite(exact)) {
          lastTurnFailure={reason:'unresolved-forward-cursor',at:win.performance.now()};return false;
        }
        target=Number.isFinite(exact)?exact:(atEnd?from:nextTop);
      }
      else {
        if(pageCount===2){
          const previousCursor=previousMeasuredCursor();
          const exact=previousCursor && comparePageContentCursor(previousCursor,beforeCursor)<0
            ? resolvePageContentCursorScrollTop(content,reader,previousCursor,insetTop):null;
          if(!Number.isFinite(exact)) {
            lastTurnFailure={reason:'unresolved-previous-cursor',at:win.performance.now()};return false;
          }
          reverseCursor=previousCursor;
          target=exact;
        } else target = from + bounds.previous;
      }
      if(dir<0&&chapterEdgeEvidence(pageSourceScope(),ensureVirtualState(app),app.state.loadedChunks,beforeCursor,reverseCursor).coverage==='gap'){
        lastTurnFailure={reason:'chapter-reverse-source-gap',at:win.performance.now()};return false;
      }
      target = Math.min(Math.max(0,Number(target)||0),Math.max(0,reader.scrollHeight-reader.clientHeight));
      if (Math.abs(target-from) < 1) { if(!checkedStart)await wait(options.onBoundary?.(dir,source)); return false; }
      if (dir > 0)operation.forwardFloor=from+0.5;
      options.beforeMove?.(target,source);
      // With animation disabled, an outgoing visual copy is never displayed.
      // Skipping it avoids cloning a full page (and any inline illustrations).
      // Four full-size DOM page copies plus a rasterized illustration can
      // stall mobile Safari. Keep the logical turn, omit only its animation.
      if(imageHeavyTurn){animationSkipReason="illustration-work-budget";cancelAnimation();}
      else if(resolveReaderPageAnimationDuration(readerControlPrefs(app),pageCount)>0){snapshot({cover:true});animationSkipReason=overlay?"":surface?.getDiagnostics?.().lastAnimationWork?.reason||"snapshot-unavailable";}
      else animationSkipReason="preference-disabled";
      const destinationCursor=dir>0?forwardCursor:reverseCursor;
      operation.destinationCursor=destinationCursor;
      if(pageCount===1&&destinationCursor)operation.recoveryActive=true;
      reader.scrollTop = target; expectedTop = reader.scrollTop;
      preparing=true;
      let settled=await settleLayout(valid);
      if(settled && valid() && alignTurnDestination(destinationCursor,{allowRemount:true})){
        settled=await settleLayout(valid);
        if(settled && valid())alignTurnDestination(destinationCursor);
      }
      if(!settled){
        if(activeTurn===operation)cancelAnimation();
        if(valid())lastTurnFailure={reason:'layout-not-settled',at:win.performance.now()};
        return false;
      }
      if(!valid())return false;
      preparing=false;
      // Single-page mode still uses a geometric destination. Two-page mode
      // checks the exact source edge below, independently of the old pixels.
      if(pageCount!==2 && dir>0 && reader.scrollTop < from+0.5){
        const max=Math.max(0,reader.scrollHeight-reader.clientHeight);
        const recover=Math.min(max,Math.max(target,from+1));
        if(recover>from+0.5){
          options.beforeMove?.(recover,'page-layout-recovery');
          reader.scrollTop=recover;expectedTop=reader.scrollTop;
          measure();
        }
        if(reader.scrollTop<from+0.5){
          cancelAnimation();return false;
        }
      }
      const afterCursor=pageCount===2||pageSourceScope() ? capturePageContentCursor(content,reader,insetTop) : null;
      const cursorAdvance=validatePageCursorAdvance(pageCount===2||destinationCursor?beforeCursor:null,afterCursor,dir);
      if((pageCount===2||destinationCursor) && (!afterCursor||!destinationCursor||comparePageContentCursor(afterCursor,destinationCursor)!==0||(operation.recoveryActive&&afterCursor.rowId!==destinationCursor.rowId))) {
        const failedTop=reader.scrollTop;
        const restore=beforeCursor ? resolvePageContentCursorScrollTop(content,reader,beforeCursor,insetTop) : null;
        options.beforeMove?.(Number.isFinite(restore)?restore:from,'page-source-commit-rejected');
        reader.scrollTop=Number.isFinite(restore)?restore:from;expectedTop=reader.scrollTop;
        lastTurnFailure={reason:'source-commit-mismatch',at:win.performance.now(),expected:destinationCursor,observed:afterCursor,top:failedTop};
        cancelAnimation();measure();return false;
      }
      // A turn is never successful if two independently verified source
      // cursors show the same or earlier content. Restore the previous edge
      // rather than recording a fake advance and repeating the right leaf.
      if(cursorAdvance.known && !cursorAdvance.valid){
        const restore=beforeCursor ? resolvePageContentCursorScrollTop(content,reader,beforeCursor,insetTop) : null;
        options.beforeMove?.(Number.isFinite(restore)?restore:from,'page-cursor-nonadvance');
        reader.scrollTop=Number.isFinite(restore)?restore:from;
        expectedTop=reader.scrollTop;
        lastTurnFailure={reason:'cursor-nonadvance',at:win.performance.now()};
        cancelAnimation();measure();return false;
      }
      if(chapterEdgeEvidence(pageSourceScope(),ensureVirtualState(app),app.state.loadedChunks,beforeCursor,afterCursor).coverage==='gap'){
        lastTurnFailure={reason:dir>0?'chapter-source-gap':'chapter-reverse-source-gap',at:win.performance.now()};cancelAnimation();return false;
      }
      if(dir<0&&beforeCursor&&afterCursor){
        reverseTrail.push({from:afterCursor,to:beforeCursor});
        if(reverseTrail.length>128)reverseTrail.shift();
      }
      if(pageCount===2&&dir>0){
        const returning=reverseTrail.at(-1);
        if(returning&&comparePageContentCursor(beforeCursor,returning.from)===0){
          if(comparePageContentCursor(afterCursor,returning.to)===0)reverseTrail.pop();
          else reverseTrail=[];
        }else reverseTrail=[];
      }
      if(dir<0){
        const scope=pageSourceScope(),v=ensureVirtualState(app);
        const start=stampPageBoundary(scope,v,afterCursor),end=stampPageBoundary(scope,v,beforeCursor);
        if(start&&end&&chapterEdgeCoverage(scope,v,app.state.loadedChunks,afterCursor,beforeCursor)==='verified')visitedBoundaries.record(start,end,{reverse:true});
      }
      if(dir<0 && reverseEntry && history.at(-1)===reverseEntry)history.pop();
      if(dir>0){
        const scope=pageSourceScope(),v=ensureVirtualState(app);
        const stampedStart=stampPageBoundary(scope,v,beforeCursor),stampedEnd=stampPageBoundary(scope,v,afterCursor);
        if(stampedStart&&stampedEnd&&chapterEdgeCoverage(scope,v,app.state.loadedChunks,beforeCursor,afterCursor)==='verified'){
          visitedBoundaries.record(stampedStart,stampedEnd);
          
        }
        history.push({top:from,cursor:pageCount===2?beforeCursor:null});
        if(history.length>128)history.shift();
        forwardCommit={top:reader.scrollTop,at:win.performance.now(),context:current,session,chapter,layout:currentLayout()};
      }
      // Record cursor evidence for diagnostics and subsequent stabilization.
      // Do not auto-skip content when DOM text offsets have not been mapped
      // precisely; legacy geometry remains the fallback for unknown cursors.
      if(pageCount===2||chapterScope()) {
        if(dir>0 && destinationCursor && cursorAdvance.known && cursorAdvance.valid){
          if(chapterEdgeCoverage(chapterScope(),ensureVirtualState(app),app.state.loadedChunks,beforeCursor,afterCursor)==='verified'){
            const tail=chapterIndex.tail();
            if(chapterIndex.record(stampPageBoundary(chapterScope(),ensureVirtualState(app),beforeCursor)||beforeCursor,stampPageBoundary(chapterScope(),ensureVirtualState(app),afterCursor)||afterCursor)&&!sameSourceCursor(tail,chapterIndex.tail())){
              chapterScanAttempts=0;chapterScanStatus='forward prefix extended';
            }
          }
          if(pageCount===2)pageLedger.record({start:beforeCursor,leftEnd:plan?.leftEnd||null,end:afterCursor,source:'forward',pixelStart:from,pixelEnd:reader.scrollTop});
        } else if(dir<0) {
          // Reverse navigation is a rewind, never a new consumed interval.
          pageLedger.reset();
        }
        committedCursor=pageCount===2&&afterCursor ? {cursor:afterCursor,current,session,chapter,layout:currentLayout()} : null;
      }
      spreadRebaseUnresolved=false;
      if(destinationCursor)measure();
      lastCursorTurn={before:beforeCursor,after:afterCursor,forwardStart:forwardCursor,...cursorAdvance,direction:dir,
        layout:currentLayout(),session,at:win.performance.now()};
      comicHalves.sync(dir<0?'last':'first');
      playAnimation(dir);
      operation.committed=true;
      options.onMove?.(dir,source);
      refresh();turnSucceeded=true;failedTurnGate=null;lastTurnFailure=null;return true;
    } catch (error) { if(valid()){cancelAnimation();options.onError?.(error);} return false; }
    finally { if(activeTurn===operation){
      const failureInScope=valid();
      pageTurnTimings.push({ms:Math.round(Math.max(0,win.performance.now()-startedAt)),ok:turnSucceeded,pages:pageCount});
      if(pageTurnTimings.length>64)pageTurnTimings.shift();
      // Retain bounded, content-free diagnostics for the next user report.
      // The prior failure must not disappear merely because the next tap starts.
      if(pageCount===2){recentSpreadTurns.push({pass:'spread-turn-v1206',direction:Math.sign(direction),source:String(source).slice(0,40),ok:turnSucceeded,reason:lastTurnFailure?.reason||(turnSucceeded?'committed':'boundary-or-cancelled'),before:rollback?.cursor||null,expected:operation.destinationCursor||null,observed:turnSucceeded?lastCursorTurn?.after||null:lastTurnFailure?.observed||null,top:reader.scrollTop,settleFrames:lastSettleFrames,at:Date.now()});if(recentSpreadTurns.length>16)recentSpreadTurns.shift();}
      // A failed mount/settlement is not a navigation. Keep the old source
      // edge and reverse history unless a newer navigation owns the reader.
      if(!turnSucceeded && valid() && rollback){
        const exact=rollback.cursor?resolvePageContentCursorScrollTop(content,reader,rollback.cursor,insetTop):null;
        const restore=Number.isFinite(exact)?exact:rollback.from;
        forwardCommit=null;
        if(Math.abs(reader.scrollTop-restore)>0.5){options.beforeMove?.(restore,'page-transaction-rollback');reader.scrollTop=restore;expectedTop=reader.scrollTop;measure();}
      }
      preparing=false;activeTurn=null;imageHeavyTurn=false;
      if(!turnSucceeded&&failureInScope&&rollback){try{options.onTurnRollback?.();}catch(error){console.error(error);}}
      const deferredLayoutChange=fontLayoutPending||imageLayoutPending;
      if(fontLayoutPending){fontLayoutPending=false;imageLayoutPending=false;refresh({layout:true,preserveTurns:true});}
      else if(imageLayoutPending){imageLayoutPending=false;refresh({image:true});}
      if(!turnSucceeded) {
        // A real source/settlement failure remains blocked until content or
        // layout changes, not merely until an arbitrary cooldown expires.
        // Do not block legitimate end-of-chapter boundary actions.
        failedTurnGate=failureInScope && !deferredLayoutChange && lastTurnFailure?.reason ? {direction:Math.sign(direction),context:current,
          session,chapter,layout:currentLayout(),top:reader.scrollTop,geometry:geometryKey,
          sourceRevision,sourceSignature:mountedSourceSignature(),retryGap:/^chapter-(?:reverse-)?source-gap$|^chapter-gap-origin-unresolved$/.test(lastTurnFailure.reason),at:win.performance.now()}:null;
        // Failure at the same source edge cannot be fixed by replaying 4 more
        // queued identical moves. Releasing them avoids a frozen main thread.
        while(pendingTurns.length){droppedQueuedTurns++;pendingTurns.shift().resolve(false);}
      }
      if(failureInScope)try{options.onTurnFinished?.({repaired:operation.recoveryActive===true});}catch(error){console.error(error);}
      const queued=turnSucceeded ? pendingTurns.shift() : null;
      if(queued){
        const generation=intent;
        queuedTurnScheduled=true;
        Promise.resolve().then(()=>{
          queuedTurnScheduled=false;
          // A cancelled generation must never drain a newer navigation queue.
          if(generation!==intent)return false;
          if(!enabled||disposed||pagePaused||doc.hidden||queued.current!==app.state.current||queued.session!==app.state.readerSessionId||queued.chapter!==app.state.current?.chapterView)return discardPendingTurns();
          return turn(queued.direction,queued.source);
        }).then(queued.resolve,()=>queued.resolve(false));
      }
    } }
  }
  const wheel = event => {
    if (!enabled) { anchors.cancel();return; }
    if (reader.ownerDocument.body?.classList?.contains('modal-layer-open') || reader.ownerDocument.body?.classList?.contains('settings-page-active')) return;
    if (!enabled || event.ctrlKey || event.metaKey || readerControlPrefs(app).textSelectionMode || !app.state.current) return;
    if (event.target?.closest?.('button,input,textarea,select,a,[contenteditable="true"]')) return;
    event.preventDefault();
    const now = win.performance.now();
    if (now-wheelAt > 180) { wheelAmount=0; wheelLocked=false; }
    wheelAt=now;
    if (wheelLocked) return;
    const raw = Math.abs(event.deltaX)>Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const delta = raw * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? reader.clientHeight : 1);
    if (Math.sign(wheelAmount)!==Math.sign(delta)) wheelAmount=0;
    wheelAmount+=delta;
    if (Math.abs(wheelAmount)>=60) {
      wheelLocked=true;
      if (now-wheelTurnAt<260) return;
      wheelTurnAt=now; const dir=Math.sign(wheelAmount); wheelAmount=0; void turn(dir,'wheel-page');
    }
  };
  reader.addEventListener('wheel',wheel,{passive:false});
  const observer = win.MutationObserver ? new win.MutationObserver(records => {
    if (!enabled || disposed || pagePaused || doc.hidden) return;
    // Loading/decoding/style metadata updates on a reserved image frequently
    // fire MutationObserver even when its geometry is pixel-identical. Do not
    // discard the projection or request another layout pass for these.
    const ignorable=records?.length>0 && records.every(record =>
      isIgnorableReaderSourceMutation(record,sameImageBox));
    if(ignorable)return;
    sourceRevision++;
    surface?.invalidate();
    const imageMutation=records?.some(record=>record.target?.tagName==='IMG' &&
      ['src','srcset','width','height','style'].includes(record.attributeName) && !sameImageBox(record.target));
    // Replacing a virtual row or changing its spacer can shift an image
    // without an IMG attribute mutation. Treat source changes as reflows too.
    if(imageMutation)for(const record of records)if(record.target?.tagName==='IMG'&&!sameImageBox(record.target))invalidateChapterImage(record.target);
    const reflow=!!imageMutation||ownsCommittedSpread();
    if(reflow && activeTurn){imageLayoutPending=true;return;}
    refresh({image:reflow});
  }) : null;
  const resize = win.ResizeObserver ? new win.ResizeObserver(() => {
    if (enabled && !disposed && !pagePaused && !doc.hidden) {
      const layout=currentLayout()!==layoutKey;
      const image=!layout&&pageCount===2&&ownsCommittedSpread()&&Math.abs(reader.scrollHeight-imageGeometryScrollHeight)>=1;
      if(image&&activeTurn){imageLayoutPending=true;return;}
      refresh({layout,image});
    }
  }) : null;
  const imageLoad = event => {
    if (!enabled || disposed || pagePaused || doc.hidden || (event?.target && event.target.tagName !== 'IMG')) return;
    // A correctly reserved image already occupied its final CSS box. Pixel
    // decoding repaints that box but must not move the page or wipe history.
    if(sameImageBox(event.target)){if(!activeTurn){const before=comicHalves.diagnostics();comicHalves.sync();const after=comicHalves.diagnostics();if(before?.id!==after?.id||before?.index!==after?.index||before?.direction!==after?.direction)options.onMeasure?.();}else imageLayoutPending=true;return;}
    invalidateChapterImage(event.target);
    sourceRevision++;
    // A late image must not cancel an active turn or erase its prepared
    // destination. Recompute from the new intrinsic geometry afterwards.
    if(activeTurn){imageLayoutPending=true;surface?.invalidate();return;}
    refresh({image:true});
  };
  const fontLoad = () => {
    paginationGeometryRevision++;independentScan?.abort();
    if (!enabled || disposed || pagePaused || doc.hidden) return;
    chapterIndex.reset();visitedBoundaries.reset();chapterImageBoxes.clear();chapterScanAttempts=0;
    sourceRevision++;
    // A font swap changes line breaks. Defer its full reflow until an active
    // turn has finished rather than cancelling a legitimate forward tap.
    if(activeTurn){fontLayoutPending=true;return;}
    refresh({layout:true,preserveTurns:true});
  };
  let observing = false;
  const startObservers = () => {
    if (observing || !enabled || disposed || pagePaused || doc.hidden) return;
    observing = true;
    observer?.observe(content,{childList:true,subtree:true,characterData:true,attributes:true,attributeOldValue:true});
    resize?.observe(reader);resize?.observe(content);
    content.addEventListener('load',imageLoad,true);
    doc.fonts?.addEventListener?.('loadingdone',fontLoad);
  };
  const stopObservers = () => {
    if (!observing) return;
    observing = false;
    observer?.disconnect(); resize?.disconnect();
    content.removeEventListener('load',imageLoad,true);
    doc.fonts?.removeEventListener?.('loadingdone',fontLoad);
  };
  const pause = () => { stopObservers();cancel({preserveAnchor:true,preserveSpreadPosition:ownsCommittedSpread()});anchors.pause();if(frame)win.cancelAnimationFrame(frame);frame=0; };
  const visibility = () => { if (doc.hidden) pause(); else if(!pagePaused){ startObservers(); refresh({layout:true});} };
  const leave = () => { pagePaused = true; pause(); };
  const resume = () => { if(pagePaused){pagePaused=false;startObservers();refresh({layout:true});} };
  doc.addEventListener?.('visibilitychange',visibility);
  win.addEventListener?.('pagehide',leave);win.addEventListener?.('pageshow',resume);
  function clearStyles() {
    for (const figure of content.querySelectorAll?.('.reader-illustration.reader-page-illustration-deferred') || [])
      figure.classList?.remove('reader-page-illustration-deferred');
    for (const key of ['--reader-page-bottom-clip','--reader-page-height','--reader-page-start','--reader-page-end','--reader-page-max-width','--reader-page-inset-top']) reader.style.removeProperty(key);
  }
  return {
    turn, refresh, cancel,settleLayout,
    captureComicHalf:address=>captureLogicalComicHalf(app,address)||comicHalves.capture(address),
    canStepComicHalf:direction=>comicHalves.canStep(direction),
    restoreComicHalf(cursor){
      const target=logicalComicRestoreTarget(app,cursor);
      if(target!==null){cancel();options.beforeAnchorRestore?.(target);reader.scrollTop=target;expectedTop=reader.scrollTop;measure();options.onComicHalfMove?.(0,'comic-half-restore');return true;}
      const restored=comicHalves.restore(cursor);if(restored)options.onComicHalfMove?.(0,'comic-half-restore');return restored;
    },
    ownsCommittedSpreadPosition:()=>enabled&&!disposed&&ownsCommittedSpread(),
    ownsActiveSpreadPosition:()=>enabled&&!disposed&&(ownsActiveSpread()||stagingIndependent()),
    isStagingSpreadPosition:()=>enabled&&!disposed&&stagingSpread(),
    deferPassiveSpreadAnchor(){
      if(stagingIndependent())return true;
      if(!enabled||disposed||(pageCount!==2&&!activeTurn?.recoveryActive)||!app.state.current)return false;
      const end=app.state.readerPositionAnchorOwner;
      if(end?.kind==='chapter-end'&&end.isInScope?.()){end.recheck?.();return true;}
      if(!ownsCommittedSpread()&&!ownsActiveSpread())return false;
      // During a turn, its destination transaction owns the next measurement.
      // Never schedule an independent rebase midway through that transaction.
      if(activeTurn)return true;
      if(!pagePaused&&!doc.hidden)refresh({image:true});
      return true;
    },
    getContentCursorDiagnostics:()=>({runtimePass:'spread-controller-v1207',enabled,pageCount,active:ownsActiveSpread(),committed:ownsCommittedSpread(),staging:stagingSpread(),...(lastCursorTurn||{}),ledger:pageLedger.entries(),
      spread:spreadPlan,pageTurnLatency:pageTurnLatency(),lastTurnFailure,partialIllustrationCount,lastSettleFrames,droppedQueuedTurns,spreadRebaseUnresolved,recentSpreadTurns:recentSpreadTurns.slice(),
      chapterIndex:{...chapterIndex.diagnostics(),independentScan:lastIndependentScan,scanStatus:chapterScanStatus,attempts:chapterScanAttempts,scanWindow:lastChapterScanWindow,gapRecoveryPass:CHAPTER_GAP_RECOVERY_PASS,boundaryRecoveryPass:PAGE_BOUNDARY_RECOVERY_PASS,visitedBoundaryCount:visitedBoundaries.count(),lastGapRecovery},
      projection:surface?.getDiagnostics?.()||null,animationSkipReason,comicHalf:comicHalves.diagnostics(),
      virtualMountHint:lastCursorTurn?.after ? resolveVirtualCursorMountHint(ensureVirtualState(app),lastCursorTurn.after) : null}),
    prepareIndependentChapterEnd,
    isChapterIndexPending:()=>chapterScanStatus==='bounded scan pending',
    alignEnd() {
      if(!enabled || disposed || pagePaused || doc.hidden)return false;
      const from=reader.scrollTop;
      cancel();measure({project:false});
      const scope=chapterScope();
      if(scope){
        let terminal=chapterIndex.last();
        if(!terminal&&chapterScanAttempts<CHAPTER_SCAN_MAX_ATTEMPTS){
          chapterScanAttempts++;
          let result;try{result=scanChapterEnd(scope);}catch(error){chapterScanStatus='probe failed';result='unavailable';options.onError?.(error);}
          if(result==='pending'&&chapterScanAttempts<CHAPTER_SCAN_MAX_ATTEMPTS){measure();return false;}
          if(result==='complete')terminal=chapterIndex.last();
          if(result==='unavailable')chapterScanAttempts=CHAPTER_SCAN_MAX_ATTEMPTS;
        }
        if(terminal){
          alignTurnDestination(terminal,{allowRemount:true});
          options.prepareFrame?.({force:true,reason:'chapter-index-terminal'});
          alignTurnDestination(terminal,{allowRemount:true});
          const observed=capturePageContentCursor(content,reader,insetTop);
          if(sameSourceCursor(terminal,observed)){
            committedCursor={cursor:terminal,current:app.state.current,session:app.state.readerSessionId,chapter:app.state.current?.chapterView,layout:currentLayout()};
            expectedTop=reader.scrollTop;measure();
            if(atEnd){chapterScanStatus='canonical terminal';options.onAnchorRestored?.();return true;}
          }
          chapterIndex.invalidateFrom(terminal.fileChar);chapterScanStatus='terminal requires remeasurement';
        }
        chapterScanStatus+='; legacy end fallback';
      }
      // If the final chunk is not loaded, don't treat the current loaded
      // window as the chapter end. When it is loaded but virtualized, stage
      // its estimated tail once and ask the real mount path to materialize it.
      const lastChunk=Number(app.state.current?.chapterView?.lastChunk||app.state.current?.totalChunks);
      if(Number.isSafeInteger(lastChunk)&&lastChunk>0&&app.state.loadedChunks?.has?.(lastChunk)===false){measure();return false;}
      let probe=Math.max(0,Math.ceil(documentEnd-reader.clientHeight+insetBottom));
      options.beforeAnchorRestore?.(probe);reader.scrollTop=probe;
      if(pageCount===2&&!terminalTailMounted){
        options.prepareFrame?.({force:true,reason:'chapter-end-mount'});
        measure({project:false});
        if(!terminalTailMounted){measure();return false;}
        probe=Math.max(0,Math.ceil(documentEnd-reader.clientHeight+insetBottom));
        if(Math.abs(reader.scrollTop-probe)>0.5){options.beforeAnchorRestore?.(probe);reader.scrollTop=probe;}
      }
      const boxes=collectReaderPageBoxes(reader,content,pageCount);
      const line=resolveReaderPageEndStart(boxes,insetTop);
      const edge=pageCount===2?resolveTerminalIllustrationStart(boxes,insetTop,reader.clientHeight-insetTop-insetBottom,line):line;
      const target=Math.max(0,Math.round(reader.scrollTop+edge-insetTop));
      options.beforeAnchorRestore?.(target);reader.scrollTop=target;expectedTop=reader.scrollTop;
      // The end aligner also must commit a source coordinate in spread mode;
      // a pixel-only aligned page is not a successful logical navigation.
      if(pageCount===2){
        const cursor=capturePageContentCursor(content,reader,insetTop);
        if(!cursor){
          reader.scrollTop=from;expectedTop=from;
          lastTurnFailure={reason:'end-alignment-unresolved-source',at:win.performance.now()};
          measure();return false;
        }
        committedCursor={cursor,current:app.state.current,session:app.state.readerSessionId,
          chapter:app.state.current?.chapterView,layout:currentLayout()};
      }
      measure();comicHalves.sync('last');
      if(pageCount===2&&!atEnd)return false;
      options.onAnchorRestored?.();return true;
    },
    captureSnapshot() {
      if(!enabled||disposed||pagePaused||doc.hidden||!app.state.current)return null;
      measure();const rect=reader.getBoundingClientRect();
      const root=surface.snapshot({count:pageCount,offset:bounds?.secondOffset||0,firstClip:bounds?.firstClip||0,secondClip:bounds?.secondClip||0,insetTop,insetBottom});
      root.remove();return {root,count:pageCount,width:reader.clientWidth,height:reader.clientHeight,left:rect.left,top:rect.top,novelId:app.state.current.novel.id};
    },
    isAtEnd:() => enabled && atEnd && !spreadRebaseUnresolved && !positionReflowPending && !imageLayoutPending && !fontLayoutPending && comicHalves.diagnostics()?.index!==0 && context===app.state.current && measuredSession===app.state.readerSessionId &&
      measuredChapter===app.state.current?.chapterView && layoutKey===currentLayout() && expectedTop!==null && Math.abs(reader.scrollTop-expectedTop)<=3,
    setEnabled(value) {
      const selectedStyle=resolveReaderPageAnimationStyle(readerControlPrefs(app));
      if(animationStyle!==selectedStyle){cancelAnimation();app.state.readerNavigationAnimation?.cancel();}animationStyle=selectedStyle;
      const next = !!value, count = Number(readerControlPrefs(app).readerPageCount) === 2 ? 2 : 1;
      const width = Number(readerAppearancePrefs(app).width) || 680;
      const maxWidth = width >= 9999 ? '100000px' : `${Math.min(1400,Math.max(320,width))}px`;
      if (next === enabled && (!next || count === pageCount)) {
        if (!resolveReaderPageAnimationDuration(readerControlPrefs(app),pageCount)) cancelAnimation();
        if (enabled) setPageStyle('--reader-page-max-width',maxWidth);
        refresh(); return;
      }
      app.state.readerNavigationAnimation?.cancel();
      const columnsChanged = (enabled && pageCount === 2) !== (next && count === 2);
      const atStart = reader.scrollTop <= 1;
      const textAnchor=anchors.capture();
      const anchor = options.capture?.(textAnchor, { columnsChanged });
      app.clearComicInlineZoom?.();
      comicHalves.reset();
      enabled=next; pageCount=count; cancel({preserveAnchor:true}); expectedTop=null; atEnd=false; warmKey='';
      if (enabled) startObservers(); else stopObservers();
      reader.classList.toggle('reader-paged',enabled);
      reader.classList.toggle('reader-spread',enabled && pageCount === 2);
      if (enabled) setPageStyle('--reader-page-max-width',maxWidth);
      if (enabled && !surface) surface=createReaderPageSurface(reader,content);
      if (!enabled) {
        chapterIndex.reset();visitedBoundaries.reset();chapterImageBoxes.clear();chapterScanAttempts=0;
        for(const figure of content.querySelectorAll?.('.reader-illustration-page-deferred, .reader-page-illustration-deferred')||[])
          figure.classList?.remove('reader-page-illustration-deferred');
        surface?.dispose(); surface=null; clearStyles();
      }
      options.relayout?.(anchor);
      if (atStart) {
        if (reader.scrollTop !== 0) { options.beforeAnchorRestore?.(0);reader.scrollTop=0; }
        anchors.cancel();
      } else anchors.restore(textAnchor,{alignStart:next});
      if (pagePaused || doc.hidden) anchors.pause();
      refresh();
    },
    dispose() {
      comicHalves.reset();chapterIndex.reset();visitedBoundaries.reset();chapterImageBoxes.clear();
      stopObservers(); disposed=true; enabled=false; cancel();anchors.dispose();
      reader.removeEventListener('wheel',wheel);
      doc.removeEventListener?.('visibilitychange',visibility);
      win.removeEventListener?.('pagehide',leave);win.removeEventListener?.('pageshow',resume);
      if (frame) win.cancelAnimationFrame(frame);
      for(const figure of content.querySelectorAll?.('.reader-page-illustration-deferred')||[])
        figure.classList?.remove('reader-page-illustration-deferred');
      reader.classList.remove('reader-paged'); reader.classList.remove('reader-spread'); surface?.dispose(); surface=null; clearStyles();
    }
  };
}
