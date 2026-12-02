import { limitMapSize } from '../../core/utils.mjs';
import { MAX_CHUNK_TEXT_CACHE, MAX_LOADED_CHUNKS } from './constants.mjs';
import { captureVirtualViewportAnchor, ensureVirtualState, extendScrollBufferAppendInertia, getChunkBounds, getVisibleChunk, rebuildVirtualRows, restoreVirtualViewportAnchor, resolveAppendPruneDeferral, shouldFreezeNativeSettledScroll } from './virtual-layout.mjs';
import { getReaderChunkWindowExtendBatchSize, getReaderChunkWindowExtendEdgePx, getReaderChunkWindowWarmRadius } from './chunk-window-diagnostics.mjs';
import { buildReaderChunkPrunePlan, sumRemovedChunkHeightBeforeVisible } from './chunk-window-prune.mjs';
import { pruneEstimatedCoordinateChunks } from './coordinates.mjs';
import { getScrollCoastPruneDelay, recordScrollCoastPrune, resolveScrollCoastChunkBatch } from './chunk-window-scroll-budget.mjs';
import {chapterViewChunks} from './chapter-view.mjs';

export const READER_CHUNK_WINDOW_BUFFER_PASS = 'v147-reader-chunk-window-buffer-pass';
const READER_VELOCITY_CHUNK_WINDOW_PASS = 'v149-reader-velocity-chunk-window-pass';
const MAX_EXTEND_BATCH = 3;
export function readerLoadedChunkLimit(app){
  if(app?.state?.current?.novel?.isComic!==true)return MAX_LOADED_CHUNKS;
  const local=!!app.api?.isLocal;
  const lowMemory=app.isMobileProfile===true||Number(globalThis.navigator?.deviceMemory||8)<=4;
  const min=local?4:2,max=local?8:4;
  const chunks=app.state.loadedChunks;if(!chunks?.size)return max;
  let bytes=0,pixels=0;
  for(const chunk of chunks.values()){
    const images=chunk.illustrations||[];
    for(const image of images){
      // Missing size metadata is not free memory. Estimate conservatively.
      bytes+=Number(image.encodedBytes||image.deferredComic?.bytes)>0?Number(image.encodedBytes||image.deferredComic?.bytes):1024**2;
      const w=Number(image.width),h=Number(image.height);
      pixels+=w>0&&h>0?w*h:2*1024**2;
    }
    if(!images.length){bytes+=(local?4:16)*1024**2;pixels+=(local?4:16)*2*1024**2;}
  }
  const encoded=(lowMemory?64:96)*1024**2;
  const decoded=(lowMemory?128:192)*1024**2;
  return Math.max(min,Math.min(max,Math.floor(encoded/Math.max(1,bytes/chunks.size)),Math.floor(decoded/Math.max(1,pixels*4/chunks.size))));
}
const READER_SCROLL_COAST_PRUNE_SOURCE = 'scroll-coast-prune';

export function chunkKey(c, chunk) {
  return `${c.novel.id}:${c.episode?.id || 'single'}:${chunk}`;
}

// A failed background load must wait for new input rather than polling. At
// the physical edge an attempted scroll produces no native scroll event.
export function scheduleChunkEdgeIntent(app, direction) {
  const current=app?.state?.current,reader=app?.els?.reader;
  if(!current || !reader || !direction)return false;
  const range=chapterViewChunks(current);
  const chunks=Array.from(app.state.loadedChunks?.keys?.() || []).filter(chunk=>chunk>=range.first && chunk<=range.last);
  if(!chunks.length)return false;
  const forward=direction>0;
  const missing=forward?Math.max(...chunks)<range.last:Math.min(...chunks)>range.first;
  const distance=forward?reader.scrollHeight-reader.scrollTop-reader.clientHeight:reader.scrollTop;
  if(!missing || distance>2)return false;
  app.state.scrollSideEffects?.scheduleExtend?.();
  return true;
}

