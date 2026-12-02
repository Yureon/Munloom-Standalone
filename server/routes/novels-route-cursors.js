"use strict";

const LIBRARY_SHELF_CURSOR_PASS = 'v566-library-shelf-cursor-pass';
const LIBRARY_TREE_CURSOR_PASS = 'v677-library-tree-cursor-pass';
const LIBRARY_FOLDER_FILTER_CURSOR_PASS = 'v677-library-folder-filter-cursor-pass';
const LIBRARY_SHELF_TAG_CURSOR_PASS = 'v602-library-shelf-tag-cursor-pass';

function encodeShelfCursor(offset = 0) {
  return Buffer.from(JSON.stringify({ pass: LIBRARY_SHELF_CURSOR_PASS, offset: Math.max(0, Number(offset) || 0) }), 'utf8').toString('base64url');
}

function decodeShelfCursor(value = '') {
  if (!value) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    if (parsed && parsed.pass === LIBRARY_SHELF_CURSOR_PASS) return Math.max(0, Number(parsed.offset) || 0);
  } catch {}
  return 0;
}

function encodeTreeCursor(offset = 0, revision = '', focusFolder = '', scope = '') {
  return Buffer.from(JSON.stringify({
    pass:LIBRARY_TREE_CURSOR_PASS,
    offset:Math.max(0, Number(offset) || 0),
    revision:String(revision || '').slice(0,160),
    focusFolder:String(focusFolder || '').slice(0,480),
    scope:String(scope || '').slice(0,24)
  }), 'utf8').toString('base64url');
}
function decodeTreeCursor(value = '') {
  if (!value) return { offset:0, revision:'', focusFolder:'', scope:'', valid:false };
  try {
    const parsed = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    if (parsed && parsed.pass === LIBRARY_TREE_CURSOR_PASS) return {
      offset:Math.max(0, Number(parsed.offset) || 0),
      revision:String(parsed.revision || ''),
      focusFolder:String(parsed.focusFolder || ''),
      scope:String(parsed.scope || ''),
      valid:true
    };
  } catch {}
  return { offset:0, revision:'', focusFolder:'', scope:'', valid:false };
}
function encodeFolderFilterCursor(offset = 0, revision = '', query = '') {
  return Buffer.from(JSON.stringify({ pass:LIBRARY_FOLDER_FILTER_CURSOR_PASS, offset:Math.max(0, Number(offset) || 0), revision:String(revision || '').slice(0,160), query:String(query || '').slice(0,160) }), 'utf8').toString('base64url');
}
function decodeFolderFilterCursor(value = '') {
  if (!value) return { offset:0, revision:'', query:'', valid:false };
  try {
    const parsed = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    if (parsed && parsed.pass === LIBRARY_FOLDER_FILTER_CURSOR_PASS) return { offset:Math.max(0, Number(parsed.offset) || 0), revision:String(parsed.revision || ''), query:String(parsed.query || ''), valid:true };
  } catch {}
  return { offset:0, revision:'', query:'', valid:false };
}

function normalizeShelfTagQuery(value) { return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, 80).toLocaleLowerCase('ko-KR'); }

function encodeShelfTagCursor(offset = 0, options = {}) {
  return Buffer.from(JSON.stringify({
    pass:LIBRARY_SHELF_TAG_CURSOR_PASS,
    offset:Math.max(0, Number(offset) || 0),
    revision:String(options.revision || '').slice(0, 160),
    minCount:Math.max(1, Math.floor(Number(options.minCount) || 1)),
    query:normalizeShelfTagQuery(options.query)
  }), 'utf8').toString('base64url');
}

function decodeShelfTagCursor(value = '') {
  if (!value) return { offset:0, revision:'', minCount:1, query:'', valid:false };
  try {
    const parsed = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    if (parsed && parsed.pass === LIBRARY_SHELF_TAG_CURSOR_PASS) {
      return {
        offset:Math.max(0, Number(parsed.offset) || 0),
        revision:String(parsed.revision || '').slice(0, 160),
        minCount:Math.max(1, Math.floor(Number(parsed.minCount) || 1)),
        query:normalizeShelfTagQuery(parsed.query),
        valid:true
      };
    }
  } catch {}
  return { offset:0, revision:'', minCount:1, query:'', valid:false };
}

function eligibleShelfTagCount(entries = [], minCount = 1) {
  const items = Array.isArray(entries) ? entries : [];
  const threshold = Math.max(1, Math.floor(Number(minCount) || 1));
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const count = Math.max(0, Number(items[middle] && items[middle].count) || 0);
    if (count >= threshold) low = middle + 1;
    else high = middle;
  }
  return low;
}


module.exports = {
  LIBRARY_SHELF_CURSOR_PASS,
  LIBRARY_TREE_CURSOR_PASS,
  LIBRARY_FOLDER_FILTER_CURSOR_PASS,
  LIBRARY_SHELF_TAG_CURSOR_PASS,
  encodeShelfCursor,
  decodeShelfCursor,
  encodeTreeCursor,
  decodeTreeCursor,
  encodeFolderFilterCursor,
  decodeFolderFilterCursor,
  normalizeShelfTagQuery,
  encodeShelfTagCursor,
  decodeShelfTagCursor,
  eligibleShelfTagCount
};
