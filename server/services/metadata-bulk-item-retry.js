'use strict';

const { sleep } = require('./metadata-provider-runtime-utils');
const { METADATA_RETRY_POLICY_PASS, classifyMetadataRetry, metadataRetryDelayMs } = require('./metadata-retry-policy');

const METADATA_BULK_ITEM_RETRY_PASS = 'v860-metadata-bulk-item-retry-pass';
const DEFAULT_MAX_ATTEMPTS = 2;
const DEFAULT_BASE_MS = 1500;
const DEFAULT_MAX_MS = 30000;

async function runMetadataBulkItemWithRetry(operation, context = {}, options = {}) {
  if (typeof operation !== 'function') throw new TypeError('metadata bulk item operation is required');
  const maxAttempts = Math.max(1, Math.min(3, Number(options.maxAttempts) || DEFAULT_MAX_ATTEMPTS));
  let attempts = 0;
  let retryAttempts = 0;
  while (true) {
    attempts += 1;
    try {
      const value = await operation();
      return { value, attempts, retryAttempts, retried:retryAttempts > 0, pass:METADATA_BULK_ITEM_RETRY_PASS };
    } catch (error) {
      const code = String(error?.code || context.signal?.reason?.code || '');
      if (context.signal?.aborted || code === 'METADATA_JOB_CANCELLED' || code === 'METADATA_QUEUE_STOPPED') throw context.signal?.reason || error;
      const classification = classifyMetadataRetry(error);
      if (!(classification.retryable === true && attempts < maxAttempts)) {
        error.metadataRetryClassification = classification;
        error.bulkItemAttempts = attempts;
        error.bulkItemRetryAttempts = retryAttempts;
        error.bulkItemRetried = retryAttempts > 0;
        throw error;
      }
      retryAttempts += 1;
      const delayMs = metadataRetryDelayMs(classification, attempts, { baseMs:options.baseMs || DEFAULT_BASE_MS, maxMs:options.maxMs || DEFAULT_MAX_MS });
      options.onRetry?.({ attempts, retryAttempts, delayMs, classification, pass:METADATA_RETRY_POLICY_PASS });
      await sleep(delayMs, context.signal || null);
      context.assertNotCancelled?.();
    }
  }
}

module.exports = { METADATA_BULK_ITEM_RETRY_PASS, runMetadataBulkItemWithRetry };
