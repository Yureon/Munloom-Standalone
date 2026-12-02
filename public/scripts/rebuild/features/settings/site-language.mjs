import { showConfirmDialog } from '../ui/dialog-prompts.mjs';
import {
  SITE_LANGUAGE_PASS,
  SUPPORTED_SITE_LANGUAGES,
  CUSTOM_SITE_LANGUAGE_PREFIX,
  SITE_LANGUAGE_PACK_PREFIX,
  applySiteLanguage,
  customLanguageValue,
  installSiteLanguageRuntime,
  isCustomSiteLanguage,
  isSiteLanguagePack,
  isSafeCustomLanguageMapKey,
  loadSiteLanguagePacks,
  normalizeCustomLanguageId,
  normalizeCustomLanguageMap,
  normalizeSiteCustomLanguages,
  normalizeSiteLanguage,
  normalizeSiteLanguagePacks,
  resolveSiteLanguage,
  siteLanguagePackValue,
  syncSiteLanguageInput,
  t
} from './site-language-runtime.mjs';

export {
  SITE_LANGUAGE_PASS,
  SUPPORTED_SITE_LANGUAGES,
  CUSTOM_SITE_LANGUAGE_PREFIX,
  SITE_LANGUAGE_PACK_PREFIX,
  applySiteLanguage,
  customLanguageValue,
  installSiteLanguageRuntime,
  isCustomSiteLanguage,
  isSiteLanguagePack,
  isSafeCustomLanguageMapKey,
  loadSiteLanguagePacks,
  normalizeCustomLanguageId,
  normalizeCustomLanguageMap,
  normalizeSiteCustomLanguages,
  normalizeSiteLanguage,
  normalizeSiteLanguagePacks,
  resolveSiteLanguage,
  siteLanguagePackValue,
  syncSiteLanguageInput,
  t
};

export const SITE_LANGUAGE_EDITOR_SPLIT_PASS = 'v595-site-language-editor-split-pass';
const MAX_CUSTOM_LANGUAGES = 12;
const MAX_CUSTOM_LANGUAGE_ENTRIES = 600;
let englishTemplatePromise = null;

function getEnglishTemplateMap() {
  if (!englishTemplatePromise) {
    englishTemplatePromise = import('./site-language-en.mjs')
      .then(module => module.EN_CORE || module.EN || Object.freeze({}))
      .catch(error => {
        englishTemplatePromise = null;
        console.warn?.('[txt-reader] language template load failed', error);
        return Object.freeze({});
      });
  }
  return englishTemplatePromise;
}

function getSiteLanguageEditorLayer() {
  return {
    openBtn: document.getElementById('open-site-custom-language-modal-btn'),
    overlay: document.getElementById('site-language-editor-overlay'),
    modal: document.getElementById('site-language-editor-modal'),
    closeBtn: document.getElementById('site-language-editor-close')
  };
}

function getEditorElements(app) {
  return {
    name: app?.els?.siteCustomLanguageName || document.getElementById('site-custom-language-name'),
    code: app?.els?.siteCustomLanguageCode || document.getElementById('site-custom-language-code'),
    map: app?.els?.siteCustomLanguageMap || document.getElementById('site-custom-language-map'),
    status: app?.els?.siteCustomLanguageStatus || document.getElementById('site-custom-language-status'),
    deleteBtn: app?.els?.siteCustomLanguageDelete || document.getElementById('site-custom-language-delete')
  };
}

function selectedCustomLanguage(app) {
  const selected = normalizeSiteLanguage(app?.state?.prefs?.siteLanguage || 'auto');
  if (!isCustomSiteLanguage(selected)) return null;
  const id = selected.slice(CUSTOM_SITE_LANGUAGE_PREFIX.length);
  return normalizeSiteCustomLanguages(app?.state?.prefs?.siteCustomLanguages || []).find(lang => lang.id === id) || null;
}

function selectedSiteLanguagePack(app) {
  const selected = normalizeSiteLanguage(app?.state?.prefs?.siteLanguage || 'auto');
  if (!isSiteLanguagePack(selected)) return null;
  const id = selected.slice(SITE_LANGUAGE_PACK_PREFIX.length);
  return normalizeSiteLanguagePacks(app?.state?.siteLanguages || globalThis.__txtReaderSiteLanguages || [])
    .find(lang => lang.id === id && lang.enabled !== false) || null;
}

function serializeCustomLanguageMap(map = {}) {
  return JSON.stringify(normalizeCustomLanguageMap(map), null, 2);
}

