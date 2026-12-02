'use strict';

const { loadCompressedJsonWithBackupAsync, atomicWriteCompressedJsonAsync } = require('../repositories/compressed-json-file-store');
const LIBRARY_VARIANT_PERSISTED_SNAPSHOT_PASS = 'v849-library-variant-persisted-snapshot-pass';
const SNAPSHOT_SCHEMA_VERSION = 7;
function normalizeInt(value, fallback, min, max) {
  const parsed = Number(value);
  return Math.max(min, Math.min(max, Number.isFinite(parsed) ? Math.floor(parsed) : fallback));
}
function normalizedKey(raw = {}) {
  return {
    pass:LIBRARY_VARIANT_PERSISTED_SNAPSHOT_PASS, schemaVersion:SNAPSHOT_SCHEMA_VERSION,
    signature:String(raw.signature || ''), catalogSnapshotId:String(raw.catalogSnapshotId || ''), scopeHash:String(raw.scopeHash || ''),
    sourceCount:Math.max(0, Number(raw.sourceCount) || 0), metadataRevision:Math.max(0, Number(raw.metadataRevision) || 0),
    fingerprintRevision:Math.max(0, Number(raw.fingerprintRevision) || 0), preferenceRevision:Math.max(0, Number(raw.preferenceRevision) || 0)
  };
}
function keyString(raw = {}) { return JSON.stringify(normalizedKey(raw)); }
function sameScope(a, b) { return a.catalogSnapshotId === b.catalogSnapshotId && a.scopeHash === b.scopeHash && a.signature === b.signature; }
function createLibraryVariantPresentationSnapshotCache(options = {}) {
  const filePath = String(options.filePath || '').trim();
  const enabled = options.enabled !== false && !!filePath;
  const compressionLevel = normalizeInt(options.compressionLevel, 6, 1, 9);
  const writeDelayMs = normalizeInt(options.writeDelayMs, 5000, 0, 60000);
  const maxEntries = normalizeInt(options.maxEntries, 4, 1, 16);
  const maxRefs = normalizeInt(options.maxRefs, 160000, 1, 1000000);
  const logger = options.logger || console;
  const records = new Map();
  let loaded = false, loadPromise = null, dirty = false, writeTimer = null, closed = false, persistPromise = null;
  let writeTail = Promise.resolve();
  const metrics = { hits:0, misses:0, loads:0, loadFailures:0, writes:0, writeFailures:0, scheduledWrites:0, coalescedWrites:0, evictions:0, oversizeBypasses:0, jsonBytes:0, compressedBytes:0 };
  const refs = () => [...records.values()].reduce((sum, record) => sum + record.key.sourceCount, 0);
  function trim() {
    while (records.size > maxEntries || refs() > maxRefs) { records.delete(records.keys().next().value); metrics.evictions++; }
  }
  async function ensureLoaded() {
    if (!enabled || loaded) return;
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      metrics.loads++;
      try {
        const result = await loadCompressedJsonWithBackupAsync(filePath, null);
        const data = result?.ok && result.data;
        if (data?.pass === LIBRARY_VARIANT_PERSISTED_SNAPSHOT_PASS && Number(data.schemaVersion) === SNAPSHOT_SCHEMA_VERSION) {
          for (const record of Array.isArray(data.entries) ? data.entries.slice(-maxEntries) : []) {
            if (!record?.key || !record?.snapshot?.value || !record?.snapshot?.topology) continue;
            const key = normalizedKey(record.key);
            if (!key.signature || key.sourceCount > maxRefs) continue;
            const id = keyString(key);
            if (!records.has(id)) records.set(id, { ...record, key });
          }
          trim();
        }
      } catch (error) { metrics.loadFailures++; logger.warn?.('library variant snapshot load failed:', error?.message || error); }
      finally { loaded = true; loadPromise = null; }
    })();
    return loadPromise;
  }
  async function read(key) {
    if (!enabled || !key?.signature) return null;
    await ensureLoaded();
    const id = keyString(key), record = records.get(id);
    if (!record) { metrics.misses++; return null; }
    records.delete(id); records.set(id, record); metrics.hits++;
    return record.snapshot;
  }
  function persistPending() {
    if (persistPromise) return persistPromise;
    const task = persistOnce().finally(() => { if (persistPromise === task) persistPromise = null; });
    persistPromise = task;
    return task;
  }
  async function persistOnce() {
    if (!enabled || !dirty || closed) return false;
    await ensureLoaded();
    dirty = false;
    const record = { pass:LIBRARY_VARIANT_PERSISTED_SNAPSHOT_PASS, schemaVersion:SNAPSHOT_SCHEMA_VERSION, entries:[...records.values()] };
    let ok = true;
    writeTail = writeTail.catch(() => {}).then(async () => {
      try {
        const result = await atomicWriteCompressedJsonAsync(filePath, record, { level:compressionLevel });
        metrics.writes++; metrics.jsonBytes = Math.max(0, Number(result?.jsonBytes) || 0); metrics.compressedBytes = Math.max(0, Number(result?.compressedBytes) || 0);
      } catch (error) {
        metrics.writeFailures++; ok = false; dirty = true;
        logger.warn?.('library variant snapshot write failed:', error?.message || error);
      }
    });
    await writeTail;
    return ok;
  }
  function scheduleWrite(rawKey, snapshot) {
    if (!enabled || closed || !rawKey?.signature || !snapshot?.value || !snapshot?.topology) return false;
    const key = normalizedKey(rawKey);
    if (key.sourceCount > maxRefs) { metrics.oversizeBypasses++; return false; }
    if (dirty) metrics.coalescedWrites++;
    for (const [id, record] of records) {
      if (record.key.catalogSnapshotId !== key.catalogSnapshotId || sameScope(record.key, key)) records.delete(id);
    }
    records.set(keyString(key), { key, createdAt:Date.now(), snapshot }); trim();
    dirty = true; metrics.scheduledWrites++;
    if (!writeTimer) {
      writeTimer = setTimeout(() => { writeTimer = null; void persistPending(); }, writeDelayMs);
      writeTimer.unref?.();
    }
    return true;
  }
  async function flush() {
    if (writeTimer) { clearTimeout(writeTimer); writeTimer = null; }
    do {
      const ok = await persistPending();
      await writeTail.catch(() => {});
      if (ok === false && dirty) throw new Error('library card catalog could not be saved');
    } while (dirty);
    if (writeTimer) { clearTimeout(writeTimer); writeTimer = null; }
  }
  async function close() {
    if (closed) return;
    await flush(); closed = true;
  }
  return {
    pass:LIBRARY_VARIANT_PERSISTED_SNAPSHOT_PASS, enabled, read, scheduleWrite, flush, close,
    getStatus:() => ({ pass:LIBRARY_VARIANT_PERSISTED_SNAPSHOT_PASS, enabled, filePath, compressionLevel, writeDelayMs, loaded, hasSnapshot:records.size > 0, pending:dirty, entries:records.size, refs:refs(), maxEntries, maxRefs, metrics:{ ...metrics } })
  };
}
module.exports = { LIBRARY_VARIANT_PERSISTED_SNAPSHOT_PASS, SNAPSHOT_SCHEMA_VERSION, createLibraryVariantPresentationSnapshotCache };
