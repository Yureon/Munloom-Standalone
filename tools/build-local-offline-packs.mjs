import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import {
  brotliCompressSync, brotliDecompressSync, constants, gunzipSync, gzipSync
} from 'node:zlib';

const check = process.argv.includes('--check');
const root = new URL('../public/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('local-offline-assets.json', root), 'utf8'));
const workerPath = new URL('sw.js', root);
const worker = readFileSync(workerPath, 'utf8');
const packRoot = new URL('scripts/offline-packs/', root);
const packMaxBytes = 1024 * 1024;
const packStart = '// LOCAL_OFFLINE_PACKS_START';
const packEnd = '// LOCAL_OFFLINE_PACKS_END';

if (!/^[a-f0-9]{12}$/.test(manifest.revision)
    || !/^rebuild-v\d+$/.test(manifest.build)
    || !worker.includes("const BUILD = '" + manifest.build + "';")
    || !worker.includes("const STATIC_ASSET_REVISION = '" + manifest.revision + "';")) {
  throw new Error('Offline manifest and worker release do not match');
}

const match = /\/\/ LOCAL_COMMON_LIBRARY_CORE_START\s*const LOCAL_LIBRARY_CORE = Object\.freeze\((\[[\s\S]*?\])\);\s*\/\/ LOCAL_COMMON_LIBRARY_CORE_END/.exec(worker);
const libraryCore = JSON.parse(match?.[1] || 'null');
const manifestSet = new Set(manifest.files);
if (!libraryCore || !libraryCore.every(file => manifestSet.has(file)) || manifestSet.size !== manifest.files.length) {
  throw new Error('Offline manifest file inventory does not match the library core');
}

const prefix = '/local-assets/' + manifest.revision + '/';
const optionalLanguage = /\/scripts\/(?:offline-language|language-bootstrap)\//;
const shared = new Set(libraryCore.filter(file => file.startsWith(prefix)));
const extra = manifest.files.filter(file => file.startsWith(prefix) && !optionalLanguage.test(file) && !shared.has(file));
const files = [...shared, ...extra];
const packFiles = new Map();
const packs = [];
let entries = [];
let size = 2; // JSON enclosing brackets.
let start = 0;

function finishPack() {
  if (!entries.length) return;
  const name = String(packs.length + 1).padStart(2, '0') + '.json';
  if (packs.length >= 99) throw new Error('Too many offline packs');
  const bytes = Buffer.from('[' + entries.join(',') + ']');
  packFiles.set(name, bytes);
  packs.push({
    name, start, count: entries.length, bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex')
  });
  start += entries.length;
  entries = [];
  size = 2;
}

for (const file of files) {
  const relative = file.slice(prefix.length);
  if (!/^(?:scripts\/.+\.(?:m?js)|styles\/.+\.css|fragments\/.+\.html)$/.test(relative)
      || !relative.split('/').every(part => /^[a-z0-9][a-z0-9._-]*$/i.test(part))) {
    throw new Error('Unsupported local offline asset: ' + file);
  }
  const bytes = readFileSync(new URL(relative, root));
  const body = bytes.toString('utf8');
  if (!body.trim() || !Buffer.from(body).equals(bytes)) throw new Error('Expected nonempty UTF-8 asset: ' + file);
  const entry = JSON.stringify(body);
  const length = Buffer.byteLength(entry);
  if (length + 2 > packMaxBytes) throw new Error('Asset exceeds offline pack limit: ' + file);
  if (size + length + Number(entries.length > 0) > packMaxBytes) finishPack();
  size += length + Number(entries.length > 0);
  entries.push(entry);
}
finishPack();

const startIndex = worker.indexOf(packStart);
const endIndex = worker.indexOf(packEnd);
if (!packs.length || startIndex < 0 || endIndex <= startIndex) throw new Error('Missing offline pack region');
const metadata = [
  packStart,
  'const LOCAL_PACK_EXTRA_FILES = Object.freeze(' + JSON.stringify(extra) + ');',
  'const LOCAL_OFFLINE_PACKS = Object.freeze(' + JSON.stringify(packs) + ');'
].join('\n');
const nextWorker = worker.slice(0, startIndex) + metadata + '\n' + worker.slice(endIndex);

function saveAsset(file, bytes) {
  const br = new URL(file.href + '.br');
  const gz = new URL(file.href + '.gz');
  if (check) {
    if (!readFileSync(file).equals(bytes)
        || !brotliDecompressSync(readFileSync(br)).equals(bytes)
        || !gunzipSync(readFileSync(gz)).equals(bytes)) {
      throw new Error('Stale offline asset: ' + file.pathname);
    }
    return;
  }
  // Avoid re-encoding unchanged assets during repeated maintenance runs.
  const matches = (target, decode = value => value) => {
    try { return decode(readFileSync(target)).equals(bytes); } catch { return false; }
  };
  if (!matches(file)) writeFileSync(file, bytes);
  if (!matches(br, brotliDecompressSync)) writeFileSync(br, brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 8 } }));
  if (!matches(gz, gunzipSync)) writeFileSync(gz, gzipSync(bytes, { level: 9 }));
}

if (!check) mkdirSync(packRoot, { recursive: true });
for (const [name, bytes] of packFiles) saveAsset(new URL(name, packRoot), bytes);
for (const file of readdirSync(packRoot)) {
  if (!/^\d{2}\.json(?:\.(?:br|gz))?$/.test(file) || packFiles.has(file.slice(0, 7))) continue;
  if (check) throw new Error('Obsolete offline pack: ' + file);
  unlinkSync(new URL(file, packRoot));
}
saveAsset(workerPath, Buffer.from(nextWorker));
console.log(files.length + ' offline assets in ' + packs.length + ' packs');
