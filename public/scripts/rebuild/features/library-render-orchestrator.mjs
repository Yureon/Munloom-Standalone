import {getLibraryFilteredFolderIndex} from './library-current-selection.mjs';
import {decorateLocalFolder} from './library-local-folder.mjs';

export const LIBRARY_RENDER_ORCHESTRATOR_PASS = 'v298-library-render-orchestrator-pass';


export const LIBRARY_EXPLORER_PAGER_INLINE_PASS = 'v695-library-explorer-pager-inline-pass';
export const LIBRARY_TREE_AUTOLOAD_NO_PAGER_PASS = 'v697-library-tree-autoload-no-pager-pass';
export const LIBRARY_VIRTUAL_SCROLL_AUX_RENDER_SKIP_PASS = 'v705-library-virtual-scroll-aux-render-skip-pass';
export const LIBRARY_SHELF_SINGLE_CHROME_SYNC_PASS = 'v706-library-shelf-single-chrome-sync-pass';

function appendTreePageControl(_app, box) {
  // v697: focused-folder pages are consumed automatically. Remove any pager
  // left by a mixed/stale DOM instead of exposing a manual load-more action.
  box?.querySelectorAll?.('[data-library-tree-page-control]')?.forEach?.(node => node.remove?.());
  if (box?.dataset) box.dataset.libraryTreeAutoloadNoPager = LIBRARY_TREE_AUTOLOAD_NO_PAGER_PASS;
}

function scheduleAfterFrame(fn) {
  if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(fn);
  return setTimeout(fn, 0);
}

export function renderLibraryOrchestratorRuntime(app, options = {}, deps = {}) {
  const opts = deps.normalizeLibraryRenderOptions?.(options) || {};
  const virtualScrollOnly = opts.source === 'virtual-scroll';
  const box = app?.els?.novelList;
  if (!box) return;
  deps.cancelLibraryVirtualRender?.(app);
  if (opts.resetScroll) box.scrollTop = 0;
  box.classList.add('novel-list-rendering');
  // A virtual-scroll render only changes the visible row window. Shelf/filter
  // chrome and the recent/favorite quick list depend on catalog/UI state, not
  // scrollTop, so rebuilding them every animation frame is pure duplicate work.
  // Shelf owns its chrome synchronization inside renderLibraryShelfRuntime.
  // Calling it here as well made every Shelf render perform the same filter/tab/count
  // DOM synchronization twice. Tree/Explorer still synchronize here as before.
  if (!virtualScrollOnly && app?.state?.libraryViewMode !== 'shelf') deps.syncLibraryChrome?.(app);
  if (app?.state?.libraryViewMode === 'shelf') {
    deps.renderLibraryShelf?.(app, box, opts);
    scheduleAfterFrame(() => box.classList.remove('novel-list-rendering'));
    return;
  }
  if (!virtualScrollOnly) deps.renderLibraryQuickList?.(app);
  if (app?.state?.libraryViewMode === 'explorer') {
    box.classList.remove('library-shelf-active');
    const novels = deps.getLibraryFilteredNovels?.(app, { allowCache:false }) || [];
    const hasFolderIndex = Array.isArray(app?.state?.libraryFolderIndexItems) && app.state.libraryFolderIndexItems.length > 0;
    // The device-local root must remain discoverable even when the server
    // has zero novels or is currently returning an empty folder index.
    deps.renderLibraryExplorer?.(app, box, novels, opts);
    decorateLocalFolder(app,box);
    appendTreePageControl(app, box);
    scheduleAfterFrame(() => box.classList.remove('novel-list-rendering'));
    return;
  }
  box.classList.remove('library-shelf-active');

  const novels = deps.getLibraryFilteredNovels?.(app, { allowCache: opts.source === 'virtual-scroll' }) || [];
  const hasFolderIndex = Array.isArray(app?.state?.libraryFolderIndexItems) && app.state.libraryFolderIndexItems.length > 0;
  const searching=!!String(app.state.libraryFilter||'').trim();
  const filteredFolders=searching?getLibraryFilteredFolderIndex(app,novels):null;
  if (!novels.length && !(searching?filteredFolders?.length:hasFolderIndex)) {
    deps.renderLibraryEmptyState?.(app, box, opts);
    appendTreePageControl(app, box);
    return;
  }

  const virtual = deps.renderLibraryVirtualIfEnabled?.(app, box, novels, opts) || { rendered:false, reason:'missing-virtual-renderer' };
  if (virtual.rendered) {
    decorateLocalFolder(app,box);
    if (!virtualScrollOnly) appendTreePageControl(app, box);
    scheduleAfterFrame(() => box.classList.remove('novel-list-rendering'));
    return;
  }

  deps.renderLibraryFull?.(app, box, novels, virtual.reason || 'flag-off', {
    ...opts,
    blockingVirtualFallback:virtual.blocking === true,
    virtualFallbackRowCount:Number(virtual.rowCount) || novels.length
  });
  decorateLocalFolder(app,box);
  appendTreePageControl(app, box);
  scheduleAfterFrame(() => box.classList.remove('novel-list-rendering'));
}
