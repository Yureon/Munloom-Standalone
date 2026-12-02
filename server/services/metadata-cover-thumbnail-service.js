const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const nativeImage = require('./native-image-engine');
const { createFileCacheIndex } = require('./file-cache-index');

const METADATA_COVER_THUMBNAIL_PASS = 'v846-metadata-cover-thumbnail-pass';
const THUMBNAIL_SCHEMA = 'shelf-v1';
const DEFAULT_WIDTH = 448;
const DEFAULT_QUALITY = 72;
const DEFAULT_CONCURRENCY = 4;
const DEFAULT_BACKGROUND_CONCURRENCY = 2;
const DEFAULT_MAX_PENDING = 64;
const DEFAULT_TIMEOUT_MS = 10000;
const DEFAULT_MAX_OUTPUT_BYTES = 768 * 1024;
const DEFAULT_CACHE_MAX_BYTES = 512 * 1024 * 1024;
const DEFAULT_PRUNE_INTERVAL_MS = 5 * 60 * 1000;
const DEFAULT_MEMORY_LIMIT_MIB = 128;
const DEFAULT_MAP_LIMIT_MIB = 256;
const DEFAULT_DISK_LIMIT_MIB = 512;
const DEFAULT_THREAD_LIMIT = 1;

function clampInteger(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}

function isWebpHeader(buffer) {
  return Buffer.isBuffer(buffer)
    && buffer.length >= 12
    && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
}

