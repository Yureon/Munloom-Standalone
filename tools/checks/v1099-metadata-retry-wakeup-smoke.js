#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMetadataQueueService } = require('../../server/services/metadata-queue-service');

function until(predicate, timeout = 3000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    function inspect() {
      const value = predicate();
      if (value) return resolve(value);
      if (Date.now() - start > timeout) return reject(new Error('timed out waiting for retry queue'));
      return setTimeout(inspect, 20);
    }
    inspect();
  });
}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'txt-v1099-retry-'));
  const realSetTimeout = global.setTimeout;
  const wakeDelays = [];
  let queue;
  let attempts = 0;
  try {
    global.setTimeout = function observedTimeout(callback, delay, ...args) {
      if (/[\\/]metadata-queue-service\.js:/.test(String(new Error().stack))) wakeDelays.push(Number(delay) || 0);
      return realSetTimeout(callback, delay, ...args);
    };
    queue = createMetadataQueueService({
      storePath:path.join(dir, 'queue.json'), concurrency:1, pollMs:250,
      maxAttempts:2, retryBaseMs:250, retryMaxMs:1000,
      handler:async (job) => {
        if (job.type === 'slow') {
          attempts += 1;
          if (attempts === 1) throw Object.assign(new Error('rate limited'), {
            code:'METADATA_HTTP_ERROR', statusCode:429, retryAfterSeconds:3
          });
        }
        return { ok:true };
      }
    });
    queue.start();
    const slow = queue.enqueue({ type:'slow', novel:{id:'slow'} });
    await until(() => queue.get(slow.id)?.status === 'queued' && queue.get(slow.id)?.attempts === 1);
    await new Promise(resolve => realSetTimeout(resolve, 400));
    assert(wakeDelays.some(delay => delay > 1500),
      `retry-only queue should sleep until the next retry; observed: ${wakeDelays.join(', ')}`);
    const immediate = queue.enqueue({ type:'immediate', novel:{id:'now'} });
    await until(() => queue.get(immediate.id)?.status === 'completed', 1000);
    assert.equal(attempts, 1, 'immediate job must not trigger early retry of deferred job');
    await until(() => queue.get(slow.id)?.status === 'completed', 4500);
    assert.equal(attempts, 2, 'deferred retry must still execute');
    await queue.stop();
    console.log(JSON.stringify({ pass:'v1099-metadata-retry-wakeup-smoke', wakeDelays, slowAttempts:attempts, immediateStatus:'completed' }));
  } finally {
    global.setTimeout = realSetTimeout;
    await queue?.stop().catch(() => {});
    fs.rmSync(dir, { recursive:true, force:true });
  }
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
