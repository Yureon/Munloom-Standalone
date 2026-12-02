import { clearLibraryBulkSelectionState } from './library-bulk-selection.mjs';
import { resetLibraryDerivedCaches } from './library-load-state.mjs';

function buttonFor(app) { return app.els?.libraryAdultToggle || globalThis.document?.getElementById?.('library-adult-toggle'); }
export function syncLibraryAdultToggle(app) {
  const button = buttonFor(app);
  if (!button) return;
  const show = app.state.libraryShowAdultWorks !== false;
  button.setAttribute('aria-checked', String(show));
  button.disabled = !app.state.libraryAdultPreferenceReady || !!app.state.libraryAdultPreferenceSaving;
  button.title = show ? '성인 작품을 숨기려면 끄세요.' : '성인 작품을 표시하려면 켜세요.';
  const label = button.querySelector('[data-adult-state]');
  if (label) label.textContent = show ? '표시' : '숨김';
}
export async function restoreLibraryAdultPreference(app) {
  if (typeof app.api?.get !== 'function') return;
  if (app.state.libraryAdultPreferenceRequest) return app.state.libraryAdultPreferenceRequest;
  const request = app.api.get('/api/library/display-preference').then(data => {
    if (typeof data?.preference?.showAdultWorks !== 'boolean') throw Error('성인 표시 설정을 불러오지 못했습니다.');
    const previous = app.state.libraryShowAdultWorks;
    const policyChanged = typeof app.state.libraryAdultPolicyRevision === 'string' && typeof data.policyRevision === 'string'
      && app.state.libraryAdultPolicyRevision !== data.policyRevision;
    app.state.libraryShowAdultWorks = data.preference.showAdultWorks;
    if (typeof data.policyRevision === 'string') app.state.libraryAdultPolicyRevision = data.policyRevision;
    app.state.libraryAdultPreferenceReady = true;
    if (policyChanged || (typeof previous === 'boolean' && previous !== data.preference.showAdultWorks)) resetLibraryAdultDisplayCaches(app);
    syncLibraryAdultToggle(app);
    return data.preference;
  }).finally(() => { if (app.state.libraryAdultPreferenceRequest === request) app.state.libraryAdultPreferenceRequest = null; });
  app.state.libraryAdultPreferenceRequest = request;
  return request;
}
export function resetLibraryAdultDisplayCaches(app) {
  const state = app.state;
  clearLibraryBulkSelectionState(app, { reason:'adult-display-change' });
  for (const key of ['libraryShelfAbortController','libraryFullCatalogAbortController','libraryFocusedFolderAbortController','libraryFolderIndexAbortController','libraryShelfFacetsAbortController']) state[key]?.abort?.();
  for (const key of ['libraryShelfRequestSerial','libraryFocusedFolderGeneration','libraryFolderIndexGeneration','libraryFullCatalogGeneration','libraryShelfFacetsRequestSerial']) state[key] = (Number(state[key]) || 0) + 1;
  for (const key of ['libraryShelfRequestPromise','libraryFocusedFolderRequestPromise','libraryFocusedFolderRequest','libraryFolderIndexRequest','libraryFullCatalogRequest']) state[key] = null;
  for (const key of ['libraryFocusedFolderLoaded','libraryFocusedFolderLoading','libraryFocusedFolderLoadingGeneration']) state[key]?.clear?.();
  state.libraryFocusedFolderCache?.clear?.(); state.libraryFocusedFolderCacheLru = [];
  state.libraryFullCatalogLoaded = false; state.libraryFolderIndexLoaded = false;
  state.libraryFolderIndexItems = []; state.libraryFolderIndexTotal = 0;
  state.libraryShelfCardRevision=null;
  state.libraryShelfItems = []; state.novels = []; state.novelById = new Map();
  state.libraryViewSnapshots = {}; state.libraryShelfSnapshotRevision = ''; state.libraryShelfLoadedKey = '';
  state.libraryShelfFacetsLoaded = false; state.libraryShelfFacetsRequest = null; state.libraryShelfFacetsKey = '';
  state.libraryShelfFacetBrowser = {}; state.libraryShelfTagPage = null; state.libraryShelfTagSearch = null;
  state.libraryShelfTagDistribution = null; state.libraryShelfFacetTotals = {};
  state.libraryShelfFacetsLoading = false; state.libraryShelfFacetNovelTotal = 0;
  state.libraryShelfCounts = {}; state.libraryShelfTotal = 0;
  state.libraryShelfFacets = {}; state.libraryShelfLoading = false;
  state.libraryTreeNextCursor = ''; state.libraryTreeModelCache = null;
  resetLibraryDerivedCaches(state);
}
export function installLibraryAdultDisplay(app, on) {
  const button = buttonFor(app);
  if (!button) return;
  syncLibraryAdultToggle(app);
  on(button, 'click', async () => {
    if (!app.state.libraryAdultPreferenceReady || app.state.libraryAdultPreferenceSaving || app.state.libraryBulkSelectionBusy) return;
    app.state.libraryAdultPreferenceSaving = true; syncLibraryAdultToggle(app);
    const before = app.state.libraryShowAdultWorks !== false;
    let saved = false;
    try {
      const data = await app.api.post('/api/library/display-preference', { showAdultWorks:!before });
      if (typeof data?.preference?.showAdultWorks !== 'boolean') throw Error('성인 표시 설정을 저장하지 못했습니다.');
      app.state.libraryShowAdultWorks = data.preference.showAdultWorks;
      saved = true;
      resetLibraryAdultDisplayCaches(app); syncLibraryAdultToggle(app);
      app.library?.render?.({ source:'adult-display-change', followActive:false });
      await app.library?.load?.({ source:'adult-display-change' });
    } catch (error) {
      void import('./ui.mjs').then(({ toast }) => toast(app, 'error', saved ? '설정은 저장됨 · 목록 재조회 실패' : '성인 표시 설정 변경 실패', error.message || String(error)));
    } finally { app.state.libraryAdultPreferenceSaving = false; syncLibraryAdultToggle(app); }
  });
}
