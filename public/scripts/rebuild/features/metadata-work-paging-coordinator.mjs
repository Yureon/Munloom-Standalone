import { computeMetadataWorkWindow, metadataWorkDomLimit, METADATA_WORK_ITEM_HEIGHT_FALLBACK } from './metadata-page-list-window.mjs';
import { metadataViewportIsMobile } from './metadata-responsive.mjs';
import {
  mergeMetadataWorkDataPages,
  materializeMetadataWorkDataPages,
  metadataWorkDataCacheLimit,
  validateMetadataWorkPage,
  metadataWorkSeekOffset,
  METADATA_WORK_DATA_PAGE_SIZE
} from './metadata-work-data-window.mjs';

export const METADATA_WORK_PAGING_COORDINATOR_PASS = 'v800-metadata-work-paging-coordinator-pass';
export const METADATA_WORK_MOBILE_DOCUMENT_SCROLL_PASS = 'v808-metadata-work-mobile-document-scroll-pass';

export function resolveMetadataWorkScrollMetrics({ mobile = false, listScrollTop = 0, listClientHeight = 0, listTop = 0, viewportHeight = 0 } = {}) {
  if (!mobile) return { scrollTop:Math.max(0,Number(listScrollTop)||0), clientHeight:Math.max(0,Number(listClientHeight)||0), documentScroll:false };
  return {
    scrollTop:Math.max(0,-(Number(listTop)||0)),
    clientHeight:Math.max(0,Number(viewportHeight)||0),
    documentScroll:true
  };
}

export function metadataWorkListScrollMetrics(list = null) {
  const mobile = metadataViewportIsMobile();
  let listTop = 0;
  try { listTop = Number(list?.getBoundingClientRect?.().top) || 0; } catch {}
  const viewportHeight = typeof window !== 'undefined' ? (Number(window.innerHeight) || (typeof document !== 'undefined' ? Number(document.documentElement?.clientHeight) || 0 : 0)) : 0;
  return resolveMetadataWorkScrollMetrics({
    mobile,
    listScrollTop:Number(list?.scrollTop) || 0,
    listClientHeight:Number(list?.clientHeight) || 0,
    listTop,
    viewportHeight
  });
}

export function metadataWorkDataCacheLimitForViewport() {
  const mobile = metadataViewportIsMobile();
  return metadataWorkDataCacheLimit({ mobile });
}

export function materializeMetadataWorkState(state = {}) {
  const materialized = materializeMetadataWorkDataPages(state.workPages,state.total);
  state.workPages = materialized.pages;
  state.works = materialized.works;
  state.workBaseOffset = materialized.baseOffset;
  state.total = materialized.total;
  state.nextCursor = materialized.hasNext ? (materialized.nextCursor || `offset:${materialized.retainedEnd}`) : '';
  state.workById = new Map(state.works.map(work => [String(work?.id || ''),work]).filter(([id])=>id));
  if (state.selected?.id && !state.workById.has(String(state.selected.id))) state.workById.set(String(state.selected.id),state.selected);
  return materialized;
}

export function metadataWorkWindowForList(state = {}, list = null, viewState = null) {
  const itemHeight = Number(state.workItemHeight) || METADATA_WORK_ITEM_HEIGHT_FALLBACK;
  const anchorLocalIndex = viewState?.anchorId ? state.works.findIndex(item => String(item?.id || '') === String(viewState.anchorId)) : -1;
  const mobile = metadataViewportIsMobile();
  const scrollMetrics = metadataWorkListScrollMetrics(list);
  const baseTop = Math.max(0,state.workBaseOffset) * itemHeight;
  const local = computeMetadataWorkWindow({
    count:state.works.length,
    scrollTop:Math.max(0,scrollMetrics.scrollTop - baseTop),
    viewportHeight:scrollMetrics.clientHeight,
    itemHeight,
    limit:metadataWorkDomLimit({ mobile }),
    anchorIndex:anchorLocalIndex,
    previousStart:Number.isFinite(Number(state.workWindowStart)) ? Math.max(0,Number(state.workWindowStart) - Math.max(0,state.workBaseOffset)) : -1
  });
  const retainedEnd = state.workBaseOffset + state.works.length;
  return {
    ...local,
    absoluteStart:state.workBaseOffset + local.start,
    topSpacer:baseTop + local.topSpacer,
    bottomSpacer:local.bottomSpacer + Math.max(0,state.total - retainedEnd) * itemHeight
  };
}

export function stageMetadataWorkPage(currentPages = [], pageRecord = {}, options = {}) {
  const cacheLimit = Math.max(METADATA_WORK_DATA_PAGE_SIZE,Math.trunc(Number(options.cacheLimit) || metadataWorkDataCacheLimitForViewport()));
  validateMetadataWorkPage(currentPages,pageRecord,String(options.expectedSnapshotRevision || ''));
  return mergeMetadataWorkDataPages(currentPages,pageRecord,{ cacheLimit });
}

