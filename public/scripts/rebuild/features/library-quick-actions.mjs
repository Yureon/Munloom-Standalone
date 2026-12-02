import { persistLibraryUi } from '../state/app-state.mjs';
import {findWorkReadingSnapshot} from './reader/chapter-anchors.mjs';
import { openOptionsFromSnapshot } from './library-paths.mjs';
import { findEpisodeForSnapshot, findLibraryNovelByIdentity, flattenLibraryTree, getCategoryParts } from './library-model.mjs';
import { getLibraryWindowDomMetrics } from './library-row-diagnostics.mjs';
import { buildReaderPageUrl } from './library-navigation-actions.mjs';
import { normalizeLibraryFocusedPath, setSharedLibraryFocusedPath } from './library-focused-path.mjs';
import { findLibraryQuickNovel } from './library-quick-list.mjs';

export async function openLibraryQuickItem(app, item, deps = {}) {
  const novelId = String(item?.dataset?.novelId || '');
  const episodeId = String(item?.dataset?.episodeId || '');
  const quickNovel = findLibraryQuickNovel(app, novelId);
  let novel = quickNovel || findLibraryNovelByIdentity(app?.state || {}, novelId);
  if (!novel) return false;
  if (app?.profile === 'library') {
    const href = buildReaderPageUrl(novelId, episodeId, { local:app.isLocalLibrary });
    globalThis.window?.location?.assign?.(href);
    return { opened:true, navigated:true, href, novelId, episodeId:episodeId || null };
  }
  if (!app?.reader?.openNovel) return false;
  if (quickNovel && app.library?.ensureNovelLoaded) {
    novel = await app.library.ensureNovelLoaded(novelId);
    if (!novel) return false;
  }
  let openResult = null;
  if (episodeId) {
    const episode = (novel.episodes || []).find(ep => String(ep.id || '') === episodeId);
    if (!episode) return false;
    openResult = await app.reader.openNovel(novel, openOptionsFromSnapshot({ episodeId }, app.state.progress.readMeta?.[`${novel.id}-${episodeId}`]));
  } else if (novel.isMultiFile) {
    const snap = findWorkReadingSnapshot(app.state.progress,novel) || app.state.progress.lastRead;
    const episode = findEpisodeForSnapshot(novel, snap) || (novel.episodes && novel.episodes[0]);
    openResult = await app.reader.openNovel(novel, openOptionsFromSnapshot({ episodeId: episode?.id || null }, snap));
  } else {
    openResult = await app.reader.openNovel(novel, openOptionsFromSnapshot({}, findWorkReadingSnapshot(app.state.progress,novel)));
  }
  if (!openResult) return false;
  if (typeof deps.closeSidebarAfterLibraryOpen === 'function') deps.closeSidebarAfterLibraryOpen(app);
  return true;
}

export async function revealLibraryQuickItemInList(app, item, deps = {}) {
  const novelId = String(item?.dataset?.novelId || '');
  const episodeId = String(item?.dataset?.episodeId || '');
  const quickNovel = findLibraryQuickNovel(app, novelId);
  const novel = quickNovel || findLibraryNovelByIdentity(app?.state || {}, novelId);
  const box = app?.els?.novelList || null;
  if (!novel || !box) return false;
  const categoryParts = quickNovel ? normalizeLibraryFocusedPath(novel.categoryPath).split('>').filter(Boolean) : getCategoryParts(novel);
  categoryParts.reduce((parts, part) => {
    parts.push(part);
    app.state.collapsedFolders.delete(parts.join('>'));
    return parts;
  }, []);
  if (episodeId && novel.isMultiFile) app.state.expandedEpisodeNovels.add(novel.id);
  if (quickNovel && deps.loadFocusedFolder) {
    const view = app.state.libraryViewMode;
    const generation = app.state.libraryViewGeneration;
    const path = categoryParts.join('>');
    const result = await deps.loadFocusedFolder(app, path, { resetScroll:true });
    if (!result?.loaded || app.state.libraryViewMode !== view || app.state.libraryViewGeneration !== generation ||
      app.state.libraryFocusedPath !== path) return false;
    persistLibraryUi(app.state);
    if (view === 'explorer') {
      window.requestAnimationFrame(() => highlightLibraryQuickTarget(app, novelId, episodeId));
      return true;
    }
  }
  if (app.state.libraryViewMode === 'explorer') {
    setSharedLibraryFocusedPath(app.state, categoryParts.join('>'), { mode:'explorer' });
    persistLibraryUi(app.state);
    if (typeof deps.renderLibrary === 'function') deps.renderLibrary(app, { source:'quick-reveal-explorer', resetScroll:true, followActive:false });
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => highlightLibraryQuickTarget(app, novelId, episodeId)));
    return true;
  }
  persistLibraryUi(app.state);
  const targetKey = episodeId ? `episode:${novelId}:${episodeId}` : `novel:${novelId}`;
  const getFiltered = typeof deps.getLibraryFilteredNovels === 'function' ? deps.getLibraryFilteredNovels : null;
  const filteredNovels = getFiltered ? getFiltered(app, { allowCache:false }) : [];
  const flattened = flattenLibraryTree(filteredNovels, {
    collapsedFolders: app.state.collapsedFolders,
    expandedEpisodeNovels: app.state.expandedEpisodeNovels,
    current: app.state.current,
    includeCollapsedChildren: false
  });
  const visibleRows = flattened.rows.filter(row => row?.visible !== false);
  const targetIndex = visibleRows.findIndex(row => row?.key === targetKey);
  if (targetIndex >= 0) {
    const metrics = getLibraryWindowDomMetrics(app, { lightweight:true });
    const rowHeight = Math.max(24, Math.min(160, Number(metrics.rowHeight) || 56));
    box.scrollTop = Math.max(0, Math.round(Math.max(0, targetIndex - 2) * rowHeight));
  }
  if (typeof deps.renderLibrary === 'function') deps.renderLibrary(app, { source:'quick-reveal', followActive:false });
  window.requestAnimationFrame(() => highlightLibraryQuickTarget(app, novelId, episodeId));
  return true;
}

function highlightLibraryQuickTarget(app, novelId, episodeId = '') {
  const selector = episodeId
    ? `.ep-item[data-novel-id="${cssEscape(novelId)}"][data-episode-id="${cssEscape(episodeId)}"]`
    : `.novel-item[data-novel-id="${cssEscape(novelId)}"]`;
  const el = app?.els?.novelList?.querySelector?.(selector);
  if (!el) return;
  try { el.scrollIntoView({ block:'center' }); } catch {}
  el.classList.add('library-quick-target-flash');
  window.setTimeout(() => el.classList.remove('library-quick-target-flash'), 1400);
}

function cssEscape(value) {
  const raw = String(value || '');
  if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(raw);
  return raw.replace(/[^a-zA-Z0-9_-]/g, ch => "\\" + ch);
}
