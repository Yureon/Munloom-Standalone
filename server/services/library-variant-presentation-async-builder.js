'use strict';

const { createHash } = require('crypto');

const { createLibraryVariantPresentationWorkerPool } = require('./library-variant-presentation-worker-pool');
const { createLibraryVariantPresentationSnapshotCache } = require('./library-variant-presentation-snapshot-cache');
const {
  projectNovelForVariantWorker,
  projectFingerprintForVariantWorker,
  projectPreferenceSnapshotForVariantWorker,
  hydrateVariantWorkerPresentation,
  hydrateVariantWorkerTopology
} = require('./library-variant-worker-payload');

const { packVariantFingerprints } = require('./library-variant-fingerprint-transfer');

const LIBRARY_VARIANT_PRESENTATION_ASYNC_BUILDER_PASS = 'v848-library-variant-presentation-async-builder-pass';

function createLibraryVariantPresentationAsyncBuilder(options = {}) {
  const enrichNovel = typeof options.enrichNovel === 'function' ? options.enrichNovel : (novel => novel);
  const fingerprintService = options.libraryContentFingerprintService || null;
  const preferenceService = options.libraryVariantPreferenceService || null;
  const workerPool = options.variantWorkerPool || createLibraryVariantPresentationWorkerPool({
    maxWorkers:options.variantWorkerCount,
    maxPending:options.variantWorkerMaxPending,
    idleWorkerTtlMs:options.variantWorkerIdleTtlMs
  });
  const snapshotCache = options.variantSnapshotCache || createLibraryVariantPresentationSnapshotCache({
    filePath:options.variantSnapshotCachePath,
    enabled:options.variantSnapshotCacheEnabled,
    compressionLevel:options.variantSnapshotCompressionLevel,
    writeDelayMs:options.variantSnapshotWriteDelayMs,
    logger:options.logger
  });
  const libraryService = options.libraryService || null;

  const sourceKeys = new WeakMap();
  const membershipIndexes = new WeakMap();

  function getSnapshotKey(source, revisions = {}) {
    if (!Array.isArray(source) || !libraryService || typeof libraryService.getLibraryCached !== 'function' || typeof libraryService.getCacheStatus !== 'function') return null;
    try {
      const canonical = libraryService.getLibraryCached();
      if (!Array.isArray(canonical)) return null;
      let members = membershipIndexes.get(canonical);
      if (!members) { members = new Map(canonical.map(novel => [String(novel.id || ''), novel])); membershipIndexes.set(canonical, members); }
      // Persist only canonical rows; two equally-sized ACL subsets must never share a snapshot.
      for (const novel of source) if (!novel?.id || members.get(String(novel.id)) !== novel) return null;
      const status = libraryService.getCacheStatus();
      const signature = String(status && status.libraryCache && status.libraryCache.signature || '');
      if (!signature) return null;
      const catalogSnapshotId = String(status.libraryCache.catalogSnapshotId || signature);
      let identity = sourceKeys.get(source);
      if (!identity || identity.catalogSnapshotId !== catalogSnapshotId) {
        const hash = createHash('sha256');
        for (const novel of source) hash.update(JSON.stringify(projectNovelForVariantWorker(novel))).update('\n');
        identity = { catalogSnapshotId, scopeHash:hash.digest('hex') };
        sourceKeys.set(source, identity);
      }
      return { ...identity,
        signature,
        sourceCount:source.length,
        metadataRevision:Math.max(0, Number(revisions.metadataRevision) || 0),
        fingerprintRevision:Math.max(0, Number(revisions.fingerprintRevision) || 0),
        preferenceRevision:Math.max(0, Number(revisions.preferenceRevision) || 0)
      };
    } catch {
      return null;
    }
  }

  // Keep transport-only arrays out of the async build continuation.
  function dispatchWorker(source, enriched) {
    const library = enriched.map(projectNovelForVariantWorker);
    const rawFingerprints = fingerprintService && typeof fingerprintService.getCached === 'function'
      ? source.map(novel => fingerprintService.getCached(novel, { queueRefresh:false }) || null)
      : source.map(novel => novel && novel.contentFingerprint || null);
    const usePacked = workerPool.supportsPackedFingerprints === true && process.env.LIBRARY_VARIANT_PACKED_TRANSFER !== '0';
    const { transferList, ...fingerprintPayload } = usePacked ? packVariantFingerprints(rawFingerprints)
      : { fingerprints:rawFingerprints.map(projectFingerprintForVariantWorker), transferList:[] };
    rawFingerprints.length = 0;
    const preferenceSnapshot = projectPreferenceSnapshotForVariantWorker(preferenceService && typeof preferenceService.list === 'function'
      ? preferenceService.list()
      : {});
    return workerPool.run({ library, ...fingerprintPayload, preferenceSnapshot }, transferList);
  }

  async function build(filtered, revisions = {}) {
    const source = Array.isArray(filtered) ? filtered : [];
    const enriched = source.map(enrichNovel);
    const snapshotKey = getSnapshotKey(source, revisions);
    if (snapshotKey) {
      const snapshot = await snapshotCache.read(snapshotKey);
      if (snapshot) {
        return {
          pass:LIBRARY_VARIANT_PRESENTATION_ASYNC_BUILDER_PASS,
          snapshotHit:true,
          value:hydrateVariantWorkerPresentation(snapshot.value, enriched),
          topology:hydrateVariantWorkerTopology(snapshot.topology),
          enriched
        };
      }
    }
    const result = await dispatchWorker(source, enriched);
    if (snapshotKey && result && result.value && result.topology) {
      const currentKey = getSnapshotKey(source, revisions);
      if (currentKey && currentKey.catalogSnapshotId === snapshotKey.catalogSnapshotId && currentKey.scopeHash === snapshotKey.scopeHash)
        snapshotCache.scheduleWrite(snapshotKey, { value:result.value, topology:result.topology });
    }
    const value = hydrateVariantWorkerPresentation(result && result.value, enriched);
    const topology = hydrateVariantWorkerTopology(result && result.topology);
    return { ...result, value, topology, enriched, pass:LIBRARY_VARIANT_PRESENTATION_ASYNC_BUILDER_PASS };
  }

  return {
    pass:LIBRARY_VARIANT_PRESENTATION_ASYNC_BUILDER_PASS,
    build,
    getStatus:() => {
      const worker = workerPool && typeof workerPool.getStatus === 'function' ? workerPool.getStatus() : null;
      return { ...(worker || {}), worker, snapshot:snapshotCache && typeof snapshotCache.getStatus === 'function' ? snapshotCache.getStatus() : null };
    },
    flushSnapshot:() => snapshotCache && typeof snapshotCache.flush === 'function' ? snapshotCache.flush() : Promise.resolve(),
    close:async () => {
      await Promise.allSettled([
        workerPool && typeof workerPool.close === 'function' ? workerPool.close() : Promise.resolve(),
        snapshotCache && typeof snapshotCache.close === 'function' ? snapshotCache.close() : Promise.resolve()
      ]);
    }
  };
}

module.exports = { LIBRARY_VARIANT_PRESENTATION_ASYNC_BUILDER_PASS, createLibraryVariantPresentationAsyncBuilder };
