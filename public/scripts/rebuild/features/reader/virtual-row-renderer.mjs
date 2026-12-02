import {comicLogicalLeaves} from './comic-logical-pages.mjs';
import {comicAutoCropForImage,imageDisplayPrefs} from './control-prefs.mjs';
import {readerAnnotationRanges} from './annotation-model.mjs';
import {renderChapterTextSegment} from './chapter-text-presentation.mjs';
import {offlineIllustrationUrl,restoreOfflineIllustrationUrl} from '../../core/offline-store.mjs';
import { createEl, escapeHtml } from '../../core/utils.mjs';
import {illustrationRequestWidth,capIllustrationResolution,spreadIllustrationDimensions,learnSpreadIllustrationDimensions,captureSpreadIllustrationSizeScope,validIllustrationDimensions,SPREAD_ILLUSTRATION_SIZE_PASS} from './illustration-quality.mjs';

export const READER_VIRTUAL_ROW_RENDERER_SPLIT_PASS = 'v793-reader-virtual-row-renderer-split-pass';
const SEARCH_MARK_CLASS = 'search-jump-highlight';
export const SEARCH_TARGET_CLASS = 'reader-search-target';
const comicPageNumber = image => /^cbz-page-(\d+)$/.exec(image?.id || '')?.[1];

// Suppress pathological stacks of generic combining diacritics (Zalgo-like
// text) for display only. Do not normalize or rewrite the stored source:
// chapter/image offsets, search, annotations and page geometry use UTF-16.
// CGJ is default-ignorable, has no glyph and retains one UTF-16 unit per
// replaced BMP mark. Script-specific vowels, viramas, tone marks, variation
// selectors, emoji modifiers and normal accents are deliberately excluded.
export const READER_COMBINING_STACK_PASS = 'v1222-reader-combining-stack-display-1';
const GENERIC_MARK_RUN = /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]{3,}/gu;
const GENERIC_MARK = /\p{M}/u;
const CGJ = '\u034f';
export function readerDisplayText(value) {
  const text = String(value ?? '');
  return text.replace(GENERIC_MARK_RUN, run => {
    let count = 0;
    const seen = new Map();
    for (const char of run) {
      if (char === CGJ || !GENERIC_MARK.test(char)) continue;
      count++;
      const repeat = (seen.get(char) || 0) + 1;
      seen.set(char, repeat);
      if (count >= 4 || repeat >= 3) {
        return run.replace(/\p{M}/gu, CGJ);
      }
    }
    return run;
  });
}


