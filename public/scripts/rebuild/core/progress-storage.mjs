import { getStorageScope } from './storage.mjs';
import {pruneNovelProgress,positionBelongsToNovel} from '../shared/prune-novel-progress.mjs';
const PROGRESS_DB_NAME = 'txt-reader-progress-state';
const PROGRESS_DB_VERSION = 2;
const PROGRESS_STORE_NAME = 'progress';
const PROGRESS_META_STORE_NAME = 'progress-meta-v2';
const PROGRESS_BY_NOVEL_STORE_NAME = 'progress-by-novel-v2';
const PROGRESS_READ_META_STORE_NAME = 'progress-read-meta-v2';
const PROGRESS_POSITIONS_STORE_NAME = 'progress-positions-v2';
const PROGRESS_SEGMENT_STORES = [PROGRESS_META_STORE_NAME, PROGRESS_BY_NOVEL_STORE_NAME, PROGRESS_READ_META_STORE_NAME, PROGRESS_POSITIONS_STORE_NAME];
const PROGRESS_STATE_KEY_PREFIX = 'current';
const LOCAL_FULL_PROGRESS_MAX_BYTES = 512 * 1024;

let openPromise = null;
const pendingByScope = new Map();
let pendingTimer = null;
let writeInFlight = false;
let localFallbackCache = null;
const PROGRESS_WRITE_DEBOUNCE_MS = 1500;

export const PROGRESS_INDEXED_DB_PASS = 'v612-progress-indexeddb-persistence-pass';
export const PROGRESS_LOCAL_FALLBACK_PASS = 'v612-progress-local-fallback-pass';
export const PROGRESS_INDEXED_DB_COALESCE_PASS = 'v612-progress-indexeddb-coalesce-pass';
export const PROGRESS_USER_SCOPE_PASS = 'v613-progress-user-scope-pass';
export const PROGRESS_BOUNDED_LOCAL_COMPACTION_PASS = 'v674-progress-bounded-local-compaction-pass';
export const PROGRESS_INCREMENTAL_LOCAL_FALLBACK_PASS = 'v674-progress-incremental-local-fallback-pass';
export const PROGRESS_SEGMENTED_INDEXED_DB_PASS = 'v804-progress-segmented-indexeddb-pass';
export const PROGRESS_SEGMENTED_INCREMENTAL_PASS = 'v804-progress-segmented-incremental-pass';
export const PROGRESS_SEGMENTED_MIGRATION_PASS = 'v804-progress-segmented-migration-pass';
export const PROGRESS_EPISODE_LAZY_IDB_PASS = 'v862-progress-episode-lazy-idb-pass';

export function isProgressIndexedDbAvailable() {
  return typeof indexedDB !== 'undefined' && indexedDB && typeof indexedDB.open === 'function';
}

function safeProgress(input = {}) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  return {
    lastRead: source.lastRead && typeof source.lastRead === 'object' ? source.lastRead : null,
    byNovel: source.byNovel && typeof source.byNovel === 'object' && !Array.isArray(source.byNovel) ? source.byNovel : {},
    positions: source.positions && typeof source.positions === 'object' && !Array.isArray(source.positions) ? source.positions : {},
    readMeta: source.readMeta && typeof source.readMeta === 'object' && !Array.isArray(source.readMeta) ? source.readMeta : {},
    ...(source.workAnchors && typeof source.workAnchors==='object' && !Array.isArray(source.workAnchors) ? {workAnchors:source.workAnchors} : {})
  };
}

function selectBoundedEntries(record = {}, limit = 0, retainedKeys = null) {
  const capacity = Math.max(0, Math.floor(Number(limit) || 0));
  if (!capacity) return [];
  const source = record || {};
  const keys = Object.keys(source);
  const length = keys.length;
  if (!length) return [];
  const timestamps = new Float64Array(length);
  const retained = new Uint8Array(length);
  const indexes = new Int32Array(length);
  for (let index = 0; index < length; index += 1) {
    indexes[index] = index;
    timestamps[index] = Number(source[keys[index]]?.ts) || 0;
    retained[index] = retainedKeys?.has(keys[index]) ? 1 : 0;
  }
  const compareBestFirst = (left, right) => {
    if (retained[left] !== retained[right]) return retained[left] ? -1 : 1;
    if (timestamps[left] !== timestamps[right]) return timestamps[left] > timestamps[right] ? -1 : 1;
    return left - right;
  };
  const swap = (left, right) => {
    const value = indexes[left];
    indexes[left] = indexes[right];
    indexes[right] = value;
  };
  const medianPivot = (left, right) => {
    const middle = left + Math.floor((right - left) / 2);
    const trio = [indexes[left], indexes[middle], indexes[right]].sort(compareBestFirst);
    return trio[1];
  };
  const selectedLength = Math.min(capacity, length);
  if (selectedLength < length) {
    let left = 0;
    let right = length - 1;
    const target = selectedLength - 1;
    while (left < right) {
      const pivotValue = medianPivot(left, right);
      let pivotIndex = right;
      for (let index = left; index <= right; index += 1) {
        if (indexes[index] === pivotValue) { pivotIndex = index; break; }
      }
      swap(pivotIndex, right);
      let store = left;
      for (let index = left; index < right; index += 1) {
        if (compareBestFirst(indexes[index], pivotValue) < 0) {
          swap(index, store);
          store += 1;
        }
      }
      swap(store, right);
      if (store === target) break;
      if (store < target) left = store + 1;
      else right = store - 1;
    }
  }
  const selected = indexes.slice(0, selectedLength);
  selected.sort(compareBestFirst);
  return Array.from(selected, index => [keys[index], source[keys[index]]]);
}

