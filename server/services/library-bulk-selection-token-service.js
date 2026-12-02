const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { once } = require('events');
const {
  LIBRARY_BULK_SELECTIONS_PATH,
  LIBRARY_BULK_JOBS_PATH,
  LIBRARY_BULK_JOURNAL_DIR,
  LIBRARY_BULK_SELECTIONS_DIR,
  LIBRARY_BULK_JOBS_DIR,
  LIBRARY_BULK_JOURNAL_INDEX_PATH
} = require('../config/paths');
const { loadJsonWithBackup, atomicWriteJsonAsync } = require('../repositories/json-file-store');

const LIBRARY_BULK_SELECTION_TOKEN_PASS = 'v752-library-bulk-selection-token-split-journal-pass';
const LIBRARY_BULK_SERVER_JOB_PASS = 'v752-library-bulk-server-job-durable-recovery-pass';
const LIBRARY_BULK_FAILURE_REPORT_PASS = 'v748-library-bulk-failure-report-pass';
const LIBRARY_BULK_DURABLE_JOURNAL_PASS = 'v752-library-bulk-split-async-journal-pass';
const LIBRARY_BULK_JOURNAL_HEALTH_PASS = 'v752-library-bulk-journal-health-pass';
const LIBRARY_BULK_FAILURE_JOURNAL_PASS = 'v802-library-bulk-failure-ndjson-pass';
const LIBRARY_BULK_FAILURE_SPARSE_INDEX_PASS = 'v803-library-bulk-failure-sparse-index-pass';
const LIBRARY_BULK_FAILURE_STREAM_PASS = 'v803-library-bulk-failure-stream-pass';
const DEFAULT_SELECTION_TTL_MS = 10 * 60 * 1000;
const DEFAULT_JOB_RESULT_TTL_MS = 2 * 60 * 60 * 1000;
const JOURNAL_COALESCE_MS = Math.max(250, Number(process.env.LIBRARY_BULK_JOURNAL_COALESCE_MS) || 1000);
const MAX_SELECTIONS = 64;
const MAX_JOBS = 96;
const MAX_JOB_FAILURES = 100000;
const FAILURE_SPARSE_INDEX_STRIDE = Math.max(100, Math.min(5000, Number(process.env.LIBRARY_BULK_FAILURE_INDEX_STRIDE) || 1000));
const MAX_SELECTION_FILE_BYTES = Math.max(1024 * 1024, Number(process.env.LIBRARY_BULK_SELECTION_MAX_BYTES) || 32 * 1024 * 1024);
const MAX_JOB_FILE_BYTES = Math.max(1024 * 1024, Number(process.env.LIBRARY_BULK_JOB_MAX_BYTES) || 64 * 1024 * 1024);
const MAX_JOURNAL_BYTES = Math.max(16 * 1024 * 1024, Number(process.env.LIBRARY_BULK_JOURNAL_MAX_BYTES) || 256 * 1024 * 1024);

const selections = new Map();
const jobs = new Map();
const pendingWrites = new Map();
const fileSizes = new Map();
const reservedSizes = new Map();
const failureSparseIndexes = new Map();
let journalBytes = 0;
let hydrating = true;
let indexTimer = null;
let indexWritePromise = null;
const journalHealth = {
  degraded:false,
  lastError:'',
  lastFailureAt:'',
  lastSuccessAt:'',
  bytes:0,
  quotaBytes:MAX_JOURNAL_BYTES
};

for (const dir of [LIBRARY_BULK_JOURNAL_DIR, LIBRARY_BULK_SELECTIONS_DIR, LIBRARY_BULK_JOBS_DIR]) {
  try { fs.mkdirSync(dir, { recursive:true }); } catch {}
}

