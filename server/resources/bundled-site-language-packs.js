'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { SITE_LANGUAGE_PACKS_DIR } = require('../config/paths');

const catalogPath = path.join(__dirname, 'site-language-pack-index.json');
const prefix = 'export default ';

function bundledLanguagePackFiles(dir = SITE_LANGUAGE_PACKS_DIR) {
  return fs.readdirSync(dir, { withFileTypes:true })
    .filter(entry => entry.isFile() && /^[a-z0-9][a-z0-9_-]{0,31}\.mjs$/.test(entry.name))
    .map(entry => entry.name)
    .sort();
}

function parseBundledLanguagePack(text, filePath) {
  const source = text.trim();
  // The browser file is a JSON dictionary with a fixed ESM wrapper.
  if (!source.startsWith(prefix) || !source.endsWith(';')) throw new Error('Invalid bundled language module: ' + filePath);
  const record = JSON.parse(source.slice(prefix.length, -1));
  if (!record || record.id !== path.basename(filePath, '.mjs') ||
      !record.map || typeof record.map !== 'object' || Array.isArray(record.map)) {
    throw new Error('Invalid bundled language record: ' + filePath);
  }
  return record;
}

function readBundledLanguagePack(filePath) {
  if (!fs.lstatSync(filePath).isFile()) throw new Error('Invalid bundled language file: ' + filePath);
  return parseBundledLanguagePack(fs.readFileSync(filePath, 'utf8'), filePath);
}

async function readBundledLanguagePackAsync(filePath) {
  if (!(await fs.promises.lstat(filePath)).isFile()) throw new Error('Invalid bundled language file: ' + filePath);
  return parseBundledLanguagePack(await fs.promises.readFile(filePath, 'utf8'), filePath);
}

function loadBundledLanguageIndex() {
  return new Map(require(catalogPath).map(({ dictionaryHash, ...summary }) => [
    summary.id, { dictionaryHash, summary }
  ]));
}

function languageDictionaryHash(map) {
  const sorted = Object.fromEntries(Object.keys(map).sort().map(key => [key, map[key]]));
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
}

module.exports = { bundledLanguagePackFiles, readBundledLanguagePack, readBundledLanguagePackAsync, loadBundledLanguageIndex, languageDictionaryHash };

function pathExists(file) {
  return !!fs.lstatSync(file, { throwIfNoEntry:false });
}

function assertNoPendingDeletion(destination) {
  const entries = fs.readdirSync(destination);
  if (entries.some(name => /^\.delete-[a-z0-9_-]+\.json(?:\.bak)?$/.test(name))) {
    throw new Error('A language pack deletion is pending. Complete its recovery before installing language packs.');
  }
}

function installLanguagePacks(destination, source, overwrite) {
  const { atomicWriteFileSync, durableRenameSync, fsyncDirectorySync } = require('../repositories/json-file-store');
  const { normalizeLanguageId, normalizeLanguageRecord } = require('../services/site-language-service');
  const bundled = loadBundledLanguageIndex();
  const files = source
    ? fs.readdirSync(source).filter(name => !name.startsWith('.') && name.endsWith('.json') &&
      fs.statSync(path.join(source, name), { throwIfNoEntry:false })?.isFile()).sort()
    : bundledLanguagePackFiles();
  fs.mkdirSync(destination, { recursive:true });
  assertNoPendingDeletion(destination);
  const staging = fs.mkdtempSync(path.join(destination, '.language-pack-install-'));
  const ready = [];
  let installed = 0;
  try {
    // Stage exactly the bytes that passed validation before publishing any file.
    for (const name of files) {
      const jsonName = source ? name : path.basename(name, '.mjs') + '.json';
      const target = path.join(destination, jsonName);
      if (!overwrite && (pathExists(target) || pathExists(target + '.bak'))) continue;
      let data;
      if (source) {
        data = fs.readFileSync(path.join(source, name));
        try {
          const raw = JSON.parse(data);
          const id = normalizeLanguageId(raw?.id || raw?.code || raw?.value);
          normalizeLanguageRecord(raw, { allowEmptyMap:bundled.has(id), rejectOversize:true });
        } catch (error) {
          throw new Error('Unable to import ' + name + ': ' + error.message, { cause:error });
        }
      } else {
        const pack = readBundledLanguagePack(path.join(SITE_LANGUAGE_PACKS_DIR, name));
        const bundleCopyHash = languageDictionaryHash(normalizeLanguageRecord(pack).map);
        data = JSON.stringify({ ...pack, bundleCopyHash }, null, 2) + '\n';
      }
      const staged = path.join(staging, jsonName);
      atomicWriteFileSync(staged, data, { mode:0o664 });
      ready.push({ staged, target });
    }
    for (const { staged, target } of ready) {
      assertNoPendingDeletion(destination);
      if (overwrite) {
        durableRenameSync(staged, target);
      } else {
        if (pathExists(target + '.bak')) continue;
        try {
          try { fs.linkSync(staged, target); }
          catch (error) {
            // Some network filesystems do not support hard links.
            if (!['ENOSYS','ENOTSUP','EPERM','EXDEV'].includes(error.code)) throw error;
            fs.copyFileSync(staged, target, fs.constants.COPYFILE_EXCL);
          }
          fsyncDirectorySync(destination);
        } catch (error) {
          if (error.code === 'EEXIST') continue;
          throw error;
        }
      }
      installed++;
    }
  } finally {
    fs.rmSync(staging, { recursive:true, force:true });
  }
  console.log('Installed ' + installed + ' language pack(s), kept ' + (files.length - installed) + ' existing pack(s)');
}

if (require.main === module && ['--export', '--import'].includes(process.argv[2])) {
  const [command, destination, ...options] = process.argv.slice(2);
  const source = command === '--import' ? options.shift() : null;
  if (!destination || (command === '--import' && !source) || options.length > 1 ||
      (options.length === 1 && options[0] !== '--overwrite')) {
    throw new Error('Usage: --export DIR [--overwrite] or --import DIR SOURCE [--overwrite]');
  }
  try {
    installLanguagePacks(destination, source, options[0] === '--overwrite');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (require.main === module) {
  const { normalizeLanguageRecord, publicLanguageRecord } = require('../services/site-language-service');
  const records = bundledLanguagePackFiles().map(name => {
    const raw = readBundledLanguagePack(path.join(SITE_LANGUAGE_PACKS_DIR, name));
    if (!raw.updatedAt) throw new Error('Missing bundled language timestamp: ' + name);
    const normalized = normalizeLanguageRecord(raw);
    const { map, ...summary } = publicLanguageRecord({ ...normalized, source:'bundle', bundled:true });
    return { ...summary, entryCount:Object.keys(map).length, dictionaryHash:languageDictionaryHash(map) };
  });
  const contents = JSON.stringify(records, null, 2) + '\n';
  if (process.argv[2] === '--write') fs.writeFileSync(catalogPath, contents);
  else if (process.argv[2] !== '--check' || fs.readFileSync(catalogPath, 'utf8') !== contents) {
    throw new Error('Bundled language catalog is stale. Rebuild it with --write.');
  }
  console.log('Bundled language catalog: ' + records.length + ' packs');
}
