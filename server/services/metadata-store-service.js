const { createMetadataStoreDiagnostics } = require('./metadata-store-diagnostics');
const {assertMetadataWriteAuthority} = require('./metadata-write-authority');
const { createMetadataWorkCollectionState } = require('./metadata-work-collection-state');
const path = require('path');
const fs = require('node:fs');
const sqliteShards = require('../repositories/metadata-sqlite-shards');
const {parseCompressedJsonSync} = require('../repositories/compressed-json-file-store');
const { loadJsonWithBackup, durableRemoveAsync, atomicWriteFileAsync } = require('../repositories/json-file-store');
const { loadCompressedJsonWithBackup, atomicWriteCompressedJsonAsync, COMPRESSED_JSON_STORE_PASS } = require('../repositories/compressed-json-file-store');
require('./metadata-search-terms');
const { METADATA_TITLE_NORMALIZATION_SETTINGS_PASS, normalizeTitleNormalizationSettings, cleanProviderCandidateTitle, extractProviderCandidateTitleBadges } = require('./metadata-title-normalization');
const { createMetadataCandidateShardStore, createBoundedCandidateSelector, METADATA_CANDIDATE_SHARD_PASS } = require('./metadata-candidate-shard-store');
const { createMetadataAppliedShardStore, METADATA_APPLIED_SHARD_V2_PASS, METADATA_APPLIED_RESIDENT_BOUND_PASS } = require('./metadata-applied-shard-store');
const { createMetadataCandidateMaintenanceManager, METADATA_CANDIDATE_MAINTENANCE_MANAGER_PASS } = require('./metadata-candidate-maintenance-manager');
const { createMetadataProviderSettingsManager, METADATA_PROVIDER_SETTINGS_MANAGER_PASS } = require('./metadata-provider-settings-manager');
const { createMetadataAppliedRecordManager, METADATA_APPLIED_RECORD_MANAGER_PASS, V677_METADATA_APPLIED_PROVENANCE_PASS } = require('./metadata-applied-record-manager');
const { createMetadataCandidateRecordManager, METADATA_CANDIDATE_RECORD_MANAGER_PASS } = require('./metadata-candidate-record-manager');
const { createMetadataVariantInheritanceManager } = require('./metadata-variant-inheritance-manager');

const METADATA_STORE_PASS = 'v576-metadata-store-pass';
const METADATA_STORE_ASYNC_PERSISTENCE_PASS = 'v592-metadata-store-async-persistence-pass';
const METADATA_COLLECTED_CANDIDATE_RETENTION_PASS = 'v614-metadata-collected-candidate-retention-pass';
const METADATA_CANDIDATE_DEDUP_PASS = 'v615-metadata-candidate-dedup-pass';
const METADATA_MANUAL_EDIT_PASS = 'v630-metadata-manual-edit-pass';
const METADATA_CANDIDATE_DELETE_PASS = 'v630-metadata-candidate-delete-pass';
const METADATA_EQUIVALENT_GROUP_PASS = 'v638-metadata-equivalent-group-pass';
const METADATA_COMPRESSED_STORE_PASS = 'v642-metadata-compressed-store-pass';
const METADATA_CANDIDATE_MAINTENANCE_PASS = 'v642-metadata-candidate-maintenance-pass';
const METADATA_PROVIDER_SETTINGS_PASS = 'v643-metadata-provider-settings-pass';
const METADATA_PRESENTATION_REVISION_PASS = 'v646-metadata-presentation-revision-pass';
const METADATA_SINGLE_SERIALIZE_WRITE_PASS = 'v646-metadata-single-serialize-write-pass';
const METADATA_STARTUP_COMPACTION_PASS = 'v646-metadata-startup-compaction-once-pass';
const METADATA_APPLIED_SHARD_PASS = 'v648-metadata-applied-shard-pass';
const METADATA_CANDIDATE_COMPACTION_VERSION = 2;
const METADATA_UNION_FIND_COMPACTION_PASS = 'v671-metadata-union-find-compaction-pass';
const METADATA_CLEANUP_BACKGROUND_PLAN_PASS = 'v671-metadata-cleanup-background-plan-pass';
const METADATA_INCREMENTAL_INDEX_PASS = 'v672-metadata-incremental-index-pass';
const METADATA_APPLIED_INCREMENTAL_INDEX_PASS = 'v673-metadata-applied-incremental-index-pass';
const V675_METADATA_COMPACT_INDEX_PASS = 'v675-metadata-compact-index-pass';
const V675_METADATA_STARTUP_BOUND_PASS = 'v675-metadata-startup-bound-pass';
const V676_METADATA_BOUNDED_SHARD_LOAD_PASS = 'v676-metadata-bounded-shard-load-pass';
const V677_METADATA_HARD_RESIDENT_BOUND_PASS = 'v677-metadata-hard-resident-bound-pass';
const V677_METADATA_INCREMENTAL_EVICTION_PASS = 'v677-metadata-incremental-eviction-pass';
const V687_METADATA_FIELD_COMPOSITION_PASS = 'v687-metadata-field-composition-store-pass';
const { createMetadataSourceBindingManager } = require('./metadata-source-binding-manager');
const { METADATA_FIELDS, nowIso, id, normalizeText, normalizeList, aliasList, normalizeWorkKey, sanitizeExtracted, candidateRecency, boundedInteger, fileBytesSync, availableMetadataFields, selectMetadataFields, metadataContentFingerprint, metadataEquivalenceFingerprint, candidateContentKey, candidateIdentityPairs, candidateIdentityTokens } = require('./metadata-store-record-utils');

