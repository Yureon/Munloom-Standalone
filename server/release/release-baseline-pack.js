'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const RELEASE_BASELINE_PACK_FORMAT = 'txt-reader-release-baseline-pack-v1';
const RELEASE_BASELINE_PACK_SCHEMA_VERSION = 1;
const MAX_PACK_COMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_PACK_UNCOMPRESSED_BYTES = 96 * 1024 * 1024;

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function safeBaselineRelativePath(value) {
  const rel = String(value || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!rel || rel.includes('..') || path.isAbsolute(rel)) return '';
  const normalized = path.posix.normalize(rel);
  if (!normalized || normalized === '.' || normalized.startsWith('../') || normalized.includes('/../')) return '';
  return normalized;
}

function normalizeBuild(value) {
  const raw = String(value || '').trim();
  return /^rebuild-v\d+$/u.test(raw) ? raw : '';
}

function decodeBase64Strict(value, label = 'payload') {
  const text = String(value || '');
  if (!text || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(text)) {
    throw new Error(`invalid release baseline pack base64: ${label}`);
  }
  const body = Buffer.from(text, 'base64');
  if (body.toString('base64') !== text) throw new Error(`non-canonical release baseline pack base64: ${label}`);
  return body;
}

function readReleaseBaselinePack(packPath) {
  const target = path.resolve(String(packPath || ''));
  if (!target || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
    throw new Error(`release baseline pack missing: ${target || packPath}`);
  }
  const stat = fs.statSync(target);
  if (stat.size <= 0 || stat.size > MAX_PACK_COMPRESSED_BYTES) {
    throw new Error(`release baseline pack compressed size invalid: ${stat.size}`);
  }
  const compressed = fs.readFileSync(target);
  let raw;
  try {
    raw = zlib.gunzipSync(compressed, { maxOutputLength: MAX_PACK_UNCOMPRESSED_BYTES });
  } catch (error) {
    throw new Error(`release baseline pack gzip invalid: ${error && error.message ? error.message : error}`);
  }
  let pack;
  try {
    pack = JSON.parse(raw.toString('utf8'));
  } catch (error) {
    throw new Error(`release baseline pack JSON invalid: ${error && error.message ? error.message : error}`);
  }
  if (!pack || Number(pack.schemaVersion) !== RELEASE_BASELINE_PACK_SCHEMA_VERSION || pack.format !== RELEASE_BASELINE_PACK_FORMAT) {
    throw new Error('release baseline pack format mismatch');
  }
  if (!normalizeBuild(pack.build)) throw new Error(`release baseline pack build invalid: ${pack.build}`);
  if (!normalizeBuild(pack.baseBuild)) throw new Error(`release baseline pack baseBuild invalid: ${pack.baseBuild}`);
  if (!Array.isArray(pack.files) || pack.files.length === 0) throw new Error('release baseline pack has no files');
  if (!Array.isArray(pack.payloads)) throw new Error('release baseline pack payloads invalid');
  return { pack, compressedBytes:compressed.length, uncompressedBytes:raw.length, packSha256:sha256Buffer(compressed) };
}

