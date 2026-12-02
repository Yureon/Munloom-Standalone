import { readerControlPrefs } from './control-prefs.mjs';
import {trustedChapterIndex,chapterNavigation} from './chapter-navigation.mjs';
import {chapterAt,chapterFileAddress} from './chapter-anchors.mjs';
import {buildRowsForLoadedEntry} from './virtual-row-index-utils.mjs';

export function activeChapterView(current) {
  const index=trustedChapterIndex(current),view=current?.chapterView;
  return index && view?.index===index?view:null;
}
export function selectChapterView(current,target={},entry=null) {
  const index=trustedChapterIndex(current);
  if(!index){const changed=!!current?.chapterView;if(current)current.chapterView=null;return changed;}
  const chunk=Number(target.chunk || entry?.chunk || current.chunk),bound=index.chunkBounds[chunk-1];
  if(!bound)return false;
  let local=target.searchIndex ?? target.charIndex;
  if(local==null && target.blockIndex!=null)local=entry?.blocks?.find(row=>row.index===Number(target.blockIndex))?.start;
  if(local==null && target.globalBlockIndex!=null)return false;
  if(local==null)local=Math.round(Math.max(0,Math.min(1,Number(target.ratio) || 0))*(bound[1]-bound[0]-1));
  const position=target.fileCharIndex!=null?Number(target.fileCharIndex):bound[0]+Number(local);
  if(!Number.isFinite(position))return false;
  const chapter=chapterAt(index,Math.max(0,Math.min(index.totalChars-1,position)));
  const section=chapter || {id:'preface',title:'서문',start:0,end:index.chapters[0].start};
  if(section.end<=section.start)return false;
  const before=activeChapterView(current);
  if(before?.id===section.id)return false;
  current.chapterView={...section,index,firstChunk:chapterFileAddress(index,section.start).chunk,lastChunk:chapterFileAddress(index,section.end-1).chunk};
  return true;
}
export function chapterViewChunks(current) {
  const view=activeChapterView(current);
  return view?{first:view.firstChunk,last:view.lastChunk}:{first:1,last:Number(current?.totalChunks) || 1};
}
export function chapterViewNeighbors(current) {
  const view=activeChapterView(current);if(!view)return null;
  const address=chapterFileAddress(view.index,view.start);
  return chapterNavigation(current,address);
}
export function chapterViewportAddress(current,address,{atStart=false,atEnd=false}={}) {
  const view=activeChapterView(current),bound=view?.index.chunkBounds[Number(address?.chunk || current?.chunk)-1];
  if(!view || !bound || address.charIndex==null)return address;
  const position=atStart?view.start:atEnd?view.end-1:Math.max(view.start,Math.min(view.end-1,bound[0]+Number(address.charIndex)));
  const target=chapterFileAddress(view.index,position),ratio=position/Math.max(1,view.index.totalChars);
  return {...address,...target,fileCharDocumentRatio:ratio,documentRatio:ratio,manifestDocumentRatio:ratio,chunkRatio:target.charIndex/Math.max(1,view.index.chunkBounds[target.chunk-1][1]-view.index.chunkBounds[target.chunk-1][0])};
}
export function chapterViewProgress(current,address) {
  const view=activeChapterView(current);if(!view)return null;
  const bound=view.index.chunkBounds[Number(address.chunk || current.chunk)-1];if(!bound)return null;
  const position=address.fileCharIndex!=null?Number(address.fileCharIndex):bound[0]+Number(address.charIndex || 0);
  return Math.max(0,Math.min(1,(position-view.start)/Math.max(1,view.end-view.start-1)));
}
export function chapterSliderPosition(current,ratio) {
  const view=activeChapterView(current);if(!view)return null;
  const local=Math.max(0,Math.min(1,Number(ratio) || 0));
  const position=view.start+Math.round(local*Math.max(0,view.end-view.start-1));
  // ratioToChunkTarget uses the last source character as its denominator.
  return {documentRatio:position/Math.max(1,view.index.totalChars-1),localRatio:local,address:chapterFileAddress(view.index,position)};
}
export function buildChapterViewRows(current,entry,options) {
  const view=activeChapterView(current),rows=buildRowsForLoadedEntry(entry,options);if(!view)return rows;
  const bound=view.index.chunkBounds[Number(entry.chunk)-1];if(!bound || bound[0]>=view.end || bound[1]<=view.start)return [];
  const start=Math.max(0,view.start-bound[0]),end=Math.min(bound[1]-bound[0],view.end-bound[0]);
  const scoped=[];
  for(const row of rows) {
    if(row.type==='header') {
      if(Number(entry.chunk)===view.firstChunk)scoped.push({...row,id:`${row.id}:chapter:${view.id}`,title:view.number!=null?`EP.${view.number} · ${view.title}`:view.title});
      continue;
    }
    const from=Math.max(row.start,start),to=Math.min(row.end,end);if(to<=from)continue;
    const images=(row.illustrations || []).filter(image=>row.start+image.offset>=from && (row.start+image.offset<to || (view.end===view.index.totalChars && bound[0]+to===view.end && row.start+image.offset===to)))
      .map(image=>({...image,offset:row.start+image.offset-from}));
    const text=row.text.slice(from-row.start,to-row.start);
    if(!text.trim() && !images.length)continue;
    const chapterStart=Number(entry.chunk)===view.firstChunk && !scoped.some(item=>item.type==='body');
    scoped.push({...row,chapterBody:true,chapterStart,id:`${row.id}:chapter:${view.id}:${from}:${to}`,start:from,end:to,chapterFileCharStart:bound[0]+from,chapterFileCharEnd:bound[0]+to,text,illustrations:images});
  }
  return scoped;
}

export function getChapterViewportAddress(app, getViewportAddressCore) {
  const current=app.state.current,view=activeChapterView(current),reader=app.els.reader;
  // A short chapter can be both at the physical top and bottom. Entering it
  // still means its start, including while illustration heights are settling.
  const atStart=!!(view && reader?.clientHeight>0 && reader.scrollTop<=1 && app.state.loadedChunks?.has(view.firstChunk));
  const atEnd=!!(!atStart && view && reader?.clientHeight>0 && app.state.loadedChunks?.has(view.lastChunk) &&
    (readerControlPrefs(app).readerReadingMode==='paged' && Number(readerControlPrefs(app).readerPageCount)===2
      ? app.readerPages?.isAtEnd?.()===true
      : (reader.scrollHeight-reader.clientHeight-reader.scrollTop<=1) || (readerControlPrefs(app).readerReadingMode==='paged' && app.readerPages?.isAtEnd?.())));
  return chapterViewportAddress(current,getViewportAddressCore(app),{atStart,atEnd});
}
