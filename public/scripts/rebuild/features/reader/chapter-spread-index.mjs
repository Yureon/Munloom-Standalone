import {comparePageContentCursor,capturePageContentCursor,createPageCursorMeasurementContext} from './paged-content-cursor.mjs';
import {collectReaderPageBoxes,resolveReaderSpreadBoundary} from './paged-page-geometry.mjs';
import {resolveSpreadContentPlan,terminalSpreadImagesConsumed} from './paged-spread-cursor-transaction.mjs';

export const CHAPTER_SPREAD_INDEX_PASS='chapter-origin-spread-index-v1205';
export const CHAPTER_SPREAD_LIMIT=512;
export const CHAPTER_CHECKPOINT_PASS='chapter-checkpoints-v1222-same-version';
export const CHAPTER_CHECKPOINT_STRIDE=64;
export const CHAPTER_CHECKPOINT_LIMIT=256;
export {CHAPTER_SCAN_MAX_CHUNKS,CHAPTER_SCAN_MAX_CHARS} from './chapter-pagination-budget.mjs';
export const CHAPTER_MULTI_CHUNK_PASS='chapter-multi-chunk-index-v1219';
export const CHAPTER_STREAMING_INDEX_PASS='chapter-streaming-index-v1222';
const same=(a,b)=>!!a&&!!b&&a.rowId===b.rowId&&comparePageContentCursor(a,b)===0;
const valid=c=>c&&Number.isSafeInteger(c.fileChar)&&c.fileChar>=0&&typeof c.rowId==='string'&&c.kind!=='illustration';
// One contiguous prefix, rooted in the chapter's source origin. Never insert
// a reverse-derived edge. Store only source cursors, not DOM or pixel boxes.
export function createChapterSpreadIndex(){
  let scope=null,starts=[],terminal=false,reason='uninitialized';
  // The evicted prefix has been traversed from the real origin, not inferred
  // from reverse moves. Keep its length and a compact origin identity only.
  let baseOrdinal=0,originIdentity=null,allStamped=false;
  // Sparse exact forward witnesses, plus the immediately preceding evicted
  // cursor. Neither contains payloads or DOM. Checkpoints are not guesses.
  let checkpoints=[], preceding=null;
  function rememberCheckpoint(ordinal,cursor,previous=null){
    if(ordinal%CHAPTER_CHECKPOINT_STRIDE!==0||!stamped(cursor))return;
    checkpoints.push({ordinal,cursor:{...cursor},previous:stamped(previous)?{...previous}:null});
    if(checkpoints.length>CHAPTER_CHECKPOINT_LIMIT)checkpoints.shift();
  }
  function truncateCheckpoints(ordinal){checkpoints=checkpoints.filter(x=>x.ordinal<=ordinal);}

  const identity=c=>JSON.stringify([c.rowId,c.fileChar,c.imageOrder||0,c.phase||0]);
  const stamped=c=>!!scope?.hash&&valid(c)&&Number.isSafeInteger(c.sourceChunk)&&c.sourceChunk>=scope.first&&c.sourceChunk<=scope.last;
  const reset=(next=null,why='scope changed')=>{scope=next;starts=[];terminal=false;reason=why;baseOrdinal=0;originIdentity=null;allStamped=false;checkpoints=[];preceding=null;};
  function ensure(next){
    const changed=!!next!==!!scope||!!next&&(!scope||next.current!==scope.current||next.session!==scope.session||next.chapter!==scope.chapter||next.hash!==scope.hash||next.layout!==scope.layout||next.origin!==scope.origin||next.first!==scope.first||next.last!==scope.last);
    if(changed)reset(next);
    return changed;
  }
  function seed(cursor){
    if(!scope||!valid(cursor)||cursor.fileChar<scope.origin)return false;
    if(starts.length){
      if(!baseOrdinal)return same(starts[0],cursor);
      // A real revisit to the chapter origin may rebuild the rolling prefix.
      // Never re-seed from the first row of an evicted/partial window.
      if(!stamped(cursor)||cursor.sourceChunk!==scope.first||identity(cursor)!==originIdentity)return false;
      reset(scope,'origin revisited');
    }
    starts=[{...cursor}];originIdentity=identity(cursor);allStamped=stamped(cursor)&&cursor.sourceChunk===scope.first;if(allStamped)rememberCheckpoint(0,cursor);reason='origin measured';return true;
  }
  function find(cursor){if(!valid(cursor))return -1;let lo=0,hi=starts.length;while(lo<hi){const mid=(lo+hi)>>>1;if(comparePageContentCursor(starts[mid],cursor)<0)lo=mid+1;else hi=mid;}return same(starts[lo],cursor)?lo:-1;}
  function record(start,end){const i=find(start);if(i<0||!valid(end)||comparePageContentCursor(end,start)!==1)return false;
    if(stamped(starts[i])&&stamped(start)&&starts[i].sourceChunk!==start.sourceChunk)return false;
    if(i+1<starts.length&&same(starts[i+1],end))return true;
    if(i+1<starts.length){starts.length=i+1;truncateCheckpoints(baseOrdinal+i);terminal=false;}
    if(starts.length>=CHAPTER_SPREAD_LIMIT){
      // Only verified, revision-bound cursor stamps can advance a streaming
      // prefix. Keep the historical fixed limit for unstamped legacy callers.
      if(!allStamped||!stamped(start)||!stamped(end)||end.sourceChunk<start.sourceChunk){reason='entry limit';return false;}
      preceding={...starts.shift()};baseOrdinal++;
    }
    starts.push({...end});allStamped=allStamped&&stamped(start)&&stamped(end)&&end.sourceChunk>=start.sourceChunk;
    if(allStamped)rememberCheckpoint(baseOrdinal+starts.length-1,end,start);
    terminal=false;reason=baseOrdinal?'streaming forward measured':'forward measured';return true;
  }
  function finish(cursor){if(find(cursor)!==starts.length-1||!starts.length)return false;terminal=true;reason='terminal measured';return true;}
  function invalidateFrom(fileChar){if(!starts.length)return;
    // A geometry change in an evicted prefix can affect every later page.
    // Without the preceding exact boundary it is unsafe to retain any suffix.
    if(baseOrdinal&&(!Number.isSafeInteger(fileChar)||fileChar<=starts[0].fileChar)){reset(scope,'evicted prefix geometry changed');return;}
    let i=0;if(Number.isSafeInteger(fileChar)){while(i+1<starts.length&&starts[i+1].fileChar<fileChar)i++;}starts.length=i+1;truncateCheckpoints(baseOrdinal+i);terminal=false;reason='image geometry changed';
  }
  return {ensure,reset,seed,find,record,finish,invalidateFrom,
    first:()=>baseOrdinal?null:starts[0]||null,tail:()=>starts.at(-1)||null,last:()=>terminal?starts.at(-1):null,
    previous:c=>{
      const i=find(c);if(i>0)return starts[i-1];
      if(i===0&&preceding)return {...preceding};
      return checkpoints.find(x=>same(x.cursor,c))?.previous||null;
    },next:c=>{const i=find(c);if(i>=0)return starts[i+1]||null;
      if(preceding&&same(preceding,c))return starts[0]||null;
      return checkpoints.find(x=>same(x.previous,c))?.cursor||null;},
    checkpointBefore(c){if(!valid(c)||!allStamped||!baseOrdinal||comparePageContentCursor(c,starts[0])>=0)return null;const cp=checkpoints.findLast(x=>comparePageContentCursor(x.cursor,c)<0);return cp?{ordinal:cp.ordinal,cursor:{...cp.cursor},previous:cp.previous?{...cp.previous}:null}:null;},
    diagnostics:()=>({pass:CHAPTER_SPREAD_INDEX_PASS,multiChunkPass:CHAPTER_MULTI_CHUNK_PASS,streamingPass:CHAPTER_STREAMING_INDEX_PASS,checkpointPass:CHAPTER_CHECKPOINT_PASS,checkpointCount:checkpoints.length,checkpointStride:CHAPTER_CHECKPOINT_STRIDE,origin:scope?.origin??null,count:starts.length,evictedStarts:baseOrdinal,measuredStarts:baseOrdinal+starts.length,retainedFirst:starts[0]||null,complete:terminal,reason,first:baseOrdinal?null:starts[0]||null,last:terminal?starts.at(-1):null})};
}

