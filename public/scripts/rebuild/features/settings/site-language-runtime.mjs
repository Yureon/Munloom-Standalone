import {translateMessage} from './site-language-messages.mjs';
export const SITE_LANGUAGE_PASS = 'v560-shared-site-language-packs-pass';
export const SITE_LANGUAGE_RUNTIME_SPLIT_PASS = 'v595-site-language-runtime-split-pass';

export const SUPPORTED_SITE_LANGUAGES = ['auto', 'ko', 'en'];
export const CUSTOM_SITE_LANGUAGE_PREFIX = 'custom:';
export const SITE_LANGUAGE_PACK_PREFIX = 'site:';

export const SITE_LANGUAGE_CHANGED_EVENT='txt-reader:site-language-changed';
export const SITE_LANGUAGE_CATALOG_EVENT='txt-reader:site-language-catalog-ready';
let notifiedCatalog=[];

const STORAGE_KEY = 'txtReaderSiteLanguageResolved';
const TEXT_ORIGINALS = new WeakMap();
const ATTR_ORIGINALS = new WeakMap();
const TEXT_RENDERED = new WeakMap();
const ATTR_RENDERED = new WeakMap();
const MAX_CUSTOM_LANGUAGES = 12;
const MAX_CUSTOM_LANGUAGE_ENTRIES = 600;
// Includes a bounded owner dictionary merged with bundled defaults.
const MAX_SHARED_LANGUAGE_ENTRIES = 12800;
let observer = null;
let observerApp = null;
let applying = false;
let activeCustomLanguageMap = null;
let activeCustomLanguageLabel = '';
let activeSiteLanguageMap = null;
let activeTranslationMap = null;
let activeSiteLanguageLabel = '';
const siteLanguageRequests = new Map();
const localLanguageRequests = new WeakMap();
const failedLanguageRequests = new Set();
const recentLanguageIds = [];
// Catalog writers replace the snapshot. Keep validation at that boundary rather
// than copying thousands of translations on every unrelated preference change.
const sharedCatalogSnapshots = new WeakMap();
const customCatalogSnapshots = new WeakMap();
const EMPTY_CATALOG = Object.freeze([]);
const themedLanguageLists = new WeakMap();
let translatedCatalog = [];

function readCatalogSnapshot(input, cache, normalize) {
  if (!Array.isArray(input)) return EMPTY_CATALOG;
  if (!cache.has(input)) {
    const normalized = normalize(input);
    cache.set(input, normalized);
    cache.set(normalized, normalized);
  }
  return cache.get(input);
}

const sharedCatalog = input => readCatalogSnapshot(input, sharedCatalogSnapshots, normalizeSiteLanguagePacks);
const customCatalog = input => readCatalogSnapshot(input, customCatalogSnapshots, normalizeSiteCustomLanguages);
function touchLanguageDictionary(id) {
  if (!id) return;
  const index = recentLanguageIds.indexOf(id);
  if (index >= 0) recentLanguageIds.splice(index, 1);
  recentLanguageIds.push(id);
  while (recentLanguageIds.length > 3) recentLanguageIds.shift();
}
let translationFrame = 0;
let lastAppliedLanguage = 'ko';
const pendingTranslationRoots = new Set();
const LANGUAGE_OBSERVER_OPTIONS = { childList: true, subtree: true, characterData: true, attributes:true, attributeFilter:['placeholder','title','aria-label','aria-valuetext','alt','label'] };
export const SITE_LANGUAGE_OBSERVER_OPTIMIZATION_PASS = 'v761-site-language-observer-optimization-pass';

const EXCLUDED_TRANSLATION_SELECTOR = [
  '#content',
  '#devdbg-output',
  '#custom-css-editor',
  '#site-custom-language-map',
  '#preprocess-preview-body',
  '#preprocess-preview-meta',
  '#preprocess-preview-stats',
  'textarea',
  'code',
  'pre:not(.status):not([data-i18n-ui])',
  '[data-i18n-skip]',
  '.novel-title', '.ep-title', '.folder-title', '.shelf-card-title', '.shelf-card-author',
  '#login-site-notice', '.metadata-synopsis',
  '.library-title-track', '.library-shelf-card-title > span:not(.library-adult-badge)',
  '.library-shelf-card-description', '.library-shelf-card-tag', '.library-shelf-cover-letter',
  '.library-variant-representative-title', '.library-variant-representative-path',
  '.metadata-copy > p', '.metadata-detail-copy > p', '.metadata-tag-list',
  '.metadata-field-option small', '.metadata-candidate-fields small',
  '.rdm-note-text', '.rdm-detail-note', '.bm-title', '.bm-note', '.user-title', '.device-name', '.device-card-name',
  '[data-user-content]', 'script', 'style', 'noscript'
].join(',');

