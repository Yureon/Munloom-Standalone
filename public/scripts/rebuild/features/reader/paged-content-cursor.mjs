// v1047: page content cursor ledger. Uses manifest-backed UTF-16 fileChar
// ranges exposed by mounted virtual rows. A cursor is authoritative only for
// a complete row or an explicitly positioned illustration. Never approximate
// fileChar from pixel fractions or move a page using a guessed coordinate.
export function comparePageContentCursor(a,b) {
  if (!a || !b || !Number.isSafeInteger(a.fileChar) || !Number.isSafeInteger(b.fileChar)) return null;
  if (a.fileChar !== b.fileChar) return Math.sign(a.fileChar-b.fileChar);
  const orderA=Number.isSafeInteger(a.imageOrder)?a.imageOrder:0;
  const orderB=Number.isSafeInteger(b.imageOrder)?b.imageOrder:0;
  if(orderA!==orderB)return Math.sign(orderA-orderB);
  return Math.sign((a.phase||0)-(b.phase||0));
}
// A measurement context is valid only during one synchronous spread calculation.
// Never keep it across rAF, a scrollTop assignment, a font swap or a DOM update:
// cached rectangles and text-run maps would then become stale source evidence.
export function createPageCursorMeasurementContext(content,reader) {
  return {content,reader,rows:null,rects:new WeakMap(),pieces:new WeakMap(),captures:new Map()};
}
function sharedContext(content,reader,context) {
  return context?.content===content && context?.reader===reader ? context : null;
}
function bodyRows(content,context) {
  if(!context)return content.querySelectorAll('.reader-vrow-body[data-virtual-id]');
  return context.rows ||= content.querySelectorAll('.reader-vrow-body[data-virtual-id]');
}
function measuredRect(node,context) {
  if(!context)return node.getBoundingClientRect();
  let value=context.rects.get(node);
  if(!value){value=node.getBoundingClientRect();context.rects.set(node,value);}
  return value;
}
// Build a lossless mapping of the displayed text units to source UTF-16.
// Chapter presentation may collapse blank lines, but each rendered run
// carries its original source interval. Ignored whitespace still belongs
// to the preceding/next cursor interval; visible glyphs are never invented.
function buildTextSourcePieces(root,start,end,doc) {
  if(!root || !doc?.createTreeWalker)return null;
  const annotated=Array.from(root.querySelectorAll?.('[data-reader-source-start][data-reader-source-end]') || []);
  const pieces=[];
  if(annotated.length){
    let last=-1;
    for(const part of annotated){
      const relativeStart=Number(part.dataset.readerSourceStart);
      const relativeEnd=Number(part.dataset.readerSourceEnd);
      if(!Number.isSafeInteger(relativeStart)||!Number.isSafeInteger(relativeEnd)||relativeEnd<relativeStart||relativeStart<last)return null;
      const nodes=[],walk=doc.createTreeWalker(part,4);let textNode,n=0;
      while((textNode=walk.nextNode())){nodes.push(textNode);n+=textNode.length;}
      if(!n)return null;
      let index=0;
      for(const node of nodes){
        const nodeStart=index;index+=node.length;
        const map=offset=>start+relativeStart+Math.floor((relativeEnd-relativeStart)*(nodeStart+offset)/n);
        pieces.push({node,map,sourceStart:map(0),sourceEnd:map(node.length)});
      }
      last=relativeEnd;
    }
    return pieces;
  }
  const walk=doc.createTreeWalker(root,4);let node,offset=0;
  while((node=walk.nextNode())) {
    const at=offset;offset+=node.length;
    pieces.push({node,map:index=>start+at+index,sourceStart:start+at,sourceEnd:start+offset});
  }
  return offset===end-start ? pieces : null;
}

function textSourcePieces(root,start,end,doc,context) {
  if(!context || !root)return buildTextSourcePieces(root,start,end,doc);
  const previous=context.pieces.get(root);
  if(previous && previous.start===start && previous.end===end)return previous.value;
  const value=buildTextSourcePieces(root,start,end,doc);
  context.pieces.set(root,{start,end,value});
  return value;
}