function parseCustomLanguageMap(raw = '') {
  const text = String(raw || '').trim();
  if (!text) return {};
  if (text.startsWith('{')) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('JSON 객체 형식이어야 합니다.');
    if (Object.keys(parsed).length > MAX_CUSTOM_LANGUAGE_ENTRIES) throw new Error(`문구는 최대 ${MAX_CUSTOM_LANGUAGE_ENTRIES}개까지 저장할 수 있습니다.`);
    for (const rawKey of Object.keys(parsed)) {
      const key = String(rawKey || '').trim().replace(/\s+/g, ' ').slice(0, 260);
      if (!isSafeCustomLanguageMapKey(key)) throw new Error(`예약된 문구 키는 사용할 수 없습니다: ${key}`);
    }
    return normalizeCustomLanguageMap(parsed);
  }
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.includes('=>') ? '=>' : trimmed.includes('\t') ? '\t' : '=';
    const index = trimmed.indexOf(separator);
    if (index <= 0) continue;
    const key = trimmed.slice(0, index).trim().replace(/\s+/g, ' ').slice(0, 260);
    const value = trimmed.slice(index + separator.length).trim().slice(0, 800);
    if (!key || !value) continue;
    if (!isSafeCustomLanguageMapKey(key)) throw new Error(`예약된 문구 키는 사용할 수 없습니다: ${key}`);
    if (!Object.prototype.hasOwnProperty.call(out, key) && Object.keys(out).length >= MAX_CUSTOM_LANGUAGE_ENTRIES) throw new Error(`문구는 최대 ${MAX_CUSTOM_LANGUAGE_ENTRIES}개까지 저장할 수 있습니다.`);
    out[key] = value;
  }
  return normalizeCustomLanguageMap(out);
}

function setCustomLanguageStatus(app, message) {
  const status = getEditorElements(app).status;
  if (status) status.textContent = message || '';
}

function customLanguageEditorSignature(app) {
  const els = getEditorElements(app);
  return JSON.stringify([String(els.name?.value || ''), String(els.code?.value || ''), String(els.map?.value || '')]);
}

function updateCustomLanguageUsage(app, prefix = '') {
  const els = getEditorElements(app);
  const languages = normalizeSiteCustomLanguages(app?.state?.prefs?.siteCustomLanguages || []);
  let entries = 0;
  try { entries = Object.keys(parseCustomLanguageMap(els.map?.value || '')).length; } catch { entries = String(els.map?.value || '').split(/\r?\n/).filter(line => line.trim() && !line.trim().startsWith('#')).length; }
  const usage = `언어 ${languages.length}/${MAX_CUSTOM_LANGUAGES} · 문구 ${Math.min(entries, MAX_CUSTOM_LANGUAGE_ENTRIES + 1)}/${MAX_CUSTOM_LANGUAGE_ENTRIES}`;
  setCustomLanguageStatus(app, prefix ? `${prefix} · ${usage}` : usage);
}

function markSiteLanguageEditorBaseline(app) {
  if (!app?.state) return;
  app.state.siteLanguageEditorBaseline = customLanguageEditorSignature(app);
}

function isSiteLanguageEditorDirty(app) {
  return !!app?.state?.siteLanguageEditorBaseline && app.state.siteLanguageEditorBaseline !== customLanguageEditorSignature(app);
}

function syncCustomLanguageEditor(app) {
  const els = getEditorElements(app);
  if (!els.name || !els.code || !els.map) return;
  const selected = selectedCustomLanguage(app);
  if (selected) {
    els.name.value = selected.name || '';
    els.code.value = selected.id || '';
    els.map.value = serializeCustomLanguageMap(selected.map || {});
    if (els.deleteBtn) els.deleteBtn.disabled = false;
    updateCustomLanguageUsage(app, `편집 중: ${selected.name}`);
    return;
  }
  if (!els.name.value && !els.code.value && !els.map.value) {
    els.name.value = '';
    els.code.value = '';
    els.map.value = '';
  }
  if (els.deleteBtn) els.deleteBtn.disabled = true;
}

function openSiteLanguageEditor(app) {
  const { overlay, modal } = getSiteLanguageEditorLayer();
  if (!overlay || !modal) return;
  syncCustomLanguageEditor(app);
  markSiteLanguageEditorBaseline(app);
  if (typeof app?.openLayer === 'function') app.openLayer('siteLanguageEditorOverlay', 'siteLanguageEditorModal');
  else {
    overlay.classList.add('open');
    modal.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');
    document.body?.classList.add('settings-submodal-open');
  }
  window.setTimeout?.(() => {
    const els = getEditorElements(app);
    (els.name || els.code || els.map)?.focus?.();
  }, 0);
}

function closeSiteLanguageEditor(app) {
  const { overlay, modal } = getSiteLanguageEditorLayer();
  if (typeof app?.closeLayer === 'function') app.closeLayer('siteLanguageEditorOverlay', 'siteLanguageEditorModal');
  else {
    overlay?.classList.remove('open');
    modal?.classList.remove('open');
    overlay?.setAttribute('aria-hidden', 'true');
    document.body?.classList.remove('settings-submodal-open');
  }
}

