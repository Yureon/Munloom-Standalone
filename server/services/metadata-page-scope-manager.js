'use strict';
// Pages are scoped to one detail extraction, one profile context, and one exact
// bootstrap URL/device. Never share a page between jobs or retain it globally.
function createMetadataPageScopeManager({idleMs = 5000, maxScopes = 8} = {}) {
  const scopes = new Map();
  async function dispose(record) {
    clearTimeout(record.timer);
    if (record.closed) return;
    record.closed = true;
    try { await record.page.close(); } catch {}
  }
  async function closeScope(scope) {
    const records = scopes.get(scope); scopes.delete(scope);
    if (records) for (const record of records.values()) await dispose(record);
  }
  async function acquire(scope, owner, key, create) {
    const ephemeral = async () => { const page = await create(); return {page, release:async () => {try {await page.close();} catch {}}}; };
    if (!scope || typeof scope !== 'object' || (!scopes.has(scope) && scopes.size >= maxScopes)) return ephemeral();
    let records = scopes.get(scope);
    if (!records) { records = new Map(); scopes.set(scope, records); }
    let record = records.get(key);
    if (record && (record.owner !== owner || record.closed || record.page.isClosed?.())) {
      records.delete(key); await dispose(record); record = null;
    }
    if (record?.active || (!record && records.size >= 2)) return ephemeral();
    if (!record) { record = {owner, page:await create(), active:false, timer:null, closed:false}; records.set(key, record); }
    clearTimeout(record.timer); record.active = true;
    return {page:record.page, release:async healthy => {
      record.active = false;
      if (!healthy || record.closed || scopes.get(scope) !== records) {records.delete(key); await dispose(record); return;}
      record.timer = setTimeout(() => {records.delete(key); if (!records.size) scopes.delete(scope); void dispose(record);}, idleMs);
      record.timer.unref?.();
    }};
  }
  async function closeOwner(owner) {
    for (const [scope, records] of scopes) {
      for (const [key, record] of records) if (record.owner === owner) {records.delete(key); await dispose(record);}
      if (!records.size) scopes.delete(scope);
    }
  }
  async function stop() {for (const scope of Array.from(scopes.keys())) await closeScope(scope);}
  return {acquire, closeScope, closeOwner, stop};
}
module.exports = {createMetadataPageScopeManager};