// Same source-based leaf solver as the visible controller. Probe only one
// mounted spread, and verify that a real final row is present before marking
// the chapter terminal. The caller owns temporary mount/scroll and restoration.
// A single leaf uses its own geometric advance, not the spread solver.
// Capture at the rounded native scroll destination, retaining line offsets.
export function measureSinglePagePlan(content,reader,bounds,insetTop=0,measurement=null){
  const start=capturePageContentCursor(content,reader,insetTop,measurement);
  const nextTop=Math.round(reader.scrollTop+bounds.next);
  const end=capturePageContentCursor(content,reader,nextTop-reader.scrollTop+insetTop,measurement);
  return {pass:'chapter-single-streaming-v1222-same-version',start,end,nextTop,ok:!!start&&!!end&&end.kind!=='illustration'&&comparePageContentCursor(end,start)===1};
}
export function measureChapterSpread(content,reader,{insetTop,insetBottom,first,last,loadedChunks,pages=2}){
  const boxes=collectReaderPageBoxes(reader,content,pages),measurement=createPageCursorMeasurementContext(content,reader);
  const start=capturePageContentCursor(content,reader,insetTop,measurement);
  let bounds=resolveReaderSpreadBoundary(boxes,reader.clientHeight,pages,{top:insetTop,bottom:insetBottom});
  let plan=pages===2?resolveSpreadContentPlan(content,reader,bounds,insetTop,measurement):measureSinglePagePlan(content,reader,bounds,insetTop,measurement);
  if(pages===2&&plan?.ok&&Math.abs(plan.secondOffset-bounds.secondOffset)>0.5){
    bounds=resolveReaderSpreadBoundary(boxes,reader.clientHeight,2,{top:insetTop,bottom:insetBottom,secondOffset:plan.secondOffset});
    plan=resolveSpreadContentPlan(content,reader,bounds,insetTop,measurement);
  }
  if(pages===2&&plan?.ok){bounds.secondOffset=plan.secondOffset;bounds.next=plan.nextTop-reader.scrollTop;
    const usable=reader.clientHeight-insetTop-insetBottom;
    bounds.firstClip=Math.max(bounds.firstClip,usable-bounds.secondOffset,0);
    bounds.secondClip=Math.max(bounds.secondClip,usable-(bounds.next-bounds.secondOffset),0);
  }
  const rows=content.querySelectorAll('.reader-vrow'),lastRow=rows[rows.length-1],spacer=content.querySelector('.reader-virtual-bottom');
  let end=reader.scrollHeight-reader.clientHeight-(Number.parseFloat(reader.ownerDocument.defaultView.getComputedStyle(content).paddingBottom)||0);
  const tail=!!lastRow&&Number(lastRow.dataset.chunk)===last&&loadedChunks?.has(last)!==false&&(!spacer||spacer.getBoundingClientRect().height<=1);
  if(boxes.length&&tail&&lastRow.getBoundingClientRect().bottom<=reader.getBoundingClientRect().bottom+reader.clientHeight*pages+8)end=Math.min(end,reader.scrollTop+Math.max(...boxes.map(b=>b.bottom)));
  const terminal=tail&&reader.scrollTop+bounds.next+insetTop>=end-1&&(pages===1||terminalSpreadImagesConsumed(boxes,bounds,reader.clientHeight,insetTop,insetBottom));
  return {start,plan,terminal};
}
