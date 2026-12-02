import {resetLocalExplorerOnServerNavigation} from './library-local-folder.mjs';
import { setSharedLibraryFocusedPath } from './library-focused-path.mjs';
import { activateMobileSheetState } from './ui/mobile-sheet-state.mjs';
import { isShortcut } from './settings/shortcut-match.mjs';
export const LIBRARY_EVENT_DELEGATION_RUNTIME_PASS = 'v295-library-event-delegation-runtime-pass';
export const LIBRARY_LONG_PRESS_RUNTIME_PASS = 'v295-library-long-press-runtime-pass';
export const LIBRARY_LEFT_DISCLOSURE_EVENT_PASS = 'v371-library-left-disclosure-event-pass';
export const LIBRARY_FOLDER_ROW_CLICK_PASS = 'v371-library-folder-row-click-pass';
export const LIBRARY_TITLE_OVERFLOW_GATE_PASS = 'v371-library-title-overflow-gate-pass';
export const LIBRARY_TITLE_OVERFLOW_POINTER_DEDUPE_PASS = 'v706-library-title-overflow-pointer-dedupe-pass';
export const LIBRARY_EXPLORER_NAVIGATION_PASS = 'v656-library-explorer-mobile-navigation-pass';
export const LIBRARY_KEYBOARD_ACTIVATION_PASS = 'v737-library-keyboard-activation-pass';
export const LIBRARY_EXPLORER_TREE_KEYBOARD_PASS = 'v737-library-explorer-tree-keyboard-pass';

export const LIBRARY_LONG_PRESS_DEFAULTS = Object.freeze({
  ms: 560,
  cancelPx: 10
});

function getElementTarget(ev) {
  return ev?.target instanceof Element ? ev.target : null;
}

function getNovelList(app) {
  return app?.els?.novelList || null;
}

export function getLibraryActionTargetRuntime(app, target, deps = {}) {
  const fn = deps?.getLibraryActionTargetFromElement;
  if (typeof fn !== 'function') return null;
  return fn(app, target, { formatFolderPath: deps.formatFolderPath });
}

export function clearLibraryLongPressRuntime(app, options = {}) {
  const win = options.windowObject || globalThis.window;
  if (app?.state?.libraryLongPressTimer) {
    win?.clearTimeout?.(app.state.libraryLongPressTimer);
    app.state.libraryLongPressTimer = 0;
  }
  if (app?.state) app.state.libraryLongPressPoint = null;
}


export function toggleCategoryFolderRuntime(app, key, deps = {}) {
  if (!key) return false;
  const anchor = deps.getLibraryScrollAnchor?.(app) || null;
  const normalizedKey = String(key || '').split('>').map(part => part.trim()).filter(Boolean).join('>');
  const focusedMode = Array.isArray(app.state.libraryFolderIndexItems) && app.state.libraryFolderIndexItems.length > 0;
  const loaded = app.state.libraryFocusedFolderLoaded?.has?.(normalizedKey) === true;
  if (focusedMode && !loaded) {
    setSharedLibraryFocusedPath(app.state, normalizedKey, { mode:'files' });
    app.state.collapsedFolders.delete(normalizedKey);
    Promise.resolve(deps.loadFocusedFolder?.(app, normalizedKey, { resetScroll:false, scrollAnchor:anchor }))
      .catch(error => deps.toast?.(app, 'error', '폴더 자동 로드 실패', error?.message || String(error)));
  } else {
    const currentlyCollapsed = app.state.collapsedFolders.has(normalizedKey);
    if (currentlyCollapsed) app.state.collapsedFolders.delete(normalizedKey);
    else app.state.collapsedFolders.add(normalizedKey);
  }
  deps.persistLibraryUi?.(app.state);
  try { globalThis.dispatchEvent?.(new Event('txt-reader:device-sync-dirty')); } catch {}
  deps.renderLibrary?.(app, { source:'folder-toggle-button', scrollAnchor:anchor, followActive:false });
  return true;
}

