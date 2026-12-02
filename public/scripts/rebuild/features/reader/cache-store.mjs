import { REBUILD_VERSION, getPreprocessSignature } from '../../core/utils.mjs';
import {clearOfflineAssets} from '../../core/offline-store.mjs';
import { splitContentBlocks, CONTENT_BLOCK_SEGMENTATION_VERSION } from './text-blocks.mjs';
import { getStorageScope } from '../../core/storage.mjs';
import { summarizeReaderCacheRecordForPrune, resolveReaderCachePreprocessSignature } from './cache-record-formatters.mjs';
import { buildCurrentReaderCacheProtectionSet, buildReaderCachePrunePlan, clampReaderCacheLimit, normalizeReaderCacheChunkDeleteSet } from './cache-prune-plan.mjs';

const DB_NAME = 'txt-reader-rebuild-reader-cache';
const DB_VERSION = 4;
const CHUNK_STORE = 'chunks';
const META_STORE = 'meta';
const SEARCH_MANIFEST_STORE = 'searchManifests';
const CACHE_SCHEMA = 'reader-chunk-v2';
export const ILLUSTRATION_PAYLOAD_VERSION = 'v1210-illustration-layout-dimensions-2';
const LEGACY_ILLUSTRATION_PAYLOAD_VERSION = 'v1041-illustration-layout-dimensions-1';
const illustratedZip = current => !!current?.novel?.illustrationPresetRevision || /_TXT\+일러스트\.zip$/iu.test(String(current?.novel?.fileName || current?.novel?.singlePath || ''));
export function expectedIllustrationPayloadVersion(current){
  return current?.novel?.isComic===true?'v1200-comic-layout-dimensions-1':illustratedZip(current)?ILLUSTRATION_PAYLOAD_VERSION:LEGACY_ILLUSTRATION_PAYLOAD_VERSION;
}
const SEARCH_CACHE_MANIFEST_SCHEMA = 'search-cache-manifest-v1';
export const SEARCH_CACHE_MANIFEST_PASS = 'v400-search-cache-manifest-pass';
export const READER_MULTI_FILE_CACHED_TOTAL_CHUNKS_GUARD_PASS = 'v424-reader-multi-file-cached-total-chunks-guard-pass';
export const READER_MULTI_FILE_CURRENT_CACHE_TOTAL_CHUNKS_GUARD_PASS = 'v424-reader-multi-file-current-cache-totalchunks-guard-pass';
export const READER_CACHE_USER_SCOPE_PASS = 'v613-reader-cache-user-scope-pass';
export const READER_CACHE_SCOPED_IDB_PASS = 'v861-reader-cache-scoped-idb-pass';
const DEFAULT_MAX_ENTRIES = 360;
const DEFAULT_MAX_BYTES = 96 * 1024 * 1024;
const PRUNE_INTERVAL_MS = 60_000;
const CACHE_ACCESS_TOUCH_INTERVAL_MS = 60_000;

let dbPromise = null;
let disabled = false;
let pruneJob = null;
let scheduledPruneHandle = 0;
let scheduledPruneIsIdle = false;
let readerCacheDiagnosticsModulePromise = null;
const pendingAccessTouches = new Map();

function loadReaderCacheDiagnosticsModule() {
  if (!readerCacheDiagnosticsModulePromise) {
    readerCacheDiagnosticsModulePromise = import('./cache-diagnostics.mjs').catch(error => {
      readerCacheDiagnosticsModulePromise = null;
      throw error;
    });
  }
  return readerCacheDiagnosticsModulePromise;
}


function getReaderCacheScope(app = null) {
  const snapshot = app?.state?.userAccessSnapshot || {};
  const userId = String(snapshot.userId || app?.state?.userId || getStorageScope() || 'anonymous');
  const accessVersion = String(snapshot.accessVersion || app?.state?.accessVersion || '1');
  return { userId, accessVersion };
}

function makeScopedChunkCacheKey(app, current, chunk, preprocess = {}) {
  const base = makeChunkCacheKey(current, chunk, preprocess);
  const { userId, accessVersion } = getReaderCacheScope(app);
  return {
    ...base,
    id:[CACHE_SCHEMA, userId, accessVersion, base.novelId, base.episodeId, base.chunk, base.preprocessSignature, hashString(base.contentIdentity)].join('::'),
    userId,
    accessVersion,
    scopePass:READER_CACHE_USER_SCOPE_PASS
  };
}

function recordMatchesUserScope(record, app = null) {
  const { userId } = getReaderCacheScope(app);
  return String(record?.userId || '') === userId;
}

export function isReaderCacheAvailable() {
  return !disabled && typeof indexedDB !== 'undefined';
}

function cacheContextMatches(app, current, key) {
  const scope = getReaderCacheScope(app);
  return scope.userId === key.userId && scope.accessVersion === key.accessVersion
    && getPreprocessSignature(app?.state?.prefs?.preprocess) === key.preprocessSignature
    && getContentIdentity(current) === key.contentIdentity;
}

export function getReaderCacheContextSignature(app, current = app?.state?.current) {
  const key = makeScopedChunkCacheKey(app, current || {}, 1, app?.state?.prefs?.preprocess);
  return JSON.stringify([key.userId, key.accessVersion, key.contentIdentity, key.preprocessSignature]);
}

export { getPreprocessSignature };

export function getContentIdentity(current = {}) {
  const novel = current.novel || {};
  const episode = current.episode || {};
  return [
    CACHE_SCHEMA,
    novel.id || '',
    novel.path || '',
    novel.filePath || '',
    novel.fileName || '',
    novel.size || '',
    novel.mtime || novel.modifiedAt || novel.updatedAt || '',
    ...(novel.illustrationPresetRevision?[novel.illustrationPresetRevision]:[]),
    episode.id || 'single',
    episode.path || '',
    episode.filePath || '',
    episode.fileName || '',
    episode.size || '',
    episode.mtime || episode.modifiedAt || episode.updatedAt || ''
  ].join('::');
}

export function makeChunkCacheKey(current, chunk, preprocess = {}) {
  const novelId = current?.novel?.id || '';
  const episodeId = current?.episode?.id || 'single';
  const chunkIndex = Math.max(1, Number(chunk) || 1);
  const signature = getPreprocessSignature(preprocess);
  const identity = getContentIdentity(current);
  const id = [CACHE_SCHEMA, novelId, episodeId, chunkIndex, signature, hashString(identity)].join('::');
  return { id, novelId, episodeId, chunk: chunkIndex, preprocessSignature: signature, contentIdentity: identity };
}

