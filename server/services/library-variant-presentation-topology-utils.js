'use strict';
const { variantTitleCandidateKeysForNovel } = require('./library-variant-service');

function presentationItemAliases(item) {
  return (Array.isArray(item && item.progressAliases) ? item.progressAliases : [item && item.id])
    .map(value => String(value || ''))
    .filter(Boolean);
}

function titleTopologyTokens(novel) {
  const keys = variantTitleCandidateKeysForNovel(novel);
  return [
    ...(Array.isArray(keys && keys.exact) ? keys.exact.map(key => `exact\0${key}`) : []),
    ...(Array.isArray(keys && keys.coarse) ? keys.coarse.map(key => `coarse\0${key}`) : [])
  ];
}

function titleTopologyTokenParts(token) {
  const value = String(token || '');
  const separator = value.indexOf('\0');
  if (separator < 0) return { kind:'', key:value };
  return { kind:value.slice(0, separator), key:value.slice(separator + 1) };
}

function presentationItemCompare(collator, left, right) {
  return collator.compare(String(left && left.title || ''), String(right && right.title || ''))
    || collator.compare(String(left && left.categoryPath || ''), String(right && right.categoryPath || ''));
}

function mergeSortedPresentationItems(left, right, collator) {
  const a = Array.isArray(left) ? left : [];
  const b = Array.isArray(right) ? right : [];
  const out = new Array(a.length + b.length);
  let ai = 0; let bi = 0; let oi = 0;
  while (ai < a.length && bi < b.length) {
    if (presentationItemCompare(collator, a[ai], b[bi]) <= 0) out[oi++] = a[ai++];
    else out[oi++] = b[bi++];
  }
  while (ai < a.length) out[oi++] = a[ai++];
  while (bi < b.length) out[oi++] = b[bi++];
  return out;
}

function addTopologyComponentIds(topology, novelId, target, visitedComponents = null) {
  const id = String(novelId || '');
  if (!id || !(target instanceof Set)) return;
  const members = topology && topology.componentById instanceof Map ? topology.componentById.get(id) : null;
  if (Array.isArray(members) && members.length) {
    if (visitedComponents?.has(members)) return;
    visitedComponents?.add(members);
    for (const memberId of members) if (memberId) target.add(String(memberId));
  } else target.add(id);
}

function updateTopologyTitleMembership(topology, novelId, oldTokens, newTokens) {
  if (!topology || !(topology.titleBuckets instanceof Map) || !(topology.titleKeysById instanceof Map)) return;
  const id = String(novelId || '');
  if (!id) return;
  const oldSet = new Set(Array.isArray(oldTokens) ? oldTokens : []);
  const newSet = new Set(Array.isArray(newTokens) ? newTokens : []);
  for (const token of oldSet) {
    if (newSet.has(token)) continue;
    const list = topology.titleBuckets.get(token);
    if (!Array.isArray(list)) continue;
    const next = list.filter(value => String(value || '') !== id);
    if (next.length) topology.titleBuckets.set(token, next);
    else topology.titleBuckets.delete(token);
  }
  for (const token of newSet) {
    if (oldSet.has(token)) continue;
    const list = Array.isArray(topology.titleBuckets.get(token)) ? topology.titleBuckets.get(token).slice() : [];
    if (!list.includes(id)) list.push(id);
    topology.titleBuckets.set(token, list);
  }
  topology.titleKeysById.set(id, [...newSet]);
}

function patchPresentationDisplayFields(item, rawNovel, changedFields = [], enrichNovel = novel => novel) {
  if (!item || !rawNovel) return false;
  const enriched = enrichNovel(rawNovel);
  const fields = new Set(Array.isArray(changedFields) ? changedFields : []);
  if (fields.has('genres')) item.genres = Array.isArray(enriched.genres) ? enriched.genres : [];
  if (fields.has('tags')) item.tags = Array.isArray(enriched.tags) ? enriched.tags : [];
  if (fields.has('publicationStatus')) item.publicationStatus = enriched.publicationStatus || '';
  if (fields.has('publicationYear')) item.publicationYear = enriched.publicationYear || null;
  if (fields.has('sourceLanguage')) item.sourceLanguage = enriched.sourceLanguage || '';
  if (fields.has('cover')) item.coverUrl = enriched.coverUrl || enriched.cover || '';
  if (enriched.metadata) item.metadata = enriched.metadata;
  else delete item.metadata;
  return true;
}

module.exports={patchPresentationDisplayFields,presentationItemAliases,titleTopologyTokens,mergeSortedPresentationItems,addTopologyComponentIds,updateTopologyTitleMembership,titleTopologyTokenParts};
