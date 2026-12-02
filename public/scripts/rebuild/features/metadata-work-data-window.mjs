export const METADATA_WORK_DATA_WINDOW_PASS = 'v790-metadata-work-data-window-pass';
export const METADATA_WORK_SNAPSHOT_REVISION_PASS = 'v800-metadata-work-snapshot-revision-pass';
export const METADATA_WORK_PARTIAL_DUPLICATE_PASS = 'v800-metadata-work-partial-duplicate-pass';
export const METADATA_WORK_DATA_PAGE_SIZE = 60;
export const METADATA_WORK_DATA_CACHE_LIMIT_DESKTOP = 1200;
export const METADATA_WORK_DATA_CACHE_LIMIT_MOBILE = 720;

export function metadataWorkDataCacheLimit({ mobile = false } = {}) {
  return mobile ? METADATA_WORK_DATA_CACHE_LIMIT_MOBILE : METADATA_WORK_DATA_CACHE_LIMIT_DESKTOP;
}

function normalizePage(page = {}) {
  const offset = Math.max(0, Math.trunc(Number(page.offset) || 0));
  const items = Array.isArray(page.items) ? page.items : [];
  return {
    offset,
    items,
    nextCursor:String(page.nextCursor || ''),
    snapshotRevision:String(page.snapshotRevision || '').trim().slice(0,160)
  };
}


function workId(item = null) {
  return String(item?.id || '').trim();
}

export function validateMetadataWorkPage(currentPages = [], incomingPage = {}, expectedSnapshotRevision = '') {
  const incoming = normalizePage(incomingPage);
  const expected = String(expectedSnapshotRevision || '').trim().slice(0,160);
  if (expected && incoming.snapshotRevision !== expected) {
    const error = new Error('메타데이터 작품 목록의 데이터 세대가 페이지 요청 사이에 변경되었습니다.');
    error.code = 'METADATA_WORK_SNAPSHOT_MISMATCH';
    error.expectedSnapshotRevision = expected;
    error.snapshotRevision = incoming.snapshotRevision;
    error.pass = METADATA_WORK_SNAPSHOT_REVISION_PASS;
    throw error;
  }
  const incomingIds = new Set();
  for (const item of incoming.items) {
    const id = workId(item);
    if (!id) continue;
    if (incomingIds.has(id)) {
      const error = new Error(`메타데이터 작품 페이지 내부에 중복 작품이 있습니다: ${id}`);
      error.code = 'METADATA_WORK_DUPLICATE_PAGE';
      error.duplicateId = id;
      error.pass = METADATA_WORK_PARTIAL_DUPLICATE_PASS;
      throw error;
    }
    incomingIds.add(id);
  }
  const duplicateIds = [];
  for (const raw of Array.isArray(currentPages) ? currentPages : []) {
    const page = normalizePage(raw);
    if (page.offset === incoming.offset) continue;
    if (incoming.snapshotRevision && page.snapshotRevision && page.snapshotRevision !== incoming.snapshotRevision) {
      const error = new Error('메타데이터 작품 data-window에 서로 다른 데이터 세대가 섞였습니다.');
      error.code = 'METADATA_WORK_SNAPSHOT_MISMATCH';
      error.expectedSnapshotRevision = page.snapshotRevision;
      error.snapshotRevision = incoming.snapshotRevision;
      error.pass = METADATA_WORK_SNAPSHOT_REVISION_PASS;
      throw error;
    }
    for (const item of page.items) {
      const id = workId(item);
      if (id && incomingIds.has(id)) duplicateIds.push(id);
    }
  }
  if (duplicateIds.length) {
    const error = new Error(`메타데이터 작품 페이지가 기존 data-window와 ${duplicateIds.length}개 작품이 중복됩니다.`);
    error.code = 'METADATA_WORK_PARTIAL_DUPLICATE_PAGE';
    error.duplicateCount = duplicateIds.length;
    error.duplicateIds = Array.from(new Set(duplicateIds)).slice(0,12);
    error.pass = METADATA_WORK_PARTIAL_DUPLICATE_PASS;
    throw error;
  }
  return incoming.snapshotRevision || expected;
}

