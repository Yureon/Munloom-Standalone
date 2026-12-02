const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {resolveTrashRoot}=require('./library-trash-path');
const { atomicWriteJsonAsync, fsyncDirectoryAsync } = require('../repositories/json-file-store');

const LIBRARY_TRASH_PASS = 'v709-library-trash-pass';
const LIBRARY_TRASH_USAGE_PASS = 'v710-library-trash-usage-pass';
const LIBRARY_TRASH_INDEX_PASS = 'v752-library-trash-index-pass';
const LIBRARY_TRASH_PAGE_SNAPSHOT_PASS = 'v803-library-trash-page-snapshot-pass';
const LIBRARY_TRASH_SCHEMA = 1;
const LIBRARY_TRASH_DIRNAME = '.txt-reader-trash';
const LIBRARY_TRASH_MARKER = '.txt-reader-trash.json';
const LIBRARY_TRASH_ITEMS_DIR = 'items';
const LIBRARY_TRASH_META = 'meta.json';
const LIBRARY_TRASH_USAGE_MAX_ENTRIES = 250000;
const LIBRARY_TRASH_USAGE_MAX_SCAN_MS = 20000;
const LIBRARY_TRASH_USAGE_CONCURRENCY = Math.max(1, Math.min(4, Number(process.env.LIBRARY_TRASH_USAGE_CONCURRENCY) || 2));
const LIBRARY_TRASH_INDEX_FILE = 'trash-index.json';
const LIBRARY_TRASH_INDEX_COALESCE_MS = 500;

function createTrashError(message, code, statusCode = 409, details = null) {
  return Object.assign(new Error(message), { code, statusCode, status:statusCode, pass:LIBRARY_TRASH_PASS }, details && typeof details === 'object' ? details : {});
}

async function lstatOrNull(targetPath) {
  try { return await fs.promises.lstat(targetPath); }
  catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}

function normalizeRelativePath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean).join('/');
}

function assertSafeTrashId(value) {
  const id = String(value || '').trim();
  if (!/^[a-z0-9-]{16,96}$/i.test(id)) throw createTrashError('invalid trash entry id', 'LIBRARY_TRASH_ID_INVALID', 400);
  return id;
}

function throwIfTrashUsageAborted(signal) {
  if (!signal?.aborted) return;
  const error = Object.assign(new Error('trash usage scan was cancelled'), {
    name:'AbortError',
    code:'FILEOPS_REQUEST_ABORTED',
    statusCode:499,
    status:499,
    pass:LIBRARY_TRASH_USAGE_PASS
  });
  throw error;
}

