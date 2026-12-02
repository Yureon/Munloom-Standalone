import { debounce } from '../core/utils.mjs';
import { clearLibraryBulkSelectionState } from './library-bulk-selection.mjs';
import { actionToast } from './ui.mjs';
import { disposeLocalFolder } from './library-local-folder.mjs';

export const LIBRARY_INSTALL_CONTROLS_RUNTIME_PASS = 'v298-library-install-controls-runtime-pass';

export function createLibraryFilteredRenderRuntime(app, deps = {}) {
  const wait = Number.isFinite(deps.filterRenderWait) ? deps.filterRenderWait : 300;
  let pending = false;
  const render = () => {
    pending = false;
    if(app.state.libraryLocalOpen)return;
    if (app?.state?.libraryViewMode === 'shelf' && typeof deps.loadShelfPage === 'function') {
      Promise.resolve(deps.loadShelfPage(app, { reset:true, reuseCurrent:true, source:'filter-input' })).catch(error => {
        const history = Array.isArray(app.state.libraryAsyncErrors) ? app.state.libraryAsyncErrors : [];
        app.state.libraryAsyncErrors = [...history.slice(-19), { pass:'v612-library-async-event-guard-pass', type:'filter-input', message:error?.message || String(error), at:Date.now() }];
      });
      return;
    }
    deps.renderLibrary?.(app, { source:'filter-input', resetScroll:true, followActive:false });
  };
  const delayed = debounce(render, wait);
  const schedule = () => { pending = true; delayed(); };
  schedule.pending = () => pending;
  schedule.cancel = () => { pending = false; delayed.cancel(); };
  schedule.flush = () => {
    if (!pending) return;
    delayed.cancel();
    render();
  };
  return schedule;
}

