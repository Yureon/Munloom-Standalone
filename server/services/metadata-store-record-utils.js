'use strict';

const fs = require('fs');
const {withAdultTag}=require('./adult-content-tags');
const crypto = require('crypto');
const {sourceAlias}=require('./metadata-source-identity');
const { cleanMetadataSearchTitle } = require('./metadata-search-terms');

const METADATA_FIELDS = Object.freeze(['title','author','synopsis','genres','tags','publicationStatus','publicationYear','sourceLanguage','cover']);

function nowIso() { return new Date().toISOString(); }
function id(prefix = '') { return `${prefix}${crypto.randomBytes(12).toString('hex')}`; }
function normalizeText(value, max = 1000) { return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
function normalizeList(value, maxItems = 40, maxLength = 100) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(value) ? value : []) {
    const item = normalizeText(raw, maxLength).replace(/^#+/, '');
    const key = item.toLocaleLowerCase('ko-KR');
    if (!item || seen.has(key)) continue;
    seen.add(key); out.push(item);
    if (out.length >= maxItems) break;
  }
  return out;
}
function aliasList(novel) {
  return Array.from(new Set([novel && novel.id, sourceAlias(novel), ...(Array.isArray(novel && novel.progressAliases) ? novel.progressAliases : [])].map(value=>String(value||'')).filter(Boolean))).slice(0, 256);
}
function normalizeWorkKey(title, author = '') {
  const cleanTitle = cleanMetadataSearchTitle(String(title || '')) || normalizeText(title, 300);
  const raw = `${cleanTitle.normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/[^\p{L}\p{N}]+/gu, '')}|${normalizeText(author, 120).normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/[^\p{L}\p{N}]+/gu, '')}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}
function sanitizeExtracted(value = {}) {
  const year = Number(value.publicationYear);
  return {
    title:normalizeText(value.title, 300),
    originalTitle:normalizeText(value.originalTitle, 300) || null,
    author:normalizeText(value.author, 160) || null,
    synopsis:normalizeText(value.synopsis, 8000) || null,
    genres:normalizeList(value.genres, 24, 100),
    tags:normalizeList(withAdultTag(value.tags), 40, 100),
    publicationStatus:normalizeText(value.publicationStatus, 80) || null,
    publicationYear:Number.isInteger(year) && year >= 1000 && year <= 3000 ? year : null,
    sourceLanguage:normalizeText(value.sourceLanguage, 24) || null,
    coverRemoteUrl:normalizeText(value.coverUrl || value.coverRemoteUrl, 2048) || null,
    coverRemoteUrls:normalizeList([value.coverUrl || value.coverRemoteUrl, ...(value.coverFallbackUrls || value.coverRemoteUrls || [])].filter(Boolean), 3, 2048),
    coverAssetId:normalizeText(value.coverAssetId, 128) || null,
    coverUrl:normalizeText(value.coverUrlLocal, 2048) || null,
    sourceUrl:normalizeText(value.sourceUrl, 2048),
    remoteId:normalizeText(value.remoteId, 160),
    rawSha256:normalizeText(value.rawSha256, 128)
  };
}

function candidateRecency(candidate) {
  return String(candidate && (candidate.updatedAt || candidate.createdAt) || '');
}

function boundedInteger(value, fallback, min, max) {
  const parsed = Number(value);
  return Math.max(min, Math.min(max, Number.isFinite(parsed) ? Math.floor(parsed) : fallback));
}
function candidateTimestampMs(candidate) {
  const parsed = Date.parse(String(candidate && (candidate.updatedAt || candidate.createdAt) || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}
function fileBytesSync(filePath) {
  try {
    const stat = fs.lstatSync(filePath);
    return stat.isFile() && !stat.isSymbolicLink() ? Math.max(0, Number(stat.size) || 0) : 0;
  } catch (_error) { return 0; }
}

function yieldToEventLoop() {
  return new Promise(resolve => setImmediate(resolve));
}

function cleanupCandidateComparator(left, right) {
  return candidateTimestampMs(right) - candidateTimestampMs(left)
    || Number(right && right.matchScore || 0) - Number(left && left.matchScore || 0)
    || String(right && right.id || '').localeCompare(String(left && left.id || ''));
}

function retainBoundedCandidate(map, key, candidate, limit) {
  if (limit <= 0) return;
  const list = map.get(key) || [];
  let insertAt = list.length;
  for (let index = 0; index < list.length; index += 1) {
    if (cleanupCandidateComparator(candidate, list[index]) < 0) {
      insertAt = index;
      break;
    }
  }
  list.splice(insertAt, 0, candidate);
  if (list.length > limit) list.length = limit;
  map.set(key, list);
}

function estimateCandidateLogicalBytes(candidate) {
  try { return Buffer.byteLength(JSON.stringify(candidate), 'utf8'); }
  catch { return 0; }
}

function availableMetadataFields(data = {}) {
  return METADATA_FIELDS.filter(field => {
    if (field === 'cover') return !!(data.coverAssetId && data.coverUrl);
    const value = data[field];
    return Array.isArray(value) ? value.length > 0 : value != null && String(value).trim() !== '';
  });
}
function selectMetadataFields(data = {}, fields) {
  const available = new Set(availableMetadataFields(data));
  const requested = Array.isArray(fields)
    ? Array.from(new Set(fields.map(String).filter(field => METADATA_FIELDS.includes(field))))
    : Array.from(available);
  if (!requested.length) throw Object.assign(new Error('at least one metadata field must be selected'), { code:'METADATA_FIELDS_REQUIRED' });
  const unavailable = requested.filter(field => !available.has(field));
  if (unavailable.length) throw Object.assign(new Error(`selected metadata fields are unavailable: ${unavailable.join(', ')}`), { code:'METADATA_FIELDS_INVALID', fields:unavailable });
  return requested;
}
function normalizeFingerprintList(value, maxItems = 40, maxLength = 100) {
  return normalizeList(value, maxItems, maxLength)
    .map(item => item.normalize('NFKC').toLocaleLowerCase('ko-KR'))
    .sort((a,b) => a.localeCompare(b, 'ko'));
}
function metadataContentFingerprint(value = {}) {
  const year = Number(value.publicationYear);
  const payload = {
    title:normalizeText(value.title, 300).normalize('NFKC').toLocaleLowerCase('ko-KR'),
    originalTitle:normalizeText(value.originalTitle, 300).normalize('NFKC').toLocaleLowerCase('ko-KR'),
    author:normalizeText(value.author, 160).normalize('NFKC').toLocaleLowerCase('ko-KR'),
    synopsis:normalizeText(value.synopsis, 8000).normalize('NFKC'),
    genres:normalizeFingerprintList(value.genres, 24, 100),
    tags:normalizeFingerprintList(value.tags, 40, 100),
    publicationStatus:normalizeText(value.publicationStatus, 80).normalize('NFKC').toLocaleLowerCase('ko-KR'),
    publicationYear:Number.isInteger(year) && year >= 1000 && year <= 3000 ? year : null,
    sourceLanguage:normalizeText(value.sourceLanguage, 24).normalize('NFKC').toLocaleLowerCase('ko-KR'),
    coverRemoteUrl:normalizeText(value.coverRemoteUrl || value.coverUrl, 2048)
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function metadataEquivalenceFingerprint(value = {}) {
  const year = Number(value.publicationYear);
  const payload = {
    title:normalizeText(value.title, 300).normalize('NFKC').toLocaleLowerCase('ko-KR'),
    originalTitle:normalizeText(value.originalTitle, 300).normalize('NFKC').toLocaleLowerCase('ko-KR'),
    author:normalizeText(value.author, 160).normalize('NFKC').toLocaleLowerCase('ko-KR'),
    synopsis:normalizeText(value.synopsis, 8000).normalize('NFKC'),
    genres:normalizeFingerprintList(value.genres, 24, 100),
    tags:normalizeFingerprintList(value.tags, 40, 100),
    publicationStatus:normalizeText(value.publicationStatus, 80).normalize('NFKC').toLocaleLowerCase('ko-KR'),
    publicationYear:Number.isInteger(year) && year >= 1000 && year <= 3000 ? year : null,
    sourceLanguage:normalizeText(value.sourceLanguage, 24).normalize('NFKC').toLocaleLowerCase('ko-KR')
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function candidateContentKey(providerId, fingerprint) {
  return `${String(providerId || '')}|${String(fingerprint || '')}`;
}
function candidateIdentityPairs(value = {}) {
  const pairs = [];
  const add = (remoteId, sourceUrl) => {
    const pair = { remoteId:normalizeText(remoteId, 160), sourceUrl:normalizeText(sourceUrl, 2048) };
    if (!pair.remoteId && !pair.sourceUrl) return;
    if (pairs.some(item => item.remoteId === pair.remoteId && item.sourceUrl === pair.sourceUrl)) return;
    pairs.push(pair);
  };
  for (const pair of Array.isArray(value.sourceIdentityPairs) ? value.sourceIdentityPairs : []) add(pair && pair.remoteId, pair && pair.sourceUrl);
  add(value.remoteId, value.sourceUrl);
  if (!pairs.length) {
    for (const token of Array.isArray(value.sourceIdentities) ? value.sourceIdentities : []) {
      const text = normalizeText(token, 2200);
      if (text.startsWith('remote:')) add(text.slice(7), '');
      else if (text.startsWith('url:')) add('', text.slice(4));
    }
  }
  return pairs.slice(0, 32);
}
function candidateIdentityTokens(value = {}) {
  return Array.from(new Set(candidateIdentityPairs(value).flatMap(pair => [
    pair.remoteId ? `remote:${pair.remoteId}` : '',
    pair.sourceUrl ? `url:${pair.sourceUrl}` : ''
  ]).filter(Boolean))).slice(0, 64);
}
function candidateRecordsOverlap(left, right) {
  if (!left || !right) return false;
  if (left.novelId && right.novelId && String(left.novelId) === String(right.novelId)) return true;
  if (left.workKey && right.workKey && String(left.workKey) === String(right.workKey)) return true;
  const aliases = new Set(Array.isArray(left.aliases) ? left.aliases.map(String) : []);
  return (Array.isArray(right.aliases) ? right.aliases : []).some(alias => aliases.has(String(alias)));
}


module.exports = {
  METADATA_FIELDS, nowIso, id, normalizeText, normalizeList, aliasList, normalizeWorkKey, sanitizeExtracted,
  candidateRecency, boundedInteger, candidateTimestampMs, fileBytesSync, yieldToEventLoop, cleanupCandidateComparator,
  retainBoundedCandidate, estimateCandidateLogicalBytes, availableMetadataFields, selectMetadataFields,
  normalizeFingerprintList, metadataContentFingerprint, metadataEquivalenceFingerprint, candidateContentKey,
  candidateIdentityPairs, candidateIdentityTokens, candidateRecordsOverlap
};