// A local CBZ payload holds session-bound Blob URLs, not durable image URLs.
// The archive in local IndexedDB is authoritative; never replay stale URLs.
export function usesDurableReaderChunkCache(app,current){return !(app?.api?.isLocal&&(current?.novel?.isComic===true||current?.novel?.hasIllustrations===true||Number(current?.novel?.illustrationCount)>0));}
export async function readChunkPayloadFromCache(app, current, chunk, { touch = true } = {}) {
  if(!usesDurableReaderChunkCache(app,current))return null;
  if (!shouldUseCache(app) || Number(chunk) === -1) return null;
  const key = makeScopedChunkCacheKey(app, current, chunk, app.state.prefs.preprocess);
  try {
    const db = await openDb();
    const record = await idbGet(db, CHUNK_STORE, key.id);
    if (!record || record.schema !== CACHE_SCHEMA || record.contentIdentity !== key.contentIdentity || !cacheContextMatches(app, current, key)) return null;
    const staleBypass = shouldBypassStaleMultiFileTotalChunks(app, current, record);
    if (staleBypass) {
      app.state.readerStaleMultiFileCacheBypass = {
        pass: staleBypass.pass || READER_MULTI_FILE_CACHED_TOTAL_CHUNKS_GUARD_PASS,
        novelId: current?.novel?.id || '',
        episodeId: current?.episode?.id || '',
        chunk: Number(record.chunk) || Number(chunk) || 1,
        recordTotalChunks: Number(record.totalChunks) || 0,
        currentTotalChunks: Number(current?.totalChunks) || 0,
        recordVersion: record.appVersion || '',
        reason: staleBypass.reason || 'stale-multi-file-total-chunks',
        at: Date.now()
      };
      return null;
    }
    const content = String(record.content || '');
    // Reuse cached source text offline. Only regenerate obsolete derived rows;
    // changing the segmentation algorithm must not invalidate the whole book.
    const rebuildBlocks = record.blockSegmentationVersion !== CONTENT_BLOCK_SEGMENTATION_VERSION || !Array.isArray(record.blocks);
    const blocks = rebuildBlocks ? splitContentBlocks(content) : record.blocks;
    const payload = {
      currentChunk: record.chunk,
      totalChunks: Number(record.totalChunks) || Number(current?.totalChunks) || 1,
      title: record.title || current?.title || '',
      content,
      contentHash:record.contentHash,fileCharStart:record.fileCharStart,fileCharEnd:record.fileCharEnd,preprocessSignature:record.preprocessSignature,
      illustrations: Array.isArray(record.illustrations) ? record.illustrations : [],
      illustrationVersion: record.illustrationVersion,
      __illustrationsNeedRefresh: (illustratedZip(current) || current?.novel?.isComic === true || current?.novel?.sourceExtension === 'fb2' || /(?:_TXT\+일러스트\.zip|\.epub)$/iu.test(String(current?.novel?.fileName || current?.novel?.singlePath || '')))
        && record.illustrationVersion !== expectedIllustrationPayloadVersion(current),
      __fromReaderCache: true,
      __cachedAt: record.updatedAt,
      __blocks: blocks
    };
    if (touch) {
      const now = Date.now();
      if ((rebuildBlocks || needsAccessTouch(record, now)) && !pendingAccessTouches.has(key.id)) {
        const request = idbUpdate(db, CHUNK_STORE, key.id, latest => {
          if (!latest) return null;
          const migrate = rebuildBlocks && latest.content === record.content && (latest.blockSegmentationVersion !== CONTENT_BLOCK_SEGMENTATION_VERSION || !Array.isArray(latest.blocks));
          if (!migrate && !needsAccessTouch(latest, now)) return null;
          return { ...latest, lastAccessedAt:now, ...(migrate ? {
            blocks, blockSegmentationVersion:CONTENT_BLOCK_SEGMENTATION_VERSION, bytes:estimateBytes(content,blocks)
          } : {}) };
        }).catch(() => {}).finally(() => pendingAccessTouches.delete(key.id));
        pendingAccessTouches.set(key.id, request);
      }
      touchSearchCacheManifestRecord(db, current, record, makeSearchCacheManifestKey(app, current)).catch(() => {});
    }
    return payload;
  } catch (error) {
    disableOnError(error);
    return null;
  }
}

export async function hasChunkPayloadInCache(app, current, chunk) {
  if(!usesDurableReaderChunkCache(app,current))return false;
  if (!shouldUseCache(app) || Number(chunk) === -1) return false;
  const key = makeScopedChunkCacheKey(app, current, chunk, app.state.prefs.preprocess);
  try {
    const db = await openDb();
    const exists = await requestToPromise(txStore(db, CHUNK_STORE).count(key.id));
    if (!exists || !cacheContextMatches(app, current, key)) return false;
    // Only old, ambiguous single-episode records need their payload inspected.
    if (shouldBypassStaleMultiFileTotalChunks(app, current, { totalChunks:1 })) {
      return !!(await readChunkPayloadFromCache(app, current, chunk, { touch:false }));
    }
    return true;
  } catch (error) {
    disableOnError(error);
    return false;
  }
}


function shouldBypassStaleMultiFileTotalChunks(app, current, record) {
  if (!current?.novel?.isMultiFile || !current?.episode) return null;
  const recordTotal = Number(record?.totalChunks) || 0;
  const currentTotal = Number(current?.totalChunks) || 0;
  const manifestTotal = Number(app?.state?.readerCoordinates?.manifest?.totalChunks) || 0;
  const recordVersion = String(record?.appVersion || '');
  if (recordTotal > 1 || currentTotal > 1 || manifestTotal > 1) return null;
  if (record?.totalChunksVerified === true) return null;
  if (recordVersion !== REBUILD_VERSION) {
    return { pass: READER_MULTI_FILE_CACHED_TOTAL_CHUNKS_GUARD_PASS, reason: 'pre-v424-multi-file-totalchunks-cache' };
  }
  return { pass: READER_MULTI_FILE_CURRENT_CACHE_TOTAL_CHUNKS_GUARD_PASS, reason: 'current-version-multi-file-totalchunks-unverified' };
}

const readerCacheClearKey = userId => `clear:${userId}`;
const readerCacheTargetKey = (userId,novelId) => `target:${JSON.stringify([userId,novelId])}`;
const readerCacheRevision = row => row?.revision || 0;
const readerCacheSequence = row => row?.sequence || 0;

export async function captureReaderCacheWrite(app) {
  if (!shouldUseCache(app)) return null;
  const { userId, accessVersion } = getReaderCacheScope(app);
  try {
    const db = await openDb();
    const marker = await idbGet(db, META_STORE, readerCacheClearKey(userId));
    return { userId, accessVersion, revision:readerCacheRevision(marker), sequence:readerCacheSequence(marker) };
  } catch (error) {
    disableOnError(error);
    return null;
  }
}

export async function writeChunkPayloadToCache(app, current, chunk, payload, blocks = null, writeToken = undefined) {
  if(!usesDurableReaderChunkCache(app,current)||payload?.__localIllustrations||payload?.__localIllustrationsMaterialized)return false;
  if (!shouldUseCache(app) || Number(chunk) === -1 || !payload || writeToken === null) return false;
  const content = String(payload.content || '');
  if (!content && !Array.isArray(blocks)) return false;
  const key = makeScopedChunkCacheKey(app, current, chunk, app.state.prefs.preprocess);
  if (writeToken && (writeToken.userId !== key.userId || writeToken.accessVersion !== key.accessVersion)) return false;
  const now = Date.now();
  if (payload.preprocessOptions && getPreprocessSignature(payload.preprocessOptions) !== key.preprocessSignature) return false;
  const manifestKey = makeSearchCacheManifestKey(app, current);
  const record = {
    ...key,
    schema: CACHE_SCHEMA,
    cachePreprocessSignature:key.preprocessSignature,
    appVersion: REBUILD_VERSION,
    title: payload.title || current?.title || '',
    totalChunks: Number(payload.totalChunks) || Number(current?.totalChunks) || 1,
    totalChunksVerified:payload.__fromReaderCache !== true && Number.isSafeInteger(Number(payload.totalChunks)) && Number(payload.totalChunks) >= 1,
    content,
    contentHash:payload.contentHash,fileCharStart:payload.fileCharStart,fileCharEnd:payload.fileCharEnd,preprocessSignature:payload.preprocessSignature,
    illustrations: Array.isArray(payload.illustrations) ? payload.illustrations : [],
    illustrationVersion: payload.illustrationVersion,
    blocks: Array.isArray(blocks) ? blocks : Array.isArray(payload.__blocks) ? payload.__blocks : null,
    blockSegmentationVersion:CONTENT_BLOCK_SEGMENTATION_VERSION,
    bytes: estimateBytes(content, blocks || payload.__blocks),
    createdAt: now,
    updatedAt: now,
    lastAccessedAt: now
  };
  try {
    const db = await openDb();
    const marker = writeToken ?? await idbGet(db,META_STORE,readerCacheClearKey(key.userId));
    const revision=readerCacheRevision(marker),sequence=readerCacheSequence(marker);
    const inScope = () => cacheContextMatches(app, current, key);
    if (!inScope()) return false;
    // Full-text search intentionally omits image metadata. Reusing that text
    // must not overwrite already verified illustration placements with [].
    const preserveIllustrations = !Array.isArray(payload.illustrations)
      && illustratedZip(current);
    const merge = preserveIllustrations ? previous => {
      if ([ILLUSTRATION_PAYLOAD_VERSION, LEGACY_ILLUSTRATION_PAYLOAD_VERSION].includes(previous?.illustrationVersion)
          && previous.contentIdentity === key.contentIdentity && previous.content === content
          && previous.contentHash === record.contentHash
          && previous.fileCharStart === record.fileCharStart && previous.fileCharEnd === record.fileCharEnd) {
        record.illustrations = previous.illustrations;
        record.illustrationVersion = previous.illustrationVersion;
      }
      return record;
    } : null;
    const {update:manifestUpdate} = buildSearchCacheManifestUpdate(current, record.chunk, record.totalChunks, manifestKey);
    if (!await putChunkRecordWithQuotaRecovery(db, record, {merge,revision,sequence,manifestKey,manifestUpdate,inScope})) return false;
    schedulePrune(app, db);
    return true;
  } catch (error) {
    disableOnError(error);
    return false;
  }
}

