const fs = require('fs');
const path = require('path');
const { fsyncDirectoryAsync } = require('../repositories/json-file-store');
const { createLibraryTrashStore, LIBRARY_TRASH_DIRNAME, LIBRARY_TRASH_PASS, LIBRARY_TRASH_USAGE_PASS, createTrashError } = require('./library-trash-store');
const { isIllustratedBundle, isComicArchive } = require('./illustrated-bundle-service');
const { isConvertedBookPath } = require('./epub-content-service');
const {match:matchPreset}=require('./illustrated-presets');
const bookSuffix = name => isIllustratedBundle(name) ? matchPreset(name).suffix : isConvertedBookPath(name) || isComicArchive(name) ? path.extname(name) : '.txt';
const {within}=require('./library-trash-path');
const {transferTrashPayload}=require('./trash-payload-transfer');
const { readLibraryForRequest } = require('./library-request-access');

const FILEOPS_ASYNC_IO_PASS = 'v592-fileops-async-io-pass';
const FILEOPS_MUTATION_SERIALIZATION_PASS = 'v627-fileops-stable-path-lock-pass';
const FILEOPS_COMMIT_BOUNDARY_PASS = 'v625-fileops-commit-boundary-pass';
const FILEOPS_QUEUE_CONTROL_PASS = 'v661-fileops-queue-control-pass';
const FILEOPS_DURABLE_JOURNAL_PASS = 'v661-fileops-durable-journal-pass';
const FILEOPS_DIRECTORY_DURABILITY_PASS = 'v674-fileops-directory-durability-pass';
const LIBRARY_TRASH_PERMANENT_DELETE_PASS = 'v789-library-trash-permanent-delete-pass';

