import { readerAppearancePrefs, patchReaderAppearance } from '../reader/control-prefs.mjs';
import { settingsReaderType } from './reader-settings-scope.mjs';
import { clamp, createEl } from '../../core/utils.mjs';
import { displayFontName, isDeviceFontOverrideActive, resolveActiveFontFamily, resolveSharedFontFamily, fontCssFamily } from './font-resources.mjs';
import { syncUiFontInputs } from './ui-fonts.mjs';
import { syncFunctionalInputs } from './controls.mjs';
import { flushSharedPreferenceChanges } from '../sync/preference-change-sync.mjs';
import { applyRuntimePrefs, applyThemeColors } from './appearance-runtime.mjs';
import { isPreferenceShared } from '../sync/settings-sync-toggle.mjs';
import {setActive,setChecked,setPressed,setText,setValue} from './control-dom-utils.mjs';
import {setSiteLanguageAttribute} from './site-language-runtime.mjs';
import { refreshSettingSharingStatus } from './sharing-status.mjs';

export { applyThemeColors } from './appearance-runtime.mjs';
export const APPEARANCE_SHARED_PERSIST_PASS = 'v753-appearance-shared-persist-pass';

export function applyPrefs(app) {
  applyRuntimePrefs(app);
  const p = app.state.prefs;
  syncSettingInputs(app);
  syncFunctionalInputs(app, p);
  syncViewerPreview(app, p);
}

export function syncSettingInputs(app) {
  refreshSettingSharingStatus(app);
  const p = {...app.state.prefs,...readerAppearancePrefs(app,settingsReaderType(app))};
  syncUiFontInputs(app);
  const pairs = [
    ['uiFsVal', `${p.uiFontSize}px`], ['uiFsSlider', p.uiFontSize], ['animVal', `${p.animationsMs}ms`], ['animRange', p.animationsMs],
    ['fsVal', `${p.readerFontSize}px`], ['lhValue', Number(p.lineHeight).toFixed(1)], ['lhSlider', clamp(p.lineHeight, 1.2, 3.5)], ['lwValue', formatReaderWidthValue(p.width)], ['lwSlider', sliderReaderWidthValue(p.width)],
    ['padHVal', `${p.padH}px`], ['padHSlider', p.padH], ['padVVal', `${p.padV}px`], ['padVSlider', p.padV], ['brightnessVal', `${p.brightness}%`], ['brightnessRange', p.brightness],
    ['customBg', p.readerBg], ['customText', p.readerText], ['currentFontName', `${displayFontName(resolveActiveFontFamily(p))}${isDeviceFontOverrideActive(p) ? ' · 이 기기' : ''}`]
  ];
  pairs.forEach(([key, value]) => {
    const el = app.els[key];
    if (!el) return;
    if ('value' in el) setValue(el, value);
    else setText(el, value);
  });
  // Keep the native slider's accessible value in sync with the same visible output.
  for (const [rangeKey, valueKey] of [['uiFsSlider','uiFsVal'],['animRange','animVal'],['lhSlider','lhValue'],['lwSlider','lwValue'],['padHSlider','padHVal'],['padVSlider','padVVal'],['brightnessRange','brightnessVal']]) {
    const range=app.els[rangeKey], output=app.els[valueKey];
    if (!range || !output) continue;
    if (output.id && range.getAttribute('aria-describedby') !== output.id) range.setAttribute('aria-describedby',output.id);
    setSiteLanguageAttribute(range,'aria-valuetext',String('value' in output ? output.value : output.textContent));
  }
  setChecked(app.els.librarySearchHistoryToggle, p.librarySearchHistoryVisible !== false);
  setText(app.els.fontActiveName, displayFontName(resolveActiveFontFamily(p)));
  setText(app.els.fontActiveScope, app.isLocalLibrary ? '이 브라우저' : isDeviceFontOverrideActive(p) ? '이 기기 전용' : isPreferenceShared('fontFamilyShared') ? '내 계정 기본' : '이 기기 기본');
  const deviceOverride = isDeviceFontOverrideActive(p);
  if (app.els.clearDeviceFontBtn && app.els.clearDeviceFontBtn.disabled !== !deviceOverride) app.els.clearDeviceFontBtn.disabled = !deviceOverride;
  const scope = app.isLocalLibrary ? 'local' : deviceOverride ? 'device' : 'shared';
  if (app.els.fontModalBtn && app.els.fontModalBtn.dataset.fontScope !== scope) app.els.fontModalBtn.dataset.fontScope = scope;
  setSiteLanguageAttribute(app.els.fontModalBtn, 'title', app.isLocalLibrary ? '이 브라우저에 저장된 글꼴을 사용합니다.' : deviceOverride
    ? `내 계정 기본 글꼴: ${displayFontName(resolveSharedFontFamily(p))}`
    : '내 계정 기본 글꼴을 사용 중입니다.');
  syncReaderPresetButtons(p);
  syncAppearancePresetButtons(p);
  const checks = {
    preOptRemoveNoise: p.preprocess.removeNoise,
    preOptChapterSpacing: p.preprocess.chapterSpacing,
    preOptCollapseBreaks: p.preprocess.collapseBreaks,
    preOptSplitDense: p.preprocess.splitDense,
    preOptDialogueBreak: p.preprocess.dialogueBreak,
    preOptParagraphOptimize: p.preprocess.paragraphOptimize,
    preOptAggressive: p.preprocess.aggressive
  };
  Object.entries(checks).forEach(([k, v]) => setChecked(app.els[k], v));
  if (app?.lazyFeatures?.isLoaded?.('settings') && app.els?.preprocessSummary) {
    import('./preprocess.mjs').then(module => module.updatePreprocessSummary?.(app)).catch(() => {});
  }
}