export async function pruneReaderCache(app, { maxEntries = DEFAULT_MAX_ENTRIES, maxBytes = DEFAULT_MAX_BYTES, force = false } = {}) {
  if (!shouldUseCache(app)) return { removed: 0, bytes: 0 };
  const now = Date.now();
  if (!force && app.state.readerCacheLastPrune && now - app.state.readerCacheLastPrune < PRUNE_INTERVAL_MS) {
    return { removed: 0, bytes: 0, skipped: true };
  }
  app.state.readerCacheLastPrune = now;
  const { userId } = getReaderCacheScope(app);
  try {
    const db = await openDb();
    return await runPruneDb(db, { maxEntries, maxBytes, userId });
  } catch (error) {
    disableOnError(error);
    return { removed: 0, bytes: 0, error };
  }
}

export async function clearReaderCache(app = null) {
  app?.state?.offlineDownloadAbort?.abort();
  cancelScheduledPrune();
  const { userId } = getReaderCacheScope(app);
  const offlineAssetsCleared = await clearOfflineAssets().then(()=>true,()=>false);
  if (!isReaderCacheAvailable()) return false;
  try {
    const db = await openDb();
    await clearReaderCacheRecords(db, userId);
    return offlineAssetsCleared;
  } catch (error) {
    disableOnError(error);
    return false;
  }
}

// This action only reclaims re-downloadable server text and search records.
export async function clearReaderTextCache(app) {
  const {userId} = getReaderCacheScope(app);
  if (!userId || userId === 'anonymous' || !isReaderCacheAvailable()) return false;
  const db = await openDb();
  await clearReaderCacheRecords(db, userId);
  return true;
}

export async function deleteReaderCacheChunks(app, current = app?.state?.current, chunks = [], options = {}) {
  if (!isReaderCacheAvailable()) return { available: false, removed: 0, bytes: 0, chunks: [] };
  const novelId = String(current?.novel?.id || '');
  if (!novelId) return { available: true, removed: 0, bytes: 0, chunks: [] };
  const episodeId = String(current?.episode?.id || 'single');
  const totalChunks = Math.max(1, Number(current?.totalChunks) || 1);
  const selected = normalizeReaderCacheChunkDeleteSet(chunks, totalChunks, options);
  const deleteAllForCurrent = !!options.allForCurrent;
  if (!deleteAllForCurrent && !selected.size) return { available: true, removed: 0, bytes: 0, chunks: [] };
  try {
    cancelScheduledPrune();
    const {userId}=getReaderCacheScope(app);
    const db = await openDb();
    const {available,removed,bytes,chunks}=await deleteReaderCacheTargets(db,userId,[novelId],{
      episodeId,signature:null,chunks:deleteAllForCurrent?null:[...selected]
    });
    return {available,removed,bytes,chunks};
  } catch (error) {
    disableOnError(error);
    return { available: false, removed: 0, bytes: 0, chunks: [], error: error?.message || String(error) };
  }
}

export function deleteReaderCacheForCurrent(app, current = app?.state?.current) {
  return deleteReaderCacheChunks(app, current, [], { allForCurrent: true });
}

export async function getReaderCacheStats(app = null) {
  if (!isReaderCacheAvailable()) return { available: false, entries: 0, bytes: 0 };
  try {
    const db = await openDb();
    return await cacheTransaction(db,CHUNK_STORE,'readonly',(tx,finish)=>{
      const result={available:true,entries:0,bytes:0};
      scanCacheIndex(tx.objectStore(CHUNK_STORE),'userId',getReaderCacheScope(app).userId,record=>{
        result.entries++;
        result.bytes+=Number(record.bytes)||0;
      },()=>finish(result));
    });
  } catch (error) {
    disableOnError(error);
    return { available: false, entries: 0, bytes: 0, error: error?.message || String(error) };
  }
}

export async function getReaderCacheDiagnostics(app, current = app?.state?.current) {
  const diagnostics = await loadReaderCacheDiagnosticsModule();
  const prune = getReaderCachePruneDiagnostics(app);
  if (!isReaderCacheAvailable()) return diagnostics.buildReaderCacheUnavailableDiagnostics({ disabled, prune });
  try {
    const db = await openDb();
    const records = await readReaderCacheMetadata(db,getReaderCacheScope(app).userId);
    return diagnostics.buildReaderCacheDiagnosticsSnapshot(app, records, current, {
      currentSignature: getPreprocessSignature(app?.state?.prefs?.preprocess || {}),
      prune
    });
  } catch (error) {
    disableOnError(error);
    return diagnostics.buildReaderCacheUnavailableDiagnostics({ disabled, prune, error: error?.message || String(error) });
  }
}
export async function getReaderCacheNovelStats(app) {
  const diagnostics = await loadReaderCacheDiagnosticsModule();
  if (!isReaderCacheAvailable()) return diagnostics.buildReaderCacheUnavailableNovelStats({ disabled });
  try {
    const db = await openDb();
    const records = await readReaderCacheMetadata(db,getReaderCacheScope(app).userId);
    return diagnostics.buildReaderCacheNovelStatsSnapshot(app, records, {
      currentSignature: getPreprocessSignature(app?.state?.prefs?.preprocess || {})
    });
  } catch (error) {
    disableOnError(error);
    return diagnostics.buildReaderCacheUnavailableNovelStats({ disabled, error: error?.message || String(error) });
  }
}
export function getReaderCachePruneDiagnostics(app) {
  return {
    defaultMaxEntries: DEFAULT_MAX_ENTRIES,
    defaultMaxBytes: DEFAULT_MAX_BYTES,
    intervalMs: PRUNE_INTERVAL_MS,
    lastPruneAt: Number(app?.state?.readerCacheLastPrune) || 0,
    scheduled: !!scheduledPruneHandle,
    scheduledIsIdle: !!scheduledPruneIsIdle,
    running: !!pruneJob
  };
}


export function getReaderCacheDefaultPruneLimits() {
  return {
    maxEntries: DEFAULT_MAX_ENTRIES,
    maxBytes: DEFAULT_MAX_BYTES,
    intervalMs: PRUNE_INTERVAL_MS
  };
}

export async function planReaderCachePrune(app, options = {}) {
  if (!isReaderCacheAvailable()) {
    return { available: false, entries: 0, bytes: 0, remove: 0, removeBytes: 0, victims: [], protectedEntries: 0, error: disabled ? 'IndexedDB cache disabled' : 'IndexedDB unavailable' };
  }
  try {
    const scope = getReaderCacheScope(app);
    const db = await openDb();
    const records = await readReaderCacheMetadata(db,scope.userId);
    return buildScopedPrunePlan(app, records, options, scope);
  } catch (error) {
    disableOnError(error);
    return { available: false, entries: 0, bytes: 0, remove: 0, removeBytes: 0, victims: [], protectedEntries: 0, error: error?.message || String(error) };
  }
}