export function normalizeCustomLanguageId(value = '') {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^custom:/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function customLanguageValue(id = '') {
  const normalized = normalizeCustomLanguageId(id);
  return normalized ? `${CUSTOM_SITE_LANGUAGE_PREFIX}${normalized}` : '';
}

export function siteLanguagePackValue(id = '') {
  const normalized = normalizeCustomLanguageId(id);
  return normalized ? `${SITE_LANGUAGE_PACK_PREFIX}${normalized}` : '';
}

export function isSiteLanguagePack(value = '') {
  return String(value || '').trim().toLowerCase().startsWith(SITE_LANGUAGE_PACK_PREFIX);
}

export function isCustomSiteLanguage(value = '') {
  return String(value || '').trim().toLowerCase().startsWith(CUSTOM_SITE_LANGUAGE_PREFIX);
}

export function normalizeSiteLanguage(value = 'auto') {
  const raw = String(value || 'auto').trim().toLowerCase();
  if (raw === 'system' || raw === 'browser') return 'auto';
  if (raw === 'en' || raw === 'english') return 'en';
  if (raw === 'ko' || raw === 'kr' || raw === 'korean') return 'ko';
  if (raw.startsWith(CUSTOM_SITE_LANGUAGE_PREFIX)) return customLanguageValue(raw.slice(CUSTOM_SITE_LANGUAGE_PREFIX.length)) || 'auto';
  if (raw.startsWith(SITE_LANGUAGE_PACK_PREFIX)) return siteLanguagePackValue(raw.slice(SITE_LANGUAGE_PACK_PREFIX.length)) || 'auto';
  return 'auto';
}

export function isSafeCustomLanguageMapKey(value = '') {
  const key = String(value ?? '');
  return !!key && key !== '__proto__' && key !== 'prototype' && key !== 'constructor';
}

function normalizeLanguageMap(input = {},limit=MAX_CUSTOM_LANGUAGE_ENTRIES) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  let count=0;
  for (const [rawKey, rawValue] of Object.entries(input)) {
    if (count >= limit) break;
    const key = String(rawKey || '').trim().replace(/\s+/g, ' ').slice(0, 260);
    const value = String(rawValue ?? '').trim().replace(/\r\n/g, '\n').slice(0, 800);
    if (!isSafeCustomLanguageMapKey(key) || !value) continue;
    if(!Object.prototype.hasOwnProperty.call(out,key))count++;
    out[key] = value;
  }
  return out;
}

export function normalizeCustomLanguageMap(input={}) {return normalizeLanguageMap(input,MAX_CUSTOM_LANGUAGE_ENTRIES);}

export function normalizeSiteLanguagePacks(input = []) {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = normalizeCustomLanguageId(item.id || item.code || item.value || '');
    if (!id || seen.has(id)) continue;
    const map = normalizeLanguageMap(item.map || item.translations || item.entries || {},MAX_SHARED_LANGUAGE_ENTRIES);
    if (!Object.keys(map).length && item.dictionaryPending !== true) continue;
    const rawName = String(item.name || item.label || id).trim().slice(0, 60);
    seen.add(id);
    out.push({
      id,
      name: rawName || id,
      description: String(item.description || '').trim().slice(0, 240),
      enabled: item.enabled !== false,
      map,
      dictionaryPending: item.dictionaryPending === true && !Object.keys(map).length,
      updatedAt: String(item.updatedAt || '')
    });
    if (out.length >= 80) break;
  }
  return out;
}

export function normalizeSiteCustomLanguages(input = []) {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = normalizeCustomLanguageId(item.id || item.code || item.value || '');
    if (!id || seen.has(id)) continue;
    const map = normalizeCustomLanguageMap(item.map || item.translations || item.entries || {});
    if (!Object.keys(map).length) continue;
    const rawName = String(item.name || item.label || id).trim().slice(0, 40);
    seen.add(id);
    out.push({
      id,
      name: rawName || id,
      map,
      updatedAt: Math.max(0, Number(item.updatedAt) || 0)
    });
    if (out.length >= MAX_CUSTOM_LANGUAGES) break;
  }
  return out;
}

