'use strict';

const path = require('path');
const sqlite = require('../repositories/fingerprint-sqlite-store');
const {
  loadJsonWithBackup,
  atomicWriteJsonAsync
} = require('../repositories/json-file-store');
const {
  loadCompressedJsonWithBackup,
  atomicWriteCompressedJsonAsync
} = require('../repositories/compressed-json-file-store');

const LIBRARY_FINGERPRINT_SHARDED_STORE_PASS = 'v834-library-fingerprint-sharded-store-pass';
const SHARD_SCHEMA_VERSION = 1;

function bounded(value, fallback, min, max) {
  const parsed = Number(value);
  return Math.max(min, Math.min(max, Number.isFinite(parsed) ? Math.floor(parsed) : fallback));
}

function shardIndexForKey(value, shardCount) {
  const text = String(value || '');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % Math.max(1, shardCount);
}

function shardName(index) {
  return `shard-${String(index).padStart(3, '0')}.json.gz`;
}

function createEmptyBuckets(shardCount) {
  return Array.from({ length:shardCount }, () => Object.create(null));
}

function bucketEntries(entries, shardCount) {
  const buckets = createEmptyBuckets(shardCount);
  for (const key of Object.keys(entries || {})) {
    buckets[shardIndexForKey(key, shardCount)][key] = entries[key];
  }
  return buckets;
}

function loadShardedFingerprintStore(options = {}) {
  const compressedCachePath = String(options.compressedCachePath || '').trim();
  if (!compressedCachePath) throw new Error('compressedCachePath is required');
  const configuredShardCount = bounded(options.shardCount, 32, 4, 256);
  const shardDirectory = String(options.shardDirectory || `${compressedCachePath}.d`);
  const manifestPath = path.join(shardDirectory, 'manifest.json');
  const db = sqlite.load(shardDirectory,options.normalizeRecord);
  if(db) return {pass:LIBRARY_FINGERPRINT_SHARDED_STORE_PASS,ok:true,manifest:db.manifest,manifestSource:'sqlite',entries:db.entries,normalizedEntries:typeof options.normalizeRecord==='function',buckets:options.deferBuckets ? null : bucketEntries(db.entries,configuredShardCount),shardCount:configuredShardCount,shardDirectory,manifestPath,shardSha256:Array(configuredShardCount).fill(''),logicalBytesByShard:Array(configuredShardCount).fill(0),compressedBytesByShard:[db.bytes,...Array(configuredShardCount-1).fill(0)],loadedShards:configuredShardCount,backupShards:0,needsRewrite:false,sqliteEnabled:true,sqliteCommitted:true,sqliteWrittenRows:0};
  const manifestLoaded = loadJsonWithBackup(manifestPath, null);
  const manifest = manifestLoaded.ok && manifestLoaded.data && typeof manifestLoaded.data === 'object'
    ? manifestLoaded.data
    : null;
  const sourceShardCount = bounded(manifest && manifest.shardCount, configuredShardCount, 4, 256);
  const entries = Object.create(null);
  const sourceShardSha256 = Array(sourceShardCount).fill('');
  const sourceLogicalBytes = Array(sourceShardCount).fill(0);
  const sourceCompressedBytes = Array(sourceShardCount).fill(0);
  let loadedShards = 0;
  let backupShards = 0;

  if (manifest) {
    for (let index = 0; index < sourceShardCount; index += 1) {
      const loaded = loadCompressedJsonWithBackup(path.join(shardDirectory, shardName(index)), null);
      if (!loaded.ok || !loaded.data || typeof loaded.data !== 'object') continue;
      loadedShards += 1;
      if (loaded.source === 'backup') backupShards += 1;
      sourceShardSha256[index] = String(loaded.compressedSha256 || '');
      sourceLogicalBytes[index] = Math.max(0, Number(loaded.jsonBytes) || 0);
      sourceCompressedBytes[index] = Math.max(0, Number(loaded.compressedBytes) || 0);
      const shardEntries = loaded.data.entries && typeof loaded.data.entries === 'object' ? loaded.data.entries : {};
      for (const [key, value] of Object.entries(shardEntries)) entries[key] = value;
    }
  }

  const buckets = options.deferBuckets ? null : bucketEntries(entries, configuredShardCount);
  const sameLayout = !!manifest && sourceShardCount === configuredShardCount;
  const shardSha256 = sameLayout ? sourceShardSha256.slice() : Array(configuredShardCount).fill('');
  const logicalBytesByShard = sameLayout ? sourceLogicalBytes.slice() : Array(configuredShardCount).fill(0);
  const compressedBytesByShard = sameLayout ? sourceCompressedBytes.slice() : Array(configuredShardCount).fill(0);
  const needsRewrite = !!manifest && (!sameLayout || backupShards > 0 || loadedShards < sourceShardCount);

  return {
    pass:LIBRARY_FINGERPRINT_SHARDED_STORE_PASS,
    ok:!!manifest && loadedShards > 0,
    manifest,
    manifestSource:manifestLoaded.source,
    entries,
    buckets,
    shardCount:configuredShardCount,
    shardDirectory,
    manifestPath,
    shardSha256,
    logicalBytesByShard,
    compressedBytesByShard,
    loadedShards,
    backupShards,
    needsRewrite:needsRewrite || (options.sqlite === true && !!manifest),
    sqliteEnabled:options.sqlite === true, sqliteCommitted:false,sqliteWrittenRows:0
  };
}