export async function maybeExtendChunks(app, loadChunk) {
  const reader = app.els.reader;
  const c = app.state.current;
  const v = ensureVirtualState(app);
  if (!reader || !c || v.extending || app.state.loadingChunks.size || typeof loadChunk !== 'function') return;
  const range=chapterViewChunks(c);
  const chunks = Array.from(app.state.loadedChunks.keys()).filter(chunk=>chunk>=range.first && chunk<=range.last).sort((a, b) => a - b);
  if (!chunks.length) return;
  const edgePx = getReaderChunkExtendEdgePx(app, reader);
  const remainingBottom = reader.scrollHeight - reader.scrollTop - reader.clientHeight;
  const nearBottom = remainingBottom < edgePx;
  const nearTop = reader.scrollTop < edgePx;
  // A chapter slice can be shorter than the viewport. Restoring its position
  // may also clamp scrollTop, leaving the previous direction pointing away
  // from the missing content. At a physical edge there is no further scroll
  // event to correct that direction, so let the available side refill.
  const atBottom = remainingBottom <= 1;
  const atTop = reader.scrollTop <= 1;
  const direction = getReaderScrollDirection(app, reader);
  const minChunk = chunks[0];
  const maxChunk = chunks[chunks.length - 1];
  if (!nearBottom && !nearTop) {
    if(c.novel?.isComic===true)schedulePruneChunkWindow(app,{source:'comic-window'});
    warmAheadFromScroll(app, { direction, source: 'scroll-buffer-idle' });
    return;
  }
  try {
    v.extending = true;
    v.bufferPass = READER_CHUNK_WINDOW_BUFFER_PASS;
    v.velocityBufferPass = READER_VELOCITY_CHUNK_WINDOW_PASS;
    if (nearBottom && maxChunk < range.last && (direction !== 'backward' || atBottom)) {
      extendScrollBufferAppendInertia(app, { source: READER_CHUNK_WINDOW_BUFFER_PASS, direction: 'forward', targetChunk: maxChunk + 1, remainingBottom, edgePx });
      await extendChunkSide(app, loadChunk, 'append', maxChunk + 1, range.last, resolveExtendBatchSize(app, reader, 'append', remainingBottom));
      warmAheadFromScroll(app, { direction: 'forward', source: 'scroll-buffer-bottom' });
      schedulePruneChunkWindow(app, { source: 'scroll-buffer-bottom' });
    } else if (nearTop && minChunk > range.first && (direction !== 'forward' || atTop)) {
      await extendChunkSide(app, loadChunk, 'prepend', minChunk - 1, range.first, resolveExtendBatchSize(app, reader, 'prepend', reader.scrollTop));
      warmAheadFromScroll(app, { direction: 'backward', source: 'scroll-buffer-top' });
      schedulePruneChunkWindow(app, { source: 'scroll-buffer-top' });
    } else {
      if(c.novel?.isComic===true)schedulePruneChunkWindow(app,{source:'comic-window'});
      warmAheadFromScroll(app, { direction, source: 'scroll-buffer-edge' });
    }
  } finally {
    v.extending = false;
  }
}

async function extendChunkSide(app, loadChunk, mode, firstChunk, boundaryChunk, batchSize = 1) {
  const current=app.state.current,session=app.state.readerSessionId,view=current?.chapterView;
  let target = Number(firstChunk);
  const step = mode === 'prepend' ? -1 : 1;
  const maxJobs = Math.max(1, Math.min(current?.novel?.isComic===true?1:MAX_EXTEND_BATCH, Number(batchSize) || 1));
  for (let i = 0; i < maxJobs; i += 1) {
    if(globalThis.document?.hidden || app.state.readerPassiveWorkPaused || app.state.current!==current || app.state.readerSessionId!==session || current?.chapterView!==view)break;
    if (mode === 'append' && target > boundaryChunk) break;
    if (mode === 'prepend' && target < boundaryChunk) break;
    if (app.state.loadedChunks?.has(target)) {
      target += step;
      continue;
    }
    await loadChunk(target, mode, { source: READER_CHUNK_WINDOW_BUFFER_PASS });
    // Busy/aborted/background requests may settle without committing a chunk.
    // Never advance past that hole: min/max window checks would skip it later.
    if (!app.state.loadedChunks?.has(target)) break;
    target += step;
    if (app.state.loadingChunks?.size) break;
  }
}


function getReaderChunkExtendEdgePx(app, reader) {
  return getReaderChunkWindowExtendEdgePx({ viewport: reader?.clientHeight, velocity: getReaderScrollVelocity(app) });
}

function resolveExtendBatchSize(app, reader, mode, edgeDistance) {
  const velocity = getReaderScrollVelocity(app);
  const requested = getReaderChunkWindowExtendBatchSize({ viewport: reader?.clientHeight, velocity, edgeDistance });
  return resolveScrollCoastChunkBatch(app, reader, requested, { mode, edgeDistance, velocityPxMs: velocity });
}

