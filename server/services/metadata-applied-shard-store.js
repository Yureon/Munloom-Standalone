'use strict';

const fs = require('fs');
const sqlite = require('../repositories/metadata-sqlite-shards');
const path = require('path');
const crypto = require('crypto');
const {
  atomicWriteCompressedJsonAsync,
  parseCompressedJsonSync
} = require('../repositories/compressed-json-file-store');

const METADATA_APPLIED_SHARD_V2_PASS = 'v673-metadata-applied-shard-v2-pass';
const METADATA_APPLIED_RESIDENT_BOUND_PASS = 'v851-metadata-applied-resident-bound-pass';
const APPLIED_SHARD_SCHEMA_VERSION = 1;
const APPLIED_MANIFEST_SCHEMA_VERSION = 2;

function fileBytes(filePath) {
  try {
    const stat = fs.lstatSync(filePath);
    return stat.isFile() && !stat.isSymbolicLink() ? Math.max(0, Number(stat.size) || 0) : 0;
  } catch { return 0; }
}

function boundedShardCount(value) {
  const parsed = Number(value);
  const target = Number.isFinite(parsed) ? Math.floor(parsed) : 32;
  return Math.max(8, Math.min(128, target));
}

function shardIndexForId(recordId, shardCount) {
  const digest = crypto.createHash('sha256').update(String(recordId || '')).digest();
  return digest.readUInt32BE(0) % shardCount;
}

function readShardVersion(filePath, expectedRevision, shardIndex) {
  for (const target of [filePath, `${filePath}.bak`]) {
    try {
      if (!fs.existsSync(target)) continue;
      const payload = parseCompressedJsonSync(target);
      if (!payload || payload.schemaVersion !== APPLIED_SHARD_SCHEMA_VERSION || Number(payload.shardIndex) !== shardIndex || !payload.applied || typeof payload.applied !== 'object') continue;
      const revision = Math.max(0, Number(payload.shardRevision) || 0);
      if (revision !== expectedRevision) continue;
      return { payload, revision, source:target === filePath ? 'primary' : 'backup', filePath:target };
    } catch {}
  }
  return null;
}

