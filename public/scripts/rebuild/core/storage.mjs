import { safeJsonParse } from './utils.mjs';

const PREFIX = 'txt-reader.rebuild.';
const SCOPED_PREFIX = `${PREFIX}scope.`;
const MIGRATION_MARKER_PREFIX = `${PREFIX}scopeMigration.v613.`;
let activeScope = 'anonymous';
let scopeRevision = 0;

function normalizeScope(value) {
  const text = String(value || 'anonymous').trim().normalize('NFC');
  const cleaned = text.replace(/[^a-zA-Z0-9._@-]/g, '_').slice(0, 160);
  return cleaned || 'anonymous';
}

export function setStorageScope(userId, options = {}) {
  const next = options.localDevice === true ? '!device-local-library-v1!' : normalizeScope(userId);
  if (next !== activeScope) scopeRevision += 1;
  activeScope = next;
  return activeScope;
}

export function getStorageScope() {
  return activeScope;
}

export function getStorageScopeRevision() {
  return scopeRevision;
}

export function getScopedStorageKey(key, scope = activeScope) {
  return `${SCOPED_PREFIX}${scope==='!device-local-library-v1!'?scope:normalizeScope(scope)}.${String(key || '')}`;
}

export function loadLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(getScopedStorageKey(key));
    return raw == null ? fallback : safeJsonParse(raw, fallback);
  } catch {
    return fallback;
  }
}

export function saveLocal(key, value) {
  try {
    localStorage.setItem(getScopedStorageKey(key), JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function saveLocalIfChanged(key, value) {
  try {
    const storageKey = getScopedStorageKey(key);
    const serialized = JSON.stringify(value);
    if (localStorage.getItem(storageKey) === serialized) return false;
    localStorage.setItem(storageKey, serialized);
    return true;
  } catch {
    return false;
  }
}

export function saveLocalSerialized(key, serializedValue) {
  try {
    localStorage.setItem(getScopedStorageKey(key), String(serializedValue));
    return true;
  } catch {
    return false;
  }
}

export function removeLocal(key) {
  try { localStorage.removeItem(getScopedStorageKey(key)); } catch {}
}

export function loadLegacy(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : safeJsonParse(raw, fallback);
  } catch {
    return fallback;
  }
}

export function purgeUnscopedUserStorage(userId) {
  const scope = normalizeScope(userId);
  if (scope === 'anonymous') return { removed:0, skipped:true, scope };
  const marker = `${MIGRATION_MARKER_PREFIX}${scope}`;
  try {
    if (localStorage.getItem(marker) === '1') return { removed:0, skipped:true, scope };
    const preserve = new Set([
      `${PREFIX}deviceId`,
      `${PREFIX}deviceName`,
      marker
    ]);
    const removals = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key || !key.startsWith(PREFIX) || key.startsWith(SCOPED_PREFIX) || preserve.has(key) || key.startsWith(MIGRATION_MARKER_PREFIX)) continue;
      removals.push(key);
    }
    removals.forEach(key => localStorage.removeItem(key));
    localStorage.setItem(marker, '1');
    return { removed:removals.length, skipped:false, scope };
  } catch (error) {
    return { removed:0, skipped:false, scope, error:error?.message || String(error) };
  }
}

export function clearCurrentStorageScope({ preservePrefs = false } = {}) {
  const prefix = `${SCOPED_PREFIX}${normalizeScope(activeScope)}.`;
  const removed = [];
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key || !key.startsWith(prefix)) continue;
      if (preservePrefs && key === `${prefix}prefs`) continue;
      removed.push(key);
    }
    removed.forEach(key => localStorage.removeItem(key));
  } catch {}
  return removed.length;
}


const RECENT_PROGRESS_SNAPSHOT_KEY = 'progressRecentSnapshot';
function valid(snapshot) {
  return snapshot && typeof snapshot.novelId === 'string' && snapshot.novelId.length > 0 && Number.isFinite(Number(snapshot.ts)) && Number(snapshot.ts) > 0;
}

// Keep the last position durable before fetching the lazy IndexedDB persistence module.
export function saveRecentProgressSnapshot(snapshot) {
  try {
    if (snapshot == null) { removeLocal(RECENT_PROGRESS_SNAPSHOT_KEY); return false; }
    if (!valid(snapshot)) return false;
    const serialized = JSON.stringify(snapshot);
    if (new TextEncoder().encode(serialized).byteLength > 32768) return false;
    return saveLocalSerialized(RECENT_PROGRESS_SNAPSHOT_KEY, serialized);
  } catch { return false; }
}

export function restoreRecentProgressSnapshot(progress) {
  const snapshot = loadLocal(RECENT_PROGRESS_SNAPSHOT_KEY, null);
  if (!valid(snapshot)) return progress;
  const novelId = snapshot.novelId;
  if (Number(progress?.byNovel?.[novelId]?.ts) >= Number(snapshot.ts)) return progress;
  const key = `${novelId}-${snapshot.episodeId || 'single'}`;
  const next = {
    ...progress,
    lastRead:Number(progress?.lastRead?.ts || 0) > Number(snapshot.ts) ? progress.lastRead : snapshot,
    byNovel:{ ...progress?.byNovel, [novelId]:snapshot },
    readMeta:{ ...progress?.readMeta, [key]:{ ...snapshot, documentRatio:snapshot.episodeDocumentRatio ?? snapshot.documentRatio } },
    positions:{ ...progress?.positions, [`pos-${key}`]:{
      globalBlockIndex:snapshot.globalBlockIndex, documentRatio:snapshot.episodeDocumentRatio ?? snapshot.documentRatio,
      fallbackChunk:snapshot.chunk, fallbackRatio:snapshot.ratio, ts:snapshot.ts
    } }
  };
  if (snapshot.workKey && snapshot.chapterAnchor) next.workAnchors = { ...progress?.workAnchors, [snapshot.workKey]:snapshot };
  return next;
}