function newestEntries(record = {}, limit = 0) {
  return selectBoundedEntries(record, limit);
}

function newestPositionEntries(record = {}, retainedKeys = new Set(), limit = 0) {
  return selectBoundedEntries(record, limit, retainedKeys);
}

function positionKeysForSnapshot(snapshot) {
  if (!snapshot?.novelId) return [];
  const episodeId = snapshot.episodeId || 'single';
  const keys = [`pos-${snapshot.novelId}-${episodeId}`];
  if (Number.isFinite(Number(snapshot.chunk))) keys.push(`pos-${snapshot.novelId}-${episodeId}-${Math.max(1, Math.floor(Number(snapshot.chunk)))}`);
  return keys;
}

export function compactProgressForLocalStorage(input = {}, limits = {}) {
  const source = safeProgress(input);
  const byNovelLimit = Math.max(20, Number(limits.byNovel) || 300);
  const readMetaLimit = Math.max(40, Number(limits.readMeta) || 800);
  const positionsLimit = Math.max(80, Number(limits.positions) || 1400);
  const byNovelEntries = newestEntries(source.byNovel, byNovelLimit);
  const readMetaEntries = newestEntries(source.readMeta, readMetaLimit);
  const retainedPositionKeys = new Set(positionKeysForSnapshot(source.lastRead));
  for (const [, snapshot] of byNovelEntries) positionKeysForSnapshot(snapshot).forEach(key => retainedPositionKeys.add(key));
  for (const [, snapshot] of readMetaEntries) positionKeysForSnapshot(snapshot).forEach(key => retainedPositionKeys.add(key));

  const positionEntries = newestPositionEntries(source.positions, retainedPositionKeys, positionsLimit);
  const positions = {};
  for (const [key, value] of positionEntries) {
    positions[key] = value;
  }

  return {
    lastRead: source.lastRead,
    ...(source.workAnchors ? {workAnchors:Object.fromEntries(newestEntries(source.workAnchors,Math.min(100,byNovelLimit)))} : {}),
    byNovel: Object.fromEntries(byNovelEntries),
    readMeta: Object.fromEntries(readMetaEntries),
    positions,
    persistence: {
      pass: PROGRESS_LOCAL_FALLBACK_PASS,
      selectionPass: PROGRESS_BOUNDED_LOCAL_COMPACTION_PASS,
      selectionAlgorithm: 'bounded-quickselect',
      compacted: true,
      sourceCounts: {
        byNovel: Object.keys(source.byNovel).length,
        readMeta: Object.keys(source.readMeta).length,
        positions: Object.keys(source.positions).length
      }
    }
  };
}

function serializeProgressPayload(value) {
  try {
    const text = JSON.stringify(value);
    const bytes = typeof TextEncoder === 'function'
      ? new TextEncoder().encode(text).byteLength
      : new Blob([text]).size;
    return { serialized:text, bytes };
  } catch {
    return { serialized:'', bytes:Number.POSITIVE_INFINITY };
  }
}

function definitelyExceedsLocalProgressBudget(input = {}) {
  const source = safeProgress(input);
  // Each emitted object entry needs at least the UTF-8 key bytes plus two
  // quotes, a colon, a one-byte value, and (except for the final entry) a
  // comma. String length is a conservative lower bound for UTF-8 byte length.
  let minimumBytes = 32;
  for (const record of [source.byNovel, source.readMeta, source.positions]) {
    for (const key in record) {
      if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
      const value = record[key];
      if (value === undefined || typeof value === 'function' || typeof value === 'symbol') continue;
      minimumBytes += String(key).length + 5;
      if (minimumBytes > LOCAL_FULL_PROGRESS_MAX_BYTES) return true;
    }
  }
  return false;
}

function compactProgressToBudget(progress = {}) {
  let limits = { byNovel:300, readMeta:800, positions:1400 };
  let payload = compactProgressForLocalStorage(progress, limits);
  let serialized = serializeProgressPayload(payload);
  while (serialized.bytes > LOCAL_FULL_PROGRESS_MAX_BYTES && (limits.byNovel > 20 || limits.readMeta > 40 || limits.positions > 80)) {
    limits = {
      byNovel:Math.max(20, Math.floor(limits.byNovel * 0.72)),
      readMeta:Math.max(40, Math.floor(limits.readMeta * 0.72)),
      positions:Math.max(80, Math.floor(limits.positions * 0.72))
    };
    payload = compactProgressForLocalStorage(progress, limits);
    serialized = serializeProgressPayload(payload);
  }
  if (serialized.bytes > LOCAL_FULL_PROGRESS_MAX_BYTES) {
    const source = safeProgress(progress);
    payload = {
      lastRead:source.lastRead,
      byNovel:source.lastRead?.novelId ? { [source.lastRead.novelId]:source.lastRead } : {},
      readMeta:{},
      positions:{},
      persistence:{ pass:PROGRESS_LOCAL_FALLBACK_PASS, compacted:true, minimal:true }
    };
    serialized = serializeProgressPayload(payload);
  }
  return { payload, compacted:true, bytes:serialized.bytes, serialized:serialized.serialized };
}

function chooseFullLocalProgressPayload(progress = {}) {
  const fullBytes = definitelyExceedsLocalProgressBudget(progress)
    ? Number.POSITIVE_INFINITY
    : null;
  if (fullBytes !== Number.POSITIVE_INFINITY) {
    const full = serializeProgressPayload(progress);
    if (full.bytes <= LOCAL_FULL_PROGRESS_MAX_BYTES) {
      return { payload:progress, compacted:false, bytes:full.bytes, serialized:full.serialized };
    }
  }
  return compactProgressToBudget(progress);
}