function createFileopsService({
  libraryService,
  logger = console,
  trashPath,
  onMutation = null,
  mutationQueueMax = 64,
  mutationWaitTimeoutMs = 30000,
  mutationWatchdogMs = 120000,
  directoryFsync = fsyncDirectoryAsync
} = {}) {
  if (!libraryService) throw new Error('libraryService is required');

  const {
    getNovelByIdCached,
    getNovelByIdCachedAsync,
    invalidateLibraryCache,
    beginLibraryMutation,
    commitLibraryMutation,
    abortLibraryMutation,
    flushDeferredMutationInvalidation,
    sanitizeNodeName,
    normalizeTxtBaseName,
    safeJoinUnderLibrary,
    categoryPathToRelDir,
    sendFsError,
    clearFileCachePath,
    clearAllFileCache,
    isSubPath,
    getNovelStorageInfo,
    getEpisodeStorageInfo,
    clearNovelCachesByInfo
  } = libraryService;

  const activeMutations = new Map();
  const mutationWaiters = [];
  const queueMax = Math.max(1, Math.min(4096, Number(mutationQueueMax) || 64));
  const waitTimeoutMs = Math.max(1000, Math.min(10 * 60 * 1000, Number(mutationWaitTimeoutMs) || 30000));
  const watchdogMs = Math.max(5000, Math.min(24 * 60 * 60 * 1000, Number(mutationWatchdogMs) || 120000));
  let rejectedQueueFull = 0;
  let rejectedWaitTimeout = 0;
  let rejectedAborted = 0;
  let watchdogWarnings = 0;
  let mutationSequence = 0;
  let pendingMutations = 0;
  let completedMutations = 0;
  let maxConcurrentMutations = 0;

  function notifyMutation(type, payload = {}) {
    if (typeof onMutation !== 'function') return;
    try {
      onMutation({ type, ...payload });
    } catch (error) {
      if (logger && typeof logger.warn === 'function') logger.warn('file mutation hook failed', error && error.message || error);
    }
  }

  function normalizeLockPaths(paths = []) {
    const root = getLibraryRootPath();
    const unique = new Set();
    for (const value of Array.isArray(paths) ? paths : [paths]) {
      if (!value) continue;
      const resolved = path.resolve(String(value));
      const relative = path.relative(root, resolved);
      if ((relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) && !within(trashStore.trashRoot,resolved)) throw new Error('Invalid path');
      unique.add(resolved);
    }
    return [...unique].sort((a, b) => a.length - b.length || a.localeCompare(b));
  }

  function pathsConflict(left = [], right = []) {
    return left.some(a => right.some(b => a === b || a.startsWith(`${b}${path.sep}`) || b.startsWith(`${a}${path.sep}`)));
  }

  function createFileopsError(message, code, statusCode, retryAfterSeconds = 0, details = {}) {
    const error = Object.assign(new Error(message), { code, statusCode, status:statusCode, pass:FILEOPS_QUEUE_CONTROL_PASS }, details);
    if (retryAfterSeconds > 0) error.retryAfterSeconds = retryAfterSeconds;
    return error;
  }

  function removeWaiter(waiter) {
    const index = mutationWaiters.indexOf(waiter);
    if (index >= 0) mutationWaiters.splice(index, 1);
    if (waiter.timer) clearTimeout(waiter.timer);
    waiter.timer = null;
    if (waiter.signal && waiter.abortHandler) waiter.signal.removeEventListener('abort', waiter.abortHandler);
    waiter.abortHandler = null;
  }

  function pumpMutationWaiters() {
    for (let index = 0; index < mutationWaiters.length;) {
      const waiter = mutationWaiters[index];
      if (waiter.signal?.aborted) {
        removeWaiter(waiter);
        rejectedAborted += 1;
        waiter.reject(createFileopsError('file mutation request was cancelled', 'FILEOPS_REQUEST_ABORTED', 499));
        continue;
      }
      const blockedByActive = [...activeMutations.values()].some(active => pathsConflict(waiter.paths, active.paths));
      const blockedByEarlier = mutationWaiters.slice(0, index).some(earlier => pathsConflict(waiter.paths, earlier.paths));
      if (blockedByActive || blockedByEarlier) { index += 1; continue; }
      removeWaiter(waiter);
      const startedAt = Date.now();
      const active = { paths:waiter.paths, label:waiter.label, startedAt, watchdogExceeded:false, watchdogTimer:null };
      active.watchdogTimer = setTimeout(() => {
        active.watchdogExceeded = true;
        watchdogWarnings += 1;
        if (logger && typeof logger.warn === 'function') logger.warn('file mutation exceeded watchdog', { label:waiter.label, ageMs:Date.now() - startedAt, pass:FILEOPS_QUEUE_CONTROL_PASS });
      }, watchdogMs);
      active.watchdogTimer.unref?.();
      activeMutations.set(waiter.id, active);
      maxConcurrentMutations = Math.max(maxConcurrentMutations, activeMutations.size);
      waiter.resolve(() => {
        const current = activeMutations.get(waiter.id);
        if (current?.watchdogTimer) clearTimeout(current.watchdogTimer);
        activeMutations.delete(waiter.id);
        pumpMutationWaiters();
      });
    }
  }

  function acquireMutationPaths(paths, label = 'mutation', signal = null) {
    const normalized = normalizeLockPaths(paths);
    const id = ++mutationSequence;
    return new Promise((resolve, reject) => {
      if (!normalized.length) return reject(new Error('Mutation lock path is required'));
      if (signal?.aborted) {
        rejectedAborted += 1;
        return reject(createFileopsError('file mutation request was cancelled', 'FILEOPS_REQUEST_ABORTED', 499));
      }
      if (mutationWaiters.length >= queueMax) {
        rejectedQueueFull += 1;
        return reject(createFileopsError('file mutation queue is full', 'FILEOPS_MUTATION_QUEUE_FULL', 503, 3));
      }
      const waiter = { id, paths:normalized, label, resolve, reject, queuedAt:Date.now(), signal, timer:null, abortHandler:null };
      waiter.timer = setTimeout(() => {
        if (!mutationWaiters.includes(waiter)) return;
        removeWaiter(waiter);
        rejectedWaitTimeout += 1;
        reject(createFileopsError('file mutation lock wait timed out', 'FILEOPS_MUTATION_WAIT_TIMEOUT', 503, 3));
        pumpMutationWaiters();
      }, waitTimeoutMs);
      waiter.timer.unref?.();
      if (signal) {
        waiter.abortHandler = () => {
          if (!mutationWaiters.includes(waiter)) return;
          removeWaiter(waiter);
          rejectedAborted += 1;
          reject(createFileopsError('file mutation request was cancelled', 'FILEOPS_REQUEST_ABORTED', 499));
          pumpMutationWaiters();
        };
        signal.addEventListener('abort', waiter.abortHandler, { once:true });
      }
      mutationWaiters.push(waiter);
      pumpMutationWaiters();
    });
  }

  function sameLockPaths(left = [], right = []) {
    const a = normalizeLockPaths(left);
    const b = normalizeLockPaths(right);
    return a.length === b.length && a.every((value, index) => value === b[index]);
  }

  async function runMutation(resolvePaths, operation, label = 'mutation', options = {}) {
    const signal = options && options.signal || null;
    pendingMutations += 1;
    let release = null;
    try {
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const plannedPaths = await resolvePaths();
        release = await acquireMutationPaths(plannedPaths, label, signal);
        let currentPaths;
        try {
          currentPaths = await resolvePaths();
        } catch (error) {
          release();
          release = null;
          throw error;
        }
        if (!sameLockPaths(plannedPaths, currentPaths)) {
          release();
          release = null;
          continue;
        }
        if (signal?.aborted) throw createFileopsError('file mutation request was cancelled', 'FILEOPS_REQUEST_ABORTED', 499);
        require('./file-operation-authority').assertFileOperationAuthority();
        return await operation();
      }
      const error = new Error('Mutation path changed repeatedly while waiting for a lock');
      error.code = 'FILEOPS_PATH_UNSTABLE';
      error.statusCode = 409;
      throw error;
    } finally {
      if (release) release();
      pendingMutations = Math.max(0, pendingMutations - 1);
      completedMutations += 1;
    }
  }


  function durableJournalError(phase, token, cause = null) {
    const operationApplied = phase === 'commit';
    return createFileopsError(
      operationApplied
        ? 'file operation completed but the library journal could not be committed'
        : 'file operation failed and the library journal could not be rolled back',
      operationApplied ? 'LIBRARY_MUTATION_COMMIT_PERSIST_FAILED' : 'LIBRARY_MUTATION_ABORT_PERSIST_FAILED',
      503,
      5,
      { pass:FILEOPS_DURABLE_JOURNAL_PASS, recoveryRequired:true, operationApplied, fileOperationApplied:operationApplied, mutationId:String(token?.id || ''), cause }
    );
  }

  function directoryDurabilityError(token, cause, directoryCount) {
    return createFileopsError(
      'file operation completed but affected directory metadata could not be made durable',
      'LIBRARY_MUTATION_DIRECTORY_FSYNC_FAILED',
      503,
      5,
      {
        pass:FILEOPS_DIRECTORY_DURABILITY_PASS,
        recoveryRequired:true,
        operationApplied:true,
        fileOperationApplied:true,
        mutationId:String(token?.id || ''),
        affectedDirectoryCount:directoryCount,
        cause
      }
    );
  }

  async function fsyncAffectedDirectories(options = {}, token = null) {
    const directories = normalizeLockPaths(options.affectedDirectories || []);
    try {
      for (const directory of directories) await directoryFsync(directory);
    } catch (error) {
      throw directoryDurabilityError(token, error, directories.length);
    }
    return { pass:FILEOPS_DIRECTORY_DURABILITY_PASS, directoryCount:directories.length };
  }

  async function performDurableFsMutation(options, operation) {
    const mutationOptions = options || {};
    const journalOptions = { ...mutationOptions };
    delete journalOptions.affectedDirectories;
    if (typeof beginLibraryMutation !== 'function' || typeof commitLibraryMutation !== 'function') {
      await operation();
      await fsyncAffectedDirectories(mutationOptions);
      return invalidateLibraryCache(journalOptions);
    }
    const token = await Promise.resolve(beginLibraryMutation(journalOptions));
    try {
      await operation();
    } catch (error) {
      if(error?.operationApplied)throw Object.assign(error,{recoveryRequired:true,mutationId:String(token?.id||'')});
      if (typeof abortLibraryMutation === 'function') {
        let aborted = false;
        try { aborted = await Promise.resolve(abortLibraryMutation(token)); } catch {}
        if (!aborted) throw durableJournalError('abort', token, error);
      }
      throw error;
    }
    // The pending tombstone is intentionally retained when a post-mutation
    // directory barrier fails. Committing it would report a non-durable
    // rename/removal as complete, while aborting it would hide applied I/O.
    await fsyncAffectedDirectories(mutationOptions, token);
    let committed;
    try { committed = await Promise.resolve(commitLibraryMutation(token)); }
    catch (error) { throw durableJournalError('commit', token, error); }
    if (!committed || committed.statePersisted === false) throw durableJournalError('commit', token);
    return committed;
  }

  async function readLibrary() {
    return readLibraryForRequest(libraryService);
  }

  async function findNovel(novelId) {
    if (typeof getNovelByIdCachedAsync === 'function') {
      const novel = await getNovelByIdCachedAsync(novelId);
      if (!novel) throw new Error('Novel not found');
      return novel;
    }
    const library = await readLibrary();
    const novel = typeof getNovelByIdCached === 'function'
      ? getNovelByIdCached(novelId, library)
      : library.find(n => n.id === novelId);
    if (!novel) throw new Error('Novel not found');
    return novel;
  }

  async function lstatOrNull(targetPath) {
    try { return await fs.promises.lstat(targetPath); }
    catch (error) {
      if (error && error.code === 'ENOENT') return null;
      throw error;
    }
  }

  function getLibraryRootPath() {
    return path.resolve(libraryService.libraryPath || libraryService.LIBRARY_PATH || safeJoinUnderLibrary(''));
  }

  const trashStore = createLibraryTrashStore({ libraryRoot:getLibraryRootPath(), trashPath, logger });

  function libraryRelativePath(targetPath) {
    return path.relative(getLibraryRootPath(), path.resolve(targetPath)).replace(/\\/g, '/');
  }

  function permissionFolderPathForStorageInfo(info) {
    if (!info || !info.absPath) return '';
    const relative = libraryRelativePath(info.absPath).replace(/\\/g, '/').replace(/^\.\/?/, '');
    if (!relative) return '';
    if (info.type === 'folder') return relative;
    const parent = path.posix.dirname(relative);
    return parent === '.' ? '' : parent;
  }

  async function getMutationPermissionPath(input = {}) {
    const type = String(input.type || '');
    const novel = await findNovel(input.novelId);
    if (type === 'novel') return permissionFolderPathForStorageInfo(getNovelStorageInfo(novel));
    if (type === 'episode') return permissionFolderPathForStorageInfo(getEpisodeStorageInfo(novel, input.episodeId));
    throw new Error('Invalid mutation permission target');
  }

  async function getRenamePermissionPaths(input = {}) {
    if(input.type==='folder'){const source=categoryPathToRelDir(input.categoryPath);return {source,target:path.posix.join(path.posix.dirname(source),sanitizeNodeName(input.newName))};}
    const novel=await findNovel(input.novelId);
    const info=input.type==='episode'?getEpisodeStorageInfo(novel,input.episodeId):getNovelStorageInfo(novel);
    const source=permissionFolderPathForStorageInfo(info);
    return {source,target:info.type==='folder'?path.posix.join(path.posix.dirname(source),normalizeTxtBaseName(input.title)):source};
  }

  function assertAuthorizedPermissionPath(info, authorizedPermissionPath) {
    if (typeof authorizedPermissionPath !== 'string') return;
    const expected = String(authorizedPermissionPath || '').replace(/\\/g, '/').replace(/^\.\/?/, '').replace(/\/+$/g, '');
    const actual = permissionFolderPathForStorageInfo(info);
    if (actual !== expected) {
      const error = Object.assign(new Error('file mutation authorization became stale'), {
        code:'FILEOPS_AUTHORIZATION_STALE',
        statusCode:409,
        expectedPermissionPath:expected,
        actualPermissionPath:actual
      });
      throw error;
    }
  }

  function isReservedTrashPath(targetPath) {
    const relative = libraryRelativePath(targetPath);
    return relative === LIBRARY_TRASH_DIRNAME || relative.startsWith(`${LIBRARY_TRASH_DIRNAME}/`) || within(trashStore.trashRoot,targetPath);
  }

  function assertNotReservedTrashPath(targetPath) {
    if (isReservedTrashPath(targetPath)) throw createTrashError('reserved trash path cannot be used by ordinary file operations', 'LIBRARY_TRASH_PATH_RESERVED', 409);
  }

  async function assertNoSymlinkSegments(targetPath, { allowMissingTail = false, boundaryRoot = getLibraryRootPath() } = {}) {
    const configuredRoot = boundaryRoot;
    const target = path.resolve(targetPath);
    const relative = path.relative(configuredRoot, target);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error('Invalid path');
    let root;
    try { root = await fs.promises.realpath(configuredRoot); }
    catch { throw new Error('Invalid library root'); }
    const rootStat = await lstatOrNull(root);
    if (!rootStat || !rootStat.isDirectory()) throw new Error('Invalid library root');
    let current = root;
    const parts = relative ? relative.split(path.sep).filter(Boolean) : [];
    for (let index = 0; index < parts.length; index += 1) {
      current = path.join(current, parts[index]);
      const stat = await lstatOrNull(current);
      if (!stat) {
        if (allowMissingTail) return true;
        throw new Error('Path not found');
      }
      if (stat.isSymbolicLink()) throw new Error('Invalid path');
      if (index < parts.length - 1 && !stat.isDirectory()) throw new Error('Invalid path');
    }
    return true;
  }

  async function ensureExists(targetPath) {
    assertNotReservedTrashPath(targetPath);
    await assertNoSymlinkSegments(targetPath);
    const stat = await lstatOrNull(targetPath);
    if (!stat) throw new Error('Path not found');
    if (stat.isSymbolicLink()) throw new Error('Invalid path');
    return stat;
  }

  async function ensureNotExists(targetPath) {
    assertNotReservedTrashPath(targetPath);
    await assertNoSymlinkSegments(path.dirname(targetPath));
    const stat = await lstatOrNull(targetPath);
    if (stat) throw new Error('Target already exists');
  }

  async function ensureDirExists(targetPath) {
    assertNotReservedTrashPath(targetPath);
    await assertNoSymlinkSegments(targetPath, { allowMissingTail:true });
    await fs.promises.mkdir(targetPath, { recursive: true });
    await assertNoSymlinkSegments(targetPath);
    const stat = await fs.promises.lstat(targetPath);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Invalid path');
  }

  async function assertStableParentDirectory(targetPath,boundaryRoot = getLibraryRootPath()) {
    const configuredRoot = boundaryRoot;
    const rootReal = await fs.promises.realpath(configuredRoot);
    const parentPath = path.dirname(path.resolve(targetPath));
    await assertNoSymlinkSegments(parentPath,{boundaryRoot});
    const parentReal = await fs.promises.realpath(parentPath);
    const relative = path.relative(rootReal, parentReal);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error('Invalid path');
    const openFlags = fs.constants.O_RDONLY | (fs.constants.O_DIRECTORY || 0) | (fs.constants.O_NOFOLLOW || 0);
    let handle = null;
    try {
      handle = await fs.promises.open(parentPath, openFlags);
      const [fdStat, pathStat] = await Promise.all([handle.stat(), fs.promises.lstat(parentPath)]);
      if (!pathStat.isDirectory() || pathStat.isSymbolicLink()) throw new Error('Invalid path');
      if (Number(fdStat.dev) !== Number(pathStat.dev) || Number(fdStat.ino) !== Number(pathStat.ino)) throw new Error('Path changed during mutation');
      const currentReal = await fs.promises.realpath(parentPath);
      if (currentReal !== parentReal) throw new Error('Path changed during mutation');
      return { parentPath, parentReal, dev:Number(fdStat.dev), ino:Number(fdStat.ino) };
    } finally {
      try { await handle?.close(); } catch {}
    }
  }

  async function revalidateMutationCommit({ sources = [], destinations = [], allowTrashSources = false, allowTrashDestinations = false } = {}) {
    require('./file-operation-authority').assertFileOperationAuthority();
    for (const source of sources) {
      if (!allowTrashSources) {assertNotReservedTrashPath(source);if(within(source,trashStore.trashRoot))throw createTrashError('a folder containing the configured trash cannot be changed','LIBRARY_TRASH_PATH_RESERVED',409);}
      const boundaryRoot=allowTrashSources&&within(trashStore.trashRoot,source)?trashStore.trashRoot:getLibraryRootPath();
      if(boundaryRoot===trashStore.trashRoot)await trashStore.validateManagedRoot();
      await assertNoSymlinkSegments(source,{boundaryRoot});
      await assertStableParentDirectory(source,boundaryRoot);
      const stat = await fs.promises.lstat(source);
      if (stat.isSymbolicLink()) throw new Error('Invalid path');
    }
    for (const destination of destinations) {
      if (!allowTrashDestinations) assertNotReservedTrashPath(destination);
      const boundaryRoot=allowTrashDestinations&&within(trashStore.trashRoot,destination)?trashStore.trashRoot:getLibraryRootPath();
      if(boundaryRoot===trashStore.trashRoot)await trashStore.validateManagedRoot();
      await assertNoSymlinkSegments(path.dirname(destination),{boundaryRoot});
      await assertStableParentDirectory(destination,boundaryRoot);
      const stat = await lstatOrNull(destination);
      if (stat && stat.isSymbolicLink()) throw new Error('Invalid path');
    }
    return { pass:FILEOPS_COMMIT_BOUNDARY_PASS };
  }

  async function cleanupEmptyParents(startDir) {
    const root = path.resolve(libraryService.libraryPath || libraryService.LIBRARY_PATH || safeJoinUnderLibrary(''));
    let cur = path.resolve(startDir);
    while (cur.startsWith(root + path.sep) && cur !== root) {
      try {
        const entries = await fs.promises.readdir(cur);
        if (entries.length > 0) break;
        await fs.promises.rmdir(cur);
        cur = path.dirname(cur);
      } catch (_error) {
        break;
      }
    }
  }

  async function ensureRestoreParentDirectory(targetDir) {
    const root = getLibraryRootPath();
    const target = path.resolve(targetDir);
    const relative = path.relative(root, target);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error('Invalid path');
    const missing = [];
    let current = target;
    while (current !== root) {
      const stat = await lstatOrNull(current);
      if (stat) {
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Invalid path');
        break;
      }
      missing.push(current);
      current = path.dirname(current);
    }
    await assertNoSymlinkSegments(current);
    const created = [];
    for (const dir of missing.reverse()) {
      await fs.promises.mkdir(dir, { recursive:false });
      await assertNoSymlinkSegments(dir);
      created.push(dir);
    }
    return created;
  }

  async function cleanupCreatedRestoreParents(created = []) {
    for (const dir of created.slice().reverse()) {
      try {
        const entries = await fs.promises.readdir(dir);
        if (entries.length) break;
        await fs.promises.rmdir(dir);
      } catch { break; }
    }
  }

  async function snapshotMetadataMoveFile(relativePath, novelId) {
    const absPath = safeJoinUnderLibrary(relativePath);
    const stat = await ensureExists(absPath);
    if (!stat.isFile() || !/\.(?:txt|epub)$/iu.test(absPath)) throw createFileopsError('Invalid source file','METADATA_MOVE_FILE_INVALID',400);
    return { relativePath:libraryRelativePath(absPath), novelId, permissionPath:libraryRelativePath(path.dirname(absPath)), dev:stat.dev, ino:stat.ino, size:stat.size, mtimeMs:stat.mtimeMs, ctimeMs:stat.ctimeMs };
  }

  function moveMetadataEpisodeFile(input) {
    const { source, targetCategoryPath = '', authorizedPermissionPath, signal } = input;
    const src = safeJoinUnderLibrary(source.relativePath);
    const parent = safeJoinUnderLibrary(targetCategoryPath ? categoryPathToRelDir(targetCategoryPath) : '');
    const dest = path.join(parent,path.basename(src));
    return runMutation(() => [src,parent,dest],async () => {
      assertAuthorizedPermissionPath({ absPath:src,type:'file' },authorizedPermissionPath);
      const fresh = await snapshotMetadataMoveFile(source.relativePath,source.novelId);
      for (const key of ['dev','ino','size','mtimeMs','ctimeMs']) if (fresh[key] !== source[key]) throw createFileopsError('Source file changed; review it again','METADATA_MOVE_SOURCE_CHANGED',409);
      if (src === dest) return { success:true,skipped:true };
      await ensureDirExists(parent);
      await ensureNotExists(dest);
      await revalidateMutationCommit({ sources:[src],destinations:[dest] });
      const final = await fs.promises.lstat(src);
      for (const key of ['dev','ino','size','mtimeMs','ctimeMs']) if (final[key] !== source[key]) throw createFileopsError('Source file changed; review it again','METADATA_MOVE_SOURCE_CHANGED',409);
      await performDurableFsMutation({ reason:'moveMetadataEpisodeFile',novelIds:[source.novelId],deferRefresh:true,affectedDirectories:[path.dirname(src),parent] },() => fs.promises.rename(src,dest));
      clearAllFileCache();
      notifyMutation('moveEpisode',{ novelId:source.novelId,movedTo:targetCategoryPath });
      return { success:true,novelId:source.novelId,movedTo:targetCategoryPath };
    },'moveMetadataEpisodeFile',{ signal });
  }

  async function listMoveFolders({ categoryPath = '', offset = 0, limit = 100, visible = () => true } = {}) {
    const dir = safeJoinUnderLibrary(categoryPath ? categoryPathToRelDir(categoryPath) : '');
    assertNotReservedTrashPath(dir);
    if (!(await ensureExists(dir)).isDirectory()) throw new Error('Invalid folder');
    const items = [];
    let index = 0, more = false;
    const handle = await fs.promises.opendir(dir);
    for await (const entry of handle) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const next = [categoryPath, entry.name].filter(Boolean).join(' > ');
      if (!visible(next)) continue;
      if (index++ < offset) continue;
      if (items.length >= limit) { more = true; break; }
      items.push({ name:entry.name, categoryPath:next });
    }
    return { items, nextOffset:more ? offset + items.length : null };
  }

  function createMoveFolder({ categoryPath = '', name, signal } = {}) {
    const safeName = sanitizeNodeName(name);
    if (typeof name !== 'string' || name.length > 120) throw createFileopsError('Invalid folder name', 'INVALID_FOLDER_NAME', 400);
    if (!safeName || safeName !== name || safeName.startsWith('.') || /[>\\/]/u.test(name)) throw createFileopsError('Invalid folder name', 'INVALID_FOLDER_NAME', 400);
    const parent = safeJoinUnderLibrary(categoryPath ? categoryPathToRelDir(categoryPath) : '');
    const target = path.join(parent, safeName);
    return runMutation(() => [parent, target], async () => {
      if (!(await ensureExists(parent)).isDirectory()) throw new Error('Invalid folder');
      await ensureNotExists(target);
      await revalidateMutationCommit({ sources:[parent], destinations:[target] });
      await performDurableFsMutation({ reason:'createFolder', categoryPaths:[categoryPath], affectedDirectories:[parent] }, () => fs.promises.mkdir(target, { recursive:false }));
      notifyMutation('createFolder', { categoryPath, name:safeName });
      return { categoryPath:[categoryPath, safeName].filter(Boolean).join(' > ') };
    }, 'createFolder', { signal });
  }

  function renameFolder(input) {
    return runMutation(async () => {
      const { categoryPath, newName } = input || {};
      const safeName = sanitizeNodeName(newName);
      if (!categoryPath || !safeName) throw new Error('Invalid request');
      const oldAbsDir = safeJoinUnderLibrary(categoryPathToRelDir(categoryPath));
      return [oldAbsDir, path.join(path.dirname(oldAbsDir), safeName)];
    }, async () => {
      const { categoryPath, newName } = input || {};
      const safeName = sanitizeNodeName(newName);
      if (!categoryPath || !safeName) throw new Error('Invalid request');
      const oldRelDir = categoryPathToRelDir(categoryPath);
      const oldAbsDir = safeJoinUnderLibrary(oldRelDir);
      const newAbsDir = path.join(path.dirname(oldAbsDir), safeName);
      await ensureExists(oldAbsDir);
      await ensureNotExists(newAbsDir);
      await revalidateMutationCommit({ sources:[oldAbsDir], destinations:[newAbsDir] });
      await input?.authorize?.();
      await performDurableFsMutation({
        reason:'renameFolder',
        categoryPaths:[categoryPath],
        affectedDirectories:[path.dirname(oldAbsDir), path.dirname(newAbsDir)]
      }, () => fs.promises.rename(oldAbsDir, newAbsDir));
      clearAllFileCache();
      notifyMutation('renameFolder', { oldPath: categoryPath, newName: safeName });
      return { success: true, oldPath: categoryPath, newName: safeName, pass:FILEOPS_ASYNC_IO_PASS };
    }, 'renameFolder', { signal:input && input.signal });
  }

  function renameNovel(input) {
    return runMutation(async () => {
      const { novelId, title } = input || {};
      const novel = await findNovel(novelId);
      const info = getNovelStorageInfo(novel);
      const nextTitle = normalizeTxtBaseName(title);
      if (!nextTitle) throw new Error('Invalid title');
      const dest = info.type === 'folder' ? path.join(path.dirname(info.absPath), nextTitle) : path.join(path.dirname(info.absPath), nextTitle + bookSuffix(info.name));
      return [info.absPath, dest];
    }, async () => {
      const { novelId, title } = input || {};
      const novel = await findNovel(novelId);
      const info = getNovelStorageInfo(novel);
      const nextTitle = normalizeTxtBaseName(title);
      if (!nextTitle) throw new Error('Invalid title');
      const destAbsPath = info.type === 'folder'
        ? path.join(path.dirname(info.absPath), nextTitle)
        : path.join(path.dirname(info.absPath), nextTitle + bookSuffix(info.name));
      if (path.resolve(destAbsPath) === path.resolve(info.absPath)) {
        return { success: true, skipped: true, type: 'novel', novelId: novel.id, oldTitle: novel.title, newTitle: nextTitle, pass:FILEOPS_ASYNC_IO_PASS };
      }
      await ensureExists(info.absPath);
      await ensureNotExists(destAbsPath);
      clearNovelCachesByInfo(info);
      await revalidateMutationCommit({ sources:[info.absPath], destinations:[destAbsPath] });
      await input?.authorize?.();
      await performDurableFsMutation({
        reason:'renameNovel',
        novelIds:[novel.id],
        affectedDirectories:[path.dirname(info.absPath), path.dirname(destAbsPath)]
      }, () => fs.promises.rename(info.absPath, destAbsPath));
      clearAllFileCache();
      notifyMutation('renameNovel', { novelId: novel.id, oldTitle: novel.title, newTitle: nextTitle });
      return { success: true, type: 'novel', novelId: novel.id, oldTitle: novel.title, newTitle: nextTitle, pass:FILEOPS_ASYNC_IO_PASS };
    }, 'renameNovel', { signal:input && input.signal });
  }

  function deleteNovel(input) {
    return runMutation(async () => {
      const novel = await findNovel(input && input.novelId);
      const info = getNovelStorageInfo(novel);
      assertAuthorizedPermissionPath(info, input && input.authorizedPermissionPath);
      return [info.absPath, ...(Array.isArray(input?.protectedPaths) ? input.protectedPaths : [])];
    }, async () => {
      const { novelId } = input || {};
      const novel = await findNovel(novelId);
      const info = getNovelStorageInfo(novel);
      assertAuthorizedPermissionPath(info, input && input.authorizedPermissionPath);
      const parentDir = path.dirname(info.absPath);
      await ensureExists(info.absPath);
      clearNovelCachesByInfo(info);
      await revalidateMutationCommit({ sources:[info.absPath] });
      const prepared = await trashStore.prepareEntry({
        type:info.type === 'folder' ? 'novel-folder' : 'novel-file',
        title:novel.title,
        novelId:novel.id,
        sourceName:path.basename(info.absPath),
        originalRelativePath:libraryRelativePath(info.absPath),
        originalCategoryPath:novel.categoryPath || '',
        permissionPath:permissionFolderPathForStorageInfo(info)
      });
      try {
        await revalidateMutationCommit({ sources:[info.absPath], destinations:[prepared.payloadPath], allowTrashDestinations:true });
        await performDurableFsMutation({
          reason:'trashNovel',
          novelIds:[novel.id],
          deferRefresh:input && input.deferCatalogRefresh === true,
          affectedDirectories:[parentDir, prepared.entryDir]
        }, async () => {
          if (typeof input?.validateBeforeTrash === 'function') await input.validateBeforeTrash(novel, info);
          return transferTrashPayload(info.absPath,prepared.payloadPath,{signal:input?.signal,validate:()=>revalidateMutationCommit({sources:[info.absPath],destinations:[prepared.payloadPath],allowTrashDestinations:true})});
        });
      } catch (error) {
        if(error?.operationApplied)await trashStore.commitEntry(prepared.id).catch(()=>{});
        else await trashStore.cleanupPreparedIfPayloadMissing(prepared.id).catch(() => {});
        throw error;
      }
      try {
        await trashStore.commitEntry(prepared.id);
      } catch (error) {
        if (logger && typeof logger.warn === 'function') logger.warn('trash index commit failed; lazy rebuild scheduled', error && error.message || error);
      }
      await cleanupEmptyParents(parentDir);
      clearAllFileCache();
      notifyMutation('trashNovel', { novelId: novel.id, title: novel.title, path: info.absPath, trashId:prepared.id });
      return { success:true, type:'novel', novelId:novel.id, trashed:true, trashId:prepared.id, deleted:novel.title, originalRelativePath:prepared.originalRelativePath, pass:LIBRARY_TRASH_PASS };
    }, 'deleteNovel', { signal:input && input.signal });
  }

  function moveNovel(input) {
    return runMutation(async () => {
      const { novelId, targetCategoryPath = '' } = input || {};
      const novel = await findNovel(novelId);
      const info = getNovelStorageInfo(novel);
      assertAuthorizedPermissionPath(info, input && input.authorizedPermissionPath);
      const targetAbsDir = safeJoinUnderLibrary(targetCategoryPath ? categoryPathToRelDir(targetCategoryPath) : '');
      return [info.absPath, targetAbsDir, path.join(targetAbsDir, info.name)];
    }, async () => {
      const { novelId, targetCategoryPath = '' } = input || {};
      const novel = await findNovel(novelId);
      const info = getNovelStorageInfo(novel);
      assertAuthorizedPermissionPath(info, input && input.authorizedPermissionPath);
      const targetRelDir = targetCategoryPath ? categoryPathToRelDir(targetCategoryPath) : '';
      const targetAbsDir = safeJoinUnderLibrary(targetRelDir);
      await ensureExists(info.absPath);
      await ensureDirExists(targetAbsDir);
      const destAbsPath = path.join(targetAbsDir, info.name);
      if (path.resolve(destAbsPath) === path.resolve(info.absPath)) return { success: true, skipped: true, pass:FILEOPS_ASYNC_IO_PASS };
      if (info.type === 'folder' && isSubPath(info.absPath, targetAbsDir)) throw new Error('Invalid path');
      await ensureNotExists(destAbsPath);
      clearNovelCachesByInfo(info);
      await revalidateMutationCommit({ sources:[info.absPath], destinations:[destAbsPath] });
      await performDurableFsMutation({
        reason:'moveNovel',
        novelIds:[novel.id],
        deferRefresh:input && input.deferCatalogRefresh === true,
        affectedDirectories:[path.dirname(info.absPath), path.dirname(destAbsPath)]
      }, () => fs.promises.rename(info.absPath, destAbsPath));
      clearAllFileCache();
      notifyMutation('moveNovel', { novelId: novel.id, movedTo: targetCategoryPath || '' });
      return { success: true, type: 'novel', novelId: novel.id, movedTo: targetCategoryPath || '', pass:FILEOPS_ASYNC_IO_PASS };
    }, 'moveNovel', { signal:input && input.signal });
  }

  function moveEpisode(input) {
    return runMutation(async () => {
      const { novelId, episodeId, targetCategoryPath = '' } = input || {};
      const novel = await findNovel(novelId);
      const info = getEpisodeStorageInfo(novel, episodeId);
      assertAuthorizedPermissionPath(info, input && input.authorizedPermissionPath);
      const targetAbsDir = safeJoinUnderLibrary(targetCategoryPath ? categoryPathToRelDir(targetCategoryPath) : '');
      return [info.absPath, targetAbsDir, path.join(targetAbsDir, info.name)];
    }, async () => {
      const { novelId, episodeId, targetCategoryPath = '' } = input || {};
      const novel = await findNovel(novelId);
      const info = getEpisodeStorageInfo(novel, episodeId);
      assertAuthorizedPermissionPath(info, input && input.authorizedPermissionPath);
      const targetRelDir = targetCategoryPath ? categoryPathToRelDir(targetCategoryPath) : '';
      const targetAbsDir = safeJoinUnderLibrary(targetRelDir);
      await ensureExists(info.absPath);
      await ensureDirExists(targetAbsDir);
      const destAbsPath = path.join(targetAbsDir, info.name);
      if (path.resolve(destAbsPath) === path.resolve(info.absPath)) return { success: true, skipped: true, pass:FILEOPS_ASYNC_IO_PASS };
      await ensureNotExists(destAbsPath);
      clearNovelCachesByInfo(info);
      await revalidateMutationCommit({ sources:[info.absPath], destinations:[destAbsPath] });
      await performDurableFsMutation({
        reason:'moveEpisode',
        novelIds:[novel.id],
        affectedDirectories:[path.dirname(info.absPath), path.dirname(destAbsPath)]
      }, () => fs.promises.rename(info.absPath, destAbsPath));
      await cleanupEmptyParents(path.dirname(info.absPath));
      clearAllFileCache();
      notifyMutation('moveEpisode', { novelId: novel.id, episodeId, movedTo: targetCategoryPath || '' });
      return { success: true, type: 'episode', novelId: novel.id, episodeId, movedTo: targetCategoryPath || '', pass:FILEOPS_ASYNC_IO_PASS };
    }, 'moveEpisode', { signal:input && input.signal });
  }

  function moveFolder(input) {
    return runMutation(async () => {
      const { categoryPath, targetCategoryPath = '' } = input || {};
      if (!categoryPath) throw new Error('Invalid request');
      const srcAbsDir = safeJoinUnderLibrary(categoryPathToRelDir(categoryPath));
      const targetAbsDir = safeJoinUnderLibrary(targetCategoryPath ? categoryPathToRelDir(targetCategoryPath) : '');
      return [srcAbsDir, targetAbsDir, path.join(targetAbsDir, path.basename(srcAbsDir))];
    }, async () => {
      const { categoryPath, targetCategoryPath = '' } = input || {};
      if (!categoryPath) throw new Error('Invalid request');
      const srcRelDir = categoryPathToRelDir(categoryPath);
      const srcAbsDir = safeJoinUnderLibrary(srcRelDir);
      const targetRelDir = targetCategoryPath ? categoryPathToRelDir(targetCategoryPath) : '';
      const targetAbsDir = safeJoinUnderLibrary(targetRelDir);
      await ensureExists(srcAbsDir);
      await ensureDirExists(targetAbsDir);
      if (isSubPath(srcAbsDir, targetAbsDir)) throw new Error('Invalid path');
      const destAbsDir = path.join(targetAbsDir, path.basename(srcAbsDir));
      if (path.resolve(destAbsDir) === path.resolve(srcAbsDir)) return { success: true, skipped: true, pass:FILEOPS_ASYNC_IO_PASS };
      await ensureNotExists(destAbsDir);
      await revalidateMutationCommit({ sources:[srcAbsDir], destinations:[destAbsDir] });
      // A full recursive scan here was redundant because every file cache is
      // cleared immediately after the mutation. Avoid walking large SMB trees.
      await performDurableFsMutation({
        reason:'moveFolder',
        categoryPaths:[categoryPath],
        affectedDirectories:[path.dirname(srcAbsDir), path.dirname(destAbsDir)]
      }, () => fs.promises.rename(srcAbsDir, destAbsDir));
      clearAllFileCache();
      notifyMutation('moveFolder', { movedFolder: categoryPath, movedTo: targetCategoryPath || '' });
      return { success: true, type: 'folder', movedFolder: categoryPath, movedTo: targetCategoryPath || '', pass:FILEOPS_ASYNC_IO_PASS };
    }, 'moveFolder', { signal:input && input.signal });
  }

  function renameEpisode(input) {
    return runMutation(async () => {
      const { novelId, episodeId, title } = input || {};
      const novel = await findNovel(novelId);
      const episode = (novel.episodes || []).find(item => item.id === episodeId);
      if (!episode) throw new Error('Path not found');
      const nextTitle = normalizeTxtBaseName(title);
      if (!nextTitle) throw new Error('Invalid title');
      const oldAbs = safeJoinUnderLibrary(episode.path);
      return [oldAbs, path.join(path.dirname(oldAbs), nextTitle + '.txt')];
    }, async () => {
      const { novelId, episodeId, title } = input || {};
      const novel = await findNovel(novelId);
      const episode = (novel.episodes || []).find(e => e.id === episodeId);
      if (!episode) throw new Error('Path not found');
      const nextTitle = normalizeTxtBaseName(title);
      if (!nextTitle) throw new Error('Invalid title');
      const oldAbs = safeJoinUnderLibrary(episode.path);
      const newAbs = path.join(path.dirname(oldAbs), nextTitle + '.txt');
      await ensureExists(oldAbs);
      await ensureNotExists(newAbs);
      await revalidateMutationCommit({ sources:[oldAbs], destinations:[newAbs] });
      await input?.authorize?.();
      await performDurableFsMutation({
        reason:'renameEpisode',
        novelIds:[novel.id],
        affectedDirectories:[path.dirname(oldAbs), path.dirname(newAbs)]
      }, () => fs.promises.rename(oldAbs, newAbs));
      clearFileCachePath(oldAbs);
      clearFileCachePath(newAbs);
      notifyMutation('renameEpisode', { novelId: novel.id, episodeId, oldPath: oldAbs, newPath: newAbs });
      return { success: true, type: 'episode', novelId: novel.id, episodeId, oldTitle: episode.title, newTitle: nextTitle, pass:FILEOPS_ASYNC_IO_PASS };
    }, 'renameEpisode', { signal:input && input.signal });
  }

  function deleteEpisode(input) {
    return runMutation(async () => {
      const { novelId, episodeId } = input || {};
      const novel = await findNovel(novelId);
      const info = getEpisodeStorageInfo(novel, episodeId);
      assertAuthorizedPermissionPath(info, input && input.authorizedPermissionPath);
      return [info.absPath];
    }, async () => {
      const { novelId, episodeId } = input || {};
      const novel = await findNovel(novelId);
      const episode = (novel.episodes || []).find(e => e.id === episodeId);
      if (!episode) throw new Error('Path not found');
      const info = getEpisodeStorageInfo(novel, episodeId);
      assertAuthorizedPermissionPath(info, input && input.authorizedPermissionPath);
      const abs = info.absPath;
      const parentDir = path.dirname(abs);
      await ensureExists(abs);
      await revalidateMutationCommit({ sources:[abs] });
      const prepared = await trashStore.prepareEntry({
        type:'episode-file',
        title:episode.title,
        novelId:novel.id,
        episodeId,
        sourceName:path.basename(abs),
        originalRelativePath:libraryRelativePath(abs),
        originalCategoryPath:novel.categoryPath || '',
        permissionPath:permissionFolderPathForStorageInfo(info)
      });
      try {
        await revalidateMutationCommit({ sources:[abs], destinations:[prepared.payloadPath], allowTrashDestinations:true });
        await performDurableFsMutation({
          reason:'trashEpisode',
          novelIds:[novel.id],
          affectedDirectories:[parentDir, prepared.entryDir]
        }, () => transferTrashPayload(abs,prepared.payloadPath,{signal:input?.signal,validate:()=>revalidateMutationCommit({sources:[abs],destinations:[prepared.payloadPath],allowTrashDestinations:true})}));
      } catch (error) {
        if(error?.operationApplied)await trashStore.commitEntry(prepared.id).catch(()=>{});
        else await trashStore.cleanupPreparedIfPayloadMissing(prepared.id).catch(() => {});
        throw error;
      }
      try {
        await trashStore.commitEntry(prepared.id);
      } catch (error) {
        if (logger && typeof logger.warn === 'function') logger.warn('trash index commit failed; lazy rebuild scheduled', error && error.message || error);
      }
      await cleanupEmptyParents(parentDir);
      clearFileCachePath(abs);
      notifyMutation('trashEpisode', { novelId:novel.id, episodeId, path:abs, trashId:prepared.id });
      return { success:true, type:'episode', novelId:novel.id, episodeId, trashed:true, trashId:prepared.id, deleted:episode.title, originalRelativePath:prepared.originalRelativePath, pass:LIBRARY_TRASH_PASS };
    }, 'deleteEpisode', { signal:input && input.signal });
  }

  function deleteFolder(input) {
    return runMutation(async () => {
      const { categoryPath } = input || {};
      if (!categoryPath) throw new Error('Invalid request');
      return [safeJoinUnderLibrary(categoryPathToRelDir(categoryPath))];
    }, async () => {
      const { categoryPath } = input || {};
      if (!categoryPath) throw new Error('Invalid request');
      const relDir = categoryPathToRelDir(categoryPath);
      const absDir = safeJoinUnderLibrary(relDir);
      const parentDir = path.dirname(absDir);
      await ensureExists(absDir);
      await revalidateMutationCommit({ sources:[absDir] });
      const prepared = await trashStore.prepareEntry({
        type:'folder',
        title:path.basename(absDir),
        sourceName:path.basename(absDir),
        originalRelativePath:libraryRelativePath(absDir),
        originalCategoryPath:categoryPath,
        permissionPath:categoryPath
      });
      try {
        await revalidateMutationCommit({ sources:[absDir], destinations:[prepared.payloadPath], allowTrashDestinations:true });
        await performDurableFsMutation({
          reason:'trashFolder',
          categoryPaths:[categoryPath],
          affectedDirectories:[parentDir, prepared.entryDir]
        }, () => transferTrashPayload(absDir,prepared.payloadPath,{signal:input?.signal,validate:()=>revalidateMutationCommit({sources:[absDir],destinations:[prepared.payloadPath],allowTrashDestinations:true})}));
      } catch (error) {
        if(error?.operationApplied)await trashStore.commitEntry(prepared.id).catch(()=>{});
        else await trashStore.cleanupPreparedIfPayloadMissing(prepared.id).catch(() => {});
        throw error;
      }
      try {
        await trashStore.commitEntry(prepared.id);
      } catch (error) {
        if (logger && typeof logger.warn === 'function') logger.warn('trash index commit failed; lazy rebuild scheduled', error && error.message || error);
      }
      await cleanupEmptyParents(parentDir);
      clearAllFileCache();
      notifyMutation('trashFolder', { deleted:categoryPath, trashId:prepared.id });
      return { success:true, type:'folder', trashed:true, trashId:prepared.id, deleted:categoryPath, originalRelativePath:prepared.originalRelativePath, pass:LIBRARY_TRASH_PASS };
    }, 'deleteFolder', { signal:input && input.signal });
  }

  async function listTrashEntries() {
    return { success:true, items:await trashStore.listEntries(), pass:LIBRARY_TRASH_PASS };
  }

  async function getTrashRevision() {
    return typeof trashStore.getRevision === 'function'
      ? trashStore.getRevision()
      : { revision:0, count:0, pass:LIBRARY_TRASH_PASS };
  }

  async function getTrashEntriesByIds(trashIds = []) {
    return { success:true, items:await trashStore.getEntriesByIds(trashIds), pass:LIBRARY_TRASH_PASS };
  }

  async function getTrashUsage(trashIds = [], options = {}) {
    const usage = await trashStore.getUsage(trashIds, options);
    return { success:true, ...usage, pass:LIBRARY_TRASH_USAGE_PASS };
  }

  function flushDeferredCatalogRefresh(reason = 'bulk-fileops') {
    return typeof flushDeferredMutationInvalidation === 'function'
      ? flushDeferredMutationInvalidation(reason)
      : false;
  }

  function restoreTrashEntry(input) {
    const trashId = input && input.trashId;
    return runMutation(async () => {
      const item = await trashStore.readEntry(trashId);
      const destination = safeJoinUnderLibrary(item.originalRelativePath);
      assertNotReservedTrashPath(destination);
      return [item.payloadPath, destination, item.entryDir];
    }, async () => {
      const item = await trashStore.readEntry(trashId);
      if (!item.payloadExists) throw createTrashError('trash payload is missing', 'LIBRARY_TRASH_PAYLOAD_MISSING', 409);
      const destination = safeJoinUnderLibrary(item.originalRelativePath);
      assertNotReservedTrashPath(destination);
      let existing;
      try { existing = await lstatOrNull(destination); }
      catch (error) {
        if (error?.code === 'ENOTDIR') {
          throw createTrashError('a parent path required for restore is occupied by a non-directory entry', 'LIBRARY_TRASH_RESTORE_PARENT_CONFLICT', 409, {
            conflictRelativePath:item.originalRelativePath,
            conflictKind:'parent',
            conflictAt:'parent'
          });
        }
        throw error;
      }
      if (existing) {
        const conflictKind = existing.isDirectory() ? 'directory' : (existing.isFile() ? 'file' : (existing.isSymbolicLink() ? 'symlink' : 'other'));
        throw createTrashError('original path is already occupied', 'LIBRARY_TRASH_RESTORE_CONFLICT', 409, {
          conflictRelativePath:item.originalRelativePath,
          conflictKind,
          conflictAt:'destination'
        });
      }
      const destinationParent = path.dirname(destination);
      let createdParents;
      try {
        createdParents = await ensureRestoreParentDirectory(destinationParent);
      } catch (error) {
        if (error?.message === 'Invalid path') {
          throw createTrashError('a parent path required for restore is occupied by a non-directory entry', 'LIBRARY_TRASH_RESTORE_PARENT_CONFLICT', 409, {
            conflictRelativePath:item.originalRelativePath,
            conflictKind:'parent',
            conflictAt:'parent'
          });
        }
        throw error;
      }
      try {
        await revalidateMutationCommit({ sources:[item.payloadPath], destinations:[destination], allowTrashSources:true });
        await performDurableFsMutation({
          reason:'restoreTrashEntry',
          novelIds:item.novelId ? [item.novelId] : [],
          categoryPaths:item.originalCategoryPath ? [item.originalCategoryPath] : [],
          deferRefresh:input && input.deferCatalogRefresh === true,
          affectedDirectories:[item.entryDir, destinationParent]
        }, () => transferTrashPayload(item.payloadPath,destination,{signal:input?.signal,validate:()=>revalidateMutationCommit({sources:[item.payloadPath],destinations:[destination],allowTrashSources:true})}));
      } catch (error) {
        if (!error?.operationApplied) await cleanupCreatedRestoreParents(createdParents);
        throw error;
      }
      let cleanupPending = false;
      try { await trashStore.cleanupEntry(item.id); } catch { cleanupPending = true; }
      clearAllFileCache();
      notifyMutation('restoreTrashEntry', { trashId:item.id, originalRelativePath:item.originalRelativePath, novelId:item.novelId || null, episodeId:item.episodeId || null });
      return { success:true, restored:true, trashId:item.id, type:item.type, title:item.title, originalRelativePath:item.originalRelativePath, cleanupPending, pass:LIBRARY_TRASH_PASS };
    }, 'restoreTrashEntry', { signal:input && input.signal });
  }

  function permanentlyDeleteTrashEntry(input) {
    const trashId = input && input.trashId;
    return runMutation(async () => {
      const item = await trashStore.readEntry(trashId);
      return [item.entryDir, item.payloadPath];
    }, async () => {
      const item = await trashStore.readEntry(trashId);
      if (!item.payloadExists) throw createTrashError('trash payload is missing', 'LIBRARY_TRASH_PAYLOAD_MISSING', 409);
      await revalidateMutationCommit({ sources:[item.payloadPath], allowTrashSources:true });
      const verified = await trashStore.readEntry(trashId);
      if (!verified.payloadExists
        || verified.payloadPath !== item.payloadPath
        || verified.entryDir !== item.entryDir
        || Number(verified.payloadDev) !== Number(item.payloadDev)
        || Number(verified.payloadIno) !== Number(item.payloadIno)
        || Number(verified.payloadSizeBytes) !== Number(item.payloadSizeBytes)
        || Number(verified.payloadMtimeMs) !== Number(item.payloadMtimeMs)) {
        throw createTrashError('trash payload changed during permanent deletion', 'LIBRARY_TRASH_SOURCE_CHANGED', 409);
      }
      await performDurableFsMutation({
        reason:'permanentlyDeleteTrashEntry',
        novelIds:item.novelId ? [item.novelId] : [],
        categoryPaths:item.originalCategoryPath ? [item.originalCategoryPath] : [],
        affectedDirectories:[trashStore.itemsDir]
      }, () => trashStore.cleanupEntry(item.id));
      clearAllFileCache();
      notifyMutation('permanentlyDeleteTrashEntry', { trashId:item.id, originalRelativePath:item.originalRelativePath, novelId:item.novelId || null, episodeId:item.episodeId || null });
      return {
        success:true,
        permanentlyDeleted:true,
        trashId:item.id,
        type:item.type,
        title:item.title,
        originalRelativePath:item.originalRelativePath,
        pass:LIBRARY_TRASH_PERMANENT_DELETE_PASS
      };
    }, 'permanentlyDeleteTrashEntry', { signal:input && input.signal });
  }

  function getStatus() {
    return {
      asyncIoPass:FILEOPS_ASYNC_IO_PASS,
      serializationPass:FILEOPS_MUTATION_SERIALIZATION_PASS,
      commitBoundaryPass:FILEOPS_COMMIT_BOUNDARY_PASS,
      queueControlPass:FILEOPS_QUEUE_CONTROL_PASS,
      durableJournalPass:FILEOPS_DURABLE_JOURNAL_PASS,
      directoryDurabilityPass:FILEOPS_DIRECTORY_DURABILITY_PASS,
      queueMax,
      waitTimeoutMs,
      watchdogMs,
      rejectedQueueFull,
      rejectedWaitTimeout,
      rejectedAborted,
      watchdogWarnings,
      pendingMutations,
      completedMutations,
      activeMutations:activeMutations.size,
      waitingMutations:mutationWaiters.length,
      maxConcurrentMutations,
      active:[...activeMutations.values()].map(item => ({ label:item.label, paths:item.paths.map(value => path.relative(getLibraryRootPath(), value)), ageMs:Math.max(0, Date.now() - item.startedAt), watchdogExceeded:item.watchdogExceeded === true }))
    };
  }

  return {
    snapshotMetadataMoveFile,
    moveMetadataEpisodeFile,
    listMoveFolders,
    createMoveFolder,
    renameFolder,
    renameNovel,
    deleteNovel,
    moveNovel,
    moveEpisode,
    moveFolder,
    renameEpisode,
    deleteEpisode,
    deleteFolder,
    listTrashEntries,
    getTrashRevision,
    getTrashEntriesByIds,
    getTrashUsage,
    flushDeferredCatalogRefresh,
    restoreTrashEntry,
    permanentlyDeleteTrashEntry,
    closeTrashIndex:() => trashStore.flushIndex(),
    getMutationPermissionPath,
    getRenamePermissionPaths,
    getStatus,
    sendFsError,
    asyncIoPass:FILEOPS_ASYNC_IO_PASS,
    serializationPass:FILEOPS_MUTATION_SERIALIZATION_PASS,
    commitBoundaryPass:FILEOPS_COMMIT_BOUNDARY_PASS,
    queueControlPass:FILEOPS_QUEUE_CONTROL_PASS,
    durableJournalPass:FILEOPS_DURABLE_JOURNAL_PASS,
    directoryDurabilityPass:FILEOPS_DIRECTORY_DURABILITY_PASS,
    assertNoSymlinkSegments,
    revalidateMutationCommit
  };
}

module.exports = {
  FILEOPS_ASYNC_IO_PASS,
  FILEOPS_MUTATION_SERIALIZATION_PASS,
  FILEOPS_COMMIT_BOUNDARY_PASS,
  FILEOPS_QUEUE_CONTROL_PASS,
  FILEOPS_DURABLE_JOURNAL_PASS,
  FILEOPS_DIRECTORY_DURABILITY_PASS,
  LIBRARY_TRASH_PERMANENT_DELETE_PASS,
  createFileopsService
};