export function bindAppearanceControls(app, { on } = {}) {
  const listen = typeof on === 'function'
    ? on
    : (target, type, handler, options) => target?.addEventListener(type, handler, options);
  // High-frequency slider input updates preference values immediately but
  // reconciles the entire settings/reader DOM at most once per animation frame.
  // A change/pagehide flush preserves the existing persistence and sync contract.
  let pendingAppearanceFrame = 0;
  const raf = globalThis.requestAnimationFrame?.bind(globalThis);
  const cancelRaf = globalThis.cancelAnimationFrame?.bind(globalThis);
  const flushAppearance = () => {
    if (pendingAppearanceFrame) cancelRaf?.(pendingAppearanceFrame);
    pendingAppearanceFrame = 0;
    applyPrefs(app);
  };
  const set = (patch, options = {}) => {
    patchReaderAppearance(app,patch,settingsReaderType(app));
    if (options.defer === true && raf) {
      if (!pendingAppearanceFrame) pendingAppearanceFrame = raf(() => { pendingAppearanceFrame = 0; applyPrefs(app); });
    } else flushAppearance();
    if (options.immediate === true) void flushSharedPreferenceChanges(app);
  };
  const prefs = () => ({...app.state.prefs,...readerAppearancePrefs(app,settingsReaderType(app))});
  listen(app.els.themeToggleBtn, 'click', () => {
    app.els.openThemeEditorBtn?.click?.();
    if (!app.els.openThemeEditorBtn && typeof app.openLayer === 'function') app.openLayer('themeEditorOverlay');
  });
  listen(app.els.uiFsMinus, 'click', () => set({ uiFontSize: clamp(prefs().uiFontSize - 1, 12, 22) }, { immediate:true }));
  listen(app.els.uiFsPlus, 'click', () => set({ uiFontSize: clamp(prefs().uiFontSize + 1, 12, 22) }, { immediate:true }));
  listen(app.els.uiFsSlider, 'input', ev => set({ uiFontSize: clamp(ev.target.value, 12, 22) }, { defer:true }));
  listen(app.els.animRange, 'input', ev => set({ animationsMs: Math.round(clamp(ev.target.value, 0, 600) / 50) * 50 }, { defer:true }));
  document.querySelectorAll('button[data-ui-animation-ms]').forEach(button => {
    listen(button,'click',()=>set({animationsMs:Math.round(clamp(button.dataset.uiAnimationMs,0,600)/50)*50},{immediate:true}));
  });
  document.querySelectorAll('button[data-pad-h][data-pad-v]').forEach(button => {
    listen(button,'click',()=>set({padH:clamp(button.dataset.padH,0,120),padV:clamp(button.dataset.padV,0,160)},{immediate:true}));
  });
  listen(app.els.librarySearchHistoryToggle, 'change', ev => {
    const visible = !!ev.target.checked;
    set({ librarySearchHistoryVisible: visible }, { immediate:true });
    document.dispatchEvent(new CustomEvent('txt-reader:library-search-history-visibility', { detail:{ visible } }));
  });
  listen(app.els.uiFsSlider, 'change', () => { flushAppearance(); void flushSharedPreferenceChanges(app); });
  listen(app.els.animRange, 'change', () => { flushAppearance(); void flushSharedPreferenceChanges(app); });
  [app.els.lhSlider, app.els.lwSlider, app.els.padHSlider, app.els.padVSlider, app.els.brightnessRange, app.els.viewerPreviewBrightness, app.els.customBg, app.els.customText]
    .forEach(control => listen(control, 'change', () => { flushAppearance(); void flushSharedPreferenceChanges(app); }));
  listen(globalThis, 'pagehide', () => { if (pendingAppearanceFrame) flushAppearance(); });
  listen(app.els.fsMinus, 'click', () => set({ readerFontSize: clamp(prefs().readerFontSize - 1, 10, 40) }, { immediate:true }));
  listen(app.els.fsPlus, 'click', () => set({ readerFontSize: clamp(prefs().readerFontSize + 1, 10, 40) }, { immediate:true }));
  listen(app.els.lhSlider, 'input', ev => set({ lineHeight: clamp(ev.target.value, 1.2, 3.5) }, { defer:true }));
  listen(app.els.lwSlider, 'input', ev => set({ width: clamp(ev.target.value, 320, 1400) }, { defer:true }));
  document.querySelectorAll('button[data-lh]').forEach(button => {
    listen(button, 'click', () => set({ lineHeight: clamp(button.dataset.lh, 1.2, 3.5) }, { immediate:true }));
  });
  document.querySelectorAll('button[data-lw]').forEach(button => {
    listen(button, 'click', () => {
      const value = Number(button.dataset.lw);
      set({ width: value >= 9999 ? 9999 : clamp(value, 320, 1400) }, { immediate:true });
    });
  });
  listen(app.els.padHSlider, 'input', ev => set({ padH: clamp(ev.target.value, 0, 120) }, { defer:true }));
  listen(app.els.padVSlider, 'input', ev => set({ padV: clamp(ev.target.value, 0, 160) }, { defer:true }));
  listen(app.els.brightnessRange, 'input', ev => set({ brightness: clamp(ev.target.value, 50, 130) }, { defer:true }));
  listen(app.els.customBg, 'input', ev => set({ readerBg: ev.target.value }, { defer:true }));
  listen(app.els.customText, 'input', ev => set({ readerText: ev.target.value }, { defer:true }));
  listen(app.els.viewerPreviewSizeDown, 'click', () => set({ readerFontSize: clamp(prefs().readerFontSize - 1, 10, 40) }, { immediate:true }));
  listen(app.els.viewerPreviewSizeUp, 'click', () => set({ readerFontSize: clamp(prefs().readerFontSize + 1, 10, 40) }, { immediate:true }));
  listen(app.els.viewerPreviewBrightness, 'input', ev => set({ brightness: clamp(ev.target.value, 50, 130) }, { defer:true }));
  document.querySelectorAll('[data-preview-bg]').forEach(button => {
    listen(button, 'click', () => set({ readerBg: button.dataset.previewBg || prefs().readerBg }, { immediate:true }));
  });
  document.querySelectorAll('[data-preview-text]').forEach(button => {
    listen(button, 'click', () => set({ readerText: button.dataset.previewText || prefs().readerText }, { immediate:true }));
  });

  renderSwatches(app.els.bgSwatches, ['#faf7f2','#f5f4f0','#f4f3ea','#18191c','#151812','#111111'], color => set({ readerBg: color }, { immediate:true }), { kind:'bg', label:'배경색' });
  renderSwatches(app.els.textSwatches, ['#2a2118','#202120','#24251f','#d8d5cf','#d9d7cc','#eeeeea'], color => set({ readerText: color }, { immediate:true }), { kind:'text', label:'글자색' });
  syncViewerPreview(app, prefs());
}