function createLibraryTrashStore({ libraryRoot, trashPath, logger = console } = {}) {
  if (!libraryRoot) throw new Error('libraryRoot is required');
  const root = path.resolve(libraryRoot);
  const trashRoot = resolveTrashRoot(root,trashPath);
  const markerPath = path.join(trashRoot, LIBRARY_TRASH_MARKER);
  const itemsDir = path.join(trashRoot, LIBRARY_TRASH_ITEMS_DIR);
  const indexPath = path.join(trashRoot, LIBRARY_TRASH_INDEX_FILE);
  const usageCache = new Map();
  const indexEntries = new Map();
  const preparedEntries = new Set();
  let indexLoaded = false;
  let indexItemsMtimeMs = 0;
  let indexTimer = null;
  let indexWritePromise = null;
  let indexRevision = 0;
  let sortedEntriesRevision = -1;
  let sortedEntriesCache = [];

  function markIndexChanged() {
    indexRevision += 1;
    sortedEntriesRevision = -1;
    sortedEntriesCache = [];
  }

  function getSortedEntriesSnapshot() {
    if (sortedEntriesRevision === indexRevision) return sortedEntriesCache;
    sortedEntriesCache = [...indexEntries.values()]
      .sort((a, b) => Number(b.deletedAt || 0) - Number(a.deletedAt || 0) || String(a.id || '').localeCompare(String(b.id || '')));
    sortedEntriesRevision = indexRevision;
    return sortedEntriesCache;
  }

  let rootPreparation=null;
  async function validateManagedRoot(options={}) {
    if(rootPreparation)await rootPreparation;
    if(!options.create)return validateManagedRootUnchecked(options);
    const task=validateManagedRootUnchecked(options);rootPreparation=task;
    try{return await task;}finally{if(rootPreparation===task)rootPreparation=null;}
  }
  async function validateManagedRootUnchecked({ create = false } = {}) {
    const rootStat = await lstatOrNull(trashRoot);
    if (!rootStat) {
      if (!create) return { exists:false, managed:false };
      await fs.promises.mkdir(path.dirname(trashRoot),{recursive:true});
      await fs.promises.mkdir(trashRoot, { recursive:false });
      await fsyncDirectoryAsync(path.dirname(trashRoot));
      await atomicWriteJsonAsync(markerPath, {
        schemaVersion:LIBRARY_TRASH_SCHEMA,
        pass:LIBRARY_TRASH_PASS,
        managed:true,
        createdAt:Date.now()
      });
      await fs.promises.mkdir(itemsDir, { recursive:true });
      await fsyncDirectoryAsync(trashRoot);
      return { exists:true, managed:true };
    }
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      throw createTrashError('reserved trash path already exists and is not a managed directory', 'LIBRARY_TRASH_ROOT_CONFLICT', 409);
    }
    let markerStat = await lstatOrNull(markerPath);
    if(!markerStat && create && trashRoot!==path.join(root,LIBRARY_TRASH_DIRNAME) && !(await fs.promises.readdir(trashRoot)).length){
      await atomicWriteJsonAsync(markerPath,{schemaVersion:LIBRARY_TRASH_SCHEMA,pass:LIBRARY_TRASH_PASS,managed:true,createdAt:Date.now()});
      markerStat=await lstatOrNull(markerPath);
    }
    if (!markerStat || markerStat.isSymbolicLink() || !markerStat.isFile()) {
      throw createTrashError('reserved trash directory already exists without a Munloom marker', 'LIBRARY_TRASH_ROOT_CONFLICT', 409);
    }
    let marker;
    try { marker = JSON.parse(await fs.promises.readFile(markerPath, 'utf8')); }
    catch { throw createTrashError('trash marker is invalid', 'LIBRARY_TRASH_MARKER_INVALID', 503); }
    if (Number(marker?.schemaVersion) !== LIBRARY_TRASH_SCHEMA || marker?.managed !== true) {
      throw createTrashError('trash marker is incompatible', 'LIBRARY_TRASH_MARKER_INVALID', 503);
    }
    const itemsStat = await lstatOrNull(itemsDir);
    if (!itemsStat) {
      if (!create) return { exists:true, managed:true, itemsMissing:true };
      await fs.promises.mkdir(itemsDir, { recursive:false });
      await fsyncDirectoryAsync(trashRoot);
    } else if (itemsStat.isSymbolicLink() || !itemsStat.isDirectory()) {
      throw createTrashError('trash items path is invalid', 'LIBRARY_TRASH_ITEMS_INVALID', 503);
    }
    return { exists:true, managed:true };
  }

  function entryPaths(trashId, payloadName = 'payload') {
    const id = assertSafeTrashId(trashId);
    const entryDir = path.join(itemsDir, id);
    return {
      id,
      entryDir,
      metaPath:path.join(entryDir, LIBRARY_TRASH_META),
      payloadPath:path.join(entryDir, payloadName)
    };
  }

  function summaryFromEntry(item) {
    return {
      id:String(item.id || ''),
      type:String(item.type || ''),
      title:String(item.title || ''),
      novelId:item.novelId ? String(item.novelId) : null,
      episodeId:item.episodeId ? String(item.episodeId) : null,
      originalRelativePath:normalizeRelativePath(item.originalRelativePath),
      originalCategoryPath:String(item.originalCategoryPath || ''),
      permissionPath:String(item.permissionPath || item.originalCategoryPath || ''),
      deletedAt:Math.max(0, Number(item.deletedAt) || 0),
      pass:LIBRARY_TRASH_PASS
    };
  }

  async function currentItemsMtimeMs() {
    const stat = await lstatOrNull(itemsDir);
    return stat && stat.isDirectory() && !stat.isSymbolicLink() ? Math.max(0, Number(stat.mtimeMs) || 0) : 0;
  }

  async function writeIndexNow() {
    if (indexTimer) { clearTimeout(indexTimer); indexTimer = null; }
    const itemsMtimeMs = await currentItemsMtimeMs();
    const document = {
      schemaVersion:1,
      pass:LIBRARY_TRASH_INDEX_PASS,
      updatedAt:Date.now(),
      itemsMtimeMs,
      entries:[...indexEntries.values()].sort((a,b)=>Number(b.deletedAt||0)-Number(a.deletedAt||0)||String(a.id).localeCompare(String(b.id)))
    };
    indexWritePromise = atomicWriteJsonAsync(indexPath, document);
    try { await indexWritePromise; indexItemsMtimeMs = itemsMtimeMs; }
    finally { indexWritePromise = null; }
    return document;
  }

  function scheduleIndexWrite({ immediate = false } = {}) {
    if (indexTimer) { clearTimeout(indexTimer); indexTimer = null; }
    const run = () => writeIndexNow().catch(error => logger?.warn?.('trash index write failed', { code:error?.code || '', message:error?.message || String(error) }));
    if (immediate) queueMicrotask(run);
    else {
      indexTimer = setTimeout(run, LIBRARY_TRASH_INDEX_COALESCE_MS);
      if (typeof indexTimer.unref === 'function') indexTimer.unref();
    }
  }

  async function rebuildIndex() {
    indexEntries.clear();
    const entries = await fs.promises.readdir(itemsDir, { withFileTypes:true });
    for (const dirent of entries) {
      if (!dirent?.isDirectory() || dirent.isSymbolicLink?.()) continue;
      try {
        const item = await readEntry(dirent.name);
        if (!item.payloadExists) continue;
        indexEntries.set(item.id, summaryFromEntry(item));
      } catch (error) {
        logger?.warn?.('skipping invalid trash entry while rebuilding index', { entry:dirent.name, code:error?.code || '', message:error?.message || String(error) });
      }
    }
    indexLoaded = true;
    markIndexChanged();
    await writeIndexNow();
  }

  async function ensureIndexFresh() {
    const state = await validateManagedRoot({ create:false });
    if (!state.managed || state.itemsMissing) {
      const changed = !indexLoaded || indexEntries.size > 0;
      indexEntries.clear(); indexLoaded = true; indexItemsMtimeMs = 0;
      if (changed) markIndexChanged();
      return;
    }
    const mtimeMs = await currentItemsMtimeMs();
    if (!indexLoaded) {
      try {
        const parsed = JSON.parse(await fs.promises.readFile(indexPath, 'utf8'));
        if (Number(parsed?.schemaVersion) === 1 && parsed?.pass === LIBRARY_TRASH_INDEX_PASS && Array.isArray(parsed.entries)) {
          indexEntries.clear();
          for (const row of parsed.entries) {
            if (!row?.id) continue;
            indexEntries.set(String(row.id), summaryFromEntry(row));
          }
          indexItemsMtimeMs = Math.max(0, Number(parsed.itemsMtimeMs) || 0);
          indexLoaded = true;
          markIndexChanged();
        }
      } catch {}
    }
    // During local in-flight trash moves, prepareEntry() intentionally changes the
    // directory mtime before the payload is committed. Avoid an O(n) rebuild in that
    // window; commitEntry() will update the in-memory index and coalesced snapshot.
    if (!indexLoaded || (!preparedEntries.size && Math.abs(mtimeMs - indexItemsMtimeMs) > 0.5)) await rebuildIndex();
  }

  async function commitEntry(trashId) {
    const id = assertSafeTrashId(trashId);
    // The payload rename is the authoritative mutation. The index is an
    // optimization and must be able to rebuild lazily if its commit fails.
    preparedEntries.delete(id);
    try {
      const item = await readEntry(id);
      if (!item.payloadExists) throw createTrashError('trash payload is missing', 'LIBRARY_TRASH_PAYLOAD_MISSING', 409);
      indexEntries.set(item.id, summaryFromEntry(item));
      indexLoaded = true;
      markIndexChanged();
      indexItemsMtimeMs = await currentItemsMtimeMs();
      scheduleIndexWrite();
      return item;
    } catch (error) {
      indexLoaded = false;
      throw error;
    }
  }

  async function flushIndex() {
    if (indexTimer) { clearTimeout(indexTimer); indexTimer = null; }
    if (!indexLoaded) return { ok:true, skipped:true, pass:LIBRARY_TRASH_INDEX_PASS };
    await writeIndexNow();
    return { ok:true, entries:indexEntries.size, pass:LIBRARY_TRASH_INDEX_PASS };
  }

  async function prepareEntry(meta = {}) {
    await validateManagedRoot({ create:true });
    const id = `${Date.now().toString(36)}-${crypto.randomBytes(12).toString('hex')}`;
    const sourceName = String(meta.sourceName || '').trim() || 'payload';
    const extension = meta.type === 'folder' ? '' : path.extname(sourceName).slice(0, 20);
    const payloadName = `payload${extension}`;
    const paths = entryPaths(id, payloadName);
    await fs.promises.mkdir(paths.entryDir, { recursive:false });
    await fsyncDirectoryAsync(itemsDir);
    const record = {
      schemaVersion:LIBRARY_TRASH_SCHEMA,
      pass:LIBRARY_TRASH_PASS,
      id,
      type:String(meta.type || 'unknown'),
      title:String(meta.title || '').slice(0, 500),
      novelId:require('../utils/library-identifiers').sanitizeLibraryId(meta.novelId)||null,
      episodeId:require('../utils/library-identifiers').sanitizeLibraryId(meta.episodeId)||null,
      originalRelativePath:normalizeRelativePath(meta.originalRelativePath),
      originalCategoryPath:String(meta.originalCategoryPath || '').slice(0, 2000),
      permissionPath:String(meta.permissionPath || meta.originalCategoryPath || '').slice(0, 2000),
      payloadName,
      deletedAt:Date.now()
    };
    if (!record.originalRelativePath || record.originalRelativePath === LIBRARY_TRASH_DIRNAME || record.originalRelativePath.startsWith(`${LIBRARY_TRASH_DIRNAME}/`)) {
      await fs.promises.rm(paths.entryDir, { recursive:true, force:true }).catch(() => {});
      throw createTrashError('invalid source path for trash', 'LIBRARY_TRASH_SOURCE_INVALID', 400);
    }
    await atomicWriteJsonAsync(paths.metaPath, record);
    preparedEntries.add(id);
    return { ...record, ...paths };
  }

  async function readMetaFile(metaPath) {
    const stat = await lstatOrNull(metaPath);
    if (!stat || stat.isSymbolicLink() || !stat.isFile()) return null;
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
    let handle = null;
    try {
      handle = await fs.promises.open(metaPath, flags);
      const [fdStat, pathStat] = await Promise.all([handle.stat(), fs.promises.lstat(metaPath)]);
      if (!fdStat.isFile() || !pathStat.isFile() || pathStat.isSymbolicLink() || Number(fdStat.dev) !== Number(pathStat.dev) || Number(fdStat.ino) !== Number(pathStat.ino)) return null;
      const raw = JSON.parse(await handle.readFile('utf8'));
      if (Number(raw?.schemaVersion) !== LIBRARY_TRASH_SCHEMA || raw?.pass !== LIBRARY_TRASH_PASS) return null;
      return raw;
    } catch (error) {
      if (error && ['ENOENT','ELOOP'].includes(error.code)) return null;
      throw error;
    } finally {
      try { await handle?.close(); } catch {}
    }
  }

  async function readEntry(trashId) {
    const rootState = await validateManagedRoot({ create:false });
    if (!rootState.managed || rootState.itemsMissing) throw createTrashError('trash entry not found', 'LIBRARY_TRASH_ENTRY_NOT_FOUND', 404);
    const basePaths = entryPaths(trashId);
    const entryStat = await lstatOrNull(basePaths.entryDir);
    if (!entryStat || entryStat.isSymbolicLink() || !entryStat.isDirectory()) throw createTrashError('trash entry not found', 'LIBRARY_TRASH_ENTRY_NOT_FOUND', 404);
    const meta = await readMetaFile(basePaths.metaPath);
    if (!meta || meta.id !== basePaths.id) throw createTrashError('trash metadata is invalid', 'LIBRARY_TRASH_META_INVALID', 503);
    const payloadName = String(meta.payloadName || 'payload');
    if (!/^payload(?:\.[A-Za-z0-9._-]{1,20})?$/.test(payloadName)) throw createTrashError('trash payload name is invalid', 'LIBRARY_TRASH_META_INVALID', 503);
    const paths = entryPaths(basePaths.id, payloadName);
    const payloadStat = await lstatOrNull(paths.payloadPath);
    if (payloadStat && payloadStat.isSymbolicLink()) throw createTrashError('trash payload is invalid', 'LIBRARY_TRASH_PAYLOAD_INVALID', 503);
    return {
      ...meta,
      ...paths,
      payloadExists:!!payloadStat,
      payloadIsDirectory:!!payloadStat?.isDirectory(),
      payloadIsFile:!!payloadStat?.isFile(),
      payloadSizeBytes:Math.max(0, Number(payloadStat?.size) || 0),
      payloadMtimeMs:Math.max(0, Number(payloadStat?.mtimeMs) || 0),
      payloadDev:Number(payloadStat?.dev) || 0,
      payloadIno:Number(payloadStat?.ino) || 0
    };
  }

  async function listEntries() {
    await ensureIndexFresh();
    return getSortedEntriesSnapshot().map(item => ({ ...item }));
  }

  async function getRevision() {
    await ensureIndexFresh();
    return { revision:indexRevision, count:indexEntries.size, pass:LIBRARY_TRASH_PAGE_SNAPSHOT_PASS };
  }

  async function getEntriesByIds(trashIds = []) {
    const ids = [];
    const seen = new Set();
    for (const value of Array.isArray(trashIds) ? trashIds : []) {
      let id = '';
      try { id = assertSafeTrashId(value); } catch { continue; }
      if (!seen.has(id)) { seen.add(id); ids.push(id); }
    }
    await ensureIndexFresh();
    return ids.map(id => indexEntries.get(id)).filter(Boolean).map(item => ({ ...item }));
  }


  function usageStamp(item) {
    return [
      item?.payloadIsDirectory ? 'd' : (item?.payloadIsFile ? 'f' : 'o'),
      Math.max(0, Number(item?.payloadSizeBytes) || 0),
      Math.max(0, Number(item?.payloadMtimeMs) || 0),
      Number(item?.payloadDev) || 0,
      Number(item?.payloadIno) || 0
    ].join(':');
  }

  async function scanPayloadUsage(item, { signal = null } = {}) {
    throwIfTrashUsageAborted(signal);
    if (!item?.payloadExists) return { bytes:0, fileCount:0, directoryCount:0, skippedSymlinks:0, exact:false, scannedEntries:0 };
    if (item.payloadIsFile) {
      return { bytes:Math.max(0, Number(item.payloadSizeBytes) || 0), fileCount:1, directoryCount:0, skippedSymlinks:0, exact:true, scannedEntries:1 };
    }
    if (!item.payloadIsDirectory) return { bytes:0, fileCount:0, directoryCount:0, skippedSymlinks:0, exact:false, scannedEntries:1 };

    const startedAt = Date.now();
    const stack = [item.payloadPath];
    let bytes = 0;
    let fileCount = 0;
    let directoryCount = 0;
    let skippedSymlinks = 0;
    let scannedEntries = 0;
    let exact = true;

    while (stack.length) {
      throwIfTrashUsageAborted(signal);
      if (scannedEntries >= LIBRARY_TRASH_USAGE_MAX_ENTRIES || Date.now() - startedAt >= LIBRARY_TRASH_USAGE_MAX_SCAN_MS) {
        exact = false;
        break;
      }
      const current = stack.pop();
      const stat = await lstatOrNull(current);
      if (!stat) {
        exact = false;
        continue;
      }
      scannedEntries += 1;
      if (stat.isSymbolicLink()) {
        skippedSymlinks += 1;
        continue;
      }
      if (stat.isFile()) {
        bytes += Math.max(0, Number(stat.size) || 0);
        fileCount += 1;
        continue;
      }
      if (!stat.isDirectory()) {
        exact = false;
        continue;
      }
      directoryCount += 1;
      let children;
      try { children = await fs.promises.readdir(current, { withFileTypes:true }); }
      catch {
        exact = false;
        continue;
      }
      throwIfTrashUsageAborted(signal);
      for (const child of children) {
        if (!child?.name) continue;
        if (child.isSymbolicLink?.()) {
          skippedSymlinks += 1;
          continue;
        }
        stack.push(path.join(current, child.name));
      }
    }

    return { bytes, fileCount, directoryCount, skippedSymlinks, exact, scannedEntries };
  }

  async function getEntryUsage(trashId, { signal = null } = {}) {
    throwIfTrashUsageAborted(signal);
    const item = await readEntry(trashId);
    const stamp = usageStamp(item);
    const cached = usageCache.get(item.id);
    if (cached && cached.stamp === stamp) return { ...cached.usage, cached:true };
    const usage = await scanPayloadUsage(item, { signal });
    usageCache.set(item.id, { stamp, usage });
    return { ...usage, cached:false };
  }

  async function getUsage(trashIds = [], { signal = null, concurrency = LIBRARY_TRASH_USAGE_CONCURRENCY } = {}) {
    const ids = Array.isArray(trashIds) ? [...new Set(trashIds.map(assertSafeTrashId))] : [];
    throwIfTrashUsageAborted(signal);
    const items = new Array(ids.length);
    let totalBytes = 0;
    let totalFiles = 0;
    let totalDirectories = 0;
    let exact = true;
    let cursor = 0;
    const workerCount = Math.min(ids.length, Math.max(1, Math.min(4, Number(concurrency) || LIBRARY_TRASH_USAGE_CONCURRENCY)));
    const workers = Array.from({ length:workerCount }, async () => {
      for (;;) {
        throwIfTrashUsageAborted(signal);
        const index = cursor++;
        if (index >= ids.length) return;
        const id = ids[index];
        const usage = await getEntryUsage(id, { signal });
        items[index] = {
          id,
          sizeBytes:Math.max(0, Number(usage.bytes) || 0),
          fileCount:Math.max(0, Number(usage.fileCount) || 0),
          directoryCount:Math.max(0, Number(usage.directoryCount) || 0),
          skippedSymlinks:Math.max(0, Number(usage.skippedSymlinks) || 0),
          sizeExact:usage.exact !== false,
          cached:usage.cached === true
        };
      }
    });
    await Promise.all(workers);
    for (const item of items) {
      if (!item) continue;
      totalBytes += item.sizeBytes;
      totalFiles += item.fileCount;
      totalDirectories += item.directoryCount;
      exact = exact && item.sizeExact !== false;
    }
    return {
      items,
      totalBytes,
      totalFiles,
      totalDirectories,
      sizeExact:exact,
      automaticDeletion:false,
      concurrency:workerCount,
      pass:LIBRARY_TRASH_USAGE_PASS
    };
  }

  async function cleanupEntry(trashId) {
    const paths = entryPaths(trashId);
    usageCache.delete(paths.id);
    preparedEntries.delete(paths.id);
    if (indexEntries.delete(paths.id)) markIndexChanged();
    await fs.promises.rm(paths.entryDir, { recursive:true, force:true });
    await fsyncDirectoryAsync(itemsDir).catch(() => {});
    indexLoaded = true;
    indexItemsMtimeMs = await currentItemsMtimeMs();
    scheduleIndexWrite();
  }

  async function cleanupPreparedIfPayloadMissing(trashId) {
    try {
      const item = await readEntry(trashId);
      if (!item.payloadExists) await cleanupEntry(trashId);
    } catch (error) {
      if (error?.code === 'LIBRARY_TRASH_ENTRY_NOT_FOUND') return;
      throw error;
    }
  }

  return {
    root,
    trashRoot,
    itemsDir,
    validateManagedRoot,
    prepareEntry,
    commitEntry,
    readEntry,
    listEntries,
    getRevision,
    getEntriesByIds,
    getEntryUsage,
    getUsage,
    cleanupEntry,
    cleanupPreparedIfPayloadMissing,
    flushIndex
  };
}

module.exports = {
  LIBRARY_TRASH_PASS,
  LIBRARY_TRASH_USAGE_PASS,
  LIBRARY_TRASH_INDEX_PASS,
  LIBRARY_TRASH_PAGE_SNAPSHOT_PASS,
  LIBRARY_TRASH_SCHEMA,
  LIBRARY_TRASH_DIRNAME,
  LIBRARY_TRASH_MARKER,
  LIBRARY_TRASH_ITEMS_DIR,
  createLibraryTrashStore,
  createTrashError
};
