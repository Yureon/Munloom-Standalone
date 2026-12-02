import {createFontUploadResults} from './font-upload-results.mjs';
import { formatBytes, setButtonBusy } from '../../core/utils.mjs';
import { toast } from '../ui.mjs';
import {
  BUILTIN_FONT_CHOICES,
  displayFontName,
  ensureFontStylesheetForFamily,
  isDeviceFontOverrideActive,
  makeCustomFontFamilyValue,
  normalizeFontFamilyValue,
  resolveActiveFontFamily,
  resolveDeviceFontFamily,
  resolveSharedFontFamily
} from './font-resources.mjs';
import { createFontChoiceCard } from './font-choice-card.mjs';
import { registerCustomFontFaces } from './font-face-registry.mjs';
import { putSharedPatch } from '../sync/shared-state-write.mjs';
import { requireSuccessfulSync } from '../sync/sync-result.mjs';
import { showConfirmDialog, showPromptDialog } from '../ui/dialog-prompts.mjs';
import { isPreferenceShared } from '../sync/settings-sync-toggle.mjs';
import { updateUiFontItems } from './ui-fonts.mjs';
import { flushSharedPreferenceChanges } from '../sync/preference-change-sync.mjs';
import { captureSyncContext } from '../sync/sync-context.mjs';
import { requestFontList, isCurrentFontList } from './font-list-request.mjs';
const renders = new WeakMap();

const DEFAULT_FONT = 'var(--font-rd)';
export const SETTINGS_ACCOUNT_FONT_SCOPE_UI_PASS = 'v427-settings-account-font-scope-ui-pass';

export function bindFonts(app, { applyPrefs, on } = {}) {
  if(app.isLocalLibrary){app.els.fontModal?.querySelector('.font-modal-sharing-detail')?.remove();if(app.els.clearDeviceFontBtn)app.els.clearDeviceFontBtn.hidden=true;const panel=app.els.fontModal?.querySelector('.font-panel-custom');if(panel){const title=panel.querySelector('.fmp-title'),badge=panel.querySelector('.fmp-badge'),help=panel.querySelector('.fmp-help');if(title)title.textContent='이 브라우저의 사용자 글꼴';if(badge)badge.textContent='기기 저장';if(help)help.textContent='서버로 전송하지 않고 이 브라우저에 보관합니다. 선택한 글꼴만 본문에 불러오며 삭제하면 기본 글꼴로 돌아갑니다.';}if(app.els.sharedFontEmpty)app.els.sharedFontEmpty.textContent='이 브라우저에 추가한 글꼴이 없습니다.';if(app.els.addSharedFontBtn)app.els.addSharedFontBtn.textContent='+ 기기 글꼴 추가 (.ttf · .otf · .woff · .woff2)';const subtitle=app.els.fontModal?.querySelector('.font-modal-subtitle');if(subtitle)subtitle.textContent='이 브라우저에 저장한 글꼴을 본문에 적용합니다.';}
  const listen = typeof on === 'function'
    ? on
    : (target, type, handler, options) => target?.addEventListener(type, handler, options);

  listen(app.els.fontModalBtn, 'click', async () => {
    uploadResults.cancelSelection();
    app.openLayer('fontModalOverlay', 'fontModal');
    await renderFontModal(app, applyPrefs);
  });
  listen(app.els.fontModalClose, 'click', () => app.closeLayer('fontModalOverlay', 'fontModal'));
  listen(app.els.addSharedFontBtn, 'click', () => app.els.sharedFontFile?.click());
  listen(app.els.clearDeviceFontBtn, 'click', async () => {
    const context = captureSyncContext(app);
    app.state.prefs.fontFamilyDevice = '';
    if (typeof applyPrefs === 'function') applyPrefs(app);
    renderBuiltinFonts(app, applyPrefs);
    await renderSharedFonts(app, applyPrefs);
    if (!context.isCurrent()) return;
    if(app.isLocalLibrary){await app.api.setLocalFontPrefs({fontFamilyDevice:''});return;}
    try { requireSuccessfulSync(await app.deviceSync?.push?.({ force:true }), '기기 글꼴 동기화'); }
    catch { toast(app, 'info', '기기 글꼴 해제', '서버 동기화는 보류되었습니다.'); }
  });
  let uploading=false;
  const uploadResults=createFontUploadResults(app.els.addSharedFontBtn,{captureRetryGuard:()=>captureSyncContext(app).isCurrent,isActive:()=>!uploading&&app.els.fontModal?.isConnected&&app.els.fontModal.classList.contains('open'),onRetry:(file,entry)=>processFiles([file],entry)});
  async function processFiles(files,retryEntry=null){
    if(!files.length||uploading)return;
    const context=captureSyncContext(app);
    uploading=true;if(!retryEntry)uploadResults.reset();uploadResults.setBusy(true);
    try {
      for(const file of files){
        if(!context.isCurrent())return;
        const result=await uploadFont(app,file,retryEntry?.family||'');
        if(!context.isCurrent()||!result)return;
        if(retryEntry){if(result.state!=='canceled')uploadResults.update(retryEntry,file.name,result);}
        else uploadResults.add(file.name,result.state,result.error||'',result.family||'');
      }
      if(context.isCurrent())await renderSharedFonts(app,applyPrefs,{refresh:true});
    }finally{uploading=false;if(context.isCurrent())uploadResults.setBusy(false);}
  }
  listen(app.els.sharedFontFile,'change',event=>{const files=Array.from(event.target.files||[]);event.target.value='';void processFiles(files);});

}

