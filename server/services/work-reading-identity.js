'use strict';
const crypto=require('crypto');
const { deriveVariantSignal, normalizeWorkVariantKey }=require('./library-variant-service');
const cached=new WeakMap();
function readingWorkKey(novel) {
  if (!novel || novel.isMultiFile) return '';
  const source=String(novel.singlePath || novel.fileName || novel.title || '');
  const hit=cached.get(novel);
  if (hit?.source===source) return hit.key;
  const signal=deriveVariantSignal(novel,{queueFingerprintWork:false});
  // Source title/author stay independent of applied metadata and file IDs.
  const key=crypto.createHash('sha256').update(`reading-work-v931\0${signal.baseKey}\0${normalizeWorkVariantKey(signal.fileAuthor || '')}`).digest('hex');
  cached.set(novel,{source,key});return key;
}
const allowedCache=new WeakMap();
function allowedReadingWorkKeys(library,allowedIds) {
  if (!allowedIds || !Array.isArray(library)) return new Set();
  const hit=allowedCache.get(allowedIds);
  if (hit?.library===library) return hit.keys;
  const keys=new Set();
  for (const novel of library) if (allowedIds.has(String(novel?.id || ''))) { const key=readingWorkKey(novel);if(key)keys.add(key); }
  allowedCache.set(allowedIds,{library,keys});return keys;
}
module.exports={readingWorkKey,allowedReadingWorkKeys};
