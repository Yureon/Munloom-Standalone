'use strict';

// The catalog is derived data. Only the catalog writer uses this database;
// user data and the mutation journal stay in their existing repositories.
const fs = require('node:fs');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { randomUUID } = require('node:crypto');
const { fsyncDirectoryAsync } = require('./json-file-store');
const SCHEMA = 1;
const PASS = 'v1169-sqlite-catalog-pass';

function exists(file) {
  try { fs.lstatSync(file); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}
function assertRegular(file) {
  if (exists(file) && !fs.lstatSync(file).isFile()) throw new Error('catalog SQLite path must be a regular file: ' + file);
}
function open(file, readOnly = false) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) assertRegular(file + suffix);
  if (!exists(file) && ['-wal','-shm','-journal'].some(suffix=>exists(file+suffix))) throw new Error('orphaned SQLite sidecars; isolate all catalog files before rebuilding');
  if (!readOnly) fs.mkdirSync(path.dirname(file), { recursive:true });
  const { DatabaseSync } = require('node:sqlite');
  // Restrict newly created files before SQLite creates its auxiliary files.
  if (!readOnly && !exists(file)) {
    const fd = fs.openSync(file, 'wx', 0o600); fs.closeSync(fd);
  }
  const db = new DatabaseSync(file, { readOnly });
  try {
    db.exec('PRAGMA busy_timeout=5000');
    if (!readOnly) {
      const mode = db.prepare('PRAGMA journal_mode=WAL').get();
      if (String(mode.journal_mode).toLowerCase() !== 'wal') throw new Error('catalog SQLite requires local WAL-capable storage');
      db.exec('PRAGMA synchronous=FULL');
    }
    return db;
  } catch (error) { db.close(); throw error; }
}
function checkSchema(db, create = false) {
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version === SCHEMA) return;
  if (!create || version !== 0) throw new Error('unsupported catalog SQLite schema: ' + version);
  // Do not adopt an unrelated SQLite database at the configured path.
  if (db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").get().n !== 0) throw new Error('unrecognized catalog SQLite database');
  db.exec(`CREATE TABLE catalog_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE catalog_novels (id TEXT PRIMARY KEY, payload TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE catalog_directories (path TEXT PRIMARY KEY, signature TEXT NOT NULL) WITHOUT ROWID;
    PRAGMA user_version=${SCHEMA}`);
}
function meta(db, key) {
  return db.prepare('SELECT value FROM catalog_meta WHERE key=?').get(key)?.value;
}
function readSnapshot(file) {
  const db = open(file, true);
  try {
    // One read transaction guarantees the header, order and rows are from the same commit.
    db.exec('BEGIN');
    checkSchema(db);
    const header = JSON.parse(meta(db, 'header'));
    const order = JSON.parse(meta(db, 'order'));
    const revision = meta(db, 'revision');
    if (!header || typeof header !== 'object' || !Array.isArray(order) || !revision) throw new Error('incomplete SQLite catalog');
    const positions = new Map();
    for (let i=0;i<order.length;i++){if(positions.has(order[i]))throw new Error('invalid catalog ordering');positions.set(order[i],i);}
    const data = new Array(order.length);
    let count=0;
    let jsonBytes = 0;
    for (const row of db.prepare('SELECT id,payload FROM catalog_novels').iterate()) {
      const novel = JSON.parse(row.payload);
      if (!novel || novel.id !== row.id) throw new Error('invalid catalog row identity');
      if(!positions.has(row.id))throw new Error('invalid catalog ordering');
      data[positions.get(row.id)]=novel;count++;jsonBytes += Buffer.byteLength(row.payload);
    }
    if (order.length !== count) throw new Error('invalid catalog ordering');
    const directories = db.prepare('SELECT path,signature FROM catalog_directories ORDER BY path').all().map(row => [row.path,row.signature]);
    if (header.novelCount !== order.length || header.directoryCount !== directories.length) throw new Error('catalog row count mismatch');
    const { novelCount, directoryCount, ...payload } = header;
    db.exec('COMMIT');
    return {ok:true, source:'sqlite', data:{...payload, directorySignatures:directories, data}, revision, jsonBytes, compressedBytes:0};
  } finally { db.close(); }
}
function writeDelta(file, delta) {
  const db = open(file);
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      checkSchema(db, true);
      const current = meta(db,'revision') || '';
      if (delta.expectedRevision !== null && current !== delta.expectedRevision) throw new Error('catalog SQLite changed outside the current writer');
      if (delta.reset) db.exec('DELETE FROM catalog_novels; DELETE FROM catalog_directories; DELETE FROM catalog_meta');
      const remove = db.prepare('DELETE FROM catalog_novels WHERE id=?');
      const upsert = db.prepare('INSERT INTO catalog_novels(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload');
      let jsonBytes = 0;
      for (const id of delta.deleted) remove.run(id);
      for (const novel of delta.changed) {
        const body = JSON.stringify(novel); jsonBytes += Buffer.byteLength(body); upsert.run(novel.id, body);
      }
      const removeDir = db.prepare('DELETE FROM catalog_directories WHERE path=?');
      const upsertDir = db.prepare('INSERT INTO catalog_directories(path,signature) VALUES(?,?) ON CONFLICT(path) DO UPDATE SET signature=excluded.signature');
      for (const dir of delta.deletedDirectories) removeDir.run(dir);
      for (const [dir,signature] of delta.changedDirectories) upsertDir.run(dir,signature);
      const set = db.prepare('INSERT INTO catalog_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
      if (delta.order !== null) set.run('order', JSON.stringify(delta.order));
      set.run('header',JSON.stringify(delta.header));
      const revision = randomUUID(); set.run('revision',revision);
      if (db.prepare('SELECT count(*) AS n FROM catalog_novels').get().n !== delta.header.novelCount || db.prepare('SELECT count(*) AS n FROM catalog_directories').get().n !== delta.header.directoryCount) throw new Error('catalog delta row count mismatch');
      db.exec('COMMIT');
      return {revision, jsonBytes, changed:delta.changed.length, deleted:delta.deleted.length, changedDirectories:delta.changedDirectories.length, deletedDirectories:delta.deletedDirectories.length, orderChanged:delta.order !== null, reset:delta.reset};
    } catch (error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
  } finally { db.close(); }
}
function workerWrite(file, delta) {
  return new Promise((resolve,reject) => {
    const worker = new Worker(__filename,{workerData:{catalogSqliteWrite:true,file,delta}});
    let response, failure;
    worker.once('message', value => { response=value; });
    worker.once('error', error => { failure=error; });
    worker.once('exit', code => {
      if (failure || code !== 0 || !response?.ok) reject(failure || new Error(response?.error || `catalog SQLite worker exit ${code}`));
      else resolve(response.result);
    });
  });
}
async function archiveLegacy(cachePath) {
  // Once the mutation journal can advance past the old snapshot, old releases
  // must not find that snapshot at either their primary or backup filename.
  for (const file of [cachePath,cachePath+'.bak']) {
    if (!exists(file)) continue;
    if (!fs.lstatSync(file).isFile()) throw new Error('legacy catalog path is not a regular file');
    const archive = file+'.pre-sqlite';
    await fs.promises.rename(file, exists(archive) ? archive+'.'+randomUUID() : archive);
  }
  // Also retry the directory sync if a previous archival failed after rename.
  await fsyncDirectoryAsync(path.dirname(cachePath));
}
function createSqliteCatalogStore(cachePath) {
  const file = cachePath+'.sqlite';
  let previous = null, previousDirs = null, previousOrder = null, revision = null;
  function remember(payload, nextRevision) {
    // Avoid allocating a temporary array of pair arrays during restore.
    previous = new Map();
    previousOrder = new Array(payload.data.length);
    for(let i=0;i<payload.data.length;i++){const row=payload.data[i];previous.set(row.id,row);previousOrder[i]=row.id;}
    previousDirs = new Map(payload.directorySignatures);
    revision = nextRevision;
  }
  function hasLegacy() { return exists(cachePath) || exists(cachePath+'.bak'); }
  function load() {
    if (!exists(file)) {
      if (['-wal','-shm','-journal'].some(suffix=>exists(file+suffix))) throw new Error('orphaned SQLite catalog sidecars');
      return null;
    }
    // A gzip primary reappearing after archival indicates a possible rollback
    // writer or inconsistent restore. Rebuild from the filesystem, not either
    // snapshot. A normal interrupted first migration has no matching archive.
    if ([cachePath,cachePath+'.bak'].some(old=>exists(old) && exists(old+'.pre-sqlite'))) throw new Error('legacy catalog reappeared after SQLite migration; rebuild required');
    return readSnapshot(file);
  }
  async function persist(payload) {
    const {data,directorySignatures,...header} = payload;
    const next = new Map();
    const changed = [], order = [];
    for (const novel of data) {
      if (typeof novel.id !== 'string' || !novel.id || next.has(novel.id)) throw new Error('invalid or duplicate catalog novel id');
      next.set(novel.id,novel); order.push(novel.id);
      // Catalog records are immutable after scan; reuseLibraryCatalog preserves
      // object identity only after a deep equality comparison of scanned rows.
      if (previous?.get(novel.id) !== novel) changed.push(novel);
    }
    const dirs = new Map(directorySignatures);
    const reset = previous === null;
    const delta = {expectedRevision:revision, reset, changed, deleted:previous ? [...previous.keys()].filter(id=>!next.has(id)) : [],
      changedDirectories:[...dirs].filter(([dir,sig])=>previousDirs?.get(dir)!==sig), deletedDirectories:previousDirs ? [...previousDirs.keys()].filter(dir=>!dirs.has(dir)) : [],
      order:previousOrder && order.length===previousOrder.length && order.every((id,i)=>id===previousOrder[i]) ? null : order,
      header:{...header,novelCount:next.size,directoryCount:dirs.size}};
    const result = await workerWrite(file,delta);
    // Update the baseline even when archival/journal subsequently fails: a
    // retry must compare against the transaction that actually reached disk.
    previous=next;previousDirs=dirs;previousOrder=order;revision=result.revision;
    await archiveLegacy(cachePath);
    result.databaseBytes = fs.statSync(file).size;
    return result;
  }
  return {file,load,remember,persist,hasLegacy};
}
if (!isMainThread && workerData?.catalogSqliteWrite) {
  try { parentPort.postMessage({ok:true,result:writeDelta(workerData.file,workerData.delta)}); }
  catch (error) { parentPort.postMessage({ok:false,error:error.message}); }
}
module.exports = { PASS, createSqliteCatalogStore, readSnapshot, writeDelta, exists };
