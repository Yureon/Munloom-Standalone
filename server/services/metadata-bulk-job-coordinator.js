'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { durableRenameAsync, durableRemoveAsync, durableRemoveSync, fsyncDirectorySync } = require('../repositories/json-file-store');
const { clean, snapshotNovel, safeBulkBatchId } = require('./metadata-provider-runtime-utils');
const { METADATA_BULK_ITEM_RETRY_PASS, runMetadataBulkItemWithRetry } = require('./metadata-bulk-item-retry');
const { createMetadataBulkCollectItemProcessor } = require('./metadata-bulk-collect-item');

const METADATA_BULK_JOB_COORDINATOR_PASS = 'v822-metadata-bulk-job-coordinator-pass';
const METADATA_BULK_BATCH_QUARANTINE_PASS = 'v855-metadata-bulk-batch-quarantine-pass';
const ACTIVE_BULK_BATCH_RE = /^mb_[a-f0-9]{24}$/;
const BULK_FILE_RE = /^mb_[a-f0-9]{24}\.jsonl$/;
const BULK_TEMP_FILE_RE = /^mb_[a-f0-9]{24}\.jsonl\.\d+\.\d+\.tmp$/;
const WRITE_CHUNK_BYTES = 256 * 1024;
const {scanBudget}=require('./metadata-scan-budget');
const FAILURE_HISTORY_LIMIT = 50;
const MAX_QUARANTINED_BATCHES = 20;

