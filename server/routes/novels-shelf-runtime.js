'use strict';

const NOVELS_SHELF_RUNTIME_PASS = 'v838-novels-shelf-runtime-pass';

const { createBoundedLru, selectionSnapshotRefWeight, facetDatasetRefWeight, cacheBudgetStats } = require('./novels-cache-budget-utils');

function createNovelsShelfRuntime(options = {}) {
  const responseCache = createBoundedLru(Math.max(8, Math.min(512, Number(options.responseCacheMax) || 96)), {maxWeight:Math.max(1, Number(options.responseCacheMaxBytes) || 8 * 1024 * 1024), measure:value=>value.raw.length});
  const selectionSnapshotCache = createBoundedLru(Math.max(2, Math.min(64, Number(options.selectionSnapshotCacheMax) || 12)), { maxWeight:Math.max(1000, Math.min(4_000_000, Number(options.selectionSnapshotCacheMaxRefs) || 480_000)), measure:selectionSnapshotRefWeight });
  const facetResponseCache = createBoundedLru(Math.max(4, Math.min(128, Number(options.facetResponseCacheMax) || 32)), {maxWeight:Math.max(1, Number(options.facetResponseCacheMaxBytes) || 4 * 1024 * 1024), measure:value=>value.raw.length});
  const facetDatasetCache = createBoundedLru(Math.max(2, Math.min(64, Number(options.facetDatasetCacheMax) || 16)), { maxWeight:Math.max(1000, Math.min(2_000_000, Number(options.facetDatasetCacheMaxRefs) || 240_000)), measure:facetDatasetRefWeight });
  const folderFacetDatasetCache = createBoundedLru(Math.max(2, Math.min(64, Number(options.folderFacetDatasetCacheMax) || 16)), { maxWeight:Math.max(1000, Math.min(2_000_000, Number(options.folderFacetDatasetCacheMaxRefs) || 160_000)), measure:facetDatasetRefWeight });
  const concurrency = Math.max(1, Math.min(4, Number(options.presentationConcurrency) || 2));
  const maxPending = Math.max(concurrency, Math.min(64, Number(options.presentationMaxPending) || 12));
  const taskTimeoutMs = Math.max(20, Math.min(30 * 60 * 1000, Number(options.taskTimeoutMs ?? process.env.LIBRARY_SHELF_TASK_TIMEOUT_MS) || 180000));
  const tasks = new Map();
  const queue = [];
  const running = new Set();
  let active = 0;
  const metrics = { started:0, completed:0, failed:0, joined:0, rejected:0, maxPending:0, timedOutQueued:0, cancelledQueued:0, timedOutRunning:0, lastTaskTimeoutAt:0 };

  function settle(item, error, value) {
    if (item.settled) return;
    item.settled = true;
    clearTimeout(item.timer);
    if (error) item.reject(error);
    else item.resolve(value);
  }

  function timeout(item) {
    if (item.settled) return;
    metrics[item.started ? 'timedOutRunning' : 'timedOutQueued'] += 1;
    metrics.lastTaskTimeoutAt = Date.now();
    const error = Object.assign(new Error('library shelf task timed out'), { code:'LIBRARY_SHELF_TASK_TIMEOUT', statusCode:503, retryAfterSeconds:1 });
    if (!item.started) {
      const index = queue.indexOf(item);
      if (index >= 0) queue.splice(index, 1);
      if (item.key && tasks.get(item.key) === item) tasks.delete(item.key);
    }
    // Running work retains its slot and join key until it really finishes.
    // Rejecting the waiter cannot cancel kernel I/O or justify spawning orphans.
    settle(item, error);
  }

  function drain() {
    while (active < concurrency && queue.length) {
      const item = queue.shift();
      item.started = true;
      active += 1;
      metrics.started += 1;
      running.add(item);
      setImmediate(() => {
        Promise.resolve().then(()=>{
          if(!item.waiters||item.settled){if(!item.settled){metrics.cancelledQueued++;settle(item,Object.assign(new Error('Aborted'),{name:'AbortError'}));}return;}
          item.executing=true;return item.task();
        }).then(value => {
          if(item.executing)metrics.completed += 1;
          settle(item, null, value);
        }, error => {
          metrics.failed += 1;
          settle(item, error);
        }).finally(() => {
          clearTimeout(item.timer);
          if (item.key && tasks.get(item.key) === item) tasks.delete(item.key);
          running.delete(item);
          active = Math.max(0, active - 1);
          drain();
        });
      });
    }
  }

  function waitForItem(item, signal) {
    item.waiters++;
    if(!signal)return item.promise;
    return new Promise((resolve,reject)=>{
      let done=false;
      const finish=(error,value)=>{if(done)return;done=true;signal.removeEventListener('abort',abort);item.waiters--;error?reject(error):resolve(value);};
      const abort=()=>{
        const error=signal.reason||Object.assign(new Error('Aborted'),{name:'AbortError'});
        finish(error);
        if(!item.executing&&!item.settled&&!item.waiters){
          const at=queue.indexOf(item);if(at>=0)queue.splice(at,1);
          if(item.key&&tasks.get(item.key)===item)tasks.delete(item.key);
          metrics.cancelledQueued++;settle(item,error);drain();
        }
      };
      item.promise.then(value=>finish(null,value),error=>finish(error));
      signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
    });
  }
  function runLibraryPresentationTask(taskKey, task, {signal}={}) {
    if(signal?.aborted)return Promise.reject(signal.reason||Object.assign(new Error('Aborted'),{name:'AbortError'}));
    const key = String(taskKey || '');
    const existing = key ? tasks.get(key) : null;
    if (existing) {
      metrics.joined += 1;
      return waitForItem(existing,signal);
    }
    const pending = active + queue.length;
    metrics.maxPending = Math.max(metrics.maxPending, pending);
    if (pending >= maxPending) {
      metrics.rejected += 1;
      const error = new Error('library shelf build queue is full');
      error.code = 'LIBRARY_SHELF_BUSY';
      error.retryAfterSeconds = 1;
      error.pass = options.busyPass || '';
      return Promise.reject(error);
    }
    let resolveTask;
    let rejectTask;
    const promise = new Promise((resolve, reject) => { resolveTask = resolve; rejectTask = reject; });
    const item = { key, task, promise, resolve:resolveTask, reject:rejectTask, started:false, settled:false, waiters:0, enqueuedAt:Date.now(), timer:null };
    item.timer = setTimeout(() => timeout(item), taskTimeoutMs);
    item.timer.unref?.();
    if (key) tasks.set(key, item);
    queue.push(item);
    metrics.maxPending = Math.max(metrics.maxPending, active + queue.length);
    const result=waitForItem(item,signal);drain();
    return result;
  }

  return {
    pass:NOVELS_SHELF_RUNTIME_PASS,
    getShelfResponseCache:key => responseCache.get(key),
    setShelfResponseCache:(key, value) => responseCache.set(key, value),
    getShelfSelectionSnapshotCache:key => selectionSnapshotCache.get(key),
    setShelfSelectionSnapshotCache:(key, value) => selectionSnapshotCache.set(key, value),
    getShelfFacetResponseCache:key => facetResponseCache.get(key),
    setShelfFacetResponseCache:(key, value) => facetResponseCache.set(key, value),
    getShelfFacetDatasetCache:key => facetDatasetCache.get(key),
    setShelfFacetDatasetCache:(key, value) => facetDatasetCache.set(key, value),
    getFolderFacetDatasetCache:key => folderFacetDatasetCache.get(key),
    setFolderFacetDatasetCache:(key, value) => folderFacetDatasetCache.set(key, value),
    runLibraryPresentationTask,
    getCacheBudgetStatus:() => ({
      selectionSnapshot:cacheBudgetStats(selectionSnapshotCache),
      facetDataset:cacheBudgetStats(facetDatasetCache),
      folderFacetDataset:cacheBudgetStats(folderFacetDatasetCache)
    }),
    getRuntimeMemoryStatus:() => ({
      pass:'v858-shelf-runtime-memory-status-pass',
      selectionSnapshotEntries:selectionSnapshotCache.size,
      selectionSnapshotRefs:selectionSnapshotCache.weight,
      facetDatasetEntries:facetDatasetCache.size,
      facetDatasetRefs:facetDatasetCache.weight,
      folderFacetDatasetEntries:folderFacetDatasetCache.size,
      folderFacetDatasetRefs:folderFacetDatasetCache.weight,
      responseCacheEntries:responseCache.size,
      responseCacheBytes:responseCache.weight,
      responseCacheMaxBytes:responseCache.maxWeight,
      responseCacheEvictions:responseCache.evictions,
      responseCacheOversizeBypasses:responseCache.oversizeBypasses,
      facetResponseCacheEntries:facetResponseCache.size,
      facetResponseCacheBytes:facetResponseCache.weight,
      facetResponseCacheMaxBytes:facetResponseCache.maxWeight,
      facetResponseCacheEvictions:facetResponseCache.evictions,
      facetResponseCacheOversizeBypasses:facetResponseCache.oversizeBypasses,
      inflightTasks:tasks.size,
      queuedTasks:queue.length,
      activeTasks:active,
      pendingTasks:active + queue.length,
      taskTimeoutMs,
      oldestTaskAgeMs:Math.max(0, ...queue.map(item => Date.now() - item.enqueuedAt), ...Array.from(running, item => Date.now() - item.enqueuedAt)),
      timedOutRunningTasks:Array.from(running).filter(item => item.settled).length,
      timeoutMetrics:{ timedOutQueued:metrics.timedOutQueued, timedOutRunning:metrics.timedOutRunning, lastTaskTimeoutAt:metrics.lastTaskTimeoutAt }
    }),
    metrics
  };
}

module.exports = { NOVELS_SHELF_RUNTIME_PASS, createNovelsShelfRuntime };
