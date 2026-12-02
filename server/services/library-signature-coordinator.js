'use strict';

const fs = require('fs');
const path = require('path');
const {directorySignature,legacyDirectorySignature,isStrongSignature} = require('./library-incremental-scan');

const LIBRARY_ASYNC_SIGNATURE_CHECK_PASS = 'v569-library-async-signature-check-pass';
const LIBRARY_SIGNATURE_BACKOFF_PASS = 'v569-library-signature-backoff-pass';
const LIBRARY_SIGNATURE_SHARD_ROTATION_PASS = 'v806-library-signature-shard-rotation-pass';
const LIBRARY_SIGNATURE_RECENT_PRIORITY_PASS = 'v807-library-signature-recent-priority-pass';
const LIBRARY_SIGNATURE_ROOT_ONCE_PER_SWEEP_PASS = 'v816-library-signature-root-once-per-sweep-pass';
const LIBRARY_SIGNATURE_COORDINATOR_PASS = 'v831-library-signature-coordinator-pass';

function createLibrarySignatureCoordinator(options = {}) {
  const {
    libraryPath,
    libraryCache,
    metrics,
    resolveCachedDirectoryPath,
    scheduleLibraryRefresh,
    baseTtlMs,
    maxTtlMs,
    concurrency,
    shardSize,
    shardMinIntervalMs,
    priorityMax,
    priorityTtlMs
  } = options;
  const optionsForScheduler = options.resourceScheduler;
  if (!libraryPath || !libraryCache || !metrics) throw new Error('library signature coordinator dependencies are required');

  function getLibraryRootSignature() {
    metrics.rootSignatureCalls += 1;
    try {
      const st = fs.statSync(libraryPath);
      return `${Math.floor(st.mtimeMs || 0)}:${st.size || 0}`;
    } catch (_error) {
      return '0:0';
    }
  }

  async function getDirectorySignatureAsync(dirPath, expected) {
    try {
      const stat = await (path.resolve(dirPath) === path.resolve(libraryPath) ? fs.promises.stat : fs.promises.lstat)(dirPath,{bigint:true});
      if (!stat || !stat.isDirectory || !stat.isDirectory()) return '0:0';
      return isStrongSignature(expected) ? directorySignature(stat) : legacyDirectorySignature(stat);
    } catch (error) {
      if (error && ['ENOENT','ENOTDIR'].includes(error.code)) return '0:0';
      throw error;
    }
  }

  function clearLibrarySignatureCheckHandle() {
    if (libraryCache.signatureCheckHandle) {
      try { clearImmediate(libraryCache.signatureCheckHandle); } catch {}
      try { clearTimeout(libraryCache.signatureCheckHandle); } catch {}
    }
    libraryCache.signatureCheckHandle = null;
    libraryCache.signatureCheckScheduled = false;
    libraryCache.signatureSweepNextAt = 0;
  }

  function resetLibrarySignatureSweep() {
    signatureIndex=null;
    libraryCache.signatureCheckCursor = 0;
    libraryCache.signatureSweepStartedAt = 0;
    libraryCache.signatureSweepIoMs = 0;
    libraryCache.signatureSweepCheckedCount = 0;
    libraryCache.signatureSweepShardCount = 0;
    libraryCache.signatureSweepNextAt = 0;
  }

  function touchLibrarySignaturePriority(inputPath = '') {
    let resolved = '';
    const raw = String(inputPath || '').trim();
    if (!raw) return '';
    if (path.isAbsolute(raw)) {
      const root = path.resolve(libraryPath);
      const candidate = path.resolve(raw);
      if (candidate !== root && !candidate.startsWith(root + path.sep)) return '';
      resolved = candidate;
    } else {
      resolved = resolveCachedDirectoryPath(raw);
    }
    if (!resolved) return '';
    if (path.extname(resolved).toLowerCase() === '.txt') resolved = path.dirname(resolved);
    const now = Date.now();
    libraryCache.signaturePriorityPaths.set(resolved, now);
    libraryCache.lastSignaturePriorityTouchAt = now;
    libraryCache.lastSignaturePriorityPath = resolved;
    metrics.signaturePriorityTouches += 1;
    if (libraryCache.signaturePriorityPaths.size > priorityMax * 4) {
      const oldest = Array.from(libraryCache.signaturePriorityPaths.entries()).sort((a, b) => a[1] - b[1]);
      for (const [key] of oldest.slice(0, Math.max(0, oldest.length - priorityMax * 2))) libraryCache.signaturePriorityPaths.delete(key);
    }
    return resolved;
  }

  function collectLibrarySignaturePriorityTargets(signatureByPath, shardPaths = new Set(), now = Date.now()) {
    const candidates = [];
    for (const [dirPath, touchedAt] of libraryCache.signaturePriorityPaths || []) {
      if (now - Number(touchedAt || 0) > priorityTtlMs || !signatureByPath.has(dirPath)) {
        libraryCache.signaturePriorityPaths.delete(dirPath);
        continue;
      }
      if (shardPaths.has(dirPath)) continue;
      candidates.push([dirPath, signatureByPath.get(dirPath), Number(touchedAt) || 0]);
    }
    candidates.sort((a, b) => b[2] - a[2]);
    return candidates.slice(0, priorityMax).map(([dirPath, expected]) => [dirPath, expected]);
  }

  // The catalog replaces its signature Map and increments its generation on
  // commit. Reuse normalized key paths within a sweep instead of copying and
  // resolving *every* directory for every shard.
  let signatureIndex=null;
  function resolveLibrarySignatureShardPlan() {
    const rootPath = path.resolve(libraryPath);
    const signatures=libraryCache.directorySignatures;
    const generation=libraryCache.signatureGeneration;
    if(!signatureIndex || signatureIndex.signatures!==signatures || signatureIndex.generation!==generation ||
       signatureIndex.size!==(signatures?.size||0)){
      const directories=[],sourceKeys=new Map();
      for(const [rawPath] of signatures||[]){
        const resolved=path.resolve(rawPath);
        sourceKeys.set(resolved,rawPath);
        if(resolved!==rootPath)directories.push(resolved);
      }
      signatureIndex={signatures,generation,size:signatures?.size||0,directories,sourceKeys};
    }
    const {directories,sourceKeys}=signatureIndex;
    const totalDirectories=directories.length;
    const cursor=Math.max(0,Math.min(totalDirectories,Math.floor(Number(libraryCache.signatureCheckCursor)||0)));
    const end=Math.min(totalDirectories,cursor+shardSize);
    const shard=directories.slice(cursor,end).map(dirPath=>[dirPath,signatures.get(sourceKeys.get(dirPath))]);
    const cycleComplete=end>=totalDirectories;
    const nextCursor=cycleComplete?0:end;
    const totalShardCount=Math.max(1,Math.ceil(Math.max(1,totalDirectories)/shardSize));
    // Resolve current expected values, not values frozen in the cached index.
    const signatureByPath={has:dirPath=>sourceKeys.has(dirPath),
      get:dirPath=>signatures.get(sourceKeys.get(dirPath))};
    const shardPaths=new Set(shard.map(([dirPath])=>dirPath));
    const priorityTargets=collectLibrarySignaturePriorityTargets(signatureByPath,shardPaths);
    const includeRoot=cursor===0;
    const rootExpected=signatures?.get(sourceKeys.get(rootPath)) || libraryCache.signature || '0:0';
    const targets=[...(includeRoot?[[rootPath,rootExpected]]:[]),...priorityTargets,...shard];
    return {targets,includeRoot,priorityTargetCount:priorityTargets.length,totalDirectories,cursor,nextCursor,cycleComplete,totalShardCount};
  }

  function resolveLibrarySignatureShardDelayMs(totalShardCount = 1, durationMs = 0) {
    const ttl = Math.max(0, Number(libraryCache.effectiveDeepSignatureCheckTtlMs) || baseTtlMs);
    const targetInterval = totalShardCount > 1 ? Math.floor(ttl / totalShardCount) : ttl;
    return Math.max(shardMinIntervalMs, targetInterval - Math.max(0, Number(durationMs) || 0));
  }

  async function inspectLibrarySignaturesAsync(expectedGeneration = libraryCache.signatureGeneration) {
    const startedAt = Date.now();
    const plan = resolveLibrarySignatureShardPlan();
    if (!libraryCache.signatureSweepStartedAt || plan.cursor === 0) {
      libraryCache.signatureSweepStartedAt = startedAt;
      libraryCache.signatureSweepIoMs = 0;
      libraryCache.signatureSweepCheckedCount = 0;
      libraryCache.signatureSweepShardCount = 0;
    }
    libraryCache.lastSignatureCheckStartedAt = startedAt;
    libraryCache.lastSignatureCheckTargetCount = plan.targets.length;
    libraryCache.lastSignaturePriorityTargetCount = Math.max(0, Number(plan.priorityTargetCount) || 0);
    metrics.signaturePriorityTargetsChecked += Math.max(0, Number(plan.priorityTargetCount) || 0);
    if (plan.includeRoot) metrics.signatureSweepRootTargetsChecked += 1;
    libraryCache.lastSignatureSweepTargetCount = plan.totalDirectories + 1;
    metrics.deepSignatureChecks += 1;
    metrics.signatureShardsChecked += 1;
    let nextIndex = 0;
    let changedPath = '';
    const workers = Array.from({ length: Math.min(concurrency, Math.max(1, plan.targets.length)) }, async () => {
      while (!changedPath) {
        const index = nextIndex++;
        if (index >= plan.targets.length) return;
        const [dirPath, expected] = plan.targets[index];
        const actual = await getDirectorySignatureAsync(dirPath,expected);
        metrics.directorySignatureCalls += 1;
        metrics.signatureSweepDirectoriesChecked += 1;
        if (actual !== expected) {
          changedPath = dirPath;
          return;
        }
      }
    });
    await Promise.all(workers);
    const completedAt = Date.now();
    const durationMs = Math.max(0, completedAt - startedAt);
    if (expectedGeneration !== libraryCache.signatureGeneration || !libraryCache.data) {
      return { changed:false, stale:true, durationMs, targetCount:plan.targets.length, totalTargetCount:plan.totalDirectories + 1 };
    }

    libraryCache.lastSignatureCheckCompletedAt = completedAt;
    libraryCache.lastSignatureCheckDurationMs = durationMs;
    libraryCache.lastSignatureChangedPath = changedPath;
    libraryCache.lastSignatureCheckError = '';
    libraryCache.signatureSweepIoMs += durationMs;
    libraryCache.signatureSweepCheckedCount += plan.targets.length;
    libraryCache.signatureSweepShardCount += 1;

    if (changedPath) {
      libraryCache.lastDeepSignatureCheckAt = completedAt;
      libraryCache.effectiveDeepSignatureCheckTtlMs = baseTtlMs;
      metrics.asyncSignatureChangesDetected += 1;
      libraryCache.lastSignatureSweepCheckedCount = libraryCache.signatureSweepCheckedCount;
      libraryCache.lastSignatureSweepShardCount = libraryCache.signatureSweepShardCount;
      libraryCache.lastSignatureSweepDurationMs = Math.max(0, completedAt - (libraryCache.signatureSweepStartedAt || startedAt));
      resetLibrarySignatureSweep();
      return { changed:true, changedPath, stale:false, durationMs, targetCount:plan.targets.length, totalTargetCount:plan.totalDirectories + 1, cycleComplete:true };
    }

    libraryCache.signatureCheckCursor = plan.nextCursor;
    if (plan.cycleComplete) {
      const sweepDurationMs = Math.max(0, completedAt - (libraryCache.signatureSweepStartedAt || startedAt));
      const sweepIoMs = Math.max(0, Number(libraryCache.signatureSweepIoMs) || 0);
      libraryCache.lastDeepSignatureCheckAt = completedAt;
      libraryCache.lastSignatureSweepCheckedCount = libraryCache.signatureSweepCheckedCount;
      libraryCache.lastSignatureSweepShardCount = libraryCache.signatureSweepShardCount;
      libraryCache.lastSignatureSweepDurationMs = sweepDurationMs;
      metrics.signatureSweepsCompleted += 1;
      const slowCheckBackoff = Math.ceil(sweepIoMs * 6);
      libraryCache.effectiveDeepSignatureCheckTtlMs = Math.min(maxTtlMs, Math.max(baseTtlMs, slowCheckBackoff));
      resetLibrarySignatureSweep();
      return { changed:false, stale:false, durationMs, sweepDurationMs, targetCount:plan.targets.length, totalTargetCount:plan.totalDirectories + 1, cycleComplete:true };
    }

    const continuationDelayMs = resolveLibrarySignatureShardDelayMs(plan.totalShardCount, durationMs);
    return { changed:false, stale:false, durationMs, targetCount:plan.targets.length, totalTargetCount:plan.totalDirectories + 1, cycleComplete:false, continuationDelayMs, nextCursor:plan.nextCursor };
  }

  function scheduleLibrarySignatureCheck(reason = 'signature-check-due', options = {}) {
    if (!libraryCache.data || libraryCache.signatureCheckScheduled || libraryCache.signatureCheckInProgress) return false;
    const delayMs = Math.max(0, Number(options.delayMs) || 0);
    libraryCache.signatureCheckScheduled = true;
    libraryCache.signatureSweepNextAt = delayMs > 0 ? Date.now() + delayMs : 0;
    metrics.asyncSignatureChecksScheduled += 1;
    const expectedGeneration = libraryCache.signatureGeneration;
    const waitingSince = Number(options.waitingSince) || Date.now();
    const run = () => {
      libraryCache.signatureCheckHandle = null;
      libraryCache.signatureCheckScheduled = false;
      libraryCache.signatureSweepNextAt = 0;
      if (!libraryCache.data || expectedGeneration !== libraryCache.signatureGeneration) return;
      const release = optionsForScheduler?.tryAcquire('signature',{allowForeground:Date.now()-waitingSince>=30000});
      if (optionsForScheduler && !release) {
        scheduleLibrarySignatureCheck(reason,{delayMs:2000,waitingSince});
        return;
      }
      libraryCache.signatureCheckInProgress = true;
      let continuationDelayMs = 0;
      const promise = inspectLibrarySignaturesAsync(expectedGeneration)
        .then(result => {
          metrics.asyncSignatureChecksCompleted += 1;
          if (!result.stale && result.changed) scheduleLibraryRefresh(`async-signature-changed:${result.changedPath || reason}`);
          else if (!result.stale && result.cycleComplete === false) continuationDelayMs = Math.max(0, Number(result.continuationDelayMs) || shardMinIntervalMs);
          return result;
        })
        .catch(error => {
          metrics.asyncSignatureChecksFailed += 1;
          libraryCache.lastSignatureCheckError = error && error.message || String(error || 'signature check failed');
          resetLibrarySignatureSweep();
          return { changed:false, error:libraryCache.lastSignatureCheckError };
        })
        .finally(() => {
          release?.();
          libraryCache.signatureCheckInProgress = false;
          if (libraryCache.signatureCheckPromise === promise) libraryCache.signatureCheckPromise = null;
          if (continuationDelayMs > 0 && libraryCache.data && expectedGeneration === libraryCache.signatureGeneration) {
            scheduleLibrarySignatureCheck('signature-shard-continuation', { delayMs:continuationDelayMs });
          }
        });
      libraryCache.signatureCheckPromise = promise;
    };
    const handle = delayMs > 0 ? setTimeout(run, delayMs) : setImmediate(run);
    libraryCache.signatureCheckHandle = handle;
    if (handle && typeof handle.unref === 'function') handle.unref();
    return true;
  }

  return {
    pass:LIBRARY_SIGNATURE_COORDINATOR_PASS,
    getLibraryRootSignature,
    clearLibrarySignatureCheckHandle,
    resetLibrarySignatureSweep,
    touchLibrarySignaturePriority,
    inspectLibrarySignaturesAsync,
    scheduleLibrarySignatureCheck
  };
}

module.exports = {
  LIBRARY_SIGNATURE_COORDINATOR_PASS,
  LIBRARY_ASYNC_SIGNATURE_CHECK_PASS,
  LIBRARY_SIGNATURE_BACKOFF_PASS,
  LIBRARY_SIGNATURE_SHARD_ROTATION_PASS,
  LIBRARY_SIGNATURE_RECENT_PRIORITY_PASS,
  LIBRARY_SIGNATURE_ROOT_ONCE_PER_SWEEP_PASS,
  createLibrarySignatureCoordinator
};
