'use strict';
const path = require('node:path');
const {statMtimeMs} = require('./metadata-source-identity');
const PASS = 'v1170-library-incremental-scan-pass';

function legacyDirectorySignature(stat) {
  return `${Math.floor(statMtimeMs(stat))}:${stat.size || 0}`;
}
function directorySignature(stat) {
  // Keep exact bigint time and identity. Old snapshots are readable but do not
  // supply sufficient proof for skipping a directory's file enumeration.
  if (typeof stat?.mtimeNs !== 'bigint' || typeof stat?.ctimeNs !== 'bigint' ||
      typeof stat?.ino !== 'bigint' || stat.ino <= 0n || typeof stat?.dev !== 'bigint') return legacyDirectorySignature(stat);
  return `v2:${stat.dev}:${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}`;
}
function isStrongSignature(value) { return /^v2:\d+:\d+:-?\d+:-?\d+:\d+$/.test(String(value || '')); }
function retryFullScan(message) { const error = new Error(message); error.code = 'LIBRARY_INCREMENTAL_RETRY_FULL'; return error; }

// Derive the reusable tree from the committed catalog itself. No second disk
// cache, duplicated novel payloads or separate migration are required.
function buildDirectoryReuseIndex(libraryPath, signatures, data) {
  const root = path.resolve(libraryPath), tree = new Map(), ids = new Set();
  const within = value => value === root || value.startsWith(root + path.sep);
  for (const [dir,signature] of signatures || []) {
    if (!within(dir) || !isStrongSignature(signature)) return null;
    tree.set(dir,{signature,children:[],novels:[]});
  }
  if (!tree.has(root)) return null;
  for (const dir of tree.keys()) {
    if (dir === root) continue;
    const parent = tree.get(path.dirname(dir));
    if (!parent) return null;
    parent.children.push(dir);
  }
  for (const novel of data || []) {
    if (!novel?.id || ids.has(novel.id)) return null;
    ids.add(novel.id);
    const files = novel.isMultiFile ? novel.episodes : [{path:novel.singlePath}];
    if (!Array.isArray(files) || !files.length) return null;
    let dir;
    for (const file of files) {
      if (typeof file?.path !== 'string' || !file.path || path.isAbsolute(file.path)) return null;
      const absolute = path.resolve(root,file.path), owner = path.dirname(absolute);
      if (!within(owner) || (dir && dir !== owner)) return null;
      dir = owner;
    }
    const entry = tree.get(dir);
    if (!entry) return null;
    entry.novels.push(novel);
  }
  return tree;
}
module.exports = {PASS,legacyDirectorySignature,directorySignature,isStrongSignature,buildDirectoryReuseIndex,retryFullScan};
