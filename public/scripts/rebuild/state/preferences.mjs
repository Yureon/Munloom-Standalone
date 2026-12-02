import { defaultShortcuts } from '../features/settings/shortcut-model.mjs';
import { normalizeGamepadPrefs, sharedGamepadBindings, applySharedGamepadBindings } from '../features/settings/gamepad-model.mjs';
import { normalizeKeyboardPresetState } from '../features/settings/keyboard-presets.mjs';
import { normalizeFontFamilyValue, normalizeUiFontFamily } from '../features/settings/font-resources.mjs';
import { normalizeSafeViewportProfiles, normalizeIllustrationWidthPercent } from '../features/settings/functional-runtime.mjs';
import { normalizeCustomCss } from '../features/settings/custom-css-utils.mjs';
import { normalizeSiteLanguage, normalizeSiteCustomLanguages } from '../features/settings/site-language-runtime.mjs';
import { loadLocal } from '../core/storage.mjs';

const PREPROCESS_KEYS = ['removeNoise','chapterSpacing','collapseBreaks','splitDense','dialogueBreak','paragraphOptimize','aggressive'];


const THEME_COLOR_KEYS = ['bg','surface','text','accent','readerBg','readerText'];
const DEFAULT_THEME_COLORS = { bg:'#f1ece3', surface:'#fffaf2', text:'#201a15', accent:'#7a4f2d', readerBg:'#fbf6ed', readerText:'#2a2118' };

const BUILT_IN_THEME_COLOR_MIGRATIONS = Object.freeze({
  graphite:Object.freeze({
    from:Object.freeze({ bg:'#1a1b1e', surface:'#212227', text:'#e8e0d8', accent:'#e0a060', readerBg:'#18191c', readerText:'#e0d8cc' }),
    to:Object.freeze({ bg:'#17191d', surface:'#22252b', text:'#ebe3d9', accent:'#dca05d', readerBg:'#15171a', readerText:'#e1d9ce' })
  }),
  charcoal:Object.freeze({
    from:Object.freeze({ bg:'#141516', surface:'#1e1f20', text:'#eee8df', accent:'#d99552', readerBg:'#101112', readerText:'#ded8cf' }),
    to:Object.freeze({ bg:'#121416', surface:'#1d2023', text:'#eee8df', accent:'#d99552', readerBg:'#0f1113', readerText:'#ded8cf' })
  }),
  'moss-dark':Object.freeze({
    from:Object.freeze({ bg:'#181c17', surface:'#20241d', text:'#e4e2d8', accent:'#d59a5a', readerBg:'#141811', readerText:'#d9d7cc' }),
    to:Object.freeze({ bg:'#151a16', surface:'#20261f', text:'#e5e2d8', accent:'#d29a5d', readerBg:'#121612', readerText:'#dad7cc' })
  })
});

function migrateBuiltInThemeColors(presetId, colors) {
  const migration = BUILT_IN_THEME_COLOR_MIGRATIONS[String(presetId || '')];
  if (!migration || !colors) return colors;
  const exact = THEME_COLOR_KEYS.every(key => String(colors[key] || '').toLowerCase() === migration.from[key].toLowerCase());
  return exact ? { ...migration.to } : colors;
}

function normalizeThemeColorValue(value, fallback) {
  const text = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(text)) return text;
  if (/^#[0-9a-fA-F]{3}$/.test(text)) {
    return '#' + text.slice(1).split('').map(ch => ch + ch).join('');
  }
  return fallback;
}

function normalizeThemeColors(input = null) {
  if (!input || typeof input !== 'object') return null;
  const out = {};
  THEME_COLOR_KEYS.forEach(key => { out[key] = normalizeThemeColorValue(input[key], DEFAULT_THEME_COLORS[key]); });
  return out;
}

function normalizeCustomThemes(input = []) {
  const list = Array.isArray(input) ? input : [];
  const out = [];
  const seen = new Set();
  list.slice(0, 24).forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const id = String(item.id || `custom-theme-${index + 1}`).trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
    if (!id || seen.has(id)) return;
    const colors = normalizeThemeColors(item.colors || item.themeColors || item);
    if (!colors) return;
    seen.add(id);
    out.push({
      id,
      name: String(item.name || '').trim().slice(0, 40) || '\uC774\uB984 \uC5C6\uB294 \uD14C\uB9C8',
      colors,
      updatedAt: Math.max(0, Number(item.updatedAt) || 0)
    });
  });
  return out;
}

function defaultPreprocessOptions() {
  return {
    removeNoise: false,
    chapterSpacing: true,
    collapseBreaks: false,
    splitDense: false,
    dialogueBreak: false,
    paragraphOptimize: false,
    aggressive: false
  };
}

