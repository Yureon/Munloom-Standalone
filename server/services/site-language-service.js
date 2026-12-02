const fs = require('fs');
const path = require('path');
const { createHash, randomBytes } = require('node:crypto');
const { SITE_LANGUAGE_PACKS_DIR } = require('../config/paths');
const { readBundledLanguagePack, readBundledLanguagePackAsync, loadBundledLanguageIndex, languageDictionaryHash } = require('../resources/bundled-site-language-packs');
const bundledLanguageBaselines = require('../resources/language-bundle-baselines-v1022.json').languages;
const { loadJsonWithBackup, loadJsonWithBackupAsync, atomicWriteJsonSync, atomicWriteJsonAsync, durableRenameSync, durableRemoveSync, durableRenameAsync, durableRemoveAsync, fsyncDirectorySync, fsyncDirectoryAsync } = require('../repositories/json-file-store');

const TXT_READER_MULTI_SITE_LANGUAGE_SERVICE_PASS = 'v560-site-language-pack-service-pass';
const SITE_LANGUAGE_BUNDLE_FALLBACK_PASS = 'v564-site-language-bundle-fallback-pass';
const MAX_SITE_LANGUAGES = 80;
const MAX_LANGUAGE_ENTRIES = 6400;
// One bounded installed dictionary plus one bounded bundled dictionary.
const MAX_MERGED_LANGUAGE_ENTRIES = MAX_LANGUAGE_ENTRIES * 2;
const MAX_CACHED_DICTIONARIES = 4;
const EDIT_FIELDS = ['name', 'description', 'enabled'];
const MAP_FIELDS = ['map', 'translations', 'entries', 'rawMap', 'text'];
const rawStoredRecord = Symbol('raw stored language');
const BUNDLE_EDIT_ID = 'bundle';
const MAX_TEXT_KEY_LENGTH = 260;
const MAX_TEXT_VALUE_LENGTH = 800;