function cacheSelectedLocalPayload(scope, selected) {
  if (!selected?.serialized) return null;
  try {
    localFallbackCache = {
      scope:String(scope || 'anonymous'),
      payload:JSON.parse(selected.serialized),
      compacted:selected.compacted === true,
      bytes:selected.bytes
    };
    return localFallbackCache;
  } catch {
    localFallbackCache = null;
    return null;
  }
}

export function primeLocalProgressFallback(progress = {}, scope = getStorageScope()) {
  const selected = chooseFullLocalProgressPayload(progress);
  if (progress?.persistence?.compacted === true) selected.compacted = true;
  cacheSelectedLocalPayload(scope, selected);
  return {
    ok:!!localFallbackCache,
    compacted:selected.compacted,
    bytes:selected.bytes,
    pass:PROGRESS_INCREMENTAL_LOCAL_FALLBACK_PASS
  };
}

function enforceIncrementalFallbackBounds(payload) {
  let byNovelEntries = Object.entries(payload.byNovel);
  if (byNovelEntries.length > 300) byNovelEntries = selectBoundedEntries(payload.byNovel, 300);
  let readMetaEntries = Object.entries(payload.readMeta);
  if (readMetaEntries.length > 800) readMetaEntries = selectBoundedEntries(payload.readMeta, 800);
  payload.byNovel = Object.fromEntries(byNovelEntries);
  payload.readMeta = Object.fromEntries(readMetaEntries);
  const retainedPositionKeys = new Set(positionKeysForSnapshot(payload.lastRead));
  for (const [, value] of byNovelEntries) positionKeysForSnapshot(value).forEach(key => retainedPositionKeys.add(key));
  for (const [, value] of readMetaEntries) positionKeysForSnapshot(value).forEach(key => retainedPositionKeys.add(key));
  if (Object.keys(payload.positions).length > 1400) {
    payload.positions = Object.fromEntries(selectBoundedEntries(payload.positions, 1400, retainedPositionKeys));
  }
  return payload;
}

function updateIncrementalLocalFallback(snapshot, scope = getStorageScope()) {
  const normalizedScope = String(scope || 'anonymous');
  if (!snapshot?.novelId) return null;
  if (!localFallbackCache || localFallbackCache.scope !== normalizedScope) {
    localFallbackCache = {
      scope:normalizedScope,
      payload:{ lastRead:null, byNovel:{}, readMeta:{}, positions:{} },
      compacted:true,
      bytes:0
    };
  }
  const payload = safeProgress(localFallbackCache.payload);
  const copy = { ...snapshot };
  const novelId = String(copy.novelId);
  const episodeId = copy.episodeId || 'single';
  const progressKey = `${novelId}-${episodeId}`;
  payload.lastRead = copy;
  payload.byNovel[novelId] = copy;
  if(copy.workKey && copy.chapterAnchor)payload.workAnchors={...payload.workAnchors,[copy.workKey]:copy};
  payload.readMeta[progressKey] = {
    ...copy,
    documentRatio:copy.episodeDocumentRatio ?? copy.documentRatio
  };
  payload.positions[`pos-${novelId}-${episodeId}`] = {
    globalBlockIndex:copy.globalBlockIndex,
    documentRatio:copy.episodeDocumentRatio ?? copy.documentRatio,
    fallbackChunk:copy.chunk,
    fallbackRatio:copy.ratio,
    ts:copy.ts
  };
  if (Number.isFinite(Number(copy.chunk))) {
    payload.positions[`pos-${novelId}-${episodeId}-${copy.chunk}`] = Number(copy.ratio).toFixed(4);
  }
  payload.persistence = {
    pass:PROGRESS_LOCAL_FALLBACK_PASS,
    selectionPass:PROGRESS_INCREMENTAL_LOCAL_FALLBACK_PASS,
    selectionAlgorithm:'incremental-bounded-snapshot',
    compacted:localFallbackCache.compacted === true
  };
  if (localFallbackCache.compacted === true) enforceIncrementalFallbackBounds(payload);

  let selected = { payload, compacted:localFallbackCache.compacted === true, ...serializeProgressPayload(payload) };
  if (selected.bytes > LOCAL_FULL_PROGRESS_MAX_BYTES) selected = compactProgressToBudget(payload);
  cacheSelectedLocalPayload(normalizedScope, selected);
  if (!localFallbackCache) return selected;
  return {
    payload:localFallbackCache.payload,
    compacted:localFallbackCache.compacted,
    bytes:localFallbackCache.bytes,
    serialized:selected.serialized,
    incremental:true,
    pass:PROGRESS_INCREMENTAL_LOCAL_FALLBACK_PASS
  };
}

export function chooseLocalProgressPayload(progress = {}, options = {}) {
  if (options.recentSnapshot) {
    const incremental = updateIncrementalLocalFallback(options.recentSnapshot, options.scope || getStorageScope());
    if (incremental) return incremental;
  }
  const selected = chooseFullLocalProgressPayload(progress);
  cacheSelectedLocalPayload(options.scope || getStorageScope(), selected);
  return selected;
}

function progressStateKey(scope = getStorageScope()) {
  return `${PROGRESS_STATE_KEY_PREFIX}::${String(scope || 'anonymous')}`;
}

function normalizedScope(scope = getStorageScope()) {
  return String(scope || 'anonymous');
}

