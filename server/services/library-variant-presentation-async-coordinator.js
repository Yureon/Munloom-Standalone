'use strict';

const LIBRARY_VARIANT_PRESENTATION_ASYNC_COORDINATOR_PASS = 'v848-library-variant-presentation-async-coordinator-pass';

function revisionKey(bundle = {}) {
  return `${Math.max(0, Number(bundle.metadataRevision) || 0)}:${Math.max(0, Number(bundle.fingerprintRevision) || 0)}:${Math.max(0, Number(bundle.preferenceRevision) || 0)}`;
}

function createLibraryVariantPresentationClosedError() {
  return Object.assign(new Error('library variant presentation is closed'), { code:'LIBRARY_VARIANT_PRESENTATION_WORKER_CLOSED', statusCode:503, retryAfterSeconds:1 });
}

function createLibraryVariantPresentationAsyncCoordinator(options = {}) {
  const asyncBuilder = options.asyncBuilder;
  const getCurrentRevisions = options.getCurrentRevisions;
  const tryReusable = options.tryReusable;
  const finalize = options.finalize;
  const empty = options.empty;
  const prepare = typeof options.prepare === 'function' ? options.prepare : null;
  if (!asyncBuilder || typeof asyncBuilder.build !== 'function' || typeof getCurrentRevisions !== 'function' || typeof tryReusable !== 'function' || typeof finalize !== 'function') throw new Error('variant async coordinator dependencies are required');
  let inflight = new WeakMap(), prepared = new WeakMap();
  let closed = false, closePromise = null;
  function assertOpen() { if (closed) throw createLibraryVariantPresentationClosedError(); }

  async function prepareValue(filtered, value, revisions) {
    assertOpen();
    if (!prepare) return false;
    const key = revisionKey(revisions);
    const previous = prepared.get(filtered);
    if (previous && previous.key === key && previous.value === value) return false;
    await prepare(filtered, value);
    assertOpen();
    if (revisionKey(getCurrentRevisions()) !== key) return true;
    prepared.set(filtered, { key, value });
    return false;
  }

  async function build(filtered, expectedRevisions, attempt = 0, inheritanceAttempt = 0, allowStale = false) {
    assertOpen();
    const result = await asyncBuilder.build(filtered, expectedRevisions);
    assertOpen();
    if (!result || !result.value || !result.topology) {
      const error = new Error('library variant presentation worker returned an invalid result');
      error.code = 'LIBRARY_VARIANT_PRESENTATION_WORKER_INVALID';
      error.statusCode = 503;
      error.pass = options.pass || LIBRARY_VARIANT_PRESENTATION_ASYNC_COORDINATOR_PASS;
      throw error;
    }
    const current = getCurrentRevisions();
    if (!allowStale && revisionKey(current) !== revisionKey(expectedRevisions)) {
      const reusable = tryReusable(filtered, current);
      if (reusable) return resolve(filtered, current, attempt, inheritanceAttempt, false);
      if (attempt < 1) return build(filtered, current, attempt + 1, inheritanceAttempt, false);
      throw Object.assign(new Error('library variant presentation changed while the worker was building'), {
        code:'LIBRARY_VARIANT_PRESENTATION_STALE', statusCode:409,
        pass:options.pass || LIBRARY_VARIANT_PRESENTATION_ASYNC_COORDINATOR_PASS
      });
    }
    // A completed view of this authorized source array remains usable while
    // metadata/fingerprints are changing. Keep its original revisions so the
    // next access can refresh it; never label old data as the newest revision.
    // Skip inheritance side effects if the worker's inputs have become stale.
    if (revisionKey(getCurrentRevisions()) === revisionKey(expectedRevisions)) {
      const changed = await prepareValue(filtered, result.value, expectedRevisions);
      if (changed && !allowStale) {
        if (inheritanceAttempt < 2) return build(filtered, getCurrentRevisions(), attempt, inheritanceAttempt + 1, false);
        throw Object.assign(new Error('library metadata changed during inheritance'), { code:'LIBRARY_VARIANT_PRESENTATION_STALE', statusCode:409 });
      }
    }
    // The worker (or metadata inheritance) may have yielded to a newer
    // generation. An older live result may be returned to its caller, but it
    // must never displace a newer cached presentation.
    const stillCurrent = revisionKey(getCurrentRevisions()) === revisionKey(expectedRevisions);
    if (!stillCurrent && !allowStale) {
      if (attempt < 1) return build(filtered, getCurrentRevisions(), attempt + 1, inheritanceAttempt, false);
      throw Object.assign(new Error('library variant presentation changed before cache commit'), {
        code:'LIBRARY_VARIANT_PRESENTATION_STALE', statusCode:409
      });
    }
    assertOpen();
    return finalize(filtered, result.enriched, result.value, result.topology, expectedRevisions, { cache:stillCurrent });
  }

  async function resolve(filtered, revisions, attempt = 0, inheritanceAttempt = 0, allowStale = false) {
    assertOpen();
    const reusable = tryReusable(filtered, revisions);
    if (!reusable) return build(filtered, revisions, attempt, inheritanceAttempt, allowStale);
    const inheritanceChanged = await prepareValue(filtered, reusable, revisions);
    if (!allowStale && (inheritanceChanged || revisionKey(getCurrentRevisions()) !== revisionKey(revisions))) {
      if (inheritanceAttempt < 2) return resolve(filtered, getCurrentRevisions(), attempt, inheritanceAttempt + 1, false);
      throw Object.assign(new Error('library metadata changed during inheritance'), { code:'LIBRARY_VARIANT_PRESENTATION_STALE', statusCode:409 });
    }
    assertOpen();
    return reusable;
  }

  function get(filtered, { allowStale = false } = {}) {
    if (closed) return Promise.reject(createLibraryVariantPresentationClosedError());
    if (!Array.isArray(filtered)) return Promise.resolve(typeof empty === 'function' ? empty() : null);
    const revisions = getCurrentRevisions();
    assertOpen();
    const reusable = tryReusable(filtered, revisions);
    if (reusable && (!prepare || (prepared.get(filtered)?.key === revisionKey(revisions) && prepared.get(filtered)?.value === reusable))) return Promise.resolve(reusable);
    const mode = `${allowStale ? 'live' : 'strict'}:${revisionKey(revisions)}`;
    let sourceInflight = inflight.get(filtered);
    if (!sourceInflight) { sourceInflight = new Map(); inflight.set(filtered, sourceInflight); }
    const current = sourceInflight.get(mode);
    if (current) return current;
    const promise = resolve(filtered, revisions, 0, 0, allowStale).finally(() => {
      if (sourceInflight.get(mode) === promise) sourceInflight.delete(mode);
      if (!sourceInflight.size) inflight.delete(filtered);
    });
    sourceInflight.set(mode, promise);
    return promise;
  }

  return {
    pass:LIBRARY_VARIANT_PRESENTATION_ASYNC_COORDINATOR_PASS,
    get,
    getStatus:() => asyncBuilder.getStatus(),
    flushSnapshot:() => asyncBuilder.flushSnapshot?.(),
    close:() => {
      if (closePromise) return closePromise;
      closed = true;
      inflight = new WeakMap(); prepared = new WeakMap();
      closePromise = Promise.resolve().then(() => asyncBuilder.close?.());
      return closePromise;
    }
  };
}

module.exports = { LIBRARY_VARIANT_PRESENTATION_ASYNC_COORDINATOR_PASS, createLibraryVariantPresentationAsyncCoordinator, createLibraryVariantPresentationClosedError };
