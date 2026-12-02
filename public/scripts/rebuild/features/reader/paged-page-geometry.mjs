// Measure just the nearby text band, even when a virtual row holds a long paragraph.
// Keep the measured band local to the current page. Flow-layout virtual rows
// are ordered; do not read geometry for every off-screen mounted row.
export function collectReaderPageBoxes(reader, content, pages = 1) {
  const doc = reader.ownerDocument, rect = reader.getBoundingClientRect(), height = reader.clientHeight;
  const band = height * (pages === 2 ? 2 : 1);
  const lo = rect.top-band-8, hi = rect.bottom+band+8, boxes=[];
  const add = (r, kind = 'text') => { if (r && r.height>0 && r.bottom>=lo && r.top<=hi) boxes.push(kind === 'image' ? {top:r.top-rect.top,bottom:r.bottom-rect.top,kind} : {top:r.top-rect.top,bottom:r.bottom-rect.top}); };
  let nodes=0;
  // Reuse one Range. A full text node inside the measurement band needs
  // getClientRects() only, not two O(log(text length)) glyph searches.
  const range=doc.createRange();
  const rows=content.querySelectorAll('.reader-vrow');
  // Binary search and the visible-band walk can visit the same row.
  // Share only within this synchronous read-only measurement, never across
  // a scroll, font/image update, virtual mount or animation frame.
  const rects = new Map();
  const rowRect = index => {
    let value=rects.get(index);
    if (!value) { value=rows[index].getBoundingClientRect(); rects.set(index,value); }
    return value;
  };
  let left=0,right=rows.length;
  while(left<right) {
    const mid=(left+right)>>>1;
    if(rowRect(mid).bottom<lo) left=mid+1;
    else right=mid;
  }
  for (let i=left;i<rows.length;i++) {
    const row=rows[i],outer=rowRect(i);
    if (outer.top>hi) break;
    if (outer.bottom<lo) continue;
    const walker = doc.createTreeWalker(row,4);
    let node;
    while ((node=walker.nextNode()) && nodes++<1024) {
      const length=node.length;
      if (!length || !node.textContent.trim()) continue;
      range.selectNodeContents(node);
      const entire=range.getBoundingClientRect();
      if (entire.bottom<lo || entire.top>hi || entire.height<=0) continue;
      if(entire.top>=lo && entire.bottom<=hi) {
        for(const r of range.getClientRects()) add(r);
        continue;
      }
      const at = index => {
        range.setStart(node,index); range.setEnd(node,Math.min(length,index+1));
        return range.getBoundingClientRect();
      };
      const bound = (y,bottom) => {
        let left=0,right=length;
        while (left<right) { const mid=Math.floor((left+right)/2),r=at(mid); if ((bottom?r.bottom:r.top)<y) left=mid+1; else right=mid; }
        return left;
      };
      const start=entire.top<lo ? bound(lo,true) : 0;
      const end=entire.bottom>hi ? Math.min(length,bound(hi,false)+1) : length;
      if (start>=end) continue;
      range.setStart(node,start); range.setEnd(node,end);
      for (const r of range.getClientRects()) add(r);
    }
    // The atomic image occupies the FIGURE box, including its page margins.
    // The cursor engine also uses this figure box. Mixing IMG and FIGURE
    // coordinates causes a thin image strip to leak through a deferred leaf.
    for (const figure of row.querySelectorAll('.reader-illustration')) add(figure.getBoundingClientRect(), 'image');
  }
  return boxes.sort((a,b)=>a.top-b.top || a.bottom-b.bottom);
}