export async function toggleEpisodeNovelRuntime(app, novelId, deps = {}) {
  const id = String(novelId || '');
  if (!id || !app?.state?.novelById?.has?.(id)) return false;
  const novel = app.state.novelById.get(id);
  if (!novel?.isMultiFile) return false;
  const anchor = deps.getLibraryScrollAnchor?.(app) || null;
  if (app.state.expandedEpisodeNovels.has(id)) {
    app.state.expandedEpisodeNovels.delete(id);
  } else {
    if (novel.episodesLoaded !== true || !Array.isArray(novel.episodes) || !novel.episodes.length) {
      await deps.ensureNovelEpisodesLoaded?.(app, novel);
    }
    app.state.expandedEpisodeNovels.add(id);
  }
  deps.persistLibraryUi?.(app.state);
  deps.renderLibrary?.(app, { source:'episode-toggle-button', scrollAnchor:anchor, followActive:false });
  return true;
}

export function navigateLibraryExplorerRuntime(app, folderKey, deps = {}) {
  if (!app?.state || app.state.libraryViewMode !== 'explorer') return false;
  app.state.libraryExplorerMobileSheetDeactivate?.();
  app.state.libraryExplorerMobileSheetDeactivate = null;
  resetLocalExplorerOnServerNavigation(app);
  const nextPath = String(folderKey || '').split('>').map(part => part.trim()).filter(Boolean).join('>');
  setSharedLibraryFocusedPath(app.state, nextPath, { mode:'explorer' });
  deps.persistLibraryUi?.(app.state);
  deps.renderLibrary?.(app, { source:'explorer-folder-navigation', resetScroll:true, followActive:false });
  Promise.resolve(deps.loadFocusedFolder?.(app, nextPath, { resetScroll:true }))
    .catch(error => deps.toast?.(app, 'error', '폴더 자동 로드 실패', error?.message || String(error)));
  return true;
}

export function toggleLibraryExplorerFolderRuntime(app, folderKey, deps = {}) {
  if (!app?.state || app.state.libraryViewMode !== 'explorer') return false;
  const key = String(folderKey || '').split('>').map(part => part.trim()).filter(Boolean).join('>');
  if (!key) return false;
  const collapsed = app.state.libraryExplorerCollapsedFolders instanceof Set
    ? app.state.libraryExplorerCollapsedFolders
    : (app.state.libraryExplorerCollapsedFolders = new Set());
  if (collapsed.has(key)) collapsed.delete(key);
  else collapsed.add(key);
  deps.persistLibraryUi?.(app.state);
  deps.renderLibrary?.(app, { source:'explorer-folder-toggle', resetScroll:false, followActive:false });
  return { key, collapsed:collapsed.has(key) };
}


export function toggleLibraryExplorerMobileNavigationRuntime(button = null, app = null) {
  const navigation = button?.closest?.('.library-explorer-navigation') || null;
  if (!navigation) return false;
  const open = !navigation.classList?.contains?.('is-mobile-open');
  const toggle = navigation.querySelector?.('[data-library-explorer-mobile-nav]') || button;
  const apply = value => {
    navigation.classList?.toggle?.('is-mobile-open', value);
    toggle.setAttribute?.('aria-expanded', value ? 'true' : 'false');
    const chevron = toggle.querySelector?.('.library-explorer-mobile-nav-chevron');
    if (chevron) chevron.textContent = value ? '▴' : '▾';
  };
  app?.state?.libraryExplorerMobileSheetDeactivate?.();
  if (app?.state) app.state.libraryExplorerMobileSheetDeactivate = null;
  apply(open);
  if (open && app?.state) {
    const tree = navigation.querySelector?.('.library-explorer-nav-tree');
    app.state.libraryExplorerMobileSheetDeactivate = activateMobileSheetState({
      dialog:tree,
      trigger:toggle,
      onRequestClose:() => { apply(false); app.state.libraryExplorerMobileSheetDeactivate?.(); app.state.libraryExplorerMobileSheetDeactivate = null; },
      className:'library-explorer-sheet-backdrop'
    });
  }
  return open;
}

