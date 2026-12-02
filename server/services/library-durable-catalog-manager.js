'use strict';

const path = require('path');
const { createCatalogPersistence } = require('../repositories/library-catalog-persistence');

const LIBRARY_DURABLE_CATALOG_PASS = 'v646-library-durable-catalog-pass';
const LIBRARY_DURABLE_CATALOG_SCHEMA = 2;
const LIBRARY_DURABLE_CATALOG_MANAGER_PASS = 'v831-library-durable-catalog-manager-pass';

function createLibraryDurableCatalogManager(options = {}) {
  const {
    libraryPath,
    catalogTrashRoot = path.join(libraryPath,'.txt-reader-trash'),
    cachePath,
    storage = 'json',
    compressionLevel,
    writeDelayMs,
    libraryRootHash,
    fileTypeSignature = '',
    libraryCache,
    metrics,
    collator,
    resolveCachedDirectoryPath,
    applyMutationTombstones,
    refreshNovelIndexes,
    markCatalogGenerationCommitted,
    onCatalogRestored = null,
    waitForMutationJournal = async () => {}
  } = options;
  if (!libraryPath || !libraryCache || !metrics || !collator) throw new Error('library durable catalog manager dependencies are required');

  const persistence = createCatalogPersistence(cachePath, storage, compressionLevel);
  let durableCatalogPrimarySha256 = '';
  let durableCatalogPersistTimer = null;
  let durableCatalogPersistWriting = null;
  let durableCatalogPersistQueued = false;

  function restoreDurableCatalogSnapshot() {
    if (!cachePath) return false;
    try {
      const loaded = persistence.load();
      const payload = loaded && loaded.ok ? loaded.data : null;
      if (!payload || ![1, LIBRARY_DURABLE_CATALOG_SCHEMA].includes(Number(payload.schemaVersion)) || payload.pass !== LIBRARY_DURABLE_CATALOG_PASS) return false;
      if (String(payload.libraryRootHash || '') !== libraryRootHash || !Array.isArray(payload.data)) return false;
      if(path.resolve(payload.catalogTrashRoot || path.join(libraryPath,'.txt-reader-trash'))!==path.resolve(catalogTrashRoot))return false;
      const signatures = new Map();
      for (const pair of Array.isArray(payload.directorySignatures) ? payload.directorySignatures : []) {
        if (!Array.isArray(pair) || pair.length !== 2) continue;
        const resolved = resolveCachedDirectoryPath(pair[0]);
        const signature = String(pair[1] || '').slice(0, 160);
        if (resolved && signature) signatures.set(resolved, signature);
      }
      const payloadGeneration = Math.max(0, Number(payload.catalogGeneration) || 0);
      if (payloadGeneration < (libraryCache.committedGeneration || 0)) throw new Error('catalog snapshot predates committed mutation journal');
      if (fileTypeSignature && payload.fileTypeSignature !== fileTypeSignature) {
        persistence.remember(loaded);
        durableCatalogPrimarySha256 = persistence.restoredIdentity(loaded);
        return false;
      }
      persistence.remember(loaded);
      libraryCache.catalogSnapshotId = String(payload.catalogSnapshotId || `legacy:${libraryRootHash}:${payload.writtenAt || 0}`);
      libraryCache.catalogGeneration = payloadGeneration;
      libraryCache.committedGeneration = Math.max(libraryCache.committedGeneration || 0, payloadGeneration);
      libraryCache.catalogDirty = libraryCache.mutationGeneration > payloadGeneration;
      const data = applyMutationTombstones(payload.data.filter(novel => novel && typeof novel === 'object' && String(novel.id || '')), payloadGeneration);
      libraryCache.signatureGeneration += 1;
      libraryCache.data = data;
      libraryCache.directorySignatures = signatures;
      libraryCache.titleData = data.slice().sort((a, b) => {
        const titleCmp = collator.compare(a.title || '', b.title || '');
        return titleCmp || collator.compare(a.categoryPath || '', b.categoryPath || '');
      });
      refreshNovelIndexes(data);
      libraryCache.signature = String(payload.signature || '');
      if (libraryCache.signature && !libraryCache.directorySignatures.has(path.resolve(libraryPath))) {
        libraryCache.directorySignatures.set(path.resolve(libraryPath), libraryCache.signature);
      }
      libraryCache.time = Date.now();
      libraryCache.lastBuildAt = Math.max(0, Number(payload.writtenAt) || 0);
      libraryCache.lastFullScanAt = Math.min(Date.now(), libraryCache.lastBuildAt, Math.max(0, Number(payload.lastFullScanAt) || 0));
      libraryCache.lastCatalogChangeAt = libraryCache.lastBuildAt;
      libraryCache.lastDeepSignatureCheckAt = 0;
      libraryCache.durableCatalogLoaded = true;
      libraryCache.durableCatalogSource = String(loaded.source || 'primary');
      libraryCache.durableCatalogLoadedAt = Date.now();
      libraryCache.durableCatalogWrittenAt = Math.max(0, Number(payload.writtenAt) || 0);
      libraryCache.durableCatalogJsonBytes = Math.max(0, Number(loaded.jsonBytes) || 0);
      libraryCache.durableCatalogCompressedBytes = Math.max(0, Number(loaded.compressedBytes) || 0);
      durableCatalogPrimarySha256 = persistence.restoredIdentity(loaded);
      if (storage === 'sqlite' && !durableCatalogPrimarySha256) scheduleDurableCatalogPersist();
      metrics.durableCatalogLoads += 1;
      if (typeof onCatalogRestored === 'function') onCatalogRestored(data, payload);
      return true;
    } catch (error) {
      libraryCache.durableCatalogLastError = error && error.message || String(error || 'durable catalog load failed');
      metrics.durableCatalogLoadFailures += 1;
      return false;
    }
  }

  function buildDurableCatalogPayload() {
    const root = path.resolve(libraryPath);
    const directorySignatures = [];
    for (const [directoryPath, signature] of libraryCache.directorySignatures || []) {
      const resolved = path.resolve(String(directoryPath || ''));
      if (resolved !== root && !resolved.startsWith(root + path.sep)) continue;
      const relative = resolved === root ? '' : path.relative(root, resolved).replace(/\\/g, '/');
      directorySignatures.push([relative, String(signature || '').slice(0, 160)]);
    }
    return {
      schemaVersion:LIBRARY_DURABLE_CATALOG_SCHEMA,
      pass:LIBRARY_DURABLE_CATALOG_PASS,
      libraryRootHash:libraryRootHash,
      ...(fileTypeSignature ? { fileTypeSignature } : {}),
      catalogTrashRoot,
      writtenAt:Date.now(),
      lastFullScanAt:Math.max(0,Number(libraryCache.lastFullScanAt)||0),
      catalogGeneration:Math.max(0, Number(libraryCache.catalogGeneration) || 0),
      catalogSnapshotId:String(libraryCache.catalogSnapshotId || ''),
      signature:String(libraryCache.signature || ''),
      directorySignatures,
      data:Array.isArray(libraryCache.data) ? libraryCache.data : []
    };
  }

  async function persistDurableCatalogNow() {
    if (!cachePath || !libraryCache.data) return false;
    if (durableCatalogPersistTimer) {
      clearTimeout(durableCatalogPersistTimer);
      durableCatalogPersistTimer = null;
    }
    if (durableCatalogPersistWriting) {
      durableCatalogPersistQueued = true;
      metrics.durableCatalogWriteCoalesces += 1;
      return durableCatalogPersistWriting;
    }
    durableCatalogPersistQueued = false;
    const payload = buildDurableCatalogPayload();
    durableCatalogPersistWriting = persistence.persist(payload, durableCatalogPrimarySha256).then(async result => {
      await markCatalogGenerationCommitted(payload.catalogGeneration);
      durableCatalogPrimarySha256 = result.identity;
      libraryCache.durableCatalogWrittenAt = Math.max(0, Number(payload.writtenAt) || Date.now());
      libraryCache.durableCatalogJsonBytes = result.jsonBytes;
      libraryCache.durableCatalogCompressedBytes = result.compressedBytes;
      libraryCache.durableCatalogLastError = '';
      libraryCache.durableCatalogSqliteLastWrite = result.delta || null;
      metrics.durableCatalogWrites += 1;
      return true;
    }).catch(error => {
      libraryCache.durableCatalogLastError = error && error.message || String(error || 'durable catalog write failed');
      durableCatalogPrimarySha256 = '';
      metrics.durableCatalogWriteFailures += 1;
      return false;
    }).finally(() => {
      durableCatalogPersistWriting = null;
      if (durableCatalogPersistQueued) scheduleDurableCatalogPersist();
    });
    return durableCatalogPersistWriting;
  }

  function scheduleDurableCatalogPersist() {
    if (!cachePath || !libraryCache.data) return false;
    durableCatalogPersistQueued = true;
    if (durableCatalogPersistWriting || durableCatalogPersistTimer) {
      metrics.durableCatalogWriteCoalesces += 1;
      return true;
    }
    durableCatalogPersistTimer = setTimeout(() => {
      durableCatalogPersistTimer = null;
      void persistDurableCatalogNow();
    }, writeDelayMs);
    durableCatalogPersistTimer.unref?.();
    return true;
  }

  async function flushDurableCatalogCache() {
    // Joining an older write alone does not save a catalog committed meanwhile.
    if (durableCatalogPersistWriting && await durableCatalogPersistWriting === false) return false;
    // Startup card preparation also flushes: the verified restored primary is
    // already durable. A backup restoration still needs primary repair once.
    if (!libraryCache.durableCatalogLastError && !durableCatalogPersistQueued && libraryCache.durableCatalogWrittenAt >= (libraryCache.lastCatalogChangeAt ?? libraryCache.lastBuildAt)
      && !(libraryCache.durableCatalogLoaded && !durableCatalogPrimarySha256)) return true;
    return persistDurableCatalogNow();
  }

  async function closeDurableCatalogCache() {
    if (durableCatalogPersistTimer) {
      clearTimeout(durableCatalogPersistTimer);
      durableCatalogPersistTimer = null;
    }
    if (durableCatalogPersistWriting) await durableCatalogPersistWriting;
    await waitForMutationJournal();
    if (!cachePath || !libraryCache.data) return { ok:true, skipped:true, pass:LIBRARY_DURABLE_CATALOG_PASS };
    const needsWrite = !!libraryCache.durableCatalogLastError || durableCatalogPersistQueued || libraryCache.durableCatalogWrittenAt < (libraryCache.lastCatalogChangeAt ?? libraryCache.lastBuildAt)
      || (libraryCache.durableCatalogLoaded && !durableCatalogPrimarySha256);
    if (!needsWrite) return { ok:true, skipped:true, pass:LIBRARY_DURABLE_CATALOG_PASS };
    const ok = await persistDurableCatalogNow();
    return { ok:ok !== false, skipped:false, pass:LIBRARY_DURABLE_CATALOG_PASS };
  }

  return {
    pass:LIBRARY_DURABLE_CATALOG_MANAGER_PASS,
    restoreDurableCatalogSnapshot,
    buildDurableCatalogPayload,
    persistDurableCatalogNow,
    flushDurableCatalogCache,
    scheduleDurableCatalogPersist,
    closeDurableCatalogCache
  };
}

module.exports = {
  LIBRARY_DURABLE_CATALOG_PASS,
  LIBRARY_DURABLE_CATALOG_SCHEMA,
  LIBRARY_DURABLE_CATALOG_MANAGER_PASS,
  createLibraryDurableCatalogManager
};
