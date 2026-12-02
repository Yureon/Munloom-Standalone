'use strict';
// Bound DNS, redirects and response body together, even if a dependency ignores cancellation.
async function runMetadataRequestWithDeadline(operation, { timeoutMs, signal } = {}) {
  const controller = new AbortController();
  let timer, onAbort;
  try {
    const cancelled = new Promise((_, reject) => {
      onAbort = () => {
        const error = signal?.reason instanceof Error ? signal.reason : Object.assign(new Error('metadata request cancelled'), { code:'METADATA_JOB_CANCELLED' });
        controller.abort(error); reject(error);
      };
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once:true });
      timer = setTimeout(() => {
        const error = Object.assign(new Error('metadata request deadline exceeded'), { code:'METADATA_TIMEOUT' });
        controller.abort(error); reject(error);
      }, timeoutMs);
    });
    return await Promise.race([cancelled, Promise.resolve().then(() => {
      if (controller.signal.aborted) throw controller.signal.reason;
      return operation(controller.signal);
    })]);
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', onAbort);
  }
}
module.exports = { runMetadataRequestWithDeadline };
