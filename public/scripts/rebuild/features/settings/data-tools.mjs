import { downloadTextFile } from '../../core/utils.mjs';
import { toast } from '../ui.mjs';
import { splitPreferencesForSync } from '../sync/periodic-state-push.mjs';
import { putSharedPatch } from '../sync/shared-state-write.mjs';
import { putDevicePatch } from '../sync/device-state-write.mjs';
import { showConfirmDialog } from '../ui/dialog-prompts.mjs';
import { getPendingPreferenceSyncStatus, PREFERENCE_SYNC_PENDING_EVENT } from '../sync/preference-sync-pending.mjs';
import { retryPendingPreferenceSync } from '../sync/preference-change-sync.mjs';
import { isSettingsSyncEnabled } from '../sync/settings-sync-toggle.mjs';
import { formatRelativeTime } from '../sync/sync-formatters.mjs';
import { t, tf } from './site-language-runtime.mjs';

export const SETTINGS_BACKUP_PREFS_ONLY_PASS = 'v747-settings-backup-prefs-only-pass';
export const SETTINGS_IMPORT_PREVIEW_PASS = 'v747-settings-import-preview-pass';
export const SETTINGS_APPEARANCE_RESET_SCOPE_PASS = 'v747-settings-appearance-reset-scope-pass';
export const SETTINGS_PENDING_SYNC_UX_PASS = 'v767-settings-pending-sync-ux-pass';
export const SETTINGS_PENDING_SYNC_I18N_PASS = 'v768-settings-pending-sync-i18n-pass';

const APPEARANCE_RESET_KEYS = Object.freeze([
  'themeMode','uiFontSize','uiFontFamily','readerFontSize','lineHeight','width','padH','padV','brightness',
  'readerBg','readerText','fontFamily','fontFamilyShared','fontFamilyDevice','animationsMs',
  'themeColors','themePresetId','themeCustomThemes','customCssShared','customCssDevice'
]);

