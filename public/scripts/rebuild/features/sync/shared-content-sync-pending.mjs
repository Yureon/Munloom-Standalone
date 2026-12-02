import { readPendingRecord, writePendingRecord } from '../../core/pending-storage.mjs';

export const SHARED_CONTENT_SYNC_PENDING_PASS = 'v779-shared-content-sync-pending-pass';
export const SHARED_CONTENT_SYNC_PENDING_STORAGE_KEY = 'sharedContentSyncPending.v779';
export const SEARCH_HISTORY_MAX_ITEMS = 100;
export const SEARCH_HISTORY_MAX_CHARS = 160;

function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeSharedSearchHistory(input = []) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of input) {
    const value = String(raw ?? '').trim().slice(0, SEARCH_HISTORY_MAX_CHARS);
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
    if (out.length >= SEARCH_HISTORY_MAX_ITEMS) break;
  }
  return out;
}

function cleanPatch(value = {}) {
  if (!plainObject(value)) return {};
  const out = {};
  if (Object.prototype.hasOwnProperty.call(value, 'searchHistory')) {
    out.searchHistory = normalizeSharedSearchHistory(value.searchHistory);
  }
  return out;
}

export function readPendingSharedContentSync() {
  const raw = readPendingRecord(SHARED_CONTENT_SYNC_PENDING_STORAGE_KEY);
  return {
    patch:cleanPatch(raw?.patch),
    updatedAt:Math.max(0, Number(raw?.updatedAt) || 0),
    pass:SHARED_CONTENT_SYNC_PENDING_PASS
  };
}

export function recordPendingSharedContent(patch = {}) {
  const delta = cleanPatch(patch);
  if (!Object.keys(delta).length) return readPendingSharedContentSync();
  const current = readPendingSharedContentSync();
  const next = {
    patch:{ ...current.patch, ...delta },
    updatedAt:Date.now(),
    pass:SHARED_CONTENT_SYNC_PENDING_PASS
  };
  writePendingRecord(SHARED_CONTENT_SYNC_PENDING_STORAGE_KEY, next);
  return next;
}

export function clearPendingSharedContentIfMatched(sentPatch = {}) {
  const sent = cleanPatch(sentPatch);
  const current = readPendingSharedContentSync();
  if (!Object.keys(sent).length || !Object.keys(current.patch).length) return current;
  const nextPatch = { ...current.patch };
  for (const [key, value] of Object.entries(sent)) {
    if (!Object.prototype.hasOwnProperty.call(nextPatch, key)) continue;
    try {
      if (JSON.stringify(nextPatch[key]) === JSON.stringify(value)) delete nextPatch[key];
    } catch {
      if (Object.is(nextPatch[key], value)) delete nextPatch[key];
    }
  }
  if (!Object.keys(nextPatch).length) {
    writePendingRecord(SHARED_CONTENT_SYNC_PENDING_STORAGE_KEY, { patch:{} });
    return { patch:{}, updatedAt:0, pass:SHARED_CONTENT_SYNC_PENDING_PASS };
  }
  const next = { patch:nextPatch, updatedAt:current.updatedAt || Date.now(), pass:SHARED_CONTENT_SYNC_PENDING_PASS };
  writePendingRecord(SHARED_CONTENT_SYNC_PENDING_STORAGE_KEY, next);
  return next;
}

export function overlayPendingSharedContent(shared = {}, pending = readPendingSharedContentSync()) {
  const base = plainObject(shared) ? shared : {};
  const patch = cleanPatch(pending?.patch);
  return Object.keys(patch).length ? { ...base, ...patch } : base;
}
