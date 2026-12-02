const { ensurePlainObject } = require('./state-normalizer-core');
const { sanitizeRecentList } = require('./state-normalizer-lists');
const {MAX_LIBRARY_ID_LENGTH}=require('../utils/library-identifiers');

// Mutations refer only to the books changed on this device. A stale device
// must never replace the other device's entire recent list when opening a book.
function validRecentChanges(value) {
  if (!ensurePlainObject(value)) return false;
  if (Object.keys(value).some(key => !['upsert', 'removeNovelIds', 'removeItems'].includes(key))) return false;
  const invalidItem=item=>!ensurePlainObject(item) || typeof item.novelId!=='string' || !item.novelId || item.novelId.length>MAX_LIBRARY_ID_LENGTH || (item.episodeId!=null && (typeof item.episodeId!=='string' || item.episodeId.length>MAX_LIBRARY_ID_LENGTH));
  if (value.upsert !== undefined && (!Array.isArray(value.upsert) || value.upsert.length > 80 || value.upsert.some(invalidItem))) return false;
  if (value.removeNovelIds !== undefined && (!Array.isArray(value.removeNovelIds) || value.removeNovelIds.length > 200 || value.removeNovelIds.some(id => typeof id !== 'string' || !id || id.length > MAX_LIBRARY_ID_LENGTH))) return false;
  if (value.removeItems !== undefined && (!Array.isArray(value.removeItems) || value.removeItems.length > 200 || value.removeItems.some(invalidItem))) return false;
  return true;
}

function applyRecentChanges(current, changes) {
  if (!validRecentChanges(changes)) return sanitizeRecentList(current);
  const removed = new Set(changes.removeNovelIds || []);
  let next = sanitizeRecentList(current).filter(item => !removed.has(item.novelId));
  const itemKeys = new Set((changes.removeItems || []).map(item => JSON.stringify([item.novelId,item.episodeId || ''])));
  if (itemKeys.size) next = next.filter(item => !itemKeys.has(JSON.stringify([item.novelId,item.episodeId || ''])));
  for (const item of sanitizeRecentList(changes.upsert || [])) {
    const matches = saved => saved.novelId === item.novelId && (!item.episodeId || saved.episodeId === item.episodeId);
    // A delayed open retry cannot displace a newer open on another device.
    if (next.some(saved => matches(saved) && saved.ts > item.ts)) continue;
    next = [item, ...next.filter(saved => !matches(saved))];
  }
  return next.sort((a, b) => b.ts - a.ts).slice(0, 200);
}

module.exports = { validRecentChanges, applyRecentChanges };
