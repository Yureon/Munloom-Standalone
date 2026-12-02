import {comicLogicalLeaves,comicLogicalMode} from './comic-logical-pages.mjs';
import { readerControlPrefs,readerAppearancePrefs,imageDisplayPrefs } from './control-prefs.mjs';
import { clamp } from '../../core/utils.mjs';
import { hasVirtualChunkHeading } from './chunk-headings.mjs';
import { estimateSpreadIllustrationHeight } from './illustration-quality.mjs';
import { resolveReaderPageInset } from './paged-page-geometry.mjs';

export const READER_ROW_MEASURED_MARGIN_HEIGHT_PASS = 'v519-reader-row-measured-margin-height-pass';
export const READER_VIRTUAL_ROW_MEASUREMENT_MODULE_PASS = 'v806-reader-virtual-row-measurement-module-pass';

export function estimateRowHeight(app, row) {
  const controls = readerControlPrefs(app);
  if (row.type === 'header') return hasVirtualChunkHeading(row) ? 76 : 0;
  const prefs = app.state.prefs || {}, appearance=readerAppearancePrefs(app);
  const leaves=comicLogicalLeaves(app,row.illustrations?.[0]);
  if(leaves.length){
    const reader=app.els.reader,mode=comicLogicalMode(app);
    if(mode==='spread')return Math.max(2,Math.ceil(2*Math.max(1,(reader?.clientHeight||600)-2*Math.max(0,Number(appearance.padV)||0)-2)));
    const available=Math.max(1,(app.els.content?.clientWidth||appearance.width||680)-2*(Number(appearance.padH)||0));
    const width=available*(Number(appearance.readerIllustrationWidthPercent)||100)/100;
    // Only a starting estimate; the existing measured row cache remains authoritative.
    const fit=imageDisplayPrefs(app).imageFit;
    return Math.max(48,Math.ceil(leaves.reduce((sum,leaf)=>{
      let w=fit==='default'?width:Math.min(width,leaf.width);
      if(fit==='screen')w=Math.min(w,Math.max(1,(reader?.clientHeight||600)-24)*leaf.width/leaf.height);
      return sum+w*leaf.height/leaf.width+8;
    },0)));
  }
  const fontSize = clamp(prefs.readerFontSize || 18, 10, 40);
  const lineHeight = clamp(prefs.lineHeight || 2.1, 1.2, 3.5);
  if (controls.readerReadingMode === 'paged' && Number(controls.readerPageCount) === 2) {
    const pageWidth = Math.max(1, app.els.content?.clientWidth || (app.els.reader?.clientWidth || 680)/2);
    const padding = Math.min(clamp(appearance.padH ?? 28,0,120), (app.els.reader?.clientWidth || pageWidth*2)*0.04)*2;
    const charsPerLine = Math.max(4,Math.floor(Math.max(40,pageWidth-padding)/(fontSize*0.92)));
    const lines = String(row.text || '').split('\n').reduce((sum,line)=>sum+Math.max(1,Math.ceil(line.length/charsPerLine)),0);
    const viewport=Math.max(1,Number(app.els.reader?.clientHeight)||600);
    const inset=resolveReaderPageInset(viewport,appearance.padV,fontSize*lineHeight,2);
    const illustrated=app.state.current?.novel?.isComic!==true&&prefs.showIllustrations!==false&&!(app.els.reader?.ownerDocument?.body?.classList?.contains('reader-illustrations-hidden'));
    const slots=illustrated?(row.illustrations||[]).filter(image=>!/^cbz-page-\d+$/.test(String(image?.id||''))).reduce((sum,image)=>sum+estimateSpreadIllustrationHeight(app,image,Math.max(1,pageWidth-padding),viewport,inset,appearance.readerIllustrationWidthPercent),0):0;
    return Math.max(48,Math.ceil(lines*fontSize*lineHeight+18+slots));
  }
  const contentWidth = Math.max(280, app.els.content?.clientWidth || clamp(appearance.width || 700, 320, 1100));
  const padH = clamp(appearance.padH ?? 28, 0, 120) * 2;
  const usableWidth = Math.max(220, contentWidth - padH);
  const charsPerLine = Math.max(12, Math.floor(usableWidth / (fontSize * 0.92)));
  const lines = String(row.text || '').split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
  return Math.max(48, Math.ceil(lines * fontSize * lineHeight + 18));
}

function readCssPx(value) {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? number : 0;
}

export function measureVirtualRowBox(el) {
  if (!el) return {height:0,rectHeight:0,margin:0};
  let rectHeight = 0;
  try { rectHeight = Number(el.getBoundingClientRect?.().height) || 0; } catch {}
  if (rectHeight <= 0) return {height:0,rectHeight:0,margin:0};
  let marginTop = 0;
  let marginBottom = 0;
  try {
    const view = el.ownerDocument?.defaultView || globalThis?.window || null;
    const style = view?.getComputedStyle?.(el);
    marginTop = readCssPx(style?.marginTop);
    marginBottom = readCssPx(style?.marginBottom);
  } catch {}
  return {height:Math.ceil(rectHeight + marginTop + marginBottom),rectHeight,margin:marginTop+marginBottom};
}
export function measureVirtualRowOuterHeight(el) { return measureVirtualRowBox(el).height; }

export function collectVirtualMeasureUpdates(app, heightEpsilon = 2) {
  const v = app?.state?.readerVirtual || null;
  const updates = new Map();
  let measuredRows = 0;
  let marginAdjustedRows = 0;
  let marginPxTotal = 0;
  app?.els?.content?.querySelectorAll?.('.reader-vrow[data-virtual-id]')?.forEach?.(el => {
    const id = el.dataset.virtualId;
    const box = measureVirtualRowBox(el), measured = box.height;
    if (!id || measured <= 0) return;
    measuredRows += 1;
    const marginPx = Math.max(0, box.margin);
    if (marginPx > 0) {
      marginAdjustedRows += 1;
      marginPxTotal += marginPx;
    }
    const old = v?.measureCache?.get?.(id);
    if (!Number.isFinite(old) || Math.abs(old - measured) > heightEpsilon) updates.set(id, measured);
  });
  if (v) {
    v.rowMeasuredMarginHeightPass = READER_ROW_MEASURED_MARGIN_HEIGHT_PASS;
    v.lastRowMeasuredMarginHeight = {
      pass: READER_ROW_MEASURED_MARGIN_HEIGHT_PASS,
      measuredRows,
      marginAdjustedRows,
      marginPxTotal: Math.round(marginPxTotal*1000)/1000,
      updates: updates.size,
      reason: 'virtual row measured heights include vertical margins so virtual totalHeight and DOM scrollHeight use the same row box basis',
      at: Date.now()
    };
  }
  return updates;
}
