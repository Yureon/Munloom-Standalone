import {createLibraryFileEmptyState} from './library-empty-renderer.mjs';
import { getLibraryFilteredFolderIndex } from './library-current-selection.mjs';
import { createEl } from '../core/utils.mjs';
import { buildTree } from './library-model.mjs';
import { createEpisodeList, createNovelItem } from './library-tree-renderer.mjs';
import { createRootDropZone } from './library-prototype-rows.mjs';
import { applyLibraryHeaderCompactState, createLibraryHeaderScrollState } from './library-header-scroll-state.mjs';
import { setSharedLibraryFocusedPath } from './library-focused-path.mjs';

// Compatibility marker retained for the v581 workspace contract: v581-library-explorer-renderer-pass
export const LIBRARY_EXPLORER_RENDERER_PASS = 'v704-library-explorer-batched-content-visibility-pass';
export const LIBRARY_EXPLORER_CONTENT_VISIBILITY_THRESHOLD = 300;
export const LIBRARY_EXPLORER_BATCH_THRESHOLD = 1000;
export const LIBRARY_EXPLORER_BATCH_SIZE = 400;
export const LIBRARY_EXPLORER_RENDER_MEMO_PASS = 'v705-library-explorer-render-memo-pass';
export const LIBRARY_EXPLORER_SCROLL_RAF_PASS = 'v705-library-explorer-scroll-raf-pass';

const LIBRARY_EXPLORER_KO_COLLATOR = typeof Intl !== 'undefined' && typeof Intl.Collator === 'function'
  ? new Intl.Collator('ko', { numeric:true })
  : null;

function compareExplorerText(a, b) {
  const left = String(a || '');
  const right = String(b || '');
  return LIBRARY_EXPLORER_KO_COLLATOR
    ? LIBRARY_EXPLORER_KO_COLLATOR.compare(left, right)
    : left.localeCompare(right, 'ko', { numeric:true });
}

function createExplorerRenderMemo() {
  return {
    descendantCounts:new WeakMap(),
    sortedFolders:new WeakMap(),
    sortedNovels:new WeakMap()
  };
}

function normalizedPath(value) {
  return String(value || '').split('>').map(part => part.trim()).filter(Boolean);
}

function pathKey(parts) {
  return normalizedPath(Array.isArray(parts) ? parts.join('>') : parts).join('>');
}

function resolveNode(tree, parts) {
  let node = tree;
  const resolved = [];
  for (const part of parts) {
    const next = node?.folders?.get?.(part);
    if (!next) break;
    node = next;
    resolved.push(part);
  }
  return { node, parts:resolved };
}

function descendantCounts(node, memo = null) {
  const cached = memo?.descendantCounts?.get?.(node);
  if (cached) return cached;
  const indexedNovels = Math.max(0, Number(node?.folderIndex?.count) || 0);
  let folders = 0;
  let novels = Array.isArray(node?.novels) ? node.novels.length : 0;
  for (const child of node?.folders?.values?.() || []) {
    folders += 1;
    const nested = descendantCounts(child, memo);
    folders += nested.folders;
    novels += nested.novels;
  }
  const result = { folders, novels:indexedNovels || novels };
  memo?.descendantCounts?.set?.(node, result);
  return result;
}

function sortedFolders(node, memo = null) {
  const cached = memo?.sortedFolders?.get?.(node);
  if (cached) return cached;
  const sorted = Array.from(node?.folders?.values?.() || []).sort((a, b) => compareExplorerText(a?.name, b?.name));
  memo?.sortedFolders?.set?.(node, sorted);
  return sorted;
}

function sortedNovels(node, memo = null) {
  const cached = memo?.sortedNovels?.get?.(node);
  if (cached) return cached;
  const sorted = Array.from(node?.novels || []).sort((a, b) => compareExplorerText(a?.title || a?.fileName, b?.title || b?.fileName));
  memo?.sortedNovels?.set?.(node, sorted);
  return sorted;
}

