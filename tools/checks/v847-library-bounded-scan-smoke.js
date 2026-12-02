#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { LIBRARY_BUILD_BOUNDED_SCAN_PASS, createLibraryService } = require('../../server/services/library-service');

const PASS = 'v847-library-bounded-scan-smoke-pass';
assert.equal(LIBRARY_BUILD_BOUNDED_SCAN_PASS, 'v847-library-build-bounded-scan-pass');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'txt-reader-v847-scan-'));
for (let i = 0; i < 12; i += 1) {
  const dir = path.join(root, `folder-${String(i).padStart(2, '0')}`);
  fs.mkdirSync(dir, { recursive:true });
  fs.writeFileSync(path.join(dir, `book-${i}.txt`), `본문 ${i}`);
}
const originalReaddir = fs.promises.readdir.bind(fs.promises);
let active = 0;
let maxActive = 0;
fs.promises.readdir = async function patchedReaddir(target, options) {
  if (String(target).startsWith(root)) {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise(resolve => setTimeout(resolve, 12));
    try { return await originalReaddir(target, options); }
    finally { active -= 1; }
  }
  return originalReaddir(target, options);
};
(async () => {
  try {
    const service = createLibraryService({
      libraryPath:root,
      encodeStableId:value => crypto.createHash('sha1').update(String(value)).digest('hex'),
      libraryBuildScanConcurrency:4,
      libraryChangeCheckTtlMs:60000,
      libraryDeepSignatureCheckTtlMs:60000
    });
    const library = await service.warmLibraryCache();
    assert.equal(library.length, 12, 'bounded concurrent scan must preserve complete catalog');
    assert(maxActive >= 2, `expected overlapping directory reads, got maxActive=${maxActive}`);
    assert(maxActive <= 4, `directory scan concurrency exceeded configured bound: ${maxActive}`);
    const status = service.getCacheStatus();
    assert.equal(status.libraryCache.buildScanConcurrency, 4);
    assert.equal(status.libraryCache.buildBoundedScanPass, LIBRARY_BUILD_BOUNDED_SCAN_PASS);
    await service.closeDurableCatalogCache?.();
    console.log(JSON.stringify({ pass:PASS, novels:library.length, maxActive }));
  } finally {
    fs.promises.readdir = originalReaddir;
    fs.rmSync(root, { recursive:true, force:true });
  }
})().catch(error => { console.error(error); process.exit(1); });
