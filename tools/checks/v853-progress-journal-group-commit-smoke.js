#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const stateNormalizer = require('../../server/services/state-normalizer');
const { createSyncStateService } = require('../../server/services/sync-state-service');
const { createStateWriteService } = require('../../server/services/state-write-service');
const { createSyncPolicyService } = require('../../server/services/sync-policy-service');

function body(index, novelId = 'batch-novel') {
  return {
    snapshot:{ novelId, episodeId:'ep-1', chunk:index, totalChunks:100, ratio:index / 100, ts:1700001000000 + index, sourceDeviceId:'device-12345678' },
    updatedAt:1700001000000 + index,
    syncVersion:index
  };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'txt-reader-v853-progress-batch-'));
  const service = createSyncStateService({
    syncPath:path.join(dir, 'state.json'),
    snapshotDir:path.join(dir, 'snapshots'),
    createEmptyState:stateNormalizer.createEmptyUserState,
    normalizeState:stateNormalizer.normalizeUserState,
    applyProgressJournalEntry:stateNormalizer.applyProgressJournalEntry,
    progressJournalCompactEntries:1000
  });
  const writer = createStateWriteService({
    syncStateService:service,
    normalizer:stateNormalizer,
    syncPolicyService:createSyncPolicyService({ normalizer:stateNormalizer }),
    progressJournalBatchDelayMs:20,
    progressJournalBatchMax:16
  });
  const results = await Promise.all(Array.from({ length:12 }, (_, i) => writer.saveProgressDeltaAsync(body(i + 1), 'batch-novel')));
  assert(results.every(result => result.persisted && result.persistence === 'progress-journal'));
  assert.equal(results.at(-1).progressSnapshot.chunk, 12);
  const status = service.getPersistenceStatus().progressJournal;
  const mutationStatus = writer.getMutationStatus();
  assert.equal(status.entries, 12);
  assert.equal(status.batchWrites, 1, '12 concurrent progress deltas should share one journal write');
  assert.equal(status.fsyncs, 1, '12 concurrent progress deltas should share one fsync');
  assert.equal(status.maxBatchEntries, 12);
  assert.equal(mutationStatus.progressBatchCount, 1);
  assert.equal(mutationStatus.progressBatchMaxObserved, 12);

  // Cross-type ordering: a shared-state write arriving during the batch window must flush the older progress request first.
  const orderedProgress = writer.saveProgressDeltaAsync(body(13), 'batch-novel');
  const orderedShared = writer.saveSharedStateAsync({ viewerPrefs:{ brightness:77 }, syncVersion:13, updatedAt:1700001000100 });
  const [orderedProgressResult, orderedSharedResult] = await Promise.all([orderedProgress, orderedShared]);
  assert.equal(orderedProgressResult.sharedVersion, 13);
  assert.equal(orderedSharedResult.sharedVersion, 14);
  const orderedLines = fs.readFileSync(`${path.join(dir, 'state.json')}.progress.ndjson`, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
  assert.equal(orderedLines.at(-2).op, 'progress-delta');
  assert.equal(orderedLines.at(-1).op, 'shared-state');

  const intent=(chunk,id,base,version,previous)=>({
    ...body(chunk,'intent-novel'),syncVersion:version,expectedProgressVersion:base,previousProgressMutationId:previous,
    updatedAt:Date.now()+7*86400000,
    snapshot:{...body(chunk,'intent-novel').snapshot,progressMutationId:id}
  });
  const idA='1'.repeat(32),idB='2'.repeat(32),idC='3'.repeat(32);
  const [firstIntent,race]=await Promise.all([
    writer.saveProgressDeltaAsync(intent(74,idA,0,15),'intent-novel'),
    writer.saveProgressDeltaAsync({...intent(89,idB,0,16),snapshot:{...intent(89,idB,0,16).snapshot,sourceDeviceId:'device-87654321'}},'intent-novel')
  ]);
  assert.equal(firstIntent.progressSnapshot.serverProgressVersion,15);
  assert.equal(race.reason,'progress_changed_on_another_device');
  assert.equal(race.progressSnapshot.chunk,74);
  const replay=await writer.saveProgressDeltaAsync(intent(74,idA,0,16),'intent-novel');
  assert.equal(replay.reason,'same_progress_intent');
  assert.equal(replay.sharedVersion,15);
  const previous=await writer.saveProgressDeltaAsync(intent(11,idC,0,16,idA),'intent-novel');
  assert.equal(previous.progressSnapshot.chunk,11,'intentional backward navigation follows its acknowledged predecessor');
  assert.equal(previous.progressSnapshot.serverProgressVersion,16);
  const sameDeviceIntent=(chunk,seq,version)=>({...intent(chunk,seq.toString(16).padStart(32,'0'),0,version),snapshot:{...intent(chunk,seq.toString(16).padStart(32,'0'),0,version).snapshot,progressWriterId:'f'.repeat(32),progressWriterSequence:seq}});
  // Real batched journal: reverse arrival of lifecycle and regular saves.
  const currentVersion=stateNormalizer.getSharedSyncVersion(service.get());
  const [newest,older]=await Promise.all([writer.saveProgressDeltaAsync(sameDeviceIntent(45,4,currentVersion+1),'intent-novel'),writer.saveProgressDeltaAsync(sameDeviceIntent(22,2,currentVersion+2),'intent-novel')]);
  // Both stale against earlier different-writer progress: no writes or remote label.
  assert.equal(newest.reason,'progress_changed_on_same_device');assert.equal(older.reason,'progress_changed_on_same_device');
  const firstOwn=sameDeviceIntent(45,4,currentVersion+1);firstOwn.expectedProgressVersion=previous.progressSnapshot.serverProgressVersion;
  const committedOwn=await writer.saveProgressDeltaAsync(firstOwn,'intent-novel');assert.equal(committedOwn.progressSnapshot.progressWriterSequence,4);
  const late=await writer.saveProgressDeltaAsync(sameDeviceIntent(22,2,currentVersion+2),'intent-novel');assert.equal(late.reason,'progress_superseded_on_same_device');assert.equal(late.progressSnapshot.chunk,45);
  console.log('PROGRESS_INTENT_JOURNAL_PASS');

  // Durability barrier: no in-memory mutation or HTTP-visible completion before the batch fsync promise resolves.
  let mockState = stateNormalizer.normalizeUserState(stateNormalizer.createEmptyUserState());
  let releaseBatch = null;
  let batchCalls = 0;
  const mockSyncStateService = {
    get:() => mockState,
    set:(value) => (mockState = value),
    saveSoon:() => true,
    appendProgressJournal:async () => { throw new Error('single append path must not be used'); },
    appendProgressJournalBatch(items) {
      batchCalls += 1;
      return new Promise((resolve) => {
        releaseBatch = () => {
          const results = items.map(item => item.applyMutation());
          resolve({ results, persisted:true, persistence:'progress-journal', batchSize:items.length });
        };
      });
    }
  };
  const gatedWriter = createStateWriteService({
    syncStateService:mockSyncStateService,
    normalizer:stateNormalizer,
    syncPolicyService:createSyncPolicyService({ normalizer:stateNormalizer }),
    progressJournalBatchDelayMs:0,
    progressJournalBatchMax:16
  });
  let settled = false;
  const gated = Promise.all([
    gatedWriter.saveProgressDeltaAsync(body(1, 'gated-novel'), 'gated-novel'),
    gatedWriter.saveProgressDeltaAsync(body(2, 'gated-novel'), 'gated-novel')
  ]).then(value => { settled = true; return value; });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(batchCalls, 1);
  assert.equal(settled, false, 'responses must wait for the durable batch barrier');
  assert.equal(mockState.shared.progress.byNovel['gated-novel'], undefined, 'in-memory progress must not commit before durable batch completion');
  assert.equal(typeof releaseBatch, 'function');
  releaseBatch();
  const gatedResults = await gated;
  assert.equal(gatedResults[1].progressSnapshot.chunk, 2);
  assert.equal(mockState.shared.progress.byNovel['gated-novel'].chunk, 2);

  // Batch failure: every accepted request fails and committed in-memory state remains unchanged.
  let failedState = stateNormalizer.normalizeUserState(stateNormalizer.createEmptyUserState());
  const failedService = {
    get:() => failedState,
    set:(value) => (failedState = value),
    saveSoon:() => true,
    appendProgressJournal:async () => { throw new Error('single append path must not be used'); },
    appendProgressJournalBatch:async () => { const error = new Error('forced fsync failure'); error.code = 'EIO'; throw error; }
  };
  const failedWriter = createStateWriteService({
    syncStateService:failedService,
    normalizer:stateNormalizer,
    syncPolicyService:createSyncPolicyService({ normalizer:stateNormalizer }),
    progressJournalBatchDelayMs:0,
    progressJournalBatchMax:16
  });
  const failures = await Promise.allSettled([
    failedWriter.saveProgressDeltaAsync(body(1, 'failed-novel'), 'failed-novel'),
    failedWriter.saveProgressDeltaAsync(body(2, 'failed-novel'), 'failed-novel')
  ]);
  assert(failures.every(item => item.status === 'rejected'));
  assert.equal(failedState.shared.progress.byNovel['failed-novel'], undefined);

  await writer.flushPendingJournalBatches();
  await service.close();
  fs.rmSync(dir, { recursive:true, force:true });
  console.log(JSON.stringify({ pass:'v853-progress-journal-group-commit-smoke-pass', requests:12, fsyncs:status.fsyncs, batchWrites:status.batchWrites, barrier:true, crossTypeOrdering:true, rollbackOnFsyncFailure:true }));
})().catch(error => { console.error(error && error.stack || error); process.exitCode = 1; });