export function resolveSiteLanguage(value = 'auto', nav = globalThis.navigator) {
  const normalized = normalizeSiteLanguage(value);
  if (normalized === 'ko' || normalized === 'en' || isCustomSiteLanguage(normalized) || isSiteLanguagePack(normalized)) return normalized;
  const langs = Array.isArray(nav?.languages) && nav.languages.length
    ? nav.languages
    : [nav?.language || 'ko'];
  const first = String(langs[0] || 'ko').toLowerCase();
  return first.startsWith('ko') ? 'ko' : 'en';
}

export function languageLabel(value = 'auto', customLanguages = []) {
  const normalized = normalizeSiteLanguage(value);
  if (normalized === 'ko') return '한국어';
  if (normalized === 'en') return 'English';
  if (isCustomSiteLanguage(normalized)) {
    const id = normalized.slice(CUSTOM_SITE_LANGUAGE_PREFIX.length);
    const found = customCatalog(customLanguages).find(lang => lang.id === id);
    return found?.name || id;
  }
  if (isSiteLanguagePack(normalized)) {
    const id = normalized.slice(SITE_LANGUAGE_PACK_PREFIX.length);
    const found = sharedCatalog(globalThis.__txtReaderSiteLanguages).find(lang => lang.id === id);
    return found?.name || id;
  }
  return '시스템 기본';
}

function getSiteLanguagePacks(app) {
  const packs = sharedCatalog(app?.state?.siteLanguages || globalThis.__txtReaderSiteLanguages);
  globalThis.__txtReaderSiteLanguages = packs;
  return packs;
}

function getCustomLanguage(app, value = '') {
  const normalized = normalizeSiteLanguage(value);
  let id = '';
  if (isCustomSiteLanguage(normalized)) id = normalized.slice(CUSTOM_SITE_LANGUAGE_PREFIX.length);
  else if (isSiteLanguagePack(normalized)) id = normalized.slice(SITE_LANGUAGE_PACK_PREFIX.length);
  if (!id) return null;
  return customCatalog(app?.state?.prefs?.siteCustomLanguages).find(lang => lang.id === id) || null;
}

function getSiteLanguagePack(app, value = '') {
  const normalized = normalizeSiteLanguage(value);
  if (!isSiteLanguagePack(normalized)) return null;
  const id = normalized.slice(SITE_LANGUAGE_PACK_PREFIX.length);
  return getSiteLanguagePacks(app).find(lang => lang.id === id && lang.enabled !== false) || null;
}

export function normalizeServerDefaultLanguage(value) {
  const pref=normalizeSiteLanguage(value);
  return isCustomSiteLanguage(pref)?'auto':pref;
}
export function readCachedServerDefaultLanguage() {
  try{return normalizeServerDefaultLanguage(localStorage.getItem('txtReaderServerDefaultLanguage'));}catch{return 'auto';}
}
export function cacheServerDefaultLanguage(value) {
  try{localStorage.setItem('txtReaderServerDefaultLanguage',normalizeServerDefaultLanguage(value));}catch{}
}
export async function fetchServerDefaultLanguage({dictionary=false,timeoutMs=1500}={}) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const response=await fetch('/api/public/site-language-default'+(dictionary?'?dictionary=1':''),{credentials:'omit',cache:'no-store',signal:controller.signal});
    if(!response.ok)return null;
    const data=await response.json();if(data?.ok!==true||typeof data.language!=='string')return null;
    const language=normalizeServerDefaultLanguage(data.language);
    cacheServerDefaultLanguage(language);
    return {language,pack:dictionary?data.pack:null};
  }catch{return null;}finally{clearTimeout(timer);}
}
export function effectiveSiteLanguagePreference(app) {
  const pref=normalizeSiteLanguage(app?.state?.prefs?.siteLanguage || 'auto');
  return pref==='auto'?normalizeServerDefaultLanguage(app?.state?.serverDefaultLanguage):pref;
}
function resolveLanguageForApp(app) {
  const pref = effectiveSiteLanguagePreference(app);
  if (isCustomSiteLanguage(pref) && !getCustomLanguage(app, pref)) return 'auto';
  if (isSiteLanguagePack(pref) && !getSiteLanguagePack(app, pref)) return 'auto';
  return resolveSiteLanguage(pref);
}

