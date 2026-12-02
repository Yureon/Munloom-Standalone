const { ensurePlainObject } = require('./state-normalizer-core');
const profiles = ['phone', 'tablet', 'desktop'];
const integer = (n, min, max, fallback) => Number.isFinite(Number(n)) ? Math.max(min, Math.min(max, Math.floor(Number(n)))) : fallback;
function buttons(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).filter(item => item && typeof item.id === 'string' && /^[\w-]{1,80}$/.test(item.id) && !seen.has(item.id) && seen.add(item.id)).slice(0, 40).map(item => ({ id:item.id, visible:item.visible !== false, slot:integer(item.slot, 1, 240, null), span:integer(item.span, 1, item.id === 'toolbar-title' ? 20 : 4, 1) }));
}
function normalizeControlLayout(raw) {
  if (!ensurePlainObject(raw)) return undefined;
  const result = { version:2 };
  for (const kind of ['reader', 'library']) {
    if (!ensurePlainObject(raw[kind]?.profiles)) continue;
    result[kind] = { profiles:{} };
    for (const profile of profiles) if (ensurePlainObject(raw[kind].profiles[profile])) {
      const item = raw[kind].profiles[profile];
      result[kind].profiles[profile] = { columns:integer(item.columns, 4, 20, profile === 'phone' ? 6 : profile === 'tablet' ? 10 : 16), buttons:buttons(item.buttons), ...(['default', 'custom'].includes(item.preset) ? { preset:item.preset } : {}) };
    }
  }
  if (ensurePlainObject(raw.sheet)) result.sheet = { buttons:buttons(raw.sheet.buttons) };
  return result;
}
function mergeControlLayout(current, patch) {
  const base = normalizeControlLayout(current) || { version:2 }, delta = normalizeControlLayout(patch);
  if (!delta) return base;
  const next = { ...base, ...delta };
  for (const kind of ['reader', 'library']) if (delta[kind]) next[kind] = { profiles:{ ...base[kind]?.profiles, ...delta[kind].profiles } };
  return next;
}
module.exports = { normalizeControlLayout, mergeControlLayout };