function siteLanguageError(statusCode, message, code = 'SITE_LANGUAGE_ERROR') {
  const err = new Error(message || code);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function normalizeLanguageId(value = '') {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^site:/, '')
    .replace(/^custom:/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function normalizeLanguageKey(key) {
  return String(key || '').trim().replace(/\s+/g, ' ').slice(0, MAX_TEXT_KEY_LENGTH);
}

function normalizeLanguageMap(input = {}, limit = MAX_LANGUAGE_ENTRIES) {
  const out = Object.create(null);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  let count=0;
  for (const [rawKey, rawValue] of Object.entries(input)) {
    if (count >= limit) break;
    const key = normalizeLanguageKey(rawKey);
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') continue;
    const value = String(rawValue ?? '').trim().replace(/\r\n/g, '\n').slice(0, MAX_TEXT_VALUE_LENGTH);
    if (!key || !value) continue;
    if(!Object.prototype.hasOwnProperty.call(out,key))count++;
    out[key] = value;
  }
  return out;
}

function isHistoricalBundle(stored) {
  if (stored.ownerDefinedMap) return false;
  const baseline = bundledLanguageBaselines[stored.id];
  if (!baseline) return false;
  const count = Object.keys(stored.map).length;
  const candidates = [baseline, ...(baseline.additional || [])].filter(item => count === item.entries);
  if (!candidates.length) return false;
  const digest = languageDictionaryHash(stored.map);
  return candidates.some(item => digest === item.sha256);
}

// Retain owner translations and flags while filling new bundled UI messages.
function mergeBundledLanguageDefaults(bundle, stored) {
  if (!bundle) return stored;
  if (!stored) return bundle;
  const unchangedOldBundle = isHistoricalBundle(stored) || isMarkedBundleCopy(stored);
  return { ...stored,
    // An exact copy of the previously shipped dictionary is safe to refresh in memory.
    // Any edited dictionary retains owner precedence; no installed file is rewritten.
    map:normalizeLanguageMap({ ...stored.map, ...Object.fromEntries(Object.entries(bundle.map || {}).filter(([key]) => unchangedOldBundle || !Object.prototype.hasOwnProperty.call(stored.map || {},key))) }, MAX_MERGED_LANGUAGE_ENTRIES),
    updatedAt:[String(bundle.updatedAt || ''),String(stored.updatedAt || '')].sort().pop()
  };
}

function parseLanguageMap(raw = '', limit = MAX_LANGUAGE_ENTRIES) {
  const text = String(raw || '').trim();
  if (!text) return {};
  if (text.startsWith('{')) return normalizeLanguageMap(JSON.parse(text), limit);
  const out = Object.create(null);
  let count=0;
  text.split(/\r?\n/).forEach(line => {
    if (count >= limit) return;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const separator = trimmed.includes('=>') ? '=>' : trimmed.includes('\t') ? '\t' : '=';
    const index = trimmed.indexOf(separator);
    if (index <= 0) return;
    const key = trimmed.slice(0, index).trim().replace(/\s+/g, ' ').slice(0, MAX_TEXT_KEY_LENGTH);
    const value = trimmed.slice(index + separator.length).trim().slice(0, MAX_TEXT_VALUE_LENGTH);
    if (key && value && !['__proto__','prototype','constructor'].includes(key)){if(!Object.prototype.hasOwnProperty.call(out,key))count++;out[key]=value;}
  });
  return normalizeLanguageMap(out, limit);
}

function readTranslationMap(input, limit) {
  return normalizeLanguageMap(input.map || input.translations || input.entries ||
    parseLanguageMap(input.rawMap || input.text || '', limit), limit);
}

function isMarkedBundleCopy(record) {
  return !record.ownerDefinedMap && !!record.bundleCopyHash &&
    languageDictionaryHash(record.map) === record.bundleCopyHash;
}

function isInstalledBundleCopy(record, bundle) {
  if (!bundle || record.ownerDefinedMap) return false;
  if (isMarkedBundleCopy(record)) return true;
  const keys = Object.keys(record.map);
  return record.createdAt === bundle.createdAt && keys.length === Object.keys(bundle.map).length &&
    keys.every(key => record.map[key] === bundle.map[key]);
}

function isOwnerEditId(value) {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

function setStoredMetadata(record, raw, keepRaw) {
  record.ownerEditId = isOwnerEditId(raw.ownerEditId) ? raw.ownerEditId :
    createHash('sha256').update(JSON.stringify(raw)).digest('hex');
  if (keepRaw) Object.defineProperty(record, rawStoredRecord, { value:raw });
}

function normalizeLanguageRecord(input = {}, { allowEmptyMap = false, rejectOversize = false } = {}) {
  if (!input || typeof input !== 'object') throw siteLanguageError(400, '언어팩 payload가 올바르지 않습니다.', 'SITE_LANGUAGE_INVALID_PAYLOAD');
  const id = normalizeLanguageId(input.id || input.code || input.value || '');
  if (!id) throw siteLanguageError(400, '언어팩 id/code가 필요합니다.', 'SITE_LANGUAGE_ID_REQUIRED');
  const name = String(input.name || input.label || id).trim().slice(0, 60) || id;
  const description = String(input.description || '').trim().slice(0, 240);
  const limit = MAX_LANGUAGE_ENTRIES + Number(rejectOversize);
  const map = readTranslationMap(input, limit);
  const count = Object.keys(map).length;
  if (rejectOversize && count > MAX_LANGUAGE_ENTRIES) {
    throw siteLanguageError(400, 'A language pack can contain at most ' + MAX_LANGUAGE_ENTRIES + ' translation overrides.', 'SITE_LANGUAGE_MAP_LIMIT');
  }
  if (!allowEmptyMap && !count) throw siteLanguageError(400, '언어팩에는 표시 문구가 1개 이상 필요합니다.', 'SITE_LANGUAGE_MAP_REQUIRED');
  const now = new Date().toISOString();
  return {
    id,
    name,
    description,
    enabled: input.enabled !== false,
    map,
    createdAt: String(input.createdAt || now),
    updatedAt: String(input.updatedAt || now),
    pass: TXT_READER_MULTI_SITE_LANGUAGE_SERVICE_PASS,
    ...(input.replacesEarlierOwnerMaps === true ? { replacesEarlierOwnerMaps:true } : {}),
    ...(input.ownerDefinedMap === true ? { ownerDefinedMap:true } : {}),
    ...(isOwnerEditId(input.bundleCopyHash) ? { bundleCopyHash:input.bundleCopyHash } : {})
  };
}

function mergeStoredLanguage(bundle, previous, record) {
  return mergeBundledLanguageDefaults(record.replacesEarlierOwnerMaps ? bundle : previous, record);
}

function resolveStoredLanguage(bundle, group) {
  return group.reduce((previous, { record }) => mergeStoredLanguage(bundle, previous, record), bundle);
}

function resolveOwnerMap(bundle, group) {
  let map = Object.create(null);
  for (const { record } of group) {
    if (record.replacesEarlierOwnerMaps) map = Object.create(null);
    const preserved = record[rawStoredRecord] ? readTranslationMap(record[rawStoredRecord], Infinity) : record.map;
    const stored = { ...record, map:preserved };
    if (isInstalledBundleCopy(stored, bundle)) continue;
    const historical = (bundle || Object.keys(map).length) && isHistoricalBundle(stored);
    for (const [key, value] of Object.entries(preserved)) {
      // A known stock copy previously deferred to bundle and earlier overrides.
      if (!historical || (!Object.hasOwn(map, key) && !Object.hasOwn(bundle?.map || {}, key))) {
        map[key] = value;
      }
    }
  }
  return map;
}

function invalidEdit() {
  return siteLanguageError(400, '언어팩 payload가 올바르지 않습니다.', 'SITE_LANGUAGE_INVALID_PAYLOAD');
}

function isEditObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function checkExpectedEdit(input, group, bundle) {
  if (!Object.hasOwn(input, 'expected')) return;
  const expected = input.expected;
  if (!isEditObject(expected) ||
      Object.keys(expected).some(key => key !== 'map' && key !== 'editIdentity' && !EDIT_FIELDS.includes(key))) throw invalidEdit();
  if (Object.hasOwn(expected, 'editIdentity') && expected.editIdentity !== BUNDLE_EDIT_ID &&
      !isOwnerEditId(expected.editIdentity)) throw invalidEdit();
  const changed = EDIT_FIELDS.filter(field => Object.hasOwn(input, field));
  const mapKeys = Object.keys(input.mapPatch || {});
  if (changed.some(field => !Object.hasOwn(expected, field)) ||
      (Object.hasOwn(expected, 'map') && !isEditObject(expected.map)) ||
      mapKeys.some(key => !Object.hasOwn(expected.map || {}, key))) throw invalidEdit();
  if (MAP_FIELDS.some(field => Object.hasOwn(input, field))) throw invalidEdit();
  const current = group.at(-1)?.record || bundle;
  const effectiveMap = mapKeys.length ? resolveStoredLanguage(bundle, group)?.map : null;
  const differentOwner = isOwnerEditId(expected.editIdentity) && expected.editIdentity !== current?.ownerEditId;
  if (!current || differentOwner || changed.some(field => input.expected[field] !== current[field]) ||
      mapKeys.some(key => expected.map[key] !== (effectiveMap?.[normalizeLanguageKey(key)] ?? null))) {
    throw siteLanguageError(409, '다른 창에서 설정이 변경되었습니다. 다시 불러온 뒤 저장하세요.', 'SITE_LANGUAGE_EDIT_CONFLICT');
  }
}

function prepareSavedLanguage(id, input, group, bundle, allowEmptyMap = !!bundle) {
  const existing = group.at(-1)?.record;
  const replacement = MAP_FIELDS.some(field => Object.hasOwn(input, field));
  const patch = input.mapPatch;
  if (patch !== undefined && (replacement || !isEditObject(patch))) throw invalidEdit();
  checkExpectedEdit(input, group, bundle);
  let map = existing?.map || {};
  if (patch !== undefined) {
    map = resolveOwnerMap(bundle, group);
    for (const [rawKey, value] of Object.entries(patch)) {
      const key = normalizeLanguageKey(rawKey);
      if (value === null) delete map[key];
      else map[key] = value;
    }
  }
  const writesTranslations = replacement || patch !== undefined;
  const record = normalizeLanguageRecord({
    ...(existing || bundle || {}),
    ...input,
    id,
    map:replacement ? input.map : map,
    createdAt:existing?.createdAt,
    updatedAt:new Date().toISOString(),
    ownerDefinedMap:writesTranslations || existing?.ownerDefinedMap,
    bundleCopyHash:writesTranslations ? undefined : existing?.bundleCopyHash,
    replacesEarlierOwnerMaps: existing?.replacesEarlierOwnerMaps || (group.length > 1 && writesTranslations)
  }, { allowEmptyMap:allowEmptyMap && !replacement, rejectOversize:writesTranslations });
  record.ownerEditId = existing?.ownerEditId || randomBytes(32).toString('hex');
  if (!writesTranslations && existing?.[rawStoredRecord]) {
    const data = { ...existing[rawStoredRecord], updatedAt:record.updatedAt, ownerEditId:record.ownerEditId };
    for (const field of EDIT_FIELDS) {
      if (Object.hasOwn(input, field)) data[field] = record[field];
    }
    return { record, data };
  }
  return { record, data:record };
}

function publicLanguageRecord(record = {}) {
  return {
    id: record.id || '',
    name: record.name || record.id || '',
    description: record.description || '',
    enabled: record.enabled !== false,
    map: normalizeLanguageMap(record.map || {}, MAX_MERGED_LANGUAGE_ENTRIES),
    updatedAt: record.updatedAt || '',
    source: record.source || (record.bundled ? 'bundle' : 'storage'),
    bundled: !!record.bundled,
    pass: TXT_READER_MULTI_SITE_LANGUAGE_SERVICE_PASS
  };
}

function createSiteLanguageService(options = {}) {
  const siteLanguagesDir = options.siteLanguagesDir;
  const bundledSiteLanguagesDir = options.bundledSiteLanguagesDir || null;
  const index = bundledSiteLanguagesDir && path.resolve(bundledSiteLanguagesDir) === SITE_LANGUAGE_PACKS_DIR
    ? loadBundledLanguageIndex()
    : null;
  const storedSummaries = new Map();
  const dictionaryCache = new Map();
  const pendingDictionaries = new Map();
  const logger = options.logger || console;
  let mutationQueue = Promise.resolve();
  let storageReconciled = false;
  let reconcilePromise;
  let indexedEntriesPending;
  if (!siteLanguagesDir) throw new Error('createSiteLanguageService requires siteLanguagesDir');

  function existsWithBackup(filePath) {
    return !!filePath && (fs.existsSync(filePath) || fs.existsSync(filePath + '.bak'));
  }

  async function existsWithBackupAsync(filePath) {
    return !!filePath && (await pathExists(filePath) || await pathExists(filePath + '.bak'));
  }

  function languageFileNames(names = []) {
    const canonical = new Set();
    for (const rawName of names) {
      const name = String(rawName || '');
      const lower = name.toLowerCase();
      if (lower.endsWith('.json')) canonical.add(name);
      else if (lower.endsWith('.json.bak')) canonical.add(name.slice(0, -4));
    }
    return Array.from(canonical).filter(name => !/^\.delete-[a-z0-9_-]+\.json$/.test(name)).sort();
  }

  function deleteJournalPath(id) { return path.join(siteLanguagesDir, `.delete-${normalizeLanguageId(id)}.json`); }

  function deletionJournalNames(entries) {
    return [...new Set(entries.filter(entry => entry.isFile() && /^\.delete-[a-z0-9_-]+\.json(?:\.bak)?$/.test(entry.name))
      .map(entry => entry.name.replace(/\.bak$/, '')))];
  }

  function isJournalFile(file) {
    return typeof file === 'string' && path.basename(file) === file && languageFileNames([file]).includes(file);
  }

  function journalTargets(loaded, name, entries) {
    const id = name.slice('.delete-'.length, -'.json'.length);
    const data = loaded.data;
    if (loaded.ok && normalizeLanguageId(data?.id) === id) {
      if (data.schemaVersion === 3 && Array.isArray(data.targets) && data.targets.length &&
          data.targets.every(target => target && typeof target.name === 'string' &&
            isJournalFile(target.name.replace(/\.bak$/, '')) &&
            typeof target.identity === 'string' && /^(?:-?\d+:){5}-?\d+$/.test(target.identity))) {
        return data.targets;
      }
      const files = data.schemaVersion === 1 ? [id + '.json'] : data.schemaVersion === 2 ? data.files : null;
      if (Array.isArray(files) && files.length && files.every(isJournalFile)) {
        // Versions 1 and 2 recorded names without a file identity.
        return entries.filter(entry => entry.isFile() && files.some(file =>
          entry.name === file || entry.name === file + '.bak' ||
          entry.name.startsWith(file + '.') && entry.name.endsWith('.deleting')))
          .map(entry => ({ name:entry.name }));
      }
    }
    throw siteLanguageError(500, '언어팩 파일을 읽을 수 없습니다.', 'SITE_LANGUAGE_DELETE_JOURNAL_INVALID');
  }

  function hasBundle(id) {
    return index ? index.has(id) : existsWithBackup(bundleFileForId(id));
  }

  async function hasBundleAsync(id) {
    return index ? index.has(id) : existsWithBackupAsync(bundleFileForId(id));
  }

  function reconcileDeletingFilesSync() {
    if (storageReconciled) return;
    fs.mkdirSync(siteLanguagesDir, { recursive:true });
    let entries = fs.readdirSync(siteLanguagesDir, { withFileTypes:true });
    for (const name of deletionJournalNames(entries)) {
      const journalPath = path.join(siteLanguagesDir, name);
      const loaded = loadJsonWithBackup(journalPath, null, { strictIO:true });
      for (const target of journalTargets(loaded, name, entries)) {
        const file = path.join(siteLanguagesDir, target.name);
        if (target.identity && fileIdentitySync(file) !== target.identity) continue;
        durableRemoveSync(file, { force:true });
      }
      durableRemoveSync(journalPath + '.bak', { force:true });
      durableRemoveSync(journalPath, { force:true });
    }
    entries = fs.readdirSync(siteLanguagesDir, { withFileTypes:true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.deleting')) continue;
      const match = entry.name.match(/^(.*\.json(?:\.bak)?)\.\d+\.\d+\.\d+\.deleting$/);
      if (!match) continue;
      const staged = path.join(siteLanguagesDir, entry.name);
      const original = path.join(siteLanguagesDir, match[1]);
      if (fs.lstatSync(original, { throwIfNoEntry:false })) durableRemoveSync(staged, { force:true });
      else durableRenameSync(staged, original);
    }
    fsyncDirectorySync(siteLanguagesDir);
    storageReconciled = true;
  }

  async function reconcileDeletingFilesAsync() {
    if (storageReconciled) return;
    await fs.promises.mkdir(siteLanguagesDir, { recursive:true });
    let entries = await fs.promises.readdir(siteLanguagesDir, { withFileTypes:true });
    for (const name of deletionJournalNames(entries)) {
      const journalPath = path.join(siteLanguagesDir, name);
      const loaded = await loadJsonWithBackupAsync(journalPath, null, { strictIO:true });
      for (const target of journalTargets(loaded, name, entries)) {
        const file = path.join(siteLanguagesDir, target.name);
        if (target.identity && await fileIdentity(file) !== target.identity) continue;
        await durableRemoveAsync(file, { force:true });
      }
      await durableRemoveAsync(journalPath + '.bak', { force:true });
      await durableRemoveAsync(journalPath, { force:true });
    }
    entries = await fs.promises.readdir(siteLanguagesDir, { withFileTypes:true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.deleting')) continue;
      const match = entry.name.match(/^(.*\.json(?:\.bak)?)\.\d+\.\d+\.\d+\.deleting$/);
      if (!match) continue;
      const staged = path.join(siteLanguagesDir, entry.name);
      const original = path.join(siteLanguagesDir, match[1]);
      if (await fileIdentity(original)) await durableRemoveAsync(staged, { force:true });
      else await durableRenameAsync(staged, original);
    }
    await fsyncDirectoryAsync(siteLanguagesDir);
    storageReconciled = true;
  }

  function ensureDir() {
    fs.mkdirSync(siteLanguagesDir, { recursive: true });
    reconcileDeletingFilesSync();
  }

  function requireLanguageId(id) {
    const normalized = normalizeLanguageId(id);
    if (!normalized) throw siteLanguageError(400, '언어팩 id가 올바르지 않습니다.', 'SITE_LANGUAGE_ID_REQUIRED');
    return normalized;
  }

  function fileForId(id) {
    const normalized = requireLanguageId(id);
    return path.join(siteLanguagesDir, `${normalized}.json`);
  }

  function bundleFileForId(id) {
    if (!bundledSiteLanguagesDir) return null;
    const normalized = normalizeLanguageId(id);
    if (!normalized) throw siteLanguageError(400, '언어팩 id가 올바르지 않습니다.', 'SITE_LANGUAGE_ID_REQUIRED');
    if (index && !index.has(normalized)) return null;
    return path.join(bundledSiteLanguagesDir, normalized + (index ? '.mjs' : '.json'));
  }

  function readFile(filePath, source = 'storage', strictIO = false, keepRaw = false) {
    const loaded = source === 'bundle' && index
      ? { ok:true, data:readBundledLanguagePack(filePath) }
      : loadJsonWithBackup(filePath, null, { strictIO });
    if (!loaded.ok) throw siteLanguageError(500, '언어팩 파일을 읽을 수 없습니다.', 'SITE_LANGUAGE_READ_FAILED');
    if (!strictIO && source === 'storage' && loaded.source === 'backup') {
      try { atomicWriteJsonSync(filePath, loaded.data); }
      catch (error) { logger?.warn?.('site language backup recovery heal failed:', path.basename(filePath), error.message); }
    }
    const id = emptyStoredLanguageId(loaded.data, source);
    const allowEmptyMap = id && hasBundle(id);
    const record = normalizeLanguageRecord(loaded.data, { allowEmptyMap });
    if (source === 'storage') setStoredMetadata(record, loaded.data, keepRaw);
    record.source = source;
    record.bundled = source === 'bundle';
    return record;
  }

  function readDirectoryRecords(dir, source = 'storage') {
    const out = [];
    if (!dir || !fs.existsSync(dir)) return out;
    const files = source === 'bundle' && index
      ? [...index.keys()].map(id => id + '.mjs')
      : languageFileNames(fs.readdirSync(dir));
    for (const name of files) {
      if (out.length >= MAX_SITE_LANGUAGES) break;
      try {
        out.push(readFile(path.join(dir, name), source));
      } catch (err) {
        if (logger && typeof logger.warn === 'function') logger.warn('site language pack skipped:', name, err.message);
      }
    }
    return out;
  }

  function allRecords() {
    ensureDir();
    const bundles = new Map(readDirectoryRecords(bundledSiteLanguagesDir, 'bundle').map(record => [record.id, record]));
    const byId = new Map(bundles);
    for (const record of readDirectoryRecords(siteLanguagesDir, 'storage')) {
      byId.set(record.id, mergeStoredLanguage(bundles.get(record.id), byId.get(record.id), record));
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric:true, sensitivity:'base' }));
  }

  function listLanguages({ includeDisabled = true } = {}) {
    return allRecords()
      .filter(record => includeDisabled || record.enabled !== false)
      .slice(0, MAX_SITE_LANGUAGES)
      .map(publicLanguageRecord);
  }

  function emptyStoredLanguageId(data, source) {
    if (source !== 'storage' || !data?.map || Object.keys(data.map).length) return '';
    return normalizeLanguageId(data.id || data.code || data.value);
  }

  function readStoredGroup(id, includeOverflow = false, strictIO = false) {
    const files = fs.readdirSync(siteLanguagesDir, { withFileTypes:true }).filter(entry => entry.isFile());
    const names = languageFileNames(files.map(entry => entry.name));
    const group = [];
    for (const name of includeOverflow ? names : names.slice(0, MAX_SITE_LANGUAGES)) {
      const file = path.join(siteLanguagesDir, name);
      try {
        const signature = includeOverflow ? fileIdentitySync(file) + '/' + fileIdentitySync(file + '.bak') : '';
        const record = readFile(file, 'storage', strictIO, strictIO);
        if (record.id !== id) continue;
        if (includeOverflow && signature !== fileIdentitySync(file) + '/' + fileIdentitySync(file + '.bak')) {
          throw deletionConflict();
        }
        group.push({ file, record, signature });
      } catch (error) {
        if (strictIO) throw error;
        logger?.warn?.('site language pack skipped:', name, error.message);
      }
    }
    return group;
  }

  function readBundle(id) {
    const file = bundleFileForId(id);
    if (!existsWithBackup(file)) return null;
    try { return readFile(file, 'bundle'); }
    catch (error) { logger?.warn?.('site language bundle defaults unavailable:', id, error.message); return null; }
  }

  function missingLanguage(bundle) {
    if (bundle) return siteLanguageError(403, '기본 제공 언어팩은 삭제할 수 없습니다.', 'BUNDLED_SITE_LANGUAGE_READ_ONLY');
    return siteLanguageError(404, '언어팩을 찾을 수 없습니다.', 'SITE_LANGUAGE_NOT_FOUND');
  }

  function savedPayload(record, input, group, bundle) {
    const payload = { ok:true, pass:TXT_READER_MULTI_SITE_LANGUAGE_SERVICE_PASS,
      language:publicLanguageRecord({ ...record, source:'storage', bundled:false }), editIdentity:record.ownerEditId };
    if (input.expected && input.mapPatch) {
      const updated = [...group.slice(0, -1), { record }];
      const map = resolveStoredLanguage(bundle, updated).map;
      payload.appliedMap = Object.fromEntries(Object.keys(input.mapPatch).map(key => [key, map[normalizeLanguageKey(key)] ?? null]));
    }
    return payload;
  }

  function getLanguage(id) {
    ensureDir();
    const normalized = requireLanguageId(id);
    const record = resolveStoredLanguage(readBundle(normalized), readStoredGroup(normalized));
    if (!record) throw missingLanguage(false);
    return publicLanguageRecord(record);
  }

  function occupiedFile() {
    return siteLanguageError(409, 'This filename belongs to another language pack.', 'SITE_LANGUAGE_FILE_OCCUPIED');
  }

  function saveLanguage(input = {}, cb = () => {}) {
    let payload;
    try {
      ensureDir();
      const id = normalizeLanguageId(input.id || input.code || '');
      const canonical = fileForId(id);
      const group = readStoredGroup(id, false, true);
      if (!group.length && existsWithBackup(canonical)) throw occupiedFile();
      const bundle = readBundle(id);
      const { record, data } = prepareSavedLanguage(id, input, group, bundle);
      atomicWriteJsonSync(group.at(-1)?.file || canonical, data, { strictIO:true });
      indexedEntriesPending = undefined;
      payload = savedPayload(record, input, group, bundle);
    } catch (error) {
      cb(error);
      return null;
    }
    cb(null, payload);
    return payload;
  }

  function deletionPayload(group, bundle) {
    return { ok:true, pass:TXT_READER_MULTI_SITE_LANGUAGE_SERVICE_PASS,
      deletedLanguage:publicLanguageRecord(resolveStoredLanguage(bundle, group)) };
  }

  function deletionConflict() {
    return siteLanguageError(409, '다른 창에서 설정이 변경되었습니다. 다시 불러온 뒤 저장하세요.', 'SITE_LANGUAGE_DELETE_CONFLICT');
  }

  function deletionRevision(files, signature) {
    return createHash('sha256').update(JSON.stringify([files.map(file => path.basename(file)), signature])).digest('hex');
  }

  function deletionJournal(id, group, expectedRevision) {
    const files = group.map(entry => entry.file);
    const signature = group.map(entry => entry.signature).join('/');
    if (!group.length || expectedRevision !== undefined && expectedRevision !== deletionRevision(files, signature)) {
      throw deletionConflict();
    }
    const targets = [];
    for (const { file, signature:pair } of group) {
      const [primary, backup] = pair.split('/');
      if (primary) targets.push({ name:path.basename(file), identity:primary });
      if (backup) targets.push({ name:path.basename(file) + '.bak', identity:backup });
    }
    if (!targets.length) throw deletionConflict();
    return { schemaVersion:3, id, targets, createdAt:new Date().toISOString() };
  }

  function deleteLanguage(id, cb = () => {}) {
    let payload;
    try {
      ensureDir();
      const normalized = requireLanguageId(id);
      const group = readStoredGroup(normalized, true, true);
      const bundle = readBundle(normalized);
      if (!group.length) throw missingLanguage(bundle);
      payload = deletionPayload(group, bundle);
      storageReconciled = false;
      atomicWriteJsonSync(deleteJournalPath(normalized), deletionJournal(normalized, group), { strictIO:true });
      reconcileDeletingFilesSync();
      indexedEntriesPending = undefined;
    } catch (error) {
      cb(error);
      return null;
    }
    cb(null, payload);
    return payload;
  }

  async function ensureDirAsync() {
    if (storageReconciled) return;
    reconcilePromise ??= reconcileDeletingFilesAsync().finally(() => { reconcilePromise = undefined; });
    await reconcilePromise;
  }

  async function pathExists(filePath) {
    if (!filePath) return false;
    try { await fs.promises.access(filePath, fs.constants.F_OK); return true; }
    catch { return false; }
  }

  async function readFileAsync(filePath, source = 'storage', strictIO = false, keepRaw = false) {
    const loaded = source === 'bundle' && index
      ? { ok:true, data:await readBundledLanguagePackAsync(filePath) }
      : await loadJsonWithBackupAsync(filePath, null, { strictIO });
    if (!loaded.ok) throw siteLanguageError(500, '언어팩 파일을 읽을 수 없습니다.', 'SITE_LANGUAGE_READ_FAILED');
    // Backup-only records stay readable. The next successful save restores the primary.
    // Reads must not recreate a file that an in-flight delete has removed.
    const id = emptyStoredLanguageId(loaded.data, source);
    const allowEmptyMap = id && await hasBundleAsync(id);
    const record = normalizeLanguageRecord(loaded.data, { allowEmptyMap });
    if (source === 'storage') setStoredMetadata(record, loaded.data, keepRaw);
    record.source = source;
    record.bundled = source === 'bundle';
    return record;
  }

  async function readLanguageFileNamesAsync(dir) {
    try {
      const entries = await fs.promises.readdir(dir, { withFileTypes:true });
      return languageFileNames(entries.filter(entry => entry.isFile()).map(entry => entry.name));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  async function readDirectoryRecordsAsync(dir, source = 'storage', trackFiles = false) {
    if (!dir) return [];
    const files = source === 'bundle' && index
      ? [...index.keys()].map(id => id + '.mjs')
      : await readLanguageFileNamesAsync(dir);
    const records = await Promise.all(files.slice(0, MAX_SITE_LANGUAGES).map(async (name) => {
      const file = path.join(dir, name);
      try {
        const signature = trackFiles ? await filesSignature([file]) : '';
        const record = await readFileAsync(file, source, trackFiles);
        if (trackFiles) record.storageEntry = { file, signature };
        return record;
      }
      catch (error) {
        if (logger && typeof logger.warn === 'function') logger.warn('site language pack skipped:', name, error.message);
        return null;
      }
    }));
    return records.filter(Boolean);
  }

  async function allRecordsAsync(trackFiles = false) {
    await ensureDirAsync();
    const [bundled, stored] = await Promise.all([
      readDirectoryRecordsAsync(bundledSiteLanguagesDir, 'bundle'),
      readDirectoryRecordsAsync(siteLanguagesDir, 'storage', trackFiles)
    ]);
    const bundles = new Map(bundled.map(record => [record.id, record]));
    const byId = new Map(bundles);
    const groups = new Map();
    for (const record of stored) {
      byId.set(record.id, mergeStoredLanguage(bundles.get(record.id), byId.get(record.id), record));
      if (trackFiles) {
        if (!groups.has(record.id)) groups.set(record.id, []);
        groups.get(record.id).push(record.storageEntry);
      }
    }
    for (const [id, entries] of groups) {
      byId.get(id).deleteRevision = deletionRevision(entries.map(entry => entry.file),
        entries.map(entry => entry.signature).join('/'));
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric:true, sensitivity:'base' }));
  }

  async function mergeIndexedBundleDefaults(stored) {
    const entry = index.get(stored.id);
    if (!entry) return stored;
    if (entry.dictionaryHash && Object.keys(stored.map).length === entry.summary.entryCount &&
        languageDictionaryHash(stored.map) === entry.dictionaryHash) {
      // Matching contents need no bundled read. Owner metadata still comes from storage.
      const updatedAt = stored.updatedAt > entry.summary.updatedAt ? stored.updatedAt : entry.summary.updatedAt;
      return { ...stored, updatedAt };
    }
    let bundle;
    try { bundle = await readFileAsync(bundleFileForId(stored.id), 'bundle'); }
    catch (error) { logger?.warn?.('site language bundle defaults unavailable:', stored.id, error.message); }
    return mergeBundledLanguageDefaults(bundle, stored);
  }

  async function readMergedStoredLanguages(files, expectedId) {
    let merged;
    for (const file of files) {
      const stored = await readFileAsync(file, 'storage', true);
      if (expectedId !== undefined && stored.id !== expectedId) continue;
      merged = merged && !stored.replacesEarlierOwnerMaps
        ? mergeStoredLanguage(null, merged, stored)
        : await mergeIndexedBundleDefaults(stored);
    }
    return merged;
  }

  function statIdentity(stat) {
    return stat ? [stat.dev, stat.ino, stat.mode, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') : '';
  }

  function fileIdentitySync(file) {
    return statIdentity(fs.lstatSync(file, { bigint:true, throwIfNoEntry:false }));
  }

  async function fileIdentity(file) {
    try {
      const stat = await fs.promises.lstat(file, { bigint:true });
      return statIdentity(stat);
    } catch (error) {
      if (error.code === 'ENOENT') return '';
      throw error;
    }
  }

  async function filesSignature(files) {
    return (await Promise.all(files.flatMap(file => [
      fileIdentity(file), fileIdentity(file + '.bak')
    ]))).join('/');
  }

  function cachedDictionary(key, read) {
    if (dictionaryCache.has(key)) {
      const record = dictionaryCache.get(key);
      dictionaryCache.delete(key);
      dictionaryCache.set(key, record);
      return record;
    }
    let pending = pendingDictionaries.get(key);
    if (!pending) {
      pending = read().then(record => {
        if (record) {
          dictionaryCache.set(key, record);
          if (dictionaryCache.size > MAX_CACHED_DICTIONARIES) {
            dictionaryCache.delete(dictionaryCache.keys().next().value);
          }
        }
        return record;
      }).finally(() => pendingDictionaries.delete(key));
      pendingDictionaries.set(key, pending);
    }
    return pending;
  }

  async function storedSummary(files, expectedId) {
    const key = files.join('\0');
    const signature = await filesSignature(files);
    const cached = storedSummaries.get(key);
    if (cached?.signature === signature) return cached.summary;
    const summary = readMergedStoredLanguages(files, expectedId).then(record => {
      if (!record) return null;
      const { map, ...fields } = publicLanguageRecord(record);
      return { signature, summary:{ ...fields, entryCount:Object.keys(map).length } };
    });
    const entry = { signature, summary };
    storedSummaries.set(key, entry);
    let result;
    try {
      result = await summary;
      return result;
    } finally {
      if (!result && storedSummaries.get(key) === entry) storedSummaries.delete(key);
    }
  }

  async function readIndexedEntries() {
    await ensureDirAsync();
    const paths = (await readLanguageFileNamesAsync(siteLanguagesDir)).slice(0, MAX_SITE_LANGUAGES)
      .map(name => path.join(siteLanguagesDir, name));
    const groups = new Map();
    const overrides = await Promise.all(paths.map(async file => {
      try { return { file, ...await storedSummary([file]) }; }
      catch (error) {
        logger?.warn?.('site language pack skipped:', path.basename(file), error.message);
        return null;
      }
    }));
    for (const entry of overrides) {
      if (!entry?.summary) continue;
      const { file, summary, signature } = entry;
      const group = groups.get(summary.id);
      if (group) group.files.push(file);
      else groups.set(summary.id, { files:[file], summary, signature });
    }
    const cacheKeys = new Set(paths);
    const entries = new Map(Array.from(index, ([id, { summary }]) => [id, { summary }]));
    for (const [id, group] of groups) {
      const { files } = group;
      if (files.length === 1) {
        entries.set(id, group);
        continue;
      }
      // Match the legacy full-list merge order, including metadata from the last file.
      cacheKeys.add(files.join('\0'));
      try {
        const stored = await storedSummary(files, id);
        if (stored) entries.set(id, { files, ...stored });
      } catch (error) {
        logger?.warn?.('site language pack skipped:', id, error.message);
      }
    }
    for (const key of storedSummaries.keys()) if (!cacheKeys.has(key)) storedSummaries.delete(key);
    return entries;
  }

  function indexedEntries() {
    if (!indexedEntriesPending) {
      const pending = readIndexedEntries().finally(() => {
        if (indexedEntriesPending === pending) indexedEntriesPending = undefined;
      });
      indexedEntriesPending = pending;
    }
    return indexedEntriesPending;
  }

  async function listIndexedLanguages(selected, includeDisabled, includeEditIdentity) {
    const entries = await indexedEntries();
    const visible = [...entries.values()]
      .filter(({ summary }) => includeDisabled || summary.enabled)
      .sort((a, b) => a.summary.name.localeCompare(b.summary.name, 'ko', { numeric:true, sensitivity:'base' }))
      .slice(0, MAX_SITE_LANGUAGES);
    const result = [];
    for (const { files, summary, signature } of visible) {
      const deletion = includeEditIdentity && files ? { deleteRevision:deletionRevision(files, signature) } : {};
      if (summary.id !== selected) {
        result.push({ ...summary, ...deletion, map:{}, dictionaryPending:true });
        continue;
      }
      try {
        const key = files ? JSON.stringify([selected, files, signature]) : 'bundle:' + selected;
        const record = await cachedDictionary(key, () => files
          ? readMergedStoredLanguages(files, selected)
          : readFileAsync(bundleFileForId(selected), 'bundle'));
        if (!record || record.id !== selected || (!includeDisabled && record.enabled === false)) continue;
        const language = publicLanguageRecord(record);
        result.push({ ...language, ...deletion, entryCount:Object.keys(language.map).length,
          ...(includeEditIdentity ? { editIdentity:record.ownerEditId || BUNDLE_EDIT_ID } : {}) });
      } catch (error) {
        logger?.warn?.('site language pack skipped:', selected, error.message);
      }
    }
    return result;
  }

  async function listLanguagesAsync({ includeDisabled = true, selected, includeEditIdentity = false } = {}) {
    await mutationQueue.catch(() => {});
    if (index && typeof selected === 'string') return listIndexedLanguages(selected, includeDisabled, includeEditIdentity);
    return (await allRecordsAsync(includeEditIdentity))
      .filter(record => includeDisabled || record.enabled !== false)
      .slice(0, MAX_SITE_LANGUAGES)
      .map(record => ({
        ...publicLanguageRecord(record),
        ...(record.deleteRevision ? { deleteRevision:record.deleteRevision } : {}),
        ...(includeEditIdentity && record.id === selected ? { editIdentity:record.ownerEditId || BUNDLE_EDIT_ID } : {})
      }));
  }

  async function readStoredGroupAsync(id, includeOverflow = false, strictIO = false) {
    const names = await readLanguageFileNamesAsync(siteLanguagesDir);
    const cap = includeOverflow ? names.length : Math.min(names.length, MAX_SITE_LANGUAGES);
    const group = [];
    for (let start = 0; start < cap; start += MAX_SITE_LANGUAGES) {
      const entries = await Promise.all(names.slice(start, Math.min(cap, start + MAX_SITE_LANGUAGES)).map(async name => {
        const file = path.join(siteLanguagesDir, name);
        try {
          const cached = storedSummaries.get(file);
          const signature = (cached || includeOverflow) ? await filesSignature([file]) : '';
          if (cached && cached.signature === signature) {
            const entry = await cached.summary.catch(() => null);
            if (entry && entry.summary.id !== id) return null;
          }
          const record = await readFileAsync(file, 'storage', strictIO, strictIO);
          if (record.id !== id) return null;
          if (includeOverflow && signature !== await filesSignature([file])) throw deletionConflict();
          return { file, record, signature };
        } catch (error) {
          if (strictIO) throw error;
          logger?.warn?.('site language pack skipped:', name, error.message);
          return null;
        }
      }));
      group.push(...entries.filter(Boolean));
    }
    return group;
  }

  async function readBundleAsync(id) {
    const file = bundleFileForId(id);
    if (!await existsWithBackupAsync(file)) return null;
    try { return await readFileAsync(file, 'bundle'); }
    catch (error) { logger?.warn?.('site language bundle defaults unavailable:', id, error.message); return null; }
  }

  async function getLanguageAsync(id) {
    await mutationQueue.catch(() => {});
    await ensureDirAsync();
    const normalized = requireLanguageId(id);
    const [bundle, group] = await Promise.all([readBundleAsync(normalized), readStoredGroupAsync(normalized)]);
    const record = resolveStoredLanguage(bundle, group);
    if (!record) throw missingLanguage(false);
    return publicLanguageRecord(record);
  }

  function serializeMutation(operation) {
    const task = mutationQueue.catch(() => {}).then(operation);
    mutationQueue = task;
    return task;
  }

  async function saveLanguageAsync(input = {}) {
    return serializeMutation(async () => {
      await ensureDirAsync();
      const id = normalizeLanguageId(input.id || input.code || '');
      const canonical = fileForId(id);
      const group = await readStoredGroupAsync(id, false, true);
      if (!group.length && await existsWithBackupAsync(canonical)) throw occupiedFile();
      const bundle = !group.length || input.mapPatch !== undefined ? await readBundleAsync(id) : null;
      const allowEmptyMap = !!bundle || (group.length > 0 && await hasBundleAsync(id));
      const { record, data } = prepareSavedLanguage(id, input, group, bundle, allowEmptyMap);
      await atomicWriteJsonAsync(group.at(-1)?.file || canonical, data, { strictIO:true });
      indexedEntriesPending = undefined;
      return savedPayload(record, input, group, bundle);
    });
  }

  async function deleteLanguageAsync(id, expectedRevision) {
    return serializeMutation(async () => {
      if (expectedRevision !== undefined && !isOwnerEditId(expectedRevision)) throw invalidEdit();
      await ensureDirAsync();
      const normalized = requireLanguageId(id);
      const [bundle, group] = await Promise.all([readBundleAsync(normalized), readStoredGroupAsync(normalized, true, true)]);
      if (!group.length && expectedRevision === undefined) throw missingLanguage(bundle);
      const journal = deletionJournal(normalized, group, expectedRevision);
      const payload = deletionPayload(group, bundle);
      storageReconciled = false;
      indexedEntriesPending = undefined;
      await atomicWriteJsonAsync(deleteJournalPath(normalized), journal, { strictIO:true });
      await ensureDirAsync();
      return payload;
    });
  }

  return {
    pass: TXT_READER_MULTI_SITE_LANGUAGE_SERVICE_PASS,
    ensureDir,
    listLanguages,
    listLanguagesAsync,
    listPublicLanguages: () => listLanguages({ includeDisabled: false }),
    listPublicLanguagesAsync: options => listLanguagesAsync({ ...options, includeDisabled:false }),
    getLanguage,
    getLanguageAsync,
    saveLanguage,
    saveLanguageAsync,
    deleteLanguage,
    deleteLanguageAsync,
    normalizeLanguageId,
    normalizeLanguageMap,
    parseLanguageMap,
    normalizeLanguageRecord
  };
}

module.exports = {
  TXT_READER_MULTI_SITE_LANGUAGE_SERVICE_PASS,
  SITE_LANGUAGE_BUNDLE_FALLBACK_PASS,
  MAX_SITE_LANGUAGES,
  MAX_LANGUAGE_ENTRIES,
  normalizeLanguageId,
  normalizeLanguageMap,
  parseLanguageMap,
  normalizeLanguageRecord,
  publicLanguageRecord,
  createSiteLanguageService
};