function saveCustomLanguageFromEditor(app, { applyPrefs = null, useAfterSave = false } = {}) {
  if (!app?.state?.prefs) return;
  const els = getEditorElements(app);
  const id = normalizeCustomLanguageId(els.code?.value || '');
  const name = String(els.name?.value || '').trim().slice(0, 40);
  if (!id) {
    setCustomLanguageStatus(app, '언어 코드를 입력하세요. 예: es, ja-custom');
    return;
  }
  let map;
  try {
    map = parseCustomLanguageMap(els.map?.value || '');
  } catch (error) {
    setCustomLanguageStatus(app, `문구 형식을 확인하세요: ${error?.message || error}`);
    return;
  }
  if (!Object.keys(map).length) {
    setCustomLanguageStatus(app, '표시 문구를 1개 이상 입력하세요. 예: 설정=Settings');
    return;
  }
  const current = normalizeSiteCustomLanguages(app.state.prefs.siteCustomLanguages || []);
  const replacing = current.some(lang => lang.id === id);
  if (!replacing && current.length >= MAX_CUSTOM_LANGUAGES) {
    setCustomLanguageStatus(app, `사용자 정의 언어는 최대 ${MAX_CUSTOM_LANGUAGES}개입니다. 기존 언어를 삭제한 뒤 저장하세요.`);
    return;
  }
  const existing = current.filter(lang => lang.id !== id);
  app.state.prefs.siteCustomLanguages = [{ id, name: name || id, map, updatedAt: Date.now() }, ...existing];
  if (useAfterSave) app.state.prefs.siteLanguage = customLanguageValue(id);
  markSiteLanguageEditorBaseline(app);
  updateCustomLanguageUsage(app, `저장됨: ${name || id}`);
  if (typeof applyPrefs === 'function') applyPrefs(app);
  else applySiteLanguage(app);
}

async function deleteSelectedCustomLanguage(app, { applyPrefs = null } = {}) {
  if (!app?.state?.prefs) return;
  const selected = selectedCustomLanguage(app);
  const id = selected?.id || normalizeCustomLanguageId(getEditorElements(app).code?.value || '');
  if (!id) return;
  const active = normalizeSiteLanguage(app.state.prefs.siteLanguage) === customLanguageValue(id);
  if (!await showConfirmDialog({ title:'사용자 정의 언어 삭제', message:active ? `현재 사용 중인 ${id} 언어를 삭제하면 사이트 언어가 자동으로 돌아갑니다. 삭제할까요?` : `${id} 언어를 삭제할까요?`, confirmLabel:'삭제', danger:true })) return;
  app.state.prefs.siteCustomLanguages = normalizeSiteCustomLanguages(app.state.prefs.siteCustomLanguages || []).filter(lang => lang.id !== id);
  if (normalizeSiteLanguage(app.state.prefs.siteLanguage) === customLanguageValue(id)) app.state.prefs.siteLanguage = 'auto';
  const els = getEditorElements(app);
  if (els.name) els.name.value = '';
  if (els.code) els.code.value = '';
  if (els.map) els.map.value = '';
  markSiteLanguageEditorBaseline(app);
  updateCustomLanguageUsage(app, `삭제됨: ${id}`);
  if (typeof applyPrefs === 'function') applyPrefs(app);
  else applySiteLanguage(app);
}

async function fillCustomLanguageTemplate(app) {
  const els = getEditorElements(app);
  if (!els.map) return;
  const selected = selectedCustomLanguage(app);
  const selectedSite = selectedSiteLanguagePack(app);
  if (selected?.map && Object.keys(selected.map).length) {
    els.map.value = serializeCustomLanguageMap(selected.map);
  } else if (selectedSite?.map && Object.keys(selectedSite.map).length) {
    els.map.value = serializeCustomLanguageMap(selectedSite.map);
    if (els.code && !els.code.value) els.code.value = selectedSite.id;
    if (els.name && !els.name.value) els.name.value = `${selectedSite.name} override`;
  } else {
    setCustomLanguageStatus(app, '템플릿 불러오는 중…');
    const english = await getEnglishTemplateMap();
    els.map.value = Object.keys(english).map(key => `${key}=${english[key]}`).join('\n');
  }
  if (!els.name?.value) els.name.value = selected?.name || selectedSite?.name || 'Custom';
  updateCustomLanguageUsage(app, '기본 템플릿을 채웠습니다. 수정한 문구만 저장하면 나머지는 내장 영어 번역을 사용합니다.');
}