function scopePrefix(scope = getStorageScope()) {
  return `${encodeURIComponent(normalizedScope(scope))}::`;
}

function scopedEntryKey(scope, key) {
  return `${scopePrefix(scope)}${String(key || '')}`;
}

function segmentedRange(scope = getStorageScope()) {
  if (typeof IDBKeyRange === 'undefined' || !IDBKeyRange || typeof IDBKeyRange.bound !== 'function') return null;
  const prefix = scopePrefix(scope);
  return IDBKeyRange.bound(prefix, `${prefix}\uffff`);
}

function progressSliceForNovel(input = {}, novelIdValue = '',workKey = '') {
  const source = safeProgress(input);
  const novelId = String(novelIdValue || '').trim();
  if (!novelId) return safeProgress();
  const byNovel = {};
  const readMeta = {};
  const positions = {};
  if (Object.prototype.hasOwnProperty.call(source.byNovel, novelId)) byNovel[novelId] = source.byNovel[novelId];
  for (const [key, value] of Object.entries(source.readMeta || {})) {
    if (String(value?.novelId || '') === novelId) readMeta[key] = value;
  }
  const positionPrefix = `pos-${novelId}-`;
  for (const [key, value] of Object.entries(source.positions || {})) {
    if (String(key).startsWith(positionPrefix)) positions[key] = value;
  }
  return safeProgress({
    ...(source.workAnchors?.[workKey] ? {workAnchors:{[workKey]:source.workAnchors[workKey]}} : {}),
    lastRead:String(source.lastRead?.novelId || '') === novelId ? source.lastRead : null,
    byNovel,
    readMeta,
    positions
  });
}

const segmentedReadyScopes = new Set();

function supportsSegmentedDb(db) {
  if (!db || typeof IDBKeyRange === 'undefined' || !IDBKeyRange || typeof IDBKeyRange.bound !== 'function') return false;
  return PROGRESS_SEGMENT_STORES.every(name => db.objectStoreNames?.contains?.(name));
}

function openProgressDb() {
  if (!isProgressIndexedDbAvailable()) return Promise.resolve(null);
  if (openPromise) return openPromise;
  openPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(PROGRESS_DB_NAME, PROGRESS_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROGRESS_STORE_NAME)) db.createObjectStore(PROGRESS_STORE_NAME);
      for (const name of PROGRESS_SEGMENT_STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('progress IndexedDB open failed'));
    request.onblocked = () => reject(new Error('progress IndexedDB open blocked'));
  }).catch(error => {
    openPromise = null;
    throw error;
  });
  return openPromise;
}

function transactionDone(tx, errorMessage) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error(errorMessage));
    tx.onabort = () => reject(tx.error || new Error(errorMessage));
  });
}

function requestResult(request, errorMessage) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error(errorMessage));
  });
}

function segmentedRecord(key, value) {
  return { key:String(key || ''), value };
}

async function readSegmentedStore(db, storeName, scope) {
  const range = segmentedRange(scope);
  if (!range) return [];
  const tx = db.transaction(storeName, 'readonly');
  const store = tx.objectStore(storeName);
  const rows = await requestResult(store.getAll(range), 'progress IndexedDB segmented read failed');
  return Array.isArray(rows) ? rows : [];
}

async function readSegmentedProgress(db, scope) {
  const metaTx = db.transaction(PROGRESS_META_STORE_NAME, 'readonly');
  const meta = await requestResult(metaTx.objectStore(PROGRESS_META_STORE_NAME).get(progressStateKey(scope)), 'progress IndexedDB meta read failed');
  if (!meta || meta.schemaVersion !== 2) return null;
  const [byNovelRows, readMetaRows, positionRows] = await Promise.all([
    readSegmentedStore(db, PROGRESS_BY_NOVEL_STORE_NAME, scope),
    readSegmentedStore(db, PROGRESS_READ_META_STORE_NAME, scope),
    readSegmentedStore(db, PROGRESS_POSITIONS_STORE_NAME, scope)
  ]);
  const byNovel = {};
  const readMeta = {};
  const positions = {};
  for (const row of byNovelRows) if (row?.key) byNovel[row.key] = row.value;
  for (const row of readMetaRows) if (row?.key) readMeta[row.key] = row.value;
  const workAnchors={};
  for (const row of positionRows) if (row?.key) {if(row.key.startsWith('work:'))workAnchors[row.key.slice(5)]=row.value;else positions[row.key] = row.value;}
  segmentedReadyScopes.add(normalizedScope(scope));
  return safeProgress({ lastRead:meta.lastRead || null, byNovel, readMeta, positions,...(Object.keys(workAnchors).length?{workAnchors}:{}) });
}

function deleteScopeRange(store, scope) {
  const range = segmentedRange(scope);
  if (range) store.delete(range);
}

