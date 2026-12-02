#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMetadataCoverThumbnailService } = require('../../server/services/metadata-cover-thumbnail-service');

const root = path.resolve(__dirname, '../..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

(async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'txt-reader-v846-thumb-'));
  try {
    const service = createMetadataCoverThumbnailService({ coverDir:temp, enabled:true, width:448, quality:72 });
    const assetId = 'a'.repeat(64);
    const dir = path.join(temp, '.shelf-v1');
    fs.mkdirSync(dir, { recursive:true });
    const fakeWebp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([20,0,0,0]), Buffer.from('WEBP'), Buffer.alloc(20, 1)]);
    fs.writeFileSync(path.join(dir, `${assetId}.webp`), fakeWebp, { mode:0o600 });
    const opened = await service.openThumbnailForRead(assetId);
    assert(opened, 'generated shelf thumbnail must be openable through O_NOFOLLOW path');
    assert.strictEqual(opened.mime, 'image/webp');
    assert.strictEqual(opened.stat.size, fakeWebp.length);
    await opened.close();
    const status = service.getStatus();
    assert.strictEqual(status.width, 448);
    assert.strictEqual(status.quality, 72);
    assert.strictEqual(status.schema, 'shelf-v1');
    assert(status.maxCacheBytes >= 32 * 1024 * 1024, 'thumbnail cache must remain bounded');
    await service.stop();

    const coverService = read('server/services/metadata-cover-service.js');
    const thumbService = read('server/services/metadata-cover-thumbnail-service.js');
    const routes = read('server/routes/metadata-routes.js');
    const shelfRender = read('public/scripts/rebuild/features/library-shelf-render-runtime.mjs');
    const dockerfile = read('Dockerfile');
    const env = read('server/config/env.js');

    assert(coverService.includes('openShelfThumbnailForRead'), 'cover service must expose shelf rendition read path');
    assert(coverService.includes('warmShelfThumbnail(assetId)'), 'newly persisted covers must warm the shelf rendition asynchronously');
    assert(thumbService.includes("'-thumbnail', `${width}x${width * 2}>`"), 'thumbnail renderer must cap decoded shelf dimensions');
    assert(thumbService.includes("'webp:method=4'"), 'thumbnail renderer must encode bounded WebP output');
    assert(routes.includes("String(req.query?.variant || '') === 'shelf-v1'"), 'cover route must recognize the shelf rendition variant');
    assert(routes.includes("private, max-age=86400, immutable"), 'shelf renditions should use one-day private immutable freshness');
    assert(routes.includes("metadata-cover-v846-shelf-original-fallback"), 'renderer failure must fall back to the original without pinning it as a thumbnail');
    assert(shelfRender.includes("coverThumbnailUrl as shelfCoverRenditionUrl") && read('public/scripts/rebuild/core/cover-assets.mjs').includes("?variant=shelf-v1"), 'library shelf cards must request the rendition URL, not the full original');
    assert(shelfRender.includes('const shelfCoverUrl = shelfCoverRenditionUrl(novel.coverUrl);'), 'shelf cover URL normalization must remain a direct rendition lookup without per-image LCP query churn');
    assert(shelfRender.includes('src:shelfCoverUrl'), 'normalized shelf rendition URL must remain the image src');
    assert(dockerfile.includes('apt-get install -y --no-install-recommends imagemagick'), 'production image must install the thumbnail renderer');
    assert(env.includes('METADATA_COVER_SHELF_THUMB_WIDTH'), 'thumbnail width must be runtime-configurable');
    assert(env.includes('METADATA_COVER_SHELF_THUMB_CACHE_MAX_BYTES'), 'thumbnail cache budget must be runtime-configurable');

    console.log(JSON.stringify({ pass:'v846-library-cover-thumbnail-rendition-smoke-pass', width:448, quality:72, format:'webp', cache:'bounded' }));
  } finally {
    fs.rmSync(temp, { recursive:true, force:true });
  }
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