export async function getReaderCacheManagementSnapshot(app, options = {}) {
  const diagnostics = await loadReaderCacheDiagnosticsModule();
  try {
    const db = await openDb(), scope = getReaderCacheScope(app);
    const records = await readReaderCacheMetadata(db,scope.userId);
    return {
      readerCacheDiagnostics:diagnostics.buildReaderCacheDiagnosticsSnapshot(app,records,app.state.current,{
        currentSignature:getPreprocessSignature(app.state.prefs?.preprocess || {}),prune:getReaderCachePruneDiagnostics(app)
      }),
      cachePrunePlan:buildScopedPrunePlan(app,records,options,scope)
    };
  } catch(error) {
    disableOnError(error);
    return {
      readerCacheDiagnostics:diagnostics.buildReaderCacheUnavailableDiagnostics({disabled,prune:getReaderCachePruneDiagnostics(app),error:error?.message}),
      cachePrunePlan:{available:false,entries:0,bytes:0,remove:0,removeBytes:0,victims:[],protectedEntries:0,error:error?.message}
    };
  }
}

function buildScopedPrunePlan(app,records,options,scope) {
  return {...buildReaderCachePrunePlan(app,records,{defaultMaxEntries:DEFAULT_MAX_ENTRIES,defaultMaxBytes:DEFAULT_MAX_BYTES,...options}),scope};
}

function samePruneVictims(previous,next) {
  if(previous.length!==next.length)return false;
  const byId=new Map(previous.map(record=>[record.id,record]));
  return next.every(record=>{
    const before=byId.get(record.id);
    return before && before.bytes===record.bytes && before.updatedAt===record.updatedAt &&
      before.lastAccessedAt===record.lastAccessedAt && before.contentHash===record.contentHash;
  });
}

export async function runManualReaderCachePrune(app, options = {}, confirmedPlan = null) {
  if (!isReaderCacheAvailable()) return { available: false, removed: 0, bytes: 0, victims: [], error: disabled ? 'IndexedDB cache disabled' : 'IndexedDB unavailable' };
  try {
    cancelScheduledPrune();
    const scope = getReaderCacheScope(app), db = await openDb();
    const result = await cacheTransaction(db,[META_STORE,CHUNK_STORE],'readwrite',(tx,finish)=>{
      const store=tx.objectStore(CHUNK_STORE);
      scanReaderCacheMetadata(store,scope.userId,records=>{
        const currentScope=getReaderCacheScope(app);
        const expected=confirmedPlan?.scope || scope;
        if(currentScope.userId!==scope.userId || currentScope.accessVersion!==scope.accessVersion ||
          expected.userId!==scope.userId || expected.accessVersion!==scope.accessVersion){
          finish({available:false,removed:0,bytes:0,victims:[],error:'계정 또는 접근 권한이 변경되었습니다. 캐시 정리를 다시 열어 주세요.'});
          return;
        }
        const plan=buildScopedPrunePlan(app,records,options,scope);
        if(confirmedPlan && !samePruneVictims(confirmedPlan.victimsFull,plan.victimsFull)){
          finish({available:true,needsConfirmation:true,removed:0,bytes:0,plan});
          return;
        }
        for(const victim of plan.victimsFull)store.delete(victim.id);
        markRemovedCacheRecords(tx.objectStore(META_STORE),scope.userId,plan.victimsFull);
        finish({
          available:true,removed:plan.remove,bytes:plan.removeBytes,victims:plan.victims,afterEntries:plan.afterEntries,
          afterBytes:plan.afterBytes,protectedEntries:plan.protectedEntries,limitedByProtected:plan.limitedByProtected
        });
      });
    });
    if(result.available&&!result.needsConfirmation)app.state.readerCacheLastPrune=Date.now();
    return result;
  } catch (error) {
    disableOnError(error);
    return { available: false, removed: 0, bytes: 0, victims: [], error: error?.message || String(error) };
  }
}

export async function deleteReaderCacheForNovel(app, novelId, options = {}) {
  return deleteReaderCacheForNovels(app,[novelId],options);
}

