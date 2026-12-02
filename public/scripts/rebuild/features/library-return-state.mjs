import { getScopedStorageKey } from '../core/storage.mjs';
import { REBUILD_VERSION } from '../core/utils.mjs';
import { persistLibraryUi } from '../state/app-state.mjs';
import { libraryShelfFilterSignature } from './library-shelf-filters.mjs';
import { normalizeLibraryCatalog, resetLibraryDerivedCaches } from './library-load-state.mjs';
import { captureShelfScrollView } from './library-shelf-scroll-view.mjs';

export const LIBRARY_RETURN_STATE_PASS = 'v934-library-return-state-pass';
export const LIBRARY_RETURN_MAX_ITEMS = 480;
export const LIBRARY_RETURN_MAX_BYTES = 1024 * 1024;
export const LIBRARY_RETURN_MAX_AGE = 2 * 60 * 60 * 1000;

export function libraryShelfQueryKey(state = {}) {
  const scope = ['all','favorites','recent'].includes(state.libraryShelfScope) ? state.libraryShelfScope : 'all';
  const sort = ['title','recent','random'].includes(state.libraryShelfSort) ? state.libraryShelfSort : scope === 'recent' ? 'recent' : 'title';
  return [scope,sort,String(state.libraryShelfRandomSeed || ''),String(state.libraryFilter || '').trim(),libraryShelfFilterSignature(state.libraryShelfFilters)].join('::');
}

export function libraryAccessSignature(state = {}) {
  const snapshot = state.userAccessSnapshot;
  if (!state.userId || String(snapshot?.userId || '') !== String(state.userId) || snapshot.libraryAccessAllowed === false
      || snapshot.appPermissions?.libraryAccess === false || snapshot.libraryAccess?.mode === 'none') return '';
  return String(snapshot.accessSignature || `${snapshot.userId}:${snapshot.accessVersion || 1}:${snapshot.allNovelsAccessible === true || snapshot.libraryAccess?.mode === 'all' ? 'all' : snapshot.libraryAccess?.mode || 'restricted'}`);
}

function key(state) { return getScopedStorageKey('libraryReturn.v934', state.userStorageScope || state.userId); }
function storage() { try { return globalThis.sessionStorage; } catch { return null; } }
function byteSize(value) { return new TextEncoder().encode(value).byteLength; }

export function clearLibraryReturnState(state) {
  try { storage()?.removeItem(key(state)); } catch {}
}

export function captureLibraryReturnState(app, now = Date.now()) {
  const state = app?.state;
  if (app?.profile !== 'library' || !state?.libraryUiStateHydrated) return false;
  const signature = libraryAccessSignature(state);
  if (!signature) return false;
  persistLibraryUi(state);
  // A search belongs to this visit. A filtered list can include the query
  // in its key and cannot serve as a preview of the unfiltered return.
  if (String(state.libraryFilter || '').trim() || !state.libraryAdultPreferenceReady || state.libraryAdultPreferenceSaving) {
    clearLibraryReturnState(state);
    return false;
  }
  const mode = state.libraryViewMode;
  if (!['shelf','files','explorer'].includes(mode)) return false;
  let items = [];
  if (mode === 'shelf') {
    if (state.libraryShelfLoading || state.libraryReturnPreview || state.libraryShelfLoadedKey !== libraryShelfQueryKey(state)
        || state.libraryShelfAccessSignature !== signature) return false;
    const source = state.libraryShelfItems || [];
    if (!source.length || source.length > LIBRARY_RETURN_MAX_ITEMS) {
      clearLibraryReturnState(state);
      return false;
    }
    // Expanded episode arrays and text payloads have no role in a card preview.
    items = source.map(({ episodes, content, text, ...item }) => ({...item,episodes:[],episodesLoaded:!item.isMultiFile}));
  }
  const record = {
    version:1,build:REBUILD_VERSION,userId:String(state.userId),accessSignature:signature,at:now,mode,
    queryKey:libraryShelfQueryKey(state),focusedPath:String(state.libraryFocusedPath || state.libraryExplorerPath || state.libraryTreeFocusPath || ''),
    showAdultWorks:state.libraryShowAdultWorks !== false,policyRevision:String(state.libraryAdultPolicyRevision || ''),
    items,offset:Math.max(0,Number(state.libraryShelfDroppedCount)||0),total:Math.max(0,Number(state.libraryShelfTotal)||0),
    nextCursor:String(state.libraryShelfNextCursor || ''),snapshotRevision:String(state.libraryShelfSnapshotRevision || ''),pagingScope:String(state.libraryShelfPagingScope || ''),
    counts:state.libraryShelfCounts || {},shelfScrollView:mode === 'shelf' ? captureShelfScrollView(app.els?.novelList) : null,
    scrollAnchor:mode !== 'shelf' ? app.library?.captureScrollAnchor?.() || null : null
  };
  try {
    const serialized = JSON.stringify(record);
    if (byteSize(serialized) > LIBRARY_RETURN_MAX_BYTES) { clearLibraryReturnState(state); return false; }
    storage()?.setItem(key(state),serialized);
    return !!storage();
  } catch { return false; }
}

