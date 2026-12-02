#!/usr/bin/env node
'use strict';
// Only prune generated chunks and the three families of historical metadata
// modules. Source modules, language packs, release snapshots and data are not candidates.
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const CANDIDATE = /^(?:scripts\/rebuild\/bundles\/chunk-[A-Z0-9]+\.mjs|scripts\/rebuild\/(?:metadata-page|features\/metadata-page-(?:move|selection))\.[a-f0-9]{12}\.mjs)$/;
const TOKEN = /(?:chunk-[A-Z0-9]+\.mjs|metadata-page(?:-(?:move|selection))?\.[a-f0-9]{12}\.mjs)/g;
function listFiles(dir, relative = '') {
  const result = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
    const rel = relative + entry.name;
    if (entry.isDirectory()) result.push(...listFiles(path.join(dir, entry.name), rel + '/'));
    else if (entry.isFile()) result.push(rel);
    else throw Error('Unexpected public asset type: ' + rel);
  }
  return result.sort();
}
function planPrune(root = ROOT) {
  const pub = path.join(root, 'public');
  const files = listFiles(pub);
  const candidates = new Set(files.filter(rel => CANDIDATE.test(rel)));
  const byName = new Map();
  for (const rel of candidates) {
    const name = path.basename(rel);
    if (byName.has(name)) throw Error('Ambiguous generated asset: ' + name);
    byName.set(name, rel);
  }
  const reached = new Set(), pending = [];
  function scan(rel) {
    let body = fs.readFileSync(path.join(pub, rel), 'utf8');
    if(rel==='sw.js')body=body.replace(/\/\/ PWA_CONTENT_HASHES_START[\s\S]*?\/\/ PWA_CONTENT_HASHES_END/,'');
    for (const name of body.match(TOKEN) || []) {
      const target = byName.get(name);
      if (!target) throw Error('Missing generated dependency: ' + name + ' referenced by ' + rel);
      if (!reached.has(target)) { reached.add(target); pending.push(target); }
    }
    // Bundles are generated with literal chunk specifiers. Fail closed if a
    // future generator introduces dynamic construction of a chunk path.
    if (rel.startsWith('scripts/rebuild/bundles/') && /(?:["'`]\.\/chunk-["'`]|\.\/chunk-\$\{)/.test(body)) {
      throw Error('Computed chunk path; explicit dependency manifest required: ' + rel);
    }
  }
  // The offline pack JSON is a generated copy of these roots, not an independent root.
  // Its inventory is rooted by local-offline-assets.json and sw.js; pack integrity
  // must be checked after any release update.
  for (const rel of files) {
    if (candidates.has(rel) || rel.startsWith('scripts/offline-packs/') || !/\.(?:mjs|js|html|css|json)$/.test(rel)) continue;
    scan(rel);
  }
  while (pending.length) scan(pending.pop());
  const removed = [...candidates].filter(rel => !reached.has(rel)).flatMap(rel => [rel, rel+'.br', rel+'.gz'].filter(item => files.includes(item)));
  return {removed, bytes:removed.reduce((sum, rel) => sum + fs.statSync(path.join(pub, rel)).size, 0), candidates:candidates.size, retained:reached.size};
}
function prune(root = ROOT, apply = false) {
  const plan = planPrune(root);
  if (apply) for (const rel of plan.removed) fs.unlinkSync(path.join(root, 'public', rel));
  return plan;
}
if (require.main === module) {
  const apply = process.argv.includes('--apply');
  const result = prune(ROOT, apply);
  console.log(JSON.stringify({apply, ...result, removedCount:result.removed.length}, null, 2));
}
module.exports = {listFiles, planPrune, prune};