function getLibraryTitleMarqueeForTarget(target) {
  if (!target || typeof target.closest !== 'function') return null;
  const direct = target.closest('.library-title-marquee');
  if (direct) return direct;
  const row = target.closest('.cat-header,.novel-item,.ep-item');
  if (!row || typeof row.querySelector !== 'function') return null;
  return row.querySelector('.library-title-marquee');
}

export function shouldMeasureLibraryTitleOverflowPointerRuntime(target, relatedTarget = null) {
  const title = getLibraryTitleMarqueeForTarget(target);
  if (!title) return null;
  const relatedTitle = getLibraryTitleMarqueeForTarget(relatedTarget);
  return relatedTitle === title ? null : title;
}

export function updateLibraryTitleOverflowRuntime(target) {
  const title = getLibraryTitleMarqueeForTarget(target);
  if (!title || typeof title.querySelector !== 'function') return false;
  const text = title.querySelector('.library-title-text');
  if (!text) return false;
  const boxWidth = Number(title.clientWidth) || 0;
  const textWidth = Number(text.scrollWidth) || 0;
  const overflow = boxWidth > 0 && textWidth > boxWidth + 2;
  title.classList?.toggle?.('is-overflow', overflow);
  return overflow;
}

function handleLibraryClick(app, ev, deps = {}) {
  const box = getNovelList(app);
  const target = getElementTarget(ev);
  if (!box || !target) return;
  if (app.state.librarySuppressClick) {
    app.state.librarySuppressClick = false;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    return;
  }

  const loadMoreTree = target.closest('[data-library-tree-load-more]');
  if (loadMoreTree && box.contains(loadMoreTree)) {
    ev.preventDefault?.();
    ev.stopPropagation?.();
    loadMoreTree.disabled = true;
    Promise.resolve(deps.loadMoreCatalog?.(app, { scrollAnchor:deps.getLibraryScrollAnchor?.(app) || null }))
      .catch(error => deps.toast?.(app, 'error', '다음 탐색 목록 실패', error?.message || String(error)))
      .finally(() => { loadMoreTree.disabled = false; });
    return;
  }

  const actionBtn = target.closest('.library-action-btn');
  if (actionBtn && box.contains(actionBtn)) {
    ev.preventDefault?.();
    ev.stopPropagation?.();
    deps.openListActionSheet?.(app, deps.getLibraryActionTarget?.(app, actionBtn));
    return;
  }

  const explorerMobileNavigation = target.closest('[data-library-explorer-mobile-nav]');
  if (explorerMobileNavigation && box.contains(explorerMobileNavigation)) {
    ev.preventDefault?.();
    ev.stopPropagation?.();
    toggleLibraryExplorerMobileNavigationRuntime(explorerMobileNavigation, app);
    return;
  }

  const explorerFolderToggle = target.closest('[data-library-explorer-toggle]');
  if (explorerFolderToggle && box.contains(explorerFolderToggle)) {
    ev.preventDefault?.();
    ev.stopPropagation?.();
    toggleLibraryExplorerFolderRuntime(app, explorerFolderToggle.dataset.libraryExplorerToggle || '', deps);
    return;
  }

  const explorerFolder = target.closest('[data-library-explorer-folder]');
  if (explorerFolder && box.contains(explorerFolder)) {
    ev.preventDefault?.();
    ev.stopPropagation?.();
    navigateLibraryExplorerRuntime(app, explorerFolder.dataset.libraryExplorerFolder || '', deps);
    return;
  }

  const folderToggle = target.closest('.folder-toggle-btn');
  if (folderToggle && box.contains(folderToggle)) {
    ev.preventDefault?.();
    ev.stopPropagation?.();
    toggleCategoryFolderRuntime(app, folderToggle.dataset.folderKey || '', deps);
    return;
  }

  const episodeToggle = target.closest('.episode-toggle-btn');
  if (episodeToggle && box.contains(episodeToggle)) {
    ev.preventDefault?.();
    ev.stopPropagation?.();
    toggleEpisodeNovelRuntime(app, episodeToggle.dataset.novelId || '', deps).catch(error => deps.toast?.(app, 'error', '회차 목록 실패', error?.message || String(error)));
    return;
  }

  const epItem = target.closest('.ep-item');
  if (epItem && box.contains(epItem)) {
    ev.stopPropagation?.();
    deps.openEpisodeFromElement?.(app, epItem);
    return;
  }
  const folderHeader = target.closest('.cat-header');
  if (folderHeader && box.contains(folderHeader)) {
    ev.preventDefault?.();
    ev.stopPropagation?.();
    const btn = folderHeader.querySelector?.('.folder-toggle-btn');
    toggleCategoryFolderRuntime(app, btn?.dataset?.folderKey || '', deps);
    return;
  }
  const novelItem = target.closest('.novel-item');
  if (novelItem && box.contains(novelItem)) deps.openNovelFromElement?.(app, novelItem);
}

