import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const express = require('express');
const { createSiteLanguageService } = require('../../server/services/site-language-service');
const { createSiteLanguageRouter } = require('../../server/routes/site-language-routes');
const { SITE_LANGUAGE_PACKS_DIR } = require('../../server/config/paths');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v977-selective-'));
const installer = fileURLToPath(new URL('../install_site_language_packs.sh', import.meta.url));
const service = createSiteLanguageService({ siteLanguagesDir:dir, bundledSiteLanguagesDir:SITE_LANGUAGE_PACKS_DIR });
const nextMiddleware = (_req, _res, next) => next();
const app = express();
app.use(express.json({ limit:'1mb' }));
app.use('/api', createSiteLanguageRouter({
  siteLanguageService:service,
  sessionStore:{ getSession:token => token === 'fixture' ? { kind:'owner' } : null },
  setNoStore:res => res.setHeader('Cache-Control', 'no-store'),
  requireSameOrigin:nextMiddleware,
  requireCsrf:nextMiddleware
}));
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');

const originalReadFile = fs.promises.readFile;
const originalLstat = fs.promises.lstat;
const originalReaddir = fs.promises.readdir;
let dictionaryReads = [];
let dictionaryBytes = 0;
let installedReads = 0;
let installedBytes = 0;
let installedStats = 0;
let directoryReads = 0;
let unreadableAlias;
let backupProbe;
fs.promises.readFile = async (file, ...args) => {
  if (file === unreadableAlias || (backupProbe?.file === file && ++backupProbe.reads === 2)) {
    throw Object.assign(new Error('fixture storage read failure'), { code:'EIO' });
  }
  const data = await originalReadFile(file, ...args);
  if (typeof file === 'string' && file.startsWith(SITE_LANGUAGE_PACKS_DIR + path.sep)) {
    dictionaryReads.push(path.basename(file));
    dictionaryBytes += Buffer.byteLength(data);
  }
  if (typeof file === 'string' && file.startsWith(dir + path.sep) && file.endsWith('.json')) {
    installedReads++;
    installedBytes += Buffer.byteLength(data);
  }
  return data;
};
fs.promises.lstat = async (file, ...args) => {
  if (typeof file === 'string' && file.startsWith(dir + path.sep)) installedStats++;
  return originalLstat(file, ...args);
};
fs.promises.readdir = async (file, ...args) => {
  if (file === dir) directoryReads++;
  return originalReaddir(file, ...args);
};

const origin = 'http://127.0.0.1:' + server.address().port;
async function request(url, options, status = 200) {
  dictionaryReads = [];
  dictionaryBytes = 0;
  installedReads = 0;
  installedBytes = 0;
  const response = await fetch(origin + '/api' + url, options);
  assert.equal(response.status, status);
  if (status === 200) assert.equal(response.headers.get('cache-control'), 'no-store');
  return response.json();
}
const owner = { Cookie:'session_token=fixture' };
function expectedList(all, selected) {
  return all.map(pack => pack.id === selected
    ? { ...pack, entryCount:Object.keys(pack.map).length }
    : { ...pack, map:{}, entryCount:Object.keys(pack.map).length, dictionaryPending:true });
}

function install(destination, source = '', ...args) {
  return execFileSync('sh', [installer, ...args], { encoding:'utf8', env:{
    ...process.env, SITE_LANGUAGE_PACK_DEST_DIR:destination, SITE_LANGUAGE_PACK_SOURCE_DIR:source,
    APP_UID:String(process.getuid()), APP_RUNTIME_GID:String(process.getgid())
  } });
}

