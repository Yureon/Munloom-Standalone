export const CLIENT_ACCESS_STATE_FILTER_PASS = 'v860-client-access-state-boundary-pass';

function positionBelongsToAllowedNovel(key, allowed) {
  const raw = String(key || '');
  if (!raw.startsWith('pos-')) return false;
  const body = raw.slice(4);
  for (const novelId of allowed) {
    if (body === novelId || body.startsWith(`${novelId}-`)) return true;
  }
  return false;
}

function countProgressEntries(progress = {}) {
  return Number(Boolean(progress?.lastRead))
    + Object.keys(progress?.byNovel || {}).length
    + Object.keys(progress?.readMeta || {}).length
    + Object.keys(progress?.positions || {}).length;
}

export function filterLocalStateForAllowedNovelIds(state, allowedNovelIds = []) {
  if (!state) return null;
  const allowed = new Set((Array.isArray(allowedNovelIds) ? allowedNovelIds : []).map(value => String(value || '')).filter(Boolean));
  const progress = state.progress && typeof state.progress === 'object' ? state.progress : {};
  const before = {
    progress:countProgressEntries(progress),
    favorites:state.favorites instanceof Set ? state.favorites.size : 0,
    recents:Array.isArray(state.recents) ? state.recents.length : 0,
    bookmarks:Array.isArray(state.bookmarks) ? state.bookmarks.length : 0,
    novelUserTags:state.novelUserTags && typeof state.novelUserTags === 'object' ? Object.keys(state.novelUserTags).length : 0
  };
  const next = { lastRead:null, byNovel:{}, readMeta:{}, positions:{} };
  if (progress.lastRead?.novelId && allowed.has(String(progress.lastRead.novelId))) next.lastRead = progress.lastRead;
  for (const [novelId, value] of Object.entries(progress.byNovel || {})) if (allowed.has(String(novelId))) next.byNovel[novelId] = value;
  for (const [key, value] of Object.entries(progress.readMeta || {})) if (value?.novelId && allowed.has(String(value.novelId))) next.readMeta[key] = value;
  for (const [key, value] of Object.entries(progress.positions || {})) if (positionBelongsToAllowedNovel(key, allowed)) next.positions[key] = value;
  if(progress.workAnchors) {
    const workKeys=new Set([...(state.novels || []),...(state.libraryShelfItems || []),...Array.from(state.novelById?.values?.() || [])].filter(n=>allowed.has(String(n?.id))).map(n=>n?.workKey).filter(Boolean));
    next.workAnchors=Object.fromEntries(Object.entries(progress.workAnchors).filter(([key,snap])=>workKeys.has(key) || allowed.has(String(snap?.novelId))));
  }
  state.progress = next;
  if (state.favorites instanceof Set) state.favorites = new Set(Array.from(state.favorites).filter(id => allowed.has(String(id))));
  if (Array.isArray(state.recents)) state.recents = state.recents.filter(item => allowed.has(String(item?.novelId || item?.id || '')));
  if (Array.isArray(state.bookmarks)) state.bookmarks = state.bookmarks.filter(item => allowed.has(String(item?.novelId || '')));
  if (state.novelUserTags && typeof state.novelUserTags === 'object') {
    state.novelUserTags = Object.fromEntries(Object.entries(state.novelUserTags).filter(([novelId]) => allowed.has(String(novelId))));
  }
  if (state.shared && typeof state.shared === 'object') {
    state.shared = {
      ...state.shared,
      progress:state.progress,
      bookmarks:Array.isArray(state.bookmarks) ? state.bookmarks : [],
      recents:Array.isArray(state.recents) ? state.recents : [],
      favorites:Array.from(state.favorites instanceof Set ? state.favorites : []),
      novelUserTags:state.novelUserTags && typeof state.novelUserTags === 'object' ? state.novelUserTags : {}
    };
  }
  const after = {
    progress:countProgressEntries(state.progress),
    favorites:state.favorites instanceof Set ? state.favorites.size : 0,
    recents:Array.isArray(state.recents) ? state.recents.length : 0,
    bookmarks:Array.isArray(state.bookmarks) ? state.bookmarks.length : 0,
    novelUserTags:state.novelUserTags && typeof state.novelUserTags === 'object' ? Object.keys(state.novelUserTags).length : 0
  };
  const removed = Object.fromEntries(Object.keys(before).map(key => [key, Math.max(0, before[key] - after[key])]));
  const removedTotal = Object.values(removed).reduce((sum, value) => sum + value, 0);
  state.clientAccessStateFilter = { pass:CLIENT_ACCESS_STATE_FILTER_PASS, allowedNovelCount:allowed.size, before, after, removed, removedTotal, at:Date.now() };
  return state.clientAccessStateFilter;
}
