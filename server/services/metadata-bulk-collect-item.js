'use strict';

const METADATA_BULK_COLLECT_ITEM_PASS = 'v860-metadata-bulk-collect-item-pass';

function createMetadataBulkCollectItemProcessor(options = {}) {
  const { store, processSearchJob, autoApplyBestCandidate, selectAutoApplyCandidate, hasCachedCandidateCover, hydrateCompatibleCoverCandidate } = options;
  if (!store || typeof processSearchJob !== 'function' || typeof autoApplyBestCandidate !== 'function' || typeof selectAutoApplyCandidate !== 'function' || typeof hasCachedCandidateCover !== 'function' || typeof hydrateCompatibleCoverCandidate !== 'function') {
    throw new Error('metadata bulk collect item dependencies are required');
  }
  return async function processMetadataBulkCollectItem(job, novel, itemContext) {
    const outcome = { succeeded:0, empty:0, skipped:0, autoApplied:0, candidateOnly:0, recoveredApplied:0, pass:METADATA_BULK_COLLECT_ITEM_PASS };
    const refreshAll = job.mode === 'refresh' || job.bulkScope === 'refresh-all';
    const rediscoverAll = job.rediscoverAll === true;
    const existingApplied = store.getAppliedForNovel(novel);
    if (refreshAll) {
      if (!rediscoverAll && String(existingApplied?.providerId || '') === 'manual') outcome.skipped = 1;
      else {
        const result = await processSearchJob({ ...job, type:'collect', mode:'search', novel }, itemContext);
        if (result.applied) { outcome.succeeded = 1; if (result.autoApplied) outcome.autoApplied = 1; }
        else if ((result.candidates || []).length) { outcome.succeeded = 1; outcome.candidateOnly = 1; }
        else outcome.empty = 1;
      }
      return outcome;
    }
    if (existingApplied) { outcome.skipped = 1; return outcome; }
    // Explicit collection performs the same live search as the single-work
    // button. The shared search coordinator can still compose retained
    // candidates after providers run; stale candidates do not skip the search.
    const result = await processSearchJob({ ...job, type:'collect', mode:'search', novel }, itemContext);
    if (result.applied) { outcome.succeeded = 1; if (result.autoApplied) outcome.autoApplied = 1; }
    else if ((result.candidates || []).length || store.listCandidatesForNovel(novel, 30).length) { outcome.succeeded = 1; outcome.candidateOnly = 1; }
    else outcome.empty = 1;
    return outcome;
  };
}

module.exports = { METADATA_BULK_COLLECT_ITEM_PASS, createMetadataBulkCollectItemProcessor };
