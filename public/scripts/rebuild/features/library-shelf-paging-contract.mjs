export const LIBRARY_SHELF_SNAPSHOT_REVISION_PASS = 'v800-library-shelf-snapshot-revision-pass';
export const LIBRARY_SHELF_PARTIAL_DUPLICATE_PASS = 'v800-library-shelf-partial-duplicate-pass';
export const LIBRARY_SHELF_WINDOW_INTEGRITY_PASS = 'v801-library-shelf-window-integrity-pass';
export const LIBRARY_SHELF_LOCAL_REMOVAL_BOOKKEEPING_PASS = 'v800-library-shelf-local-removal-bookkeeping-pass';
const LIBRARY_SHELF_CURSOR_PASS = 'v566-library-shelf-cursor-pass';

export function encodeLibraryShelfCursor(offset = 0) {
  try {
    return btoa(JSON.stringify({ pass:LIBRARY_SHELF_CURSOR_PASS, offset:Math.max(0,Number(offset)||0) }))
      .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  } catch { return ''; }
}

export function payloadShelfSnapshotRevision(payload = null) {
  return String(payload?.snapshotRevision || '').trim().slice(0,160);
}

export function validateLibraryShelfSnapshot(payload = null, expectedRevision = '') {
  const actual = payloadShelfSnapshotRevision(payload);
  const expected = String(expectedRevision || '').trim().slice(0,160);
  if (expected && actual !== expected) {
    const error = new Error('서재 데이터 세대가 페이지 요청 사이에 변경되었습니다.');
    error.code = 'LIBRARY_SHELF_SNAPSHOT_MISMATCH';
    error.expectedSnapshotRevision = expected;
    error.snapshotRevision = actual;
    error.pass = LIBRARY_SHELF_SNAPSHOT_REVISION_PASS;
    throw error;
  }
  return actual || expected;
}

export function libraryShelfItemIdentityKeys(item = null) {
  const values = [
    item?.id,
    ...(Array.isArray(item?.progressAliases) ? item.progressAliases : []),
    ...(Array.isArray(item?.variantMemberIds) ? item.variantMemberIds : [])
  ];
  return Array.from(new Set(values.map(value => String(value || '').trim()).filter(Boolean)));
}

function pageLabel(direction = '') {
  if (direction === 'prepend') return '이전 페이지';
  if (direction === 'window') return '재구성 페이지';
  return '다음 페이지';
}

export function assertLibraryShelfPageUnique(incomingItems = [], requestedOffset = 0, options = {}) {
  const incoming = Array.isArray(incomingItems) ? incomingItems : [];
  const seen = new Map();
  const duplicateItems = [];
  for (let index = 0; index < incoming.length; index += 1) {
    const keys = libraryShelfItemIdentityKeys(incoming[index]);
    const conflicts = keys.filter(key => seen.has(key));
    if (conflicts.length) {
      duplicateItems.push({ index, id:String(incoming[index]?.id || ''), keys:conflicts.slice(0,8) });
      continue;
    }
    for (const key of keys) seen.set(key,index);
  }
  if (!duplicateItems.length) return { ok:true, duplicates:[], pass:LIBRARY_SHELF_WINDOW_INTEGRITY_PASS };
  const error = new Error(`서재 ${pageLabel(options.direction)} 내부에 ${duplicateItems.length}개 논리 중복 항목이 있습니다 (offset ${Math.max(0,Number(requestedOffset)||0)}).`);
  error.code = 'LIBRARY_SHELF_DUPLICATE_PAGE';
  error.expectedOffset = Math.max(0,Number(requestedOffset)||0);
  error.duplicateCount = duplicateItems.length;
  error.duplicateIds = duplicateItems.map(item => item.id).filter(Boolean).slice(0,12);
  error.duplicateKeys = duplicateItems.flatMap(item => item.keys).slice(0,12);
  error.pass = LIBRARY_SHELF_WINDOW_INTEGRITY_PASS;
  throw error;
}