export function renderVirtualRow(app, row, options = {}) {
  if (row.type === 'header') {
    const title = String(row.title || '').trim();
    const className = title ? 'reader-vrow reader-vrow-header' : 'reader-vrow reader-vrow-header reader-vrow-header-empty';
    return createEl('section', { class:className, dataset:{ virtualId: row.id, chunk: row.chunk } }, title ? [
      createEl('h2', { text: title })
    ] : []);
  }
  const body = renderVirtualBodyHtml(app, row, options);
  const comic = comicPageNumber(row.illustrations?.[0]);
  const node=createEl('section', { class:'reader-vrow reader-vrow-body'+(row.chapterStart?' reader-vrow-chapter-start':'')+(comic?' reader-comic-row':''), dataset:{ readerCombiningDisplay: READER_COMBINING_STACK_PASS, virtualId: row.id, chunk: row.chunk, block: row.blockIndex, globalBlock: row.globalBlockIndex ?? '', fileCharStart: Number.isSafeInteger(row.fileCharStart) ? row.fileCharStart : '', fileCharEnd: Number.isSafeInteger(row.fileCharEnd) ? row.fileCharEnd : '', fileCharExact: row.globalBlockEstimated===false || Number.isSafeInteger(row.chapterFileCharStart) ? '1' : '0' } }, [
    createEl('div', { class:'reader-block-text', safeHtml: body || '(빈 블록)' })
  ]);
  for(const image of (row.illustrations?.length?node.querySelectorAll?.('img') || []:[])) {
    if(image.dataset.comicLogicalSide){const w=Number(image.dataset.comicLogicalWidth),h=Number(image.dataset.comicLogicalHeight);image.style.setProperty('--reader-logical-ratio',`${w} / ${h}`);image.style.setProperty('--reader-logical-width',`${w}px`);image.style.setProperty('--reader-logical-aspect',String(w/h));}
    const spreadFigure=image.closest?.('figure[data-reader-spread-illustration="1"]');
    if(spreadFigure?.dataset.readerSpreadDimensions===SPREAD_ILLUSTRATION_SIZE_PASS){
      const size=validIllustrationDimensions(image.getAttribute('width'),image.getAttribute('height'));
      if(size){spreadFigure.style.setProperty('--reader-spread-illustration-ratio',`${size.width} / ${size.height}`);spreadFigure.style.setProperty('--reader-spread-illustration-aspect',String(size.width/size.height));}
    }else if(spreadFigure&&!options.measurementOnly){
      const scope=captureSpreadIllustrationSizeScope(app),source=image.dataset.readerImageOriginal;
      const learn=()=>learnSpreadIllustrationDimensions(app,source,image.naturalWidth,image.naturalHeight,scope);
      image.addEventListener('load',learn,{once:true});if(image.complete)learn();
    }
    if(options.measurementOnly){
      // This image has no src (even before DOM insertion). Reserve geometry
      // without decoding or starting an offline image restoration request.
      const size=validIllustrationDimensions(image.getAttribute('width'),image.getAttribute('height'));
      if(size)image.style.aspectRatio=`${size.width} / ${size.height}`;
      capIllustrationResolution(image,app);
      continue;
    }
    image.addEventListener('load',()=>capIllustrationResolution(image,app),{once:true});
    // A chapter can reuse loaded text without fetching a payload again. Images
    // prepared since that load still need their stored Blob URL on first display.
    const source=image.dataset.readerImageSource;
    if(source&&!image.getAttribute('src')?.startsWith('blob:')) {
      let restoring=false;
      const restore=async()=>{
        if(restoring)return;restoring=true;
        const requested=image.getAttribute('src');
        try {
          const stored=await restoreOfflineIllustrationUrl(source,{allowOriginalFallback:true});
          if(stored&&image.getAttribute('src')===requested)image.src=stored;
          else if(image.dataset.readerImagePreview==='1'&&image.getAttribute('src')===requested&&globalThis.navigator?.onLine!==false){delete image.dataset.readerImagePreview;image.src=source;}
        } finally {restoring=false;}
      };
      image.addEventListener('error',()=>{void restore();},{once:true});
      if(globalThis.navigator?.onLine===false)void restore();
    }
    if(image.complete){capIllustrationResolution(image,app);if(comic)comicAutoCropForImage(app,image);}
  }
  return node;
}

