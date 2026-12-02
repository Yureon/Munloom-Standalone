// Runtime-neutral cleanup rules used by the server and the settings dialog.
const recordCheck = item => ({ kind:'record', novelId:String(item?.novelId || ''), episodeId:String(item?.episodeId || '') });
const novelCheck = id => ({ kind:'novel', novelId:String(id || '') });
export const cleanupCheckKey = check => JSON.stringify(check);

export function buildReadDataCleanupChecks(state = {}) {
  const progress = state.progress || {}, checks = [];
  for (const [id, snap] of Object.entries(progress.byNovel || {})) checks.push(recordCheck({ ...snap, novelId:snap?.novelId || id }));
  for (const snap of Object.values(progress.readMeta || {})) checks.push(recordCheck(snap));
  for (const item of [...(state.bookmarks || []), ...(state.recents || [])]) checks.push(recordCheck(item));
  for (const id of [...(state.favorites || []), ...Object.keys(state.novelUserTags || {})]) checks.push(novelCheck(id));
  if (progress.lastRead) checks.push(recordCheck(progress.lastRead));
  if (state.lastOpenedNovelId) checks.push(novelCheck(state.lastOpenedNovelId));
  for (const key of Object.keys(progress.positions || {})) checks.push({ kind:'position', key });
  for (const [workKey, snap] of Object.entries(progress.workAnchors || {})) checks.push({ kind:'anchor', workKey, novelId:String(snap?.novelId || '') });
  return [...new Map(checks.map(check => [cleanupCheckKey(check), check])).values()];
}

export function planReadDataCleanup(state = {}, isMissing) {
  const progress = state.progress || {};
  const byNovel = Object.entries(progress.byNovel || {}).filter(([id, snap]) => isMissing(recordCheck({ ...snap, novelId:snap?.novelId || id })));
  const readMeta = Object.entries(progress.readMeta || {}).filter(([, snap]) => isMissing(recordCheck(snap)));
  const bookmarks = (state.bookmarks || []).filter(item => isMissing(recordCheck(item)));
  const recents = (state.recents || []).filter(item => isMissing(recordCheck(item)));
  const favorites = Array.from(state.favorites || []).filter(id => isMissing(novelCheck(id)));
  const tags = Object.keys(state.novelUserTags || {}).filter(id => isMissing(novelCheck(id)));
  const positions = Object.keys(progress.positions || {}).filter(key => isMissing({ kind:'position', key }));
  const workAnchors = Object.keys(progress.workAnchors || {}).filter(workKey => isMissing({ kind:'anchor', workKey, novelId:String(progress.workAnchors[workKey]?.novelId || '') }));
  const lastRead = !!progress.lastRead && isMissing(recordCheck(progress.lastRead));
  const lastOpened = !!state.lastOpenedNovelId && isMissing(novelCheck(state.lastOpenedNovelId));
  const counts = { progress:byNovel.length + readMeta.length, bookmarks:bookmarks.length, recents:recents.length, favorites:favorites.length, tags:tags.length, positions:positions.length, workAnchors:workAnchors.length, lastRead:Number(lastRead), lastOpened:Number(lastOpened) };
  return { byNovel, readMeta, bookmarks, recents, favorites, tags, positions, workAnchors, lastRead, lastOpened, counts, total:Object.values(counts).reduce((sum, value) => sum + value, 0) };
}

export function applyReadDataCleanup(state, plan) {
  const progress = state.progress || {};
  for (const [key] of plan.byNovel) delete progress.byNovel[key];
  for (const [key] of plan.readMeta) delete progress.readMeta[key];
  for (const key of plan.positions) delete progress.positions[key];
  for (const key of plan.workAnchors) delete progress.workAnchors[key];
  if (plan.lastRead) progress.lastRead = null;
  if (plan.lastOpened) state.lastOpenedNovelId = null;
  const bookmarks = new Set(plan.bookmarks), recents = new Set(plan.recents), favorites = new Set(plan.favorites);
  state.bookmarks = (state.bookmarks || []).filter(item => !bookmarks.has(item));
  state.recents = (state.recents || []).filter(item => !recents.has(item));
  state.favorites = state.favorites instanceof Set
    ? new Set([...state.favorites].filter(id => !favorites.has(id)))
    : (state.favorites || []).filter(id => !favorites.has(id));
  for (const id of plan.tags) delete state.novelUserTags[id];
}

export function readDataCleanupBackup(state, plan) {
  const progress = state.progress || {};
  return {
    progress:{ byNovel:Object.fromEntries(plan.byNovel), readMeta:Object.fromEntries(plan.readMeta), positions:Object.fromEntries(plan.positions.map(key => [key, progress.positions[key]])), workAnchors:Object.fromEntries(plan.workAnchors.map(key => [key, progress.workAnchors[key]])), lastRead:plan.lastRead ? progress.lastRead : null },
    bookmarks:plan.bookmarks, recents:plan.recents, favorites:plan.favorites,
    userTags:state.userTags || [], novelUserTags:Object.fromEntries(plan.tags.map(id => [id, state.novelUserTags[id]]))
  };
}
