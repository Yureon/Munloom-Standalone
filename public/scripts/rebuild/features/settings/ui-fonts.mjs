import {toast} from '../ui/notifications.mjs';
import { resolveActiveFontFamily, BUILTIN_FONT_CHOICES, normalizeUiFontFamily, makeCustomFontFamilyValue, displayFontName, fontCssFamily } from './font-resources.mjs';
import { registerCustomFontFaces } from './font-face-registry.mjs';
import { flushSharedPreferenceChanges } from '../sync/preference-change-sync.mjs';
import { t } from './site-language-runtime.mjs';
import { bindUiFontModal } from './ui-font-modal.mjs';
import { requestFontList, isCurrentFontList } from './font-list-request.mjs';
import { captureSyncContext, abortedSyncResult } from '../sync/sync-context.mjs';
const fontQueues = new WeakMap();

export function applyUiFontChoice(app, rawValue, applyPrefs) {
  const value = normalizeUiFontFamily(rawValue);
  const context = captureSyncContext(app), queue = fontQueues.get(app);
  // Serialize saves so rapid selections retain the right preference base.
  app.state.uiFontChangeRequest = Promise.resolve(queue?.context.isCurrent() ? queue.request : null).catch(() => {}).then(async () => {
    if (!context.isCurrent()) return abortedSyncResult();
    await Promise.resolve(app.state.sharedSyncRequest).catch(() => {});
    if (!context.isCurrent()) return abortedSyncResult();
    if(app.isLocalLibrary){const data=await requestFontList(app);if(!context.isCurrent())return abortedSyncResult();await registerCustomFontFaces(data.items,{local:true,families:[value,resolveActiveFontFamily(app.state.prefs)]});if(!context.isCurrent())return abortedSyncResult();}
    app.state.prefs.uiFontFamily = value;
    applyPrefs(app);
    return app.isLocalLibrary?app.api.setLocalFontPrefs({uiFontFamily:value}):flushSharedPreferenceChanges(app);
  });
  fontQueues.set(app, { context, request:app.state.uiFontChangeRequest });
  return app.state.uiFontChangeRequest;
}

export function syncUiFontInputs(app, items = app.state.uiFontItems || []) {
  const select = app.els.uiFontSelect;
  if (!select) return;
  const value = normalizeUiFontFamily(app.state.prefs.uiFontFamily);
  const choices = [...BUILTIN_FONT_CHOICES];
  for (const item of items) {
    const name = String(item.family || item.name || '').trim();
    if (name) choices.push([item.localFontId?item.name:name, makeCustomFontFamilyValue(name)]);
  }
  if (!choices.some(([,v]) => v === value)) choices.push([displayFontName(value), value]);
  const signature = JSON.stringify(choices);
  if (select.dataset.choices !== signature) {
    select.replaceChildren(...choices.map(([name, value]) => {
      const option = document.createElement('option');
      option.value = value;option.textContent = name;
      option.setAttribute('data-i18n-skip', '');
      return option;
    }));
    select.dataset.choices = signature;
  }
  select.value = value;
  if (app.els.uiFontPreview) app.els.uiFontPreview.style.fontFamily = fontCssFamily(value);
  app.uiFontModal?.syncSelection();
}

export function updateUiFontItems(app, items) {
  app.state.uiFontItems = Array.isArray(items) ? items : [];
  syncUiFontInputs(app);
}

export function bindUiFonts(app, { applyPrefs, on } = {}) {
  const listen = on || ((target, type, handler) => target?.addEventListener(type, handler));
  syncUiFontInputs(app);
  listen(app.els.uiFontSelect, 'change', () => {
    void applyUiFontChoice(app, app.els.uiFontSelect.value, applyPrefs).catch(error=>toast(app,'error','UI 글꼴 적용 실패',error.message||String(error)));
  });
  let loadSerial = 0;
  const loadFonts = async ({ eager = false, ...options } = {}) => {
    const context = captureSyncContext(app), serial = ++loadSerial;
    const data = await requestFontList(app, options);
    if (!context.isCurrent()) throw Object.assign(new Error('취소됨'), { name:'AbortError' });
    const items = Array.isArray(data?.items) ? data.items : [];
    await registerCustomFontFaces(items, { load:eager, awaitLoad:eager, local:app.isLocalLibrary===true, families:[app.state.prefs.uiFontFamily,resolveActiveFontFamily(app.state.prefs)] });
    if (!context.isCurrent() || serial !== loadSerial || !isCurrentFontList(app, data)) return null;
    updateUiFontItems(app, items);
    if (app.els.uiFontStatus) app.els.uiFontStatus.textContent = '';
    return data;
  };
  bindUiFontModal(app, { on:listen, loadFonts:options => loadFonts({ ...options, eager:true }), applyChoice:value => applyUiFontChoice(app, value, applyPrefs) });
  const context = captureSyncContext(app);
  void loadFonts().catch(() => {
    if (!context.isCurrent()) return;
    // Keep built-ins and the saved selection usable during a temporary failure.
    if (app.els.uiFontStatus) app.els.uiFontStatus.textContent = t('사용자 글꼴 목록을 불러오지 못했습니다.');
  });
}
