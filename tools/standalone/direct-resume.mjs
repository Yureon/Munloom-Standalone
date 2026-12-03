import {loadLocalState,updateLocalState} from './scripts/rebuild/local/library-store.mjs';
import {mergeProgressByFreshness} from './scripts/rebuild/features/sync/progress-freshness-merge.mjs';
const validId=id=>typeof id==='string'&&/^local-[a-f0-9]{64}$/.test(id);
// Direct source identities are revision scoped. Keep the ordinary chapter
// relocation path when a saved content hash contradicts the current source.
export function directResumeOptions(novel,snapshot,options){
 if(!validId(novel?.id)||snapshot?.novelId!==novel.id||!Number.isSafeInteger(snapshot.globalBlockIndex)||snapshot.globalBlockIndex<0||!Number.isSafeInteger(snapshot.chunk)||snapshot.chunk<1)return options;
 if(snapshot.chapterAnchor?.contentHash&&snapshot.chapterAnchor.contentHash!==novel.contentHash)return options;
 return {...options,chunk:snapshot.chunk,totalChunks:snapshot.totalChunks??options.totalChunks,globalBlockIndex:snapshot.globalBlockIndex,blockIndex:snapshot.blockIndex,charIndex:snapshot.charIndex??undefined,fileCharIndex:snapshot.fileCharIndex??undefined,source:'standalone-direct-resume'};
}
// Capture the confirmed per-ID row before common bootstrap/hydration can
// create a newer-looking initial viewport snapshot in the other progress store.
export async function captureDirectResume(id,read=loadLocalState){
 if(!validId(id))return null;
 try{const saved=await read('reader-state'),row=saved?.shared?.progress?.byNovel?.[id];
 return row?.novelId===id&&Number.isSafeInteger(row.globalBlockIndex)&&row.globalBlockIndex>=0&&Number.isSafeInteger(row.chunk)&&row.chunk>=1?row:null;}catch{return null;}
}
export async function readDirectResume(novel,snapshot,read=loadLocalState,initial=null){
 if(!validId(novel?.id))return snapshot;
 // Canonical direct progress is committed on every actual direct reading save.
 // Never let a hydrated bootstrap snapshot supersede this row solely by time.
 if(initial?.novelId===novel.id)return initial;
 return await captureDirectResume(novel.id,read)||snapshot;
}
// Observe a settled viewport, not a one-frame match. A bounded wait also
// covers the common reader's debounced resize and measured row correction.
// Do not hold or override a newer input, a new session or hidden reader.
export async function observeDirectViewport(app,expected,valid,{now=()=>performance.now(),pause=()=>new Promise(r=>setTimeout(r,50)),quiet=500,limit=2200}={}){
 const deadline=now()+limit;let previous='',since=now(),sample;
 while(valid()){
  const r=app.els?.reader,v=app.state.readerVirtual;
  if(!r||r.ownerDocument?.hidden)return {status:'cancelled'};
  const a=app.reader.getViewportAddress(),block=a?.globalBlockIndex;
  const pending=!!(v?.pendingScrollTarget||v?.pendingFocusRaf||v?.pendingViewportTransitionAnchor||v?.pendingSliderMeasureTarget||v?.measureRaf||v?.renderRaf||r.ownerDocument?.fonts?.status==='loading');
  sample={block,top:Math.round(r.scrollTop),height:r.clientHeight,scrollHeight:r.scrollHeight,width:r.clientWidth,pending};
  const signature=JSON.stringify(sample);if(pending||!r.clientHeight||!Number.isFinite(block)||signature!==previous){previous=signature;since=now();}
  else if(now()-since>=quiet)return {status:Math.abs(block-expected)<=2?'matched':'drifted',...sample};
  if(now()>=deadline)return {status:'unsettled',...sample};
  await pause();
 }
 return {status:'cancelled'};
}
// One correction only, after geometry settles. A real input supersedes it.
export async function stabilizeDirectSeek(app,expected,valid,reapply,observe=observeDirectViewport){
 const before=await observe(app,expected,valid);if(before.status!=='drifted'||!valid())return before.status;
 const nextValid=reapply();if(typeof nextValid!=='function')return 'cancelled';
 const after=await observe(app,expected,nextValid);return after.status==='matched'?'reapplied':after.status;
}
// Exact same-revision resume. Keep paged/comic navigation on the common path.
export async function settleDirectResume(app,novel,options,opened,inputVersion,observe=observeDirectViewport){
 const current=app.state.current,session=app.state.readerSessionId,chapter=current?.chapterView;
 const valid=()=>app.state.current===current&&app.state.readerSessionId===session&&current?.chapterView===chapter&&Number(app.state.readerPositionInputVersion||0)===inputVersion&&!app.state.standaloneExitPending&&app.state.prefs?.readerReadingMode!=='paged';
 if(options.source!=='standalone-direct-resume'||novel.isComic||current!==opened||current?.novel?.id!==novel.id||!novel.contentHash||current.contentHash!==novel.contentHash||!valid())return 'skipped';
 const expected=options.globalBlockIndex;if(!Number.isSafeInteger(expected)||expected<0)return 'skipped';
 const result=await observe(app,expected,valid);if(!valid())return 'skipped';
 if(result.status==='matched')return 'already-positioned';
 if(result.status!=='drifted')return result.status;
 const corrected=await app.reader.goBlock(expected,{charIndex:options.charIndex,align:'start',standaloneResumeCorrection:true});
 return corrected||'reapplied';
}
export async function persistDirectProgress(snapshot,write=updateLocalState){
 if(!validId(snapshot?.novelId)||!Number.isFinite(snapshot.ts)||snapshot.ts<=0||!Number.isSafeInteger(snapshot.chunk)||snapshot.chunk<1)throw Error('Invalid direct reading position');
 // Derive the delta from the captured snapshot rather than a mutable app
 // state that may have advanced while its first IndexedDB write was pending.
 const id=snapshot.novelId,key=id+'-'+(snapshot.episodeId||'single'),ratio=snapshot.episodeDocumentRatio??snapshot.documentRatio;
 const delta={lastRead:snapshot,byNovel:{[id]:snapshot},readMeta:{[key]:{...snapshot,documentRatio:ratio}},positions:{['pos-'+key]:{globalBlockIndex:snapshot.globalBlockIndex,documentRatio:ratio,fallbackChunk:snapshot.chunk,fallbackRatio:snapshot.ratio,ts:snapshot.ts},['pos-'+key+'-'+snapshot.chunk]:Number(snapshot.ratio||0).toFixed(4)}};
 if(snapshot.workKey&&snapshot.chapterAnchor)delta.workAnchors={[snapshot.workKey]:snapshot};
 return write('reader-state',current=>({...current,shared:{...current.shared,progress:mergeProgressByFreshness(current.shared?.progress,delta)},sharedVersion:(Number(current.sharedVersion)||0)+1}));
}
