'use strict';

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { performance } = require('perf_hooks');
const { decodeTextBuffer } = require('./text-decoder-service');
const { isConvertedBookPath } = require('./epub-content-service');
const { loadJsonWithBackup, durableRemoveAsync } = require('../repositories/json-file-store');
const { loadCompressedJsonWithBackup } = require('../repositories/compressed-json-file-store');
const {
  LIBRARY_FINGERPRINT_SHARDED_STORE_PASS,
  shardIndexForKey,
  bucketEntries,
  loadShardedFingerprintStore,
  flushShardedFingerprintStore
} = require('./library-fingerprint-sharded-store');
const { buildSketch, getSketchBackend, sketchSimilarity } = require('./library-fingerprint-sketch');
const {isIllustratedBundle,isComicArchive}=require('./illustrated-bundle-service');
const isNonTextArchive = value => isConvertedBookPath(value) || isComicArchive(value);
const {readIllustratedTextSamples,signature}=require('./illustrated-text-samples');
const {match:matchPreset,ruleRevision}=require('./illustrated-presets');
function sourceKindFor(file){const p=matchPreset(file);return p?(ruleRevision(p)?'illustrated-text-v1:'+ruleRevision(p):'illustrated-text-v1'):'plain-text-v1';}
function compatibleSource(novel,entry){return !!entry&&(!isIllustratedBundle(novel?.singlePath)||entry.sourceKind===sourceKindFor(novel?.singlePath));}

const LIBRARY_CONTENT_FINGERPRINT_PASS = 'v642-library-content-fingerprint-pass';
const LIBRARY_CONTENT_FINGERPRINT_CACHE_PASS = 'v642-library-content-fingerprint-cache-pass';
const LIBRARY_CONTENT_FINGERPRINT_COMPRESSED_CACHE_PASS = 'v642-library-content-fingerprint-compressed-cache-pass';
const LIBRARY_FINGERPRINT_SEMANTIC_REVISION_PASS = 'v646-library-fingerprint-semantic-revision-pass';
const LIBRARY_FINGERPRINT_BATCHED_REVISION_PASS = 'v833-library-fingerprint-batched-revision-pass';
const LIBRARY_FINGERPRINT_STALE_WHILE_REVALIDATE_PASS = 'v833-library-fingerprint-stale-while-revalidate-pass';
const LIBRARY_FINGERPRINT_SHARDED_PERSISTENCE_PASS = 'v834-library-fingerprint-sharded-persistence-pass';
const LIBRARY_FINGERPRINT_BACKGROUND_WALKER_PASS = 'v848-library-fingerprint-background-walker-pass';
const LIBRARY_FINGERPRINT_IO_OBSERVABILITY_PASS = 'v866-library-fingerprint-io-observability-pass';
const LIBRARY_FINGERPRINT_QUEUE_PRESSURE_PASS = 'v1028-fingerprint-queue-pressure-pass';
const SCHEMA_VERSION = 1;
const NORMALIZATION_VERSION = 1;
const DEFAULT_SAMPLE_BYTES = 128 * 1024;
const DEFAULT_SAMPLE_CHARS = 16000;
const DEFAULT_SLOW_IO_THRESHOLD_MS = 250;
const IO_EWMA_ALPHA = 0.25;

function bounded(value, fallback, min, max) {
  const parsed = Number(value);
  return Math.max(min, Math.min(max, Number.isFinite(parsed) ? Math.floor(parsed) : fallback));
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function normalizeRelativePath(value) {
  // This is a filesystem identity, not a title/search comparison key.
  // Unicode normalization or trimming can point at a different real file.
  return String(value || '').replaceAll('\\', '/');
}

function normalizeSampleText(value, maxChars = DEFAULT_SAMPLE_CHARS) {
  let text = String(value || '').replace(/^\uFEFF/u, '').normalize('NFKC').replace(/\r\n?/gu, '\n');
  text = text
    .replace(/https?:\/\/\S+/giu, ' ')
    .replace(/^\s*(?:텍본|텍스트본|공유|배포|업로더|다운로드|출처|원본|목차|차례)\s*[:：].*$/gimu, ' ')
    .replace(/^\s*(?:본\s*파일은|무단\s*배포|재배포\s*금지|개인\s*소장).*$/gimu, ' ')
    .replace(/[\t\u00a0\u2000-\u200b\u202f\u205f\u3000]+/gu, ' ')
    .replace(/\n{3,}/gu, '\n\n')
    .replace(/ {2,}/gu, ' ')
    .trim();
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
  let start = 0;
  for (let index = 0; index < Math.min(lines.length, 80); index += 1) {
    const line = lines[index];
    const prose = /[가-힣ぁ-んァ-ヶ一-龠A-Za-z]{8,}/u.test(line) && line.length >= 24;
    const heading = /^(?:제?\s*\d{1,7}\s*(?:화|회|편|장)|chapter\s*\d+|prologue|프롤로그)/iu.test(line);
    if (prose || heading) { start = index; break; }
  }
  return lines.slice(start).join('\n').slice(0, Math.max(1024, maxChars));
}

function replacementRatio(text) {
  const value = String(text || '');
  return (value.match(/\uFFFD/gu) || []).length / Math.max(1, value.length);
}

function normalizeFingerprintRecord(key, raw) {
  const relativePath = normalizeRelativePath(key || raw && raw.relativePath);
  if (!relativePath || !raw || typeof raw !== 'object') return null;
  return {
    relativePath,
    sourceKind:String(raw.sourceKind||''),
    sourceBytes:Math.max(0,Number(raw.sourceBytes)||Number(raw.bytes)||0),
    sourceSignature:String(raw.sourceSignature||''),
    bytes:Math.max(0, Number(raw.bytes) || 0),
    mtimeMs:Math.max(0, Math.trunc(Number(raw.mtimeMs) || 0)),
    encoding:String(raw.encoding || ''),
    prefixHash:String(raw.prefixHash || ''),
    prefixSketch:String(raw.prefixSketch || ''),
    middleHash:String(raw.middleHash || ''),
    middleSketch:String(raw.middleSketch || ''),
    prefixChars:Math.max(0, Number(raw.prefixChars) || 0),
    middleChars:Math.max(0, Number(raw.middleChars) || 0),
    replacementRatio:Math.max(0, Number(raw.replacementRatio) || 0),
    computedAt:Math.max(0, Number(raw.computedAt) || 0),
    verifiedAt:Math.max(0, Number(raw.verifiedAt) || 0),
    normalizationVersion:NORMALIZATION_VERSION,
    schemaVersion:SCHEMA_VERSION
  };
}

function normalizeState(value, consume = false) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const entries = Object.create(null);
  const source = input.entries && typeof input.entries === 'object' ? input.entries : {};
  for (const key of Object.keys(source)) {
    const record = normalizeFingerprintRecord(key, source[key]);
    if (consume) delete source[key];
    if (record) entries[record.relativePath] = record;
  }
  return { schemaVersion:SCHEMA_VERSION, normalizationVersion:NORMALIZATION_VERSION, updatedAt:Math.max(0, Number(input.updatedAt) || 0), entries };
}

