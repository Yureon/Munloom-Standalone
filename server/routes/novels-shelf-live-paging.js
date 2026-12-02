'use strict';

const SHELF_LIVE_PAGING_PASS = 'v991-library-shelf-live-paging-pass';

function normalizeLivePaging(query = {}) {
  if (query.pagingMode !== SHELF_LIVE_PAGING_PASS) return null;
  const direction = ['next', 'previous'].includes(query.boundaryDirection) ? query.boundaryDirection : '';
  let source = query.boundaryIds;
  // JSON avoids Express/qs turning more than 20 repeated ids into an object.
  if (typeof source === 'string') {
    try { source = source.length <= 14000 ? JSON.parse(source) : []; } catch { source = []; }
  }
  if (!Array.isArray(source)) source = [];
  const ids = [...new Set(source.map(value => String(value || '').trim()).filter(Boolean))].slice(0, 64);
  return { direction, ids, scope:String(query.pagingScope || '').slice(0, 160) };
}

function livePagingScope(stableHash, authScope, normalizedQuery, adultDisplay) {
  const { focusNovelId, metadataCollectionRevision, ...query } = normalizedQuery;
  return stableHash({ pass:SHELF_LIVE_PAGING_PASS, authScope, query,
    adult:adultDisplay ? [adultDisplay.preference.revision, adultDisplay.preference.showAdultWorks, adultDisplay.policy.revision] : null });
}

function resolveLiveShelfPage(items, paging, requestedOffset, limit, variantIdsForNovel) {
  const wanted = new Set(paging.ids);
  let boundaryIndex = -1;
  // One bounded-memory scan; no per-user copy or second full-catalog index.
  for (let i = 0; i < items.length; i += 1) {
    if (!variantIdsForNovel(items[i]).some(id => wanted.has(String(id)))) continue;
    boundaryIndex = i;
    if (paging.direction === 'previous') break;
  }
  if (boundaryIndex >= 0) {
    const end = paging.direction === 'previous' ? boundaryIndex : Math.min(items.length, boundaryIndex + 1 + limit);
    const offset = paging.direction === 'previous' ? Math.max(0, end - limit) : boundaryIndex + 1;
    return { offset, end, boundaryFound:true };
  }
  // All supplied boundary files may have disappeared. Continue near the old
  // position instead of requiring a quiet catalog or jumping to the first page.
  const offset = Math.min(requestedOffset, Math.max(0, items.length - limit));
  return { offset, end:Math.min(items.length, offset + limit), boundaryFound:false };
}

module.exports = { SHELF_LIVE_PAGING_PASS, normalizeLivePaging, livePagingScope, resolveLiveShelfPage };
