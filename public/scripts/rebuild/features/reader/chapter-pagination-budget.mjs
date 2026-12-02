// Shared admission policy for explicit end navigation and the source probe.
// Ordinary page turns never fetch a whole chapter to populate this index.
export const CHAPTER_SCAN_MAX_CHUNKS=8;
export const CHAPTER_SCAN_MAX_CHARS=320000;
export function chapterScanRangeAllowed(range){
  return Number.isSafeInteger(range?.first)&&Number.isSafeInteger(range?.last)&&range.first>=1&&range.last>=range.first&&range.last-range.first+1<=CHAPTER_SCAN_MAX_CHUNKS;
}
export function chapterScanBudget(range,loaded,manifestByChunk){
  if(!chapterScanRangeAllowed(range))return {ok:false,reason:'chunk limit',chars:0};
  let chars=0,missing=0;
  for(let chunk=range.first;chunk<=range.last;chunk++){
    const entry=loaded?.get(chunk),meta=manifestByChunk?.get(chunk);
    if(entry&&typeof entry.content==='string')chars+=entry.content.length;
    else if(meta?.exact===true&&Number.isSafeInteger(meta.charStart)&&Number.isSafeInteger(meta.charEnd)&&meta.charEnd>=meta.charStart){chars+=meta.charEnd-meta.charStart;missing++;}
    else return {ok:false,reason:'source size unknown',chars};
    if(chars>CHAPTER_SCAN_MAX_CHARS)return {ok:false,reason:'character limit',chars};
  }
  return {ok:true,chars,missing};
}
// A large chapter may finish from a proven, resident canonical tail without
// loading the origin again. Never infer a prefix from an arbitrary viewport.
export function chapterStreamingScanRange(scope,state,loaded,tail){
  if(!scope||!loaded||!Array.isArray(state?.rows))return null;
  const exact=r=>r?.type==='body'&&Number.isSafeInteger(r.fileCharStart)&&Number.isSafeInteger(r.fileCharEnd)&&(r.globalBlockEstimated===false||Number.isSafeInteger(r.chapterFileCharStart));
  const first=state.rows.find(r=>r.type==='body'),last=state.rows.findLast(r=>r.type==='body');
  if(!exact(last)||Number(last.chunk)!==scope.last)return null;
  const full=chapterScanBudget(scope,loaded);
  if(full.ok&&!full.missing&&exact(first)&&Number(first.chunk)===scope.first&&first.fileCharStart>=scope.origin&&state.rows.every(r=>r.type!=='body'||exact(r)))return {first:scope.first,last:scope.last,chars:full.chars,streaming:false};
  const stamp=stampPageBoundary(scope,state,tail);
  if(!stamp||stamp.sourceChunk!==tail.sourceChunk)return null;
  const range={first:stamp.sourceChunk,last:scope.last};
  const budget=chapterScanBudget(range,loaded);
  if(!budget.ok||budget.missing)return null;
  if(!state.rows.every(r=>r.type!=='body'||Number(r.chunk)<range.first||exact(r)))return null;
  if(chapterEdgeCoverage(scope,state,loaded,stamp,{rowId:last.id,fileChar:last.fileCharEnd})!=='verified')return null;
  return {...range,chars:budget.chars,streaming:true};
}
// Check the actual rows at both cursor boundaries. A loaded window can have
// holes after failed loads; the DOM can still give those disjoint rows adjacent
// pixels. Such a span is not proof of contiguous source consumption.
export const CHAPTER_GAP_RECOVERY_PASS='chapter-gap-recovery-v1220';
// Return the first missing chunk in the direction of travel. Unknown row
// evidence cannot authorize speculative fetching or a new canonical edge.
export function chapterEdgeEvidence(scope,state,loaded,start,end,{forwardOnly=false}={}){
  const unknown={coverage:'unknown',missing:null};
  if(!scope||!loaded||!Array.isArray(state?.rows)||!start||!end)return unknown;
  const resolve=c=>{const i=state.rowIndexById?.get(c.rowId),r=state.rows[i];
    return r?.id===c.rowId&&r.type==='body'&&Number.isSafeInteger(c.fileChar)&&Number.isSafeInteger(r.fileCharStart)&&Number.isSafeInteger(r.fileCharEnd)&&c.fileChar>=r.fileCharStart&&c.fileChar<=r.fileCharEnd&&(r.globalBlockEstimated===false||Number.isSafeInteger(r.chapterFileCharStart))?r:null;};
  const a=resolve(start),b=resolve(end);
  if(!a||!b)return unknown;
  const first=Number(a.chunk),last=Number(b.chunk);
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||Math.min(first,last)<scope.first||Math.max(first,last)>scope.last||(forwardOnly&&last<first))return unknown;
  const step=first<=last?1:-1;
  // At most loaded.size+1 membership checks, even for a huge chapter.
  for(let i=first;step>0?i<=last:i>=last;i+=step){
    if(!loaded.has(i))return {coverage:'gap',missing:i};
  }
  return {coverage:'verified',missing:null};
}
export function chapterEdgeCoverage(scope,state,loaded,start,end){
  // Preserve the original forward-only contract for canonical indexing.
  if(start&&end&&end.fileChar<start.fileChar)return 'unknown';
  return chapterEdgeEvidence(scope,state,loaded,start,end,{forwardOnly:true}).coverage;
}

