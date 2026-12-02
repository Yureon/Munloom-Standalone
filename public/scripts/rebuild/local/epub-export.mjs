import { EPUB_TYPE, EPUB_COVER_TYPES, EPUB_TEXT_LIMIT, MAX_EPUB_TEXT_BYTES, MAX_EPUB_COVER_BYTES, createEpubEntries } from '../core/epub-export.mjs';
import { getLocalBook } from './library-store.mjs';
import { exportLocalTextChunks, safeLocalTxtName } from './txt-export.mjs';
import { writeStoredZip } from './txt-zip.mjs';

export async function exportLocalEpub(id, { signal, save } = {}) {
  signal?.throwIfAborted();
  const book = await getLocalBook(id, { includeCover:true });
  if (!book) throw new Error('로컬 작품을 찾을 수 없습니다.');
  if (book.chars > MAX_EPUB_TEXT_BYTES) throw new Error(EPUB_TEXT_LIMIT);
  const decoder = new TextDecoder(), text = [];
  let bytes = 0;
  for await (const chunk of exportLocalTextChunks(id, { signal, book })) {
    bytes += chunk.length;
    if (bytes > MAX_EPUB_TEXT_BYTES) throw new Error(EPUB_TEXT_LIMIT);
    text.push(decoder.decode(chunk, { stream:true }));
  }
  text.push(decoder.decode());
  let cover;
  const blob = book.coverBlob;
  if (blob?.size > 0 && blob.size <= MAX_EPUB_COVER_BYTES && Object.hasOwn(EPUB_COVER_TYPES, blob.type)) {
    cover = { type:blob.type, bytes:new Uint8Array(await blob.arrayBuffer()) };
  }
  signal?.throwIfAborted();
  const entries = createEpubEntries({
    text:text.join(''), title:book.title, author:book.author, description:book.description || book.synopsis, language:book.sourceLanguage,
    identifier:'urn:txt-reader:' + (book.contentHash || book.id), modified:book.mtime, cover
  });
  const parts = [];
  await writeStoredZip(entries, part => { parts.push(part); }, { signal });
  signal?.throwIfAborted();
  const result = new Blob(parts, { type:EPUB_TYPE });
  const filename = safeLocalTxtName(book).replace(/\.txt$/i, '.epub');
  if (save) await save(result, filename);
  else {
    const url = URL.createObjectURL(result), link = document.createElement('a');
    try {
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  }
  return { filename, bytes:result.size };
}