export function assertLibraryShelfPageDisjoint(existingItems = [], incomingItems = [], requestedOffset = 0, options = {}) {
  const existing = Array.isArray(existingItems) ? existingItems : [];
  const incoming = Array.isArray(incomingItems) ? incomingItems : [];
  assertLibraryShelfPageUnique(incoming, requestedOffset, options);
  const existingKeys = new Set(existing.flatMap(libraryShelfItemIdentityKeys));
  const duplicates = [];
  for (const item of incoming) {
    const keys = libraryShelfItemIdentityKeys(item);
    const conflicts = keys.filter(key => existingKeys.has(key));
    if (conflicts.length) duplicates.push({ id:String(item?.id || ''), keys:conflicts.slice(0,8) });
  }
  if (!duplicates.length) return { ok:true, duplicates:[], pass:LIBRARY_SHELF_WINDOW_INTEGRITY_PASS };
  const error = new Error(`서재 ${pageLabel(options.direction)}가 현재 window와 ${duplicates.length}개 논리 항목이 중복됩니다 (offset ${Math.max(0,Number(requestedOffset)||0)}).`);
  error.code = duplicates.length === incoming.length
    ? 'LIBRARY_SHELF_NON_ADVANCING_PAGE'
    : 'LIBRARY_SHELF_PARTIAL_DUPLICATE_PAGE';
  error.expectedOffset = Math.max(0,Number(requestedOffset)||0);
  error.duplicateCount = duplicates.length;
  error.duplicateIds = duplicates.map(item => item.id).filter(Boolean).slice(0,12);
  error.duplicateKeys = duplicates.flatMap(item => item.keys).slice(0,12);
  error.pass = LIBRARY_SHELF_PARTIAL_DUPLICATE_PASS;
  error.integrityPass = LIBRARY_SHELF_WINDOW_INTEGRITY_PASS;
  throw error;
}

export function applyLibraryShelfLocalRemoval(state = {}, novelId = '', countKey = '') {
  const id = String(novelId || '');
  const previous = Array.isArray(state.libraryShelfItems) ? state.libraryShelfItems : [];
  const next = id ? previous.filter(item => String(item?.id || '') !== id) : previous.slice();
  const removed = Math.max(0,previous.length-next.length);
  if (!removed) return { changed:false, removed:0, pass:LIBRARY_SHELF_LOCAL_REMOVAL_BOOKKEEPING_PASS };
  state.libraryShelfCardRevision=null;
  state.libraryShelfItems = next;
  state.libraryShelfTotal = Math.max(0,(Number(state.libraryShelfTotal)||previous.length)-removed);
  state.libraryShelfLoadedCount = Math.max(
    Math.max(0,Number(state.libraryShelfDroppedCount)||0) + next.length,
    Math.max(0,(Number(state.libraryShelfLoadedCount)||previous.length)-removed)
  );
  const absoluteEnd = Math.max(0,Number(state.libraryShelfLoadedCount)||0);
  state.libraryShelfNextCursor = absoluteEnd < state.libraryShelfTotal ? encodeLibraryShelfCursor(absoluteEnd) : '';
  if (countKey) {
    state.libraryShelfCounts = {
      ...(state.libraryShelfCounts || {}),
      [countKey]:Math.max(0,(Number(state.libraryShelfCounts?.[countKey])||0)-removed)
    };
  }
  state.libraryShelfSnapshotRevision = '';
  state.libraryShelfLocalRemovalLast = {
    novelId:id,
    removed,
    droppedCount:Math.max(0,Number(state.libraryShelfDroppedCount)||0),
    loadedCount:absoluteEnd,
    total:state.libraryShelfTotal,
    at:Date.now(),
    pass:LIBRARY_SHELF_LOCAL_REMOVAL_BOOKKEEPING_PASS
  };
  return { changed:true, removed, absoluteEnd, pass:LIBRARY_SHELF_LOCAL_REMOVAL_BOOKKEEPING_PASS };
}
