const { sendJsonMaybeCompressed } = require('../utils/json-response');
const { createAsyncSafeRouter, getPublicApiError } = require('../utils/async-route');

function sendStateError(res, err, fallbackMessage) {
  const publicError = getPublicApiError(err, {
    fallbackCode:'state_request_failed',
    fallbackMessage:fallbackMessage || 'state request failed'
  });
  if (publicError.status >= 500) console.error(err);
  return res.status(publicError.status).json({ error:publicError.error, message:publicError.message });
}

function createStateRouter(options = {}) {
  const {
    setNoStore,
    requireSameOrigin,
    requireCsrf,
    checkApiWriteLimit,
    stateWriteService,
    resolveStateWriteService,
    requireUserSession = (_req, res) => res.status(403).json({ok:false,error:'user_session_required'}),
    filterStateResponse,
    filterStateInput,
    libraryService
  } = options;
  const required = { setNoStore, requireSameOrigin, requireCsrf, checkApiWriteLimit };
  Object.keys(required).forEach((key) => { if (!required[key]) throw new Error(`createStateRouter missing dependency: ${key}`); });
  if (!stateWriteService && typeof resolveStateWriteService !== 'function') throw new Error('createStateRouter missing dependency: stateWriteService or resolveStateWriteService');
  function serviceFor(req) { return typeof resolveStateWriteService === 'function' ? resolveStateWriteService(req) : stateWriteService; }
  async function filterFor(req, response) {
    const payload = await response;
    return typeof filterStateResponse === 'function' ? filterStateResponse(req, payload) : payload;
  }
  async function filterInputFor(req, kind, body) { return typeof filterStateInput === 'function' ? filterStateInput(req, kind, body) : body; }
  const router = createAsyncSafeRouter();
  router.get('/user-state', requireUserSession, async (req, res) => { setNoStore(res); try { const payload = await filterFor(req, serviceFor(req).getUserStateResponse(req)); return sendJsonMaybeCompressed(req, res, payload); } catch (err) { return sendStateError(res, err, 'state read failed'); } });
  router.get('/user-state/bootstrap', requireUserSession, async (req, res) => { setNoStore(res); try { const service = serviceFor(req); const source = typeof service.getUserStateBootstrapResponse === 'function' ? service.getUserStateBootstrapResponse(req) : service.getUserStateResponse(req); const payload = await filterFor(req, source); return sendJsonMaybeCompressed(req, res, payload); } catch (err) { return sendStateError(res, err, 'state bootstrap read failed'); } });
  router.get('/user-state/progress/:novelId', requireUserSession, async (req, res) => { setNoStore(res); try { const service = serviceFor(req); if (typeof service.getUserStateProgressNovelResponse !== 'function') return res.status(501).json({ error:'progress novel read unavailable' }); const payload = await filterFor(req, service.getUserStateProgressNovelResponse(req, req.params.novelId, req.query?.episodeId, req.query?.workKey)); return sendJsonMaybeCompressed(req, res, payload); } catch (err) { return sendStateError(res, err, 'progress novel read failed'); } });
  router.post('/user-state/read-data-cleanup', requireUserSession, requireSameOrigin, requireCsrf, async (req, res) => {
    setNoStore(res);
    try {
      if (!checkApiWriteLimit(req, req.body?.checksOnly === true ? 'read-data-cleanup-check' : 'read-data-cleanup', req.body?.checksOnly === true ? 2000 : 20, 60 * 1000)) return res.status(429).json({ error:'too many cleanup requests' });
      const service = serviceFor(req);
      if (!libraryService || typeof service.cleanupReadDataAsync !== 'function') return res.status(503).json({ error:'read data cleanup unavailable' });
      const { loadReadDataCleanupCatalog } = require('../services/read-data-cleanup-service');
      const result = await service.cleanupReadDataAsync(req.body, () => loadReadDataCleanupCatalog(libraryService));
      return sendJsonMaybeCompressed(req, res, result);
    } catch (err) { return sendStateError(res, err, '자동 정리에 실패했습니다.'); }
  });
  router.put('/user-state/shared', requireUserSession, requireSameOrigin, requireCsrf, async (req, res) => { setNoStore(res); try { if (!checkApiWriteLimit(req, 'user-state-shared', 120, 60 * 1000)) return res.status(429).json({ error: 'too many shared state writes' }); if (req.body && ('favorites' in req.body || 'bookmarks' in req.body)) return res.status(409).json({error:'book_data_client_update_required',message:'페이지를 새로고침한 뒤 다시 저장해 주세요.'}); return res.json(await filterFor(req, (serviceFor(req).saveSharedStateAsync ? serviceFor(req).saveSharedStateAsync(await filterInputFor(req, 'shared', req.body)) : serviceFor(req).saveSharedState(await filterInputFor(req, 'shared', req.body))))); } catch (err) { return sendStateError(res, err, 'shared state save failed'); } });
  router.put('/user-state/progress', requireUserSession, requireSameOrigin, requireCsrf, async (req, res) => { setNoStore(res); try { if (!checkApiWriteLimit(req, 'user-state-progress', 240, 60 * 1000)) return res.status(429).json({ error: 'too many progress writes' }); return res.json(await filterFor(req, (serviceFor(req).saveProgressStateAsync ? serviceFor(req).saveProgressStateAsync(await filterInputFor(req, 'progress', req.body)) : serviceFor(req).saveProgressState(await filterInputFor(req, 'progress', req.body))))); } catch (err) { return sendStateError(res, err, 'progress state save failed'); } });
  router.patch('/user-state/progress/:novelId', requireUserSession, requireSameOrigin, requireCsrf, async (req, res) => { setNoStore(res); try { if (!checkApiWriteLimit(req, 'user-state-progress-delta', 300, 60 * 1000)) return res.status(429).json({ error: 'too many progress writes' }); const body = await filterInputFor(req, 'progress-delta', req.body); const service = serviceFor(req); return res.json(await filterFor(req, service.saveProgressDeltaAsync ? service.saveProgressDeltaAsync(body, req.params.novelId) : service.saveProgressDelta(body, req.params.novelId))); } catch (err) { return sendStateError(res, err, 'progress state save failed'); } });
  router.put('/user-state/device', requireUserSession, requireSameOrigin, requireCsrf, async (req, res) => { setNoStore(res); try { if (!checkApiWriteLimit(req, 'user-state-device', 90, 60 * 1000)) return res.status(429).json({ error: 'too many device state writes' }); return res.json(await filterFor(req, (serviceFor(req).saveDeviceStateAsync ? serviceFor(req).saveDeviceStateAsync(req, await filterInputFor(req, 'device', req.body)) : serviceFor(req).saveDeviceState(req, await filterInputFor(req, 'device', req.body))))); } catch (err) { return sendStateError(res, err, 'device state save failed'); } });
  router.delete('/user-state/devices/:deviceId', requireUserSession, requireSameOrigin, requireCsrf, async (req, res) => { setNoStore(res); try { if (!checkApiWriteLimit(req, 'user-state-device-remove', 20, 60 * 1000)) return res.status(429).json({ error:'too many device removals' }); return res.json(await filterFor(req, await serviceFor(req).removeRegisteredDevicesAsync(req, req.params.deviceId))); } catch (err) { return sendStateError(res, err, 'device removal failed'); } });
  router.delete('/user-state/devices', requireUserSession, requireSameOrigin, requireCsrf, async (req, res) => { setNoStore(res); try { if (!checkApiWriteLimit(req, 'user-state-device-reset', 5, 60 * 1000)) return res.status(429).json({ error:'too many device resets' }); return res.json(await filterFor(req, await serviceFor(req).removeRegisteredDevicesAsync(req))); } catch (err) { return sendStateError(res, err, 'device reset failed'); } });
  router.put('/user-state/recovery-import', requireUserSession, requireSameOrigin, requireCsrf, async (req, res) => {
    setNoStore(res);
    try {
      if (!checkApiWriteLimit(req, 'user-state-recovery-import', 10, 60 * 1000)) return res.status(429).json({ error:'too many recovery imports' });
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      const filtered = {};
      if (body.shared && typeof body.shared === 'object' && !Array.isArray(body.shared)) filtered.shared = await filterInputFor(req, 'shared', body.shared);
      if (body.device && typeof body.device === 'object' && !Array.isArray(body.device)) filtered.device = await filterInputFor(req, 'device', body.device);
      const service = serviceFor(req);
      if (typeof service.saveRecoveryImportStateAsync !== 'function') throw new Error('recovery import state service unavailable');
      return res.json(await filterFor(req, await service.saveRecoveryImportStateAsync(req, filtered)));
    } catch (err) { return sendStateError(res, err, 'recovery state import failed'); }
  });
  router.get('/sync', requireUserSession, (req, res) => { setNoStore(res); return res.status(410).json({ error:'legacy sync api disabled', message:'/api/user-state 를 사용하세요.' }); });
  router.post('/sync', requireUserSession, requireSameOrigin, requireCsrf, (req, res) => { setNoStore(res); return res.status(410).json({ error: 'legacy sync api disabled', message: '/api/user-state/shared 또는 /api/user-state/device 를 사용하세요.' }); });
  return router;
}
module.exports = { createStateRouter };
