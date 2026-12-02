// Library folder hover-open delay is a fixed runtime constant.
import { readerAppearancePrefs, patchReaderAppearance, isImageAppearanceSetting, readerControlPrefs, isImageReaderSetting, imageDisplayPrefs, normalizeImageDisplayPrefs, IMAGE_DISPLAY_DEFAULTS, applyImageReaderDisplay, imageWorkProfileKey, hasImageWorkProfile, setImageWorkProfile, patchImageDisplayPrefs, sampleCurrentComicPage, detectImageMargins } from '../reader/control-prefs.mjs';
import { syncReaderSettingsScope, selectLibraryReaderSettingsType } from './reader-settings-scope.mjs';
import { refreshSettingSharingStatus } from './sharing-status.mjs';
import { clamp } from '../../core/utils.mjs';
import { putDevicePatch } from '../sync/device-state-write.mjs';
import { applyFunctionalPrefs, normalizeFunctionalPrefs } from './functional-runtime.mjs';
export { applyFunctionalPrefs, normalizeFunctionalPrefs } from './functional-runtime.mjs';
import { setActive, setChecked, setHidden, setText, setValue, toggleCollapsed } from './control-dom-utils.mjs';
import {
  SAFE_BOTTOM_MAX,
  SAFE_BOTTOM_MIN,
  SAFE_TOP_MAX,
  SAFE_TOP_MIN,
  applySafeTemplate,
  copySafeViewportDebug,
  deleteSafeProfile,
  findSafeProfileById,
  getEffectiveSafeViewportPrefs,
  getSafeViewportContext,
  normalizeSafeViewportProfiles,
  renameSafeProfile,
  renderSafeProfileControls,
  renderSafeViewportDebug,
  saveSafeProfile
} from './safe-area-controls.mjs';
import { formatClockForPrefs } from './clock-format.mjs';
import { formatFunctionalMsValue, formatFunctionalPercentValue, formatFunctionalPxValue } from './functional-labels.mjs';
import {
  copyLibraryVirtualSettingsStatus,
  openLibraryVirtualRecoveryCenter,
  renderLibraryVirtualSettingsStatus
} from './library-virtual-status.mjs';
import { bindReaderManualDiagnosticsSettingsControls, renderReaderManualDiagnosticsSettingsStatus } from './manual-diagnostics-controls.mjs';

export { formatClockForPrefs } from './clock-format.mjs';
export { normalizeSafeViewportProfiles } from './safe-area-controls.mjs';