async function writeFullSegmentedProgress(db, progress, scope) {
  const source = safeProgress(progress);
  const tx = db.transaction([...PROGRESS_SEGMENT_STORES, PROGRESS_STORE_NAME], 'readwrite');
  const metaStore = tx.objectStore(PROGRESS_META_STORE_NAME);
  const byNovelStore = tx.objectStore(PROGRESS_BY_NOVEL_STORE_NAME);
  const readMetaStore = tx.objectStore(PROGRESS_READ_META_STORE_NAME);
  const positionsStore = tx.objectStore(PROGRESS_POSITIONS_STORE_NAME);
  deleteScopeRange(byNovelStore, scope);
  deleteScopeRange(readMetaStore, scope);
  deleteScopeRange(positionsStore, scope);
  const updatedAt = Date.now();
  metaStore.put({
    schemaVersion:2,
    userScope:normalizedScope(scope),
    lastRead:source.lastRead,
    updatedAt,
    pass:PROGRESS_SEGMENTED_INDEXED_DB_PASS,
    migrationPass:PROGRESS_SEGMENTED_MIGRATION_PASS
  }, progressStateKey(scope));
  for (const [key, value] of Object.entries(source.byNovel)) byNovelStore.put(segmentedRecord(key, value), scopedEntryKey(scope, key));
  for (const [key, value] of Object.entries(source.readMeta)) readMetaStore.put(segmentedRecord(key, value), scopedEntryKey(scope, key));
  for (const [key, value] of Object.entries(source.positions)) positionsStore.put(segmentedRecord(key, value), scopedEntryKey(scope, key));
  for(const [key,value] of Object.entries(source.workAnchors || {}))positionsStore.put(segmentedRecord('work:'+key,value),scopedEntryKey(scope,'work:'+key));
  tx.objectStore(PROGRESS_STORE_NAME).delete(progressStateKey(scope));
  await transactionDone(tx, 'progress IndexedDB segmented write failed');
  segmentedReadyScopes.add(normalizedScope(scope));
  return {
    ok:true,
    pass:PROGRESS_INDEXED_DB_PASS,
    segmentedPass:PROGRESS_SEGMENTED_INDEXED_DB_PASS,
    migrationPass:PROGRESS_SEGMENTED_MIGRATION_PASS,
    mode:'segmented-full',
    updatedAt,
    counts:{ byNovel:Object.keys(source.byNovel).length, readMeta:Object.keys(source.readMeta).length, positions:Object.keys(source.positions).length }
  };
}

function snapshotTs(snapshot) {
  return Number(snapshot?.ts) || 0;
}

async function writeSegmentedProgressDeltas(db, snapshots, scope) {
  const ordered = (Array.isArray(snapshots) ? snapshots : [])
    .filter(item => item && item.novelId)
    .map(item => ({ ...item }))
    .sort((left, right) => snapshotTs(left) - snapshotTs(right));
  if (!ordered.length) return { ok:true, pass:PROGRESS_INDEXED_DB_PASS, segmentedPass:PROGRESS_SEGMENTED_INCREMENTAL_PASS, mode:'segmented-delta', updatedAt:Date.now(), writes:0 };
  const tx = db.transaction(PROGRESS_SEGMENT_STORES, 'readwrite');
  const metaStore = tx.objectStore(PROGRESS_META_STORE_NAME);
  const byNovelStore = tx.objectStore(PROGRESS_BY_NOVEL_STORE_NAME);
  const readMetaStore = tx.objectStore(PROGRESS_READ_META_STORE_NAME);
  const positionsStore = tx.objectStore(PROGRESS_POSITIONS_STORE_NAME);
  const latest = ordered[ordered.length - 1];
  const updatedAt = Date.now();
  metaStore.put({
    schemaVersion:2,
    userScope:normalizedScope(scope),
    lastRead:latest,
    updatedAt,
    pass:PROGRESS_SEGMENTED_INDEXED_DB_PASS,
    incrementalPass:PROGRESS_SEGMENTED_INCREMENTAL_PASS
  }, progressStateKey(scope));
  let writes = 1;
  for (const snap of ordered) {
    const novelId = String(snap.novelId);
    const episodeId = snap.episodeId || 'single';
    const readMetaKey = `${novelId}-${episodeId}`;
    byNovelStore.put(segmentedRecord(novelId, snap), scopedEntryKey(scope, novelId));
    readMetaStore.put(segmentedRecord(readMetaKey, { ...snap, documentRatio:snap.episodeDocumentRatio ?? snap.documentRatio }), scopedEntryKey(scope, readMetaKey));
    const basePositionKey = `pos-${novelId}-${episodeId}`;
    positionsStore.put(segmentedRecord(basePositionKey, {
      globalBlockIndex:snap.globalBlockIndex,
      documentRatio:snap.episodeDocumentRatio ?? snap.documentRatio,
      fallbackChunk:snap.chunk,
      fallbackRatio:snap.ratio,
      ts:snap.ts
    }), scopedEntryKey(scope, basePositionKey));
    if(snap.workKey && snap.chapterAnchor) {positionsStore.put(segmentedRecord('work:'+snap.workKey,snap),scopedEntryKey(scope,'work:'+snap.workKey));writes++;}
    writes += 3;
    if (Number.isFinite(Number(snap.chunk))) {
      const chunkKey = `pos-${novelId}-${episodeId}-${snap.chunk}`;
      positionsStore.put(segmentedRecord(chunkKey, Number(snap.ratio).toFixed(4)), scopedEntryKey(scope, chunkKey));
      writes += 1;
    }
  }
  await transactionDone(tx, 'progress IndexedDB segmented delta write failed');
  segmentedReadyScopes.add(normalizedScope(scope));
  return { ok:true, pass:PROGRESS_INDEXED_DB_PASS, segmentedPass:PROGRESS_SEGMENTED_INCREMENTAL_PASS, mode:'segmented-delta', updatedAt, writes };
}

async function writeLegacyProgressState(db, progress, scope) {
  const payload = { progress:safeProgress(progress), updatedAt:Date.now(), pass:PROGRESS_INDEXED_DB_PASS, userScope:normalizedScope(scope) };
  const tx = db.transaction(PROGRESS_STORE_NAME, 'readwrite');
  tx.objectStore(PROGRESS_STORE_NAME).put(payload, progressStateKey(scope));
  await transactionDone(tx, 'progress IndexedDB write failed');
  return { ok:true, pass:PROGRESS_INDEXED_DB_PASS, updatedAt:payload.updatedAt, mode:'legacy-full' };
}

