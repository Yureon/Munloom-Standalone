import { readerControlPrefs, readerControlType, applyImageReaderDisplay, readerAppearancePrefs, applyReaderAppearance, applyReaderTypography } from '../reader/control-prefs.mjs';
import { clamp } from '../../core/utils.mjs';
import {recordAccountAppearance,prefsForAppearancePersistence} from '../../core/appearance-history.mjs';
import { saveLocalIfChanged } from '../../core/storage.mjs';
import { ensureFontStylesheetForFamily, resolveActiveFontFamily, normalizeUiFontFamily, fontCssFamily } from './font-resources.mjs';
import { applyCustomCssRules } from './custom-css-runtime.mjs';
import { applyFunctionalPrefs } from './functional-runtime.mjs';
import { applySiteLanguage } from './site-language-runtime.mjs';
import { observeSharedPreferenceChanges } from '../sync/preference-change-sync.mjs';
import { observeDevicePreferenceChanges } from '../sync/device-preference-pending.mjs';
import { captureSyncContext } from '../sync/sync-context.mjs';
import { requestFontList } from './font-list-request.mjs';
import { publishBridgedDeviceSettings } from '../../local/device-preferences-bridge.mjs';

export const APPEARANCE_RUNTIME_SPLIT_PASS = 'v870-appearance-runtime-split-pass';

const appliedReaderCss = new WeakMap();
const appliedAccountFonts = new WeakMap();
const activeFontChoices = prefs => [resolveActiveFontFamily(prefs),normalizeUiFontFamily(prefs?.uiFontFamily)];
const appliedGamepadPrefs = new WeakMap();
const appliedPagePrefs = new WeakMap();
function readerLayoutSignature(app) {
  const content = app.els.content, reader = app.els.reader;
  if (!content || !reader) return '';
  const style = getComputedStyle(content);
  return JSON.stringify([
    reader.clientWidth, reader.clientHeight, content.clientWidth,
    style.fontFamily, style.fontSize, style.lineHeight, style.fontWeight,
    style.letterSpacing, style.wordSpacing, style.whiteSpace, style.textIndent,
    style.paddingTop, style.paddingBottom, style.paddingLeft, style.paddingRight,
    document.body.classList.contains('reader-illustrations-hidden'),
    reader.style.getPropertyValue('--reader-illustration-width'),
  ]);
}