function createMetadataBulkJobCoordinator(options = {}) {
  const bulkDir = path.resolve(String(options.bulkDir || ''));
  const store = options.store;
  const processSearchJob = options.processSearchJob;
  const autoApplyBestCandidate = options.autoApplyBestCandidate;
  const autoApplyAssessment = options.autoApplyAssessment;
  const selectAutoApplyCandidate = options.selectAutoApplyCandidate;
  const hasCachedCandidateCover = options.hasCachedCandidateCover;
  const hydrateCompatibleCoverCandidate = options.hydrateCompatibleCoverCandidate;
  const applyAutoAssessment = options.applyAutoAssessment;
  const bulkJobType = String(options.bulkJobType || 'collect-bulk');
  const applyPendingJobType = String(options.applyPendingJobType || 'apply-pending-bulk');
  const passes = {
    bulkApply:String(options.passes && options.passes.bulkApply || ''),
    restartResume:String(options.passes && options.passes.restartResume || ''),
    collectedSkip:String(options.passes && options.passes.collectedSkip || ''),
    autoApplyRecovery:String(options.passes && options.passes.autoApplyRecovery || ''),
    refreshComposition:String(options.passes && options.passes.refreshComposition || ''),
    rediscoverAll:String(options.passes && options.passes.rediscoverAll || '')
  };

  if (!bulkDir || !store || typeof processSearchJob !== 'function' || typeof autoApplyBestCandidate !== 'function') {
    throw new Error('metadata bulk coordinator dependencies are required');
  }
  for (const [name, value] of Object.entries({ autoApplyAssessment, selectAutoApplyCandidate, hasCachedCandidateCover, hydrateCompatibleCoverCandidate, applyAutoAssessment })) {
    if (typeof value !== 'function') throw new Error(`metadata bulk coordinator dependency is required: ${name}`);
  }
  const enrichNovel = typeof options.enrichNovel === 'function' ? options.enrichNovel : novel => novel;
  const processBulkCollectItem = createMetadataBulkCollectItemProcessor({ store, processSearchJob, autoApplyBestCandidate, selectAutoApplyCandidate, hasCachedCandidateCover, hydrateCompatibleCoverCandidate });
  fs.mkdirSync(bulkDir, { recursive:true, mode:0o700 });
  try { fs.chmodSync(bulkDir, 0o700); } catch {}
  const writingBatches = new Set();

  function bulkFilePath(batchId) {
    return path.join(bulkDir, `${safeBulkBatchId(batchId)}.jsonl`);
  }

  async function appendBuffered(handle, state, line) {
    state.chunk += line;
    if (Buffer.byteLength(state.chunk, 'utf8') < WRITE_CHUNK_BYTES) return;
    await handle.writeFile(state.chunk, 'utf8');
    state.chunk = '';
    await new Promise(resolve => setImmediate(resolve));
  }

  async function finalizeBatchFile(handle, tempPath, finalPath, state) {
    if (state.chunk) await handle.writeFile(state.chunk, 'utf8');
    await handle.sync();
    await handle.close();
    await durableRenameAsync(tempPath, finalPath);
    try { await fs.promises.chmod(finalPath, 0o600); } catch {}
  }

  async function writeBulkBatch(novels, options = {}) {
    const refreshAll = options.refreshAll === true;
    const rediscoverAll = options.rediscoverAll === true;
    const batchId = `mb_${crypto.randomBytes(12).toString('hex')}`;
    writingBatches.add(batchId);
    const finalPath = bulkFilePath(batchId);
    const tempPath = `${finalPath}.${process.pid}.${Date.now()}.tmp`;
    let handle = null;
    let count = 0;
    let recoveredApplied = 0;
    let pendingCandidates = 0;
    const state = { chunk:'' },cooperate=scanBudget();
    const lineFor = novel => {
      const snapshot = snapshotNovel(enrichNovel(novel));
      const readyAt = Number(options.retryTimes?.get(String(novel.id))) || 0;
      if (readyAt > 0) snapshot.retryNotBefore = readyAt;
      return JSON.stringify(snapshot)+'\n';
    };
    try {
      handle = await fs.promises.open(tempPath, 'wx', 0o600);
      for (const novel of Array.isArray(novels) ? novels : []) {
        const pause=cooperate();if(pause)await pause;
        const existingApplied = store.getAppliedForNovel(novel);
        if (refreshAll) {
          if (!rediscoverAll && String(existingApplied && existingApplied.providerId || '') === 'manual') continue;
          await appendBuffered(handle, state, lineFor(novel));
          count += 1;
          continue;
        }
        if (existingApplied) continue;
        const retainedCandidates = store.listCandidatesForNovel(novel, 30);
        if (retainedCandidates.length) {
          pendingCandidates += 1;
          // Candidate-only records are still missing applied metadata. Search
          // again: a different provider or a newer detail may now qualify.
        }
        await appendBuffered(handle, state, lineFor(novel));
        count += 1;
      }
      if (recoveredApplied) await store.flush();
      if (!count) {
        await handle.close();
        handle = null;
        await durableRemoveAsync(tempPath, { force:true });
        return { batchId:'', count:0, recoveredApplied, pendingCandidates };
      }
      await finalizeBatchFile(handle, tempPath, finalPath, state);
      handle = null;
      return { batchId, count, recoveredApplied, pendingCandidates };
    } catch (error) {
      try { await handle?.close(); } catch {}
      try { await durableRemoveAsync(tempPath, { force:true }); } catch {}
      throw error;
    } finally { writingBatches.delete(batchId); }
  }

  async function writePendingApplyBatch(novels) {
    const batchId = `mb_${crypto.randomBytes(12).toString('hex')}`;
    writingBatches.add(batchId);
    const finalPath = bulkFilePath(batchId);
    const tempPath = `${finalPath}.${process.pid}.${Date.now()}.tmp`;
    let handle = null;
    let count = 0;
    let manualReview = 0;
    const state = { chunk:'' },cooperate=scanBudget();
    try {
      handle = await fs.promises.open(tempPath, 'wx', 0o600);
      for (const novel of Array.isArray(novels) ? novels : []) {
        const pause=cooperate();if(pause)await pause;
        const existing = store.getAppliedForNovel(novel);
        if (String(existing && existing.providerId || '') === 'manual') continue;
        const retainedCandidates = store.listCandidatesForNovel(novel, 30);
        if (!retainedCandidates.length) continue;
        const existingPrimary = existing && retainedCandidates.find(candidate => String(candidate.id || '') === String(existing.candidateId || ''));
        const assessment = existingPrimary
          ? autoApplyAssessment(novel, existingPrimary, retainedCandidates)
          : selectAutoApplyCandidate(novel, retainedCandidates);
        if (!assessment || assessment.eligible !== true) {
          if (!existing) manualReview += 1;
          continue;
        }
        await appendBuffered(handle, state, `${JSON.stringify(snapshotNovel(enrichNovel(novel)))}\n`);
        count += 1;
      }
      if (!count) {
        await handle.close();
        handle = null;
        await durableRemoveAsync(tempPath, { force:true });
        return { batchId:'', count:0, manualReview };
      }
      await finalizeBatchFile(handle, tempPath, finalPath, state);
      handle = null;
      return { batchId, count, manualReview };
    } catch (error) {
      try { await handle?.close(); } catch {}
      try { await durableRemoveAsync(tempPath, { force:true }); } catch {}
      throw error;
    } finally { writingBatches.delete(batchId); }
  }


  async function quarantineBulkBatch(batchId, reason = '') {
    const filePath = bulkFilePath(batchId);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const quarantinePath = `${filePath}.corrupt-${stamp}`;
    try {
      await fs.promises.rename(filePath, quarantinePath);
      try { fsyncDirectorySync(bulkDir); } catch {}
      try {
        const prefix = `${path.basename(filePath)}.corrupt-`;
        const quarantines = (await fs.promises.readdir(bulkDir)).filter(name => name.startsWith(prefix)).sort().reverse();
        for (const name of quarantines.slice(MAX_QUARANTINED_BATCHES)) await fs.promises.rm(path.join(bulkDir, name), { force:true });
      } catch {}
      return { quarantined:true, quarantinePath, reason:String(reason || '') };
    } catch (error) {
      if (error?.code === 'ENOENT') return { quarantined:false, quarantinePath:'', reason:String(reason || '') };
      throw error;
    }
  }

  async function* readBulkBatch(batchId, startOffset = 0) {
    const filePath = bulkFilePath(batchId);
    const start = Math.max(0, Number(startOffset) || 0);
    const input = fs.createReadStream(filePath, { start, encoding:'utf8' });
    const lines = readline.createInterface({ input, crlfDelay:Infinity });
    let offset = start;
    try {
      for await (const line of lines) {
        const nextOffset = offset + Buffer.byteLength(line, 'utf8') + 1;
        if (line.trim()) {
          let novel;
          try { novel = JSON.parse(line); }
          catch (cause) {
            throw Object.assign(new Error(`metadata bulk batch is corrupt at byte offset ${offset}`), { code:'METADATA_BULK_BATCH_CORRUPT', batchId, offset, cause, pass:METADATA_BULK_BATCH_QUARANTINE_PASS });
          }
          yield { novel, nextOffset };
        }
        offset = nextOffset;
      }
    } finally {
      lines.close();
      input.destroy();
    }
  }

  async function removeBulkBatch(batchId) {
    if (!batchId) return false;
    try {
      return await durableRemoveAsync(bulkFilePath(batchId), { force:true });
    } catch {
      return false;
    }
  }

  async function assertBatchReadable(batchId, kindLabel) {
    const filePath = bulkFilePath(batchId);
    try {
      await fs.promises.access(filePath, fs.constants.R_OK);
    } catch {
      throw Object.assign(new Error(`${kindLabel} 배치 파일을 찾을 수 없습니다.`), { code:'METADATA_BULK_BATCH_NOT_FOUND' });
    }
    return filePath;
  }

  async function processBulkJob(job, context) {
    const batchId = safeBulkBatchId(job.batchId);
    await assertBatchReadable(batchId, '일괄 수집');
    const total = Math.max(0, Number(job.total) || 0);
    let cursor = Math.max(0, Number(job.cursor) || 0);
    let batchOffset = Math.max(0, Number(job.batchOffset) || 0);
    let succeeded = Math.max(0, Number(job.succeeded) || 0);
    let failed = Math.max(0, Number(job.failed) || 0);
    let empty = Math.max(0, Number(job.empty) || 0);
    let skipped = Math.max(0, Number(job.skipped) || 0);
    let autoApplied = Math.max(0, Number(job.autoApplied) || 0);
    let candidateOnly = Math.max(0, Number(job.candidateOnly) || 0);
    let recoveredApplied = Math.max(0, Number(job.recoveredApplied) || 0);
    let retriedItems = Math.max(0, Number(job.retriedItems) || 0);
    let itemRetryAttempts = Math.max(0, Number(job.itemRetryAttempts) || 0);
    let actionRequiredFailures = Math.max(0, Number(job.actionRequiredFailures) || 0);
    let recentFailures = Array.isArray(job.recentFailures) ? job.recentFailures.slice(-FAILURE_HISTORY_LIMIT) : [];
    const retryableFailures = new Map(job.retryableFailures || recentFailures
      .filter(item => item.retryable && !item.actionRequired).map(item => [item.novelId, 0]));
    let lastCheckpointAt = 0;
    let sinceCheckpoint = 0;
    async function checkpoint(novel, providerMessage = '') {
      await store.flush();
      context.update({
        progress:total ? Math.min(0.99, cursor / total) : 1,
        message:`전체 수집 ${cursor.toLocaleString()}/${total.toLocaleString()} · 성공 ${succeeded.toLocaleString()} · 실패 ${failed.toLocaleString()}${providerMessage ? ` · ${providerMessage}` : ''}`,
        cursor, batchOffset, succeeded, failed, empty, skipped, autoApplied, candidateOnly, recoveredApplied, retriedItems, itemRetryAttempts, actionRequiredFailures,
        currentNovelId:String(novel && novel.id || ''),
        currentTitle:clean(novel && novel.title, 200),
        recentFailures,
        retryableFailures:[...retryableFailures]
      });
    }
    try {
      for await (const entry of readBulkBatch(batchId, batchOffset)) {
        context.assertNotCancelled();
        const novel = entry.novel;
        if (Number(novel.retryNotBefore) > Date.now()) {
          await checkpoint(novel);
          return { deferUntil:Number(novel.retryNotBefore) };
        }
        let providerMessage = '';
        let itemRetried = false;
        const itemContext = {
          signal:context.signal,
          assertNotCancelled:context.assertNotCancelled,
          update:patch => { providerMessage = clean(patch && patch.message, 300); }
        };
        try {
          const retryResult = await runMetadataBulkItemWithRetry(
            () => processBulkCollectItem(job, enrichNovel(novel), { ...itemContext }), itemContext,
            { onRetry:({ delayMs }) => { providerMessage = `일시 오류 · ${Math.max(1, Math.ceil(delayMs / 1000))}초 후 작품 재시도`; } }
          );
          const outcome = retryResult.value || {};
          succeeded += Number(outcome.succeeded) || 0; empty += Number(outcome.empty) || 0; skipped += Number(outcome.skipped) || 0;
          autoApplied += Number(outcome.autoApplied) || 0; candidateOnly += Number(outcome.candidateOnly) || 0; recoveredApplied += Number(outcome.recoveredApplied) || 0;
          if (retryResult.retried) { retriedItems += 1; itemRetried = true; }
          itemRetryAttempts += Number(retryResult.retryAttempts) || 0;
        } catch (error) {
          if (context.signal && context.signal.aborted || error && error.code === 'METADATA_JOB_CANCELLED') throw error;
          failed += 1;
          const attempts = Array.isArray(error && error.attempts) ? error.attempts : [];
          const classification = error?.metadataRetryClassification || { kind:'permanent', actionRequired:false, retryable:false, retryAfterSeconds:0 };
          if (error?.bulkItemRetried) { retriedItems += 1; itemRetried = true; }
          itemRetryAttempts += Math.max(0, Number(error?.bulkItemRetryAttempts) || 0);
          if (classification.actionRequired === true) actionRequiredFailures += 1;
          if (novel?.id && classification.retryable && !classification.actionRequired) {
            retryableFailures.set(String(novel.id), Date.now() + Math.max(0, Number(classification.retryAfterSeconds) || 0) * 1000);
          }
          recentFailures.push({
            novelId:String(novel && novel.id || ''),
            title:clean(novel && novel.title, 200),
            code:clean(error && error.code, 120) || 'METADATA_ITEM_FAILED',
            message:clean(error && error.message || error, 500),
            failureClass:classification.kind,
            actionRequired:classification.actionRequired === true,
            retryable:classification.retryable === true,
            retryAfterSeconds:Math.max(0, Number(classification.retryAfterSeconds) || 0),
            itemAttempts:Math.max(1, Number(error && error.bulkItemAttempts) || 1),
            retryPolicyPass:classification.pass || METADATA_BULK_ITEM_RETRY_PASS,
            attempts:attempts.slice(-10)
          });
          if (recentFailures.length > FAILURE_HISTORY_LIMIT) recentFailures = recentFailures.slice(-FAILURE_HISTORY_LIMIT);
        }
        cursor += 1;
        batchOffset = entry.nextOffset;
        sinceCheckpoint += 1;
        const now = Date.now();
        if (sinceCheckpoint >= 10 || now - lastCheckpointAt >= 5000 || cursor >= total) {
          await checkpoint(novel, providerMessage);
          sinceCheckpoint = 0;
          lastCheckpointAt = now;
        }
      }
      await removeBulkBatch(batchId);
      return {
        bulk:true, total, processed:cursor, succeeded, failed, empty, skipped, autoApplied, candidateOnly, recoveredApplied, retriedItems, itemRetryAttempts, actionRequiredFailures, recentFailures,
        refreshCompositionPass:(job.mode === 'refresh' || job.bulkScope === 'refresh-all') ? passes.refreshComposition : null,
        rediscoverAllPass:job.rediscoverAll === true ? passes.rediscoverAll : null,
        restartResumePass:passes.restartResume,
        collectedSkipPass:passes.collectedSkip,
        autoApplyPass:passes.autoApplyRecovery
      };
    } catch (error) {
      const code = String(error && error.code || context.signal?.reason?.code || '');
      if (job.cancelRequested || code === 'METADATA_JOB_CANCELLED') await removeBulkBatch(batchId);
      else if (code === 'METADATA_BULK_BATCH_CORRUPT') {
        const quarantined = await quarantineBulkBatch(batchId, error?.message || code).catch(() => null);
        if (quarantined) error.quarantinePath = quarantined.quarantinePath;
      }
      throw error;
    }
  }

  async function processPendingApplyJob(job, context) {
    const batchId = safeBulkBatchId(job.batchId);
    await assertBatchReadable(batchId, '일괄 적용');
    const total = Math.max(0, Number(job.total) || 0);
    let cursor = Math.max(0, Number(job.cursor) || 0);
    let batchOffset = Math.max(0, Number(job.batchOffset) || 0);
    let appliedCount = Math.max(0, Number(job.appliedCount) || 0);
    let skipped = Math.max(0, Number(job.skipped) || 0);
    let failed = Math.max(0, Number(job.failed) || 0);
    let manualReview = Math.max(0, Number(job.manualReview) || 0);
    let recentFailures = Array.isArray(job.recentFailures) ? job.recentFailures.slice(-FAILURE_HISTORY_LIMIT) : [];
    let lastCheckpointAt = 0;
    let sinceCheckpoint = 0;
    try {
      for await (const entry of readBulkBatch(batchId, batchOffset)) {
        context.assertNotCancelled();
        const novel = entry.novel;
        try {
          const existing = store.getAppliedForNovel(novel);
          if (String(existing && existing.providerId || '') === 'manual') skipped += 1;
          else {
            const candidates = store.listCandidatesForNovel(novel, 30);
            const existingPrimary = existing && candidates.find(candidate => String(candidate.id || '') === String(existing.candidateId || ''));
            let assessment = existingPrimary
              ? autoApplyAssessment(novel, existingPrimary, candidates)
              : selectAutoApplyCandidate(novel, candidates);
            if (assessment && assessment.eligible === true && !hasCachedCandidateCover(assessment.candidate)) {
              await hydrateCompatibleCoverCandidate(novel, assessment, candidates, context);
              const refreshedCandidates = store.listCandidatesForNovel(novel, 30);
              const refreshedPrimary = existing && refreshedCandidates.find(candidate => String(candidate.id || '') === String(existing.candidateId || ''));
              assessment = refreshedPrimary
                ? autoApplyAssessment(novel, refreshedPrimary, refreshedCandidates)
                : selectAutoApplyCandidate(novel, refreshedCandidates);
              candidates.splice(0, candidates.length, ...refreshedCandidates);
            }
            if (!assessment || assessment.eligible !== true) {
              if (!existing) manualReview += 1;
              skipped += 1;
            } else {
              const composed = applyAutoAssessment(novel, assessment, candidates);
              if (composed) appliedCount += 1;
              else skipped += 1;
            }
          }
        } catch (error) {
          if (context.signal && context.signal.aborted || error && error.code === 'METADATA_JOB_CANCELLED') throw error;
          failed += 1;
          recentFailures.push({
            novelId:String(novel && novel.id || ''),
            title:clean(novel && novel.title, 200),
            code:clean(error && error.code, 120) || 'METADATA_BULK_APPLY_FAILED',
            message:clean(error && error.message || error, 500)
          });
          if (recentFailures.length > FAILURE_HISTORY_LIMIT) recentFailures = recentFailures.slice(-FAILURE_HISTORY_LIMIT);
        }
        cursor += 1;
        batchOffset = entry.nextOffset;
        sinceCheckpoint += 1;
        const now = Date.now();
        if (sinceCheckpoint >= 25 || now - lastCheckpointAt >= 3000 || cursor >= total) {
          await store.flush();
          context.update({
            progress:total ? Math.min(0.99, cursor / total) : 1,
            message:`후보 일괄 적용 ${cursor.toLocaleString()}/${total.toLocaleString()} · 적용 ${appliedCount.toLocaleString()} · 실패 ${failed.toLocaleString()}`,
            cursor, batchOffset, appliedCount, skipped, failed, manualReview,
            currentNovelId:String(novel && novel.id || ''),
            currentTitle:clean(novel && novel.title, 200),
            recentFailures
          });
          sinceCheckpoint = 0;
          lastCheckpointAt = now;
        }
      }
      await removeBulkBatch(batchId);
      return { bulkApply:true, total, processed:cursor, appliedCount, skipped, failed, manualReview, recentFailures, pass:passes.bulkApply };
    } catch (error) {
      const code = String(error && error.code || context.signal?.reason?.code || '');
      if (job.cancelRequested || code === 'METADATA_JOB_CANCELLED') await removeBulkBatch(batchId);
      else if (code === 'METADATA_BULK_BATCH_CORRUPT') {
        const quarantined = await quarantineBulkBatch(batchId, error?.message || code).catch(() => null);
        if (quarantined) error.quarantinePath = quarantined.quarantinePath;
      }
      throw error;
    }
  }

  function reconcileBulkBatchesOnStartup(queue) {
    if (!queue) throw new Error('metadata bulk queue is required');
    const activeSource = typeof queue.allActiveNewest === 'function' ? queue.allActiveNewest() : queue.all();
    const activeJobs = activeSource.filter(job => [bulkJobType, applyPendingJobType].includes(job.type)
      && ['queued','running'].includes(job.status)
      && ACTIVE_BULK_BATCH_RE.test(String(job.batchId || '')));
    const active = new Set(activeJobs.map(job => String(job.batchId)));
    let entries = [];
    try { entries = fs.readdirSync(bulkDir, { withFileTypes:true }); } catch { entries = []; }
    const nowMs = Date.now();
    let removedOrphans = 0;
    let removedTemps = 0;
    let failedMissing = 0;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(bulkDir, entry.name);
      if (BULK_FILE_RE.test(entry.name)) {
        const batchId = entry.name.slice(0,-6);
        if (!active.has(batchId)) {
          try { durableRemoveSync(fullPath, { force:true }); removedOrphans += 1; } catch {}
        }
        continue;
      }
      if (BULK_TEMP_FILE_RE.test(entry.name)) {
        try {
          const stat = fs.statSync(fullPath);
          if (nowMs - stat.mtimeMs > 5 * 60 * 1000) { durableRemoveSync(fullPath, { force:true }); removedTemps += 1; }
        } catch {}
      }
    }
    for (const job of activeJobs) {
      if (fs.existsSync(bulkFilePath(job.batchId))) continue;
      failedMissing += 1;
      queue.update(job, {
        status:'failed',
        message:'재시작 복구 실패: 일괄 배치 파일 없음',
        finishedAt:new Date().toISOString(),
        lastError:'METADATA_BULK_BATCH_NOT_FOUND',
        result:{ code:'METADATA_BULK_BATCH_NOT_FOUND', restartReconciled:true }
      });
    }
    try { fsyncDirectorySync(bulkDir); } catch {}
    return { active:activeJobs.length, removedOrphans, removedTemps, failedMissing, pass:METADATA_BULK_JOB_COORDINATOR_PASS };
  }

  return {
    isBatchWriting:batchId => writingBatches.has(batchId),
    bulkFilePath,
    writeBulkBatch,
    writePendingApplyBatch,
    readBulkBatch,
    removeBulkBatch,
    processBulkJob,
    processPendingApplyJob,
    reconcileBulkBatchesOnStartup,
    quarantineBulkBatch,
    pass:METADATA_BULK_JOB_COORDINATOR_PASS,
    quarantinePass:METADATA_BULK_BATCH_QUARANTINE_PASS
  };
}

module.exports = {
  METADATA_BULK_JOB_COORDINATOR_PASS,
  METADATA_BULK_BATCH_QUARANTINE_PASS,
  createMetadataBulkJobCoordinator
};