export function resolveReaderSpreadBoundary(boxes, height, pages = 1, insets = {}) {
  const top = pages === 2 ? Math.max(0,Number(insets.top)||0) : 0;
  const bottom = pages === 2 ? Math.max(0,Number(insets.bottom)||0) : 0;
  height = Math.max(1,height-top-bottom);
  if (top) boxes = boxes.map(box=>({...box,top:box.top-top,bottom:box.bottom-top}));
  const first = resolveReaderPageBoundary(boxes, height);
  if (pages !== 2) return { ...first, firstClip:first.clip, secondClip:0, secondOffset:0 };
  // Exact source alignment can move the right leaf away from the provisional
  // pixel edge. Its fitting/clipping must be measured from that actual start.
  if(Number.isFinite(insets.secondOffset) && insets.secondOffset>0){
    first.next=insets.secondOffset;
    first.clip=Math.max(first.clip,height-first.next,0);
  }
  const second = resolvePageBoundaryAtOffset(boxes, height, first.next);
  const before = resolvePageBoundaryAtOffset(boxes, height, first.previous);
  // A spread's next left page must start *after* all complete content already
  // painted on its right leaf. This includes illustrations: previously only
  // text was counted as consumed, so a full image could reappear on the next
  // leaf when an adjacent overflowing text line shortened the advance.
  const rightEnd = first.next + height - second.clip;
  let consumedEnd=first.next;
  for (const box of boxes) {
    if (box.top >= first.next - 0.5 && box.bottom <= rightEnd + 0.5 && box.bottom > first.next + 0.5)
      consumedEnd=Math.max(consumedEnd,box.bottom);
  }
  const advance = Math.max(first.next+second.next,consumedEnd);
  return { next:advance, previous:first.previous+before.previous,
    firstClip:first.clip, secondClip:second.clip, secondOffset:first.next };
}

export function resolveReaderPageInset(height, padV, lineHeight, pages = 1) {
  if (pages !== 2) return 0;
  const line=Math.max(24,Number.parseFloat(lineHeight)||32);
  return Math.min(Math.max(0,Number(padV)||0),Math.max(0,(height-Math.min(height,line*2))/2));
}

export function captureReaderPageTextAnchor(reader, content, viewportY = 36) {
  const doc = reader.ownerDocument, readerTop = reader.getBoundingClientRect().top, y = readerTop + viewportY;
  const height=reader.clientHeight;
  let range;
  for (const row of content.querySelectorAll('.reader-vrow-body')) {
    const outer = row.getBoundingClientRect();
    if (outer.bottom <= y || outer.top > y + height) continue;
    const images = Array.from(row.querySelectorAll('.reader-illustration img'));
    for (let imageIndex=0;imageIndex<images.length;imageIndex++) {
      const image=images[imageIndex],box=(image.classList?.contains('reader-comic-pinch-preview')?image.closest('.reader-comic-page')||image:image).getBoundingClientRect();
      if (box.height>0 && box.top<=y && box.bottom>y) return {rowId:row.dataset?.virtualId,imageIndex,
        imageRatio:Math.max(0,Math.min(1,(y-box.top)/box.height)),viewportY};
    }
    const walker = doc.createTreeWalker(row,4);
    range ||= doc.createRange();
    let node, offset = 0;
    while ((node = walker.nextNode())) {
      const length = node.length;
      if (!length) continue;
      range.selectNodeContents(node);
      if (!node.textContent.trim() || range.getBoundingClientRect().bottom <= y) { offset += length; continue; }
      let left = 0, right = length;
      while (left < right) {
        const mid = Math.floor((left+right)/2);
        range.setStart(node,mid); range.setEnd(node,Math.min(length,mid+1));
        if (range.getBoundingClientRect().bottom <= y) left=mid+1; else right=mid;
      }
      if (left >= length) { offset += length; continue; }
      if (left>0 && /[\uDC00-\uDFFF]/u.test(node.textContent[left]) && /[\uD800-\uDBFF]/u.test(node.textContent[left-1])) left--;
      range.setStart(node,left);range.setEnd(node,Math.min(length,left+(/^[\uD800-\uDBFF]/u.test(node.textContent.slice(left)) ? 2 : 1)));
      const box=range.getBoundingClientRect();
      if (box.height<=0) { offset += length; continue; }
      return { rowId:row.dataset?.virtualId, offset:offset+left, viewportY:box.top-readerTop };
    }
  }
  return null;
}

