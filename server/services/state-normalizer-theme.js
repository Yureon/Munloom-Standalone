const { ensurePlainObject, isSafeRecordKey } = require('./state-normalizer-core');
const { normalizeGamepadPrefs } = require('./hardware-preferences');
const { normalizeCustomCss: sanitizeCustomCss, MAX_CUSTOM_CSS_CHARS } = require('./custom-css-sanitizer');

function sanitizeFontFamilyValue(value, fallback) {
  const raw = String(value == null ? '' : value).trim().slice(0, 160);
  if (!raw) return typeof fallback === 'undefined' ? '' : fallback;
  if (/^var\(--font-[a-z0-9_-]+\)$/i.test(raw)) return raw;
  if (/^['"][^\n\r'"]{1,140}['"]$/.test(raw)) return raw;
  if (/^[a-zA-Z0-9가-힣 _.,()\-]{1,140}$/.test(raw)) return JSON.stringify(raw);
  return typeof fallback === 'undefined' ? '' : fallback;
}

const CSS_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([^\n\r]+\)|hsla?\([^\n\r]+\)|[a-zA-Z]{3,30})$/;
const SHARING_POLICY=require('../resources/settings-sharing-policy.json');
const SHARED_PREF_KEYS=new Set([...SHARING_POLICY.common,...Object.values(SHARING_POLICY.scopes).flat()]);
const ALL_PREF_KEYS=new Set([...SHARED_PREF_KEYS,...SHARING_POLICY.deviceOnly]);
const THEME_COLOR_KEYS = ['bg','surface','text','accent','readerBg','readerText'];
const DEFAULT_THEME_COLORS = { bg:'#f0ece4', surface:'#fffaf4', text:'#1f1b17', accent:'#6f6258', readerBg:'#fbf7f0', readerText:'#26211d' };

function normalizeThemeColorValue(value, fallback) {
  const text = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(text)) return text;
  if (/^#[0-9a-fA-F]{3}$/.test(text)) return '#' + text.slice(1).split('').map((ch) => ch + ch).join('');
  return fallback;
}

function normalizeThemeColors(input) {
  if (!ensurePlainObject(input)) return null;
  const out = {};
  THEME_COLOR_KEYS.forEach((key) => { out[key] = normalizeThemeColorValue(input[key], DEFAULT_THEME_COLORS[key]); });
  return out;
}

function normalizeCustomThemes(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  input.slice(0, 24).forEach((item, index) => {
    if (!ensurePlainObject(item)) return;
    const id = String(item.id || ('custom-theme-' + (index + 1))).trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
    if (!id || seen.has(id)) return;
    const colors = normalizeThemeColors(item.colors || item.themeColors || item);
    if (!colors) return;
    seen.add(id);
    out.push({
      id,
      name: String(item.name || '').trim().slice(0, 40) || '이름 없는 테마',
      colors,
      updatedAt: Math.max(0, Number(item.updatedAt) || 0)
    });
  });
  return out;
}

const PREPROCESS_KEYS = ['removeNoise','chapterSpacing','collapseBreaks','splitDense','dialogueBreak','paragraphOptimize','aggressive'];

function normalizePreprocessOptions(input) {
  if (!ensurePlainObject(input)) input = {};
  const out = {};
  PREPROCESS_KEYS.forEach((key) => { out[key] = !!input[key]; });
  return out;
}

function normalizePreprocessApplyKeys(input) {
  if (!ensurePlainObject(input)) input = {};
  const out = {};
  PREPROCESS_KEYS.forEach((key) => {
    out[key] = Object.prototype.hasOwnProperty.call(input, key) ? !!input[key] : true;
  });
  if (!PREPROCESS_KEYS.some((key) => out[key])) out.chapterSpacing = true;
  return out;
}

function normalizePreprocessPresets(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  input.slice(0, 24).forEach((item, index) => {
    if (!ensurePlainObject(item)) return;
    const rawId = String(item.id || ('preset-custom-' + (index + 1))).trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
    if (!rawId || seen.has(rawId)) return;
    seen.add(rawId);
    const name = String(item.name || '').trim().slice(0, 40) || '이름 없는 프리셋';
    out.push({
      id: rawId,
      name,
      builtIn: !!item.builtIn,
      options: normalizePreprocessOptions(item.options || item.preprocess || {}),
      updatedAt: Math.max(0, Number(item.updatedAt) || 0)
    });
  });
  return out;
}

