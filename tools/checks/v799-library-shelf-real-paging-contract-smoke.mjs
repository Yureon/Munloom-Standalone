#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import {
  LIBRARY_SHELF_ABSOLUTE_OFFSET_PASS,
  LIBRARY_SHELF_DOM_RECONCILE_PASS,
  loadLibraryShelfPageRuntime
} from '../../public/scripts/rebuild/features/library-shelf-runtime.mjs';

assert.equal(LIBRARY_SHELF_ABSOLUTE_OFFSET_PASS, 'v799-library-shelf-absolute-offset-pass');
assert.equal(LIBRARY_SHELF_DOM_RECONCILE_PASS, 'v799-library-shelf-dom-reconcile-pass');

const runtime = fs.readFileSync('public/scripts/rebuild/features/library-shelf-runtime.mjs', 'utf8') + '\n' + fs.readFileSync('public/scripts/rebuild/features/library-shelf-render-runtime.mjs', 'utf8');
const apiSource = fs.readFileSync('public/scripts/rebuild/core/api.mjs', 'utf8');
const swSource = fs.readFileSync('public/sw.js', 'utf8');
const cleanupSource = fs.readFileSync('public/scripts/rebuild/features/library-install-controls-runtime.mjs', 'utf8');
const cachePolicySource = fs.readFileSync('server/middleware/cache-policy.js', 'utf8');
const libraryHtml = fs.readFileSync('public/library.html', 'utf8');
const siteHtml = fs.readFileSync('public/site.html', 'utf8');
const mobileHtml = fs.readFileSync('public/mobile.html', 'utf8');
const libraryEntry = fs.readFileSync('public/scripts/rebuild/library-page.mjs', 'utf8');
const siteEntry = fs.readFileSync('public/scripts/rebuild/site.mjs', 'utf8');
const mobileEntry = fs.readFileSync('public/scripts/rebuild/mobile.mjs', 'utf8');

