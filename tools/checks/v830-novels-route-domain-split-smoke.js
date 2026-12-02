#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '../..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const size = rel => fs.statSync(path.join(root, rel)).size;
const { createNovelsCatalogRouteHandlers, NOVELS_CATALOG_ROUTE_HANDLERS_PASS } = require('../../server/routes/novels-catalog-route-handlers');
const { createNovelsContentRouteHandlers, NOVELS_CONTENT_ROUTE_HANDLERS_PASS } = require('../../server/routes/novels-content-route-handlers');
const { createNovelsVariantRouteHandlers, NOVELS_VARIANT_ROUTE_HANDLERS_PASS } = require('../../server/routes/novels-variant-route-handlers');

function makeRes() {
  const headers = new Map();
  return {
    statusCode:200,
    body:null,
    status(code){ this.statusCode=code; return this; },
    json(body){ this.body=body; return body; },
    setHeader(k,v){ headers.set(String(k).toLowerCase(), v); },
    getHeader(k){ return headers.get(String(k).toLowerCase()); }
  };
}

(async () => {
  const routePath = 'server/routes/novels-routes.js';
  const catalogPath = 'server/routes/novels-catalog-route-handlers.js';
  const contentPath = 'server/routes/novels-content-route-handlers.js';
  const variantPath = 'server/routes/novels-variant-route-handlers.js';
  const route = read(routePath);
  const catalogSource = read(catalogPath);
  const contentSource = read(contentPath);
  const variantSource = read(variantPath);
  const budgets = { [routePath]:118000, [catalogPath]:7000, [contentPath]:11000, [variantPath]:19000 };
  for (const [rel,max] of Object.entries(budgets)) assert(size(rel) <= max, `${rel} exceeds v830 budget: ${size(rel)} > ${max}`);
  for (const rel of ['./novels-catalog-route-handlers','./novels-content-route-handlers','./novels-variant-route-handlers']) assert(route.includes(`require('${rel}')`), `novels-routes missing ${rel}`);
  for (const token of [
    "router.get('/novels', catalogRouteHandlers.list)",
    "router.get('/novels/:novelId/content', contentRouteHandlers.content)",
    "router.get('/novels/:novelId/episodes/:episodeId', contentRouteHandlers.episodeContent)",
    "router.post('/novels/:novelId/variant-representative', requireSameOrigin, requireCsrf, variantRouteHandlers.representative)",
    "router.post('/novels/:novelId/variant-undo', requireSameOrigin, requireCsrf, variantRouteHandlers.undo)"
  ]) assert(route.includes(token), `route registration lost: ${token}`);
  assert(!route.includes("error:'legacy_novels_unpaged_too_large'"), 'legacy catalog implementation must stay out of route registry');
  assert(!route.includes("signal: abortContext.signal"), 'content request implementation must stay out of route registry');
  assert(!route.includes('function requireVariantFullAccess('), 'variant edit implementation must stay out of route registry');
  assert(catalogSource.includes('legacy_novels_unpaged_too_large'));
  assert(contentSource.includes('signal: abortContext.signal'));
  assert(variantSource.includes('function requireVariantFullAccess('));

  let fullSerializeCalls = 0;
  let enrichCalls = 0;
  const filtered = Array.from({length:6001}, (_,i) => ({ id:`n${i}`, title:`N${i}` }));
  const common = {
    setNoStore() {},
    getAuthorizedLibrary:async () => ({ filtered, auth:{ access:{mode:'all'} } }),
    LEGACY_NOVELS_PAGE_MAX:1000,
    LEGACY_NOVELS_MAX_UNPAGED:5000,
    LEGACY_NOVELS_PAGINATION_PASS:'legacy-pass',
    enrichNovel:n => { enrichCalls += 1; return n; },
    serializeNovelMeta:n => ({ id:n.id }),
    sha256:() => 'hash',
    LIBRARY_CATALOG_PERFORMANCE_PASS:'perf-pass',
    buildAuthCacheScope:() => 'scope',
    accountService:{},
    buildNovelsEtag:() => 'W/"x"',
    sendConditionalJson:(_req,res,body) => res.json(body),
    NOVELS_CONDITIONAL_CACHE_PASS:'conditional-pass',
    NOVELS_API_PAYLOAD_BUDGET_PASS:'payload-pass',
    NOVELS_API_RESPONSE_CACHE_BUDGET_PASS:'cache-pass',
    getSerializedNovelsBody:() => { fullSerializeCalls += 1; return { body:[], payloadBytes:0, serializeMs:0, responseCacheBytes:0, scope:'scope', bodyHash:'hash' }; },
    sendRouteError:(_res,err) => { throw err; }
  };
  const catalog = createNovelsCatalogRouteHandlers(common);
  assert.equal(catalog.pass, NOVELS_CATALOG_ROUTE_HANDLERS_PASS);
  const unpagedRes = makeRes();
  await catalog.list({ query:{} }, unpagedRes);
  assert.equal(unpagedRes.statusCode, 413, 'large unpaged legacy catalog must fail closed');
  assert.equal(unpagedRes.body.error, 'legacy_novels_unpaged_too_large');
  assert.equal(fullSerializeCalls, 0, 'large unpaged guard must run before full serialization');
  assert.equal(enrichCalls, 0, 'large unpaged guard must run before enrich pass');

  const pagedRes = makeRes();
  await catalog.list({ query:{ offset:'10', limit:'7' } }, pagedRes);
  assert.equal(pagedRes.statusCode, 200);
  assert.equal(pagedRes.body.items.length, 7);
  assert.equal(enrichCalls, 7, 'paged legacy route must enrich only requested slice');
  assert.equal(fullSerializeCalls, 0, 'paged route must not invoke full-catalog serializer');

  const content = createNovelsContentRouteHandlers({});
  const variant = createNovelsVariantRouteHandlers({ shelfText:v=>String(v||'') });
  assert.equal(content.pass, NOVELS_CONTENT_ROUTE_HANDLERS_PASS);
  assert.equal(variant.pass, NOVELS_VARIANT_ROUTE_HANDLERS_PASS);
  for (const name of ['meta','variants','episodes','content','episodeContent']) assert.equal(typeof content[name], 'function', `content handler missing ${name}`);
  for (const name of ['representative','candidates','merge','separate','exclude','undo']) assert.equal(typeof variant[name], 'function', `variant handler missing ${name}`);

  console.log(JSON.stringify({ pass:'v830-novels-route-domain-split-pass', sizes:Object.fromEntries(Object.keys(budgets).map(rel=>[rel,size(rel)])), catalogGuard:true, pagedSlice:true, routeRegistrations:true }));
})().catch(error => { console.error(error && error.stack || error); process.exit(1); });