export function applySiteLanguage(app) {
  const savedPref = normalizeSiteLanguage(app?.state?.prefs?.siteLanguage || 'auto');
  const rawPref = effectiveSiteLanguagePreference(app);
  const sitePack = getSiteLanguagePack(app, rawPref);
  const sitePacksLoaded = !!(app?.state?.siteLanguagesLoaded || globalThis.__txtReaderSiteLanguagesLoaded);
  if (sitePack && !sitePack.dictionaryPending) touchLanguageDictionary(sitePack.id);
  if (isSiteLanguagePack(rawPref) && (sitePack?.dictionaryPending || (!sitePack && !sitePacksLoaded))) {
    if (!failedLanguageRequests.has(rawPref.slice(SITE_LANGUAGE_PACK_PREFIX.length))) void loadSiteLanguagePacks(app);
  }
  const custom = getCustomLanguage(app, rawPref);
  const pref = (isCustomSiteLanguage(rawPref) && !custom) || (isSiteLanguagePack(rawPref) && !sitePack && sitePacksLoaded) ? 'auto' : rawPref;
  // Inherited locale must not become an explicit per-user override.
  const storedPref=savedPref==='auto'?'auto':pref;
  if (app?.state?.prefs && app.state.prefs.siteLanguage !== storedPref) app.state.prefs.siteLanguage = storedPref;
  const lang = resolveSiteLanguage(pref);
  if (lang !== 'ko' && !englishMapLoaded) ensureEnglishMap(app);
  activeSiteLanguageMap = sitePack?.map || null;
  activeSiteLanguageLabel = sitePack?.name || '';
  activeCustomLanguageMap = custom?.map || null;
  activeCustomLanguageLabel = custom?.name || '';
  rebuildActiveTranslationMap();
  document.documentElement.lang = lang === 'en' ? 'en' : lang === 'ko' ? 'ko' : (sitePack?.id || custom?.id || 'custom');
  document.documentElement.dataset.siteLanguage = lang;
  document.documentElement.dataset.siteLanguagePref = storedPref;
  if (sitePack) document.documentElement.dataset.siteLanguagePack = sitePack.id;
  else delete document.documentElement.dataset.siteLanguagePack;
  if (custom) document.documentElement.dataset.siteLanguageCustom = custom.id;
  else delete document.documentElement.dataset.siteLanguageCustom;
  try { localStorage.setItem(STORAGE_KEY, lang);
    if (app?.state?.userAccessSnapshot?.userId && !app.isLocalLibrary) localStorage.setItem('txtReaderLastAccountLanguage',storedPref);
  } catch {}
  notifyOfflineLanguage(lang);
  syncSiteLanguageInput(app, storedPref);
  const catalog = [document.body, app, lang, EN, activeSiteLanguageMap, activeCustomLanguageMap];
  const translationChanged = catalog.some((value, index) => value !== translatedCatalog[index]);
  if (translationChanged) {
    if (lang !== 'ko' || lastAppliedLanguage !== 'ko') translateDocument(lang);
    translatedCatalog = catalog;
    // Only a full pass has consumed all pending DOM mutations. On the fast
    // path keep the observer records so newly mounted/changed UI is translated.
    observer?.takeRecords();
  }
  const languageChanged=lastAppliedLanguage!==lang;
  lastAppliedLanguage = lang;
  syncLanguageObserver(app, lang);
  // Language choice and dictionary arrival can be separate asynchronous steps.
  // Owners of composed labels need the latter even if the language ID is equal.
  const notification=[lang,EN,activeSiteLanguageMap,activeCustomLanguageMap];
  if(notification.some((value,index)=>value!==notifiedCatalog[index])){
    notifiedCatalog=notification;
    globalThis.dispatchEvent?.(new CustomEvent(SITE_LANGUAGE_CATALOG_EVENT,{detail:{language:lang}}));
  }
  if(languageChanged)globalThis.dispatchEvent?.(new CustomEvent(SITE_LANGUAGE_CHANGED_EVENT,{detail:{language:lang}}));
}

export function syncSiteLanguageInput(app, pref = null) {
  const value = normalizeSiteLanguage(pref || app?.state?.prefs?.siteLanguage || 'auto');
  const customLanguages = customCatalog(app?.state?.prefs?.siteCustomLanguages);
  const siteLanguages = getSiteLanguagePacks(app);
  const select = app?.els?.siteLanguageSelect || document.getElementById('site-language-select');
  if (select) {
    renderSiteLanguageOptions(select, siteLanguages, customLanguages, value);
    if (select.value !== value) {
      const hasCustom = customLanguages.some(lang => customLanguageValue(lang.id) === value);
      const hasSite = siteLanguages.some(lang => siteLanguagePackValue(lang.id) === value);
      select.value = hasCustom || hasSite || (!isCustomSiteLanguage(value) && !isSiteLanguagePack(value)) ? value : 'auto';
    }
  }
  const status = document.getElementById('site-language-status');
  if (status) {
    const resolved = resolveLanguageForApp(app);
    const label = value === 'auto'
      ? `${t('시스템 기본', resolved)} · ${languageLabel(resolved, customLanguages)}`
      : languageLabel(value, customLanguages);
    status.setAttribute('data-i18n-skip', '');
    const text = resolved === 'ko'
      ? `현재: ${label}`
      : resolved === 'en'
        ? `Current: ${label}`
        : `${t('현재', resolved)}: ${label}`;
    if (status.textContent !== text) status.textContent = text;
  }
}

