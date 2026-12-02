// Source-of-truth spread plan. Geometry is only a measuring instrument:
// both leaf boundaries are committed as lossless UTF-16 + illustration cursors.
// No synthetic fileChar is manufactured from scroll distance or row height.
import {capturePageContentCursor,comparePageContentCursor,
  resolvePageContentCursorScrollTop} from './paged-content-cursor.mjs';

const ordered=(after,before)=>comparePageContentCursor(after,before);
export function normalizeAtomicPageCursor(content,reader,cursor,offset,insetTop=0,edgeOffset=offset,measurement=null) {
  if(!cursor || cursor.kind!=='illustration' || cursor.phase!==1)return cursor;
  const rows=measurement?.content===content && measurement?.reader===reader
    ? (measurement.rows ||= content.querySelectorAll('.reader-vrow-body[data-virtual-id]'))
    : content.querySelectorAll('.reader-vrow-body[data-virtual-id]');
  const row=Array.from(rows)
    .find(item=>item.dataset.virtualId===cursor.rowId);
  const figure=row && Array.from(row.querySelectorAll('.reader-illustration[data-file-char]'))
    .find(item=>item.dataset.illustrationId===cursor.illustrationId &&
      Number(item.dataset.fileChar)===cursor.fileChar && (!Number.isSafeInteger(cursor.imageOrder)||(Number(item.dataset.illustrationOrder)||0)===cursor.imageOrder));
  if(!figure)return null;
  let rectangle=measurement?.rects?.get(figure);
  if(!rectangle){rectangle=figure.getBoundingClientRect();measurement?.rects?.set(figure,rectangle);}
  if(!Number.isFinite(rectangle.top)||!Number.isFinite(rectangle.bottom)||rectangle.bottom<=rectangle.top)return null;
  const readerTop=reader.getBoundingClientRect().top;
  const leafStart=readerTop+offset+insetTop;
  const edge=readerTop+edgeOffset+insetTop;
  // An image crossing the end of the leaf is never consumed just because it
  // started at/before the leaf's top. That used to skip a visible image tail.
  // Only move the atomic source cursor after the image if it really ended.
  // Images newly entering the leaf are deferred to the next one.
  if(rectangle.top>leafStart+0.5)return {
    fileChar:cursor.fileChar,imageOrder:cursor.imageOrder,phase:0,
    illustrationId:cursor.illustrationId,rowId:cursor.rowId,kind:'illustration-before'};
  // A partially visible image is not consumed. The next leaf must begin
  // BEFORE its figure rather than declaring the entire spread unresolved.
  // If the figure starts at this leaf's top and still cannot fit, keep the
  // failure: skipping the image or retrying forever would lose content.
  if(rectangle.bottom>edge+0.5) {
    return null;
  }
  return {fileChar:cursor.fileChar,imageOrder:cursor.imageOrder,phase:2,
    illustrationId:cursor.illustrationId,rowId:cursor.rowId,kind:'illustration-after'};
}
export function resolveSpreadContentPlan(content,reader,bounds,insetTop=0,measurement=null) {
  if(!content||!reader||!bounds||!Number.isFinite(bounds.secondOffset)||!Number.isFinite(bounds.next)
      ||bounds.secondOffset<=0||bounds.next<=bounds.secondOffset)return {ok:false,reason:'invalid-geometry'};
  const start=capturePageContentCursor(content,reader,insetTop,measurement);
  const left=normalizeAtomicPageCursor(content,reader,
    capturePageContentCursor(content,reader,bounds.secondOffset+insetTop,measurement),0,insetTop,bounds.secondOffset,measurement);
  const end=normalizeAtomicPageCursor(content,reader,
    capturePageContentCursor(content,reader,bounds.next+insetTop,measurement),bounds.secondOffset,insetTop,bounds.next,measurement);
  if(!start||!left||!end)return {ok:false,reason:'unresolved-source-cursor',start,left,end};
  if(ordered(left,start)===null||ordered(left,start)<0||ordered(end,left)===null||ordered(end,left)<=0)
    return {ok:false,reason:'noncontiguous-source-order',start,left,end};
  const leftTop=resolvePageContentCursorScrollTop(content,reader,left,insetTop,measurement);
  const endTop=resolvePageContentCursorScrollTop(content,reader,end,insetTop,measurement);
  if(!Number.isFinite(leftTop)||!Number.isFinite(endTop)||endTop<=reader.scrollTop+0.5||endTop<leftTop-0.5)
    return {ok:false,reason:'unresolved-layout-position',start,left,end};
  return {ok:true,start,leftEnd:left,end,nextTop:endTop,secondOffset:leftTop-reader.scrollTop};
}
export function validateCommittedSpreadEdge(previous,next) {
  return previous && next && ordered(next.start,previous.end)===0 &&
    ordered(next.leftEnd,next.start)>=0 && ordered(next.end,next.leftEnd)>0;
}

// At an explicit end jump the provisional last-leaf origin may lie inside
// an atomic illustration. Align to its beginning, not the following text.
// Keep the whole illustration on a leaf; never use a fractional image cursor.
export function resolveTerminalIllustrationStart(boxes,inset,usable,fallback) {
  const crossing=boxes.find(box=>box.kind==='image' && box.top<inset-0.5 &&
    box.bottom>inset+0.5 && box.bottom-box.top<=usable+0.5);
  return crossing?crossing.top:fallback;
}
// A geometric end is not a consumed end while a deferred illustration
// remains between the current spread start and the real document end.
export function terminalSpreadImagesConsumed(boxes,bounds,height,insetTop=0,insetBottom=0) {
  const usable=Math.max(1,height-insetTop-insetBottom);
  const spans=[[insetTop,insetTop+usable-bounds.firstClip],
    [insetTop+bounds.secondOffset,insetTop+bounds.secondOffset+usable-bounds.secondClip]];
  return boxes.every(box=>box.kind!=='image'||box.bottom<=insetTop+0.5||
    spans.some(([lo,hi])=>box.top>=lo-0.5&&box.bottom<=hi+0.5));
}

// Reverse layout is not necessarily the inverse of forward layout. A previously
// visited source boundary is a safe cap only inside the naturally consumable
// right leaf, at a complete measured text/image boundary. Never extend a leaf
// to reach a saved edge and never skip unread content to restore history.
export function capSpreadToVisitedEdge(plan,visit,content,reader,boxes,insetTop,measurement=null) {
  if(!plan?.ok||!visit?.from||!visit?.to||visit.to.kind==='illustration'||
      plan.start?.rowId!==visit.from.rowId||ordered(plan.start,visit.from)!==0||
      ordered(visit.to,plan.leftEnd)!==1||![0,-1].includes(ordered(visit.to,plan.end)))return plan;
  const top=resolvePageContentCursorScrollTop(content,reader,visit.to,insetTop,measurement);
  if(!Number.isFinite(top)||top<=reader.scrollTop+plan.secondOffset+0.5||top>plan.nextTop+0.5)return plan;
  const edge=top-reader.scrollTop+insetTop;
  if(boxes.some(box=>box.top<edge-0.5&&box.bottom>edge+0.5))return plan;
  return {...plan,end:visit.to,nextTop:top,visitedEdge:'visited-spread-edge-v1204'};
}