try {
  const { languages:full } = await request('/site-languages');
  assert.equal(full.length, 23);
  assert.equal(dictionaryReads.length, 23);
  const fullDictionaryBytes = dictionaryBytes;
  let japaneseDictionaryBytes = 0;
  for (const selected of ['', ...full.map(pack => pack.id), 'missing']) {
    const { languages } = await request('/site-languages?selected=' + selected);
    assert.deepEqual(languages, expectedList(full, selected));
    assert.deepEqual(dictionaryReads, full.some(pack => pack.id === selected) ? [selected + '.mjs'] : []);
    if (selected === 'ja') japaneseDictionaryBytes = dictionaryBytes;
  }
  dictionaryReads = [];
  dictionaryBytes = 0;
  const uncachedService = createSiteLanguageService({ siteLanguagesDir:dir, bundledSiteLanguagesDir:SITE_LANGUAGE_PACKS_DIR });
  await Promise.all(Array.from({ length:20 }, () => uncachedService.listPublicLanguagesAsync({ selected:'ja' })));
  assert.deepEqual(dictionaryReads, ['ja.mjs']);
  await uncachedService.listPublicLanguagesAsync({ selected:'ja' });
  assert.deepEqual(dictionaryReads, ['ja.mjs'], 'warm dictionary must not be re-read');
  await request('/admin/site-languages?selected=', undefined, 403);
  assert.equal(dictionaryReads.length, 0);

  const saved = await request('/admin/site-languages/de', {
    method:'PATCH', headers:{ ...owner, 'Content-Type':'application/json' },
    body:JSON.stringify({ name:'My German', enabled:false, map:{ '설정':'PRIVATE', 'Owner only':'Unique' } })
  });
  assert.equal(saved.language.enabled, false);
  const { languages:publicList } = await request('/site-languages?selected=de');
  assert(!publicList.some(pack => pack.id === 'de'));
  const { languages:ownerFull } = await request('/admin/site-languages', { headers:owner });
  const { languages:ownerNames } = await request('/admin/site-languages?selected=', { headers:owner });
  assert.deepEqual(ownerNames, expectedList(ownerFull, ''));
  assert.deepEqual(dictionaryReads, []);
  const { languages:ownerSelected } = await request('/admin/site-languages?selected=de', { headers:owner });
  assert.deepEqual(ownerSelected, expectedList(ownerFull, 'de'));
  assert.deepEqual(dictionaryReads, ['de.mjs']);

  fs.writeFileSync(path.join(dir,'de.json'), JSON.stringify({
    id:'de', name:'Renamed on disk', enabled:true, map:{ '설정':'New edit' }
  }));
  const { languages:afterEdit } = await request('/site-languages?selected=de');
  const german = afterEdit.find(pack => pack.id === 'de');
  assert.equal(german.name, 'Renamed on disk');
  assert.equal(german.map['설정'], 'New edit');
  assert.equal(german.entryCount, Object.keys(german.map).length);
  await request('/admin/site-languages/de', { headers:owner, method:'DELETE' });
  const { languages:afterDelete } = await request('/site-languages?selected=');
  assert.deepEqual(afterDelete, expectedList(full, ''));
  assert.deepEqual(dictionaryReads, []);

  const germanPath = path.join(dir, 'de.json');
  const aliasPath = path.join(dir, 'z-import.json');
  const updatedAt = '2026-11-25T00:00:00.000Z';
  fs.writeFileSync(germanPath, JSON.stringify({
    id:'de', name:'First German', updatedAt, map:{ 'Owner first':'First', 'Owner shared':'Before' }
  }));
  fs.writeFileSync(aliasPath, JSON.stringify({
    id:'de', name:'Last German', updatedAt, enabled:false, map:{ 'Owner second':'Second', 'Owner shared':'After' }
  }));
  const { languages:allDuplicates } = await request('/admin/site-languages', { headers:owner });
  const germanMerged = allDuplicates.find(pack => pack.id === 'de');
  assert.equal(germanMerged.map['Owner first'], 'First');
  assert.equal(germanMerged.map['Owner second'], 'Second');
  assert.equal(germanMerged.map['Owner shared'], 'After');
  assert.equal(germanMerged.name, 'Last German');
  for (const selected of ['', 'de']) {
    const { languages } = await request('/admin/site-languages?selected=' + selected, { headers:owner });
    assert.deepEqual(languages, expectedList(allDuplicates, selected));
  }
  const { languages:hiddenDuplicate } = await request('/site-languages?selected=de');
  assert(!hiddenDuplicate.some(pack => pack.id === 'de'));
  const editOptions = (body) => ({
    method:'PATCH', headers:{ ...owner, 'Content-Type':'application/json' }, body:JSON.stringify(body)
  });
  await request('/admin/site-languages/de', editOptions({ name:'Renamed', enabled:true }));
  await request('/admin/site-languages/de', editOptions({ name:'Stale name', expected:{ name:'Last German' } }), 409);
  const { languages:renamed } = await request('/site-languages?selected=de');
  const renamedGerman = renamed.find(pack => pack.id === 'de');
  assert.equal(renamedGerman.name,'Renamed');
  assert.equal(renamedGerman.map['Owner first'],'First');
  assert.equal(renamedGerman.map['Owner second'],'Second');
  await request('/admin/site-languages/de', editOptions({ mapPatch:{ 'Owner first':null, 'Owner shared':'Edited' } }));
  const { languages:edited } = await request('/site-languages?selected=de');
  const editedGerman = edited.find(pack => pack.id === 'de');
  assert.equal(editedGerman.map['Owner first'],undefined);
  assert.equal(editedGerman.map['Owner second'],'Second');
  assert.equal(editedGerman.map['Owner shared'],'Edited');
  const restarted = createSiteLanguageService({ siteLanguagesDir:dir, bundledSiteLanguagesDir:SITE_LANGUAGE_PACKS_DIR });
  assert.deepEqual({ ...(await restarted.getLanguageAsync('de')).map }, editedGerman.map);
  const conflict = await request('/admin/site-languages/de', editOptions({
    mapPatch:{ 'Owner shared':'Stale translation' }, expected:{ map:{ 'Owner shared':'After' } }
  }), 409);
  assert.equal(conflict.error,'SITE_LANGUAGE_EDIT_CONFLICT');
  const beforeRejected = fs.readFileSync(aliasPath);
  const tooMany = Object.fromEntries(Array.from({ length:6401 }, (_, i) => ['owner.test.' + i, 'value']));
  const rejected = await request('/admin/site-languages/de', editOptions({ map:tooMany }), 400);
  assert.equal(rejected.error,'SITE_LANGUAGE_MAP_LIMIT');
  assert.deepEqual(fs.readFileSync(aliasPath), beforeRejected);
  const canonicalBeforeFailure = fs.readFileSync(germanPath);
  unreadableAlias = aliasPath;
  await assert.rejects(service.deleteLanguageAsync('de'), { code:'EIO' });
  assert.deepEqual(fs.readFileSync(germanPath), canonicalBeforeFailure);
  assert.deepEqual(fs.readFileSync(aliasPath), beforeRejected);
  assert(!fs.existsSync(path.join(dir, '.delete-de.json')));
  unreadableAlias = undefined;
  const { languages:editableList } = await request('/admin/site-languages?selected=&edit=1', { headers:owner });
  const displayedRevision = editableList.find(pack => pack.id === 'de').deleteRevision;
  assert.match(displayedRevision, /^[a-f0-9]{64}$/);
  await request('/admin/site-languages/de', editOptions({ description:'Updated after delete was displayed' }));
  const staleDelete = await request('/admin/site-languages/de?expectedRevision=' + displayedRevision,
    { method:'DELETE', headers:owner }, 409);
  assert.equal(staleDelete.error,'SITE_LANGUAGE_DELETE_CONFLICT');
  const { languages:latestList } = await request('/admin/site-languages?selected=&edit=1', { headers:owner });
  const latestGerman = latestList.find(pack => pack.id === 'de');
  assert.equal(latestGerman.description,'Updated after delete was displayed');
  assert.notEqual(latestGerman.deleteRevision, displayedRevision);
  await request('/admin/site-languages/de?expectedRevision=' + latestGerman.deleteRevision, { method:'DELETE', headers:owner });
  for (const file of [germanPath, aliasPath, germanPath + '.bak', aliasPath + '.bak']) assert(!fs.existsSync(file));
  const { languages:restoredDefault } = await request('/site-languages?selected=de');
  assert(restoredDefault.find(pack => pack.id === 'de').bundled);

  const recovery = path.join(dir, 'recovery');
  fs.mkdirSync(recovery);
  const backupOnly = path.join(recovery, 'alias.json.bak');
  fs.writeFileSync(backupOnly, JSON.stringify({id:'temp',map:{'Owner':'Before delete'}}));
  fs.writeFileSync(path.join(recovery, '.delete-temp.json.bak'), JSON.stringify({schemaVersion:2,id:'temp',files:['temp.json','alias.json']}));
  const recovered = createSiteLanguageService({ siteLanguagesDir:recovery, bundledSiteLanguagesDir:SITE_LANGUAGE_PACKS_DIR });
  assert(!(await recovered.listPublicLanguagesAsync()).some(pack => pack.id === 'temp'));
  assert(!fs.existsSync(backupOnly), 'interrupted delete must remove the alias backup');
  const pendingJournal = path.join(recovery, '.delete-temp.json');
  await recovered.saveLanguageAsync({ id:'temp', name:'Original', map:{ first:'before' } });
  const originalFile = path.join(recovery, 'temp.json');
  const originalBytes = fs.readFileSync(originalFile);
  unreadableAlias = pendingJournal;
  await assert.rejects(recovered.deleteLanguageAsync('temp'), { code:'EIO' });
  await assert.rejects(recovered.saveLanguageAsync({ id:'temp', map:{ second:'new' } }), { code:'EIO' });
  assert(fs.existsSync(pendingJournal));
  assert.deepEqual(fs.readFileSync(originalFile), originalBytes);
  unreadableAlias = undefined;
  await recovered.saveLanguageAsync({ id:'temp', map:{ second:'new' } });
  const afterRecoveryRestart = createSiteLanguageService({ siteLanguagesDir:recovery });
  assert.deepEqual({ ...(await afterRecoveryRestart.getLanguageAsync('temp')).map }, { second:'new' });
  assert(!fs.existsSync(pendingJournal));

  const aliasImport = path.join(dir, 'pending-import');
  fs.mkdirSync(aliasImport);
  const newerBytes = JSON.stringify({ id:'replacement', map:{ newer:'survives' } });
  fs.writeFileSync(path.join(aliasImport, 'temp.json'), newerBytes);
  await afterRecoveryRestart.saveLanguageAsync({ id:'temp', map:{ original:'before' } });
  unreadableAlias = pendingJournal;
  await assert.rejects(afterRecoveryRestart.deleteLanguageAsync('temp'), { code:'EIO' });
  assert.equal(JSON.parse(fs.readFileSync(pendingJournal,'utf8')).schemaVersion,3);
  assert.throws(() => install(recovery, aliasImport, '--overwrite'), error =>
    error.status === 1 && String(error.stderr).includes('deletion is pending'));
  const replaced = path.join(recovery, 'temp-replacement');
  fs.writeFileSync(replaced, newerBytes);
  fs.renameSync(replaced, originalFile);
  unreadableAlias = undefined;
  const replayed = createSiteLanguageService({ siteLanguagesDir:recovery });
  assert.deepEqual({ ...(await replayed.getLanguageAsync('replacement')).map }, { newer:'survives' });
  assert.equal(fs.readFileSync(originalFile,'utf8'), newerBytes);
  assert(!fs.existsSync(originalFile + '.bak'));
  assert(!fs.existsSync(pendingJournal));

  const backupDirectory = path.join(dir, 'backup-stage');
  const backupService = createSiteLanguageService({ siteLanguagesDir:backupDirectory });
  const backupFile = path.join(backupDirectory, 'backup-case.json');
  await backupService.saveLanguageAsync({ id:'backup-case', name:'First', map:{ value:'original' } });
  await backupService.saveLanguageAsync({ id:'backup-case', name:'Second' });
  const priorPrimary = fs.readFileSync(backupFile);
  const priorBackup = fs.readFileSync(backupFile + '.bak');
  backupProbe = { file:backupFile, reads:0 };
  await assert.rejects(backupService.saveLanguageAsync({ id:'backup-case', name:'Third' }), { code:'EIO' });
  backupProbe = undefined;
  assert.deepEqual(fs.readFileSync(backupFile), priorPrimary);
  assert.deepEqual(fs.readFileSync(backupFile + '.bak'), priorBackup);
  await backupService.saveLanguageAsync({ id:'backup-case', name:'Third' });
  assert.deepEqual(fs.readFileSync(backupFile + '.bak'), priorPrimary);

  const oversizedStorage = path.join(dir, 'legacy-oversized');
  fs.mkdirSync(oversizedStorage);
  const oversizedFile = path.join(oversizedStorage, 'old.json');
  const olderMap = Object.fromEntries(Array.from({ length:6501 }, (_, index) => ['entry-' + index, 'value-' + index]));
  fs.writeFileSync(oversizedFile, JSON.stringify({ id:'old', translations:olderMap, oldProperty:'keep' }));
  const oversized = createSiteLanguageService({ siteLanguagesDir:oversizedStorage });
  await oversized.saveLanguageAsync({ id:'old', name:'Rename' });
  await oversized.saveLanguageAsync({ id:'old', description:'Edit description' });
  for (const file of [oversizedFile, oversizedFile + '.bak']) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(raw.translations, olderMap);
    assert.equal(raw.oldProperty, 'keep');
  }
  await assert.rejects(oversized.saveLanguageAsync({ id:'old', mapPatch:{ 'entry-6500':'Updated' } }),
    { code:'SITE_LANGUAGE_MAP_LIMIT' });
  assert.deepEqual(JSON.parse(fs.readFileSync(oversizedFile, 'utf8')).translations, olderMap);

  const bundledUpgrade = path.join(dir, 'upgraded-bundle');
  fs.mkdirSync(bundledUpgrade);
  const bundleGerman = path.join(bundledUpgrade, 'de.json');
  const writeBundle = value => fs.writeFileSync(bundleGerman, JSON.stringify({
    id:'de', map:{ same:value, other:'Bundle text' }
  }));
  writeBundle('Original default');
  const ownerOverrides = createSiteLanguageService({
    siteLanguagesDir:path.join(dir, 'upgrade-stored'), bundledSiteLanguagesDir:bundledUpgrade
  });
  await ownerOverrides.saveLanguageAsync({ id:'de', map:{ same:'Original default' } });
  await ownerOverrides.saveLanguageAsync({ id:'de', mapPatch:{ other:'Changed by owner' } });
  writeBundle('New default');
  assert.deepEqual({ ...(await ownerOverrides.getLanguageAsync('de')).map },
    { same:'Original default', other:'Changed by owner' });

  install(dir);
  const { languages:installedNames } = await request('/site-languages?selected=');
  assert.equal(installedReads, 23);
  const installedDictionaryBytes = installedBytes;
  assert.deepEqual(dictionaryReads, [], 'pristine installed copies use bundled summaries');
  const { languages:installedSelected } = await request('/site-languages?selected=ja');
  assert.equal(installedReads, 1);
  assert.deepEqual(dictionaryReads, []);
  const { languages:installedFull } = await request('/site-languages');
  assert.deepEqual(installedNames, expectedList(installedFull, ''));
  assert.deepEqual(installedSelected, expectedList(installedFull, 'ja'));
  installedStats = 0;
  directoryReads = 0;
  installedReads = 0;
  await Promise.all(Array.from({ length:20 }, () => service.listPublicLanguagesAsync({ selected:'ja' })));
  assert.equal(directoryReads,1);
  assert.equal(installedStats,46);
  assert.equal(installedReads,0);
  await request('/admin/site-languages/de', editOptions({ name:'Installed German renamed' }));
  assert.equal(installedReads,2,'only the target primary and its backup preparation may be read');
  assert.equal(dictionaryReads.length,0);
  const extra = Object.fromEntries(Array.from({ length:500 }, (_, index) => ['owner-extra-' + index, 'translation']));
  assert.match(JSON.parse(fs.readFileSync(germanPath, 'utf8')).bundleCopyHash, /^[a-f0-9]{64}$/);
  const exportedEdit = await request('/admin/site-languages/de', editOptions({ mapPatch:extra }));
  assert.deepEqual(exportedEdit.language.map, extra);
  const japanesePath = path.join(dir, 'ja.json');
  const legacyStock = JSON.parse(fs.readFileSync(japanesePath, 'utf8'));
  delete legacyStock.bundleCopyHash;
  fs.writeFileSync(japanesePath, JSON.stringify(legacyStock));
  const legacyEdit = await request('/admin/site-languages/ja', editOptions({ mapPatch:extra }));
  assert.deepEqual(legacyEdit.language.map, extra);
  const { languages:adminWithIdentity } = await request('/admin/site-languages?selected=ja&edit=1', { headers:owner });
  const previousIdentity = adminWithIdentity.find(pack => pack.id === 'ja').editIdentity;
  assert.match(previousIdentity, /^[a-f0-9]{64}$/);
  await request('/admin/site-languages/ja', { method:'DELETE', headers:owner });
  await request('/admin/site-languages/ja', editOptions({ expected:{ editIdentity:previousIdentity } }), 409);
  const recreated = await request('/admin/site-languages/ja', editOptions({ name:'New owner instance', map:extra }));
  assert.notEqual(recreated.editIdentity, previousIdentity);
  await request('/admin/site-languages/ja', editOptions({ description:'Older owner instance',
    expected:{ editIdentity:previousIdentity, description:recreated.language.description } }), 409);

  const ownerTranslation = JSON.stringify({id:'de',enabled:false,map:{'Owner first':'First'}});
  fs.writeFileSync(germanPath, ownerTranslation);
  const frenchPath = path.join(dir, 'fr.json');
  fs.renameSync(frenchPath, frenchPath + '.bak');
  install(dir);
  assert.equal(fs.readFileSync(germanPath, 'utf8'), ownerTranslation);
  assert(!fs.existsSync(frenchPath), 'backup-only packs must be kept');
  const imports = path.join(dir, 'imports');
  fs.mkdirSync(imports);
  const invalidBatch = path.join(dir, 'invalid-batch');
  const invalidTarget = path.join(dir, 'invalid-batch-target');
  fs.mkdirSync(invalidBatch);
  fs.mkdirSync(invalidTarget);
  fs.writeFileSync(path.join(invalidBatch, 'a-valid.json'), JSON.stringify({ id:'first', map:{ new:'imported' } }));
  fs.writeFileSync(path.join(invalidBatch, 'z-invalid.json'), '{');
  assert.throws(() => install(invalidTarget, invalidBatch), error =>
    error.status === 1 && String(error.stderr).includes('z-invalid.json'));
  assert.deepEqual(fs.readdirSync(invalidTarget),[]);
  const existingBatchFile = path.join(invalidTarget, 'a-valid.json');
  const existingBatchBytes = JSON.stringify({ id:'first', map:{ old:'kept' } });
  fs.writeFileSync(existingBatchFile, existingBatchBytes);
  assert.throws(() => install(invalidTarget, invalidBatch, '--overwrite'), error => error.status === 1);
  assert.equal(fs.readFileSync(existingBatchFile,'utf8'), existingBatchBytes);
  const oversizedInput = path.join(imports, 'oversized.json');
  fs.writeFileSync(oversizedInput, JSON.stringify({ id:'oversized', map:olderMap }));
  assert.throws(() => install(dir, imports), error =>
    error.status === 1 && String(error.stderr).includes('at most 6400'));
  assert(!fs.existsSync(path.join(dir, 'oversized.json')));
  fs.unlinkSync(oversizedInput);
  const incomingGerman = JSON.stringify({id:'de',enabled:true,map:{'Owner first':'Imported'}});
  fs.writeFileSync(path.join(imports, 'de.json'), incomingGerman);
  fs.writeFileSync(path.join(imports, 'fr.json'), JSON.stringify({id:'fr',map:{'New':'Nouveau'}}));
  fs.writeFileSync(path.join(imports, 'test.json'), JSON.stringify({id:'test',map:{'New':'Added'}}));
  fs.writeFileSync(path.join(imports, '.delete-de.json'), JSON.stringify({id:'de'}));
  install(dir, imports);
  assert.equal(fs.readFileSync(germanPath, 'utf8'), ownerTranslation);
  assert(!fs.existsSync(frenchPath));
  assert(fs.existsSync(path.join(dir, 'test.json')));
  assert(!fs.existsSync(path.join(dir, '.delete-de.json')));
  install(dir, imports, '--overwrite');
  assert.equal(fs.readFileSync(germanPath, 'utf8'), incomingGerman);
  assert(fs.existsSync(frenchPath));
  assert(fs.existsSync(frenchPath + '.bak'));
  install(dir, '', '--overwrite');
  assert.equal(JSON.parse(fs.readFileSync(germanPath, 'utf8')).id, 'de');
  assert.notEqual(fs.readFileSync(germanPath, 'utf8'), incomingGerman);

  console.log(JSON.stringify({ pass:'v977-selective-language-pass', legacyFullList:true,
    fullDictionaryBytes, listDictionaryReads:0, japaneseDictionaryBytes,
    selectedDictionaryReads:1, ownerChanges:true, disabledHidden:true, noStore:true,
    duplicateOwnerMerge:true, duplicateMutations:true, strictDeletePreflight:true, editConflicts:true,
    journalPreflightAndReplay:true, ownerIdentityGuards:true, oversizedLegacyPreserved:true, stockOverridesSaved:500,
    staleDeleteGuard:true, identityBoundReplay:true, importPreflight:true, backupReadFailurePreserved:true,
    inheritedOverridePreserved:true, oversizeRejected:true, concurrentDictionaryReads:1,
    warmConcurrentFileStats:46, metadataEditStoredReads:2,
    installedDictionaryBytes, installedColdBundleReads:0,
    preservesInstalledPacksAndBackups:true, explicitOverwrite:true }));
} finally {
  fs.promises.readFile = originalReadFile;
  fs.promises.lstat = originalLstat;
  fs.promises.readdir = originalReaddir;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(dir, { recursive:true, force:true });
}
