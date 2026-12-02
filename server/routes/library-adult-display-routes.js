'use strict';
const { createAsyncSafeRouter } = require('../utils/async-route');
const { getSessionFromRequest } = require('../services/library-access-service');
function createLibraryAdultDisplayRouter({ service, sessionStore, requireSameOrigin, requireCsrf, setNoStore = () => {} }) {
  const router = createAsyncSafeRouter();
  const access = kind => (req, res, next) => {
    const session = getSessionFromRequest(req, sessionStore);
    if (!session) return res.status(401).json({ ok:false, error:'login_required' });
    if (session.kind !== kind) return res.status(403).json({ ok:false, error:kind === 'owner' ? 'owner_required' : 'reader_user_session_required' });
    req.displaySession = session; next();
  };
  const handle = action => async (req, res) => {
    setNoStore(res);
    try { res.json({ ok:true, ...await action(req) }); }
    catch (error) { res.status(error.statusCode || 503).json({ ok:false, error:'library_display_settings_failed', message:error.statusCode ? error.message : '표시 설정을 저장하거나 불러오지 못했습니다.' }); }
  };
  router.get('/library/display-preference', access('user'), handle(async req => ({ preference:await service.readPreference(req.displaySession.userId), policyRevision:(await service.readPolicy(req.displaySession.userId)).revision })));
  router.post('/library/display-preference', requireSameOrigin, requireCsrf, access('user'), handle(async req => ({ preference:await service.updatePreference(req.displaySession.userId, req.body) })));
  router.get('/library/adult-tags', access('user'), handle(async req => ({ policy:await service.readPolicy(req.displaySession.userId) })));
  router.post('/library/adult-tags', requireSameOrigin, requireCsrf, access('user'), handle(async req => ({ policy:await service.updatePolicy(req.displaySession.userId, req.body) })));
  return router;
}
module.exports = { createLibraryAdultDisplayRouter };
