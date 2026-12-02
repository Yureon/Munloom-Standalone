const crypto = require('crypto');
const zlib = require('zlib');
const { promisify } = require('util');
const { acceptedContentEncodings } = require('./http-content-encoding');
const { sendJsonMaybeCompressed, sendJsonBufferMaybeCompressed } = require('./json-response');

const brotliCompressAsync = promisify(zlib.brotliCompress);
const gzipAsync = promisify(zlib.gzip);
const CONTENT_COMPRESSION_MIN_BYTES = 1024;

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
  appendVaryHeader(res, 'Accept-Encoding');
  if (markerHeader && markerValue) res.setHeader(markerHeader, markerValue);
  if (clientHasMatchingEtag(req, etag)) return res.status(304).end();
  res.status(200);
  return sendJsonMaybeCompressed(req, res, body);
}

function sendConditionalPreparedJson(req, res, prepared, markerHeader, markerValue) {
  setPrivateRevalidationHeaders(res, prepared.etag);
  appendVaryHeader(res, 'Accept-Encoding');
  if (markerHeader && markerValue) res.setHeader(markerHeader, markerValue);
  if (clientHasMatchingEtag(req, prepared.etag)) return res.status(304).end();
  res.status(200);
  return sendJsonBufferMaybeCompressed(req, res, prepared.raw, prepared.compressionThresholdBytes ? {thresholdBytes:prepared.compressionThresholdBytes} : {});
}

async function sendConditionalContentJson(req, res, body, etag, markerHeader, markerValue) {
  setPrivateRevalidationHeaders(res, etag);
  appendVaryHeader(res, 'Accept-Encoding');
  if (markerHeader && markerValue) res.setHeader(markerHeader, markerValue);
  if (clientHasMatchingEtag(req, etag)) return res.status(304).end();
  const raw = Buffer.from(JSON.stringify(body), 'utf8');
  if (raw.length >= CONTENT_COMPRESSION_MIN_BYTES) {
    for (const encoding of acceptedContentEncodings(req && req.headers && req.headers['accept-encoding'])) {
      try {
        const compressed = encoding === 'br'
          ? await brotliCompressAsync(raw, { params:{ [zlib.constants.BROTLI_PARAM_QUALITY]:4 } })
          : await gzipAsync(raw, { level:4 });
        if (compressed.length >= raw.length) continue;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', encoding);
        res.setHeader('Content-Length', String(compressed.length));
        return res.status(200).end(compressed);
      } catch (_error) { /* Preserve the readable JSON response if compression fails. */ }
    }
  }
  return res.status(200).json(body);
}

function createRequestAbortContext(req, res) {
  const controller = new AbortController();
  let cleaned = false;
  const abort = () => {
    if (!cleaned && !controller.signal.aborted) controller.abort();
  };
  const onResponseClose = () => {
    if (!res.writableEnded) abort();
  };
  if (req && typeof req.once === 'function') req.once('aborted', abort);
  if (res && typeof res.once === 'function') res.once('close', onResponseClose);
  return {
    signal: controller.signal,
    cleanup() {
      cleaned = true;
      if (req && typeof req.off === 'function') req.off('aborted', abort);
      if (res && typeof res.off === 'function') res.off('close', onResponseClose);
    }
  };
}

function isAbortError(err) {
  return !!(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR' || err.code === 'CONTENT_WORKER_TASK_ABORTED'));
}

module.exports = {
  sha256,
  stableHash,
  appendVaryHeader,
  clientHasMatchingEtag,
  buildWeakEtag,
  setPrivateRevalidationHeaders,
  sendConditionalJson,
  sendConditionalPreparedJson,
  sendConditionalContentJson,
  createRequestAbortContext,
  isAbortError
};
