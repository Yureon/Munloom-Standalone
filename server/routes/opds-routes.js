'use strict';

const { createAsyncSafeRouter } = require('../utils/async-route');
const { createHash, randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { getAllowedOrigins, normalizeOrigin } = require('../config/origins');
const { requestProxyContext } = require('../services/request-proxy-policy');
const { getUserLibraryAccessForSession, assertNovelAllowed, assertEpisodeAllowed } = require('../services/library-access-service');
const { comicArchiveExtension } = require('../services/illustrated-presets');
const { documentSourceExtension } = require('../../public/scripts/rebuild/shared/document-source-types.mjs');

const ROOT = '/api/opds';
const ATOM = 'application/atom+xml;profile=opds-catalog;kind=acquisition';
const OPEN_SEARCH = 'application/opensearchdescription+xml';
const PAGE_SIZE = 50;
const mediaTypes = {
  epub:'application/epub+zip', cbz:'application/vnd.comicbook+zip', zip:'application/zip',
  text:'text/plain', md:'text/markdown', markdown:'text/markdown', html:'text/html', htm:'text/html',
  xhtml:'application/xhtml+xml', fb2:'application/x-fictionbook+xml',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt:'application/vnd.oasis.opendocument.text'
};
const digest = value => createHash('sha256').update(value).digest();
const xml = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '')
  .replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));
const declaration = '<?xml version="1.0" encoding="UTF-8"?>';
const link = (rel, type, href) => `<link rel="${xml(rel)}" type="${xml(type)}" href="${xml(href)}"/>`;
const formatFor = file => {
  const documentExtension = documentSourceExtension(file);
  const ext = comicArchiveExtension(file) || documentExtension || (/\.epub$/i.test(file || '') ? 'epub' : '');
  return { format:documentExtension ? 'source' : ext || 'txt', type:mediaTypes[ext] || 'text/plain' };
};

function transportProtocol(req) {
  if (requestProxyContext(req).secure) return 'https';
  if (req.get('x-forwarded-proto') || req.get('cf-visitor')) return '';
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(req.hostname)
    && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  return loopback ? 'http' : '';
}

function registerOpdsTokenRoutes({app,tokenService,accountService,requireUserSession,requireSameOrigin,requireCsrf,setNoStore,checkApiWriteLimit}) {
  const url = '/api/account/opds-token';
  const headers = (_req,res,next) => {setNoStore(res);res.setHeader('Referrer-Policy','no-referrer');next();};
  const handle = action => async (req,res) => {
    try {
      if (action !== 'status' && !checkApiWriteLimit(req,'opds-token',10,60000)) return res.status(429).json({message:'잠시 후 다시 시도해 주세요.'});
      const session = req.userSession;
      if (action === 'status') return res.json(await tokenService.status(session.userId));
      const expected = req.body?.expectedIssuedAt;
      if (action === 'revoke') return res.json(await tokenService.revoke(session,expected));
      if (!transportProtocol(req)) return res.status(403).json({message:'HTTPS로 접속한 뒤 OPDS URL을 발급해 주세요.'});
      if (getUserLibraryAccessForSession(session,accountService).access.mode === 'none')
        return res.status(403).json({message:'서재 접근 권한이 필요합니다.'});
      const {token,...status} = await tokenService.issue(session,expected);
      return res.json({...status,path:ROOT+'/'+token});
    } catch (error) {
      return res.status(error.statusCode || 503).json({message:error.statusCode===409 ? error.message : 'OPDS 연결 정보를 처리하지 못했습니다.'});
    }
  };
  app.get(url,headers,requireUserSession,handle('status'));
  app.post(url,headers,requireUserSession,requireSameOrigin,requireCsrf,handle('issue'));
  app.delete(url,headers,requireUserSession,requireSameOrigin,requireCsrf,handle('revoke'));
}