async function renderFontModal(app, applyPrefs) {
  renderFontSummary(app);
  renderBuiltinFonts(app, applyPrefs);
  await renderSharedFonts(app, applyPrefs);
}

function renderFontSummary(app) {
  const prefs = app.state.prefs || {};
  const active = resolveActiveFontFamily(prefs);
  if (app.els.fontActiveName) app.els.fontActiveName.textContent = displayFontName(active);
  if (app.els.fontActiveScope) app.els.fontActiveScope.textContent = app.isLocalLibrary ? '이 브라우저' : isDeviceFontOverrideActive(prefs) ? '이 기기 전용' : isPreferenceShared('fontFamilyShared') ? '내 계정 기본' : '이 기기 기본';
  if (app.els.clearDeviceFontBtn) app.els.clearDeviceFontBtn.disabled = !isDeviceFontOverrideActive(prefs);
}

function renderBuiltinFonts(app, applyPrefs) {
  const box = app.els.fontModalBuiltin;
  if (!box) return;
  box.innerHTML = '';
  BUILTIN_FONT_CHOICES.forEach(([name, value]) => {
    box.append(createFontChoiceCard(app, {
      name,
      value,
      meta: '시스템 글꼴',
      sample: '가나다라마바사 The quick brown fox',
      onApplyShared: () => applyFontChoice(app, value, 'shared', applyPrefs),
      onApplyDevice: () => applyFontChoice(app, value, 'device', applyPrefs)
    }));
  });
}