function normalizeSafeViewportProfiles(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  input.slice(0, 16).forEach((item, index) => {
    if (!ensurePlainObject(item)) return;
    const id = String(item.id || ('safe-profile-' + (index + 1))).trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push({
      id,
      name: String(item.name || '').trim().slice(0, 40) || '이름 없는 보정값',
      contextKey: String(item.contextKey || '').trim().slice(0, 180),
      contextLabel: String(item.contextLabel || '').trim().slice(0, 120),
      uaKey: String(item.uaKey || '').trim().slice(0, 80),
      displayMode: String(item.displayMode || '').trim().slice(0, 40),
      isBrowserFullscreen: !!item.isBrowserFullscreen,
      isStandalone: !!item.isStandalone,
      safeViewportAutoFit: !!item.safeViewportAutoFit,
      safeTopInsetExtra: Math.max(-12, Math.min(180, Math.round(Number(item.safeTopInsetExtra) || 0))),
      safeBottomInsetExtra: Math.max(-12, Math.min(240, Math.round(Number(item.safeBottomInsetExtra) || 0))),
      updatedAt: Math.max(0, Number(item.updatedAt) || 0)
    });
  });
  return out;
}


function normalizeSiteLanguageValue(value) {
  const raw = String(value || 'auto').trim().toLowerCase();
  if (raw === 'system' || raw === 'browser') return 'auto';
  if (raw === 'ko' || raw === 'kr' || raw === 'korean') return 'ko';
  if (raw === 'en' || raw === 'english') return 'en';
  const custom = raw.match(/^(custom|site):([a-z0-9_-]{1,32})$/);
  if (custom) return `${custom[1]}:${custom[2]}`;
  return 'auto';
}

function normalizeSiteLanguageMap(input) {
  const out = {};
  if (!ensurePlainObject(input)) return out;
  Object.keys(input).slice(0, 600).forEach((rawKey) => {
    const key = String(rawKey || '').trim().replace(/\s+/g, ' ').slice(0, 260);
    const value = String(input[rawKey] == null ? '' : input[rawKey]).trim().replace(/\r\n/g, '\n').slice(0, 800);
    if (isSafeRecordKey(key) && value) out[key] = value;
  });
  return out;
}