export function mergeMetadataWorkDataPages(currentPages = [], incomingPage = {}, { cacheLimit = METADATA_WORK_DATA_CACHE_LIMIT_DESKTOP } = {}) {
  const limit = Math.max(METADATA_WORK_DATA_PAGE_SIZE, Math.trunc(Number(cacheLimit) || METADATA_WORK_DATA_CACHE_LIMIT_DESKTOP));
  const incoming = normalizePage(incomingPage);
  const byOffset = new Map();
  for (const raw of Array.isArray(currentPages) ? currentPages : []) {
    const page = normalizePage(raw);
    if (page.items.length) byOffset.set(page.offset,page);
  }
  if (incoming.items.length) byOffset.set(incoming.offset,incoming);
  const sorted = Array.from(byOffset.values()).sort((a,b)=>a.offset-b.offset);
  let pivot = sorted.findIndex(page => page.offset === incoming.offset);
  if (pivot < 0) return [];

  let left = pivot;
  let right = pivot;
  while (left > 0) {
    const previous = sorted[left - 1];
    const current = sorted[left];
    if (previous.offset + previous.items.length !== current.offset) break;
    left -= 1;
  }
  while (right + 1 < sorted.length) {
    const current = sorted[right];
    const next = sorted[right + 1];
    if (current.offset + current.items.length !== next.offset) break;
    right += 1;
  }
  const connected = sorted.slice(left,right + 1);

  const countItems = pages => pages.reduce((sum,page)=>sum + page.items.length,0);
  while (connected.length > 1 && countItems(connected) > limit) {
    const first = connected[0];
    const last = connected[connected.length - 1];
    const incomingCenter = incoming.offset + incoming.items.length / 2;
    const firstCenter = first.offset + first.items.length / 2;
    const lastCenter = last.offset + last.items.length / 2;
    if (Math.abs(firstCenter - incomingCenter) >= Math.abs(lastCenter - incomingCenter)) connected.shift();
    else connected.pop();
  }
  return connected;
}

export function materializeMetadataWorkDataPages(pages = [], total = 0) {
  const sorted = (Array.isArray(pages) ? pages : []).map(normalizePage).filter(page=>page.items.length).sort((a,b)=>a.offset-b.offset);
  const baseOffset = sorted.length ? sorted[0].offset : 0;
  const works = sorted.flatMap(page=>page.items);
  const normalizedTotal = Math.max(baseOffset + works.length, Math.max(0,Math.trunc(Number(total) || 0)));
  const retainedEnd = baseOffset + works.length;
  return {
    pages:sorted,
    works,
    baseOffset,
    retainedEnd,
    hasPrevious:baseOffset > 0,
    hasNext:retainedEnd < normalizedTotal,
    nextCursor:sorted.length ? sorted[sorted.length - 1].nextCursor : '',
    total:normalizedTotal
  };
}


export function replaceMetadataWorkDataItem(pages = [], workId = '', replacement = null) {
  const key = String(workId || '');
  if (!key || !replacement) return Array.isArray(pages) ? pages : [];
  return (Array.isArray(pages) ? pages : []).map(raw => {
    const page = normalizePage(raw);
    let changed = false;
    const items = page.items.map(item => {
      const matches = String(item?.id || '') === key || (Array.isArray(item?.progressAliases) && item.progressAliases.some(alias => String(alias || '') === key));
      if (!matches) return item;
      changed = true;
      return replacement;
    });
    return changed ? { ...page, items } : raw;
  });
}

export function metadataWorkSeekOffset({ scrollTop = 0, itemHeight = 81, total = 0, pageSize = METADATA_WORK_DATA_PAGE_SIZE } = {}) {
  const height = Math.max(24, Number(itemHeight) || 81);
  const count = Math.max(0, Math.trunc(Number(total) || 0));
  const size = Math.max(1, Math.trunc(Number(pageSize) || METADATA_WORK_DATA_PAGE_SIZE));
  if (!count) return 0;
  const approximateIndex = Math.min(count - 1, Math.max(0, Math.floor((Number(scrollTop) || 0) / height)));
  return Math.max(0, Math.floor(approximateIndex / size) * size);
}
