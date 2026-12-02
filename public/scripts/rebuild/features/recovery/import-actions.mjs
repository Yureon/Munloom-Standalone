import { persistBookData, persistLibraryUi, persistPrefs, persistProgress } from '../../state/app-state.mjs';
import { toast } from '../ui.mjs';
import { showConfirmDialog } from '../ui/dialog-prompts.mjs';
import { RECOVERY_IMPORT_LABELS, describeRecoveryPayload, getRecoveryImportScopes } from './import-scope-panel.mjs';
import { RECOVERY_IMPORT_MAX_BYTES, RECOVERY_TRANSACTION_PASS, validateRecoveryPayload } from './recovery-format.mjs';

export const RECOVERY_IMPORT_ACTIONS_REFACTOR_PASS = 'v180-recovery-import-actions-pass';
export const RECOVERY_IMPORT_WRITEBACK_REFACTOR_BRIDGE = RECOVERY_TRANSACTION_PASS;

function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function importRecoveryFile(app, ev, hooks = {}) {
  const file = ev?.target?.files && ev.target.files[0];
  if (!file) return;
  const refreshRecovery = typeof hooks.refreshRecovery === 'function' ? hooks.refreshRecovery : null;
  const renderSyncDevicePanel = typeof hooks.renderSyncDevicePanel === 'function' ? hooks.renderSyncDevicePanel : null;
  if (Number(file.size || 0) > RECOVERY_IMPORT_MAX_BYTES) {
    toast(app, 'error', '복구 가져오기 실패', '복구 파일이 허용된 크기를 초과했습니다.');
    if (ev && ev.target) ev.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const payload = JSON.parse(reader.result || '{}');
      validateRecoveryPayload(payload);
      const scopes = getRecoveryImportScopes(app);
      const preview = describeRecoveryPayload(payload, scopes);
      const allowed = await showConfirmDialog({
        title:'복구 JSON 적용',
        message:[
          '복구 JSON을 적용합니다.',
          '',
          preview,
          '',
          '선택한 범위만 적용합니다. 서버 shared/device 원본은 체크되어 있을 때 하나의 원자적 저장으로 반영됩니다.'
        ].join('\n'),
        confirmLabel:'적용',
        danger:true
      });
      if (!allowed) {
        toast(app, 'info', '복구 가져오기 취소', file.name);
        return;
      }
      const result = await applyRecoveryPayload(app, payload, scopes);
      persistBookData(app.state);
      persistProgress(app.state);
      persistPrefs(app.state);
      persistLibraryUi(app.state);
      renderSyncDevicePanel?.(app);
      if (refreshRecovery) await refreshRecovery(app);
      toast(app, 'success', '복구 가져오기 완료', result.applied.length ? result.applied.join(' · ') : file.name);
    } catch (error) {
      toast(app, 'error', '복구 가져오기 실패', error && error.message || String(error));
    }
  };
  reader.readAsText(file);
  if (ev && ev.target) ev.target.value = '';
}

function buildLocalRecoveryPlan(app, source, selected) {
  const shared = plainObject(source.shared) ? source.shared : null;
  const device = plainObject(source.device) ? source.device : null;
  const plan = {};
  const applied = [];

  if (selected.prefs) {
    const fromPrefs = plainObject(source.prefs) ? source.prefs : null;
    const fromShared = plainObject(shared?.viewerPrefs) ? shared.viewerPrefs : null;
    const fromDevice = plainObject(device?.prefs) ? device.prefs : null;
    if (fromPrefs || fromShared || fromDevice) {
      const next = { ...app.state.prefs, ...(fromShared || {}), ...(fromPrefs || {}), ...(fromDevice || {}) };
      next.preprocess = { ...app.state.prefs?.preprocess, ...(fromShared?.preprocess || {}), ...(fromPrefs?.preprocess || {}), ...(fromDevice?.preprocess || {}) };
      plan.prefs = next;
      applied.push(RECOVERY_IMPORT_LABELS.prefs);
    }
  }

  if (selected.library) {
    plan.bookmarks = Array.isArray(source.bookmarks) ? source.bookmarks : (Array.isArray(shared?.bookmarks) ? shared.bookmarks : app.state.bookmarks);
    plan.recents = Array.isArray(source.recents) ? source.recents : (Array.isArray(shared?.recents) ? shared.recents : app.state.recents);
    const favorites = Array.isArray(source.favorites) ? source.favorites : (Array.isArray(shared?.favorites) ? shared.favorites : Array.from(app.state.favorites || []));
    const collapsedFolders = Array.isArray(source.collapsedFolders) ? source.collapsedFolders : (Array.isArray(device?.collapsedFolders) ? device.collapsedFolders : Array.from(app.state.collapsedFolders || []));
    plan.favorites = new Set(favorites);
    plan.collapsedFolders = new Set(collapsedFolders);
    applied.push(RECOVERY_IMPORT_LABELS.library);
  }

  if (selected.progress) {
    const progress = plainObject(source.progress) ? source.progress : (plainObject(shared?.progress) ? shared.progress : null);
    if (progress) {
      plan.progress = progress;
      applied.push(RECOVERY_IMPORT_LABELS.progress);
    }
  }

  if (selected.syncPolicy) {
    if (plainObject(source.syncPolicySummary)) plan.syncPolicySummary = source.syncPolicySummary;
    if (plainObject(shared?.syncPolicy)) plan.localSharedSyncPolicy = shared.syncPolicy;
    applied.push(RECOVERY_IMPORT_LABELS.syncPolicy);
  }

  return { plan, applied, shared, device };
}

