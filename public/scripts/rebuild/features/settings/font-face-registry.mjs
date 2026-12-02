// Font resources used by both reader bootstrap and the deferred font picker.
// Keep the account's selected face available before the picker is opened.
const customFontFaces = new Map();
let customFontFallbackSheet = null;
const fallbackByKey = new Map();

export function normalizeCustomFontUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''), globalThis.location?.href || 'http://local.invalid/');
    const currentOrigin = String(globalThis.location?.origin || '');
    if (!currentOrigin || parsed.origin !== currentOrigin) return '';
    if (!parsed.pathname.startsWith('/api/fonts/file/')) return '';
    parsed.hash = '';
    return parsed.href;
  } catch {
    return '';
  }
}

function applyConstructableFontFallback(rules) {
  if (typeof CSSStyleSheet !== 'function' || typeof Document === 'undefined' || !('adoptedStyleSheets' in Document.prototype)) return false;
  if (!customFontFallbackSheet) customFontFallbackSheet = new CSSStyleSheet();
  customFontFallbackSheet.replaceSync(rules.join('\n'));
  if (!document.adoptedStyleSheets.includes(customFontFallbackSheet)) {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, customFontFallbackSheet];
  }
  return true;
}

function loadCustomFace(key, record) {
  if (!record.load) record.load = record.face.load().catch(() => {
    if (customFontFaces.get(key) === record) {
      customFontFaces.delete(key);
      try { document.fonts.delete(record.face); } catch {}
    }
    return null;
  });
  return record.load;
}

export async function registerCustomFontFaces(items, { awaitLoad = true, prune = true, load = true, local = false, families = [] } = {}) {
  if(local){const {registerLocalFontFaces}=await import('../../local/font-store.mjs');return registerLocalFontFaces(items,{awaitLoad,prune,load,families});}
  const liveKeys = new Set();
  const pendingLoads = [];
  const canUseFontFace = typeof FontFace === 'function' && !!globalThis.document?.fonts?.add;

  for (const item of Array.isArray(items) ? items : []) {
    const family = String(item?.family || item?.name || 'Custom Font').trim().slice(0, 120) || 'Custom Font';
    const filename = String(item?.filename || family).replace(/[^a-z0-9_.-]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'custom';
    const safeUrl = normalizeCustomFontUrl(item?.url);
    if (!safeUrl) continue;
    const key = `${filename}\n${family}\n${safeUrl}`;
    liveKeys.add(key);

    if (canUseFontFace) {
      const existing = customFontFaces.get(key);
      if (existing) { if (load) pendingLoads.push(loadCustomFace(key, existing)); continue; }
      const face = new FontFace(family, `url(${JSON.stringify(safeUrl)})`, { display:'swap' });
      document.fonts.add(face);
      const record = { face, load:null };
      customFontFaces.set(key, record);
      if (load) pendingLoads.push(loadCustomFace(key, record));
      continue;
    }
    fallbackByKey.set(key, `@font-face{font-family:${JSON.stringify(family)};src:url(${JSON.stringify(safeUrl)});font-display:swap;}`);
  }

  for (const [key, record] of customFontFaces) {
    if (!prune || liveKeys.has(key)) continue;
    try { document.fonts?.delete?.(record.face); } catch {}
    customFontFaces.delete(key);
  }

  if (prune) for (const key of fallbackByKey.keys()) if (!liveKeys.has(key)) fallbackByKey.delete(key);
  if (!canUseFontFace) applyConstructableFontFallback([...fallbackByKey.values()]);
  else if (customFontFallbackSheet && document.adoptedStyleSheets) {
    document.adoptedStyleSheets = Array.from(document.adoptedStyleSheets).filter(sheet => sheet !== customFontFallbackSheet);
    customFontFallbackSheet = null;
  }

  if (awaitLoad && pendingLoads.length) await Promise.allSettled(pendingLoads);
}
