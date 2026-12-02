'use strict';

const LIBRARY_RUNTIME_MEMORY_STATUS_PASS = 'v858-library-runtime-memory-status-pass';

function createLibraryRuntimeMemoryStatus(options = {}) {
  const libraryCache = options.libraryCache || {};
  return function getRuntimeMemoryStatus() {
    return {
      pass:LIBRARY_RUNTIME_MEMORY_STATUS_PASS,
      novelCount:Array.isArray(libraryCache.data) ? libraryCache.data.length : 0,
      titleIndexCount:Array.isArray(libraryCache.titleData) ? libraryCache.titleData.length : 0,
      aliasIndexCount:libraryCache.novelByAlias instanceof Map ? libraryCache.novelByAlias.size : 0,
      directorySignatureCount:libraryCache.directorySignatures ? libraryCache.directorySignatures.size : 0,
      mutationTombstoneCount:Array.isArray(libraryCache.mutationTombstones) ? libraryCache.mutationTombstones.length : 0,
      signaturePriorityCount:libraryCache.signaturePriorityPaths ? libraryCache.signaturePriorityPaths.size : 0,
      dirScanCacheEntries:0,
      refreshScheduled:!!libraryCache.refreshScheduled,
      refreshInProgress:!!libraryCache.refreshInProgress,
      asyncBuildInProgress:!!libraryCache.buildPromise
    };
  };
}

module.exports = { LIBRARY_RUNTIME_MEMORY_STATUS_PASS, createLibraryRuntimeMemoryStatus };
