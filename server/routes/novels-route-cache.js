"use strict";

const crypto = require('crypto');
const { buildAuthCacheScopeMemoized } = require('../utils/auth-cache-scope');

const NOVELS_CONDITIONAL_CACHE_PASS = 'v434-novels-conditional-cache-pass';
const CONTENT_CHUNK_CONDITIONAL_CACHE_PASS = 'v434-content-chunk-conditional-cache-pass';

function sha256(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function stableClone(value) {
  if (Array.isArray(value)) return value.map(stableClone);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const key of Object.keys(value).sort()) out[key] = stableClone(value[key]);
  return out;
}

function stableHash(value) {
  return sha256(JSON.stringify(stableClone(value)));
}

function appendVaryHeader(res, value) {
  const target = String(value || '').trim();
  if (!target) return;
  const current = res.getHeader('Vary');
  if (!current) {
    res.setHeader('Vary', target);
    return;
  }
  const parts = String(current).split(',').map(item => item.trim()).filter(Boolean);
  const lower = new Set(parts.map(item => item.toLowerCase()));
  if (!lower.has(target.toLowerCase()) && !lower.has('*')) {
    parts.push(target);
    res.setHeader('Vary', parts.join(', '));
  }
}

function clientHasMatchingEtag(req, etag) {
  const inm = String(req && req.headers && req.headers['if-none-match'] || '').trim();
  if (!inm || !etag) return false;
  const candidates = inm.split(',').map(item => item.trim());
  return candidates.includes('*') || candidates.includes(etag);
}

function buildAuthCacheScope(auth, accountService) {
  return buildAuthCacheScopeMemoized(auth, accountService);
}

function buildWeakEtag(payload) {
  return 'W/"' + stableHash(payload) + '"';
}

function setPrivateRevalidationHeaders(res, etag) {
  res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
  res.setHeader('ETag', etag);
  appendVaryHeader(res, 'Cookie');
}

function sendConditionalJson(req, res, body, etag, markerHeader, markerValue) {
  setPrivateRevalidationHeaders(res, etag);
  if (markerHeader && markerValue) res.setHeader(markerHeader, markerValue);
  if (clientHasMatchingEtag(req, etag)) return res.status(304).end();
  return res.status(200).json(body);
}

function buildNovelsEtag(body, auth, accountService, librarySignature, options = {}) {
  const scope = options.scope || buildAuthCacheScope(auth, accountService);
  const bodyHash = options.bodyHash || stableHash(body || []);
  return buildWeakEtag({
    pass: NOVELS_CONDITIONAL_CACHE_PASS,
    scope,
    librarySignature: String(librarySignature || ''),
    bodyHash
  });
}

function buildContentChunkEtag(body, auth, accountService, scope) {
  return buildWeakEtag({
    pass: CONTENT_CHUNK_CONDITIONAL_CACHE_PASS,
    scope: buildAuthCacheScope(auth, accountService),
    novelId: scope && scope.novelId || '',
    episodeId: scope && scope.episodeId || '',
    singleFile: !!(scope && scope.singleFile),
    chunkIndex: Number(scope && scope.chunkIndex || 1),
    totalChunks: Number(scope && scope.totalChunks || 1),
    fileStatSig: String(scope && scope.fileStatSig || ''),
    fileTextHash: String(scope && scope.fileTextHash || ''),
    preprocessSig: String(scope && scope.preprocessSig || ''),
    bodyHash: stableHash(body || {})
  });
}

module.exports = {
  NOVELS_CONDITIONAL_CACHE_PASS,
  CONTENT_CHUNK_CONDITIONAL_CACHE_PASS,
  sha256,
  stableHash,
  clientHasMatchingEtag,
  buildAuthCacheScope,
  buildWeakEtag,
  sendConditionalJson,
  buildNovelsEtag,
  buildContentChunkEtag
};