export function capturePageContentCursor(content, reader, viewportOffset = 0, measurement = null) {
  if (!content || !reader) return null;
  const context=sharedContext(content,reader,measurement);
  // Capture results are only memoized for the synchronous transaction that
  // created this context. A later DOM reflow always makes a new context.
  if(context?.captures.has(viewportOffset))return context.captures.get(viewportOffset);
  const compute=()=>captureUncached(content,reader,viewportOffset,context);
  const result=compute();
  if(context)context.captures.set(viewportOffset,result);
  return result;
}
function captureUncached(content,reader,viewportOffset,context) {
  const origin=reader.getBoundingClientRect().top + viewportOffset;
  let candidate=null;
  const rows=bodyRows(content,context);
  // Mounted virtual body rows are in source/vertical order. Skip earlier
  // rows without reading every off-screen rectangle for each spread edge.
  let low=0,high=rows.length;
  while(low<high){const mid=(low+high)>>>1;if(measuredRect(rows[mid],context).bottom<=origin+0.5)low=mid+1;else high=mid;}
  for (let index=low;index<rows.length;index++) {
    const row=rows[index];
    const box=measuredRect(row,context);
    if (box.bottom<=origin+0.5) continue;
    if (box.top>origin+0.5) {
      if(row.dataset.fileCharExact==='1' && row.dataset.fileCharStart!=='' &&
          Number.isSafeInteger(Number(row.dataset.fileCharStart))) {
        return candidate || {fileChar:Number(row.dataset.fileCharStart),phase:0,
          rowId:row.dataset.virtualId,kind:'row-start',beforePx:box.top-origin};
      }
      break;
    }
    if(row.dataset.fileCharExact!=='1')return null;
    const start=Number(row.dataset.fileCharStart), end=Number(row.dataset.fileCharEnd);
    if (row.dataset.fileCharStart==='' || row.dataset.fileCharEnd==='' || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end<start) return null;
    // Find precise insertion point around an image. A positional image uses
    // before/after phases at one UTF-16 coordinate rather than occupying text.
    let upcomingImage=null;
    for (const figure of row.querySelectorAll('.reader-illustration[data-file-char]')) {
      const r=measuredRect(figure,context), position=Number(figure.dataset.fileChar);
      // display:none figures have a zero rectangle at document origin, not
      // a consumed image before every visible text glyph in this row.
      if(r.width===0)continue;
      if (!Number.isSafeInteger(position) || position<start || position>end) continue;
      if(r.top>origin+0.5 && !upcomingImage)upcomingImage={top:r.top,cursor:{fileChar:position,imageOrder:Number(figure.dataset.illustrationOrder)||0,phase:0,illustrationId:String(figure.dataset.illustrationId||''),rowId:row.dataset.virtualId,kind:'illustration-before'}};
      if(Math.abs(r.top-origin)<=0.5 && r.bottom>origin+0.5) {
        return {fileChar:position,imageOrder:Number(figure.dataset.illustrationOrder)||0,phase:0,illustrationId:String(figure.dataset.illustrationId||''),rowId:row.dataset.virtualId,kind:'illustration-before'};
      }
      if(r.top < origin-0.5 && r.bottom>origin+0.5) {
        return {fileChar:position,imageOrder:Number(figure.dataset.illustrationOrder)||0,phase:1,imageRatio:Math.max(0,Math.min(1,(origin-r.top)/Math.max(1,r.height||r.bottom-r.top))),illustrationId:String(figure.dataset.illustrationId||''),rowId:row.dataset.virtualId,kind:'illustration'};
      }
      if(r.bottom<=origin+0.5) candidate={fileChar:position,imageOrder:Number(figure.dataset.illustrationOrder)||0,phase:2,afterPx:origin-r.bottom,illustrationId:String(figure.dataset.illustrationId||''),rowId:row.dataset.virtualId,kind:'illustration-after'};
    }
    if (Math.abs(box.top-origin)<1) return {fileChar:start,phase:0,rowId:row.dataset.virtualId,kind:'row-start'};
    // Only resolve a glyph position if source UTF-16 text and rendered text
    // are one-to-one. Chapter presentation, trimmed leading whitespace,
    // search highlights with added labels, and transformed markup must fall
    // back instead of producing an incorrect fileChar.
    const textRoot=row.querySelector?.('.reader-block-text');
    const doc=row.ownerDocument;
    const pieces=textSourcePieces(textRoot,start,end,doc,context);
    let textBottom=-Infinity;
    if(pieces && doc?.createRange) {
      const range=doc.createRange();
      for(const piece of pieces){
        if(!piece.node.length || !piece.node.textContent.trim())continue;
        range.selectNodeContents(piece.node);
        const rect=range.getBoundingClientRect();
        textBottom=Math.max(textBottom,rect.bottom);
        if(rect.bottom<=origin+0.5)continue;
        // Blank lines between source runs still have an exact next edge.
        // Do not fail the whole spread merely because no glyph crosses y.
        let lo=0,hi=piece.node.length;
        while(lo<hi){
          const mid=(lo+hi)>>>1;
          range.setStart(piece.node,mid);range.setEnd(piece.node,Math.min(piece.node.length,mid+1));
          if(range.getBoundingClientRect().bottom<=origin+0.5)lo=mid+1;else hi=mid;
        }
        if(lo>=piece.node.length)continue;
        // Never create a cursor in the low half of a UTF-16 surrogate pair.
        if(lo>0 && /[\uDC00-\uDFFF]/u.test(piece.node.textContent[lo]) && /[\uD800-\uDBFF]/u.test(piece.node.textContent[lo-1]))lo--;
        let glyphOffsetY=0;
        if(lo<piece.node.length){
          range.setStart(piece.node,lo);range.setEnd(piece.node,lo+1);
          const selected=range.getBoundingClientRect();
          if(upcomingImage && upcomingImage.top<=selected.top+0.5)return upcomingImage.cursor;
          // A page edge may be in the gap BEFORE a glyph (not inside it).
          // Clamping that signed displacement changes the measured boundary
          // on restore, especially with WebKit line/Range geometry.
          if(selected.height>0)glyphOffsetY=origin-selected.top;
        }
        const fileChar=piece.map(lo);
        if(!Number.isSafeInteger(fileChar)||fileChar<start||fileChar>end)return null;
        if(candidate && candidate.fileChar>fileChar)return candidate;
        if(candidate && candidate.fileChar===fileChar && candidate.phase===2) return {fileChar,imageOrder:candidate.imageOrder,phase:3,glyphOffsetY,rowId:row.dataset.virtualId,kind:'text-glyph'};
        return {fileChar,phase:0,glyphOffsetY,rowId:row.dataset.virtualId,kind:'text-glyph'};
      }
    }
    if(upcomingImage)return upcomingImage.cursor;
    if(candidate)return candidate;
    // A verified text mapping with no remaining glyph means only trailing
    // whitespace remains. Commit its real source end, never a pixel estimate.
    if(pieces){
      const tail=box.bottom-textBottom;
      // Native scrollTop rounding must not push a whitespace cursor onto the
      // next row (or back into its last glyph). Reserve a pixel on either side
      // when this row has enough measured, glyph-free descent space.
      const beforePx=tail>2.02
        ? Math.max(1.01,Math.min(tail-1.01,box.bottom-origin)) : box.bottom-origin;
      return {fileChar:end,phase:0,rowId:row.dataset.virtualId,kind:'row-end',beforePx};
    }
    return null;
  }
  return candidate;
}
export function validatePageCursorAdvance(before,after,direction=1) {
  const result=comparePageContentCursor(after,before);
  if(result==null)return {known:false,valid:true,reason:'cursor-unavailable'};
  return {known:true,valid:direction>0?result>0:result<0,reason:result===0?'same-content':result*direction<0?'reverse-content':'advanced'};
}