function token() { return crypto.randomBytes(18).toString('base64url'); }
function now() { return Date.now(); }
function authKeyFromSession(session) {
  if (!session) return '';
  return `${String(session.kind || 'user')}:${String(session.userId || session.username || 'anonymous')}`;
}
function isActiveJob(job) { return !!job && ['queued','running','interrupted','recovering'].includes(String(job.status || '')); }
function selectionIsHeldByActiveJob(selectionToken) {
  const target = String(selectionToken || '');
  return !!target && [...jobs.values()].some(job => isActiveJob(job) && job.selectionToken === target);
}
function safeIso(value, fallback = '') {
  const ts = Date.parse(String(value || ''));
  return Number.isFinite(ts) ? new Date(ts).toISOString() : fallback;
}
function safeEntityId(value) {
  const id = String(value || '');
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) throw new Error('invalid bulk journal entity id');
  return id;
}
function selectionPath(id) { return path.join(LIBRARY_BULK_SELECTIONS_DIR, `${safeEntityId(id)}.json`); }
function jobPath(id) { return path.join(LIBRARY_BULK_JOBS_DIR, `${safeEntityId(id)}.json`); }
function failurePath(id) { return path.join(LIBRARY_BULK_JOBS_DIR, `${safeEntityId(id)}.failures.ndjson`); }
function jsonBytes(value) { return Buffer.byteLength(JSON.stringify(value), 'utf8'); }
function serializeSelection(selection) {
  return {
    version:2, token:String(selection.token || ''), authKey:String(selection.authKey || ''), ids:Array.isArray(selection.ids) ? selection.ids.slice() : [],
    total:Math.max(0, Number(selection.total) || 0), metadata:selection.metadata && typeof selection.metadata === 'object' ? selection.metadata : {},
    createdAt:Math.max(0, Number(selection.createdAt) || 0), expiresAt:Math.max(0, Number(selection.expiresAt) || 0), pass:LIBRARY_BULK_SELECTION_TOKEN_PASS
  };
}
function serializeJob(job) {
  return {
    version:3, requestId:String(job.requestId||''), requestHash:String(job.requestHash||''), id:String(job.id || ''), authKey:String(job.authKey || ''), selectionToken:String(job.selectionToken || ''), action:String(job.action || ''),
    status:String(job.status || ''), total:Math.max(0, Number(job.total) || 0), completed:Math.max(0, Number(job.completed) || 0),
    succeeded:Math.max(0, Number(job.succeeded) || 0), skipped:Math.max(0, Number(job.skipped) || 0), failed:Math.max(0, Number(job.failed) || 0),
    recentFailures:Array.isArray(job.recentFailures) ? job.recentFailures.slice(-50) : [], failureCount:Math.max(0, Number(job.failureCount) || 0),
    cursor:Math.max(0, Number(job.cursor) || 0), failureJournalPass:LIBRARY_BULK_FAILURE_JOURNAL_PASS,
    watchAffected:!!job.watchAffected, cancelRequested:!!job.cancelRequested, message:String(job.message || ''),
    metadata:job.metadata && typeof job.metadata === 'object' ? job.metadata : {}, createdAt:String(job.createdAt || ''), updatedAt:String(job.updatedAt || ''),
    finishedAt:String(job.finishedAt || ''), expiresAt:Number(job.expiresAt) || 0, recoveryCount:Math.max(0, Number(job.recoveryCount) || 0),
    durabilityStatus:String(job.durabilityStatus || 'pending'), durabilityError:String(job.durabilityError || ''), durabilityUpdatedAt:String(job.durabilityUpdatedAt || ''),
    pass:LIBRARY_BULK_SERVER_JOB_PASS
  };
}
function setFileSize(filePath, size) {
  const previous = Math.max(0, Number(fileSizes.get(filePath)) || 0);
  const next = Math.max(0, Number(size) || 0);
  fileSizes.set(filePath, next);
  journalBytes = Math.max(0, journalBytes - previous + next);
  journalHealth.bytes = journalBytes;
}
function removeFileSize(filePath) {
  const previous = Math.max(0, Number(fileSizes.get(filePath)) || 0);
  fileSizes.delete(filePath);
  journalBytes = Math.max(0, journalBytes - previous);
  journalHealth.bytes = journalBytes;
}
function markJournalFailure(error, job = null) {
  const message = String(error?.message || error || 'journal write failed').slice(0, 1000);
  journalHealth.degraded = true;
  journalHealth.lastError = message;
  journalHealth.lastFailureAt = new Date().toISOString();
  if (job) {
    job.durabilityStatus = 'degraded';
    job.durabilityError = message;
    job.durabilityUpdatedAt = journalHealth.lastFailureAt;
  }
  console.error('[bulk-journal] persist failed:', message);
}
function markJournalSuccess(job = null) {
  journalHealth.lastSuccessAt = new Date().toISOString();
  if (job) {
    job.durabilityStatus = 'healthy';
    job.durabilityError = '';
    job.durabilityUpdatedAt = journalHealth.lastSuccessAt;
  }
  const degradedJobs = [...jobs.values()].some(item => item.durabilityStatus === 'degraded');
  const degradedSelections = [...selections.values()].some(item => item.durabilityStatus === 'degraded');
  if (!degradedJobs && !degradedSelections) {
    journalHealth.degraded = false;
    journalHealth.lastError = '';
  }
}
function projectedJournalBytes(filePath, bytes) {
  let projected = journalBytes;
  for (const [reservedPath, reservedBytes] of reservedSizes) {
    if (reservedPath === filePath) continue;
    projected += Math.max(0, Number(reservedBytes) || 0) - Math.max(0, Number(fileSizes.get(reservedPath)) || 0);
  }
  projected += Math.max(0, Number(bytes) || 0) - Math.max(0, Number(fileSizes.get(filePath)) || 0);
  return projected;
}
function assertByteBudget(filePath, bytes, maxBytes) {
  if (bytes > maxBytes) {
    const error = new Error(`bulk journal entity exceeds byte budget (${bytes} > ${maxBytes})`);
    error.code = 'LIBRARY_BULK_JOURNAL_ENTITY_TOO_LARGE';
    error.statusCode = 507;
    throw error;
  }
  const projected = projectedJournalBytes(filePath, bytes);
  if (projected > MAX_JOURNAL_BYTES) {
    const error = new Error(`bulk journal quota exceeded (${projected} > ${MAX_JOURNAL_BYTES})`);
    error.code = 'LIBRARY_BULK_JOURNAL_QUOTA_EXCEEDED';
    error.statusCode = 507;
    throw error;
  }
}
async function writeDocument(filePath, document, maxBytes, job = null) {
  const bytes = jsonBytes(document);
  assertByteBudget(filePath, bytes, maxBytes);
  reservedSizes.set(filePath, bytes);
  try {
    await atomicWriteJsonAsync(filePath, document);
    // Reservation and committed size are updated synchronously so another writer
    // never observes both values at once and over-counts the same file.
    reservedSizes.delete(filePath);
    setFileSize(filePath, bytes);
  } catch (error) {
    reservedSizes.delete(filePath);
    throw error;
  }
}
function entityKey(kind, id) { return `${kind}:${id}`; }
function queueWrite(kind, id, getDocument, { immediate = false, job = null } = {}) {
  if (hydrating) return Promise.resolve({ skipped:true });
  const key = entityKey(kind, id);
  const filePath = kind === 'selection' ? selectionPath(id) : jobPath(id);
  const maxBytes = kind === 'selection' ? MAX_SELECTION_FILE_BYTES : MAX_JOB_FILE_BYTES;
  let state = pendingWrites.get(key);
  if (!state) {
    state = {
      key, kind, id, filePath, maxBytes, getDocument, job, timer:null, promise:null, resolve:null, reject:null,
      running:false, immediateQueued:false, revision:1, immediateRequested:Boolean(immediate)
    };
    state.promise = new Promise((resolve, reject) => { state.resolve = resolve; state.reject = reject; });
    pendingWrites.set(key, state);
  } else {
    state.getDocument = getDocument;
    state.job = job || state.job;
    state.revision += 1;
    if (immediate) state.immediateRequested = true;
  }
  const execute = async () => {
    if (state.running) return;
    state.running = true; state.immediateQueued = false;
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
    const capturedRevision = state.revision;
    state.immediateRequested = false;
    try {
      const document = state.getDocument();
      if (!document) {
        await fs.promises.rm(state.filePath, { force:true });
        removeFileSize(state.filePath);
      } else {
        await writeDocument(state.filePath, document, state.maxBytes, state.job);
      }
      if (state.kind === 'selection') {
        const selection = selections.get(state.id);
        if (selection) {
          selection.durabilityStatus = 'healthy';
          selection.durabilityError = '';
          selection.durabilityUpdatedAt = new Date().toISOString();
        }
        markJournalSuccess();
      } else if (state.kind === 'job') {
        const linkedSelection = selections.get(state.job?.selectionToken);
        if (!linkedSelection || linkedSelection.durabilityStatus === 'healthy') markJournalSuccess(state.job);
      }
    } catch (error) {
      if (state.kind === 'selection') {
        const selection = selections.get(state.id);
        if (selection) {
          selection.durabilityStatus = 'degraded';
          selection.durabilityError = String(error?.message || error || 'journal write failed').slice(0, 1000);
          selection.durabilityUpdatedAt = new Date().toISOString();
          for (const linkedJob of jobs.values()) if (linkedJob.selectionToken === selection.token) {
            linkedJob.durabilityStatus = 'degraded';
            linkedJob.durabilityError = selection.durabilityError;
            linkedJob.durabilityUpdatedAt = selection.durabilityUpdatedAt;
          }
        }
        markJournalFailure(error);
      } else markJournalFailure(error, state.job);
      state.reject(error);
      pendingWrites.delete(key);
      scheduleIndexWrite();
      return;
    } finally {
      state.running = false;
    }
    // A mutation may land while the async fsync/rename is in flight. Do not
    // resolve/delete the pending state until the newest revision is durable.
    if (state.revision !== capturedRevision) {
      if (state.immediateRequested) {
        state.immediateQueued = true;
        queueMicrotask(execute);
      } else {
        state.timer = setTimeout(execute, JOURNAL_COALESCE_MS);
        if (typeof state.timer.unref === 'function') state.timer.unref();
      }
      return;
    }
    state.resolve({ ok:true });
    pendingWrites.delete(key);
    scheduleIndexWrite();
  };
  if (immediate && !state.immediateQueued && !state.running) {
    state.immediateQueued = true;
    queueMicrotask(execute);
  } else if (!state.running && !state.timer && !state.immediateQueued) {
    state.timer = setTimeout(execute, JOURNAL_COALESCE_MS);
    if (typeof state.timer.unref === 'function') state.timer.unref();
  }
  return state.promise;
}
function persistSelection(selection, options = {}) {
  return queueWrite('selection', selection.token, () => selections.has(selection.token) ? serializeSelection(selection) : null, options).catch(() => ({ ok:false }));
}
function persistJob(job, options = {}) {
  return queueWrite('job', job.id, () => jobs.has(job.id) ? serializeJob(job) : null, { ...options, job }).catch(() => ({ ok:false }));
}
async function removeEntity(kind, id) {
  const filePath = kind === 'selection' ? selectionPath(id) : jobPath(id);
  await queueWrite(kind, id, () => null, { immediate:true }).catch(() => fs.promises.rm(filePath, { force:true }).catch(() => {}));
  if (kind === 'job') {
    const failuresFile = failurePath(id);
    await fs.promises.rm(failuresFile, { force:true }).catch(() => {});
    removeFileSize(failuresFile);
    failureSparseIndexes.delete(String(id));
  }
}

