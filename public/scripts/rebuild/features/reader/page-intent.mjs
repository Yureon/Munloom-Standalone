import {readerControlPrefs} from './control-prefs.mjs';

// A new page/scroll intent supersedes delayed corrections from an older
// search, resume, chapter-edge or viewport transition in the same document.
export function cancelReaderPositionCorrections(app){
  // Invalidate already queued virtual correction callbacks, including those
  // captured before a button/keyboard/gamepad turn without pointer input.
  app.state.readerPositionInputVersion=(Number(app.state.readerPositionInputVersion)||0)+1;
  app.state.readerTouchBoundaryLanding = null;
  app.state.readerPositionAnchorOwner?.cancel?.();
  app.readerChromeAnchor?.cancel?.();
  const v=app.state.readerVirtual,win=app.els.reader?.ownerDocument?.defaultView;
  if(!v)return;
  if(v.pendingFocusRaf)win?.cancelAnimationFrame(v.pendingFocusRaf);
  v.pendingFocusRaf=0;v.pendingScrollTarget=null;v.pendingFocusTries=0;
  for(const timer of v.viewportTransitionTimers||[])win?.clearTimeout(timer);
  v.viewportTransitionTimers=[];v.pendingViewportTransitionAnchor=null;
}

// In page mode the native scroll container is a positioning instrument, not
// a native reading gesture. Delayed WebKit scroll events, chapter probes and
// browser clamping must never arm scroll/coast/append correction policies.
export const PAGED_SCROLL_OWNERSHIP_PASS='paged-scroll-ownership-v1207';
export function clearPagedNativeScrollActivity(app){
  const v=app?.state?.readerVirtual;
  if(v){v.userScrollActiveUntil=0;v.lastUserScrollSource='page-navigation';}
}
export function classifyPagedReaderScroll(app){
  if(!app?.state?.current || readerControlPrefs(app).readerReadingMode!=='paged')return null;
  clearPagedNativeScrollActivity(app);
  const pages=app.readerPages;
  const kind=app.state.readerChapterPaginationProbe||pages?.ownsActiveSpreadPosition?.()?'staging':pages?.ownsCommittedSpreadPosition?.()?'committed':'positioning';
  const stats=app.state.readerPagedScrollStats ||= {pass:PAGED_SCROLL_OWNERSHIP_PASS,staging:0,committed:0,positioning:0};
  stats[kind]++;stats.lastKind=kind;stats.lastTop=app.els.reader?.scrollTop??null;
  return kind;
}
