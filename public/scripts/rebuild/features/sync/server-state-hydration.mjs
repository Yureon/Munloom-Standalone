import { normalizeNovelUserTags, normalizeUserTagList, persistBookData, persistLibraryUi, persistPrefs, persistProgress } from '../../state/app-state.mjs';
import { toast } from '../ui.mjs';
import { overlayPendingViewerPrefs, reconcilePendingPreferenceConflicts } from './preference-sync-pending.mjs';
import { overlayPendingSharedContent, readPendingSharedContentSync } from './shared-content-sync-pending.mjs';
import { mergeProgressByFreshness } from './progress-freshness-merge.mjs';
import { filterSharedViewerPrefs, filterDeviceViewerPrefs } from './settings-sync-toggle.mjs';
import { readPendingDevicePreferences, acceptDevicePreferenceSnapshot, stageLocalReaderDevicePreferences } from './device-preference-pending.mjs';
import { readPendingLocalDeviceSettings, clearPendingLocalDeviceSettings, readPendingLocalSharedSettings, clearPendingLocalSharedSettings } from '../../local/device-preferences-bridge.mjs';
import { reconcileOfflineGamepadBindings } from '../../local/shared-gamepad-reconcile.mjs';
import { captureSyncContext } from './sync-context.mjs';
import { mergeSharedPatch } from './shared-state-write.mjs';
import { sharedGamepadBindings, applySharedGamepadBindings } from '../settings/gamepad-model.mjs';
import { isSettingsSyncEnabled } from './settings-sync-toggle.mjs';
import { recordPendingViewerPrefs, readPendingPreferenceSync } from './preference-sync-pending.mjs';
import { loadLocal,saveLocal } from '../../core/storage.mjs';
import {overlayPendingRecentOpens} from './recent-open-pending.mjs';
import {overlayPendingBookData,rememberBookDataBaseline,flushPendingBookChanges} from './book-changes-pending.mjs';

export const SERVER_STATE_HYDRATION_REFACTOR_PASS = 'v179-server-state-hydration-pass';

const noop = () => {};
const reads = new WeakMap();
function beginRead(app, active = () => true) {
  const context = captureSyncContext(app);
  reads.set(app, context);
  return () => context.isCurrent() && reads.get(app) === context && active();
}
function normalizeServerStateData(data = {}) {
  const source = data && typeof data === 'object' ? data : {};
  return {
    shared: source.shared && typeof source.shared === 'object' ? source.shared : null,
    device: source.device && typeof source.device === 'object' ? source.device : null,
    sharedVersion: Number(source.sharedVersion) || 0,
    deviceVersion: Number(source.deviceVersion) || 0,
    syncPolicySummary: source.syncPolicySummary && typeof source.syncPolicySummary === 'object' ? source.syncPolicySummary : null,
    bootstrapOnly: String(source.stateBootstrapPass || '') === 'v850-user-state-bootstrap-pass'
  };
}