function failureLine(result) {
  return `${JSON.stringify(result && typeof result === 'object' ? result : {})}\n`;
}

async function migrateLegacyFailures(job) {
  const legacy = Array.isArray(job?.legacyFailures) ? job.legacyFailures : [];
  if (!job || !legacy.length) return false;
  const filePath = failurePath(job.id);
  let existingSize = 0;
  try { existingSize = Math.max(0, Number((await fs.promises.stat(filePath)).size) || 0); } catch {}
  if (!existingSize) {
    const body = legacy.slice(0, MAX_JOB_FAILURES).map(failureLine).join('');
    const bytes = Buffer.byteLength(body, 'utf8');
    assertByteBudget(filePath, bytes, MAX_JOB_FILE_BYTES);
    await fs.promises.writeFile(filePath, body, { encoding:'utf8', flag:'wx' }).catch(async error => {
      if (error?.code !== 'EEXIST') throw error;
    });
    try { existingSize = Math.max(0, Number((await fs.promises.stat(filePath)).size) || bytes); } catch { existingSize = bytes; }
    setFileSize(filePath, existingSize);
  }
  failureSparseIndexes.delete(String(job.id || ''));
  job.failureCount = Math.max(Math.max(0, Number(job.failureCount) || 0), Math.min(MAX_JOB_FAILURES, legacy.length));
  job.legacyFailures = [];
  return true;
}

async function appendJobFailure(job, result) {
  if (!job || !result) return false;
  const item = { ...result };
  job.recentFailures = [...(job.recentFailures || []), item].slice(-50);
  if (Math.max(0, Number(job.failureCount) || 0) >= MAX_JOB_FAILURES) return false;
  try {
    if (Array.isArray(job.legacyFailures) && job.legacyFailures.length) await migrateLegacyFailures(job);
    const filePath = failurePath(job.id);
    let previous = Math.max(0, Number(fileSizes.get(filePath)) || 0);
    if (!fileSizes.has(filePath)) {
      try { previous = Math.max(0, Number((await fs.promises.stat(filePath)).size) || 0); setFileSize(filePath, previous); } catch {}
    }
    const line = failureLine(item);
    const bytes = Buffer.byteLength(line, 'utf8');
    assertByteBudget(filePath, previous + bytes, MAX_JOB_FILE_BYTES);
    await fs.promises.appendFile(filePath, line, 'utf8');
    setFileSize(filePath, previous + bytes);
    const currentLine = Math.max(0, Number(job.failureCount) || 0);
    const sparse = failureSparseIndexes.get(String(job.id || ''));
    if (sparse) {
      if (currentLine % FAILURE_SPARSE_INDEX_STRIDE === 0 && !sparse.entries.some(entry => entry.line === currentLine)) {
        sparse.entries.push({ line:currentLine, offset:previous });
      }
      sparse.fileSize = previous + bytes;
      sparse.lineCount = currentLine + 1;
    }
    job.failureCount = Math.min(MAX_JOB_FAILURES, currentLine + 1);
    return true;
  } catch (error) {
    markJournalFailure(error, job);
    return false;
  }
}

