'use strict';
const fs=require('node:fs');
const path=require('node:path');
const filename=dir=>path.join(dir,'fingerprints-v1.sqlite');
function open(dir,write) {
  const file=filename(dir);
  if(write)fs.mkdirSync(dir,{recursive:true});
  for(const suffix of ['', '-wal','-shm','-journal']) {try{if(!fs.lstatSync(file+suffix).isFile())throw Error('Invalid SQLite path');}catch(e){if(e.code!=='ENOENT')throw e;}}
  if(!fs.existsSync(file)&&['-wal','-shm','-journal'].some(s=>fs.existsSync(file+s)))throw Error('Orphaned SQLite sidecars');
  if(write&&!fs.existsSync(file))fs.closeSync(fs.openSync(file,'wx',0o600));
  const {DatabaseSync}=require('node:sqlite');
  const db=new DatabaseSync(file,{readOnly:!write});
  try {
    db.exec('PRAGMA busy_timeout=5000;');
    if(write){if(db.prepare('PRAGMA journal_mode=WAL').get().journal_mode!=='wal')throw Error('SQLite requires local WAL storage');db.exec(`PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS fingerprints(path TEXT PRIMARY KEY,json TEXT NOT NULL,prefix BLOB,middle BLOB) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS manifest(id INTEGER PRIMARY KEY CHECK(id=1),json TEXT NOT NULL);`);}
    return db;
  }catch(e){db.close();throw e;}
}
function encode(record){
  const json={...record};const blobs=[];
  for(const key of ['prefixSketch','middleSketch']){
    const text=json[key];const blob=typeof text==='string'?Buffer.from(text,'base64'):null;
    if(blob&&blob.toString('base64')===text){delete json[key];blobs.push(blob);}else blobs.push(null);
  }
  return [JSON.stringify(json),...blobs];
}
// SQLite returns a Uint8Array backed by its own JS allocation. Encode a
// bounded view synchronously; do not allocate a second copy of every BLOB.
function blobToBase64(blob){
  return ArrayBuffer.isView(blob)
    ? Buffer.from(blob.buffer,blob.byteOffset,blob.byteLength).toString('base64')
    : Buffer.from(blob).toString('base64');
}
function decode(row){
  const result=JSON.parse(row.json);
  if(row.prefix!==null)result.prefixSketch=blobToBase64(row.prefix);
  if(row.middle!==null)result.middleSketch=blobToBase64(row.middle);
  return result;
}
function load(dir, normalizeRecord){
  if(!fs.existsSync(filename(dir))){if(['-wal','-shm','-journal'].some(s=>fs.existsSync(filename(dir)+s)))throw Error('Orphaned fingerprint SQLite sidecars');return null;}
  const db=open(dir,false);
  try{
    db.exec('BEGIN');
    const table=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='manifest'").get();
    if(!table)return null; // interrupted initial creation before transaction
    const row=db.prepare('SELECT json FROM manifest WHERE id=1').get();
    if(!row)return null;
    const manifest=JSON.parse(row.json);const entries=Object.create(null);
    let count=0;
    for(const record of db.prepare('SELECT path,json,prefix,middle FROM fingerprints').iterate()){
      count++;const raw=decode(record);
      if(normalizeRecord){const normalized=normalizeRecord(record.path,raw);if(normalized)entries[normalized.relativePath]=normalized;}
      else entries[record.path]=raw;
    }
    if(count!==manifest.entryCount)throw Error('Fingerprint SQLite manifest count mismatch');
    db.exec('COMMIT');
    return {entries,manifest,bytes:fs.statSync(filename(dir)).size};
  }finally{db.close();}
}
function write(dir, records, keys, manifest, full){
  const db=open(dir,true);let written=0,jsonBytes=0;
  try{
    db.exec('BEGIN IMMEDIATE');
    if(full)db.exec('DELETE FROM fingerprints');
    const upsert=db.prepare('INSERT OR REPLACE INTO fingerprints VALUES (?,?,?,?)');
    const remove=db.prepare('DELETE FROM fingerprints WHERE path=?');
    for(const key of keys){
      if(!Object.hasOwn(records,key)||!records[key])remove.run(key);
      else {const row=encode(records[key]);upsert.run(key,...row);jsonBytes+=Buffer.byteLength(row[0]);written++;}
    }
    const entryCount=db.prepare('SELECT count(*) AS n FROM fingerprints').get().n;
    const result={...manifest,entryCount};
    db.prepare('INSERT OR REPLACE INTO manifest VALUES (1,?)').run(JSON.stringify(result));
    db.exec('COMMIT');
    const dirFd=fs.openSync(dir,'r');try{fs.fsyncSync(dirFd);}finally{fs.closeSync(dirFd);}
    return {manifest:result,written,jsonBytes,bytes:fs.statSync(filename(dir)).size};
  }catch(e){try{db.exec('ROLLBACK');}catch{}throw e;}finally{db.close();}
}
module.exports={filename,load,write,encode,decode};
