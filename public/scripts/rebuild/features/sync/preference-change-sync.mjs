import { readPendingPreferenceSync, recordPendingViewerPrefs } from './preference-sync-pending.mjs';
import { putSharedPatch } from './shared-state-write.mjs';
import { filterSharedViewerPrefs, filterTrackedViewerPrefs, isSettingsSyncEnabled, DEVICE_ONLY_PREF_KEYS } from './settings-sync-toggle.mjs';
import { captureSyncContext, abortedSyncResult } from './sync-context.mjs';

export const PREFERENCE_CHANGE_SYNC_PASS = 'v753-preference-change-sync-pass';
export const PREFERENCE_SYNC_MANUAL_RETRY_PASS = 'v767-preference-sync-manual-retry-pass';
export { DEVICE_ONLY_PREF_KEYS };

const runtimeByApp = new WeakMap();

function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function stableStringify(value) {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
}

function cloneValue(value) {
  if (value == null || typeof value !== 'object') return value;
  try { return JSON.parse(JSON.stringify(value)); } catch { return value; }
}

export function sharedPreferenceSnapshot(prefs = {}) {
  const out = {};
  if (!plainObject(prefs)) return out;
  for (const [key, value] of Object.entries(filterTrackedViewerPrefs(prefs))) {
    if (!key || key === '__proto__' || key === 'prototype' || key === 'constructor') continue;
    out[key] = cloneValue(value);
  }
  return out;
}

export function diffSharedPreferenceSnapshot(previous = {}, current = {}) {
  const patch = {};
  const keys = new Set([...Object.keys(previous || {}), ...Object.keys(current || {})]);
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(current, key)) continue;
    if (stableStringify(previous?.[key]) === stableStringify(current[key])) continue;
    patch[key] = cloneValue(current[key]);
  }
  return patch;
}

function getRuntime(app) {
  let state = runtimeByApp.get(app);
  if (!state || !state.context.isCurrent()) {
    if (state?.timer) clearTimeout(state.timer);
    state = { context:captureSyncContext(app), initialized:false, snapshot:{}, timer:0, promise:Promise.resolve(null), activePatch:null };
    runtimeByApp.set(app, state);
  }
  return state;
}

export function acceptSharedPreferenceSnapshot(app) {
  const state = getRuntime(app);
  state.initialized = true;
  state.snapshot = sharedPreferenceSnapshot(app?.state?.prefs || {});
}

export function flushSharedPreferenceChanges(app) {
  const state = getRuntime(app);
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = 0;
  }
  const pending = readPendingPreferenceSync();
  const viewerPrefs = filterSharedViewerPrefs(pending.viewerPrefs || {});
  if (!Object.keys(viewerPrefs).length) {
    return Promise.resolve({ success:true, synced:!Object.keys(pending.viewerPrefs).length, skipped:true, reason:Object.keys(pending.viewerPrefs).length?'settings-sync-disabled':'no-pending-preferences', attempts:0, pass:PREFERENCE_CHANGE_SYNC_PASS });
  }
  if (!isSettingsSyncEnabled()) {
    return Promise.resolve({ success:true, synced:false, skipped:true, reason:'settings-sync-disabled', pass:PREFERENCE_CHANGE_SYNC_PASS });
  }
  if (!app?.api?.putShared) {
    return Promise.resolve({ success:false, synced:false, reason:'shared-api-unavailable', attempts:0, pass:PREFERENCE_CHANGE_SYNC_PASS });
  }
  const signature = stableStringify(viewerPrefs);
  if (state.activePatch === signature) return state.promise;
  state.activePatch = signature;
  const request = Promise.resolve(putSharedPatch(app, { viewerPrefs:{ ...viewerPrefs } }))
    .catch(error => ({ success:false, synced:false, reason:'preference-change-sync-failed', error, pass:PREFERENCE_CHANGE_SYNC_PASS }))
    .finally(() => { if (state.promise === request) state.activePatch = null; });
  state.promise = request;
  return state.promise;
}

export function observeSharedPreferenceChanges(app, options = {}) {
  if (!app?.state?.prefs) return { changed:false, patch:{}, pass:PREFERENCE_CHANGE_SYNC_PASS };
  const state = getRuntime(app);
  const current = sharedPreferenceSnapshot(app.state.prefs);
  if (!state.initialized) {
    state.initialized = true;
    state.snapshot = current;
    if (Object.keys(readPendingPreferenceSync().viewerPrefs || {}).length) {
      state.timer = setTimeout(() => { state.timer = 0; if (state.context.isCurrent()) void flushSharedPreferenceChanges(app); }, 350);
    }
    return { changed:false, patch:{}, initialized:true, pass:PREFERENCE_CHANGE_SYNC_PASS };
  }
  const patch = diffSharedPreferenceSnapshot(state.snapshot, current);
  state.snapshot = current;
  if (!Object.keys(patch).length) return { changed:false, patch:{}, pass:PREFERENCE_CHANGE_SYNC_PASS };

  // Persist the unsent delta immediately in the current user storage scope. This
  // survives a quick tab close/reload even if the coalesced network write has not run.
  recordPendingViewerPrefs(patch,{basePrefs:app.state.sharedConfirmed?.viewerPrefs || app.state.shared?.viewerPrefs || {}});
  if (options.immediate === true) {
    void flushSharedPreferenceChanges(app);
  } else if (!state.timer) {
    state.timer = setTimeout(() => { state.timer = 0; if (state.context.isCurrent()) void flushSharedPreferenceChanges(app); }, 350);
  }
  return { changed:true, patch, pass:PREFERENCE_CHANGE_SYNC_PASS };
}

export async function retryPendingPreferenceSync(app) {
  const context = captureSyncContext(app);
  const before = readPendingPreferenceSync();
  const pendingBefore = Object.keys(before.viewerPrefs || {}).length;
  if (!pendingBefore) return { success:true, synced:true, skipped:true, reason:'no-pending-preferences', pendingBefore:0, pendingAfter:0, pass:PREFERENCE_SYNC_MANUAL_RETRY_PASS };
  let result;
  try {
    result = await flushSharedPreferenceChanges(app);
  } catch (error) {
    result = { success:false, synced:false, reason:'preference-change-sync-failed', error };
  }
  if (!context.isCurrent()) return { ...abortedSyncResult(), pendingBefore, pendingAfter:null, pass:PREFERENCE_SYNC_MANUAL_RETRY_PASS };
  const after = readPendingPreferenceSync();
  const pendingAfter = Object.keys(after.viewerPrefs || {}).length;
  return {
    ...(result || {}),
    success:pendingAfter === 0 && result?.synced === true,
    synced:pendingAfter === 0 && result?.synced === true,
    pendingBefore,
    pendingAfter,
    pass:PREFERENCE_SYNC_MANUAL_RETRY_PASS
  };
}
