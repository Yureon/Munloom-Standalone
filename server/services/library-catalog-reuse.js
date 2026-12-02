'use strict';
const { isDeepStrictEqual } = require('node:util');

// Full scans compare file metadata; incremental scans may supply previously
// committed immutable records under the bounded directory reuse policy.
function reuseLibraryCatalog(previous, next) {
  if (!Array.isArray(previous)) return { data:next, reused:0, unchanged:false };
  const byId = new Map(previous.map(novel => [novel.id, novel]));
  let reused = 0;
  const rows = next.map(novel => {
    const old = byId.get(novel.id);
    if (!old || !isDeepStrictEqual(old, novel)) return novel;
    reused += 1;
    return old;
  });
  const unchanged = rows.length === previous.length && rows.every((novel, index) => novel === previous[index]);
  return { data:unchanged ? previous : rows, reused, unchanged };
}
module.exports = { reuseLibraryCatalog };