export function installLibraryControlHandlersRuntime(app, on, renderFilteredLibrary, deps = {}) {

  on(app.els.libraryUserTagsBtn, 'click', () => import('./library-user-tags.mjs').then(module => module.openUserTagDialog(app)).catch(error => actionToast(app, 'error', '사용자 태그 열기 실패', error?.message || String(error), { label:'다시 시도', timeout:9000, onAction:() => import('./library-user-tags.mjs').then(module => module.openUserTagDialog(app)) })));
  on(app.els.libraryLogoutBtn, 'click', e => { const button = e.currentTarget; import('./library-logout-runtime.mjs').then(m => m.logoutFromLibrary(app, button)).catch(error => actionToast(app, 'error', '로그아웃 모듈을 불러오지 못했습니다.', error?.message || String(error), { label:'다시 시도', timeout:9000, onAction:() => import('./library-logout-runtime.mjs').then(m => m.logoutFromLibrary(app, button)) })); });
  globalThis.__TXT_READER_NON_AUTH_AUTOFILL_GUARD__?.registerSearchQuery?.(app.els.search, () =>
    app.state.libraryLocalOpen ? app.localLibraryTab?.searchQuery : app.state.libraryFilter);
  let composingSearch = false;
  let pendingBeforeComposition = false;
  const updateSearch = ev => {
    if(app.state.libraryLocalOpen)return;
    if (app?.state?.libraryBulkSelectionBusy && app.state.libraryBulkSelectionMode) {
      ev.target.value = String(app.state.libraryFilter || '');
      return;
    }
    if (composingSearch || ev.isComposing) return;
    const next = String(ev.target.value || '').trim();
    if (next === String(app.state.libraryFilter || '')) return;
    if (app?.state?.libraryBulkSelectionMode) clearLibraryBulkSelectionState(app, { reason:'search-filter-change' });
    app.state.libraryFilter = next;
    renderFilteredLibrary();
    return true;
  };
  on(window, 'pageshow', event => {
    if(app.state.libraryLocalOpen)return;
    if (!event.persisted || !String(app.state.libraryFilter || '').trim()) return;
    composingSearch = false;
    pendingBeforeComposition = false;
    renderFilteredLibrary.cancel?.();
    clearLibraryBulkSelectionState(app, { reason:'search-visit-reset' });
    app.state.libraryFilter = '';
    if (app.els.search) app.els.search.value = '';
    renderFilteredLibrary();
    renderFilteredLibrary.flush?.();
  });
  on(app.els.search, 'compositionstart', () => {
    composingSearch = true;
    pendingBeforeComposition = renderFilteredLibrary.pending?.() === true;
    renderFilteredLibrary.cancel?.();
  });
  on(app.els.search, 'compositionend', ev => {
    composingSearch = false;
    const changed = updateSearch(ev);
    // A cancelled pre-composition query may still need rendering when the IME
    // commits the same value (for example after cancelling a composition).
    if (!changed && pendingBeforeComposition && !(app.state.libraryBulkSelectionBusy && app.state.libraryBulkSelectionMode)) renderFilteredLibrary();
    pendingBeforeComposition = false;
  });
  on(app.els.search, 'input', updateSearch);
  on(app.els.search, 'search', updateSearch);
  on(app.els.search, 'keydown', ev => {
    if (ev.key !== 'Enter' || composingSearch || ev.isComposing || ev.keyCode === 229) return;
    if (app.state.libraryBulkSelectionBusy && app.state.libraryBulkSelectionMode) return;
    ev.preventDefault();
    updateSearch(ev);
    renderFilteredLibrary.flush?.();
  });
  on(app.els.novelList, 'scroll', () => {
    if (app?.state?.libraryViewMode !== 'files') return;
    deps.scheduleLibraryVirtualRender?.(app);
  }, { passive:true });
  on(app.els.expandAllBtn, 'click', () => {
    renderFilteredLibrary.cancel?.();
    const scrollAnchor = deps.getLibraryScrollAnchor?.(app) || null;
    (deps.collectAllFolderKeys?.(app.state.novels, app.state.libraryFolderIndexItems) || deps.collectFolderKeys?.(app.state.novels) || []).forEach(k => app.state.collapsedFolders.delete(k));
    app.state.novels.filter(n => n.isMultiFile && n.episodesLoaded === true && Array.isArray(n.episodes) && n.episodes.length).forEach(n => app.state.expandedEpisodeNovels.add(n.id));
    deps.persistLibraryUi?.(app.state);
    try { globalThis.dispatchEvent?.(new Event('txt-reader:device-sync-dirty')); } catch {}
    deps.renderLibrary?.(app, { source:'expand-all', scrollAnchor, followActive:false });
  });
  on(app.els.collapseAllBtn, 'click', () => {
    renderFilteredLibrary.cancel?.();
    const scrollAnchor = deps.getLibraryScrollAnchor?.(app) || null;
    (deps.collectAllFolderKeys?.(app.state.novels, app.state.libraryFolderIndexItems) || deps.collectFolderKeys?.(app.state.novels) || []).forEach(k => app.state.collapsedFolders.add(k));
    app.state.expandedEpisodeNovels.clear();
    deps.persistLibraryUi?.(app.state);
    try { globalThis.dispatchEvent?.(new Event('txt-reader:device-sync-dirty')); } catch {}
    deps.renderLibrary?.(app, { source:'collapse-all', scrollAnchor, followActive:false });
  });
}

export function cleanupLibraryRuntime(app, renderFilteredLibrary, disposers = [], deps = {}) {
  renderFilteredLibrary.cancel?.();
  disposeLocalFolder(app);
  app.localLibraryTab?.dispose?.();
  app.state.libraryShuffleControl?.dispose?.();
  app.state.libraryShuffleControl = null;
  app.state.libraryTitleJumpClose?.();
  app.state.libraryTitleJumpClose = null;
  deps.cancelLibraryVirtualRender?.(app);
  deps.clearLibraryVirtualTrialTimer?.(app);
  if (app?.state?.libraryTagSearchTimer) clearTimeout(app.state.libraryTagSearchTimer);
  if (app?.state?.libraryShelfFilterApplyTimer) clearTimeout(app.state.libraryShelfFilterApplyTimer);
  if (app?.state) { app.state.libraryTagSearchTimer = 0; app.state.libraryShelfFilterApplyTimer = 0; app.state.libraryShelfFilterDraft = null; }
  app?.state?.libraryTagSearchController?.abort?.();
  app?.state?.libraryTagLoadMoreController?.abort?.();
  if (app?.state) { app.state.libraryTagSearchController = null; app.state.libraryTagLoadMoreController = null; }
  disposers.splice(0).forEach(dispose => dispose());
  if (app.els.novelList?.dataset) delete app.els.novelList.dataset.delegatedLibraryEvents;
  if (app.els.libraryQuickList?.dataset) delete app.els.libraryQuickList.dataset.delegatedLibraryQuickEvents;
  app.state.libraryActionTarget = null;
  deps.finishLibraryDrag?.(app);
  deps.clearLongPress?.(app);
}