// Restore a saved page edge by content identity rather than a stale scrollTop.
// Return null unless a currently mounted DOM node exactly corresponds to the
// saved UTF-16 source position. The caller falls back to its pixel history.
export function resolvePageContentCursorScrollTop(content,reader,cursor,insetTop=0,measurement=null) {
  if(!cursor || !Number.isSafeInteger(cursor.fileChar) || !reader || !content)return null;
  const context=sharedContext(content,reader,measurement);
  const rows=bodyRows(content,context);
  const origin=reader.getBoundingClientRect().top;
  for(const row of rows) {
    if(row.dataset.virtualId!==cursor.rowId)continue;
    if(row.dataset.fileCharExact!=='1')return null;
    const start=Number(row.dataset.fileCharStart),end=Number(row.dataset.fileCharEnd);
    if(row.dataset.fileCharStart==='' || row.dataset.fileCharEnd==='' || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || cursor.fileChar<start || cursor.fileChar>end)return null;
    let box=null;
    if(cursor.kind==='row-start' && cursor.fileChar===start)box={top:measuredRect(row,context).top-Math.max(0,Number(cursor.beforePx)||0)};
    // Keep the measured whitespace tail inside the same source row. Snapping
    // to its bottom makes capture skip this row and select the next paragraph,
    // so a valid turn is rejected as a source-commit mismatch.
    else if(cursor.kind==='row-end' && cursor.fileChar===end)box={top:measuredRect(row,context).bottom-Math.max(0,Number(cursor.beforePx)||0)};
    else if(cursor.kind?.startsWith('illustration')) {
      const figure=Array.from(row.querySelectorAll('.reader-illustration[data-file-char]')).find(item =>
        item.dataset.illustrationId===cursor.illustrationId && Number(item.dataset.fileChar)===cursor.fileChar && (!Number.isSafeInteger(cursor.imageOrder)||(Number(item.dataset.illustrationOrder)||0)===cursor.imageOrder));
      if(!figure)return null;
      box=measuredRect(figure,context);
      // A visibility preference can hide a previously committed image. Its
      // insertion point still belongs to the exact source text; a zero DOM
      // rectangle must never restore the viewport to the document origin.
      if(box.width===0)return resolvePageContentCursorScrollTop(content,reader,
        {fileChar:cursor.fileChar,rowId:cursor.rowId,kind:'text-glyph'},insetTop,context);
      const point=cursor.kind==='illustration-before' ? box.top :
        cursor.phase===2 ? box.bottom+(Number(cursor.afterPx)||0) :
        box.top+box.height*Math.max(0,Math.min(1,Number(cursor.imageRatio)||0));
      return Number.isFinite(point)?reader.scrollTop+point-origin-insetTop:null;
    } else if(cursor.kind==='text-glyph') {
      const root=row.querySelector('.reader-block-text'),doc=row.ownerDocument;
      const pieces=textSourcePieces(root,start,end,doc,context);
      if(!pieces || !doc?.createRange)return null;
      const range=doc.createRange();
      for(const piece of pieces) {
        if(cursor.fileChar<piece.sourceStart || cursor.fileChar>piece.sourceEnd)continue;
        let lo=0,hi=piece.node.length;
        while(lo<hi){const mid=(lo+hi)>>>1;if(piece.map(mid)<cursor.fileChar)lo=mid+1;else hi=mid;}
        if(lo>=piece.node.length)continue;
        range.setStart(piece.node,lo);range.setEnd(piece.node,lo+1);
        box=range.getBoundingClientRect();break;
      }
      if(!box && cursor.fileChar===end){const r=measuredRect(row,context);box={top:r.bottom};}
    }
    if(!box || !Number.isFinite(box.top))return null;
    return reader.scrollTop+box.top+(Number(cursor.glyphOffsetY)||0)-origin-insetTop;
  }
  return null;
}


