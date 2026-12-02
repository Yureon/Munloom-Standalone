import { rememberDevicePreferences } from './device-preference-pending.mjs';
import { getSyncWriteRetryAt } from './sync-write-retry-policy.mjs';
import { putSharedPatch } from './shared-state-write.mjs';
import { createEl, setDeviceName } from '../../core/utils.mjs';
import { saveLocal, saveLocalIfChanged } from '../../core/storage.mjs';
import { captureSyncContext, abortedSyncResult } from './sync-context.mjs';
import { applyServerStateData } from './server-state-hydration.mjs';
import { toast } from '../ui.mjs';
import { copyRecoveryTextWithFallback } from '../recovery/export-utils.mjs';
import { formatDeviceName, formatRelativeTime, shortDeviceId } from './sync-formatters.mjs';
import { getPendingPreferenceSyncStatus, resolvePendingPreferenceConflicts, reconcilePendingPreferenceConflicts } from './preference-sync-pending.mjs';
import { acceptSharedPreferenceSnapshot, retryPendingPreferenceSync } from './preference-change-sync.mjs';
import { getSettingsSyncScopes, isSettingsSyncEnabled, setSettingsSyncEnabled, setSettingsSyncScope } from './settings-sync-toggle.mjs';
import { showConfirmDialog } from '../ui/dialog-prompts.mjs';
import { renderOfflineSharedConflictControl } from './offline-conflict-controls.mjs';
import { requireSuccessfulSync } from './sync-result.mjs';
import { t, tf } from '../settings/site-language-runtime.mjs';

export const SYNC_DEVICE_MANAGEMENT_REFACTOR_PASS = 'v177-sync-device-management-pass';
export const REMOTE_POSITION_UI_REMOVED_PASS = 'v756-remote-position-ui-removed-pass';

export const DEFAULT_SYNC_SHARE = {
  progress: true,
  favorites: true,
  bookmarks: true,
  recents: true,
  searchHistory: true,
  lastOpenedNovelId: true,
  collapsedFolders: false,
  theme: false,
  otherDeviceConnectToast: true
};

export const DEVICE_MANAGEMENT_QUALITY_PASS = 'v140';
export const DEVICE_PENDING_SYNC_UX_PASS = 'v767-device-pending-sync-ux-pass';
export const DEVICE_PENDING_SYNC_I18N_PASS = 'v768-device-pending-sync-i18n-pass';

export const DEVICE_MANAGEMENT_STATUS_LABELS = {
  sharedPolicy: '공유 정책',
  deviceState: '이 기기 상태',
  alertToast: '알림 toast'
};

export function getSyncShare(app) {
  const fromShared = app.state.shared?.syncPolicy?.share || null;
  const fromSummary = app.state.syncPolicySummary?.share || null;
  return { ...DEFAULT_SYNC_SHARE, ...(fromShared || {}), ...(fromSummary || {}) };
}

export function getSyncDevices(app) {
  const summary = app.state.syncPolicySummary || {};
  const devices = Array.isArray(summary.devices) ? summary.devices : [];
  if (devices.some(device => device.id === app.state.deviceId)) return devices;
  return [{ id: app.state.deviceId, name: app.state.deviceName, isCurrent: true, lastSeenAt: Date.now() }, ...devices];
}

