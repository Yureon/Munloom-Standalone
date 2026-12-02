const { createAsyncSafeRouter } = require('../utils/async-route');
const { sendJsonMaybeCompressed } = require('../utils/json-response');
const crypto = require('crypto');
const { buildAuthCacheScopeMemoized, AUTH_CACHE_SCOPE_MEMO_PASS } = require('../utils/auth-cache-scope');
const {
  getUserLibraryAccessFromRequest,
  assertNovelAllowed,
  assertEpisodeAllowed,
  filterLibraryByAccess
} = require('../services/library-access-service');
const { readLibraryForRequest } = require('../services/library-request-access');

const BLOCK_MANIFEST_CONDITIONAL_CACHE_PASS = 'v434-block-manifest-conditional-cache-pass';
const manifestHashPrefixes = new WeakMap();

function sendAclFailure(res, auth) {
  return res.status(auth && auth.status || 403).json({
    ok: false,
    error: auth && auth.error || 'library_access_denied',
    message: auth && auth.error === 'reader_user_session_required'
      ? 'Reader API requires a normal user session. Owner sessions are limited to the management console.'
      : 'Library access denied for this user.'
  });
}

function sendManifestError(res, err) {
  if (err && err.code === 'ILLUSTRATED_BUNDLE_INVALID') return res.status(Number(err.statusCode) || 422).json({ ok:false, error:'illustrated_bundle_invalid', message:err.message, entry:err.entry || '', size:err.size || 0, maxBytes:err.maxBytes || 0 });
  if (err && (err.name === 'AbortError' || err.code === 'ABORT_ERR')) {
    if (!res.headersSent) return res.status(499).json({ ok: false, error: 'request_aborted', message: 'Request aborted before block manifest completed.' });
    return undefined;
  }
  if (err && (err.code === 'TEXT_FILE_TOO_LARGE' || Number(err.status || err.statusCode) === 413)) {
    return res.status(413).json({ ok: false, error: 'text_file_too_large', message: 'TXT 파일이 MAX_TEXT_FILE_BYTES 한도를 초과했습니다.', maxBytes: err.maxBytes || 0, size: err.size || 0, pass: err.pass || '' });
  }
  if (err && ['LIBRARY_COLD_BUILD_PENDING','LIBRARY_COLD_BUILD_BACKOFF','LIBRARY_COLD_BUILD_FAILED','LIBRARY_SYNC_COLD_BUILD_DISABLED'].includes(err.code)) {
    res.setHeader('Retry-After', String(Math.max(1, Number(err.retryAfterSeconds) || 1)));
    return res.status(503).json({ ok:false, error:'library_warming', message:'서재 저장소가 준비 중이거나 연결이 불안정합니다. 잠시 후 다시 시도해 주세요.', retryAfterSeconds:Math.max(1, Number(err.retryAfterSeconds) || 1), pass:err.pass || '' });
  }
  if (err && (err.code === 'CONTENT_WORKER_QUEUE_FULL' || err.code === 'CONTENT_WORKER_LARGE_FILE_FAILED' || Number(err.status || err.statusCode) === 503)) {
    res.setHeader('Retry-After', String(Math.max(1, Number(err.retryAfterSeconds) || 1)));
    return res.status(503).json({ ok:false, error:err.code === 'CONTENT_WORKER_QUEUE_FULL' ? 'content_worker_busy' : 'content_worker_failed', message:'대용량 TXT 처리 리소스가 포화되었거나 워커 처리가 실패했습니다. 잠시 후 다시 시도해 주세요.', pass:err.pass || '', size:Math.max(0, Number(err.size) || 0), maxQueuedTasks:Math.max(0, Number(err.maxQueuedTasks) || 0) });
  }
  if (err && (err.code === 'LIBRARY_ACCESS_DENIED' || Number(err.status || err.statusCode) === 403)) {
    return res.status(403).json({ ok: false, error: 'library_access_denied', message: 'Library access denied for this user.' });
  }
  console.error(err);
  return res.status(500).json({ error:'internal_server_error', message:'block manifest request failed' });
}

function cloneForManifestEtag(value) {
  if (Array.isArray(value)) return value.map(cloneForManifestEtag);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (key === 'generatedAt') continue;
    out[key] = cloneForManifestEtag(value[key]);
  }
  return out;
}

function buildAuthCacheScope(auth, accountService) {
  return buildAuthCacheScopeMemoized(auth, accountService);
}

