'use strict';

function normalizeQueryListWith(normalizeFacetText, value, maxItems = 24, maxLength = 160) {
  const source = Array.isArray(value) ? value : value == null || value === '' ? [] : [value];
  return Array.from(new Set(source.map(item => normalizeFacetText(item, maxLength)).filter(Boolean))).slice(0, maxItems);
}

function normalizeFolderFacetPathWith(normalizeFacetText, value) {
  return normalizeFacetText(value, 480)
    .replace(/\\/g, '/')
    .replace(/\s*>\s*/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

function folderFacetPrefixesWith(normalizeFacetText, novel) {
  const full = normalizeFolderFacetPathWith(normalizeFacetText, novel && novel.categoryPath);
  if (!full) return [];
  const parts = full.split('/').filter(Boolean);
  const out = [];
  let current = '';
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    out.push(current);
  }
  return out.slice(0, 24);
}

module.exports={normalizeQueryListWith,normalizeFolderFacetPathWith,folderFacetPrefixesWith};
