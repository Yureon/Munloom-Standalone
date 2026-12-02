const fs = require('fs');
const path = require('path');

const FILE_CACHE_INDEX_PASS = 'v854-file-cache-index-pass';
const INDEX_SCHEMA = 1;
const MAX_INDEX_ENTRIES = 250000;
const MAX_QUARANTINED_INDEXES = 8;

async function pruneOldQuarantines(indexPath, logger) {
  const dir = path.dirname(indexPath);
  const prefix = `${path.basename(indexPath)}.corrupt-`;
  try {
    const names = (await fs.promises.readdir(dir)).filter(name => name.startsWith(prefix)).sort().reverse();
    for (const name of names.slice(MAX_QUARANTINED_INDEXES)) await fs.promises.rm(path.join(dir, name), { force:true });
  } catch (error) { logger?.warn?.('file cache index quarantine prune failed:', error?.message || error); }
}

async function quarantineCorruptIndex(indexPath, logger, reason = '') {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const quarantinePath = `${indexPath}.corrupt-${stamp}`;
  try {
    await fs.promises.rename(indexPath, quarantinePath);
    logger?.warn?.('file cache index quarantined:', path.basename(quarantinePath), reason || 'corrupt');
    await pruneOldQuarantines(indexPath, logger);
    return quarantinePath;
  } catch (error) {
    if (error?.code !== 'ENOENT') logger?.warn?.('file cache index quarantine failed:', error?.message || error);
    return '';
  }
}