async function buildFailureSparseIndex(job) {
  if (!job) return { entries:[{ line:0, offset:0 }], lineCount:0, fileSize:0, pass:LIBRARY_BULK_FAILURE_SPARSE_INDEX_PASS };
  const id = String(job.id || '');
  const filePath = failurePath(id);
  let stat;
  try { stat = await fs.promises.stat(filePath); } catch { return { entries:[{ line:0, offset:0 }], lineCount:0, fileSize:0, pass:LIBRARY_BULK_FAILURE_SPARSE_INDEX_PASS }; }
  const existing = failureSparseIndexes.get(id);
  if (existing && Number(existing.ino || 0) === Number(stat.ino || 0) && Number(existing.fileSize || 0) <= Number(stat.size || 0)) return existing;
  const entries = [{ line:0, offset:0 }];
  let line = 0;
  let baseOffset = 0;
  const stream = fs.createReadStream(filePath);
  try {
    for await (const chunk of stream) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      for (let i = 0; i < buffer.length; i += 1) {
        if (buffer[i] !== 10) continue;
        line += 1;
        const nextOffset = baseOffset + i + 1;
        if (line % FAILURE_SPARSE_INDEX_STRIDE === 0) entries.push({ line, offset:nextOffset });
      }
      baseOffset += buffer.length;
    }
  } finally {
    stream.destroy();
  }
  const value = {
    entries,
    lineCount:line,
    fileSize:Math.max(0, Number(stat.size) || baseOffset),
    ino:Number(stat.ino) || 0,
    stride:FAILURE_SPARSE_INDEX_STRIDE,
    pass:LIBRARY_BULK_FAILURE_SPARSE_INDEX_PASS
  };
  failureSparseIndexes.set(id, value);
  return value;
}

function findFailureSparseStart(index, start) {
  const entries = Array.isArray(index && index.entries) ? index.entries : [];
  let low = 0;
  let high = entries.length - 1;
  let best = entries[0] || { line:0, offset:0 };
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const entry = entries[middle];
    if (Number(entry && entry.line) <= start) { best = entry; low = middle + 1; }
    else high = middle - 1;
  }
  return best;
}

async function readFailureJournalPage(job, start, size) {
  const legacy = Array.isArray(job?.legacyFailures) ? job.legacyFailures : [];
  if (legacy.length) return legacy.slice(start, start + size);
  const filePath = failurePath(job.id);
  const items = [];
  let index = 0;
  let startOffset = 0;
  if (start >= FAILURE_SPARSE_INDEX_STRIDE) {
    const sparse = await buildFailureSparseIndex(job);
    const marker = findFailureSparseStart(sparse, start);
    index = Math.max(0, Number(marker && marker.line) || 0);
    startOffset = Math.max(0, Number(marker && marker.offset) || 0);
  }
  let stream;
  try { stream = fs.createReadStream(filePath, { encoding:'utf8', start:startOffset }); }
  catch { return items; }
  stream.on('error', () => {});
  const reader = readline.createInterface({ input:stream, crlfDelay:Infinity });
  try {
    for await (const line of reader) {
      if (!line) continue;
      if (index >= start && items.length < size) {
        try { items.push(JSON.parse(line)); } catch {}
      }
      index += 1;
      if (items.length >= size) break;
    }
  } catch {}
  finally { reader.close(); stream.destroy(); }
  return items;
}

async function writeWithBackpressure(writable, chunk) {
  if (!writable || writable.destroyed || writable.writableEnded) {
    const error = new Error('failure report stream closed');
    error.code = 'BULK_FAILURE_STREAM_CLOSED';
    throw error;
  }
  if (!writable.write(chunk)) await once(writable, 'drain');
}

async function streamJobFailureReport(jobId, authKey = '', writable) {
  const job = getJob(jobId, authKey);
  if (!job) return null;
  const header = {
    jobId:job.id,
    action:job.action,
    total:Math.max(0, Number(job.total) || 0),
    failed:Math.max(0, Number(job.failed) || 0),
    generatedAt:new Date().toISOString(),
    pass:LIBRARY_BULK_FAILURE_STREAM_PASS
  };
  const prefix = `${JSON.stringify(header).slice(0, -1)},"failures":[`;
  await writeWithBackpressure(writable, prefix);
  let first = true;
  let emitted = 0;
  const legacy = Array.isArray(job.legacyFailures) ? job.legacyFailures : [];
  if (legacy.length) {
    for (const item of legacy.slice(0, MAX_JOB_FAILURES)) {
      await writeWithBackpressure(writable, `${first ? '' : ','}${JSON.stringify(item && typeof item === 'object' ? item : {})}`);
      first = false;
      emitted += 1;
    }
  } else {
    const filePath = failurePath(job.id);
    let stream;
    try { stream = fs.createReadStream(filePath, { encoding:'utf8' }); }
    catch { stream = null; }
    if (stream) {
      stream.on('error', () => {});
      const reader = readline.createInterface({ input:stream, crlfDelay:Infinity });
      try {
        for await (const line of reader) {
          if (!line) continue;
          await writeWithBackpressure(writable, `${first ? '' : ','}${line}`);
          first = false;
          emitted += 1;
          if (emitted >= MAX_JOB_FAILURES) break;
        }
      } finally {
        reader.close();
        stream.destroy();
      }
    }
  }
  await writeWithBackpressure(writable, ']}');
  return { job, emitted, total:Math.max(0, Number(job.failureCount) || 0), pass:LIBRARY_BULK_FAILURE_STREAM_PASS };
}

