function jsonSizeOf(value) {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
  } catch (e) {
    return Infinity;
  }
}

function ensurePlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isSafeRecordKey(value) {
  const key = String(value == null ? '' : value);
  return !!key && key !== '__proto__' && key !== 'prototype' && key !== 'constructor';
}


function assignSafeRecord(target) {
  const out = ensurePlainObject(target) ? target : {};
  for (let i = 1; i < arguments.length; i += 1) {
    const source = arguments[i];
    if (!source || typeof source !== 'object' || Array.isArray(source)) continue;
    for (const key of Object.keys(source)) {
      if (!isSafeRecordKey(key)) continue;
      out[key] = source[key];
    }
  }
  return out;
}

function firstDefined() {
  for (let i = 0; i < arguments.length; i += 1) {
    if (arguments[i] !== null && typeof arguments[i] !== 'undefined') return arguments[i];
  }
  return undefined;
}

function sanitizeTextValue(value, maxLen, fallback) {
  const out = String(value == null ? '' : value).trim().slice(0, Math.max(0, Number(maxLen) || 0));
  if (!out) return typeof fallback === 'undefined' ? '' : fallback;
  return out;
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return Number(fallback) || 0;
  return Math.min(Number(max), Math.max(Number(min), n));
}

function sanitizeStringList(input, maxItems, maxLen) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const out = [];
  input.slice(0, Math.max(0, Number(maxItems) || 0)).forEach((item) => {
    const text = sanitizeTextValue(item, maxLen, '');
    if (!text || seen.has(text)) return;
    seen.add(text);
    out.push(text);
  });
  return out;
}

// Optional logical comic cursor; no new required fields or schema migration.
function normalizeComicHalfCursor(value) {
  if(!ensurePlainObject(value)||typeof value.id!=='string'||!/^cbz-page-[0-9]{1,10}$/.test(value.id)||
     typeof value.contentHash!=='string'||! /^[a-f0-9]{64}$/.test(value.contentHash)||!['left','right'].includes(value.side))return null;
  return {id:value.id,contentHash:value.contentHash,side:value.side};
}

module.exports = {
  normalizeComicHalfCursor,
  jsonSizeOf,
  ensurePlainObject,
  isSafeRecordKey,
  assignSafeRecord,
  firstDefined,
  sanitizeTextValue,
  clampNumber,
  sanitizeStringList
};