function renderSiteLanguageOptions(select, siteLanguages = [], customLanguages = [], selected = 'auto') {
  if (!select) return;
  const desired = [
    ['auto', t(select.id==='owner-site-language-select'?'브라우저 언어':'서버 기본 언어')],
    ['ko', '한국어'],
    ['en', 'English'],
    ...sharedCatalog(siteLanguages).filter(lang => lang.enabled !== false).map(lang => [siteLanguagePackValue(lang.id), lang.name + ' · ' + t('공통')]),
    ...customLanguages.map(lang => [customLanguageValue(lang.id), lang.name + ' · ' + t('개인')])
  ];
  const signature = desired.map(([value, label]) => `${value}:${label}`).join('|');
  if (select.dataset.siteLanguageOptionsSignature !== signature) {
    select.dataset.siteLanguageOptionsSignature = signature;
    select.innerHTML = '';
    desired.forEach(([value, label]) => {
      const opt = document.createElement('option');
      opt.value = value;
      // Language names are autonyms, including names supplied by the owner.
      // Translate only the surrounding labels before protecting this text.
      opt.setAttribute('data-i18n-skip', '');
      opt.textContent = label;
      select.append(opt);
    });
  }
  const available = new Set(desired.map(([value]) => value));
  select.value = available.has(selected) ? selected : 'auto';
  syncThemedSiteLanguageList(select);
}

function syncThemedSiteLanguageList(select) {
  const root = document.getElementById('site-language-combobox');
  const trigger = document.getElementById('site-language-trigger');
  const label = document.getElementById('site-language-trigger-label');
  const list = document.getElementById('site-language-list');
  if (!root || !trigger || !label || !list || !select) return;
  const signature = JSON.stringify([select.dataset.siteLanguageOptionsSignature, select.value]);
  const previous = themedLanguageLists.get(list);
  if (previous?.signature === signature && previous.select === select && previous.label === label) return;
  themedLanguageLists.set(list, {signature, select, label});
  const focusedValue = list.contains(document.activeElement) ? document.activeElement.dataset.siteLanguageValue : null;
  const selected = select.selectedOptions?.[0] || select.options?.[0] || null;
  label.setAttribute('data-i18n-skip', '');
  label.textContent = selected?.textContent || '시스템 기본';
  list.innerHTML = '';
  Array.from(select.options || []).forEach(option => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'site-language-option';
    item.dataset.siteLanguageValue = option.value;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', option.value === select.value ? 'true' : 'false');
    item.tabIndex = option.value === select.value ? 0 : -1;
    const text = document.createElement('span');
    text.className = 'site-language-option-label';
    text.setAttribute('data-i18n-skip', '');
    text.textContent = option.textContent || option.value;
    item.append(text);
    if (option.value === select.value) {
      const mark = document.createElement('span');
      mark.className = 'site-language-option-check';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = '✓';
      item.append(mark);
    }
    list.append(item);
  });
  root.dataset.value = select.value || 'auto';
  if (focusedValue) Array.from(list.children).find(item => item.dataset.siteLanguageValue === focusedValue)?.focus({preventScroll:true});
}


function publishLanguageCatalog(app, packs, applyAfterLoad) {
  if (app?.state) {
    app.state.siteLanguages = packs;
    app.state.siteLanguagesLoaded = true;
  }
  globalThis.__txtReaderSiteLanguages = packs;
  globalThis.__txtReaderSiteLanguagesLoaded = true;
  if (applyAfterLoad) applySiteLanguage(app);
  return packs;
}

