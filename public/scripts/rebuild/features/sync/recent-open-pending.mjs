import {readPendingRecord,writePendingRecord} from '../../core/pending-storage.mjs';
import {MAX_LIBRARY_ID_LENGTH} from '../../shared/library-identifiers.mjs';
const KEY='recentOpenPending.v1134';
const key=item=>JSON.stringify([String(item?.novelId || ''),String(item?.episodeId || '')]);
const clean=items=>(Array.isArray(items)?items:[]).filter(item=>item && typeof item.novelId==='string' && item.novelId.length>0 && item.novelId.length<=MAX_LIBRARY_ID_LENGTH && Number.isFinite(item.ts) && item.ts>0).slice(0,80);
export function readPendingRecentOpens(){return clean(readPendingRecord(KEY).items);}
export function recordPendingRecentOpen(item){
  const current=readPendingRecentOpens();
  if(!clean([item]).length)return current;
  const items=[{...item},...current.filter(saved=>saved.novelId!==item.novelId || (item.episodeId && saved.episodeId!==item.episodeId))].slice(0,80);
  writePendingRecord(KEY,{items});return items;
}
export function activePendingRecentOpens(sent){
  const current=new Map(readPendingRecentOpens().map(item=>[key(item),item]));
  return clean(sent).filter(item=>{const saved=current.get(key(item));return saved && saved.ts===item.ts;});
}
export function acknowledgeRecentOpens(sent){
  const keys=new Map(clean(sent).map(item=>[key(item),item.ts])),current=readPendingRecentOpens();
  const items=current.filter(item=>keys.get(key(item))!==item.ts);
  if(items.length!==current.length)writePendingRecord(KEY,{items});
  return items;
}
export function acknowledgeRecentMutation(patch,before){
  if(patch.recentChanges?.upsert)acknowledgeRecentOpens(patch.recentChanges.upsert);
  const changes=patch.recentChanges || {},novels=new Set(changes.removeNovelIds || []),items=new Set((changes.removeItems || []).map(key));
  const removed=Array.isArray(patch.recents)?before:before.filter(item=>novels.has(item.novelId)||items.has(key(item)));
  acknowledgeRecentOpens(removed);
}
export function overlayPendingRecentOpens(recents=[]){
  let next=Array.isArray(recents)?recents:[];
  for(const item of readPendingRecentOpens().slice().reverse()){
    const matches=saved=>saved.novelId===item.novelId && (!item.episodeId || String(saved.episodeId || '')===String(item.episodeId));
    if(next.some(saved=>matches(saved)&&Number(saved.ts)>item.ts))continue;
    next=[item,...next.filter(saved=>!matches(saved))];
  }
  return next.slice(0,200);
}
