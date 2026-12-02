import { classifyPageIllustrationBox } from './paged-illustration-visibility.mjs';
import {createPlainTextProjectionWindow} from './paged-projection-window.mjs';
import {createMixedIllustrationProjectionWindow} from './paged-mixed-projection-window.mjs';

// Transition snapshots are disposable visual effects. They must not force a
// deep-copy of exceptionally large text/DOM rows on a constrained device.
// The canonical reading surface and fileChar navigation never use this budget.
export const PAGE_ANIMATION_MAX_SOURCE_ELEMENTS = 1600;
export const PAGE_ANIMATION_MAX_SOURCE_CHARS = 24000;

// Project only mounted rows intersecting a page. Canonical rows remain in #content
// for search, virtual measurement, progress and the accessibility reading order.
export function createReaderPageSurface(reader, content) {
  const doc = reader.ownerDocument;
  // Prepare clones without a browsing context: cloning a sourced image into
  // the live document can start its request before its address is removed.
  const projectionDocument = doc.implementation.createHTMLDocument('');
  const shell = doc.createElement('div');
  shell.className = 'reader-page-surfaces';
  shell.setAttribute('aria-hidden', 'true');
  shell.setAttribute('data-i18n-skip', '');
  reader.insertBefore(shell, content);
  const second = doc.createElement('div');
  second.className = 'reader-page-plane reader-page-second';
  shell.appendChild(second);
  // Let the final page keep its measured line start, in either page count.
  // The native scroll limit must not clamp it into the middle of a line.
  const tail = doc.createElement('div');
  tail.className = 'reader-page-tail'; tail.setAttribute('aria-hidden','true');
  reader.appendChild(tail);
  let revision = 0, secondPaint = null, projectedStyles = new WeakMap(), rowSources = new WeakMap(), textWindows = new WeakMap(), mixedWindows = new WeakMap();
  let animationSnapshotSkips = 0, animationSnapshotAccepted = 0, lastAnimationWork = null;
  let windowedRowPaints = 0, windowedCharsSaved = 0, fullRowPaints = 0;
  let mixedRowPaints = 0, mixedCharsSaved = 0, mixedFiguresSkipped = 0;
  // Rows are mounted in document order. Read only the rows intersecting this
  // page, rather than forcing geometry for every mounted virtual row.
  function visibleRows(offset, clip, insetTop, insetBottom, height, readerTop, geometry, candidates = content.querySelectorAll('.reader-vrow')) {
    const start = readerTop + offset + insetTop;
    const end = readerTop + offset + height - insetBottom - clip;
    const read = row => {
      if (!geometry.has(row)) geometry.set(row, row.getBoundingClientRect());
      return geometry.get(row);
    };
    let lo = 0, hi = candidates.length;
    // Flow-layout rows have monotonically increasing bottom positions, even
    // when a single paragraph or illustration spans multiple pages.
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (read(candidates[mid]).bottom <= start) lo = mid + 1;
      else hi = mid;
    }
    const found = [];
    for (let index = lo; index < candidates.length; index++) {
      const row = candidates[index], r = read(row);
      if (r.top >= end) break;
      if (r.bottom > start && r.top < end) found.push({row,r});
    }
    return found;
  }
  const invalidate = () => { revision++; secondPaint = null; projectedStyles = new WeakMap(); rowSources = new WeakMap(); textWindows = new WeakMap(); mixedWindows = new WeakMap(); };
  function sourceNodes(row) {
    let saved=rowSources.get(row);
    if(!saved){
      // The caller already invalidates this projection on real content/style
      // mutations. Avoid querying every descendant twice for every painted
      // leaf of a multi-page virtual row.
      const styled=row.querySelectorAll('*');
      // One source descendant walk also produces the image index. Browser
      // querySelectorAll creates static snapshots, so this is safe until the
      // page surface's next explicit content invalidation.
      const images=[];
      for(const node of styled)if(node.tagName==='IMG')images.push(node);
      saved={styled,images,chars:null};
      rowSources.set(row,saved);
    }
    return saved;
  }
  // Preview only the rows a transition would copy. This keeps a giant virtual
  // paragraph's full text and illustrations in the canonical DOM while
  // avoiding two extra deep copies solely for page-turn animation.
  function snapshotWithinBudget({count, offset, firstClip, secondClip, insetTop, insetBottom, maxSourceElements, maxSourceChars, geometry, candidates}) {
    if (!Number.isFinite(maxSourceElements) && !Number.isFinite(maxSourceChars)) return true;
    const height = reader.clientHeight, rect = reader.getBoundingClientRect();
    let elements=0, chars=0, rowVisits=0;
    const leaves = count===2 ? [[0,firstClip],[offset,secondClip]] : [[0,firstClip]];
    for (const [leafOffset,clip] of leaves) {
      for (const {row} of visibleRows(leafOffset,clip,insetTop,insetBottom,height,rect.top,geometry,candidates)) {
        rowVisits++;
        const source=sourceNodes(row);
        elements+=source.styled.length+1;
        if (Number.isFinite(maxSourceElements) && elements>maxSourceElements) {
          lastAnimationWork={elements,chars,rowVisits,reason:'element-budget'};
          animationSnapshotSkips++; return false;
        }
        if (Number.isFinite(maxSourceChars)) {
          // textContent is materialized at most once per row and revision.
          // Text volume matters when an enormous paragraph has just 2 DOM elements.
          if (source.chars===null) { const text = row.textContent; source.chars=typeof text==='string'?text.length:0; }
          chars+=source.chars;
          if (chars>maxSourceChars) {
            lastAnimationWork={elements,chars,rowVisits,reason:'character-budget'};
            animationSnapshotSkips++; return false;
          }
        }
      }
    }
    lastAnimationWork={elements,chars,rowVisits,reason:'within-budget'};
    animationSnapshotAccepted++; return true;
  }
  const projectedStyleKeys = ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing','wordSpacing',
    'whiteSpace','wordBreak','overflowWrap','textAlign','textIndent','color','marginTop','marginBottom','paddingTop','paddingBottom'];
  function cloneStyle(source) {
    let saved = projectedStyles.get(source);
    if (saved) return saved;
    const computed = doc.defaultView.getComputedStyle(source);
    saved = {};
    for (const key of projectedStyleKeys) if (computed[key]) saved[key] = computed[key];
    projectedStyles.set(source,saved);
    return saved;
  }

  function paint(plane, { offset = 0, left = 0, width = reader.clientWidth, clip = 0, insetTop = 0, insetBottom = 0, sourceLeft = 0, geometry = new Map(), candidates } = {}) {
    const rect = reader.getBoundingClientRect(), height = reader.clientHeight;
    const font = doc.defaultView.getComputedStyle(content);
    const style = { left:`${left}px`, top:`${insetTop}px`, width:`${width}px`, height:`${Math.max(0,height-insetTop-insetBottom-clip)}px`,
      fontFamily:font.fontFamily,fontSize:font.fontSize,lineHeight:font.lineHeight,letterSpacing:font.letterSpacing,
      color:font.color, textAlign:font.textAlign };
    const rows = [];
    // Read geometry before changing the projection to avoid interleaving row
    // measurement with insertion. Keep only the currently visible projection.
    for (const {row,r} of visibleRows(offset,clip,insetTop,insetBottom,height,rect.top,geometry,candidates)) {
      const top = r.top-rect.top-offset-insetTop;
      rows.push({row,r,top,geometry:[r.left-rect.left-sourceLeft,top,r.width,r.height].join(':')});
    }
    const signature = JSON.stringify([revision,style]);
    const sameRows = previous => previous && rows.length === previous.rows.length &&
      rows.every((entry,index) => entry.row === previous.rows[index].row && entry.geometry === previous.rows[index].geometry);
    if (plane === second && secondPaint?.signature === signature && sameRows(secondPaint)) return;
    Object.assign(plane.style, style);
    // The already painted second page is a styled, sanitized projection. A
    // transition uses identical source rows and geometry but its leaf supplies
    // a different outer left position. Reuse its subtree without re-importing
    // the original content or recalculating descendant styles.
    const reuseKey = JSON.stringify([revision,offset,width,clip,insetTop,insetBottom,sourceLeft,
      font.fontFamily,font.fontSize,font.lineHeight,font.letterSpacing,font.color,font.textAlign]);
    if (plane !== second && secondPaint?.reuseKey === reuseKey && sameRows(secondPaint) &&
        !second.querySelector?.('img[data-comic-zoom-original-src],img.reader-comic-pinch-preview') && second.childNodes && typeof plane.replaceChildren === 'function') {
      plane.replaceChildren(...Array.from(second.childNodes, node => node.cloneNode(true)));
      return;
    }
    const clones = [];
    for (const {row,r,top} of rows) {
      const windowed = createPlainTextProjectionWindow(row,r,rect.top+offset+insetTop,
        rect.top+offset+height-insetBottom-clip,height,projectionDocument,textWindows) ||
        createMixedIllustrationProjectionWindow(row,r,rect.top+offset+insetTop,
          rect.top+offset+height-insetBottom-clip,height,projectionDocument,mixedWindows);
      const clone = windowed?.clone || projectionDocument.importNode(row, true);
      if(windowed){windowedRowPaints++;windowedCharsSaved+=windowed.sourceChars-windowed.retainedChars;
        if(windowed.kind==='mixed'){mixedRowPaints++;mixedCharsSaved+=windowed.sourceChars-windowed.retainedChars;
          mixedFiguresSkipped+=windowed.removedFigures;}}
      else fullRowPaints++;
      clone.removeAttribute('id');
      // Copy styles and sanitize IDs/images in one projected descendant walk.
      // This is important for very long virtual rows whose DOM tree is deep.
      // Keep every text subtree to preserve browser line wrapping and the
      // exact fileChar edge; blindly cutting a paragraph changes line breaks.
      const originalsStyled = windowed?.sourceElements ? [] : sourceNodes(row).styled;
      const cloneElements=clone.querySelectorAll('*'), clonedImages=[];
      cloneElements.forEach((element,index) => {
        if(element.hasAttribute?.('id'))element.removeAttribute('id');
        if(element.tagName==='IMG')clonedImages.push(element);
        const original = windowed?.sourceElements ? windowed.sourceElements.get(element) : originalsStyled[index];
        if (!original) return;
        Object.assign(element.style,cloneStyle(original));
      });
      if (windowed?.positions) for(const entry of windowed.positions) Object.assign(entry.element.style,entry.style);
      if (windowed) {
        const block=clone.firstElementChild;
        // cloneStyle() sets textIndent from the original; only the source's
        // first line should retain it on a sliced projection.
        if (windowed.startOffset>0 && block) block.style.textIndent='0px';
      }
      Object.assign(clone.style, { position:'absolute',left:`${r.left-rect.left-sourceLeft}px`,top:`${top}px`,
        width:`${r.width}px`,height:`${r.height}px`,margin:'0',transform:'none' });
      const originals = windowed?.imageSources ? [] : sourceNodes(row).images;
      clonedImages.forEach((image,index) => {
        const sourceImage=windowed?.imageSources ? windowed.imageSources.get(image) : originals[index];
        let box=sourceImage && geometry.get(sourceImage);
        if(sourceImage?.classList?.contains('reader-comic-pinch-preview')){
          // The transformed rectangle is not the canonical image box.
          const measured=sourceImage.getBoundingClientRect(),scale=Number(sourceImage.style.getPropertyValue('--reader-pinch-scale'))||1;
          box={width:measured.width/scale,height:measured.height/scale};
        }else if(sourceImage && !box){box=sourceImage.getBoundingClientRect();geometry.set(sourceImage,box);}
        // A temporary zoom Blob belongs only to the active DOM image. A
        // projected/animated clone must use the original adaptive URL.
        if(image.dataset.comicZoomOriginalSrc!==undefined){
          image.setAttribute('src',image.dataset.comicZoomOriginalSrc);image.style.aspectRatio=image.dataset.comicZoomOriginalAspect||'';
          delete image.dataset.comicZoomOriginalSrc;delete image.dataset.comicZoomOriginalAspect;
        }
        if(image.classList?.contains('reader-comic-pinch-preview')){
          image.classList.remove('reader-comic-pinch-preview');image.style.removeProperty('--reader-pinch-scale');image.style.removeProperty('--reader-pinch-origin');
          image.closest?.('.reader-comic-page')?.classList.remove('reader-comic-pinch-frame');
        }
        if (box?.width > 0 && box?.height > 0) Object.assign(image.style,{width:`${box.width}px`,height:`${box.height}px`});
        const pageBottom = height-insetBottom-clip;
        const sourceFigure=sourceImage?.closest?.('.reader-illustration');
        let atomicRect=sourceFigure && geometry.get(sourceFigure);
        if(sourceFigure && !atomicRect){atomicRect=sourceFigure.getBoundingClientRect();geometry.set(sourceFigure,atomicRect);}
        atomicRect ||= box;
        const classification=classifyPageIllustrationBox(
          atomicRect && atomicRect.top-rect.top-offset,
          atomicRect && atomicRect.bottom-rect.top-offset,insetTop,pageBottom);
        const visible=classification==='complete';
        // The canonical first leaf may hide this source image. Projection
        // visibility is independent: a full image on the right must reappear.
        image.style.visibility = visible ? 'visible' : 'hidden';
        // Canonical leaves hide partly covered figures. Projection clones must
        // independently decide visibility (and clear inherited defer markers).
        const figure=image.closest?.('.reader-illustration');
        if (figure) {
          figure.classList?.remove('reader-page-illustration-deferred');
          if (!visible) figure.style.visibility='hidden';
          else figure.style.visibility='visible';
        }
        if (visible) {
          image.loading = 'eager';
          // The projected right-page image may load before its canonical
          // counterpart (which is outside the native scroll viewport).
          // Warm only the genuinely visible source to settle its geometry
          // before that image moves onto the following left page.
          if(sourceImage && !sourceImage.complete && sourceImage.loading !== 'eager') sourceImage.loading='eager';
        }
        else {
          // One virtual row may span many pages. Its off-page illustrations
          // still reserve space, but must not bypass canonical lazy loading.
          image.removeAttribute('src');
          image.removeAttribute('srcset');
          image.loading = 'lazy';
          if (box) Object.assign(image.style,{width:`${box.width}px`,height:`${box.height}px`});
        }
      });
      clones.push(clone);
    }
    // Commit once instead of waking observers for every projected row.
    plane.replaceChildren(...clones);
    if (plane === second) secondPaint = {signature,reuseKey,rows};
  }
  function pageLayout() {
    const rect=reader.getBoundingClientRect(), box=content.getBoundingClientRect();
    const left=box.left-rect.left, width=box.width;
    return {left,width,right:reader.clientWidth-left-width};
  }
  return {
    invalidate,
    showSecond({ offset, clip, visible, insetTop = 0, insetBottom = 0 }) {
      if (second.hidden !== !visible) second.hidden = !visible;
      if (!visible) { if (second.children.length) second.replaceChildren(); secondPaint = null; return; }
      const layout=pageLayout();
      paint(second, {offset,clip,left:layout.right,width:layout.width,sourceLeft:layout.left,insetTop,insetBottom});
    },
    snapshot({ count, offset, firstClip, secondClip, insetTop = 0, insetBottom = 0,
      maxSourceElements = Infinity, maxSourceChars = Infinity }) {
      // One synchronous snapshot transaction: share source row membership and
      // rectangles between the budget check and detached transition paint.
      // Never retain these measurements beyond this call.
      const geometry = new Map();
      const candidates = content.querySelectorAll('.reader-vrow');
      if (!snapshotWithinBudget({count,offset,firstClip,secondClip,insetTop,insetBottom,maxSourceElements,maxSourceChars,geometry,candidates})) return null;
      const transition = doc.createElement('div');
      transition.className = 'reader-page-transition'; transition.inert = true;
      transition.setAttribute('aria-hidden','true');
      Object.assign(transition.style,{width:`${reader.clientWidth}px`,height:`${reader.clientHeight}px`});
      transition.dataset.pageCount=String(count);
      const layout=pageLayout();
      function page(side, offset, clip) {
        if(count!==2){const plane=doc.createElement('div');plane.className='reader-page-plane';transition.appendChild(plane);paint(plane,{clip,geometry,candidates});return;}
        const leaf=doc.createElement('div');leaf.className='reader-page-leaf';leaf.dataset.pageSide=side;
        const firstSide=reader.dataset?.comicDirection==='rtl'&&reader.classList.contains('reader-comic-book')?'right':'left';
        Object.assign(leaf.style,{left:`${side===firstSide?layout.left:layout.right}px`,width:`${layout.width}px`,height:`${reader.clientHeight}px`});
        const plane=doc.createElement('div');plane.className='reader-page-plane';leaf.appendChild(plane);transition.appendChild(leaf);
        paint(plane,{offset,clip,width:layout.width,sourceLeft:layout.left,insetTop,insetBottom,geometry,candidates});
      }
      const rtl=reader.dataset?.comicDirection==='rtl'&&reader.classList.contains('reader-comic-book');
      page(rtl?'right':'left',0,firstClip);
      if(count===2)page(rtl?'left':'right',offset,secondClip);
      shell.appendChild(transition);
      return transition;
    },
    getDiagnostics() { return {animationSnapshotSkips,animationSnapshotAccepted,lastAnimationWork,
      windowedRowPaints,windowedCharsSaved,fullRowPaints,
      mixedRowPaints,mixedCharsSaved,mixedFiguresSkipped}; },
    dispose() { secondPaint = null; projectedStyles = new WeakMap(); rowSources = new WeakMap(); textWindows = new WeakMap(); mixedWindows = new WeakMap(); shell.remove(); tail.remove(); }
  };
}
