'use strict';
const fs = require('fs');
const path = require('path');
const DAY = 86400000;
const PASS = 'v957-runtime-data-maintenance-pass';
const bounded = (value, fallback, min, max) => Number.isFinite(Number(value)) && value !== '' && value != null ? Math.max(min, Math.min(max, Number(value))) : fallback;
const fingerprint = stat => [stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');

function createRuntimeDataMaintenanceService(options = {}) {
  const dataDir = path.resolve(options.dataDir);
  const enabled = options.enabled !== false;
  const intervalMs = bounded(options.intervalMs, 15 * 60000, 1000, DAY);
  const cacheMaxAgeMs = bounded(options.cacheMaxAgeMs, 30 * DAY, 0, 365 * DAY);
  const tempMaxAgeMs = bounded(options.tempMaxAgeMs, DAY, 0, 30 * DAY);
  const orphanMinAgeMs = bounded(options.orphanMinAgeMs, DAY, 0, 30 * DAY);
  const batchMaxAgeMs = bounded(options.batchMaxAgeMs, 7 * DAY, 0, 365 * DAY);
  const maxEntriesPerRun = Math.floor(bounded(options.maxEntriesPerRun, 2000, 1, 20000));
  const maxDeletePerRun = Math.floor(bounded(options.maxDeletePerRun, 100, 1, 1000));
  const runBudgetMs = bounded(options.runBudgetMs, 2000, 10, 10000);
  const protectedPath = options.isPathProtected || (() => false);
  const ioBusy = () => !!options.isIoBusy?.() || !!options.resourceScheduler?.foregroundBusy();
  const now = options.now || Date.now;
  // These are application-owned, reproducible files. No broad data-dir sweep.
  const hash = '[a-f0-9]{40,64}';
  const scopes = [
    ['chunk_indexes',new RegExp(`^${hash}\\.json$`)],
    ['content_chunks',new RegExp(`^${hash}\\.json$`)],
    ['normalized_content',new RegExp(`^${hash}\\.(?:text|index\\.json|meta\\.json)$`)],
    ['block_manifests',new RegExp(`^${hash}\\.json$`)],
    ['block_manifests/episodes',new RegExp(`^${hash}\\.json$`)],
    ['internal-chapters',new RegExp(`^${hash}\\.json$`)],
    ['illustrated-cache',new RegExp(`^${hash}\\.txt$`)],
    ['epub-cache',new RegExp(`^${hash}\\.(?:txt|json|cover|images)$`)],
    ['illustrated-cache/reader-images',new RegExp(`^${hash}\\.(?:webp|jpg|png|original)$`)],
    ['metadata-batches',/^mb_[a-f0-9]{24}\.jsonl$/],
    ['metadata-covers',/^[a-f0-9]{64}\.(?:jpg|png|webp|gif|avif|bmp)$/],
    ['metadata-covers/.shelf-v1',/^[a-f0-9]{64}\.webp$/]
  ].map(([name, pattern]) => ({name,pattern,root:path.join(dataDir,name),batch:name==='metadata-batches',normalized:name==='normalized_content',thumbnail:name==='metadata-covers/.shelf-v1',cover:name==='metadata-covers'}));
  let timer, initialTimer, iterator, inflight, stopped = false, sweep = 0;
  const metrics = {runs:0,sweepsCompleted:0,scanned:0,deleted:0,deletedBytes:0,orphansDeleted:0,tempsDeleted:0,expiredCachesDeleted:0,protectedSkipped:0,changedSkipped:0,ioSkips:0,errors:0,lastRunAt:0,lastCompletedAt:0,lastError:''};
  let lastRun = null;

  async function safeDirectory(dir) {
    // Reject symlink ancestors below dataDir; dataDir itself may be a configured mount.
    const relative = path.relative(dataDir, dir);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return false;
    let current = dataDir;
    for (const part of ['', ...relative.split(path.sep).filter(Boolean)]) {
      if (part) current = path.join(current,part);
      const stat = await fs.promises.lstat(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) return false;
    }
    return true;
  }
  async function* walk() {
    for (const scope of scopes) {
      const visit = async function* (dir,depth) {
        let handle;
        try {
          if (!await safeDirectory(dir)) return;
          handle = await fs.promises.opendir(dir);
          for await (const entry of handle) {
            if (entry.isSymbolicLink()) { yield null; continue; }
            const file = path.join(dir,entry.name);
            if (entry.isDirectory() && depth < 2 && /^[a-f0-9]{2}$/.test(entry.name) && !scope.batch && scope.name!=='illustrated-cache') {yield null;yield* visit(file,depth+1);}
            else yield entry.isFile() ? {scope,file,name:entry.name} : null;
          }
        } catch (error) { if (error.code !== 'ENOENT') recordError(error); }
      };
      yield* visit(scope.root,0);
    }
  }
  function recordError(error) { metrics.errors++;metrics.lastError=String(error?.code || 'maintenance_failed'); }
  const isTemp = (name,scope) => {
    // Accept only temporary siblings of a recognized generated file.
    const base = name.replace(/(?:\.tmp[-.]\d+[-.][a-f0-9]+|\.\d+\.[a-f0-9.]+\.tmp|\.tmp)$/,'');
    return base!==name && scope.pattern.test(base);
  };
  async function classify(item,stat) {
    const age = now()-Math.max(stat.mtimeMs,stat.ctimeMs);
    if (isTemp(item.name,item.scope)) return age>=tempMaxAgeMs ? 'temp' : '';
    if (!item.scope.pattern.test(item.name)) return '';
    if (item.scope.cover) return age>=batchMaxAgeMs && typeof options.isCoverOrphan==='function' && options.isCoverOrphan(item.name.slice(0,64)) ? 'orphan-cover' : '';
    if (item.scope.thumbnail) return age>=batchMaxAgeMs && typeof options.isThumbnailOrphan==='function' && await options.isThumbnailOrphan(item.name.slice(0,64)) ? 'orphan-thumbnail' : '';
    if (item.scope.batch) {
      if (age<batchMaxAgeMs || typeof options.isBatchReferenced!=='function') return '';
      return options.isBatchReferenced(item.name.slice(0,-6)) ? '' : 'orphan-batch';
    }
    if (item.scope.normalized && age>=orphanMinAgeMs) {
      const base=item.file.replace(/\.(?:text|index\.json|meta\.json)$/,'');
      for (const suffix of ['.text','.index.json','.meta.json']) {
        try { const sibling=await fs.promises.lstat(base+suffix);if(!sibling.isFile() || sibling.isSymbolicLink()) return ''; }
        catch(error) { if(error.code==='ENOENT') return 'orphan-normalized'; throw error; }
      }
    }
    return age>=cacheMaxAgeMs ? 'expired-cache' : '';
  }
  function runOnce() {
    if(inflight) return inflight;
    if(!enabled || stopped) return Promise.resolve({skipped:true,reason:stopped?'stopped':'disabled'});
    const release=options.resourceScheduler?.tryAcquire('maintenance');
    if(options.resourceScheduler&&!release)return Promise.resolve({skipped:true,reason:'resource-pressure'});
    inflight=(async()=>{
      metrics.runs++;metrics.lastRunAt=Date.now();
      const result={scanned:0,deleted:0,deletedBytes:0,reason:'budget',sweep};
      const start=Date.now();
      while(!stopped && result.scanned<maxEntriesPerRun && result.deleted<maxDeletePerRun && Date.now()-start<runBudgetMs) {
        if(ioBusy()) {metrics.ioSkips++;result.reason='foreground-io';break;}
        if(!iterator) iterator=walk();
        const next=await iterator.next();
        if(next.done) {iterator=null;metrics.sweepsCompleted++;sweep++;result.reason='sweep-complete';break;}
        result.scanned++;metrics.scanned++;
        const item=next.value;if(!item) continue;
        try {
          if(!item.scope.pattern.test(item.name) && !isTemp(item.name,item.scope)) continue;
          if(protectedPath(item.file)) {metrics.protectedSkipped++;continue;}
          const stat=await fs.promises.lstat(item.file);
          if(!stat.isFile() || stat.isSymbolicLink()) continue;
          const reason=await classify(item,stat);if(!reason) continue;
          // Revalidate directory, identity, age and live references immediately before unlink.
          if(!await safeDirectory(path.dirname(item.file))) continue;
          if(protectedPath(item.file) || ioBusy() || await classify(item,stat)!==reason || protectedPath(item.file)) {metrics.changedSkipped++;continue;}
          const current=await fs.promises.lstat(item.file);
          if(!current.isFile() || current.isSymbolicLink() || fingerprint(current)!==fingerprint(stat) || protectedPath(item.file) || ioBusy()) {metrics.changedSkipped++;continue;}
          await fs.promises.unlink(item.file);
          result.deleted++;result.deletedBytes+=stat.size;metrics.deleted++;metrics.deletedBytes+=stat.size;
          if(reason==='temp') metrics.tempsDeleted++;
          else if(reason.startsWith('orphan')) metrics.orphansDeleted++;
          else metrics.expiredCachesDeleted++;
          if(reason==='orphan-cover') await options.onCoverRemoved?.(item.name);
          if(reason==='orphan-thumbnail') await options.onThumbnailRemoved?.(item.name.slice(0,64));
        } catch(error) {if(error.code!=='ENOENT')recordError(error);}
        if(result.scanned%25===0) await new Promise(resolve=>setImmediate(resolve));
      }
      metrics.lastCompletedAt=Date.now();lastRun=result;return result;
    })().finally(()=>{release?.();inflight=null;});
    return inflight;
  }
  function scheduled() {void runOnce().catch(recordError);}
  function start() {
    if(timer || !enabled || stopped) return;
    timer=setInterval(scheduled,intervalMs);timer.unref?.();
    initialTimer=setTimeout(()=>{initialTimer=null;scheduled();},bounded(options.initialDelayMs,60000,0,DAY));initialTimer.unref?.();
  }
  async function stop() {
    stopped=true;clearInterval(timer);clearTimeout(initialTimer);timer=initialTimer=null;
    if(inflight)await inflight.catch(()=>{});
    if(iterator)await iterator.return();iterator=null;
  }
  return {start,stop,runOnce,getStatus:()=>({pass:PASS,enabled,running:!!inflight,timerActive:!!timer,sweepInProgress:!!iterator,config:{intervalMs,cacheMaxAgeMs,tempMaxAgeMs,orphanMinAgeMs,batchMaxAgeMs,maxEntriesPerRun,maxDeletePerRun,runBudgetMs},metrics:{...metrics},lastRun:lastRun?{...lastRun}:null})};
}
module.exports={createRuntimeDataMaintenanceService,RUNTIME_DATA_MAINTENANCE_PASS:PASS};