export function renderSyncDevicePanel(app) {
  const summary = app.state.syncPolicySummary || null;
  const devices = getSyncDevices(app);
  const share = getSyncShare(app);
  const currentDevice = devices.find(device => device.id === app.state.deviceId || device.isCurrent) || devices[0] || null;
  const otherCount = devices.filter(device => !device.isCurrent && device.id !== app.state.deviceId).length;
  markDeviceManagementQuality(app, { devices, share });
  const pendingSync = renderPendingPreferenceSync(app);

  if (app.els.syncDeviceSummary) {
    app.els.syncDeviceSummary.textContent = summary
      ? `등록 ${devices.length}대 · 다른 기기 ${otherCount}대 · 독서 위치는 계정 동기화에 자동 병합`
      : '서버 동기화 상태를 아직 가져오지 못했습니다. 로컬 기기 정보만 표시합니다.';
  }
  if (app.els.syncDeviceScopeSummary) app.els.syncDeviceScopeSummary.textContent = formatDeviceScopeSummary(summary, share);
  if (app.els.syncCurrentDeviceName) app.els.syncCurrentDeviceName.textContent = formatDeviceName(currentDevice, app.state.deviceName);
  if (app.els.syncDeviceNameInput && document.activeElement !== app.els.syncDeviceNameInput) app.els.syncDeviceNameInput.value = app.state.deviceName || '';

  renderSyncChips(app, devices, pendingSync);
  renderDeviceList(app, devices);
  if (app.els.syncDeviceReset) app.els.syncDeviceReset.disabled = !summary || otherCount === 0;
  if (app.els.syncSettingsEnabledToggle) app.els.syncSettingsEnabledToggle.checked = isSettingsSyncEnabled();
  const scopes = getSettingsSyncScopes();
  if (app.els.syncFontScopeToggle) { app.els.syncFontScopeToggle.checked = scopes.font; app.els.syncFontScopeToggle.disabled = !isSettingsSyncEnabled(); }
  if (app.els.syncLayoutScopeToggle) { app.els.syncLayoutScopeToggle.checked = scopes.reading; app.els.syncLayoutScopeToggle.disabled = !isSettingsSyncEnabled(); }

  for(const [scope,id] of [['theme','sync-theme-scope-toggle'],['shortcuts','sync-shortcuts-scope-toggle']]){const input=app.els.deviceManagementModal?.querySelector('#'+id);if(input){input.checked=scopes[scope];input.disabled=!isSettingsSyncEnabled();}}
  if (app.els.syncOtherDeviceConnectToggle) app.els.syncOtherDeviceConnectToggle.checked = share.otherDeviceConnectToast !== false;
}

function markDeviceManagementQuality(app, context = {}) {
  const modal = app.els.deviceManagementModal;
  const panel = app.els.settingsSyncLivePanel;
  [modal, panel].filter(Boolean).forEach(el => {
    el.dataset.deviceQualityPass = DEVICE_MANAGEMENT_QUALITY_PASS;
    el.dataset.deviceSyncPolicy = DEVICE_MANAGEMENT_STATUS_LABELS.sharedPolicy;
    el.dataset.remotePositionUi = 'removed-v756';
  });
  if (panel) {
    panel.dataset.deviceCount = String(context.devices?.length || 0);
    panel.dataset.deviceConnectToast = context.share?.otherDeviceConnectToast === false ? 'off' : 'on';
  }
}

function formatDeviceScopeSummary(summary, share) {
  if (!summary) return '서버 상태 미수신 · 로컬 설정 기준';
  const connect = share.otherDeviceConnectToast === false ? '접속 알림 OFF' : '접속 알림 ON';
  return `${DEVICE_MANAGEMENT_STATUS_LABELS.sharedPolicy} + ${DEVICE_MANAGEMENT_STATUS_LABELS.deviceState} · 독서 위치 자동 동기화 · ${connect}`;
}

function renderSyncChips(app, devices, pendingSync = getPendingPreferenceSyncStatus()) {
  const wrap = app.els.syncDeviceChips;
  if (!wrap) return;
  wrap.innerHTML = '';
  const share = getSyncShare(app);
  const chips = [
    `현재 기기: ${app.state.deviceName}`,
    `등록 기기: ${devices.length}대`,
    '독서 위치: 자동 동기화',
    !isSettingsSyncEnabled() ? '설정 공유: 꺼짐' : pendingSync.count ? `${t('설정 동기화')}: ${tf('{count}개 변경 대기', { count:pendingSync.count })}` : t('설정 동기화')+': '+[['font','글꼴 공유'],['theme','테마 공유'],['reading','읽기 방식·효과 공유'],['shortcuts','키보드 단축키 공유']].map(([key,label])=>t(label)+' '+(getSettingsSyncScopes()[key]?'ON':'OFF')).join(' · '),
    share.otherDeviceConnectToast === false ? '접속 알림 꺼짐' : '접속 알림 켜짐'
  ];
  chips.forEach(text => wrap.append(createEl('span', { class:'settings-sync-chip', text, title:text })));
}