function createMetadataCoverThumbnailService(options = {}) {
  const resourceScheduler = options.resourceScheduler;
  const coverDir = String(options.coverDir || '');
  const enabled = options.enabled !== false;
  const logger = options.logger || console;
  const width = clampInteger(options.width, DEFAULT_WIDTH, 160, 1024);
  const quality = clampInteger(options.quality, DEFAULT_QUALITY, 40, 90);
  const concurrency = clampInteger(options.concurrency, DEFAULT_CONCURRENCY, 1, 8);
  const maxPending = clampInteger(options.maxPending, DEFAULT_MAX_PENDING, concurrency, 256);
  const timeoutMs = clampInteger(options.timeoutMs, DEFAULT_TIMEOUT_MS, 1000, 60000);
  const maxOutputBytes = clampInteger(options.maxOutputBytes, DEFAULT_MAX_OUTPUT_BYTES, 64 * 1024, 4 * 1024 * 1024);
  const maxCacheBytes = clampInteger(options.maxCacheBytes, DEFAULT_CACHE_MAX_BYTES, 32 * 1024 * 1024, Number.MAX_SAFE_INTEGER);
  const fallbackExecutable = require('../utils/image-command').defaultImageMagickExecutable();
  const executable = String(options.executable || fallbackExecutable).trim() || fallbackExecutable;
  const memoryLimitMiB = clampInteger(options.memoryLimitMiB, DEFAULT_MEMORY_LIMIT_MIB, 32, 2048);
  const mapLimitMiB = clampInteger(options.mapLimitMiB, DEFAULT_MAP_LIMIT_MIB, 32, 4096);
  const diskLimitMiB = clampInteger(options.diskLimitMiB, DEFAULT_DISK_LIMIT_MIB, 64, 8192);
  const threadLimit = clampInteger(options.threadLimit, DEFAULT_THREAD_LIMIT, 1, 8);
  const thumbnailDir = path.join(coverDir, `.${THUMBNAIL_SCHEMA}`);
  const inflight = new Map();
  const foregroundWaiters = [];
  const backgroundWaiters = [];
  const backgroundConcurrency = clampInteger(options.backgroundConcurrency, DEFAULT_BACKGROUND_CONCURRENCY, 1, concurrency);
  let active = 0;
  let activeBackground = 0;
  let stopped = false;
  let toolUnavailable = false;
  let lastError = '';
  let lastPruneStartedAt = 0;
  let pruneInflight = null;

  if (!coverDir) throw new Error('metadata cover thumbnail service requires coverDir');
  if (enabled) fs.mkdirSync(thumbnailDir, { recursive:true });
  const cacheIndex = createFileCacheIndex({
    dir:thumbnailDir,
    indexName:'.cache-index-v854.json',
    parseName:name => { const match = String(name).match(/^([a-f0-9]{64})\.webp$/); return match ? { assetId:match[1] } : null; },
    logger
  });

  function thumbPath(assetId) {
    return path.join(thumbnailDir, `${assetId}.webp`);
  }

  function validAssetId(assetId) {
    return /^[a-f0-9]{64}$/.test(String(assetId || '').toLowerCase());
  }

  function canStart(priority) {
    if (active >= concurrency) return false;
    return priority !== 'background' || activeBackground < backgroundConcurrency;
  }

  function startSlot(priority) {
    active += 1;
    if (priority === 'background') activeBackground += 1;
    return () => releaseSlot(priority);
  }

  function acquireSlot(priority = 'foreground') {
    const normalizedPriority = priority === 'background' ? 'background' : 'foreground';
    if (stopped || !enabled || toolUnavailable) return Promise.reject(Object.assign(new Error('thumbnail renderer unavailable'), { code:'METADATA_COVER_THUMBNAIL_UNAVAILABLE' }));
    if (canStart(normalizedPriority)) return Promise.resolve(startSlot(normalizedPriority));
    if (foregroundWaiters.length + backgroundWaiters.length >= maxPending) return Promise.reject(Object.assign(new Error('thumbnail renderer queue full'), { code:'METADATA_COVER_THUMBNAIL_BUSY' }));
    const queue = normalizedPriority === 'background' ? backgroundWaiters : foregroundWaiters;
    return new Promise((resolve, reject) => queue.push({ resolve, reject, priority:normalizedPriority }));
  }

  function drainWaiters() {
    if (stopped || toolUnavailable) return;
    while (active < concurrency) {
      let waiter = foregroundWaiters.shift();
      if (!waiter && activeBackground < backgroundConcurrency) waiter = backgroundWaiters.shift();
      if (!waiter) return;
      waiter.resolve(startSlot(waiter.priority));
    }
  }

  function releaseSlot(priority) {
    active = Math.max(0, active - 1);
    if (priority === 'background') activeBackground = Math.max(0, activeBackground - 1);
    drainWaiters();
  }

  function rejectWaiters(error) {
    while (foregroundWaiters.length) foregroundWaiters.shift().reject(error);
    while (backgroundWaiters.length) backgroundWaiters.shift().reject(error);
  }

  async function validateThumbnailFile(filePath) {
    let handle = null;
    try {
      const noFollow = Number(fs.constants.O_NOFOLLOW) || 0;
      handle = await fs.promises.open(filePath, fs.constants.O_RDONLY | noFollow);
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size <= 0 || stat.size > maxOutputBytes) return null;
      const head = Buffer.alloc(12);
      const read = await handle.read(head, 0, head.length, 0);
      if (read.bytesRead < 12 || !isWebpHeader(head)) return null;
      return { handle, stat };
    } catch (error) {
      if (error && ['ENOENT','ENOTDIR','ELOOP'].includes(error.code)) return null;
      throw error;
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
  }

  async function openThumbnailForRead(assetId) {
    const id = String(assetId || '').toLowerCase();
    if (!enabled || !validAssetId(id)) return null;
    const filePath = thumbPath(id);
    const noFollow = Number(fs.constants.O_NOFOLLOW) || 0;
    let handle = null;
    try {
      handle = await fs.promises.open(filePath, fs.constants.O_RDONLY | noFollow);
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size <= 0 || stat.size > maxOutputBytes) {
        await handle.close().catch(() => {});
        await fs.promises.rm(filePath, { force:true }).catch(() => {});
        return null;
      }
      const head = Buffer.alloc(12);
      const read = await handle.read(head, 0, head.length, 0);
      if (read.bytesRead < 12 || !isWebpHeader(head)) {
        await handle.close().catch(() => {});
        await fs.promises.rm(filePath, { force:true }).catch(() => {});
        await cacheIndex.remove(path.basename(filePath));
        return null;
      }
      await cacheIndex.upsert(path.basename(filePath), { bytes:Number(stat.size) || 0, mtimeMs:Number(stat.mtimeMs) || 0, lastAccessMs:Date.now() });
      return {
        assetId:id,
        filePath,
        mime:'image/webp',
        ext:'webp',
        stat,
        handle,
        schema:THUMBNAIL_SCHEMA,
        width,
        quality,
        pass:METADATA_COVER_THUMBNAIL_PASS,
        close:() => handle.close()
      };
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      if (error && ['ENOENT','ENOTDIR','ELOOP'].includes(error.code)) return null;
      throw error;
    }
  }

  async function runConvert(sourceOpened, outputPath) {
    const deadline=Date.now()+timeoutMs;
    // Explicit custom executable remains authoritative. The native path is
    // opt-in until its production resource limits and dependency are qualified.
    if (nativeImage.engine.available() && executable===fallbackExecutable) {
      try {
        const data=await nativeImage.readBounded(sourceOpened.handle);
        if(data){
          const output=await nativeImage.engine.render({kind:'cover',data,width,quality,maxOutputBytes,maxPixels:Math.min(16*1024*1024,Math.floor(memoryLimitMiB*1024*1024/16))},Math.min(3000,deadline-Date.now()-500));
          if(output){await fs.promises.writeFile(outputPath,output,{flag:'wx',mode:0o600});return;}
        }
      } catch { /* fall back to the existing bounded renderer */ }
      await fs.promises.rm(outputPath,{force:true}).catch(()=>{});
    }
    const remaining=deadline-Date.now();
    if(remaining<=0)throw Object.assign(new Error('thumbnail conversion timed out'),{code:'METADATA_COVER_THUMBNAIL_TIMEOUT'});
    const args = [
      '-limit', 'memory', `${memoryLimitMiB}MiB`,
      '-limit', 'map', `${mapLimitMiB}MiB`,
      '-limit', 'disk', `${diskLimitMiB}MiB`,
      '-limit', 'thread', String(threadLimit),
      '-',
      '-delete', '1--1',
      '-auto-orient',
      '-thumbnail', `${width}x${width * 2}>`,
      '-strip',
      '-quality', String(quality),
      '-define', 'webp:method=4',
      `webp:${outputPath}`
    ];
    const child = spawn(executable, args, { stdio:['pipe', 'ignore', 'pipe'], windowsHide:true });
    let stderr = '';
    let spawnError = null;
    child.stderr.on('data', chunk => {
      if (stderr.length < 8192) stderr += String(chunk).slice(0, 8192 - stderr.length);
    });
    child.once('error', error => { spawnError = error; });
    const sourceStream = sourceOpened.handle.createReadStream({ start:0, autoClose:false });
    sourceStream.once('error', error => {
      spawnError = spawnError || error;
      try { child.stdin.destroy(error); } catch {}
      try { child.kill('SIGKILL'); } catch {}
    });
    child.stdin.on('error', error => {
      if (error && error.code !== 'EPIPE') spawnError = spawnError || error;
    });
    sourceStream.pipe(child.stdin);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch {}
    }, remaining);
    timer.unref?.();
    const code = await new Promise(resolve => child.once('close', value => resolve(value)));
    clearTimeout(timer);
    if (spawnError) throw spawnError;
    if (timedOut) throw Object.assign(new Error('thumbnail conversion timed out'), { code:'METADATA_COVER_THUMBNAIL_TIMEOUT' });
    if (code !== 0) throw Object.assign(new Error(`thumbnail conversion failed (${code}): ${stderr.trim().slice(0, 500)}`), { code:'METADATA_COVER_THUMBNAIL_CONVERT_FAILED' });
  }

  async function renderThumbnail(assetId, sourceOpened, options = {}) {
    const id = String(assetId || '').toLowerCase();
    if (!enabled || !validAssetId(id) || !sourceOpened?.handle) return null;
    const filePath = thumbPath(id);
    const existing = await openThumbnailForRead(id);
    if (existing) {
      await existing.close().catch(() => {});
      return filePath;
    }
    // Warming is opportunistic. Queuing it while all allowed slots are busy
    // also keeps a scheduler lease and can make a visible request join a low
    // priority wait for the same asset.
    if (resourceScheduler?.enabled && options.priority === 'background'
      && (!canStart('background') || foregroundWaiters.length)) return null;
    const resourceRelease = options.priority === 'background'
      ? resourceScheduler?.tryAcquire('thumbnail')
      : resourceScheduler?.track('thumbnail');
    if(resourceScheduler && !resourceRelease) return null;
    let release;
    try { release = await acquireSlot(options.priority); }
    catch(error){resourceRelease?.();throw error;}
    const temp = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      const doubleCheck = await openThumbnailForRead(id);
      if (doubleCheck) {
        await doubleCheck.close().catch(() => {});
        return filePath;
      }
      await runConvert(sourceOpened, temp);
      const checked = await validateThumbnailFile(temp);
      if (!checked) throw Object.assign(new Error('thumbnail renderer produced an invalid WebP'), { code:'METADATA_COVER_THUMBNAIL_INVALID' });
      await fs.promises.chmod(temp, 0o600).catch(() => {});
      try {
        await fs.promises.rename(temp, filePath);
      } catch (error) {
        if (!error || !['EEXIST','EPERM'].includes(error.code)) throw error;
        await fs.promises.rm(temp, { force:true }).catch(() => {});
      }
      const finalStat = await fs.promises.stat(filePath);
      await cacheIndex.upsert(path.basename(filePath), { bytes:Number(finalStat.size) || 0, mtimeMs:Number(finalStat.mtimeMs) || Date.now(), lastAccessMs:Date.now() });
      lastError = '';
      void pruneCache('post-render', id).catch(error => logger?.warn?.('metadata cover thumbnail prune failed:', error?.message || error));
      return filePath;
    } catch (error) {
      await fs.promises.rm(temp, { force:true }).catch(() => {});
      lastError = String(error?.message || error);
      if (error && error.code === 'ENOENT') {
        toolUnavailable = true;
        rejectWaiters(Object.assign(new Error('thumbnail renderer executable not found'), { code:'METADATA_COVER_THUMBNAIL_UNAVAILABLE' }));
      }
      throw error;
    } finally {
      release();
      resourceRelease?.();
    }
  }

  function ensureThumbnail(assetId, sourceOpened, options = {}) {
    const id = String(assetId || '').toLowerCase();
    if (!enabled || !validAssetId(id) || toolUnavailable) return Promise.resolve(null);
    const existing = inflight.get(id);
    if (existing) return existing;
    const promise = renderThumbnail(id, sourceOpened, options)
      .catch(error => {
        if (!['METADATA_COVER_THUMBNAIL_BUSY','METADATA_COVER_THUMBNAIL_UNAVAILABLE'].includes(error?.code)) {
          logger?.warn?.('metadata cover thumbnail render failed:', id.slice(0, 12), error?.message || error);
        }
        return null;
      })
      .finally(() => inflight.delete(id));
    inflight.set(id, promise);
    return promise;
  }

  async function removeThumbnail(assetId) {
    const id = String(assetId || '').toLowerCase();
    if (!validAssetId(id)) return false;
    const filePath = thumbPath(id);
    await fs.promises.rm(filePath, { force:true }).catch(() => {});
    await cacheIndex.remove(path.basename(filePath));
    return true;
  }

  async function listEntries() {
    if (!enabled) return [];
    const indexed = await cacheIndex.list();
    return indexed.map(item => ({ ...item, filePath:path.join(thumbnailDir, item.name) }));
  }

  async function pruneCache(reason = 'scheduled', preserveAssetId = '') {
    if (!enabled) return { reason, scanned:0, deleted:0, totalBytes:0, maxCacheBytes };
    const now = Date.now();
    if (reason === 'post-render' && now - lastPruneStartedAt < DEFAULT_PRUNE_INTERVAL_MS) return null;
    if (pruneInflight) return pruneInflight;
    lastPruneStartedAt = now;
    pruneInflight = (async () => {
      const entries = await listEntries();
      let totalBytes = entries.reduce((sum, item) => sum + item.bytes, 0);
      let deleted = 0;
      if (totalBytes > maxCacheBytes) {
        const candidates = entries
          .filter(item => item.assetId !== preserveAssetId)
          .sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
        for (const item of candidates) {
          if (totalBytes <= maxCacheBytes) break;
          try {
            await fs.promises.rm(item.filePath, { force:true });
            totalBytes = Math.max(0, totalBytes - item.bytes);
            deleted += 1;
            await cacheIndex.remove(item.name);
          } catch (error) {
            logger?.warn?.('metadata cover thumbnail delete failed:', item.name, error?.message || error);
          }
        }
      }
      return { reason, scanned:entries.length, deleted, totalBytes, maxCacheBytes, completedAt:new Date().toISOString(), pass:METADATA_COVER_THUMBNAIL_PASS };
    })().finally(() => { pruneInflight = null; });
    return pruneInflight;
  }

  async function stop() {
    stopped = true;
    const error = Object.assign(new Error('thumbnail renderer stopped'), { code:'METADATA_COVER_THUMBNAIL_STOPPED' });
    rejectWaiters(error);
    await Promise.allSettled([...inflight.values()]);
    if (pruneInflight) await pruneInflight.catch(() => {});
    await cacheIndex.stop().catch(() => {});
  }

  function getStatus() {
    return {
      enabled,
      schema:THUMBNAIL_SCHEMA,
      width,
      quality,
      concurrency,
      backgroundConcurrency,
      maxPending,
      active,
      activeBackground,
      pending:foregroundWaiters.length + backgroundWaiters.length,
      foregroundPending:foregroundWaiters.length,
      backgroundPending:backgroundWaiters.length,
      inflight:inflight.size,
      maxCacheBytes,
      toolUnavailable,
      nativeImage:nativeImage.engine.getStatus(),
      executable,
      memoryLimitMiB,
      mapLimitMiB,
      diskLimitMiB,
      threadLimit,
      cacheIndex:cacheIndex.getStatus(),
      lastError,
      pass:METADATA_COVER_THUMBNAIL_PASS
    };
  }

  return {
    forgetRemovedThumbnail:assetId => cacheIndex.remove(`${assetId}.webp`),
    isRendering:assetId => inflight.has(assetId),
    schema:THUMBNAIL_SCHEMA,
    width,
    quality,
    enabled,
    openThumbnailForRead,
    ensureThumbnail,
    removeThumbnail,
    pruneCache,
    getStatus,
    stop,
    pass:METADATA_COVER_THUMBNAIL_PASS
  };
}

module.exports = { METADATA_COVER_THUMBNAIL_PASS, THUMBNAIL_SCHEMA, createMetadataCoverThumbnailService, isWebpHeader };