// A forward spread owns a logical start edge. Geometry still determines where
// lines fit, but after a late image/virtual-row measurement the edge can be
// resolved again using the *same* source cursor instead of stale scrollTop.
// Unknown, non-advancing, or unmounted edges must never trigger a blind skip.
export function captureForwardSpreadCursor(content,reader,nextOffset,insetTop=0) {
  if(!Number.isFinite(nextOffset) || nextOffset<=0)return null;
  const before=capturePageContentCursor(content,reader,insetTop);
  const after=capturePageContentCursor(content,reader,nextOffset+insetTop);
  const order=comparePageContentCursor(after,before);
  if(!after || (order!==null && order<=0))return null;
  return after;
}
export function resolveForwardSpreadCursorTarget(content,reader,cursor,insetTop,{
  from=reader?.scrollTop ?? 0,geometryTarget=NaN,maxDeviation=120
}={}) {
  if(!cursor || !Number.isSafeInteger(cursor.fileChar))return null;
  const resolved=resolvePageContentCursorScrollTop(content,reader,cursor,insetTop);
  // An exact source cursor is not an approximate pixel prediction. An image
  // reservation or virtual-row measurement can legitimately move it by more
  // than maxDeviation; discarding it would replay a previously painted leaf.
  // Keep the geometry target only as a hint when no exact DOM cursor exists.
  if(!Number.isFinite(resolved) || resolved<=from+0.5)return null;
  return resolved;
}
