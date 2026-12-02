const fs = require('fs');
const { createAsyncSafeRouter, getPublicApiError } = require('../utils/async-route');
const { getSessionTokenFromReq } = require('../middleware/auth');
const { OWNER_SESSION_KIND } = require('../services/account-service');
const { TXT_READER_MULTI_SITE_LANGUAGE_SERVICE_PASS } = require('../services/site-language-service');

function ownerOnlyFromSessionStore(sessionStore) {
  return function ownerOnly(req, res, next) {
    const token = getSessionTokenFromReq(req);
    const session = sessionStore && sessionStore.getSession ? sessionStore.getSession(token) : null;
    if (!session || session.kind !== OWNER_SESSION_KIND) return res.status(403).json({ ok:false, error:'owner_session_required' });
    req.ownerSession = session;
    return next();
  };
}

function auditActorFromRequest(req) {
  return req && req.ownerSession ? { kind:req.ownerSession.kind, userId:req.ownerSession.userId, role:req.ownerSession.role || 'owner' } : { kind:'owner' };
}

function appendAudit(auditLogService, req, type, target = {}, details = {}) {
  if (!auditLogService || typeof auditLogService.appendEvent !== 'function') return { ok:false, skipped:true };
  return auditLogService.appendEvent(type, { actor:auditActorFromRequest(req), target, details });
}

function sendError(res, err, fallbackMessage) {
  const publicError = getPublicApiError(err, {
    fallbackCode:'site_language_error',
    fallbackMessage:fallbackMessage || 'site language request failed'
  });
  if (publicError.status >= 500) console.error(err);
  return res.status(publicError.status).json({ ok:false, error:publicError.error, message:publicError.message });
}

function selectedDictionaries(languages, selected) {
  if (typeof selected !== 'string') return languages;
  return languages.map(language => {
    const entryCount = language.entryCount ?? Object.keys(language.map || {}).length;
    return language.id === selected ? {...language,entryCount} : {...language,map:{},entryCount,dictionaryPending:true};
  });
}