export async function deleteReaderCacheForNovels(app, novelIds, options = {}) {
  if (!isReaderCacheAvailable()) return { available: false, removed: 0, bytes: 0, error: disabled ? 'IndexedDB cache disabled' : 'IndexedDB unavailable' };
  const ids=[...new Set((Array.isArray(novelIds)?novelIds:[]).map(id=>String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return { available: true, removed: 0, bytes: 0 };
  try {
    cancelScheduledPrune();
    const {userId}=getReaderCacheScope(app);
    const episodeId = options.episodeId == null ? null : String(options.episodeId || 'single');
    const signature = options.preprocessSignature == null ? null : String(options.preprocessSignature || '');
    const db = await openDb();
    return await deleteReaderCacheTargets(db,userId,ids,{episodeId,signature,chunks:null});
  } catch (error) {
    disableOnError(error);
    return { available: false, removed: 0, bytes: 0, error: error?.message || String(error) };
  }
}


export async function deleteReaderCacheByRule(app, options = {}) {
  if (!isReaderCacheAvailable()) return { available: false, removed: 0, bytes: 0, error: disabled ? 'IndexedDB cache disabled' : 'IndexedDB unavailable' };
  const novelIds = new Set((Array.isArray(options.novelIds) ? options.novelIds : [])
    .map(value => String(value || '').trim())
    .filter(Boolean));
  const hasNovelFilter = novelIds.size > 0;
  const currentSignature = options.currentSignature == null
    ? getPreprocessSignature(app?.state?.prefs?.preprocess || {})
    : String(options.currentSignature || '');
  const staleSignature = !!options.staleSignature;
  const beforeAccessedAt = Math.max(0, Number(options.beforeAccessedAt) || 0);
  const beforeUpdatedAt = Math.max(0, Number(options.beforeUpdatedAt) || 0);
  const protectCurrent = !!options.protectCurrent;
  const protectRadius = clampReaderCacheLimit(options.protectRadius, 8, 0, 200);
  const requireAnyRule = staleSignature || beforeAccessedAt || beforeUpdatedAt || hasNovelFilter;
  if (!requireAnyRule) return { available: true, removed: 0, bytes: 0, chunks: [], error: 'No delete rule specified' };
  try {
    cancelScheduledPrune();
    const {userId,accessVersion}=getReaderCacheScope(app);
    const db = await openDb();
    return await cacheTransaction(db,[META_STORE,CHUNK_STORE],'readwrite',(tx,finish)=>{
      const store=tx.objectStore(CHUNK_STORE);
      scanReaderCacheMetadata(store,userId,records=>{
        const currentScope=getReaderCacheScope(app);
        if(currentScope.userId!==userId || currentScope.accessVersion!==accessVersion){
          finish({available:false,removed:0,bytes:0,error:'계정 또는 접근 권한이 변경되었습니다. 캐시 정리를 다시 열어 주세요.'});
          return;
        }
        const protectedIds=protectCurrent?buildCurrentReaderCacheProtectionSet(app,records,protectRadius):new Set();
        let removed=0, bytes=0;
        const chunks=new Set(), affectedNovels=new Set(), sample=[], removedRecords=[];
        for(const record of records){
          const novelId=String(record.novelId || '');
          if(protectedIds.has(record.id) || (hasNovelFilter && !novelIds.has(novelId)))continue;
          if(staleSignature && resolveReaderCachePreprocessSignature(record)===currentSignature)continue;
          if(beforeAccessedAt && (Number(record.lastAccessedAt)||0)>=beforeAccessedAt)continue;
          if(beforeUpdatedAt && (Number(record.updatedAt)||0)>=beforeUpdatedAt)continue;
          store.delete(record.id);
          removedRecords.push(record);
          removed++;
          bytes+=Number(record.bytes)||0;
          chunks.add(Math.max(1,Math.round(Number(record.chunk)||0)));
          affectedNovels.add(novelId || '(unknown)');
          if(sample.length<24)sample.push(summarizeReaderCacheRecordForPrune(app,record));
        }
        markRemovedCacheRecords(tx.objectStore(META_STORE),userId,removedRecords);
        finish({available:true,removed,bytes,chunks:[...chunks].sort((a,b)=>a-b),affectedNovels:[...affectedNovels],
          protectedEntries:protectedIds.size,sample});
      });
    });
  } catch (error) {
    disableOnError(error);
    return { available: false, removed: 0, bytes: 0, chunks: [], affectedNovels: [], error: error?.message || String(error) };
  }
}



export async function purgeReaderCacheOutsideAllowedNovelIds(app, allowedNovelIds = [], options = {}) {
  if (!isReaderCacheAvailable()) return { available: false, removed: 0, bytes: 0, error: disabled ? 'IndexedDB cache disabled' : 'IndexedDB unavailable' };
  const allowed = new Set((Array.isArray(allowedNovelIds) ? allowedNovelIds : []).map(value => String(value || '').trim()).filter(Boolean));
  try {
    cancelScheduledPrune();
    const db = await openDb();
    const { userId } = getReaderCacheScope(app);
    const affectedNovels = new Set();
    const chunks = await idbDeleteByIndexCursor(
      db, CHUNK_STORE, 'userId', userId,
      record => {
        const novelId = String(record?.novelId || '').trim();
        return !(novelId && allowed.has(novelId));
      },
      record => affectedNovels.add(String(record?.novelId || '').trim() || '(unknown)')
    );
    const manifest = await purgeSearchCacheManifestOutsideAllowedNovelIdsInDb(db, allowed, app);
    for (const novelId of manifest.affectedNovels || []) affectedNovels.add(novelId);
    return { available: true, removed:chunks.removed, bytes:chunks.bytes, affectedNovels:Array.from(affectedNovels).sort(), searchManifestsRemoved:manifest.removed || 0, idbPass:READER_CACHE_SCOPED_IDB_PASS };
  } catch (error) {
    disableOnError(error);
    return { available: false, removed: 0, bytes: 0, affectedNovels: [], error: error?.message || String(error) };
  }
}


export async function getSearchCacheManifestSnapshot(app, current = app?.state?.current, { signal = null } = {}) {
  if (!current || !shouldUseCache(app)) return buildUnavailableSearchManifestSnapshot(app, current);
  if (signal?.aborted) throw new DOMException('검색 캐시 manifest 확인 취소', 'AbortError');
  const key = makeSearchCacheManifestKey(app, current);
  try {
    const db = await openDb();
    // Lists survive eviction. Check primary keys in the same transaction;
    // cached text is neither cloned nor rewritten for a coverage snapshot.
    const tx = db.transaction([CHUNK_STORE, SEARCH_MANIFEST_STORE], 'readonly');
    const prefix = [CACHE_SCHEMA, key.userId, key.accessVersion, key.novelId, key.episodeId, ''].join('::');
    const suffix = `::${key.preprocessSignature}::${key.contentIdentityHash}`;
    const [record, ids] = await Promise.all([
      requestToPromise(tx.objectStore(SEARCH_MANIFEST_STORE).get(key.id)),
      requestToPromise(tx.objectStore(CHUNK_STORE).getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')))
    ]);
    if (signal?.aborted) throw new DOMException('검색 캐시 manifest 확인 취소', 'AbortError');
    if (!cacheContextMatches(app, current, key)) return buildSearchManifestSnapshotFromRecord(null, key, { available:false });
    const chunks = ids.filter(id => typeof id === 'string' && id.startsWith(prefix) && id.endsWith(suffix))
      .map(id => Number(id.slice(prefix.length, -suffix.length)))
      .filter(chunk => Number.isSafeInteger(chunk) && chunk > 0).sort((a, b) => a - b);
    const actual = record || chunks.length ? { ...record, ...key, chunks, totalChunks:Math.max(Number(record?.totalChunks) || 0, Number(current.totalChunks) || 0, chunks.at(-1) || 0) } : null;
    return buildSearchManifestSnapshotFromRecord(actual, key, { available:true });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    disableOnError(error);
    return buildUnavailableSearchManifestSnapshot(app, current, error);
  }
}

export async function getDurableReaderCacheChunks(app, current, chunks, { signal = null } = {}) {
  const snapshot = await getSearchCacheManifestSnapshot(app, current, { signal });
  const stored = new Set(snapshot.chunks);
  if (snapshot.available && !shouldBypassStaleMultiFileTotalChunks(app, current, { totalChunks:1 })) return stored;

  // Older single-chunk episodes still require a payload check. If the key
  // snapshot is unavailable, preserve the individual-read fallback.
  const verified = new Set();
  for (const chunk of chunks) {
    if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
    if ((!snapshot.available || stored.has(chunk)) && await readChunkPayloadFromCache(app, current, chunk, { touch:false })) {
      verified.add(chunk);
    }
  }
  return verified;
}

export async function purgeSearchCacheManifestOutsideAllowedNovelIds(app, allowedNovelIds = []) {
  if (!isReaderCacheAvailable()) return { available: false, removed: 0, affectedNovels: [], error: disabled ? 'IndexedDB cache disabled' : 'IndexedDB unavailable' };
  const allowed = new Set((Array.isArray(allowedNovelIds) ? allowedNovelIds : []).map(value => String(value || '').trim()).filter(Boolean));
  try {
    const db = await openDb();
    const result = await purgeSearchCacheManifestOutsideAllowedNovelIdsInDb(db, allowed, app);
    return { available: true, ...result };
  } catch (error) {
    disableOnError(error);
    return { available: false, removed: 0, affectedNovels: [], error: error?.message || String(error) };
  }
}

export async function deleteSearchCacheManifestForNovel(app, novelId, options = {}) {
  const targetNovelId = String(novelId || '').trim();
  if (!isReaderCacheAvailable()) return { available: false, removed: 0, affectedNovels: [], error: disabled ? 'IndexedDB cache disabled' : 'IndexedDB unavailable' };
  if (!targetNovelId) return { available: true, removed: 0, affectedNovels: [] };
  try {
    const db = await openDb();
    const result = await deleteSearchCacheManifestsForNovelInDb(db, targetNovelId, options, app);
    return { available: true, affectedNovels: result.removed ? [targetNovelId] : [], ...result };
  } catch (error) {
    disableOnError(error);
    return { available: false, removed: 0, affectedNovels: [], error: error?.message || String(error) };
  }
}

export async function getReaderCacheCoverage(app, current, { start = 1, end = 1 } = {}) {
  const totalChunks = Math.max(1, Number(current?.totalChunks) || 1);
  const first = Math.max(1, Math.min(totalChunks, Number(start) || 1));
  const last = Math.max(first, Math.min(totalChunks, Number(end) || first));
  const total = last - first + 1;
  if (!current || !shouldUseCache(app)) {
    return { available: isReaderCacheAvailable(), start:first, end:last, total, cached: 0, missing: total, chunks: [] };
  }
  const context = getReaderCacheContextSignature(app, current);
  const snapshot = await getSearchCacheManifestSnapshot(app, current);
  const storedChunks = new Set(snapshot.chunks || []);
  // Preserve the legacy, unverified single-episode guard. Normal coverage
  // probes need only the actual keys, without cloning cached text or blocks.
  const needsPayloadCheck = !!shouldBypassStaleMultiFileTotalChunks(app, current, { totalChunks:1 });
  const chunks = [];
  for (let chunk = first; chunk <= last; chunk += 1) {
    let hit = false; // A rendered in-memory chunk is not evidence of durable offline storage.
    if (!hit && storedChunks.has(chunk)) hit = needsPayloadCheck
      ? !!(await readChunkPayloadFromCache(app, current, chunk, { touch:false })) : true;
    chunks.push({ chunk, cached: hit });
  }
  if (context !== getReaderCacheContextSignature(app, current)) {
    return { available:false, contextValid:false, start:first, end:last, total, cached:0, missing:total, chunks:[] };
  }
  const cached = chunks.filter(item => item.cached).length;
  return {
    available: snapshot.available,
    start:first,
    end:last,
    total,
    cached,
    missing: Math.max(0, total - cached),
    chunks
  };
}


function getSearchCacheUserScope(app = {}) {
  return getReaderCacheScope(app);
}

function makeSearchCacheManifestKey(app, current = {}) {
  const chunkKey = makeChunkCacheKey(current, 1, app?.state?.prefs?.preprocess || {});
  const { userId, accessVersion } = getSearchCacheUserScope(app);
  const contentIdentityHash = hashString(chunkKey.contentIdentity);
  const id = [SEARCH_CACHE_MANIFEST_SCHEMA, userId, accessVersion, chunkKey.novelId, chunkKey.episodeId, chunkKey.preprocessSignature, contentIdentityHash].join('::');
  return { ...chunkKey, id, schema: SEARCH_CACHE_MANIFEST_SCHEMA, userId, accessVersion, contentIdentityHash };
}

function buildSearchCacheManifestUpdate(current, chunk, totalChunks, key) {
  const safeChunk = Math.max(1, Math.round(Number(chunk) || 1));
  const now = Date.now();
  const totalFor = existing => Math.max(1, Number(totalChunks) || Number(existing?.totalChunks) || Number(current?.totalChunks) || safeChunk);
  const needsUpdate = existing => existing?.schema !== SEARCH_CACHE_MANIFEST_SCHEMA || !Array.isArray(existing.chunks) || !existing.chunks.includes(safeChunk) || existing.totalChunks !== totalFor(existing) || needsAccessTouch(existing, now);
  const update = existing => {
    if (!needsUpdate(existing)) return null;
    const chunks = new Set(Array.isArray(existing?.chunks) ? existing.chunks.map(value => Math.max(1, Math.round(Number(value) || 0))).filter(Boolean) : []);
    chunks.add(safeChunk);
    return {
      ...key,
      appVersion: REBUILD_VERSION,
      title: current?.title || existing?.title || '',
      totalChunks: totalFor(existing),
      chunks: Array.from(chunks).sort((a, b) => a - b),
      chunkCount: chunks.size,
      lastSource: 'reader-cache',
      createdAt: Number(existing?.createdAt) || now,
      updatedAt: now,
      lastAccessedAt: now
    };
  };
  return {needsUpdate,update};
}

async function touchSearchCacheManifestRecord(db, current, record, key) {
  if (!key.novelId) return;
  const {needsUpdate,update} = buildSearchCacheManifestUpdate(current, record.chunk, record.totalChunks, key);
  const existing = await idbGet(db, SEARCH_MANIFEST_STORE, key.id);
  if (!needsUpdate(existing)) return;
  await new Promise((resolve,reject)=>{
    const tx = db.transaction([CHUNK_STORE,SEARCH_MANIFEST_STORE],'readwrite');
    const manifest = tx.objectStore(SEARCH_MANIFEST_STORE);
    tx.oncomplete = resolve;
    tx.onabort = ()=>reject(tx.error || new Error('IndexedDB manifest update aborted'));
    const present = tx.objectStore(CHUNK_STORE).count(record.id);
    present.onsuccess = ()=>{
      if (!present.result) return;
      const latest = manifest.get(key.id);
      latest.onsuccess = ()=>{
        const value = update(latest.result);
        if (value) manifest.put(value);
      };
    };
  });
}

function needsAccessTouch(record, now) {
  const previous = Number(record?.lastAccessedAt) || 0;
  return !previous || now < previous || now - previous >= CACHE_ACCESS_TOUCH_INTERVAL_MS;
}

function buildSearchManifestSnapshotFromRecord(record, key = {}, options = {}) {
  const chunks = Array.isArray(record?.chunks) ? record.chunks.map(value => Math.max(1, Math.round(Number(value) || 0))).filter(Boolean) : [];
  return {
    pass: SEARCH_CACHE_MANIFEST_PASS,
    available: options.available !== false,
    schema: SEARCH_CACHE_MANIFEST_SCHEMA,
    userId: record?.userId || key.userId || '',
    accessVersion: record?.accessVersion || key.accessVersion || '1',
    novelId: record?.novelId || key.novelId || '',
    episodeId: record?.episodeId || key.episodeId || 'single',
    preprocessSignature: record?.preprocessSignature || key.preprocessSignature || '',
    contentIdentityHash: record?.contentIdentityHash || key.contentIdentityHash || '',
    totalChunks: Math.max(0, Number(record?.totalChunks) || 0),
    chunkCount: chunks.length,
    chunks,
    updatedAt: Number(record?.updatedAt) || 0,
    error: options.error || ''
  };
}

function buildUnavailableSearchManifestSnapshot(app, current, error = null) {
  let key = {};
  try { key = current ? makeSearchCacheManifestKey(app, current) : {}; } catch {}
  return buildSearchManifestSnapshotFromRecord(null, key, { available: false, error: error?.message || String(error || '') });
}

async function purgeSearchCacheManifestOutsideAllowedNovelIdsInDb(db, allowed, app = null) {
  const { userId } = getReaderCacheScope(app);
  const affectedNovels = new Set();
  const result = await idbDeleteByIndexCursor(
    db, SEARCH_MANIFEST_STORE, 'userId', userId,
    record => {
      const novelId = String(record?.novelId || '').trim();
      return !(novelId && allowed.has(novelId));
    },
    record => affectedNovels.add(String(record?.novelId || '').trim() || '(unknown)')
  );
  return { removed:result.removed, affectedNovels:Array.from(affectedNovels).sort(), pass:READER_CACHE_SCOPED_IDB_PASS };
}

async function deleteSearchCacheManifestsForNovelInDb(db, novelId, options = {}, app = null) {
  const targetNovelId = String(novelId || '').trim();
  const episodeId = options.episodeId == null ? null : String(options.episodeId || 'single');
  const signature = options.preprocessSignature == null ? null : String(options.preprocessSignature || '');
  const { userId } = getReaderCacheScope(app);
  const result = await idbDeleteByIndexCursor(
    db, SEARCH_MANIFEST_STORE, 'novelId', targetNovelId,
    record => recordMatchesUserScope(record, app)
      && (episodeId == null || String(record?.episodeId || 'single') === episodeId)
      && (signature == null || String(record?.preprocessSignature || '') === signature)
  );
  return { removed:result.removed, pass:READER_CACHE_SCOPED_IDB_PASS, userId };
}

function shouldUseCache(app) {
  return isReaderCacheAvailable() && app?.state?.prefs?.readerCache !== false;
}

function schedulePrune(app, db) {
  const now = Date.now();
  if (app.state.readerCacheLastPrune && now - app.state.readerCacheLastPrune < PRUNE_INTERVAL_MS) return;
  if (scheduledPruneHandle || pruneJob) return;
  app.state.readerCacheLastPrune = now;
  const { userId } = getReaderCacheScope(app);
  const run = () => {
    scheduledPruneHandle = 0;
    scheduledPruneIsIdle = false;
    runPruneDb(db, { userId }).catch(() => {});
  };
  if (typeof requestIdleCallback === 'function') {
    scheduledPruneIsIdle = true;
    scheduledPruneHandle = requestIdleCallback(run, { timeout: 2500 });
  } else {
    scheduledPruneIsIdle = false;
    scheduledPruneHandle = window.setTimeout(run, 600);
  }
}

function cancelScheduledPrune() {
  if (!scheduledPruneHandle) return;
  if (scheduledPruneIsIdle && typeof cancelIdleCallback === 'function') cancelIdleCallback(scheduledPruneHandle);
  else clearTimeout(scheduledPruneHandle);
  scheduledPruneHandle = 0;
  scheduledPruneIsIdle = false;
}

function runPruneDb(db, {
  userId = getReaderCacheScope().userId, maxEntries = DEFAULT_MAX_ENTRIES, maxBytes = DEFAULT_MAX_BYTES, revision = undefined
} = {}) {
  const options = {userId,maxEntries,maxBytes,revision};
  if (pruneJob) {
    if (pruneJob.db===db && Object.keys(options).every(key=>pruneJob.options[key]===options[key])) return pruneJob.promise;
    return pruneJob.promise.catch(()=>{}).then(()=>runPruneDb(db,options));
  }
  const job = {db,options};
  job.promise = pruneDb(db,options).finally(()=>{
    if (pruneJob===job) pruneJob=null;
  });
  pruneJob = job;
  return job.promise;
}

function putChunkRecord(db, record, {merge,revision,sequence,manifestKey,manifestUpdate,inScope}) {
  return new Promise((resolve,reject)=>{
    const tx = db.transaction([META_STORE,CHUNK_STORE,SEARCH_MANIFEST_STORE],'readwrite');
    const chunks = tx.objectStore(CHUNK_STORE), manifest = tx.objectStore(SEARCH_MANIFEST_STORE);
    let saved=false, failure;
    tx.oncomplete=()=>resolve(saved);
    tx.onabort=()=>reject(failure || tx.error || new Error('IndexedDB cache write aborted'));
    const meta = tx.objectStore(META_STORE);
    const marker = meta.get(readerCacheClearKey(record.userId));
    const targeted = meta.get(readerCacheTargetKey(record.userId,record.novelId));
    const fail = error=>{failure=error;tx.abort();};
    const save = previous=>{
      if (!inScope()) return;
      try {
        chunks.put(merge ? merge(previous) : record);
        saved=true;
        if (!manifestKey.novelId) return;
        const existing=manifest.get(manifestKey.id);
        existing.onsuccess=()=>{
          try {
            const value=manifestUpdate(existing.result);
            if(value)manifest.put(value);
          } catch(error){fail(error);}
        };
      } catch(error){fail(error);}
    };
    let ready=0;
    const saveIfCurrent=()=>{
      if(++ready!==2)return;
      if(readerCacheRevision(marker.result)!==revision || targetBlocksCacheWrite(targeted.result,record,sequence) || !inScope())return;
      if(!merge){save();return;}
      const previous=chunks.get(record.id);
      previous.onsuccess=()=>save(previous.result);
    };
    marker.onsuccess=saveIfCurrent;
    targeted.onsuccess=saveIfCurrent;
  });
}

async function putChunkRecordWithQuotaRecovery(db, record, options) {
  const put = () => putChunkRecord(db, record, options);
  try {
    return await put();
  } catch (error) {
    if (!isQuotaError(error)) throw error;
    if (!options.inScope()) return false;
    const result = await runPruneDb(db, {
      userId:record.userId,
      revision:options.revision,
      maxEntries: Math.max(40, Math.floor(DEFAULT_MAX_ENTRIES * 0.65)),
      maxBytes: Math.max(8 * 1024 * 1024, Math.floor(DEFAULT_MAX_BYTES * 0.65))
    });
    if (result.skipped) return false;
    return put();
  }
}

function isQuotaError(error) {
  const name = String(error?.name || '');
  const message = String(error?.message || '');
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(message);
}

function pruneDb(db, {maxEntries,maxBytes,userId,revision}) {
  return new Promise((resolve,reject)=>{
    const stores = revision===undefined ? CHUNK_STORE : [CHUNK_STORE,META_STORE];
    const tx = db.transaction(stores,'readwrite');
    const chunks = tx.objectStore(CHUNK_STORE);
    const result = {removed:0,bytes:0};
    tx.oncomplete = ()=>resolve(result);
    tx.onabort = ()=>reject(tx.error || new Error('IndexedDB cache prune aborted'));
    const scan = ()=>{
      const records = [];
      let totalBytes = 0;
      const request = chunks.index('userId').openCursor(userId);
      request.onsuccess = ()=>{
        const cursor = request.result;
        if (cursor) {
          const {bytes,lastAccessedAt} = cursor.value;
          const size = Number(bytes) || 0;
          records.push({id:cursor.primaryKey,bytes:size,lastAccessedAt:Number(lastAccessedAt) || 0});
          totalBytes += size;
          cursor.continue();
          return;
        }
        if (records.length<=maxEntries && totalBytes<=maxBytes) return;
        // Keep only eviction metadata in memory. Delete inside this same
        // transaction so another tab cannot replace a selected record first.
        records.sort((a,b)=>a.lastAccessedAt-b.lastAccessedAt);
        for (const victim of records) {
          if (records.length-result.removed<=maxEntries && totalBytes<=maxBytes) break;
          chunks.delete(victim.id);
          totalBytes -= victim.bytes;
          result.removed++;
          result.bytes += victim.bytes;
        }
      };
    };
    if (revision===undefined) {scan();return;}
    const marker = tx.objectStore(META_STORE).get(readerCacheClearKey(userId));
    marker.onsuccess = ()=>{
      if (readerCacheRevision(marker.result)===revision) scan();
      else result.skipped=true;
    };
  });
}

function openDb() {
  if (!isReaderCacheAvailable()) return Promise.reject(new Error('IndexedDB cache is unavailable'));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CHUNK_STORE)) {
        const chunks = db.createObjectStore(CHUNK_STORE, { keyPath: 'id' });
        chunks.createIndex('novelId', 'novelId', { unique: false });
        chunks.createIndex('episodeId', 'episodeId', { unique: false });
        chunks.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
        chunks.createIndex('userId', 'userId', { unique: false });
        chunks.createIndex('accessVersion', 'accessVersion', { unique: false });
      }
      if (db.objectStoreNames.contains(CHUNK_STORE)) {
        const chunks = req.transaction.objectStore(CHUNK_STORE);
        if (!chunks.indexNames.contains('userId')) chunks.createIndex('userId', 'userId', { unique:false });
        if (!chunks.indexNames.contains('accessVersion')) chunks.createIndex('accessVersion', 'accessVersion', { unique:false });
      }
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(SEARCH_MANIFEST_STORE)) {
        const manifests = db.createObjectStore(SEARCH_MANIFEST_STORE, { keyPath: 'id' });
        manifests.createIndex('novelId', 'novelId', { unique: false });
        manifests.createIndex('userId', 'userId', { unique: false });
        manifests.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (db.objectStoreNames.contains(SEARCH_MANIFEST_STORE)) {
        const manifests = req.transaction.objectStore(SEARCH_MANIFEST_STORE);
        if (!manifests.indexNames.contains('novelId')) manifests.createIndex('novelId', 'novelId', { unique:false });
        if (!manifests.indexNames.contains('userId')) manifests.createIndex('userId', 'userId', { unique:false });
        if (!manifests.indexNames.contains('updatedAt')) manifests.createIndex('updatedAt', 'updatedAt', { unique:false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB upgrade blocked'));
  }).catch(error => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

export function resetReaderCacheRuntime() {
  cancelScheduledPrune();
  if (dbPromise) Promise.resolve(dbPromise).then(db => { try { db?.close?.(); } catch {} }).catch(() => {});
  dbPromise = null;
  pruneJob = null;
  disabled = false;
}

export async function purgeLegacyUnscopedReaderCache() {
  if (!isReaderCacheAvailable()) return { removed:0, manifestsRemoved:0, unavailable:true };
  const db = await openDb();
  const [chunks, manifests] = await Promise.all([
    idbDeleteByIndexCursor(db, CHUNK_STORE, '', undefined, record => !record?.userId),
    idbDeleteByIndexCursor(db, SEARCH_MANIFEST_STORE, '', undefined, record => !record?.userId)
  ]);
  return { removed:chunks.removed, manifestsRemoved:manifests.removed, pass:READER_CACHE_USER_SCOPE_PASS, idbPass:READER_CACHE_SCOPED_IDB_PASS };
}

function txStore(db, storeName, mode = 'readonly') {
  return db.transaction(storeName, mode).objectStore(storeName);
}

function idbGet(db, storeName, key) {
  return requestToPromise(txStore(db, storeName).get(key));
}

function cacheTransaction(db, stores, mode, work) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(stores,mode);
    let result;
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(tx.error || new Error('IndexedDB cache transaction aborted'));
    try {work(tx,value=>{result=value;});}
    catch(error){tx.abort();reject(error);}
  });
}

function scanCacheIndex(store,index,query,visit,done=()=>{}) {
  const request=store.index(index).openCursor(query);
  request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor){done();return;}
    visit(cursor.value,cursor);
    cursor.continue();
  };
}