async function writeProgressState(progress, scope = getStorageScope(), snapshots = [], forceFull = false) {
  const db = await openProgressDb();
  if (!db) return { ok:false, unavailable:true, pass:PROGRESS_INDEXED_DB_PASS };
  if (!supportsSegmentedDb(db)) return writeLegacyProgressState(db, progress, scope);
  const normalized = normalizedScope(scope);
  if (!forceFull && segmentedReadyScopes.has(normalized) && Array.isArray(snapshots) && snapshots.length) {
    return writeSegmentedProgressDeltas(db, snapshots, scope);
  }
  return writeFullSegmentedProgress(db, progress, scope);
}

function schedulePendingProgressWrite(delay = PROGRESS_WRITE_DEBOUNCE_MS) {
  if (pendingTimer || writeInFlight || !pendingByScope.size) return;
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    flushPendingProgressWrite();
  }, Math.max(0, delay));
}

async function flushPendingProgressWrite() {
  if (writeInFlight || !pendingByScope.size) return;
  writeInFlight = true;
  const [scope, pending] = pendingByScope.entries().next().value;
  pendingByScope.delete(scope);
  try {
    const result = await writeProgressState(pending.progress, pending.scope, [...pending.snapshots.values()], pending.fullRewrite === true);
    pending.resolve(result);
  } catch (error) {
    pending.reject(error);
  } finally {
    writeInFlight = false;
    if (pendingByScope.size) schedulePendingProgressWrite(0);
  }
}

export function queueProgressStateSave(progress, options = {}) {
  if (!isProgressIndexedDbAvailable()) return Promise.resolve({ ok:false, unavailable:true, pass:PROGRESS_INDEXED_DB_PASS });
  const scope = getStorageScope();
  const scopeChanged = pendingByScope.size > 0 && !pendingByScope.has(scope);
  let pending = pendingByScope.get(scope);
  if (!pending) {
    pending = { progress, scope, snapshots:new Map(), fullRewrite:false };
    pending.promise = new Promise((resolve, reject) => {
      pending.resolve = resolve; pending.reject = reject;
    });
    pendingByScope.set(scope,pending);
  }
  pending.progress = progress;
  const snapshot = options.recentSnapshot;
  if (!snapshot?.novelId) { pending.snapshots.clear(); pending.fullRewrite = true; }
  else if (!pending.fullRewrite) {
    // Keep the final value for every persisted chunk/work key, not every
    // intermediate scroll sample. Moving a key retains equal-timestamp order.
    const key = JSON.stringify([snapshot.novelId, snapshot.episodeId || 'single', String(snapshot.chunk), snapshot.workKey || '']);
    const previous = pending.snapshots.get(key);
    if (!previous || snapshotTs(snapshot) >= snapshotTs(previous)) {
      pending.snapshots.delete(key); pending.snapshots.set(key,{ ...snapshot });
    }
  }
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = null;
  if ((options.immediate === true || scopeChanged) && !writeInFlight) void flushPendingProgressWrite();
  else schedulePendingProgressWrite();
  return pending.promise;
}


export async function loadProgressBootstrapFromIndexedDb() {
  const db = await openProgressDb();
  if (!db) return null;
  const scope = getStorageScope();
  if (supportsSegmentedDb(db)) {
    const tx = db.transaction(PROGRESS_META_STORE_NAME, 'readonly');
    const meta = await requestResult(tx.objectStore(PROGRESS_META_STORE_NAME).get(progressStateKey(scope)), 'progress IndexedDB bootstrap read failed');
    if (meta && meta.schemaVersion === 2) {
      segmentedReadyScopes.add(normalizedScope(scope));
      return safeProgress({ lastRead:meta.lastRead || null, byNovel:{}, readMeta:{}, positions:{} });
    }
  }
  const tx = db.transaction(PROGRESS_STORE_NAME, 'readonly');
  const result = await requestResult(tx.objectStore(PROGRESS_STORE_NAME).get(progressStateKey(scope)), 'progress IndexedDB bootstrap legacy read failed');
  const progress = result?.progress ? safeProgress(result.progress) : null;
  return progress ? safeProgress({ lastRead:progress.lastRead || null, byNovel:{}, readMeta:{}, positions:{} }) : null;
}