async function renderSharedFonts(app, applyPrefs, options = {}) {
  const context = captureSyncContext(app), token = {};
  renders.set(app, token);
  const isCurrent = () => context.isCurrent() && renders.get(app) === token;
  const box = app.els.sharedFontBtns;
  if (!box) return;
  box.innerHTML = '';
  if (app.els.sharedFontEmpty) app.els.sharedFontEmpty.hidden = true;
  try {
    const data = await requestFontList(app, options);
    if (!isCurrent()) return;
    const items = Array.isArray(data.items) ? data.items : [];
    const scope = data.scope || {};
    const scopeLabel = app.isLocalLibrary ? '이 브라우저 전용' : scope.userScoped ? '내 계정 전용' : 'owner 전용';
    if (box) box.dataset.fontAccountScope = app.isLocalLibrary?'device':scope.userScoped ? 'user' : 'owner';
    await registerCustomFontFaces(items,{local:app.isLocalLibrary===true,families:[resolveActiveFontFamily(app.state.prefs),app.state.prefs.uiFontFamily]});
    if (!isCurrent() || !isCurrentFontList(app, data)) return;
    updateUiFontItems(app, items);
    items.forEach(item => {
      const family = String(item.family || item.name || 'Custom Font').trim() || 'Custom Font';
      const value = makeCustomFontFamilyValue(family);
      box.append(createFontChoiceCard(app, {
        name: item.localFontId ? item.name : family,
        value,
        meta: `${scopeLabel} · ${(item.localFontId?item.originalName:item.filename) || 'custom'} · ${formatBytes(item.size || 0)}`,
        sample: app.isLocalLibrary?'적용 후 본문에서 글꼴을 확인할 수 있습니다.':'사용자 글꼴 미리보기입니다. The quick brown fox.',
        custom: true,
        onApplyShared: () => applyFontChoice(app, value, 'shared', applyPrefs),
        onApplyDevice: () => applyFontChoice(app, value, 'device', applyPrefs),
        onDelete: () => deleteFont(app, item, value, applyPrefs)
      }));
    });
    if (app.els.sharedFontEmpty) app.els.sharedFontEmpty.hidden = items.length > 0;
    if (app.els.sharedFontStatus) {
      const usage = data.usage || {};
      const limits = data.limits || {};
      const maxFiles = Number(limits.maxFiles) || 0;
      const totalBytes = Number(usage.totalBytes) || 0;
      const maxBytes = Number(limits.maxTotalBytes) || 0;
      const countLabel = limits.maxFiles === null ? `${items.length}개 (개수 제한 없음)` : maxFiles ? `${items.length}/${maxFiles}개` : `${items.length}개`;
      const storageLabel = limits.maxTotalBytes === null ? `${formatBytes(totalBytes)} (저장 용량 제한 없음)` : maxBytes ? `${formatBytes(totalBytes)} / ${formatBytes(maxBytes)}` : formatBytes(totalBytes);
      const fileLabel = limits.maxFileBytes === null ? '파일당 용량 제한 없음' : `파일당 ${formatBytes(limits.maxFileBytes || 8 * 1024 * 1024)}`;
      app.els.sharedFontStatus.textContent = `${scopeLabel} · ${countLabel} · ${storageLabel} · ${fileLabel}`;
      if(app.isLocalLibrary)app.els.sharedFontStatus.textContent=`${items.length}개 · ${formatBytes(totalBytes)} · 브라우저 저장 공간 한도 · ${fileLabel}`;
    }
  } catch (e) {
    if (!isCurrent()) return;
    if (app.els.sharedFontStatus) app.els.sharedFontStatus.textContent = e.message || '폰트 목록 실패';
    if (app.els.sharedFontEmpty) {
      app.els.sharedFontEmpty.hidden = false;
      app.els.sharedFontEmpty.textContent = '사용자 글꼴 목록을 불러오지 못했습니다.';
    }
  }
  renderFontSummary(app);
}

async function applyFontChoice(app, rawValue, scope, applyPrefs) {
  const context = captureSyncContext(app);
  const value = normalizeFontFamilyValue(rawValue, DEFAULT_FONT);
  if(app.isLocalLibrary){try{
    const data=await requestFontList(app);if(!context.isCurrent())return;
    await registerCustomFontFaces(data.items,{local:true,families:[value,app.state.prefs.uiFontFamily]});if(!context.isCurrent())return;
    Object.assign(app.state.prefs,{fontFamily:value,fontFamilyShared:value,fontFamilyDevice:''});
    applyPrefs?.(app);await app.api.setLocalFontPrefs({fontFamily:value,fontFamilyShared:value,fontFamilyDevice:''});
    renderFontSummary(app);renderBuiltinFonts(app,applyPrefs);await renderSharedFonts(app,applyPrefs);
    }catch(error){if(context.isCurrent())toast(app,'error','글꼴 적용 실패',error.message||String(error));}return;
  }
  ensureFontStylesheetForFamily(value);
  if (scope === 'device') {
    app.state.prefs.fontFamilyDevice = value;
  } else {
    app.state.prefs.fontFamily = value;
    app.state.prefs.fontFamilyShared = value;
  }
  if (typeof applyPrefs === 'function') applyPrefs(app);
  renderFontSummary(app);
  renderBuiltinFonts(app, applyPrefs);
  await renderSharedFonts(app, applyPrefs);
  if (!context.isCurrent()) return;
  try {
    if (scope === 'device') requireSuccessfulSync(await app.deviceSync?.push?.({ force:true }), '기기 글꼴 동기화');
    else await syncSharedFontPrefs(app, value);
    if (!context.isCurrent()) return;
    toast(app, 'success', scope === 'device' || !isPreferenceShared('fontFamilyShared') ? '기기 글꼴 적용' : '내 계정 글꼴 적용', displayFontName(value));
  } catch {
    if (!context.isCurrent()) return;
    toast(app, 'info', '글꼴 로컬 적용', '서버 동기화는 보류되었습니다.');
  }
}