function handleLibraryContextMenu(app, ev, deps = {}) {
  const box = getNovelList(app);
  const target = getElementTarget(ev);
  if (!box || !target) return;
  const actionTarget = deps.getLibraryActionTarget?.(app, target);
  if (!actionTarget) return;
  ev.preventDefault?.();
  deps.openListActionSheet?.(app, actionTarget);
}

function handleLibraryPointerDown(app, ev, deps = {}) {
  const box = getNovelList(app);
  const target = getElementTarget(ev);
  if (!box || !target || ev.button !== 0) return;
  const interactive = target.closest('button,input,textarea,select,a');
  if (interactive && !interactive.classList?.contains?.('library-shelf-open-btn') && !interactive.classList?.contains?.('library-row-open-btn')) return;
  const actionTarget = deps.getLibraryActionTarget?.(app, target);
  if (!actionTarget) return;
  clearLibraryLongPressRuntime(app, deps);
  const pointerId = ev.pointerId;
  const win = deps.windowObject || globalThis.window;
  app.state.libraryLongPressPoint = { pointerId, x: ev.clientX, y: ev.clientY };
  app.state.libraryLongPressTimer = win?.setTimeout?.(() => {
    app.state.libraryLongPressTimer = 0;
    app.state.librarySuppressClick = true;
    try { box.releasePointerCapture?.(pointerId); } catch {}
    deps.openListActionSheet?.(app, actionTarget);
  }, deps.longPressMs || LIBRARY_LONG_PRESS_DEFAULTS.ms);
}

function handleLibraryKeydown(app, ev, deps = {}) {
  const box = getNovelList(app);
  const target = getElementTarget(ev);
  if (!box || !target || !box.contains(target)) return;
  const activationKey = ev.key === 'Enter' || ev.key === ' ';
  if (activationKey && target.matches?.('.novel-item[tabindex],.ep-item[tabindex]')) {
    ev.preventDefault?.();
    ev.stopPropagation?.();
    if (target.matches('.ep-item')) deps.openEpisodeFromElement?.(app, target);
    else deps.openNovelFromElement?.(app, target);
    target.dataset.libraryKeyboardActivationPass = LIBRARY_KEYBOARD_ACTIVATION_PASS;
    return;
  }
  const treeItem = target.matches?.('.library-explorer-nav-item') ? target : null;
  if (treeItem && ['ArrowDown','ArrowUp','Home','End','ArrowRight','ArrowLeft'].includes(ev.key)) {
    const tree = treeItem.closest?.('.library-explorer-nav-tree');
    const items = Array.from(tree?.querySelectorAll?.('.library-explorer-nav-item:not([disabled])') || []).filter(item => !item.closest('[hidden]'));
    const index = items.indexOf(treeItem);
    if (index >= 0) {
      ev.preventDefault?.();
      let next = treeItem;
      if (ev.key === 'ArrowDown') next = items[Math.min(items.length - 1, index + 1)] || treeItem;
      else if (ev.key === 'ArrowUp') next = items[Math.max(0, index - 1)] || treeItem;
      else if (ev.key === 'Home') next = items[0] || treeItem;
      else if (ev.key === 'End') next = items.at(-1) || treeItem;
      else {
        const branch = treeItem.closest?.('.library-explorer-nav-branch');
        const toggle = branch?.querySelector?.(':scope > .library-explorer-nav-row > [data-library-explorer-toggle]');
        if (ev.key === 'ArrowRight' && toggle?.getAttribute?.('aria-expanded') === 'false') toggle.click();
        else if (ev.key === 'ArrowLeft' && toggle?.getAttribute?.('aria-expanded') === 'true') toggle.click();
        else if (ev.key === 'ArrowLeft' && branch?.parentElement?.closest) {
          const parentBranch = branch.parentElement.closest('.library-explorer-nav-branch');
          next = parentBranch?.querySelector?.(':scope > .library-explorer-nav-row > .library-explorer-nav-item') || treeItem;
        }
      }
      items.forEach(item => { item.tabIndex = item === next ? 0 : -1; });
      next?.focus?.();
      tree.dataset.libraryExplorerTreeKeyboardPass = LIBRARY_EXPLORER_TREE_KEYBOARD_PASS;
    }
    return;
  }
  const contextKey = ev.key === 'ContextMenu' ||
    (ev.shiftKey && ev.key === 'F10' && (!app.isLibraryProfile||isShortcut(app,'libraryMenu',ev)));
  if (!contextKey) return;
  const actionTarget = deps.getLibraryActionTarget?.(app, target);
  if (!actionTarget) return;
  ev.preventDefault?.();
  ev.stopPropagation?.();
  deps.openListActionSheet?.(app, actionTarget);
}

