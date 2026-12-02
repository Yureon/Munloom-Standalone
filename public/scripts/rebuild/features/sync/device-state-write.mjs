import { acknowledgeDevicePreferences } from './device-preference-pending.mjs';
import { runSyncWriteWithRetry, SYNC_WRITE_RETRY_POLICY_PASS } from './sync-write-retry-policy.mjs';
import { captureSyncContext, abortedSyncResult, snapshotSyncPatch } from './sync-context.mjs';
export const DEVICE_STATE_SERIAL_WRITE_PASS = 'v602-device-state-serial-write-pass';
const queues = new WeakMap();

function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function mergeDevicePatch(current = {}, patch = {}) {
  const base = plainObject(current) ? current : {};
  const delta = plainObject(patch) ? patch : {};
  const next = { ...base, ...delta };
  if (Object.prototype.hasOwnProperty.call(delta, 'prefs')) {
    next.prefs = plainObject(delta.prefs)
      ? { ...(plainObject(base.prefs) ? base.prefs : {}), ...delta.prefs }
      : delta.prefs;
  }
  if (Object.prototype.hasOwnProperty.call(delta, 'theme')) {
    next.theme = plainObject(delta.theme)
      ? { ...(plainObject(base.theme) ? base.theme : {}), ...delta.theme }
      : delta.theme;
  }
  return next;
}

export function putDevicePatch(app, patch = {}, options = {}) {
  if (!app?.api || typeof app.api.putDevice !== 'function') {
    return Promise.resolve({ success:false, synced:false, reason:'device-api-unavailable', pass:DEVICE_STATE_SERIAL_WRITE_PASS });
  }
  let delta;
  try { delta = snapshotSyncPatch(plainObject(patch) ? patch : {}); }
  catch (error) { return Promise.resolve({ success:false, synced:false, reason:'invalid-sync-patch', retryable:false, error }); }
  const context = captureSyncContext(app);
  const isCurrent = () => context.isCurrent() && options.isCurrent?.() !== false;
  const state = context.state;
  const deviceId = delta.deviceId || state.deviceId, deviceName = delta.deviceName || state.deviceName;
  const queue = queues.get(app);
  const previous = queue?.context.isCurrent() ? queue.request : Promise.resolve();
  const request = Promise.resolve(previous).catch(() => null).then(async () => {
    const outcome = await runSyncWriteWithRetry(async () => {
      const payload = {
        ...delta,
        deviceId,
        deviceName,
        updatedAt:Date.now(),
        syncVersion:Math.max(0, Number(app.state.deviceVersion) || 0) + 1
      };
      return app.api.putDevice(payload);
    }, {
      retryKey:'device',
      isCurrent,
      validateResponse(response){if(response?.success!==true || !Number.isSafeInteger(response.deviceVersion) || !plainObject(response.device))throw Object.assign(new Error('서버 응답 형식이 올바르지 않습니다.'),{code:'INVALID_SYNC_RESPONSE'});},
      onResponse(response) {
        if (!isCurrent()) return;
        if (Number(response?.deviceVersion) >= Number(state.deviceVersion || 0)) {
          if (Number.isFinite(Number(response?.deviceVersion))) state.deviceVersion = Math.max(0, Number(response.deviceVersion) || 0);
          if (response?.syncPolicySummary) state.syncPolicySummary = response.syncPolicySummary;
          if (plainObject(response?.device)) state.device = response.device;
        }
        if (response?.success === true && !response.skipped) acknowledgeDevicePreferences(deviceId, delta.prefs);
      }
    });
    if (!isCurrent()) return abortedSyncResult();
    const response = outcome.response || null;
    if (response && !response.skipped && !outcome.error) return { ...response, synced:true, reason:'', attempts:outcome.attempts, pass:DEVICE_STATE_SERIAL_WRITE_PASS, retryPolicyPass:SYNC_WRITE_RETRY_POLICY_PASS };
    return {
      ...(response || {}),
      success:false,
      synced:false,
      reason:response?.skipped ? (response.reason || 'device-write-skipped') : (outcome.reason || 'request-failed'),
      error:outcome.error || undefined,
      attempts:outcome.attempts,
      retryable:outcome.retryable === true,
      nextRetryAt:outcome.nextRetryAt||0,
      pass:DEVICE_STATE_SERIAL_WRITE_PASS,
      retryPolicyPass:SYNC_WRITE_RETRY_POLICY_PASS
    };
  }).finally(() => {
    if (context.isCurrent() && state.deviceSyncRequest === request) state.deviceSyncRequest = null;
  });
  queues.set(app, { context, request });
  app.state.deviceSyncRequest = request;
  return request;
}
