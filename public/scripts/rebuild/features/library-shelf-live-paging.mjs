import { libraryShelfItemIdentityKeys, assertLibraryShelfPageUnique } from './library-shelf-paging-contract.mjs';

export const SHELF_LIVE_PAGING_PASS = 'v991-library-shelf-live-paging-pass';

export function shelfBoundaryIds(items = [], prepend = false) {
  const ordered = prepend ? items : items.slice().reverse();
  const ids = new Set();
  // Prefer adjacent works, with aliases as fallbacks when a representative changes.
  for (const item of ordered.slice(0, 32)) {
    for (const id of libraryShelfItemIdentityKeys(item).slice(0, 2)) ids.add(id);
    if (ids.size >= 64) break;
  }
  const result = [];
  // Omit an oversized boundary rather than sending a partial identity. The server
  // can still continue near the old offset when no intact boundary fits.
  for (const id of ids) {
    if (encodeURIComponent(JSON.stringify([...result, id])).length <= 3200) result.push(id);
  }
  return result;
}

export function isLiveShelfPage(payload, request) {
  const live = payload?.livePaging;
  return !!request.boundaryDirection && live?.pass === SHELF_LIVE_PAGING_PASS
    && live.scope === request.pagingScope && live.direction === request.boundaryDirection
    && Number(live.requestedOffset) === Number(request.offset)
    && Array.isArray(live.boundaryIds) && live.boundaryIds.length === request.boundaryIds.length
    && live.boundaryIds.every((id, index) => id === request.boundaryIds[index]);
}

export function newLiveShelfItems(existing, incoming, offset = 0) {
  assertLibraryShelfPageUnique(incoming, offset);
  const known = new Set(existing.flatMap(libraryShelfItemIdentityKeys));
  return incoming.filter(item => {
    const keys = libraryShelfItemIdentityKeys(item);
    if (keys.some(id => known.has(id))) return false;
    keys.forEach(id => known.add(id));
    return true;
  });
}

export async function rebuildLiveShelfWindow(payload, plan, requestPage, pageSize = 48) {
  const maxPages = Math.max(1, Math.ceil(plan.targetCount / pageSize));
  const beforePages = Math.min(maxPages - 1, Math.floor(Math.max(0,
    plan.anchorIndex - (payload.livePositionFallback ? 0 : Number(payload.focus.index) - Number(payload.offset))) / pageSize));
  let items = payload.items.slice(), head = payload, tail = payload, pages = 1;
  const fetchFrom = (page, direction) => requestPage({
    offset:direction === 'previous' ? Math.max(0, Number(page.offset) - pageSize) : Number(page.offset) + page.items.length,
    cursor:'', focusNovelId:'', snapshotRevision:page.snapshotRevision,
    liveBoundary:{ direction, scope:payload.livePaging.scope, ids:shelfBoundaryIds(page.items, direction === 'previous') }
  });
  for (let i = 0; i < beforePages && Number(head.offset) > 0 && head.items.length; i += 1) {
    head = await fetchFrom(head, 'previous'); pages += 1;
    items = [...newLiveShelfItems(items, head.items, head.offset), ...items];
  }
  while (pages < maxPages && tail.nextCursor && tail.items.length) {
    tail = await fetchFrom(tail, 'next'); pages += 1;
    items.push(...newLiveShelfItems(items, tail.items, tail.offset));
  }
  return { ...payload, items, offset:head.offset, nextCursor:tail.nextCursor,
    snapshotRevision:tail.snapshotRevision, total:tail.total, counts:tail.counts,
    mutationWindow:{ ...plan, startOffset:head.offset, restoredCount:items.length } };
}