async function flushShardedFingerprintStore(store, dirtyShards, options = {}) {
  if (!store || (!Array.isArray(store.buckets)&&!(store.sqliteEnabled&&store.liveEntries))) throw new Error('fingerprint sharded store is required');
  const shardCount = store.shardCount;
  const targets = Array.from(dirtyShards || [])
    .map(Number)
    .filter(index => Number.isInteger(index) && index >= 0 && index < shardCount)
    .sort((a, b) => a - b);
  const compressionLevel = bounded(options.compressionLevel, 6, 1, 9);
  const schemaVersion = Math.max(1, Number(options.schemaVersion) || 1);
  const normalizationVersion = Math.max(1, Number(options.normalizationVersion) || 1);
  const updatedAt = Math.max(0, Number(options.updatedAt) || Date.now());
  if(store.sqliteEnabled){
    const full=!store.sqliteCommitted || !options.dirtyKeys;
    // SQLite transactions are synchronous: borrow the authoritative live map,
    // avoiding a second 80k-entry table at startup and full migration flush.
    const records=store.liveEntries||Object.create(null);
    if(!store.liveEntries){
      if(full) for(const bucket of store.buckets)for(const [key,value] of Object.entries(bucket))records[key]=value;
      else for(const key of options.dirtyKeys){const record=store.buckets[shardIndexForKey(key,shardCount)][key];if(record)records[key]=record;}
    }
    const result=sqlite.write(store.shardDirectory,records,full?Object.keys(records):options.dirtyKeys,{schemaVersion,normalizationVersion,updatedAt,shardCount},full);
    store.sqliteCommitted=true;store.manifest=result.manifest;store.sqliteWrittenRows+=result.written;
    return {pass:LIBRARY_FINGERPRINT_SHARDED_STORE_PASS,shardCount,writtenShards:targets.length,writtenLogicalBytes:result.jsonBytes,writtenCompressedBytes:0,logicalBytes:0,compressedBytes:result.bytes,entryCount:result.manifest.entryCount,sqliteWrittenRows:result.written};
  }
  let writtenLogicalBytes = 0;
  let writtenCompressedBytes = 0;

  for (const index of targets) {
    const value = {
      shardSchemaVersion:SHARD_SCHEMA_VERSION,
      schemaVersion,
      normalizationVersion,
      shardCount,
      shardIndex:index,
      updatedAt,
      entries:store.buckets[index]
    };
    const serializedJson = Buffer.from(JSON.stringify(value), 'utf8');
    const result = await atomicWriteCompressedJsonAsync(
      path.join(store.shardDirectory, shardName(index)),
      value,
      {
        level:compressionLevel,
        serializedJson,
        trustedPrimarySha256:store.shardSha256[index]
      }
    );
    store.shardSha256[index] = String(result.primarySha256 || '');
    store.logicalBytesByShard[index] = Math.max(0, Number(result.jsonBytes) || 0);
    store.compressedBytesByShard[index] = Math.max(0, Number(result.compressedBytes) || 0);
    writtenLogicalBytes += Math.max(0, Number(result.jsonBytes) || 0);
    writtenCompressedBytes += Math.max(0, Number(result.compressedBytes) || 0);
  }

  const entryCount = Number.isFinite(Number(options.entryCount))
    ? Math.max(0, Math.floor(Number(options.entryCount)))
    : store.buckets.reduce((sum, bucket) => sum + Object.keys(bucket).length, 0);
  const manifest = {
    pass:LIBRARY_FINGERPRINT_SHARDED_STORE_PASS,
    shardSchemaVersion:SHARD_SCHEMA_VERSION,
    schemaVersion,
    normalizationVersion,
    shardCount,
    updatedAt,
    entryCount,
    logicalBytes:store.logicalBytesByShard.reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0),
    compressedBytes:store.compressedBytesByShard.reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0)
  };
  await atomicWriteJsonAsync(store.manifestPath, manifest);
  store.manifest = manifest;
  return {
    pass:LIBRARY_FINGERPRINT_SHARDED_STORE_PASS,
    shardCount,
    writtenShards:targets.length,
    writtenLogicalBytes,
    writtenCompressedBytes,
    logicalBytes:manifest.logicalBytes,
    compressedBytes:manifest.compressedBytes,
    entryCount
  };
}

module.exports = {
  LIBRARY_FINGERPRINT_SHARDED_STORE_PASS,
  SHARD_SCHEMA_VERSION,
  shardIndexForKey,
  createEmptyBuckets,
  bucketEntries,
  loadShardedFingerprintStore,
  flushShardedFingerprintStore
};
