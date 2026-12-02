#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.resolve(__dirname, '../..');
const PASS = 'v457-periodic-device-sync-dirty-check-smoke-pass';
const src = fs.readFileSync(path.join(root, 'public/scripts/rebuild/features/sync/periodic-device-sync.mjs'), 'utf8');
const helper = fs.readFileSync(path.join(root, 'public/scripts/rebuild/features/sync/periodic-state-push.mjs'), 'utf8');
assert.ok(src.includes(`PERIODIC_DEVICE_SYNC_DIRTY_CHECK_PASS = '${PASS}'`), 'dirty-check marker missing');
assert.ok(src.includes("PERIODIC_DEVICE_SYNC_VISIBILITY_GUARD_PASS = 'v565-periodic-device-sync-visibility-guard-pass'"), 'visibility guard marker missing');
assert.ok(helper.includes('function buildPeriodicSyncEnvelope(app)'), 'stable payload builder missing');
assert.ok(helper.includes('function stableStringify(value)'), 'stable stringify helper missing');
assert.ok(helper.includes('function hashStablePayload(value)'), 'payload hash helper missing');
assert.ok(src.includes('state.lastSuccessfulPayloadHash = payloadHash;'), 'payload hash must update after successful PUT');
assert.ok(src.includes("return { ok: true, skipped: true, pass: PERIODIC_DEVICE_SYNC_DIRTY_CHECK_PASS };"), 'unchanged payload must skip PUT');
// The scheduler moved from a fixed timeout literal to a lifecycle-aware
// callback. Validate the forced initial write and dirty suppression using
// the actual event/timer fixture instead of requiring its old spelling.
const {spawnSync}=require('node:child_process');
const runtime=spawnSync(process.execPath,[path.join(__dirname,'v1031-event-driven-sync-battery-smoke.mjs')],{encoding:'utf8'});
assert.strictEqual(runtime.status,0,runtime.stderr||runtime.stdout);
const observed=JSON.parse(runtime.stdout);assert.strictEqual(observed.initialWrites,1);assert.strictEqual(observed.unchangedWritesPer10Minutes,0);
assert.ok(src.includes("document.visibilityState === 'hidden'"), 'hidden documents must skip periodic sync');
assert.ok(src.includes("navigator.onLine === false"), 'offline clients must skip periodic sync');
assert.ok(src.includes("document.addEventListener('visibilitychange', state.visibilityHandler)"), 'visibility resume handler missing');
assert.ok(src.includes("document.removeEventListener('visibilitychange', state.visibilityHandler)"), 'visibility handler cleanup missing');
const catchBlock = src.slice(src.indexOf('} catch {'), src.indexOf('} finally {'));
assert.ok(!catchBlock.includes('lastSuccessfulPayloadHash'), 'hash update must not be in a failure path');
console.log(JSON.stringify({ pass: PASS }));
