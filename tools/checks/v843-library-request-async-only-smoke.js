#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  LIBRARY_REQUEST_ACCESS_PASS,
  LIBRARY_REQUEST_ACCESS_UNAVAILABLE,
  selectLibraryReader,
  hasLibraryRequestReader,
  readLibraryForRequest,
  findNovelForRequest
} = require('../../server/services/library-request-access');

async function run() {
  assert.equal(LIBRARY_REQUEST_ACCESS_PASS, 'v843-library-request-async-only-adapter-pass');
  const calls = [];
  const service = {
    async getLibraryCachedForRequestAsync(options) { calls.push(['request', options?.waitMs]); return [{ id:'a' }, { id:'b' }]; },
    async getLibraryCachedAsync() { calls.push(['legacy-async']); return [{ id:'legacy-a' }]; },
    getLibraryCached() { calls.push(['legacy-sync']); return [{ id:'legacy-s' }]; }
  };
  assert.equal(selectLibraryReader(service)?.mode, 'request-async');
  assert.equal(hasLibraryRequestReader(service), true);
  assert.deepEqual(await readLibraryForRequest(service, { waitMs:321 }), [{ id:'a' }, { id:'b' }]);
  assert.deepEqual(calls, [['request', 321]], 'only request-aware async reader may serve request catalog reads');

  for (const legacyOnly of [
    { async getLibraryCachedAsync(){ return []; } },
    { getLibraryCached(){ return []; } },
    { async getLibraryCachedAsync(){ return []; }, getLibraryCached(){ return []; } }
  ]) {
    assert.equal(hasLibraryRequestReader(legacyOnly), false, 'legacy-only library service must not qualify as request reader');
    await assert.rejects(() => readLibraryForRequest(legacyOnly), error => error?.code === LIBRARY_REQUEST_ACCESS_UNAVAILABLE && error?.status === 503);
  }

  const directNovel = await findNovelForRequest({ async getNovelByIdCachedAsync(id){ return { id, direct:true }; } }, 'novel-1');
  assert.deepEqual(directNovel, { id:'novel-1', direct:true });
  const scannedNovel = await findNovelForRequest({ async getLibraryCachedForRequestAsync(){ return [{ id:'x' }, { id:'y' }]; } }, 'y');
  assert.equal(scannedNovel?.id, 'y');

  const root = path.resolve(__dirname, '../..');
  const adapter = fs.readFileSync(path.join(root, 'server/services/library-request-access.js'), 'utf8');
  assert(!adapter.includes('getLibraryCachedAsync'), 'request adapter must not retain generic async fallback');
  assert(!adapter.includes('getLibraryCached()'), 'request adapter must not retain sync fallback');

  const consumers = [
    'server/app.js',
    'server/routes/admin-users-routes.js',
    'server/routes/block-manifest-routes.js',
    'server/routes/metadata-routes.js',
    'server/routes/novels-routes.js',
    'server/routes/user-access-routes.js',
    'server/services/admin-diagnostics-service.js',
    'server/services/block-manifest-service.js',
    'server/services/fileops-service.js',
    'server/services/library-cleanup-service.js',
    'server/services/library-organization-service.js'
  ];
  for (const rel of consumers) {
    const source = fs.readFileSync(path.join(root, rel), 'utf8');
    assert(source.includes('readLibraryForRequest'), `${rel} must use the shared request adapter`);
    assert(!source.includes("typeof libraryService.getLibraryCachedForRequestAsync === 'function'"), `${rel} must not duplicate request reader selection`);
  }

  return { pass:'v843-library-request-async-only-smoke-pass', consumers:consumers.length };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error); process.exit(1); });
module.exports = { run };