function handleLibraryPointerMove(app, ev, deps = {}) {
  const start = app?.state?.libraryLongPressPoint;
  if (!start || start.pointerId !== ev.pointerId) return;
  const dx = Math.abs(Number(ev.clientX) - Number(start.x));
  const dy = Math.abs(Number(ev.clientY) - Number(start.y));
  const cancelPx = deps.longPressCancelPx || LIBRARY_LONG_PRESS_DEFAULTS.cancelPx;
  if (Math.max(dx, dy) >= cancelPx) clearLibraryLongPressRuntime(app, deps);
}

export function installLibraryEventDelegationRuntime(app, on, deps = {}) {
  const box = getNovelList(app);
  if (!box || box.dataset.delegatedLibraryEvents === '1') return;
  box.dataset.delegatedLibraryEvents = '1';
  on(box, 'click', ev => handleLibraryClick(app, ev, deps));
  on(box, 'pointerover', ev => {
    const target = getElementTarget(ev);
    const relatedTarget = ev?.relatedTarget instanceof Element ? ev.relatedTarget : null;
    const title = shouldMeasureLibraryTitleOverflowPointerRuntime(target, relatedTarget);
    if (title) updateLibraryTitleOverflowRuntime(title);
    if (target?.closest?.('[data-library-draggable="true"]')) deps.preloadLibraryDragDrop?.();
  });
  on(box, 'focusin', ev => {
    const target = getElementTarget(ev);
    updateLibraryTitleOverflowRuntime(target);
    if (target?.closest?.('[data-library-draggable="true"]')) deps.preloadLibraryDragDrop?.();
  });
  on(box, 'contextmenu', ev => handleLibraryContextMenu(app, ev, deps));
  on(box, 'keydown', ev => handleLibraryKeydown(app, ev, deps));
  on(box, 'pointerdown', ev => handleLibraryPointerDown(app, ev, deps));
  on(box, 'pointermove', ev => handleLibraryPointerMove(app, ev, deps));
  on(box, 'pointerup', () => clearLibraryLongPressRuntime(app, deps));
  on(box, 'pointercancel', () => clearLibraryLongPressRuntime(app, deps));
  on(box, 'pointerleave', () => clearLibraryLongPressRuntime(app, deps));
  const dragDropFactory = deps.createLibraryDragDropHandlers;
  const dragDrop = typeof dragDropFactory === 'function'
    ? dragDropFactory(app, deps.getLibraryDragDropDeps?.())
    : null;
  if (dragDrop) {
    on(box, 'dragstart', dragDrop.handleDragStart);
    on(box, 'dragover', dragDrop.handleDragOver);
    on(box, 'dragleave', dragDrop.handleDragLeave);
    on(box, 'drop', dragDrop.handleDrop);
    on(box, 'dragend', dragDrop.finishDrag);
  }
}