export function renderVirtualBodyHtml(app, row, options = {}) {
  const annotations = readerAnnotationRanges(app,row);
  const h = app.state.search?.highlights || null;
  const query = h && h.chunk === row.chunk ? h.query : '';
  const illustrations = row.illustrations || [];
  const targetIndex = h && Number.isFinite(Number(h.index)) ? Number(h.index) : null;
  const matchLength = Number(h?.matchLength) || String(query).length;
  const text = String(row.text || '');
  const display = readerDisplayText(text);
  if (!illustrations.length) return renderSegment(text, 0);
  const requestWidth = illustrationRequestWidth(app); // One viewport measurement per row, not per image.
  let cursor = 0;
  let result = '';
  for (const [imageSequence,image] of illustrations.entries()) {
    const comic = comicPageNumber(image);
    const offset = Math.max(cursor, Math.min(text.length, Number(image.offset) || 0));
    if (!comic) result += renderSegment(text.slice(cursor, offset), cursor);
    const fileChar = (row.globalBlockEstimated===false || Number.isSafeInteger(row.chapterFileCharStart)) && Number.isSafeInteger(row.fileCharStart) ? row.fileCharStart+offset : '';
    const spreadSize=comic?null:spreadIllustrationDimensions(options.sourceApp||app,image);
    const figure = `<figure class="reader-illustration${comic?' reader-comic-page':''}"${comic?'':` data-reader-spread-illustration="1"${spreadSize?` data-reader-spread-dimensions="${SPREAD_ILLUSTRATION_SIZE_PASS}"`:``}`} data-illustration-id="${escapeHtml(String(image.id ?? `${row.id}:image:${imageSequence}`))}" data-file-char="${fileChar}" data-illustration-order="${imageSequence}">`;
    const deferred=image.deferredComic;
    const imageSrc=image.src||deferred?.src||'';
    if (comic && !imageSrc && !deferred) return figure + `<span>#${comic} · 이미지를 불러오지 못했습니다.</span></figure>`;
    if(options.measurementOnly){
      const size=spreadSize||validIllustrationDimensions(image.width,image.height);
      result+=figure+`<img${size?` width="${size.width}" height="${size.height}"`:''} alt="" aria-hidden="true"></figure>`;
      cursor=offset;
      continue;
    }
    const source=!imageSrc||imageSrc.startsWith('blob:') ? imageSrc : imageSrc+(imageSrc.includes('?')?'&':'?')+'w='+requestWidth+'&v=reader-image-v4&format=display';
    const stored=source&&(offlineIllustrationUrl(source)||offlineIllustrationUrl(imageSrc));
    const adaptive=!!comic&&!stored&&!app.api?.isLocal&&globalThis.navigator?.onLine!==false&&imageDisplayPrefs(app).imageAdaptive&&/^\/api\/novels\/[^/]+\/illustrations\/\d+\?rev=[a-f0-9]{64}$/.test(image.src);
    const src=escapeHtml(stored||(adaptive?source.replace('format=display','format=comic-preview'):source));
    const w=Number(spreadSize?.width??image.width),h=Number(spreadSize?.height??image.height);
    const reserved=Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0&&w<=32768&&h<=32768
      ? ` width="${w}" height="${h}"` : "";
    const markup = `<img${source?` src="${src}" data-reader-image-source="${escapeHtml(source)}"`:""}${deferred?` data-local-comic-token="${deferred.token}"`:""}${!comic&&!spreadSize?` data-reader-image-original="${escapeHtml(image.src)}"`:``}${adaptive?' data-reader-image-preview="1"':''}${reserved} alt="${comic ? `#${comic}${deferred?.failed?" · 이미지를 불러오지 못했습니다.":""}` : '일러스트'}" title="원본 보기" role="button" tabindex="0" aria-label="${comic ? `#${comic} 원본 보기` : '삽화 원본 보기'}" loading="lazy" decoding="async">`;
    const leaves=comic?comicLogicalLeaves(app,image):[];
    if(leaves.length){
      for(const leaf of leaves){
        const logicalFigure=figure.replace(`data-illustration-order="${imageSequence}"`, `data-illustration-order="${leaf.index}" data-comic-logical-side="${leaf.side}"`);
        result+=logicalFigure+markup.replace('<img ',`<img data-comic-logical-side="${leaf.side}" data-comic-logical-width="${leaf.width}" data-comic-logical-height="${leaf.height}" `)+'</figure>';
      }
    }else result+=figure+markup+'</figure>';
    if (comic) return result;
    cursor = offset;
  }
  return result + renderSegment(text.slice(cursor), cursor);

  function renderSegment(segment, start) {
    return row.chapterBody ? renderChapterTextSegment(segment,start,renderSourceSegment,{trimStart:true,trimEnd:true,sourceRuns:true}) : renderSourceSegment(segment,start);
  }

  function renderSourceSegment(segment, start) {
    const paint = (sourceText, offset = 0) => {
      const position = start + offset;
      const text = display.slice(position, position + sourceText.length);
      if (!annotations.length) return escapeHtml(text);
      let cursor = 0, html = '';
      for (const [first,last] of annotations) {
        const from = Math.max(0,first-position), to = Math.min(text.length,last-position);
        if (from >= to) continue;
        html += escapeHtml(text.slice(cursor,from));
        html += '<mark class="reader-saved-highlight">' + escapeHtml(text.slice(from,to)) + '</mark>';
        cursor = to;
      }
      return html + escapeHtml(text.slice(cursor));
    };
    if (!query) return paint(segment,0);
    return highlightVirtualRowText(segment, query, false, {
      absoluteTargetIndex: targetIndex,
      rowStart: (Number(row.start) || 0) + start,
      matchLength,
      paint
    });
  }
}

export function highlightVirtualRowText(text, query, caseSensitive, options = {}) {
  const source = String(text ?? '');
  const needle = String(query ?? '');
  const paint = options.paint || escapeHtml;
  if (!needle) return paint(source,0);
  const haystack = caseSensitive ? source : source.toLowerCase();
  const target = caseSensitive ? needle : needle.toLowerCase();
  const localTarget = Number(options.absoluteTargetIndex) - Number(options.rowStart || 0);
  let pos = 0;
  let out = '';
  while (target) {
    const idx = haystack.indexOf(target, pos);
    if (idx < 0) break;
    out += paint(source.slice(pos, idx),pos);
    const isTarget = Number.isFinite(localTarget) && idx === localTarget;
    const cls = isTarget ? `${SEARCH_MARK_CLASS} ${SEARCH_TARGET_CLASS}` : SEARCH_MARK_CLASS;
    const data = isTarget ? ` data-search-target="1" data-search-index="${escapeHtml(String(options.absoluteTargetIndex))}"` : '';
    out += `<mark class="${cls}"${data}>${paint(source.slice(idx, idx + needle.length),idx)}</mark>`;
    pos = idx + needle.length;
  }
  out += paint(source.slice(pos),pos);
  return out;
}
