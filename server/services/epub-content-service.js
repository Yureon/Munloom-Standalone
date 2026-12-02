'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Worker } = require('node:worker_threads');
const { mapFormattedPositions } = require('./illustrated-bundle-service');
const { createIllustratedImageOptimizer } = require('./illustrated-image-optimizer');
const { documentSourceExtension } = require('../../public/scripts/rebuild/shared/document-source-types.mjs');

const MAX_INPUT = 64 * 1024 ** 2;
const workerPath = path.join(__dirname, '../workers/epub-content-worker.js');
const isEpubPath = value => /\.epub$/i.test(String(value || ''));
const isConvertedBookPath = value => isEpubPath(value) || !!documentSourceExtension(value);
const error = (message, statusCode = 422) => Object.assign(new Error(message), { statusCode, code:'EPUB_READ_FAILED' });
const fileFingerprint = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');

async function convert(workerData) {
  const worker = new Worker(workerPath, { workerData, resourceLimits:{ maxOldGenerationSizeMb:192 } });
  let timer;
  try {
    await new Promise((resolve, reject) => {
      worker.once('message', result => result.ok ? resolve() : reject(error(result.message)));
      worker.once('error', () => reject(error('문서 파일을 읽을 수 없습니다.')));
      worker.once('exit', () => reject(error('문서 변환이 끝나기 전에 중단됐습니다.')));
      timer = setTimeout(() => reject(error('문서 변환 시간이 초과됐습니다.', 503)), 30000);
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

function createEpubContentService({ libraryPath, cacheDir, imageOptimizer = createIllustratedImageOptimizer({cacheDir:path.join(cacheDir,'reader-images')}) }) {
  const inflight = new Map();
  const active = new Set();
  const receipts = new Map();
  const coordinates = new Map();
  let rootPromise, directoryPromise;
  async function load(filePath) {
    if (!isConvertedBookPath(filePath)) throw error('지원하는 문서 파일을 확인해 주세요.');
    rootPromise ??= fs.promises.realpath(libraryPath).catch(err => { rootPromise = null; throw err; });
    const [root, source, info] = await Promise.all([rootPromise, fs.promises.realpath(filePath), fs.promises.lstat(filePath)]);
    const relative = path.relative(root, source);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)
      || !info.isFile() || info.isSymbolicLink()) throw error('문서 파일에 접근할 수 없습니다.', 403);
    if (info.size > MAX_INPUT) throw error('문서 파일은 최대 64 MiB까지 열 수 있습니다.', 413);
    const fingerprint = fileFingerprint(info);
    const key = createHash('sha256').update(JSON.stringify([isEpubPath(filePath)?'epub-text-v2':'document-text-v1', source, fingerprint])).digest('hex');
    if (inflight.has(key)) return inflight.get(key);
    const prefix = path.join(cacheDir, key);
    const paths = { key, bookPath:prefix + '.txt', infoPath:prefix + '.json', coverPath:prefix + '.cover', imagesPath:prefix + '.images' };
    const ready = await Promise.all([paths.bookPath, paths.infoPath, paths.imagesPath].map(file => fs.promises.access(file))).then(() => true, () => false);
    if (inflight.has(key)) return inflight.get(key);
    if (ready) return paths;
    if (inflight.size >= 8) throw error('다른 문서를 준비 중입니다. 잠시 후 다시 열어 주세요.', 503);
    const task = (async () => {
      // Conversions wait only on earlier distinct requests. Repeated reads of
      // one revision share the same task, including when the request disconnects.
      while (active.size >= 2) await Promise.race(active);
      let complete;
      const slot = new Promise(resolve => { complete = resolve; });
      active.add(slot);
      try {
        directoryPromise ??= fs.promises.mkdir(cacheDir, { recursive:true }).catch(err => { directoryPromise = null; throw err; });
        await directoryPromise;
        await convert({ source, key, cacheDir, fingerprint });
        return paths;
      } finally {
        active.delete(slot);
        complete();
      }
    })().finally(() => inflight.delete(key));
    inflight.set(key, task);
    return task;
  }

  async function readReceipt(paths) {
    if (!receipts.has(paths.key)) {
      const receipt = fs.promises.readFile(paths.infoPath, 'utf8').then(JSON.parse).catch(error => {
        if (receipts.get(paths.key) === receipt) receipts.delete(paths.key);
        throw error;
      });
      receipts.set(paths.key, receipt);
      if (receipts.size > 16) receipts.delete(receipts.keys().next().value);
    }
    return { ...paths, ...await receipts.get(paths.key) };
  }

  async function forChunk(paths, range, formatter, options, srcBase) {
    const { key, bookPath, illustrations, images } = await readReceipt(paths);
    if (!illustrations.length) return [];
    const cacheKey = key + ':' + JSON.stringify(options || {});
    if (!coordinates.has(cacheKey)) {
      const task = fs.promises.readFile(bookPath, 'utf8').then(raw => mapFormattedPositions(raw, illustrations, formatter, options)).catch(error => {
        if (coordinates.get(cacheKey) === task) coordinates.delete(cacheKey);
        throw error;
      });
      coordinates.set(cacheKey, task);
      if (coordinates.size > 8) coordinates.delete(coordinates.keys().next().value);
    }
    const mapped = await coordinates.get(cacheKey);
    const last = range.currentChunk === range.totalChunks;
    return mapped.flatMap(({ index, formattedOffset }, placement) => {
      if (formattedOffset < range.start || formattedOffset > range.end || formattedOffset === range.end && !last) return [];
      const { width, height } = images[index];
      return [{ id:`epub-${placement}`, offset:formattedOffset - range.start, src:`${srcBase}/${index}?rev=${key}`, width, height }];
    });
  }

  async function image(filePath, index, { revision, display = false, width = 1200, signal } = {}) {
    signal?.throwIfAborted();
    const paths = await load(filePath);
    signal?.throwIfAborted();
    if (revision && revision !== paths.key) return null;
    const { key, imagesPath, images } = await readReceipt(paths);
    const item = images[index];
    if (!item) return null;
    async function readOriginal(readSignal) {
      readSignal?.throwIfAborted();
      const file = await fs.promises.open(imagesPath, 'r').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (!file) return null;
      try {
        const data = Buffer.allocUnsafe(item.size);
        let offset = 0;
        while (offset < data.length) {
          readSignal?.throwIfAborted();
          const { bytesRead } = await file.read(data, offset, data.length - offset, item.start + offset);
          if (!bytesRead) return null;
          offset += bytesRead;
        }
        return data;
      } finally { await file.close(); }
    }
    if (display && width !== 'original' && item.mime === 'image/png') {
      const converted = await imageOptimizer.get({signature:key,name:index+'.png',checksum:item.size,width,display,loadOriginal:()=>readOriginal()});
      signal?.throwIfAborted();
      return converted ? {...converted,revision:key} : null;
    }
    const data = await readOriginal(signal);
    signal?.throwIfAborted();
    return data ? { data, mime:item.mime, revision:key, etag:`"epub-${key}-${index}"`, variant:'original' } : null;
  }

  return {
    isEpubPath,
    isConvertedBookPath,
    prepare:load,
    async metadata(filePath) { return readReceipt(await load(filePath)); },
    forChunk,
    image,
    async materialize(filePath) { return (await load(filePath)).bookPath; },
    isCachePathInUse(candidate) {
      return path.dirname(candidate) === cacheDir && inflight.has(path.basename(candidate).split('.')[0]);
    }
  };
}

module.exports = { createEpubContentService, isEpubPath, isConvertedBookPath };