export function bindDataTools(app, { applyPrefs, on } = {}) {
  const listen = typeof on === 'function'
    ? on
    : (target, type, handler, options) => target?.addEventListener(type, handler, options);

  renderSettingsPendingSync(app);
  listen(globalThis, PREFERENCE_SYNC_PENDING_EVENT, () => renderSettingsPendingSync(app));
  listen(app.els.settingsPendingSyncRetry, 'click', event => retrySettingsPendingSync(app, event.currentTarget));

  listen(app.els.settingsExportBtn, 'click', () => {
    const payload = {
      schema:'txt-reader-settings',
      version:2,
      exportedAt:new Date().toISOString(),
      prefs:cloneSettingValue(app.state.prefs || {}),
      pass:SETTINGS_BACKUP_PREFS_ONLY_PASS
    };
    downloadTextFile(`txt-reader-rebuild-settings-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify(payload, null, 2));
    toast(app, 'success', '설정 내보내기 완료', '독서 위치·북마크·최근 항목은 포함하지 않았습니다.');
  });
  listen(app.els.settingsImportBtn, 'click', () => app.els.settingsImportFile?.click());
  listen(app.els.settingsImportFileChoose, 'click', () => app.els.settingsImportFile?.click());
  listen(app.els.settingsImportFile, 'change', ev => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(reader.result || '{}');
        const incoming = data && typeof data.prefs === 'object' && !Array.isArray(data.prefs) ? data.prefs : null;
        if (!incoming) throw new Error('유효한 설정(prefs)이 없는 파일입니다.');
        const knownKeys = new Set(Object.keys(app.state.defaults || {}));
        const accepted = Object.fromEntries(Object.entries(incoming).filter(([key]) => knownKeys.has(key)));
        const ignoredKeys = Object.keys(incoming).filter(key => !knownKeys.has(key));
        const changedKeys = Object.keys(accepted).filter(key => !settingValuesEqual(app.state.prefs?.[key], accepted[key]));
        const legacyReadData = ['bookmarks','progress','recents','favorites','novelUserTags'].filter(key => Object.prototype.hasOwnProperty.call(data, key));
        if (!changedKeys.length) {
          toast(app, 'info', '가져올 설정 없음', legacyReadData.length ? '설정 변경은 없으며 파일에 포함된 독서 데이터는 적용하지 않습니다.' : '현재 설정과 동일합니다.');
          return;
        }
        const preview = [
          `파일: ${file.name}`,
          `변경될 설정: ${changedKeys.length}개`,
          formatSettingKeyPreview(changedKeys),
          ignoredKeys.length ? `알 수 없는 설정 ${ignoredKeys.length}개는 무시합니다.` : '',
          legacyReadData.length ? `이전 형식에 포함된 독서 데이터(${legacyReadData.join(', ')})는 적용하지 않습니다.` : '',
          '',
          '이 설정만 적용할까요?'
        ].filter(Boolean).join('\n');
        const acceptedImport = await showConfirmDialog({
          title:'설정 가져오기 미리보기',
          message:preview,
          confirmLabel:'설정 적용',
          cancelLabel:'취소',
          returnFocus:app.els.settingsImportBtn
        });
        if (!acceptedImport) return;
        const before = cloneSettingValue(app.state.prefs || {});
        try {
          app.state.prefs = { ...app.state.prefs, ...cloneSettingValue(accepted) };
          applyPrefs(app);
          toast(app, 'success', '설정 가져오기 완료', `${changedKeys.length}개 설정을 적용했습니다. 독서 데이터는 변경하지 않았습니다.`);
        } catch (error) {
          app.state.prefs = before;
          try { applyPrefs(app); } catch {}
          throw error;
        }
      } catch (e) {
        toast(app, 'error', '설정 가져오기 실패', e.message || String(e));
      }
    };
    reader.onerror = () => toast(app, 'error', '설정 가져오기 실패', '파일을 읽지 못했습니다.');
    reader.readAsText(file);
  });



  const passwordOverlay = document.getElementById('account-password-overlay');
  const passwordModal = document.getElementById('account-password-modal');
  const closePasswordModal = () => {
    if (typeof app.closeLayer === 'function') app.closeLayer('accountPasswordOverlay', 'accountPasswordModal');
    else {
      passwordOverlay?.classList.remove('open');
      passwordModal?.classList.remove('open');
      passwordOverlay?.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('settings-submodal-open');
    }
  };
  const openPasswordModal = () => {
    if (typeof app.openLayer === 'function') app.openLayer('accountPasswordOverlay', 'accountPasswordModal');
    else {
      passwordOverlay?.classList.add('open');
      passwordModal?.classList.add('open');
      passwordOverlay?.setAttribute('aria-hidden', 'false');
      document.body.classList.add('settings-submodal-open');
    }
  };

  listen(document.getElementById('open-account-password-modal-btn'), 'click', openPasswordModal);
  listen(document.getElementById('account-password-modal-close'), 'click', closePasswordModal);
  listen(passwordOverlay, 'click', closePasswordModal);

  listen(app.els.accountPasswordChangeBtn, 'click', async () => {
    const current = app.els.accountCurrentPassword?.value || '';
    const next = app.els.accountNewPassword?.value || '';
    const confirmNext = app.els.accountNewPasswordConfirm?.value || '';
    const status = app.els.accountPasswordStatus;
    if (!current || !next || !confirmNext) {
      if (status) status.textContent = '현재 비밀번호, 새 비밀번호, 확인 값을 모두 입력하세요.';
      toast(app, 'warn', '비밀번호 변경', '입력값을 확인하세요.');
      return;
    }
    if (next !== confirmNext) {
      if (status) status.textContent = '새 비밀번호 확인이 일치하지 않습니다.';
      toast(app, 'error', '비밀번호 변경 실패', '확인 값이 일치하지 않습니다.');
      return;
    }
    try {
      if (status) status.textContent = '비밀번호를 변경하는 중입니다.';
      const result = await app.api.changeAccountPassword(current, next, confirmNext);
      if (app.els.accountCurrentPassword) app.els.accountCurrentPassword.value = '';
      if (app.els.accountNewPassword) app.els.accountNewPassword.value = '';
      if (app.els.accountNewPasswordConfirm) app.els.accountNewPasswordConfirm.value = '';
      if (status) status.textContent = result?.sessionPolicy?.otherSessionsRevoked ? '비밀번호가 변경되었습니다. 현재 세션은 유지되고 다른 기존 세션은 만료됩니다.' : '비밀번호가 변경되었습니다.';
      toast(app, 'success', '비밀번호 변경 완료', '현재 세션은 유지됩니다.');
      closePasswordModal();
    } catch (err) {
      const message = err?.data?.message || err?.message || '비밀번호 변경에 실패했습니다.';
      if (status) status.textContent = message;
      toast(app, 'error', '비밀번호 변경 실패', message);
    }
  });



  listen(app.els.settingsLogoutBtn, 'click', async () => {
    const status = app.els.settingsLogoutStatus;
    try {
      if (status) status.textContent = '로그아웃하는 중입니다.';
      await app.api.logout();
      try { localStorage.removeItem('csrf_token'); } catch (e) {}
      location.href = '/login.html';
    } catch (err) {
      const message = err?.data?.message || err?.message || '로그아웃에 실패했습니다.';
      if (status) status.textContent = message;
      toast(app, 'error', '로그아웃 실패', message);
    }
  });

  listen(app.els.settingsResetAppearanceBtn, 'click', async event => {
    const changedKeys = APPEARANCE_RESET_KEYS.filter(key => !settingValuesEqual(app.state.prefs?.[key], app.state.defaults?.[key]));
    if (!changedKeys.length) return toast(app, 'info', '화면 설정 초기화', '이미 기본 화면 설정을 사용 중입니다.');
    const confirmed = await showConfirmDialog({
      title:'화면 설정 초기화',
      message:`테마·글꼴·레이아웃·밝기·사용자 CSS 등 화면 관련 ${changedKeys.length}개 설정만 기본값으로 되돌립니다.\n조작·동기화·단축키·전처리 설정은 유지됩니다.\n\n초기화할까요?`,
      confirmLabel:'화면 설정만 초기화',
      danger:true,
      returnFocus:event.currentTarget
    });
    if (!confirmed) return;
    for (const key of APPEARANCE_RESET_KEYS) app.state.prefs[key] = cloneSettingValue(app.state.defaults?.[key]);
    applyPrefs(app);
    toast(app, 'success', '화면 설정 초기화 완료', '조작·동기화·단축키·전처리 설정은 유지했습니다.');
  });
  listen(app.els.settingsResetControlsBtn, 'click', () => {
    ['imageReaderControls','readerReadingMode','readerPageCount','readerPageAnimationMs','readerSinglePageAnimation','readerSpreadPageAnimation','readerAppearanceGestures','readerBrightnessGesture','tapNavEnabled','tapDirection','tapScrollPercent','tapAnim','tapSpeed','swipeNav','swipeThreshold','textSelectionMode','showIllustrations','readerIllustrationWidthPercent','showClock','showProgress','showNetwork','safeClockPos','safeProgressPos','safeNetworkPos','safeRemainingShow','safeAreaEnabled','safeViewportAutoFit','safeTopInsetExtra','safeBottomInsetExtra','clockHour12','clockAmPm','timezone','timezoneOffset'].forEach(key => { app.state.prefs[key] = cloneSettingValue(app.state.defaults[key]); });
    applyPrefs(app);
    toast(app, 'success', '조작/표시 설정 초기화', '기본값으로 되돌렸습니다.');
  });
  listen(app.els.settingsResetSharedBtn, 'click', () => resetSyncedSettings(app, { scope:'shared', applyPrefs }));
  listen(app.els.settingsResetDeviceBtn, 'click', () => resetSyncedSettings(app, { scope:'device', applyPrefs }));
  listen(app.els.settingsResetSyncBtn, 'click', () => resetSyncedSettings(app, { scope:'all', applyPrefs }));
  listen(app.els.settingsResetPreprocessBtn, 'click', () => { app.state.prefs.preprocess = { ...app.state.defaults.preprocess }; app.state.prefs.preprocessPresetId = app.state.defaults.preprocessPresetId; app.state.prefs.preprocessPresetApplyKeys = { ...(app.state.defaults.preprocessPresetApplyKeys || {}) }; app.state.prefs.preprocessPresets = JSON.parse(JSON.stringify(app.state.defaults.preprocessPresets || [])); applyPrefs(app); });
  listen(app.els.settingsResetAllBtn, 'click', async event => { if (await showConfirmDialog({ title:'로컬 설정 초기화', message:'로컬 설정을 모두 기본값으로 초기화할까요?', confirmLabel:'초기화', danger:true, returnFocus:event.currentTarget })) { app.state.prefs = { ...app.state.defaults, preprocess:{...app.state.defaults.preprocess}, preprocessPresetApplyKeys:{...(app.state.defaults.preprocessPresetApplyKeys || {})}, preprocessPresets:JSON.parse(JSON.stringify(app.state.defaults.preprocessPresets || [])) }; applyPrefs(app); } });
}


function settingValuesEqual(left, right) {
  if (Object.is(left, right)) return true;
  try { return JSON.stringify(left) === JSON.stringify(right); } catch { return false; }
}

function formatSettingKeyPreview(keys = []) {
  const labels = {
    uiFontFamily:'UI 글꼴',
    imageReaderControls:'이미지 리더', readerReadingMode:'읽기 방식', readerPageCount:'페이지 보기 수', readerPageAnimationMs:'페이지 넘김 시간', readerSinglePageAnimation:'한 페이지 전환 효과', readerSpreadPageAnimation:'두 페이지 전환 효과', readerAppearanceGestures:'글자 크기·행간 제스처', readerBrightnessGesture:'오른쪽 밝기 제스처', themeMode:'테마 모드', siteLanguage:'사이트 언어', uiFontSize:'UI 글자 크기', readerFontSize:'본문 글자 크기',
    lineHeight:'줄 간격', width:'본문 너비', padH:'좌우 여백', padV:'상하 여백', brightness:'밝기',
    readerBg:'본문 배경', readerText:'본문 글자색', fontFamilyShared:'공유 글꼴', fontFamilyDevice:'기기 글꼴',
    animationsMs:'애니메이션', shortcuts:'단축키', preprocess:'전처리', readerEpisodeBoundaryMode:'회차 경계 동작',
    libraryVirtualRenderer:'서재 가상 렌더링', customCssShared:'공유 사용자 CSS', customCssDevice:'기기 사용자 CSS'
  };
  const shown = keys.slice(0, 12).map(key => labels[key] || key);
  return `변경 항목: ${shown.join(', ')}${keys.length > shown.length ? ` 외 ${keys.length - shown.length}개` : ''}`;
}


async function resetSyncedSettings(app, { scope = 'all', applyPrefs } = {}) {
  const buttons = [app?.els?.settingsResetSyncBtn, app?.els?.settingsResetSharedBtn, app?.els?.settingsResetDeviceBtn].filter(Boolean);
  const status = app?.els?.settingsResetSyncStatus;
  const includeShared = scope === 'all' || scope === 'shared';
  const includeDevice = scope === 'all' || scope === 'device';
  const labels = { all:'기기 · 동기화', shared:'공유 설정', device:'이 기기 설정' };
  const label = labels[scope] || labels.all;
  if (!await showConfirmDialog({ title:`${label} 초기화`, message:`${label}을 기본값으로 초기화할까요?`, confirmLabel:'초기화', danger:true })) return;
  buttons.forEach(button => { button.disabled = true; });
  if (status) status.textContent = `${label}을 초기화하고 서버에 반영하는 중입니다.`;
  try {
    const current = splitPreferencesForSync(app.state.prefs || {});
    const defaults = splitPreferencesForSync(app.state.defaults || {});
    if (includeShared) replacePreferenceScope(app.state.prefs, current.sharedPrefs, defaults.sharedPrefs);
    if (includeDevice) replacePreferenceScope(app.state.prefs, current.devicePrefs, defaults.devicePrefs);
    applyPrefs(app);

    const requests = [];
    if (includeShared && Object.keys(defaults.sharedPrefs).length) requests.push(['공유 설정', putSharedPatch(app, { viewerPrefs:cloneSettingValue(defaults.sharedPrefs) })]);
    if (includeDevice) requests.push(['이 기기 설정', putDevicePatch(app, {
      deviceId:app.state.deviceId,
      deviceName:app.state.deviceName,
      prefs:cloneSettingValue(defaults.devicePrefs)
    })]);
    const settled = await Promise.all(requests.map(async ([name, request]) => [name, await request]));
    const failed = settled.filter(([, result]) => result?.synced !== true).map(([name, result]) => `${name}: ${result?.reason || '동기화 실패'}`);
    if (failed.length) {
      const message = `로컬 기본값은 적용했지만 서버 반영에 실패했습니다. ${failed.join(' · ')}`;
      if (status) status.textContent = message;
      toast(app, 'warn', `${label} 초기화 일부 완료`, message);
      return;
    }
    if (status) status.textContent = `${label}을 기본값으로 초기화하고 서버에 반영했습니다.`;
    toast(app, 'success', `${label} 초기화 완료`, '로컬과 서버 설정에 기본값을 적용했습니다.');
  } catch (error) {
    const message = error?.message || String(error);
    if (status) status.textContent = `${label} 초기화 중 오류가 발생했습니다: ${message}`;
    toast(app, 'error', `${label} 초기화 실패`, message);
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

function replacePreferenceScope(target, currentScope = {}, defaultScope = {}) {
  for (const key of Object.keys(currentScope || {})) delete target[key];
  for (const [key, value] of Object.entries(defaultScope || {})) target[key] = cloneSettingValue(value);
}

function cloneSettingValue(value) {
  if (value == null || typeof value !== 'object') return value;
  try { return structuredClone(value); } catch {}
  return JSON.parse(JSON.stringify(value));
}

export function renderSettingsPendingSync(app) {
  const status = getPendingPreferenceSyncStatus();
  const bar = app?.els?.settingsPendingSyncBar;
  const summary = app?.els?.settingsPendingSyncSummary;
  const retry = app?.els?.settingsPendingSyncRetry;
  const pending = status.count > 0;
  if (bar) {
    bar.dataset.state = pending ? 'pending' : 'synced';
    bar.dataset.syncPendingCount = String(status.count);
    bar.dataset.settingsPendingSyncUxPass = SETTINGS_PENDING_SYNC_UX_PASS;
  }
  if (summary) {
    const age = status.updatedAt ? formatRelativeTime(status.updatedAt, tf) : '';
    summary.textContent = !isSettingsSyncEnabled() ? '설정 동기화 꺼짐 · 변경사항은 이 기기에 보관됩니다.' : pending
      ? [tf('{count}개 변경 대기', { count:status.count }), t('이 기기에 보관됨'), age].filter(Boolean).join(' · ')
      : t('대기 중인 변경사항이 없습니다.');
  }
  if (retry) {
    retry.hidden = !pending || !isSettingsSyncEnabled();
    retry.disabled = !pending || !isSettingsSyncEnabled();
    retry.dataset.syncPendingRetryPass = SETTINGS_PENDING_SYNC_UX_PASS;
  }
  return status;
}

async function retrySettingsPendingSync(app, button) {
  const status = renderSettingsPendingSync(app);
  if (!status.count) return toast(app, 'info', t('설정 동기화'), t('대기 중인 변경사항이 없습니다.'));
  const original = button?.textContent || t('다시 시도');
  if (button) { button.disabled = true; button.textContent = t('재시도 중…'); }
  try {
    const result = await retryPendingPreferenceSync(app);
    const after = renderSettingsPendingSync(app);
    if (result?.synced === true && after.count === 0) {
      toast(app, 'success', t('설정 동기화 완료'), tf('{count}개 변경사항을 서버에 반영했습니다.', { count:result.pendingBefore || status.count }));
    } else {
      toast(app, 'error', t('설정 동기화 재시도 실패'), tf('{count}개 변경사항은 이 기기에 계속 보관됩니다.', { count:after.count || status.count }));
    }
  } catch (error) {
    renderSettingsPendingSync(app);
    toast(app, 'error', t('설정 동기화 재시도 실패'), error?.message || String(error));
  } finally {
    if (button) { button.textContent = original; button.disabled = getPendingPreferenceSyncStatus().count === 0; }
  }
}