function explorerFolderButton(folder, parts, selectedPath, depth = 0, memo = null, collapsed = false) {
  const nextParts = [...parts, folder.name];
  const key = pathKey(nextParts);
  const counts = descendantCounts(folder, memo);
  return createEl('button', {
    class:`library-explorer-nav-item${key === selectedPath ? ' active' : ''}`,
    type:'button',
    style:`--explorer-depth:${Math.max(0, depth)}`,
    dataset:{ libraryExplorerFolder:key },
    role:'treeitem',
    'aria-level':String(Math.max(2, depth + 2)),
    'aria-current':key === selectedPath ? 'page' : null,
    'aria-expanded':sortedFolders(folder, memo).length ? (collapsed ? 'false' : 'true') : null,
    tabindex:key === selectedPath ? '0' : '-1',
    title:key.replaceAll('>', ' › ')
  }, [
    createEl('span', { class:'library-explorer-nav-icon', text:'📁', 'aria-hidden':'true' }),
    createEl('span', { class:'library-explorer-nav-label', text:folder.name }),
    createEl('span', { class:'library-explorer-nav-count', text:String(counts.novels) })
  ]);
}

function selectedPathUsesFolder(selectedPath, key) {
  return selectedPath === key || selectedPath.startsWith(`${key}>`);
}

function appendFolderNavigation(container, node, parts, selectedPath, collapsedFolders, depth = 0, memo = null) {
  for (const folder of sortedFolders(node, memo)) {
    const nextParts = [...parts, folder.name];
    const key = pathKey(nextParts);
    const children = sortedFolders(folder, memo);
    const storedCollapsed = collapsedFolders.has(key);
    const collapsed = storedCollapsed && !selectedPathUsesFolder(selectedPath, key);
    const branch = createEl('div', {
      class:`library-explorer-nav-branch${collapsed ? ' is-collapsed' : ''}`,
      role:'none',
      style:`--explorer-depth:${Math.max(0, depth)}`,
      dataset:{ libraryExplorerBranch:key }
    });
    const row = createEl('div', { class:'library-explorer-nav-row', role:'none' });
    row.append(createEl('button', {
      class:`library-explorer-nav-toggle${children.length ? '' : ' is-leaf'}`,
      type:'button',
      disabled:children.length ? false : true,
      'aria-label':children.length ? `${folder.name} 하위 폴더 ${collapsed ? '펼치기' : '접기'}` : `${folder.name} 하위 폴더 없음`,
      'aria-expanded':children.length ? (collapsed ? 'false' : 'true') : 'false',
      dataset:children.length ? { libraryExplorerToggle:key } : {},
      text:children.length ? (collapsed ? '▸' : '▾') : '·'
    }));
    row.append(explorerFolderButton(folder, parts, selectedPath, depth, memo, collapsed));
    branch.append(row);
    if (children.length) {
      const childrenBox = createEl('div', { class:'library-explorer-nav-children', role:'group', hidden:collapsed ? true : false });
      if (!collapsed) appendFolderNavigation(childrenBox, folder, nextParts, selectedPath, collapsedFolders, depth + 1, memo);
      branch.append(childrenBox);
    }
    container.append(branch);
  }
}

function folderTile(app, folder, parts, deps = {}, memo = null) {
  const nextParts = [...parts, folder.name];
  const key = pathKey(nextParts);
  const counts = descendantCounts(folder, memo);
  const draggable = deps.libraryDraggableAttrs?.(app, 'folder', { folderKey:key }) || {};
  return createEl('article', { class:'library-explorer-folder-card', ...draggable }, [
    createEl('button', {
      class:'library-explorer-folder-open',
      type:'button',
      dataset:{ libraryExplorerFolder:key },
      title:`${folder.name} 폴더 열기`
    }, [
      createEl('span', { class:'library-explorer-folder-icon', text:'📁', 'aria-hidden':'true' }),
      createEl('span', { class:'library-explorer-folder-copy' }, [
        createEl('strong', { text:folder.name }),
        createEl('small', { text:`하위 폴더 ${counts.folders.toLocaleString('ko-KR')} · 작품 ${counts.novels.toLocaleString('ko-KR')}` })
      ])
    ]),
    createEl('button', {
      class:'library-action-btn library-explorer-folder-action',
      type:'button',
      title:'폴더 작업',
      'aria-label':`${folder.name} 폴더 작업`,
      dataset:{ type:'folder', folderKey:key },
      text:'⋯'
    })
  ]);
}

