import { getStorageScopeRevision } from '../../core/storage.mjs';

// The revision also rejects A -> B -> A transitions while a request is pending.
export function captureSyncContext(app) {
  const state = app.state, api = app.api, deviceId = state.deviceId;
  const revision = getStorageScopeRevision();
  return {
    state, api,
    isCurrent:() => app.state === state && app.api === api && state.deviceId === deviceId && getStorageScopeRevision() === revision
  };
}

export function abortedSyncResult() {
  return { success:false, synced:false, skipped:true, reason:'aborted', retryable:false };
}

export function snapshotSyncPatch(patch) {
  // Match JSON transport semantics now, before a queue or retry can observe a
  // later mutation of the caller's arrays, nested preferences or policy.
  return JSON.parse(JSON.stringify(patch));
}
