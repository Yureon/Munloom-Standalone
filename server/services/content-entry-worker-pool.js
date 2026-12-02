const path = require('path');
const { Worker } = require('worker_threads');

const CONTENT_ENTRY_WORKER_POOL_PASS = 'v567-content-entry-worker-pool-pass';
const CONTENT_WORKER_QUEUE_BUDGET_PASS = 'v567-content-worker-queue-budget-pass';
const CONTENT_WORKER_IDLE_UNREF_PASS = 'v567-content-worker-idle-unref-pass';
const CONTENT_WORKER_AUTO_CONCURRENCY_PASS = 'v847-content-worker-auto-concurrency-pass';

function createAbortError(message = 'content worker task aborted') {
  const error = new Error(message);
  error.name = 'AbortError';
  error.code = 'CONTENT_WORKER_TASK_ABORTED';
  error.status = 499;
  error.statusCode = 499;
  error.pass = CONTENT_ENTRY_WORKER_POOL_PASS;
  return error;
}

function createQueueFullError(maxQueuedTasks = 0) {
  const error = new Error('content worker queue is full');
  error.name = 'ContentWorkerQueueFullError';
  error.code = 'CONTENT_WORKER_QUEUE_FULL';
  error.status = 503;
  error.statusCode = 503;
  error.retryAfterSeconds = 1;
  error.maxQueuedTasks = Math.max(0, Number(maxQueuedTasks) || 0);
  error.pass = CONTENT_WORKER_QUEUE_BUDGET_PASS;
  return error;
}

function normalizeWorkerCount(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) return fallback;
  return Math.max(1, Math.min(32, n));
}

function normalizeQueueLimit(value, fallback = 8) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) return fallback;
  return Math.max(0, Math.min(1024, n));
}