function formatReaderWidthValue(width) {
  const value = Number(width) || 700;
  return value >= 9999 ? '화면 맞춤' : `${Math.round(clamp(value, 320, 1400))}px`;
}

function sliderReaderWidthValue(width) {
  const value = Number(width) || 700;
  return value >= 9999 ? 1400 : clamp(value, 320, 1400);
}

function syncReaderPresetButtons(prefs = {}) {
  const lineHeight = Number(prefs.lineHeight) || 2.1;
  const width = Number(prefs.width) || 680;
  syncPresetButtonGroup('button[data-lh]', lineHeight, 0.05);
  syncPresetButtonGroup('button[data-lw]', width, 8, value => value >= 9999 && width >= 9999);
}

function syncAppearancePresetButtons(prefs = {}) {
  const select=(button,matched)=>{setActive(button,matched);setPressed(button,matched);};
  document.querySelectorAll('button[data-ui-animation-ms]').forEach(button=>select(button,Number(button.dataset.uiAnimationMs)===Number(prefs.animationsMs)));
  document.querySelectorAll('button[data-pad-h][data-pad-v]').forEach(button=>select(button,Number(button.dataset.padH)===Number(prefs.padH)&&Number(button.dataset.padV)===Number(prefs.padV)));
}

function syncPresetButtonGroup(selector, currentValue, tolerance = 0.01, specialMatcher = null) {
  document.querySelectorAll(selector).forEach(button => {
    const value = Number(button.dataset.lh ?? button.dataset.lw);
    const matched = typeof specialMatcher === 'function' && specialMatcher(value)
      ? true
      : Math.abs(value - currentValue) <= tolerance;
    setActive(button,matched);
    setPressed(button,matched);
  });
}

