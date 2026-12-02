import {loadLocalState,updateLocalState} from './scripts/rebuild/local/library-store.mjs';
import {mergeProgressByFreshness,newerProgressSnapshot} from './scripts/rebuild/features/sync/progress-freshness-merge.mjs';
const validId=id=>typeof id==='string'&&/^local-[a-f0-9]{64}$/.test(id);
// Direct source identities are revision scoped. Keep the ordinary chapter
// relocation path when a saved content hash contradicts the current source.
export function directResumeOptions(novel,snapshot,options){
 if(!validId(novel?.id)||snapshot?.novelId!==novel.id||!Number.isSafeInteger(snapshot.globalBlockIndex)||snapshot.globalBlockIndex<0||!Number.isSafeInteger(snapshot.chunk)||snapshot.chunk<1)return options;
 if(snapshot.chapterAnchor?.contentHash&&snapshot.chapterAnchor.contentHash!==novel.contentHash)return options;
 return {...options,chunk:snapshot.chunk,totalChunks:snapshot.totalChunks??options.totalChunks,globalBlockIndex:snapshot.globalBlockIndex,blockIndex:snapshot.blockIndex,charIndex:snapshot.charIndex??undefined,fileCharIndex:snapshot.fileCharIndex??undefined,source:'standalone-direct-resume'};
}
// The common bootstrap can hydrate a compact or aliased snapshot. Read the
// canonical per-ID row directly after hydration, choosing the newer exact ID.
export async function readDirectResume(novel,snapshot,read=loadLocalState){
 if(!validId(novel?.id))return snapshot;
 let saved;try{saved=await read('reader-state');}catch{return snapshot;}
 const canonical=saved?.shared?.progress?.byNovel?.[novel.id];
 const exact=canonical?.novelId===novel.id?canonical:null;
 const local=snapshot?.novelId===novel.id?snapshot:null;
 return newerProgressSnapshot(exact,local)||snapshot;
}
// One guarded post-commit correction for an exact same-revision text source.
// The common goBlock path is also used for normal in-reader navigation.
export async function settleDirectResume(app,novel,options,opened,inputVersion){
 const current=app.state.current;
 if(options.source!=='standalone-direct-resume'||novel.isComic||current!==opened||current?.novel?.id!==novel.id||!novel.contentHash||current.contentHash!==novel.contentHash||Number(app.state.readerPositionInputVersion||0)!==inputVersion)return 'skipped';
 const expected=options.globalBlockIndex,actual=app.reader.getViewportAddress()?.globalBlockIndex;
 if(!Number.isSafeInteger(expected)||expected<0||!Number.isFinite(actual)||Math.abs(actual-expected)<=2)return 'already-positioned';
 await app.reader.goBlock(expected,{charIndex:options.charIndex,align:'start'});
 return 'reapplied';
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
