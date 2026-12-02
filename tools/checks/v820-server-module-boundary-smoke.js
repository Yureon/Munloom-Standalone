#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '../..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const size = rel => fs.statSync(path.join(root, rel)).size;

const routes = read('server/routes/novels-routes.js');
const engine = read('server/services/library-variant-presentation-manager.js');
const budgets = {
  'server/routes/novels-routes.js':118000,
  'server/routes/novels-catalog-route-handlers.js':7000,
  'server/routes/novels-content-route-handlers.js':11000,
  'server/routes/novels-variant-route-handlers.js':19000,
  'server/services/library-variant-presentation-manager.js':24000,
  'server/services/metadata-service.js':140000,
  'server/services/metadata-store-service.js':135000,
  'server/services/library-service.js':87000,
  'server/services/library-signature-coordinator.js':16000,
  'server/services/library-durable-catalog-manager.js':11000,
  'server/services/library-snapshot-coordinator.js':11000
};
for (const [file,max] of Object.entries(budgets)) {
  assert(size(file) <= max, `${file} exceeds v820 module budget: ${size(file)} > ${max}`);
}
assert(routes.includes("require('../services/library-variant-presentation-manager')"), 'novels router must delegate presentation engine');
for (const rel of ['novels-catalog-route-handlers','novels-content-route-handlers','novels-variant-route-handlers']) assert(routes.includes(`require('./${rel}')`), `novels router must delegate ${rel}`);
assert(routes.includes('createLibraryVariantPresentationManager({'), 'presentation manager wiring missing');
assert(!routes.includes('function tryLocalMetadataRegroup('), 'local regroup implementation must stay out of route module');
assert(!routes.includes('function tryIncrementalMetadataPresentationRefresh('), 'incremental presentation engine must stay out of route module');
assert(engine.includes("LIBRARY_VARIANT_PRESENTATION_ENGINE_PASS = 'v820-library-variant-presentation-engine-pass'"), 'v820 presentation engine pass missing');
assert(engine.includes('function tryLocalMetadataRegroup('), 'local regroup implementation missing from presentation engine');
assert(engine.includes('function tryIncrementalMetadataPresentationRefresh('), 'incremental refresh implementation missing from presentation engine');
assert(engine.includes('incrementalTopologyOut:topology'), 'presentation topology preservation missing');
const oldRouteBytes = 156119;
assert(size('server/routes/novels-routes.js') < oldRouteBytes - 12000, 'v820 route split must remove at least 12KB from novels-routes.js');
console.log(JSON.stringify({
  pass:'v820-server-module-boundary-pass',
  oldRouteBytes,
  routeBytes:size('server/routes/novels-routes.js'),
  presentationEngineBytes:size('server/services/library-variant-presentation-manager.js'),
  budgets
}));