async function collectJobFailureNovelIds(job) {
  if (!job) return [];
  const legacy = Array.isArray(job.legacyFailures) ? job.legacyFailures : [];
  if (legacy.length) return Array.from(new Set(legacy.map(item => String(item?.novelId || '')).filter(Boolean)));
  const filePath = failurePath(job.id);
  const ids = new Set();
  let stream;
  try { stream = fs.createReadStream(filePath, { encoding:'utf8' }); }
  catch { return []; }
  stream.on('error', () => {});
  const reader = readline.createInterface({ input:stream, crlfDelay:Infinity });
  try {
    for await (const line of reader) {
      if (!line) continue;
      try {
        const id = String(JSON.parse(line)?.novelId || '');
        if (id) ids.add(id);
      } catch {}
    }
  } catch {}
  finally { reader.close(); stream.destroy(); }
  return [...ids];
}
function indexDocument() {
  return {
    version:2,
    pass:LIBRARY_BULK_DURABLE_JOURNAL_PASS,
    updatedAt:new Date().toISOString(),
    bytes:journalBytes,
    quotaBytes:MAX_JOURNAL_BYTES,
    selections:[...selections.values()].map(item => ({ token:item.token, total:item.total, expiresAt:item.expiresAt })),
    jobs:[...jobs.values()].map(item => ({ id:item.id, action:item.action, status:item.status, completed:item.completed, total:item.total, updatedAt:item.updatedAt, durabilityStatus:item.durabilityStatus || 'pending' }))
  };
}
function scheduleIndexWrite({ immediate = false } = {}) {
  if (hydrating) return;
  if (indexTimer) { clearTimeout(indexTimer); indexTimer = null; }
  const run = async () => {
    try {
      const doc = indexDocument();
      indexWritePromise = writeDocument(LIBRARY_BULK_JOURNAL_INDEX_PATH, doc, 4 * 1024 * 1024);
      await indexWritePromise;
    } catch (error) { markJournalFailure(error); }
    finally { indexWritePromise = null; }
  };
  if (immediate) {indexWritePromise=Promise.resolve().then(run);}
  else {
    indexTimer = setTimeout(run, JOURNAL_COALESCE_MS);
    if (typeof indexTimer.unref === 'function') indexTimer.unref();
  }
}
function readEntityDirectory(dir, mapper) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names) {
    if (!name.endsWith('.json') || name.endsWith('.bak')) continue;
    const filePath = path.join(dir, name);
    const loaded = loadJsonWithBackup(filePath, null);
    if (!loaded?.data || typeof loaded.data !== 'object') continue;
    try { mapper(loaded.data); } catch (error) { console.warn('[bulk-journal] skipping invalid entity:', name, error?.message || error); }
    try { setFileSize(filePath, fs.statSync(filePath).size); } catch {}
  }
}
function hydrateSelection(raw) {
  const id = String(raw?.token || '').trim();
  const authKey = String(raw?.authKey || '').trim();
  if (!id || !authKey) return;
  const ids = Array.from(new Set((Array.isArray(raw.ids) ? raw.ids : []).map(value => String(value || '').trim()).filter(Boolean)));
  selections.set(id, { token:id, authKey, ids, total:ids.length, metadata:raw.metadata && typeof raw.metadata === 'object' ? { ...raw.metadata } : {}, createdAt:Math.max(0, Number(raw.createdAt) || now()), expiresAt:Math.max(0, Number(raw.expiresAt) || 0), durabilityStatus:'healthy', durabilityError:'', durabilityUpdatedAt:new Date().toISOString(), pass:LIBRARY_BULK_SELECTION_TOKEN_PASS });
}
function hydrateJob(raw) {
  const id = String(raw?.id || '').trim();
  const authKey = String(raw?.authKey || '').trim();
  if (!id || !authKey) return;
  const previousStatus = String(raw.status || 'failed');
  const wasRecoverable = ['queued','running','recovering','interrupted'].includes(previousStatus);
  const cancelRequested = raw.cancelRequested === true;
  const cancelledOnRecovery = wasRecoverable && cancelRequested;
  const interruptedOnRecovery = wasRecoverable && !cancelledOnRecovery;
  const ts = now();
  const job = {
    id, authKey, requestId:String(raw.requestId||''),requestHash:String(raw.requestHash||''),selectionToken:String(raw.selectionToken || ''), action:String(raw.action || ''), status:cancelledOnRecovery ? 'cancelled' : (interruptedOnRecovery ? 'interrupted' : previousStatus),
    total:Math.max(0, Number(raw.total) || 0), completed:Math.max(0, Number(raw.completed) || 0), succeeded:Math.max(0, Number(raw.succeeded) || 0),
    skipped:Math.max(0, Number(raw.skipped) || 0), failed:Math.max(0, Number(raw.failed) || 0), recentFailures:Array.isArray(raw.recentFailures) ? raw.recentFailures.slice(-50) : [],
    failureCount:Math.max(0, Number(raw.failureCount) || (Array.isArray(raw.failures) ? raw.failures.length : 0)), legacyFailures:Array.isArray(raw.failures) ? raw.failures.slice(-MAX_JOB_FAILURES) : [],
    cursor:Math.max(0, Number(raw.cursor) || Number(raw.completed) || 0), watchAffected:!!raw.watchAffected, cancelRequested,
    message:cancelledOnRecovery ? '취소됨 · 서버 재시작 시 취소 요청 복구' : (interruptedOnRecovery ? '서버 재시작 후 작업 복구 대기' : String(raw.message || '')), metadata:raw.metadata && typeof raw.metadata === 'object' ? { ...raw.metadata } : {},
    createdAt:safeIso(raw.createdAt, new Date(ts).toISOString()), updatedAt:new Date(ts).toISOString(), finishedAt:(cancelledOnRecovery ? new Date(ts).toISOString() : (interruptedOnRecovery ? '' : safeIso(raw.finishedAt, ''))),
    expiresAt:interruptedOnRecovery ? Number.MAX_SAFE_INTEGER : Math.max(0, cancelledOnRecovery ? ts + DEFAULT_JOB_RESULT_TTL_MS : (Number(raw.expiresAt) || (ts + DEFAULT_JOB_RESULT_TTL_MS))), controller:null,
    recoveryCount:Math.max(0, Number(raw.recoveryCount) || 0) + (interruptedOnRecovery ? 1 : 0), durabilityStatus:'healthy', durabilityError:'', durabilityUpdatedAt:new Date(ts).toISOString(), pass:LIBRARY_BULK_SERVER_JOB_PASS
  };
  jobs.set(id, job);
  if (interruptedOnRecovery) {
    const selection = selections.get(job.selectionToken);
    if (selection) selection.expiresAt = Math.max(selection.expiresAt, ts + DEFAULT_SELECTION_TTL_MS);
  }
}
function hydrateLegacyState() {
  const selectionDoc = loadJsonWithBackup(LIBRARY_BULK_SELECTIONS_PATH, { version:1, selections:[] });
  for (const raw of Array.isArray(selectionDoc.data?.selections) ? selectionDoc.data.selections : []) if (!selections.has(String(raw?.token || ''))) hydrateSelection(raw);
  const jobDoc = loadJsonWithBackup(LIBRARY_BULK_JOBS_PATH, { version:1, jobs:[] });
  for (const raw of Array.isArray(jobDoc.data?.jobs) ? jobDoc.data.jobs : []) if (!jobs.has(String(raw?.id || ''))) hydrateJob(raw);
}
function hydrateDurableState() {
  readEntityDirectory(LIBRARY_BULK_SELECTIONS_DIR, hydrateSelection);
  readEntityDirectory(LIBRARY_BULK_JOBS_DIR, hydrateJob);
  hydrateLegacyState();
  for (const job of jobs.values()) {
    const filePath = failurePath(job.id);
    try { setFileSize(filePath, fs.statSync(filePath).size); } catch {}
  }
}
function prune({ persist = true } = {}) {
  const ts = now();
  const removedSelections = [];
  const removedJobs = [];
  for (const [key, value] of selections) if (!value || (value.expiresAt <= ts && !selectionIsHeldByActiveJob(key))) { selections.delete(key); removedSelections.push(key); }
  for (const [key, value] of jobs) if (!value || (!isActiveJob(value) && value.expiresAt <= ts)) { jobs.delete(key); removedJobs.push(key); }
  while (selections.size > MAX_SELECTIONS) {
    const removable = [...selections.keys()].find(key => !selectionIsHeldByActiveJob(key));
    if (!removable) break;
    selections.delete(removable); removedSelections.push(removable);
  }
  if (jobs.size > MAX_JOBS) {
    const removable=[...jobs.values()].filter(job=>!isActiveJob(job)).sort((a,b)=>Date.parse(a.updatedAt||0)-Date.parse(b.updatedAt||0));
    while (jobs.size > MAX_JOBS && removable.length) { const id=removable.shift().id; jobs.delete(id); removedJobs.push(id); }
  }
  removedJobs.forEach(id => failureSparseIndexes.delete(String(id)));
  if (persist) {
    removedSelections.forEach(id => removeEntity('selection', id));
    removedJobs.forEach(id => removeEntity('job', id));
    if (removedSelections.length || removedJobs.length) scheduleIndexWrite();
  }
}
function createSelection({ authKey = '', ids = [], metadata = {}, ttlMs = DEFAULT_SELECTION_TTL_MS } = {}) {
  prune();
  const unique = Array.from(new Set((Array.isArray(ids) ? ids : []).map(value => String(value || '').trim()).filter(Boolean)));
  const id = token();
  const createdAt = now();
  const selection = { token:id, authKey:String(authKey || ''), ids:unique, total:unique.length, metadata:metadata && typeof metadata === 'object' ? { ...metadata } : {}, createdAt, expiresAt:createdAt + Math.max(60_000, Math.min(30 * 60_000, Number(ttlMs) || DEFAULT_SELECTION_TTL_MS)), durabilityStatus:'pending', durabilityError:'', durabilityUpdatedAt:'', durableReadyPromise:null, pass:LIBRARY_BULK_SELECTION_TOKEN_PASS };
  selections.set(id, selection);
  prune({ persist:false });
  selection.durableReadyPromise = persistSelection(selection, { immediate:true });
  scheduleIndexWrite({ immediate:true });
  return selection;
}
async function waitForSelectionDurability(selection) {
  if (!selection) return { ok:false, error:new Error('selection missing') };
  if (selection.durableReadyPromise) {
    const result = await selection.durableReadyPromise;
    if (result?.ok === false) return { ok:false, error:new Error(selection.durabilityError || 'selection journal degraded') };
    return { ok:selection.durabilityStatus === 'healthy', error:selection.durabilityStatus === 'healthy' ? null : new Error(selection.durabilityError || 'selection journal degraded') };
  }
  return { ok:selection.durabilityStatus === 'healthy', error:selection.durabilityStatus === 'healthy' ? null : new Error(selection.durabilityError || 'selection journal degraded') };
}
function getSelection(selectionToken, authKey = '') {
  prune();
  const selection = selections.get(String(selectionToken || '')) || null;
  if (!selection || selection.authKey !== String(authKey || '')) return null;
  if (selection.expiresAt <= now() && !selectionIsHeldByActiveJob(selection.token)) return null;
  return selection;
}
function refreshSelection(selectionToken, authKey = '', ttlMs = DEFAULT_SELECTION_TTL_MS) {
  const selection=getSelection(selectionToken,authKey); if(!selection) return null;
  selection.expiresAt=now()+Math.max(60_000,Math.min(30*60_000,Number(ttlMs)||DEFAULT_SELECTION_TTL_MS));
  selection.durabilityStatus='pending';
  selection.durableReadyPromise=persistSelection(selection,{immediate:true});
  return selection;
}
async function releaseSelection(selectionToken, authKey = '') {
  const selection=selections.get(String(selectionToken || '')) || null;
  if(!selection || selection.authKey!==String(authKey||''))return false;
  if (selectionIsHeldByActiveJob(selection.token)) return false;
  selections.delete(selection.token);
  await removeEntity('selection', selection.token);
  return true;
}
function pageSelection(selectionToken, authKey, { offset = 0, limit = 500, excludeIds = [] } = {}) {
  const selection=getSelection(selectionToken,authKey); if(!selection)return null;
  const excluded=new Set((Array.isArray(excludeIds)?excludeIds:[]).map(value=>String(value||'')).filter(Boolean));
  const start=Math.max(0,Math.floor(Number(offset)||0)); const size=Math.max(1,Math.min(2000,Math.floor(Number(limit)||500)));
  if (!excluded.size) return {selection,ids:selection.ids.slice(start,start+size),total:selection.ids.length,nextOffset:start+size<selection.ids.length?start+size:null};
  const ids=[]; let visibleIndex=0; let total=0;
  for (const id of selection.ids) {
    if (excluded.has(id)) continue;
    if (visibleIndex >= start && ids.length < size) ids.push(id);
    visibleIndex += 1;
    total += 1;
  }
  return {selection,ids,total,nextOffset:start+ids.length<total?start+ids.length:null};
}
function updateJob(job, patch, { immediate = false } = {}) {
  Object.assign(job, patch || {}, { updatedAt:new Date().toISOString() });
  if(!isActiveJob(job)) job.expiresAt=now()+DEFAULT_JOB_RESULT_TTL_MS;
  persistJob(job, { immediate:immediate || !isActiveJob(job) });
  return job;
}
function startJobRunner(job, runner) {
  if (!job || typeof runner !== 'function') return job;
  if (job.controller && isActiveJob(job) && job.status !== 'interrupted') return job;
  const controller = new AbortController();
  job.controller = controller;
  setImmediate(async()=>{
    if(job.cancelRequested)return updateJob(job,{status:'cancelled',message:'취소됨',finishedAt:new Date().toISOString()},{immediate:true});
    updateJob(job,{status:job.status === 'interrupted' ? 'recovering' : 'running',message:job.status === 'interrupted' ? '서버 재시작 후 작업 복구 중' : '처리 중'});
    try {
      await runner(job, patch => updateJob(job, patch), controller.signal);
      if(job.cancelRequested||controller.signal.aborted) updateJob(job,{status:'cancelled',message:'취소됨',finishedAt:new Date().toISOString()},{immediate:true});
      else updateJob(job,{status:job.failed?'completed_with_errors':'completed',message:job.failed?'일부 항목을 처리하지 못했습니다.':'완료',finishedAt:new Date().toISOString()},{immediate:true});
    } catch(error) {
      updateJob(job,{status:controller.signal.aborted?'cancelled':'failed',message:controller.signal.aborted?'취소됨':String(error?.message||error||'작업 실패'),finishedAt:new Date().toISOString()},{immediate:true});
    } finally { job.controller = null; }
  });
  return job;
}
function normalizeRequestId(value) {
  const id=String(value||'');
  if(id && !/^[a-zA-Z0-9_-]{16,96}$/.test(id))throw Object.assign(new Error('invalid request id'),{code:'LIBRARY_BULK_REQUEST_INVALID',statusCode:400});
  return id;
}
function requestHash({selectionToken,action,metadata={}}){
  return crypto.createHash('sha256').update(JSON.stringify([selectionToken,action,metadata.targetCategoryPath||'',[...new Set(metadata.excludedNovelIds||[])].sort(),metadata.watchNovelId||''])).digest('hex');
}
function getJobByRequest(requestId,authKey='') {
  const id=normalizeRequestId(requestId);if(!id)return null;
  return [...jobs.values()].find(job=>job.authKey===authKey && job.requestId===id)||null;
}
function findRequestJob(input) {
  const existing=getJobByRequest(input.requestId,input.authKey);
  if(existing && existing.requestHash!==requestHash(input))throw Object.assign(new Error('작업 결과를 먼저 확인해 주세요.'),{code:'LIBRARY_BULK_REQUEST_CONFLICT',statusCode:409});
  return existing;
}
function createJob({ authKey = '', selectionToken = '', action = '', total = 0, metadata = {}, runner,requestId='' } = {}) {
  prune();requestId=normalizeRequestId(requestId);const existing=findRequestJob({authKey,selectionToken,action,metadata,requestId});if(existing)return existing;
  const id=token(); const ts=now();
  const job={id,requestId,requestHash:requestHash({selectionToken,action,metadata}),authKey:String(authKey||''),selectionToken:String(selectionToken||''),action:String(action||''),status:'queued',total:Math.max(0,Number(total)||0),completed:0,succeeded:0,skipped:0,failed:0,recentFailures:[],failureCount:0,legacyFailures:[],cursor:0,watchAffected:false,cancelRequested:false,message:'복구 저널 저장 중',metadata:metadata&&typeof metadata==='object'?{...metadata}:{},createdAt:new Date(ts).toISOString(),updatedAt:new Date(ts).toISOString(),finishedAt:'',expiresAt:Number.MAX_SAFE_INTEGER,controller:null,recoveryCount:0,durabilityStatus:'pending',durabilityError:'',durabilityUpdatedAt:'',pass:LIBRARY_BULK_SERVER_JOB_PASS};
  jobs.set(id,job);
  const selection = selections.get(job.selectionToken) || null;
  job.durableReadyPromise = (async()=>{
    try {
      if (selection) await queueWrite('selection', selection.token, () => serializeSelection(selection), { immediate:true });
      await queueWrite('job', job.id, () => serializeJob(job), { immediate:true, job });
      markJournalSuccess(job);
      job.message='대기 중';
      startJobRunner(job, runner);
      scheduleIndexWrite({ immediate:true });
      return { ok:true };
    } catch(error) {
      markJournalFailure(error, job);
      job.status='failed';
      job.message='복구 저널을 저장하지 못해 작업을 시작하지 않았습니다.';
      job.finishedAt=new Date().toISOString();
      job.expiresAt=now()+DEFAULT_JOB_RESULT_TTL_MS;
      return { ok:false, error };
    }
  })();
  prune();
  return job;
}
async function waitForJobDurability(job) {
  if (!job) return { ok:false, error:new Error('job missing') };
  if (job.durableReadyPromise) return job.durableReadyPromise;
  return { ok:job.durabilityStatus === 'healthy', error:job.durabilityStatus === 'healthy' ? null : new Error(job.durabilityError || 'journal degraded') };
}
function resumeJob(jobId, authKey='', runner) {
  const job=getJob(jobId,authKey); if(!job || job.status !== 'interrupted') return job;
  const selection=getSelection(job.selectionToken,authKey);
  if(!selection) return updateJob(job,{status:'failed',message:'서버 재시작 후 선택 범위를 복구하지 못했습니다.',finishedAt:new Date().toISOString()},{immediate:true});
  selection.expiresAt=Math.max(selection.expiresAt, now()+DEFAULT_SELECTION_TTL_MS); persistSelection(selection,{immediate:true});
  return startJobRunner(job, runner);
}
function getJob(jobId,authKey=''){prune(); const job=jobs.get(String(jobId||''))||null; if(!job||job.authKey!==String(authKey||''))return null; return job;}
function listJobs(authKey='', { activeOnly=false, limit=20 }={}) { prune(); const key=String(authKey||''); return [...jobs.values()].filter(job=>job.authKey===key&&(!activeOnly||isActiveJob(job))).sort((a,b)=>Date.parse(b.updatedAt||0)-Date.parse(a.updatedAt||0)).slice(0,Math.max(1,Math.min(100,Number(limit)||20))); }
function listInterruptedJobs() { prune(); return [...jobs.values()].filter(job => job.status === 'interrupted'); }
function cancelJob(jobId,authKey=''){const job=getJob(jobId,authKey); if(!job)return null; if(!isActiveJob(job))return job; job.cancelRequested=true; job.message='취소 요청됨'; job.updatedAt=new Date().toISOString(); try{job.controller?.abort();}catch{} if(job.status === 'interrupted' || job.status === 'queued') { job.status='cancelled'; job.finishedAt=new Date().toISOString(); job.expiresAt=now()+DEFAULT_JOB_RESULT_TTL_MS; } job.cancelDurabilityPromise=persistJob(job,{immediate:true}); return job;}
async function addJobFailure(job,result){return appendJobFailure(job,result);}
async function pageJobFailures(jobId,authKey='', {offset=0,limit=500}={}) { const job=getJob(jobId,authKey); if(!job)return null; const start=Math.max(0,Math.floor(Number(offset)||0)); const size=Math.max(1,Math.min(2000,Math.floor(Number(limit)||500))); const total=Math.max(0,Number(job.failureCount)||0); const items=await readFailureJournalPage(job,start,size); return {job,items,total,nextOffset:start+items.length<total?start+items.length:null,pass:LIBRARY_BULK_FAILURE_REPORT_PASS}; }
async function retryJobDurability(jobId, authKey='') {
  const job=getJob(jobId,authKey); if(!job)return null;
  try {
    const selection=selections.get(job.selectionToken);
    if (selection) await queueWrite('selection', selection.token, () => serializeSelection(selection), { immediate:true });
    await queueWrite('job', job.id, () => serializeJob(job), { immediate:true, job });
    markJournalSuccess(job);
    scheduleIndexWrite({ immediate:true });
  } catch(error) { markJournalFailure(error, job); }
  return job;
}
function publicJob(job){if(!job)return null; const failureCount=Math.max(0,Number(job.failureCount)||0); const durable=job.durabilityStatus==='healthy'; return {id:job.id,requestId:job.requestId||'',action:job.action,status:job.status,total:job.total,completed:job.completed,succeeded:job.succeeded,skipped:job.skipped,failed:job.failed,recentFailures:Array.isArray(job.recentFailures)?job.recentFailures.slice(-50):[],failureReportTotal:failureCount,failureReportTruncated:Math.max(0,Number(job.failed)||0)>failureCount||failureCount>(job.recentFailures||[]).length,watchAffected:!!job.watchAffected,cancelRequested:!!job.cancelRequested,message:job.message||'',metadata:job.metadata||{},createdAt:job.createdAt,updatedAt:job.updatedAt,finishedAt:job.finishedAt||'',expiresAt:Number.isFinite(job.expiresAt)&&job.expiresAt<Number.MAX_SAFE_INTEGER?new Date(job.expiresAt).toISOString():'',recoveryCount:Math.max(0,Number(job.recoveryCount)||0),durableJournal:durable,durability:{status:job.durabilityStatus||'pending',degraded:job.durabilityStatus==='degraded',error:job.durabilityError||'',updatedAt:job.durabilityUpdatedAt||'',pass:LIBRARY_BULK_JOURNAL_HEALTH_PASS},failureJournalPass:LIBRARY_BULK_FAILURE_JOURNAL_PASS,pass:LIBRARY_BULK_SERVER_JOB_PASS};}
async function flushBulkJournal() {
  if (indexTimer) { clearTimeout(indexTimer); indexTimer = null; }
  const writes=[];
  for (const selection of selections.values()) writes.push(queueWrite('selection',selection.token,()=>serializeSelection(selection),{immediate:true}));
  for (const job of jobs.values()) {
    if (Array.isArray(job.legacyFailures) && job.legacyFailures.length) writes.push(migrateLegacyFailures(job).then(()=>queueWrite('job',job.id,()=>serializeJob(job),{immediate:true,job})));
    else writes.push(queueWrite('job',job.id,()=>serializeJob(job),{immediate:true,job}));
  }
  const results=await Promise.allSettled(writes);
  scheduleIndexWrite({immediate:true});
  if(indexWritePromise) await indexWritePromise.catch(()=>{});
  const failed=results.filter(item=>item.status==='rejected').length;
  return {ok:failed===0,failed,pending:pendingWrites.size,bytes:journalBytes,quotaBytes:MAX_JOURNAL_BYTES,pass:LIBRARY_BULK_DURABLE_JOURNAL_PASS};
}
function getJournalHealth() { return { ...journalHealth, bytes:journalBytes, quotaBytes:MAX_JOURNAL_BYTES, pendingWrites:pendingWrites.size, pass:LIBRARY_BULK_JOURNAL_HEALTH_PASS }; }

