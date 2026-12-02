'use strict';

// Only the node launcher performs asynchronous pre-initialization. Direct
// require('./app') consumers retain their existing synchronous contract.
const paths = require('../config/paths');
const { createMetadataStoreService } = require('./metadata-store-service');
let preparedStore = null;

function createConfiguredMetadataStore(options = {}) {
  return createMetadataStoreService({
    storePath: paths.METADATA_STORE_PATH,
    appliedStorePath: paths.METADATA_APPLIED_STORE_PATH,
    logger: console,
    maxCandidates: process.env.METADATA_MAX_CANDIDATES,
    maxCandidatesPerWork: process.env.METADATA_MAX_CANDIDATES_PER_WORK,
    maxCandidateResidentBytes: process.env.METADATA_MAX_CANDIDATE_RESIDENT_BYTES,
    maxAppliedResidentSynopsisBytes: process.env.METADATA_MAX_APPLIED_SYNOPSIS_RESIDENT_BYTES,
    cleanupPlanCacheTtlMs: process.env.METADATA_CLEANUP_PLAN_CACHE_TTL_MS,
    cleanupPlanCacheMaxEntries: process.env.METADATA_CLEANUP_PLAN_CACHE_MAX_ENTRIES,
    cleanupPlanCacheMaxRemovalRefs: process.env.METADATA_CLEANUP_PLAN_CACHE_MAX_REMOVAL_REFS,
    compressionLevel: process.env.METADATA_STORE_COMPRESSION_LEVEL,
    maxShardUncompressedBytes:process.env.METADATA_MAX_CANDIDATE_SHARD_BYTES,
    workerHeapMb:process.env.METADATA_CANDIDATE_LOADER_HEAP_MB,
    isolatedTimeoutMs:process.env.METADATA_CANDIDATE_BOOT_TIMEOUT_MS,
    ...options
  });
}
function prepareMetadataStore(store) {
  if (preparedStore) throw new Error('metadata startup store is already prepared');
  if (!store?.isInitialized?.()) throw new Error('cannot publish uninitialized metadata store');
  preparedStore = store;
}
function takePreparedMetadataStore() {
  const store = preparedStore;
  preparedStore = null;
  return store;
}
module.exports = {createConfiguredMetadataStore, prepareMetadataStore, takePreparedMetadataStore};
