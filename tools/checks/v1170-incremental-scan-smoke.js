'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {performance} = require('node:perf_hooks');
const {createLibraryService} = require('../../server/services/library-service');
const {readSnapshot} = require('../../server/repositories/library-catalog-sqlite-store');
const {LIBRARY_TRASH_DIRNAME,LIBRARY_TRASH_MARKER,LIBRARY_TRASH_SCHEMA,LIBRARY_TRASH_PASS} = require('../../server/services/library-trash-store');
const root = fs.mkdtempSync(path.join(os.tmpdir(),'v1170-incremental-'));
const libraryPath = path.join(root,'library'), catalogCachePath = path.join(root,'data','catalog.gz');
const encodeStableId = value => Buffer.from(String(value)).toString('base64url');
const options = {libraryPath,catalogCachePath,catalogStorage:'sqlite',encodeStableId,catalogCacheWriteDelayMs:60000,libraryDeepSignatureCheckTtlMs:3600000};
const make = extra => createLibraryService({...options,...extra});
const add = (dir,name) => { fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,name),'sample'); };
const auto = service => service.refreshLibraryCacheAsync('async-signature-changed:fixture');
const status = service => service.getCacheStatus().libraryCache;
const rows = service => service.getLibraryCached();
const canonical = data => data.slice().sort((a,b)=>a.id.localeCompare(b.id));
async function compareFull(service) {
  const reference = make({catalogCachePath:'',libraryFullScanIntervalMs:0});
  try { const expected = await reference.refreshLibraryCacheAsync('operator-request'); assert.deepEqual(canonical(rows(service)),canonical(expected)); }
  finally { await reference.closeDurableCatalogCache(); }
}
async function main() {
  for(let i=0;i<40;i++) for(let j=0;j<60;j++) add(path.join(libraryPath,'category-'+i),`Title-${j.toString(36)}-story.txt`);
  const episodes = path.join(libraryPath,'Episodes'); add(episodes,'001.txt');add(episodes,'002.txt');
  const nested = path.join(libraryPath,'category-5','nested');add(nested,'Nested story.txt');
  const trash = path.join(libraryPath,LIBRARY_TRASH_DIRNAME);add(trash,'Trash novel.txt');
  const marker = path.join(trash,LIBRARY_TRASH_MARKER);
  fs.writeFileSync(marker,JSON.stringify({schemaVersion:LIBRARY_TRASH_SCHEMA,pass:LIBRARY_TRASH_PASS,managed:true}));
  let service = make();
  let start=performance.now();const initial=await service.warmLibraryCache(); const fullMs=performance.now()-start;
  const full = {...status(service).buildProgress};assert.equal(full.mode,'full');assert.equal(initial.length,2402);assert.equal(full.files,2403);
  assert.equal(await service.flushDurableCatalogCache(),true);await service.closeDurableCatalogCache();
  const prior = readSnapshot(catalogCachePath+'.sqlite').data;assert(prior.lastFullScanAt>0);assert(prior.directorySignatures.every(([,sig])=>sig.startsWith('v2:')));
  service = make();assert.equal(status(service).durableCatalogSource,'sqlite');assert.equal(status(service).lastFullScanAt,prior.lastFullScanAt);
  const stable = rows(service).find(n=>n.singlePath==='category-20/Title-0-story.txt');
  const changed = path.join(libraryPath,'category-2');add(changed,'Added independent.txt');
  start=performance.now();await auto(service);const deltaMs=performance.now()-start;
  const delta={...status(service).buildProgress};assert.equal(delta.mode,'incremental');assert.equal(delta.directories,1);assert.equal(delta.files,61);assert.equal(delta.directoriesReused,full.directories-1);assert.strictEqual(rows(service).find(n=>n.id===stable.id),stable);
  assert.equal(await service.flushDurableCatalogCache(),true);assert.equal(status(service).durableCatalogSqliteLastWrite.changed,1);await compareFull(service);
  // Multiple changed directories; deletion, rename, new tree, episode mode change.
  fs.unlinkSync(path.join(changed,'Title-0-story.txt'));fs.renameSync(nested,path.join(libraryPath,'category-6','moved'));
  add(path.join(libraryPath,'new-dir','new-child'),'New story.txt');add(episodes,'.txt-reader-folder');
  await auto(service);assert.equal(status(service).buildProgress.mode,'incremental');await compareFull(service);
  assert(!rows(service).some(n=>n.isMultiFile&&n.title==='Episodes'));
  // Trash marker removal can affect an otherwise unchanged parent.
  fs.unlinkSync(marker);await auto(service);assert(rows(service).some(n=>n.title==='Trash novel'));await compareFull(service);
  fs.writeFileSync(marker,JSON.stringify({schemaVersion:LIBRARY_TRASH_SCHEMA,pass:LIBRARY_TRASH_PASS,managed:true}));await auto(service);assert(!rows(service).some(n=>n.title==='Trash novel'));await compareFull(service);
  // A failed scan keeps the previous snapshot and does not persist partial work.
  const old=rows(service), oldId=status(service).catalogSnapshotId, original=fs.promises.readdir;
  add(changed,'Failure test.txt');fs.promises.readdir=async (target,...args)=>{if(String(target)===changed)throw Object.assign(new Error('injected read failure'),{code:'EIO'});return original(target,...args);};
  try {await assert.rejects(auto(service),/scan failed/);assert.strictEqual(rows(service),old);assert.equal(status(service).catalogSnapshotId,oldId);}
  finally {fs.promises.readdir=original;}
  await auto(service);await compareFull(service);
  // In-place edits require full verification, including manual request joined
  // while incremental work is active.
  const target=path.join(libraryPath,stable.singlePath), parent=path.dirname(target), before=fs.statSync(parent);
  fs.appendFileSync(target,' edit');fs.utimesSync(target,new Date(),new Date(Date.now()+10000));assert.equal(fs.statSync(parent).mtimeMs,before.mtimeMs);
  add(changed,'Concurrent.txt');const a=auto(service), b=service.refreshLibraryCacheAsync('operator-request');await Promise.all([a,b]);
  assert.equal(status(service).buildProgress.mode,'full');assert.notEqual(rows(service).find(n=>n.id===stable.id).modifiedAt,stable.modifiedAt);await compareFull(service);
  assert.equal(await service.flushDurableCatalogCache(),true);await service.closeDurableCatalogCache();
  // Demand-driven audit, no idle timer; shorten interval only for test.
  service=make({libraryFullScanIntervalMs:50});await service.refreshLibraryCacheAsync('operator-request');const last=status(service).buildCount;
  fs.appendFileSync(target,' edit2');fs.utimesSync(target,new Date(),new Date(Date.now()+20000));
  await new Promise(r=>setTimeout(r,70));assert.equal(status(service).buildCount,last);
  rows(service);for(let i=0;i<500 && status(service).buildCount===last;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(status(service).buildCount,last+1);assert.equal(status(service).lastRefreshReason,'full-scan-audit');assert.equal(status(service).buildProgress.mode,'full');await compareFull(service);await service.closeDurableCatalogCache();
  // Legacy direct jump fixture: run the actual v1167 source if provided.
  let directMigration='not-run';const baseline=process.env.TXT_READER_QA_BASELINE_ROOT;
  if(baseline){
    const oldCreate=require(path.join(baseline,'server/services/library-service')).createLibraryService;
    const legacyPath=path.join(root,'legacy','catalog.gz');
    const legacy=oldCreate({...options,catalogCachePath:legacyPath});const legacyRows=await legacy.warmLibraryCache();await legacy.flushDurableCatalogCache();await legacy.closeDurableCatalogCache();
    const bytes=fs.readFileSync(legacyPath);fs.copyFileSync(legacyPath,legacyPath+'.bak');
    const next=make({catalogCachePath:legacyPath});assert.deepEqual(rows(next),legacyRows);assert.equal(status(next).lastFullScanAt,0);assert(await next.flushDurableCatalogCache());assert.deepEqual(fs.readFileSync(legacyPath+'.pre-sqlite'),bytes);assert.deepEqual(fs.readFileSync(legacyPath+'.bak.pre-sqlite'),bytes);
    await auto(next);assert.equal(status(next).buildProgress.mode,'full');assert(await next.flushDurableCatalogCache());assert(readSnapshot(legacyPath+'.sqlite').data.directorySignatures.every(([,sig])=>sig.startsWith('v2:')));await next.closeDurableCatalogCache();directMigration='v1167-json-to-v1170-sqlite';
  }
  console.log(JSON.stringify({pass:'v1170-library-incremental-scan-pass',full:{directories:full.directories,files:full.files,ms:Math.round(fullMs)},incremental:{directories:delta.directories,files:delta.files,checked:delta.directoriesChecked,reusedDirectories:delta.directoriesReused,reusedNovels:delta.novelsReusedWithoutStat,ms:Math.round(deltaMs)},restartReuse:true,sqliteChangedRows:1,fullParity:true,manualDuringIncremental:true,failedScanProtected:true,trashMarker:true,requestDrivenAudit:true,directMigration}));
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>fs.rmSync(root,{recursive:true,force:true}));