function loadLocalLanguagePacks(app, selected, applyAfterLoad) {
  let requests = localLanguageRequests.get(app);
  if (!requests) localLanguageRequests.set(app, requests = new Map());
  if (requests.has(selected)) return requests.get(selected);
  if (app.state.localLanguageCatalogSelected === selected && app.state.siteLanguagesLoaded) {
    return Promise.resolve(app.state.siteLanguages);
  }
  touchLanguageDictionary(selected);
  const request = import('../../local/language-catalog.mjs').then(async ({LOCAL_LANGUAGE_CATALOG}) => {
    let dictionary = null;
    if (LOCAL_LANGUAGE_CATALOG.some(pack => pack.id === selected)) {
      try {
        const url = new URL(`../../../offline-language/${selected}.mjs`, import.meta.url);
        dictionary = (await import(url.href)).default;
      }
      catch {} // A missing offline file must not prevent the local library opening.
    }
    const previous = new Map(getSiteLanguagePacks(app).map(pack => [pack.id, pack]));
    const packs = LOCAL_LANGUAGE_CATALOG.map(pack => {
      // Bound normalized application dictionaries just like the server library.
      // Browser-owned imported modules are outside this cache's lifetime.
      if (!recentLanguageIds.includes(pack.id)) return pack;
      if (dictionary?.id === pack.id) return dictionary;
      const cached = previous.get(pack.id);
      return cached && !cached.dictionaryPending ? cached : pack;
    });
    app.state.localLanguageCatalogSelected = selected;
    return publishLanguageCatalog(app, packs, applyAfterLoad);
  }).finally(() => requests.delete(selected));
  requests.set(selected, request);
  return request;
}

export function loadSiteLanguagePacks(app, { applyAfterLoad = true } = {}) {
  const preference = effectiveSiteLanguagePreference(app);
  const selected = isSiteLanguagePack(preference) ? preference.slice(SITE_LANGUAGE_PACK_PREFIX.length) : '';
  if (app?.isLocalLibrary) return loadLocalLanguagePacks(app, selected, applyAfterLoad);
  if (siteLanguageRequests.has(selected)) return siteLanguageRequests.get(selected);
  failedLanguageRequests.delete(selected);
  touchLanguageDictionary(selected);
  const request = fetch('/api/site-languages?selected='+encodeURIComponent(selected), { credentials: 'same-origin', cache: 'no-store' })
    .then(res => res.ok ? res.json() : Promise.reject(new Error('site language pack load failed: ' + res.status)))
    .then(data => {
      const previous = new Map(getSiteLanguagePacks(app).map(pack=>[pack.id,pack]));
      const packs = normalizeSiteLanguagePacks(data?.languages || []).map(pack=>{
        if(!pack.dictionaryPending && !recentLanguageIds.includes(pack.id))return {...pack,map:{},dictionaryPending:true};
        const cached=previous.get(pack.id);
        return pack.dictionaryPending && cached && !cached.dictionaryPending && cached.updatedAt===pack.updatedAt && recentLanguageIds.includes(pack.id) ? {...pack,map:cached.map,dictionaryPending:false} : pack;
      });
      return publishLanguageCatalog(app, packs, applyAfterLoad);
    })
    .catch(err => {
      failedLanguageRequests.add(selected);
      if (app?.state) { if (!Array.isArray(app.state.siteLanguages)) app.state.siteLanguages = []; app.state.siteLanguagesLoaded = true; }
      globalThis.__txtReaderSiteLanguagesLoaded = true;
      console.warn?.('[txt-reader] site language pack load failed', err);
      return [];
    })
    .finally(() => { siteLanguageRequests.delete(selected); });
  siteLanguageRequests.set(selected,request);
  return request;
}


let offlineLanguageController = null;
let offlineLanguage = '';
function notifyOfflineLanguage(language) {
  const controller = globalThis.navigator?.serviceWorker?.controller;
  const code = String(language).replace(/^(?:site|custom):/, '');
  const supported = ["ko","ja","zh-cn","zh-tw","ar","cs","de","el","es","fr","hi","id","it","ms","nl","pl","pt-br","ro","ru","sv","th","tr","uk","vi"];
  const next = supported.includes(code) ? code : 'en';
  if (!controller || (controller === offlineLanguageController && next === offlineLanguage)) return;
  try {
    controller.postMessage({type:'TXT_READER_SITE_LANGUAGE', language:next});
    offlineLanguageController = controller;
    offlineLanguage = next;
  } catch {}
}

export function installSiteLanguageRuntime(app, {loadCatalog=true}={}) {
  if(loadCatalog)loadSiteLanguagePacks(app, { applyAfterLoad: true });
  observerApp = app;
  globalThis.navigator?.serviceWorker?.addEventListener?.('controllerchange',()=>notifyOfflineLanguage(currentSiteLanguage()),{once:true});
  syncLanguageObserver(app, resolveLanguageForApp(app));
}

