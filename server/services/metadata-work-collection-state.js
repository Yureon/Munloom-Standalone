'use strict';

// Store compact outcomes, not job objects or provider errors. Candidate/applied
// truth stays in the existing indexed metadata stores.
function createMetadataWorkCollectionState({ getState, changed, aliasesForNovel, getApplied, hasCandidate, maxRecords = 200000 }) {
  const records = new Map();
  const byAlias = new Map();
  const aliases = novel => aliasesForNovel(novel).filter(value => value && value !== 'undefined' && value !== 'null').map(value => String(value));
  function unindex(key, record) {
    for (const alias of record.aliases) {
      const keys = byAlias.get(alias); keys?.delete(key);
      if (!keys?.size) byAlias.delete(alias);
    }
  }
  function put(key, record) {
    if (records.has(key)) unindex(key, records.get(key));
    records.delete(key); records.set(key, record);
    for (const alias of record.aliases) {
      if (!byAlias.has(alias)) byAlias.set(alias, new Set());
      byAlias.get(alias).add(key);
    }
  }
  function remove(key) {
    const record = records.get(key); if (!record) return false;
    unindex(key, record); records.delete(key); delete getState().collectionFailures[key]; return true;
  }
  const state = getState();
  state.collectionFailures = state.collectionFailures && typeof state.collectionFailures === 'object' && !Array.isArray(state.collectionFailures) ? state.collectionFailures : {};
  for (const [key, record] of Object.entries(state.collectionFailures)) {
    if (!record || !Array.isArray(record.aliases) || !Number.isFinite(Date.parse(record.updatedAt))) { delete state.collectionFailures[key]; continue; }
    put(key, { aliases:aliases({ id:key, progressAliases:record.aliases }), updatedAt:record.updatedAt, reason:record.reason === 'empty' ? 'empty' : 'error' });
  }
  while (records.size > maxRecords) remove(records.keys().next().value);

  function recordOutcome(novel, failed, reason = 'error', updatedAt = new Date().toISOString()) {
    const ids = aliases(novel); if (!ids.length) return;
    const matching = new Set(ids.flatMap(alias => [...(byAlias.get(alias) || [])]));
    // Startup history import must never replace a newer retained outcome.
    if ([...matching].some(key => records.get(key).updatedAt > updatedAt)) return;
    let mutated = false;
    for (const key of matching) mutated = remove(key) || mutated;
    if (failed) {
      const record = { aliases:ids, updatedAt, reason:reason === 'empty' ? 'empty' : 'error' };
      const key = ids[0]; put(key, record); getState().collectionFailures[key] = record; mutated = true;
      while (records.size > maxRecords) remove(records.keys().next().value);
    }
    if (mutated) changed();
  }
  function get(novel) {
    let latest = null;
    for (const alias of aliases(novel)) for (const key of byAlias.get(alias) || []) {
      const record = records.get(key); if (!latest || record.updatedAt > latest.updatedAt) latest = record;
    }
    const applied = getApplied(novel);
    const failed = !!latest && (!applied || String(applied.updatedAt || '') < latest.updatedAt);
    return { failed, review:!applied && hasCandidate(novel), reason:failed ? latest.reason : '' };
  }
  function importHistory(jobs = []) {
    if (Number(getState().collectionHistoryVersion) >= 1) return;
    const ordered = [...jobs].sort((a,b) => String(a.finishedAt || a.updatedAt || '').localeCompare(String(b.finishedAt || b.updatedAt || '')));
    for (const job of ordered) {
      const time = job.finishedAt || job.updatedAt;
      if (!Number.isFinite(Date.parse(time))) continue;
      if (job.type === 'collect-bulk') {
        for (const failure of job.recentFailures || job.result?.recentFailures || []) if (failure.novelId) recordOutcome({ id:failure.novelId }, true, 'error', time);
      } else if (job.type === 'collect' && job.mode !== 'cover-retry' && job.novel && ['failed','completed'].includes(job.status)) {
        const empty = job.status === 'completed' && !job.result?.applied && Array.isArray(job.result?.candidates) && !job.result.candidates.length;
        recordOutcome(job.novel, job.status === 'failed' || empty, empty ? 'empty' : 'error', time);
      }
    }
    getState().collectionHistoryVersion = 1; changed();
  }
  return { get, recordOutcome, importHistory };
}

async function trackMetadataCollection(store, novel, task, context = {}) {
  try {
    const result = await task();
    if (context.signal?.aborted) return result;
    const found = !!result?.applied || !!result?.candidates?.length || store.hasCandidateForNovel?.(novel);
    store.recordCollectionOutcome?.(novel, !found, 'empty');
    return result;
  } catch (error) {
    if (!context.signal?.aborted && !['METADATA_JOB_CANCELLED','METADATA_QUEUE_STOPPED','ABORT_ERR'].includes(String(error?.code || '')) && error?.name !== 'AbortError') store.recordCollectionOutcome?.(novel, true, 'error');
    throw error;
  }
}

module.exports = { createMetadataWorkCollectionState, trackMetadataCollection };
