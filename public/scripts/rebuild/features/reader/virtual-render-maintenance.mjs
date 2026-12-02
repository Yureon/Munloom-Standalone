export const READER_VIRTUAL_RENDER_MAINTENANCE_MODULE_PASS = 'v843-reader-virtual-render-maintenance-module-pass';
export const READER_SCROLL_SETTLE_COMPACTION_PASS = 'v288-reader-scroll-settle-compaction-pass';
export const READER_ACTIVE_RENDER_PATCH_PASS = 'v289-reader-active-render-window-patch-pass';
export const READER_IDLE_WORK_PASS = 'reader-idle-work-v1212';
export const READER_SETTLED_MEASURE_FLUSH_PASS = 'v377-reader-settled-measure-flush-pass';

export function createVirtualRenderMaintenance(options = {}) {
  const ensureVirtualState = options.ensureVirtualState;
  const resolveNativeScrollTransitionState = options.resolveNativeScrollTransitionState;
  const resolveNativeForwardSeamTransitLock = options.resolveNativeForwardSeamTransitLock;
  const recordSeamTransitMeasureDefer = options.recordSeamTransitMeasureDefer;
  const collectVirtualMeasureUpdates = options.collectVirtualMeasureUpdates;
  const markVirtualLayoutDirty = options.markVirtualLayoutDirty;
  const recalcVirtualLayout = options.recalcVirtualLayout;
  const resolveNativeForwardSeamRenderHold = options.resolveNativeForwardSeamRenderHold;
  const getPooledVirtualRow = options.getPooledVirtualRow;
  const syncVirtualSpacerHeights = options.syncVirtualSpacerHeights;
  const scheduleMeasure = options.scheduleMeasure;
  const renderVirtual = options.renderVirtual;
  const heightEpsilon = Math.max(0, Number(options.heightEpsilon) || 0);
  const settledMeasureFlushGraceMs = Math.max(0, Number(options.settledMeasureFlushGraceMs) || 0);
  const measureIdleGraceMs = Math.max(0, Number(options.measureIdleGraceMs) || 0);
  const activeRenderPatchMaxEdgeRows = Math.max(1, Number(options.activeRenderPatchMaxEdgeRows) || 1);
  const activeRenderIdleCompactGraceMs = Math.max(0, Number(options.activeRenderIdleCompactGraceMs) || 0);
  const nativeForwardSeamRenderHoldPass = String(options.nativeForwardSeamRenderHoldPass || '');

  for (const [name, fn] of Object.entries({
    ensureVirtualState,
    resolveNativeScrollTransitionState,
    resolveNativeForwardSeamTransitLock,
    recordSeamTransitMeasureDefer,
    collectVirtualMeasureUpdates,
    markVirtualLayoutDirty,
    recalcVirtualLayout,
    resolveNativeForwardSeamRenderHold,
    getPooledVirtualRow,
    syncVirtualSpacerHeights,
    scheduleMeasure,
    renderVirtual
  })) {
    if (typeof fn !== 'function') throw new TypeError(`${name} is required`);
  }

  function flushRenderedMeasureCacheForSettle(app, v, content, context = {}) {
    if (!content || !v || v.pendingScrollTarget) return { changed: false, reason: 'unavailable' };
    const now = Date.now();
    const state = resolveNativeScrollTransitionState(v, now);
    const force = context?.force === true;
    const seamTransitLock = resolveNativeForwardSeamTransitLock(v, { phase: context?.phase || 'measure-flush' }, now);
    if (!force && seamTransitLock.locked) {
      return recordSeamTransitMeasureDefer(v, {
        changed: false,
        reason: 'native forward seam transit defers visible measurement flush',
        phase: String(context?.phase || ''),
        active: state.active,
        appendWindow: state.appendWindow,
        recentUserScroll: state.recentUserScroll,
        settledForMs: state.settledForMs,
        seamTransitLock: true,
        seamTransitLockPass: seamTransitLock.pass || '',
        remainingMs: Math.round(Number(seamTransitLock.remainingMs) || 0),
        renderedStart: Number.isFinite(Number(v.renderedStart)) ? Number(v.renderedStart) : -1,
        renderedEnd: Number.isFinite(Number(v.renderedEnd)) ? Number(v.renderedEnd) : -1
      });
    }
    const shouldFlush = force || v.activeRenderWindowIdleCompacting || state.appendWindow || (state.userScrollSource && state.activeUntil > 0 && state.settledForMs !== null && state.settledForMs <= settledMeasureFlushGraceMs);
    if (!shouldFlush) return { changed: false, reason: 'outside settle window' };
    const updates = collectVirtualMeasureUpdates(app);
    let changed = false;
    if (updates instanceof Map && updates.size) {
      for (const [id, measured] of updates.entries()) {
        const old = v.measureCache.get(id);
        if (!Number.isFinite(old) || Math.abs(old - measured) > heightEpsilon) {
          v.measureCache.set(id, measured);
          changed = true;
        }
      }
      if (changed) {
        markVirtualLayoutDirty(v, 'settled-measure-flush');
        recalcVirtualLayout(app);
      }
    }
    const result = {
      pass: READER_SETTLED_MEASURE_FLUSH_PASS,
      changed,
      reason: changed ? 'visible rows measured before settle render' : 'visible measurements already current',
      updates: updates instanceof Map ? updates.size : 0,
      phase: String(context?.phase || ''),
      active: state.active,
      appendWindow: state.appendWindow,
      recentUserScroll: state.recentUserScroll,
      settledForMs: state.settledForMs,
      renderedStart: Number.isFinite(Number(v.renderedStart)) ? Number(v.renderedStart) : -1,
      renderedEnd: Number.isFinite(Number(v.renderedEnd)) ? Number(v.renderedEnd) : -1
    };
    v.settledMeasureFlushPass = READER_SETTLED_MEASURE_FLUSH_PASS;
    v.lastSettledMeasureFlush = { ...result, at: Date.now() };
    return result;
  }

  // One timer per passive task. Extend the deadline without repeatedly
  // cancelling/recreating its timer while scroll events are still arriving.
  const measureKey = 'measureIdleTimer';
  const compactKey = 'activeRenderWindowIdleTimer';
  const tasks = [measureKey, compactKey];
  const paused = v => v.idleWorkPaused === true || globalThis.document?.hidden === true;
  function cancelTimer(v, key) {
    if (v[key]) window.clearTimeout(v[key]);
    v[key] = 0;
    v[key+'ArmedAt'] = 0;
  }
  function runIdleTask(app,v,key) {
    if (key === measureKey) { scheduleMeasure(app); return; }
    v.activeRenderWindowIdleCompacting = true;
    try { renderVirtual(app, { force:false }); }
    finally { v.activeRenderWindowIdleCompacting = false; }
  }
  function armIdleTask(app,v,key) {
    const deadline = v[key+'Deadline'];
    if (!Number.isFinite(deadline) || !deadline || paused(v)) return;
    // Re-arm only after a whole grace interval of deadline drift. This
    // prevents periodic wakeups during sustained scrolling, while a final
    // early callback still waits for the precise trailing deadline.
    const grace = key === measureKey ? measureIdleGraceMs : activeRenderIdleCompactGraceMs;
    const drift = deadline - (Number(v[key+'ArmedAt']) || 0);
    if (v[key] && drift >= 0 && drift < Math.max(1,grace)) return;
    cancelTimer(v,key);
    v[key+'ArmedAt'] = deadline;
    const handle = window.setTimeout(() => {
      if (app.state.readerVirtual !== v || v[key] !== handle) return;
      v[key] = 0;
      v[key+'ArmedAt'] = 0;
      if (paused(v)) return; // resume only on a foreground lifecycle event
      if (Date.now() < v[key+'Deadline']) { armIdleTask(app,v,key); return; }
      v[key+'Deadline'] = 0;
      runIdleTask(app,v,key);
    }, Math.max(0,deadline-Date.now()));
    v[key] = handle;
  }
  function scheduleIdleTask(app,key,grace) {
    const v = ensureVirtualState(app);
    v[key+'Deadline'] = Math.max(Date.now(), Number(v.userScrollActiveUntil)||0) + grace;
    armIdleTask(app,v,key);
  }
  function scheduleIdleMeasure(app) {
    const v = ensureVirtualState(app);
    v.measureDeferralCount = (Number(v.measureDeferralCount) || 0) + 1;
    scheduleIdleTask(app,measureKey,measureIdleGraceMs);
  }
  function pauseIdleWork(app,{discard=false}={}) {
    const v=ensureVirtualState(app);
    v.idleWorkPaused=true;
    for (const key of tasks) {
      cancelTimer(v,key);
      if(discard)v[key+'Deadline']=0;
    }
  }
  function resumeIdleWork(app) {
    const v=ensureVirtualState(app);
    v.idleWorkPaused=false;
    v.idleWorkPass=READER_IDLE_WORK_PASS;
    for(const key of tasks)armIdleTask(app,v,key);
  }

  function recordActiveRenderPatch(v, payload = {}) {
    if (!v) return false;
    const applied = !!payload.applied;
    v.activeRenderPatchPass = READER_ACTIVE_RENDER_PATCH_PASS;
    v.lastActiveRenderPatch = {
      pass: READER_ACTIVE_RENDER_PATCH_PASS,
      ...payload,
      applied,
      at: Date.now()
    };
    return applied;
  }

  function patchActiveVirtualRenderWindow(app, v, content, range = {}) {
    const previousStart = Math.round(Number(range.previousStart));
    const previousEnd = Math.round(Number(range.previousEnd));
    const start = Math.round(Number(range.start));
    const end = Math.round(Number(range.end));
    if (!content || !Array.isArray(v?.rows)) return recordActiveRenderPatch(v, { applied: false, reason: 'unavailable' });
    if (previousStart < 0 || previousEnd <= previousStart || start < 0 || end <= start) {
      return recordActiveRenderPatch(v, { applied: false, reason: 'invalid range', previousStart, previousEnd, start, end });
    }
    const overlaps = start < previousEnd && end > previousStart;
    if (!overlaps) return recordActiveRenderPatch(v, { applied: false, reason: 'non-overlap', previousStart, previousEnd, start, end });
    const seamRenderHold = resolveNativeForwardSeamRenderHold(v, {
      phase: 'active-render-window-patch',
      anchorType: 'render-window',
      previousStart,
      previousEnd,
      requestedStart: start,
      requestedEnd: end,
      rowCount: Array.isArray(v.rows) ? v.rows.length : 0
    });
    if (seamRenderHold.locked && start > previousStart) {
      return recordActiveRenderPatch(v, {
        applied: false,
        reason: 'native forward seam render hold blocks front row removal during inertia',
        previousStart,
        previousEnd,
        start,
        end,
        seamRenderHoldPass: seamRenderHold.pass || '',
        seamRenderHoldReason: seamRenderHold.reason || ''
      });
    }
    const frontAdds = Math.max(0, previousStart - start);
    const backAdds = Math.max(0, end - previousEnd);
    const frontRemoves = Math.max(0, start - previousStart);
    const backRemoves = Math.max(0, previousEnd - end);
    const edgeWork = frontAdds + backAdds + frontRemoves + backRemoves;
    if (edgeWork > activeRenderPatchMaxEdgeRows) {
      return recordActiveRenderPatch(v, { applied: false, reason: 'edge work too large', previousStart, previousEnd, start, end, edgeWork });
    }
    const top = content.querySelector?.('.reader-virtual-top') || null;
    const bottom = content.querySelector?.('.reader-virtual-bottom') || null;
    if (!top || !bottom || top.parentNode !== content || bottom.parentNode !== content) {
      return recordActiveRenderPatch(v, { applied: false, reason: 'spacers missing', previousStart, previousEnd, start, end });
    }
    const currentRows = () => Array.from(content.children || []).filter(node => node?.classList?.contains('reader-vrow'));
    const initialDomRows = currentRows().length;
    if (initialDomRows !== Math.max(0, previousEnd - previousStart)) {
      return recordActiveRenderPatch(v, { applied: false, reason: 'row count mismatch', previousStart, previousEnd, start, end, domRows: initialDomRows });
    }

    for (let i = 0; i < frontRemoves; i += 1) {
      const first = currentRows()[0];
      if (first) first.remove();
    }
    for (let i = 0; i < backRemoves; i += 1) {
      const rows = currentRows();
      const last = rows[rows.length - 1];
      if (last) last.remove();
    }
    if (frontAdds) {
      const fragment = document.createDocumentFragment();
      for (let i = start; i < previousStart; i += 1) fragment.append(getPooledVirtualRow(app, v.rows[i]));
      content.insertBefore(fragment, currentRows()[0] || bottom);
    }
    if (backAdds) {
      const fragment = document.createDocumentFragment();
      for (let i = previousEnd; i < end; i += 1) fragment.append(getPooledVirtualRow(app, v.rows[i]));
      content.insertBefore(fragment, bottom);
    }
    if (!seamRenderHold.locked) {
      top.style.height = `${Math.max(0, Math.round(Number(range.topHeight) || 0))}px`;
    }
    const nextBottomHeight = seamRenderHold.locked
      ? Math.max(Math.round(parseFloat(String(bottom.style.height || '0')) || 0), Math.round(Number(range.bottomHeight) || 0))
      : Math.max(0, Math.round(Number(range.bottomHeight) || 0));
    bottom.style.height = `${Math.max(0, nextBottomHeight)}px`;
    if (app.els.chunkLoading && app.els.chunkLoading.parentNode !== content) content.append(app.els.chunkLoading);
    return recordActiveRenderPatch(v, {
      applied: true,
      reason: 'active overlap patch',
      previousStart,
      previousEnd,
      start,
      end,
      frontAdds,
      backAdds,
      frontRemoves,
      backRemoves,
      edgeWork,
      rows: Math.max(0, end - start),
      seamRenderHoldPass: seamRenderHold?.pass || '',
      seamRenderHold: !!seamRenderHold?.locked,
      seamRenderHoldReason: seamRenderHold?.reason || ''
    });
  }

  function recordScrollSettleCompaction(v, payload = {}) {
    if (!v) return;
    v.scrollSettleCompactionPass = READER_SCROLL_SETTLE_COMPACTION_PASS;
    v.lastScrollSettleCompaction = {
      pass: READER_SCROLL_SETTLE_COMPACTION_PASS,
      ...payload,
      at: Date.now()
    };
  }

  function syncRenderedVirtualSpacers(app, v, content) {
    const topHeight = v.renderedStart >= 0 ? v.prefix[v.renderedStart] || 0 : 0;
    const bottomHeight = v.renderedEnd >= 0 ? Math.max(0, v.totalHeight - (v.prefix[v.renderedEnd] || 0)) : 0;
    const seamRenderHold = resolveNativeForwardSeamRenderHold(v, {
      phase: 'spacer-sync-rendered-window',
      anchorType: 'render-window',
      previousStart: v.renderedStart,
      previousEnd: v.renderedEnd,
      requestedStart: v.renderedStart,
      requestedEnd: v.renderedEnd,
      rowCount: Array.isArray(v.rows) ? v.rows.length : 0
    });
    let result = null;
    if (seamRenderHold.locked) {
      const bottom = content?.querySelector?.('.reader-virtual-bottom') || null;
      const currentBottom = Math.max(0, Math.round(parseFloat(String(bottom?.style?.height || '0')) || 0));
      const nextBottom = `${Math.max(currentBottom, Math.round(bottomHeight))}px`;
      const bottomChanged = !!bottom && bottom.style.height !== nextBottom;
      if (bottomChanged) bottom.style.height = nextBottom;
      result = {
        changed: bottomChanged,
        topChanged: false,
        bottomChanged,
        pass: nativeForwardSeamRenderHoldPass,
        reason: 'native forward seam render hold preserves top spacer and grows bottom spacer only',
        seamRenderHold: true,
        currentBottom,
        bottomHeight: Math.round(bottomHeight)
      };
    } else {
      result = syncVirtualSpacerHeights(content, { topHeight, bottomHeight });
    }
    if (result.changed) {
      v.lastRenderReuse = {
        ...(v.lastRenderReuse || {}),
        spacerSync: result,
        topHeight: Math.round(topHeight),
        bottomHeight: Math.round(bottomHeight)
      };
    }
    return result;
  }

  function scheduleActiveRenderWindowIdleCompaction(app) {
    scheduleIdleTask(app,compactKey,activeRenderIdleCompactGraceMs);
  }

  return {
    flushRenderedMeasureCacheForSettle,
    scheduleIdleMeasure,
    pauseIdleWork,
    resumeIdleWork,
    patchActiveVirtualRenderWindow,
    recordActiveRenderPatch,
    recordScrollSettleCompaction,
    syncRenderedVirtualSpacers,
    scheduleActiveRenderWindowIdleCompaction
  };
}