function createOpdsRouter({ tokenService, accountService, quotaService, downloads, getAuthorizedLibrary, enrichNovel, setNoStore }) {
  const router = createAsyncSafeRouter();
  const origins = getAllowedOrigins().map(value => URL.parse(value))
    .filter(url => url?.protocol === 'https:' || url?.protocol === 'http:');
  if (!tokenService || !downloads || !quotaService) return router;

  router.use((req,res,next) => {
    setNoStore(res);
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    const protocol = transportProtocol(req);
    if (!protocol || req.get('sec-fetch-site') === 'cross-site') return res.status(403).end();
    res.locals.opdsProtocol = protocol;
    return next();
  });
  router.param('token',async (_req,res,next,token) => {
    try {
      const session = await tokenService.authenticate(token);
      if (!session) return res.status(401).end();
      res.locals.opdsSession = session;
      res.locals.opdsRoot = ROOT+'/'+token;
      return next();
    } catch (error) { return sendError(res,error); }
  });

  function sendError(res, error) {
    if (res.headersSent || res.destroyed) return;
    res.removeHeader('Content-Disposition');
    res.removeHeader('Content-Length');
    const status = Number(error.statusCode || error.status) || 500;
    if (status >= 500) console.error('[opds]', error.code || 'request failed');
    res.status(status).end();
  }
  const accessFor = session => getUserLibraryAccessForSession(session, accountService);
  router.get('/:token/search.xml', (req, res) => {
    const protocol = res.locals.opdsProtocol;
    const candidates = origins.filter(url => url.protocol === protocol+':');
    const requested = normalizeOrigin(`${protocol}://${req.get('host')}`);
    const origin = candidates.find(url => url.origin === requested)?.origin
      || (protocol === 'https' && candidates.length === 1 ? candidates[0].origin : '');
    return res.type(OPEN_SEARCH).send(declaration
      + '<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/"><ShortName>Munloom</ShortName>'
      + '<Description>Munloom OPDS</Description>'
      + `<Url type="${xml(ATOM)}" template="${xml(origin+res.locals.opdsRoot)}?q={searchTerms}"/></OpenSearchDescription>`);
  });

  router.get('/:token', async (req, res) => {
    try {
      const offset = Number(req.query.offset ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0) return res.status(400).end();
      const query = String(req.query.q || '').slice(0, 120).trim();
      const needle = query.normalize('NFC').toLowerCase();
      const ctx = await getAuthorizedLibrary(req, res, accessFor(res.locals.opdsSession));
      if (!ctx) return;
      const page = [];
      let index = 0;
      for (const raw of ctx.filtered) {
        const novel = needle ? enrichNovel(raw) : raw;
        const matches = value => !needle || String(value || '').normalize('NFC').toLowerCase().includes(needle);
        const workMatches = matches(novel.title) || matches(novel.author) || matches(novel.fileName);
        for (const episode of novel.isMultiFile ? novel.episodes || [] : [null]) {
          if (!workMatches && !matches(episode?.title)) continue;
          if (index++ >= offset) page.push({novel:needle ? novel : enrichNovel(novel), episode});
          if (page.length > PAGE_SIZE) break;
        }
        if (page.length > PAGE_SIZE) break;
      }
      const root = res.locals.opdsRoot;
      const feedUrl = start => root + '?' + new URLSearchParams({offset:String(start), ...(query ? {q:query} : {})});
      const more = page.length > PAGE_SIZE;
      if (more) page.pop();
      const feedId = feedUrl(offset);
      const updated = new Date(Math.max(0, ...page.map(({novel,episode}) => stamp(novel,episode)))).toISOString();
      const entries = page.map(({novel,episode}) => {
        const title = episode ? novel.title+' · '+(episode.title || episode.fileName) : novel.title;
        const {type} = formatFor(episode?.path || novel.singlePath);
        const url = root+'/download/'+encodeURIComponent(novel.id) + (episode ? '?episodeId='+encodeURIComponent(episode.id) : '');
        return `<entry><id>urn:txt-reader:${xml(novel.id)}${episode ? ':'+xml(episode.id) : ''}</id><title>${xml(title)}</title>`
          + `<updated>${new Date(stamp(novel,episode)).toISOString()}</updated><author><name>${xml(novel.author || 'Munloom')}</name></author>`
          + (novel.description ? `<summary type="text">${xml(novel.description)}</summary>` : '')
          + link('http://opds-spec.org/acquisition', type, url) + '</entry>';
      }).join('');
      return res.type(ATOM).send(declaration + '<feed xmlns="http://www.w3.org/2005/Atom">'
        + `<id>urn:txt-reader:opds:${digest(res.locals.opdsSession.userId + ':' + offset + ':' + query).toString('hex')}</id><title>Munloom</title><updated>${updated}</updated><author><name>Munloom</name></author>`
        + link('self',ATOM,feedId) + link('start',ATOM,root) + link('search',OPEN_SEARCH,root+'/search.xml')
        + (more ? link('next',ATOM,feedUrl(offset+PAGE_SIZE)) : '')
        + (offset > 0 ? link('previous',ATOM,feedUrl(Math.max(0,offset-PAGE_SIZE))) : '')
        + entries + '</feed>');
    } catch (error) { sendError(res,error); }
  });

  router.get('/:token/download/:novelId', async (req, res) => {
    const session = res.locals.opdsSession;
    let release, file;
    try {
      if (req.get('range')) return res.status(416).end();
      const ctx = await getAuthorizedLibrary(req,res,accessFor(session));
      if (!ctx) return;
      const novel = ctx.filtered.find(item => item.id === req.params.novelId);
      if (!novel) return res.status(404).end();
      const episodeId = String(req.query.episodeId || '');
      const episode = novel.isMultiFile ? novel.episodes?.find(item => item.id === episodeId) : null;
      if (novel.isMultiFile ? !episode : episodeId) return res.status(404).end();
      release = downloads.acquire(session.userId);
      const {format,type} = formatFor(episode?.path || novel.singlePath);
      const quota = await quotaService.readQuota(session.userId);
      if (!quota.enabled) return res.status(403).end();
      file = await downloads.source({...ctx,novel},episodeId,format);
      if (quota.remainingBytes !== null && file.bytes > quota.remainingBytes) return res.status(429).end();
      if (req.method !== 'HEAD') {
        await quotaService.chargeOpds(session.userId,file.bytes,randomUUID(),async () => {
          if (!(await tokenService.authenticate(req.params.token))) throw Object.assign(new Error(),{statusCode:403});
          const {access} = accessFor(session);
          assertNovelAllowed(access,novel);
          if (episode) assertEpisodeAllowed(access,novel,episode);
          if (!await file.isCurrent()) throw Object.assign(new Error(),{statusCode:409});
          if (req.aborted || res.destroyed) throw Object.assign(new Error(),{statusCode:499});
        });
      }
      const name = format === 'epub' ? file.filename.replace(/\.txt$/i,'.epub') : file.filename;
      res.attachment(name);
      res.setHeader('Content-Type',type);
      res.setHeader('Content-Length',String(file.bytes));
      res.setHeader('Accept-Ranges','none');
      if (req.method === 'HEAD') return res.end();
      await pipeline(file.handle.createReadStream({autoClose:false}),res);
    } catch (error) { sendError(res,error); }
    finally { try { await file?.handle.close(); } finally { release?.(); } }
  });
  return router;
}

function stamp(novel, episode) {
  const value = Number(episode?.modifiedAt || novel.modifiedAt || 0);
  return Number.isFinite(value) && value > 0 && value <= 8.64e15 ? value : 0;
}

function createOpdsTokenRouter(options) {
  const router = createAsyncSafeRouter();
  registerOpdsTokenRoutes({...options,app:router});
  return router;
}
module.exports = { createOpdsRouter, registerOpdsTokenRoutes, createOpdsTokenRouter };