export function renderPendingPreferenceSync(app) {
  const status = getPendingPreferenceSyncStatus();
  const pending = status.count > 0;
  const card = app?.els?.syncPendingOverviewCard;
  const overview = app?.els?.syncPendingOverviewSummary;
  const row = app?.els?.syncPendingPreferences;
  const summary = app?.els?.syncPendingPreferencesSummary;
  const retry = app?.els?.syncPendingRetry;
  const age = status.updatedAt ? formatRelativeTime(status.updatedAt, tf) : '';
  if (card) {
    card.dataset.state = pending ? 'pending' : 'synced';
    card.dataset.devicePendingSyncUxPass = DEVICE_PENDING_SYNC_UX_PASS;
  }
  if (overview) overview.textContent = !isSettingsSyncEnabled() ? '꺼짐 · 이 기기에 보관' : pending ? [tf('{count}개 변경 대기', { count:status.count }), age].filter(Boolean).join(' · ') : t('동기화 완료');
  if (row) {
    row.hidden = !pending || !isSettingsSyncEnabled();
    row.dataset.state = pending ? 'pending' : 'synced';
    row.dataset.syncPendingCount = String(status.count);
    row.dataset.devicePendingSyncUxPass = DEVICE_PENDING_SYNC_UX_PASS;
  }
  if (summary) summary.textContent = !isSettingsSyncEnabled() ? '기기 간 설정 공유가 꺼져 있습니다. 이 기기 설정을 유지합니다.' : pending
    ? [tf('{count}개 공유 설정 변경이 대기 중입니다.', { count:status.count }), t('이 기기에 보관됨'), age, t('네트워크가 복구되면 자동 재시도합니다.')].filter(Boolean).join(' · ')
    : t('모든 변경사항이 서버와 동기화되었습니다.');
  const retryAt=getSyncWriteRetryAt();
  if(pending&&status.pausedCount===status.count&&summary)summary.textContent=t('동기화 보류')+' · '+t('이 기기에 보관됨');
  if(pending&&retryAt>Date.now()&&summary)summary.textContent=t('다음 재시도')+': '+new Date(retryAt).toLocaleTimeString();
  if(status.volatile || status.storage==='session'){
    if(overview)overview.textContent=t('임시 저장');
    if(summary)summary.textContent=t('브라우저에 설정을 저장하지 못했습니다.')+' '+t('이 탭에만 보관됨');
    if(row)row.hidden=false;
  }
  if(status.conflictCount){
    if(overview)overview.textContent=t('동기화 보류');
    if(summary)summary.textContent=t('다른 기기의 변경과 충돌합니다. 적용할 설정을 선택하세요.');
    if(row)row.hidden=false;
  }
  if(row){
    const offlineConflicts=renderOfflineSharedConflictControl(app,row);
    if(offlineConflicts)row.hidden=false;
    let choices=row.querySelector('[data-preference-conflicts]');
    if(status.conflictCount && !choices){
      choices=createEl('div',{dataset:{preferenceConflicts:'true'},class:'settings-sync-actions'});
      let resolving = false;
      for(const useLocal of [true,false]){
        const button=createEl('button',{type:'button',text:t(useLocal?'이 기기 설정 적용':'서버 설정 사용')});
        button.addEventListener('click',async()=>{
          if (resolving) return;
          const context = captureSyncContext(app);
          resolving = true;
          button.disabled=true;
          try{
            const fresh=await app.api.userStateBootstrap();
            if (!context.isCurrent() || Number(fresh?.sharedVersion) < Number(app.state.sharedVersion || 0)) return;
            if(!fresh?.shared||!Number.isSafeInteger(fresh.sharedVersion))throw new Error(t('서버 응답 형식이 올바르지 않습니다.'));
            reconcilePendingPreferenceConflicts(fresh.shared.viewerPrefs||{},fresh.sharedVersion);
            resolvePendingPreferenceConflicts(useLocal,fresh.shared.viewerPrefs||{});
            applyServerStateData(app, fresh, { mergeContent:false });
            await refreshSharedSettings(app);
          }catch(error){if(context.isCurrent())toast(app,'error',t('동기화 보류'),error.message||String(error));}
          finally{resolving=false;if(context.isCurrent()){button.disabled=false;renderSyncDevicePanel(app);}}
        });choices.append(button);
      }row.append(choices);
    }
    if(choices)choices.hidden=!status.conflictCount;
  }
  if (retry) {
    retry.hidden = !pending || !isSettingsSyncEnabled() || status.conflictCount>0 || status.pausedCount===status.count;
    retry.disabled = !pending || !isSettingsSyncEnabled();
    retry.dataset.syncPendingRetryPass = DEVICE_PENDING_SYNC_UX_PASS;
  }
  return status;
}