export function bindFunctionalControls(app, { applyPrefs, on } = {}) {
  const listen = typeof on === 'function'
    ? on
    : (target, type, handler, options) => target?.addEventListener(type, handler, options);
  const set = patch => {
    const prefs = app.state.prefs;
    // Re-evaluate the current reader type rather than trusting a stale editor selection.
    const type = syncReaderSettingsScope(app);
    if (type === 'image' && Object.keys(patch).every(isImageReaderSetting)) {
      prefs.imageReaderControls = { ...prefs.imageReaderControls, ...patch };
    } else if(type==='image' && Object.keys(patch).every(isImageAppearanceSetting)){
      patchReaderAppearance(app,patch,type);
    } else {
      Object.assign(prefs, patch);
    }
    applyPrefs?.(app);
  };
  const setNumber = (key, value, min, max) => set({ [key]: clamp(value, min, max) });
  const setSafeViewportPatch = patch => {
    const prefs = app.state.prefs || {};
    const normalizedPatch = { ...patch };
    if ('safeTopInsetExtra' in normalizedPatch) normalizedPatch.safeTopInsetExtra = clamp(normalizedPatch.safeTopInsetExtra, SAFE_TOP_MIN, SAFE_TOP_MAX);
    if ('safeBottomInsetExtra' in normalizedPatch) normalizedPatch.safeBottomInsetExtra = clamp(normalizedPatch.safeBottomInsetExtra, SAFE_BOTTOM_MIN, SAFE_BOTTOM_MAX);
    const context = getSafeViewportContext(app);
    const profiles = normalizeSafeViewportProfiles(prefs.safeViewportProfiles || []);
    const selectedId = String(prefs.safeViewportProfileId || '');
    const selectedProfile = profiles.find(profile => profile.id === selectedId);
    const activeCandidate = selectedProfile?.contextKey === context.key
      ? selectedId
      : String(app.state.viewportFit?.activeSafeProfileId || app.els.safeViewportProfileSelect?.value || '');
    const activeId = activeCandidate;
    const idx = profiles.findIndex(profile => profile.id === activeId && profile.contextKey === context.key);
    Object.assign(prefs, normalizedPatch);
    if (idx >= 0) {
      profiles[idx] = {
        ...profiles[idx],
        safeViewportAutoFit: 'safeViewportAutoFit' in normalizedPatch ? !!normalizedPatch.safeViewportAutoFit : !!profiles[idx].safeViewportAutoFit,
        safeTopInsetExtra: 'safeTopInsetExtra' in normalizedPatch ? normalizedPatch.safeTopInsetExtra : profiles[idx].safeTopInsetExtra,
        safeBottomInsetExtra: 'safeBottomInsetExtra' in normalizedPatch ? normalizedPatch.safeBottomInsetExtra : profiles[idx].safeBottomInsetExtra,
        updatedAt: Date.now()
      };
      prefs.safeViewportProfiles = normalizeSafeViewportProfiles(profiles);
      prefs.safeViewportProfileId = activeId;
    }
    applyPrefs?.(app);
  };

  bindImageDisplayControls(app, listen, applyPrefs);
  const syncReading = () => {
    syncReaderControlInputs(app, app.state.prefs);
    refreshSettingSharingStatus(app);
    applyPrefs?.(app);
  };
  listen(app.els.settingsPanel, 'txt-reader:reader-settings-opened', syncReading);
  listen(document, 'txt-reader:library-settings-opened', syncReading);
  listen(app.els.readerControlTypePicker, 'change', ev => {
    if (ev.target.matches('input[name="reader-control-type"]:checked') &&
        selectLibraryReaderSettingsType(app, ev.target.value)) syncReading();
  });
  listen(app.els.readerReadingMode, 'change', ev => set({ readerReadingMode:ev.target.value === 'paged' ? 'paged' : 'scroll' }));
  listen(app.els.readerPageCount, 'change', ev => set({ readerPageCount:Number(ev.target.value) === 2 ? 2 : 1 }));
  listen(app.els.readerSinglePageAnimation, 'change', ev=>set({readerSinglePageAnimation:ev.target.value}));
  listen(app.els.readerSpreadPageAnimation, 'change', ev=>set({readerSpreadPageAnimation:ev.target.value}));
  listen(app.els.readerPageAnimationSlider, 'input', ev => {
    const duration=clamp(ev.target.value,0,800);
    set({readerPageAnimationMs:duration});
  });
  listen(app.els.tapNavToggle, 'change', ev => set({ tapNavEnabled: !!ev.target.checked }));
  listen(app.els.tapDirV, 'click', () => set({ tapDirection: 'vertical' }));
  listen(app.els.tapDirH, 'click', () => set({ tapDirection: 'horizontal' }));
  listen(app.els.tapScrollSlider, 'input', ev => setNumber('tapScrollPercent', ev.target.value, 30, 100));
  listen(app.els.tapAnimToggle, 'change', ev => set({ tapAnim: !!ev.target.checked }));
  listen(app.els.tapSpeedSlider, 'input', ev => setNumber('tapSpeed', ev.target.value, 100, 800));
  listen(app.els.readerAppearanceGesturesToggle, 'change', ev => set({ readerAppearanceGestures: !!ev.target.checked }));
  listen(app.els.readerBrightnessGestureToggle, 'change', ev => set({ readerBrightnessGesture: !!ev.target.checked }));
  listen(app.els.swipeNavToggle, 'change', ev => set({ swipeNav: !!ev.target.checked }));
  listen(app.els.readerTextSelectionToggle, 'change', ev => set({ textSelectionMode: !!ev.target.checked }));
  listen(app.els.readerIllustrationsToggle, 'change', ev => set({ showIllustrations: !!ev.target.checked }));
  listen(app.els.readerIllustrationSizeSlider, 'input', ev => setNumber('readerIllustrationWidthPercent', ev.target.value, 25, 100));
  const saveIllustrationSize = () => {
    if(app.state.deviceId) void putDevicePatch(app,{prefs:syncReaderSettingsScope(app)==='image'?{imageReaderControls:app.state.prefs.imageReaderControls}:{readerIllustrationWidthPercent:app.state.prefs.readerIllustrationWidthPercent}});
  };
  listen(app.els.readerIllustrationSizeSlider, 'change', saveIllustrationSize);
  listen(app.els.readerIllustrationSizePresets, 'click', ev => {
    const button = ev.target?.closest?.('[data-illustration-size]');
    if (!button || !app.els.readerIllustrationSizePresets.contains(button)) return;
    setNumber('readerIllustrationWidthPercent', button.dataset.illustrationSize, 25, 100);
    saveIllustrationSize();
  });
  listen(app.els.swipeThresholdSlider, 'input', ev => setNumber('swipeThreshold', ev.target.value, 24, 100));
  listen(app.els.readerEpisodeBoundaryManualBtn, 'click', () => set({ readerEpisodeBoundaryMode: 'manual' }));
  listen(app.els.readerEpisodeBoundaryAutoBtn, 'click', () => set({ readerEpisodeBoundaryMode: 'scrollBeyond' }));

  listen(app.els.safeAreaEnabledToggle, 'change', ev => set({ safeAreaEnabled: !!ev.target.checked }));
  listen(app.els.safeClockToggle, 'change', ev => set({ showClock: !!ev.target.checked, safeClockShow: !!ev.target.checked }));
  listen(app.els.safeProgressToggle, 'change', ev => set({ showProgress: !!ev.target.checked, safeProgressShow: !!ev.target.checked }));
  listen(app.els.safeNetworkToggle, 'change', ev => set({ showNetwork: !!ev.target.checked }));
  listen(app.els.safeRemainingToggle, 'change', ev => set({ safeRemainingShow: !!ev.target.checked }));
  listen(app.els.safeClockPos, 'change', ev => set({ safeClockPos: ev.target.value || 'left' }));
  listen(app.els.safeProgressPos, 'change', ev => set({ safeProgressPos: ev.target.value || 'right' }));
  listen(app.els.safeNetworkPos, 'change', ev => set({ safeNetworkPos: ev.target.value || 'auto' }));
  // Viewport changes may activate a different saved profile without another
  // preference edit. Refresh the visible controls only; never reapply preferences.
  listen(window, 'txt-reader-viewport-fit', () => {
    const panel = app.els.settingsPanel;
    if (panel?.classList?.contains('open') || panel?.classList?.contains('settings-page')) {
      syncSafeViewportInputs(app, app.state.prefs);
    }
  });
  listen(app.els.safeViewportAutoToggle, 'change', ev => setSafeViewportPatch({ safeViewportAutoFit: !!ev.target.checked }));
  listen(app.els.safeTopExtraSlider, 'input', ev => setSafeViewportPatch({ safeTopInsetExtra: ev.target.value }));
  listen(app.els.safeBottomExtraSlider, 'input', ev => setSafeViewportPatch({ safeBottomInsetExtra: ev.target.value }));
  listen(app.els.safeInsetPresetBtns, 'click', ev => {
    const btn = ev.target?.closest?.('[data-safe-preset]');
    if (!btn) return;
    const [top, bottom] = String(btn.dataset.safePreset || '0,0').split(',').map(v => Number(v));
    setSafeViewportPatch({
      safeViewportAutoFit: false,
      safeTopInsetExtra: clamp(top, SAFE_TOP_MIN, SAFE_TOP_MAX),
      safeBottomInsetExtra: clamp(bottom, SAFE_BOTTOM_MIN, SAFE_BOTTOM_MAX)
    });
  });

  listen(app.els.safeViewportProfileSelect, 'change', ev => {
    const id = ev.target.value || '';
    const profile = findSafeProfileById(app.state.prefs, id);
    if (!profile) {
      set({ safeViewportProfileId: '' });
      return;
    }
    set({
      safeViewportProfileId: profile.id,
      safeViewportAutoFit: !!profile.safeViewportAutoFit,
      safeTopInsetExtra: profile.safeTopInsetExtra,
      safeBottomInsetExtra: profile.safeBottomInsetExtra
    });
  });
  listen(app.els.safeViewportProfileSave, 'click', () => saveSafeProfile(app, { applyPrefs, mode: 'update' }));
  listen(app.els.safeViewportProfileNew, 'click', () => saveSafeProfile(app, { applyPrefs, mode: 'new' }));
  listen(app.els.safeViewportProfileRename, 'click', () => renameSafeProfile(app, { applyPrefs }));
  listen(app.els.safeViewportProfileDelete, 'click', () => deleteSafeProfile(app, { applyPrefs }));
  listen(app.els.safeViewportDebugCopy, 'click', () => copySafeViewportDebug(app));
  listen(app.els.safeViewportTemplateBtns, 'click', ev => {
    const btn = ev.target?.closest?.('[data-safe-template]');
    if (!btn) return;
    applySafeTemplate(app, { applyPrefs, templateKey: btn.dataset.safeTemplate || 'current-balanced' });
  });

  listen(app.els.clockFormatSelect, 'change', ev => set({ clockHour12: ev.target.value === '12' }));
  listen(app.els.clockAmpmToggle, 'change', ev => set({ clockAmPm: !!ev.target.checked }));
  listen(app.els.timezoneSelect, 'change', ev => set({ timezone: ev.target.value || 'Asia/Seoul' }));
  listen(app.els.tzCustomInput, 'input', ev => setNumber('timezoneOffset', ev.target.value, -720, 840));


  const refreshLibraryVirtualStatus = () => renderLibraryVirtualSettingsStatus(app);
  listen(app.els.settingsBtn, 'click', () => window.setTimeout(refreshLibraryVirtualStatus, 80));
  listen(app.els.libraryVirtualSettingsRefresh, 'click', refreshLibraryVirtualStatus);
  listen(app.els.libraryVirtualOpenRecoveryBtn, 'click', () => openLibraryVirtualRecoveryCenter(app));
  listen(app.els.libraryVirtualCopyStatusBtn, 'click', () => copyLibraryVirtualSettingsStatus(app));
  listen(document, 'txt-reader:library-virtual-diagnostics', refreshLibraryVirtualStatus);
  refreshLibraryVirtualStatus();
  bindReaderManualDiagnosticsSettingsControls(app, { on: listen });
}



