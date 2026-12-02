import {readerControlPrefs} from './control-prefs.mjs';
// Ordinary scroll correction is never authoritative after an exact spread
// start has been committed. Explicit jump/slider destinations retain priority.
export function deferPassiveSpreadAnchor(app,v=app?.state?.readerVirtual,{notify=true}={}) {
  const prefs=readerControlPrefs(app);
  v ||= app?.state?.readerVirtual;
  if(prefs.readerReadingMode!=='paged'||(Number(prefs.readerPageCount)!==2&&!app.readerPages?.ownsActiveSpreadPosition?.())||!app?.state?.current)return false;
  if(app.state.readerChapterPaginationProbe)return true;
  if(v?.pendingScrollTarget||v?.pendingSliderMeasureTarget)return false;
  const owner=app.state.readerPositionAnchorOwner;
  if(owner?.kind==='chapter-end'&&owner.isInScope?.()){
    if(notify)owner.recheck?.();
    return true;
  }
  if(!app.readerPages?.ownsCommittedSpreadPosition?.()&&!app.readerPages?.ownsActiveSpreadPosition?.())return false;
  if(notify)app.readerPages.deferPassiveSpreadAnchor?.();
  return true;
}