function commitLocalRecoveryPlan(app, plan) {
  if (Object.prototype.hasOwnProperty.call(plan, 'prefs')) app.state.prefs = plan.prefs;
  if (Object.prototype.hasOwnProperty.call(plan, 'bookmarks')) app.state.bookmarks = plan.bookmarks;
  if (Object.prototype.hasOwnProperty.call(plan, 'recents')) app.state.recents = plan.recents;
  if (Object.prototype.hasOwnProperty.call(plan, 'favorites')) app.state.favorites = plan.favorites;
  if (Object.prototype.hasOwnProperty.call(plan, 'collapsedFolders')) app.state.collapsedFolders = plan.collapsedFolders;
  if (Object.prototype.hasOwnProperty.call(plan, 'progress')) app.state.progress = plan.progress;
  if (Object.prototype.hasOwnProperty.call(plan, 'syncPolicySummary')) app.state.syncPolicySummary = plan.syncPolicySummary;
  if (Object.prototype.hasOwnProperty.call(plan, 'localSharedSyncPolicy')) {
    app.state.shared = { ...(app.state.shared || {}), syncPolicy:plan.localSharedSyncPolicy, updatedAt:Date.now() };
  }
}

export async function applyRecoveryPayload(app, payload, scopes = null) {
  validateRecoveryPayload(payload);
  const source = payload;
  const selected = scopes || getRecoveryImportScopes(app);
  const { plan, applied, shared, device } = buildLocalRecoveryPlan(app, source, selected);
  const serverPayload = {};
  if (selected.sharedState && shared) serverPayload.shared = shared;
  if (selected.deviceState && device) serverPayload.device = { ...device, deviceId:app.state.deviceId, deviceName:app.state.deviceName };
  // The common local shelf reads these fields from IndexedDB. Saving only
  // localStorage would make an apparently successful restore disappear on reload.
  if(app.isLocalLibrary){
    const patch={};
    for(const key of ['bookmarks','recents','favorites'])if(Object.hasOwn(plan,key))patch[key]=key==='favorites'?[...plan[key]]:plan[key];
    if(plan.prefs)patch.viewerPrefs=plan.prefs;
    if(Object.keys(patch).length)serverPayload.shared={...serverPayload.shared,...patch};
    if(plan.prefs||plan.collapsedFolders)serverPayload.device={...serverPayload.device,...(plan.prefs?{prefs:plan.prefs}:{}),...(plan.collapsedFolders?{collapsedFolders:[...plan.collapsedFolders]}:{})};
  }

  if (serverPayload.shared || serverPayload.device) {
    if (!app.api?.putRecoveryImportState) throw new Error('원자적 서버 복구 API를 사용할 수 없습니다.');
    const response = await app.api.putRecoveryImportState(serverPayload);
    if (!response?.success) throw new Error(response?.message || response?.error || '서버 복구 저장에 실패했습니다.');
    if (serverPayload.shared) {
      if (plainObject(response.shared)) app.state.shared = response.shared;
      if (Number.isFinite(Number(response.sharedVersion))) app.state.sharedVersion = Math.max(0, Number(response.sharedVersion) || 0);
      applied.push(RECOVERY_IMPORT_LABELS.sharedState);
    }
    if (serverPayload.device) {
      if (plainObject(response.device)) app.state.device = response.device;
      if (Number.isFinite(Number(response.deviceVersion))) app.state.deviceVersion = Math.max(0, Number(response.deviceVersion) || 0);
      applied.push(RECOVERY_IMPORT_LABELS.deviceState);
    }
    if (plainObject(response.syncPolicySummary)) app.state.syncPolicySummary = response.syncPolicySummary;
  }

  commitLocalRecoveryPlan(app, plan);
  if(app.isLocalLibrary)app.state.localBookDataBaseline=(await import('../../local/book-data.mjs')).localBookSnapshot(app.state);
  return { applied, pass:RECOVERY_TRANSACTION_PASS };
}