export function bindSiteLanguageControl(app, { applyPrefs = null, on = null } = {}) {
  const listen = typeof on === 'function'
    ? on
    : (target, type, handler, options) => target?.addEventListener(type, handler, options);
  const select = app?.els?.siteLanguageSelect || document.getElementById('site-language-select');
  const combo = app?.els?.siteLanguageCombobox || document.getElementById('site-language-combobox');
  const trigger = app?.els?.siteLanguageTrigger || document.getElementById('site-language-trigger');
  const list = app?.els?.siteLanguageList || document.getElementById('site-language-list');
  const apply = () => {
    if (typeof applyPrefs === 'function') applyPrefs(app);
    else applySiteLanguage(app);
  };
  const setOpen = open => {
    const next = Boolean(open && combo && trigger && list);
    if (combo) combo.dataset.open = next ? 'true' : 'false';
    if (trigger) trigger.setAttribute('aria-expanded', next ? 'true' : 'false');
    if (list) list.hidden = !next;
    if (next) {
      window.requestAnimationFrame?.(() => {
        const active = list?.querySelector('[role="option"][aria-selected="true"]') || list?.querySelector('[role="option"]');
        active?.focus?.({ preventScroll:true });
        active?.scrollIntoView?.({ block:'nearest' });
      });
    }
  };
  const choose = value => {
    if (!select) return;
    const next = normalizeSiteLanguage(value || 'auto');
    if (select.value !== next) select.value = next;
    select.dispatchEvent(new Event('change', { bubbles:true }));
  };
  const moveOptionFocus = delta => {
    const items = Array.from(list?.querySelectorAll?.('[role="option"]') || []);
    if (!items.length) return;
    const index = Math.max(0, items.indexOf(document.activeElement));
    const next = items[(index + delta + items.length) % items.length];
    items.forEach(item => { item.tabIndex = item === next ? 0 : -1; });
    next.focus();
  };
  listen(select, 'change', event => {
    const next = normalizeSiteLanguage(event?.target?.value || 'auto');
    if (!app?.state?.prefs) return;
    app.state.prefs.siteLanguage = next;
    setOpen(false);
    syncCustomLanguageEditor(app);
    apply();
  });
  listen(trigger, 'click', () => setOpen(combo?.dataset.open !== 'true'));
  listen(trigger, 'keydown', event => {
    if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    setOpen(true);
  });
  listen(list, 'click', event => {
    const option = event.target?.closest?.('[data-site-language-value]');
    if (option) choose(option.dataset.siteLanguageValue);
  });
  listen(list, 'keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveOptionFocus(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const items = Array.from(list?.querySelectorAll?.('[role="option"]') || []);
      const next = event.key === 'Home' ? items[0] : items.at(-1);
      next?.focus?.();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(document.activeElement?.dataset?.siteLanguageValue);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      trigger?.focus?.();
    }
  });
  listen(document, 'pointerdown', event => {
    if (combo?.dataset.open === 'true' && !combo.contains(event.target)) setOpen(false);
  }, true);
  listen(app?.els?.siteCustomLanguageSave || document.getElementById('site-custom-language-save'), 'click', () => saveCustomLanguageFromEditor(app, { applyPrefs: apply }));
  listen(app?.els?.siteCustomLanguageUse || document.getElementById('site-custom-language-use'), 'click', () => saveCustomLanguageFromEditor(app, { applyPrefs: apply, useAfterSave: true }));
  listen(app?.els?.siteCustomLanguageDelete || document.getElementById('site-custom-language-delete'), 'click', () => { void deleteSelectedCustomLanguage(app, { applyPrefs: apply }); });
  listen(app?.els?.siteCustomLanguageTemplate || document.getElementById('site-custom-language-template'), 'click', () => { void fillCustomLanguageTemplate(app); });
  const editorLayer = getSiteLanguageEditorLayer();
  const editorEls = getEditorElements(app);
  for (const input of [editorEls.name, editorEls.code, editorEls.map]) listen(input, 'input', () => updateCustomLanguageUsage(app, isSiteLanguageEditorDirty(app) ? '저장되지 않은 변경사항' : ''));
  app.state.layerCloseGuards ||= new Map();
  app.state.layerCloseGuards.set('siteLanguageEditorOverlay', async () => {
    if (!isSiteLanguageEditorDirty(app)) return true;
    return showConfirmDialog({ title:'저장하지 않은 변경사항', message:'사용자 정의 언어 편집 내용을 버리고 닫을까요?', confirmLabel:'변경 버리기', danger:true });
  });
  listen(editorLayer.openBtn, 'click', () => openSiteLanguageEditor(app));
  listen(editorLayer.closeBtn, 'click', () => closeSiteLanguageEditor(app));
  listen(editorLayer.overlay, 'click', event => { if (event.target === editorLayer.overlay) closeSiteLanguageEditor(app); });
  loadSiteLanguagePacks(app, { applyAfterLoad: true });
}