function syncLanguageObserver(app, lang = resolveLanguageForApp(app)) {
  if (lang === 'ko') {
    stopLanguageObserver();
    observerApp = app;
    return;
  }
  if (observer && observerApp === app) return;
  stopLanguageObserver();
  observerApp = app;
  observer = new MutationObserver(records => {
    if (applying) return;
    for (const record of records) {
      if (record.type === 'characterData') {
        // Application updates to an existing text node replace its source text.
        if (TEXT_RENDERED.get(record.target) === record.target.nodeValue) continue;
        TEXT_ORIGINALS.delete(record.target);
        queueTranslationRoot(record.target?.parentElement);
      } else {
        if(record.type==='attributes'){
          if (ATTR_RENDERED.get(record.target)?.[record.attributeName] === record.target.getAttribute(record.attributeName)) continue;
          const originals=ATTR_ORIGINALS.get(record.target);
          if(originals)delete originals[record.attributeName];
          queueTranslationRoot(record.target);
        }
        for (const node of record.addedNodes || []) {
          queueTranslationRoot(node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
        }
      }
    }
    schedulePendingTranslations(app);
  });
  observer.observe(document.body, LANGUAGE_OBSERVER_OPTIONS);
}

function stopLanguageObserver() {
  observer?.disconnect();
  observer = null;
  if (translationFrame) window.cancelAnimationFrame?.(translationFrame);
  translationFrame = 0;
  pendingTranslationRoots.clear();
}

function schedulePendingTranslations(app) {
  if (!pendingTranslationRoots.size || translationFrame) return;
  translationFrame = window.requestAnimationFrame(() => {
    translationFrame = 0;
    const roots = Array.from(pendingTranslationRoots);
    pendingTranslationRoots.clear();
    const rootSet = new Set(roots);
    const lang = document.documentElement.dataset.siteLanguage || resolveLanguageForApp(app);
    for (const root of roots) {
      if (!root.isConnected || isExcluded(root) || hasQueuedAncestor(root, rootSet)) continue;
      translateAttributes(root, lang);
      translateTextNodes(root, lang);
    }
    observer?.takeRecords();
  });
}

function hasQueuedAncestor(root, rootSet) {
  let parent = root?.parentElement || null;
  while (parent) {
    if (rootSet.has(parent)) return true;
    if (parent === document.body) break;
    parent = parent.parentElement;
  }
  return false;
}

function queueTranslationRoot(root) {
  if (root && !isExcluded(root)) pendingTranslationRoots.add(root);
}

export function currentSiteLanguage(){return globalThis.document?.documentElement?.dataset?.siteLanguage || resolveSiteLanguage();}

export function t(text, lang = currentSiteLanguage()) {
  const raw = String(text || '');
  const compact = raw.trim().replace(/\s+/g, ' ');
  if (lang === 'ko') return raw;
  if (isCustomSiteLanguage(lang) || isSiteLanguagePack(lang)) return translateMessage(compact,activeTranslationMap || EN,EN_UI_SLOTS) || raw;
  return translateMessage(compact,EN,EN_UI_SLOTS) || raw;
}

// Frequent UI writers retain the Korean source for a later language switch,
// while comparing the already translated value before mutating the DOM.
export function setSiteLanguageText(element, value) {
  if (!element) return false;
  const source = String(value ?? ''), next = t(source);
  const changed = element.textContent !== next;
  if (changed) element.textContent = next;
  const node = element.firstChild;
  if (node?.nodeType === 3 && !node.nextSibling) {
    TEXT_ORIGINALS.set(node, source); TEXT_RENDERED.set(node, next);
  }
  return changed;
}

export function setSiteLanguageAttribute(element, name, value) {
  if (!element) return false;
  const source = String(value ?? ''), next = t(source);
  let originals = ATTR_ORIGINALS.get(element), rendered = ATTR_RENDERED.get(element);
  if (!originals) { originals = {}; ATTR_ORIGINALS.set(element, originals); }
  if (!rendered) { rendered = {}; ATTR_RENDERED.set(element, rendered); }
  originals[name] = source; rendered[name] = next;
  if (element.getAttribute?.(name) === next) return false;
  element.setAttribute?.(name, next);
  return true;
}

export const SITE_LANGUAGE_TEMPLATE_PASS = 'v768-site-language-template-pass';
export function tf(text, values = {}, lang = currentSiteLanguage()) {
  const translated = t(text, lang);
  const vars = values && typeof values === 'object' ? values : {};
  return String(translated).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key] ?? '') : match
  );
}

function translateDocument(lang = 'ko') {
  applying = true;
  try {
    if(document.title){const title=document.querySelector('title');if(title)translateTextNodes(title,lang);}
    translateAttributes(document.body, lang);
    translateTextNodes(document.body, lang);
  } finally {
    applying = false;
  }
}