function getReaderScrollDirection(app, reader) {
  const v = ensureVirtualState(app);
  const top = Number(reader?.scrollTop) || 0;
  const now = Date.now();
  const prev = Number(v.lastScrollBufferTop);
  const prevAt = Number(v.lastScrollBufferAt) || 0;
  v.lastScrollBufferTop = top;
  v.lastScrollBufferAt = now;
  v.velocityBufferPass = READER_VELOCITY_CHUNK_WINDOW_PASS;
  if (!Number.isFinite(prev)) {
    v.lastScrollBufferVelocityPxMs = 0;
    v.lastScrollBufferDirection = v.lastScrollBufferDirection || 'forward';
    return v.lastScrollBufferDirection;
  }
  const dt = Math.max(1, now - prevAt);
  const delta = top - prev;
  v.lastScrollBufferVelocityPxMs = Math.abs(delta) / dt;
  if (delta < -12) {
    v.lastScrollBufferDirection = 'backward';
    return 'backward';
  }
  if (delta > 12) {
    v.lastScrollBufferDirection = 'forward';
    return 'forward';
  }
  return v.lastScrollBufferDirection || 'forward';
}

function getReaderScrollVelocity(app) {
  const v = ensureVirtualState(app);
  return Math.max(0, Number(v.lastScrollBufferVelocityPxMs) || 0);
}

function warmAheadFromScroll(app, { direction = 'forward', source = 'scroll-buffer' } = {}) {
  const current = app.state.current;
  if (!current || !app.readerPrefetch?.warm) return;
  const now = Date.now();
  const v = ensureVirtualState(app);
  const centerChunk = getVisibleChunk(app) || Number(current.chunk) || 1;
  const dir = direction === 'backward' ? 'backward' : 'forward';
  const signature = `${current.novel?.id || ''}:${current.episode?.id || 'single'}:${centerChunk}:${dir}`;
  if (v.lastScrollWarmSignature === signature && now - (Number(v.lastScrollWarmAt) || 0) < 500) return;
  v.lastScrollWarmSignature = signature;
  v.lastScrollWarmAt = now;
  v.lastScrollBufferDirection = dir;
  const velocity = getReaderScrollVelocity(app);
  const radius = getReaderChunkWindowWarmRadius(velocity);
  app.readerPrefetch.warm(centerChunk, { direction: dir, radius, source, pass: READER_CHUNK_WINDOW_BUFFER_PASS, velocityBufferPass: READER_VELOCITY_CHUNK_WINDOW_PASS });
}

export function schedulePruneChunkWindow(app, options = {}) {
  const chunks = Array.from(app.state.loadedChunks.keys()).sort((a,b) => a-b);
  const maxLoadedChunks=readerLoadedChunkLimit(app);
  if (chunks.length <= maxLoadedChunks) return;
  const v = ensureVirtualState(app);
  const delay = getScrollCoastPruneDelay(app);
  window.clearTimeout(v.scrollCoastPruneTimer || 0);
  const appendPruneGate = resolveAppendPruneDeferral(app, {
    force: options.force === true,
    phase: 'chunk-window-prune-schedule',
    loadedChunks: chunks.length,
    maxLoadedChunks
  });
  if (appendPruneGate?.defer) {
    recordScrollCoastPrune(app, { deferred: true, delayMs: appendPruneGate.delayMs, appendCorrectionGuardPass: appendPruneGate.pass, loadedChunks: chunks.length, maxLoadedChunks, source: options.source || READER_SCROLL_COAST_PRUNE_SOURCE, reason: appendPruneGate.reason });
    v.scrollCoastPruneTimer = window.setTimeout(() => {
      v.scrollCoastPruneTimer = 0;
      schedulePruneChunkWindow(app, { source: READER_SCROLL_COAST_PRUNE_SOURCE });
    }, appendPruneGate.delayMs);
    return;
  }
  if (delay > 0 && !options.force) {
    recordScrollCoastPrune(app, { deferred: true, delayMs: delay, loadedChunks: chunks.length, maxLoadedChunks, source: options.source || READER_SCROLL_COAST_PRUNE_SOURCE });
    v.scrollCoastPruneTimer = window.setTimeout(() => {
      v.scrollCoastPruneTimer = 0;
      schedulePruneChunkWindow(app, { source: READER_SCROLL_COAST_PRUNE_SOURCE });
    }, delay);
    return;
  }
  pruneChunkWindow(app, options);
}

