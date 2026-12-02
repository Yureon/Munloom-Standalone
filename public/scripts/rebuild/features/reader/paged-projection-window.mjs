// A conservative windowed projection for long text and exact chapter source spans.
// Source coordinates are never modified: the canonical row remains complete.
// Window only at explicit newline boundaries so each retained line wraps with
// its original width. Rich text, illustrations, search marks, and paragraphs
// without sufficient hard breaks still use the exact deep-copy path.
const MIN_SOURCE_CHARS = 10000;
const MIN_HARD_LINES = 12;
const MAX_INDEXED_CHARS = 1000000;
const MAX_LINE_STARTS = 16000;
// Cap measured glyph coordinates for long-running reading sessions.
const MAX_CACHED_TOPS = 256;


function plainChapter_children(root){
  const output=[],view=root.ownerDocument?.defaultView,base=view?.getComputedStyle(root);
  for(const child of root.childNodes){
    if(child.nodeType===3){output.push(child);continue;}
    if(child.nodeType!==1||child.tagName!=='SPAN'||child.attributes.length!==2||
      !child.hasAttribute('data-reader-source-start')||!child.hasAttribute('data-reader-source-end')||
      child.childNodes.length!==1||child.firstChild.nodeType!==3)return null;
    const style=view?.getComputedStyle(child);
    if(!style||style.display!=='inline'||style.transform!=='none'||
      ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing','wordSpacing',
       'whiteSpace','textTransform','verticalAlign','writingMode','direction','color','visibility','wordBreak','overflowWrap','textAlign'].some(key=>style[key]!==base[key])||
      ['paddingTop','paddingRight','paddingBottom','paddingLeft','marginTop','marginRight','marginBottom','marginLeft',
       'borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth'].some(key=>Math.abs(parseFloat(style[key])||0)>.01))return null;
    if(['::before','::after'].some(pseudo=>!['none','normal',''].includes(view.getComputedStyle(child,pseudo).content)))return null;
    output.push(child.firstChild);
  }return output.length<=128?output:null;
}

export function createPlainTextProjectionWindow(row, rowRect, pageStart, pageEnd, pageHeight, projectionDocument, cache) {
  if (!row?.classList?.contains('reader-vrow-body') || rowRect.height < pageHeight * 2) return null;
  const root = row.querySelector?.('.reader-block-text');
  if (!root || root.parentElement !== row) return null;
  const nodes=plainChapter_children(root);if(!nodes?.length)return null;
  const text=nodes.length===1?nodes[0].data:nodes.map(node=>node.data).join('');
  const node={data:text,length:text.length};
  if(node.length<MIN_SOURCE_CHARS||node.length>MAX_INDEXED_CHARS)return null;
  let entry = cache.get(row);
  // A same-length edit can change line starts and glyph geometry.
  // The source string also detects edits that precede MutationObserver delivery.
  if (!entry || entry.nodes.length!==nodes.length || entry.nodes.some((n,i)=>n!==nodes[i]) || entry.length !== node.length || entry.text !== node.data) {
    const starts = [0];
    const text = node.data;
    let at = text.indexOf('\n');
    while (at >= 0 && starts.length < MAX_LINE_STARTS) {
      // Keep only non-empty start lines: empty hard lines retain their space
      // when included between the two real text anchors.
      if (at + 1 < text.length && text[at + 1] !== '\n' && text[at + 1] !== '\r') starts.push(at + 1);
      at = text.indexOf('\n', at + 1);
    }
    if (at >= 0 || starts.length < MIN_HARD_LINES) return null;
    entry = {nodes, length:node.length, text:node.data, starts};
    cache.set(row, entry);
  }
  const {starts} = entry;
  // Cache coordinates relative to the source row; viewport scrolling changes
  // absolute DOMRect.top without changing the text layout or source offsets.
  const doc = row.ownerDocument;
  const css = doc.defaultView?.getComputedStyle?.(root);
  if (!doc?.createRange || !css || css.whiteSpace !== 'pre-wrap' ||
      (css.writingMode && css.writingMode !== 'horizontal-tb') ||
      (css.textTransform && css.textTransform !== 'none') ||
      ['paddingTop','paddingBottom','paddingLeft','paddingRight','marginTop','marginBottom',
      'borderTopWidth','borderBottomWidth'].some(key=>Math.abs(parseFloat(css[key])||0)>0.01)) return null;
  // Width/height alone cannot detect a line reflow that has the same total height.
  const layoutKey = [css.fontFamily,css.fontSize,css.fontWeight,css.fontStyle,css.lineHeight,
    css.letterSpacing,css.wordSpacing,css.textAlign,css.wordBreak,css.overflowWrap,
    css.textIndent,css.direction].join('|');
  if (entry.width !== rowRect.width || entry.height !== rowRect.height || entry.layoutKey !== layoutKey) {
    entry.width = rowRect.width; entry.height = rowRect.height; entry.layoutKey = layoutKey;
    entry.tops = new Map();
  }
  const range = doc.createRange();
  const point=offset=>{for(let i=0;i<nodes.length;i++){if(offset<nodes[i].length||i===nodes.length-1)return[nodes[i],Math.min(offset,nodes[i].length)];offset-=nodes[i].length;}};
  const tops = entry.tops ||= new Map();
  const topAt = index => {
    if (!tops.has(index)) {
      range.setStart(...point(starts[index]));
      range.setEnd(...point(Math.min(node.length,starts[index]+1)));
      const rect = range.getBoundingClientRect();
      if (tops.size >= MAX_CACHED_TOPS) tops.delete(tops.keys().next().value);
      tops.set(index, Number.isFinite(rect?.top) ? rect.top - rowRect.top : NaN);
    }
    return rowRect.top + tops.get(index);
  };
  if (!Number.isFinite(topAt(0))) return null;
  const search = y => {
    let lo=0, hi=starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (topAt(mid) < y) lo=mid+1;
      else hi=mid;
    }
    return lo;
  };
  const overscan = Math.min(pageHeight * 0.75, 600);
  const begin = Math.max(0, search(pageStart - overscan) - 1);
  const finish = Math.min(starts.length, search(pageEnd + overscan) + 1);
  if (begin === 0 && finish === starts.length) return null;
  const startOffset=starts[begin];
  const endOffset=finish===starts.length ? node.length : starts[finish];
  if (endOffset <= startOffset || endOffset - startOffset > node.length * 0.85) return null;
  const firstTop=topAt(0), beginTop=topAt(begin);
  if (!Number.isFinite(beginTop)) return null;
  const rootRect=root.getBoundingClientRect();
  if (!Number.isFinite(rootRect.left) || !Number.isFinite(rootRect.top) || rootRect.width <= 0) return null;
  // The regular reader block has no internal spacing. Do not change the
  // positioning model of custom-styled content or pseudo-decorated blocks.
  const clone=projectionDocument.importNode(row, false);
  const textClone=projectionDocument.importNode(root,false);
  range.setStart(...point(startOffset));range.setEnd(...point(endOffset));
  textClone.appendChild(range.cloneContents());
  clone.appendChild(textClone);
  // Absolute within the full-height row: removed text never changes the
  // canonical line positions or the row geometry used by the page cursor.
  const top=rootRect.top - rowRect.top + beginTop - firstTop;
  Object.assign(textClone.style, {
    position:'absolute',left:`${rootRect.left-rowRect.left}px`,top:`${top}px`,
    width:`${rootRect.width}px`, margin:'0',padding:'0',
    ...(startOffset > 0 ? {textIndent:'0px'} : {})
  });
  return {clone,retainedChars:endOffset-startOffset,sourceChars:node.length,startOffset,endOffset};
}