export function captureWorkListViewState() {
  const list = document.getElementById('metadata-work-list');
  if (!list) return null;
  const focused = document.activeElement instanceof Element ? document.activeElement.closest('[data-work-id]') : null;
  const metrics = metadataWorkListScrollMetrics(list);
  let listTop = 0;
  try { listTop = Number(list.getBoundingClientRect?.().top) || 0; } catch {}
  const viewportTop = metrics.documentScroll ? 0 : listTop;
  let anchorId = '';
  let anchorOffset = 0;
  for (const item of Array.from(list.querySelectorAll('[data-work-id]'))) {
    let rect = null;
    try { rect = item.getBoundingClientRect?.(); } catch {}
    if (!rect || Number(rect.bottom) < viewportTop + 1) continue;
    anchorId = String(item.dataset.workId || '');
    anchorOffset = Math.round((Number(rect.top) || viewportTop) - viewportTop);
    break;
  }
  return {
    scrollTop:metrics.scrollTop,
    documentScroll:metrics.documentScroll,
    pageScrollY:metrics.documentScroll && typeof window !== 'undefined' ? Math.max(0,Number(window.scrollY)||0) : 0,
    anchorId,
    anchorOffset,
    focusedId:String(focused?.dataset?.workId || ''),
    capturedAt:Date.now()
  };
}

export function restoreWorkListViewState(snapshot, options = {}) {
  if (!snapshot) return;
  requestAnimationFrame(() => {
    const list = document.getElementById('metadata-work-list');
    if (!list) return;
    const anchor = snapshot.anchorId
      ? Array.from(list.querySelectorAll('[data-work-id]')).find(item => String(item.dataset.workId || '') === snapshot.anchorId)
      : null;
    const metrics = metadataWorkListScrollMetrics(list);
    if (anchor) {
      let listTop = 0;
      let anchorTop = 0;
      try {
        listTop = Number(list.getBoundingClientRect?.().top) || 0;
        anchorTop = Number(anchor.getBoundingClientRect?.().top) || listTop;
      } catch {}
      const referenceTop = metrics.documentScroll ? 0 : listTop;
      const delta = Math.round(anchorTop - referenceTop - (Number(snapshot.anchorOffset) || 0));
      if (Math.abs(delta) > 1) {
        if (metrics.documentScroll && typeof window !== 'undefined') window.scrollTo({ top:Math.max(0,(Number(window.scrollY)||0) + delta), behavior:'auto' });
        else list.scrollTop = Math.max(0,(Number(list.scrollTop)||0) + delta);
      }
    } else if (metrics.documentScroll && typeof window !== 'undefined') {
      let currentListTop = 0;
      try { currentListTop = (Number(window.scrollY)||0) + (Number(list.getBoundingClientRect?.().top)||0); } catch {}
      window.scrollTo({ top:Math.max(0,currentListTop + Math.max(0,Number(snapshot.scrollTop)||0)), behavior:'auto' });
    } else {
      const maxTop = Math.max(0,(Number(list.scrollHeight)||0) - (Number(list.clientHeight)||0));
      list.scrollTop = Math.min(maxTop,Math.max(0,Number(snapshot.scrollTop)||0));
    }
    if (options.restoreFocus !== false && snapshot.focusedId) {
      const active = document.activeElement;
      const focusLost = !active || active === document.body || !document.contains(active);
      if (focusLost) {
        const replacement = Array.from(list.querySelectorAll('[data-work-id]')).find(item => String(item.dataset.workId || '') === snapshot.focusedId);
        replacement?.focus?.({ preventScroll:true });
      }
    }
  });
}

export function metadataWorkSeekOffsetPlan({ scrollTop = 0, clientHeight = 0, itemHeight = METADATA_WORK_ITEM_HEIGHT_FALLBACK, total = 0, retainedStart = 0, retainedCount = 0 } = {}) {
  const retainedEnd = Math.max(0,Number(retainedStart)||0) + Math.max(0,Number(retainedCount)||0);
  const targetOffset = metadataWorkSeekOffset({ scrollTop, itemHeight, total });
  const nearStart = Number(scrollTop) <= Math.max(0,Number(retainedStart)||0) * itemHeight + 360;
  const nearEnd = Number(scrollTop) + Math.max(0,Number(clientHeight)||0) >= retainedEnd * itemHeight - 360;
  if (targetOffset < retainedStart) return targetOffset;
  if (targetOffset >= retainedEnd && targetOffset < total) return targetOffset;
  if (nearStart && retainedStart > 0) return Math.max(0,retainedStart - METADATA_WORK_DATA_PAGE_SIZE);
  if (nearEnd && retainedEnd < total) return retainedEnd;
  return null;
}
