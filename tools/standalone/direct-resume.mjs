import {updateLocalState} from './scripts/rebuild/local/library-store.mjs';
import {mergeProgressByFreshness} from './scripts/rebuild/features/sync/progress-freshness-merge.mjs';
const validId=id=>typeof id==='string'&&/^local-[a-f0-9]{64}$/.test(id);
// Direct source identities are revision scoped. Keep the ordinary chapter
// relocation path when a saved content hash contradicts the current source.
export function directResumeOptions(novel,snapshot,options){
 if(!validId(novel?.id)||snapshot?.novelId!==novel.id||!Number.isSafeInteger(snapshot.globalBlockIndex)||snapshot.globalBlockIndex<0||!Number.isSafeInteger(snapshot.chunk)||snapshot.chunk<1)return options;
 if(snapshot.chapterAnchor?.contentHash&&snapshot.chapterAnchor.contentHash!==novel.contentHash)return options;
 return {...options,source:'standalone-direct-resume'};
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
