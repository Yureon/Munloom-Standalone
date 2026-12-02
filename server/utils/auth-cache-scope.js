const crypto = require('crypto');

const AUTH_CACHE_SCOPE_MEMO_PASS = 'v708-auth-cache-scope-memo-pass';
const DEFAULT_AUTH_CACHE_SCOPE_MAX = 2048;
const memoByAccountService = new WeakMap();

function sha256(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function stableClone(value) {
  if (Array.isArray(value)) return value.map(stableClone);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const key of Object.keys(value).sort()) out[key] = stableClone(value[key]);
  return out;
}

function stableHash(value) {
  return sha256(JSON.stringify(stableClone(value)));
}

function getMemo(accountService) {
  if (!accountService || (typeof accountService !== 'object' && typeof accountService !== 'function')) return null;
  let memo = memoByAccountService.get(accountService);
  if (!memo) {
    memo = { entries:new Map(), hits:0, misses:0, maxEntries:DEFAULT_AUTH_CACHE_SCOPE_MAX };
    memoByAccountService.set(accountService, memo);
  }
  return memo;
}

function touchMemoEntry(memo, key, value) {
  memo.entries.delete(key);
  memo.entries.set(key, value);
  while (memo.entries.size > memo.maxEntries) {
    const oldest = memo.entries.keys().next().value;
    if (oldest == null) break;
    memo.entries.delete(oldest);
  }
}

function buildAuthCacheScopeMemoized(auth, accountService) {
  const userId = String(auth && auth.session && auth.session.userId || '__test__');
  let accessVersion = 1;
  let snapshot = null;
  if (accountService && typeof accountService.getUserAccessSnapshot === 'function') {
    snapshot = accountService.getUserAccessSnapshot(userId);
    accessVersion = Math.max(1, Number(snapshot && snapshot.accessVersion || 1));
  }

  // accessVersion is the account-service invalidation contract for library access.
  // Only versioned account snapshots are memoized; test/fallback auth objects keep
  // the old behavior and are hashed on every call.
  if (snapshot) {
    const memo = getMemo(accountService);
    const key = `${userId}:${accessVersion}`;
    const cached = memo && memo.entries.get(key);
    if (cached) {
      memo.hits += 1;
      touchMemoEntry(memo, key, cached);
      return cached;
    }
    if (memo) memo.misses += 1;
    const scope = Object.freeze({ userId, accessVersion, accessSig:stableHash(auth && auth.access || {}) });
    if (memo) touchMemoEntry(memo, key, scope);
    return scope;
  }

  return { userId, accessVersion, accessSig:stableHash(auth && auth.access || {}) };
}

function getAuthCacheScopeMemoStatus(accountService) {
  const memo = getMemo(accountService);
  return memo
    ? { pass:AUTH_CACHE_SCOPE_MEMO_PASS, entries:memo.entries.size, hits:memo.hits, misses:memo.misses, maxEntries:memo.maxEntries }
    : { pass:AUTH_CACHE_SCOPE_MEMO_PASS, entries:0, hits:0, misses:0, maxEntries:DEFAULT_AUTH_CACHE_SCOPE_MAX };
}

module.exports = {
  AUTH_CACHE_SCOPE_MEMO_PASS,
  buildAuthCacheScopeMemoized,
  getAuthCacheScopeMemoStatus
};
