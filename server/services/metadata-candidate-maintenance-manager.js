'use strict';

const crypto = require('crypto');
const {
  boundedInteger,
  candidateTimestampMs,
  candidateRecency,
  yieldToEventLoop,
  retainBoundedCandidate,
  estimateCandidateLogicalBytes
} = require('./metadata-store-record-utils');

const METADATA_CANDIDATE_MAINTENANCE_MANAGER_PASS = 'v823-metadata-candidate-maintenance-manager-pass';
const CLEANUP_REMOVAL_IDS = Symbol('metadataCleanupRemovalIds');

function clampInteger(value, fallback, min, max) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(numeric)));
}

function createMetadataCandidateMaintenanceManager(options = {}) {
  const getCandidatesState = options.getCandidatesState;
  const getCandidateRevision = options.getCandidateRevision;
  const getProtectedCandidateIds = options.getProtectedCandidateIds;
  const runSerializedDurableMutation = options.runSerializedDurableMutation;
  const deleteCandidateRecord = options.deleteCandidateRecord;
  const markDirty = options.markDirty;
  const setMainDirty = options.setMainDirty;
  const flush = options.flush;
  const restoreAfterFailedMutation = options.restoreAfterFailedMutation;
  const getStorageStats = options.getStorageStats;
  const maintenancePass = String(options.maintenancePass || 'metadata-candidate-maintenance-pass');
  const backgroundPlanPass = String(options.backgroundPlanPass || 'metadata-cleanup-background-plan-pass');

  for (const [name, value] of Object.entries({
    getCandidatesState,
    getCandidateRevision,
    getProtectedCandidateIds,
    runSerializedDurableMutation,
    deleteCandidateRecord,
    markDirty,
    setMainDirty,
    flush,
    restoreAfterFailedMutation,
    getStorageStats
  })) {
    if (typeof value !== 'function') throw new TypeError(`metadata candidate maintenance requires ${name}`);
  }

  const cacheTtlMs = clampInteger(options.cleanupPlanCacheTtlMs, 5 * 60 * 1000, 1000, 60 * 60 * 1000);
  const cacheMaxEntries = clampInteger(options.cleanupPlanCacheMaxEntries, 4, 1, 32);
  const cacheMaxRemovalRefs = clampInteger(options.cleanupPlanCacheMaxRemovalRefs, 40000, 1, 500000);
  const cleanupPlanCache = new Map();
  let cachedRemovalRefs = 0;
  const metrics = {
    cacheHits:0,
    cacheMisses:0,
    cacheEvictions:0,
    cacheTtlEvictions:0,
    cacheBudgetEvictions:0,
    cacheInvalidations:0,
    builds:0,
    staleRetries:0,
    buildFailures:0,
    totalBuildMs:0,
    lastBuildMs:0,
    maxBuildMs:0,
    lastBuildAt:0,
    lastCandidateCount:0,
    lastRemoveCount:0
  };

  function normalizeCandidateCleanupPolicy(policy = {}) {
    return {
      olderThanDays:boundedInteger(policy.olderThanDays, 30, 1, 3650),
      orphanOlderThanDays:boundedInteger(policy.orphanOlderThanDays, 7, 1, 3650),
      keepPerWork:boundedInteger(policy.keepPerWork, 5, 0, 100),
      keepPerProvider:boundedInteger(policy.keepPerProvider, 1, 0, 20)
    };
  }

  function candidateCleanupInputs(policy = {}, context = {}) {
    const normalizedPolicy = normalizeCandidateCleanupPolicy(policy);
    const activeNovelIds = new Set((Array.isArray(context.activeNovelIds) ? context.activeNovelIds : []).map(String).filter(Boolean));
    const activeWorkKeys = new Set((Array.isArray(context.activeWorkKeys) ? context.activeWorkKeys : []).map(String).filter(Boolean));
    const protectedIds = getProtectedCandidateIds();
    const candidates = Object.values(getCandidatesState() || {}).filter(Boolean);
    return {
      policy:normalizedPolicy,
      candidates,
      activeNovelIds,
      activeWorkKeys,
      hasActiveScope:activeNovelIds.size > 0 || activeWorkKeys.size > 0,
      protectedIds,
      now:Date.now()
    };
  }

  function updateHashList(hash, prefix, values) {
    const sorted = Array.from(values).sort();
    hash.update(prefix);
    for (const value of sorted) hash.update(String(value)).update('\0');
  }

  function candidateCleanupCacheKey(candidateRevision, normalizedPolicy, activeNovelIds, activeWorkKeys) {
    const contextHash = crypto.createHash('sha256');
    updateHashList(contextHash, 'novels\0', activeNovelIds);
    updateHashList(contextHash, 'works\0', activeWorkKeys);
    return `${candidateRevision}:${JSON.stringify(normalizedPolicy)}:${contextHash.digest('hex').slice(0, 20)}`;
  }

  function deleteCacheEntry(key, reason = 'budget') {
    const entry = cleanupPlanCache.get(key);
    if (!entry) return false;
    cleanupPlanCache.delete(key);
    cachedRemovalRefs = Math.max(0, cachedRemovalRefs - (Array.isArray(entry.removalIds) ? entry.removalIds.length : 0));
    metrics.cacheEvictions += 1;
    if (reason === 'ttl') metrics.cacheTtlEvictions += 1;
    else metrics.cacheBudgetEvictions += 1;
    return true;
  }

  function invalidatePlanCache() {
    if (cleanupPlanCache.size) metrics.cacheInvalidations += cleanupPlanCache.size;
    cleanupPlanCache.clear();
    cachedRemovalRefs = 0;
  }

  function pruneCandidateCleanupCache(now = Date.now()) {
    for (const [key, entry] of cleanupPlanCache) {
      if (!entry || now - entry.createdAt > cacheTtlMs) deleteCacheEntry(key, 'ttl');
    }
    while (cleanupPlanCache.size > cacheMaxEntries || (cachedRemovalRefs > cacheMaxRemovalRefs && cleanupPlanCache.size > 1)) {
      const oldest = cleanupPlanCache.keys().next().value;
      if (oldest == null) break;
      deleteCacheEntry(oldest);
    }
  }

  function attachCleanupRemovalIds(plan, removalIds) {
    Object.defineProperty(plan, CLEANUP_REMOVAL_IDS, {
      configurable:false,
      enumerable:false,
      writable:false,
      value:removalIds
    });
    return plan;
  }

  function cloneCleanupPlan(entry) {
    const plan = {
      ...entry.plan,
      policy:{ ...entry.plan.policy },
      reasons:{ ...entry.plan.reasons },
      sample:Array.isArray(entry.plan.sample) ? entry.plan.sample.map(item => ({ ...item })) : []
    };
    if (Array.isArray(entry.plan.removals)) plan.removals = entry.plan.removals.map(item => ({ ...item }));
    return attachCleanupRemovalIds(plan, entry.removalIds.slice());
  }

  function candidateCleanupRetention(candidates, keepPerWork, keepPerProvider) {
    const topByWork = new Map();
    const topByProvider = new Map();
    for (const candidate of candidates) {
      const workKey = String(candidate.workKey || candidate.novelId || '');
      retainBoundedCandidate(topByWork, workKey, candidate, keepPerWork);
      retainBoundedCandidate(topByProvider, `${workKey}\0${String(candidate.providerId || '')}`, candidate, keepPerProvider);
    }
    return {
      retainedByWork:new Set(Array.from(topByWork.values()).flat().map(candidate => String(candidate.id || '')).filter(Boolean)),
      retainedByProvider:new Set(Array.from(topByProvider.values()).flat().map(candidate => String(candidate.id || '')).filter(Boolean))
    };
  }

  async function candidateCleanupRetentionAsync(candidates, keepPerWork, keepPerProvider) {
    const topByWork = new Map();
    const topByProvider = new Map();
    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      const workKey = String(candidate.workKey || candidate.novelId || '');
      retainBoundedCandidate(topByWork, workKey, candidate, keepPerWork);
      retainBoundedCandidate(topByProvider, `${workKey}\0${String(candidate.providerId || '')}`, candidate, keepPerProvider);
      if ((index & 255) === 255) await yieldToEventLoop();
    }
    return {
      retainedByWork:new Set(Array.from(topByWork.values()).flat().map(candidate => String(candidate.id || '')).filter(Boolean)),
      retainedByProvider:new Set(Array.from(topByProvider.values()).flat().map(candidate => String(candidate.id || '')).filter(Boolean))
    };
  }

  function candidateCleanupDecision(candidate, inputs, retention, cutoff, orphanCutoff) {
    const id = String(candidate.id || '');
    if (!id || inputs.protectedIds.has(id)) return null;
    const timestamp = candidateTimestampMs(candidate);
    if (!timestamp) return null;
    const aliases = Array.isArray(candidate.aliases) ? candidate.aliases.map(String) : [];
    const active = !inputs.hasActiveScope
      || aliases.some(alias => inputs.activeNovelIds.has(alias))
      || inputs.activeWorkKeys.has(String(candidate.workKey || ''));
    let reason = '';
    if (!active && timestamp <= orphanCutoff) reason = 'orphaned';
    else if (timestamp <= cutoff && !retention.retainedByWork.has(id) && !retention.retainedByProvider.has(id)) reason = 'stale';
    if (!reason) return null;
    return {
      id,
      reason,
      providerId:String(candidate.providerId || ''),
      workKey:String(candidate.workKey || ''),
      updatedAt:candidateRecency(candidate),
      logicalBytes:estimateCandidateLogicalBytes(candidate),
      coverAssetId:String(candidate.data && candidate.data.coverAssetId || '')
    };
  }

  function finalizeCandidateCleanupPlan(inputs, candidateRevision, removalIds, sample, compatibilityRemovals, reasons, estimatedLogicalBytes) {
    const plan = {
      pass:maintenancePass,
      backgroundPlanPass,
      managerPass:METADATA_CANDIDATE_MAINTENANCE_MANAGER_PASS,
      candidateRevision,
      dryRun:true,
      policy:{ ...inputs.policy },
      totalCandidates:inputs.candidates.length,
      protectedCandidates:inputs.protectedIds.size,
      removeCount:removalIds.length,
      removalHash:crypto.createHash('sha256').update(JSON.stringify(removalIds.slice().sort())).digest('hex'),
      keepCount:Math.max(0, inputs.candidates.length - removalIds.length),
      estimatedLogicalBytes,
      reasons,
      sample:sample.slice(0, 50)
    };
    if (inputs.candidates.length <= 1000) plan.removals = compatibilityRemovals;
    return attachCleanupRemovalIds(plan, removalIds);
  }

  function recordBuild(startedAt, candidateCount, removeCount) {
    const elapsed = Math.max(0, Date.now() - startedAt);
    metrics.builds += 1;
    metrics.totalBuildMs += elapsed;
    metrics.lastBuildMs = elapsed;
    metrics.maxBuildMs = Math.max(metrics.maxBuildMs, elapsed);
    metrics.lastBuildAt = Date.now();
    metrics.lastCandidateCount = candidateCount;
    metrics.lastRemoveCount = removeCount;
  }

  function buildCandidateCleanupPlan(policy = {}, context = {}) {
    const startedAt = Date.now();
    const candidateRevision = getCandidateRevision();
    const inputs = candidateCleanupInputs(policy, context);
    const cutoff = inputs.now - inputs.policy.olderThanDays * 86400000;
    const orphanCutoff = inputs.now - inputs.policy.orphanOlderThanDays * 86400000;
    const retention = candidateCleanupRetention(inputs.candidates, inputs.policy.keepPerWork, inputs.policy.keepPerProvider);
    const removalIds = [];
    const compatibilityRemovals = [];
    const sample = [];
    const reasons = { orphaned:0, stale:0 };
    let estimatedLogicalBytes = 0;
    for (const candidate of inputs.candidates) {
      const removal = candidateCleanupDecision(candidate, inputs, retention, cutoff, orphanCutoff);
      if (!removal) continue;
      removalIds.push(removal.id);
      if (compatibilityRemovals.length < 1001) compatibilityRemovals.push(removal);
      if (sample.length < 50) sample.push(removal);
      reasons[removal.reason] += 1;
      estimatedLogicalBytes += removal.logicalBytes;
    }
    const plan = finalizeCandidateCleanupPlan(inputs, candidateRevision, removalIds, sample, compatibilityRemovals, reasons, estimatedLogicalBytes);
    recordBuild(startedAt, inputs.candidates.length, removalIds.length);
    return plan;
  }

  async function buildCandidateCleanupPlanAsync(policy = {}, context = {}) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const startedAt = Date.now();
      const candidateRevision = getCandidateRevision();
      const inputs = candidateCleanupInputs(policy, context);
      const cacheKey = candidateCleanupCacheKey(candidateRevision, inputs.policy, inputs.activeNovelIds, inputs.activeWorkKeys);
      pruneCandidateCleanupCache();
      const cached = cleanupPlanCache.get(cacheKey);
      if (cached) {
        metrics.cacheHits += 1;
        cleanupPlanCache.delete(cacheKey);
        cleanupPlanCache.set(cacheKey, cached);
        return cloneCleanupPlan(cached);
      }
      metrics.cacheMisses += 1;
      const cutoff = inputs.now - inputs.policy.olderThanDays * 86400000;
      const orphanCutoff = inputs.now - inputs.policy.orphanOlderThanDays * 86400000;
      const retention = await candidateCleanupRetentionAsync(inputs.candidates, inputs.policy.keepPerWork, inputs.policy.keepPerProvider);
      const removalIds = [];
      const compatibilityRemovals = [];
      const sample = [];
      const reasons = { orphaned:0, stale:0 };
      let estimatedLogicalBytes = 0;
      for (let index = 0; index < inputs.candidates.length; index += 1) {
        const removal = candidateCleanupDecision(inputs.candidates[index], inputs, retention, cutoff, orphanCutoff);
        if (removal) {
          removalIds.push(removal.id);
          if (compatibilityRemovals.length < 1001) compatibilityRemovals.push(removal);
          if (sample.length < 50) sample.push(removal);
          reasons[removal.reason] += 1;
          estimatedLogicalBytes += removal.logicalBytes;
        }
        if ((index & 255) === 255) await yieldToEventLoop();
      }
      if (candidateRevision !== getCandidateRevision()) {
        metrics.staleRetries += 1;
        continue;
      }
      const plan = finalizeCandidateCleanupPlan(inputs, candidateRevision, removalIds, sample, compatibilityRemovals, reasons, estimatedLogicalBytes);
      const cacheEntry = {
        createdAt:Date.now(),
        plan:{ ...plan, sample:plan.sample.map(item => ({ ...item })), ...(Array.isArray(plan.removals) ? { removals:plan.removals.map(item => ({ ...item })) } : {}) },
        removalIds:removalIds.slice()
      };
      cleanupPlanCache.set(cacheKey, cacheEntry);
      cachedRemovalRefs += cacheEntry.removalIds.length;
      pruneCandidateCleanupCache();
      recordBuild(startedAt, inputs.candidates.length, removalIds.length);
      return cloneCleanupPlan(cacheEntry);
    }
    metrics.buildFailures += 1;
    throw Object.assign(new Error('metadata candidates changed while cleanup plan was being built'), {
      code:'METADATA_CLEANUP_PLAN_STALE',
      statusCode:409,
      retryAfter:1
    });
  }

  function cleanupCandidatesDurably(policy = {}, context = {}) {
    return runSerializedDurableMutation(async () => {
      let plan = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        plan = await buildCandidateCleanupPlanAsync({ ...policy, dryRun:false }, context);
        if (plan.candidateRevision === getCandidateRevision()) break;
        metrics.staleRetries += 1;
        plan = null;
      }
      if (!plan) throw Object.assign(new Error('metadata cleanup plan became stale'), { code:'METADATA_CLEANUP_PLAN_STALE', statusCode:409, retryAfter:1 });
      if (context.expectedCandidateRevision != null && (String(plan.candidateRevision) !== String(context.expectedCandidateRevision)
        || plan.removalHash !== context.expectedRemovalHash
        || plan.removeCount !== Number(context.expectedRemoveCount))) {
        throw Object.assign(new Error('정리 후보가 미리보기 이후 바뀌었습니다. 다시 미리보기를 확인해 주세요.'), { code:'METADATA_CLEANUP_PLAN_STALE', statusCode:409 });
      }
      if (policy.dryRun !== false || !plan.removeCount) return { ...plan, storage:getStorageStats() };
      const removalIds = Array.isArray(plan[CLEANUP_REMOVAL_IDS]) ? plan[CLEANUP_REMOVAL_IDS] : [];
      const candidatesState = getCandidatesState();
      const removed = removalIds.map(candidateId => [candidateId, candidatesState[candidateId]]).filter(([,candidate]) => !!candidate);
      for (const [candidateId] of removed) deleteCandidateRecord(candidateId);
      if (removed.length) markDirty('candidates', removed.map(([candidateId]) => candidateId));
      else setMainDirty(true);
      invalidatePlanCache();
      try {
        await flush();
        return { ...plan, dryRun:false, removedCount:removed.length, storage:getStorageStats() };
      } catch (error) {
        restoreAfterFailedMutation(() => {
          let restored = false;
          const currentState = getCandidatesState();
          for (const [candidateId, candidate] of removed) {
            if (candidate && !currentState[candidateId]) { currentState[candidateId] = candidate; restored = true; }
          }
          return restored;
        }, 'candidates', removed.map(([candidateId]) => candidateId));
        throw error;
      }
    });
  }

  function getStatus() {
    return {
      pass:METADATA_CANDIDATE_MAINTENANCE_MANAGER_PASS,
      cache:{
        entries:cleanupPlanCache.size,
        removalRefs:cachedRemovalRefs,
        maxEntries:cacheMaxEntries,
        maxRemovalRefs:cacheMaxRemovalRefs,
        ttlMs:cacheTtlMs
      },
      metrics:{
        ...metrics,
        averageBuildMs:metrics.builds ? Number((metrics.totalBuildMs / metrics.builds).toFixed(2)) : 0
      }
    };
  }

  return {
    buildCandidateCleanupPlan,
    buildCandidateCleanupPlanAsync,
    cleanupCandidatesDurably,
    invalidatePlanCache,
    getStatus,
    pass:METADATA_CANDIDATE_MAINTENANCE_MANAGER_PASS
  };
}

module.exports = {
  METADATA_CANDIDATE_MAINTENANCE_MANAGER_PASS,
  createMetadataCandidateMaintenanceManager
};