function defaultPreprocessPresets() {
  return [
    { id: 'preset-basic', name: '\uAE30\uBCF8 \uC815\uB9AC', builtIn: true, options: defaultPreprocessOptions(), updatedAt: 0 },
    { id: 'preset-readable', name: '\uAC00\uB3C5\uC131 \uAC15\uD654', builtIn: true, options: { removeNoise:false, chapterSpacing:true, collapseBreaks:true, splitDense:true, dialogueBreak:true, paragraphOptimize:true, aggressive:false }, updatedAt: 0 },
    { id: 'preset-clean', name: '\uAD11\uACE0\u00B7\uACF5\uC9C0 \uC81C\uAC70', builtIn: true, options: { removeNoise:true, chapterSpacing:true, collapseBreaks:true, splitDense:false, dialogueBreak:false, paragraphOptimize:false, aggressive:true }, updatedAt: 0 }
  ];
}

function defaultPreprocessApplyKeys() {
  return PREPROCESS_KEYS.reduce((out, key) => { out[key] = true; return out; }, {});
}

function normalizePreprocessOptions(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  return PREPROCESS_KEYS.reduce((out, key) => { out[key] = !!src[key]; return out; }, {});
}

function normalizePreprocessApplyKeys(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const out = defaultPreprocessApplyKeys();
  PREPROCESS_KEYS.forEach(key => {
    if (Object.prototype.hasOwnProperty.call(src, key)) out[key] = !!src[key];
  });
  if (!PREPROCESS_KEYS.some(key => out[key])) out.chapterSpacing = true;
  return out;
}

function normalizePreprocessPresets(input = []) {
  const defaults = defaultPreprocessPresets();
  const byId = new Map(defaults.map(preset => [preset.id, preset]));
  const list = Array.isArray(input) ? input : [];
  list.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const id = String(item.id || `preset-custom-${index + 1}`).trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
    if (!id) return;
    const existing = byId.get(id);
    const builtIn = !!item.builtIn && !!existing;
    byId.set(id, {
      id,
      name: builtIn ? existing.name : (String(item.name || '').trim().slice(0, 40) || '\uC774\uB984 \uC5C6\uB294 \uD504\uB9AC\uC14B'),
      builtIn,
      options: normalizePreprocessOptions(item.options || item.preprocess || {}),
      updatedAt: Math.max(0, Number(item.updatedAt) || 0)
    });
  });
  return Array.from(byId.values()).slice(0, 24);
}

export const DEFAULT_PREFS = {
  themeMode: 'light',
  siteLanguage: 'auto',
  siteCustomLanguages: [],
  librarySearchHistoryVisible: true,
  uiFontSize: 15,
  uiFontFamily: 'var(--font-ui)',
  readerFontSize: 18,
  lineHeight: 2.1,
  width: 700,
  padH: 28,
  padV: 40,
  brightness: 100,
  readerBg: '#fbf6ed',
  readerText: '#2a2118',
  fontFamily: 'var(--font-rd)',
  fontFamilyShared: 'var(--font-rd)',
  fontFamilyDevice: '',
  animationsMs: 220,
  showClock: true,
  showProgress: true,
  showNetwork: true,
  safeClockPos: 'left',
  safeProgressPos: 'right',
  safeNetworkPos: 'auto',
  safeRemainingShow: false,
  safeAreaEnabled: true,
  safeViewportAutoFit: false,
  safeTopInsetExtra: 0,
  safeBottomInsetExtra: 0,
  safeViewportProfileId: '',
  safeViewportProfiles: [],
  clockHour12: false,
  clockAmPm: false,
  timezone: 'Asia/Seoul',
  timezoneOffset: 540,
  imageReaderControls: {},
  readerReadingMode: 'scroll',
  readerPageCount: 1,
  readerPageAnimationMs: 300,
  readerSinglePageAnimation:'slide',
  readerSpreadPageAnimation:'paper-sweep',
  tapNavEnabled: true,
  tapDirection: 'vertical',
  tapScrollPercent: 90,
  tapAnim: true,
  tapSpeed: 400,
  readerAppearanceGestures: true,
  readerBrightnessGesture: true,
  swipeNav: true,
  swipeThreshold: 50,
  textSelectionMode: false,
  showIllustrations: true,
  readerIllustrationWidthPercent: 100,
  readerEpisodeBoundaryMode: 'manual',
  libraryVirtualRenderer: true,
  preprocess: defaultPreprocessOptions(),
  preprocessPresetId: 'preset-basic',
  preprocessPresetApplyKeys: defaultPreprocessApplyKeys(),
  preprocessPresets: defaultPreprocessPresets(),
  themeColors: null,
  themePresetId: 'paper',
  themeCustomThemes: [],
  readerCache: true,
  customCssShared: '',
  customCssDevice: '',
  shortcuts: defaultShortcuts(),
  keyboardPresetId: '1',
  keyboardPresets: null,
  gamepad: normalizeGamepadPrefs(),
  gamepadBindings: sharedGamepadBindings()
};