function scanReaderCacheMetadata(store,userId,done) {
  const records=[];
  scanCacheIndex(store,'userId',userId,record=>{
    const {id,novelId,episodeId,chunk,title,bytes,lastAccessedAt,updatedAt,contentHash,preprocessSignature,cachePreprocessSignature,appVersion}=record;
    records.push({id,novelId,episodeId,chunk,title,bytes,lastAccessedAt,updatedAt,contentHash,preprocessSignature,cachePreprocessSignature,appVersion});
  },()=>done(records));
}

function readReaderCacheMetadata(db,userId) {
  return cacheTransaction(db,CHUNK_STORE,'readonly',(tx,finish)=>{
    scanReaderCacheMetadata(tx.objectStore(CHUNK_STORE),userId,finish);
  });
}

function cacheChunkNumber(record) {
  return Math.max(1,Math.round(Number(record.chunk)||0));
}

function matchesCacheTarget(record,{episodeId,signature}) {
  return (episodeId===null || String(record.episodeId || 'single')===episodeId) &&
    (signature===null || resolveReaderCachePreprocessSignature(record)===signature);
}

function targetBlocksCacheWrite(marker,record,sequence) {
  return (marker?.all || 0)>sequence || marker?.rules?.some(rule=>
    rule.sequence>sequence && (rule.ids ? rule.ids.includes(record.id) :
      matchesCacheTarget(record,rule) && (!rule.chunks || rule.chunks.includes(cacheChunkNumber(record)))));
}