export async function retryPendingPreferencesFromDevicePanel(app, button = app?.els?.syncPendingRetry) {
  const context = captureSyncContext(app);
  const before = renderPendingPreferenceSync(app);
  if (!before.count) return { success:true, synced:true, skipped:true, pendingBefore:0, pendingAfter:0, pass:DEVICE_PENDING_SYNC_UX_PASS };
  const original = button?.textContent || t('다시 시도');
  if (button) { button.disabled = true; button.textContent = t('재시도 중…'); }
  try {
    const result = await retryPendingPreferenceSync(app);
    if (!context.isCurrent()) return abortedSyncResult();
    renderSyncDevicePanel(app);
    if (result?.synced === true && Number(result.pendingAfter || 0) === 0) {
      serverNotify(app, 'success', t('설정 동기화 완료'), tf('{count}개 변경사항을 서버에 반영했습니다.', { count:result.pendingBefore || before.count }));
    } else {
      serverNotify(app, 'error', t('설정 동기화 재시도 실패'), tf('{count}개 변경사항은 이 기기에 계속 보관됩니다.', { count:result?.pendingAfter ?? before.count }));
    }
    return { ...result, pass:DEVICE_PENDING_SYNC_UX_PASS };
  } finally {
    if (context.isCurrent() && button) { button.textContent = original; button.disabled = getPendingPreferenceSyncStatus().count === 0; }
  }
}

export function changeSettingsSyncEnabled(app, enabled) {
  if (!setSettingsSyncEnabled(enabled)) {
    renderSyncDevicePanel(app);
    toast(app, 'error', '설정 동기화 변경 실패', '브라우저에 설정을 저장하지 못했습니다.');
    return;
  }
  renderSyncDevicePanel(app);
  getPendingPreferenceSyncStatus();
  try { globalThis.dispatchEvent(new Event('txt-reader:preference-sync-pending')); } catch {}
  if (enabled) void refreshSharedSettings(app);
  else {rememberDevicePreferences(app);void app.deviceSync?.push?.({ force:true });}
}

export function changeSettingsSyncScope(app, scope, enabled) {
  if (!setSettingsSyncScope(scope, enabled)) {
    renderSyncDevicePanel(app);
    toast(app, 'error', '설정 공유 변경 실패', '브라우저에 설정을 저장하지 못했습니다.');
    return;
  }
  getPendingPreferenceSyncStatus();
  renderSyncDevicePanel(app);
  try { globalThis.dispatchEvent(new Event('txt-reader:preference-sync-pending')); } catch {}
  if (enabled && isSettingsSyncEnabled()) void refreshSharedSettings(app);
  else {rememberDevicePreferences(app);void app.deviceSync?.push?.({ force:true });}
}

async function refreshSharedSettings(app) {
  const context = captureSyncContext(app);
  try {
    await retryPendingPreferenceSync(app);
    if (!context.isCurrent()) return;
    const [{ hydrateServerState }, { applyPrefs }] = await Promise.all([
      import('./server-state-hydration.mjs'), import('../settings/appearance.mjs')
    ]);
    if (!context.isCurrent()) return;
    const hydrated = await hydrateServerState(app, { silent:true, renderSyncDevicePanel });
    if (!context.isCurrent()) return;
    if (hydrated) {
      acceptSharedPreferenceSnapshot(app);
      applyPrefs(app);
    }
    renderSyncDevicePanel(app);
  } catch (error) { if(context.isCurrent())toast(app, 'error', '설정 동기화 갱신 실패', error.message || String(error)); }
}

async function removeDevices(app, targetId, button) {
  const context = captureSyncContext(app);
  if (!app.state.syncPolicySummary) return;
  const individual = !!targetId;
  const name = individual ? formatDeviceName(getSyncDevices(app).find(device => device.id === targetId), '이 기기') : '다른 기기';
  if (!await showConfirmDialog({ title:individual ? '기기 삭제' : '기기 등록 초기화', message:`${name}의 등록 정보와 기기별 서버 설정을 삭제할까요? 독서 기록은 유지되며, 해당 기기가 다시 접속하면 등록됩니다.`, confirmLabel:individual ? '기기 삭제' : '초기화', danger:true, returnFocus:button })) return;
  if (!context.isCurrent()) return abortedSyncResult();
  button.disabled = true;
  try {
    const result = individual ? await app.api.removeRegisteredDevice(targetId) : await app.api.resetRegisteredDevices();
    if (!context.isCurrent()) return abortedSyncResult();
    app.state.syncPolicySummary = result.syncPolicySummary;
    for (const shared of [app.state.shared, app.state.sharedConfirmed]) {
      if (!shared?.syncPolicy) continue;
      shared.syncPolicy = {
        ...shared.syncPolicy,
        devices:(result.syncPolicySummary?.devices || []).map(device => ({ id:device.id, name:device.name, lastSeenAt:device.lastSeenAt })),
        preferredDeviceId:result.syncPolicySummary?.preferredDeviceId || null
      };
    }
    const removed = result.removed || [];
    removed.forEach(id => { delete app.state.knownDeviceSeenAt?.[id]; delete app.state.knownDeviceToastAt?.[id]; });
    saveLocal('knownDeviceSeenAt', app.state.knownDeviceSeenAt || {});
    saveLocal('knownDeviceToastAt', app.state.knownDeviceToastAt || {});
    renderSyncDevicePanel(app);
    toast(app, 'success', individual ? '기기 삭제 완료' : '기기 등록 초기화 완료', `${removed.length}대의 등록 정보를 정리했습니다.`);
  } catch (error) {
    if (!context.isCurrent()) return abortedSyncResult();
    renderSyncDevicePanel(app);
    toast(app, 'error', '기기 관리 실패', error.message || String(error));
  } finally { if(context.isCurrent())button.disabled = false; }
}

