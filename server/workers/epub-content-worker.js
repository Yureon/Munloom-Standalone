'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { Readable } = require('node:stream');
const { parentPort, workerData } = require('node:worker_threads');
const { DOMParser, onErrorStopParsing } = require('@xmldom/xmldom');
const { HTML_ENTITIES } = require('@xmldom/xmldom/lib/entities.js');
const { sniffImageSize } = require('../services/illustration-dimensions');

async function writeAtomic(filename, data) {
  const temporary = `${filename}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await fs.promises.writeFile(temporary, data, { flag:'wx' });
    await fs.promises.rename(temporary, filename);
  } finally {
    await fs.promises.rm(temporary, { force:true }).catch(() => {});
  }
}

async function convert() {
  const { source, key, cacheDir, fingerprint } = workerData;
  const signature = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
  const handle = await fs.promises.open(source, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  let extracted;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || signature(stat) !== fingerprint) throw new Error('문서 파일이 변경됐습니다. 다시 열어 주세요.');
    const file = {
      name:path.basename(source), size:stat.size,
      slice(start, end) {
        return {
          async arrayBuffer() {
            const bytes = new Uint8Array(end - start);
            let offset = 0;
            while (offset < bytes.length) {
              const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, start + offset);
              if (!bytesRead) throw new Error('EPUB 파일을 끝까지 읽지 못했습니다.');
              offset += bytesRead;
            }
            return bytes.buffer;
          },
          stream:() => Readable.toWeb(handle.createReadStream({ start, end:end - 1, autoClose:false }))
        };
      }
    };
    const extractor = /\.epub$/i.test(file.name)
      ? (await import('../../public/scripts/rebuild/local/epub-import.mjs')).extractEpub
      : (await import('../../public/scripts/rebuild/local/document-import.mjs')).extractDocument;
    extracted = await extractor(file, {
      parseXml:source => new DOMParser({ onError:onErrorStopParsing }).parseFromString(source, 'application/xml'),
      decodeEntity:name => Object.hasOwn(HTML_ENTITIES, name) ? HTML_ENTITIES[name] : ''
    });
    const current = await fs.promises.lstat(source);
    if (!current.isFile() || signature(current) !== fingerprint || await fs.promises.realpath(source) !== source) {
      throw new Error('문서 파일이 변경됐습니다. 다시 열어 주세요.');
    }
  } finally {
    await handle.close();
  }

  const { parts, metadata, coverBlob, illustrations, assets } = extracted;
  const prefix = path.join(cacheDir, key);
  const images = [];
  await writeAtomic(prefix + '.images', (async function* () {
    let start = 0;
    for (const blob of assets) {
      const bytes = Buffer.from(await blob.arrayBuffer());
      const dimensions = sniffImageSize(bytes, '.' + blob.type.split('/')[1]);
      images.push({ start, size:blob.size, mime:blob.type, ...dimensions });
      start += blob.size;
      yield bytes;
    }
  })());
  if (coverBlob) await writeAtomic(prefix + '.cover', new Uint8Array(await coverBlob.arrayBuffer()));
  await writeAtomic(prefix + '.json', JSON.stringify({ metadata, coverType:coverBlob?.type || '', illustrations, images }));
  // Publish the text last so readers only see a completed conversion.
  await writeAtomic(prefix + '.txt', Buffer.concat(parts));
}

convert().then(() => parentPort.postMessage({ ok:true }), error => parentPort.postMessage({
  ok:false, message:error.code || error.name === 'ParseError' ? '문서 파일의 구조를 읽을 수 없습니다.' : String(error.message).slice(0, 300)
}));
