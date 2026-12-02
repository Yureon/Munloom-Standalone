import { normalizeLibraryCatalog, resetLibraryDerivedCaches } from './library-load-state.mjs';

export const READER_LIBRARY_BRIDGE_PASS = 'v867-reader-library-bridge-pass';
export const READER_LIBRARY_FULL_UPGRADE_PASS = 'v867-reader-library-full-upgrade-pass';

function ensureNovelMap(state = {}) {
  if (!(state.novelById instanceof Map)) state.novelById = new Map();
  if (!Array.isArray(state.novels)) state.novels = [];
  return state.novelById;
}

function upsertReaderNovel(app, incoming) {
  const id = String(incoming?.id || '');
  if (!id) return null;
  const map = ensureNovelMap(app.state);
  const existing = map.get(id) || null;
  const keepEpisodes = existing && Array.isArray(existing.episodes) && existing.episodes.length > 0;
  const merged = {
    ...(existing || {}),
    ...incoming,
    episodes: keepEpisodes ? existing.episodes : (Array.isArray(incoming.episodes) ? incoming.episodes : []),
    episodesLoaded: keepEpisodes || incoming.episodesLoaded === true || !incoming.isMultiFile
  };
  map.set(id, merged);
  const index = app.state.novels.findIndex(item => String(item?.id || '') === id);
  if (index >= 0) app.state.novels[index] = merged;
  else app.state.novels.push(merged);
  return merged;
}

export async function ensureReaderNovelLoaded(app, novelId) {
  const id = String(novelId || '');
  if (!id) return null;
  const map = ensureNovelMap(app.state);
  const existing = map.get(id) || null;
  if (existing) return existing;
  app.state.readerNovelLoadRequests ||= new Map();
  if (app.state.readerNovelLoadRequests.has(id)) return app.state.readerNovelLoadRequests.get(id);
  const request = app.api.novelMeta(id).then(payload => {
    const normalized = normalizeLibraryCatalog(payload?.novel ? [payload.novel] : [])[0] || null;
    if (!normalized) return null;
    normalized.episodesLoaded = normalized.episodesLoaded === true || !normalized.isMultiFile;
    return upsertReaderNovel(app, normalized);
  }).finally(() => app.state.readerNovelLoadRequests?.delete?.(id));
  app.state.readerNovelLoadRequests.set(id, request);
  return request;
}

export async function ensureReaderNovelEpisodesLoaded(app, novelOrId) {
  const id = typeof novelOrId === 'string' ? novelOrId : String(novelOrId?.id || '');
  let novel = typeof novelOrId === 'object' && novelOrId ? novelOrId : ensureNovelMap(app.state).get(id) || null;
  if (!novel) novel = await ensureReaderNovelLoaded(app, id);
  if (!novel || !novel.isMultiFile) return novel;
  if (novel.episodesLoaded === true && Array.isArray(novel.episodes) && novel.episodes.length) return novel;
  if (novel._episodesRequest) return novel._episodesRequest;
  novel._episodesRequest = (async () => {
    const payload = await app.api.novelEpisodes(novel.id);
    const normalized = normalizeLibraryCatalog([{ ...novel, episodes:payload?.episodes || [], episodesLoaded:true }])[0];
    novel.episodes = normalized?.episodes || [];
    novel.episodeCount = Number(normalized?.episodeCount || novel.episodeCount || novel.episodes.length) || novel.episodes.length;
    novel.episodesLoaded = true;
    delete novel._episodesRequest;
    resetLibraryDerivedCaches(app.state);
    return novel;
  })().catch(error => {
    delete novel._episodesRequest;
    throw error;
  });
  return novel._episodesRequest;
}

export function installReaderLibraryBridge(app) {
  let upgradePromise = null;
  const ensureFullLibraryRuntime = async () => {
    if (app.library && app.library !== bridge && app.library.__readerBridge !== true) return app.library;
    if (upgradePromise) return upgradePromise;
    upgradePromise = Promise.all([
      import('../state/app-state.mjs'),
      import('./library.mjs')
    ]).then(([stateModule, module]) => {
      stateModule.hydrateLibraryUiState(app.state);
      module.installLibrary(app);
      document.documentElement?.setAttribute?.('data-reader-library-full-upgrade-pass', READER_LIBRARY_FULL_UPGRADE_PASS);
      return app.library;
    }).finally(() => { upgradePromise = null; });
    return upgradePromise;
  };
  const upgradeCall = method => (...args) => ensureFullLibraryRuntime().then(runtime => runtime?.[method]?.(...args));
  const bridge = {
    __readerBridge:true,
    pass:READER_LIBRARY_BRIDGE_PASS,
    ensureNovelLoaded: novelId => ensureReaderNovelLoaded(app, novelId),
    ensureNovelEpisodes: novel => ensureReaderNovelEpisodesLoaded(app, novel),
    // Reader pages have no active library workspace. Rendering is intentionally a
    // no-op until a feature explicitly asks for the full Library runtime.
    render(){ return false; },
    captureScrollAnchor(){ return null; },
    preloadDiagnostics: upgradeCall('preloadDiagnostics'),
    load: upgradeCall('load'),
    loadShelf: upgradeCall('loadShelf'),
    loadFullCatalog: upgradeCall('loadFullCatalog'),
    switchView: upgradeCall('switchView'),
    setShelfScope: upgradeCall('setShelfScope'),
    getRenderDiagnostics(){ return null; },
    getFallbackDiagnostics(){ return null; },
    getVirtualTrialDiagnostics(){ return null; },
    getRowHeightDiagnostics(){ return null; }
  };
  app.library = bridge;
  document.documentElement?.setAttribute?.('data-reader-library-bridge-pass', READER_LIBRARY_BRIDGE_PASS);
  return bridge;
}