function translateAttributes(root, lang) {
  if (!root) return;
  const attrs = ['placeholder', 'title', 'aria-label', 'aria-valuetext', 'alt', 'label'];
  const nodes = [root, ...Array.from(root.querySelectorAll?.('*') || [])];
  nodes.forEach(el => {
    if (!el || el.nodeType !== Node.ELEMENT_NODE || isExcluded(el)) return;
    attrs.forEach(attr => {
      if (!el.hasAttribute?.(attr)) return;
      if(attr==='title'&&el.matches('.library-shelf-card-title'))return;
      let originals = ATTR_ORIGINALS.get(el);
      if (!originals) {
        originals = {};
        ATTR_ORIGINALS.set(el, originals);
      }
      let rendered=ATTR_RENDERED.get(el);
      if(!rendered){rendered={};ATTR_RENDERED.set(el,rendered);}
      if (!Object.prototype.hasOwnProperty.call(originals, attr) || (Object.prototype.hasOwnProperty.call(rendered,attr)&&el.getAttribute(attr)!==rendered[attr])) originals[attr] = el.getAttribute(attr);
      const original = originals[attr];
      const next = lang === 'ko' ? original : translatePreserveWhitespace(original, lang, attr==='aria-label'&&el.matches('.library-row-open-btn,.library-shelf-open-btn'));
      if (el.getAttribute(attr) !== next) el.setAttribute(attr, next);
      rendered[attr]=next;
    });
  });
}

function translateTextNodes(root, lang) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node || !node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if (isExcluded(node.parentElement)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(node => {
    if (!TEXT_ORIGINALS.has(node) || (TEXT_RENDERED.has(node)&&TEXT_RENDERED.get(node)!==node.nodeValue)) TEXT_ORIGINALS.set(node, node.nodeValue);
    const original = TEXT_ORIGINALS.get(node);
    const next = lang === 'ko' ? original : translatePreserveWhitespace(original, lang);
    if (node.nodeValue !== next) node.nodeValue = next;
    TEXT_RENDERED.set(node,next);
  });
}

function translatePreserveWhitespace(value, lang = 'en', preferTemplate=false) {
  const raw = String(value ?? '');
  const compact = raw.trim().replace(/\s+/g, ' ');
  if (!compact) return raw;
  const translated = (isCustomSiteLanguage(lang) || isSiteLanguagePack(lang))
    ? translateMessage(compact,activeTranslationMap || EN,EN_UI_SLOTS,0,preferTemplate)
    : lang === 'ko'
      ? compact
      : translateMessage(compact,EN,EN_UI_SLOTS,0,preferTemplate);
  if (!translated) return raw;
  const lead = raw.match(/^\s*/)?.[0] || '';
  const trail = raw.match(/\s*$/)?.[0] || '';
  return `${lead}${translated}${trail}`;
}

function isExcluded(node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
  return !!node.closest?.(EXCLUDED_TRANSLATION_SELECTOR);
}


let EN = Object.freeze({});
let EN_UI_SLOTS=Object.freeze({});
let translationSources = [];
function rebuildActiveTranslationMap(){
  const sources = [EN, activeSiteLanguageMap, activeCustomLanguageMap];
  if (sources.every((value, index) => value === translationSources[index])) return;
  translationSources = sources;
  activeTranslationMap = activeSiteLanguageMap || activeCustomLanguageMap
    ? Object.freeze({...EN,...(activeSiteLanguageMap || {}),...(activeCustomLanguageMap || {})})
    : EN;
}
let englishMapLoaded = false;
let englishMapPromise = null;

export function ensureEnglishMap(app) {
  if (englishMapLoaded) return Promise.resolve(EN);
  if (englishMapPromise) return englishMapPromise;
  englishMapPromise = import('./site-language-en.mjs')
    .then(module => {
      EN = module.EN && typeof module.EN === 'object' ? module.EN : Object.freeze({});
      EN_UI_SLOTS=module.EN_UI_SLOTS || Object.freeze({});
      englishMapLoaded = true;
      rebuildActiveTranslationMap();
      if (app) applySiteLanguage(app);
      else if(globalThis.document?.body)translateDocument(currentSiteLanguage());
      return EN;
    })
    .catch(error => {
      englishMapLoaded = false;
      console.warn?.('[txt-reader] English language map load failed', error);
      return EN;
    })
    .finally(() => { englishMapPromise = null; });
  return englishMapPromise;
}
