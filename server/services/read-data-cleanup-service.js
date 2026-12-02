'use strict';
const crypto = require('crypto');
const { readLibraryForRequest } = require('./library-request-access');
const { readingWorkKey } = require('./work-reading-identity');
const {MAX_LIBRARY_ID_LENGTH,MAX_LIBRARY_RECORD_KEY_LENGTH}=require('../utils/library-identifiers');
const catalogs = new WeakMap();
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function cleanupError(statusCode, message) { return Object.assign(new Error(message), { statusCode }); }

function createReadDataCleanupCatalog(library) {
  if (!Array.isArray(library)) throw cleanupError(503, '서재 전체 목록을 확인할 수 없습니다.');
  if (catalogs.has(library)) return catalogs.get(library);
  const ids = new Set(), episodes = new Map(), workKeys = new Set();
  for (const novel of library) {
    for (const id of [novel?.id, ...(novel?.progressAliases || [])]) if (id) ids.add(String(id));
    if (novel?.isMultiFile) episodes.set(String(novel.id), new Set((novel.episodes || []).map(item => String(item.id))));
    const key = readingWorkKey(novel); if (key) workKeys.add(key);
  }
  const presentRecord = (novelId, episodeId = '') => ids.has(novelId) && (!episodeId || episodeId === 'single' || !episodes.has(novelId) || episodes.get(novelId).has(episodeId));
  const isMissing = (check, knownIds = new Set()) => {
    if (check.kind === 'novel') return !ids.has(check.novelId);
    if (check.kind === 'record') return !presentRecord(check.novelId, check.episodeId);
    if (check.kind === 'anchor') return !ids.has(check.novelId) && !workKeys.has(check.workKey);
    const body = String(check.key || '').startsWith('pos-') ? check.key.slice(4) : '';
    if (!body) return false;
    let novelId = '';
    for (let index = body.indexOf('-'); index >= 0; index = body.indexOf('-', index + 1)) {
      const candidate = body.slice(0, index);
      if (ids.has(candidate) || knownIds.has(candidate)) novelId = candidate;
    }
    if (!novelId) novelId = body.match(/^([a-f0-9]{16,128}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})-/i)?.[1] || body.match(/^(.+)-single(?:-\d+)?$/)?.[1] || '';
    if (!novelId) return false; // Unknown legacy key formats are preserved.
    if (!ids.has(novelId)) return true;
    const suffix = body.slice(novelId.length + 1), liveEpisodes = episodes.get(novelId);
    if (!liveEpisodes || suffix === 'single' || /^single-\d+$/.test(suffix)) return false;
    for (const episode of liveEpisodes) if (suffix === episode || (suffix.startsWith(`${episode}-`) && /^\d+$/.test(suffix.slice(episode.length + 1)))) return false;
    return true;
  };
  const value = { revision:hash([[...ids].sort(), [...episodes].map(([id, values]) => [id, [...values].sort()]).sort(), [...workKeys].sort()]), isMissing };
  catalogs.set(library, value);
  return value;
}

async function loadReadDataCleanupCatalog(libraryService) {
  const library = await readLibraryForRequest(libraryService);
  const status = libraryService.getCacheStatus?.()?.libraryCache;
  if (status && (status.refreshInProgress || status.asyncBuildInProgress || status.catalogDirty || status.lastRefreshError || status.lastSignatureCheckError)) {
    throw cleanupError(503, '서재 목록을 갱신 중이거나 확인하지 못했습니다. 새로고침 완료 후 다시 시도해 주세요.');
  }
  return createReadDataCleanupCatalog(library);
}

function validateCleanupChecks(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw cleanupError(400, '자동 정리 요청이 올바르지 않습니다.');
  const checks = body.checks || [];
  if (!Array.isArray(checks) || checks.length > 200) throw cleanupError(400, '자동 정리 확인 범위를 초과했습니다.');
  for (const check of checks) {
    if (!check || !['novel','record','position','anchor'].includes(check.kind)) throw cleanupError(400, '자동 정리 확인 항목이 올바르지 않습니다.');
    for (const [key, value] of Object.entries(check)) if (key !== 'kind' && (typeof value !== 'string' || value.length > (key==='key'?MAX_LIBRARY_RECORD_KEY_LENGTH:MAX_LIBRARY_ID_LENGTH))) throw cleanupError(400, '자동 정리 식별자가 올바르지 않습니다.');
  }
  return checks;
}

async function prepareReadDataCleanup(shared, body, catalog) {
  const rules = await import('../../public/scripts/rebuild/shared/read-data-cleanup.mjs');
  const checks = validateCleanupChecks(body);
  if (body.catalogRevision && body.catalogRevision !== catalog.revision) throw cleanupError(409, '서재 목록이 변경되었습니다. 자동 정리를 다시 실행해 주세요.');
  const allChecks = body.checksOnly === true ? [] : rules.buildReadDataCleanupChecks(shared);
  const knownIds = new Set([...allChecks, ...checks].map(check => check.novelId).filter(Boolean));
  const missing = check => catalog.isMissing(check, knownIds);
  const missingChecks = checks.filter(missing);
  if (body.checksOnly === true) return { success:true, catalogRevision:catalog.revision, missingChecks };
  const plan = rules.planReadDataCleanup(shared, missing), backup = rules.readDataCleanupBackup(shared, plan);
  const previewToken = hash([catalog.revision, backup]);
  return { rules, plan, backup, previewToken, catalogRevision:catalog.revision, missingChecks };
}
module.exports = { cleanupError, createReadDataCleanupCatalog, loadReadDataCleanupCatalog, prepareReadDataCleanup };
