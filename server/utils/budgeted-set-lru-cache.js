'use strict';

const BUDGETED_SET_LRU_PASS = 'v819-budgeted-set-lru-pass';
const DEFAULT_APPROX_BYTES_PER_REF = 40;
const DEFAULT_APPROX_ENTRY_BYTES = 128;

function normalizePositiveInteger(value, fallback, min = 1, max = Number.MAX_SAFE_INTEGER) {
  const candidate = Number(value);
  if (!Number.isFinite(candidate)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(candidate)));
}

function estimateSetBytes(value, options = {}) {
  const size = value instanceof Set ? value.size : 0;
  const bytesPerRef = normalizePositiveInteger(options.bytesPerRef, DEFAULT_APPROX_BYTES_PER_REF, 8, 256);
  const entryBytes = normalizePositiveInteger(options.entryBytes, DEFAULT_APPROX_ENTRY_BYTES, 32, 4096);
  return entryBytes + (size * bytesPerRef);
}

function createBudgetedSetLruCache(options = {}) {
  const maxEntries = normalizePositiveInteger(options.maxEntries, 8, 1, 1024);
  const maxRefs = normalizePositiveInteger(options.maxRefs, 240000, 1, Number.MAX_SAFE_INTEGER);
  const maxApproxBytes = normalizePositiveInteger(options.maxApproxBytes, 8 * 1024 * 1024, 1024, Number.MAX_SAFE_INTEGER);
  const bytesPerRef = normalizePositiveInteger(options.bytesPerRef, DEFAULT_APPROX_BYTES_PER_REF, 8, 256);
  const entryBytes = normalizePositiveInteger(options.entryBytes, DEFAULT_APPROX_ENTRY_BYTES, 32, 4096);
  const entries = new Map();
  let refs = 0;
  let approxBytes = 0;
  let evictions = 0;

  function removeEntry(key) {
    const entry = entries.get(key);
    if (!entry) return false;
    entries.delete(key);
    refs = Math.max(0, refs - entry.refs);
    approxBytes = Math.max(0, approxBytes - entry.approxBytes);
    return true;
  }

  function enforceBudget() {
    // Preserve the newest/only entry even if one unusually broad ACL scope is
    // larger than the configured budget. Otherwise every request for that
    // scope would immediately evict and rebuild the same O(catalog) Set.
    while (entries.size > 1 && (entries.size > maxEntries || refs > maxRefs || approxBytes > maxApproxBytes)) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      if (removeEntry(oldestKey)) evictions += 1;
    }
  }

  return {
    pass:BUDGETED_SET_LRU_PASS,
    get(key) {
      const normalizedKey = String(key || '');
      const entry = entries.get(normalizedKey);
      if (!entry) return null;
      entries.delete(normalizedKey);
      entries.set(normalizedKey, entry);
      return entry.value;
    },
    set(key, value) {
      const normalizedKey = String(key || '');
      const normalizedValue = value instanceof Set ? value : new Set();
      if (entries.has(normalizedKey)) removeEntry(normalizedKey);
      const entry = {
        value:normalizedValue,
        refs:normalizedValue.size,
        approxBytes:estimateSetBytes(normalizedValue, { bytesPerRef, entryBytes })
      };
      entries.set(normalizedKey, entry);
      refs += entry.refs;
      approxBytes += entry.approxBytes;
      enforceBudget();
      return normalizedValue;
    },
    has(key) {
      return entries.has(String(key || ''));
    },
    clear() {
      entries.clear();
      refs = 0;
      approxBytes = 0;
    },
    getStats() {
      return {
        pass:BUDGETED_SET_LRU_PASS,
        entries:entries.size,
        refs,
        approxBytes,
        evictions,
        maxEntries,
        maxRefs,
        maxApproxBytes,
        bytesPerRef,
        entryBytes
      };
    }
  };
}

module.exports = {
  createBudgetedSetLruCache,
  estimateSetBytes,
  BUDGETED_SET_LRU_PASS,
  DEFAULT_APPROX_BYTES_PER_REF,
  DEFAULT_APPROX_ENTRY_BYTES
};
