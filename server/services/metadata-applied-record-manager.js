'use strict';

const { performance } = require('perf_hooks');
const { aliasList, normalizeWorkKey } = require('./metadata-store-record-utils');
const {isSourceAlias,sourceCompatible}=require('./metadata-source-identity');

const METADATA_APPLIED_RECORD_MANAGER_PASS = 'v824-metadata-applied-record-manager-pass';
const V677_METADATA_APPLIED_PROVENANCE_PASS = 'v677-metadata-applied-provenance-pass';

function createMetadataAppliedRecordManager(options = {}) {
  const getAppliedState = typeof options.getAppliedState === 'function' ? options.getAppliedState : () => ({});
  const getCandidateState = typeof options.getCandidateState === 'function' ? options.getCandidateState : () => ({});
  const getAppliedRevision = typeof options.getAppliedRevision === 'function' ? options.getAppliedRevision : () => 0;
  const cloneJson = typeof options.cloneJson === 'function' ? options.cloneJson : value => value == null ? value : JSON.parse(JSON.stringify(value));
  const onCoverAccessDirty = typeof options.onCoverAccessDirty === 'function' ? options.onCoverAccessDirty : () => {};
  const presentationChangeLimit = Math.max(64, Math.min(16384, Number(options.presentationChangeLimit) || 4096));
  const groupingSensitiveFields = new Set(Array.isArray(options.groupingSensitiveFields) ? options.groupingSensitiveFields.map(String) : ['title','author','synopsis']);
  const groupLocalFields = new Set(Array.isArray(options.groupLocalFields) ? options.groupLocalFields.map(String) : ['cover']);

  let aliasIndex = new Map();
  let workKeyIndex = new Map();
  let recordIdsByCandidateId = new Map();
  let appliedRecordCount = 0;
  const presentationChanges = [];
  const pendingPresentationChanges = new Map();
  const metrics = {
    indexRebuilds:0,
    recordsIndexed:0,
    recordSets:0,
    recordDeletes:0,
    linkedSnapshotReads:0,
    linkedSnapshotRecords:0,
    provenanceHydrations:0,
    presentationCalculations:0,
    presentationIncrementalEntries:0,
    presentationFullEntries:0,
    presentationChangesEmitted:0,
    presentationJournalOverflows:0,
    presentationLookupComplete:0,
    presentationLookupIncomplete:0,
    totalMutationMs:0,
    lastMutationMs:0,
    lastMutationAt:0,
    lastIndexRebuildMs:0,
    lastPresentationRevision:0
  };

  function getIndexIds(map, key) {
    const value = map.get(String(key || ''));
    if (!value) return [];
    return value instanceof Set ? Array.from(value) : [String(value)];
  }
  function addIndexId(map, key, idValue) {
    const normalizedKey = String(key || '');
    const id = String(idValue || '');
    if (!normalizedKey || !id) return;
    const existing = map.get(normalizedKey);
    if (!existing) map.set(normalizedKey, id);
    else if (existing instanceof Set) existing.add(id);
    else if (existing !== id) map.set(normalizedKey, new Set([existing, id]));
  }
  function removeIndexId(map, key, idValue) {
    const normalizedKey = String(key || '');
    const id = String(idValue || '');
    const existing = map.get(normalizedKey);
    if (!existing) return;
    if (existing instanceof Set) {
      existing.delete(id);
      if (!existing.size) map.delete(normalizedKey);
      else if (existing.size === 1) map.set(normalizedKey, existing.values().next().value);
    } else if (existing === id) map.delete(normalizedKey);
  }
  function candidateReferenceIds(record) {
    return Array.from(new Set([
      String(record && record.candidateId || ''),
      String(record && record.coverCandidateId || '')
    ].filter(Boolean)));
  }
  function indexRecord(recordId, record) {
    const normalizedId = String(recordId || record && record.id || '');
    if (!normalizedId || !record) return;
    for (const alias of new Set([record.novelId, ...(Array.isArray(record.aliases) ? record.aliases : [])])) addIndexId(aliasIndex, String(alias || ''), normalizedId);
    if (record.workKey) addIndexId(workKeyIndex, String(record.workKey), normalizedId);
    for (const candidateId of candidateReferenceIds(record)) addIndexId(recordIdsByCandidateId, candidateId, normalizedId);
    metrics.recordsIndexed += 1;
  }
  function unindexRecord(recordId, record) {
    const normalizedId = String(recordId || record && record.id || '');
    if (!normalizedId || !record) return;
    for (const alias of new Set([record.novelId, ...(Array.isArray(record.aliases) ? record.aliases : [])])) removeIndexId(aliasIndex, String(alias || ''), normalizedId);
    if (record.workKey) removeIndexId(workKeyIndex, String(record.workKey), normalizedId);
    for (const candidateId of candidateReferenceIds(record)) removeIndexId(recordIdsByCandidateId, candidateId, normalizedId);
  }
  function rebuildIndexes() {
    const started = performance.now();
    aliasIndex = new Map();
    workKeyIndex = new Map();
    recordIdsByCandidateId = new Map();
    appliedRecordCount = 0;
    const applied = getAppliedState() || {};
    for (const recordId of Object.keys(applied)) { indexRecord(recordId, applied[recordId]); appliedRecordCount += 1; }
    metrics.indexRebuilds += 1;
    metrics.lastIndexRebuildMs = Number((performance.now() - started).toFixed(3));
    return getIndexStats();
  }
  function indexedRecordId(index, key) {
    const ids = getIndexIds(index, key);
    return ids.length ? ids[ids.length - 1] : '';
  }
  function findRecordIdForNovel(novel) {
    const owned = getOwnedAppliedForNovel(novel);
    if (owned) return String(owned.id);
    for (const alias of aliasList(novel)) {
      const ids=getIndexIds(aliasIndex,alias);
      const recordId = isSourceAlias(alias) ? (ids.length===1?ids[0]:'') : indexedRecordId(aliasIndex, alias);
      if (recordId && sourceCompatible(getAppliedState()[recordId],novel)) return recordId;
    }
    const exact = normalizeWorkKey(novel && novel.title, novel && novel.author);
    const exactRecordId = indexedRecordId(workKeyIndex, exact);
    if (exactRecordId && sourceCompatible(getAppliedState()[exactRecordId],novel)) return exactRecordId;
    const titleOnly = normalizeWorkKey(novel && novel.title, '');
    const titleRecordId=indexedRecordId(workKeyIndex, titleOnly);
    return titleRecordId && sourceCompatible(getAppliedState()[titleRecordId],novel) ? titleRecordId : '';
  }
  function getAppliedForNovel(novel) {
    const recordId = findRecordIdForNovel(novel);
    return recordId ? getAppliedState()[recordId] || null : null;
  }
  function getOwnedAppliedForNovel(novel) {
    const novelId = String(novel && novel.id || '');
    if (!novelId) return null;
    const applied = getAppliedState();
    const ids = getIndexIds(aliasIndex, novelId);
    for (let index = ids.length - 1; index >= 0; index -= 1) {
      const record = applied[ids[index]];
      if (record && String(record.novelId || '') === novelId) return record;
    }
    return null;
  }
  function linkedRecordIdsForCandidate(candidateId) {
    return getIndexIds(recordIdsByCandidateId, candidateId);
  }
  function linkedRecordIdsForCandidates(candidateIds) {
    const ids = new Set();
    for (const candidateId of Array.isArray(candidateIds) ? candidateIds : [candidateIds]) {
      for (const recordId of linkedRecordIdsForCandidate(candidateId)) ids.add(recordId);
    }
    return Array.from(ids);
  }
  function referenceSnapshotPresent(record, candidateId) {
    const id = String(candidateId || '');
    if (!id || !record) return true;
    if (String(record.candidateId || '') === id && String(record.candidateSnapshot && record.candidateSnapshot.id || '') !== id) return false;
    if (String(record.coverCandidateId || '') === id && String(record.coverCandidateSnapshot && record.coverCandidateSnapshot.id || '') !== id) return false;
    return true;
  }
  function isProtectedCandidateId(candidateId) {
    const id = String(candidateId || '');
    if (!id) return false;
    const applied = getAppliedState();
    for (const recordId of linkedRecordIdsForCandidate(id)) {
      if (!referenceSnapshotPresent(applied[recordId], id)) return true;
    }
    return false;
  }
  function protectedCandidateIds() {
    const protectedIds = new Set();
    for (const candidateId of recordIdsByCandidateId.keys()) if (isProtectedCandidateId(candidateId)) protectedIds.add(candidateId);
    return protectedIds;
  }
  function compactCandidateProvenance(candidate, fallback = {}) {
    const source = candidate || {};
    return {
      id:String(source.id || fallback.id || ''),
      providerId:String(source.providerId || fallback.providerId || ''),
      providerName:String(source.providerName || fallback.providerName || ''),
      sourceUrl:String(source.sourceUrl || fallback.sourceUrl || ''),
      remoteId:String(source.remoteId || fallback.remoteId || ''),
      matchScore:Math.max(0, Math.min(1, Number(source.matchScore != null ? source.matchScore : fallback.matchScore) || 0)),
      direct:!!(source.direct != null ? source.direct : fallback.direct),
      updatedAt:String(source.updatedAt || source.createdAt || fallback.updatedAt || ''),
      pass:V677_METADATA_APPLIED_PROVENANCE_PASS
    };
  }
  function ensureProvenanceSnapshots() {
    let changed = 0;
    const applied = getAppliedState();
    const candidates = getCandidateState();
    for (const record of Object.values(applied || {})) {
      if (!record || !record.id) continue;
      const primaryId = String(record.candidateId || '');
      if (primaryId && String(record.candidateSnapshot && record.candidateSnapshot.id || '') !== primaryId) {
        record.candidateSnapshot = compactCandidateProvenance(candidates[primaryId], {
          id:primaryId, providerId:record.providerId, sourceUrl:record.sourceUrl, updatedAt:record.updatedAt
        });
        changed += 1;
      }
      const coverId = String(record.coverCandidateId || '');
      if (coverId && String(record.coverCandidateSnapshot && record.coverCandidateSnapshot.id || '') !== coverId) {
        record.coverCandidateSnapshot = compactCandidateProvenance(candidates[coverId], {
          id:coverId, providerId:record.coverProviderId, sourceUrl:record.coverSourceUrl, updatedAt:record.updatedAt
        });
        changed += 1;
      }
    }
    metrics.provenanceHydrations += changed;
    return changed;
  }
  function snapshotRecordsForCandidateIds(candidateIds) {
    const recordIds = linkedRecordIdsForCandidates(candidateIds);
    const applied = getAppliedState();
    const snapshots = recordIds.map(recordId => {
      const record = applied[recordId];
      return record ? [recordId, cloneJson(record)] : null;
    }).filter(Boolean);
    metrics.linkedSnapshotReads += 1;
    metrics.linkedSnapshotRecords += snapshots.length;
    return snapshots;
  }
  function presentationFieldForDataKey(key) {
    const value = String(key || '');
    if (['coverAssetId','coverUrl','coverRemoteUrl'].includes(value)) return 'cover';
    return value;
  }
  function calculatePresentationChange(previous, next) {
    metrics.presentationCalculations += 1;
    const previousData = previous && previous.data && typeof previous.data === 'object' ? previous.data : {};
    const nextData = next && next.data && typeof next.data === 'object' ? next.data : {};
    const changedFields = new Set();
    for (const key of previousData===nextData ? [] : new Set([...Object.keys(previousData), ...Object.keys(nextData)])) {
      if (JSON.stringify(previousData[key]) !== JSON.stringify(nextData[key])) changedFields.add(presentationFieldForDataKey(key));
    }
    const previousMeta = previous ? [previous.providerId, previous.sourceUrl, previous.fields, previous.candidateId, previous.coverCandidateId] : null;
    const nextMeta = next ? [next.providerId, next.sourceUrl, next.fields, next.candidateId, next.coverCandidateId] : null;
    if (JSON.stringify(previousMeta) !== JSON.stringify(nextMeta)) changedFields.add('$metadata');
    const bindingChanged=!!(previous&&next&&(previous.novelId!==next.novelId||JSON.stringify(previous.aliases||[])!==JSON.stringify(next.aliases||[])));
    if(bindingChanged)changedFields.add('$metadata');
    const novelIds = Array.from(new Set([
      previous && previous.novelId,
      next && next.novelId,
      ...(Array.isArray(previous && previous.aliases) ? previous.aliases : []),
      ...(Array.isArray(next && next.aliases) ? next.aliases : [])
    ].map(value => String(value || '')).filter(value=>value&&!isSourceAlias(value)))).slice(0, 1024);
    const presenceChanged = !!previous !== !!next;
    const groupingSensitive = presenceChanged || bindingChanged || Array.from(changedFields).some(field => groupingSensitiveFields.has(field));
    const groupLocal = !groupingSensitive && Array.from(changedFields).some(field => groupLocalFields.has(field));
    return { novelIds, changedFields:Array.from(changedFields), groupingSensitive, groupLocal, presenceChanged };
  }
  function rememberPendingPresentationChange(recordId, previous, next) {
    const key = String(recordId || '');
    if (!key) return;
    const change = calculatePresentationChange(previous, next);
    const existing = pendingPresentationChanges.get(key);
    if (!existing) {
      pendingPresentationChanges.set(key, change);
      return;
    }
    pendingPresentationChanges.set(key, {
      novelIds:Array.from(new Set([...(existing.novelIds || []), ...(change.novelIds || [])])).slice(0, 1024),
      changedFields:Array.from(new Set([...(existing.changedFields || []), ...(change.changedFields || [])])),
      groupingSensitive:!!(existing.groupingSensitive || change.groupingSensitive),
      groupLocal:!!(existing.groupLocal || change.groupLocal),
      presenceChanged:!!(existing.presenceChanged || change.presenceChanged)
    });
  }
  function setRecord(recordId, record) {
    const started = performance.now();
    const key = String(recordId || record && record.id || '');
    if (!key || !record) return null;
    const applied = getAppliedState();
    const previous = applied[key];
    rememberPendingPresentationChange(key, previous || null, record);
    if (previous) unindexRecord(key, previous);
    else appliedRecordCount += 1;
    applied[key] = record;
    indexRecord(key, record);
    onCoverAccessDirty();
    metrics.recordSets += 1;
    metrics.lastMutationMs = Number((performance.now() - started).toFixed(3));
    metrics.totalMutationMs = Number((metrics.totalMutationMs + metrics.lastMutationMs).toFixed(3));
    metrics.lastMutationAt = Date.now();
    return record;
  }
  function deleteRecord(recordId) {
    const started = performance.now();
    const key = String(recordId || '');
    const applied = getAppliedState();
    const previous = applied[key];
    if (!previous) return null;
    rememberPendingPresentationChange(key, previous, null);
    unindexRecord(key, previous);
    delete applied[key];
    appliedRecordCount = Math.max(0, appliedRecordCount - 1);
    onCoverAccessDirty();
    metrics.recordDeletes += 1;
    metrics.lastMutationMs = Number((performance.now() - started).toFixed(3));
    metrics.totalMutationMs = Number((metrics.totalMutationMs + metrics.lastMutationMs).toFixed(3));
    metrics.lastMutationAt = Date.now();
    return previous;
  }
  function appendPresentationChange(revision, recordIds) {
    const ids = Array.isArray(recordIds) ? recordIds.map(String).filter(Boolean) : [String(recordIds || '')].filter(Boolean);
    let entry;
    if (!ids.length) {
      entry = { revision, full:true, changes:[] };
      pendingPresentationChanges.clear();
    } else {
      const changes = [];
      let complete = true;
      for (const id of ids) {
        const change = pendingPresentationChanges.get(id);
        pendingPresentationChanges.delete(id);
        if (!change) { complete = false; break; }
        changes.push({ recordId:id, ...change });
      }
      entry = complete ? { revision, full:false, changes } : { revision, full:true, changes:[] };
      if (!complete) pendingPresentationChanges.clear();
    }
    presentationChanges.push(entry);
    if (entry.full) metrics.presentationFullEntries += 1;
    else {
      metrics.presentationIncrementalEntries += 1;
      metrics.presentationChangesEmitted += entry.changes.length;
    }
    metrics.lastPresentationRevision = Math.max(0, Number(revision) || 0);
    while (presentationChanges.length > presentationChangeLimit) {
      presentationChanges.shift();
      metrics.presentationJournalOverflows += 1;
    }
    return entry;
  }
  function getPresentationChangesSince(revision) {
    const fromRevision = Math.max(0, Number(revision) || 0);
    const toRevision = Math.max(0, Number(getAppliedRevision()) || 0);
    if (fromRevision >= toRevision) {
      metrics.presentationLookupComplete += 1;
      return { complete:true, fromRevision, toRevision, changes:[] };
    }
    const entries = presentationChanges.filter(entry => Number(entry.revision) > fromRevision);
    if (!entries.length) {
      metrics.presentationLookupIncomplete += 1;
      return { complete:false, fromRevision, toRevision, changes:[] };
    }
    let expected = fromRevision + 1;
    const changes = [];
    for (const entry of entries) {
      if (Number(entry.revision) !== expected || entry.full) {
        metrics.presentationLookupIncomplete += 1;
        return { complete:false, fromRevision, toRevision, changes:[] };
      }
      changes.push(...(Array.isArray(entry.changes) ? entry.changes : []));
      expected += 1;
    }
    if (expected - 1 !== toRevision) {
      metrics.presentationLookupIncomplete += 1;
      return { complete:false, fromRevision, toRevision, changes:[] };
    }
    metrics.presentationLookupComplete += 1;
    return { complete:true, fromRevision, toRevision, changes };
  }
  function getIndexStats() {
    return {
      aliases:aliasIndex.size,
      workKeys:workKeyIndex.size,
      candidateLinks:recordIdsByCandidateId.size
    };
  }
  function getStatus() {
    return {
      pass:METADATA_APPLIED_RECORD_MANAGER_PASS,
      presentationChangeLimit,
      presentationJournalEntries:presentationChanges.length,
      pendingPresentationChanges:pendingPresentationChanges.size,
      recordCount:appliedRecordCount,
      indexes:getIndexStats(),
      metrics:{ ...metrics }
    };
  }

  return {
    rebuildIndexes,
    candidateReferenceIds,
    linkedRecordIdsForCandidate,
    linkedRecordIdsForCandidates,
    isProtectedCandidateId,
    protectedCandidateIds,
    compactCandidateProvenance,
    ensureProvenanceSnapshots,
    snapshotRecordsForCandidateIds,
    setRecord,
    deleteRecord,
    findRecordIdForNovel,
    getAppliedForNovel,
    getOwnedAppliedForNovel,
    appendPresentationChange,
    getPresentationChangesSince,
    getIndexStats,
    getStatus,
    pass:METADATA_APPLIED_RECORD_MANAGER_PASS
  };
}

module.exports = {
  METADATA_APPLIED_RECORD_MANAGER_PASS,
  V677_METADATA_APPLIED_PROVENANCE_PASS,
  createMetadataAppliedRecordManager
};