export function measureReaderPageAnchor(reader, content, anchor) {
  if (!anchor?.rowId) return null;
  let row;
  for (const item of content.querySelectorAll('.reader-vrow-body')) {
    if (item.dataset?.virtualId===anchor.rowId) { row=item; break; }
  }
  if (!row) return null;
  if (anchor.imageIndex != null) {
    const image=row.querySelectorAll('.reader-illustration img')[anchor.imageIndex],box=(image?.classList?.contains('reader-comic-pinch-preview')?image.closest('.reader-comic-page')||image:image)?.getBoundingClientRect();
    return box?.height>0 ? box.top+box.height*anchor.imageRatio : null;
  }
  let remaining=anchor.offset,node;
  const walker=reader.ownerDocument.createTreeWalker(row,4),range=reader.ownerDocument.createRange();
  while ((node=walker.nextNode())) {
    if (remaining>=node.length) { remaining-=node.length;continue; }
    range.setStart(node,Math.max(0,remaining));range.setEnd(node,Math.min(node.length,remaining+2));
    const box=range.getBoundingClientRect();
    return box.height>0 ? box.top : null;
  }
  return null;
}

// Reveal only the line crossing the new page's top edge. Leave oversized
// illustrations alone so an image anchor cannot jump to an unrelated position.
export function resolveReaderPageStartCorrection(boxes, delta, height) {
  const crossing=mergeReaderPageLines(boxes).find(box=>box.top-delta < -0.5 && box.bottom-delta > 0.5 && box.bottom-box.top <= height);
  return crossing ? crossing.top : delta;
}

const compareBoxes = (a,b) => a.top-b.top || a.bottom-b.bottom;
// collectReaderPageBoxes already returns sorted rectangles. Other callers
// may supply arbitrary order; keep the legacy stable sort in that case.
// Compare shifted coordinates too, preserving rounding at page boundaries.
function orderedPageBoxes(boxes, offset=0) {
  const compare=offset===0?compareBoxes:(a,b)=>(a.top-offset)-(b.top-offset)||(a.bottom-offset)-(b.bottom-offset);
  for(let i=1;i<boxes.length;i++) {
    if(compare(boxes[i-1],boxes[i])>0) return [...boxes].sort(compare);
  }
  return boxes;
}
function mergeReaderPageLines(boxes, offset=0) {
  // Never merge atomic illustrations with text. Shift while merging rather
  // than allocating a second array of translated rectangles for each leaf.
  const lines=[];
  for (const box of orderedPageBoxes(boxes,offset)) {
    const top=offset===0?box.top:box.top-offset, bottom=offset===0?box.bottom:box.bottom-offset;
    if (box.kind === 'image') { lines.push({top,bottom,kind:box.kind}); continue; }
    const line=lines.at(-1);
    if (line && line.kind !== 'image' && top<line.bottom-0.5) line.bottom=Math.max(line.bottom,bottom);
    else lines.push({top,bottom,kind:box.kind});
  }
  return orderedPageBoxes(lines);
}

export function resolveReaderPageEndStart(boxes, inset = 0) {
  return mergeReaderPageLines(boxes).find(box=>box.top>=inset-0.5)?.top ?? inset;
}

export function resolveReaderPageBoundary(boxes, height) {
  return resolvePageBoundaryAtOffset(boxes,height,0);
}
function resolvePageBoundaryAtOffset(boxes, height, offset) {
  const h=Math.max(1,Number(height)||1),edge=h-3;
  const lines=mergeReaderPageLines(boxes,offset);
  // A block crossing the bottom belongs to the next page in full.
  let next, previous=-h, foundPrevious=false;
  for (const box of lines) {
    if (!foundPrevious && box.top< -1 && box.top>=-h+3) { previous=box.top; foundPrevious=true; }
    if (box.top>1 && box.bottom>edge) { next=box; break; }
  }
  let forward=next ? Math.max(1,Math.min(h,next.top)) : h;
  const visibleEnd=h-(next && next.top<h ? Math.max(0,h-next.top) : 0);
  // No filter/map/spread allocations or argument-count limit on large bands.
  for (const box of lines) {
    if (box.bottom<=visibleEnd+0.5 && box.top>=-0.5 && box.kind!=='image')
      forward=Math.max(forward,box.bottom);
  }
  if(next?.kind==='image' && next.top>1 && next.top<h) forward=Math.min(forward,next.top);
  return { next:forward,previous,clip:next && next.top<h ? Math.max(0,h-next.top) : 0 };
}