export function removeRegisteredDevice(app, id, button) { return removeDevices(app, id, button); }
export function resetRegisteredDevices(app, button) { return removeDevices(app, null, button); }

export async function saveCurrentDeviceName(app) {
  const context = captureSyncContext(app);
  const input = app.els.syncDeviceNameInput;
  const nextName = setDeviceName(input?.value || app.state.deviceName || 'Browser');
  app.state.deviceName = nextName;
  if (input) input.value = nextName;
  try {
    const devices = getSyncDevices(app).map(device => ({
      id: device.id,
      name: device.id === app.state.deviceId ? nextName : formatDeviceName(device, '이름 없는 기기'),
      lastSeenAt: Number(device.lastSeenAt) || 0
    }));
    await saveSyncPolicy(app, { devices });
    if (!context.isCurrent()) return abortedSyncResult();
    if (app.deviceSync?.push) await app.deviceSync.push();
    if (!context.isCurrent()) return abortedSyncResult();
    serverNotify(app, 'success', '기기 이름 저장', nextName);
  } catch (error) {
    if (!context.isCurrent()) return abortedSyncResult();
    renderSyncDevicePanel(app);
    serverNotify(app, 'error', '기기 이름 저장 실패', error.message || String(error));
  }
}

export async function copyDeviceId(app, id) {
  const context = captureSyncContext(app);
  const text = String(id || '').trim();
  if (!text) return;
  try {
    await copyRecoveryTextWithFallback(app, text, { label:'debug-text', mime:'text/plain' });
    if (!context.isCurrent()) return;
    toast(app, 'success', '기기 ID 복사', shortDeviceId(text));
  } catch (error) {
    if (!context.isCurrent()) return;
    toast(app, 'error', '기기 ID 복사 실패', error.message || String(error));
  }
}

function renderDeviceList(app, devices) {
  const list = app.els.syncDeviceList;
  if (!list) return;
  list.innerHTML = '';
  if (!devices.length) {
    list.append(createEl('div', { class:'settings-sync-live-item info', text:'등록된 기기 정보가 없습니다.' }));
    return;
  }
  devices.forEach(device => {
    const tags = [];
    if (device.isCurrent || device.id === app.state.deviceId) tags.push('이 기기');
    const meta = [
      `식별자 ${shortDeviceId(device.id)}`,
      device.lastSeenAt ? `마지막 활동 ${formatRelativeTime(device.lastSeenAt)}` : '최근 활동 기록 없음',
      Number(device.syncVersion) ? `동기화 버전 ${Number(device.syncVersion)}` : ''
    ].filter(Boolean).join(' · ');
    list.append(createEl('div', {
      class:`settings-sync-live-item info${device.isCurrent || device.id === app.state.deviceId ? ' current' : ''}`,
      'data-device-quality-pass': DEVICE_MANAGEMENT_QUALITY_PASS,
      'data-device-current': device.isCurrent || device.id === app.state.deviceId ? 'true' : 'false'
    }, [
      createEl('div', { class:'settings-sync-device-main' }, [
        createEl('div', { class:'settings-sync-device-title' }, [
          createEl('span', { class:'settings-sync-device-name', text:formatDeviceName(device, '이름 없는 기기') }),
          ...tags.map(tag => createEl('span', { class:'settings-sync-device-badge', text:tag }))
        ]),
        createEl('div', { class:'settings-sync-device-meta', text:meta })
      ]),
      renderDeviceActions(app, device)
    ]));
  });
}