export function pruneChunkWindow(app, options = {}) {
  if(app.readerPages?.ownsActiveSpreadPosition?.()){ensureVirtualState(app).pagePruneDeferred=true;return;}
  const chunks = Array.from(app.state.loadedChunks.keys()).sort((a,b) => a-b);
  const maxLoadedChunks=readerLoadedChunkLimit(app);
  if (chunks.length <= maxLoadedChunks) return;
  const v = ensureVirtualState(app);
  v.pagePruneDeferred=false;
  const reader = app.els.reader;
  const anchor = captureVirtualViewportAnchor(app);
  const anchorChunk = getVirtualAnchorChunk(anchor);
  const visible = anchorChunk || getVisibleChunk(app) || app.state.current?.chunk || chunks[0];
  const plan = buildReaderChunkPrunePlan(chunks, visible, maxLoadedChunks);
  const removedBeforeHeight = sumRemovedChunkHeightBeforeVisible({
    removed: plan.removed,
    visibleChunk: visible,
    getChunkHeight: chunk => getChunkBounds(app, chunk)?.height || 0
  });
  const appendPruneGate = resolveAppendPruneDeferral(app, {
    force: options.force === true,
    phase: 'chunk-window-prune-apply',
    loadedChunks: chunks.length,
    maxLoadedChunks,
    removedBeforeHeight
  });
  if (appendPruneGate?.defer) {
    recordScrollCoastPrune(app, {
      deferred: true,
      skipped: true,
      reason: appendPruneGate.reason,
      appendCorrectionGuardPass: appendPruneGate.pass,
      delayMs: appendPruneGate.delayMs,
      removed: plan.removed.slice(),
      removedBeforeHeight: Math.round(removedBeforeHeight),
      loadedChunks: chunks.length,
      maxLoadedChunks,
      source: options.source || READER_SCROLL_COAST_PRUNE_SOURCE
    });
    window.clearTimeout(v.scrollCoastPruneTimer || 0);
    v.scrollCoastPruneTimer = window.setTimeout(() => {
      v.scrollCoastPruneTimer = 0;
      schedulePruneChunkWindow(app, { source: READER_SCROLL_COAST_PRUNE_SOURCE });
    }, appendPruneGate.delayMs);
    return;
  }
  if (removedBeforeHeight > 0 && shouldFreezeNativeSettledScroll(app, { reason: 'chunk-window-prune-before-visible', anchorType: 'prune' })) {
    recordScrollCoastPrune(app, {
      deferred: true,
      skipped: true,
      reason: 'native scroll settle keeps scrollTop; before-visible prune postponed',
      removed: plan.removed.slice(),
      removedBeforeHeight: Math.round(removedBeforeHeight),
      loadedChunks: chunks.length,
      maxLoadedChunks,
      source: options.source || READER_SCROLL_COAST_PRUNE_SOURCE
    });
    return;
  }
  recordScrollCoastPrune(app, { deferred: false, removed: plan.removed.slice(), loadedChunks: chunks.length, maxLoadedChunks, source: options.source || READER_SCROLL_COAST_PRUNE_SOURCE, anchorChunk: anchorChunk || null });
  plan.removed.forEach(chunk => app.state.loadedChunks.delete(chunk));
  const coordinateEviction = pruneEstimatedCoordinateChunks(app, plan.removed);
  rebuildVirtualRows(app, 'prune', visible, { preserveAnchor: false, source: options.source || 'chunk-window-prune', prunedChunks: plan.removed.slice(), removedBeforeHeight, coordinateEviction });
  if (reader && (anchor || removedBeforeHeight > 0)) {
    restoreVirtualViewportAnchor(app, anchor, { fallbackDeltaPx: removedBeforeHeight, source: options.source || 'chunk-window-prune' });
  }
  app.api?.sweepComicImages?.();
}


function getVirtualAnchorChunk(anchor = null) {
  const rowId = String(anchor?.rowId || '');
  const match = rowId.match(/^(\d+):/);
  const chunk = match ? Number(match[1]) : 0;
  return Number.isFinite(chunk) && chunk > 0 ? chunk : 0;
}

export function limitChunkTextCache(app) {
  const keep = Array.from(app.state.loadedChunks.keys());
  const current = app.state.current?.chunk;
  if (current) keep.push(current);
  limitMapSize(app.state.chunkTextCache, MAX_CHUNK_TEXT_CACHE, keep);
}

export async function warmAdjacentChunks(app, loadChunk, options = {}) {
  const c = app.state.current;
  if (!c) return;
  const base = Number(options.centerChunk) || Number(c.chunk) || 1;
  const direction = options.direction || 'forward';
  if (app.readerPrefetch?.warm) {
    app.readerPrefetch.warm(base, { direction, radius: options.radius });
    return;
  }
  if (c.novel?.isComic===true || app.state.loadingChunks.size || typeof loadChunk !== 'function') return;
  const jobs = [];
  if (base < c.totalChunks) jobs.push(loadChunk(base + 1, 'append'));
  if (base > 1) jobs.push(loadChunk(base - 1, 'prepend'));
  if (!jobs.length) return;
  try { await Promise.allSettled(jobs); schedulePruneChunkWindow(app, { source: 'warm-adjacent' }); } catch {}
}
