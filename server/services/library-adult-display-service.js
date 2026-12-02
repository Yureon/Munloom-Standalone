'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { atomicWriteJsonAsync, loadJsonWithBackupAsync } = require('../repositories/json-file-store');
const { safeUserId } = require('./user-state-service');
const {ADULT_TAG,isAdultTag}=require('./adult-content-tags');
const DEFAULT_ADULT_TAGS = Object.freeze([ADULT_TAG]);
const oldDefault = tags => tags.length===2 && tags.includes('고수위') && tags.includes('하렘');
const normalizeTag = value => String(value).normalize('NFKC').trim().replace(/^#+/, '').replace(/\s+/g, ' ').toLocaleLowerCase('ko-KR');
function invalid(message, statusCode = 400) { return Object.assign(new Error(message), { statusCode }); }
function normalizeTags(input) {
  if (!Array.isArray(input) || input.length > 64 || input.some(value => typeof value !== 'string' || !value.trim() || value.length > 100))
    throw invalid('성인 판별 태그는 최대 64개, 태그마다 100자까지 입력할 수 있습니다.');
  return [...new Set(input.map(normalizeTag).filter(Boolean))];
}
function createLibraryAdultDisplayService({ policyPath, userDataDir }) {
  if (!policyPath || !userDataDir) throw Error('adult display storage paths required');
  let legacyTags = null, legacyLoad = null;
  const preferences = new Map(), loads = new Map(), queues = new Map(), filtered = new WeakMap(), filtering = new WeakMap();
  async function readFile(filePath, maxBytes) {
    try { const stat = await fs.promises.stat(filePath); if (!stat.isFile() || stat.size > maxBytes) throw invalid('표시 설정 파일을 읽을 수 없습니다.', 503); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    const result = await loadJsonWithBackupAsync(filePath, null);
    if (!result.ok || !result.data || typeof result.data !== 'object') throw invalid('표시 설정 파일을 읽을 수 없습니다.', 503);
    return result.data;
  }
  function enqueue(key, action) {
    const task = (queues.get(key) || Promise.resolve()).catch(() => {}).then(action);
    const tail = task.catch(() => {}).finally(() => { if (queues.get(key) === tail) queues.delete(key); });
    queues.set(key, tail); return task;
  }
  // v924 global tags are a one-time migration seed, never a live account policy.
  async function readLegacyTags() {
    if (!legacyTags) {
      if (!legacyLoad) legacyLoad = readFile(policyPath, 32768).then(data => {
        const tags=data ? normalizeTags(data.tags) : [...DEFAULT_ADULT_TAGS];
        legacyTags=oldDefault(tags)?[...DEFAULT_ADULT_TAGS]:tags;
      }).finally(() => { legacyLoad = null; });
      await legacyLoad;
    }
    return [...legacyTags];
  }
  const preferencePath = id => path.join(userDataDir, safeUserId(id), 'library-display.json');
  const copy = value => ({ ...value, tags:[...value.tags] });
  function remember(id, value) {
    preferences.delete(id); preferences.set(id, copy(value));
    while (preferences.size > 128) preferences.delete(preferences.keys().next().value);
    return copy(value);
  }
  async function readRecord(userId) {
    const id = safeUserId(userId);
    if (preferences.has(id)) return remember(id, preferences.get(id));
    if (!loads.has(id)) loads.set(id, (async () => {
      const data = await readFile(preferencePath(id), 32768);
      if (data && typeof data.showAdultWorks !== 'boolean') throw invalid('계정 표시 설정을 읽을 수 없습니다.', 503);
      const untouchedOldDefault=Array.isArray(data?.tags) && !data.tagsUpdatedAt && oldDefault(normalizeTags(data.tags));
      const next = {
        showAdultWorks:data ? data.showAdultWorks : true,
        revision:String(data?.revision || 'default'),
        tags:untouchedOldDefault ? [...DEFAULT_ADULT_TAGS] : data?.tags === undefined ? await readLegacyTags() : normalizeTags(data.tags),
        tagRevision:String(untouchedOldDefault ? randomUUID() : data?.tagRevision || randomUUID()),
        tagsUpdatedAt:String(data?.tagsUpdatedAt || '')
      };
      // Serialize first access through loads; subsequent writes wait for migration.
      if (data?.tags === undefined || !data?.tagRevision || untouchedOldDefault) await atomicWriteJsonAsync(preferencePath(id), next);
      return remember(id, next);
    })().finally(() => loads.delete(id)));
    return copy(await loads.get(id));
  }
  const asPreference = value => ({ showAdultWorks:value.showAdultWorks, revision:value.revision });
  const asPolicy = value => ({ tags:[...value.tags], revision:value.tagRevision, updatedAt:value.tagsUpdatedAt });
  async function readPreference(userId) { return asPreference(await readRecord(userId)); }
  async function readPolicy(userId) { return asPolicy(await readRecord(userId)); }
  function updatePreference(userId, input) {
    return enqueue(`user:${safeUserId(userId)}`, async () => {
      if (typeof input?.showAdultWorks !== 'boolean') throw invalid('성인 표시 여부를 확인하세요.');
      const current = await readRecord(userId);
      const next = { ...current, showAdultWorks:input.showAdultWorks, revision:randomUUID() };
      await atomicWriteJsonAsync(preferencePath(userId), next);
      return asPreference(remember(safeUserId(userId), next));
    });
  }
  function updatePolicy(userId, input) {
    return enqueue(`user:${safeUserId(userId)}`, async () => {
      const tags = normalizeTags(input?.tags), current = await readRecord(userId);
      if (input?.expectedRevision !== current.tagRevision) throw invalid('다른 창에서 설정이 변경되었습니다. 다시 불러온 뒤 저장하세요.', 409);
      const next = { ...current, tags, tagRevision:randomUUID(), tagsUpdatedAt:new Date().toISOString() };
      await atomicWriteJsonAsync(preferencePath(userId), next);
      return asPolicy(remember(safeUserId(userId), next));
    });
  }
  async function filter(source, { preference, policy:rules, enrichNovel, userTags, metadataRevision = 0, tagRevision = '' }) {
    if (preference.showAdultWorks || !rules.tags.length) return source;
    let cache = filtered.get(source);
    if (!cache) { cache = new Map(); filtered.set(source, cache); }
    const key = JSON.stringify([rules.revision, rules.tags.map(normalizeTag), metadataRevision, tagRevision]);
    if (cache.has(key)) { const hit = cache.get(key); cache.delete(key); cache.set(key, hit); return hit; }
    let pending = filtering.get(source);
    if (!pending) { pending = new Map(); filtering.set(source, pending); }
    if (pending.has(key)) return pending.get(key);
    const task = build().finally(() => pending.delete(key)); pending.set(key, task); return task;
    async function build() {
      const compareTag=tag=>isAdultTag(tag)?ADULT_TAG:normalizeTag(tag);
      const adultTags = new Set(rules.tags.map(compareTag));
      const value = [];
      for (let index = 0; index < source.length; index++) {
        const novel = source[index];
        const enriched = enrichNovel(novel);
        const tags = [enriched.tags, enriched.genres, enriched.userTags, userTags(novel)].flatMap(values => Array.isArray(values) ? values : []);
        if (!tags.some(tag => adultTags.has(compareTag(tag)))) value.push(novel);
        if ((index + 1) % 512 === 0) await new Promise(resolve => setImmediate(resolve));
      }
      if (value.length > 160000) return value;
      cache.set(key, value);
      let refs = [...cache.values()].reduce((sum, rows) => sum + rows.length, 0);
      while (cache.size > 1 && (cache.size > 4 || refs > 160000)) { const oldest = cache.keys().next().value; refs -= cache.get(oldest).length; cache.delete(oldest); }
      return value;
    }
  }
  return { readPolicy, updatePolicy, readPreference, updatePreference, filter };
}
module.exports = { DEFAULT_ADULT_TAGS, normalizeTag, normalizeTags, createLibraryAdultDisplayService };