export async function loadProgressNovelFromIndexedDb(novelIdValue, options = {}) {
  const novelId = String(novelIdValue || '').trim();
  if (!novelId) return safeProgress();
  const db = await openProgressDb();
  if (!db) return null;
  const scope = getStorageScope();
  if (supportsSegmentedDb(db)) {
    const metaTx = db.transaction(PROGRESS_META_STORE_NAME, 'readonly');
    const meta = await requestResult(metaTx.objectStore(PROGRESS_META_STORE_NAME).get(progressStateKey(scope)), 'progress IndexedDB novel meta read failed');
    if (meta && meta.schemaVersion === 2) {
      const byNovelTx = db.transaction(PROGRESS_BY_NOVEL_STORE_NAME, 'readonly');
      const byNovelRow = await requestResult(byNovelTx.objectStore(PROGRESS_BY_NOVEL_STORE_NAME).get(scopedEntryKey(scope, novelId)), 'progress IndexedDB novel read failed');
      const lastRead = String(meta.lastRead?.novelId || '') === novelId ? meta.lastRead : null;
      const requestedEpisodeId = String(options.episodeId || '').trim();
      const resolvedEpisodeId = requestedEpisodeId
        || String(byNovelRow?.value?.episodeId || '').trim()
        || String(lastRead?.episodeId || '').trim()
        || 'single';
      const readMetaTx = db.transaction(PROGRESS_READ_META_STORE_NAME, 'readonly');
      const readMetaStore = readMetaTx.objectStore(PROGRESS_READ_META_STORE_NAME);
      const readMetaRows = (await Promise.all([`${novelId}-${resolvedEpisodeId}`, `${novelId}::${resolvedEpisodeId}`].map(readMetaKey =>
        requestResult(readMetaStore.get(scopedEntryKey(scope, readMetaKey)), 'progress IndexedDB episode readMeta read failed')
      ))).filter(row => row?.key && String(row.value?.novelId || '') === novelId);
      const preferredSnapshot = readMetaRows[0]?.value || (String(byNovelRow?.value?.episodeId || 'single') === resolvedEpisodeId ? byNovelRow?.value : null) || (String(lastRead?.episodeId || 'single') === resolvedEpisodeId ? lastRead : null);
      const positionKeys = [`pos-${novelId}-${resolvedEpisodeId}`];
      if(/^[a-f0-9]{64}$/u.test(String(options.workKey || '')))positionKeys.push('work:'+options.workKey);
      if (Number.isFinite(Number(preferredSnapshot?.chunk))) positionKeys.push(`pos-${novelId}-${resolvedEpisodeId}-${Math.max(1, Math.floor(Number(preferredSnapshot.chunk)))}`);
      const positionTx = db.transaction(PROGRESS_POSITIONS_STORE_NAME, 'readonly');
      const positionStore = positionTx.objectStore(PROGRESS_POSITIONS_STORE_NAME);
      const positionRows = (await Promise.all(positionKeys.map(positionKey =>
        requestResult(positionStore.get(scopedEntryKey(scope, positionKey)), 'progress IndexedDB episode position read failed')
      ))).filter(row => row?.key);
      const byNovel = {};
      const readMeta = {};
      const positions = {};
      if (byNovelRow?.key && byNovelRow.value) byNovel[novelId] = byNovelRow.value;
      for (const row of readMetaRows) readMeta[row.key] = row.value;
      const workAnchors={};
      for (const row of positionRows) {if(row.key.startsWith('work:'))workAnchors[row.key.slice(5)]=row.value;else positions[row.key] = row.value;}
      segmentedReadyScopes.add(normalizedScope(scope));
      return safeProgress({ lastRead, byNovel, readMeta, positions,...(Object.keys(workAnchors).length?{workAnchors}:{}) });
    }
  }
  const tx = db.transaction(PROGRESS_STORE_NAME, 'readonly');
  const result = await requestResult(tx.objectStore(PROGRESS_STORE_NAME).get(progressStateKey(scope)), 'progress IndexedDB novel legacy read failed');
  const legacy = result?.progress ? progressSliceForNovel(result.progress, novelId,options.workKey) : null;
  if (!legacy || !options.episodeId) return legacy;
  const episodeId = String(options.episodeId || 'single');
  const readMeta = {};
  for (const [key, value] of Object.entries(legacy.readMeta || {})) if (String(value?.episodeId || 'single') === episodeId) readMeta[key] = value;
  const positions = {};
  const prefix = `pos-${novelId}-${episodeId}`;
  for (const [key, value] of Object.entries(legacy.positions || {})) if (key === prefix || key.startsWith(`${prefix}-`)) positions[key] = value;
  return safeProgress({ lastRead:legacy.lastRead, byNovel:legacy.byNovel, readMeta, positions,...(legacy.workAnchors?{workAnchors:legacy.workAnchors}:{}) });
}

export async function persistProgressNovelSliceToIndexedDb(progressSlice = {}) {
  const source = safeProgress(progressSlice);
  const ids = new Set([
    ...Object.keys(source.byNovel || {}),
    ...Object.values(source.readMeta || {}).map(value => String(value?.novelId || '')).filter(Boolean),
    String(source.lastRead?.novelId || '')
  ].filter(Boolean));
  if (!ids.size && !Object.keys(source.workAnchors || {}).length) return { ok:true, skipped:true, pass:PROGRESS_SEGMENTED_INCREMENTAL_PASS };
  const db = await openProgressDb();
  if (!db || !supportsSegmentedDb(db)) return { ok:false, unavailable:!db, legacy:true, pass:PROGRESS_SEGMENTED_INCREMENTAL_PASS };
  const scope = getStorageScope();
  const metaKey = progressStateKey(scope);
  const readTx = db.transaction(PROGRESS_META_STORE_NAME, 'readonly');
  const existingMeta = await requestResult(readTx.objectStore(PROGRESS_META_STORE_NAME).get(metaKey), 'progress IndexedDB novel persist meta read failed');
  if (!existingMeta || existingMeta.schemaVersion !== 2) return { ok:false, migrationRequired:true, pass:PROGRESS_SEGMENTED_MIGRATION_PASS };
  const tx = db.transaction(PROGRESS_SEGMENT_STORES, 'readwrite');
  const metaStore = tx.objectStore(PROGRESS_META_STORE_NAME);
  const byNovelStore = tx.objectStore(PROGRESS_BY_NOVEL_STORE_NAME);
  const readMetaStore = tx.objectStore(PROGRESS_READ_META_STORE_NAME);
  const positionsStore = tx.objectStore(PROGRESS_POSITIONS_STORE_NAME);
  for (const [novelId, value] of Object.entries(source.byNovel || {})) byNovelStore.put(segmentedRecord(novelId, value), scopedEntryKey(scope, novelId));
  for (const [key, value] of Object.entries(source.readMeta || {})) readMetaStore.put(segmentedRecord(key, value), scopedEntryKey(scope, key));
  for (const [key, value] of Object.entries(source.positions || {})) positionsStore.put(segmentedRecord(key, value), scopedEntryKey(scope, key));
  for(const [key,value] of Object.entries(source.workAnchors || {}))positionsStore.put(segmentedRecord('work:'+key,value),scopedEntryKey(scope,'work:'+key));
  if (source.lastRead && snapshotTs(source.lastRead) >= snapshotTs(existingMeta.lastRead)) {
    metaStore.put({ ...existingMeta, lastRead:source.lastRead, updatedAt:Date.now(), incrementalPass:PROGRESS_SEGMENTED_INCREMENTAL_PASS }, metaKey);
  }
  await transactionDone(tx, 'progress IndexedDB novel slice write failed');
  segmentedReadyScopes.add(normalizedScope(scope));
  return { ok:true, pass:PROGRESS_SEGMENTED_INCREMENTAL_PASS, mode:'segmented-novel-slice', novelIds:[...ids] };
}

