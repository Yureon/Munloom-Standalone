const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadJsonWithBackup, atomicWriteJsonSync, atomicWriteJsonAsync, atomicWriteFileAsync, fsyncDirectorySync } = require('../repositories/json-file-store');
const { METADATA_RETRY_POLICY_PASS, classifyMetadataRetry, metadataRetryDelayMs } = require('./metadata-retry-policy');

const METADATA_QUEUE_PASS = 'v578-metadata-queue-bulk-pass';
const METADATA_QUEUE_PERSISTENCE_COALESCING_PASS = 'v591-metadata-queue-persistence-coalescing-pass';
const METADATA_QUEUE_GRACEFUL_STOP_PASS = 'v592-metadata-queue-graceful-stop-pass';
const METADATA_QUEUE_RESTART_RESUME_PASS = 'v614-metadata-queue-restart-resume-pass';
const METADATA_QUEUE_CANCEL_RESTART_PASS = 'v782-metadata-queue-cancel-restart-pass';
const METADATA_QUEUE_DURABLE_ENQUEUE_PASS = 'v661-metadata-queue-durable-enqueue-pass';
const METADATA_QUEUE_TRANSACTIONAL_ENQUEUE_PASS = 'v671-metadata-queue-transactional-enqueue-pass';
const METADATA_QUEUE_ASYNC_CHECKPOINT_PASS = 'v671-metadata-queue-async-checkpoint-pass';
const METADATA_QUEUE_STOPPED_CODE = 'METADATA_QUEUE_STOPPED';
const METADATA_QUEUE_JOB_INDEX_PASS = 'v707-metadata-queue-job-index-pass';
const METADATA_QUEUE_STATUS_SINGLE_PASS = 'v707-metadata-queue-status-single-pass';
const METADATA_QUEUE_ACTIVE_INDEX_PASS = 'v804-metadata-queue-active-index-pass';
const METADATA_QUEUE_JOURNAL_PASS = 'v804-metadata-queue-journal-pass';
const METADATA_QUEUE_JOURNAL_FAIL_CLOSED_PASS = 'v844-metadata-queue-journal-fail-closed-pass';
const METADATA_QUEUE_JOURNAL_QUARANTINE_PASS = 'v855-metadata-queue-journal-quarantine-pass';
const METADATA_QUEUE_QUERY_SCAN_PASS = 'v804-metadata-queue-query-scan-pass';
const METADATA_QUEUE_ACTIVE_POLL_PASS = 'v807-metadata-queue-active-poll-pass';
const METADATA_QUEUE_HISTORY_INDEX_PASS = 'v809-metadata-queue-history-index-pass';
const METADATA_QUEUE_FILTER_INDEX_PASS = 'v812-metadata-queue-filter-index-pass';
const METADATA_QUEUE_SPLIT_HISTORY_PASS = 'v815-metadata-queue-split-history-pass';
const DEFAULT_JOURNAL_COMPACT_ENTRIES = 512;
const DEFAULT_JOURNAL_COMPACT_BYTES = 4 * 1024 * 1024;
const DEFAULT_PROGRESS_PERSIST_DELAY_MS = 300;
const MAX_QUARANTINED_JOURNALS = 8;
const PROGRESS_ONLY_PATCH_KEYS = new Set([
  'progress', 'message', 'cursor', 'processed', 'total',
  'succeeded', 'failed', 'empty', 'skipped', 'autoApplied', 'candidateOnly', 'recoveredApplied', 'pendingCandidates', 'appliedCount', 'manualReview', 'retriedItems', 'itemRetryAttempts', 'actionRequiredFailures',
  'currentNovelId', 'currentTitle', 'currentProviderId', 'lastProviderId',
  'lastProcessedAt', 'estimatedRemainingMs'
]);



function createMetadataQueueJournalCorruptionError(reason, details = {}) {
  const error = new Error(`metadata queue journal is corrupt: ${reason}`);
  error.code = 'METADATA_QUEUE_JOURNAL_CORRUPT';
  error.pass = METADATA_QUEUE_JOURNAL_FAIL_CLOSED_PASS;
  Object.assign(error, details);
  return error;
}

function parseMetadataQueueJournalRecords(text, snapshotSeq = 0) {
  const baseSeq = Math.max(0, Number(snapshotSeq) || 0);
  const lines = String(text || '').split('\n');
  const nonEmptyIndexes = [];
  for (let index = 0; index < lines.length; index += 1) if (lines[index].trim()) nonEmptyIndexes.push(index);
  const lastNonEmptyIndex = nonEmptyIndexes.length ? nonEmptyIndexes[nonEmptyIndexes.length - 1] : -1;
  const records = [];
  let previousSeq = null;
  let ignoredPartialTail = false;
  for (const index of nonEmptyIndexes) {
    const raw = lines[index].trim();
    let record;
    try { record = JSON.parse(raw); }
    catch (cause) {
      if (index === lastNonEmptyIndex) {
        ignoredPartialTail = true;
        break;
      }
      throw createMetadataQueueJournalCorruptionError('malformed middle record', { line:index + 1, cause });
    }
    const seq = Math.max(0, Number(record && record.seq) || 0);
    const op = String(record && record.op || '');
    if (!seq || !['upsert','delete'].includes(op)) {
      throw createMetadataQueueJournalCorruptionError('invalid record envelope', { line:index + 1, seq, op });
    }
    if (op === 'upsert' && !record.job?.id) {
      throw createMetadataQueueJournalCorruptionError('upsert record is missing job id', { line:index + 1, seq });
    }
    if (op === 'delete' && !String(record.id || '').trim()) {
      throw createMetadataQueueJournalCorruptionError('delete record is missing id', { line:index + 1, seq });
    }
    if (previousSeq == null) {
      if (seq > baseSeq && seq !== baseSeq + 1) {
        throw createMetadataQueueJournalCorruptionError('sequence gap after snapshot', { line:index + 1, expectedSeq:baseSeq + 1, actualSeq:seq });
      }
    } else if (seq !== previousSeq + 1) {
      throw createMetadataQueueJournalCorruptionError('non-contiguous journal sequence', { line:index + 1, expectedSeq:previousSeq + 1, actualSeq:seq });
    }
    previousSeq = seq;
    records.push(record);
  }
  return {
    records,
    ignoredPartialTail,
    validRecords:records.length,
    maxSeq:records.length ? Math.max(baseSeq, Number(records[records.length - 1].seq) || 0) : baseSeq
  };
}


function stableJobKey(input = {}) {
  const providers = Array.isArray(input.providerIds) ? input.providerIds.map(String).sort() : [];
  const key = {
    type:String(input.type || ''),
    mode:String(input.mode || ''),
    novelId:String(input.novel && input.novel.id || ''),
    targetUrl:String(input.targetUrl || ''),
    providerIds:providers
  };
  // Preserve the historical key for ordinary jobs so queued/running work survives
  // an upgrade. Full rediscovery gets a discriminator only when explicitly enabled.
  if (input.rediscoverAll === true) key.rediscoverAll = true;
  return JSON.stringify(key);
}