function normalizeSiteCustomLanguages(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  input.slice(0, 12).forEach((item, index) => {
    if (!ensurePlainObject(item)) return;
    const id = String(item.id || item.code || ('custom-' + (index + 1))).trim().toLowerCase().replace(/^custom:/, '').replace(/^site:/, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
    if (!id || seen.has(id)) return;
    const map = normalizeSiteLanguageMap(item.map || item.translations || item.entries || {});
    if (!Object.keys(map).length) return;
    seen.add(id);
    out.push({
      id,
      name: String(item.name || item.label || id).trim().slice(0, 40) || id,
      map,
      updatedAt: Math.max(0, Number(item.updatedAt) || 0)
    });
  });
  return out;
}

function normalizeDevicePrefs(input) {
  if (!ensurePlainObject(input)) return {};
  const out=normalizePreferenceValues(input);
  for(const [key,value] of Object.entries(input)) {
    if(!ALL_PREF_KEYS.has(key))continue;
    if(key==='gamepad')out[key]=normalizeGamepadPrefs(value);
    else if(key==='imageReaderControls'){
      const modeKeys=['readerReadingMode','readerPageCount','readerPageAnimationMs','readerSinglePageAnimation','readerSpreadPageAnimation'];
      const booleanKeys=['tapNavEnabled','tapAnim','swipeNav','readerBrightnessGesture'];
      const ranges={tapScrollPercent:[30,100],tapSpeed:[100,800],swipeThreshold:[24,100]};
      const controls=ensurePlainObject(value)?value:{};
      const normalized=normalizePreferenceValues(Object.fromEntries(modeKeys.filter(name=>Object.hasOwn(controls,name)).map(name=>[name,controls[name]])));
      for(const name of booleanKeys)if(typeof controls[name]==='boolean')normalized[name]=controls[name];
      for(const [name,[min,max]] of Object.entries(ranges)){
        if(Number.isFinite(controls[name]))normalized[name]=Math.max(min,Math.min(max,controls[name]));
      }
      if(['vertical','horizontal'].includes(controls.tapDirection))normalized.tapDirection=controls.tapDirection;
      for(const name of ['imageInvert','imageCropEnabled','imageAutoCrop','imageRememberZoom','imageAdaptive','imageSplit','imageInlineZoom'])if(typeof controls[name]==='boolean')normalized[name]=controls[name];
      const imageRanges={imageBrightness:[50,150],imageContrast:[50,200],imageGamma:[50,200],imageSaturation:[0,200],imageSepia:[0,100],imageWarmth:[-100,100],imageSharpness:[0,100],imageCropTop:[0,40],imageCropRight:[0,40],imageCropBottom:[0,40],imageCropLeft:[0,40]};
      for(const [name,[min,max]] of Object.entries(imageRanges))if(Number.isFinite(controls[name]))normalized[name]=Math.max(min,Math.min(max,Math.round(controls[name])));
      const normalizeImageProfile = profile => {
        const result={};
        for(const name of ['imageInvert','imageCropEnabled','imageAutoCrop','imageRememberZoom','imageAdaptive','imageSplit','imageInlineZoom'])if(typeof profile[name]==='boolean')result[name]=profile[name];
        for(const [name,[min,max]] of Object.entries(imageRanges))if(Number.isFinite(profile[name]))result[name]=Math.max(min,Math.min(max,Math.round(profile[name])));
        if(['default','screen','native'].includes(profile.imageFit))result.imageFit=profile.imageFit;
        if(['ltr','rtl'].includes(profile.imageDirection))result.imageDirection=profile.imageDirection;
        return result;
      };
      Object.assign(normalized,normalizeImageProfile(controls));
      if(ensurePlainObject(controls.imageAppearance)){
        const appearance=controls.imageAppearance,out={};
        for(const [name,[min,max]] of Object.entries({width:[320,1400],padH:[0,120],padV:[0,160],brightness:[50,130],readerIllustrationWidthPercent:[25,100]})){
          if(Number.isFinite(appearance[name]))out[name]=name==='width'&&appearance[name]>=9999?9999:Math.max(min,Math.min(max,name==='readerIllustrationWidthPercent'?Math.round(appearance[name]/5)*5:appearance[name]));
        }
        if(typeof appearance.readerBg==='string'&&appearance.readerBg.length<=120&&/^(#[0-9a-f]{3,8}|rgba?\([0-9.,% +\-\/]+\)|hsla?\([0-9.,% +\-\/]+\)|[a-z]{3,30})$/i.test(appearance.readerBg))out.readerBg=appearance.readerBg;
        normalized.imageAppearance=out;
      }
      if(Array.isArray(controls.imageWorkProfiles)){
        const seen=new Set(),profiles=[];
        for(const entry of controls.imageWorkProfiles.slice(-32).reverse()){
          if(!Array.isArray(entry)||typeof entry[0]!=='string'||! /^(?:local|server):[^\u0000-\u001f]{1,200}$/.test(entry[0])||seen.has(entry[0])||!ensurePlainObject(entry[1]))continue;
          seen.add(entry[0]);profiles.push([entry[0],normalizeImageProfile(entry[1])]);
        }
        normalized.imageWorkProfiles=profiles.reverse();
      }
      out[key]=normalized;
    }
    else if(key==='readerIllustrationWidthPercent'){const n=Number(value ?? 100);out[key]=Number.isFinite(n)?Math.max(25,Math.min(100,Math.round(n/5)*5)):100;}
    else if(key==='customCssDevice')out[key]=sanitizeCustomCss(String(value||'').slice(0,MAX_CUSTOM_CSS_CHARS));
    else if(key==='fontFamilyDevice')out[key]=sanitizeFontFamilyValue(value,'');
    else if(['readerAppearanceGestures','readerBrightnessGesture'].includes(key))out[key]=!!value;
    else if(['settingsMainTab','viewerSubTab','funcSubTab','searchByFilename'].includes(key)){
      if(key==='searchByFilename')out[key]=!!value;
      else if(typeof value==='string')out[key]=value.trim().slice(0,80);
    }
  }
  return out;
}

function normalizeViewerPrefs(input) {
  return Object.fromEntries(Object.entries(normalizePreferenceValues(input)).filter(([key])=>SHARED_PREF_KEYS.has(key)));
}

function normalizePreferenceValues(input) {
  if (!ensurePlainObject(input)) return {};
  const out = {};
  Object.keys(input).forEach((key) => {
    if (!ALL_PREF_KEYS.has(key) || ['gamepad','readerIllustrationWidthPercent','customCssDevice','fontFamilyDevice','settingsMainTab','viewerSubTab','funcSubTab'].includes(key)) return;
    const value = input[key];
    if (key === 'gamepadBindings') {
      const sanitized=normalizeGamepadPrefs(value);
      out[key]={mappings:sanitized.mappings,libraryMappings:sanitized.libraryMappings,deviceProfiles:sanitized.deviceProfiles};
      return;
    }
    if (key === 'uiFontFamily') {
      const font = sanitizeFontFamilyValue(value, 'var(--font-ui)');
      out[key] = /^['"]/.test(font) || ['var(--font-ui)','var(--font-rd)','var(--font-noto-sans)','var(--font-nanum-m)','var(--font-nanum-g)','var(--font-nanum-bg)','var(--font-ibm)','var(--font-coding)'].includes(font) ? font : 'var(--font-ui)';
      return;
    }
    if (key === 'readerReadingMode') { out[key] = value === 'paged' ? 'paged' : 'scroll'; return; }
    if (key === 'readerSinglePageAnimation') { out[key]=['slide','fade','lift','zoom','none'].includes(value)?value:'slide'; return; }
    if (key === 'readerSpreadPageAnimation') { out[key]=['paper-sweep','book-flip','slide','fade','none'].includes(value)?value:'paper-sweep'; return; }
    if (key === 'readerPageCount') { out[key] = Number(value) === 2 ? 2 : 1; return; }
    if (key === 'readerPageAnimationMs') { const ms=Number(value); out[key] = Number.isFinite(ms) ? Math.max(0,Math.min(800,ms)) : 300; return; }
    if (key === 'customCssShared') {
      out[key] = sanitizeCustomCss(String(value || '').slice(0, MAX_CUSTOM_CSS_CHARS));
      return;
    }
    if (key === 'fontFamily' || key === 'fontFamilyShared') {
      const fontValue = sanitizeFontFamilyValue(value, '');
      if (fontValue) out[key] = fontValue;
      return;
    }
    if (key === 'shortcuts') {
      out[key] = normalizeShortcutPrefs(value);
      return;
    }
    if(key==='keyboardPresetId'){out[key]=['1','2','3'].includes(String(value))?String(value):'1';return;}
    if(key==='keyboardPresets'){
      if(!ensurePlainObject(value))return;
      out[key]=Object.fromEntries(['1','2','3'].filter(id=>ensurePlainObject(value[id])).map(id=>[id,normalizeShortcutPrefs(value[id])]));
      return;
    }
    if (key === 'themeColors') {
      const colors = normalizeThemeColors(value);
      if (colors) out[key] = colors;
      return;
    }
    if (key === 'themeCustomThemes') {
      out[key] = normalizeCustomThemes(value);
      return;
    }
    if (key === 'preprocess') {
      out[key] = normalizePreprocessOptions(value);
      return;
    }
    if (key === 'preprocessPresetApplyKeys') {
      out[key] = normalizePreprocessApplyKeys(value);
      return;
    }
    if (key === 'preprocessPresets') {
      out[key] = normalizePreprocessPresets(value);
      return;
    }
    if (key === 'safeViewportProfiles') {
      out[key] = normalizeSafeViewportProfiles(value);
      return;
    }
    if (key === 'siteLanguage') {
      out[key] = normalizeSiteLanguageValue(value);
      return;
    }
    if (key === 'siteCustomLanguages') {
      out[key] = normalizeSiteCustomLanguages(value);
      return;
    }
    if (key === 'safeViewportProfileId') {
      const profileId = String(value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
      if (profileId) out[key] = profileId;
      return;
    }
    if (key === 'preprocessPresetId') {
      const presetId = String(value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
      if (presetId) out[key] = presetId;
      return;
    }
    if (typeof value === 'boolean') {
      out[key] = value;
      return;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = value;
      return;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim().slice(0, 120);
      if (!trimmed) return;
      if ((key === 'readerBg' || key === 'readerText') && !CSS_COLOR_RE.test(trimmed)) return;
      out[key] = trimmed;
    }
  });
  return out;
}


function normalizeShortcutPrefs(input) {
  if (!ensurePlainObject(input)) return {};
  return require('./shortcut-preferences').normalizeShortcutMap(input);
}

function sanitizeThemeBucket(input) {
  if (!ensurePlainObject(input)) return { activeThemeId: 'default', themes: {} };
  const activeThemeId = String(input.activeThemeId || 'default').trim().slice(0, 80) || 'default';
  const themes = {};
  if (ensurePlainObject(input.themes)) {
    Object.keys(input.themes).slice(0, 20).forEach((themeId) => {
      const themeObj = input.themes[themeId];
      if (!ensurePlainObject(themeObj)) return;
      const safeVars = {};
      Object.keys(themeObj).slice(0, 64).forEach((varKey) => {
        const key = String(varKey || '').trim();
        const value = String(themeObj[varKey] || '').trim();
        if (!/^--[a-zA-Z0-9_-]{1,64}$/.test(key)) return;
        if (!value || value.length > 120) return;
        safeVars[key] = value;
      });
      const safeThemeId = String(themeId).trim().slice(0, 80) || 'default';
      if (isSafeRecordKey(safeThemeId)) themes[safeThemeId] = safeVars;
    });
  }
  return { activeThemeId, themes };
}

module.exports = {
  normalizeDevicePrefs,
  normalizeViewerPrefs,
  sanitizeThemeBucket
};
