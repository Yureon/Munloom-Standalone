const crypto = require('crypto');

const LIBRARY_TREE_BODY_HASH_FAST_PATH_PASS = 'v708-library-tree-body-hash-fast-path-pass';

function hashTreePageItems(items) {
  // Tree rows are emitted by a fixed serializer with deterministic insertion
  // order, so recursive key sorting/cloning is unnecessary for this page hash.
  return crypto.createHash('sha256')
    .update(JSON.stringify(Array.isArray(items) ? items : []))
    .digest('hex');
}

module.exports = { LIBRARY_TREE_BODY_HASH_FAST_PATH_PASS, hashTreePageItems };