function createLibraryContentFingerprintService(options = {}) {
  const cachePath = String(options.cachePath || '').trim();
  const compressedCachePath = String(options.compressedCachePath || `${cachePath}.gz`);
  const libraryService = options.libraryService;
  const logger = options.logger || console;
  if (!cachePath || !libraryService) throw new Error('fingerprint cachePath and libraryService are required');
  const sampleBytes = bounded(options.sampleBytes, DEFAULT_SAMPLE_BYTES, 16 * 1024, 512 * 1024);
  const sampleChars = bounded(options.sampleChars, DEFAULT_SAMPLE_CHARS, 4000, 64000);
  const concurrency = bounded(options.concurrency, 1, 1, 4);
  const queueMax = bounded(options.queueMax, 512, 32, 4096);
  const maxEntries = bounded(options.maxEntries, 100000, 1000, 250000);
  const freshnessMs = bounded(options.freshnessMs, 10 * 60 * 1000, 30000, 24 * 60 * 60 * 1000);
  const staleWhileRevalidateMs = bounded(options.staleWhileRevalidateMs, 24 * 60 * 60 * 1000, freshnessMs, 7 * 24 * 60 * 60 * 1000);
  const backgroundBatch = bounded(options.backgroundBatch, 64, 1, 512);
  const backgroundWalkerEnabled = options.backgroundWalkerEnabled !== false;
  const backgroundWalkerStartDelayMs = bounded(options.backgroundWalkerStartDelayMs, 20000, 1000, 10 * 60 * 1000);
  const backgroundWalkerIntervalMs = bounded(options.backgroundWalkerIntervalMs, 5000, 1000, 5 * 60 * 1000);
  const backgroundWalkerQueueTarget = bounded(options.backgroundWalkerQueueTarget, 8, 1, 128);
  const slowIoThresholdMs = bounded(options.slowIoThresholdMs, DEFAULT_SLOW_IO_THRESHOLD_MS, 25, 60000);
  const contentActivitySnapshot = typeof options.contentActivitySnapshot === 'function' ? options.contentActivitySnapshot : null;
  const semanticRevisionMaxDelayMs = bounded(options.semanticRevisionMaxDelayMs, 2000, 100, 30000);
  const semanticChangeJournalMax = bounded(options.semanticChangeJournalMax, 4096, 128, 65536);
  const compressionLevel = bounded(options.compressionLevel, 6, 1, 9);
  const shardCount = bounded(options.shardCount, 32, 4, 256);
  const shardedStore = loadShardedFingerprintStore({ compressedCachePath, shardCount, deferBuckets:true, normalizeRecord:normalizeFingerprintRecord, sqlite:options.sqlite !== false && process.env.LIBRARY_FINGERPRINT_SQLITE !== '0' });
  const compressedLoaded = shardedStore.ok ? { ok:false, data:null, source:'skipped' } : loadCompressedJsonWithBackup(compressedCachePath, null);
  const legacyLoaded = shardedStore.ok || compressedLoaded.ok ? null : loadJsonWithBackup(cachePath, null);
  const loaded = compressedLoaded.ok ? compressedLoaded : legacyLoaded;
  let state = shardedStore.ok
    ? (shardedStore.normalizedEntries
      ? {schemaVersion:SCHEMA_VERSION,normalizationVersion:NORMALIZATION_VERSION,updatedAt:Math.max(0,Number(shardedStore.manifest?.updatedAt)||0),entries:shardedStore.entries}
      : normalizeState({ updatedAt:shardedStore.manifest && shardedStore.manifest.updatedAt, entries:shardedStore.entries }, true))
    : normalizeState(loaded && loaded.data, true);
  // The bootstrap source is disposable; live entries/buckets own records now.
  // Never retain the original map (including stale or evicted sketches).
  shardedStore.entries = null;
  if(shardedStore.sqliteEnabled){shardedStore.liveEntries=state.entries;shardedStore.buckets=null;}
  else shardedStore.buckets = bucketEntries(state.entries, shardCount);
  let revision = 1;
  let entryCount = Object.keys(state.entries).length;
  let dirty = !!shardedStore.needsRewrite || !!(legacyLoaded && legacyLoaded.ok) || !!compressedLoaded.ok;
  let loadedFromLegacy = !shardedStore.ok && (!!(legacyLoaded && legacyLoaded.ok) || !!compressedLoaded.ok);
  let storageBytes = shardedStore.ok
    ? { logical:shardedStore.logicalBytesByShard.reduce((sum, value) => sum + (Number(value) || 0), 0), compressed:shardedStore.compressedBytesByShard.reduce((sum, value) => sum + (Number(value) || 0), 0) }
    : { logical:Math.max(0, Number(compressedLoaded.jsonBytes) || (legacyLoaded && legacyLoaded.path ? (()=>{ try{return fs.lstatSync(legacyLoaded.path).size;}catch{return 0;} })() : 0)), compressed:Math.max(0, Number(compressedLoaded.compressedBytes) || 0) };
  const dirtyShards = new Set();
  const dirtyKeys = new Set();
  if (dirty) for (let index = 0; index < shardCount; index += 1) dirtyShards.add(index);
  let stopped = false;
  let libraryCursor = 0;
  let active = 0;
  let flushTimer = null;
  let semanticRevisionTimer = null;
  let backgroundWalkerTimer = null;
  let resourceRetryTimer = null;
  let pumpHandle = null;
  let flushPromise = Promise.resolve();
  const pendingSemanticChanges = new Map();
  const semanticChangeJournal = [];
  const queue = [];
  const queued = new Set();
  const inflight = new Map();
  const readController=new AbortController();
  const failures=new Map();
  const metrics = { pumpScheduled:0, pumpCoalesced:0, libraryRowsScanned:0, libraryScanBudgetStops:0, queued:0, completed:0, failed:0, cacheHits:0, cacheMisses:0, staleHits:0, queueDrops:0, duplicateRequestsSuppressed:0, queuePressureSkips:0, priorityPreemptions:0, priorityPromotions:0, bytesRead:0, verificationUpdates:0, semanticUpdates:0, semanticRevisionCommits:0, evictedEntries:0, shardWrites:0, shardFlushes:0, backgroundWalkerRuns:0, backgroundWalkerStoragePressureSkips:0, backgroundWalkerQueued:0, backgroundWalkerSkips:0, computeSamples:0, readSamples:0, lastComputeMs:0, computeEwmaMs:0, maxComputeMs:0, lastReadMs:0, readEwmaMs:0, maxReadMs:0, slowComputeCount:0, slowReadCount:0, lastComputeBytesRead:0, maxComputeBytesRead:0, backgroundWalkerContentPressureObservations:0 };
  const backgroundTelemetry = {
    lastTickAt:0,
    lastScheduledDelayMs:backgroundWalkerStartDelayMs,
    lastEffectiveIntervalMs:0,
    intervalEwmaMs:0,
    lastSkipReason:'',
    lastWouldThrottleReason:'',
    lastQueuePressure:0,
    lastQueueHeadroom:backgroundWalkerQueueTarget,
    lastQueued:0,
    lastContentActivity:null
  };

  function roundedMs(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Number(number.toFixed(3)) : 0;
  }

  function ewma(previous, sample) {
    const current = Number(sample) || 0;
    if (!(current > 0)) return Math.max(0, Number(previous) || 0);
    const prior = Number(previous) || 0;
    return roundedMs(prior > 0 ? prior * (1 - IO_EWMA_ALPHA) + current * IO_EWMA_ALPHA : current);
  }

  function recordReadTelemetry(durationMs) {
    const value = roundedMs(durationMs);
    metrics.readSamples += 1;
    metrics.lastReadMs = value;
    metrics.readEwmaMs = ewma(metrics.readEwmaMs, value);
    metrics.maxReadMs = Math.max(Number(metrics.maxReadMs) || 0, value);
    if (value >= slowIoThresholdMs) metrics.slowReadCount += 1;
  }

  function recordComputeTelemetry(durationMs, io) {
    const value = roundedMs(durationMs);
    const bytesRead = Math.max(0, Number(io && io.bytesRead) || 0);
    metrics.computeSamples += 1;
    metrics.lastComputeMs = value;
    metrics.computeEwmaMs = ewma(metrics.computeEwmaMs, value);
    metrics.maxComputeMs = Math.max(Number(metrics.maxComputeMs) || 0, value);
    metrics.lastComputeBytesRead = bytesRead;
    metrics.maxComputeBytesRead = Math.max(Number(metrics.maxComputeBytesRead) || 0, bytesRead);
    if (value >= slowIoThresholdMs) metrics.slowComputeCount += 1;
  }

  function normalizeContentActivity(value) {
    if (!value || typeof value !== 'object') return { active:false };
    const snapshot = {
      fileCacheInflightEntries:Math.max(0, Number(value.fileCacheInflightEntries) || 0),
      statSignatureInflightEntries:Math.max(0, Number(value.statSignatureInflightEntries) || 0),
      chunkPayloadWritesInflight:Math.max(0, Number(value.chunkPayloadWritesInflight) || 0),
      chunkIndexPending:Math.max(0, Number(value.chunkIndexPending) || 0),
      activeWorkers:Math.max(0, Number(value.activeWorkers) || 0),
      queuedWorkerTasks:Math.max(0, Number(value.queuedWorkerTasks) || 0)
    };
    snapshot.active = value.active === true || Object.values(snapshot).some(item => Number(item) > 0);
    return snapshot;
  }

  function markEntryDirty(relativePath) {
    const key = normalizeRelativePath(relativePath);
    if (!key) return;
    dirty = true;
    dirtyShards.add(shardIndexForKey(key, shardCount));
    dirtyKeys.add(key);
  }

  function setEntry(relativePath, record) {
    const key = normalizeRelativePath(relativePath);
    if (!key) return;
    state.entries[key] = record;
    if(shardedStore.buckets)shardedStore.buckets[shardIndexForKey(key, shardCount)][key] = record;
    markEntryDirty(key);
  }

  function deleteEntry(relativePath) {
    const key = normalizeRelativePath(relativePath);
    if (!key || !state.entries[key]) return false;
    delete state.entries[key];
    if(shardedStore.buckets)delete shardedStore.buckets[shardIndexForKey(key, shardCount)][key];
    markEntryDirty(key);
    return true;
  }

  function entryForNovel(novel, options = {}) {
    const relativePath = normalizeRelativePath(novel && novel.singlePath);
    if (!relativePath || isNonTextArchive(relativePath)) return null;
    const entry = state.entries[relativePath] || null;
    if (!compatibleSource(novel,entry) || entry.normalizationVersion !== NORMALIZATION_VERSION) {
      metrics.cacheMisses += 1;
      return null;
    }
    const ageMs = Date.now() - (entry.verifiedAt || entry.computedAt || 0);
    if (ageMs > freshnessMs) {
      if (options.queueRefresh !== false) request(novel, { priority:'low' });
      if (ageMs <= staleWhileRevalidateMs) {
        metrics.staleHits += 1;
        metrics.cacheHits += 1;
        return entry;
      }
      metrics.cacheMisses += 1;
      return null;
    }
    metrics.cacheHits += 1;
    return entry;
  }

  function getRevision() { return revision; }

  function getChangesSince(fromRevision) {
    const from = Math.max(0, Number(fromRevision) || 0);
    if (from === revision) return { complete:true, fromRevision:from, toRevision:revision, changes:[] };
    if (from > revision) return { complete:false, fromRevision:from, toRevision:revision, changes:[] };
    const oldestRevision = semanticChangeJournal.length ? Math.max(1, Number(semanticChangeJournal[0].revision) || 1) : revision;
    if (semanticChangeJournal.length && from < oldestRevision - 1) return { complete:false, fromRevision:from, toRevision:revision, changes:[] };
    const changes = semanticChangeJournal.filter(change => Math.max(0, Number(change.revision) || 0) > from);
    if (!changes.length && from !== revision) return { complete:false, fromRevision:from, toRevision:revision, changes:[] };
    return { complete:true, fromRevision:from, toRevision:revision, changes:changes.map(change => ({ ...change })) };
  }

  function commitSemanticChanges() {
    if (!pendingSemanticChanges.size) return false;
    if (semanticRevisionTimer) { clearTimeout(semanticRevisionTimer); semanticRevisionTimer = null; }
    revision += 1;
    for (const change of pendingSemanticChanges.values()) semanticChangeJournal.push({ revision, ...change });
    pendingSemanticChanges.clear();
    if (semanticChangeJournal.length > semanticChangeJournalMax) semanticChangeJournal.splice(0, semanticChangeJournal.length - semanticChangeJournalMax);
    metrics.semanticRevisionCommits += 1;
    return true;
  }

  function queueSemanticChange(novel, relativePath) {
    const novelId = String(novel && novel.id || '');
    const key = normalizeRelativePath(relativePath);
    if (!key) return;
    pendingSemanticChanges.set(key, { novelId, relativePath:key, changedAt:Date.now() });
    if (!semanticRevisionTimer) {
      semanticRevisionTimer = setTimeout(() => { semanticRevisionTimer = null; commitSemanticChanges(); }, semanticRevisionMaxDelayMs);
      semanticRevisionTimer.unref?.();
    }
  }

  function getCached(novel, options = {}) { return entryForNovel(novel, options); }

  function scheduleFlush() {
    if (flushTimer || stopped) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flush().catch(() => {});
    }, 1000);
    flushTimer.unref?.();
  }

  async function readRange(handle, start, length, io = null) {
    const buffer = Buffer.allocUnsafe(length);
    const startedAt = performance.now();
    let bytesRead=0;
    while(bytesRead<length){readController.signal.throwIfAborted();const result=await handle.read(buffer,bytesRead,length-bytesRead,Math.max(0,start)+bytesRead);if(!result.bytesRead)throw Object.assign(Error('Fingerprint sample truncated'),{code:'LIBRARY_FINGERPRINT_CHANGED'});bytesRead+=result.bytesRead;}
    const durationMs = performance.now() - startedAt;
    metrics.bytesRead += bytesRead;
    recordReadTelemetry(durationMs);
    if (io) {
      io.bytesRead += bytesRead;
      io.readMs += Math.max(0, Number(durationMs) || 0);
      io.readOps += 1;
    }
    return buffer;
  }

  async function compute(novel) {
    const computeStartedAt = performance.now();
    const io = { bytesRead:0, readMs:0, readOps:0 };
    try {
    const relativePath = normalizeRelativePath(novel && novel.singlePath);
    if (!relativePath) throw Object.assign(new Error('singlePath required'), { code:'LIBRARY_FINGERPRINT_PATH_REQUIRED' });
    const absolutePath = libraryService.safeJoinUnderLibrary(relativePath);
    const [root,realPath]=await Promise.all([fs.promises.realpath(libraryService.safeJoinUnderLibrary('')),fs.promises.realpath(absolutePath)]);
    if(!realPath.startsWith(root+path.sep))throw Error('Fingerprint target is outside the library');
    const stat = await fs.promises.lstat(absolutePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw Object.assign(new Error('fingerprint target is not a regular file'), { code:'LIBRARY_FINGERPRINT_NOT_REGULAR' });
    let bytes = Math.max(0, Number(stat.size) || 0);
    const mtimeMs = Math.max(0, Math.trunc(Number(stat.mtimeMs) || 0));
    const existing = state.entries[relativePath];
    if (compatibleSource(novel,existing) && (existing.sourceBytes??existing.bytes) === bytes && existing.mtimeMs === mtimeMs && existing.sourceSignature===signature(stat) && existing.normalizationVersion === NORMALIZATION_VERSION) {
      existing.verifiedAt = Date.now();
      metrics.verificationUpdates += 1;
      markEntryDirty(relativePath);
      scheduleFlush();
      return existing;
    }
    const illustrated=isIllustratedBundle(relativePath);
    const handle = illustrated?null:await fs.promises.open(absolutePath,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
    try {
      let prefixBuffer,middleBuffer,middleStart;
      if(illustrated){
        let samples;
        if(ruleRevision(matchPreset(relativePath))){
          if(!options.illustratedBundleService)throw Error('Custom illustrated fingerprint service unavailable');
          const bundle=await options.illustratedBundleService.load(absolutePath);
          readController.signal.throwIfAborted();
          const buffer=Buffer.from(bundle.raw,'utf8');const middleStart=buffer.length>sampleBytes*2?Math.max(0,Math.floor(buffer.length*.25)-4):0;
          samples={prefixBuffer:buffer.subarray(0,sampleBytes),middleBuffer:middleStart?buffer.subarray(middleStart,middleStart+sampleBytes):Buffer.alloc(0),middleStart,bytes:buffer.length,stat:await fs.promises.lstat(absolutePath)};
          if(bundle.fingerprint!==signature(stat))throw Error('File changed during fingerprint analysis');
        }else samples=await readIllustratedTextSamples(absolutePath,{sampleBytes,signal:readController.signal,onRead(count){metrics.bytesRead+=count;io.bytesRead+=count;}});
        if(signature(samples.stat)!==signature(stat))throw Object.assign(Error('File changed during fingerprint analysis'),{code:'LIBRARY_FINGERPRINT_CHANGED'});
        ({prefixBuffer,middleBuffer,middleStart,bytes}=samples);
      }else{
        if(signature(await handle.stat())!==signature(stat))throw Error('File changed during fingerprint analysis');
        prefixBuffer=await readRange(handle,0,Math.min(sampleBytes,bytes),io);
        middleStart=bytes>sampleBytes*2?Math.max(0,Math.floor(bytes*.25)-4):0;
        middleBuffer=middleStart>0?await readRange(handle,middleStart,Math.min(sampleBytes,bytes-middleStart),io):Buffer.alloc(0);
        if(signature(await handle.stat())!==signature(stat))throw Error('File changed during fingerprint analysis');
      }
      if(signature(await fs.promises.lstat(absolutePath))!==signature(stat))throw Error('File changed during fingerprint analysis');
      readController.signal.throwIfAborted();
      const prefixDecoded = decodeTextBuffer(prefixBuffer, { sampleSize:Math.min(prefixBuffer.length, 65536) });
      const middleDecoded = middleBuffer.length ? decodeTextBuffer(middleBuffer, { sampleSize:Math.min(middleBuffer.length, 65536), forceEncoding:prefixDecoded.encoding }) : { text:'', encoding:prefixDecoded.encoding };
      const prefixText = normalizeSampleText(prefixDecoded.text, sampleChars);
      const middleDecodedText = middleStart > 0 ? String(middleDecoded.text || '').slice(8) : String(middleDecoded.text || '');
      const middleText = normalizeSampleText(middleDecodedText, Math.max(4000, Math.floor(sampleChars / 2)));
      const record = {
        schemaVersion:SCHEMA_VERSION,
        normalizationVersion:NORMALIZATION_VERSION,
        relativePath,
        sourceKind:sourceKindFor(relativePath),
        sourceBytes:stat.size,
        sourceSignature:signature(stat),
        bytes,
        mtimeMs,
        encoding:String(prefixDecoded.encoding || ''),
        prefixHash:sha256(prefixText),
        prefixSketch:buildSketch(prefixText),
        middleHash:middleText ? sha256(middleText) : '',
        middleSketch:middleText ? buildSketch(middleText) : '',
        prefixChars:prefixText.length,
        middleChars:middleText.length,
        replacementRatio:Math.max(replacementRatio(prefixDecoded.text), replacementRatio(middleDecodedText)),
        computedAt:Date.now(),
        verifiedAt:Date.now()
      };
      if (!state.entries[relativePath]) entryCount += 1;
      setEntry(relativePath, record);
      if (entryCount > maxEntries) {
        const orderedEntries = Object.values(state.entries).sort((a, b) => (a.computedAt || 0) - (b.computedAt || 0));
        const reserve = Math.max(1, Math.ceil(maxEntries * 0.05));
        const removeCount = Math.min(Math.max(entryCount - maxEntries, reserve), orderedEntries.length);
        for (let index = 0; index < removeCount; index += 1) {
          const oldest = orderedEntries[index];
          if (oldest && deleteEntry(oldest.relativePath)) {
            entryCount -= 1;
            metrics.evictedEntries += 1;
          }
        }
      }
      state.updatedAt = Date.now();
      queueSemanticChange(novel, relativePath);
      metrics.semanticUpdates += 1;
      scheduleFlush();
      return record;
    } finally {
      await handle?.close();
    }
    } finally {
      recordComputeTelemetry(performance.now() - computeStartedAt, io);
    }
  }

  // A batch of requests needs one dispatch, not one immediate per row.
  function schedulePump() {
    if (stopped || !queue.length || active >= concurrency) return;
    if (pumpHandle) { metrics.pumpCoalesced++; return; }
    // Low priority arrivals cannot improve admission while a retry is pending.
    if (resourceRetryTimer && queue[0]?.priority === 'low') return;
    metrics.pumpScheduled++;
    pumpHandle = setImmediate(() => { pumpHandle = null; pump(); });
    pumpHandle.unref?.();
  }

  function pump() {
    if (stopped) return;
    while (active < concurrency && queue.length) {
      const item = queue[0];
      if (!item) break;
      const release = item.priority === 'low' && options.resourceScheduler
        ? options.resourceScheduler.tryAcquire('fingerprint')
        : options.resourceScheduler?.track('fingerprint') || (() => {});
      if (!release) {
        if (!resourceRetryTimer) {
          resourceRetryTimer=setTimeout(() => {resourceRetryTimer=null;pump();},2000);
          resourceRetryTimer.unref?.();
        }
        break;
      }
      queue.shift();
      queued.delete(item.key);
      active += 1;
      const task = compute(item.novel)
        .then(value => { failures.delete(item.key);metrics.completed += 1; return value; })
        .catch(error => { if(!stopped){metrics.failed += 1;const count=Math.min(5,(failures.get(item.key)?.count||0)+1);failures.delete(item.key);failures.set(item.key,{count,until:Date.now()+Math.min(300000,30000*2**(count-1))});while(failures.size>queueMax)failures.delete(failures.keys().next().value);logger.warn?.('library fingerprint failed:', item.key, error && error.message || error);}return null; })
        .finally(() => {
          release();
          active -= 1;
          inflight.delete(item.key);
          if (active === 0 && queue.length === 0) commitSemanticChanges();
          schedulePump();
        });
      inflight.set(item.key, task);
    }
  }

  function request(novel, options = {}) {
    if (stopped || !novel || novel.isMultiFile || !novel.singlePath || isNonTextArchive(novel.singlePath)) return false;
    const key = normalizeRelativePath(novel.singlePath);
    if (!key) return false;
    const priority = String(options.priority || 'normal');
    if (queued.has(key) || inflight.has(key)) {
      metrics.duplicateRequestsSuppressed += 1;
      if (queued.has(key) && (priority === 'interactive' || priority === 'high')) {
        const at = queue.findIndex(item => item.key === key);
        if (at >= 0 && queue[at].priority !== 'high' && queue[at].priority !== 'interactive') {
          const promoted = queue.splice(at, 1)[0];
          promoted.priority = priority;
          queue.unshift(promoted);
          metrics.priorityPromotions += 1;
          schedulePump();
        }
      }
      return false;
    }
    if (priority !== 'high' && (failures.get(key)?.until || 0) > Date.now()) return false;
    if (queue.length >= queueMax) {
      // A user-requested fingerprint may replace a background job, which can
      // safely be rediscovered by the next background sweep.
      if (priority === 'high' || priority === 'interactive') {
        let victim = -1;
        for (let index = queue.length - 1; index >= 0; index -= 1) {
          if (queue[index].priority === 'low') { victim = index; break; }
        }
        if (victim >= 0) {
          const displaced = queue.splice(victim, 1)[0];
          queued.delete(displaced.key);
          metrics.priorityPreemptions += 1;
        }
      }
      if (queue.length >= queueMax) {
        metrics.queueDrops += 1;
        return false;
      }
    }
    const item = { key, novel:{ id:String(novel.id || ''), singlePath:key }, priority };
    if (priority === 'high' || priority === 'interactive') queue.unshift(item); else queue.push(item);
    queued.add(key);
    metrics.queued += 1;
    schedulePump();
    return true;
  }

  function requestCandidates(novels, options = {}) {
    const source = Array.isArray(novels) ? novels : [];
    const priority = String(options.priority || 'normal');
    const urgent = priority === 'high' || priority === 'interactive';
    const seen = new Set();
    let accepted = 0;
    for (const novel of source) {
      if (!novel || novel.isMultiFile || !novel.singlePath || isNonTextArchive(novel.singlePath)) continue;
      const key = normalizeRelativePath(novel.singlePath);
      if (!key) continue;
      if (seen.has(key)) { metrics.duplicateRequestsSuppressed += 1; continue; }
      if (queued.has(key) || inflight.has(key)) {
        if (urgent) request(novel, { priority });
        else metrics.duplicateRequestsSuppressed += 1;
        continue;
      }
      seen.add(key);
      // Non-urgent requests will naturally retry at the next presentation pass.
      // Stop before making hundreds of futile request() calls while saturated.
      if (!urgent && queue.length >= queueMax) {
        metrics.queuePressureSkips += 1;
        break;
      }
      const cached = entryForNovel(novel, { queueRefresh:false });
      if (!cached || Date.now() - (cached.verifiedAt || cached.computedAt || 0) > freshnessMs) {
        if (request(novel, { priority })) accepted += 1;
        else if (urgent && queue.length >= queueMax) {
          metrics.queuePressureSkips += 1;
          break;
        }
      }
    }
    return { queued:accepted, queueLength:queue.length };
  }

  function requestLibrary(novels, options = {}) {
    const source = Array.isArray(novels) ? novels : [];
    if (!source.length || stopped) return { considered:0, queued:0, cursor:libraryCursor };
    if (queue.length >= queueMax) {
      metrics.queuePressureSkips += 1;
      return { considered:0, scanned:0, queued:0, cursor:libraryCursor, pressureLimited:true };
    }
    const limit = bounded(options.limit, backgroundBatch, 1, 512);
    const now = Date.now();
    let considered = 0;
    let scanned = 0;
    let accepted = 0;
    // Count skipped archives/folders too. A library dominated by non-text
    // works must not synchronously walk every row on each background tick.
    const scanLimit = Math.min(source.length, Math.max(256, limit * 8));
    for (; scanned < scanLimit && considered < limit; scanned += 1) {
      if (queue.length >= queueMax) {
        metrics.queuePressureSkips += 1;
        break;
      }
      const index = (libraryCursor + scanned) % source.length;
      const novel = source[index];
      if (!novel || novel.isMultiFile || !novel.singlePath || isNonTextArchive(novel.singlePath)) continue;
      const key = normalizeRelativePath(novel.singlePath);
      if (!key) continue;
      considered += 1;
      if (queued.has(key) || inflight.has(key)) {
        metrics.duplicateRequestsSuppressed += 1;
        continue;
      }
      const cached = state.entries[key];
      const current = compatibleSource(novel, cached)
        && cached.normalizationVersion === NORMALIZATION_VERSION
        && now - (cached.verifiedAt || cached.computedAt || 0) <= freshnessMs;
      if (!current && request(novel, { priority:'low' })) accepted += 1;
    }
    metrics.libraryRowsScanned += scanned;
    if (scanned === scanLimit && scanLimit < source.length && considered < limit) metrics.libraryScanBudgetStops++;
    libraryCursor = (libraryCursor + scanned) % source.length;
    return { considered, scanned, queued:accepted, cursor:libraryCursor };
  }

  function scheduleBackgroundWalker(delayMs = backgroundWalkerIntervalMs) {
    if (!backgroundWalkerEnabled || stopped || backgroundWalkerTimer) return;
    const resolvedDelayMs = Math.max(1000, Number(delayMs) || backgroundWalkerIntervalMs);
    backgroundTelemetry.lastScheduledDelayMs = resolvedDelayMs;
    backgroundWalkerTimer = setTimeout(() => {
      backgroundWalkerTimer = null;
      runBackgroundWalkerTick();
    }, resolvedDelayMs);
    backgroundWalkerTimer.unref?.();
  }

  function runBackgroundWalkerTick() {
    if (!backgroundWalkerEnabled || stopped) return;
    const tickAt = Date.now();
    if (backgroundTelemetry.lastTickAt > 0) {
      const effectiveIntervalMs = Math.max(0, tickAt - backgroundTelemetry.lastTickAt);
      backgroundTelemetry.lastEffectiveIntervalMs = effectiveIntervalMs;
      backgroundTelemetry.intervalEwmaMs = ewma(backgroundTelemetry.intervalEwmaMs, effectiveIntervalMs);
    }
    backgroundTelemetry.lastTickAt = tickAt;
    backgroundTelemetry.lastSkipReason = '';
    backgroundTelemetry.lastWouldThrottleReason = '';
    backgroundTelemetry.lastQueued = 0;
    let contentActivity = { active:false };
    if (contentActivitySnapshot) {
      try { contentActivity = normalizeContentActivity(contentActivitySnapshot()); } catch { contentActivity = { active:false }; }
    }
    backgroundTelemetry.lastContentActivity = contentActivity;
    if (contentActivity.active || options.resourceScheduler?.foregroundBusy()) {
      metrics.backgroundWalkerContentPressureObservations += 1;
      backgroundTelemetry.lastWouldThrottleReason = 'content-io-pressure';
      metrics.backgroundWalkerSkips += 1;
      backgroundTelemetry.lastSkipReason = 'content-io-pressure';
      scheduleBackgroundWalker();
      return;
    }
    metrics.backgroundWalkerRuns += 1;
    try {
      const pressure = queue.length + active;
      const headroom = Math.max(0, backgroundWalkerQueueTarget - pressure);
      backgroundTelemetry.lastQueuePressure = pressure;
      backgroundTelemetry.lastQueueHeadroom = headroom;
      if (!headroom) {
        metrics.backgroundWalkerSkips += 1;
        backgroundTelemetry.lastSkipReason = 'queue-pressure';
        scheduleBackgroundWalker();
        return;
      }
      // Never compete with an active catalog rebuild or deep signature I/O.
      // Fingerprinting is opportunistic and may yield until library maintenance
      // has released the underlying SMB/HDD metadata path.
      // getLibraryCached() schedules a cold refresh before throwing. Avoid
      // invoking it from this opportunistic worker when no catalog exists.
      if (libraryService.getLibraryActivityStatus?.()?.usingCachedCatalog === false) {
        metrics.backgroundWalkerSkips += 1;
        backgroundTelemetry.lastSkipReason = 'catalog-unavailable';
        scheduleBackgroundWalker();
        return;
      }
      const cacheStatus = libraryService && typeof libraryService.getCacheStatus === 'function'
        ? libraryService.getCacheStatus().libraryCache
        : null;
      if (cacheStatus && (cacheStatus.signatureCheckInProgress || cacheStatus.refreshInProgress || cacheStatus.asyncBuildInProgress)) {
        metrics.backgroundWalkerSkips += 1;
        metrics.backgroundWalkerStoragePressureSkips = Math.max(0, Number(metrics.backgroundWalkerStoragePressureSkips) || 0) + 1;
        backgroundTelemetry.lastSkipReason = 'library-maintenance';
        scheduleBackgroundWalker();
        return;
      }
      // Never initiate a cold library build from the fingerprint walker. The
      // primary library warm-up/request path owns that cost; this walker only
      // consumes an already-resident catalog at low priority.
      const library = libraryService && typeof libraryService.getLibraryCached === 'function'
        ? libraryService.getLibraryCached()
        : null;
      if (!Array.isArray(library) || !library.length) {
        metrics.backgroundWalkerSkips += 1;
        backgroundTelemetry.lastSkipReason = 'catalog-unavailable';
        scheduleBackgroundWalker();
        return;
      }
      const result = requestLibrary(library, { limit:Math.min(backgroundBatch, headroom) });
      const queuedCount = Math.max(0, Number(result && result.queued) || 0);
      backgroundTelemetry.lastQueued = queuedCount;
      metrics.backgroundWalkerQueued += queuedCount;
    } catch {
      metrics.backgroundWalkerSkips += 1;
      backgroundTelemetry.lastSkipReason = 'error';
    }
    scheduleBackgroundWalker();
  }

  async function flush() {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    if (!dirty && !dirtyShards.size) return true;
    const targetShards = new Set(dirtyShards);
    const targetKeys = new Set(dirtyKeys);
    dirtyKeys.clear();
    dirtyShards.clear();
    dirty = false;
    const updatedAt = Math.max(Date.now(), Number(state.updatedAt) || 0);
    flushPromise = flushPromise.catch(()=>{}).then(async () => {
      const result = await flushShardedFingerprintStore(shardedStore, targetShards, {
        compressionLevel,
        schemaVersion:SCHEMA_VERSION,
        normalizationVersion:NORMALIZATION_VERSION,
        updatedAt,
        entryCount, dirtyKeys:targetKeys
      });
      storageBytes = { logical:Number(result.logicalBytes) || 0, compressed:Number(result.compressedBytes) || 0 };
      metrics.shardWrites += Number(result.writtenShards) || 0;
      metrics.shardFlushes += 1;
      if (loadedFromLegacy && !shardedStore.sqliteEnabled) {
        for (const legacyPath of [cachePath, `${cachePath}.bak`, compressedCachePath, `${compressedCachePath}.bak`]) {
          try { await durableRemoveAsync(legacyPath, { force:true }); }
          catch (error) { logger.warn?.('legacy fingerprint cache cleanup failed:', legacyPath, error && error.message || error); }
        }
        loadedFromLegacy = false;
      }
    }).catch(error => {
      dirty = true;
      for (const index of targetShards) dirtyShards.add(index);
      for (const key of targetKeys) dirtyKeys.add(key);
      throw error;
    });
    await flushPromise;
    return true;
  }

  async function stop() {
    stopped = true;
    if(resourceRetryTimer){clearTimeout(resourceRetryTimer);resourceRetryTimer=null;}
    if(pumpHandle){clearImmediate(pumpHandle);pumpHandle=null;}
    readController.abort();queue.length=0;queued.clear();
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    if (semanticRevisionTimer) { clearTimeout(semanticRevisionTimer); semanticRevisionTimer = null; }
    if (backgroundWalkerTimer) { clearTimeout(backgroundWalkerTimer); backgroundWalkerTimer = null; }
    await Promise.allSettled([...inflight.values()]);
    commitSemanticChanges();
    try { await flush(); return { ok:true, pass:LIBRARY_CONTENT_FINGERPRINT_PASS }; }
    catch (error) { return { ok:false, pass:LIBRARY_CONTENT_FINGERPRINT_PASS, error:String(error && error.message || error) }; }
  }

  function getStatus() {
    return {
      pass:LIBRARY_CONTENT_FINGERPRINT_PASS,
      cachePass:LIBRARY_CONTENT_FINGERPRINT_CACHE_PASS,
      compressedCachePass:LIBRARY_CONTENT_FINGERPRINT_COMPRESSED_CACHE_PASS,
      semanticRevisionPass:LIBRARY_FINGERPRINT_SEMANTIC_REVISION_PASS,
      batchedRevisionPass:LIBRARY_FINGERPRINT_BATCHED_REVISION_PASS,
      staleWhileRevalidatePass:LIBRARY_FINGERPRINT_STALE_WHILE_REVALIDATE_PASS,
      shardedPersistencePass:LIBRARY_FINGERPRINT_SHARDED_PERSISTENCE_PASS,
      shardedStorePass:LIBRARY_FINGERPRINT_SHARDED_STORE_PASS,
      revision,
      entryCount,
      queueLength:queue.length,
      active,
      concurrency,
      sampleBytes,
      sampleChars,
      sketchBackend:getSketchBackend(),
      backgroundBatch,
      backgroundWalkerPass:LIBRARY_FINGERPRINT_BACKGROUND_WALKER_PASS,
      ioObservabilityPass:LIBRARY_FINGERPRINT_IO_OBSERVABILITY_PASS,
      queuePressurePass:LIBRARY_FINGERPRINT_QUEUE_PRESSURE_PASS,
      backgroundWalkerEnabled,
      backgroundWalkerStartDelayMs,
      backgroundWalkerIntervalMs,
      backgroundWalkerQueueTarget,
      slowIoThresholdMs,
      freshnessMs,
      staleWhileRevalidateMs,
      semanticRevisionMaxDelayMs,
      shardCount,
      dirtyShardCount:dirtyShards.size,
      loadedShardCount:shardedStore.loadedShards,
      bootstrapSourceRetained:shardedStore.entries !== null,
      duplicateShardIndex:!!shardedStore.buckets,
      fingerprintStorage:shardedStore.sqliteEnabled?'sqlite':'gzip-shards', sqliteWrittenRows:shardedStore.sqliteWrittenRows,
      pendingSemanticChanges:pendingSemanticChanges.size,
      semanticChangeJournalSize:semanticChangeJournal.length,
      storage:{ logicalBytes:storageBytes.logical, compressedBytes:storageBytes.compressed, compressionRatio:storageBytes.logical ? Number((storageBytes.compressed / storageBytes.logical).toFixed(4)) : 0, level:compressionLevel },
      backgroundCursor:libraryCursor,
      io:{
        computeSamples:metrics.computeSamples,
        readSamples:metrics.readSamples,
        lastComputeMs:metrics.lastComputeMs,
        computeEwmaMs:metrics.computeEwmaMs,
        maxComputeMs:metrics.maxComputeMs,
        lastReadMs:metrics.lastReadMs,
        readEwmaMs:metrics.readEwmaMs,
        maxReadMs:metrics.maxReadMs,
        slowComputeCount:metrics.slowComputeCount,
        slowReadCount:metrics.slowReadCount,
        lastComputeBytesRead:metrics.lastComputeBytesRead,
        maxComputeBytesRead:metrics.maxComputeBytesRead
      },
      backgroundWalkerTelemetry:{ ...backgroundTelemetry, lastContentActivity:backgroundTelemetry.lastContentActivity ? { ...backgroundTelemetry.lastContentActivity } : null },
      metrics:{ ...metrics }
    };
  }

  if (dirty) { const migration = setImmediate(() => { void flush().catch(error => logger.warn?.('fingerprint compressed cache migration failed:', error && error.message || error)); }); migration.unref?.(); }
  scheduleBackgroundWalker(backgroundWalkerStartDelayMs);

  return {
    pass:LIBRARY_CONTENT_FINGERPRINT_PASS,
    cachePass:LIBRARY_CONTENT_FINGERPRINT_CACHE_PASS,
    compressedCachePass:LIBRARY_CONTENT_FINGERPRINT_COMPRESSED_CACHE_PASS,
    semanticRevisionPass:LIBRARY_FINGERPRINT_SEMANTIC_REVISION_PASS,
    batchedRevisionPass:LIBRARY_FINGERPRINT_BATCHED_REVISION_PASS,
    staleWhileRevalidatePass:LIBRARY_FINGERPRINT_STALE_WHILE_REVALIDATE_PASS,
    shardedPersistencePass:LIBRARY_FINGERPRINT_SHARDED_PERSISTENCE_PASS,
    shardedStorePass:LIBRARY_FINGERPRINT_SHARDED_STORE_PASS,
    backgroundWalkerPass:LIBRARY_FINGERPRINT_BACKGROUND_WALKER_PASS,
    ioObservabilityPass:LIBRARY_FINGERPRINT_IO_OBSERVABILITY_PASS,
    getRevision,
    getChangesSince,
    getCached,
    request,
    requestCandidates,
    requestLibrary,
    runBackgroundWalkerOnce:runBackgroundWalkerTick,
    flush,
    stop,
    getStatus,
    sketchSimilarity,
    normalizeSampleText,
    buildSketch
  };
}

module.exports = {
  LIBRARY_CONTENT_FINGERPRINT_PASS,
  LIBRARY_CONTENT_FINGERPRINT_CACHE_PASS,
  LIBRARY_CONTENT_FINGERPRINT_COMPRESSED_CACHE_PASS,
  LIBRARY_FINGERPRINT_SEMANTIC_REVISION_PASS,
  LIBRARY_FINGERPRINT_BATCHED_REVISION_PASS,
  LIBRARY_FINGERPRINT_STALE_WHILE_REVALIDATE_PASS,
  LIBRARY_FINGERPRINT_SHARDED_PERSISTENCE_PASS,
  LIBRARY_FINGERPRINT_BACKGROUND_WALKER_PASS,
  LIBRARY_FINGERPRINT_IO_OBSERVABILITY_PASS,
  createLibraryContentFingerprintService,
  normalizeSampleText,
  buildSketch,
  sketchSimilarity
};