export function mergePrefs(base, patch) {
  const incoming = patch || {};
  const next = { ...base, ...incoming };
  delete next.readerEpisodeBoundaryOpening;
  delete next.readerEpisodeBoundaryCooldownUntil;
  next.preprocess = normalizePreprocessOptions({ ...base.preprocess, ...(incoming.preprocess || {}) });
  next.preprocessPresets = normalizePreprocessPresets(incoming.preprocessPresets || base.preprocessPresets);
  next.preprocessPresetApplyKeys = normalizePreprocessApplyKeys(incoming.preprocessPresetApplyKeys || base.preprocessPresetApplyKeys);
  const presetId = String(incoming.preprocessPresetId || base.preprocessPresetId || '').trim();
  next.preprocessPresetId = next.preprocessPresets.some(preset => preset.id === presetId) ? presetId : (next.preprocessPresets[0]?.id || 'preset-basic');
  const sharedFont = normalizeFontFamilyValue(incoming.fontFamilyShared || incoming.fontFamily || base.fontFamilyShared || base.fontFamily, 'var(--font-rd)');
  next.fontFamily = sharedFont;
  next.fontFamilyShared = sharedFont;
  next.uiFontFamily = normalizeUiFontFamily(incoming.uiFontFamily ?? base.uiFontFamily);
  next.fontFamilyDevice = normalizeFontFamilyValue(incoming.fontFamilyDevice || base.fontFamilyDevice || '', '');
  Object.assign(next,normalizeKeyboardPresetState({shortcuts:incoming.shortcuts ?? base.shortcuts,keyboardPresetId:incoming.keyboardPresetId??base.keyboardPresetId,keyboardPresets:incoming.keyboardPresets??base.keyboardPresets}));
  next.gamepadBindings=sharedGamepadBindings(incoming.gamepadBindings ?? (incoming.gamepad ? incoming.gamepad : base.gamepadBindings ?? base.gamepad));
  next.gamepad=applySharedGamepadBindings(incoming.gamepad ?? base.gamepad,next.gamepadBindings);
  const boundaryMode = String(incoming.readerEpisodeBoundaryMode ?? base.readerEpisodeBoundaryMode ?? 'manual');
  next.readerEpisodeBoundaryMode = (boundaryMode === 'scrollBeyond' || boundaryMode === 'scroll-beyond' || boundaryMode === 'scroll') ? 'scrollBeyond' : 'manual';
  next.showIllustrations = (incoming.showIllustrations ?? base.showIllustrations) !== false;
  next.readerIllustrationWidthPercent=normalizeIllustrationWidthPercent(incoming.readerIllustrationWidthPercent ?? base.readerIllustrationWidthPercent);
  delete next.libraryDndHoverOpenDelay;
  next.libraryVirtualRenderer = !!(incoming.libraryVirtualRenderer ?? base.libraryVirtualRenderer ?? false);
  next.themeColors = normalizeThemeColors(incoming.themeColors || base.themeColors) || null;
  next.themeCustomThemes = normalizeCustomThemes(incoming.themeCustomThemes || base.themeCustomThemes || []);
  next.safeViewportProfiles = normalizeSafeViewportProfiles(incoming.safeViewportProfiles || base.safeViewportProfiles || []);
  const safeProfileId = String(incoming.safeViewportProfileId || base.safeViewportProfileId || '').trim();
  next.safeViewportProfileId = next.safeViewportProfiles.some(profile => profile.id === safeProfileId) ? safeProfileId : '';
  next.customCssShared = normalizeCustomCss(incoming.customCssShared ?? base.customCssShared ?? '');
  next.customCssDevice = normalizeCustomCss(incoming.customCssDevice ?? base.customCssDevice ?? '');
  next.siteCustomLanguages = normalizeSiteCustomLanguages(incoming.siteCustomLanguages || base.siteCustomLanguages || []);
  next.siteLanguage = normalizeSiteLanguage(incoming.siteLanguage ?? base.siteLanguage ?? 'auto');
  const themePresetId = String(incoming.themePresetId || base.themePresetId || '').trim();
  next.themePresetId = themePresetId || (next.themeColors ? 'custom-current' : 'paper');
  next.themeColors = migrateBuiltInThemeColors(next.themePresetId, next.themeColors);
  if (next.themeColors) {
    // Theme colors provide defaults, but Reader background/text can be customized
    // independently and must survive reloads.
    if (!Object.prototype.hasOwnProperty.call(incoming, 'readerBg')) next.readerBg = next.themeColors.readerBg;
    if (!Object.prototype.hasOwnProperty.call(incoming, 'readerText')) next.readerText = next.themeColors.readerText;
  }
  return next;
}

export function createPreferenceState() {
  return { prefs:mergePrefs(DEFAULT_PREFS, loadLocal('prefs', {})), defaults:DEFAULT_PREFS, siteLanguages:[], siteLanguagesLoaded:false };
}