function createContentEntryWorkerPool(options = {}) {
  // Large TXT entries use normalized disk-cache streaming and no longer return
  // the full normalized string to the main thread. Keep auto concurrency bounded
  // but allow two independent cold builds; memory-mode entries are below the
  // configured disk-cache threshold and remain small enough for this default.
  const maxWorkers = normalizeWorkerCount(options.maxWorkers, 2);
  const maxQueuedTasks = normalizeQueueLimit(options.maxQueuedTasks, 8);
  const workerScript = options.workerScript || path.join(__dirname, '..', 'workers', 'content-entry-worker.js');
  const idleWorkerTtlMs = Math.max(1000, Number(options.idleWorkerTtlMs) || 30000);
  const workerResourceLimits = options.workerResourceLimits && typeof options.workerResourceLimits === 'object'
    ? { ...options.workerResourceLimits }
    : undefined;
  const taskTimeoutMs = Math.max(20, Math.min(30 * 60 * 1000, Number(options.taskTimeoutMs ?? process.env.CONTENT_WORKER_TASK_TIMEOUT_MS) || 120000));
  const WorkerConstructor = options.Worker || Worker;
  const queue = [];
  const idleWorkers = [];
  const workers = new Set();
  const terminatingWorkers = new Map();
  const metrics = {
    createdWorkers: 0,
    completedTasks: 0,
    failedTasks: 0,
    abortedQueuedTasks: 0,
    abortedRunningTasks: 0,
    rejectedQueueFullTasks: 0,
    enqueuedTasks: 0,
    maxQueueDepth: 0,
    idleWorkerTerminates: 0,
    workerTerminationFailures: 0,
    maxTerminatingWorkers: 0,
    timedOutQueuedTasks: 0,
    timedOutRunningTasks: 0,
    lastTaskTimeoutAt: 0
  };
  // Bounded recent queue wait samples (no timer, no unbounded metrics).
  const queueWaitMs=[];
  const priorityOf=value=>value==='warmup'?0:value==='search'?1:value==='prefetch'?1.5:2;
  let nextTaskId = 0;
  let closed = false;
  let closePromise = null;

  function normalizeWorkerError(raw) {
    const error = new Error(raw && raw.message || 'content worker failed');
    error.name = raw && raw.name || 'Error';
    error.code = raw && raw.code || undefined;
    error.status = raw && raw.status || raw && raw.statusCode || undefined;
    error.statusCode = raw && raw.statusCode || raw && raw.status || undefined;
    error.size = raw && raw.size || undefined;
    error.maxBytes = raw && raw.maxBytes || undefined;
    error.pass = raw && raw.pass || CONTENT_ENTRY_WORKER_POOL_PASS;
    if (raw && raw.stack) error.stack = raw.stack;
    return error;
  }

  function cleanupTask(task) {
    if (!task || task.cleaned) return;
    task.cleaned = true;
    if (task.timeoutTimer) { clearTimeout(task.timeoutTimer); task.timeoutTimer = null; }
    if (task.signal && task.onAbort) task.signal.removeEventListener('abort', task.onAbort);
  }

  function rejectTask(task, error) {
    if (!task || task.settled) return;
    task.settled = true;
    cleanupTask(task);
    task.reject(error);
  }

  function resolveTask(task, value) {
    if (!task || task.settled) return;
    task.settled = true;
    cleanupTask(task);
    task.resolve(value);
  }

  function clearIdleTimer(worker) {
    if (worker && worker.idleTimer) {
      clearTimeout(worker.idleTimer);
      worker.idleTimer = null;
    }
  }

  function removeWorkerReferences(worker) {
    if (!worker) return;
    clearIdleTimer(worker);
    workers.delete(worker);
    const idleIndex = idleWorkers.indexOf(worker);
    if (idleIndex >= 0) idleWorkers.splice(idleIndex, 1);
  }

  function terminateWorkerTracked(worker) {
    if (!worker) return Promise.resolve(0);
    const existing = terminatingWorkers.get(worker);
    if (existing) return existing;
    removeWorkerReferences(worker);
    let termination;
    try { termination = Promise.resolve(worker.terminate()); }
    catch (error) { termination = Promise.reject(error); }
    const tracked = termination.then(result => {
      terminatingWorkers.delete(worker);
      if (!closed) drain();
      return result;
    }, error => {
      // Keep a failed retirement counted until an actual exit is observed.
      metrics.workerTerminationFailures += 1;
      throw error;
    });
    terminatingWorkers.set(worker, tracked);
    metrics.maxTerminatingWorkers = Math.max(metrics.maxTerminatingWorkers, terminatingWorkers.size);
    return tracked;
  }

  function scheduleIdleWorkerTerminate(worker) {
    if (!worker || closed || worker.currentTask || worker.idleTimer) return;
    worker.idleTimer = setTimeout(() => {
      worker.idleTimer = null;
      if (closed || worker.currentTask || queue.length) return;
      metrics.idleWorkerTerminates += 1;
      terminateWorkerTracked(worker).catch(() => {});
    }, idleWorkerTtlMs);
    if (typeof worker.idleTimer.unref === 'function') worker.idleTimer.unref();
  }

  function createWorker() {
    const worker = new WorkerConstructor(workerScript, workerResourceLimits ? { resourceLimits: workerResourceLimits } : undefined);
    if (typeof worker.unref === 'function') worker.unref();
    worker.currentTask = null;
    worker.idleTimer = null;
    workers.add(worker);
    metrics.createdWorkers += 1;

    worker.on('message', (message) => {
      const task = worker.currentTask;
      if (!task || task.id !== (message && message.id)) return;
      worker.currentTask = null;
      if (message && message.ok) {
        metrics.completedTasks += 1;
        resolveTask(task, message.result || {});
      } else {
        metrics.failedTasks += 1;
        rejectTask(task, normalizeWorkerError(message && message.error));
      }
      if (!closed) idleWorkers.push(worker);
      drain();
      if (!closed && !worker.currentTask) {
        if (typeof worker.unref === 'function') worker.unref();
        scheduleIdleWorkerTerminate(worker);
      }
    });

    worker.on('error', (error) => {
      const task = worker.currentTask;
      worker.currentTask = null;
      const message = error && error.message || String(error || 'content worker error');
      if (task && !task.settled) {
        metrics.failedTasks += 1;
        rejectTask(task, new Error(message));
      }
      terminateWorkerTracked(worker).catch(() => {});
      if (!closed) drain();
    });

    worker.on('exit', (code) => {
      terminatingWorkers.delete(worker);
      const task = worker.currentTask;
      worker.currentTask = null;
      workers.delete(worker);
      const idleIndex = idleWorkers.indexOf(worker);
      if (idleIndex >= 0) idleWorkers.splice(idleIndex, 1);
      if (task && !task.settled) {
        metrics.failedTasks += 1;
        rejectTask(task, createAbortError(code ? `content worker exited with code ${code}` : 'content worker exited'));
      }
      if (!closed) drain();
    });

    return worker;
  }

  function activeWorkerCount() {
    let count = 0;
    for (const worker of workers) if (worker.currentTask) count += 1;
    return count;
  }

  function getWorkerForTask() {
    while (idleWorkers.length) {
      const worker = idleWorkers.pop();
      if (worker && workers.has(worker) && !worker.currentTask) {
        clearIdleTimer(worker);
        return worker;
      }
    }
    if (workers.size + terminatingWorkers.size < maxWorkers) return createWorker();
    return null;
  }

  function startTask(worker, task) {
    if (!worker || !task || task.settled) return;
    clearIdleTimer(worker);
    if (typeof worker.ref === 'function') worker.ref();
    task.started = true;
    queueWaitMs.push(Math.max(0,Date.now()-task.enqueuedAt));
    if(queueWaitMs.length>256)queueWaitMs.shift();
    task.worker = worker;
    worker.currentTask = task;
    try { worker.postMessage({ id: task.id, payload: task.payload }); }
    catch (error) { abortTask(task, error); }
  }

  function drain() {
    if (closed) return;
    while (queue.length) {
      // Keep one worker available for user requests when multiple workers
      // exist. Do not terminate running shared builds: a foreground reader
      // may already be waiting on the same revision.
      let index=0;
      for(let i=1;i<queue.length;i++)if(queue[i].priority>queue[index].priority)index=i;
      const next=queue[index];
      if(next.priority<2 && maxWorkers>1 && activeWorkerCount()+terminatingWorkers.size>=maxWorkers-1)return;
      const worker = getWorkerForTask();
      if (!worker) return;
      const [task] = queue.splice(index,1);
      if (!task || task.settled) {
        idleWorkers.push(worker);
        continue;
      }
      startTask(worker, task);
    }
  }

  function abortTask(task, error = createAbortError()) {
    if (!task || task.settled) return;
    if (!task.started) {
      const idx = queue.indexOf(task);
      if (idx >= 0) queue.splice(idx, 1);
      metrics.abortedQueuedTasks += 1;
      rejectTask(task, error);
      return;
    }
    metrics.abortedRunningTasks += 1;
    const worker = task.worker;
    rejectTask(task, error);
    if (worker) {
      worker.currentTask = null;
      terminateWorkerTracked(worker).catch(() => {});
    }
    drain();
  }

  function runTask(payload, options = {}) {
    const signal = options.signal || null;
    if (closed) return Promise.reject(new Error('content worker pool is closed'));
    if (signal && signal.aborted) return Promise.reject(createAbortError());
    const priority=priorityOf(options.priority);
    const effectiveLimit=priority<2&&maxWorkers>1?maxWorkers-1:maxWorkers;
    if (queue.length >= maxQueuedTasks && (queue.length>0 || activeWorkerCount()+terminatingWorkers.size>=effectiveLimit)) {
      const replace=priority===2?queue.findLastIndex(task=>task.priority<2):-1;
      if(replace>=0){const [task]=queue.splice(replace,1);metrics.rejectedQueueFullTasks++;rejectTask(task,createQueueFullError(maxQueuedTasks));}
      else {metrics.rejectedQueueFullTasks += 1;return Promise.reject(createQueueFullError(maxQueuedTasks));}
    }
    return new Promise((resolve, reject) => {
      const task = {
        id: ++nextTaskId,
        payload,
        resolve,
        reject,
        signal,
        onAbort: null,
        started: false,
        settled: false,
        cleaned: false,
        worker: null,
        enqueuedAt: Date.now(),
        priority,
        timeoutTimer: null
      };
      task.onAbort = () => abortTask(task);
      if (signal && typeof signal.addEventListener === 'function') signal.addEventListener('abort', task.onAbort, { once: true });
      task.timeoutTimer = setTimeout(() => {
        if (task.settled) return;
        metrics[task.started ? 'timedOutRunningTasks' : 'timedOutQueuedTasks'] += 1;
        metrics.lastTaskTimeoutAt = Date.now();
        const error = Object.assign(new Error('content worker task timed out'), { code:'CONTENT_WORKER_TASK_TIMEOUT', statusCode:503, retryAfterSeconds:1 });
        abortTask(task, error);
      }, taskTimeoutMs);
      task.timeoutTimer.unref?.();
      queue.push(task);
      metrics.enqueuedTasks += 1;
      metrics.maxQueueDepth = Math.max(metrics.maxQueueDepth, queue.length);
      drain();
    });
  }

  function promote(signal, priority='foreground') {
    if(!signal)return false;
    const next=priorityOf(priority);
    const task=queue.find(item=>item.signal===signal)||[...workers].map(worker=>worker.currentTask).find(item=>item?.signal===signal);
    if(!task||task.priority>=next)return false;
    task.priority=next;drain();return true;
  }

  function close() {
    if (closePromise) return closePromise;
    closed = true;
    while (queue.length) rejectTask(queue.shift(), createAbortError('content worker pool closed'));
    const terminations = Array.from(terminatingWorkers.values());
    for (const worker of Array.from(workers)) {
      const task = worker.currentTask;
      worker.currentTask = null;
      if (task && !task.settled) rejectTask(task, createAbortError('content worker pool closed'));
      terminations.push(terminateWorkerTracked(worker));
    }
    workers.clear();
    idleWorkers.length = 0;
    closePromise = Promise.allSettled(Array.from(new Set(terminations))).then(results => ({
      closed:true,
      workersTerminated:results.length,
      terminationFailures:results.filter(result => result.status === 'rejected').length,
      pass:CONTENT_ENTRY_WORKER_POOL_PASS
    }));
    return closePromise;
  }

  function getStatus() {
    return {
      pass: CONTENT_ENTRY_WORKER_POOL_PASS,
      queueBudgetPass: CONTENT_WORKER_QUEUE_BUDGET_PASS,
      idleUnrefPass: CONTENT_WORKER_IDLE_UNREF_PASS,
      autoConcurrencyPass: CONTENT_WORKER_AUTO_CONCURRENCY_PASS,
      enabled: true,
      maxWorkers,
      maxQueuedTasks,
      workerScript,
      taskTimeoutMs,
      oldestTaskAgeMs: Math.max(0, ...queue.map(task => Date.now() - task.enqueuedAt), ...Array.from(workers, worker => worker.currentTask ? Date.now() - worker.currentTask.enqueuedAt : 0)),
      queuedTasks: queue.length,
      queuedByPriority: {foreground:queue.filter(t=>t.priority===2).length,search:queue.filter(t=>t.priority===1).length,prefetch:queue.filter(t=>t.priority===1.5).length,warmup:queue.filter(t=>t.priority===0).length},
      queueWait: {samples:queueWaitMs.length,p95Ms:queueWaitMs.length?[...queueWaitMs].sort((a,b)=>a-b)[Math.ceil(queueWaitMs.length*.95)-1]:null},
      activeTasks: activeWorkerCount(),
      workers: workers.size,
      idleWorkers: idleWorkers.length,
      terminatingWorkers: terminatingWorkers.size,
      idleWorkerTtlMs,
      metrics: Object.assign({}, metrics)
    };
  }

  return { pass: CONTENT_ENTRY_WORKER_POOL_PASS, queueBudgetPass: CONTENT_WORKER_QUEUE_BUDGET_PASS, idleUnrefPass: CONTENT_WORKER_IDLE_UNREF_PASS, autoConcurrencyPass:CONTENT_WORKER_AUTO_CONCURRENCY_PASS, maxWorkers, maxQueuedTasks, runTask, promote, close, getStatus };
}

module.exports = { CONTENT_WORKER_AUTO_CONCURRENCY_PASS,
  CONTENT_ENTRY_WORKER_POOL_PASS,
  CONTENT_WORKER_QUEUE_BUDGET_PASS,
  CONTENT_WORKER_IDLE_UNREF_PASS,
  createAbortError,
  createQueueFullError,
  createContentEntryWorkerPool
};
