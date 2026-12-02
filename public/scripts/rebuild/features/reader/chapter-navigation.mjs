import {chapterAt} from './chapter-anchors.mjs';

// Indexes are immutable after decoding; validate once, rather than scanning a
// large book's entire table of contents on every viewport progress update.
const validated=new WeakMap();
function validIndex(index) {
  if(validated.has(index))return validated.get(index);
  let valid=index.version===1 && index.truncated!==true && typeof index.contentHash==='string' && !!index.contentHash &&
    Number.isSafeInteger(index.totalChars) && index.totalChars>0 && Number.isSafeInteger(index.totalChunks) && index.totalChunks>0 &&
    Array.isArray(index.chunkBounds) && index.chunkBounds.length===index.totalChunks &&
    Array.isArray(index.chapters) && index.chapters.length>=2 && index.chapters.length<=50000;
  if(valid) {
    let end=0;
    valid=index.chunkBounds.every(bound=>Array.isArray(bound) && Number.isSafeInteger(bound[0]) && Number.isSafeInteger(bound[1]) &&
      bound[0]===end && bound[1]>bound[0] && bound[1]<=index.totalChars && ((end=bound[1]),true)) && end===index.totalChars;
    let number=-1;const ids=new Set();
    valid=valid && index.chapters.every((row,i)=>{
      const ok=typeof row?.id==='string' && !!row.id && !ids.has(row.id) && Number.isSafeInteger(row.number) && row.number>number &&
        typeof row.title==='string' && !!row.title.trim() && row.title.length<=240 &&
        Number.isSafeInteger(row.start) && Number.isSafeInteger(row.end) && row.start>=0 && row.end>row.start &&
        row.end===(index.chapters[i+1]?.start ?? index.totalChars);
      if(ok){number=row.number;ids.add(row.id);}return ok;
    });
  }
  validated.set(index,valid);return valid;
}
export function trustedChapterIndex(current) {
  const index=current?.internalChapters;
  if(!index || typeof index!=='object' || current.episode || current.novel?.isMultiFile ||
    !current.contentHash || current.contentHash!==index.contentHash ||
    (index.novelId && index.novelId!==current.novel?.id) ||
    (current.totalChunks && current.totalChunks!==index.totalChunks))return null;
  return validIndex(index)?index:null;
}
export function chapterNavigation(current,address={}) {
  const index=trustedChapterIndex(current);if(!index)return null;
  const chunk=Number(address.chunk || current.chunk),bound=index.chunkBounds[chunk-1];
  const local=Number(address.charIndex);
  if(!bound || !Number.isFinite(local) || local<0)return null;
  let position=Math.min(bound[1]-1,bound[0]+local);
  const view=current.chapterView;
  if(view?.index===index)position=Math.max(view.start,Math.min(view.end-1,position));
  const chapter=chapterAt(index,position);
  if(!chapter)return {index,chapter:null,previous:null,next:index.chapters[0],ordinal:0};
  // Binary search also returns the ordinal without a per-scroll linear scan.
  let lo=0,hi=index.chapters.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(index.chapters[mid].start<chapter.start)lo=mid+1;else hi=mid;}
  return {index,chapter,previous:index.chapters[lo-1] || null,next:index.chapters[lo+1] || null,ordinal:lo+1};
}
export async function navigateRelativeChapter(app,direction,jump) {
  const navigation=chapterNavigation(app.state.current,app.reader.getViewportAddress());
  if(!navigation)return {handled:!!trustedChapterIndex(app.state.current),moved:false};
  const target=direction<0?navigation.previous:navigation.next;
  if(!target)return {handled:true,moved:false};
  const current=app.state.current;
  if(app.state.readerChapterNavigationPending?.current===current)return {handled:true,moved:false};
  const pending={current,targetId:target.id};app.state.readerChapterNavigationPending=pending;
  try {
    app.reader.updateProgress?.();
    return {handled:true,moved:!!await jump(target.id)};
  } finally {
    if(app.state.readerChapterNavigationPending===pending)app.state.readerChapterNavigationPending=null;
    app.reader.updateProgress?.();
  }
}
