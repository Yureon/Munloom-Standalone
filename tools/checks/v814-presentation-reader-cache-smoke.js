#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  createMetadataStoreService
} = require('../../server/services/metadata-store-service');

const root = path.resolve(__dirname, '../..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

(async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'v814-presentation-delta-'));
  try {
    const store = createMetadataStoreService({
      storePath:path.join(tempRoot, 'work-metadata.json'),
      logger:{ warn(){}, error(){}, info(){} }
    });
    const novel = { id:'novel-v814', title:'V814 Book', author:'Author', progressAliases:['novel-v814'] };

    let revision = store.getAppliedRevision();
    store.saveManualMetadata(novel, { fields:['title','tags'], title:'V814 Book', tags:['alpha'] });
    let delta = store.getAppliedPresentationChangesSince(revision);
    assert.equal(delta.complete, true, 'initial applied delta should be available');
    assert.equal(delta.changes.length, 1);
    assert.equal(delta.changes[0].groupingSensitive, true, 'new applied-record presence must force safe full regroup');

    revision = store.getAppliedRevision();
    store.saveManualMetadata(novel, { fields:['tags'], tags:['beta'] });
    delta = store.getAppliedPresentationChangesSince(revision);
    assert.equal(delta.complete, true);
    assert.equal(delta.changes[0].groupingSensitive, false, 'tag-only update should be incremental');
    assert.equal(delta.changes[0].groupLocal, false, 'tag-only update should not rebuild variant group');
    assert(delta.changes[0].changedFields.includes('tags'));

    revision = store.getAppliedRevision();
    const coverId = 'a'.repeat(64);
    store.saveManualMetadata(novel, {
      fields:['cover'],
      coverAssetId:coverId,
      coverUrlLocal:`/api/metadata/covers/${coverId}`
    });
    delta = store.getAppliedPresentationChangesSince(revision);
    assert.equal(delta.complete, true);
    assert.equal(delta.changes[0].groupingSensitive, false, 'cover update must not force cross-library regroup');
    assert.equal(delta.changes[0].groupLocal, true, 'cover update can change representative quality and must rebuild only the current group');

    revision = store.getAppliedRevision();
    store.saveManualMetadata(novel, { fields:['title'], title:'V814 Renamed Book' });
    delta = store.getAppliedPresentationChangesSince(revision);
    assert.equal(delta.changes[0].groupingSensitive, true, 'title update must retain safe full regroup semantics');

    await store.close();
  } finally {
    fs.rmSync(tempRoot, { recursive:true, force:true });
  }

  const routes = read('server/routes/novels-routes.js');
  const presentationEngine = read('server/services/library-variant-presentation-manager.js');
  const presentationSources = `${routes}\n${presentationEngine}`;
  assert(routes.includes("v814-library-variant-incremental-metadata-pass"), 'incremental metadata presentation pass missing');
  assert(presentationSources.includes('getPresentationChangesSince'), 'metadata presentation delta feed is not consumed');
  assert(presentationSources.includes('tryIncrementalMetadataPresentationRefresh'), 'incremental presentation refresh helper missing');
  assert(routes.includes('Number(options.authorizedLibraryCacheMax) || 12'), 'authorized cache entry budget must default to 12');
  assert(routes.includes('Number(options.authorizedLibraryCacheMaxRefs) || 480_000'), 'authorized cache reference budget missing');
  assert(!routes.includes('while (byAccess.size > 128)'), 'legacy 128-entry ACL cache cap must stay removed');
  assert(routes.includes('cache.entries.size > AUTHORIZED_LIBRARY_CACHE_MAX || cache.refs > AUTHORIZED_LIBRARY_CACHE_MAX_REFS'), 'ACL cache must evict by both entries and refs');

  const reader = read('public/scripts/rebuild/features/reader.mjs');
  const openStart = reader.indexOf('async function openNovel');
  const openEnd = reader.indexOf('\nasync function loadChunk', openStart);
  const openNovel = reader.slice(openStart, openEnd > openStart ? openEnd : undefined);
  assert(openNovel.includes('const needsManifestBeforeOpen = opts.globalBlockIndex != null;'), 'reader open must distinguish exact block jumps from normal opens');
  assert(/if \(needsManifestBeforeOpen\) \{[\s\S]*?await ensureBlockManifest/.test(openNovel), 'exact block jump must still await the manifest');
  const chunkCommit = openNovel.indexOf('const openedChunk = await loadChunk');
  const backgroundManifest = openNovel.indexOf("source: 'open-novel-manifest-background'");
  assert(chunkCommit >= 0 && backgroundManifest > chunkCommit, 'normal open must commit the first chunk before background manifest completion');
  const prefixBeforeChunk = openNovel.slice(0, chunkCommit);
  const unconditionalAwait = prefixBeforeChunk.match(/(^|\n)\s*(?:const\s+\w+\s*=\s*)?await\s+ensureBlockManifest\s*\(/g) || [];
  assert.equal(unconditionalAwait.length, 0, 'normal reader open must not unconditionally await whole-file block manifest before first chunk');

  console.log(JSON.stringify({
    pass:'v814-presentation-reader-cache-pass',
    metadataDelta:true,
    readerFirstChunkBeforeManifest:true,
    authorizedCache:{ maxEntries:12, maxRefs:480000 }
  }));
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