export async function deleteNovelProgressFromIndexedDb(id,scope){
  const db=await openProgressDb();if(!db)return;
  const start=Date.now();while(writeInFlight){if(Date.now()-start>10000)throw new Error('progress cleanup busy');await new Promise(resolve=>setTimeout(resolve,10));}
  writeInFlight=true;
  try{
    const pending=pendingByScope.get(scope);if(pending){pending.progress=pruneNovelProgress(pending.progress,id);pending.snapshots.clear();pending.fullRewrite=true;}
    localFallbackCache=null;
    const stores=[PROGRESS_STORE_NAME,...(supportsSegmentedDb(db)?PROGRESS_SEGMENT_STORES:[])],tx=db.transaction(stores,'readwrite');
    const legacy=tx.objectStore(PROGRESS_STORE_NAME),old=legacy.get(progressStateKey(scope));old.onsuccess=()=>{if(old.result?.progress)legacy.put({...old.result,progress:pruneNovelProgress(old.result.progress,id)},progressStateKey(scope));};
    if(supportsSegmentedDb(db)){
      const known=new Set([id]),referenced=new Set(),metaStore=tx.objectStore(PROGRESS_META_STORE_NAME),meta=metaStore.get(progressStateKey(scope));
      meta.onsuccess=()=>{if(meta.result?.lastRead?.novelId===id)metaStore.put({...meta.result,lastRead:null},progressStateKey(scope));};
      const novel=tx.objectStore(PROGRESS_BY_NOVEL_STORE_NAME).openCursor(segmentedRange(scope));
      novel.onsuccess=()=>{const cursor=novel.result;if(cursor){known.add(cursor.value.key);if(cursor.value.key===id)cursor.delete();else if(cursor.value.value?.workKey)referenced.add(cursor.value.value.workKey);cursor.continue();}else readMeta();};
      function readMeta(){const request=tx.objectStore(PROGRESS_READ_META_STORE_NAME).openCursor(segmentedRange(scope));request.onsuccess=()=>{const cursor=request.result;if(cursor){const item=cursor.value.value;if(item?.novelId)known.add(item.novelId);if(item?.novelId===id)cursor.delete();else if(item?.workKey)referenced.add(item.workKey);cursor.continue();}else positions();};}
      function positions(){const request=tx.objectStore(PROGRESS_POSITIONS_STORE_NAME).openCursor(segmentedRange(scope));request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;const row=cursor.value;if(positionBelongsToNovel(row.key,id,known)||row.key.startsWith('work:')&&row.value?.novelId===id&&!referenced.has(row.key.slice(5)))cursor.delete();cursor.continue();};}
    }
    await transactionDone(tx,'progress deletion failed');
  }finally{writeInFlight=false;if(pendingByScope.size)schedulePendingProgressWrite(0);}
}

export async function loadProgressStateFromIndexedDb(scope = getStorageScope()) {
  const db = await openProgressDb();
  if (!db) return null;
  if (supportsSegmentedDb(db)) {
    const segmented = await readSegmentedProgress(db, scope);
    if (segmented) return segmented;
  }
  const tx = db.transaction(PROGRESS_STORE_NAME, 'readonly');
  const request = tx.objectStore(PROGRESS_STORE_NAME).get(progressStateKey(scope));
  const result = await requestResult(request, 'progress IndexedDB read failed');
  return result?.progress ? safeProgress(result.progress) : null;
}

export function resetProgressStorageRuntime() {
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = null;
  for (const pending of pendingByScope.values()) pending.resolve({ ok:false, reset:true, pass:PROGRESS_USER_SCOPE_PASS });
  pendingByScope.clear();
  localFallbackCache = null;
  // An existing transaction still belongs to its captured scope. Keep the
  // writer serialized until it settles, even if a new session starts meanwhile.
  segmentedReadyScopes.clear();
  if (openPromise) {
    Promise.resolve(openPromise).then(db => { try { db?.close?.(); } catch {} }).catch(() => {});
  }
  openPromise = null;
}

export async function deleteLegacyUnscopedProgressState() {
  const db = await openProgressDb();
  if (!db) return false;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROGRESS_STORE_NAME, 'readwrite');
    tx.objectStore(PROGRESS_STORE_NAME).delete(PROGRESS_STATE_KEY_PREFIX);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('legacy progress cleanup failed'));
    tx.onabort = () => reject(tx.error || new Error('legacy progress cleanup aborted'));
  });
}