function markRemovedCacheRecords(meta,userId,records) {
  if(!records.length)return;
  const idsByNovel=new Map();
  for(const {novelId,id} of records){
    if(!idsByNovel.has(novelId))idsByNovel.set(novelId,[]);
    idsByNovel.get(novelId).push(id);
  }
  markCacheTargets(meta,userId,idsByNovel.keys(),novelId=>({ids:idsByNovel.get(novelId)}));
}

function markCacheTargets(meta,userId,novelIds,filterForNovel) {
  const accountKey=readerCacheClearKey(userId), account=meta.get(accountKey);
  account.onsuccess=()=>{
    const sequence=readerCacheSequence(account.result)+1;
    meta.put({id:accountKey,revision:readerCacheRevision(account.result),sequence});
    for(const novelId of novelIds){
      const filter=filterForNovel(novelId);
      const id=readerCacheTargetKey(userId,novelId);
      if(filter.episodeId===null && filter.signature===null && !filter.chunks){
        meta.put({id,all:sequence,rules:[]});
        continue;
      }
      const target=meta.get(id);
      target.onsuccess=()=>{
        const rules=[...(target.result?.rules || []),{...filter,sequence}];
        let all=target.result?.all || 0;
        // Older requests receive a work-wide fence after rule compaction.
        if(rules.length>64)all=rules.shift().sequence;
        meta.put({id,all,rules});
      };
    }
  };
}

