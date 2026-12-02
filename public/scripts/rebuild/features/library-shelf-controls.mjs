import {installLibraryCardSize} from './library-card-size.mjs';
import {installLocalLibraryTab} from './library-local-tab.mjs';
import {installLibrarySmartShelves} from './library-smart-shelves.mjs';
import {syncLibraryTitleJump} from './library-title-jump.mjs';
import {loadLocal, saveLocalIfChanged} from '../core/storage.mjs';
import {syncLibraryHeaderLock} from './library-header-scroll-state.mjs';
export function installLibraryShelfControlsCore(app, on, deps, { LIBRARY_SHELF_AUTOLOAD_COOLDOWN_MS, LIBRARY_SHELF_AUTOLOAD_MAX_CHAIN_PAGES, activateMobileSheetState, applyLibraryHeaderCompactState, applyLibraryShelfLocalRemoval, captureShelfScrollView, clearLibraryBulkSelectionState, createLibraryHeaderScrollState, getLibraryShelfNextLoadDistance, getLibraryShelfPreviousLoadDistance, installLibraryShelfFilterControls, installLibraryShuffle, installLibraryTitleJump, normalizeLibraryShelfFilters, persistLibraryUi, restoreShelfScrollView, syncLibraryShelfChromeRuntime, syncLibraryShelfFilterUi, validDensity, validScope, validSort }) {
  const lockKey = 'libraryHeaderLockedCompact';
  const savedLock = loadLocal(lockKey, null);
  app.state.libraryHeaderLockedCompact = typeof savedLock === 'boolean' ? savedLock : null;
  const headerLock = document.getElementById('library-header-lock');
  on(headerLock, 'click', () => {
    const list = app.els.novelList;
    const compact = document.body.classList.contains('library-header-compact');
    const view = app.state.libraryViewMode === 'shelf' && !app.state.libraryLocalOpen && compact && list.scrollTop > 28
      ? captureShelfScrollView(list) : null;
    app.state.libraryHeaderLockedCompact = app.state.libraryHeaderLockedCompact == null
      ? compact
      : null;
    saveLocalIfChanged(lockKey, app.state.libraryHeaderLockedCompact);
    syncLibraryHeaderLock(app);
    if (view) {
      restoreShelfScrollView(list, view, { preferAnchor:true });
      libraryShelfLastObservedScrollTop = Number(list.scrollTop) || 0;
      headerScrollState.sync(libraryShelfLastObservedScrollTop);
    }
    if (app.state.libraryViewMode === 'shelf') {
      if (app.state.libraryLocalOpen) revealCompactHeader();
      else updateCompactHeader();
    }
  });

  installLibraryCardSize(app,on);
  installLibraryTitleJump(app, on, deps);
  installLibraryShuffle(app, on, deps);
  const localTab=installLocalLibraryTab(app,on,()=>{
    syncLibraryTitleJump(app);
    headerScrollState.sync(app.els.novelList?.scrollTop);
    updateShelfVisibility();
  });
  const switchView = mode => deps.switchView?.(app, mode);
  const viewTabs = [app.els.libraryViewShelf, app.els.libraryViewFiles, app.els.libraryViewExplorer].filter(Boolean);
  const scopeList = app.els.libraryScopeTabs;
  const smartShelves = app.librarySmartShelves = installLibrarySmartShelves(app, on, {
    loadShelfPage:deps.loadShelfPage, syncChrome:syncLibraryShelfChromeRuntime
  });
  const activateScope = button => {
    if (app.state.libraryBulkSelectionBusy) return;
    if (button.dataset.smartShelfId) return smartShelves?.openShelf(button.dataset.smartShelfId);
    if (button.dataset.libraryScope === 'local') return app.state.libraryViewMode === 'shelf' ? localTab.open() : undefined;
    const wasSmart = smartShelves?.clearActive();
    localTab.close();
    if (wasSmart && button.dataset.libraryScope === 'all' && app.state.libraryShelfScope === 'all') syncLibraryShelfChromeRuntime(app);
    return deps.setScope?.(app, button.dataset.libraryScope);
  };
  const disposeFilters = installLibraryShelfFilterControls(app, on, { loadShelfPage:deps.loadShelfPage, syncShelfChrome:syncLibraryShelfChromeRuntime });

  const isMobileViewSheet = () => document.body?.dataset?.clientProfile === 'mobile' || window.matchMedia?.('(max-width: 640px)')?.matches === true || Number(window.innerWidth) <= 640;
  const sortSelect = app?.els?.librarySortSelect || document.getElementById('library-sort-select');
  if (sortSelect) {
    sortSelect.value = validSort(app.state.libraryShelfSort, app.state.libraryShelfScope);
    on(sortSelect, 'change', () => {
      if (app.state.libraryBulkSelectionBusy && app.state.libraryBulkSelectionMode) return;
      const nextSort = validSort(sortSelect.value, app.state.libraryShelfScope);
      if (nextSort === app.state.libraryShelfSort) { sortSelect.value = nextSort; return; }
      app.state.libraryNavigationPersistedUi = null;
      clearLibraryBulkSelectionState(app, { reason:'shelf-sort-change' });
      app.state.libraryShelfSort = nextSort;
      persistLibraryUi(app.state);
      syncLibraryShelfChromeRuntime(app);
      void deps.loadShelfPage?.(app, { reset:true, source:'shelf-sort-change' });
    });
  }

  const densitySelect = app?.els?.libraryDensitySelect || document.getElementById('library-density-select');
  if (densitySelect) {
    densitySelect.value = validDensity(app.state.libraryShelfDensity);
    densitySelect.disabled = false;
    on(densitySelect, 'change', () => {
      const nextDensity = validDensity(densitySelect.value);
      if (nextDensity === app.state.libraryShelfDensity) return;
      app.state.libraryShelfDensity = nextDensity;
      persistLibraryUi(app.state);
      syncLibraryShelfChromeRuntime(app);
    });
  }

  on(app.els.libraryDisplayPopover, 'toggle', () => {
    const open = !!app.els.libraryDisplayPopover?.open;
    document.body?.classList.toggle('library-display-open', open);
    if (!open) {
      app.state.libraryDisplayMobileSheetDeactivate?.();
      app.state.libraryDisplayMobileSheetDeactivate = null;
      return;
    }
    if (app.els.libraryFilterPopover?.open) app.els.libraryFilterPopover.open = false;
    if (sortSelect) sortSelect.value = validSort(app.state.libraryShelfSort, app.state.libraryShelfScope);
    if (densitySelect) densitySelect.value = validDensity(app.state.libraryShelfDensity);
    if (isMobileViewSheet()) {
      app.state.libraryDisplayMobileSheetDeactivate?.();
      app.state.libraryDisplayMobileSheetDeactivate = activateMobileSheetState({
        dialog:app.els.libraryDisplayPopover.querySelector?.('.library-display-panel'),
        trigger:app.els.libraryDisplayTrigger,
        onRequestClose:() => { if (app.els.libraryDisplayPopover) app.els.libraryDisplayPopover.open = false; },
        className:'library-display-sheet-backdrop',
        backdropHost:app.els.libraryDisplayPopover
      });
    }
  });

  const installTabKeys = (tabs, activate) => {
    tabs.forEach((button, index) => on(button, 'keydown', event => {
      let nextIndex = -1;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;
      if (nextIndex < 0) return;
      event.preventDefault();
      const next = tabs[nextIndex];
      next?.focus?.();
      return activate(next);
    }));
  };
  on(app.els.libraryViewShelf, 'click', () => switchView('shelf'));
  on(app.els.libraryViewFiles, 'click', () => switchView('files'));
  on(app.els.libraryViewExplorer, 'click', () => switchView('explorer'));
  on(scopeList, 'click', event => {
    const button = event.target.closest?.('button[role="tab"]');
    if (button && scopeList.contains(button)) return activateScope(button);
  });
  on(scopeList, 'keydown', event => {
    const tabs = [...scopeList.querySelectorAll('button[role="tab"]:not([hidden])')];
    const index = tabs.indexOf(event.target);
    if (index < 0) return;
    const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1)
      : offset ? tabs[(index + offset + tabs.length) % tabs.length] : null;
    if (!next || next === event.target) return;
    event.preventDefault();
    next.focus();
    return activateScope(next);
  });
  installTabKeys(viewTabs, button => switchView(button?.dataset?.libraryView || 'shelf'));
  if(new URL(globalThis.location?.href||'http://local.invalid').searchParams.get('local')==='1')queueMicrotask(async()=>{if(app.state.libraryViewMode!=='shelf')await switchView('shelf');await localTab.open();});
  on(app.els.novelList, 'click', ev => {
    const target = ev.target instanceof Element ? ev.target : null;
    const action = target?.closest?.('[data-library-shelf-action]');
    if (!action || !app.els.novelList.contains(action)) return;
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation?.();
    const kind = String(action.dataset.libraryShelfAction || '');
    if (kind === 'load-more') return deps.loadShelfPage?.(app, { reset:false, source:'manual-load-more' });
    if (kind === 'load-previous') return deps.loadShelfPage?.(app, { reset:false, prepend:true, source:'manual-previous' });
    if (kind === 'retry' || kind === 'restart') {
      if (!app.state.libraryAdultPreferenceReady && typeof app.library?.load === 'function') return app.library.load({source:'shelf-retry-preference'});
      return deps.loadShelfPage?.(app, { reset:true });
    }
    if (kind === 'clear-search') {
      app.state.libraryFilter = '';
      if (app.els.search) app.els.search.value = '';
      persistLibraryUi(app.state);
      return deps.loadShelfPage?.(app, { reset:true, source:'empty-clear-search' });
    }
    if (kind === 'clear-filters') {
      app.state.libraryShelfFilters = normalizeLibraryShelfFilters({});
      persistLibraryUi(app.state);
      syncLibraryShelfFilterUi(app);
      return deps.loadShelfPage?.(app, { reset:true, source:'empty-clear-filters' });
    }
    if (kind === 'show-all') {
      app.state.libraryFilter = '';
      app.state.libraryShelfFilters = normalizeLibraryShelfFilters({});
      app.state.libraryShelfScope = 'all';
      if (app.els.search) app.els.search.value = '';
      persistLibraryUi(app.state);
      deps.syncLibraryChrome?.(app);
      syncLibraryShelfFilterUi(app);
      return deps.loadShelfPage?.(app, { reset:true, source:'empty-show-all' });
    }
    if (kind === 'scope-remove') {
      const scope = validScope(action.dataset.libraryShelfScope || app.state.libraryShelfScope);
      const novelId = String(action.dataset.novelId || '');
      const result = scope === 'favorites' ? deps.toggleFavorite?.(app, novelId, { render:false, remove:true }) : deps.removeRecent?.(app, novelId);
      if (result?.changed) {
        const countKey = scope === 'favorites' ? 'favorites' : 'recent';
        applyLibraryShelfLocalRemoval(app.state, novelId, countKey);
        deps.syncLibraryChrome?.(app);
        deps.renderLibrary?.(app, { source:`${scope}-scope-remove`, followActive:false });
      }
      return result;
    }
    if (kind === 'favorite') {
      const result = deps.toggleFavorite?.(app, action.dataset.novelId || '', { remove:app.state.libraryShelfScope === 'favorites' });
      if (app.state.libraryShelfScope === 'favorites' && result?.changed && !result.isFavorite) {
        applyLibraryShelfLocalRemoval(app.state, String(result.novelId || ''), 'favorites');
        deps.syncLibraryChrome?.(app);
        deps.renderLibrary?.(app, { source:'favorite-scope-remove', followActive:false });
      }
    }
  }, { capture:true });
  on(app.els.novelList, 'keydown', ev => {
    const target = ev.target instanceof Element ? ev.target : null;
    const card = target?.closest?.('.library-shelf-card');
    if (!card || !app.els.novelList.contains(card) || target.closest('button,a,input,select,textarea')) return;
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      return deps.openNovelFromElement?.(app, card);
    }
  });
  const headerScrollState = createLibraryHeaderScrollState({
    getLockedCompact:() => app.state.libraryHeaderLockedCompact,
    initialTop:Number(app.els.novelList?.scrollTop) || 0,
    initialCompact:document.body?.classList.contains('library-header-compact') === true
  });
  const shelfHeader = document.querySelector('.sb-header');
  let libraryHeaderMotionTimer = 0;
  const syncShelfHeaderViewport = (observedHeight = shelfHeader?.getBoundingClientRect().height) => {
    if (!document.body?.classList.contains('library-shelf-mode')) return;
    const height = Math.ceil(observedHeight || 0);
    if (height <= 0) return;
    const style = document.body.style;
    const value = `${height}px`;
    if (style.getPropertyValue('--library-shelf-header-visible-height') !== value) {
      style.setProperty('--library-shelf-header-visible-height', value);
    }
  };
  const syncShelfHeaderGeometry = () => {
    const body = document.body;
    if (!body?.classList.contains('library-shelf-mode') || body.classList.contains('library-header-transitioning')) return;
    const compact = body.classList.contains('library-header-compact');
    const header = shelfHeader;
    if (compact) {
      // Measure the full command row even after restoring an already compact
      // shelf. Both class changes happen before paint; the final live inset is restored.
      body.classList.add('library-header-measuring');
      body.classList.remove('library-header-compact');
      measureShelfHeaderRows();
    }
    const height = Math.ceil(header?.getBoundingClientRect().height || 0);
    if (compact) {
      body.classList.add('library-header-compact');
      // Commit the restored geometry before enabling transitions again.
      if (header) void header.offsetHeight;
      body.classList.remove('library-header-measuring');
    }
    if (height <= 0) return;
    const list = app.els.novelList;
    const previousHeight = Number.parseFloat(body.style.getPropertyValue('--library-shelf-header-height')) || 0;
    const view = previousHeight > 0 && Math.abs(height - previousHeight) >= 1 && Number(list?.scrollTop) > previousHeight
      ? captureShelfScrollView(list) : null;
    const previousTop = view ? list.getBoundingClientRect().top : 0;
    if (height !== previousHeight) body.style.setProperty('--library-shelf-header-height', `${height}px`);
    syncShelfHeaderViewport(compact ? undefined : height);
    if (view) {
      // Preserve the screen position when a genuine header resize moves the
      // viewport. Collapse/expand already cancels via the inverse CSS inset.
      const topDelta = previousTop - list.getBoundingClientRect().top;
      view.anchorOffset += topDelta;
      view.fallbackAnchorOffset += topDelta;
      restoreShelfScrollView(list, view, { preferAnchor:true });
      libraryShelfLastObservedScrollTop = Number(list.scrollTop) || 0;
      headerScrollState.sync(libraryShelfLastObservedScrollTop);
    }
    // Retain the established fold threshold and input hysteresis.
    headerScrollState.setCompactTop(height + 24);
  };
  const measureShelfHeaderRows = () => {
    const header = shelfHeader;
    if (!header || !document.body?.classList.contains('library-shelf-mode')) return;
    const rows = [
      ['.sb-header-row', '--library-heading-height'],
      ['#library-active-filters:not([hidden])', '--library-chips-height'],
      ['.library-shelf-status-row', '--library-status-height']
    ].map(([selector, variable]) => [variable, header.querySelector(selector)?.getBoundingClientRect().height || 0]);
    for (const [variable, height] of rows) {
      if (height > 0 && header.style.getPropertyValue(variable) !== `${height}px`) {
        header.style.setProperty(variable, `${height}px`);
      }
    }
  };
  const applyShelfHeaderState = result => {
    const body = document.body;
    if (app.state.libraryViewMode !== 'shelf') return;
    if (body?.classList.contains('library-shelf-mode') && body.classList.contains('library-header-compact') !== result.compact) {
      if (!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
        const startingCollapse = result.compact && !body.classList.contains('library-header-transitioning');
        if (startingCollapse) measureShelfHeaderRows();
        body.classList.add('library-header-transitioning');
        // Commit the measured heading height before transitioning it to zero.
        if (startingCollapse && shelfHeader) void shelfHeader.offsetHeight;
        clearTimeout(libraryHeaderMotionTimer);
        libraryHeaderMotionTimer = window.setTimeout(() => {
          body.classList.remove('library-header-transitioning');
          syncShelfHeaderGeometry();
        }, 320);
      }
    }
    applyLibraryHeaderCompactState(body, result);
  };
  const updateCompactHeader = () => {
    const top = Number(app.els.novelList?.scrollTop) || 0;
    const active = document.activeElement;
    const headerFocused = active !== headerLock && !scopeList?.contains(active) && shelfHeader?.contains(active) &&
      active?.matches?.(':focus-visible,input,select,textarea');
    if ((app.state.libraryBulkSelectionMode && app.state.libraryViewMode === 'shelf') || app.els.libraryFilterPopover?.open || app.els.libraryDisplayPopover?.open || headerFocused) {
      applyShelfHeaderState(headerScrollState.compact ? headerScrollState.reveal(top) : headerScrollState.sync(top));
      return;
    }
    const result = headerScrollState.update(top);
    applyShelfHeaderState(result);
  };
  const markAutoLoadUserActivity = () => {
    const serial = Math.max(0, Number(app.state.libraryShelfAutoLoadActivitySerial) || 0) + 1;
    app.state.libraryShelfAutoLoadActivitySerial = serial;
    app.state.libraryShelfAutoLoadChainSerial = serial;
    app.state.libraryShelfAutoLoadChainCount = 0;
    return serial;
  };
  let shelfPaused = false;
  let resumeAutoLoad = null;
  const shelfActive = () => !shelfPaused && !document.hidden && !app.state.libraryLocalOpen && app.state.libraryViewMode === 'shelf';
  const clearAutoLoadTimer = () => {
    clearTimeout(app.state.libraryShelfAutoLoadTimer || 0);
    app.state.libraryShelfAutoLoadTimer = 0;
  };
  const autoLoadCooldownReady = callback => {
    const now = Date.now();
    const notBefore = Math.max(0, Number(app.state.libraryShelfAutoLoadNotBefore) || 0);
    if (now >= notBefore) return true;
    clearAutoLoadTimer();
    const requestSerial = app.state.libraryShelfRequestSerial;
    const run = () => {
      if (app.state.libraryShelfRequestSerial === requestSerial) callback();
    };
    resumeAutoLoad = run;
    app.state.libraryShelfAutoLoadTimer = window.setTimeout(() => {
      app.state.libraryShelfAutoLoadTimer = 0;
      resumeAutoLoad = null;
      run();
    }, Math.max(40, notBefore - now));
    return false;
  };
  const releaseAutoLoadGate = (direction, activitySerial) => {
    const key = direction === 'previous' ? 'libraryShelfAutoLoadLastPreviousActivitySerial' : 'libraryShelfAutoLoadLastRequestActivitySerial';
    if (Math.max(0, Number(app.state[key]) || 0) === activitySerial) app.state[key] = Math.max(0, activitySerial - 1);
    if (direction === 'next' && Math.max(0, Number(app.state.libraryShelfAutoLoadChainSerial) || 0) === activitySerial) {
      app.state.libraryShelfAutoLoadChainCount = Math.max(0, Number(app.state.libraryShelfAutoLoadChainCount) - 1);
    }
  };
  const maybeAutoLoadPrevious = (source = 'scroll', options = {}) => {
    if (!shelfActive() || app.state.libraryShelfLoading) return false;
    if (Math.max(0, Number(app.state.libraryShelfDroppedCount) || 0) <= 0) return false;
    let activitySerial = Math.max(0, Number(app.state.libraryShelfAutoLoadActivitySerial) || 0);
    const lastRequestActivitySerial = Math.max(0, Number(app.state.libraryShelfAutoLoadLastPreviousActivitySerial) || 0);
    if (options?.ignoreActivityGate === true && activitySerial <= lastRequestActivitySerial) {
      activitySerial = lastRequestActivitySerial + 1;
      app.state.libraryShelfAutoLoadActivitySerial = activitySerial;
    }
    if (activitySerial <= lastRequestActivitySerial) return false;
    const box = app.els.novelList;
    if (!box) return false;
    const threshold = Math.max(280, Math.round(box.clientHeight * 0.48));
    const remaining = getLibraryShelfPreviousLoadDistance(box);
    if (remaining > threshold) return false;
    if (!autoLoadCooldownReady(() => maybeAutoLoadPrevious(`${source}-cooldown`, options))) return false;
    const now = Date.now();
    app.state.libraryShelfAutoLoadLastPreviousActivitySerial = activitySerial;
    app.state.libraryShelfAutoLoadNotBefore = now + LIBRARY_SHELF_AUTOLOAD_COOLDOWN_MS;
    Promise.resolve(deps.loadShelfPage?.(app, { reset:false, prepend:true, source:`auto-previous-${source}` }))
      .then(result => { if (result?.loaded === false && !['start','end','busy','superseded','snapshot-updating'].includes(String(result?.reason || ''))) releaseAutoLoadGate('previous', activitySerial); })
      .catch(() => releaseAutoLoadGate('previous', activitySerial));
    return true;
  };
  const maybeAutoLoadNext = (source = 'scroll', options = {}) => {
    if (!shelfActive() || !app.state.libraryShelfNextCursor || app.state.libraryShelfLoading) return false;
    let activitySerial = Math.max(0, Number(app.state.libraryShelfAutoLoadActivitySerial) || 0);
    const lastRequestActivitySerial = Math.max(0, Number(app.state.libraryShelfAutoLoadLastRequestActivitySerial) || 0);
    if (options.ignoreActivityGate === true && activitySerial <= lastRequestActivitySerial) {
      activitySerial = lastRequestActivitySerial + 1;
      app.state.libraryShelfAutoLoadActivitySerial = activitySerial;
    }
    const chainSerial = Math.max(0, Number(app.state.libraryShelfAutoLoadChainSerial) || 0);
    const chainCount = Math.max(0, Number(app.state.libraryShelfAutoLoadChainCount) || 0);
    const mayReuseActivity = options.allowSameActivity === true
      && activitySerial === lastRequestActivitySerial
      && chainSerial === activitySerial
      && chainCount < LIBRARY_SHELF_AUTOLOAD_MAX_CHAIN_PAGES;
    if (activitySerial <= lastRequestActivitySerial && !mayReuseActivity) return false;
    const box = app.els.novelList;
    if (!box) return false;
    const remaining = getLibraryShelfNextLoadDistance(box);
    const threshold = Math.max(420, Math.round(box.clientHeight * 0.72));
    if (remaining > threshold) return false;
    if (!autoLoadCooldownReady(() => maybeAutoLoadNext(`${source}-cooldown`, options))) return false;
    const now = Date.now();
    if (chainSerial !== activitySerial) {
      app.state.libraryShelfAutoLoadChainSerial = activitySerial;
      app.state.libraryShelfAutoLoadChainCount = 0;
    }
    app.state.libraryShelfAutoLoadChainCount = Math.max(0, Number(app.state.libraryShelfAutoLoadChainCount) || 0) + 1;
    app.state.libraryShelfAutoLoadLastRequestActivitySerial = activitySerial;
    app.state.libraryShelfAutoLoadNotBefore = now + LIBRARY_SHELF_AUTOLOAD_COOLDOWN_MS;
    Promise.resolve(deps.loadShelfPage?.(app, { reset:false, source:`auto-next-${source}` }))
      .then(result => { if (result?.loaded === false && !['end','busy','superseded','snapshot-updating'].includes(String(result?.reason || ''))) releaseAutoLoadGate('next', activitySerial); })
      .catch(() => releaseAutoLoadGate('next', activitySerial));
    return true;
  };
  let boundaryRoot, previousBoundary, nextBoundary;
  const disconnectShelfBoundaryObserver = () => {
    try { app.state.libraryShelfBoundaryObserver?.disconnect?.(); } catch {}
    app.state.libraryShelfBoundaryObserver = null;
    boundaryRoot = previousBoundary = nextBoundary = null;
  };
  const refreshShelfBoundaryObserver = () => {
    const root = app.els.novelList;
    if (!shelfActive() || typeof IntersectionObserver !== 'function' || !root) {
      disconnectShelfBoundaryObserver();
      return false;
    }
    const previous = root.querySelector?.('.library-shelf-previous-loader');
    const next = root.querySelector?.('.library-shelf-auto-loader');
    if (!previous && !next) { disconnectShelfBoundaryObserver(); return false; }
    const existing = app.state.libraryShelfBoundaryObserver;
    if (existing && root === boundaryRoot) {
      if (previousBoundary !== previous) {
        if (previousBoundary) existing.unobserve(previousBoundary);
        if (previous) existing.observe(previous);
        previousBoundary = previous;
      }
      if (nextBoundary !== next) {
        if (nextBoundary) existing.unobserve(nextBoundary);
        if (next) existing.observe(next);
        nextBoundary = next;
      }
      return true;
    }
    disconnectShelfBoundaryObserver();
    const observer = new IntersectionObserver(entries => {
      if (app.state.libraryShelfBoundaryObserver !== observer) return;
      for (const entry of entries || []) {
        if (!entry?.isIntersecting) continue;
        const target = entry.target;
        if (target === previousBoundary) {
          maybeAutoLoadPrevious('boundary-observer');
        } else if (target === nextBoundary) {
          maybeAutoLoadNext('boundary-observer', { allowSameActivity:true });
        }
      }
    }, { root, rootMargin:'1000px 0px 1000px 0px', threshold:0.01 });
    boundaryRoot = root;
    previousBoundary = previous;
    nextBoundary = next;
    if (previous) observer.observe(previous);
    if (next) observer.observe(next);
    app.state.libraryShelfBoundaryObserver = observer;
    return true;
  };
  const updateShelfVisibility = () => {
    if (!shelfActive()) {
      clearAutoLoadTimer();
      cancelShelfScrollWork();
      disconnectShelfBoundaryObserver();
      return;
    }
    refreshShelfBoundaryObserver();
    if (resumeAutoLoad && !app.state.libraryShelfAutoLoadTimer) {
      const resume = resumeAutoLoad;
      resumeAutoLoad = null;
      resume();
    }
  };
  on(document,'visibilitychange',updateShelfVisibility);
  on(window,'pagehide',() => { shelfPaused = true; updateShelfVisibility(); });
  on(window,'pageshow',() => { if (shelfPaused) { shelfPaused = false; updateShelfVisibility(); } });


  let libraryShelfScrollRaf = 0;
  const useAnimationFrame = typeof window.requestAnimationFrame === 'function';
  const cancelShelfScrollWork = () => {
    if (!libraryShelfScrollRaf) return;
    if (useAnimationFrame) window.cancelAnimationFrame(libraryShelfScrollRaf);
    else window.clearTimeout(libraryShelfScrollRaf);
    libraryShelfScrollRaf = 0;
  };
  let libraryShelfLastObservedScrollTop = Number(app.els.novelList?.scrollTop) || 0;
  const revealCompactHeader = () => {
    applyShelfHeaderState(headerScrollState.reveal(Number(app.els.novelList?.scrollTop) || 0));
  };
  for (const popover of [app.els.libraryFilterPopover, app.els.libraryDisplayPopover]) {
    on(popover, 'toggle', () => { if (popover.open) revealCompactHeader(); });
  }
  on(shelfHeader, 'focusin', event => {
    if (event.target !== headerLock && !scopeList?.contains(event.target)) revealCompactHeader();
  });
  const scheduleShelfScrollWork = () => {
    if (!shelfActive() || libraryShelfScrollRaf) return;
    const schedule = useAnimationFrame
      ? window.requestAnimationFrame.bind(window)
      : callback => window.setTimeout(callback, 0);
    libraryShelfScrollRaf = schedule(() => {
      libraryShelfScrollRaf = 0;
      if (!shelfActive()) return;
      updateCompactHeader();
      if (!maybeAutoLoadPrevious('scroll')) maybeAutoLoadNext('scroll');
    });
  };
  on(app.els.novelList, 'wheel', () => {
    if (!shelfActive()) return;
    markAutoLoadUserActivity();
    scheduleShelfScrollWork();
  }, { passive:true });
  on(app.els.novelList, 'touchmove', () => {
    if (!shelfActive()) return;
    markAutoLoadUserActivity();
    scheduleShelfScrollWork();
  }, { passive:true });
  on(app.els.novelList, 'pointerdown', () => {
    if (shelfActive()) markAutoLoadUserActivity();
  }, { passive:true });
  on(app.els.novelList, 'keydown', event => {
    if (!shelfActive()) return;
    if (['ArrowDown','PageDown','End',' ','ArrowUp','PageUp','Home'].includes(event.key)) {
      markAutoLoadUserActivity();
      scheduleShelfScrollWork();
    }
    if (event.key === 'Home') revealCompactHeader();
  });
  on(app.els.novelList, 'scroll', () => {
    if (!shelfActive()) return;
    const nextTop = Number(app.els.novelList?.scrollTop) || 0;
    if (Math.abs(nextTop - libraryShelfLastObservedScrollTop) > 0.5) {
      libraryShelfLastObservedScrollTop = nextTop;
      // Scroll itself is a real paging signal. This covers scrollbar dragging,
      // inertial scrolling and accessibility scrolling where wheel/touch/key
      // events are absent. Render-time programmatic restores synchronize the
      // observed position below before their trailing scroll event is handled.
      markAutoLoadUserActivity();
    }
    scheduleShelfScrollWork();
  }, { passive:true });
  on(app.els.novelList, 'library-shelf-rendered', event => {
    refreshShelfBoundaryObserver();
    const top = Number(app.els.novelList?.scrollTop) || 0;
    libraryShelfLastObservedScrollTop = top;
    // Restoring a card window can change scrollTop without user input. Absorb
    // that change so it cannot masquerade as a gesture in the next animation frame.
    const result = top <= 28 ? headerScrollState.reset(top, false) : headerScrollState.sync(top);
    applyShelfHeaderState(result);
    const detail = event?.detail || {};
    if (detail.source === 'shelf-load-more-complete' && String(detail.requestSource || '').startsWith('auto-next-')) {
      maybeAutoLoadNext('rendered', { allowSameActivity:true });
    }
  });
  syncLibraryShelfChromeRuntime(app);
  syncShelfHeaderGeometry();
  let geometryFrame = 0, headerObserver, bulkObserver;
  if (shelfHeader && typeof ResizeObserver === 'function') {
    headerObserver = new ResizeObserver(([entry]) => {
      if (!document.body?.classList.contains('library-shelf-mode')) return;
      // Mirror the observed border box into the list inset without a second layout read.
      if (document.body.classList.contains('library-header-transitioning')) {
        syncShelfHeaderViewport(entry?.borderBoxSize?.[0]?.blockSize);
        return;
      }
      if (geometryFrame) return;
      geometryFrame = window.requestAnimationFrame(() => {
        geometryFrame = 0;
        syncShelfHeaderGeometry();
      });
    });
    headerObserver.observe(shelfHeader, { box:'border-box' });
  }
  if (app.els.libraryBulkSelectionBar && typeof MutationObserver === 'function') {
    bulkObserver = new MutationObserver(() => {
      if (!app.els.libraryBulkSelectionBar.hidden) {
        applyShelfHeaderState(headerScrollState.reveal(Number(app.els.novelList?.scrollTop) || 0));
      }
    });
    bulkObserver.observe(app.els.libraryBulkSelectionBar, { attributes:true, attributeFilter:['hidden'] });
  }
  updateCompactHeader();
  refreshShelfBoundaryObserver();

  return () => {
    smartShelves?.dispose();
    delete app.librarySmartShelves;
    disposeFilters?.();
    headerObserver?.disconnect();
    bulkObserver?.disconnect();
    disconnectShelfBoundaryObserver();
    clearAutoLoadTimer();
    resumeAutoLoad = null;
    cancelShelfScrollWork();
    if (geometryFrame) window.cancelAnimationFrame(geometryFrame);
    window.clearTimeout(libraryHeaderMotionTimer);
    document.body?.classList.remove('library-header-transitioning');
  };
}