hydrateDurableState();
hydrating = false;
prune();
for (const selection of selections.values()) persistSelection(selection);
for (const job of jobs.values()) {
  if (Array.isArray(job.legacyFailures) && job.legacyFailures.length) {
    void migrateLegacyFailures(job).then(()=>persistJob(job,{immediate:true})).catch(error=>markJournalFailure(error,job));
  } else persistJob(job);
}
scheduleIndexWrite();

module.exports={LIBRARY_BULK_SELECTION_TOKEN_PASS,LIBRARY_BULK_SERVER_JOB_PASS,LIBRARY_BULK_FAILURE_REPORT_PASS,LIBRARY_BULK_DURABLE_JOURNAL_PASS,LIBRARY_BULK_JOURNAL_HEALTH_PASS,LIBRARY_BULK_FAILURE_JOURNAL_PASS,LIBRARY_BULK_FAILURE_SPARSE_INDEX_PASS,LIBRARY_BULK_FAILURE_STREAM_PASS,MAX_JOURNAL_BYTES,MAX_SELECTION_FILE_BYTES,MAX_JOB_FILE_BYTES,authKeyFromSession,createSelection,waitForSelectionDurability,getSelection,refreshSelection,releaseSelection,pageSelection,createJob,getJobByRequest,findRequestJob,waitForJobDurability,resumeJob,getJob,listJobs,listInterruptedJobs,cancelJob,addJobFailure,pageJobFailures,streamJobFailureReport,collectJobFailureNovelIds,retryJobDurability,publicJob,flushBulkJournal,getJournalHealth};
