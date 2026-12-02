const LIBRARY_SHELF_REVISION_MEMO_PASS = 'v708-library-shelf-revision-memo-pass';

function createShelfStateRevisionBuilder(options = {}) {
  const stableHash = options.stableHash;
  if (typeof stableHash !== 'function') throw new TypeError('stableHash function is required');
  const stateRevisionPass = String(options.stateRevisionPass || '');
  const hashCachePass = String(options.hashCachePass || '');
  const revisionMemoPass = String(options.revisionMemoPass || LIBRARY_SHELF_REVISION_MEMO_PASS);
  const componentHashCache = new WeakMap();
  const revisionBundleCache = new WeakMap();
  const metrics = { builds:0, bundleHits:0, componentHits:0, componentMisses:0 };

  function componentHash(value) {
    if (!value || typeof value !== 'object' || !Object.isFrozen(value)) {
      metrics.componentMisses += 1;
      return stableHash(value);
    }
    const cached = componentHashCache.get(value);
    if (cached) {
      metrics.componentHits += 1;
      return cached;
    }
    metrics.componentMisses += 1;
    const hash = stableHash(value);
    componentHashCache.set(value, hash);
    return hash;
  }

  function build(shared = {}) {
    const favorites = Array.isArray(shared.favorites) ? shared.favorites : [];
    const recents = Array.isArray(shared.recents) ? shared.recents : [];
    const userTags = Array.isArray(shared.userTags) ? shared.userTags : [];
    const novelUserTags = shared.novelUserTags && typeof shared.novelUserTags === 'object' && !Array.isArray(shared.novelUserTags) ? shared.novelUserTags : {};
    const anchor = favorites && typeof favorites === 'object' && Object.isFrozen(favorites) ? favorites : null;
    if (anchor) {
      const cached = revisionBundleCache.get(anchor);
      if (cached && cached.recents === recents && cached.userTags === userTags && cached.novelUserTags === novelUserTags) {
        metrics.bundleHits += 1;
        return cached.revisions;
      }
    }

    metrics.builds += 1;
    const componentHashes = {
      favorites:componentHash(favorites),
      recents:componentHash(recents),
      userTags:componentHash(userTags),
      novelUserTags:componentHash(novelUserTags)
    };
    const base = { pass:stateRevisionPass, hashCachePass, revisionMemoPass };
    const revisions = Object.freeze({
      favorites:stableHash({ ...base, favorites:componentHashes.favorites }),
      recents:stableHash({ ...base, recents:componentHashes.recents }),
      tree:stableHash({ ...base, userTags:componentHashes.userTags, novelUserTags:componentHashes.novelUserTags }),
      all:stableHash({ ...base, ...componentHashes })
    });
    if (anchor) revisionBundleCache.set(anchor, { recents, userTags, novelUserTags, revisions });
    return revisions;
  }

  return {
    pass:revisionMemoPass,
    build,
    status(){ return { pass:revisionMemoPass, ...metrics }; }
  };
}

module.exports = { LIBRARY_SHELF_REVISION_MEMO_PASS, createShelfStateRevisionBuilder };
