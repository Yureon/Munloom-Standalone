const zlib = require('zlib');
const { promisify } = require('util');
const { acceptedContentEncodings } = require('./http-content-encoding');

const gzipAsync = promisify(zlib.gzip);
const brotliAsync = promisify(zlib.brotliCompress);
const DYNAMIC_JSON_COMPRESSION_PASS = 'v850-dynamic-json-compression-pass';

function appendVary(res, value) {
  const existing = String(res.getHeader?.('Vary') || '').split(',').map(item => item.trim()).filter(Boolean);
  if (!existing.some(item => item.toLowerCase() === String(value).toLowerCase()) && !existing.includes('*')) existing.push(value);
  if (existing.length) res.setHeader('Vary', existing.join(', '));
}

async function sendJsonMaybeCompressed(req, res, payload, options = {}) {
  let serialized;
  try { serialized = JSON.stringify(payload == null ? null : payload); }
  catch { return res.json(payload); }
  return sendJsonBufferMaybeCompressed(req, res, Buffer.from(serialized, 'utf8'), options, () => res.json(payload));
}

// A prepared plain JSON payload can be sent repeatedly without serializing or
// retaining a second object graph. The legacy fallback preserves Express JSON
// options for callers of sendJsonMaybeCompressed.
async function sendJsonBufferMaybeCompressed(req, res, raw, options = {}, fallback = null) {
  const threshold = Math.max(1024, Number(options.thresholdBytes) || 32 * 1024);
  const level = Math.max(1, Math.min(9, Number(options.gzipLevel) || 4));
  const sendRaw = () => {
    if (fallback) return fallback();
    // No custom JSON settings are used by TXT Reader. Honor them if an
    // embedding Express application supplies them; avoid parsing otherwise.
    const get = res.app?.get?.bind(res.app);
    if (get && (get('json replacer') || get('json spaces') || get('json escape'))) return res.json(JSON.parse(raw.toString('utf8')));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (typeof res.send === 'function') return res.send(raw);
    res.setHeader('Content-Length', String(raw.length));
    return res.end(raw);
  };
  if (raw.length < threshold) return sendRaw();
  appendVary(res, 'Accept-Encoding');
  const encodings = acceptedContentEncodings(req?.headers?.['accept-encoding'] || req?.get?.('accept-encoding'));
  for (const encoding of encodings) {
    try {
      const compressed = encoding === 'br'
        ? await brotliAsync(raw, { params:{ [zlib.constants.BROTLI_PARAM_QUALITY]:4 } })
        : await gzipAsync(raw, { level });
      if (!compressed || compressed.length >= raw.length) continue;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Content-Length', String(compressed.length));
      res.setHeader('X-Dynamic-Json-Compression', DYNAMIC_JSON_COMPRESSION_PASS);
      return res.end(compressed);
    } catch { /* Keep the uncompressed response usable if compression fails. */ }
  }
  return sendRaw();
}

module.exports = { DYNAMIC_JSON_COMPRESSION_PASS, sendJsonMaybeCompressed, sendJsonBufferMaybeCompressed };