function breadcrumb(parts) {
  const nav = createEl('nav', { class:'library-explorer-breadcrumb', 'aria-label':'현재 폴더 경로' });
  nav.append(createEl('button', { type:'button', dataset:{ libraryExplorerFolder:'' }, text:'라이브러리' }));
  parts.forEach((part, index) => {
    nav.append(createEl('span', { text:'›', 'aria-hidden':'true' }));
    nav.append(createEl('button', { type:'button', dataset:{ libraryExplorerFolder:pathKey(parts.slice(0, index + 1)) }, text:part }));
  });
  return nav;
}

function scheduleExplorerBatch(callback) {
  if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback);
  return setTimeout(callback, 0);
}

function createExplorerNovelRow(app, novel, deps = {}) {
  const wrapper = createEl('div', { class:'library-explorer-novel-entry', role:'listitem' });
  wrapper.append(createNovelItem(app, novel, deps));
  // Match Tree semantics: collapsed multi-file works must not materialize their
  // cached episode rows in the DOM. This becomes expensive after several large
  // episode groups have been opened once and then collapsed.
  if (novel.isMultiFile && app.state.expandedEpisodeNovels?.has?.(novel.id)) wrapper.append(createEpisodeList(app, novel, deps));
  return wrapper;
}

function renderNovelRows(app, novels, deps = {}, options = {}) {
  const large = novels.length >= LIBRARY_EXPLORER_CONTENT_VISIBILITY_THRESHOLD;
  const shouldBatch = novels.length > LIBRARY_EXPLORER_BATCH_THRESHOLD && options.source !== 'quick-reveal-explorer';
  const list = createEl('div', {
    class:`library-explorer-novel-list${large ? ' library-explorer-large-folder' : ''}`,
    role:'list',
    'aria-label':'현재 폴더 작품',
    dataset:shouldBatch ? { libraryExplorerBatched:'1', libraryExplorerTotal:String(novels.length) } : {}
  });
  const generation = Math.max(0, Number(app.state.libraryExplorerDomRenderGeneration) || 0) + 1;
  app.state.libraryExplorerDomRenderGeneration = generation;
  const appendRange = (start, end) => {
    const fragment = document.createDocumentFragment();
    for (let index = start; index < end; index += 1) fragment.append(createExplorerNovelRow(app, novels[index], deps));
    list.append(fragment);
  };
  if (!shouldBatch) {
    appendRange(0, novels.length);
    return list;
  }
  const firstEnd = Math.min(LIBRARY_EXPLORER_BATCH_SIZE, novels.length);
  appendRange(0, firstEnd);
  let cursor = firstEnd;
  const appendNextBatch = () => {
    if (app.state.libraryExplorerDomRenderGeneration !== generation) return;
    if (app.state.libraryViewMode !== 'explorer' || !list.isConnected) return;
    const end = Math.min(cursor + LIBRARY_EXPLORER_BATCH_SIZE, novels.length);
    appendRange(cursor, end);
    cursor = end;
    list.dataset.libraryExplorerRendered = String(cursor);
    if (cursor < novels.length) scheduleExplorerBatch(appendNextBatch);
    else delete list.dataset.libraryExplorerBatched;
  };
  list.dataset.libraryExplorerRendered = String(firstEnd);
  scheduleExplorerBatch(appendNextBatch);
  return list;
}