function createFileCacheIndex(options = {}) {
  const dir = String(options.dir || '');
  const indexName = String(options.indexName || '.cache-index-v854.json');
  const indexPath = path.join(dir, indexName);
  const parseName = typeof options.parseName === 'function' ? options.parseName : () => null;
  const logger = options.logger || console;
  const persistDelayMs = Math.max(25, Math.min(5000, Number(options.persistDelayMs) || 250));
  if (!dir) throw new Error('file cache index requires dir');

  const entries = new Map();
  let totalBytes = 0;
  let recoveryScans = 0;
  let loadedFromDisk = false;
  let dirty = false;
  let stopped = false;
  let quarantinedIndexes = 0;
  let lastQuarantinePath = '';
  let lastLoadError = '';
  let persistTimer = null;
  let persistTail = Promise.resolve();

  function normalizeRecord(name, value = {}) {
    const parsed = parseName(name);
    if (!parsed) return null;
    const bytes = Math.max(0, Math.trunc(Number(value.bytes) || 0));
    const mtimeMs = Math.max(0, Number(value.mtimeMs) || 0);
    const lastAccessMs = Math.max(mtimeMs, Number(value.lastAccessMs) || 0);
    return { name, ...parsed, bytes, mtimeMs, lastAccessMs };
  }

  function replaceAll(records) {
    entries.clear();
    totalBytes = 0;
    for (const raw of records || []) {
      const name = String(raw?.name || '');
      const record = normalizeRecord(name, raw);
      if (!record) continue;
      entries.set(name, record);
      totalBytes += record.bytes;
    }
  }

  async function recoveryScan() {
    recoveryScans += 1;
    const names = await fs.promises.readdir(dir).catch(error => error?.code === 'ENOENT' ? [] : Promise.reject(error));
    const records = [];
    for (const name of names) {
      const parsed = parseName(name);
      if (!parsed) continue;
      const filePath = path.join(dir, name);
      try {
        const stat = await fs.promises.lstat(filePath);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        records.push({ name, ...parsed, bytes:Number(stat.size) || 0, mtimeMs:Number(stat.mtimeMs) || 0, lastAccessMs:Number(stat.mtimeMs) || 0 });
      } catch (error) {
        if (error?.code !== 'ENOENT') logger?.warn?.('file cache index recovery stat failed:', name, error?.message || error);
      }
    }
    replaceAll(records);
    dirty = true;
    await persistNow();
  }

  async function load() {
    await fs.promises.mkdir(dir, { recursive:true });
    try {
      const raw = JSON.parse(await fs.promises.readFile(indexPath, 'utf8'));
      if (raw?.schema !== INDEX_SCHEMA || !Array.isArray(raw.entries)) throw new Error('unsupported cache index schema');
      if (raw.entries.length > MAX_INDEX_ENTRIES) throw new Error('cache index entry count exceeds safety limit');
      replaceAll(raw.entries);
      loadedFromDisk = true;
      lastLoadError = '';
    } catch (error) {
      lastLoadError = String(error?.message || error || 'index load failed');
      if (error?.code !== 'ENOENT') {
        logger?.warn?.('file cache index load failed; rebuilding:', lastLoadError);
        const quarantined = await quarantineCorruptIndex(indexPath, logger, lastLoadError);
        if (quarantined) { quarantinedIndexes += 1; lastQuarantinePath = quarantined; }
      }
      await recoveryScan();
    }
  }

  const readyPromise = load();

  function snapshotEntries() {
    return [...entries.values()].map(entry => ({ ...entry }));
  }

  function markDirty() {
    dirty = true;
    if (stopped || persistTimer) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void persistNow().catch(error => logger?.warn?.('file cache index persist failed:', error?.message || error));
    }, persistDelayMs);
    persistTimer.unref?.();
  }

  async function persistNow() {
    if (!dirty || stopped) return;
    dirty = false;
    const payload = JSON.stringify({ schema:INDEX_SCHEMA, updatedAt:new Date().toISOString(), totalBytes, entries:snapshotEntries() });
    persistTail = persistTail.then(async () => {
      const temp = `${indexPath}.${process.pid}.${Date.now()}.tmp`;
      let handle = null;
      try {
        handle = await fs.promises.open(temp, 'w', 0o600);
        await handle.writeFile(payload, 'utf8');
        await handle.sync();
        await handle.close();
        handle = null;
        await fs.promises.rename(temp, indexPath);
      } finally {
        if (handle) await handle.close().catch(() => {});
        await fs.promises.rm(temp, { force:true }).catch(() => {});
      }
    });
    return persistTail;
  }

  async function upsert(name, value = {}) {
    await readyPromise;
    const record = normalizeRecord(String(name || ''), value);
    if (!record) return null;
    const previous = entries.get(record.name);
    if (previous && previous.bytes === record.bytes && previous.mtimeMs === record.mtimeMs) {
      const nextAccess = Math.max(previous.lastAccessMs || 0, record.lastAccessMs || 0);
      if (nextAccess - (previous.lastAccessMs || 0) >= 30000) {
        previous.lastAccessMs = nextAccess;
        markDirty();
      }
      return { ...previous };
    }
    if (previous) totalBytes = Math.max(0, totalBytes - previous.bytes);
    entries.set(record.name, record);
    totalBytes += record.bytes;
    markDirty();
    return { ...record };
  }

  async function remove(name) {
    await readyPromise;
    const key = String(name || '');
    const previous = entries.get(key);
    if (!previous) return false;
    entries.delete(key);
    totalBytes = Math.max(0, totalBytes - previous.bytes);
    markDirty();
    return true;
  }

  async function touch(name, at = Date.now()) {
    await readyPromise;
    const key = String(name || '');
    const entry = entries.get(key);
    if (!entry) return false;
    const next = Math.max(entry.lastAccessMs || 0, Number(at) || Date.now());
    if (next - (entry.lastAccessMs || 0) < 30000) return true;
    entry.lastAccessMs = next;
    markDirty();
    return true;
  }

  async function list() {
    await readyPromise;
    return snapshotEntries();
  }

  async function getTotalBytes() {
    await readyPromise;
    return totalBytes;
  }

  async function flush() {
    await readyPromise;
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    await persistNow();
    await persistTail;
  }

  async function stop() {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    await flush();
    stopped = true;
  }

  function getStatus() {
    return { indexPath, entries:entries.size, totalBytes, recoveryScans, loadedFromDisk, dirty, quarantinedIndexes, lastQuarantinePath, lastLoadError, pass:FILE_CACHE_INDEX_PASS };
  }

  return { ready:() => readyPromise, list, upsert, remove, touch, getTotalBytes, flush, stop, getStatus, pass:FILE_CACHE_INDEX_PASS };
}

module.exports = { FILE_CACHE_INDEX_PASS, createFileCacheIndex };