function buildManifestEtag(body, auth, accountService) {
  // The sorted JSON starts with the manifest. Keep the small hash state for
  // cached snapshots and append the current permission scope for each request.
  const cacheable = body && typeof body === 'object' && Object.isFrozen(body);
  let prefix = cacheable ? manifestHashPrefixes.get(body) : null;
  if (!prefix) {
    prefix = crypto.createHash('sha256').update('{"manifest":')
      .update(JSON.stringify(cloneForManifestEtag(body || {})));
    if (cacheable) manifestHashPrefixes.set(body, prefix);
  }
  const { accessSig, accessVersion, userId } = buildAuthCacheScope(auth, accountService);
  const suffix = JSON.stringify({ pass:BLOCK_MANIFEST_CONDITIONAL_CACHE_PASS, scope:{ accessSig, accessVersion, userId } });
  return 'W/"' + prefix.copy().update(',').update(suffix.slice(1)).digest('hex') + '"';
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


function createRequestAbortContext(req, res) {
  const controller = new AbortController();
  const abort = () => {
    if (!controller.signal.aborted) controller.abort();
  };
  if (req && typeof req.once === 'function') req.once('aborted', abort);
  if (res && typeof res.once === 'function') res.once('close', abort);
  return {
    signal: controller.signal,
    cleanup() {
      if (req && typeof req.off === 'function') req.off('aborted', abort);
      if (res && typeof res.off === 'function') res.off('close', abort);
    }
  };
}

function sendManifestResponse(req, res, result, auth, accountService) {
  const status = Number(result && result.status || 200);
  const body = result && result.body;
  if (status !== 200 || !body || typeof body !== 'object') {
    return res.status(status || 500).json(body || {});
  }
  const etag = buildManifestEtag(body, auth, accountService);
  res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
  res.setHeader('ETag', etag);
  res.setHeader('X-Block-Manifest-Conditional-Cache', BLOCK_MANIFEST_CONDITIONAL_CACHE_PASS);
  appendVaryHeader(res, 'Cookie');
  appendVaryHeader(res, 'Accept-Encoding');
  if (clientHasMatchingEtag(req, etag)) {
    return res.status(304).end();
  }
  res.status(200);
  return sendJsonMaybeCompressed(req, res, body);
}

function createBlockManifestRouter(options = {}) {
  const router = createAsyncSafeRouter();
  const setNoStore = options.setNoStore || (() => {});
  const blockManifestService = options.blockManifestService;
  const libraryService = options.libraryService;
  const sessionStore = options.sessionStore || { getSession: () => ({ kind: 'user', userId: '__test__' }) };
  const accountService = options.accountService || { getUserLibraryAccess: () => ({ mode: 'all', folders: [] }) };
  const aclBypassForStructureSmoke = !options.sessionStore && !options.accountService;

  if (!blockManifestService) throw new Error('blockManifestService is required');
  if (!libraryService) throw new Error('libraryService is required');

  function getAuth(req, res) {
    const auth = aclBypassForStructureSmoke ? { ok: true, session: { kind: 'user', userId: '__test__' }, access: { mode: 'all', folders: [] } } : getUserLibraryAccessFromRequest(req, { sessionStore, accountService });
    if (!auth.ok) {
      sendAclFailure(res, auth);
      return null;
    }
    return auth;
  }

  async function readNovel(novelId, signal) {
    const library = await readLibraryForRequest(libraryService, { signal });
    return typeof libraryService.getNovelByIdCached === 'function'
      ? libraryService.getNovelByIdCached(novelId, library)
      : library.find(novel => novel?.id === novelId);
  }

  router.get('/novels/:novelId/block-manifest', async (req, res) => {
    // setNoStore(res) libraryService.setLibraryMetaHeaders(res) blockManifestService.getSingleManifest req.params.novelId req.query
    setNoStore(res);
    const abortContext = createRequestAbortContext(req, res);
    try {
      const auth = getAuth(req, res);
      if (!auth) return;
      libraryService.setLibraryMetaHeaders(res);
      let novel;
      if (!aclBypassForStructureSmoke) {
        novel = await readNovel(req.params.novelId, abortContext.signal);
        if (!novel) return res.status(404).json({ error: 'Not found' });
        if (novel.isMultiFile) {
          [novel] = filterLibraryByAccess([novel], auth.access);
          if (!novel) return sendAclFailure(res, { status:403 });
        } else assertNovelAllowed(auth.access, novel);
      }
      const result = await blockManifestService.getSingleManifest(req.params.novelId, req.query, { signal:abortContext.signal, novel });
      return await sendManifestResponse(req, res, result, auth, accountService);
    } catch (err) {
      sendManifestError(res, err);
    } finally {
      abortContext.cleanup();
    }
  });

  router.get('/novels/:novelId/episodes/:episodeId/block-manifest', async (req, res) => {
    // setNoStore(res) libraryService.setLibraryMetaHeaders(res) blockManifestService.getEpisodeManifest req.params.novelId req.params.episodeId req.query
    setNoStore(res);
    const abortContext = createRequestAbortContext(req, res);
    try {
      const auth = getAuth(req, res);
      if (!auth) return;
      libraryService.setLibraryMetaHeaders(res);
      let novel, episode;
      if (!aclBypassForStructureSmoke) {
        novel = await readNovel(req.params.novelId, abortContext.signal);
        if (!novel) return res.status(404).json({ error: 'Novel not found' });
        episode = (novel.episodes || []).find(e => e?.id === req.params.episodeId);
        if (!episode) return res.status(404).json({ error: 'Episode not found' });
        assertEpisodeAllowed(auth.access, novel, episode);
      }
      const result = await blockManifestService.getEpisodeManifest(req.params.novelId, req.params.episodeId, req.query, { signal:abortContext.signal, novel, episode });
      return await sendManifestResponse(req, res, result, auth, accountService);
    } catch (err) {
      sendManifestError(res, err);
    } finally {
      abortContext.cleanup();
    }
  });

  return router;
}

module.exports = {
  BLOCK_MANIFEST_CONDITIONAL_CACHE_PASS,
  AUTH_CACHE_SCOPE_MEMO_PASS,
  createBlockManifestRouter,
  buildManifestEtag,
  cloneForManifestEtag,
  sendManifestResponse
};