function createMetadataStoreService(options = {}) {
  const storePath = options.storePath;
  const compressedStorePath = String(options.compressedStorePath || `${storePath}.gz`);
  const appliedStorePath = String(options.appliedStorePath || path.join(path.dirname(compressedStorePath), 'work-metadata-applied.json.gz'));
  const logger = options.logger || console;
  const compressionLevel = boundedInteger(options.compressionLevel, 6, 1, 9);
  const writeCompressed = typeof options.writeCompressed === 'function' ? options.writeCompressed : atomicWriteCompressedJsonAsync;
  const removeLegacy = typeof options.removeLegacy === 'function' ? options.removeLegacy : durableRemoveAsync;
  const candidateShardDir=String(options.candidateShardDir || path.join(path.dirname(compressedStorePath), 'metadata-candidate-shards'));
  const appliedShardDir=String(options.appliedShardDir || path.join(path.dirname(compressedStorePath), 'metadata-applied-shards'));
  const candidateShardStore = createMetadataCandidateShardStore({
    baseDir:candidateShardDir,
    shardCount:Number(options.candidateShardCount) || 32,
    compressionLevel,
    writeCompressed,
    sqlite:options.sqlite === true || (options.sqlite !== false && !options.writeCompressed && process.env.METADATA_SQLITE_SHARDS !== '0'),
    logger
  });
  const appliedShardStore = createMetadataAppliedShardStore({
    baseDir:appliedShardDir,
    shardCount:Number(options.appliedShardCount) || 32,
    compressionLevel,
    writeCompressed,
    sqlite:options.sqlite === true || (options.sqlite !== false && !options.writeCompressed && process.env.METADATA_SQLITE_SHARDS !== '0'),
    maxResidentSynopsisBytes:Number(options.maxAppliedResidentSynopsisBytes) || 24 * 1024 * 1024,
    logger
  });
  let state = { schemaVersion:1, revision:0, revisions:{ applied:0, candidates:0, settings:0, collection:0 }, collectionFailures:{}, maintenance:{ candidateCompactionVersion:0 }, settings:{ providers:{}, providerDefinitions:{} }, candidates:{}, applied:{} };
  const maxCandidates = Math.max(1000, Math.min(500000, Number(options.maxCandidates) || 20000));
  const maxCandidatesPerWork = Math.max(5, Math.min(100, Number(options.maxCandidatesPerWork) || 30));
  const maxCandidateResidentBytes = Math.max(8 * 1024 * 1024, Math.min(256 * 1024 * 1024, Number(options.maxCandidateResidentBytes) || 48 * 1024 * 1024));
  let loadedFromLegacy = false;
  let loadedSource = 'fallback';
  let appliedLoadedSource = 'fallback';
  let appliedStorageMode = 'none';
  let candidateLoadSource = 'fallback';
  let candidateLoadSeen = 0;
  let candidateLoadRemoved = 0;
  const startupStartedAt = process.hrtime.bigint();
  let startupCandidateLoadMs = 0;
  let startupCandidateIpcOutputBytes=0,startupCandidateIpcParseMs=0;
  let startupTotalMs = 0;
  let startupAsync = false;
  let lastCompression = { jsonBytes:0, compressedBytes:fileBytesSync(compressedStorePath), ratio:0, level:compressionLevel };
  let lastAppliedCompression = { jsonBytes:0, compressedBytes:fileBytesSync(appliedStorePath), ratio:0, level:compressionLevel };
  let trustedPrimarySha256 = '';
  let trustedAppliedPrimarySha256 = '';
  let hasAppliedShard = false;
  let appliedShardRepairNeeded = false;
  let candidateRecordManager = null;
  let mainDirty = false;
  let appliedDirty = false;
  let candidateDirty = false;
  let writing = null;
  let generation = 0;
  let persistedMainGeneration = 0;
  let persistedAppliedGeneration = 0;
  let persistedCandidateGeneration = 0;
  let closed = false;
  const initializationAbort = new AbortController();
  let durableMutationTail = Promise.resolve();
  let candidateMaintenanceManager = null;
  let providerSettingsManager = null;
  let appliedRecordManager = null;
  const persistenceMetrics = {
    mutations:0,
    writes:0,
    coalescedMutations:0,
    lastWriteAt:0,
    lastWriteError:'',
    lastWriteErrorAt:0,
    flushes:0,
    flushFailures:0,
    totalFlushMs:0,
    lastFlushMs:0,
    lastFlushTargets:[]
  };


  function getIndexIds(map, key) {
    const value = map.get(String(key || ''));
    if (!value) return [];
    return Array.isArray(value) ? value : [value];
  }
  function addIndexId(map, key, idValue) {
    const normalizedKey = String(key || '');
    const normalizedId = String(idValue || '');
    if (!normalizedKey || !normalizedId) return;
    const current = map.get(normalizedKey);
    if (!current) { map.set(normalizedKey, normalizedId); return; }
    if (Array.isArray(current)) { if (!current.includes(normalizedId)) current.push(normalizedId); return; }
    if (current !== normalizedId) map.set(normalizedKey, [current, normalizedId]);
  }
  function setCandidateRecord(record) { return candidateRecordManager.setRecord(record); }
  function deleteCandidateRecord(candidateId) { return candidateRecordManager.deleteRecord(candidateId); }
  function rebuildAppliedIndexes() { return appliedRecordManager.rebuildIndexes(); }
  function appliedCandidateReferenceIds(record) { return appliedRecordManager.candidateReferenceIds(record); }
  function isProtectedCandidateId(candidateId) { return appliedRecordManager.isProtectedCandidateId(candidateId); }
  function protectedCandidateIds() { return appliedRecordManager.protectedCandidateIds(); }
  function compactCandidateProvenance(candidate, fallback = {}) { return appliedRecordManager.compactCandidateProvenance(candidate, fallback); }
  function ensureAppliedProvenanceSnapshots() {
    const changed = appliedRecordManager.ensureProvenanceSnapshots();
    if (changed) {
      appliedDirty = true;
      appliedShardStore.markAll(state.applied);
    }
    return changed;
  }
  function snapshotAppliedRecordsForCandidateIds(candidateIds) { return appliedRecordManager.snapshotRecordsForCandidateIds(candidateIds); }
  function getAppliedPresentationChangesSince(revision) { return appliedRecordManager.getPresentationChangesSince(revision); }
  function setAppliedRecord(recordId, record) { return appliedRecordManager.setRecord(recordId, record); }
  function deleteAppliedRecord(recordId) { return appliedRecordManager.deleteRecord(recordId); }
  function rebuildCoverAccessIndex() { return candidateRecordManager.rebuildCoverAccessIndex(); }
  function rebuildCandidateIndexes() { return candidateRecordManager.rebuildIndexes(); }
  function rebuildIndexes() {
    rebuildAppliedIndexes();
    rebuildCandidateIndexes();
    rebuildCoverAccessIndex();
  }

  function selectStartupCandidateKeepSet() {
    const selector = createBoundedCandidateSelector({
      maxCandidates,
      maxCandidatesPerWork,
      maxCandidateResidentBytes,
      protectedIds:protectedCandidateIds()
    });
    for (const candidate of Object.values(state.candidates || {})) selector.consider(candidate);
    return new Set(Object.keys(selector.result().candidates));
  }

  function pruneLoadedCandidatesBeforeIndexes() {
    const kept = selectStartupCandidateKeepSet();
    const removed = [];
    for (const candidateId of Object.keys(state.candidates || {})) {
      if (kept.has(candidateId)) continue;
      delete state.candidates[candidateId];
      removed.push(candidateId);
    }
    if (removed.length) candidateRecordManager.markCoverAccessDirty();
    return removed;
  }

  function compactDuplicateCandidates() {
    const candidates = Object.values(state.candidates || {}).filter(Boolean);
    const appliedRefsByCandidateId = new Map();
    for (const [recordId, record] of Object.entries(state.applied || {})) {
      for (const candidateId of appliedCandidateReferenceIds(record)) addIndexId(appliedRefsByCandidateId, candidateId, recordId);
    }
    const appliedCandidateIds = new Set(appliedRefsByCandidateId.keys());
    let changed = 0;
    const groups = new Map();
    for (const candidate of candidates) {
      const fingerprint = metadataContentFingerprint(candidate.data || {});
      const key = candidateContentKey(candidate.providerId, fingerprint);
      const list = groups.get(key) || [];
      list.push(candidate);
      groups.set(key, list);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const parent = group.map((_candidate, index) => index);
      const rank = group.map(() => 0);
      const find = (index) => {
        let root = index;
        while (parent[root] !== root) root = parent[root];
        while (parent[index] !== index) { const next = parent[index]; parent[index] = root; index = next; }
        return root;
      };
      const union = (left, right) => {
        let a = find(left); let b = find(right);
        if (a === b) return;
        if (rank[a] < rank[b]) [a, b] = [b, a];
        parent[b] = a;
        if (rank[a] === rank[b]) rank[a] += 1;
      };
      const tokenOwner = new Map();
      group.forEach((candidate, index) => {
        const tokens = [];
        if (candidate.novelId) tokens.push(`novel:${String(candidate.novelId)}`);
        if (candidate.workKey) tokens.push(`work:${String(candidate.workKey)}`);
        for (const alias of Array.isArray(candidate.aliases) ? candidate.aliases : []) tokens.push(`alias:${String(alias)}`);
        for (const token of new Set(tokens)) {
          if (tokenOwner.has(token)) union(index, tokenOwner.get(token));
          else tokenOwner.set(token, index);
        }
      });
      const clusters = new Map();
      group.forEach((candidate, index) => {
        const root = find(index);
        const list = clusters.get(root) || [];
        list.push(candidate);
        clusters.set(root, list);
      });
      for (const cluster of clusters.values()) {
        if (cluster.length < 2) continue;
        cluster.sort((a,b) => {
          const protectedDelta = Number(appliedCandidateIds.has(b.id)) - Number(appliedCandidateIds.has(a.id));
          return protectedDelta || candidateRecency(b).localeCompare(candidateRecency(a)) || String(b.id || '').localeCompare(String(a.id || ''));
        });
        const keeper = cluster[0];
        const newest = cluster.slice().sort((a,b) => candidateRecency(b).localeCompare(candidateRecency(a)))[0] || keeper;
        keeper.aliases = Array.from(new Set(cluster.flatMap(candidate => Array.isArray(candidate.aliases) ? candidate.aliases.map(String) : []))).slice(0, 512);
        keeper.matchScore = Math.max(...cluster.map(candidate => Number(candidate.matchScore) || 0));
        keeper.direct = cluster.some(candidate => !!candidate.direct);
        keeper.createdAt = cluster.map(candidate => String(candidate.createdAt || '')).filter(Boolean).sort()[0] || keeper.createdAt;
        keeper.updatedAt = cluster.map(candidate => candidateRecency(candidate)).filter(Boolean).sort().reverse()[0] || keeper.updatedAt;
        keeper.jobId = String(newest.jobId || keeper.jobId || '');
        keeper.query = String(newest.query || keeper.query || '');
        keeper.sourceTitleBadges = Array.from(new Set(Array.isArray(newest.sourceTitleBadges) ? newest.sourceTitleBadges.map(item => normalizeText(item, 40).normalize('NFKC').toLocaleLowerCase('ko-KR')).filter(Boolean) : [])).slice(0, 12);
        keeper.sourceUrl = String(newest.sourceUrl || keeper.sourceUrl || '');
        keeper.remoteId = String(newest.remoteId || keeper.remoteId || '');
        keeper.sourceIdentityPairs = Array.from(new Map(cluster.flatMap(candidate => candidateIdentityPairs(candidate)).map(pair => [`${pair.remoteId}|${pair.sourceUrl}`, pair])).values()).slice(0, 32);
        keeper.sourceIdentities = candidateIdentityTokens(keeper);
        keeper.data = {
          ...(newest.data || keeper.data || {}),
          coverAssetId:String((newest.data && newest.data.coverAssetId) || (keeper.data && keeper.data.coverAssetId) || cluster.map(candidate => candidate.data && candidate.data.coverAssetId).find(Boolean) || ''),
          coverUrl:String((newest.data && newest.data.coverUrl) || (keeper.data && keeper.data.coverUrl) || cluster.map(candidate => candidate.data && candidate.data.coverUrl).find(Boolean) || '')
        };
        state.candidates[keeper.id] = keeper;
        for (const duplicate of cluster.slice(1)) {
          for (const recordId of getIndexIds(appliedRefsByCandidateId, String(duplicate.id))) {
            const applied = state.applied[recordId];
            if (!applied) continue;
            if (String(applied && applied.candidateId || '') === String(duplicate.id)) applied.candidateId = keeper.id;
            if (String(applied && applied.coverCandidateId || '') === String(duplicate.id)) applied.coverCandidateId = keeper.id;
            addIndexId(appliedRefsByCandidateId, keeper.id, recordId);
          }
          appliedRefsByCandidateId.delete(String(duplicate.id));
          delete state.candidates[duplicate.id];
          changed += 1;
        }
      }
    }
    return changed;
  }

  function *loadFlow() {
    const compressed = loadCompressedJsonWithBackup(compressedStorePath, null);
    const legacy = compressed && compressed.ok ? null : loadJsonWithBackup(storePath, null);
    const loaded = compressed && compressed.ok ? compressed : legacy;
    const parsed = loaded && loaded.ok ? loaded.data : null;
    if (parsed && parsed.schemaVersion === 1) {
      const legacyRevision = Math.max(0, Number(parsed.revision) || 0);
      state = {
        ...state,
        ...parsed,
        revisions:{
          applied:Math.max(0, Number(parsed.revisions && parsed.revisions.applied) || legacyRevision),
          candidates:Math.max(0, Number(parsed.revisions && parsed.revisions.candidates) || legacyRevision),
          settings:Math.max(0, Number(parsed.revisions && parsed.revisions.settings) || legacyRevision),
          collection:Math.max(0, Number(parsed.revisions && parsed.revisions.collection) || 0)
        },
        maintenance:parsed.maintenance && typeof parsed.maintenance === 'object' ? parsed.maintenance : { candidateCompactionVersion:0 },
        settings:{
          ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
          providers:parsed.settings && parsed.settings.providers && typeof parsed.settings.providers === 'object' ? parsed.settings.providers : {},
          providerDefinitions:parsed.settings && parsed.settings.providerDefinitions && typeof parsed.settings.providerDefinitions === 'object' ? parsed.settings.providerDefinitions : {}
        },
        candidates:parsed.candidates || {},
        applied:parsed.applied || {}
      };
    }
    if (compressed && compressed.ok) {
      lastCompression = { jsonBytes:Math.max(0, Number(compressed.jsonBytes) || 0), compressedBytes:Math.max(0, Number(compressed.compressedBytes) || fileBytesSync(compressedStorePath)), ratio:Number(compressed.jsonBytes) ? Number(compressed.compressedBytes || 0) / Number(compressed.jsonBytes) : 0, level:compressionLevel };
      trustedPrimarySha256 = compressed.source === 'primary' ? String(compressed.compressedSha256 || '') : '';
    }
    else if (legacy && legacy.ok) lastCompression = { jsonBytes:fileBytesSync(legacy.path || storePath), compressedBytes:0, ratio:0, level:compressionLevel };

    const legacyCandidates = state.candidates && typeof state.candidates === 'object' ? state.candidates : {};
    const hasCandidateManifest = candidateShardStore.isManifest(state.candidateShards);
    const hasLegacyCandidates = Object.keys(legacyCandidates).length > 0;
    // Applied metadata is loaded before candidate shards so applied candidate
    // references can be protected while the normal sharded path performs a
    // bounded, one-shard-at-a-time startup load.
    state.candidates = {};

    const mainStateRevision = Math.max(0, Number(state.revision) || 0);
    const mainAppliedRevision = Math.max(0, Number(state.revisions && state.revisions.applied) || 0);
    const mainAppliedManifest = appliedShardStore.isManifest(state.appliedShards) ? state.appliedShards : null;
    const externalApplied = loadCompressedJsonWithBackup(appliedStorePath, null);
    const externalPayload = externalApplied && externalApplied.ok ? externalApplied.data : null;
    if (externalApplied && externalApplied.ok) {
      lastAppliedCompression = {
        jsonBytes:Math.max(0, Number(externalApplied.jsonBytes) || 0),
        compressedBytes:Math.max(0, Number(externalApplied.compressedBytes) || fileBytesSync(appliedStorePath)),
        ratio:Number(externalApplied.jsonBytes) ? Number(externalApplied.compressedBytes || 0) / Number(externalApplied.jsonBytes) : 0,
        level:compressionLevel
      };
      trustedAppliedPrimarySha256 = externalApplied.source === 'primary' ? String(externalApplied.compressedSha256 || '') : '';
    }

    const externalAppliedManifest = appliedShardStore.isManifest(externalPayload) ? externalPayload : null;
    if (mainAppliedManifest || externalAppliedManifest) {
      const mainManifestRevision = Math.max(0, Number(mainAppliedManifest && mainAppliedManifest.appliedRevision) || mainAppliedRevision);
      const externalManifestRevision = Math.max(0, Number(externalAppliedManifest && externalAppliedManifest.appliedRevision) || 0);
      const useExternal = !!externalAppliedManifest && (!mainAppliedManifest || externalManifestRevision >= mainManifestRevision);
      const selectedManifest = useExternal ? externalAppliedManifest : mainAppliedManifest;
      const appliedLoad = appliedShardStore.load(selectedManifest, {});
      state.applied = appliedLoad.applied || {};
      if(appliedLoad.migrationNeeded) appliedDirty=true;
      state.appliedShards = selectedManifest;
      state.revisions.applied = Math.max(mainAppliedRevision, Number(selectedManifest.appliedRevision) || 0);
      state.revision = Math.max(mainStateRevision, Number(selectedManifest.stateRevision) || 0);
      hasAppliedShard = true;
      appliedStorageMode = 'sharded-v2';
      if (useExternal) {
        // Keep the established public status vocabulary while exposing the
        // physical storage generation separately through appliedStorageMode.
        appliedLoadedSource = externalApplied.source === 'backup' ? 'compressed-backup' : 'compressed-primary';
        if (externalApplied.source === 'backup') {
          appliedDirty = true;
          appliedShardRepairNeeded = true;
        }
      } else {
        appliedLoadedSource = externalAppliedManifest ? 'compressed-stale' : 'compressed-main';
        appliedShardRepairNeeded = !externalAppliedManifest || externalManifestRevision < mainManifestRevision;
        if (appliedShardRepairNeeded) appliedDirty = true;
      }
    } else {
      // v648-v672 stored all applied metadata in one gzip document. Load that
      // representation once, then migrate lazily to bounded v673 shards.
      if (externalPayload && externalPayload.schemaVersion === 1 && externalPayload.applied && typeof externalPayload.applied === 'object') {
        const shardAppliedRevision = Math.max(0, Number(externalPayload.appliedRevision) || 0);
        const shardStateRevision = Math.max(0, Number(externalPayload.stateRevision) || 0);
        hasAppliedShard = true;
        if (shardAppliedRevision >= mainAppliedRevision) {
          state.applied = externalPayload.applied;
          state.revisions.applied = shardAppliedRevision;
          state.revision = Math.max(mainStateRevision, shardStateRevision);
          appliedLoadedSource = externalApplied.source === 'backup' ? 'legacy-compressed-backup' : 'legacy-compressed-primary';
        } else {
          appliedLoadedSource = 'legacy-compressed-stale';
        }
      }
      const legacyApplied = state.applied && typeof state.applied === 'object' ? state.applied : {};
      const hasLegacyApplied = Object.keys(legacyApplied).length > 0
        || !!(externalPayload && externalPayload.schemaVersion === 1 && externalPayload.applied && Object.keys(externalPayload.applied).length > 0);
      if (hasLegacyApplied) {
        const appliedLoad = appliedShardStore.load(null, legacyApplied);
        state.applied = appliedLoad.applied || {};
        appliedDirty = true;
        mainDirty = true;
        appliedShardRepairNeeded = true;
        appliedStorageMode = 'legacy-migration';
      } else {
        const appliedLoad = appliedShardStore.initializeEmpty();
        state.applied = appliedLoad.applied;
        appliedLoadedSource = externalApplied && externalApplied.ok ? 'compressed-primary' : 'empty';
        appliedStorageMode = 'sharded-v2';
        appliedShardRepairNeeded = false;
      }
    }

    rebuildAppliedIndexes();
    const provenanceSnapshotsAdded = ensureAppliedProvenanceSnapshots();
    if (provenanceSnapshotsAdded) { mainDirty = true; appliedDirty = true; }
    // Pause the common load transaction until the bounded shard result is
    // available. Both synchronous compatibility startup and the async server
    // boot resume the same transaction; no partially loaded store is exposed.
    const candidateLoad = yield {
      hasCandidates:hasCandidateManifest || hasLegacyCandidates,
      manifest:state.candidateShards,
      legacyCandidates,
      options:{maxCandidates,maxCandidatesPerWork,maxCandidateResidentBytes,protectedIds:protectedCandidateIds(),
        maxInlineShardBytes:options.maxInlineShardBytes, isolatedTimeoutMs:options.isolatedTimeoutMs,
        isolatedMaxBufferBytes:options.isolatedMaxBufferBytes,maxShardUncompressedBytes:options.maxShardUncompressedBytes,workerHeapMb:options.workerHeapMb}
    };
    state.candidates = candidateLoad.candidates || {};
    candidateLoadSource = String(candidateLoad.source || 'unknown');
    candidateLoadSeen = Math.max(0, Number(candidateLoad.seen) || Object.keys(state.candidates).length);
    candidateLoadRemoved = Math.max(0, Number(candidateLoad.removed) || 0);
    startupCandidateLoadMs = Math.max(0, Number(candidateLoad.startupLoadMs) || 0);
    startupCandidateIpcOutputBytes=Math.max(0,Number(candidateLoad.ipcOutputBytes)||0);
    startupCandidateIpcParseMs=Math.max(0,Number(candidateLoad.ipcParseMs)||0);
    if (candidateLoad.migrationNeeded || candidateLoad.warnings?.length || (!!state.candidateShards && !hasCandidateManifest)) {
      candidateDirty = candidateLoad.migrationNeeded || !!candidateLoad.warnings?.length;
      mainDirty = true;
    }

    generation = Math.max(0, Number(state.revision) || 0);
    persistedMainGeneration = mainStateRevision;
    persistedAppliedGeneration = generation;
    persistedCandidateGeneration = generation;
    loadedFromLegacy = !!(legacy && legacy.ok);
    loadedSource = loadedFromLegacy ? `legacy-${legacy.source}` : (compressed && compressed.ok ? `compressed-${compressed.source}` : 'fallback');
    if (loadedFromLegacy || (loaded && loaded.source === 'backup')) mainDirty = true;
    const needsStartupCompaction = Math.max(0, Number(state.maintenance && state.maintenance.candidateCompactionVersion) || 0) < METADATA_CANDIDATE_COMPACTION_VERSION;
    if (needsStartupCompaction) {
      const compacted = compactDuplicateCandidates();
      state.maintenance = { ...(state.maintenance || {}), candidateCompactionVersion:METADATA_CANDIDATE_COMPACTION_VERSION };
      state.revision = Math.max(0, Number(state.revision) || 0) + 1;
      state.revisions.candidates = Math.max(0, Number(state.revisions.candidates) || 0) + 1;
      generation = state.revision;
      mainDirty = true;
      if (compacted > 0) {
        // Only compaction can change applied candidate reference IDs during boot.
        rebuildAppliedIndexes();
        appliedDirty = true;
        appliedShardStore.markAll(state.applied);
        candidateShardStore.markAll(state.candidates);
        candidateDirty = true;
      }
    }
    // Applied references are small and are required to preserve candidates
    // already used by an applied metadata record. Prune the loaded candidate
    // object before constructing the four resident candidate indexes so a
    // corrupt or legacy oversized shard set cannot double peak RSS at startup.
    const startupRemoved = pruneLoadedCandidatesBeforeIndexes();
    rebuildCandidateIndexes();
    rebuildCoverAccessIndex();
    if (startupRemoved.length) {
      state.revision = Math.max(0, Number(state.revision) || 0) + 1;
      state.revisions.candidates = Math.max(0, Number(state.revisions.candidates) || 0) + 1;
      generation = state.revision;
      mainDirty = true;
      candidateDirty = true;
      candidateShardStore.markAll(state.candidates);
    }
    return state;
  }
  function markDirty(kind = 'all', candidateIds = [], appliedRecordIds = []) {
    if (closed) throw Object.assign(new Error('metadata store is closed'), { code:'METADATA_STORE_CLOSED' });
    state.revision = Math.max(0, Number(state.revision) || 0) + 1;
    const revisions = state.revisions && typeof state.revisions === 'object' ? state.revisions : { applied:0, candidates:0, settings:0 };
    state.revisions = revisions;
    const targets = kind === 'all'
      ? ['applied','candidates','settings']
      : Array.isArray(kind) ? Array.from(new Set(kind.map(String))) : [String(kind || '')];
    for (const target of targets) {
      if (!Object.prototype.hasOwnProperty.call(revisions, target)) continue;
      revisions[target] = Math.max(0, Number(revisions[target]) || 0) + 1;
    }
    if (targets.includes('applied')) appliedRecordManager.appendPresentationChange(Math.max(0, Number(revisions.applied) || 0), appliedRecordIds);
    generation = state.revision;
    if (mainDirty || candidateDirty || appliedDirty || writing) persistenceMetrics.coalescedMutations += 1;
    if (targets.includes('settings') || targets.includes('candidates') || targets.includes('collection')) mainDirty = true;
    if (targets.includes('candidates')) {
      candidateMaintenanceManager?.invalidatePlanCache();
      candidateDirty = true;
      const ids = Array.isArray(candidateIds) ? candidateIds.filter(Boolean) : [candidateIds].filter(Boolean);
      if (ids.length) candidateShardStore.markCandidates(ids);
      else candidateShardStore.markAll(state.candidates);
    }
    if (targets.includes('applied')) {
      appliedDirty = true;
      const ids = Array.isArray(appliedRecordIds) ? appliedRecordIds.filter(Boolean) : [appliedRecordIds].filter(Boolean);
      if (ids.length) appliedShardStore.markRecords(ids);
      else appliedShardStore.markAll(state.applied);
    }
    persistenceMetrics.mutations += 1;
    // Hot metadata mutations maintain indexes incrementally. Full index rebuilds
    // are reserved for startup compaction and rollback recovery.
  }
  async function writeAppliedManifest(manifest, trustedSha256 = trustedAppliedPrimarySha256) {
    const serializedJson = Buffer.from(JSON.stringify(manifest), 'utf8');
    const snapshot = writeCompressed === atomicWriteCompressedJsonAsync ? manifest : JSON.parse(serializedJson.toString('utf8'));
    return writeCompressed(appliedStorePath, snapshot, { level:compressionLevel, serializedJson, trustedPrimarySha256:trustedSha256 });
  }
  // Retain the exact snapshots reachable from either primary or backup
  // manifest. Failed reads or malformed manifests disable collection. No timer.
  let sqliteGcFlushes=0;
  let migrationArchivesReady=false;
  async function preserveLegacyMetadataManifests() {
    if(migrationArchivesReady)return;
    for(const file of [compressedStorePath,compressedStorePath+'.bak',appliedStorePath,appliedStorePath+'.bak']) {
      const archive=file+'.pre-sqlite';
      if(fs.existsSync(archive))continue;
      let stat;try{stat=fs.lstatSync(file);}catch(e){if(e.code==='ENOENT')continue;throw e;}
      if(!stat.isFile())throw Error('Invalid metadata migration source');
      // Archive only before the first transition. Already-committed SQLite
      // manifests are not legacy recovery material.
      let data;try{data=parseCompressedJsonSync(file);}catch{data=null;}
      if(data?.sqliteTokens||data?.candidateShards?.sqliteTokens||data?.appliedShards?.sqliteTokens)continue;
      await atomicWriteFileAsync(archive,await fs.promises.readFile(file));
    }
    migrationArchivesReady=true;
  }
  function collectSqliteHistory() {
    if(writing || ++sqliteGcFlushes%64!==0)return;
    if(!state.candidateShards?.sqliteTokens && !state.appliedShards?.sqliteTokens)return;
    try {
      const candidates=new Set(),applied=new Set();
      const add=(manifest,target)=>{
        if(!manifest?.sqliteTokens)return;
        for(const token of sqliteShards.tokensFor(manifest,Number(manifest.shardCount)))if(token)target.add(token);
      };
      add(state.candidateShards,candidates);add(state.appliedShards,applied);
      for(const file of [compressedStorePath,compressedStorePath+'.bak',appliedStorePath,appliedStorePath+'.bak']) {
        try{fs.lstatSync(file);}catch(e){if(e.code==='ENOENT')continue;throw e;}
        const data=parseCompressedJsonSync(file);
        if(!data || typeof data!=='object')throw Error('Invalid metadata manifest');
        if(file===compressedStorePath||file===compressedStorePath+'.bak'){add(data.candidateShards,candidates);add(data.appliedShards,applied);}
        else add(data,applied);
      }
      sqliteShards.pruneUnreferenced(candidateShardDir,candidates);
      sqliteShards.pruneUnreferenced(appliedShardDir,applied);
    }catch(error){logger.warn?.('metadata SQLite history cleanup skipped:',error.message);}
  }

  async function flush() {
    if (!initialized) throw Object.assign(new Error('metadata store is not initialized'), {code:'METADATA_STORE_NOT_READY'});
    if (writing) {
      await writing;
      if (!mainDirty && !candidateDirty && !appliedDirty) return true;
    }
    if (!mainDirty && !candidateDirty && !appliedDirty) return true;
    const flushStartedAt = Date.now();
    const writeGeneration = generation;
    const writeMain = mainDirty || candidateDirty;
    const writeCandidates = candidateDirty;
    const writeApplied = appliedDirty;
    const flushTargets = [writeMain && 'main', writeCandidates && 'candidates', writeApplied && 'applied'].filter(Boolean);
    const candidateRevision = getCandidateRevision();
    const appliedRevision = getAppliedRevision();
    const { candidates:_candidateRecords, applied:_appliedRecords, ...mainState } = state;
    const mainBaseSnapshot = writeMain ? cloneJson({ ...mainState, candidates:{}, applied:{} }) : null;
    mainDirty = false;
    candidateDirty = false;
    appliedDirty = false;
    writing = (async () => {
      let mainCommitted = false;
      let candidateManifest = state.candidateShards || null;
      let appliedManifest = state.appliedShards || null;
      try {
        // Shard payloads are written before either manifest is published. The
        // candidate manifest lives in the main store; the applied manifest is
        // also embedded in main for combined transactions and written to its
        // small standalone commit marker for applied-only mutations.
        if((writeCandidates && candidateShardStore.getStats().sqliteEnabled && !candidateManifest?.sqliteTokens) ||
           (writeApplied && appliedShardStore.getStats().sqliteEnabled && !appliedManifest?.sqliteTokens))await preserveLegacyMetadataManifests();
        if (writeCandidates) {
          candidateManifest = await candidateShardStore.flush(
            state.candidates || {},
            candidateRevision,
            writeGeneration
          );
          persistenceMetrics.writes += 1;
        }
        if (writeApplied) {
          appliedManifest = await appliedShardStore.flush(
            state.applied || {},
            appliedRevision,
            writeGeneration
          );
          persistenceMetrics.writes += 1;
        }
        if (writeMain) {
          const mainPayload = {
            ...mainBaseSnapshot,
            candidateShards:candidateManifest,
            appliedShards:appliedManifest,
            candidates:{},
            applied:{}
          };
          const mainSerializedJson = Buffer.from(JSON.stringify(mainPayload), 'utf8');
          const mainSnapshot = writeCompressed === atomicWriteCompressedJsonAsync
            ? mainPayload
            : JSON.parse(mainSerializedJson.toString('utf8'));
          const result = await writeCompressed(compressedStorePath, mainSnapshot, { level:compressionLevel, serializedJson:mainSerializedJson, trustedPrimarySha256 });
          lastCompression = result || lastCompression;
          trustedPrimarySha256 = String(result && result.primarySha256 || '');
          state.candidateShards = candidateManifest;
          state.appliedShards = appliedManifest;
          persistedMainGeneration = Math.max(persistedMainGeneration, writeGeneration);
          if (writeCandidates) persistedCandidateGeneration = Math.max(persistedCandidateGeneration, writeGeneration);
          if (writeApplied) persistedAppliedGeneration = Math.max(persistedAppliedGeneration, writeGeneration);
          mainCommitted = true;
          persistenceMetrics.writes += 1;
          if (loadedFromLegacy && !candidateShardStore.getStats().sqliteEnabled && !appliedShardStore.getStats().sqliteEnabled) {
            for (const legacyPath of [storePath, `${storePath}.bak`]) {
              try { await removeLegacy(legacyPath, { force:true }); }
              catch (error) { logger.warn?.('legacy metadata store cleanup failed:', legacyPath, error && error.message || error); }
            }
            loadedFromLegacy = false;
          }
        }
        if (writeApplied) {
          try {
            const result = await writeAppliedManifest(appliedManifest);
            lastAppliedCompression = result || lastAppliedCompression;
            trustedAppliedPrimarySha256 = String(result && result.primarySha256 || '');
            state.appliedShards = appliedManifest;
            persistedAppliedGeneration = Math.max(persistedAppliedGeneration, writeGeneration);
            hasAppliedShard = true;
            appliedShardRepairNeeded = false;
            appliedLoadedSource = 'compressed-primary';
            appliedStorageMode = 'sharded-v2';
            persistenceMetrics.writes += 1;
          } catch (error) {
            if (!mainCommitted) throw error;
            appliedShardRepairNeeded = true;
            persistedAppliedGeneration = Math.max(persistedAppliedGeneration, writeGeneration);
            appliedLoadedSource = 'compressed-stale';
            appliedStorageMode = 'sharded-v2';
            persistenceMetrics.lastWriteError = `applied manifest deferred: ${String(error && error.message || error)}`;
            persistenceMetrics.lastWriteErrorAt = Date.now();
            logger.warn?.('metadata applied manifest write deferred after main commit:', error && error.message || error);
          }
        }
        loadedSource = 'compressed-primary';
        persistenceMetrics.flushes += 1;
        persistenceMetrics.lastFlushMs = Math.max(0, Date.now() - flushStartedAt);
        persistenceMetrics.totalFlushMs += persistenceMetrics.lastFlushMs;
        persistenceMetrics.lastFlushTargets = flushTargets;
        persistenceMetrics.lastWriteAt = Date.now();
        if (!appliedShardRepairNeeded) {
          persistenceMetrics.lastWriteError = '';
          persistenceMetrics.lastWriteErrorAt = 0;
        }
      } catch (error) {
        persistenceMetrics.flushFailures += 1;
        persistenceMetrics.lastFlushMs = Math.max(0, Date.now() - flushStartedAt);
        persistenceMetrics.lastFlushTargets = flushTargets;
        if (writeCandidates && !mainCommitted) candidateDirty = true;
        if (writeMain && !mainCommitted) mainDirty = true;
        if (writeApplied && !mainCommitted) appliedDirty = true;
        persistenceMetrics.lastWriteError = String(error && error.message || error);
        persistenceMetrics.lastWriteErrorAt = Date.now();
        throw error;
      }
    })().finally(() => { writing = null; });
    await writing;
    if (mainDirty || candidateDirty || appliedDirty) return flush();
    if(!appliedShardRepairNeeded)collectSqliteHistory();
    return true;
  }


  async function close() {
    closed = true;
    if (!initialized) {
      initializationAbort.abort();
      if (initializing) await initializing.catch(() => {});
      return true;
    }
    return flush();
  }
  function getPersistenceStatus() {
    return {
      pass:METADATA_STORE_ASYNC_PERSISTENCE_PASS,
      incrementalIndexPass:METADATA_INCREMENTAL_INDEX_PASS,
      dirty:mainDirty || candidateDirty || appliedDirty,
      mainDirty,
      candidateDirty,
      appliedDirty,
      writing:!!writing,
      closed,
      generation,
      persistedGeneration:mainDirty || candidateDirty || appliedDirty ? Math.min(persistedMainGeneration, persistedCandidateGeneration, persistedAppliedGeneration) : generation,
      persistedMainGeneration,
      persistedCandidateGeneration,
      persistedAppliedGeneration,
      loadedSource,
      appliedLoadedSource,
      appliedStorageMode,
      compressedStorePath:path.basename(compressedStorePath),
      appliedStorePath:path.basename(appliedStorePath),
      appliedShardPass:METADATA_APPLIED_SHARD_PASS,
      appliedShardV2Pass:METADATA_APPLIED_SHARD_V2_PASS,
      appliedResidentBoundPass:METADATA_APPLIED_RESIDENT_BOUND_PASS,
      candidateShardPass:METADATA_CANDIDATE_SHARD_PASS,
      candidateShards:candidateShardStore.getStats(),
      appliedShards:appliedShardStore.getStats(),
      appliedShardRepairNeeded,
      compressionPass:METADATA_COMPRESSED_STORE_PASS,
      compressedJsonPass:COMPRESSED_JSON_STORE_PASS,
      compression:{ ...lastCompression },
      appliedCompression:{ ...lastAppliedCompression },
      trustedPrimarySha256:trustedPrimarySha256 ? trustedPrimarySha256.slice(0, 16) : '',
      trustedAppliedPrimarySha256:trustedAppliedPrimarySha256 ? trustedAppliedPrimarySha256.slice(0, 16) : '',
      candidateMaintenance:candidateMaintenanceManager ? candidateMaintenanceManager.getStatus() : null,
      providerSettings:providerSettingsManager ? providerSettingsManager.getStatus() : null,
      appliedRecords:appliedRecordManager ? appliedRecordManager.getStatus() : null,
      candidateRecords:candidateRecordManager ? candidateRecordManager.getStats() : null,
      ...persistenceMetrics
    };
  }
  function getRevision() { return Math.max(0, Number(state.revision) || 0); }
  function getAppliedRevision() { return Math.max(0, Number(state.revisions && state.revisions.applied) || 0); }
  function getCandidateRevision() { return Math.max(0, Number(state.revisions && state.revisions.candidates) || 0); }
  function getSettingsRevision() { return Math.max(0, Number(state.revisions && state.revisions.settings) || 0); }
  function cloneJson(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
  function runSerializedDurableMutation(task) {
    const run = durableMutationTail.catch(() => {}).then(() => { assertMetadataWriteAuthority(); return task(); });
    durableMutationTail = run.then(() => undefined, () => undefined);
    return run;
  }
  function restoreAfterFailedMutation(restore, kind = 'all', candidateIds = [], appliedRecordIds = []) {
    try {
      if (restore()) { rebuildIndexes(); markDirty(kind, candidateIds, appliedRecordIds); }
    } catch (_error) {}
  }

  function findRecordIdForNovel(novel) { return appliedRecordManager.findRecordIdForNovel(novel); }
  function getAppliedForNovel(novel) { return appliedRecordManager.getAppliedForNovel(novel); }
  function getOwnedAppliedForNovel(novel) { return appliedRecordManager.getOwnedAppliedForNovel(novel); }


  function hasCandidateForNovel(novel) { return candidateRecordManager.hasCandidateForNovel(novel); }
  function hasCollectedMetadataForNovel(novel) {
    return !!getAppliedForNovel(novel) || hasCandidateForNovel(novel);
  }
  function enrichNovel(novel) {
    const applied = getAppliedForNovel(novel);
    if (!applied) return novel;
    const data = applied.data || {};
    return {
      ...novel,
      title:data.title || novel.title,
      author:data.author || novel.author || '',
      description:data.synopsis || novel.description || novel.synopsis || '',
      synopsis:data.synopsis || novel.synopsis || '',
      genres:Array.isArray(data.genres) ? data.genres : [],
      tags:Array.isArray(data.tags) ? data.tags : [],
      publicationStatus:data.publicationStatus || '',
      publicationYear:data.publicationYear || null,
      sourceLanguage:data.sourceLanguage || '',
      coverUrl:data.coverUrl || novel.coverUrl || novel.cover || '',
      metadata:{ recordId:applied.id, providerId:applied.providerId, sourceUrl:applied.sourceUrl, updatedAt:applied.updatedAt, fields:applied.fields || [] }
    };
  }


  function candidateMatchesNovel(candidate, novel) { return candidateRecordManager.candidateMatchesNovel(candidate, novel); }
  function pruneCandidatesForWork(workKey, extraCandidateIds = []) { return candidateRecordManager.pruneForWork(workKey, extraCandidateIds); }
  function pruneCandidates(force = false) { return candidateRecordManager.prune(force); }
  function hasCoverAsset(assetId) { return candidateRecordManager.hasCoverAsset(assetId); }
  function createCoverAccessScope(novels) { return candidateRecordManager.createCoverAccessScope(novels); }
  function canAccessCoverWithScope(assetId, scope) { return candidateRecordManager.canAccessCoverWithScope(assetId, scope); }
  function canAccessCover(assetId, novels) { return candidateRecordManager.canAccessCover(assetId, novels); }

  function findReusableCandidate(novel, provider, clean) { return candidateRecordManager.findReusableCandidate(novel, provider, clean); }
  function splitSharedCandidateIdentity(candidate, remainingPairs) { return candidateRecordManager.splitSharedCandidateIdentity(candidate, remainingPairs); }

  function saveCandidate(novel, provider, extracted, options = {}) {
    const clean = sanitizeExtracted(extracted);
    // Provider pages frequently decorate titles with commerce/promotion badges such as
    // [독점], [단행본], or (이용권). Keep those tokens out of durable candidate data
    // while leaving manual metadata untouched. Preserve the source badge signal outside
    // `data.title` so auto-apply can distinguish edition-only commerce variants later.
    const titleNormalization = getProviderSettings(provider && provider.id).titleNormalization;
    const sourceTitleBadges = Array.from(new Set([
      ...extractProviderCandidateTitleBadges(extracted && extracted.title, titleNormalization),
      ...extractProviderCandidateTitleBadges(options && options.searchTitle, titleNormalization)
    ])).slice(0, 12);
    const providerTitle = cleanProviderCandidateTitle(clean.title, titleNormalization);
    if (providerTitle) clean.title = providerTitle;
    const reusableMatch = findReusableCandidate(novel, provider, clean);
    const reusable = reusableMatch && reusableMatch.candidate || null;
    const splitClone = reusableMatch && reusableMatch.splitSharedIdentity ? splitSharedCandidateIdentity(reusable, reusableMatch.remainingPairs) : null;
    const candidateId = reusable && reusable.id || id('mc_');
    const record = {
      ...(reusable || {}),
      id:candidateId,
      novelId:String(novel.id || ''),
      aliases:Array.from(new Set([...(reusable && reusable.aliases || []), ...aliasList(novel)])).slice(0, 512),
      workKey:normalizeWorkKey(novel.title, novel.author || clean.author || ''),
      providerId:String(provider.id || ''),
      providerName:String(provider.name || provider.id || ''),
      adapterKey:String(provider.adapterKey || ''),
      adapterRevision:Number(provider.adapter && provider.adapter.revision || provider.revision || 1),
      matchScore:Math.max(0, Math.min(1, Number(options.matchScore) || 0)),
      direct:!!options.direct,
      query:normalizeText(options.query, 300),
      sourceTitleBadges,
      data:clean,
      contentFingerprint:metadataContentFingerprint(clean),
      sourceUrl:clean.sourceUrl,
      remoteId:clean.remoteId,
      sourceIdentityPairs:reusableMatch && reusableMatch.splitSharedIdentity
        ? candidateIdentityPairs(clean)
        : Array.from(new Map([...(reusable && candidateIdentityPairs(reusable) || []), ...candidateIdentityPairs(clean)].map(pair => [`${pair.remoteId}|${pair.sourceUrl}`, pair])).values()).slice(0, 32),
      createdAt:reusable && reusable.createdAt || nowIso(),
      updatedAt:nowIso(),
      jobId:String(options.jobId || '')
    };
    record.sourceIdentities = candidateIdentityTokens(record);
    setCandidateRecord(record);
    const prunedForWork = pruneCandidatesForWork(record.workKey, [candidateId, splitClone && splitClone.id]);
    const prunedGlobal = pruneCandidates(false);
    markDirty('candidates', [candidateId, splitClone && splitClone.id, ...prunedForWork, ...prunedGlobal]);
    return record;
  }

  function listCandidatesForNovel(novel, limit = 30) { return candidateRecordManager.listCandidatesForNovel(novel, limit); }

  function applyCandidateGroup(novel, primaryCandidateId, coverCandidateId = '', fields) {
    const primary = state.candidates[String(primaryCandidateId || '')];
    if (!primary) throw Object.assign(new Error('metadata candidate not found'), { code:'METADATA_CANDIDATE_NOT_FOUND' });
    if (!candidateMatchesNovel(primary, novel)) throw Object.assign(new Error('metadata candidate does not belong to this novel'), { code:'METADATA_CANDIDATE_FORBIDDEN' });
    const coverCandidate = coverCandidateId ? state.candidates[String(coverCandidateId)] : primary;
    if (!coverCandidate) throw Object.assign(new Error('metadata cover candidate not found'), { code:'METADATA_CANDIDATE_NOT_FOUND' });
    if (!candidateMatchesNovel(coverCandidate, novel)) throw Object.assign(new Error('metadata cover candidate does not belong to this novel'), { code:'METADATA_CANDIDATE_FORBIDDEN' });

    const mergedAvailableData = { ...(primary.data || {}) };
    if (coverCandidate.data && coverCandidate.data.coverAssetId && coverCandidate.data.coverUrl) {
      mergedAvailableData.coverAssetId = coverCandidate.data.coverAssetId;
      mergedAvailableData.coverUrl = coverCandidate.data.coverUrl;
      mergedAvailableData.coverRemoteUrl = coverCandidate.data.coverRemoteUrl || null;
    }
    const selected = selectMetadataFields(mergedAvailableData, fields);
    const existingId = findRecordIdForNovel(novel);
    const existing = existingId ? state.applied[existingId] : null;
    const nextData = { ...(existing && existing.data || {}) };
    for (const field of selected) {
      if (field === 'cover') {
        nextData.coverAssetId = coverCandidate.data.coverAssetId;
        nextData.coverUrl = coverCandidate.data.coverUrl;
        nextData.coverRemoteUrl = coverCandidate.data.coverRemoteUrl || null;
      } else if (field === 'title') nextData[field] = cleanProviderCandidateTitle(primary.data[field], getProviderSettings(primary.providerId).titleNormalization) || primary.data[field];
      else nextData[field] = primary.data[field];
    }
    const recordId = existingId || id('wm_');
    const coverWasSelected = selected.includes('cover');
    const nextAppliedRecord = {
      id:recordId,
      novelId:String(novel.id || ''),
      aliases:Array.from(new Set([...(existing && existing.aliases || []), ...aliasList(novel), ...(primary.aliases || []), ...(coverCandidate.aliases || [])])).slice(0, 512),
      workKey:primary.workKey || normalizeWorkKey(novel.title, novel.author),
      providerId:primary.providerId,
      candidateId:primary.id,
      candidateSnapshot:compactCandidateProvenance(primary),
      sourceUrl:primary.sourceUrl,
      coverProviderId:coverWasSelected ? String(coverCandidate.providerId || '') : String(existing && existing.coverProviderId || ''),
      coverCandidateId:coverWasSelected ? String(coverCandidate.id || '') : String(existing && existing.coverCandidateId || ''),
      coverCandidateSnapshot:coverWasSelected ? compactCandidateProvenance(coverCandidate) : (existing && existing.coverCandidateSnapshot || null),
      coverSourceUrl:coverWasSelected ? String(coverCandidate.sourceUrl || '') : String(existing && existing.coverSourceUrl || ''),
      fields:Array.from(new Set([...(existing && existing.fields || []), ...selected])),
      data:nextData,
      createdAt:existing && existing.createdAt || nowIso(),
      updatedAt:nowIso()
    };
    setAppliedRecord(recordId, nextAppliedRecord);
    markDirty('applied', [], [recordId]);
    return state.applied[recordId];
  }

  function applyCandidate(novel, candidateId, fields) {
    return applyCandidateGroup(novel, candidateId, candidateId, fields);
  }

  function applyCandidateComposition(novel, primaryCandidateId, fieldPlan = {}, fields, options = {}) {
    const primary = state.candidates[String(primaryCandidateId || '')];
    if (!primary) throw Object.assign(new Error('metadata candidate not found'), { code:'METADATA_CANDIDATE_NOT_FOUND' });
    if (!candidateMatchesNovel(primary, novel)) throw Object.assign(new Error('metadata candidate does not belong to this novel'), { code:'METADATA_CANDIDATE_FORBIDDEN' });

    const plan = fieldPlan && typeof fieldPlan === 'object' && !Array.isArray(fieldPlan) ? fieldPlan : {};
    const requested = Array.isArray(fields)
      ? Array.from(new Set(fields.map(String).filter(field => METADATA_FIELDS.includes(field))))
      : METADATA_FIELDS.filter(field => Object.prototype.hasOwnProperty.call(plan, field));
    if (!requested.length) throw Object.assign(new Error('at least one metadata field must be selected'), { code:'METADATA_FIELDS_REQUIRED' });

    const resolveCandidate = candidateId => {
      const candidate = state.candidates[String(candidateId || '')];
      if (!candidate) throw Object.assign(new Error('metadata composition candidate not found'), { code:'METADATA_CANDIDATE_NOT_FOUND' });
      if (!candidateMatchesNovel(candidate, novel)) throw Object.assign(new Error('metadata composition candidate does not belong to this novel'), { code:'METADATA_CANDIDATE_FORBIDDEN' });
      return candidate;
    };
    const sourceCandidates = new Map([[String(primary.id), primary]]);
    const sourcesForField = field => {
      const raw = plan[field];
      const ids = Array.isArray(raw) ? raw : [raw || primary.id];
      const out = [];
      for (const candidateId of ids.map(String).filter(Boolean)) {
        const candidate = sourceCandidates.get(candidateId) || resolveCandidate(candidateId);
        sourceCandidates.set(candidateId, candidate);
        if (!out.some(item => item.id === candidate.id)) out.push(candidate);
      }
      return out.length ? out : [primary];
    };

    const nextValues = {};
    const fieldSources = {};
    let coverCandidate = null;
    for (const field of requested) {
      const sources = sourcesForField(field);
      if (field === 'cover') {
        coverCandidate = sources.find(candidate => candidate.data && candidate.data.coverAssetId && candidate.data.coverUrl) || null;
        if (!coverCandidate) throw Object.assign(new Error('selected metadata fields are unavailable: cover'), { code:'METADATA_FIELDS_INVALID', fields:['cover'] });
        nextValues.coverAssetId = coverCandidate.data.coverAssetId;
        nextValues.coverUrl = coverCandidate.data.coverUrl;
        nextValues.coverRemoteUrl = coverCandidate.data.coverRemoteUrl || null;
        fieldSources.cover = compactCandidateProvenance(coverCandidate);
        continue;
      }
      if (field === 'genres' || field === 'tags') {
        const maxItems = field === 'genres' ? 24 : 40;
        const values = normalizeList(sources.flatMap(candidate => Array.isArray(candidate.data && candidate.data[field]) ? candidate.data[field] : []), maxItems, 100);
        if (!values.length) throw Object.assign(new Error(`selected metadata fields are unavailable: ${field}`), { code:'METADATA_FIELDS_INVALID', fields:[field] });
        nextValues[field] = values;
        fieldSources[field] = sources
          .filter(candidate => Array.isArray(candidate.data && candidate.data[field]) && candidate.data[field].length)
          .map(candidate => compactCandidateProvenance(candidate));
        continue;
      }
      const source = sources.find(candidate => {
        const value = candidate.data && candidate.data[field];
        return value != null && String(value).trim() !== '';
      });
      if (!source) throw Object.assign(new Error(`selected metadata fields are unavailable: ${field}`), { code:'METADATA_FIELDS_INVALID', fields:[field] });
      nextValues[field] = field === 'title' ? (cleanProviderCandidateTitle(source.data[field], getProviderSettings(source.providerId).titleNormalization) || source.data[field]) : source.data[field];
      fieldSources[field] = compactCandidateProvenance(source);
    }

    const existingId = findRecordIdForNovel(novel);
    const existing = existingId ? state.applied[existingId] : null;
    const clearFields = Array.isArray(options && options.clearFields)
      ? Array.from(new Set(options.clearFields.map(String).filter(field => METADATA_FIELDS.includes(field) && !requested.includes(field))))
      : [];
    const nextData = { ...(existing && existing.data || {}) };
    for (const field of clearFields) {
      if (field === 'cover') {
        delete nextData.coverAssetId;
        delete nextData.coverUrl;
        delete nextData.coverRemoteUrl;
      } else delete nextData[field];
    }
    for (const field of requested) {
      if (field === 'cover') {
        nextData.coverAssetId = nextValues.coverAssetId;
        nextData.coverUrl = nextValues.coverUrl;
        nextData.coverRemoteUrl = nextValues.coverRemoteUrl || null;
      } else nextData[field] = nextValues[field];
    }
    const recordId = existingId || id('wm_');
    const nextFieldSources = { ...(existing && existing.fieldSources || {}) };
    for (const field of clearFields) delete nextFieldSources[field];
    for (const field of requested) nextFieldSources[field] = fieldSources[field];
    const sourceProviderIds = Array.from(new Set(Object.values(nextFieldSources).flatMap(value => {
      const entries = Array.isArray(value) ? value : [value];
      return entries.map(item => String(item && item.providerId || '')).filter(Boolean);
    })));
    const nextAppliedRecord = {
      id:recordId,
      novelId:String(novel.id || ''),
      aliases:Array.from(new Set([...(existing && existing.aliases || []), ...aliasList(novel), ...Array.from(sourceCandidates.values()).flatMap(candidate => candidate.aliases || [])])).slice(0, 512),
      workKey:primary.workKey || normalizeWorkKey(novel.title, novel.author),
      providerId:primary.providerId,
      candidateId:primary.id,
      candidateSnapshot:compactCandidateProvenance(primary),
      sourceUrl:primary.sourceUrl,
      coverProviderId:coverCandidate ? String(coverCandidate.providerId || '') : (clearFields.includes('cover') ? '' : String(existing && existing.coverProviderId || '')),
      coverCandidateId:coverCandidate ? String(coverCandidate.id || '') : (clearFields.includes('cover') ? '' : String(existing && existing.coverCandidateId || '')),
      coverCandidateSnapshot:coverCandidate ? compactCandidateProvenance(coverCandidate) : (clearFields.includes('cover') ? null : (existing && existing.coverCandidateSnapshot || null)),
      coverSourceUrl:coverCandidate ? String(coverCandidate.sourceUrl || '') : (clearFields.includes('cover') ? '' : String(existing && existing.coverSourceUrl || '')),
      fields:Array.from(new Set([...(existing && existing.fields || []).filter(field => !clearFields.includes(String(field))), ...requested])),
      fieldSources:nextFieldSources,
      composed:sourceProviderIds.length > 1,
      compositionProviderIds:sourceProviderIds.slice(0, 16),
      compositionPass:V687_METADATA_FIELD_COMPOSITION_PASS,
      data:nextData,
      createdAt:existing && existing.createdAt || nowIso(),
      updatedAt:nowIso()
    };
    setAppliedRecord(recordId, nextAppliedRecord);
    markDirty('applied', [], [recordId]);
    return state.applied[recordId];
  }

  function removeApplied(novel) {
    const recordId = findRecordIdForNovel(novel);
    if (!recordId) return false;
    deleteAppliedRecord(recordId); markDirty('applied', [], [recordId]); return true;
  }

  function removeCandidate(novel, candidateId) {
    const key = String(candidateId || '');
    const candidate = state.candidates[key];
    if (!candidate) throw Object.assign(new Error('metadata candidate not found'), { code:'METADATA_CANDIDATE_NOT_FOUND' });
    if (!candidateMatchesNovel(candidate, novel)) throw Object.assign(new Error('metadata candidate does not belong to this novel'), { code:'METADATA_CANDIDATE_FORBIDDEN' });
    const linkedAppliedRecordIds = appliedRecordManager.linkedRecordIdsForCandidate(key);
    deleteCandidateRecord(key);
    for (const recordId of linkedAppliedRecordIds) {
      const previous = state.applied[recordId];
      if (!previous) continue;
      const next = { ...previous };
      if (String(previous.candidateId || '') === key) { next.candidateId = ''; next.candidateSnapshot = null; }
      if (String(previous.coverCandidateId || '') === key) {
        next.coverCandidateId = '';
        next.coverProviderId = '';
        next.coverSourceUrl = '';
        next.coverCandidateSnapshot = null;
      }
      setAppliedRecord(recordId, next);
    }
    markDirty(['candidates','applied'], [key], linkedAppliedRecordIds);
    return candidate;
  }


  function removeCandidateGroup(novel, candidateIds = []) {
    const ids = Array.from(new Set((Array.isArray(candidateIds) ? candidateIds : []).map(value => String(value || '')).filter(Boolean))).slice(0,100);
    if (!ids.length) throw Object.assign(new Error('metadata candidate group is empty'), { code:'METADATA_CANDIDATE_GROUP_NOT_FOUND' });
    const candidates = ids.map(candidateId => {
      const candidate = state.candidates[candidateId];
      if (!candidate) throw Object.assign(new Error('metadata candidate group member not found'), { code:'METADATA_CANDIDATE_NOT_FOUND' });
      if (!candidateMatchesNovel(candidate, novel)) throw Object.assign(new Error('metadata candidate group does not belong to this novel'), { code:'METADATA_CANDIDATE_FORBIDDEN' });
      return candidate;
    });
    const idSet = new Set(ids);
    const linkedAppliedRecordIds = new Set(appliedRecordManager.linkedRecordIdsForCandidates(ids));
    for (const candidateId of ids) deleteCandidateRecord(candidateId);
    for (const recordId of linkedAppliedRecordIds) {
      const previous = state.applied[recordId];
      if (!previous) continue;
      const next = { ...previous };
      if (idSet.has(String(previous.candidateId || ''))) { next.candidateId = ''; next.candidateSnapshot = null; }
      if (idSet.has(String(previous.coverCandidateId || ''))) {
        next.coverCandidateId = '';
        next.coverProviderId = '';
        next.coverSourceUrl = '';
        next.coverCandidateSnapshot = null;
      }
      setAppliedRecord(recordId, next);
    }
    markDirty(['candidates','applied'], ids, Array.from(linkedAppliedRecordIds));
    return candidates;
  }

  function saveManualMetadata(novel, input = {}) {
    const sourceInput = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    const rawCoverAssetId = normalizeText(sourceInput.coverAssetId, 128).toLowerCase();
    const rawCoverLocalUrl = normalizeText(sourceInput.coverUrlLocal, 2048);
    const rawExternalCoverUrl = normalizeText(sourceInput.coverUrl || sourceInput.coverRemoteUrl, 2048);
    if (rawExternalCoverUrl) throw Object.assign(new Error('manual metadata cannot store an external cover URL'), { code:'METADATA_COVER_INVALID' });
    if (rawCoverAssetId || rawCoverLocalUrl) {
      if (!/^[a-f0-9]{64}$/.test(rawCoverAssetId)) throw Object.assign(new Error('manual cover asset ID must be a SHA-256 hex value'), { code:'METADATA_COVER_INVALID' });
      const canonicalCoverUrl = `/api/metadata/covers/${rawCoverAssetId}`;
      if (rawCoverLocalUrl !== canonicalCoverUrl) throw Object.assign(new Error('manual cover URL must match the canonical asset URL'), { code:'METADATA_COVER_INVALID' });
      input = { ...sourceInput, coverAssetId:rawCoverAssetId, coverUrlLocal:canonicalCoverUrl, coverUrl:'', coverRemoteUrl:'' };
    } else input = { ...sourceInput };

    const clean = sanitizeExtracted(input);
    const available = new Set(availableMetadataFields(clean));
    const explicitFields = Array.isArray(input.fields) ? input.fields.map(String) : null;
    const clearFields = Array.from(new Set((Array.isArray(input.clearFields) ? input.clearFields : []).map(String)));
    const requested = explicitFields || METADATA_FIELDS.filter(field => available.has(field));
    const unknown = Array.from(new Set([...requested, ...clearFields].filter(field => !METADATA_FIELDS.includes(field))));
    if (unknown.length) {
      const error = Object.assign(new Error(`unsupported manual metadata fields: ${unknown.join(', ')}`), { code:'METADATA_FIELDS_INVALID' });
      error.fields = unknown;
      throw error;
    }
    const conflicting = clearFields.filter(field => requested.includes(field) && available.has(field));
    if (conflicting.length) {
      const error = Object.assign(new Error(`manual metadata fields cannot be set and cleared together: ${conflicting.join(', ')}`), { code:'METADATA_FIELDS_INVALID' });
      error.fields = conflicting;
      throw error;
    }
    const missing = requested.filter(field => !available.has(field));
    if (missing.length) {
      const error = Object.assign(new Error(`manual metadata fields are missing values: ${missing.join(', ')}`), { code:'METADATA_FIELDS_INVALID' });
      error.fields = missing;
      throw error;
    }
    const selected = Array.from(new Set([...requested, ...clearFields]));
    if (!selected.length) throw Object.assign(new Error('at least one manual metadata field is required'), { code:'METADATA_FIELDS_REQUIRED' });

    const existingId = findRecordIdForNovel(novel);
    const existing = existingId ? state.applied[existingId] : null;
    const nextData = { ...(existing && existing.data || {}) };
    for (const field of requested) {
      if (field === 'cover') {
        nextData.coverAssetId = clean.coverAssetId || null;
        nextData.coverUrl = clean.coverUrl || null;
        nextData.coverRemoteUrl = null;
      } else nextData[field] = clean[field] ?? null;
    }
    for (const field of clearFields) {
      if (field === 'cover') {
        nextData.coverAssetId = null;
        nextData.coverUrl = null;
        nextData.coverRemoteUrl = null;
      } else if (field === 'genres' || field === 'tags') nextData[field] = [];
      else nextData[field] = null;
    }
    const recordId = existingId || id('wm_');
    const activeFields = Array.from(new Set([...(existing && existing.fields || []), ...requested])).filter(field => !clearFields.includes(field));
    const workAuthor = clearFields.includes('author') ? novel.author : (clean.author || novel.author);
    const nextFieldSources = { ...(existing && existing.fieldSources || {}) };
    const manualSource = { id:'', providerId:'manual', providerName:'수동 메타데이터', sourceUrl:'', remoteId:'', matchScore:1, direct:true, updatedAt:nowIso(), pass:V677_METADATA_APPLIED_PROVENANCE_PASS };
    for (const field of requested) nextFieldSources[field] = field === 'genres' || field === 'tags' ? [manualSource] : manualSource;
    for (const field of clearFields) delete nextFieldSources[field];
    const compositionProviderIds = Array.from(new Set(Object.values(nextFieldSources).flatMap(value => {
      const entries = Array.isArray(value) ? value : [value];
      return entries.map(item => String(item && item.providerId || '')).filter(Boolean);
    })));
    const nextAppliedRecord = {
      id:recordId,
      novelId:String(novel.id || ''),
      aliases:Array.from(new Set([...(existing && existing.aliases || []), ...aliasList(novel)])).slice(0, 512),
      workKey:normalizeWorkKey(novel.title, workAuthor),
      providerId:'manual',
      candidateId:'',
      sourceUrl:'',
      fields:activeFields,
      fieldSources:nextFieldSources,
      composed:compositionProviderIds.length > 1,
      compositionProviderIds:compositionProviderIds.slice(0, 16),
      compositionPass:existing && existing.compositionPass || null,
      data:nextData,
      createdAt:existing && existing.createdAt || nowIso(),
      updatedAt:nowIso()
    };
    setAppliedRecord(recordId, nextAppliedRecord);
    markDirty('applied', [], [recordId]);
    return state.applied[recordId];
  }

  function updateCandidateCoverError(candidateId, message) {
    const current = state.candidates[String(candidateId || '')];
    if (!current) return null;
    const candidate = {...current, coverError:normalizeText(message, 500)};
    candidateRecordManager.setRecord(candidate);
    markDirty('candidates', [candidate.id]);
    return candidate;
  }

  function updateCandidateCover(candidateId, cover) {
    const candidate = candidateRecordManager.updateCover(candidateId, cover);
    if (candidate) markDirty('candidates', [candidate.id]);
    return candidate;
  }

  function applyCandidateGroupDurably(novel, primaryCandidateId, coverCandidateId = '', fields) {
    return runSerializedDurableMutation(async () => {
      const previousId = findRecordIdForNovel(novel);
      const previous = previousId ? cloneJson(state.applied[previousId]) : null;
      const applied = applyCandidateGroup(novel, primaryCandidateId, coverCandidateId, fields);
      const recordId = applied.id;
      const mutationStamp = applied.updatedAt;
      try {
        await flush();
        return applied;
      } catch (error) {
        restoreAfterFailedMutation(() => {
          const current = state.applied[recordId];
          if (!current || current.updatedAt !== mutationStamp || current.candidateId !== applied.candidateId) return false;
          if (previous) state.applied[recordId] = previous;
          else delete state.applied[recordId];
          return true;
        }, 'applied', [], [recordId]);
        throw error;
      }
    });
  }

  function applyCandidateDurably(novel, candidateId, fields) {
    return applyCandidateGroupDurably(novel, candidateId, candidateId, fields);
  }

  function applyCandidateCompositionDurably(novel, primaryCandidateId, fieldPlan = {}, fields, options = {}) {
    return runSerializedDurableMutation(async () => {
      const previousId = findRecordIdForNovel(novel);
      const previous = previousId ? cloneJson(state.applied[previousId]) : null;
      const applied = applyCandidateComposition(novel, primaryCandidateId, fieldPlan, fields, options);
      const recordId = applied.id;
      const mutationStamp = applied.updatedAt;
      try {
        await flush();
        return applied;
      } catch (error) {
        restoreAfterFailedMutation(() => {
          const current = state.applied[recordId];
          if (!current || current.updatedAt !== mutationStamp || current.candidateId !== applied.candidateId) return false;
          if (previous) state.applied[recordId] = previous;
          else delete state.applied[recordId];
          return true;
        }, 'applied', [], [recordId]);
        throw error;
      }
    });
  }

  function removeAppliedDurably(novel) {
    return runSerializedDurableMutation(async () => {
      const recordId = findRecordIdForNovel(novel);
      const previous = recordId ? cloneJson(state.applied[recordId]) : null;
      const removed = removeApplied(novel);
      try {
        await flush();
        return removed;
      } catch (error) {
        restoreAfterFailedMutation(() => {
          if (!removed || !previous || state.applied[recordId]) return false;
          state.applied[recordId] = previous;
          return true;
        }, 'applied', [], [recordId]);
        throw error;
      }
    });
  }

  function removeCandidateDurably(novel, candidateId) {
    return runSerializedDurableMutation(async () => {
      const key = String(candidateId || '');
      const previous = state.candidates[key] ? cloneJson(state.candidates[key]) : null;
      const linkedApplied = snapshotAppliedRecordsForCandidateIds([key]);
      const removed = removeCandidate(novel, key);
      try {
        await flush();
        return removed;
      } catch (error) {
        restoreAfterFailedMutation(() => {
          if (!previous || state.candidates[key]) return false;
          state.candidates[key] = previous;
          for (const [recordId, record] of linkedApplied) state.applied[recordId] = record;
          return true;
        }, ['candidates','applied'], [key], linkedApplied.map(([recordId]) => recordId));
        throw error;
      }
    });
  }


  function removeCandidateGroupDurably(novel, candidateIds = []) {
    return runSerializedDurableMutation(async () => {
      const ids = Array.from(new Set((Array.isArray(candidateIds) ? candidateIds : []).map(value => String(value || '')).filter(Boolean))).slice(0,100);
      const previousCandidates = ids.map(candidateId => [candidateId, state.candidates[candidateId] ? cloneJson(state.candidates[candidateId]) : null]);
      const linkedApplied = snapshotAppliedRecordsForCandidateIds(ids);
      const removed = removeCandidateGroup(novel, ids);
      try {
        await flush();
        return removed;
      } catch (error) {
        restoreAfterFailedMutation(() => {
          let restored = false;
          for (const [candidateId, candidate] of previousCandidates) {
            if (candidate && !state.candidates[candidateId]) { state.candidates[candidateId] = candidate; restored = true; }
          }
          for (const [recordId, record] of linkedApplied) { state.applied[recordId] = record; restored = true; }
          return restored;
        }, ['candidates','applied'], ids, linkedApplied.map(([recordId]) => recordId));
        throw error;
      }
    });
  }

  function saveManualMetadataDurably(novel, input = {}) {
    return runSerializedDurableMutation(async () => {
      const previousId = findRecordIdForNovel(novel);
      const previous = previousId ? cloneJson(state.applied[previousId]) : null;
      const applied = saveManualMetadata(novel, input);
      const recordId = applied.id;
      const mutationStamp = applied.updatedAt;
      try {
        await flush();
        return applied;
      } catch (error) {
        restoreAfterFailedMutation(() => {
          const current = state.applied[recordId];
          if (!current || current.updatedAt !== mutationStamp || current.providerId !== 'manual') return false;
          if (previous) state.applied[recordId] = previous;
          else delete state.applied[recordId];
          return true;
        }, 'applied', [], [recordId]);
        throw error;
      }
    });
  }


  const {getStorageStatsSummary,getStorageStats,getRuntimeMemoryStatus} = createMetadataStoreDiagnostics(() => ({candidateRecordManager,appliedRecordManager,candidateShardStore,appliedShardStore,state,getRevision,getAppliedRevision,getCandidateRevision,getSettingsRevision,maxCandidateResidentBytes,mainDirty,candidateDirty,appliedDirty,writing,generation,candidateMaintenanceManager,providerSettingsManager,lastCompression,fileBytesSync,storePath,lastAppliedCompression,compressedStorePath,appliedStorePath,protectedCandidateIds,maxCandidates,maxCandidatesPerWork,candidateLoadSource,candidateLoadSeen,candidateLoadRemoved,
    getCandidateStartupDiagnostics:() => ({ready:initialized&&!closed,closed,asynchronous:startupAsync,
      totalMs:Math.round(startupTotalMs * 100) / 100,candidateLoadMs:Math.round(startupCandidateLoadMs * 100) / 100,
      candidateSource:candidateLoadSource,ipcOutputBytes:startupCandidateIpcOutputBytes,ipcParseMs:startupCandidateIpcParseMs}),loadedSource,appliedLoadedSource,compressionLevel,METADATA_CANDIDATE_MAINTENANCE_PASS,METADATA_COMPRESSED_STORE_PASS,V675_METADATA_COMPACT_INDEX_PASS,V675_METADATA_STARTUP_BOUND_PASS,V676_METADATA_BOUNDED_SHARD_LOAD_PASS,V677_METADATA_HARD_RESIDENT_BOUND_PASS,V677_METADATA_INCREMENTAL_EVICTION_PASS,V677_METADATA_APPLIED_PROVENANCE_PASS,METADATA_APPLIED_SHARD_PASS,METADATA_APPLIED_SHARD_V2_PASS,METADATA_APPLIED_RESIDENT_BOUND_PASS,METADATA_CANDIDATE_SHARD_PASS}));

  function buildCandidateCleanupPlan(policy = {}, context = {}) {
    return candidateMaintenanceManager.buildCandidateCleanupPlan(policy, context);
  }

  function buildCandidateCleanupPlanAsync(policy = {}, context = {}) {
    return candidateMaintenanceManager.buildCandidateCleanupPlanAsync(policy, context);
  }

  function cleanupCandidatesDurably(policy = {}, context = {}) {
    return candidateMaintenanceManager.cleanupCandidatesDurably(policy, context);
  }

  function rewriteCompressedDurably() {
    return runSerializedDurableMutation(async () => {
      mainDirty = true;
      candidateDirty = true;
      candidateShardStore.markAll(state.candidates || {});
      appliedDirty = true;
      appliedShardStore.markAll(state.applied || {});
      await flush();
      return getStorageStats();
    });
  }

  function getProviderSettings(providerId) { return providerSettingsManager.getProviderSettings(providerId); }
  function setProviderSettings(providerId, patch = {}) { return providerSettingsManager.setProviderSettings(providerId, patch); }
  function setProviderSettingsDurably(providerId, patch = {}) { return providerSettingsManager.setProviderSettingsDurably(providerId, patch); }
  function getProviderDefinition(providerId) { return providerSettingsManager.getProviderDefinition(providerId); }
  function listProviderDefinitions() { return providerSettingsManager.listProviderDefinitions(); }
  function setProviderDefinition(providerId, definition) { return providerSettingsManager.setProviderDefinition(providerId, definition); }
  function setProviderDefinitionDurably(providerId, definition) { return providerSettingsManager.setProviderDefinitionDurably(providerId, definition); }
  function removeProviderDefinition(providerId) { return providerSettingsManager.removeProviderDefinition(providerId); }
  function removeProviderDefinitionDurably(providerId) { return providerSettingsManager.removeProviderDefinitionDurably(providerId); }

  appliedRecordManager = createMetadataAppliedRecordManager({
    getAppliedState:() => state.applied,
    getCandidateState:() => state.candidates,
    getAppliedRevision,
    cloneJson,
    onCoverAccessDirty:() => { candidateRecordManager?.markCoverAccessDirty(); },
    presentationChangeLimit:options.appliedPresentationChangeLimit
  });
  candidateRecordManager = createMetadataCandidateRecordManager({
    getCandidateState:() => state.candidates,
    getAppliedState:() => state.applied,
    isProtectedCandidateId,
    maxCandidates,
    maxCandidatesPerWork,
    maxCandidateResidentBytes
  });
  candidateMaintenanceManager = createMetadataCandidateMaintenanceManager({
    getCandidatesState:() => state.candidates,
    getCandidateRevision,
    getProtectedCandidateIds:protectedCandidateIds,
    runSerializedDurableMutation,
    deleteCandidateRecord,
    markDirty,
    setMainDirty:value => { mainDirty = !!value; },
    flush,
    restoreAfterFailedMutation,
    getStorageStats,
    maintenancePass:METADATA_CANDIDATE_MAINTENANCE_PASS,
    backgroundPlanPass:METADATA_CLEANUP_BACKGROUND_PLAN_PASS,
    cleanupPlanCacheTtlMs:options.cleanupPlanCacheTtlMs,
    cleanupPlanCacheMaxEntries:options.cleanupPlanCacheMaxEntries,
    cleanupPlanCacheMaxRemovalRefs:options.cleanupPlanCacheMaxRemovalRefs
  });
  providerSettingsManager = createMetadataProviderSettingsManager({
    getSettingsState:() => state.settings,
    markDirty,
    runSerializedDurableMutation,
    flush,
    restoreAfterFailedMutation,
    cloneJson,
    providerSettingsPass:METADATA_PROVIDER_SETTINGS_PASS
  });

  const variantInheritanceManager = createMetadataVariantInheritanceManager({
    getOwned:getOwnedAppliedForNovel,
    getRecord:recordId => state.applied[recordId],
    setRecord:setAppliedRecord,
    deleteRecord:deleteAppliedRecord,
    markDirty, flush, runSerializedDurableMutation, cloneJson
  });
  const inheritVariantMetadataDurably = variantInheritanceManager.inherit;

  const sourceBindings=createMetadataSourceBindingManager({getAppliedState:()=>state.applied,getCandidateState:()=>state.candidates,getAppliedRevision,setAppliedRecord,setCandidateRecord,getAppliedForNovel,markDirty,runSerializedDurableMutation,flush,restoreAfterFailedMutation});

  let initialized = false;
  let initializing = null;
  const finalizeInitialization = () => {
    if (closed || initializationAbort.signal.aborted) throw Object.assign(new Error('metadata initialization cancelled'), {name:'AbortError',code:'METADATA_STORE_CLOSED'});
    startupTotalMs = Number(process.hrtime.bigint() - startupStartedAt) / 1e6;
    initialized = true;
    if (mainDirty || candidateDirty || appliedDirty) {
      const migration = setImmediate(() => { if(closed)return; void flush().catch(error => logger.warn?.('metadata compressed store migration failed:', error && error.message || error)); });
      migration.unref?.();
    }
  };
  const completeLoad = (iterator, loaded) => {
    const completion = iterator.next(loaded);
    if (!completion.done) throw new Error('metadata initialization yielded unexpectedly');
    finalizeInitialization();
  };
  const loadSync = () => {
    const iterator = loadFlow();
    const request = iterator.next().value;
    const loaded = request.hasCandidates
      ? candidateShardStore.loadBoundedIsolated(request.manifest, request.legacyCandidates, request.options)
      : candidateShardStore.initializeEmpty();
    completeLoad(iterator, loaded);
  };
  const initializeAsync = () => {
    if (closed) return Promise.reject(Object.assign(new Error('metadata store is closed'), {code:'METADATA_STORE_CLOSED'}));
    if (initialized) return Promise.resolve();
    if (initializing) return initializing;
    startupAsync = true;
    initializing = (async () => {
      const iterator = loadFlow();
      const request = iterator.next().value;
      const loaded = request.hasCandidates
        ? await candidateShardStore.loadBoundedIsolatedAsync(request.manifest, request.legacyCandidates, {...request.options,signal:initializationAbort.signal})
        : candidateShardStore.initializeEmpty();
      completeLoad(iterator, loaded);
    })();
    return initializing;
  };
  if (options.deferStartupLoad !== true) loadSync();
  const collectionState = createMetadataWorkCollectionState({ getState:() => state, changed:() => markDirty('collection'), aliasesForNovel:aliasList, getApplied:getAppliedForNovel, hasCandidate:hasCandidateForNovel });
  const api = { initializeAsync, isInitialized:() => initialized && !closed,
    getStartupDiagnostics:() => ({pass:'v1061-metadata-async-startup-before-listen-pass',ready:initialized && !closed,closed,
      asynchronous:startupAsync,totalMs:Math.round(startupTotalMs * 100) / 100,
      candidateLoadMs:Math.round(startupCandidateLoadMs * 100) / 100,
      candidateSource:candidateLoadSource,ipcOutputBytes:startupCandidateIpcOutputBytes,ipcParseMs:startupCandidateIpcParseMs}), reconcileSourceBindings:sourceBindings.reconcile,listOrphanAppliedRecords:sourceBindings.list,relinkAppliedRecordDurably:sourceBindings.relink, getCollectionState:collectionState.get, recordCollectionOutcome:collectionState.recordOutcome, importCollectionHistory:collectionState.importHistory, getCollectionRevision:() => `${getAppliedRevision()}:${getCandidateRevision()}:${Number(state.revisions.collection) || 0}`, getRevision, getAppliedRevision, getAppliedPresentationChangesSince, getCandidateRevision, getSettingsRevision, getAppliedForNovel, getOwnedAppliedForNovel, inheritVariantMetadataDurably, hasCandidateForNovel, hasCollectedMetadataForNovel, enrichNovel, saveCandidate, listCandidatesForNovel, applyCandidate, applyCandidateDurably, applyCandidateGroup, applyCandidateGroupDurably, applyCandidateComposition, applyCandidateCompositionDurably, removeCandidate, removeCandidateDurably, removeCandidateGroup, removeCandidateGroupDurably, saveManualMetadata, saveManualMetadataDurably, removeApplied, removeAppliedDurably, updateCandidateCoverError, updateCandidateCover, getProviderSettings, setProviderSettings, setProviderSettingsDurably, getProviderDefinition, listProviderDefinitions, setProviderDefinition, setProviderDefinitionDurably, removeProviderDefinition, removeProviderDefinitionDurably, normalizeWorkKey, metadataContentFingerprint, metadataEquivalenceFingerprint, candidateMatchesNovel, availableMetadataFields, hasCoverAsset, canAccessCover, createCoverAccessScope, canAccessCoverWithScope, getStorageStats, getStorageStatsSummary, getRuntimeMemoryStatus, buildCandidateCleanupPlan, buildCandidateCleanupPlanAsync, cleanupCandidatesDurably, rewriteCompressedDurably, flush, close, getPersistenceStatus, fields:METADATA_FIELDS, pass:METADATA_STORE_PASS, persistencePass:METADATA_STORE_ASYNC_PERSISTENCE_PASS, collectedCandidateRetentionPass:METADATA_COLLECTED_CANDIDATE_RETENTION_PASS, candidateDedupPass:METADATA_CANDIDATE_DEDUP_PASS, manualEditPass:METADATA_MANUAL_EDIT_PASS, candidateDeletePass:METADATA_CANDIDATE_DELETE_PASS, equivalentGroupPass:METADATA_EQUIVALENT_GROUP_PASS, compressedStorePass:METADATA_COMPRESSED_STORE_PASS, maintenancePass:METADATA_CANDIDATE_MAINTENANCE_PASS, presentationRevisionPass:METADATA_PRESENTATION_REVISION_PASS, singleSerializeWritePass:METADATA_SINGLE_SERIALIZE_WRITE_PASS, startupCompactionPass:METADATA_STARTUP_COMPACTION_PASS, unionFindCompactionPass:METADATA_UNION_FIND_COMPACTION_PASS, appliedShardPass:METADATA_APPLIED_SHARD_PASS, candidateShardPass:METADATA_CANDIDATE_SHARD_PASS, cleanupBackgroundPlanPass:METADATA_CLEANUP_BACKGROUND_PLAN_PASS, candidateMaintenanceManagerPass:METADATA_CANDIDATE_MAINTENANCE_MANAGER_PASS, candidateRecordManagerPass:METADATA_CANDIDATE_RECORD_MANAGER_PASS, providerSettingsManagerPass:METADATA_PROVIDER_SETTINGS_MANAGER_PASS, appliedRecordManagerPass:METADATA_APPLIED_RECORD_MANAGER_PASS, incrementalIndexPass:METADATA_INCREMENTAL_INDEX_PASS, appliedIncrementalIndexPass:METADATA_APPLIED_INCREMENTAL_INDEX_PASS, compactIndexPass:V675_METADATA_COMPACT_INDEX_PASS, startupBoundPass:V675_METADATA_STARTUP_BOUND_PASS, boundedShardLoadPass:V676_METADATA_BOUNDED_SHARD_LOAD_PASS, hardResidentBoundPass:V677_METADATA_HARD_RESIDENT_BOUND_PASS, incrementalEvictionPass:V677_METADATA_INCREMENTAL_EVICTION_PASS, appliedProvenancePass:V677_METADATA_APPLIED_PROVENANCE_PASS, appliedShardV2Pass:METADATA_APPLIED_SHARD_V2_PASS, appliedResidentBoundPass:METADATA_APPLIED_RESIDENT_BOUND_PASS };
  for (const name of ['saveCandidate','applyCandidate','applyCandidateGroup','applyCandidateComposition','removeCandidate','removeCandidateGroup','saveManualMetadata','removeApplied','updateCandidateCoverError','updateCandidateCover',
    'applyCandidateDurably','applyCandidateGroupDurably','applyCandidateCompositionDurably','removeCandidateDurably','removeCandidateGroupDurably','saveManualMetadataDurably','removeAppliedDurably','relinkAppliedRecordDurably']) {
    const mutate = api[name];
    api[name] = (...args) => { if(!initialized||closed)throw Object.assign(new Error("metadata store is not ready"),{code:"METADATA_STORE_NOT_READY"}); assertMetadataWriteAuthority(); return mutate(...args); };
  }
  for(const name of ['recordCollectionOutcome','importCollectionHistory','setProviderSettings','setProviderSettingsDurably','setProviderDefinition','setProviderDefinitionDurably','removeProviderDefinition','removeProviderDefinitionDurably','cleanupCandidatesDurably','rewriteCompressedDurably','reconcileSourceBindings']){
    const mutate=api[name];
    api[name]=(...args)=>{if(!initialized||closed)throw Object.assign(new Error('metadata store is not ready'),{code:'METADATA_STORE_NOT_READY'});return mutate(...args);};
  }
  return api;

}

module.exports = { METADATA_CANDIDATE_RECORD_MANAGER_PASS, METADATA_CANDIDATE_MAINTENANCE_MANAGER_PASS, METADATA_PROVIDER_SETTINGS_MANAGER_PASS, METADATA_APPLIED_RECORD_MANAGER_PASS, cleanProviderCandidateTitle, extractProviderCandidateTitleBadges, normalizeTitleNormalizationSettings, METADATA_TITLE_NORMALIZATION_SETTINGS_PASS, V687_METADATA_FIELD_COMPOSITION_PASS, V677_METADATA_HARD_RESIDENT_BOUND_PASS, V677_METADATA_INCREMENTAL_EVICTION_PASS, V677_METADATA_APPLIED_PROVENANCE_PASS, V675_METADATA_COMPACT_INDEX_PASS, V675_METADATA_STARTUP_BOUND_PASS, METADATA_STORE_PASS, METADATA_APPLIED_SHARD_PASS, METADATA_APPLIED_SHARD_V2_PASS, METADATA_APPLIED_RESIDENT_BOUND_PASS, METADATA_CANDIDATE_SHARD_PASS, METADATA_UNION_FIND_COMPACTION_PASS, METADATA_CLEANUP_BACKGROUND_PLAN_PASS, METADATA_INCREMENTAL_INDEX_PASS, METADATA_APPLIED_INCREMENTAL_INDEX_PASS, METADATA_PRESENTATION_REVISION_PASS, METADATA_SINGLE_SERIALIZE_WRITE_PASS, METADATA_STARTUP_COMPACTION_PASS, METADATA_STORE_ASYNC_PERSISTENCE_PASS, METADATA_COLLECTED_CANDIDATE_RETENTION_PASS, METADATA_CANDIDATE_DEDUP_PASS, METADATA_MANUAL_EDIT_PASS, METADATA_CANDIDATE_DELETE_PASS, METADATA_EQUIVALENT_GROUP_PASS, METADATA_COMPRESSED_STORE_PASS, METADATA_CANDIDATE_MAINTENANCE_PASS, METADATA_FIELDS, createMetadataStoreService, normalizeWorkKey, metadataContentFingerprint, metadataEquivalenceFingerprint, availableMetadataFields };
