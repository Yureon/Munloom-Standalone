import { readerControlPrefs } from './control-prefs.mjs';
import {activeChapterView} from './chapter-view.mjs';

export const CHAPTER_SETTLE_DOM_ANCHOR_PASS='v946-chapter-settle-dom-anchor-pass';

// Prefix heights can lag behind the live DOM during native scrolling. Capture
// before measurement adoption and restore only the actual DOM displacement.
export function captureChapterSettleAnchor(app,v,{force=false,locked=false}={}) {
  const current=app?.state?.current,chapter=activeChapterView(current);
  const reader=app?.els?.reader,content=app?.els?.content;
  if(!chapter || !reader || !content || force || locked || readerControlPrefs(app).readerReadingMode==='paged' ||
    v?.pendingScrollTarget || v?.pendingSliderMeasureTarget || !(Number(v?.userScrollActiveUntil)>0) ||
    Date.now()<v.userScrollActiveUntil || !['scroll','touch-scroll','touch-coast','drag-pan'].includes(v.lastUserScrollSource))return null;
  const top=reader.getBoundingClientRect().top+reader.clientTop;
  for(const node of content.querySelectorAll('.reader-vrow[data-virtual-id]')) {
    const rect=node.getBoundingClientRect();
    if(rect.height<=0 || rect.bottom<=top+36 || rect.top>=top+reader.clientHeight)continue;
    return {current,chapter,session:app.state.readerSessionId,id:node.dataset.virtualId,y:rect.top-top};
  }
  return null;
}

export function restoreChapterSettleAnchor(app,v,anchor,markScroll) {
  if(!anchor || app.state.current!==anchor.current || app.state.current?.chapterView!==anchor.chapter ||
    app.state.readerSessionId!==anchor.session || v.pendingScrollTarget || v.pendingSliderMeasureTarget ||
    Date.now()<v.userScrollActiveUntil)return false;
  const reader=app.els.reader,content=app.els.content;
  const node=Array.from(content.querySelectorAll('.reader-vrow[data-virtual-id]')).find(el=>el.dataset.virtualId===anchor.id);
  if(!node)return false;
  const delta=node.getBoundingClientRect().top-reader.getBoundingClientRect().top-reader.clientTop-anchor.y;
  const before=reader.scrollTop;
  if(Number.isFinite(delta) && Math.abs(delta)>0.5) {
    const target=Math.max(0,Math.min(reader.scrollHeight-reader.clientHeight,before+delta));
    markScroll?.(app,{source:CHAPTER_SETTLE_DOM_ANCHOR_PASS,scrollTop:target});
    reader.scrollTop=target;
  }
  v.lastChapterSettleDomAnchor={pass:CHAPTER_SETTLE_DOM_ANCHOR_PASS,rowId:anchor.id,deltaPx:reader.scrollTop-before,
    residualPx:node.getBoundingClientRect().top-reader.getBoundingClientRect().top-reader.clientTop-anchor.y,at:Date.now()};
  return true;
}
