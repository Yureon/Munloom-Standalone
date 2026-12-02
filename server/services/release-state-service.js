'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  configureReleaseRuntimeContext,
  normalizeBuild
} = require('./release-runtime-context');
const {
  verifyReleaseBaselinePack,
  listReleaseBaselinePackFiles
} = require('../release/release-baseline-pack');

const RELEASE_STATE_SCHEMA_VERSION = 1;
const RELEASE_STATE_SERVICE_PASS = 'v732-active-pending-release-state-pass';
const RELEASE_ATOMIC_ACTIVATION_PASS = 'v732-atomic-release-activation-pass';
const RELEASE_HEALTH_ROLLBACK_PASS = 'v732-release-health-rollback-pass';
const RELEASE_SNAPSHOT_PASS = 'v732-persistent-release-snapshot-pass';
const RELEASE_DELTA_BASELINE_PASS = 'v733-release-delta-baseline-pass';
const RELEASE_ACTIVATION_RECOVERY_PASS = 'v783-release-activation-recovery-pass';
const RELEASE_STATE_TRANSACTION_PASS = 'v783-release-state-transaction-pass';

function buildNumber(build) {
  const match = String(build || '').match(/^rebuild-v(\d+)$/);
  return match ? Number(match[1]) : 0;
}

function nowIso() { return new Date().toISOString(); }

function safeJsonRead(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (_error) { return null; }
}

function fsyncFile(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r+');
    fs.fsyncSync(fd);
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive:true });
  const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode:0o600 });
  fsyncFile(tmp);
  fs.renameSync(tmp, file);
  try {
    const dirFd = fs.openSync(path.dirname(file), 'r');
    try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
  } catch (_error) {}
}