function verifyReleaseBaselinePack(packPath, packagePublicDir, options = {}) {
  const packageRoot = path.resolve(String(packagePublicDir || ''));
  if (!packageRoot || !fs.existsSync(packageRoot) || !fs.statSync(packageRoot).isDirectory()) {
    throw new Error(`release baseline package public missing: ${packageRoot || packagePublicDir}`);
  }
  const decoded = readReleaseBaselinePack(packPath);
  const pack = decoded.pack;
  const payloads = new Map();
  let payloadBytes = 0;
  for (const payload of pack.payloads) {
    const rel = safeBaselineRelativePath(payload && payload.path);
    if (!rel) throw new Error(`invalid release baseline pack payload path: ${payload && payload.path}`);
    if (payloads.has(rel)) throw new Error(`duplicate release baseline pack payload: ${rel}`);
    if (String(payload && payload.encoding || 'base64') !== 'base64') throw new Error(`unsupported release baseline pack payload encoding: ${rel}`);
    const body = decodeBase64Strict(payload && payload.data, rel);
    payloads.set(rel, body);
    payloadBytes += body.length;
  }

  const filePaths = new Set();
  const requiredPayloads = new Set();
  let packageFiles = 0;
  let packedFiles = 0;
  let totalBytes = 0;
  for (const item of pack.files) {
    const rel = safeBaselineRelativePath(item && item.path);
    if (!rel) throw new Error(`invalid release baseline pack path: ${item && item.path}`);
    if (filePaths.has(rel)) throw new Error(`duplicate release baseline pack file: ${rel}`);
    filePaths.add(rel);
    const sourceKind = item && item.source === 'pack' ? 'pack' : (item && item.source === 'package' ? 'package' : '');
    if (!sourceKind) throw new Error(`invalid release baseline pack source: ${rel}`);
    const expectedSize = Number(item && item.size);
    const expectedSha = String(item && item.sha256 || '').toLowerCase();
    if (!Number.isFinite(expectedSize) || expectedSize < 0 || !/^[a-f0-9]{64}$/u.test(expectedSha)) {
      throw new Error(`invalid release baseline pack integrity metadata: ${rel}`);
    }
    let body;
    if (sourceKind === 'pack') {
      body = payloads.get(rel);
      if (!body) throw new Error(`release baseline pack payload missing: ${rel}`);
      requiredPayloads.add(rel);
      packedFiles += 1;
    } else {
      const source = path.join(packageRoot, ...rel.split('/'));
      if (!fs.existsSync(source) || !fs.statSync(source).isFile()) throw new Error(`release baseline package source missing: ${rel}`);
      body = fs.readFileSync(source);
      packageFiles += 1;
    }
    const actualSha = sha256Buffer(body);
    if (body.length !== expectedSize || actualSha !== expectedSha) {
      throw new Error(`release baseline integrity mismatch: ${rel}`);
    }
    totalBytes += body.length;
  }

  for (const rel of payloads.keys()) {
    if (!requiredPayloads.has(rel)) throw new Error(`orphan release baseline pack payload: ${rel}`);
  }
  if (Number(pack.fileCount) !== pack.files.length) throw new Error('release baseline pack fileCount mismatch');
  if (Number(pack.packageCount) !== packageFiles) throw new Error('release baseline pack packageCount mismatch');
  if (Number(pack.packedCount) !== packedFiles) throw new Error('release baseline pack packedCount mismatch');
  if (Number(pack.packedBytes) !== payloadBytes) throw new Error('release baseline pack packedBytes mismatch');

  const audit = {
    ok:true,
    format:RELEASE_BASELINE_PACK_FORMAT,
    schemaVersion:RELEASE_BASELINE_PACK_SCHEMA_VERSION,
    build:pack.build,
    baseBuild:pack.baseBuild,
    files:pack.files.length,
    packageFiles,
    packedFiles,
    totalBytes,
    packedBytes:payloadBytes,
    compressedBytes:decoded.compressedBytes,
    uncompressedBytes:decoded.uncompressedBytes,
    packSha256:decoded.packSha256
  };
  if (options.includePayloads) return { pack, payloads, audit };
  return { pack, audit };
}

function listReleaseBaselinePackFiles(dir) {
  const root = path.resolve(String(dir || ''));
  if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) return [];
  return fs.readdirSync(root, { withFileTypes:true })
    .filter(entry => entry.isFile() && /^baseline-v\d+\.pack\.gz$/u.test(entry.name))
    .map(entry => path.join(root, entry.name))
    .sort();
}

module.exports = {
  RELEASE_BASELINE_PACK_FORMAT,
  RELEASE_BASELINE_PACK_SCHEMA_VERSION,
  MAX_PACK_COMPRESSED_BYTES,
  MAX_PACK_UNCOMPRESSED_BYTES,
  sha256Buffer,
  safeBaselineRelativePath,
  readReleaseBaselinePack,
  verifyReleaseBaselinePack,
  listReleaseBaselinePackFiles
};
