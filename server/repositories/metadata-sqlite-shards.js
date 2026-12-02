'use strict';
// Immutable snapshot identities are published by the existing gzip manifests.
// An interrupted write can leave an unpublished snapshot, never overwrite a
// snapshot reachable from a committed primary or backup manifest.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const filename = dir => path.join(dir, 'records-v1.sqlite');
const validToken = token => typeof token === 'string' && /^[a-f0-9]{32}$/.test(token);
function open(dir, write) {
  const file = filename(dir);
  if (write) fs.mkdirSync(dir, {recursive:true});
  for(const suffix of ['', '-wal','-shm','-journal']) {try{if(!fs.lstatSync(file+suffix).isFile())throw Error('Invalid SQLite path');}catch(e){if(e.code!=='ENOENT')throw e;}}
  if(!fs.existsSync(file)&&['-wal','-shm','-journal'].some(s=>fs.existsSync(file+s)))throw Error('Orphaned SQLite sidecars');
  if(write&&!fs.existsSync(file))fs.closeSync(fs.openSync(file,'wx',0o600));
  const {DatabaseSync} = require('node:sqlite');
  const db = new DatabaseSync(file, {readOnly:!write});
  try {
    db.exec('PRAGMA busy_timeout=5000;');
    if (write) {if(db.prepare('PRAGMA journal_mode=WAL').get().journal_mode!=='wal')throw Error('SQLite requires local WAL storage');db.exec(`PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS snapshots(token TEXT PRIMARY KEY, shard INTEGER NOT NULL, revision INTEGER NOT NULL, count INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS records(hash TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS members(token TEXT NOT NULL,id TEXT NOT NULL,hash TEXT NOT NULL,ordinal INTEGER NOT NULL,PRIMARY KEY(token,id)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS members_hash ON members(hash);`);}
    return db;
  } catch (e) {db.close(); throw e;}
}
function requireSnapshot(db, token, shard, revision) {
  if (!validToken(token)) throw Error('Invalid metadata SQLite snapshot token');
  const row = db.prepare('SELECT count FROM snapshots WHERE token=? AND shard=? AND revision=?').get(token,shard,revision);
  if (!row) throw Error(`Missing committed metadata SQLite snapshot ${shard}:${revision}`);
  return row;
}
function writeSnapshot(dir, shard, revision, records, baseToken, baseRevision, changedIds) {
  const db = open(dir,true); const token=crypto.randomBytes(16).toString('hex');
  let jsonBytes=0, serializedRecords=0;
  try {
    db.exec('BEGIN IMMEDIATE');
    if (baseToken && changedIds) {
      requireSnapshot(db,baseToken,shard,baseRevision);
      db.prepare('INSERT INTO members SELECT ?,id,hash,ordinal FROM members WHERE token=?').run(token,baseToken);
    }
    const addRecord=db.prepare('INSERT OR IGNORE INTO records VALUES (?,?)');
    const addMember=db.prepare('INSERT INTO members VALUES (?,?,?,?) ON CONFLICT(token,id) DO UPDATE SET hash=excluded.hash');
    let ordinal=db.prepare('SELECT coalesce(max(ordinal),-1)+1 AS n FROM members WHERE token=?').get(token).n;
    const remove=db.prepare('DELETE FROM members WHERE token=? AND id=?');
    const keys=baseToken && changedIds ? changedIds : Object.keys(records);
    for(const id of keys) {
      if(!Object.hasOwn(records,id) || !records[id]) {remove.run(token,id);continue;}
      const json=JSON.stringify(records[id]); const hash=crypto.createHash('sha256').update(json).digest('hex');
      jsonBytes+=Buffer.byteLength(json);serializedRecords++;
      addRecord.run(hash,json);addMember.run(token,id,hash,ordinal++);
    }
    const count=db.prepare('SELECT count(*) AS n FROM members WHERE token=?').get(token).n;
    if(count!==Object.keys(records).length) throw Error('Metadata SQLite snapshot count mismatch');
    db.prepare('INSERT INTO snapshots VALUES (?,?,?,?)').run(token,shard,revision,count);
    db.exec('COMMIT');
    const dirFd=fs.openSync(dir,'r');try{fs.fsyncSync(dirFd);}finally{fs.closeSync(dirFd);}
    return {token,jsonBytes,serializedRecords,compressedBytes:0};
  } catch(e) {try{db.exec('ROLLBACK');}catch{}throw e;} finally{db.close();}
}
// Apply a synchronous visitor while the immutable committed snapshot is
// open. Validate its full membership and byte limit BEFORE visiting any row.
// Callers may compact each parsed record immediately rather than retain a
// second full shard object. Errors propagate; never publish a partial load.
function visitSnapshot(dir, token, shard, revision, visitor, maxBytes=Infinity) {
  if(typeof visitor!=='function')throw TypeError('Metadata snapshot visitor required');
  const db=open(dir,false);
  try {
    db.exec('BEGIN');
    const expected=requireSnapshot(db,token,shard,revision);
    const stats=db.prepare('SELECT count(*) AS n, coalesce(sum(length(CAST(r.json AS BLOB))),0) AS bytes FROM members m JOIN records r ON r.hash=m.hash WHERE m.token=?').get(token);
    if(stats.n!==expected.count || stats.bytes>maxBytes) throw Error('Incomplete or oversized metadata SQLite snapshot');
    let visited=0;
    for(const row of db.prepare('SELECT m.id,r.json FROM members m JOIN records r ON r.hash=m.hash WHERE m.token=? ORDER BY m.ordinal').iterate(token)) {
      visitor(row.id,JSON.parse(row.json));visited++;
    }
    if(visited!==expected.count)throw Error('Incomplete metadata SQLite snapshot');
    db.exec('COMMIT');
    return {count:visited,bytes:stats.bytes};
  } finally {db.close();}
}
function readSnapshot(dir, token, shard, revision, maxBytes=Infinity) {
  const records=Object.create(null);
  visitSnapshot(dir,token,shard,revision,(id,record)=>{records[id]=record;},maxBytes);
  return records;
}
// Membership-only read for a dirty applied shard. No synopsis or JSON is materialized.
function readSnapshotIds(dir, token, shard, revision) {
  const db=open(dir,false);
  try {
    db.exec('BEGIN');
    const expected=requireSnapshot(db,token,shard,revision);
    const ids=new Set();
    for(const row of db.prepare('SELECT m.id FROM members m JOIN records r ON r.hash=m.hash WHERE m.token=? ORDER BY m.ordinal').iterate(token)) ids.add(row.id);
    if(ids.size!==expected.count)throw Error('Incomplete metadata SQLite snapshot');
    db.exec('COMMIT');
    return ids;
  } finally {db.close();}
}
function readRecord(dir, token, shard, revision, id) {
  const db=open(dir,false);
  try {
    requireSnapshot(db,token,shard,revision);
    const row=db.prepare('SELECT r.json FROM members m JOIN records r ON r.hash=m.hash WHERE m.token=? AND m.id=?').get(token,id);
    return row ? JSON.parse(row.json) : null;
  } finally{db.close();}
}
function tokensFor(manifest, count) {
  if (manifest?.sqliteTokens === undefined) return Array(count).fill('');
  if (!Array.isArray(manifest.sqliteTokens) || manifest.sqliteTokens.length!==count || manifest.sqliteTokens.some(t=>t!==''&&!validToken(t))) throw Error('Invalid metadata SQLite manifest');
  return manifest.sqliteTokens.slice();
}
// Called only after a complete metadata flush, with all live/backup manifest
// tokens collected and validated. On any invalid token no deletion occurs.
function pruneUnreferenced(dir, keep, minObsolete=64) {
  if(!fs.existsSync(filename(dir))||!keep.size)return 0;
  const db=open(dir,true);
  try {
    db.exec('BEGIN IMMEDIATE');
    const list=db.prepare('SELECT token FROM snapshots').all().map(r=>r.token);
    if([...keep].some(t=>!validToken(t)||!list.includes(t)))throw Error('Cannot prune: a referenced metadata snapshot is missing');
    const obsolete=list.filter(t=>!keep.has(t));
    if(obsolete.length<minObsolete){db.exec('ROLLBACK');return 0;}
    const removeMembers=db.prepare('DELETE FROM members WHERE token=?');
    const removeSnapshot=db.prepare('DELETE FROM snapshots WHERE token=?');
    for(const token of obsolete){removeMembers.run(token);removeSnapshot.run(token);}
    db.exec('DELETE FROM records WHERE NOT EXISTS (SELECT 1 FROM members WHERE members.hash=records.hash); COMMIT');
    return obsolete.length;
  }catch(e){try{db.exec('ROLLBACK');}catch{}throw e;}finally{db.close();}
}
module.exports={filename,writeSnapshot,readSnapshot,visitSnapshot,readSnapshotIds,readRecord,tokensFor,pruneUnreferenced};