function copyTreeAtomic(sourceDir, targetDir, metadata) {
  const parent = path.dirname(targetDir);
  const previous = targetDir + '.previous';
  fs.mkdirSync(parent, { recursive:true });
  const tmp = `${targetDir}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.mkdirSync(tmp, { recursive:true });
  try {
    fs.cpSync(sourceDir, tmp, { recursive:true, dereference:true, errorOnExist:false, force:true });
    writeJsonAtomic(path.join(tmp, '.release-snapshot.json'), metadata);
    // Check the staged copy before replacing a possibly usable same-build snapshot.
    assertReleaseDir(tmp, metadata.build, 'staged snapshot');
    const hadPrevious = fs.existsSync(targetDir);
    if (hadPrevious) fs.renameSync(targetDir, previous);
    let published = false;
    try {
      fs.renameSync(tmp, targetDir);
      published = true;
      assertReleaseDir(targetDir, metadata.build, 'published snapshot');
    } catch (error) {
      if (published) fs.rmSync(targetDir, { recursive:true, force:true });
      if (hadPrevious) fs.renameSync(previous, targetDir);
      throw error;
    }
    if (hadPrevious) fs.rmSync(previous, { recursive:true, force:true });
  } finally {
    fs.rmSync(tmp, { recursive:true, force:true });
  }
}


function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytes = 0;
    do {
      bytes = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (bytes > 0) hash.update(buffer.subarray(0, bytes));
    } while (bytes > 0);
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function releaseVersionFile(publicDir) {
  return path.join(publicDir, 'version.json');
}

function inspectReleaseDir(publicDir, expectedBuild = '') {
  const required = [
    'version.json',
    'sw.js',
    'index.html',
    'login.html',
    'library.html',
    'offline.html',
    'scripts/service-worker-register.js'
  ];
  const missing = [];
  const invalid = [];
  for (const rel of required) {
    const file = path.join(publicDir, rel);
    try {
      if (!fs.statSync(file).isFile()) invalid.push({ path:rel, reason:'not a regular file' });
      else fs.accessSync(file, fs.constants.R_OK);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') missing.push(rel);
      else invalid.push({ path:rel, reason:error.code || 'unreadable' });
    }
  }
  let version = null;
  let versionError = '';
  try {
    version = JSON.parse(fs.readFileSync(releaseVersionFile(publicDir), 'utf8'));
  } catch (error) {
    versionError = error.code || 'invalid JSON';
  }
  const build = normalizeBuild(version && version.buildId);
  const expected = normalizeBuild(expectedBuild);
  if (!versionError && !build) versionError = 'missing or invalid buildId';
  const ok = missing.length === 0 && invalid.length === 0 && !!build && (!expected || build === expected);
  return {
    ok,
    build,
    expectedBuild:expected,
    missing,
    invalid,
    versionError,
    version:version || null,
    pass:RELEASE_SNAPSHOT_PASS
  };
}

function assertReleaseDir(publicDir, expectedBuild, stage) {
  const inspected = inspectReleaseDir(publicDir, expectedBuild);
  if (inspected.ok) return inspected;
  const details = [];
  if (inspected.missing.length) details.push('missing files: ' + inspected.missing.join(', '));
  for (const entry of inspected.invalid) details.push(entry.path + ': ' + entry.reason);
  if (inspected.versionError) details.push('version.json: ' + inspected.versionError);
  else if (inspected.build !== inspected.expectedBuild) details.push('version.json buildId: ' + inspected.build);
  throw Object.assign(new Error('release ' + stage + ' verification failed for ' + expectedBuild
    + ' in ' + publicDir + ' (' + details.join('; ') + ')'), { code:'RELEASE_SNAPSHOT_INVALID' });
}

function recoverSnapshotReplacement(targetDir, build) {
  const previous = targetDir + '.previous';
  if (!fs.existsSync(previous)) return;
  if (!inspectReleaseDir(targetDir, build).ok && inspectReleaseDir(previous, build).ok) {
    fs.rmSync(targetDir, { recursive:true, force:true });
    fs.renameSync(previous, targetDir);
  } else {
    fs.rmSync(previous, { recursive:true, force:true });
  }
}

function createReleaseStateService(options = {}) {
  const dataDir = path.resolve(String(options.dataDir || ''));
  const packageBuild = normalizeBuild(options.packageBuild);
  const packagePublicDir = path.resolve(String(options.packagePublicDir || ''));
  const bundledBaselinePacksDir = path.resolve(String(options.bundledBaselinePacksDir || path.join(path.dirname(packagePublicDir), 'server', 'release')));
  const logger = options.logger || console;
  const postActivationHealthCheck = typeof options.postActivationHealthCheck === 'function' ? options.postActivationHealthCheck : null;
  const statePath = path.join(dataDir, 'system-update-state.json');
  const releasesRoot = path.join(dataDir, 'system-releases');
  const existingInstallSignals = Array.isArray(options.existingInstallSignals) ? options.existingInstallSignals.map(String) : [];
  let state = null;
  let activeRevision = null;
  let packageSnapshotDir = '';
  const buildDirs = new Map();
  const bundledBaselinePacks = new Map();

  if (!packageBuild) throw new Error('createReleaseStateService requires packageBuild');
  if (!packagePublicDir || !fs.existsSync(packagePublicDir)) throw new Error('createReleaseStateService requires packagePublicDir');

  function persistedPublicDir(build) {
    return path.join(releasesRoot, normalizeBuild(build), 'public');
  }

  function registerPersistedSnapshots() {
    if (!fs.existsSync(releasesRoot)) return;
    for (const entry of fs.readdirSync(releasesRoot, { withFileTypes:true })) {
      if (!entry.isDirectory()) continue;
      const build = normalizeBuild(entry.name);
      if (!build) continue;
      const publicDir = path.join(releasesRoot, entry.name, 'public');
      recoverSnapshotReplacement(publicDir, build);
      const inspected = inspectReleaseDir(publicDir, build);
      if (inspected.ok) buildDirs.set(build, publicDir);
    }
  }

  function persistSnapshot(build, sourcePublicDir, source = 'package') {
    const normalized = normalizeBuild(build);
    if (!normalized) throw new Error('invalid snapshot build');
    assertReleaseDir(sourcePublicDir, normalized, 'package source');
    const target = persistedPublicDir(normalized);
    const existing = inspectReleaseDir(target, normalized);
    const revisionPath=path.join(sourcePublicDir,'metadata-assets.json');
    const packageAssetRevision=fs.existsSync(revisionPath)?sha256File(revisionPath):'';
    const snapshotMetadata=safeJsonRead(path.join(target,'.release-snapshot.json'));
    if (existing.ok && (!packageAssetRevision || snapshotMetadata?.packageAssetRevision===packageAssetRevision)) {
      buildDirs.set(normalized, target);
      return target;
    }
    copyTreeAtomic(sourcePublicDir, target, {
      packageAssetRevision,
      schemaVersion:1,
      build:normalized,
      source,
      createdAt:nowIso(),
      pass:RELEASE_SNAPSHOT_PASS
    });
    if (activeRevision?.dir === target) activeRevision = null;
    buildDirs.set(normalized, target);
    return target;
  }

  function buildFromBaselinePackPath(packPath) {
    const match = path.basename(String(packPath || '')).match(/^baseline-v(\d+)\.pack\.gz$/u);
    return match ? normalizeBuild(`rebuild-v${match[1]}`) : '';
  }

  function registerBundledBaselinePacks() {
    bundledBaselinePacks.clear();
    for (const packPath of listReleaseBaselinePackFiles(bundledBaselinePacksDir)) {
      const build = buildFromBaselinePackPath(packPath);
      if (!build) continue;
      if (bundledBaselinePacks.has(build)) throw new Error(`duplicate release baseline pack: ${build}`);
      bundledBaselinePacks.set(build, packPath);
    }
    return Array.from(bundledBaselinePacks.keys()).sort((a, b) => buildNumber(a) - buildNumber(b));
  }

  function hasAvailableBuild(build) {
    const normalized = normalizeBuild(build);
    return !!(normalized && (buildDirs.has(normalized) || bundledBaselinePacks.has(normalized)));
  }

  function materializeBundledBaselinePack(packPath) {
    let loaded;
    try {
      loaded = verifyReleaseBaselinePack(packPath, packagePublicDir, { includePayloads:true });
    } catch (error) {
      const rejectedBuild = buildFromBaselinePackPath(packPath);
      bundledBaselinePacks.delete(rejectedBuild);
      logger.error('[system-update] Bundled baseline rejected for ' + rejectedBuild + ': ' + error.message);
      return '';
    }
    const manifest = loaded.pack;
    const normalized = normalizeBuild(manifest.build);
    if (!normalized) return '';
    const target = persistedPublicDir(normalized);
    const existing = inspectReleaseDir(target, normalized);
    if (existing.ok) {
      buildDirs.set(normalized, target);
      return target;
    }
    const parent = path.dirname(target);
    fs.mkdirSync(parent, { recursive:true });
    const tmp = `${target}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
    fs.rmSync(tmp, { recursive:true, force:true });
    fs.mkdirSync(tmp, { recursive:true });
    try {
      for (const entry of manifest.files) {
        const rel = String(entry.path || '');
        const dest = path.join(tmp, ...rel.split('/'));
        fs.mkdirSync(path.dirname(dest), { recursive:true });
        if (entry.source === 'pack') {
          const body = loaded.payloads.get(rel);
          if (!body) throw new Error(`release baseline pack payload missing: ${rel}`);
          fs.writeFileSync(dest, body);
        } else {
          fs.copyFileSync(path.join(packagePublicDir, ...rel.split('/')), dest);
        }
        const actualSize = fs.statSync(dest).size;
        const actualSha = sha256File(dest);
        if (actualSize !== Number(entry.size) || actualSha !== String(entry.sha256 || '').toLowerCase()) {
          throw new Error(`release baseline materialization mismatch: ${rel}`);
        }
      }
      writeJsonAtomic(path.join(tmp, '.release-snapshot.json'), {
        schemaVersion:1,
        build:normalized,
        source:'bundled-baseline-pack',
        baseBuild:packageBuild,
        packBaseBuild:normalizeBuild(manifest.baseBuild),
        packSha256:loaded.audit.packSha256,
        createdAt:nowIso(),
        pass:RELEASE_DELTA_BASELINE_PASS
      });
      assertReleaseDir(tmp, normalized, 'packed snapshot');
      fs.rmSync(target, { recursive:true, force:true });
      fs.renameSync(tmp, target);
      buildDirs.set(normalized, target);
      return target;
    } catch (error) {
      fs.rmSync(tmp, { recursive:true, force:true });
      throw error;
    }
  }

  function ensureBuildMaterialized(build) {
    const normalized = normalizeBuild(build);
    if (!normalized) return '';
    if (buildDirs.has(normalized)) return buildDirs.get(normalized) || '';
    const packPath = bundledBaselinePacks.get(normalized);
    if (!packPath) return '';
    return materializeBundledBaselinePack(packPath);
  }

  function isExistingInstallation() {
    return existingInstallSignals.some(file => {
      try { return fs.existsSync(file) && fs.statSync(file).isFile() && fs.statSync(file).size > 2; }
      catch (_error) { return false; }
    });
  }

  function choosePreviousBaseline() {
    const packageNumber = buildNumber(packageBuild);
    return Array.from(new Set([...buildDirs.keys(), ...bundledBaselinePacks.keys()]))
      .filter(build => buildNumber(build) > 0 && buildNumber(build) < packageNumber)
      .sort((a, b) => buildNumber(b) - buildNumber(a))
      .find(build => ensureBuildMaterialized(build)) || '';
  }

  function normalizeState(raw = {}) {
    const activeBuild = normalizeBuild(raw.activeBuild);
    const pendingBuild = normalizeBuild(raw.pendingBuild);
    const previousBuild = normalizeBuild(raw.previousBuild);
    const activationPhase = String(raw.activationPhase || '') === 'pending_health' ? 'pending_health' : '';
    return {
      schemaVersion:RELEASE_STATE_SCHEMA_VERSION,
      activeBuild,
      pendingBuild,
      previousBuild,
      packageBuild,
      updatedAt:String(raw.updatedAt || nowIso()),
      activatedAt:String(raw.activatedAt || ''),
      activatedBy:String(raw.activatedBy || ''),
      lastRollbackAt:String(raw.lastRollbackAt || ''),
      lastRollbackReason:String(raw.lastRollbackReason || ''),
      activationPhase,
      activationTargetBuild:activationPhase ? normalizeBuild(raw.activationTargetBuild) : '',
      activationPreviousBuild:activationPhase ? normalizeBuild(raw.activationPreviousBuild) : '',
      activationStartedAt:activationPhase ? String(raw.activationStartedAt || '') : '',
      activationActor:activationPhase ? String(raw.activationActor || '') : '',
      pass:RELEASE_STATE_SERVICE_PASS
    };
  }

  function withoutActivationTransaction(raw = {}) {
    return {
      ...raw,
      activationPhase:'',
      activationTargetBuild:'',
      activationPreviousBuild:'',
      activationStartedAt:'',
      activationActor:''
    };
  }

  function persistState(next) {
    const normalized = normalizeState(next);
    // Commit the durable state first. Mutating the in-memory/runtime pointers
    // before an fsync+rename succeeds can leave one process serving a build
    // that is different from the build recorded on disk after a write error.
    writeJsonAtomic(statePath, normalized);
    state = normalized;
    configureReleaseRuntimeContext(state);
    return state;
  }

  function recoverInterruptedActivation() {
    if (!state || state.activationPhase !== 'pending_health') return false;
    const interruptedTarget = normalizeBuild(state.activationTargetBuild) || normalizeBuild(state.activeBuild);
    const previous = normalizeBuild(state.activationPreviousBuild);
    const rollbackAvailable = !!(previous && hasAvailableBuild(previous));
    const recovered = withoutActivationTransaction({
      ...state,
      activeBuild:rollbackAvailable ? previous : '',
      pendingBuild:interruptedTarget && interruptedTarget !== previous && hasAvailableBuild(interruptedTarget) ? interruptedTarget : '',
      lastRollbackAt:nowIso(),
      lastRollbackReason:rollbackAvailable ? 'interrupted_activation_recovered' : 'interrupted_activation_previous_unavailable',
      updatedAt:nowIso()
    });
    state = normalizeState(recovered);
    return true;
  }

  function initialize() {
    fs.mkdirSync(releasesRoot, { recursive:true });
    registerPersistedSnapshots();
    registerBundledBaselinePacks();
    let packageFailure;
    try {
      packageSnapshotDir = persistSnapshot(packageBuild, packagePublicDir, 'package');
    } catch (error) {
      if (error.code !== 'RELEASE_SNAPSHOT_INVALID') throw error;
      packageSnapshotDir = '';
      packageFailure = error;
    }

    const raw = safeJsonRead(statePath);
    if (raw && Number(raw.schemaVersion) === RELEASE_STATE_SCHEMA_VERSION) {
      state = normalizeState(raw);
      // A crash can happen after the target build is durably selected but
      // before the post-activation health check commits. Fail closed by
      // restoring the previous build and leaving the target pending.
      recoverInterruptedActivation();
      if (!hasAvailableBuild(state.activeBuild)) state.activeBuild = '';
      if (state.pendingBuild && !hasAvailableBuild(state.pendingBuild)) state.pendingBuild = '';
    } else {
      state = normalizeState({});
    }

    if (!packageFailure && state.activeBuild && !ensureBuildMaterialized(state.activeBuild)) state.activeBuild = '';
    if (packageFailure) {
      const activeDir = buildDirs.get(state.activeBuild);
      if (!activeDir || !inspectReleaseDir(activeDir, state.activeBuild).ok) throw packageFailure;
      if (state.pendingBuild === packageBuild) state.pendingBuild = '';
      logger.error('[system-update] ' + packageFailure.message + '. Staying on verified active release ' + state.activeBuild);
    } else if (!state.activeBuild) {
      const previous = isExistingInstallation() ? choosePreviousBaseline() : '';
      if (previous) {
        state.activeBuild = previous;
        state.pendingBuild = packageBuild;
      } else {
        state.activeBuild = packageBuild;
        state.pendingBuild = '';
      }
    } else if (state.activeBuild !== packageBuild && buildNumber(packageBuild) > buildNumber(state.activeBuild)) {
      state.pendingBuild = packageBuild;
    } else if (state.activeBuild === packageBuild) {
      state.pendingBuild = '';
    }

    state.packageBuild = packageBuild;
    state.updatedAt = nowIso();
    persistState(state);
    pruneSnapshots();
    return status();
  }

  function pruneSnapshots(maxSnapshots = 4) {
    const keep = new Set([packageBuild, state && state.activeBuild, state && state.pendingBuild, state && state.previousBuild].filter(Boolean));
    const builds = Array.from(buildDirs.keys()).sort((a, b) => buildNumber(b) - buildNumber(a));
    for (const build of builds) {
      if (keep.has(build)) continue;
      if (keep.size < Math.max(1, Number(maxSnapshots) || 4)) { keep.add(build); continue; }
      const target = persistedPublicDir(build);
      try { fs.rmSync(path.dirname(target), { recursive:true, force:true }); } catch (_error) {}
      buildDirs.delete(build);
    }
    return Array.from(buildDirs.keys()).sort((a, b) => buildNumber(b) - buildNumber(a));
  }

  function getPublicDirForBuild(build) {
    const normalized = normalizeBuild(build);
    if (!normalized) return '';
    return buildDirs.get(normalized) || ensureBuildMaterialized(normalized) || '';
  }

  function getActivePublicDir() {
    const active = state && state.activeBuild;
    return getPublicDirForBuild(active) || packagePublicDir;
  }

  function getCoordinatorPublicDir() {
    return packageSnapshotDir || getActivePublicDir();
  }

  function getPendingPublicDir() {
    return getPublicDirForBuild(state && state.pendingBuild);
  }

  function getActiveAssetRevision() {
    const dir = getActivePublicDir();
    if (activeRevision?.dir !== dir) {
      const revision = safeJsonRead(path.join(dir, 'metadata-assets.json'))?.assetRevision;
      activeRevision = { dir, value:/^[a-f0-9]{12}$/.test(revision || '') ? revision : '' };
    }
    return activeRevision.value;
  }

  function canServeBuild(build) {
    const normalized = normalizeBuild(build);
    // Keep the immediately previous release addressable for versioned static
    // requests while stale/deferred tabs drain. Executable assets remain
    // fail-closed in the active Service Worker until the client handshakes.
    return !!(normalized && state
      && (normalized === state.activeBuild || normalized === state.pendingBuild || normalized === state.previousBuild)
      && hasAvailableBuild(normalized));
  }

  function resolveVersionedBuildFromRequest(req) {
    const raw = String(req && (req.originalUrl || req.url) || '');
    let url;
    try { url = new URL(raw, 'http://local.invalid'); } catch (_error) { return ''; }
    const build = normalizeBuild(url.searchParams.get('v'));
    if (!build || !canServeBuild(build)) return '';
    const pathname = String(url.pathname || '');
    const versionSelectable = pathname.startsWith('/scripts/')
      || pathname.startsWith('/styles/')
      || pathname.startsWith('/fragments/')
      || pathname.startsWith('/workers/')
      || pathname.startsWith('/icon/')
      || pathname === '/manifest.json'
      || pathname === '/offline.html';
    return versionSelectable ? build : '';
  }

  function resolvePublicDirForRequest(req) {
    const requestedBuild = resolveVersionedBuildFromRequest(req);
    if (requestedBuild) return { build:requestedBuild, publicDir:getPublicDirForBuild(requestedBuild), versioned:true };
    return { build:state.activeBuild, publicDir:getActivePublicDir(), versioned:false };
  }

  function health(build) {
    const normalized = normalizeBuild(build);
    const publicDir = getPublicDirForBuild(normalized);
    if (!publicDir) return { ok:false, build:normalized, error:'release_not_found', pass:RELEASE_HEALTH_ROLLBACK_PASS };
    const inspected = inspectReleaseDir(publicDir, normalized);
    return {
      ok:inspected.ok,
      build:normalized,
      publicDir,
      missing:inspected.missing,
      invalid:inspected.invalid,
      versionError:inspected.versionError,
      version:inspected.version,
      pass:RELEASE_HEALTH_ROLLBACK_PASS
    };
  }

  function status() {
    const snapshot = state || normalizeState({ activeBuild:packageBuild });
    return {
      ok:true,
      schemaVersion:RELEASE_STATE_SCHEMA_VERSION,
      activeBuild:snapshot.activeBuild,
      pendingBuild:snapshot.pendingBuild,
      previousBuild:snapshot.previousBuild,
      packageBuild,
      updateAvailable:!!(snapshot.pendingBuild && snapshot.pendingBuild !== snapshot.activeBuild),
      bundledBaselineBuilds:Array.from(bundledBaselinePacks.keys()).sort((a, b) => buildNumber(a) - buildNumber(b)),
      materializedBuilds:Array.from(buildDirs.keys()).sort((a, b) => buildNumber(a) - buildNumber(b)),
      activeHealth:health(snapshot.activeBuild),
      pendingHealth:snapshot.pendingBuild ? health(snapshot.pendingBuild) : null,
      previousHealth:snapshot.previousBuild ? health(snapshot.previousBuild) : null,
      pass:RELEASE_STATE_SERVICE_PASS,
      activationPass:RELEASE_ATOMIC_ACTIVATION_PASS,
      rollbackPass:RELEASE_HEALTH_ROLLBACK_PASS,
      activationPhase:snapshot.activationPhase || '',
      activationTargetBuild:snapshot.activationTargetBuild || '',
      recoveryPass:RELEASE_ACTIVATION_RECOVERY_PASS,
      transactionPass:RELEASE_STATE_TRANSACTION_PASS
    };
  }

  function activatePending({ targetBuild, actor = '' } = {}) {
    const target = normalizeBuild(targetBuild);
    if (!target || !state || target !== state.pendingBuild) {
      const error = new Error('pending release mismatch');
      error.code = 'PENDING_RELEASE_MISMATCH';
      throw error;
    }
    const preHealth = health(target);
    if (!preHealth.ok) {
      const error = new Error('pending release health check failed');
      error.code = 'PENDING_RELEASE_HEALTH_FAILED';
      error.health = preHealth;
      throw error;
    }

    const before = { ...state };
    const activationStartedAt = nowIso();
    const transition = {
      ...state,
      activeBuild:target,
      pendingBuild:'',
      packageBuild,
      updatedAt:activationStartedAt,
      activationPhase:'pending_health',
      activationTargetBuild:target,
      activationPreviousBuild:state.activeBuild,
      activationStartedAt,
      activationActor:String(actor || '')
    };
    persistState(transition);

    let postHealth;
    try {
      postHealth = postActivationHealthCheck ? postActivationHealthCheck({ build:target, publicDir:getPublicDirForBuild(target), defaultHealth:health(target) }) : health(target);
    } catch (error) {
      postHealth = { ok:false, build:target, error:String(error && error.message || error || 'post activation health check failed') };
    }
    if (!postHealth || !postHealth.ok) {
      const rollback = withoutActivationTransaction({
        ...before,
        packageBuild,
        lastRollbackAt:nowIso(),
        lastRollbackReason:'post_activation_health_failed',
        updatedAt:nowIso()
      });
      try {
        persistState(rollback);
      } catch (rollbackError) {
        const error = new Error('release activation health check failed and rollback persistence failed');
        error.code = 'RELEASE_ACTIVATION_ROLLBACK_PERSIST_FAILED';
        error.health = postHealth;
        error.rollbackError = rollbackError;
        throw error;
      }
      const error = new Error('release activation rolled back after health check failure');
      error.code = 'RELEASE_ACTIVATION_ROLLED_BACK';
      error.health = postHealth;
      throw error;
    }

    const committed = withoutActivationTransaction({
      ...state,
      previousBuild:before.activeBuild,
      activatedAt:nowIso(),
      activatedBy:String(actor || ''),
      updatedAt:nowIso(),
      lastRollbackAt:'',
      lastRollbackReason:''
    });
    try {
      persistState(committed);
    } catch (commitError) {
      // The durable transition still carries pending_health. A restart will
      // automatically restore the previous build rather than trusting a
      // target whose commit record could not be fsynced.
      const error = new Error('release activation commit persistence failed');
      error.code = 'RELEASE_ACTIVATION_COMMIT_PERSIST_FAILED';
      error.health = postHealth;
      error.commitError = commitError;
      throw error;
    }

    pruneSnapshots();
    if (logger && typeof logger.info === 'function') {
      logger.info(`[system-update] activated ${target}; previous=${before.activeBuild || 'none'}`);
    }
    return {
      ok:true,
      activeBuild:state.activeBuild,
      previousBuild:state.previousBuild,
      packageBuild,
      health:postHealth,
      pass:RELEASE_ATOMIC_ACTIVATION_PASS,
      rollbackPass:RELEASE_HEALTH_ROLLBACK_PASS,
      recoveryPass:RELEASE_ACTIVATION_RECOVERY_PASS,
      transactionPass:RELEASE_STATE_TRANSACTION_PASS
    };
  }

  return {
    initialize,
    status,
    health,
    activatePending,
    getPublicDirForBuild,
    getActivePublicDir,
    getCoordinatorPublicDir,
    getActiveAssetRevision,
    getPendingPublicDir,
    canServeBuild,
    resolveVersionedBuildFromRequest,
    resolvePublicDirForRequest,
    pruneSnapshots,
    ensureBuildMaterialized,
    statePath,
    releasesRoot,
    pass:RELEASE_STATE_SERVICE_PASS
  };
}

module.exports = {
  RELEASE_STATE_SCHEMA_VERSION,
  RELEASE_STATE_SERVICE_PASS,
  RELEASE_ATOMIC_ACTIVATION_PASS,
  RELEASE_HEALTH_ROLLBACK_PASS,
  RELEASE_SNAPSHOT_PASS,
  RELEASE_DELTA_BASELINE_PASS,
  RELEASE_ACTIVATION_RECOVERY_PASS,
  RELEASE_STATE_TRANSACTION_PASS,
  buildNumber,
  inspectReleaseDir,
  assertReleaseDir,
  createReleaseStateService
};