export const PAGE_BOUNDARY_RECOVERY_PASS='page-boundary-recovery-v1221';
// Only exact, resident source rows can create a reloadable boundary. The
// stamp is kept in the scoped, bounded in-memory page ledger, never on disk.
export function stampPageBoundary(scope,state,cursor){
  if(!scope||!scope.hash||!cursor||cursor.kind==='illustration'||!Number.isSafeInteger(cursor.fileChar))return null;
  const row=state?.rows?.[state.rowIndexById?.get(cursor.rowId)];
  const chunk=Number(row?.chunk);
  if(row?.id!==cursor.rowId||row.type!=='body'||!Number.isSafeInteger(chunk)||chunk<scope.first||chunk>scope.last||
    !Number.isSafeInteger(row.fileCharStart)||!Number.isSafeInteger(row.fileCharEnd)||cursor.fileChar<row.fileCharStart||cursor.fileChar>row.fileCharEnd||
    (row.globalBlockEstimated!==false&&!Number.isSafeInteger(row.chapterFileCharStart)))return null;
  return {...cursor,sourceChunk:chunk};
}
// A saved boundary may no longer have a virtual row because the loaded
// window was pruned. Trust its chunk only when the caller has retained a
// verified stamp in the unchanged revision/layout scope.
export function pageBoundaryRecoveryEvidence(scope,state,loaded,start,end){
  const live=chapterEdgeEvidence(scope,state,loaded,start,end);
  if(live.coverage!=='unknown')return live;
  const a=stampPageBoundary(scope,state,start),b=end?.sourceChunk;
  if(!a||!Number.isSafeInteger(b)||b<scope.first||b>scope.last||loaded?.has(b)!==false||
    !Number.isSafeInteger(end.fileChar)||!String(end.rowId||'').startsWith(`${b}:b:`)||state.rowIndexById?.has(end.rowId))return live;
  const step=a.sourceChunk<=b?1:-1;
  for(let i=a.sourceChunk;step>0?i<=b:i>=b;i+=step)if(!loaded.has(i))return {coverage:'gap',missing:i};
  return live;
}
// Rolling exact visited edges survive loaded-window eviction, not a source,
// layout or chapter change. No pixel offsets or DOM references are retained.
export function createVisitedPageBoundaries(limit=128){
  let scope=null,edges=[];
  const same=(a,b)=>!!a&&!!b&&a.rowId===b.rowId&&a.fileChar===b.fileChar&&(a.phase||0)===(b.phase||0)&&(a.imageOrder||0)===(b.imageOrder||0);
  const reset=()=>{scope=null;edges=[];};
  return {reset,ensure(next){if(!next||!scope||['current','session','chapter','hash','layout','origin','first','last'].some(k=>scope[k]!==next[k])){edges=[];scope=next;}},
    record(start,end,{reverse=false}={}){if(!scope||!start||!end||!Number.isSafeInteger(start.sourceChunk)||!Number.isSafeInteger(end.sourceChunk)||same(start,end))return false;
      // A reverse-observed edge can guide reloads, but must not replace an
      // already verified forward edge with different boundaries.
      if(reverse&&edges.some(edge=>!edge.reverse&&(same(edge.start,start)||same(edge.end,end))))return false;
      edges=edges.filter(edge=>!same(edge.start,start)&&!same(edge.end,end));edges.push({start:{...start},end:{...end},reverse});if(edges.length>limit)edges.shift();return true;},
    previous(cursor){return edges.findLast(edge=>same(edge.end,cursor))?.start||null;},next(cursor){return edges.findLast(edge=>same(edge.start,cursor))?.end||null;},
    invalidateFrom(fileChar){edges=Number.isSafeInteger(fileChar)?edges.filter(edge=>edge.end.fileChar<fileChar):[];},count:()=>edges.length};
}
