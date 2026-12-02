'use strict';

const path = require('path');
const { Worker } = require('worker_threads');
const { performance } = require('node:perf_hooks');

const LIBRARY_VARIANT_PRESENTATION_WORKER_POOL_PASS = 'v848-library-variant-presentation-worker-pool-pass';
const LIBRARY_VARIANT_PRESENTATION_WORKER_QUEUE_PASS = 'v848-library-variant-presentation-worker-queue-pass';

function normalizeInt(value, fallback, min, max) {
  const parsed = Number(value);
  return Math.max(min, Math.min(max, Number.isFinite(parsed) ? Math.floor(parsed) : fallback));
}

function createWorkerError(raw) {
  const error = new Error(String(raw && raw.message || 'library variant presentation worker failed'));
  error.name = String(raw && raw.name || 'Error');
  error.code = String(raw && raw.code || 'LIBRARY_VARIANT_PRESENTATION_WORKER_FAILED');
  error.statusCode = 503;
  error.retryAfterSeconds = 1;
  error.pass = LIBRARY_VARIANT_PRESENTATION_WORKER_POOL_PASS;
  if (raw && raw.stack) error.stack = String(raw.stack);
  return error;
}

function createBusyError(maxPending) {
  const error = new Error('library variant presentation worker queue is full');
  error.code = 'LIBRARY_VARIANT_PRESENTATION_WORKER_BUSY';
  error.statusCode = 503;
  error.retryAfterSeconds = 1;
  error.maxPending = maxPending;
  error.pass = LIBRARY_VARIANT_PRESENTATION_WORKER_QUEUE_PASS;
  return error;
}

