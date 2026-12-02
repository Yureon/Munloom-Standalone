import { filterLibraryNovels } from './library-model.mjs';

export const LIBRARY_CURRENT_SELECTION_PASS = 'v279-library-current-selection-split-pass';

export function getLibraryCurrentKey(app) {
  const current = app?.state?.current || null;
  if (!current) return '';
  return [String(current.novelId || ''), String(current.episodeId || ''), String(current.path || '')].join('::');
}

export function getLibraryFilteredNovels(app, options = {}) {
  const sourceRef = Array.isArray(app?.state?.novels) ? app.state.novels : [];
  const query = String(app?.state?.libraryFilter || '');
  const sourceLength = sourceRef.length;
  const cached = app?.state?.libraryFilteredNovelsCache || null;
  if (options.allowCache === true
      && cached
      && cached.sourceRef === sourceRef
      && cached.sourceLength === sourceLength
      && cached.query === query) {
    return cached.value;
  }
  const value = filterLibraryNovels(sourceRef, { query });
  if (app?.state) {
    app.state.libraryFilteredNovelsCache = {
      sourceRef,
      sourceLength,
      query,
      value,
      pass: LIBRARY_CURRENT_SELECTION_PASS,
      at: Date.now()
    };
  }
  return value;
}


export const LIBRARY_FILTERED_FOLDER_INDEX_PASS = 'v749-library-folder-search-pass';

function addFolderAncestors(target, path = '') {
  const parts = String(path || '').split('>').map(part => part.trim()).filter(Boolean);
  for (let i = 1; i <= parts.length; i += 1) target.add(parts.slice(0, i).join('>'));
}

export function getLibraryFilteredFolderIndex(app, filteredNovels = []) {
  const source = Array.isArray(app?.state?.libraryFolderIndexItems) ? app.state.libraryFolderIndexItems : [];
  const query = String(app?.state?.libraryFilter || '').trim().toLocaleLowerCase('ko-KR');
  if (!query) return source;
  const cached = app?.state?.libraryFilteredFolderIndexCache || null;
  if (cached && cached.sourceRef === source && cached.sourceLength === source.length && cached.query === query && cached.novelsRef === filteredNovels) return cached.value;
  const keep = new Set();
  for (const item of source) {
    const path = String(item?.path || item?.value || '').replaceAll('/', '>').replaceAll('\\\\', '>');
    const label = `${path} ${String(item?.value || '')}`.toLocaleLowerCase('ko-KR');
    if (label.includes(query)) addFolderAncestors(keep, path);
  }
  for (const novel of Array.isArray(filteredNovels) ? filteredNovels : []) addFolderAncestors(keep, novel?.categoryPath || (Array.isArray(novel?.category) ? novel.category.join('>') : ''));
  const value = source.filter(item => keep.has(String(item?.path || item?.value || '').replaceAll('/', '>').replaceAll('\\\\', '>')));
  if (app?.state) app.state.libraryFilteredFolderIndexCache = { sourceRef:source, sourceLength:source.length, query, novelsRef:filteredNovels, value, pass:LIBRARY_FILTERED_FOLDER_INDEX_PASS };
  return value;
}