export const READER_SWATCH_ACCESSIBILITY_PASS = 'v765-reader-swatch-accessibility-pass';

function renderSwatches(box, colors, onPick, options = {}) {
  if (!box) return;
  box.innerHTML = '';
  const kind = options.kind === 'text' ? 'text' : 'bg';
  const label = String(options.label || (kind === 'text' ? '글자색' : '배경색'));
  colors.forEach(color => {
    const button = createEl('button', { class:'swatch', type:'button', title:`${label} ${color}`, style:`background:${color}`, onclick:() => onPick(color) });
    button.dataset.readerSwatch = kind;
    button.dataset.swatchColor = color;
    button.dataset.readerSwatchAccessibilityPass = READER_SWATCH_ACCESSIBILITY_PASS;
    button.setAttribute('aria-label', `${label} ${color}`);
    button.setAttribute('aria-pressed', 'false');
    box.append(button);
  });
}


export function syncViewerPreview(app, prefs = {}) {
  const content = app?.els?.viewerPreviewContent;
  const stats = app?.els?.viewerPreviewStats;
  if (!content && !stats) return;
  const fontSize = Math.round(clamp(prefs.readerFontSize, 10, 40));
  const lineHeight = Number(clamp(prefs.lineHeight, 1.2, 3.5)).toFixed(1);
  const width = Number(prefs.width) >= 9999 ? 9999 : Math.round(clamp(prefs.width, 320, 1400));
  const brightness = Math.round(clamp(prefs.brightness, 50, 130));
  const padH = Math.round(clamp(prefs.padH, 0, 120));
  const padV = Math.round(clamp(prefs.padV, 0, 160));
  if (content) {
    content.style.setProperty('--viewer-preview-size', `${fontSize}px`);
    content.style.setProperty('--viewer-preview-line-height', lineHeight);
    content.style.setProperty('--viewer-preview-width', width >= 9999 ? '100%' : `${Math.min(width, 700)}px`);
    content.style.setProperty('--viewer-preview-pad-h', `clamp(6px, ${padH}px, 56px)`);
    content.style.setProperty('--viewer-preview-pad-v', `clamp(6px, ${padV}px, 64px)`);
    content.style.setProperty('--viewer-preview-font', fontCssFamily(resolveActiveFontFamily(prefs)));
    content.style.setProperty('--viewer-preview-text', prefs.readerText || 'var(--reader-text)');
    content.style.background = prefs.readerBg || 'var(--reader-bg)';
    content.style.filter = `brightness(${brightness}%)`;
  }
  if (stats) {
    const labels=[`${fontSize}px`,`줄 ${lineHeight}`,width >= 9999 ? '화면 맞춤' : `${width}px`,`밝기 ${brightness}%`];
    // Preserve these four nodes while updating their translated text. Rebuild
    // only when a new or replaced settings panel has no usable stat elements.
    if (stats.childNodes.length !== labels.length || stats.children.length !== labels.length || !Array.from(stats.children).every(node=>node.classList.contains('viewer-preview-stat'))) {
      stats.replaceChildren(...labels.map(()=>createEl('span',{class:'viewer-preview-stat'})));
    }
    labels.forEach((text,index)=>setText(stats.children[index],text));
  }
  setValue(app?.els?.viewerPreviewBrightness,brightness);
  document.querySelectorAll('[data-preview-bg]').forEach(button => {
    const active = normalizeHex(button.dataset.previewBg) === normalizeHex(prefs.readerBg);
    setActive(button,active);
    setPressed(button,active);
  });
  document.querySelectorAll('[data-preview-text]').forEach(button => {
    const active = normalizeHex(button.dataset.previewText) === normalizeHex(prefs.readerText);
    setActive(button,active);
    setPressed(button,active);
  });
  document.querySelectorAll('[data-reader-swatch="bg"]').forEach(button => {
    const active = normalizeHex(button.dataset.swatchColor) === normalizeHex(prefs.readerBg);
    setActive(button,active);
    setPressed(button,active);
  });
  document.querySelectorAll('[data-reader-swatch="text"]').forEach(button => {
    const active = normalizeHex(button.dataset.swatchColor) === normalizeHex(prefs.readerText);
    setActive(button,active);
    setPressed(button,active);
  });
}

function normalizeHex(value) {
  return String(value || '').trim().toLowerCase();
}
