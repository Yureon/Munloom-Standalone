import { readPendingPreferenceSync } from './preference-sync-pending.mjs';
import { readPendingSharedContentSync } from './shared-content-sync-pending.mjs';
import { filterSharedViewerPrefs, filterDeviceViewerPrefs } from './settings-sync-toggle.mjs';
import { captureSyncContext, abortedSyncResult } from './sync-context.mjs';
import {overlayPendingRecentOpens,readPendingRecentOpens} from './recent-open-pending.mjs';
import {nextPendingBookChanges,flushPendingBookChanges} from './book-changes-pending.mjs';

export const PERIODIC_PREF_SCOPE_SYNC_PASS = 'v753-periodic-pref-delta-sync-pass';
const envelopeContexts = new WeakMap(), acknowledgements = new WeakMap();

function stableStringify(value) {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
}

function hashStablePayload(value) {
  const input = stableStringify(value);
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function buildPeriodicSyncEnvelope(app) {
  const { devicePrefs } = splitPreferencesForSync(app.state.prefs);
  const device = {
    deviceId:app.state.deviceId,
    deviceName:app.state.deviceName,
    collapsedFolders:Array.from(app.state.collapsedFolders || []),
    prefs:devicePrefs
  };
  // Shared preferences are user settings, not a device snapshot. Only retry
  // deltas that were explicitly changed on this device and are still pending.
  // Sending the whole local prefs object could overwrite a newer edit from
  // another device after a stale-version retry.
  const pendingPreferences=readPendingPreferenceSync();
  const conflicts=new Set(pendingPreferences.conflicts);
  const pendingViewerPrefs = Object.fromEntries(Object.entries(pendingPreferences.viewerPrefs||{}).filter(([key])=>!conflicts.has(key)));
  const pendingSharedPatch = readPendingSharedContentSync().patch || {};
  const shared = { ...pendingSharedPatch };
  const bookChanges=nextPendingBookChanges();if(!app.isLocalLibrary&&bookChanges)shared.bookChanges=bookChanges;
  const recentOpens=readPendingRecentOpens();
  if(!app.isLocalLibrary && recentOpens.length)shared.recentChanges={upsert:recentOpens};
  const allowedViewerPrefs = filterSharedViewerPrefs(pendingViewerPrefs);
  if (Object.keys(allowedViewerPrefs).length) shared.viewerPrefs = allowedViewerPrefs;
  const sharedPayload = Object.keys(shared).length ? shared : null;
  const envelope = { device, devicePayloadHash:hashStablePayload(device), shared:sharedPayload, payloadHash:hashStablePayload({ device, shared:sharedPayload }) };
  envelopeContexts.set(envelope, captureSyncContext(app));
  return envelope;
}

export function splitPreferencesForSync(prefs = {}) {
  return { sharedPrefs:filterSharedViewerPrefs(prefs), devicePrefs:filterDeviceViewerPrefs(prefs) };
}

export async function pushPeriodicState(app, envelope, options = {}) {
  const context = envelopeContexts.get(envelope) || captureSyncContext(app);
  const isCurrent = () => context.isCurrent() && options.isCurrent?.() !== false;
  if (!isCurrent()) return abortedSyncResult();
  const [{ putDevicePatch }, { putSharedPatch }] = await Promise.all([
    import('./device-state-write.mjs'),
    import('./shared-state-write.mjs')
  ]);
  if (!isCurrent()) return abortedSyncResult();
  const ack = acknowledgements.get(app);
  const deviceWrite = envelope.devicePayloadHash && ack?.context.isCurrent() && ack.hash===envelope.devicePayloadHash
    ? Promise.resolve({success:true,synced:true,skipped:true,reason:'unchanged-device'})
    : putDevicePatch(app, envelope.device, { isCurrent });
  const beforeConfirmedRecents=envelope.shared?.recentChanges&&Array.isArray(app.state.sharedConfirmed?.recents)?stableStringify(app.state.sharedConfirmed.recents):null;
  const beforeLocalRecents=envelope.shared?.recentChanges&&Array.isArray(app.state.recents)?stableStringify(app.state.recents):null;
  const sharedWrite = envelope.shared
    ? putSharedPatch(app, envelope.shared, { isCurrent,pendingRecent:!!envelope.shared.recentChanges }).then(result=>{
      if(!isCurrent()||!result?.recentOpenSynced)return result;
      const recents=app.state.sharedConfirmed?.recents;
      if(Array.isArray(recents))app.state.recents=overlayPendingRecentOpens(recents);
      const showingRecent=()=>app.isLibraryProfile&&app.state.libraryViewMode==='shelf'&&app.state.libraryShelfScope==='recent'&&!app.state.libraryLocalOpen;
      const unchanged=beforeConfirmedRecents!==null&&beforeLocalRecents!==null&&Array.isArray(recents)&&
        beforeConfirmedRecents===stableStringify(recents)&&beforeLocalRecents===stableStringify(app.state.recents);
      if(showingRecent()&&!unchanged)void Promise.resolve(app.state.libraryShelfRequestPromise).catch(()=>{}).then(()=>{
        if(isCurrent()&&showingRecent())return app.library?.loadShelf?.({reset:true,preserveScroll:true,preserveLoadedWindow:true,preserveLiveScroll:true,source:'recent-sync'});
      }).catch(()=>{});
      return result;
    })
    : Promise.resolve({ success:true, synced:true, skipped:true, reason:'no-shared-preference-delta' });
  const [deviceSettled, sharedSettled] = await Promise.allSettled([deviceWrite,sharedWrite]);
  if (!isCurrent()) return abortedSyncResult();
  const deviceResult = deviceSettled.status === 'fulfilled' ? deviceSettled.value : null;
  if(deviceResult?.synced===true && envelope.devicePayloadHash) {
    app.state.periodicDeviceAckHash=envelope.devicePayloadHash;
    acknowledgements.set(app, { context, hash:envelope.devicePayloadHash });
  }
  const sharedResult = sharedSettled.status === 'fulfilled' ? sharedSettled.value : null;
  if(sharedResult?.synced===true&&envelope.shared?.bookChanges){const remaining=await flushPendingBookChanges(app);if(!isCurrent())return abortedSyncResult();if(remaining.synced!==true)return{...remaining,synced:false};}
  if (deviceSettled.status === 'rejected' || sharedSettled.status === 'rejected') {
    const error = new Error('주기적 동기화의 일부 또는 전체가 실패했습니다.');
    error.code = deviceSettled.status === 'rejected' && sharedSettled.status === 'rejected' ? 'PERIODIC_SYNC_FAILED' : 'PERIODIC_SYNC_PARTIAL_FAILURE';
    error.deviceError = deviceSettled.status === 'rejected' ? String(deviceSettled.reason?.message || deviceSettled.reason || '') : '';
    error.sharedError = sharedSettled.status === 'rejected' ? String(sharedSettled.reason?.message || sharedSettled.reason || '') : '';
    error.deviceResult = deviceResult;
    error.sharedResult = sharedResult;
    throw error;
  }
  return {
    ...deviceResult,
    synced:deviceResult?.synced === true && sharedResult?.synced === true,
    sharedSync:sharedResult || null,
    syncPolicySummary:sharedResult?.syncPolicySummary || deviceResult?.syncPolicySummary || null,
    pass:PERIODIC_PREF_SCOPE_SYNC_PASS
  };
}