function createSiteLanguageRouter(options = {}) {
  const { sessionStore, siteLanguageService, setNoStore, requireSameOrigin, requireCsrf, auditLogService, defaultLanguageFile } = options;
  if (!sessionStore || !siteLanguageService || !setNoStore || !requireSameOrigin || !requireCsrf) throw new Error('createSiteLanguageRouter requires sessionStore/siteLanguageService/setNoStore/requireSameOrigin/requireCsrf');
  const router = createAsyncSafeRouter();
  const ownerOnly = ownerOnlyFromSessionStore(sessionStore);
  const requireAsync = (name) => {
    if (!siteLanguageService || typeof siteLanguageService[name] !== 'function') {
      const error = new Error(`siteLanguageService.${name} is required for production routes`);
      error.code = 'SITE_LANGUAGE_ASYNC_SERVICE_REQUIRED';
      throw error;
    }
    return siteLanguageService[name].bind(siteLanguageService);
  };
  const listPublicLanguagesAsync = requireAsync('listPublicLanguagesAsync');
  const listLanguagesAsync = requireAsync('listLanguagesAsync');
  const saveLanguageAsync = requireAsync('saveLanguageAsync');
  const deleteLanguageAsync = requireAsync('deleteLanguageAsync');

  // Public UI locale is deliberately non-personal; no usernames or user
  // preferences are exposed to unauthenticated clients.
  const normalizeDefault = value => /^(?:auto|ko|en|site:[a-z0-9_-]{1,32})$/.test(String(value || '')) ? value : 'auto';
  async function readDefault(){
    if(!defaultLanguageFile)return 'auto';
    try{return normalizeDefault((await fs.promises.readFile(defaultLanguageFile,'utf8')).trim());}
    catch(error){if(error.code==='ENOENT')return 'auto';throw error;}
  }
  async function lookupDefaultPack(language){
    if(!language.startsWith('site:'))return null;
    try {
      const pack=await siteLanguageService.getLanguageAsync(language.slice(5));
      return pack?.enabled!==false && pack?.id===language.slice(5) ? pack : null;
    } catch(error) { if(error.statusCode===404)return null; throw error; }
  }
  router.get('/public/site-language-default',async(req,res)=>{
    setNoStore(res);
    try{
      const saved=await readDefault(),pack=await lookupDefaultPack(saved);
      const language=saved.startsWith('site:')&&!pack?'auto':saved;
      // Only the active public dictionary, never the private Owner editing metadata.
      return res.json({ok:true,language,...(req.query?.dictionary==='1'&&pack?{pack:{id:pack.id,name:pack.name,enabled:true,map:pack.map,updatedAt:pack.updatedAt}}:{})});
    }
    catch(error){return sendError(res,error,'site language default unavailable');}
  });
  router.put('/admin/site-language-default',ownerOnly,requireSameOrigin,requireCsrf,async(req,res)=>{
    setNoStore(res);
    const language=String(req.body?.language||'auto');
    if(normalizeDefault(language)!==language)return res.status(400).json({ok:false,error:'invalid_language'});
    try{
      if(language.startsWith('site:')&&!await lookupDefaultPack(language))return res.status(400).json({ok:false,error:'invalid_language'});
      if(!defaultLanguageFile)throw new Error('default language storage is not configured');
      await fs.promises.mkdir(require('path').dirname(defaultLanguageFile),{recursive:true});
      const temp=defaultLanguageFile+'.'+process.pid+'.'+require('crypto').randomBytes(6).toString('hex')+'.tmp';
      try{await fs.promises.writeFile(temp,language+'\n',{flag:'wx',mode:0o600});await fs.promises.rename(temp,defaultLanguageFile);}
      finally{await fs.promises.unlink(temp).catch(()=>{});}
      appendAudit(auditLogService,req,'admin.site_language.default',{}, {language});
      return res.json({ok:true,language});
    }catch(error){return sendError(res,error,'failed to save default site language');}
  });

  router.get('/site-languages', async (req, res) => {
    setNoStore(res);
    try {
      const languages = await listPublicLanguagesAsync({ selected:req.query?.selected });
      // Keep the full-list contract for existing clients and Owner tooling.
      // New clients request only their selected dictionary plus language names.
      return res.json({ ok:true, pass:TXT_READER_MULTI_SITE_LANGUAGE_SERVICE_PASS, languages:selectedDictionaries(languages,req.query?.selected) });
    } catch (err) {
      return sendError(res, err, 'site language list failed');
    }
  });

  router.get('/admin/site-languages', ownerOnly, async (req, res) => {
    setNoStore(res);
    try {
      const selected = req.query?.selected;
      const languages = await listLanguagesAsync({ includeDisabled:true, selected, includeEditIdentity:req.query?.edit === '1' });
      return res.json({ ok:true, pass:TXT_READER_MULTI_SITE_LANGUAGE_SERVICE_PASS, languages:selectedDictionaries(languages,selected) });
    } catch (err) {
      return sendError(res, err, 'admin site language list failed');
    }
  });

  router.post('/admin/site-languages', ownerOnly, requireSameOrigin, requireCsrf, async (req, res) => {
    setNoStore(res);
    try {
      const payload = await saveLanguageAsync(req.body || {});
      const lang = payload && payload.language;
      appendAudit(auditLogService, req, 'admin.site_language.save', { languageId:lang && lang.id, name:lang && lang.name }, { enabled:lang && lang.enabled, entryCount:lang && lang.map ? Object.keys(lang.map).length : 0 });
      return res.status(201).json(payload);
    } catch (error) { return sendError(res, error, 'admin site language save failed'); }
  });

  router.patch('/admin/site-languages/:languageId', ownerOnly, requireSameOrigin, requireCsrf, async (req, res) => {
    setNoStore(res);
    try {
      const input = { ...(req.body || {}), id:req.params.languageId };
      const payload = await saveLanguageAsync(input);
      const lang = payload && payload.language;
      appendAudit(auditLogService, req, 'admin.site_language.update', { languageId:lang && lang.id, name:lang && lang.name }, { enabled:lang && lang.enabled, entryCount:lang && lang.map ? Object.keys(lang.map).length : 0 });
      return res.json(payload);
    } catch (error) { return sendError(res, error, 'admin site language update failed'); }
  });

  router.delete('/admin/site-languages/:languageId', ownerOnly, requireSameOrigin, requireCsrf, async (req, res) => {
    setNoStore(res);
    try {
      const payload = await deleteLanguageAsync(req.params.languageId, req.query?.expectedRevision);
      const lang = payload && payload.deletedLanguage;
      appendAudit(auditLogService, req, 'admin.site_language.delete', { languageId:lang && lang.id, name:lang && lang.name }, { entryCount:lang && lang.map ? Object.keys(lang.map).length : 0 });
      return res.json(payload);
    } catch (error) { return sendError(res, error, 'admin site language delete failed'); }
  });

  return router;
}

module.exports = { createSiteLanguageRouter };