function createMetadataAppliedShardStore(options = {}) {
  const baseDir = String(options.baseDir || '');
  if (!baseDir) throw new Error('applied shard baseDir is required');
  const shardCount = boundedShardCount(options.shardCount);
  const compressionLevel = Math.max(1, Math.min(9, Number(options.compressionLevel) || 6));
  const writeCompressed = typeof options.writeCompressed === 'function' ? options.writeCompressed : atomicWriteCompressedJsonAsync;
  const maxResidentSynopsisBytes = Math.max(4 * 1024 * 1024, Math.min(128 * 1024 * 1024, Number(options.maxResidentSynopsisBytes) || 24 * 1024 * 1024));
  // null denotes committed SQLite membership, fetched only for a dirty shard.
  // Gzip and uncommitted/full-rewrite shards retain their explicit ID sets.
  const idsByShard = Array.from({ length:shardCount }, () => new Set());
  const dirtyShards = new Set();
  const dirtyIds = Array.from({length:shardCount},()=>new Set());
  let sqliteTokens = Array(shardCount).fill('');
  let sqliteEnabled = options.sqlite === true;
  let sqliteSerializedRecords = 0;
  const dirtyVersions = Array.from({ length:shardCount }, () => 0);
  const shardRevisions = Array.from({ length:shardCount }, () => 0);
  const trustedSha256 = Array.from({ length:shardCount }, () => '');
  const compression = Array.from({ length:shardCount }, () => ({ jsonBytes:0, compressedBytes:0, ratio:0, level:compressionLevel }));
  let migrationNeeded = false;
  let loadWarnings = [];
  const synopsisCache = new Map();
  let residentSynopsisBytes = 0;
  let synopsisCacheHits = 0;
  let synopsisLazyLoads = 0;
  let synopsisShardLoads = 0;
  let synopsisEvictions = 0;

  function synopsisBytes(value) { return Math.max(0, String(value || '').length * 2); }
  function dropSynopsisCache(recordId) {
    const key = String(recordId || '');
    const current = synopsisCache.get(key);
    if (!current) return;
    synopsisCache.delete(key);
    residentSynopsisBytes = Math.max(0, residentSynopsisBytes - current.bytes);
  }
  function cacheSynopsis(recordId, value) {
    const key = String(recordId || '');
    const text = String(value || '');
    if (!key || !text) { dropSynopsisCache(key); return text; }
    const bytes = synopsisBytes(text);
    dropSynopsisCache(key);
    if (bytes > maxResidentSynopsisBytes) return text;
    synopsisCache.set(key, { value:text, bytes });
    residentSynopsisBytes += bytes;
    while (residentSynopsisBytes > maxResidentSynopsisBytes && synopsisCache.size) {
      const oldestKey = synopsisCache.keys().next().value;
      const oldest = synopsisCache.get(oldestKey);
      synopsisCache.delete(oldestKey);
      residentSynopsisBytes = Math.max(0, residentSynopsisBytes - Math.max(0, Number(oldest && oldest.bytes) || 0));
      synopsisEvictions += 1;
    }
    return text;
  }
  function cachedSynopsis(recordId) {
    const key = String(recordId || '');
    const current = synopsisCache.get(key);
    if (!current) return null;
    synopsisCache.delete(key);
    synopsisCache.set(key, current);
    synopsisCacheHits += 1;
    return current.value;
  }

  function readCommitted(index, revision, preloaded, maxBytes) {
    const token=sqliteTokens[index];
    if(token) {
      const records=sqlite.readSnapshot(baseDir,token,index,revision,maxBytes);
      return {payload:{applied:records},source:'sqlite',filePath:sqlite.filename(baseDir)};
    }
    return readShardVersion(shardPath(index),revision,index,preloaded,maxBytes);
  }

  function adoptManifest(manifest) {
    sqliteTokens=sqlite.tokensFor(manifest,shardCount);
    if(sqliteTokens.some(Boolean)) sqliteEnabled=true; // never downgrade a committed DB manifest
  }

  function shardPath(index) {
    return path.join(baseDir, `shard-${String(index).padStart(2, '0')}.json.gz`);
  }

  function loadSynopsisFromShard(recordId) {
    const key = String(recordId || '');
    if (!key) return '';
    const index = shardIndexForId(key, shardCount);
    const expectedRevision = Math.max(0, Number(shardRevisions[index]) || 0);
    if (!expectedRevision) return '';
    if(sqliteTokens[index]) {
      const record=sqlite.readRecord(baseDir,sqliteTokens[index],index,expectedRevision,key);
      synopsisLazyLoads+=1;
      return cacheSynopsis(key,record?.data?.synopsis || '');
    }
    const loaded = readCommitted(index, expectedRevision);
    if (!loaded) return '';
    synopsisShardLoads += 1;
    let selected = '';
    for (const [id, record] of Object.entries(loaded.payload.applied || {})) {
      const synopsis = record && record.data && typeof record.data.synopsis === 'string' ? record.data.synopsis : '';
      if (synopsis) cacheSynopsis(id, synopsis);
      if (id === key) selected = synopsis;
    }
    synopsisLazyLoads += 1;
    return selected;
  }

  function resolveSynopsis(recordId) {
    const cached = cachedSynopsis(recordId);
    if (cached !== null) return cached;
    return loadSynopsisFromShard(recordId);
  }

  function compactAppliedRecord(recordId, record, owned = false, warmSynopsis = true) {
    if (!record || typeof record !== 'object') return record;
    const sourceData = record.data && typeof record.data === 'object' ? record.data : null;
    if (!sourceData) return record;
    const synopsis=sourceData.synopsis;
    if (typeof synopsis !== 'string' || !synopsis) return record;
    const key = String(recordId || record.id || '');
    if (!key) return record;
    if (warmSynopsis) cacheSynopsis(key, synopsis);
    const data = owned ? sourceData : { ...sourceData };
    delete data.synopsis;
    Object.defineProperty(data, 'synopsis', {
      enumerable:true,
      configurable:true,
      get() { return resolveSynopsis(key); },
      set(value) {
        const text = String(value || '');
        cacheSynopsis(key, text);
        Object.defineProperty(data, 'synopsis', { value:text, writable:true, enumerable:true, configurable:true });
      }
    });
    const compact = owned ? record : { ...record, data };
    Object.defineProperty(compact, '__appliedResidentCompact', { value:true, enumerable:false, configurable:true });
    return compact;
  }

  function indexApplied(applied) {
    for (let i=0;i<shardCount;i++) idsByShard[i]=new Set();
    for (const recordId of Object.keys(applied || {})) idsByShard[shardIndexForId(recordId, shardCount)].add(recordId);
  }

  function markRecord(recordId) {
    const id = String(recordId || '');
    if (!id) return;
    const index = shardIndexForId(id, shardCount);
    idsByShard[index]?.add(id);
    dirtyVersions[index] += 1;
    dirtyIds[index].add(id);
    dirtyShards.add(index);
  }

  function markRecords(recordIds) {
    for (const recordId of Array.isArray(recordIds) ? recordIds : [recordIds]) markRecord(recordId);
  }

  function markAll(applied) {
    indexApplied(applied);
    for (let index = 0; index < shardCount; index += 1) {
      dirtyVersions[index] += 1;
      dirtyShards.add(index);
    }
    migrationNeeded = true;
  }

  function initializeEmpty() {
    indexApplied({});
    dirtyShards.clear();
    sqliteTokens.fill('');
    for(const ids of dirtyIds) ids.clear();
    synopsisCache.clear();
    residentSynopsisBytes = 0;
    for (let index = 0; index < shardCount; index += 1) {
      dirtyVersions[index] = 0;
      shardRevisions[index] = 0;
      trustedSha256[index] = '';
      compression[index] = { jsonBytes:0, compressedBytes:0, ratio:0, level:compressionLevel };
    }
    migrationNeeded = false;
    loadWarnings = [];
    return { applied:{}, source:'empty', migrationNeeded:false, warnings:[] };
  }

  function isManifest(value) {
    if(value?.sqliteTokens!==undefined && Number(value.shardCount)!==shardCount)throw Error('Cannot change committed metadata SQLite shard count');
    return !!(value && value.schemaVersion === APPLIED_MANIFEST_SCHEMA_VERSION && value.pass === METADATA_APPLIED_SHARD_V2_PASS && Number(value.shardCount) === shardCount && Array.isArray(value.revisions));
  }

  function load(manifest, fallbackApplied = {}) {
    synopsisCache.clear();
    residentSynopsisBytes = 0;
    adoptManifest(manifest);
    if (!isManifest(manifest)) {
      const applied = fallbackApplied && typeof fallbackApplied === 'object' ? fallbackApplied : {};
      markAll(applied);
      return { applied, source:'legacy-applied-store', migrationNeeded:true, warnings:[] };
    }
    const applied = {};
    for (let i=0;i<shardCount;i++) idsByShard[i]=new Set();
    loadWarnings = [];
    // Fully committed SQLite shards support exact point lookup. Avoid
    // warming the LRU at startup; mixed migration keeps old behavior.
    const coldSqliteSynopsis = sqliteTokens.some(Boolean) && !sqliteTokens.some((token,i)=>!token && Number(manifest.revisions[i])>0);
    const sqliteBytes = sqliteTokens.some(Boolean) ? fileBytes(sqlite.filename(baseDir)) : 0;
    for (let index = 0; index < shardCount; index += 1) {
      const expectedRevision = Math.max(0, Number(manifest.revisions[index]) || 0);
      shardRevisions[index] = expectedRevision;
      if(sqliteTokens[index]) {
        // Compact at the row boundary: do not materialize an entire parsed
        // shard, then allocate Object.entries and a second applied map.
        // Committed rows keep lazy accessors without startup cache churn.
        sqlite.visitSnapshot(baseDir,sqliteTokens[index],index,expectedRevision,(recordId,record)=>{
          applied[recordId]=compactAppliedRecord(recordId,record,true,!coldSqliteSynopsis);
        });
        idsByShard[index]=null;
        compression[index]={jsonBytes:0,compressedBytes:sqliteBytes,ratio:0,level:compressionLevel};
        continue;
      }
      const loaded = readCommitted(index, expectedRevision);
      if (!loaded && expectedRevision === 0) continue;
      if (!loaded) {
        const error = Object.assign(new Error(`metadata applied shard ${index} revision ${expectedRevision} is unavailable`), {
          code:'METADATA_APPLIED_SHARD_REVISION_MISSING',
          shardIndex:index,
          expectedRevision
        });
        loadWarnings.push(error.message);
        dirtyShards.add(index);
        throw error;
      }
      for (const [recordId, record] of Object.entries(loaded.payload.applied || {})) {
        applied[recordId] = compactAppliedRecord(recordId, record, true);
        idsByShard[index].add(recordId);
      }
      compression[index] = {
        jsonBytes:Math.max(0, Number(loaded.payload.jsonBytes) || 0),
        compressedBytes:fileBytes(loaded.filePath),
        ratio:0,
        level:compressionLevel
      };
    }
    migrationNeeded = sqliteEnabled && sqliteTokens.some((t,i)=>!t && shardRevisions[i]>0);
    if(migrationNeeded) markAll(applied);
    return { applied, source:'applied-shards-v2', migrationNeeded, warnings:loadWarnings.slice() };
  }

  function manifest(appliedRevision, stateRevision) {
    return {
      schemaVersion:APPLIED_MANIFEST_SCHEMA_VERSION,
      pass:METADATA_APPLIED_SHARD_V2_PASS,
      shardCount,
      appliedRevision:Math.max(0, Number(appliedRevision) || 0),
      stateRevision:Math.max(0, Number(stateRevision) || 0),
      revisions:shardRevisions.slice(),
      ...(sqliteTokens.some(Boolean)?{sqliteTokens:sqliteTokens.slice()}: {})
    };
  }

  async function flush(applied, appliedRevision, stateRevision, options = {}) {
    const forceAll = options.forceAll === true || migrationNeeded;
    if (forceAll) markAll(applied);
    const revision = Math.max(0, Number(appliedRevision) || 0);
    const stateRev = Math.max(0, Number(stateRevision) || 0);
    const targets = Array.from(dirtyShards).sort((a, b) => a - b).map(index => {
      const dirtyVersion = dirtyVersions[index];
      const shardApplied = {};
      const sourceRecords = new Map();
      const removedIds = [];
      const ids = idsByShard[index] ?? sqlite.readSnapshotIds(baseDir,sqliteTokens[index],index,shardRevisions[index]);
      // Committed membership precedes new records, as in the old resident Set.
      for (const id of dirtyIds[index]) ids.add(id);
      for (const recordId of ids) {
        const record = applied && applied[recordId];
        if (record) { shardApplied[recordId] = record; sourceRecords.set(recordId, record); }
        else { ids.delete(recordId); removedIds.push(recordId); }
      }
      const payload = {
        schemaVersion:APPLIED_SHARD_SCHEMA_VERSION,
        pass:METADATA_APPLIED_SHARD_V2_PASS,
        shardIndex:index,
        shardRevision:revision,
        appliedRevision:revision,
        stateRevision:stateRev,
        applied:shardApplied
      };
      return { index, dirtyVersion, payload, sourceRecords, removedIds, changedIds:new Set(dirtyIds[index]), serializedJson:sqliteEnabled?null:Buffer.from(JSON.stringify(payload), 'utf8') };
    });
    for (const target of targets) {
      const result = sqliteEnabled ? sqlite.writeSnapshot(baseDir,target.index,revision,target.payload.applied,sqliteTokens[target.index],shardRevisions[target.index],forceAll?null:target.changedIds) : await writeCompressed(shardPath(target.index), target.payload, {
        level:compressionLevel,
        serializedJson:target.serializedJson,
        trustedPrimarySha256:trustedSha256[target.index]
      });
      if(result.token){sqliteTokens[target.index]=result.token;sqliteSerializedRecords+=result.serializedRecords;}
      trustedSha256[target.index] = String(result && result.primarySha256 || '');
      compression[target.index] = result || compression[target.index];
      shardRevisions[target.index] = revision;
      if (dirtyVersions[target.index] === target.dirtyVersion) {
        dirtyShards.delete(target.index);
        dirtyIds[target.index].clear();
        for (const [recordId, sourceRecord] of target.sourceRecords) {
          if (applied && applied[recordId] === sourceRecord) {
            // Unchanged SQLite delta members retain the same synopsis. Their
            // existing getter resolves the newly committed shard token too.
            // Do not hydrate and replace them merely because a neighbor changed.
            if (sqliteEnabled && !forceAll && !target.changedIds.has(recordId)
              && sourceRecord.__appliedResidentCompact === true
              && Object.getOwnPropertyDescriptor(sourceRecord.data || {}, 'synopsis')?.get) continue;
            applied[recordId] = compactAppliedRecord(recordId, sourceRecord);
          }
        }
        for (const recordId of target.removedIds) dropSynopsisCache(recordId);
        if(sqliteTokens[target.index]) idsByShard[target.index]=null;
      }
    }
    migrationNeeded = false;
    return manifest(revision, stateRev);
  }

  function getStats() {
    let compressedBytes = 0;
    let backupBytes = 0;
    let logicalBytes = 0;
    for (let index = 0; index < shardCount; index += 1) {
      compressedBytes += fileBytes(shardPath(index));
      backupBytes += fileBytes(`${shardPath(index)}.bak`);
      logicalBytes += Math.max(0, Number(compression[index] && compression[index].jsonBytes) || 0);
    }
    return {
      pass:METADATA_APPLIED_SHARD_V2_PASS,
      baseDir:path.basename(baseDir),
      shardCount,
      dirtyShards:dirtyShards.size,
      sqliteEnabled, sqliteBytes:fileBytes(sqlite.filename(baseDir)), sqliteSerializedRecords,
      migrationNeeded,
      membershipPolicy:"v1211-applied-sqlite-membership-on-demand",
      residentMembershipIds:idsByShard.reduce((n,ids)=>n+(ids?.size||0),0),
      deferredMembershipShards:idsByShard.filter(ids=>ids===null).length,
      compressedBytes,
      backupBytes,
      logicalBytes,
      residentBoundPass:METADATA_APPLIED_RESIDENT_BOUND_PASS,
      residentSynopsisCount:synopsisCache.size,
      residentSynopsisBytes,
      residentSynopsisByteLimit:maxResidentSynopsisBytes,
      synopsisCacheHits,
      synopsisLazyLoads,
      synopsisShardLoads,
      synopsisEvictions,
      warnings:loadWarnings.slice(0, 20),
      revisions:shardRevisions.slice()
    };
  }

  return {
    load,
    flush,
    manifest,
    isManifest,
    markRecord,
    markRecords,
    markAll,
    initializeEmpty,
    indexApplied,
    getStats,
    shardIndexForId:recordId => shardIndexForId(recordId, shardCount),
    pass:METADATA_APPLIED_SHARD_V2_PASS
  };
}

module.exports = {
  METADATA_APPLIED_SHARD_V2_PASS,
  METADATA_APPLIED_RESIDENT_BOUND_PASS,
  APPLIED_MANIFEST_SCHEMA_VERSION,
  createMetadataAppliedShardStore,
  shardIndexForId
};
