'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { zipEntries } = require('../utils/txt-batch-zip');
const { decodeTextBuffer } = require('./text-decoder-service');
const { fail } = require('./txt-download-quota-service');

const loadEpub = () => import('../../public/scripts/rebuild/core/epub-export.mjs');

async function readBytes(handle, size) {
  const buffer = Buffer.allocUnsafe(size);
  let offset = 0;
  while (offset < size) {
    const { bytesRead } = await handle.read(buffer, offset, size - offset, offset);
    if (!bytesRead) return null;
    offset += bytesRead;
  }
  return buffer;
}

async function readCover(novel, coverService, epub) {
  const id = /^\/api\/metadata\/covers\/([a-f0-9]{64})(?:\?|$)/.exec(novel.coverUrl || '')?.[1];
  if (!id || !coverService) return null;
  const asset = await coverService.openAssetForRead(id);
  if (!asset) return null;
  try {
    if (!Object.hasOwn(epub.EPUB_COVER_TYPES, asset.mime) || !asset.stat.size || asset.stat.size > epub.MAX_EPUB_COVER_BYTES) return null;
    const bytes = await readBytes(asset.handle, asset.stat.size);
    return bytes ? { type:asset.mime, bytes } : null;
  } finally {
    await asset.handle.close();
  }
}

async function planIllustratedEpub(placements, sourceKey, getAsset) {
  const epub = await loadEpub();
  if (!placements.length) throw fail(422, 'EPUB_NO_ILLUSTRATIONS', '본문에 삽화가 없습니다.');
  const assets = [], indexes = new Map(), illustrations = [];
  let imageBytes = 0;
  for (const { offset, ...item } of placements) {
    const key = sourceKey(item);
    if (!indexes.has(key)) {
      const asset = getAsset(key);
      if (!asset || !Object.hasOwn(epub.EPUB_COVER_TYPES, asset.type))
        throw fail(422, 'EPUB_ILLUSTRATION_UNSUPPORTED', '삽화 포함 EPUB은 PNG, JPEG, GIF, WebP 이미지를 지원합니다. 삽화의 형식과 크기를 확인하세요.');
      imageBytes += asset.size;
      indexes.set(key, assets.length);
      assets.push(asset);
    }
    illustrations.push({ offset, index:indexes.get(key) });
  }
  return { assets, illustrations, imageBytes };
}

function illustrationEntries(plan, signal) {
  return plan.assets.map(asset => ({
    type:asset.type, size:asset.size,
    async loadBuffer() {
      signal?.throwIfAborted();
      const bytes = await asset.read();
      if (bytes?.length !== asset.size)
        throw fail(422, 'EPUB_ILLUSTRATION_INVALID', '본문 삽화 파일을 읽을 수 없습니다.');
      return bytes;
    }
  }));
}

async function stageIllustratedEpub(entries, signal, imageBytes) {
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'txt-reader-epub-'));
  const archive = path.join(folder, 'book.epub');
  const remove = () => fs.promises.rm(folder, { recursive:true, force:true }).catch(() => {});
  try {
    const space = await fs.promises.statfs(folder, { bigint:true }).catch(() => null);
    if (space && space.bavail * space.bsize < BigInt(imageBytes))
      throw fail(507,'EPUB_STORAGE_FULL','EPUB을 준비할 서버 저장 공간이 부족합니다.');
    await pipeline(Readable.from(zipEntries(entries, { signal, allowZip64:true })),
      fs.createWriteStream(archive, { flags:'wx', mode:0o600 }), { signal });
    const handle = await fs.promises.open(archive, 'r');
    try {
      const { size } = await handle.stat();
      return { handle, size, async close() {
        try { await handle.close(); } finally { await remove(); }
      } };
    } catch (error) {
      await handle.close();
      throw error;
    }
  } catch (error) {
    await remove();
    if (error.code === 'ENOSPC' || error.code === 'EDQUOT') throw fail(507,'EPUB_STORAGE_FULL','EPUB을 준비할 서버 저장 공간이 부족합니다.');
    throw error;
  }
}

async function prepareEpub(file, novel, episodeId, { metadataService, coverService, signal }) {
  const epub = await loadEpub();
  const plan = file.illustrationPlan;
  if (!plan && file.bytes > epub.MAX_EPUB_TEXT_BYTES) throw fail(413, 'EPUB_TEXT_TOO_LARGE', epub.EPUB_TEXT_LIMIT);
  const bytes = await readBytes(file.handle, file.bytes);
  if (!bytes || !await file.isCurrent()) throw fail(409, 'DOWNLOAD_FILE_CHANGED', '파일이 변경되었습니다. 용량을 다시 확인하세요.');
  const book = metadataService?.enrichNovel(novel) || novel;
  const episode = episodeId && novel.episodes.find(item => String(item.id) === episodeId);
  const title = episode ? book.title + ' - ' + (episode.title || episode.fileName || episodeId) : book.title;
  const cover = await readCover(book, coverService, epub).catch(() => null);
  const assets = plan ? illustrationEntries(plan, signal) : undefined;
  signal?.throwIfAborted();
  try {
    return epub.createEpubEntries({
      text:plan ? new TextDecoder('utf-8', { fatal:true }).decode(bytes) : decodeTextBuffer(bytes).text,
      assets, illustrations:plan?.illustrations, deferChapters:!!plan, title, author:book.author, description:book.description || book.synopsis,
      language:book.sourceLanguage, cover, modified:Math.max(file.modified, Number(book.metadata?.updatedAt) || 0),
      identifier:'urn:sha256:' + createHash('sha256').update(bytes).digest('hex')
    }).map(entry => entry.buffer ? { ...entry, bytes:entry.buffer.length } : entry);
  } catch (error) {
    throw fail(422, 'EPUB_EXPORT_FAILED', error.message);
  }
}

module.exports = { loadEpub, prepareEpub, planIllustratedEpub, stageIllustratedEpub };