assert(runtime.includes("offset:nextPageOffset"), 'next shelf page must request an absolute offset');
assert(runtime.includes("offset:prependStart"), 'previous shelf page must request an absolute offset');
assert(runtime.includes("LIBRARY_SHELF_OFFSET_MISMATCH"), 'offset mismatch fail-closed contract missing');
assert(runtime.includes("LIBRARY_SHELF_NON_ADVANCING_PAGE"), 'non-advancing duplicate page guard missing');
assert(runtime.includes('shelfGridMatchesItems(grid, items)'), 'DOM/state reconciliation guard missing');
assert(apiSource.includes("if (cacheBust) qs.set('_page'"), 'paging cache-bust retry query missing');
assert(apiSource.includes("const hasExplicitOffset = offset !== null"), 'null offset must not override a supplied shelf cursor');
const { ApiClient } = await import('../../public/scripts/rebuild/core/api.mjs');
{
  const api = new ApiClient({ deviceId:'v799-smoke' });
  let requestedPath = '';
  api.get = async path => { requestedPath = String(path || ''); return { ok:true }; };
  await api.novelShelf({ cursor:'cursor-token', limit:48 });
  const url = new URL(requestedPath, 'http://local.invalid');
  assert.equal(url.searchParams.get('cursor'), 'cursor-token', 'omitted/null offset must preserve cursor paging');
  assert.equal(url.searchParams.has('offset'), false, 'omitted/null offset must not serialize as offset=0');
  await api.novelShelf({ cursor:'ignored-token', offset:0, limit:48 });
  const explicit = new URL(requestedPath, 'http://local.invalid');
  assert.equal(explicit.searchParams.get('offset'), '0', 'explicit offset=0 must remain valid');
  assert.equal(explicit.searchParams.has('cursor'), false, 'explicit offset must take precedence over cursor');
}
assert(swSource.includes("EXECUTABLE_NETWORK_REFRESH_PASS = 'v799-service-worker-executable-network-refresh-pass'"), 'service worker executable refresh marker missing');
assert(swSource.includes("? await fetch(request, { cache:'no-store' })"), 'service worker executable cache-miss must bypass browser HTTP cache');
assert(cachePolicySource.includes("UNVERSIONED_REBUILD_EXECUTABLE_NO_STORE_PASS = 'v799-unversioned-rebuild-executable-no-store-pass'"), 'unversioned rebuild executable no-store marker missing');
assert(cachePolicySource.includes("res.setHeader('X-Unversioned-Rebuild-Executable', UNVERSIONED_REBUILD_EXECUTABLE_NO_STORE_PASS)"), 'unversioned rebuild executable response marker missing');
const require = createRequire(import.meta.url);
const { applyStaticCachePolicy, UNVERSIONED_REBUILD_EXECUTABLE_NO_STORE_PASS } = require('../../server/middleware/cache-policy.js');
const headers = new Map();
const fakeResponse = {
  setHeader(name, value) { headers.set(String(name).toLowerCase(), String(value)); },
  getHeader(name) { return headers.get(String(name).toLowerCase()); },
  type(value) { headers.set('content-type', String(value)); }
};
applyStaticCachePolicy(fakeResponse, '/srv/app/public/scripts/rebuild/features/library-shelf-runtime.mjs');
assert.match(headers.get('cache-control') || '', /no-store/, 'unversioned rebuild ESM must be served no-store');
assert.equal(headers.get('cdn-cache-control'), 'no-store', 'unversioned rebuild ESM CDN cache must be disabled');
assert.equal(headers.get('cloudflare-cdn-cache-control'), 'no-store', 'Cloudflare cache for unversioned rebuild ESM must be disabled');
assert.equal(headers.get('x-unversioned-rebuild-executable'), UNVERSIONED_REBUILD_EXECUTABLE_NO_STORE_PASS);
// Runtime bundles replaced direct main.mjs preloads. Preserve the cache
// identity check and ensure the preload target matches the entry's import.
const revision=JSON.parse(fs.readFileSync('public/metadata-assets.json','utf8')).assetRevision;
const registration=fs.readFileSync('public/scripts/service-worker-register.js','utf8');
for (const [name, source] of [['library.html', libraryHtml], ['site.html', siteHtml], ['mobile.html', mobileHtml]]) {
  const preload=source.match(/<link rel="x-deferred-modulepreload" data-(?:library|entry)-deferred-preload="1" href="([^" ]+)">/);
  assert(preload,`${name} deferred runtime preload missing`);
  assert.equal(preload[1],`/asset-revisions/${revision}/scripts/rebuild/bundles/reader-library-runtime.mjs`);
  assert(fs.existsSync('public/scripts/rebuild/bundles/reader-library-runtime.mjs'));
}
assert(registration.includes('link[data-library-deferred-preload],link[data-entry-deferred-preload]'));
for (const [name, source] of [['library-page.mjs', libraryEntry], ['site.mjs', siteEntry], ['mobile.mjs', mobileEntry]]) {
  assert.match(source, /import \{ mountAppShell, boot \} from '\.\/bundles\/reader-library-runtime\.mjs';/, `${name} import must match the runtime preload`);
}

const total = 900;
const catalog = Array.from({ length:total }, (_, index) => ({ id:`n${index}`, title:`Novel ${index}`, fileName:`n${index}.txt`, isMultiFile:false }));
const encode = offset => Buffer.from(JSON.stringify({ pass:'v566-library-shelf-cursor-pass', offset }), 'utf8').toString('base64url');
const makeState = () => {
  const items = catalog.slice(96, 576).map(item => ({ ...item }));
  return {
    libraryShelfScope:'all', libraryShelfSort:'title', libraryFilter:'', libraryShelfFilters:{},
    libraryShelfItems:items, novelById:new Map(items.map(item => [item.id,{ ...item }])),
    libraryShelfNextCursor:encode(576), libraryShelfLoading:false, libraryShelfLoadedCount:576, libraryShelfDroppedCount:96,
    libraryShelfTotal:total, libraryShelfCounts:{ all:total, favorites:0, recent:0 }, libraryShelfDomLimit:480,
    libraryFullCatalogLoaded:false, favorites:new Set(), recents:[], current:null, progress:{}
  };
};
const box = {
  clientHeight:600, scrollHeight:6000, scrollTop:5200, dataset:{}, classList:{ remove(){} },
  querySelector(){ return null; }, querySelectorAll(){ return []; }, getBoundingClientRect(){ return { top:0, bottom:600 }; }
};