function isProgressOnlyPatch(patch = {}) {
  const keys = Object.keys(patch || {});
  return keys.length > 0 && keys.every((key) => PROGRESS_ONLY_PATCH_KEYS.has(key));
}

function requesterIds(input = {}) {
  const values = [...(Array.isArray(input.requesters) ? input.requesters : []), input.requestedBy];
  return Array.from(new Set(values.map(value => String(value || '').trim()).filter(Boolean)));
}

function createMetadataQueueService(options = {}) {
  const storePath = options.storePath;
  const concurrency = Math.max(1, Math.min(4, Number(options.concurrency) || 2));
  const maxJobs = Math.max(10, Math.min(200000, Number(options.maxJobs) || 2000));
  const pollMs = Math.max(250, Math.min(10000, Number(options.pollMs) || 750));
  const maxAttempts = Math.max(1, Math.min(5, Number(options.maxAttempts) || 2));
  const retryBaseMs = Math.max(250, Math.min(30000, Number(options.retryBaseMs) || 1500));
  const retryMaxMs = Math.max(retryBaseMs, Math.min(300000, Number(options.retryMaxMs) || 30000));
  const progressPersistDelayMs = Math.max(50, Math.min(5000, Number(options.progressPersistDelayMs) || DEFAULT_PROGRESS_PERSIST_DELAY_MS));
  const handler = options.handler;
  const logger = options.logger || console;
  const writeJsonSync = typeof options.writeJsonSync === 'function' ? options.writeJsonSync : atomicWriteJsonSync;
  const writeJsonAsync = typeof options.writeJsonAsync === 'function' ? options.writeJsonAsync : atomicWriteJsonAsync;
  const customJsonWriter = typeof options.writeJsonAsync === 'function';
  const journalPath = options.journalPath || `${storePath}.journal.ndjson`;
  const historyPath = options.historyPath || `${storePath}.history.json`;
  const splitHistoryPersistence = !customJsonWriter && options.splitHistoryPersistence !== false;
  const journalCompactEntries = Math.max(32, Math.min(10000, Number(options.journalCompactEntries) || DEFAULT_JOURNAL_COMPACT_ENTRIES));
  const journalCompactBytes = Math.max(256 * 1024, Math.min(64 * 1024 * 1024, Number(options.journalCompactBytes) || DEFAULT_JOURNAL_COMPACT_BYTES));
  let state = { schemaVersion:1, jobs:[] };
  let timer = null;
  let timerDueAt = 0;
  let persistTimer = null;
  let persistDirty = false;
  let stopped = false;
  let started = false;
  let active = 0;
  let resourceWaitingSince = null;
  const controllers = new Map();
  const activeRuns = new Set();
  const jobById = new Map();
  const activeByDedupeKey = new Map();
  const queuedJobIds = new Set();
  const runningJobIds = new Set();
  let jobsNewest = [];
  let finishedJobsNewest = [];
  let jobsNewestByRequester = new Map();
  let finishedJobsNewestByRequester = new Map();
  let jobsNewestByStatus = new Map();
  let jobsNewestByType = new Map();
  let jobsNewestByProvider = new Map();
  let historyQueryIndexDirty = true;
  const dirtyJobIds = new Set();
  const dirtyDeletedJobIds = new Set();
  let journalEntriesSinceCompact = 0;
  let journalBytesSinceCompact = 0;
  let journalSequence = 0;
  let journalQuarantines = 0;
  let lastJournalQuarantinePath = '';
  let lastJournalRecoveryReason = '';
  let snapshotCompactRequested = false;
  let stopPromise = null;
  let persistChain = Promise.resolve();
  let checkpointPromise = null;
  let pendingWrites = 0;
  let lastPersistenceError = null;
  const persistenceMetrics = {
    writes: 0,
    immediateWrites: 0,
    delayedWrites: 0,
    progressUpdates: 0,
    coalescedProgressUpdates: 0,
    coalescedCheckpointUpdates: 0,
    lastWriteAt: 0,
    journalWrites: 0,
    journalRecords: 0,
    journalBytes: 0,
    snapshotCompactions: 0,
    journalReplays: 0
  };

  function cloneJson(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function snapshotState(source = state) {
    return {
      schemaVersion:1,
      journalSeq:journalSequence,
      jobs:(Array.isArray(source.jobs) ? source.jobs : []).map(job => ({
        ...job,
        requesters:Array.isArray(job.requesters) ? job.requesters.slice() : [],
        providerIds:Array.isArray(job.providerIds) ? job.providerIds.slice() : job.providerIds,
        novel:job.novel && typeof job.novel === 'object' ? cloneJson(job.novel) : job.novel,
        result:job.result && typeof job.result === 'object' ? cloneJson(job.result) : job.result
      }))
    };
  }

  function isActiveJob(job) {
    return !!job && ['queued','running'].includes(String(job.status || '')) && job.cancelRequested !== true;
  }

  function snapshotPartition(source = state) {
    const activeJobs = [];
    const finishedJobs = [];
    for (const job of Array.isArray(source.jobs) ? source.jobs : []) {
      const cloned = cloneJobForPersistence(job);
      if (!cloned) continue;
      if (isActiveJob(job)) activeJobs.push(cloned);
      else finishedJobs.push(cloned);
    }
    return { activeJobs, finishedJobs };
  }

  function snapshotActiveState(source = state) {
    const partition = snapshotPartition(source);
    return { schemaVersion:2, pass:METADATA_QUEUE_SPLIT_HISTORY_PASS, journalSeq:journalSequence, jobs:partition.activeJobs };
  }

  function snapshotHistoryState(source = state) {
    const partition = snapshotPartition(source);
    return { schemaVersion:1, pass:METADATA_QUEUE_SPLIT_HISTORY_PASS, journalSeq:journalSequence, jobs:partition.finishedJobs };
  }

  function yieldToEventLoop() {
    return new Promise(resolve => setImmediate(resolve));
  }

  function reportPersistenceError(error) {
    lastPersistenceError = error || null;
    if (logger && typeof logger.error === 'function') logger.error('metadata queue persistence failed:', error && error.message || error);
  }

  function cloneJobForPersistence(job) {
    if (!job || typeof job !== 'object') return null;
    return {
      ...job,
      requesters:Array.isArray(job.requesters) ? job.requesters.slice() : [],
      providerIds:Array.isArray(job.providerIds) ? job.providerIds.slice() : job.providerIds,
      novel:job.novel && typeof job.novel === 'object' ? cloneJson(job.novel) : job.novel,
      result:job.result && typeof job.result === 'object' ? cloneJson(job.result) : job.result
    };
  }

  function markJobsDirty(jobs = []) {
    for (const job of Array.isArray(jobs) ? jobs : []) {
      const id = String(job && job.id || '');
      if (id) dirtyJobIds.add(id);
    }
  }

  function journalRecordBody(jobs = [], deletedIds = []) {
    const records = [];
    for (const job of jobs) {
      const cloned = cloneJobForPersistence(job);
      if (cloned?.id) records.push({ op:'upsert', job:cloned });
    }
    for (const value of deletedIds) {
      const id = String(value || '').trim();
      if (id) records.push({ op:'delete', id });
    }
    if (!records.length) return { body:'', records:0, endSeq:journalSequence };
    const startSeq = journalSequence;
    const lines = records.map((record, index) => JSON.stringify({ v:1, seq:startSeq + index + 1, ...record }));
    return { body:`${lines.join('\n')}\n`, records:lines.length, endSeq:startSeq + lines.length };
  }

  async function appendJournalChanges(jobs = [], deletedIds = []) {
    const encoded = journalRecordBody(jobs, deletedIds);
    if (!encoded.records) return { records:0, bytes:0, endSeq:journalSequence };
    await fs.promises.mkdir(path.dirname(journalPath), { recursive:true });
    const existed = fs.existsSync(journalPath);
    const handle = await fs.promises.open(journalPath, 'a', 0o600);
    try {
      await handle.writeFile(encoded.body, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (!existed) {
      try { fsyncDirectorySync(path.dirname(journalPath)); } catch (error) {
        if (logger && typeof logger.warn === 'function') logger.warn('metadata queue journal directory fsync failed:', error && error.message || error);
      }
    }
    const bytes = Buffer.byteLength(encoded.body);
    journalSequence = encoded.endSeq;
    journalEntriesSinceCompact += encoded.records;
    journalBytesSinceCompact += bytes;
    persistenceMetrics.writes += 1;
    persistenceMetrics.journalWrites += 1;
    persistenceMetrics.journalRecords += encoded.records;
    persistenceMetrics.journalBytes += bytes;
    persistenceMetrics.lastWriteAt = Date.now();
    if (journalEntriesSinceCompact >= journalCompactEntries || journalBytesSinceCompact >= journalCompactBytes) snapshotCompactRequested = true;
    return { records:encoded.records, bytes, endSeq:encoded.endSeq };
  }

  async function truncateJournalAsync() {
    await atomicWriteFileAsync(journalPath, '', { encoding:'utf8', mode:0o600 });
    journalEntriesSinceCompact = 0;
    journalBytesSinceCompact = 0;
  }

  function truncateJournalSync() {
    fs.mkdirSync(path.dirname(journalPath), { recursive:true });
    const fd = fs.openSync(journalPath, 'w', 0o600);
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { fsyncDirectorySync(path.dirname(journalPath)); } catch (error) {
      if (logger && typeof logger.warn === 'function') logger.warn('metadata queue journal directory fsync failed:', error && error.message || error);
    }
    journalEntriesSinceCompact = 0;
    journalBytesSinceCompact = 0;
  }

  async function compactSnapshotAsync(reason = 'compact') {
    await yieldToEventLoop();
    if (splitHistoryPersistence) {
      const historySnapshot = snapshotHistoryState(state);
      const activeSnapshot = snapshotActiveState(state);
      // Write history first and active second. The journal is truncated only after
      // both snapshots share the same journalSeq, so an interrupted split commit
      // is recovered by replaying from the older snapshot sequence.
      await writeJsonAsync(historyPath, historySnapshot);
      await writeJsonAsync(storePath, activeSnapshot);
    } else {
      await writeJsonAsync(storePath, snapshotState(state));
    }
    // The snapshots carry journalSeq. If truncation fails or the process dies
    // here, replay ignores older records instead of reverting the snapshot.
    await truncateJournalAsync();
    snapshotCompactRequested = false;
    persistenceMetrics.writes += 1;
    persistenceMetrics.snapshotCompactions += 1;
    if (reason === 'progress') persistenceMetrics.delayedWrites += 1;
    else persistenceMetrics.immediateWrites += 1;
    persistenceMetrics.lastWriteAt = Date.now();
    return true;
  }

  function quarantineCorruptJournalSync(error) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const quarantinePath = `${journalPath}.corrupt-${stamp}`;
    try {
      fs.renameSync(journalPath, quarantinePath);
      try { fsyncDirectorySync(path.dirname(journalPath)); } catch {}
      journalQuarantines += 1;
      lastJournalQuarantinePath = quarantinePath;
      lastJournalRecoveryReason = String(error?.message || error || 'journal corrupt');
      try {
        const prefix = `${path.basename(journalPath)}.corrupt-`;
        const quarantines = fs.readdirSync(path.dirname(journalPath)).filter(name => name.startsWith(prefix)).sort().reverse();
        for (const name of quarantines.slice(MAX_QUARANTINED_JOURNALS)) fs.rmSync(path.join(path.dirname(journalPath), name), { force:true });
      } catch {}
      logger?.warn?.('metadata queue corrupt journal quarantined; restoring last durable snapshot:', path.basename(quarantinePath), lastJournalRecoveryReason);
      journalEntriesSinceCompact = 0;
      journalBytesSinceCompact = 0;
      snapshotCompactRequested = true;
      return quarantinePath;
    } catch (quarantineError) {
      logger?.error?.('metadata queue corrupt journal quarantine failed:', quarantineError?.message || quarantineError);
      throw error;
    }
  }

  function replayJournalSync(snapshotSeq = 0) {
    journalSequence = Math.max(0, Number(snapshotSeq) || 0);
    if (!fs.existsSync(journalPath)) return false;
    let text = '';
    try { text = fs.readFileSync(journalPath, 'utf8'); }
    catch (error) {
      if (logger && typeof logger.warn === 'function') logger.warn('metadata queue journal read failed:', error && error.message || error);
      return false;
    }
    journalBytesSinceCompact = Buffer.byteLength(text);
    const byId = new Map((Array.isArray(state.jobs) ? state.jobs : []).map(job => [String(job && job.id || ''), job]).filter(([id]) => id));
    let applied = 0;
    let parsedJournal;
    try { parsedJournal = parseMetadataQueueJournalRecords(text, snapshotSeq); }
    catch (error) {
      if (error?.code !== 'METADATA_QUEUE_JOURNAL_CORRUPT') throw error;
      quarantineCorruptJournalSync(error);
      journalSequence = Math.max(0, Number(snapshotSeq) || 0);
      return false;
    }
    if (parsedJournal.ignoredPartialTail && logger && typeof logger.warn === 'function') {
      logger.warn('metadata queue journal partial tail ignored');
    }
    for (const record of parsedJournal.records) {
      const seq = Math.max(0, Number(record.seq) || 0);
      if (seq <= snapshotSeq) continue;
      if (record.op === 'delete') byId.delete(String(record.id));
      else byId.set(String(record.job.id), record.job);
      applied += 1;
    }
    journalSequence = parsedJournal.maxSeq;
    journalEntriesSinceCompact = parsedJournal.validRecords;
    if (applied) {
      state = { schemaVersion:1, journalSeq:snapshotSeq, jobs:Array.from(byId.values()).sort((a,b) => String(a.createdAt).localeCompare(String(b.createdAt))) };
      persistenceMetrics.journalReplays += applied;
    }
    return applied > 0;
  }

  function persistNow(reason = 'immediate', force = true) {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = null;
    if (force) persistDirty = true;
    if (!persistDirty && !snapshotCompactRequested) return checkpointPromise || persistChain;
    if (checkpointPromise) {
      persistenceMetrics.coalescedCheckpointUpdates += 1;
      return checkpointPromise;
    }
    pendingWrites += 1;
    const next = persistChain
      .catch(() => {})
      .then(async () => {
        do {
          const capturedIds = Array.from(dirtyJobIds);
          const capturedDeletedIds = Array.from(dirtyDeletedJobIds);
          for (const id of capturedIds) dirtyJobIds.delete(id);
          for (const id of capturedDeletedIds) dirtyDeletedJobIds.delete(id);
          persistDirty = false;
          const jobs = capturedIds.map(id => get(id)).filter(Boolean);
          try {
            if (snapshotCompactRequested) {
              await compactSnapshotAsync(reason);
            } else if (jobs.length || capturedDeletedIds.length) {
              await appendJournalChanges(jobs, capturedDeletedIds);
              if (reason === 'progress') persistenceMetrics.delayedWrites += 1;
              else persistenceMetrics.immediateWrites += 1;
            } else if (force) {
              // A forced persistence with no tracked job can only arise from a
              // state-shape operation such as queue compaction.
              await compactSnapshotAsync(reason);
            }
          } catch (error) {
            for (const id of capturedIds) dirtyJobIds.add(id);
            for (const id of capturedDeletedIds) dirtyDeletedJobIds.add(id);
            persistDirty = true;
            throw error;
          }
        } while (persistDirty || snapshotCompactRequested);
      })
      .then(() => {
        lastPersistenceError = null;
        return true;
      })
      .catch((error) => {
        persistDirty = true;
        reportPersistenceError(error);
        throw error;
      })
      .finally(() => {
        checkpointPromise = null;
        pendingWrites = Math.max(0, pendingWrites - 1);
      });
    checkpointPromise = next;
    persistChain = next;
    return next;
  }

  function persistInBackground(reason = 'immediate', force = true) {
    persistNow(reason, force).catch(() => {});
  }

  function persistSoon() {
    persistDirty = true;
    persistenceMetrics.progressUpdates += 1;
    if (stopped) {
      persistInBackground('progress', true);
      return true;
    }
    if (persistTimer) {
      persistenceMetrics.coalescedProgressUpdates += 1;
      return false;
    }
    persistTimer = setTimeout(() => {
      persistTimer = null;
      persistInBackground('progress', false);
    }, progressPersistDelayMs);
    persistTimer.unref?.();
    return true;
  }

  async function flush() {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = null;
    while (persistDirty || pendingWrites > 0) {
      if (persistDirty) persistNow('flush', true).catch(() => {});
      await persistChain;
    }
    if (lastPersistenceError) throw lastPersistenceError;
    pendingWrites += 1;
    const next = persistChain.catch(() => {}).then(() => compactSnapshotAsync('flush'))
      .then(() => { lastPersistenceError = null; return true; })
      .catch((error) => { snapshotCompactRequested = true; persistDirty = true; reportPersistenceError(error); throw error; })
      .finally(() => { pendingWrites = Math.max(0, pendingWrites - 1); });
    persistChain = next;
    await next;
    return true;
  }

  function appendIndexed(map, key, job) {
    const normalized = String(key || '').trim().toLowerCase();
    if (!normalized) return;
    if (!map.has(normalized)) map.set(normalized, []);
    map.get(normalized).push(job);
  }

  function providerIdsForHistoryIndex(job = {}) {
    const out = new Set();
    const direct = Array.isArray(job.providerIds) ? job.providerIds : Array.isArray(job.providers) ? job.providers : [job.providerId];
    for (const providerId of direct) {
      const normalized = String(providerId || '').trim().toLowerCase();
      if (normalized) out.add(normalized);
    }
    for (const failure of Array.isArray(job.recentFailures) ? job.recentFailures : []) {
      for (const attempt of Array.isArray(failure && failure.attempts) ? failure.attempts : []) {
        const normalized = String(attempt && attempt.providerId || '').trim().toLowerCase();
        if (normalized) out.add(normalized);
      }
    }
    return [...out];
  }

  function rebuildHistoryQueryIndex() {
    const requesterIndex = new Map();
    const finishedRequesterIndex = new Map();
    const statusIndex = new Map();
    const typeIndex = new Map();
    const providerIndex = new Map();
    const finished = [];
    for (const job of jobsNewest) {
      const activeJob = ['queued','running'].includes(String(job?.status || '')) && job?.cancelRequested !== true;
      if (!activeJob) finished.push(job);
      appendIndexed(statusIndex, job && job.status, job);
      appendIndexed(typeIndex, job && job.type, job);
      for (const providerId of providerIdsForHistoryIndex(job)) appendIndexed(providerIndex, providerId, job);
      for (const requester of requesterIds(job)) {
        if (!requesterIndex.has(requester)) requesterIndex.set(requester, []);
        requesterIndex.get(requester).push(job);
        if (!activeJob) {
          if (!finishedRequesterIndex.has(requester)) finishedRequesterIndex.set(requester, []);
          finishedRequesterIndex.get(requester).push(job);
        }
      }
    }
    finishedJobsNewest = finished;
    jobsNewestByRequester = requesterIndex;
    finishedJobsNewestByRequester = finishedRequesterIndex;
    jobsNewestByStatus = statusIndex;
    jobsNewestByType = typeIndex;
    jobsNewestByProvider = providerIndex;
    historyQueryIndexDirty = false;
    return finishedJobsNewest;
  }

  function ensureHistoryQueryIndex() {
    if (historyQueryIndexDirty) rebuildHistoryQueryIndex();
  }

  function rebuildJobIndex() {
    jobById.clear();
    activeByDedupeKey.clear();
    queuedJobIds.clear();
    runningJobIds.clear();
    for (const job of Array.isArray(state.jobs) ? state.jobs : []) {
      const id = String(job && job.id || '');
      if (!id) continue;
      jobById.set(id, job);
      if (job.status === 'queued' && !job.cancelRequested) queuedJobIds.add(id);
      if (job.status === 'running' && !job.cancelRequested) runningJobIds.add(id);
      if (['queued','running'].includes(job.status) && !job.cancelRequested) {
        const key = String(job.dedupeKey || stableJobKey(job));
        if (!activeByDedupeKey.has(key)) activeByDedupeKey.set(key, job);
      }
    }
    jobsNewest = Array.from(jobById.values()).sort((a,b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    rebuildHistoryQueryIndex();
    return jobById;
  }

  function refreshLiveIndexes(job, previous = {}) {
    const id = String(job && job.id || '');
    if (!id) return;
    queuedJobIds.delete(id);
    runningJobIds.delete(id);
    const previousKey = String(previous.dedupeKey || '');
    if (previousKey && activeByDedupeKey.get(previousKey)?.id === id) activeByDedupeKey.delete(previousKey);
    if (job.status === 'queued' && !job.cancelRequested) queuedJobIds.add(id);
    if (job.status === 'running' && !job.cancelRequested) runningJobIds.add(id);
    if (['queued','running'].includes(job.status) && !job.cancelRequested) {
      const key = String(job.dedupeKey || stableJobKey(job));
      activeByDedupeKey.set(key, job);
    }
    const wasActive = ['queued','running'].includes(String(previous.status || '')) && previous.cancelRequested !== true;
    const isActive = ['queued','running'].includes(String(job.status || '')) && job.cancelRequested !== true;
    if (wasActive !== isActive || String(previous.status || '') !== String(job.status || '')) historyQueryIndexDirty = true;
  }

  function compact() {
    if (state.jobs.length <= maxJobs) return false;
    const activeJobs = state.jobs.filter(job => ['queued','running'].includes(job.status));
    const finished = state.jobs.filter(job => !['queued','running'].includes(job.status))
      .sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .slice(0, Math.max(0, maxJobs - activeJobs.length));
    state.jobs = [...activeJobs, ...finished].sort((a,b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    rebuildJobIndex();
    return true;
  }

  function load() {
    const loaded = loadJsonWithBackup(storePath, null);
    const parsed = loaded && loaded.ok ? loaded.data : null;
    let snapshotSeq = Math.max(0, Number(parsed && parsed.journalSeq) || 0);
    if (parsed && parsed.schemaVersion === 2 && Array.isArray(parsed.jobs)) {
      const historyLoaded = splitHistoryPersistence ? loadJsonWithBackup(historyPath, null) : null;
      const historyParsed = historyLoaded && historyLoaded.ok ? historyLoaded.data : null;
      const byId = new Map();
      for (const job of parsed.jobs) if (job?.id) byId.set(String(job.id), job);
      if (historyParsed && Array.isArray(historyParsed.jobs)) {
        for (const job of historyParsed.jobs) if (job?.id) {
          const current = byId.get(String(job.id));
          if (!current || String(job.updatedAt || '') >= String(current.updatedAt || '')) byId.set(String(job.id), job);
        }
        snapshotSeq = Math.min(snapshotSeq, Math.max(0, Number(historyParsed.journalSeq) || 0));
      } else if (splitHistoryPersistence) {
        snapshotSeq = 0;
      }
      state = { schemaVersion:1, journalSeq:snapshotSeq, jobs:Array.from(byId.values()).sort((a,b) => String(a.createdAt).localeCompare(String(b.createdAt))) };
    } else if (parsed && parsed.schemaVersion === 1 && Array.isArray(parsed.jobs)) {
      state = parsed;
    }
    replayJournalSync(snapshotSeq);
    let changed = !!(loaded && loaded.source === 'backup');
    for (const job of state.jobs) {
      if (['queued','running'].includes(job.status) && job.cancelRequested === true) {
        job.status = 'cancelled';
        job.cancelRequested = true;
        job.updatedAt = new Date().toISOString();
        job.finishedAt = job.finishedAt || job.updatedAt;
        job.lastError = '';
        job.message = '취소됨';
        changed = true;
      } else if (job.status === 'running') {
        job.status = 'queued';
        job.cancelRequested = false;
        job.updatedAt = new Date().toISOString();
        job.lastError = '';
        job.message = '서버 재시작 후 재개 대기';
        changed = true;
      }
      const dedupeKey = String(job.dedupeKey || stableJobKey(job));
      if (job.dedupeKey !== dedupeKey) {
        job.dedupeKey = dedupeKey;
        changed = true;
      }
    }
    if (compact()) changed = true;
    rebuildJobIndex();
    if (changed || !loaded.ok || journalEntriesSinceCompact >= journalCompactEntries || journalBytesSinceCompact >= journalCompactBytes) {
      state.journalSeq = journalSequence;
      if (splitHistoryPersistence) {
        writeJsonSync(historyPath, snapshotHistoryState(state));
        writeJsonSync(storePath, snapshotActiveState(state));
      } else {
        writeJsonSync(storePath, snapshotState(state));
      }
      truncateJournalSync();
      persistenceMetrics.writes += 1;
      persistenceMetrics.snapshotCompactions += 1;
      persistenceMetrics.immediateWrites += 1;
      persistenceMetrics.lastWriteAt = Date.now();
    }
  }

  function createJob(input, dedupeKey, now) {
    return {
      id:`mj_${crypto.randomBytes(12).toString('hex')}`,
      status:'queued',
      progress:0,
      message:'대기 중',
      attempts:0,
      cancelRequested:false,
      createdAt:now,
      updatedAt:now,
      startedAt:null,
      finishedAt:null,
      lastError:'',
      result:null,
      ...input,
      requesters:requesterIds(input),
      dedupeKey
    };
  }

  function planEnqueue(inputs = [], sourceState = state) {
    const list = Array.isArray(inputs) ? inputs : [];
    if (!list.length) return { nextState:sourceState, results:[], changed:false };
    if (list.length > maxJobs) throw Object.assign(new Error('metadata enqueue batch exceeds queue capacity'), { code:'METADATA_QUEUE_BATCH_TOO_LARGE' });

    const activeByKey = sourceState === state ? new Map(activeByDedupeKey) : new Map();
    if (sourceState !== state) {
      for (const job of sourceState.jobs) {
        if (!['queued','running'].includes(job.status) || job.cancelRequested) continue;
        const key = String(job.dedupeKey || stableJobKey(job));
        if (!activeByKey.has(key)) activeByKey.set(key, job);
      }
    }
    const uniqueNewKeys = [];
    const seenNew = new Set();
    for (const input of list) {
      const key = stableJobKey(input);
      if (activeByKey.has(key) || seenNew.has(key)) continue;
      seenNew.add(key);
      uniqueNewKeys.push(key);
    }
    if (activeByKey.size + uniqueNewKeys.length > maxJobs) throw Object.assign(new Error('metadata queue is full'), { code:'METADATA_QUEUE_FULL' });

    const now = new Date().toISOString();
    const jobs = sourceState.jobs.slice();
    const byId = new Map(jobs.map((job, index) => [String(job.id), { job, index }]));
    const createdByKey = new Map();
    const results = [];
    let changed = false;
    for (const input of list) {
      const dedupeKey = stableJobKey(input);
      let job = activeByKey.get(dedupeKey) || createdByKey.get(dedupeKey);
      if (!job) {
        job = createJob(input, dedupeKey, now);
        jobs.push(job);
        createdByKey.set(dedupeKey, job);
        activeByKey.set(dedupeKey, job);
        changed = true;
      } else {
        const requesters = Array.from(new Set([...requesterIds(job), ...requesterIds(input)]));
        const before = requesterIds(job);
        if (before.length !== requesters.length || before.some((value, index) => value !== requesters[index])) {
          const current = byId.get(String(job.id));
          const replacement = { ...job, requesters, requestedBy:job.requestedBy || requesters[0] || '', updatedAt:now };
          if (current) jobs[current.index] = replacement;
          activeByKey.set(dedupeKey, replacement);
          job = replacement;
          changed = true;
        }
      }
      results.push(job);
    }
    const nextState = changed ? { schemaVersion:1, journalSeq:journalSequence, jobs } : sourceState;
    let compacted = false;
    let prunedIds = [];
    if (changed && nextState.jobs.length > maxJobs) {
      const beforeIds = new Set(nextState.jobs.map(job => String(job && job.id || '')).filter(Boolean));
      compacted = true;
      const activeJobs = nextState.jobs.filter(job => ['queued','running'].includes(job.status));
      const finished = nextState.jobs.filter(job => !['queued','running'].includes(job.status))
        .sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
        .slice(0, Math.max(0, maxJobs - activeJobs.length));
      nextState.jobs = [...activeJobs, ...finished].sort((a,b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      const retained = new Map(nextState.jobs.map(job => [String(job.id), job]));
      prunedIds = Array.from(beforeIds).filter(id => !retained.has(id));
      for (let index = 0; index < results.length; index += 1) results[index] = retained.get(String(results[index].id)) || results[index];
    }
    return { nextState, results, changed, compacted, prunedIds };
  }

  function enqueueMany(inputs = [], enqueueOptions = {}) {
    const plan = planEnqueue(inputs, state);
    if (!plan.changed) return plan.results;
    state = plan.nextState;
    rebuildJobIndex();
    markJobsDirty(plan.results);
    for (const id of plan.prunedIds || []) { dirtyJobIds.delete(String(id)); dirtyDeletedJobIds.add(String(id)); }
    persistInBackground('enqueue', true);
    if (enqueueOptions.deferSchedule !== true) schedule(0);
    return plan.results;
  }

  function enqueue(input = {}, enqueueOptions = {}) {
    return enqueueMany([input], enqueueOptions)[0];
  }

  async function enqueueManyDurable(inputs = [], enqueueOptions = {}) {
    const list = Array.isArray(inputs) ? inputs : [];
    if (!list.length) return [];
    pendingWrites += 1;
    let committedResults = [];
    const next = persistChain
      .catch(() => {})
      .then(async () => {
        const plan = planEnqueue(list, state);
        if (!plan.changed) {
          committedResults = plan.results;
          return;
        }
        await yieldToEventLoop();
        if (customJsonWriter && plan.compacted) {
          const previousSeq = journalSequence;
          const snapshot = snapshotState(plan.nextState);
          snapshot.journalSeq = previousSeq;
          await writeJsonAsync(storePath, snapshot);
          persistenceMetrics.writes += 1;
          persistenceMetrics.snapshotCompactions += 1;
        } else {
          await appendJournalChanges(plan.results, plan.prunedIds || []);
        }
        // Publish only after the durable journal/snapshot commit succeeds.
        state = plan.nextState;
        state.journalSeq = journalSequence;
        rebuildJobIndex();
        committedResults = plan.results.map(job => get(job.id) || job);
        lastPersistenceError = null;
        persistenceMetrics.immediateWrites += 1;
        persistenceMetrics.lastWriteAt = Date.now();
      })
      .catch((error) => {
        reportPersistenceError(error);
        error.code = error.code || 'METADATA_QUEUE_PERSIST_FAILED';
        error.statusCode = Number(error.statusCode) || 503;
        error.retryAfterSeconds = Number(error.retryAfterSeconds) || 5;
        error.pass = METADATA_QUEUE_DURABLE_ENQUEUE_PASS;
        throw error;
      })
      .finally(() => { pendingWrites = Math.max(0, pendingWrites - 1); });
    persistChain = next;
    await next;
    if (enqueueOptions.deferSchedule !== true && committedResults.length) schedule(0);
    return committedResults;
  }

  async function enqueueDurable(input = {}, enqueueOptions = {}) {
    const jobs = await enqueueManyDurable([input], enqueueOptions);
    return jobs[0];
  }

  function list(limit = 100) {
    return jobsNewest.slice(0, Math.max(1, Math.min(500, Number(limit) || 100)));
  }

  function get(jobId) { return jobById.get(String(jobId || '')) || null; }
  function all() { return state.jobs.slice(); }
  function allNewest() { return jobsNewest; }
  function allNewestForRequester(requestedBy) {
    ensureHistoryQueryIndex();
    return jobsNewestByRequester.get(String(requestedBy || '').trim()) || [];
  }
  function allFinishedNewest() {
    ensureHistoryQueryIndex();
    return finishedJobsNewest;
  }
  function allFinishedNewestForRequester(requestedBy) {
    ensureHistoryQueryIndex();
    return finishedJobsNewestByRequester.get(String(requestedBy || '').trim()) || [];
  }
  function allNewestByStatus(status) {
    ensureHistoryQueryIndex();
    return jobsNewestByStatus.get(String(status || '').trim().toLowerCase()) || [];
  }
  function allNewestByType(type) {
    ensureHistoryQueryIndex();
    return jobsNewestByType.get(String(type || '').trim().toLowerCase()) || [];
  }
  function allNewestByProvider(providerId) {
    ensureHistoryQueryIndex();
    return jobsNewestByProvider.get(String(providerId || '').trim().toLowerCase()) || [];
  }
  function allActiveNewest() {
    const seen = new Set();
    const out = [];
    for (const id of [...queuedJobIds, ...runningJobIds]) {
      if (seen.has(id)) continue;
      seen.add(id);
      const job = get(id);
      if (job) out.push(job);
    }
    return out.sort((a,b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }

  function findActive(input = {}) {
    return activeByDedupeKey.get(stableJobKey(input)) || null;
  }

  function update(job, patch = {}) {
    const current = get(job && job.id) || job;
    if (!current) return null;
    const previous = { status:current.status, cancelRequested:current.cancelRequested, dedupeKey:String(current.dedupeKey || stableJobKey(current)) };
    Object.assign(current, patch, { updatedAt:new Date().toISOString() });
    refreshLiveIndexes(current, previous);
    if (['providerIds','providers','providerId','recentFailures','type','requesters','requestedBy'].some(key => Object.prototype.hasOwnProperty.call(patch, key))) historyQueryIndexDirty = true;
    dirtyJobIds.add(String(current.id));
    if (isProgressOnlyPatch(patch)) persistSoon();
    else persistInBackground('update', true);
    return current;
  }

  function cancel(jobId) {
    const job = get(jobId);
    if (!job) return null;
    if (job.status === 'queued') update(job, { status:'cancelled', cancelRequested:true, message:'취소됨', finishedAt:new Date().toISOString() });
    else if (job.status === 'running') {
      update(job, { cancelRequested:true, message:'취소 요청됨' });
      const reason = Object.assign(new Error('metadata job cancelled'), { code:'METADATA_JOB_CANCELLED' });
      controllers.get(job.id)?.abort(reason);
    }
    return job;
  }

  function assertNotCancelled(job) {
    if (job.cancelRequested) throw Object.assign(new Error('metadata job cancelled'), { code:'METADATA_JOB_CANCELLED' });
  }

  async function run(job) {
    active += 1;
    const controller = new AbortController();
    controllers.set(job.id, controller);
    update(job, {
      status:'running', attempts:(Number(job.attempts)||0)+1, startedAt:job.startedAt || new Date().toISOString(), message:'수집 중',
      nextAttemptAt:null, failureClass:'', actionRequired:false, retryable:false, retryExhausted:false, retryAfterSeconds:0, lastErrorCode:'', lastError:''
    });
    try {
      assertNotCancelled(job);
      const result = await handler(job, { update:patch => update(job, patch), assertNotCancelled:() => assertNotCancelled(job), signal:controller.signal });
      assertNotCancelled(job);
      if (job.type === 'collect-bulk' && Number(result?.deferUntil) > 0) {
        // The batch handler checkpointed before the first waiting record.
        // Yield the worker slot while keeping the same job and byte offset.
        update(job, { status:'queued', nextAttemptAt:result.deferUntil,
          attempts:Math.max(0, (Number(job.attempts)||0)-1), message:'재시도 가능 시각까지 대기 중' });
        return;
      }
      update(job, { status:'completed', progress:1, message:result?.coverWarning ? '작품 정보 수집 완료 · 표지 받기 실패' : '완료', result:result || null, finishedAt:new Date().toISOString(), lastError:'', lastErrorCode:'', failureClass:'', actionRequired:false, retryable:false, retryExhausted:false, retryAfterSeconds:0, nextAttemptAt:null });
    } catch (error) {
      const code = String(error && error.code || controller.signal?.reason?.code || '');
      if (code === METADATA_QUEUE_STOPPED_CODE) update(job, {
        status:'queued',
        attempts:Math.max(0, (Number(job.attempts)||0) - 1),
        cancelRequested:false,
        message:'서버 재시작 후 재개 대기',
        finishedAt:null,
        lastError:''
      });
      else if (job.cancelRequested || code === 'METADATA_JOB_CANCELLED') update(job, { status:'cancelled', message:'취소됨', finishedAt:new Date().toISOString(), lastError:'', lastErrorCode:'', failureClass:'', actionRequired:false, retryable:false, retryExhausted:false, retryAfterSeconds:0, nextAttemptAt:null });
      else {
        const classification = classifyMetadataRetry(error);
        const attempts = Math.max(0, Number(job.attempts) || 0);
        const canRetry = classification.retryable === true && attempts < maxAttempts;
        const lastError = String(error && error.message || error).slice(0,1000);
        if (canRetry) {
          const delayMs = metadataRetryDelayMs(classification, attempts, { baseMs:retryBaseMs, maxMs:retryMaxMs });
          update(job, {
            status:'queued', message:`일시 오류 · ${Math.max(1, Math.ceil(delayMs / 1000))}초 후 재시도`,
            lastError, lastErrorCode:classification.code, failureClass:'retryable', actionRequired:false, retryable:true, retryExhausted:false,
            retryAfterSeconds:Math.max(0, Number(classification.retryAfterSeconds) || 0), nextAttemptAt:Date.now() + delayMs, retryPolicyPass:METADATA_RETRY_POLICY_PASS
          });
        } else {
          const exhausted = classification.retryable === true && attempts >= maxAttempts;
          update(job, {
            status:'failed',
            message:classification.actionRequired ? '사용자 조치 필요' : exhausted ? '재시도 한도 초과' : '재시도하지 않는 오류',
            finishedAt:new Date().toISOString(), lastError, lastErrorCode:classification.code,
            failureClass:classification.actionRequired ? 'action-required' : exhausted ? 'retryable-exhausted' : 'permanent',
            actionRequired:classification.actionRequired === true, retryable:classification.retryable === true, retryExhausted:exhausted,
            retryAfterSeconds:Math.max(0, Number(classification.retryAfterSeconds) || 0), nextAttemptAt:null, retryPolicyPass:METADATA_RETRY_POLICY_PASS
          });
        }
      }
    } finally {
      controllers.delete(job.id);
      active -= 1;
      schedule(pollMs);
    }
  }

  function nextRunnableQueuedJob(now = Date.now()) {
    let earliestWaitMs = Infinity;
    for (const id of queuedJobIds) {
      const job = get(id);
      if (!job || job.status !== 'queued' || job.cancelRequested) { queuedJobIds.delete(id); continue; }
      const nextAttemptAt = Math.max(0, Number(job.nextAttemptAt) || 0);
      if (!nextAttemptAt || nextAttemptAt <= now) return { job, earliestWaitMs:0 };
      earliestWaitMs = Math.min(earliestWaitMs, Math.max(1, nextAttemptAt - now));
    }
    return { job:null, earliestWaitMs:Number.isFinite(earliestWaitMs) ? earliestWaitMs : pollMs };
  }

  function tick() {
    timer = null;
    timerDueAt = 0;
    if (stopped) return;
    let deferredWaitMs = pollMs;
    while (active < concurrency) {
      const next = nextRunnableQueuedJob();
      const job = next.job;
      if (!job) {
        // Retry-only queues do not need to scan every poll interval. Enqueue/wake
        // can preempt this timer when a new ready job arrives. Cap long sleeps
        // to allow bounded recovery if persisted retry dates are far in the future.
        deferredWaitMs = Math.max(25, Math.min(60_000, next.earliestWaitMs || pollMs));
        break;
      }
      if(resourceWaitingSince===null)resourceWaitingSince=Date.now();
      const release=options.resourceScheduler?.tryAcquire('metadata',{allowForeground:Date.now()-resourceWaitingSince>=30000 && active===0});
      if(options.resourceScheduler && !release){deferredWaitMs=Math.max(pollMs,2000);break;}
      resourceWaitingSince=null;
      const task = run(job).finally(()=>release?.());
      activeRuns.add(task);
      task.finally(() => activeRuns.delete(task)).catch(() => {});
    }
    if (active < concurrency && queuedJobIds.size) schedule(deferredWaitMs);
    if(!queuedJobIds.size)resourceWaitingSince=null;
  }

  function schedule(delay = pollMs) {
    if (!started || stopped) return;
    const wait = Math.max(0, Number(delay) || 0);
    const dueAt = Date.now() + wait;
    // An earlier wake (especially enqueue(ready-now)) must preempt the
    // polling/retry timer; otherwise new work can sit idle until pollMs.
    if (timer) {
      if (timerDueAt <= dueAt) return;
      clearTimeout(timer);
      timer = null;
    }
    timerDueAt = dueAt;
    timer = setTimeout(tick, wait);
    timer.unref?.();
  }

  function wake() {
    schedule(0);
  }

  function start() {
    stopped = false;
    started = true;
    schedule(0);
  }

  function stop() {
    if (stopPromise) return stopPromise;
    stopped = true;
    started = false;
    if (timer) clearTimeout(timer);
    timer = null;
    timerDueAt = 0;
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = null;
    for (const controller of controllers.values()) controller.abort(Object.assign(new Error('metadata queue stopped for restart'), { code:METADATA_QUEUE_STOPPED_CODE }));
    stopPromise = Promise.allSettled(Array.from(activeRuns)).then(async () => {
      controllers.clear();
      await flush();
      return { stopped:true, active:activeRuns.size, pass:METADATA_QUEUE_GRACEFUL_STOP_PASS };
    });
    return stopPromise;
  }

  function status() {
    const bulk = [];
    const queued = queuedJobIds.size;
    const running = runningJobIds.size;
    const seen = new Set();
    for (const id of [...queuedJobIds, ...runningJobIds]) {
      if (seen.has(id)) continue;
      seen.add(id);
      const job = get(id);
      if (job && job.type === 'collect-bulk' && !job.cancelRequested) bulk.push(job);
    }
    return {
      pass:METADATA_QUEUE_PASS,
      persistencePass:METADATA_QUEUE_PERSISTENCE_COALESCING_PASS,
      jobIndexPass:METADATA_QUEUE_JOB_INDEX_PASS,
      activeIndexPass:METADATA_QUEUE_ACTIVE_INDEX_PASS,
      queryScanPass:METADATA_QUEUE_QUERY_SCAN_PASS,
      activePollPass:METADATA_QUEUE_ACTIVE_POLL_PASS,
      historyIndexPass:METADATA_QUEUE_HISTORY_INDEX_PASS,
    filterIndexPass:METADATA_QUEUE_FILTER_INDEX_PASS,
      journalPass:METADATA_QUEUE_JOURNAL_PASS,
    journalFailClosedPass:METADATA_QUEUE_JOURNAL_FAIL_CLOSED_PASS,
    journalQuarantinePass:METADATA_QUEUE_JOURNAL_QUARANTINE_PASS,
      statusSinglePass:METADATA_QUEUE_STATUS_SINGLE_PASS,
      retryPolicyPass:METADATA_RETRY_POLICY_PASS,
      retryPolicy:{ maxAttempts, retryBaseMs, retryMaxMs },
      active,
      queued,
      running,
      total:state.jobs.length,
      activeSnapshotJobs:queuedJobIds.size + runningJobIds.size,
      finishedHistoryJobs:Math.max(0, state.jobs.length - queuedJobIds.size - runningJobIds.size),
      maxJobs,
      concurrency,
      stopped,
      started,
      gracefulStopPass:METADATA_QUEUE_GRACEFUL_STOP_PASS,
      restartResumePass:METADATA_QUEUE_RESTART_RESUME_PASS,
      cancelRestartPass:METADATA_QUEUE_CANCEL_RESTART_PASS,
      activeRuns:activeRuns.size,
      transactionalEnqueuePass:METADATA_QUEUE_TRANSACTIONAL_ENQUEUE_PASS,
      asyncCheckpointPass:METADATA_QUEUE_ASYNC_CHECKPOINT_PASS,
      persistence:{
        pending:!!persistTimer || pendingWrites > 0,
        pendingWrites,
        dirty:!!persistDirty,
        delayMs:progressPersistDelayMs,
        lastError:lastPersistenceError ? String(lastPersistenceError.message || lastPersistenceError) : '',
        ...persistenceMetrics,
        journalQuarantines,
        lastJournalQuarantinePath,
        lastJournalRecoveryReason
      },
      bulkActive:bulk.length,
      bulkJobs:bulk.map(job => ({
        id:job.id,
        status:job.status,
        total:Number(job.total)||0,
        cursor:Number(job.cursor)||0,
        succeeded:Number(job.succeeded)||0,
        failed:Number(job.failed)||0,
        empty:Number(job.empty)||0,
        skipped:Number(job.skipped)||0,
        autoApplied:Number(job.autoApplied)||0,
        candidateOnly:Number(job.candidateOnly)||0,
        recoveredApplied:Number(job.recoveredApplied)||0,
        pendingCandidates:Number(job.pendingCandidates)||0
      }))
    };
  }

  load();
  return {
    enqueue,
    enqueueMany,
    enqueueDurable,
    enqueueManyDurable,
    list,
    get,
    all,
    allNewest,
    allNewestForRequester,
    allFinishedNewest,
    allFinishedNewestForRequester,
    allNewestByStatus,
    allNewestByType,
    allNewestByProvider,
    allActiveNewest,
    findActive,
    cancel,
    update,
    wake,
    start,
    stop,
    status,
    flush,
    pass:METADATA_QUEUE_PASS,
    persistencePass:METADATA_QUEUE_PERSISTENCE_COALESCING_PASS,
    gracefulStopPass:METADATA_QUEUE_GRACEFUL_STOP_PASS,
    restartResumePass:METADATA_QUEUE_RESTART_RESUME_PASS,
    cancelRestartPass:METADATA_QUEUE_CANCEL_RESTART_PASS,
    durableEnqueuePass:METADATA_QUEUE_DURABLE_ENQUEUE_PASS,
    transactionalEnqueuePass:METADATA_QUEUE_TRANSACTIONAL_ENQUEUE_PASS,
    asyncCheckpointPass:METADATA_QUEUE_ASYNC_CHECKPOINT_PASS,
    activeIndexPass:METADATA_QUEUE_ACTIVE_INDEX_PASS,
    journalPass:METADATA_QUEUE_JOURNAL_PASS,
    journalFailClosedPass:METADATA_QUEUE_JOURNAL_FAIL_CLOSED_PASS,
    journalQuarantinePass:METADATA_QUEUE_JOURNAL_QUARANTINE_PASS,
    queryScanPass:METADATA_QUEUE_QUERY_SCAN_PASS,
    activePollPass:METADATA_QUEUE_ACTIVE_POLL_PASS,
    historyIndexPass:METADATA_QUEUE_HISTORY_INDEX_PASS,
    filterIndexPass:METADATA_QUEUE_FILTER_INDEX_PASS,
    splitHistoryPass:METADATA_QUEUE_SPLIT_HISTORY_PASS
  };
}

module.exports = {
  METADATA_QUEUE_PASS,
  METADATA_QUEUE_PERSISTENCE_COALESCING_PASS,
  METADATA_QUEUE_GRACEFUL_STOP_PASS,
  METADATA_QUEUE_RESTART_RESUME_PASS,
  METADATA_QUEUE_CANCEL_RESTART_PASS,
  METADATA_QUEUE_DURABLE_ENQUEUE_PASS,
  METADATA_QUEUE_TRANSACTIONAL_ENQUEUE_PASS,
  METADATA_QUEUE_ASYNC_CHECKPOINT_PASS,
  METADATA_QUEUE_ACTIVE_INDEX_PASS,
  METADATA_QUEUE_JOURNAL_PASS,
  METADATA_QUEUE_JOURNAL_FAIL_CLOSED_PASS,
  METADATA_QUEUE_QUERY_SCAN_PASS,
  METADATA_QUEUE_ACTIVE_POLL_PASS,
  METADATA_QUEUE_HISTORY_INDEX_PASS,
  METADATA_QUEUE_FILTER_INDEX_PASS,
  METADATA_QUEUE_SPLIT_HISTORY_PASS,
  createMetadataQueueService,
  parseMetadataQueueJournalRecords,
  createMetadataQueueJournalCorruptionError,
  METADATA_QUEUE_JOURNAL_QUARANTINE_PASS,
  stableJobKey,
  isProgressOnlyPatch
};