async function syncSharedFontPrefs(app, value) {
  if(app.isLocalLibrary)return app.api.setLocalFontPrefs({fontFamily:value,fontFamilyShared:value,fontFamilyDevice:''});
  if (!isPreferenceShared('fontFamilyShared')) {
    await app.deviceSync?.push?.({ force:true });
    return { success:true, synced:true, localScope:true };
  }
  return requireSuccessfulSync(await putSharedPatch(app, { viewerPrefs:{ fontFamily:value, fontFamilyShared:value } }), '공유 글꼴 동기화');
}

async function deleteFont(app, item, value, applyPrefs) {
  const context = captureSyncContext(app);
  const filename = String(item && item.filename || '');
  const family = String(item && (item.family || item.name) || filename || '사용자 글꼴');
  if (!filename) return;
  if (!await showConfirmDialog({ title:'사용자 글꼴 삭제', message:`사용자 글꼴 '${family}'을(를) 삭제할까요?`, confirmLabel:'삭제', danger:true })) return;
  if (!context.isCurrent()) return;
  try {
    await app.api.deleteFont(filename);
    if (!context.isCurrent()) return;
    let needsSharedSync = false;
    let needsDeviceSync = false;
    const needsUiSync = app.state.prefs.uiFontFamily === value;
    if (needsUiSync) app.state.prefs.uiFontFamily = 'var(--font-ui)';
    if (resolveSharedFontFamily(app.state.prefs) === value) {
      app.state.prefs.fontFamily = DEFAULT_FONT;
      app.state.prefs.fontFamilyShared = DEFAULT_FONT;
      needsSharedSync = true;
    }
    if (resolveDeviceFontFamily(app.state.prefs) === value) {
      app.state.prefs.fontFamilyDevice = '';
      needsDeviceSync = true;
    }
    if (typeof applyPrefs === 'function') applyPrefs(app);
    await renderSharedFonts(app, applyPrefs, { refresh:true });
    if (!context.isCurrent()) return;
    renderBuiltinFonts(app, applyPrefs);
    if (needsSharedSync) await syncSharedFontPrefs(app, DEFAULT_FONT);
    if (needsUiSync) await (app.isLocalLibrary?app.api.setLocalFontPrefs({uiFontFamily:'var(--font-ui)'}):flushSharedPreferenceChanges(app));
    if (needsDeviceSync && !app.isLocalLibrary) requireSuccessfulSync(await app.deviceSync?.push?.({ force:true }), '기기 글꼴 동기화');
    toast(app, 'success', '폰트 삭제', family);
  } catch (e) {
    if (!context.isCurrent()) return;
    toast(app, 'error', '폰트 삭제 실패', e.message || String(e));
  }
}

async function uploadFont(app, file, previousFamily='') {
  const context = captureSyncContext(app);
  const btn = app.els.addSharedFontBtn;
  let family='';
  try {
    setButtonBusy(btn, true, '업로드 중…');
    const defaultName = previousFamily || file.name.replace(/\.[^.]+$/, '');
    const enteredFamily = await showPromptDialog({ title:'글꼴 이름', message:'표시할 글꼴 이름을 입력하세요.', value:defaultName, confirmLabel:'업로드' });
    if (!context.isCurrent()) return;
    if (enteredFamily === null) return {state:'canceled'};
    family = String(enteredFamily || '').trim() || defaultName;
    await app.api.uploadFont(file, family);
    if (!context.isCurrent()) return;
    return {state:'added',family};
  } catch (e) {
    if (!context.isCurrent()) return;
    return {state:'failed',error:e.message||String(e),family};
  } finally {
    if (context.isCurrent()) setButtonBusy(btn, false);
  }
}
