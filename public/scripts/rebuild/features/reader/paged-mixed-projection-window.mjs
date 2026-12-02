// Bounded mixed-text/illustration projection. The canonical reader row is
// never changed; all coordinates below are measured from its actual DOM.
// Restrict this path to plain direct text nodes and block-level figures.
// Complex chapter/search markup and uncertain geometry use full projection.
const MIN_CHARS = 10000;
const MIN_LINE_STARTS = 12;
const MAX_CHARS = 1000000;
const MAX_FIGURES = 48;
const MAX_TEXT_RUNS = 49;
const MAX_STARTS = 16000;
const MAX_CACHED_TOPS_PER_RUN = 128;

function makeStarts(node) {
  const value = node.data;
  const firstVisible = value.search(/[^\r\n]/);
  if (firstVisible < 0) return [];
  const first = value.lastIndexOf('\n', firstVisible - 1) + 1;
  const starts = [first];
  let pos = value.indexOf('\n', first);
  while (pos >= 0 && starts.length < MAX_STARTS) {
    const next = pos + 1;
    if (next < value.length && value[next] !== '\n' && value[next] !== '\r') starts.push(next);
    pos = value.indexOf('\n', next);
  }
  return pos >= 0 ? null : starts;
}


export function createMixedIllustrationProjectionWindow(row, rowRect, pageStart, pageEnd,
  pageHeight, projectionDocument, cache) {
  if (!row?.classList?.contains('reader-vrow-body') || rowRect.height < pageHeight * 2) return null;
  const root = row.querySelector?.('.reader-block-text');
  if (!root || root.parentElement !== row || row.childNodes.length !== 1) return null;
  const children=[];
  // Read the parent style at most once for this synchronous projection.
  let parentStyle;
  for(const child of root.childNodes){
    if(child.nodeType===1&&child.tagName==='SPAN'){
      // The validator compares against the real parent style.
      const view=root.ownerDocument.defaultView;
      const valid=child.attributes.length===2&&child.hasAttribute('data-reader-source-start')&&child.hasAttribute('data-reader-source-end')&&child.childNodes.length===1&&child.firstChild.nodeType===3;
      if(!valid)return null;
      const style=view.getComputedStyle(child),base=parentStyle ||= view.getComputedStyle(root);
      if(style.display!=='inline'||style.transform!=='none'||
        ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing','wordSpacing','whiteSpace','textTransform','verticalAlign','writingMode','direction','color','visibility','wordBreak','overflowWrap','textAlign'].some(k=>style[k]!==base[k])||
        ['paddingTop','paddingRight','paddingBottom','paddingLeft','marginTop','marginRight','marginBottom','marginLeft','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth'].some(k=>Math.abs(parseFloat(style[k])||0)>.01))return null;
      if(['::before','::after'].some(pseudo=>!['none','normal',''].includes(view.getComputedStyle(child,pseudo).content)))return null;
      children.push(child.firstChild);
    }else children.push(child);
  }
  if (children.length > MAX_TEXT_RUNS + MAX_FIGURES) return null;
  const textNodes = [], figures = [];
  let sourceChars = 0, hardLines = 0;
  for (const child of children) {
    if (child.nodeType === 3) {
      textNodes.push(child);
      sourceChars += child.length;
      // Only the eligibility threshold is needed here, not a full count or
      // an allocated array containing every newline in a long text run.
      if (hardLines < MIN_LINE_STARTS) {
        const text = child.data;
        for (let at = text.indexOf('\n'); at >= 0 && hardLines < MIN_LINE_STARTS; at = text.indexOf('\n', at + 1)) hardLines++;
      }
    } else if (child.nodeType === 1 && child.matches?.('figure.reader-illustration') &&
        child.children.length === 1 && child.firstElementChild?.tagName === 'IMG') {
      figures.push(child);
    } else return null;
  }
  if (!figures.length || figures.length > MAX_FIGURES || textNodes.length > MAX_TEXT_RUNS ||
      sourceChars < MIN_CHARS || sourceChars > MAX_CHARS || hardLines < MIN_LINE_STARTS ||
      children[0]?.nodeType !== 3) return null;
  const doc = row.ownerDocument;
  const css = parentStyle || doc.defaultView?.getComputedStyle?.(root);
  // Text indent, transforms, pseudo-elements or inline decorations may change
  // the independent run layout. Refuse optimization instead of approximating.
  if (!doc.createRange || !css || css.whiteSpace !== 'pre-wrap' ||
      (css.display && css.display !== 'block') ||
      (css.writingMode && css.writingMode !== 'horizontal-tb') ||
      (css.textTransform && css.textTransform !== 'none') ||
      (css.direction && css.direction !== 'ltr') ||
      (css.transform && css.transform !== 'none') ||
      ['textIndent','paddingTop','paddingBottom','paddingLeft','paddingRight',
      'marginTop','marginBottom','borderTopWidth','borderBottomWidth'].some(key =>
        Math.abs(parseFloat(css[key]) || 0) > 0.01)) return null;
  const rootRect = root.getBoundingClientRect();
  if (!Number.isFinite(rootRect.top) || !Number.isFinite(rootRect.left) || rootRect.width <= 0) return null;
  let state = cache.get(row);
  if (!state || state.root !== root || state.nodes.length !== textNodes.length ||
      state.nodes.some((node, index) => node !== textNodes[index] ||
        state.lengths[index] !== node.length || state.texts[index] !== node.data) ||
      state.figures.length !== figures.length || state.figures.some((figure,index)=>figure!==figures[index])) {
    const starts = textNodes.map(makeStarts);
    if (starts.some(item => item === null) || starts.reduce((sum,item) => sum + item.length,0) < MIN_LINE_STARTS) return null;
    state = {root,nodes:textNodes,lengths:textNodes.map(node => node.length),
      texts:textNodes.map(node=>node.data),figures:figures.slice(),starts,tops:textNodes.map(() => new Map())};
    cache.set(row,state);
  }
  const layoutKey = [css.fontFamily,css.fontSize,css.fontWeight,css.fontStyle,css.lineHeight,
    css.letterSpacing,css.wordSpacing,css.textAlign,css.wordBreak,css.overflowWrap,
    rootRect.width,rootRect.top-rowRect.top,rootRect.left-rowRect.left].join('|');
  if (state.width !== rowRect.width || state.height !== rowRect.height || state.layoutKey !== layoutKey) {
    state.width = rowRect.width; state.height = rowRect.height; state.layoutKey = layoutKey;
    state.tops = textNodes.map(() => new Map());
  }
  const range = doc.createRange();
  const topAt = (nodeIndex,lineIndex) => {
    const saved = state.tops[nodeIndex], starts = state.starts[nodeIndex];
    if (!saved.has(lineIndex)) {
      const node = textNodes[nodeIndex], start = starts[lineIndex];
      range.setStart(node,start);range.setEnd(node,Math.min(node.length,start+1));
      const result = range.getBoundingClientRect();
      if (saved.size >= MAX_CACHED_TOPS_PER_RUN) saved.delete(saved.keys().next().value);
      saved.set(lineIndex,Number.isFinite(result?.top) ? result.top-rowRect.top : NaN);
    }
    return rowRect.top + saved.get(lineIndex);
  };
  if (!state.starts[0].length || state.starts[0][0] !== 0) return null;
  // The very first source glyph supplies the browser's actual font leading.
  // Later text runs (including those following a figure) use the same leading.
  const baseline = topAt(0,0) - rootRect.top;
  if (!Number.isFinite(baseline) || baseline < -1 || baseline > 60) return null;
  const overscan = Math.min(pageHeight * 0.75,600);
  const lowY = pageStart - overscan, highY = pageEnd + overscan;
  const rowClone = projectionDocument.importNode(row,false);
  const rootClone = projectionDocument.importNode(root,false);
  rowClone.appendChild(rootClone);
  const sourceElements = new Map([[rootClone,root]]), imageSources = new Map(), positions = [];
  let retainedChars = 0, retainedFigures = 0;
  for (const [i,node] of textNodes.entries()) {
    const starts = state.starts[i];
    if (!starts.length) continue;
    const search = y => {
      let lo=0,hi=starts.length;
      while(lo<hi){const mid=(lo+hi)>>>1;if(topAt(i,mid)<y)lo=mid+1;else hi=mid;}
      return lo;
    };
    const begin = Math.max(0,search(lowY)-1);
    const finish = Math.min(starts.length,search(highY)+1);
    if (finish <= begin || topAt(i,begin) > highY) continue;
    const startOffset=starts[begin], endOffset=finish === starts.length ? node.length : starts[finish];
    if (endOffset <= startOffset) continue;
    const clone = projectionDocument.createElement('div');
    clone.className = 'reader-projection-text-run';
    clone.textContent = node.data.slice(startOffset,endOffset);
    Object.assign(clone.style,{position:'absolute',left:`${rootRect.left-rowRect.left}px`,
      top:`${topAt(i,begin)-rowRect.top-baseline}px`,width:`${rootRect.width}px`,
      margin:'0',padding:'0',textIndent:'0px'});
    rootClone.appendChild(clone);
    retainedChars+=endOffset-startOffset;
  }
  for (const figure of figures) {
    const box = figure.getBoundingClientRect();
    if (!Number.isFinite(box.top) || !Number.isFinite(box.height) || box.height <= 0 || box.width <= 0) return null;
    if (box.bottom <= pageStart || box.top >= pageEnd) continue;
    const clone = projectionDocument.importNode(figure,true);
    rootClone.appendChild(clone);
    sourceElements.set(clone,figure);
    const originalImg=figure.firstElementChild, clonedImg=clone.firstElementChild;
    imageSources.set(clonedImg,originalImg);
    sourceElements.set(clonedImg,originalImg);
    positions.push({element:clone,style:{position:'absolute',left:`${box.left-rowRect.left}px`,
      top:`${box.top-rowRect.top}px`,width:`${box.width}px`,height:`${box.height}px`,
      margin:'0',boxSizing:'border-box'}});
    retainedFigures++;
  }
  // Never replace the canonical projection if this frame retains almost all
  // the text or does not benefit from removing off-page illustration subtrees.
  if (sourceChars - retainedChars < Math.max(2500,sourceChars*0.15)) return null;
  return {clone:rowClone,sourceChars,retainedChars,sourceElements,imageSources,positions,
    removedFigures:figures.length-retainedFigures,kind:'mixed'};
}