export async function hydrateServerState(app, hooks = {}) {
  const isCurrent = beginRead(app, hooks.isCurrent);
  const renderSyncDevicePanel = hooks.renderSyncDevicePanel || noop;
  const updateKnownDeviceSeen = hooks.updateKnownDeviceSeen || noop;
  try {
    const response = hooks.serverStateRequest ? await hooks.serverStateRequest : null;
    if (!isCurrent()) return false;
    if (response?.error) throw response.error;
    const data = response ? response.data : await (typeof app.api.userStateBootstrap === 'function' ? app.api.userStateBootstrap() : app.api.userState());
    if (!isCurrent()) return false;
    const freshShared = Number(data?.sharedVersion || 0) >= Number(app.state.sharedVersion || 0);
    const shared = freshShared ? data?.shared : app.state.sharedConfirmed || app.state.shared;
    const pendingPreferenceSync = reconcilePendingPreferenceConflicts(shared?.viewerPrefs || {},Math.max(Number(data?.sharedVersion || 0),Number(app.state.sharedVersion || 0)));
    const pendingSharedContentSync = readPendingSharedContentSync();
    const legacyGamepadBindings=sharedGamepadBindings(app.state.prefs.gamepad);
    applyServerStateData(app, data, { mergeContent:true, pendingViewerPrefs:pendingPreferenceSync.viewerPrefs, pendingSharedPatch:pendingSharedContentSync.patch });
    // One-time v1124 migration: merge local-only device models into an account
    // profile without replacing models already saved on the server. Do not
    // resurrect a deliberately deleted model on subsequent boots.
    if(isSettingsSyncEnabled() && !loadLocal('gamepadBindingsSeed.v1125',false)){
      const remote=shared?.viewerPrefs?.gamepadBindings;
      const pending=pendingPreferenceSync.viewerPrefs?.gamepadBindings;
      const authoritative=pending || remote;
      const normalized=authoritative?sharedGamepadBindings(authoritative):legacyGamepadBindings;
      const added={...normalized.deviceProfiles};
      for(const [key,profile] of Object.entries(legacyGamepadBindings.deviceProfiles)){
        if(!Object.hasOwn(added,key))added[key]=profile;
      }
      const bindings=sharedGamepadBindings({...normalized,deviceProfiles:added});
      app.state.prefs.gamepadBindings=bindings;
      app.state.prefs.gamepad=applySharedGamepadBindings(app.state.prefs.gamepad,bindings);
      if(!authoritative || JSON.stringify(normalized.deviceProfiles)!==JSON.stringify(added)){
        const saved=recordPendingViewerPrefs({gamepadBindings:bindings},{basePrefs:shared?.viewerPrefs||{}});
        if(saved.storage==='local')saveLocal('gamepadBindingsSeed.v1125',true);
      }else saveLocal('gamepadBindingsSeed.v1125',true);
    }
    if (!app.isLocalLibrary) {
      const offlineEdits=readPendingLocalDeviceSettings(undefined,app.state.userId);
      if(Object.keys(offlineEdits).length && stageLocalReaderDevicePreferences(app,offlineEdits)) {
        Object.assign(app.state.prefs,offlineEdits);
        clearPendingLocalDeviceSettings(undefined,app.state.userId);
      }
    }
    // Stage account-bound offline gamepad edits only after receiving the
    // authoritative shared baseline. A remote change to the same binding
    // is a conflict, never an implicit last-writer-wins overwrite.
    if(!app.isLocalLibrary && isSettingsSyncEnabled()){
      const offline=readPendingLocalSharedSettings(app.state.userId);
      if(offline){
        const remote=pendingPreferenceSync.viewerPrefs?.gamepadBindings||shared?.viewerPrefs?.gamepadBindings;
        const outcome=reconcileOfflineGamepadBindings(offline.base,offline.gamepadBindings,remote);
        if(!outcome.conflicts.length){
          if(outcome.changes.length && JSON.stringify(sharedGamepadBindings(remote))!==JSON.stringify(outcome.bindings)){
            const staged=recordPendingViewerPrefs({gamepadBindings:outcome.bindings},{basePrefs:shared?.viewerPrefs||{}});
            if(staged.storage==='local'){
              app.state.prefs.gamepadBindings=outcome.bindings;
              app.state.prefs.gamepad=applySharedGamepadBindings(app.state.prefs.gamepad,outcome.bindings);
              clearPendingLocalSharedSettings(app.state.userId,offline.gamepadBindings);
            }
          }else clearPendingLocalSharedSettings(app.state.userId,offline.gamepadBindings);
        }else{
          app.state.offlineGamepadSyncConflicts=outcome.conflicts;
          if(!hooks.silent)toast(app,'info','게임패드 설정 충돌',`다른 기기에서 수정한 매핑 ${outcome.conflicts.length}건이 있어 로컬 변경을 서버에 덮어쓰지 않았습니다.`);
        }
      }
    }
    persistHydratedServerState(app, { skipProgress:normalizeServerStateData(data).bootstrapOnly });
    app.state.serverStateHydrated = true;
    // Boot has applied the remote baseline and local pending edits. The
    // periodic sync installed after first paint sends the current queue.
    if (!hooks.deferPendingWrites) {
      if(!app.isLocalLibrary)void flushPendingBookChanges(app).catch(()=>{});
      const retryPatch = { ...(pendingSharedContentSync.patch || {}) };
      const pendingSharedPrefs = filterSharedViewerPrefs({ ...pendingPreferenceSync.viewerPrefs, ...(readPendingPreferenceSync().viewerPrefs||{}) });
      if (Object.keys(pendingSharedPrefs).length) retryPatch.viewerPrefs = pendingSharedPrefs;
      if (Object.keys(retryPatch).length && app.api?.putShared) {
        const { putSharedPatch } = await import('./shared-state-write.mjs');
        if (!isCurrent()) return false;
        await putSharedPatch(app, retryPatch);
      }
    }
    if (!isCurrent()) return false;
    renderSyncDevicePanel(app);
    updateKnownDeviceSeen(app, app.state.syncPolicySummary, { notify: false });
    return true;
  } catch (e) {
    if (!isCurrent()) return false;
    app.state.serverStateHydrated = false;
    app.state.shared = overlayPendingSharedContent(app.state.shared || {}, readPendingSharedContentSync());
    if (!hooks.silent) {
    toast(app, 'info', '동기화 보류', '서버 상태를 가져오지 못해 로컬 상태로 시작합니다.');
    }
    renderSyncDevicePanel(app);
    return false;
  }
}

export async function refreshSyncState(app, options = {}, hooks = {}) {
  const isCurrent = beginRead(app);
  const renderSyncDevicePanel = hooks.renderSyncDevicePanel || noop;
  const updateKnownDeviceSeen = hooks.updateKnownDeviceSeen || noop;
  const notify = hooks.notify || noop;
  try {
    const data = await app.api.userState();
    if (!isCurrent()) return false;
    applyServerStateData(app, data, { mergeContent:false, pendingSharedPatch:readPendingSharedContentSync().patch });
    app.state.serverStateHydrated = true;
    renderSyncDevicePanel(app);
    updateKnownDeviceSeen(app, app.state.syncPolicySummary, { notify: !options.silent });
    if (!options.silent) notify(app, 'success', '동기화 상태 갱신', '기기 상태를 다시 불러왔습니다.');
    return true;
  } catch (e) {
    if (!isCurrent()) return false;
    if (!options.silent) notify(app, 'error', '동기화 상태 갱신 실패', e.message || String(e));
    return false;
  }
}