function renderDeviceActions(app, device) {
  const actions = createEl('div', { class:'settings-sync-device-actions' });
  const copyBtn = createEl('button', { class:'settings-sync-mini-btn', type:'button', text:'식별자 복사', title:'기기 식별자 복사', 'aria-label':`${formatDeviceName(device, '기기')} ID 복사` });
  copyBtn.addEventListener('click', () => copyDeviceId(app, device.id));
  actions.append(copyBtn);
  if (!device.isCurrent && device.id !== app.state.deviceId) {
    const removeBtn = createEl('button', { class:'settings-sync-mini-btn danger', type:'button', text:'삭제', 'aria-label':`${formatDeviceName(device, '기기')} 삭제` });
    removeBtn.addEventListener('click', () => removeRegisteredDevice(app, device.id, removeBtn));
    actions.append(removeBtn);
  }
  return actions;
}

export async function saveSyncShareSetting(app, key, value) {
  const context = captureSyncContext(app);
  const share = getSyncShare(app);
  share[key] = !!value;
  try {
    await saveSyncPolicy(app, { share });
    if (!context.isCurrent()) return abortedSyncResult();
    serverNotify(app, 'success', '동기화 설정 저장', '기기 알림 설정을 저장했습니다.');
  } catch (e) {
    if (!context.isCurrent()) return abortedSyncResult();
    serverNotify(app, 'error', '동기화 설정 저장 실패', e.message || String(e));
    renderSyncDevicePanel(app);
  }
}

export async function saveSyncPolicy(app, patch) {
  const context = captureSyncContext(app);
  const currentPolicy = app.state.shared?.syncPolicy || {};
  const summary = app.state.syncPolicySummary || {};
  const nextPolicy = {
    // preferredDeviceId is preserved for downgrade/rollback compatibility only.
    // v756+ no longer exposes remote-position priority or manual remote-resume UI.
    preferredDeviceId: currentPolicy.preferredDeviceId || summary.preferredDeviceId || null,
    devices: patch.devices || currentPolicy.devices || summary.devices || [],
    share: { ...DEFAULT_SYNC_SHARE, ...(currentPolicy.share || {}), ...(summary.share || {}), ...(patch.share || {}) }
  };
  const response = await putSharedPatch(app, { syncPolicy:nextPolicy });
  if (!context.isCurrent()) return abortedSyncResult();
  const result = requireSuccessfulSync(response, '동기화 정책 저장');
  renderSyncDevicePanel(app);
  return result;
}

export function updateKnownDeviceSeen(app, summary, options = {}) {
  const share = getSyncShare(app);
  const devices = Array.isArray(summary?.devices) ? summary.devices : [];
  const known = app.state.knownDeviceSeenAt || {};
  const toasted = app.state.knownDeviceToastAt || {};
  const now = Date.now();
  devices.forEach(device => {
    if (!device || !device.id || device.id === app.state.deviceId || device.isCurrent) return;
    const lastSeenAt = Number(device.lastSeenAt) || 0;
    const previous = Number(known[device.id]) || 0;
    const previousToast = Number(toasted[device.id]) || 0;
    const isFreshUpdate = lastSeenAt > previous && now - lastSeenAt < 180_000;
    const toastAllowed = now - previousToast > 120_000;
    if (options.notify && share.otherDeviceConnectToast !== false && isFreshUpdate && toastAllowed) {
      toast(app, 'info', '다른 기기 접속', `${formatDeviceName(device, '다른 기기')} 상태가 갱신되었습니다.`, 3600);
      toasted[device.id] = now;
    }
    known[device.id] = Math.max(previous, lastSeenAt);
  });
  app.state.knownDeviceSeenAt = known;
  app.state.knownDeviceToastAt = toasted;
  saveLocalIfChanged('knownDeviceSeenAt', known);
  saveLocalIfChanged('knownDeviceToastAt', toasted);
}

function serverNotify(app, type, title, message) {
  const prefs = app.state.prefs || {};
  if (prefs.serverCommNotify === false) return;
  const now = Date.now();
  const minMs = Math.max(2000, Math.min(30000, Number(prefs.serverCommNotifyInterval || 6) * 1000));
  if (type !== 'error' && now - Number(app.state.serverCommLastToastAt || 0) < minMs) return;
  app.state.serverCommLastToastAt = now;
  toast(app, type, title, message);
}
