'use strict';

const fs = require('fs');
const { randomUUID } = require('crypto');
const {directorySignature,legacyDirectorySignature} = require('./library-incremental-scan');

const LIBRARY_SNAPSHOT_COORDINATOR_PASS = 'v831-library-snapshot-coordinator-pass';

function createLibrarySnapshotCoordinator(options = {}) {
  const {
    libraryPath,
    libraryCache,
    metrics,
    buildLibraryDetailedAsync,
    refreshNovelIndexes,
    invalidateMutationOverlayCaches,
    clearLibrarySignatureCheckHandle,
    resetLibrarySignatureSweep,
    getLibraryRootSignature,
    scheduleDurableCatalogPersist,
    deepSignatureBaseTtlMs,
    coldFailureBackoffBaseMs,
    coldFailureBackoffMaxMs
  } = options;
  if (!libraryPath || !libraryCache || !metrics) throw new Error('library snapshot coordinator dependencies are required');

  function recordColdBuildFailure(error) {
    if (libraryCache.data) return;
    libraryCache.coldFailureCount = Math.min(32, Math.max(0, Number(libraryCache.coldFailureCount) || 0) + 1);
    const exponent = Math.max(0, libraryCache.coldFailureCount - 1);
    const delayMs = Math.min(coldFailureBackoffMaxMs, coldFailureBackoffBaseMs * (2 ** Math.min(10, exponent)));
    libraryCache.coldFailureBackoffUntil = Date.now() + delayMs;
    libraryCache.lastColdFailureAt = Date.now();
    libraryCache.lastColdFailureCode = String(error && error.code || 'LIBRARY_COLD_BUILD_FAILED').slice(0, 120);
  }

  function resetColdBuildFailure() {
    libraryCache.coldFailureCount = 0;
    libraryCache.coldFailureBackoffUntil = 0;
    libraryCache.lastColdFailureAt = 0;
    libraryCache.lastColdFailureCode = '';
  }

  function commitLibrarySnapshot(data, signature, startedAt, now = Date.now(), snapshotMeta = {}) {
    clearLibrarySignatureCheckHandle();
    libraryCache.signatureGeneration += 1;
    resetLibrarySignatureSweep();
    const nextGeneration = Math.max(0, Number(libraryCache.mutationGeneration) || 0);
    const unchanged = snapshotMeta.catalogUnchanged === true && libraryCache.data === data
      && libraryCache.catalogGeneration === nextGeneration && !!libraryCache.catalogSnapshotId;
    const nextSignatures = snapshotMeta.directorySignatures;
    const sameSignatures = unchanged && String(signature || libraryCache.signature) === libraryCache.signature
      && nextSignatures instanceof Map && nextSignatures.size === libraryCache.directorySignatures.size
      && Array.from(nextSignatures).every(([key, value]) => libraryCache.directorySignatures.get(key) === value);
    const needsPersist = !sameSignatures;
    libraryCache.catalogGeneration = nextGeneration;
    // A nested edit need not change the root directory mtime or novel count.
    if (!unchanged) libraryCache.catalogSnapshotId = randomUUID();
    libraryCache.data = data;
    libraryCache.directorySignatures = snapshotMeta.directorySignatures instanceof Map
      ? snapshotMeta.directorySignatures
      : libraryCache.directorySignatures;
    libraryCache.titleData = Array.isArray(snapshotMeta.titleData)
      ? snapshotMeta.titleData
      : libraryCache.titleData;
    if (!unchanged) {
      refreshNovelIndexes(data);
      invalidateMutationOverlayCaches();
    }
    libraryCache.lastDeepSignatureCheckAt = now;
    libraryCache.time = now;
    libraryCache.signature = String(signature || getLibraryRootSignature());
    libraryCache.buildCount += 1;
    libraryCache.lastBuildMs = Math.max(0, Date.now() - startedAt);
    libraryCache.lastBuildAt = now;
    if (snapshotMeta.fullScan === true) libraryCache.lastFullScanAt = now;
    if (needsPersist) libraryCache.lastCatalogChangeAt = now;
    libraryCache.lastRefreshError = '';
    libraryCache.effectiveDeepSignatureCheckTtlMs = deepSignatureBaseTtlMs;
    libraryCache.lastSignatureChangedPath = '';
    resetColdBuildFailure();
    if (needsPersist) scheduleDurableCatalogPersist();
    if (libraryCache.buildProgress) libraryCache.buildProgress.completedAt = now;
    if (!unchanged) options.onSnapshotCommitted?.(data);
    return data;
  }

  async function buildAndCommitLibrarySnapshotAsync(expectedGeneration = libraryCache.signatureGeneration, reason = 'manual-refresh') {
    const startedAt = Date.now();
    const rootStat = await fs.promises.stat(libraryPath,{bigint:true});
    if (!rootStat.isDirectory()) throw new Error('library root is not a directory');
    const signature = directorySignature(rootStat);
    const snapshot = await buildLibraryDetailedAsync(reason);
    const afterStat = await fs.promises.stat(libraryPath,{bigint:true});
    if (!afterStat.isDirectory()) throw new Error('library root became unavailable');
    const afterSignature = directorySignature(afterStat);
    if (afterSignature !== signature) {
      const error = new Error('library root changed during scan');
      error.code = 'LIBRARY_SCAN_CHANGED';
      throw error;
    }
    if (expectedGeneration !== libraryCache.signatureGeneration) {
      const error = new Error('library scan invalidated before commit');
      error.code = 'LIBRARY_SCAN_STALE';
      throw error;
    }
    return commitLibrarySnapshot(snapshot.data, legacyDirectorySignature(afterStat), startedAt, Date.now(), snapshot);
  }

  async function refreshLibraryCacheAsync(reason = 'manual-refresh') {
    if (libraryCache.buildPromise) {
      metrics.asyncBuildInflightJoins += 1;
      // An operator asking for full verification must not accidentally join
      // an incremental refresh and get only directory-level verification.
      if (!String(reason).startsWith('async-signature-changed:') &&
          String(libraryCache.lastRefreshReason).startsWith('async-signature-changed:')) {
        await libraryCache.buildPromise.catch(() => {});
        return refreshLibraryCacheAsync(reason);
      }
      return libraryCache.buildPromise;
    }
    if (libraryCache.refreshHandle) {
      try { clearImmediate(libraryCache.refreshHandle); } catch {}
    }
    libraryCache.refreshHandle = null;
    libraryCache.refreshScheduled = false;
    libraryCache.refreshInProgress = true;
    libraryCache.lastRefreshReason = String(reason || 'manual-refresh');
    metrics.asyncBuildsStarted += 1;
    const expectedGeneration = libraryCache.signatureGeneration;
    const release = options.resourceScheduler?.track('library-refresh') || (()=>{});
    const task = buildAndCommitLibrarySnapshotAsync(expectedGeneration,reason)
      .then(data => {
        metrics.asyncBuildsCompleted += 1;
        metrics.backgroundRefreshCompleted += 1;
        return data;
      })
      .catch(error => {
        libraryCache.lastRefreshError = error && error.message || String(error || 'library refresh failed');
        metrics.asyncBuildsFailed += 1;
        metrics.backgroundRefreshFailed += 1;
        recordColdBuildFailure(error);
        throw error;
      })
      .finally(() => {
        release();
        libraryCache.refreshInProgress = false;
        if (libraryCache.buildPromise === task) libraryCache.buildPromise = null;
        if (libraryCache.refreshAfterBuild) {
          libraryCache.refreshAfterBuild = false;
          scheduleLibraryRefresh('post-invalidation-refresh');
        }
      });
    libraryCache.buildPromise = task;
    return task;
  }

  function scheduleLibraryRefresh(reason = 'filesystem-change') {
    if (libraryCache.refreshScheduled || libraryCache.refreshInProgress) return false;
    libraryCache.refreshScheduled = true;
    libraryCache.lastRefreshReason = String(reason || 'filesystem-change');
    metrics.backgroundRefreshScheduled += 1;
    libraryCache.refreshHandle = setImmediate(() => {
      libraryCache.refreshHandle = null;
      libraryCache.refreshScheduled = false;
      void refreshLibraryCacheAsync(reason).catch(() => {});
    });
    if (libraryCache.refreshHandle && typeof libraryCache.refreshHandle.unref === 'function') libraryCache.refreshHandle.unref();
    return true;
  }

  return {
    pass:LIBRARY_SNAPSHOT_COORDINATOR_PASS,
    recordColdBuildFailure,
    resetColdBuildFailure,
    commitLibrarySnapshot,
    buildAndCommitLibrarySnapshotAsync,
    refreshLibraryCacheAsync,
    scheduleLibraryRefresh
  };
}

module.exports = { LIBRARY_SNAPSHOT_COORDINATOR_PASS, createLibrarySnapshotCoordinator };