function normalizeReaderEpisodeBoundaryMode(value) {
  const mode = String(value || 'manual');
  if (mode === 'scrollBeyond' || mode === 'scroll-beyond' || mode === 'scroll') return 'scrollBeyond';
  return 'manual';
}

function formatReaderEpisodeBoundaryMode(mode) {
  const normalized = normalizeReaderEpisodeBoundaryMode(mode);
  if (normalized === 'scrollBeyond') return '현재: 자동 — 현재 화가 실제 100% 바닥에 있을 때 한 번 더 아래로 스크롤하면 다음 화로 이동합니다.';
  return '현재: 수동 — 다음 화는 하단 다음 버튼이나 단축키로만 이동합니다.';
}


function syncReadControlVisibility(app, p) {
  setHidden(app.els.tapNavDetailsSection, p.tapNavEnabled === false || p.readerReadingMode === 'paged');
  setHidden(app.els.tapSpeedSection, p.tapAnim === false);
  setHidden(app.els.swipeThresholdSection, p.swipeNav === false);
}

function syncReaderControlInputs(app, p) {
  const type = syncReaderSettingsScope(app);
  syncImageDisplayInputs(app, type);
  const controls = readerControlPrefs(app, type);
  const appearance=readerAppearancePrefs(app,type);
  const paged = controls.readerReadingMode === 'paged';
  const spread = Number(controls.readerPageCount) === 2;
  setValue(app.els.readerReadingMode, paged ? 'paged' : 'scroll');
  setText(app.els.readerReadingModeHelp, paged
    ? '좌우로 쓸거나 가장자리를 탭해 넘깁니다. 가운데 탭은 상하단 바를 표시합니다.'
    : '본문을 위아래로 스크롤해 읽습니다. 탭 방향과 이동 거리는 아래에서 조절합니다.');
  setValue(app.els.readerPageCount, spread ? '2' : '1');
  setHidden(app.els.readerPageCountSection, !paged);
  setHidden(app.els.readerPageAnimationSection, !paged);
  setHidden(app.els.readerScrollAnimationSection, paged);
  setHidden(app.els.readerSinglePageAnimation?.closest('.reader-view-field'), !paged || spread);
  setHidden(app.els.readerSpreadPageAnimation?.closest('.reader-view-field'), !paged || !spread);
  setValue(app.els.readerSinglePageAnimation, controls.readerSinglePageAnimation || 'slide');
  setValue(app.els.readerSpreadPageAnimation, controls.readerSpreadPageAnimation || 'paper-sweep');
  setValue(app.els.readerPageAnimationSlider, controls.readerPageAnimationMs);
  setText(app.els.readerPageAnimationVal, controls.readerPageAnimationMs === 0 ? '사용 안 함' : formatFunctionalMsValue(controls.readerPageAnimationMs));
  setHidden(app.els.tapScrollSection, paged);
  setHidden(app.els.readerTapDirectionGroup, paged);
  setChecked(app.els.tapNavToggle, controls.tapNavEnabled !== false);
  setActive(app.els.tapDirV, controls.tapDirection !== 'horizontal');
  setActive(app.els.tapDirH, controls.tapDirection === 'horizontal');
  setValue(app.els.tapScrollSlider, controls.tapScrollPercent);
  setText(app.els.tapScrollVal, formatFunctionalPercentValue(controls.tapScrollPercent));
  setChecked(app.els.tapAnimToggle, controls.tapAnim !== false);
  setValue(app.els.tapSpeedSlider, controls.tapSpeed);
  setText(app.els.tapSpeedVal, formatFunctionalMsValue(controls.tapSpeed));
  setChecked(app.els.readerAppearanceGesturesToggle, controls.readerAppearanceGestures !== false);
  setChecked(app.els.readerBrightnessGestureToggle, controls.readerBrightnessGesture !== false);
  setChecked(app.els.swipeNavToggle, controls.swipeNav !== false);
  setChecked(app.els.readerTextSelectionToggle, controls.textSelectionMode === true);
  setChecked(app.els.readerIllustrationsToggle, p.showIllustrations !== false);
  setHidden(app.els.readerIllustrationSizeSection, type !== 'image' && p.showIllustrations === false);
  setValue(app.els.readerIllustrationSizeSlider, appearance.readerIllustrationWidthPercent ?? 100);
  setText(app.els.readerIllustrationSizeVal, formatFunctionalPercentValue(appearance.readerIllustrationWidthPercent ?? 100));
  app.els.readerIllustrationSizePresets?.querySelectorAll('[data-illustration-size]').forEach(button => {
    const selected = Number(button.dataset.illustrationSize) === Number(appearance.readerIllustrationWidthPercent ?? 100);
    setActive(button, selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  setValue(app.els.swipeThresholdSlider, controls.swipeThreshold);
  setText(app.els.swipeThresholdVal, formatFunctionalPxValue(controls.swipeThreshold));
  setActive(app.els.readerEpisodeBoundaryManualBtn, p.readerEpisodeBoundaryMode !== 'scrollBeyond');
  setActive(app.els.readerEpisodeBoundaryAutoBtn, p.readerEpisodeBoundaryMode === 'scrollBeyond');
  setText(app.els.readerEpisodeBoundaryModeStatus, formatReaderEpisodeBoundaryMode(p.readerEpisodeBoundaryMode));
  syncReadControlVisibility(app, controls);
}

export function syncFunctionalInputs(app, p) {
  syncReaderControlInputs(app, p);
  setChecked(app.els.safeAreaEnabledToggle, p.safeAreaEnabled !== false);
  setChecked(app.els.safeClockToggle, p.showClock !== false);
  setChecked(app.els.safeProgressToggle, p.showProgress !== false);
  setChecked(app.els.safeNetworkToggle, p.showNetwork !== false);
  setChecked(app.els.safeRemainingToggle, !!p.safeRemainingShow);
  setValue(app.els.safeClockPos, p.safeClockPos);
  setValue(app.els.safeProgressPos, p.safeProgressPos);
  setValue(app.els.safeNetworkPos, p.safeNetworkPos);
  syncSafeViewportInputs(app, p);
  setValue(app.els.clockFormatSelect, p.clockHour12 ? '12' : '24');
  setChecked(app.els.clockAmpmToggle, !!p.clockAmPm);
  setValue(app.els.timezoneSelect, p.timezone || 'Asia/Seoul');
  setValue(app.els.tzCustomInput, p.timezoneOffset);
  toggleCollapsed(app.els.safeClockPosWrap, p.showClock === false);
  toggleCollapsed(app.els.safeProgressPosWrap, p.showProgress === false);
  toggleCollapsed(app.els.safeNetworkPosWrap, p.showNetwork === false);
  toggleCollapsed(app.els.clockAmpmWrap, !p.clockHour12);
  toggleCollapsed(app.els.tzCustomWrap, p.timezone !== 'custom');

  renderReaderManualDiagnosticsSettingsStatus(app);
}

function syncSafeViewportInputs(app, p) {
  const safeUiPrefs = getEffectiveSafeViewportPrefs(app, p);
  setChecked(app.els.safeViewportAutoToggle, safeUiPrefs.safeViewportAutoFit === true);
  setValue(app.els.safeTopExtraSlider, safeUiPrefs.safeTopInsetExtra);
  setText(app.els.safeTopExtraVal, formatFunctionalPxValue(safeUiPrefs.safeTopInsetExtra));
  setValue(app.els.safeBottomExtraSlider, safeUiPrefs.safeBottomInsetExtra);
  setText(app.els.safeBottomExtraVal, formatFunctionalPxValue(safeUiPrefs.safeBottomInsetExtra));
  renderSafeProfileControls(app, p);
  renderSafeViewportDebug(app);
}

export function syncImageDisplayInputs(app, type) {
  const panel = app.els.settingsPanel;
  if (type !== 'image' || !panel?.querySelector) return;
  const root = panel.querySelector('#image-reader-display-settings');
  if (!root) return;
  const work = panel.dataset.settingsContext === 'reader' && !!imageWorkProfileKey(app);
  const workControls=root.querySelector('[data-image-work-controls]'),previewControls=root.querySelector('[data-image-preview-controls]');
  for(const node of [workControls,previewControls])if(node){node.hidden=!work;node.inert=!work;}
  const workToggle=root.querySelector('#imageWorkProfile');if(workToggle)setChecked(workToggle,work&&hasImageWorkProfile(app));
  const canvas=root.querySelector('[data-image-crop-preview]'),previewKey=work?imageWorkProfileKey(app):'';
  if(canvas&&canvas.dataset.work!==previewKey){canvas.dataset.work=previewKey;canvas.width=1;canvas.height=1;canvas.parentElement.hidden=true;setText(root.querySelector('[data-image-sample-status]'),'');}
  const p = imageDisplayPrefs(app,{work});
  const serverOnly=root.querySelector('[data-image-server-only]');if(serverOnly){serverOnly.hidden=!!(app.api?.isLocal||app.isLocalLibrary);serverOnly.inert=serverOnly.hidden;}
  const manual=root.querySelector('[data-image-manual-crop]');if(manual){manual.hidden=p.imageAutoCrop;manual.inert=manual.hidden;}
  const guide=root.querySelector('[data-image-crop-guide]');
  if(guide){const crop=p.imageCropEnabled&&!p.imageAutoCrop?p:IMAGE_DISPLAY_DEFAULTS;guide.style.inset=[crop.imageCropTop,crop.imageCropRight,crop.imageCropBottom,crop.imageCropLeft].map(v=>`${v}%`).join(' ');}
  for (const input of root.querySelectorAll('[data-image-display-pref]')) {
    const key = input.dataset.imageDisplayPref;
    if (input.type === 'checkbox') setChecked(input,p[key]);
    else {
      setValue(input,p[key]);
      const output = root.querySelector(`[data-image-display-value="${key}"]`);
      if (output) setText(output,`${p[key]}%`);
    }
  }
  const fields = root.querySelector('[data-image-crop-fields]');
  if (fields) { fields.hidden = !p.imageCropEnabled || p.imageAutoCrop; fields.inert = fields.hidden; }
  const fallback = root.querySelector('[data-image-crop-fallback]');
  if (fallback) fallback.hidden = p.imageAutoCrop || !p.imageCropEnabled || globalThis.CSS?.supports?.('object-view-box','inset(1%)') === true;
}

export function bindImageDisplayControls(app, listen, applyPrefs) {
  const panel = app.els.settingsPanel;
  if (!panel?.querySelector) return;
  const root = panel.querySelector('#image-reader-display-settings');
  if (!root) return;
  let pending = false;
  const set = patch => {
    patchImageDisplayPrefs(app,patch,{work:panel.dataset.settingsContext==='reader'});
    pending = true;
  };
  const commit = () => {
    if (!pending) return;
    pending = false;
    applyPrefs?.(app);
  };
  const readInput = input => {
    const key = input?.dataset?.imageDisplayPref;
    if (!Object.hasOwn(IMAGE_DISPLAY_DEFAULTS,key) || syncReaderSettingsScope(app) !== 'image') return null;
    return {key,value:input.type === 'checkbox' ? input.checked : input.tagName==='SELECT' ? input.value : Number(input.value)};
  };
  listen(root,'input',event=>{
    const entry = readInput(event.target);
    if (!entry || event.target.type === 'checkbox' || event.target.tagName==='SELECT') return;
    const {key,value} = entry;
    const output = root.querySelector(`[data-image-display-value="${key}"]`);
    if (output) setText(output,`${value}%`);
    // Color slider preview is paint-only. Crop commits on change to avoid
    // invalidating the virtual reader on every input tick.
    if (key.startsWith('imageCrop')) {
      const guide=root.querySelector('[data-image-crop-guide]');
      const p=normalizeImageDisplayPrefs({...imageDisplayPrefs(app,{work:panel.dataset.settingsContext==='reader'}),[key]:value});
      if(guide&&p.imageCropEnabled)guide.style.inset=[p.imageCropTop,p.imageCropRight,p.imageCropBottom,p.imageCropLeft].map(v=>`${v}%`).join(' ');
      return;
    }
    set({[key]:value});applyImageReaderDisplay(app,{relayout:false});
  });
  listen(root,'change',event=>{
    if(event.target?.id==='imageWorkProfile'){if(panel.dataset.settingsContext==='reader'&&syncReaderSettingsScope(app)==='image'&&setImageWorkProfile(app,event.target.checked)){pending=true;commit();}return;}
    const entry = readInput(event.target);
    if (!entry) return;
    set({[entry.key]:entry.value});commit();
  });
  listen(root,'click',event=>{
    const sample=event.target?.closest?.('[data-image-sample],[data-image-detect]');
    if(sample&&root.contains(sample)){
      if(panel.dataset.settingsContext!=='reader'||syncReaderSettingsScope(app)!=='image')return;
      const canvas=root.querySelector('[data-image-crop-preview]'), status=root.querySelector('[data-image-sample-status]');
      const data=sampleCurrentComicPage(app,canvas);
      if(canvas?.parentElement)canvas.parentElement.hidden=!data;
      if(!data){setText(status,'현재 페이지를 미리 볼 수 없습니다.');return;}
      setText(status,'현재 페이지 미리보기');
      if(sample.hasAttribute('data-image-detect')){
        const crop=detectImageMargins(data.data,data.width,data.height);
        if(!crop){setText(status,'안전하게 감지할 여백이 없습니다.');return;}
        set({...crop,imageCropEnabled:true,imageAutoCrop:false});commit();
      }else syncImageDisplayInputs(app,'image');
      return;
    }
    const button = event.target?.closest?.('[data-image-display-preset]');
    if (!button || !root.contains(button) || syncReaderSettingsScope(app) !== 'image') return;
    const original = {imageInvert:false,imageBrightness:100,imageContrast:100,imageGamma:100,imageSaturation:100,imageSepia:0,imageWarmth:0,imageSharpness:0};
    const presets = {original,night:{...original,imageInvert:true},mono:{...original,imageSaturation:0},reset:IMAGE_DISPLAY_DEFAULTS};
    const name = button.dataset.imageDisplayPreset;
    if (Object.hasOwn(presets,name)) { set(presets[name]);commit(); }
  });
  listen(globalThis,'pagehide',commit);

}