// Reproduce the real failure class: an intermediary first replays offset 0 even
// though the client is at absolute offset 576. v799 must notice the response
// offset, retry with an explicit cache-bust URL, and only then advance state.
{
  const state = makeState();
  const calls = [];
  let attempt = 0;
  const app = { state, els:{ novelList:box }, api:{ async novelShelf(query){
    calls.push({ ...query });
    attempt += 1;
    const requested = Math.max(0, Number(query.offset) || 0);
    const offset = attempt === 1 ? 0 : requested;
    const items = catalog.slice(offset, offset + 48);
    return { items, total, offset, nextCursor:offset + items.length < total ? encode(offset + items.length) : '', counts:{all:total,favorites:0,recent:0}, focus:{requested:'',found:false,index:-1,offset} };
  } } };
  const errors = [];
  const result = await loadLibraryShelfPageRuntime(app, { reset:false, source:'v799-offset-replay' }, { syncLibraryChrome(){}, renderLibrary(){}, toast(_app,_kind,_title,message){ errors.push(message); } });
  assert.equal(result.loaded, true);
  assert.equal(calls.length, 2, 'stale/mismatched page must be retried once');
  assert.equal(calls[0].offset, 576);
  assert.equal(calls[1].offset, 576);
  assert.match(String(calls[1].cacheBust || ''), /^v799-576-/);
  assert.equal(state.libraryShelfLoadedCount, 624);
  assert.equal(state.libraryShelfDroppedCount, 144);
  assert.equal(state.libraryShelfItems[0].id, 'n144');
  assert.equal(state.libraryShelfItems.at(-1).id, 'n623');
  assert.equal(state.libraryShelfAbsoluteOffsetLast.responseOffset, 576);
  assert.equal(state.libraryShelfAbsoluteOffsetLast.absoluteEnd, 624);
  assert.equal(errors.length, 0);
}

// A response may claim the requested offset while replaying already visible ids.
// Do not increment the summary counter or cursor in that case.
{
  const state = makeState();
  const beforeLoaded = state.libraryShelfLoadedCount;
  const beforeDropped = state.libraryShelfDroppedCount;
  const app = { state, els:{ novelList:box }, api:{ async novelShelf(query){
    const offset = Math.max(0, Number(query.offset) || 0);
    const items = catalog.slice(96, 144); // deliberately duplicate current window
    return { items, total, offset, nextCursor:encode(offset + items.length), counts:{all:total,favorites:0,recent:0}, focus:{requested:'',found:false,index:-1,offset} };
  } } };
  const errors = [];
  await assert.rejects(
    loadLibraryShelfPageRuntime(app, { reset:false, source:'v799-duplicate-replay' }, { syncLibraryChrome(){}, renderLibrary(){}, toast(_app,_kind,_title,message){ errors.push(message); } }),
    error => error?.code === 'LIBRARY_SHELF_NON_ADVANCING_PAGE'
  );
  assert.equal(state.libraryShelfLoadedCount, beforeLoaded, 'duplicate page must not inflate loaded count');
  assert.equal(state.libraryShelfDroppedCount, beforeDropped, 'duplicate page must not move the window');
  assert.equal(state.libraryShelfItems[0].id, 'n96');
  assert.equal(state.libraryShelfItems.at(-1).id, 'n575');
  assert.equal(errors.length, 1);
}

console.log(JSON.stringify({
  pass:'v799-library-shelf-real-paging-contract-pass',
  absoluteOffset:true,
  staleReplayRetry:true,
  nonAdvancingGuard:true,
  domReconcile:true,
  cursorOffsetQueryFix:true,
  executableNetworkRefresh:true,
  unversionedExecutableNoStore:true,
  versionedMainEntry:true
}));