export function renderLibraryExplorerRuntime(app, box, novels, options = {}, deps = {}) {
  app.state.libraryExplorerMobileSheetDeactivate?.();
  app.state.libraryExplorerMobileSheetDeactivate = null;
  applyLibraryHeaderCompactState(document.body, { compact:app.state.libraryHeaderLockedCompact === true, changed:false });
  box.classList.remove('library-virtual-active', 'library-shelf-active');
  box.classList.add('library-explorer-active');
  delete box.dataset.libraryVirtualActive;

  const cachedTree = app.state.libraryTreeModelCache;
  const folderIndex = getLibraryFilteredFolderIndex(app, novels);
  const tree = cachedTree?.sourceRef === novels && cachedTree?.sourceLength === novels.length && cachedTree?.folderIndexRef === folderIndex && cachedTree?.folderIndexLength === (folderIndex?.length || 0)
    ? cachedTree.tree
    : buildTree(novels, { folderIndex });
  if (!cachedTree || cachedTree.sourceRef !== novels || cachedTree.sourceLength !== novels.length || cachedTree.folderIndexRef !== folderIndex || cachedTree.folderIndexLength !== (folderIndex?.length || 0)) {
    app.state.libraryTreeModelCache = { sourceRef:novels, sourceLength:novels.length, folderIndexRef:folderIndex, folderIndexLength:folderIndex?.length || 0, tree, pass:LIBRARY_EXPLORER_RENDERER_PASS };
  }

  const requested = normalizedPath(app.state.libraryExplorerPath);
  const resolved = resolveNode(tree, requested);
  const renderMemo = createExplorerRenderMemo();
  const selectedPath = pathKey(resolved.parts);
  if (selectedPath !== String(app.state.libraryExplorerPath || '') || selectedPath !== String(app.state.libraryFocusedPath || '')) setSharedLibraryFocusedPath(app.state, selectedPath, { mode:'explorer' });

  const navigation = createEl('aside', { class:'library-explorer-navigation', 'aria-label':'폴더 탐색' });
  const mobileNavigationToggle = createEl('button', {
    class:'library-explorer-mobile-nav-toggle',
    type:'button',
    'aria-expanded':'false',
    'aria-controls':'library-explorer-nav-tree',
    dataset:{ libraryExplorerMobileNav:'toggle' }
  }, [
    createEl('span', { class:'library-explorer-mobile-nav-icon', text:'📁', 'aria-hidden':'true' }),
    createEl('span', { class:'library-explorer-mobile-nav-copy' }, [
      createEl('strong', { text:resolved.parts.at(-1) || '라이브러리' }),
      createEl('small', { text:selectedPath ? selectedPath.replaceAll('>', ' › ') : `${novels.length.toLocaleString('ko-KR')}개 로드` })
    ]),
    createEl('span', { class:'library-explorer-mobile-nav-chevron', text:'▾', 'aria-hidden':'true' })
  ]);
  navigation.append(mobileNavigationToggle);
  const navigationTree = createEl('div', { id:'library-explorer-nav-tree', class:'library-explorer-nav-tree', role:'tree', 'aria-label':'폴더 트리' });
  navigationTree.append(createEl('button', {
    class:`library-explorer-nav-item library-explorer-root${selectedPath ? '' : ' active'}`,
    type:'button', role:'treeitem', 'aria-level':'1', 'aria-current':selectedPath ? null : 'page', tabindex:selectedPath ? '-1' : '0', dataset:{ libraryExplorerFolder:'' }
  }, [
    createEl('span', { class:'library-explorer-nav-icon', text:'🗂️', 'aria-hidden':'true' }),
    createEl('span', { class:'library-explorer-nav-label', text:'라이브러리' }),
    createEl('span', { class:'library-explorer-nav-count', text:String(novels.length) })
  ]));
  const explorerCollapsed = app.state.libraryExplorerCollapsedFolders instanceof Set
    ? app.state.libraryExplorerCollapsedFolders
    : (app.state.libraryExplorerCollapsedFolders = new Set());
  appendFolderNavigation(navigationTree, tree, [], selectedPath, explorerCollapsed, 0, renderMemo);
  navigation.append(navigationTree);

  const workspace = createEl('section', { class:'library-explorer-workspace' });
  const currentCounts = descendantCounts(resolved.node, renderMemo);
  const folders = sortedFolders(resolved.node, renderMemo);
  const novelsInFolder = sortedNovels(resolved.node, renderMemo);
  workspace.append(createEl('header', { class:'library-explorer-toolbar' }, [
    breadcrumb(resolved.parts),
    createEl('div', { class:'library-explorer-folder-summary', text:`현재 위치 · 하위 폴더 ${folders.length.toLocaleString('ko-KR')} · 작품 ${novelsInFolder.length.toLocaleString('ko-KR')} · 전체 ${currentCounts.novels.toLocaleString('ko-KR')}` })
  ]));

  const content = createEl('div', { class:'library-explorer-content' });
  const headerScrollState = createLibraryHeaderScrollState({
    getLockedCompact:() => app.state.libraryHeaderLockedCompact,
    initialCompact:app.state.libraryHeaderLockedCompact === true
  });
  let headerScrollRaf = 0;
  let headerTouchY = null;
  const revealHeader = () => applyLibraryHeaderCompactState(document.body, headerScrollState.reveal(content.scrollTop));
  const scheduleHeaderScrollUpdate = () => {
    if (headerScrollRaf) return;
    const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : callback => setTimeout(callback, 0);
    headerScrollRaf = schedule(() => {
      headerScrollRaf = 0;
      if (!content.isConnected) return;
      applyLibraryHeaderCompactState(document.body, headerScrollState.update(content.scrollTop));
    });
  };
  content.addEventListener('scroll', () => {
    scheduleHeaderScrollUpdate();
  }, { passive:true });
  content.addEventListener('wheel', event => { if (Number(event.deltaY) < -2) revealHeader(); }, { passive:true });
  content.addEventListener('touchstart', event => { headerTouchY = Number(event.touches?.[0]?.clientY); }, { passive:true });
  content.addEventListener('touchmove', event => {
    const nextY = Number(event.touches?.[0]?.clientY);
    if (Number.isFinite(nextY) && Number.isFinite(headerTouchY) && nextY - headerTouchY > 5) revealHeader();
    if (Number.isFinite(nextY)) headerTouchY = nextY;
  }, { passive:true });
  content.addEventListener('touchend', () => { headerTouchY = null; }, { passive:true });
  content.append((deps.createRootDropZone || createRootDropZone)());
  const focusedLoading = app.state.libraryFocusedFolderLoading instanceof Set && app.state.libraryFocusedFolderLoading.has(selectedPath);
  if (focusedLoading) content.append(createEl('div', { class:'library-shelf-prune-notice', role:'status', text:'현재 폴더의 작품을 자동으로 불러오는 중…' }));
  if (folders.length) {
    const folderGrid = createEl('div', { class:'library-explorer-folder-grid', 'aria-label':'하위 폴더' });
    folders.forEach(folder => folderGrid.append(folderTile(app, folder, resolved.parts, deps, renderMemo)));
    content.append(folderGrid);
  }
  if (novelsInFolder.length) content.append(renderNovelRows(app, novelsInFolder, deps, options));
  if (!focusedLoading && !folders.length && !novelsInFolder.length) content.append(createLibraryFileEmptyState(app));
  workspace.append(content);

  box.replaceChildren(createEl('div', { class:'library-explorer-shell', dataset:{ libraryExplorerPass:LIBRARY_EXPLORER_RENDERER_PASS } }, [navigation, workspace]));
  if (options.resetScroll) box.scrollTop = 0;
  box.classList.remove('novel-list-rendering');
  return { rendered:true, mode:'explorer', path:selectedPath, folderCount:folders.length, novelCount:novelsInFolder.length, pass:LIBRARY_EXPLORER_RENDERER_PASS };
}