function createLibraryVariantPresentationWorkerPool(options = {}) {
  const maxWorkers = normalizeInt(options.maxWorkers, 2, 1, 2);
  const maxPending = normalizeInt(options.maxPending, 8, maxWorkers, 16);
  const idleWorkerTtlMs = normalizeInt(options.idleWorkerTtlMs, 60000, 5000, 10 * 60 * 1000);
  const workerScript = options.workerScript || path.join(__dirname, '..', 'workers', 'library-variant-presentation-worker.js');
  const taskTimeoutMs = normalizeInt(options.taskTimeoutMs ?? process.env.LIBRARY_VARIANT_TASK_TIMEOUT_MS, 120000, 20, 30 * 60 * 1000);
  const terminatingWorkers = new Map();
  const WorkerConstructor = options.Worker || Worker;
  const queue = [];
  const workers = new Set();
  const idleWorkers = [];
  let nextTaskId = 0;
  let closed = false;
  const metrics = { createdWorkers:0, started:0, completed:0, failed:0, rejected:0, maxQueueDepth:0, workerRestarts:0, timedOutQueued:0, timedOutRunning:0, lastTaskTimeoutAt:0, maxTerminatingWorkers:0, workerTerminationFailures:0, queueWaitMsTotal:0, queueWaitMsMax:0, executionMsTotal:0, executionMsMax:0, executionSamples:0, dispatchMsTotal:0, dispatchMsMax:0, transferredBytes:0, transferredTasks:0 };

  function clearIdleTimer(worker) {
    if (worker && worker.idleTimer) {
      clearTimeout(worker.idleTimer);
      worker.idleTimer = null;
    }
  }

  function removeWorker(worker) {
    if (!worker) return;
    clearIdleTimer(worker);
    workers.delete(worker);
    const index = idleWorkers.indexOf(worker);
    if (index >= 0) idleWorkers.splice(index, 1);
  }

  function terminateWorker(worker) {
    if (terminatingWorkers.has(worker)) return terminatingWorkers.get(worker);
    worker.retiring = true;
    removeWorker(worker);
    let operation;
    try { operation = Promise.resolve(worker.terminate()); }
    catch (error) { operation = Promise.reject(error); }
    const tracked = operation.then(result => {
      terminatingWorkers.delete(worker);
      if (!closed) drain();
      return result;
    }, () => {
      metrics.workerTerminationFailures += 1;
      return 0; // Retain its physical slot until the exit event confirms termination.
    });
    terminatingWorkers.set(worker, tracked);
    metrics.maxTerminatingWorkers = Math.max(metrics.maxTerminatingWorkers, terminatingWorkers.size);
    return tracked;
  }

  function finishTask(task, error, value) {
    if (!task || task.settled) return;
    task.settled = true;
    if (task.startedAtMono != null) {
      const duration = Math.max(0, performance.now() - task.startedAtMono);
      metrics.executionSamples += 1;
      metrics.executionMsTotal += duration;
      metrics.executionMsMax = Math.max(metrics.executionMsMax, duration);
    }
    task.payload = null;
    task.transferList = null;
    clearTimeout(task.timer);
    task.timer = null;
    if (error) task.reject(error);
    else task.resolve(value);
  }

  function timeoutTask(task) {
    if (task.settled) return;
    metrics.lastTaskTimeoutAt = Date.now();
    const error = createWorkerError({ message:'library variant presentation task timed out', code:'LIBRARY_VARIANT_PRESENTATION_TASK_TIMEOUT' });
    error.retryAfterSeconds = 1;
    if (!task.worker) {
      metrics.timedOutQueued += 1;
      const index = queue.indexOf(task);
      if (index >= 0) queue.splice(index, 1);
      finishTask(task, error);
    } else {
      metrics.timedOutRunning += 1;
      metrics.workerRestarts += 1;
      task.worker.currentTask = null;
      finishTask(task, error);
      void terminateWorker(task.worker);
    }
    drain();
  }

  function scheduleIdleTerminate(worker) {
    if (!worker || closed || worker.currentTask || worker.idleTimer) return;
    worker.idleTimer = setTimeout(() => {
      worker.idleTimer = null;
      if (!closed && !worker.currentTask && !queue.length) void terminateWorker(worker);
    }, idleWorkerTtlMs);
    worker.idleTimer.unref?.();
  }

  function settleWorkerTask(worker, handler) {
    const task = worker && worker.currentTask;
    if (!task) return null;
    worker.currentTask = null;
    handler(task);
    if (!closed && workers.has(worker)) idleWorkers.push(worker);
    return task;
  }

  function createWorker() {
    const worker = new WorkerConstructor(workerScript,{workerData:{illustratedPresets:require('./illustrated-presets').getActivePresets()}});
    worker.unref?.();
    worker.currentTask = null;
    worker.idleTimer = null;
    workers.add(worker);
    metrics.createdWorkers += 1;

    worker.on('message', message => {
      const task = worker.currentTask;
      if (!task || Number(message && message.id) !== task.id) return;
      settleWorkerTask(worker, current => {
        if (message && message.ok) {
          metrics.completed += 1;
          finishTask(current, null, message.result);
        } else {
          metrics.failed += 1;
          finishTask(current, createWorkerError(message && message.error));
        }
      });
      drain();
      if (!worker.currentTask) { worker.unref?.(); scheduleIdleTerminate(worker); }
    });

    worker.on('error', error => {
      const task = worker.currentTask;
      worker.currentTask = null;
      if (task) { metrics.failed += 1; finishTask(task, createWorkerError(error)); }
      if (!closed && !worker.retiring) metrics.workerRestarts += 1;
      void terminateWorker(worker);
      if (!closed) drain();
    });

    worker.on('exit', code => {
      terminatingWorkers.delete(worker);
      const task = worker.currentTask;
      worker.currentTask = null;
      removeWorker(worker);
      if (task) {
        metrics.failed += 1;
        finishTask(task, createWorkerError({ message:`library variant presentation worker exited with code ${code}`, code:'LIBRARY_VARIANT_PRESENTATION_WORKER_EXIT' }));
      }
      if (!closed) { if (code && !worker.retiring) metrics.workerRestarts += 1; drain(); }
    });
    return worker;
  }

  function getWorker() {
    while (idleWorkers.length) {
      const worker = idleWorkers.pop();
      if (worker && workers.has(worker) && !worker.currentTask) { clearIdleTimer(worker); return worker; }
    }
    if (workers.size + terminatingWorkers.size < maxWorkers) return createWorker();
    return null;
  }

  function drain() {
    if (closed) return;
    while (queue.length) {
      const worker = getWorker();
      if (!worker) return;
      const task = queue.shift();
      task.worker = worker;
      worker.currentTask = task;
      worker.ref?.();
      metrics.started += 1;
      task.startedAtMono = performance.now();
      const wait = Math.max(0, task.startedAtMono - task.enqueuedAtMono);
      metrics.queueWaitMsTotal += wait;
      metrics.queueWaitMsMax = Math.max(metrics.queueWaitMsMax, wait);
      try {
        const transfers = task.transferList;
        const bytes = transfers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
        worker.postMessage({ id:task.id, payload:task.payload }, transfers);
        if (transfers.length) { metrics.transferredBytes += bytes; metrics.transferredTasks += 1; }
      }
      catch (error) { worker.currentTask = null; finishTask(task, createWorkerError(error)); void terminateWorker(worker); }
      finally {
        task.payload = null;
        task.transferList = null;
        const duration = Math.max(0, performance.now() - task.startedAtMono);
        metrics.dispatchMsTotal += duration;
        metrics.dispatchMsMax = Math.max(metrics.dispatchMsMax, duration);
      }
    }
  }

  function run(payload, transferList = []) {
    if (closed) return Promise.reject(createWorkerError({ message:'library variant presentation worker pool is closed', code:'LIBRARY_VARIANT_PRESENTATION_WORKER_CLOSED' }));
    const pending = queue.length + terminatingWorkers.size + [...workers].filter(worker => !!worker.currentTask).length;
    if (pending >= maxPending) {
      metrics.rejected += 1;
      return Promise.reject(createBusyError(maxPending));
    }
    return new Promise((resolve, reject) => {
      const task = { id:++nextTaskId, payload, transferList, resolve, reject, settled:false, worker:null, enqueuedAt:Date.now(), enqueuedAtMono:performance.now(), startedAtMono:null, timer:null };
      task.timer = setTimeout(() => timeoutTask(task), taskTimeoutMs);
      task.timer.unref?.();
      queue.push(task);
      metrics.maxQueueDepth = Math.max(metrics.maxQueueDepth, queue.length);
      drain();
    });
  }

  async function close() {
    closed = true;
    const error = createWorkerError({ message:'library variant presentation worker pool closed', code:'LIBRARY_VARIANT_PRESENTATION_WORKER_CLOSED' });
    while (queue.length) finishTask(queue.shift(), error);
    const terminations = [...terminatingWorkers.values()];
    for (const worker of [...workers]) { finishTask(worker.currentTask, error); worker.currentTask = null; terminations.push(terminateWorker(worker)); }
    await Promise.allSettled(terminations);
  }

  return {
    pass:LIBRARY_VARIANT_PRESENTATION_WORKER_POOL_PASS,
    run,
    supportsPackedFingerprints:true,
    close,
    getStatus:() => ({ pass:LIBRARY_VARIANT_PRESENTATION_WORKER_POOL_PASS, maxWorkers, maxPending, taskTimeoutMs, terminatingWorkers:terminatingWorkers.size, oldestTaskAgeMs:Math.max(0, ...queue.map(task => Date.now() - task.enqueuedAt), ...Array.from(workers, worker => worker.currentTask ? Date.now() - worker.currentTask.enqueuedAt : 0)), queueLength:queue.length, active:[...workers].filter(worker => !!worker.currentTask).length, workers:workers.size, metrics:{ ...metrics } })
  };
}

module.exports = {
  LIBRARY_VARIANT_PRESENTATION_WORKER_POOL_PASS,
  LIBRARY_VARIANT_PRESENTATION_WORKER_QUEUE_PASS,
  createLibraryVariantPresentationWorkerPool
};