export async function prepareReaderFont(app) {
  const context = captureSyncContext(app);
  const choices=activeFontChoices(app.state.prefs || {});
  const current=()=>context.isCurrent()&&JSON.stringify(activeFontChoices(app.state.prefs))===JSON.stringify(choices);
  const active=choices.filter(value=>/^['"]/.test(value));
  if (!active.length) return;
  try {
    const { registerCustomFontFaces,normalizeCustomFontUrl } = await import('./font-face-registry.mjs');
    const data = await requestFontList(app, {timeoutMs:5000});
    if (!current()) return;
    const families = new Set(active.map(value => value.slice(1, -1)));
    const selected = (Array.isArray(data?.items) ? data.items : [])
      .filter(item => families.has(String(item?.family || item?.name || '').trim()));
    const local=app.isLocalLibrary===true;
    const registered=registerCustomFontFaces(selected,{prune:false,local,families:active});
    if(local){
      const {registerCachedAccountFontFaces}=await import('../../local/font-store.mjs');
      await Promise.allSettled([registered,registerCachedAccountFontFaces(active,current)]);
    }else{
      const accountId=String(app.state.userAccessSnapshot?.userId||'');
      if(accountId&&accountId!=='owner'&&!app.state.userAccessSnapshot?.offlineRestored&&globalThis.navigator?.onLine!==false){
        const files=selected.map(item=>({...item,url:normalizeCustomFontUrl(item.url)})).filter(item=>item.url);
        if(files.length)void registered.then(async()=>{
          const {cacheSelectedAccountFonts}=await import('../../local/font-store.mjs');
          await cacheSelectedAccountFonts(files,accountId,current);
        }).catch(()=>{});
      }
    }
  } catch {
    // The picker can retry the account's font list when the service recovers.
  }
}

export function applyRuntimePrefs(app) {
  const gamepadSignature=JSON.stringify(app.state.prefs.gamepad || null);
  if(appliedGamepadPrefs.get(app)!==gamepadSignature){
    appliedGamepadPrefs.set(app,gamepadSignature);app.hardwareInput?.refresh();
  }
  const p = app.state.prefs;
  const previousLayout = readerLayoutSignature(app);
  const animationMs = Number(p.animationsMs ?? 220);
  p.animationsMs = Number.isFinite(animationMs) ? clamp(animationMs, 0, 600) : 220;
  // Keep the chosen duration authoritative over adaptive body-level defaults.
  for (const target of [document.documentElement, document.body].filter(Boolean)) {
    target.style.setProperty('--ui-transition-duration', `${p.animationsMs}ms`);
    target.style.setProperty('--tr', `${p.animationsMs}ms cubic-bezier(.4,0,.2,1)`);
  }
  const dark = p.themeMode === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.body.dataset.theme = dark ? 'dark' : 'light';
  document.body.classList.toggle('light', !dark);
  document.documentElement.style.setProperty('--ui-fs', `${clamp(p.uiFontSize, 12, 22)}px`);
  p.uiFontFamily = normalizeUiFontFamily(p.uiFontFamily);
  ensureFontStylesheetForFamily(p.uiFontFamily);
  document.documentElement.style.setProperty('--font-ui', fontCssFamily(p.uiFontFamily));
  if (p.themeColors) applyThemeColors(p.themeColors);
  // Reader-specific colors are independently adjustable after a theme preset is selected.
  // Apply them after the theme palette so the explicit Reader controls remain authoritative.
  applyReaderAppearance(app);
  if (p.readerText) document.documentElement.style.setProperty('--reader-text', p.readerText);
  const themeBackground = p.themeColors?.bg || '';
  if (themeBackground) {
    document.documentElement.style.backgroundColor = themeBackground;
    document.body.style.backgroundColor = themeBackground;
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    const readerSafeAreaThemeFixed = themeColorMeta?.dataset?.readerSafeAreaFixed === 'true';
    themeColorMeta?.setAttribute('content', readerSafeAreaThemeFixed ? '#000000' : themeBackground);
  }
  applyCustomCssRules(app);
  applyFunctionalPrefs(app);
  applyImageReaderDisplay(app);
  applyReaderTypography(app);
  if (app.els.reader) {
    app.els.reader.style.background = 'var(--reader-bg)';
    app.els.reader.style.color = 'var(--reader-text)';
  }
  const readerCss = JSON.stringify([p.customCssShared || '', p.customCssDevice || '']);
  // Opening settings reapplies the same preferences. Clearing measured rows in
  // that case replaces known heights with estimates and moves the visible text.
  if (previousLayout !== readerLayoutSignature(app)
      || (appliedReaderCss.get(app) ?? '["",""]') !== readerCss) {
    app.reader?.invalidateLayout?.();
  }
  appliedReaderCss.set(app, readerCss);
  const controls = readerControlPrefs(app);
  const pagePrefs = JSON.stringify([readerControlType(app),controls.readerReadingMode,controls.readerPageCount,
    controls.readerPageAnimationMs,controls.readerSinglePageAnimation,controls.readerSpreadPageAnimation,readerAppearancePrefs(app).width]);
  const appliedPage = appliedPagePrefs.get(app);
  if (app.reader?.syncReadingMode && (appliedPage?.reader !== app.reader || appliedPage?.signature !== pagePrefs)) {
    app.reader.syncReadingMode();
    appliedPagePrefs.set(app,{reader:app.reader,signature:pagePrefs});
  }
  applySiteLanguage(app);
  app.refreshClock?.();
  const persisted=saveLocalIfChanged('prefs', prefsForAppearancePersistence(app));
  if (persisted && (!app.isLocalLibrary || app.state.localReaderDevicePrefsHydrated === true))
    publishBridgedDeviceSettings(p,{fromLocal:app.isLocalLibrary===true,accountId:app.isLocalLibrary?'':app.state.userId});
  recordAccountAppearance(app);
  if(!app.isLocalLibrary){
    const previous=appliedAccountFonts.get(app), signature=JSON.stringify(activeFontChoices(p));
    if(previous!==signature){
      appliedAccountFonts.set(app,signature);
      if(previous!==undefined)void prepareReaderFont(app);
    }
  }
  observeSharedPreferenceChanges(app);
  observeDevicePreferenceChanges(app);
}

export function applyThemeColors(colors) {
  if (!colors) return;
  const targets = [document.documentElement, document.body].filter(Boolean);
  const setVar = (name, value) => {
    if (!value) return;
    targets.forEach(target => target.style.setProperty(name, value));
  };
  const bg = colors.bg;
  const surface = colors.surface;
  const text = colors.text;
  const accent = colors.accent;

  setVar('--bg', bg);
  setVar('--surface', surface);
  setVar('--text', text);
  if (accent) {
    setVar('--accent', accent);
    setVar('--accent2', `color-mix(in srgb, ${accent} 78%, #fff 22%)`);
  }
  setVar('--reader-bg', colors.readerBg);
  setVar('--reader-text', colors.readerText);

  if (bg && text) {
    setVar('--bg2', `color-mix(in srgb, ${bg} 88%, ${text} 12%)`);
    setVar('--bg3', `color-mix(in srgb, ${bg} 78%, ${text} 22%)`);
    setVar('--text2', `color-mix(in srgb, ${text} 72%, ${bg} 28%)`);
    setVar('--text3', `color-mix(in srgb, ${text} 48%, ${bg} 52%)`);
    setVar('--border', `color-mix(in srgb, ${text} 16%, transparent)`);
  }
  if (surface && accent) setVar('--cat-bg', `color-mix(in srgb, ${surface} 72%, ${accent} 28%)`);
  if (text && accent) setVar('--cat-text', `color-mix(in srgb, ${text} 82%, ${accent} 18%)`);
}
