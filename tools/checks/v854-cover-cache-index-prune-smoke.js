#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMetadataCoverService } = require('../../server/services/metadata-cover-service');
const { createMetadataCoverThumbnailService } = require('../../server/services/metadata-cover-thumbnail-service');

const PNG_1X1 = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f0001040100b51c0c020000000049454e44ae426082','hex');
const transport = { async fetchProvider(){ throw new Error('unused'); } };

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'v854-cover-index-'));
  const coverDir = path.join(root, 'covers');
  fs.mkdirSync(coverDir, { recursive:true });
  let first = createMetadataCoverService({ coverDir, transport, thumbnailEnabled:false, minOrphanAgeMs:0, pruneIntervalMs:60000 });
  await first.cacheUploadedCover(PNG_1X1, { contentType:'image/png' });
  await first.pruneCache('test-first');
  const firstStatus = first.getStatus();
  assert.equal(firstStatus.cacheIndex.recoveryScans, 1, 'first startup without index must perform one recovery scan');
  await first.stop();

  let readdirCalls = 0;
  const originalReaddir = fs.promises.readdir;
  fs.promises.readdir = async function(...args) { readdirCalls += 1; return originalReaddir.apply(this, args); };
  let second;
  try {
    second = createMetadataCoverService({ coverDir, transport, thumbnailEnabled:false, minOrphanAgeMs:0, pruneIntervalMs:60000 });
    await second.pruneCache('test-second');
    const status = second.getStatus();
    assert.equal(status.cacheIndex.recoveryScans, 0, 'valid persistent cover index must avoid startup recovery scan');
    assert.equal(status.cacheIndex.loadedFromDisk, true, 'cover index must load from disk');
    assert.equal(readdirCalls, 0, 'indexed cover prune must not scan the whole directory');
  } finally {
    fs.promises.readdir = originalReaddir;
    if (second) await second.stop();
  }

  const thumbDir = path.join(root, 'thumb-covers');
  fs.mkdirSync(path.join(thumbDir, '.shelf-v1'), { recursive:true });
  const thumbName = `${'b'.repeat(64)}.webp`;
  fs.writeFileSync(path.join(thumbDir, '.shelf-v1', thumbName), Buffer.from('524946460400000057454250','hex'));
  const t1 = createMetadataCoverThumbnailService({ coverDir:thumbDir, enabled:true });
  await t1.pruneCache('first');
  assert.equal(t1.getStatus().cacheIndex.recoveryScans, 1, 'first thumbnail startup must seed its index once');
  await t1.stop();
  readdirCalls = 0;
  fs.promises.readdir = async function(...args) { readdirCalls += 1; return originalReaddir.apply(this, args); };
  let t2;
  try {
    t2 = createMetadataCoverThumbnailService({ coverDir:thumbDir, enabled:true });
    await t2.pruneCache('second');
    assert.equal(t2.getStatus().cacheIndex.recoveryScans, 0, 'thumbnail index must reload without a recovery scan');
    assert.equal(readdirCalls, 0, 'indexed thumbnail prune must not scan the whole directory');
  } finally {
    fs.promises.readdir = originalReaddir;
    if (t2) await t2.stop();
    fs.rmSync(root, { recursive:true, force:true });
  }
  console.log(JSON.stringify({ pass:'v854-cover-cache-index-prune-smoke-pass', coverRecoveryScans:0, thumbnailRecoveryScans:0 }));
})().catch(error => { console.error(error); process.exit(1); });