export function readLibraryReturnState(app, now = Date.now()) {
  const state = app?.state;
  if (app?.profile !== 'library' || !state?.libraryAdultPreferenceReady || !libraryAccessSignature(state)) return null;
  try {
    const raw = storage()?.getItem(key(state));
    if (!raw || raw.length > LIBRARY_RETURN_MAX_BYTES || byteSize(raw) > LIBRARY_RETURN_MAX_BYTES) return null;
    const record = JSON.parse(raw);
    if (record.version !== 1 || record.build !== REBUILD_VERSION || record.userId !== String(state.userId)
        || record.accessSignature !== libraryAccessSignature(state) || record.mode !== state.libraryViewMode
        || record.queryKey !== libraryShelfQueryKey(state) || !Number.isFinite(record.at) || record.at > now + 30000 || now-record.at > LIBRARY_RETURN_MAX_AGE
        || record.showAdultWorks !== (state.libraryShowAdultWorks !== false) || record.policyRevision !== String(state.libraryAdultPolicyRevision || '')
        || !Array.isArray(record.items) || record.items.length > LIBRARY_RETURN_MAX_ITEMS
        || !Number.isSafeInteger(record.offset) || record.offset < 0 || !Number.isSafeInteger(record.total) || record.total < 0
        || typeof record.nextCursor !== 'string' || typeof record.snapshotRevision !== 'string') return null;
    if (record.mode !== 'shelf' && record.focusedPath !== String(state.libraryFocusedPath || state.libraryExplorerPath || state.libraryTreeFocusPath || '')) return null;
    return record;
  } catch { return null; }
}

export function restoreLibraryReturnState(app) {
  const record = readLibraryReturnState(app);
  if (!record) return null;
  if (record.mode !== 'shelf') return record;
  const state = app.state;
  const items = normalizeLibraryCatalog(record.items);
  if (!items.length || new Set(items.map(item=>item.id)).size !== items.length) return null;
  state.libraryShelfCardRevision=null;
  state.libraryShelfItems = items;
  state.novels = items.slice();
  state.novelById = new Map(items.map(item=>[String(item.id),item]));
  state.libraryShelfDroppedCount = record.offset;
  state.libraryShelfLoadedCount = record.offset+items.length;
  state.libraryShelfTotal = record.total;
  state.libraryShelfNextCursor = record.nextCursor;
  state.libraryShelfSnapshotRevision = record.snapshotRevision;
  state.libraryShelfPagingScope = String(record.pagingScope || '').slice(0,160);
  state.libraryShelfLiveSeek = null;
  state.libraryShelfCounts = record.counts;
  state.libraryShelfLoadedKey = record.queryKey;
  state.libraryShelfAccessSignature = record.accessSignature;
  state.libraryShelfLoading = false;
  state.libraryShelfAppendFrom = -1;
  state.libraryCatalogMode = 'shelf';
  state.libraryReturnPreview = true;
  resetLibraryDerivedCaches(state);
  if (state.libraryNavigationTarget) state.libraryNavigationTarget.shelfPending = false;
  app.library?.render?.({source:'library-return-preview',followActive:false,resetScroll:false,shelfScrollView:record.shelfScrollView});
  return record;
}
