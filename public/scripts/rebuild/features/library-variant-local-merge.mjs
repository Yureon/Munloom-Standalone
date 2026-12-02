import { normalizeLibraryCatalog, resetLibraryDerivedCaches } from './library-load-state.mjs';

export const LIBRARY_VARIANT_LOCAL_MERGE_PASS = 'v724-library-variant-local-merge-pass';
const SHELF_CURSOR_PASS = 'v566-library-shelf-cursor-pass';

function text(value) { return String(value || '').trim(); }

export function libraryVariantIds(novel = {}) {
  return [...new Set([
    novel?.id,
    ...(Array.isArray(novel?.progressAliases) ? novel.progressAliases : []),
    ...(Array.isArray(novel?.variantMemberIds) ? novel.variantMemberIds : [])
  ].map(text).filter(Boolean))];
}

function overlaps(left = {}, right = {}) {
  const ids = new Set(libraryVariantIds(left));
  return libraryVariantIds(right).some(id => ids.has(id));
}

function decodeBase64Url(value = '') {
  const raw = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = raw + '='.repeat((4 - raw.length % 4) % 4);
  if (typeof globalThis.atob === 'function') return globalThis.atob(padded);
  if (typeof Buffer !== 'undefined') return Buffer.from(padded, 'base64').toString('utf8');
  return '';
}

function encodeBase64Url(value = '') {
  let encoded = '';
  if (typeof globalThis.btoa === 'function') encoded = globalThis.btoa(String(value));
  else if (typeof Buffer !== 'undefined') encoded = Buffer.from(String(value), 'utf8').toString('base64');
  if (!encoded) return '';
  return encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function shiftLibraryShelfCursor(cursor = '', delta = 0) {
  const value = String(cursor || '');
  const amount = Math.trunc(Number(delta) || 0);
  if (!value || !amount) return value;
  try {
    const parsed = JSON.parse(decodeBase64Url(value));
    if (!parsed || parsed.pass !== SHELF_CURSOR_PASS) return value;
    parsed.offset = Math.max(0, (Number(parsed.offset) || 0) + amount);
    return encodeBase64Url(JSON.stringify(parsed)) || value;
  } catch {
    return value;
  }
}

function groupIsFavorite(state = {}, novel = {}) {
  const favorites = state.favorites instanceof Set ? state.favorites : new Set(Array.isArray(state.favorites) ? state.favorites.map(String) : []);
  return libraryVariantIds(novel).some(id => favorites.has(id));
}

function groupIsRecent(state = {}, novel = {}) {
  const ids = new Set(libraryVariantIds(novel));
  return (Array.isArray(state.recents) ? state.recents : []).some(item => ids.has(text(item?.novelId || item?.id)));
}

function preserveLoadedEpisodes(state = {}, novel = {}) {
  if (!novel?.isMultiFile) return novel;
  const candidates = libraryVariantIds(novel)
    .map(id => state.novelById instanceof Map ? state.novelById.get(id) : null)
    .filter(Boolean);
  const cached = candidates.find(item => Array.isArray(item?.episodes) && item.episodes.length > 0);
  if (!cached) return novel;
  return { ...novel, episodes:cached.episodes, episodesLoaded:true };
}

export function applyLibraryVariantMergeInPlace(state = {}, sourceNovel = {}, candidateNovel = {}, rawPatch = {}) {
  if (!state || typeof state !== 'object') return { applied:false, reason:'state' };
  const items = Array.isArray(state.libraryShelfItems) ? state.libraryShelfItems : [];
  if (!items.length) return { applied:false, reason:'empty' };
  const patch = normalizeLibraryCatalog([rawPatch])[0];
  if (!patch?.id) return { applied:false, reason:'patch' };

  const sourceIndex = items.findIndex(item => overlaps(item, sourceNovel));
  const candidateIndex = items.findIndex(item => overlaps(item, candidateNovel));
  if (sourceIndex < 0 || candidateIndex < 0 || sourceIndex === candidateIndex) {
    return { applied:false, reason:'not-both-visible', sourceIndex, candidateIndex };
  }

  const merged = preserveLoadedEpisodes(state, patch);
  const mergedIds = new Set(libraryVariantIds(merged));
  const matchedIndexes = [];
  for (let index = 0; index < items.length; index += 1) {
    if (libraryVariantIds(items[index]).some(id => mergedIds.has(id))) matchedIndexes.push(index);
  }
  if (matchedIndexes.length < 2 || !matchedIndexes.includes(sourceIndex) || !matchedIndexes.includes(candidateIndex)) {
    return { applied:false, reason:'alias-mismatch', sourceIndex, candidateIndex, matchedIndexes };
  }

  const matchedFavorites = matchedIndexes.filter(index => groupIsFavorite(state, items[index])).length;
  const matchedRecents = matchedIndexes.filter(index => groupIsRecent(state, items[index])).length;
  const mergedFavorite = matchedFavorites > 0;
  const mergedRecent = matchedRecents > 0;
  const removeSet = new Set(matchedIndexes);
  const next = [];
  for (let index = 0; index < items.length; index += 1) {
    if (index === sourceIndex) next.push(merged);
    if (removeSet.has(index)) continue;
    next.push(items[index]);
  }

  const collapsedCount = Math.max(1, matchedIndexes.length - 1);
  state.libraryShelfCardRevision=null;
  state.libraryShelfItems = next;
  if (!state.libraryFullCatalogLoaded) state.novels = next.slice();
  if (state.novelById instanceof Map) state.novelById.set(String(merged.id), merged);
  state.libraryShelfTotal = Math.max(next.length, Math.max(0, Number(state.libraryShelfTotal) || items.length) - collapsedCount);
  state.libraryShelfLoadedCount = Math.max(next.length, Math.max(0, Number(state.libraryShelfLoadedCount) || items.length) - collapsedCount);
  state.libraryShelfNextCursor = shiftLibraryShelfCursor(state.libraryShelfNextCursor, -collapsedCount);
  if (state.libraryShelfCounts && typeof state.libraryShelfCounts === 'object') {
    const counts = { ...state.libraryShelfCounts };
    if (Number.isFinite(Number(counts.all))) counts.all = Math.max(0, Number(counts.all) - collapsedCount);
    if (Number.isFinite(Number(counts.favorites))) counts.favorites = Math.max(0, Number(counts.favorites) - Math.max(0, matchedFavorites - (mergedFavorite ? 1 : 0)));
    if (Number.isFinite(Number(counts.recent))) counts.recent = Math.max(0, Number(counts.recent) - Math.max(0, matchedRecents - (mergedRecent ? 1 : 0)));
    state.libraryShelfCounts = counts;
  }
  state.libraryShelfFacetsLoaded = false;
  state.libraryShelfFacetPatchPending = true;
  resetLibraryDerivedCaches(state);
  state.libraryVariantLocalMergeSerial = Math.max(0, Number(state.libraryVariantLocalMergeSerial) || 0) + 1;

  return {
    applied:true,
    pass:LIBRARY_VARIANT_LOCAL_MERGE_PASS,
    representativeId:String(merged.id || ''),
    sourceIndex,
    candidateIndex,
    matchedIndexes,
    collapsedCount,
    item:merged
  };
}
