'use strict';

function createContentFirstChunkWarmup({ libraryService, contentService, resourceScheduler,
  startDelayMs = 15000, retryDelayMs = 5000, now = Date.now }) {
  const recentWindowMs = 7 * 24 * 60 * 60 * 1000;
  const maxPending = 24;
  // A catalog restored from an older snapshot may lack sizes. Admit a bounded
  // fallback tail and let an ineligible file release its slot for the next.
  const maxLegacyPending = 96;
  function priority(a,b) {
    return (a.accessAt||0)-(b.accessAt||0)||Number(Number.isFinite(a.novel.sourceSizeBytes)) - Number(Number.isFinite(b.novel.sourceSizeBytes))
      || a.novel.modifiedAt - b.novel.modifiedAt;
  }
  let previous = new Map(), pending = new Map(), timer = null, running = null, controller = null, stopped = false, initialized = false;

  function schedule(delay) {
    if (stopped || timer || running || !pending.size) return;
    timer = setTimeout(run, delay);
    timer.unref?.();
  }

  let legacyWarmCount = 0;
  const metrics={attempted:0,warmed:0,skipped:0,failed:0,retried:0,deferred:0,lastError:''};
  function onSnapshot(novels) {
    legacyWarmCount = 0;
    const next = new Map();
    const cutoff = now() - recentWindowMs;
    for (const novel of novels) {
      const path = novel.singlePath;
      if (novel.isMultiFile || !/\.txt$/i.test(path || '') || (Number.isFinite(novel.sourceSizeBytes) && novel.sourceSizeBytes < 1024 * 1024)) continue;
      const revision = JSON.stringify([novel.sourceIdentity,novel.modifiedAt]);
      next.set(path, revision);
      if (previous.get(path) === revision || (!initialized && Number(novel.modifiedAt) < cutoff)) continue;
      let accessAt=0;
      if(contentService.getWarmupHint)try{accessAt=Number(contentService.getWarmupHint(libraryService.getNovelStorageInfo(novel).absPath)?.at)||0;}catch{}
      const item = {novel, revision, attempts:0,accessAt};
      if (!pending.has(path)) {
        const sized = Number.isFinite(novel.sourceSizeBytes);
        const peers = [...pending.values()].filter(entry => Number.isFinite(entry.novel.sourceSizeBytes) === sized);
        if (peers.length >= (sized ? maxPending : maxLegacyPending)) {
          const oldest = peers.reduce((a,b) => priority(a,b) <= 0 ? a : b);
          if (priority(oldest,item) >= 0) continue;
          pending.delete(oldest.novel.singlePath);
        }
      }
      pending.set(path, item);
    }
    previous = next;
    initialized = true;
    for (const [path, item] of pending) if (next.get(path) !== item.revision) pending.delete(path);
    schedule(startDelayMs);
  }

  function run() {
    timer = null;
    if (stopped || !pending.size) return;
    const release = resourceScheduler.tryAcquire('content-warmup');
    if (!release) return schedule(retryDelayMs);
    const item = [...pending.values()].reduce((a,b) => priority(a,b) >= 0 ? a : b);
    const {novel}=item;
    item.attempts++;metrics.attempted++;
    const path = novel.singlePath;
    pending.delete(path);
    controller = new AbortController();
    running = Promise.resolve().then(() => {
      const {absPath} = libraryService.getNovelStorageInfo(novel);
      return contentService.warmFirstChunk(absPath, controller.signal,{shouldYield:()=>resourceScheduler.foregroundBusy?.()===true}).then(warmed => {
        if (warmed && !Number.isFinite(novel.sourceSizeBytes)) {
          if (++legacyWarmCount >= maxPending) for (const [key,item] of pending) {
            if (!Number.isFinite(item.novel.sourceSizeBytes)) pending.delete(key);
          }
        }
        metrics[warmed?'warmed':'skipped']++;
        return warmed;
      });
    }).catch(error => {
      if(stopped||controller.signal.aborted)return;
      if(error?.code==='CONTENT_WARMUP_DEFERRED'){
        metrics.deferred++;item.attempts--;
        if(previous.get(path)===item.revision&&!pending.has(path)&&pending.size<maxPending+maxLegacyPending)pending.set(path,item);
        return;
      }
      metrics.failed++;metrics.lastError=String(error?.code||error?.message||error).slice(0,180);
      if(item.attempts<3&&previous.get(path)===item.revision&&!pending.has(path)&&pending.size<maxPending+maxLegacyPending){
        pending.set(path,item);metrics.retried++;
      }
    }).finally(() => {
      release();
      controller = null;
      running = null;
      schedule(retryDelayMs);
    });
  }

  const unsubscribe = libraryService.subscribeLibrarySnapshot(onSnapshot);
  async function stop() {
    stopped = true;
    unsubscribe();
    pending.clear();
    previous.clear();
    clearTimeout(timer);
    controller?.abort();
    await running;
  }
  stop.getStatus=()=>({...metrics,pending:pending.size,running:!!running});
  return stop;
}

module.exports = { createContentFirstChunkWarmup };
