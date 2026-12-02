import { readPendingRecord, writePendingRecord } from '../../core/pending-storage.mjs';
import { filterDeviceViewerPrefs } from './settings-sync-toggle.mjs';
import { captureSyncContext } from './sync-context.mjs';

const KEY = 'pendingDevicePrefs.v1009';
const snapshots = new WeakMap();
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function readPendingDevicePreferences(deviceId) {
  const saved = readPendingRecord(KEY);
  if (!deviceId || saved?.deviceId !== deviceId || !saved.prefs || typeof saved.prefs !== 'object' || Array.isArray(saved.prefs)) return {};
  return filterDeviceViewerPrefs(saved.prefs);
}

export function acceptDevicePreferenceSnapshot(app) {
  snapshots.set(app, { context:captureSyncContext(app), prefs:clone(filterDeviceViewerPrefs(app.state.prefs)) });
}

export function rememberDevicePreferences(app) {
  const deviceId=app?.state?.deviceId;
  if(!deviceId)return;
  return writePendingRecord(KEY,{deviceId,prefs:{...readPendingDevicePreferences(deviceId),...filterDeviceViewerPrefs(app.state.prefs)}});
}

export function observeDevicePreferenceChanges(app) {
  if (!app?.state?.deviceId) return;
  const current = filterDeviceViewerPrefs(app.state.prefs);
  const snapshot = snapshots.get(app);
  const previous = snapshot?.context.isCurrent() ? snapshot.prefs : null;
  snapshots.set(app, { context:captureSyncContext(app), prefs:clone(current) });
  if (!previous) return;
  const changed = Object.entries(current).filter(([key, value]) => !equal(previous[key], value));
  if (!changed.length) return;
  const pending = readPendingDevicePreferences(app.state.deviceId);
  for (const [key, value] of changed) pending[key] = clone(value);
  writePendingRecord(KEY, { deviceId:app.state.deviceId, prefs:pending });
  // The periodic sync is now a slow safety net; schedule a coalesced network
  // write only when the device preference snapshot actually changes.
  try { globalThis.dispatchEvent?.(new Event('txt-reader:device-sync-dirty')); } catch {}
}

export function acknowledgeDevicePreferences(deviceId, sentPrefs) {
  if (!deviceId || !sentPrefs || typeof sentPrefs !== 'object') return;
  const pending = readPendingDevicePreferences(deviceId);
  let changed = false;
  for (const [key, value] of Object.entries(sentPrefs)) {
    if (Object.hasOwn(pending, key) && equal(pending[key], value)) {
      delete pending[key];
      changed = true;
    }
  }
  // An old response must never clear a newer edit made during the request.
  if (changed) writePendingRecord(KEY, { deviceId, prefs:pending });
}

// Offline local-reader edits become normal per-account device preference
// outbox entries when the user next starts the authenticated reader.
export function stageLocalReaderDevicePreferences(app,patch={}) {
  if (!app?.state?.deviceId) return false;
  const delta=filterDeviceViewerPrefs(patch);
  if (!Object.keys(delta).length) return false;
  const pending={...readPendingDevicePreferences(app.state.deviceId),...delta};
  const result=writePendingRecord(KEY,{deviceId:app.state.deviceId,prefs:pending});
  return result.storage==='local';
}