export function applyServerStateData(app, data, options = {}) {
  const normalized = normalizeServerStateData(data);
  const freshSummary = normalized.sharedVersion >= Number(app.state.sharedVersion || 0) && normalized.deviceVersion >= Number(app.state.deviceVersion || 0);
  // A GET started before an accepted PUT may arrive with an older snapshot.
  if (normalized.sharedVersion < Number(app.state.sharedVersion || 0)) normalized.shared = null;
  else {
    app.state.sharedConfirmed = normalized.shared || {};
    let shared = overlayPendingSharedContent(app.state.sharedConfirmed, { patch:options.pendingSharedPatch || {} });
    for (const entry of app.state.sharedPendingPatches || []) shared = mergeSharedPatch(shared, entry.patch);
    app.state.shared = overlayPendingBookData(shared);
    app.state.sharedVersion = normalized.sharedVersion;
  }
  if (normalized.deviceVersion < Number(app.state.deviceVersion || 0)) normalized.device = null;
  else {
    app.state.device = normalized.device;
    app.state.deviceVersion = normalized.deviceVersion;
  }
  if (freshSummary) app.state.syncPolicySummary = normalized.syncPolicySummary || app.state.syncPolicySummary || null;

  if (normalized.shared) app.controlLayout?.receiveShared?.(normalized.shared.controlLayout);
  if (!options.mergeContent) return;

  if (normalized.shared) {
    if (Array.isArray(normalized.shared.bookmarks)) app.state.bookmarks = app.state.shared.bookmarks;
    if (Array.isArray(normalized.shared.recents)) app.state.recents = overlayPendingRecentOpens(normalized.shared.recents);
    if (Array.isArray(normalized.shared.favorites)) app.state.favorites = new Set(app.state.shared.favorites);
    if (Array.isArray(normalized.shared.userTags)) app.state.userTags = normalizeUserTagList(normalized.shared.userTags);
    if (normalized.shared.novelUserTags && typeof normalized.shared.novelUserTags === 'object') app.state.novelUserTags = normalizeNovelUserTags(normalized.shared.novelUserTags, app.state.userTags);
    if (normalized.shared.progress) app.state.progress = mergeProgress(app.state.progress, normalized.shared.progress);
    const incomingPrefs = filterSharedViewerPrefs(normalized.shared.viewerPrefs);
    if (Object.keys(incomingPrefs).length) {
      app.state.prefs = {
        ...app.state.prefs,
        ...incomingPrefs,
        preprocess: { ...app.state.prefs.preprocess, ...(incomingPrefs.preprocess || {}) }
      };
    }
  }
  if (normalized.device) {
    if (Array.isArray(normalized.device.collapsedFolders)) app.state.collapsedFolders = new Set(normalized.device.collapsedFolders);
    const incomingDevicePrefs = filterDeviceViewerPrefs(normalized.device.prefs);
    if (Object.keys(incomingDevicePrefs).length) {
      app.state.prefs = {
        ...app.state.prefs,
        ...incomingDevicePrefs,
        preprocess: { ...app.state.prefs.preprocess, ...(incomingDevicePrefs.preprocess || {}) }
      };
    }
  }
  if (options.pendingViewerPrefs && Object.keys(options.pendingViewerPrefs).length) {
    app.state.prefs = overlayPendingViewerPrefs(app.state.prefs, { viewerPrefs:filterSharedViewerPrefs(options.pendingViewerPrefs) });
  }
  const pendingDevice=readPendingDevicePreferences(app.state.deviceId);
  Object.assign(app.state.prefs,pendingDevice);
  // Shared bindings win over stale per-device mappings; enable remains local.
  const remoteBindings=isSettingsSyncEnabled()?(options.pendingViewerPrefs?.gamepadBindings || app.state.shared?.viewerPrefs?.gamepadBindings):null;
  const chosen=remoteBindings || app.state.prefs.gamepadBindings || sharedGamepadBindings(app.state.prefs.gamepad);
  app.state.prefs.gamepadBindings=sharedGamepadBindings(chosen);
  app.state.prefs.gamepad=applySharedGamepadBindings(app.state.prefs.gamepad,chosen);
  acceptDevicePreferenceSnapshot(app);
  rememberBookDataBaseline(app.state);
}

export function persistHydratedServerState(app, options = {}) {
  persistBookData(app.state);
  if (options.skipProgress !== true) persistProgress(app.state);
  persistPrefs(app.state);
  persistLibraryUi(app.state);
}

export function mergeProgress(local, remote) {
  return mergeProgressByFreshness(local, remote);
}