function scanCacheNovels(store,ids,visit,done=()=>{}) {
  if(ids.length===1){scanCacheIndex(store,'novelId',ids[0],visit,done);return;}
  const request=store.index('novelId').openCursor(IDBKeyRange.bound(ids[0],ids.at(-1)));
  let target=0;
  request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor){done();return;}
    while(target<ids.length && indexedDB.cmp(ids[target],cursor.key)<0)target++;
    if(target===ids.length){done();return;}
    // Jump over unselected works before reading their stored body.
    if(indexedDB.cmp(ids[target],cursor.key)>0){cursor.continue(ids[target]);return;}
    visit(cursor.value,cursor);
    cursor.continue();
  };
}

function deleteReaderCacheTargets(db,userId,novelIds,filter) {
  const ids=[...novelIds].sort((a,b)=>indexedDB.cmp(a,b));
  const matches=record=>String(record.userId || '')===userId && matchesCacheTarget(record,filter);
  const selected=filter.chunks ? new Set(filter.chunks) : null;
  const stores=[META_STORE,CHUNK_STORE];
  if(!selected)stores.push(SEARCH_MANIFEST_STORE);
  return cacheTransaction(db,stores,'readwrite',(tx,finish)=>{
    markCacheTargets(tx.objectStore(META_STORE),userId,novelIds,()=>filter);
    const result={available:true,removed:0,bytes:0,chunks:[],searchManifestsRemoved:0};
    const removedChunks=new Set();
    scanCacheNovels(tx.objectStore(CHUNK_STORE),ids,(record,cursor)=>{
      const chunk=cacheChunkNumber(record);
      if(!matches(record) || (selected && !selected.has(chunk)))return;
      cursor.delete();
      result.removed++;
      result.bytes+=Number(record.bytes)||0;
      removedChunks.add(chunk);
    },()=>{result.chunks=[...removedChunks].sort((a,b)=>a-b);});
    if(!selected)scanCacheNovels(tx.objectStore(SEARCH_MANIFEST_STORE),ids,(record,cursor)=>{
      if(!matches(record))return;
      cursor.delete();
      result.searchManifestsRemoved++;
    });
    finish(result);
  });
}

function clearReaderCacheRecords(db,userId) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([META_STORE,CHUNK_STORE,SEARCH_MANIFEST_STORE],'readwrite');
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(tx.error || new Error('IndexedDB cache clear aborted'));
    const meta=tx.objectStore(META_STORE), id=readerCacheClearKey(userId), marker=meta.get(id);
    marker.onsuccess=()=>meta.put({id,revision:readerCacheRevision(marker.result)+1,sequence:readerCacheSequence(marker.result)});
    for(const name of [CHUNK_STORE,SEARCH_MANIFEST_STORE]){
      const store=tx.objectStore(name), request=store.index('userId').openKeyCursor(userId);
      request.onsuccess=()=>{
        const cursor=request.result;
        if(!cursor)return;
        store.delete(cursor.primaryKey);
        cursor.continue();
      };
    }
  });
}

function idbDeleteByIndexCursor(db, storeName, indexName, query, shouldDelete = null, onDelete = null) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const source = indexName && store.indexNames?.contains?.(indexName) ? store.index(indexName) : store;
    const req = query === undefined ? source.openCursor() : source.openCursor(query);
    let removed = 0;
    let bytes = 0;
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const record = cursor.value;
      let selected = true;
      try { selected = typeof shouldDelete === 'function' ? shouldDelete(record) === true : true; }
      catch (error) { try { tx.abort(); } catch {} reject(error); return; }
      if (selected) {
        removed += 1;
        bytes += Number(record?.bytes) || 0;
        try { if (typeof onDelete === 'function') onDelete(record); } catch {}
        cursor.delete();
      }
      cursor.continue();
    };
    req.onerror = () => reject(req.error || new Error('IndexedDB cursor failed'));
    tx.oncomplete = () => resolve({ removed, bytes, pass:READER_CACHE_SCOPED_IDB_PASS });
    tx.onerror = () => reject(tx.error || new Error('IndexedDB cursor transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB cursor transaction aborted'));
  });
}

function idbUpdate(db, storeName, key, update) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const request = store.get(key);
    let changed = false;
    request.onsuccess = () => {
      try {
        const value = update(request.result);
        if (value) { store.put(value); changed = true; }
      } catch (error) { try { tx.abort(); } catch {} reject(error); }
    };
    tx.oncomplete = () => resolve(changed);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('IndexedDB update failed'));
  });
}

function requestToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function estimateBytes(content, blocks) {
  const textBytes = String(content || '').length * 2;
  const blockBytes = Array.isArray(blocks) ? JSON.stringify(blocks).length * 2 : 0;
  return textBytes + blockBytes + 1024;
}

function hashString(value) {
  const text = String(value || '');
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function disableOnError(error) {
  const name = error?.name || '';
  if (name === 'SecurityError' || name === 'InvalidStateError' || name === 'UnknownError') disabled = true;
}
