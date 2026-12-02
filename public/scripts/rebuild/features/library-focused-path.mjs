export const LIBRARY_SHARED_FOCUS_PATH_PASS = 'v698-library-shared-focus-path-pass';

export function normalizeLibraryFocusedPath(value = '') {
  return String(value || '')
    .replace(/\\/g, '/')
    .replace(/\s*>\s*/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .map(part => part.trim())
    .filter(Boolean)
    .join('>');
}

function modePath(state = {}, mode = state?.libraryViewMode) {
  if (mode === 'explorer') return normalizeLibraryFocusedPath(state.libraryExplorerPath);
  if (mode === 'files') return normalizeLibraryFocusedPath(state.libraryTreeFocusPath);
  return '';
}

export function getSharedLibraryFocusedPath(state = {}, options = {}) {
  const mode = String(options.mode || state?.libraryViewMode || '');
  const shared = normalizeLibraryFocusedPath(state.libraryFocusedPath);
  const currentModePath = modePath(state, mode);
  return options.preferMode === true
    ? (currentModePath || shared)
    : (shared || currentModePath);
}

export function setSharedLibraryFocusedPath(state = {}, value = '', options = {}) {
  if (!state || typeof state !== 'object') return '';
  const key = normalizeLibraryFocusedPath(value);
  state.libraryFocusedPath = key;
  const mode = String(options.mode || state.libraryViewMode || '');
  if (mode === 'explorer' || options.mirrorExplorer === true) state.libraryExplorerPath = key;
  if (mode === 'files' || options.mirrorTree === true) state.libraryTreeFocusPath = key;
  return key;
}

export function syncSharedLibraryFocusedPathForViewSwitch(state = {}, fromMode = '', toMode = '') {
  if (!state || typeof state !== 'object') return { path:'', shared:false, pass:LIBRARY_SHARED_FOCUS_PATH_PASS };
  const from = String(fromMode || '');
  const to = String(toMode || '');
  const browsable = value => value === 'files' || value === 'explorer';
  if (!browsable(from) || !browsable(to)) {
    return { path:getSharedLibraryFocusedPath(state), shared:false, pass:LIBRARY_SHARED_FOCUS_PATH_PASS };
  }
  const path = modePath(state, from) || getSharedLibraryFocusedPath(state, { mode:from });
  setSharedLibraryFocusedPath(state, path, { mode:to });
  return { path, shared:true, pass:LIBRARY_SHARED_FOCUS_PATH_PASS };
}
