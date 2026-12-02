'use strict';
const {sourceCompatible}=require('./metadata-source-identity');

const {
  aliasList,
  normalizeWorkKey,
  normalizeText,
  nowIso,
  id,
  candidateRecency,
  candidateTimestampMs,
  estimateCandidateLogicalBytes,
  metadataContentFingerprint,
  candidateContentKey,
  candidateIdentityPairs,
  candidateIdentityTokens
} = require('./metadata-store-record-utils');

const METADATA_CANDIDATE_RECORD_MANAGER_PASS = 'v827-metadata-candidate-record-manager-pass';

function createMetadataCandidateRecordManager(options = {}) {
  const getCandidateState = typeof options.getCandidateState === 'function' ? options.getCandidateState : () => ({});
  const getAppliedState = typeof options.getAppliedState === 'function' ? options.getAppliedState : () => ({});
  const isProtectedCandidateId = typeof options.isProtectedCandidateId === 'function' ? options.isProtectedCandidateId : () => false;
  const maxCandidates = Math.max(1000, Math.min(500000, Number(options.maxCandidates) || 20000));
  const maxCandidatesPerWork = Math.max(5, Math.min(100, Number(options.maxCandidatesPerWork) || 30));
  const maxCandidateResidentBytes = Math.max(8 * 1024 * 1024, Math.min(256 * 1024 * 1024, Number(options.maxCandidateResidentBytes) || 48 * 1024 * 1024));

  let candidateIdsByAlias = new Map();
  let candidateIdsByWorkKey = new Map();
  let candidateIdsByContentKey = new Map();
  let candidateIdsByIdentity = new Map();
  let candidateEvictionHeap = [];
  let candidateLogicalBytes = new Map();
  let totalCandidateLogicalBytes = 0;
  let candidateResidentCount = 0;
  let coverAccessIndex = new Map();
  let coverAccessDirty = true;
  const metrics = {
    rebuilds:0,
    recordSets:0,
    recordDeletes:0,
    coverRebuilds:0,
    coverInvalidations:0,
    perWorkEvictions:0,
    globalEvictions:0,
    protectionRefreshes:0,
    coverMutations:0
  };

  function heapSwap(values, left, right) { const value = values[left]; values[left] = values[right]; values[right] = value; }
  function candidateRetentionCompare(left, right) {
    return Number(!!left.protected) - Number(!!right.protected)
      || candidateTimestampMs(left.candidate) - candidateTimestampMs(right.candidate)
      || String(left.id || '').localeCompare(String(right.id || ''));
  }
  function heapPush(values, value, compare) {
    values.push(value);
    let index = values.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (compare(values[parent], values[index]) <= 0) break;
      heapSwap(values, parent, index); index = parent;
    }
  }
  function heapPop(values, compare) {
    if (!values.length) return null;
    const first = values[0];
    const last = values.pop();
    if (values.length) {
      values[0] = last;
      let index = 0;
      while (true) {
        const left = index * 2 + 1; const right = left + 1; let smallest = index;
        if (left < values.length && compare(values[left], values[smallest]) < 0) smallest = left;
        if (right < values.length && compare(values[right], values[smallest]) < 0) smallest = right;
        if (smallest === index) break;
        heapSwap(values, index, smallest); index = smallest;
      }
    }
    return first;
  }
  function pushEvictionEntry(record) {
    if (!record || !record.id) return;
    heapPush(candidateEvictionHeap, { id:String(record.id), candidate:record, protected:isProtectedCandidateId(record.id) }, candidateRetentionCompare);
  }
  function popCurrentEvictionCandidate() {
    const candidates = getCandidateState() || {};
    while (candidateEvictionHeap.length) {
      const entry = heapPop(candidateEvictionHeap, candidateRetentionCompare);
      if (!entry || candidates[entry.id] !== entry.candidate) continue;
      const protectedNow = !!isProtectedCandidateId(entry.id);
      if (protectedNow !== !!entry.protected) {
        heapPush(candidateEvictionHeap, { ...entry, protected:protectedNow }, candidateRetentionCompare);
        metrics.protectionRefreshes += 1;
        continue;
      }
      return entry.candidate;
    }
    return null;
  }

  function getIndexIds(map, key) {
    const value = map.get(String(key || ''));
    if (!value) return [];
    return Array.isArray(value) ? value : [value];
  }
  function addIndexId(map, key, idValue) {
    const normalizedKey = String(key || ''); const normalizedId = String(idValue || '');
    if (!normalizedKey || !normalizedId) return;
    const current = map.get(normalizedKey);
    if (!current) { map.set(normalizedKey, normalizedId); return; }
    if (Array.isArray(current)) { if (!current.includes(normalizedId)) current.push(normalizedId); return; }
    if (current !== normalizedId) map.set(normalizedKey, [current, normalizedId]);
  }
  function removeIndexId(map, key, idValue) {
    const normalizedKey = String(key || ''); const normalizedId = String(idValue || '');
    if (!normalizedKey || !normalizedId) return;
    const current = map.get(normalizedKey);
    if (!current) return;
    if (!Array.isArray(current)) { if (current === normalizedId) map.delete(normalizedKey); return; }
    const next = current.filter(idValue => idValue !== normalizedId);
    if (!next.length) map.delete(normalizedKey);
    else if (next.length === 1) map.set(normalizedKey, next[0]);
    else map.set(normalizedKey, next);
  }
  function identityIndexKeys(record) {
    const providerId = String(record && record.providerId || '');
    if (!providerId) return [];
    const keys = [];
    for (const pair of candidateIdentityPairs(record)) {
      if (pair.remoteId) keys.push(`${providerId}|remote:${pair.remoteId}`);
      if (pair.sourceUrl) keys.push(`${providerId}|url:${pair.sourceUrl}`);
    }
    return Array.from(new Set(keys));
  }
  function contentIndexKey(record) {
    if (!record) return '';
    const fingerprint = String(record.contentFingerprint || metadataContentFingerprint(record.data || {}));
    return candidateContentKey(record.providerId, fingerprint);
  }
  function indexRecord(record) {
    if (!record || !record.id) return;
    const candidateId = String(record.id);
    for (const alias of Array.isArray(record.aliases) ? record.aliases : []) addIndexId(candidateIdsByAlias, String(alias || ''), candidateId);
    if (record.workKey) addIndexId(candidateIdsByWorkKey, String(record.workKey), candidateId);
    addIndexId(candidateIdsByContentKey, contentIndexKey(record), candidateId);
    for (const key of identityIndexKeys(record)) addIndexId(candidateIdsByIdentity, key, candidateId);
  }
  function unindexRecord(record) {
    if (!record || !record.id) return;
    const candidateId = String(record.id);
    for (const alias of Array.isArray(record.aliases) ? record.aliases : []) removeIndexId(candidateIdsByAlias, String(alias || ''), candidateId);
    if (record.workKey) removeIndexId(candidateIdsByWorkKey, String(record.workKey), candidateId);
    removeIndexId(candidateIdsByContentKey, contentIndexKey(record), candidateId);
    for (const key of identityIndexKeys(record)) removeIndexId(candidateIdsByIdentity, key, candidateId);
  }
  function invalidateCoverAccess() {
    if (!coverAccessDirty) metrics.coverInvalidations += 1;
    coverAccessDirty = true;
  }
  function setRecord(record) {
    if (!record || !record.id) return null;
    const candidates = getCandidateState() || {};
    const candidateId = String(record.id);
    const previous = candidates[candidateId];
    if (!previous) candidateResidentCount += 1;
    if (previous) {
      unindexRecord(previous);
      totalCandidateLogicalBytes = Math.max(0, totalCandidateLogicalBytes - Math.max(0, Number(candidateLogicalBytes.get(candidateId)) || 0));
    }
    candidates[candidateId] = record;
    indexRecord(record);
    const logicalBytes = estimateCandidateLogicalBytes(record);
    candidateLogicalBytes.set(candidateId, logicalBytes);
    totalCandidateLogicalBytes += logicalBytes;
    pushEvictionEntry(record);
    invalidateCoverAccess();
    metrics.recordSets += 1;
    return record;
  }
  function deleteRecord(candidateId) {
    const candidates = getCandidateState() || {};
    const key = String(candidateId || ''); const previous = candidates[key];
    if (!previous) return null;
    unindexRecord(previous); delete candidates[key];
    candidateResidentCount = Math.max(0, candidateResidentCount - 1);
    totalCandidateLogicalBytes = Math.max(0, totalCandidateLogicalBytes - Math.max(0, Number(candidateLogicalBytes.get(key)) || 0));
    candidateLogicalBytes.delete(key); invalidateCoverAccess(); metrics.recordDeletes += 1;
    return previous;
  }
  function rebuildIndexes() {
    candidateIdsByAlias = new Map(); candidateIdsByWorkKey = new Map(); candidateIdsByContentKey = new Map(); candidateIdsByIdentity = new Map();
    candidateEvictionHeap = []; candidateLogicalBytes = new Map(); totalCandidateLogicalBytes = 0; candidateResidentCount = 0;
    for (const record of Object.values(getCandidateState() || {})) {
      indexRecord(record); candidateResidentCount += 1;
      const candidateId = String(record && record.id || ''); const logicalBytes = estimateCandidateLogicalBytes(record);
      if (candidateId) candidateLogicalBytes.set(candidateId, logicalBytes);
      totalCandidateLogicalBytes += logicalBytes; pushEvictionEntry(record);
    }
    invalidateCoverAccess(); metrics.rebuilds += 1;
    return getStats();
  }
  function candidateMatchesNovel(candidate, novel) {
    if (!candidate || !novel) return false;
    const aliases = new Set(aliasList(novel));
    if ((candidate.aliases || []).some(alias => aliases.has(String(alias)))) return sourceCompatible(candidate,novel);
    if (!sourceCompatible(candidate,novel)) return false;
    const keys = new Set([normalizeWorkKey(novel.title, novel.author), normalizeWorkKey(novel.title, '')]);
    return keys.has(String(candidate.workKey || ''));
  }
  function hasCandidateForNovel(novel) {
    for (const alias of aliasList(novel)) if (candidateIdsByAlias.has(alias)) return true;
    return [normalizeWorkKey(novel && novel.title, novel && novel.author),normalizeWorkKey(novel && novel.title, '')]
      .some(key=>getIndexIds(candidateIdsByWorkKey,key).some(id=>candidateMatchesNovel(getCandidateState()[id],novel)));
  }
  function pruneForWork(workKey, extraCandidateIds = []) {
    const removed = []; const key = String(workKey || ''); if (!key) return removed;
    const extras = Array.isArray(extraCandidateIds) ? extraCandidateIds : [extraCandidateIds];
    const ids = Array.from(new Set([...getIndexIds(candidateIdsByWorkKey, key), ...extras.map(value => String(value || '')).filter(Boolean)]));
    if (ids.length <= maxCandidatesPerWork) return removed;
    const candidates = getCandidateState() || {};
    const sorted = ids.map(candidateId => candidates[candidateId]).filter(Boolean)
      .sort((a,b) => Number(isProtectedCandidateId(b.id)) - Number(isProtectedCandidateId(a.id)) || candidateRecency(b).localeCompare(candidateRecency(a)) || String(b.id || '').localeCompare(String(a.id || '')));
    const keep = new Set(sorted.slice(0, maxCandidatesPerWork).map(candidate => String(candidate.id)));
    for (const candidate of sorted) if (!keep.has(String(candidate.id))) { deleteRecord(candidate.id); removed.push(candidate.id); }
    metrics.perWorkEvictions += removed.length;
    return removed;
  }
  function prune(force = false) {
    const removed = [];
    const overLimit = () => candidateResidentCount > maxCandidates || totalCandidateLogicalBytes > maxCandidateResidentBytes;
    if (!force && !overLimit()) return removed;
    while (overLimit()) {
      const candidate = popCurrentEvictionCandidate(); if (!candidate) break;
      deleteRecord(candidate.id); removed.push(candidate.id);
    }
    metrics.globalEvictions += removed.length;
    return removed;
  }
  function findReusableCandidate(novel, provider, clean) {
    const providerId = String(provider && provider.id || ''); const remoteId = String(clean && clean.remoteId || ''); const sourceUrl = String(clean && clean.sourceUrl || '');
    if (!providerId) return null;
    const fingerprint = metadataContentFingerprint(clean || {}); const candidates = getCandidateState() || {};
    if (remoteId || sourceUrl) {
      const identityIds = new Set();
      if (remoteId) for (const candidateId of getIndexIds(candidateIdsByIdentity, `${providerId}|remote:${remoteId}`)) identityIds.add(candidateId);
      if (sourceUrl) for (const candidateId of getIndexIds(candidateIdsByIdentity, `${providerId}|url:${sourceUrl}`)) identityIds.add(candidateId);
      const identityMatches = Array.from(identityIds).map(candidateId => candidates[candidateId]).filter(candidate => candidate && candidateMatchesNovel(candidate, novel)).sort((a,b) => candidateRecency(b).localeCompare(candidateRecency(a)));
      for (const candidate of identityMatches) {
        const candidateFingerprint = String(candidate.contentFingerprint || metadataContentFingerprint(candidate.data || {}));
        if (candidateFingerprint === fingerprint) return { candidate, splitSharedIdentity:false };
        const pairs = candidateIdentityPairs(candidate);
        const remainingPairs = pairs.filter(pair => !((remoteId && pair.remoteId === remoteId) || (sourceUrl && pair.sourceUrl === sourceUrl)));
        if (remainingPairs.length) return { candidate, splitSharedIdentity:true, remainingPairs };
        return { candidate, splitSharedIdentity:false };
      }
    }
    const candidate = getIndexIds(candidateIdsByContentKey, candidateContentKey(providerId, fingerprint)).map(candidateId => candidates[candidateId])
      .filter(item => item && candidateMatchesNovel(item, novel))
      .sort((a,b) => Number(isProtectedCandidateId(b.id)) - Number(isProtectedCandidateId(a.id)) || candidateRecency(b).localeCompare(candidateRecency(a)))[0] || null;
    return candidate ? { candidate, splitSharedIdentity:false } : null;
  }
  function splitSharedCandidateIdentity(candidate, remainingPairs) {
    if (!candidate || !Array.isArray(remainingPairs) || !remainingPairs.length) return null;
    const primary = remainingPairs.find(pair => pair.remoteId && pair.sourceUrl) || remainingPairs[0];
    const clone = {
      ...candidate, id:id('mc_'), remoteId:String(primary && primary.remoteId || ''), sourceUrl:String(primary && primary.sourceUrl || ''),
      sourceIdentityPairs:remainingPairs.slice(0, 32), createdAt:candidate.createdAt || nowIso(), updatedAt:candidate.updatedAt || candidate.createdAt || nowIso(),
      data:{ ...(candidate.data || {}), remoteId:String(primary && primary.remoteId || ''), sourceUrl:String(primary && primary.sourceUrl || '') }
    };
    clone.sourceIdentities = candidateIdentityTokens(clone); setRecord(clone); return clone;
  }
  function listCandidatesForNovel(novel, limit = 30) {
    const ids = new Set(); const candidates = getCandidateState() || {};
    for (const alias of aliasList(novel)) for (const candidateId of getIndexIds(candidateIdsByAlias, alias)) if (candidateId) ids.add(candidateId);
    for (const workKey of [normalizeWorkKey(novel && novel.title, novel && novel.author), normalizeWorkKey(novel && novel.title, '')]) for (const candidateId of getIndexIds(candidateIdsByWorkKey, workKey)) if (candidateId) ids.add(candidateId);
    const unique = new Map();
    for (const candidate of Array.from(ids).map(candidateId => candidates[candidateId]).filter(item => item && candidateMatchesNovel(item, novel)).sort((a,b) => candidateRecency(b).localeCompare(candidateRecency(a)) || String(b.id || '').localeCompare(String(a.id || '')))) {
      const fingerprint = String(candidate.contentFingerprint || metadataContentFingerprint(candidate.data || {})); const key = candidateContentKey(candidate.providerId, fingerprint); const existing = unique.get(key);
      if (!existing || (isProtectedCandidateId(candidate.id) && !isProtectedCandidateId(existing.id))) unique.set(key, candidate);
    }
    return Array.from(unique.values()).sort((a,b) => candidateRecency(b).localeCompare(candidateRecency(a)) || String(b.id || '').localeCompare(String(a.id || ''))).slice(0, Math.max(1, Math.min(100, Number(limit) || 30)));
  }

  function addCoverAccess(record) {
    const assetId = normalizeText(record && record.data && record.data.coverAssetId, 128);
    if (!/^[a-f0-9]{64}$/.test(assetId)) return;
    const current = coverAccessIndex.get(assetId) || { aliases:new Set(), workKeys:new Set() };
    for (const alias of Array.isArray(record.aliases) ? record.aliases : []) current.aliases.add(String(alias));
    if (record.workKey) current.workKeys.add(String(record.workKey));
    coverAccessIndex.set(assetId, current);
  }
  function rebuildCoverAccessIndex() {
    coverAccessIndex = new Map();
    for (const record of Object.values(getAppliedState() || {})) addCoverAccess(record);
    for (const record of Object.values(getCandidateState() || {})) addCoverAccess(record);
    coverAccessDirty = false; metrics.coverRebuilds += 1;
  }
  function ensureCoverAccessIndex() { if (coverAccessDirty) rebuildCoverAccessIndex(); }
  function hasCoverAsset(assetId) { ensureCoverAccessIndex(); return coverAccessIndex.has(String(assetId || '').toLowerCase()); }
  function createCoverAccessScope(novels) {
    const aliases = new Set(); const workKeys = new Set();
    for (const novel of Array.isArray(novels) ? novels : []) {
      for (const alias of aliasList(novel)) aliases.add(alias);
      workKeys.add(normalizeWorkKey(novel && novel.title, novel && novel.author)); workKeys.add(normalizeWorkKey(novel && novel.title, ''));
    }
    return { aliases, workKeys, novelCount:Array.isArray(novels) ? novels.length : 0 };
  }
  function canAccessCoverWithScope(assetId, scope) {
    ensureCoverAccessIndex(); const access = coverAccessIndex.get(String(assetId || '').toLowerCase()); if (!access || !scope) return false;
    const aliases = scope.aliases instanceof Set ? scope.aliases : new Set(); const workKeys = scope.workKeys instanceof Set ? scope.workKeys : new Set();
    for (const alias of access.aliases) if (aliases.has(alias)) return true;
    for (const workKey of access.workKeys) if (workKeys.has(workKey)) return true;
    return false;
  }
  function canAccessCover(assetId, novels) { return canAccessCoverWithScope(assetId, createCoverAccessScope(novels)); }
  function updateCover(candidateId, cover) {
    const candidate = (getCandidateState() || {})[String(candidateId || '')]; if (!candidate) return null;
    const next = { ...candidate, data:{ ...(candidate.data || {}) } };
    next.data.coverAssetId = normalizeText(cover && cover.assetId, 128) || null;
    next.data.coverUrl = normalizeText(cover && cover.url, 2048) || null;
    next.data.coverMime = normalizeText(cover && cover.mime, 120) || null;
    delete next.coverError;
    next.contentFingerprint = metadataContentFingerprint(next.data || {});
    setRecord(next); metrics.coverMutations += 1; return next;
  }
  function getStats() {
    return {
      pass:METADATA_CANDIDATE_RECORD_MANAGER_PASS,
      residentCandidateCount:candidateResidentCount,
      residentCandidateLogicalBytes:totalCandidateLogicalBytes,
      indexes:{ aliases:candidateIdsByAlias.size, workKeys:candidateIdsByWorkKey.size, contentKeys:candidateIdsByContentKey.size, identities:candidateIdsByIdentity.size },
      coverAssets:coverAccessDirty ? null : coverAccessIndex.size,
      coverAccessDirty,
      limits:{ maxCandidates, maxCandidatesPerWork, maxCandidateResidentBytes },
      ...metrics
    };
  }
  return { setRecord, deleteRecord, rebuildIndexes, candidateMatchesNovel, hasCandidateForNovel, pruneForWork, prune, findReusableCandidate, splitSharedCandidateIdentity, listCandidatesForNovel, markCoverAccessDirty:invalidateCoverAccess, rebuildCoverAccessIndex, hasCoverAsset, createCoverAccessScope, canAccessCoverWithScope, canAccessCover, updateCover, getStats };
}

module.exports = { METADATA_CANDIDATE_RECORD_MANAGER_PASS, createMetadataCandidateRecordManager };
