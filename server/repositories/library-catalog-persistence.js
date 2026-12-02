'use strict';
const { loadCompressedJsonWithBackup, atomicWriteCompressedJsonAsync } = require('./compressed-json-file-store');
const { createSqliteCatalogStore, exists } = require('./library-catalog-sqlite-store');

function createCatalogPersistence(cachePath, storage, compressionLevel) {
  if (!['json','sqlite'].includes(storage)) throw new Error('LIBRARY_CATALOG_STORAGE must be sqlite or json');
  const sqlite = cachePath && storage === 'sqlite' ? createSqliteCatalogStore(cachePath) : null;
  // Switching writers without an offline reset can serve stale data after a
  // later upgrade. Never silently allow a JSON writer beside a live SQL store.
  if (cachePath && storage === 'json' && ['','-wal','-shm','-journal'].some(s=>exists(cachePath+'.sqlite'+s))) {
    throw new Error('SQLite catalog exists; stop server and move SQLite catalog and sidecars before switching to JSON (full rebuild required)');
  }
  return {
    load() { return sqlite?.load() || loadCompressedJsonWithBackup(cachePath,null); },
    remember(loaded) { if (sqlite && loaded.source === 'sqlite') sqlite.remember(loaded.data,loaded.revision); },
    restoredIdentity(loaded) {
      if (sqlite) return loaded.source === 'sqlite' && !sqlite.hasLegacy() ? 'sqlite:'+loaded.revision : '';
      return loaded.source === 'primary' ? String(loaded.compressedSha256 || '') : '';
    },
    async persist(payload, previousIdentity) {
      if (sqlite) {
        const delta = await sqlite.persist(payload);
        return {identity:'sqlite:'+delta.revision, jsonBytes:0,compressedBytes:0,delta};
      }
      const serializedJson = Buffer.from(JSON.stringify(payload),'utf8');
      const result = await atomicWriteCompressedJsonAsync(cachePath,payload,{level:compressionLevel,serializedJson,trustedPrimarySha256:previousIdentity});
      return {identity:String(result.primarySha256 || ''),jsonBytes:result.jsonBytes || serializedJson.length,compressedBytes:result.compressedBytes || 0};
    }
  };
}
module.exports = { createCatalogPersistence };
