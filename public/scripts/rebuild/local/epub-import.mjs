import { EPUB_COVER_TYPES, MAX_EPUB_COVER_BYTES } from '../core/epub-export.mjs';
import { openEpubZip } from './epub-zip.mjs';

const MiB = 1024 ** 2;
const MAX_BODY_BYTES = 16 * MiB;
const MAX_READING_BYTES = 48 * MiB;
const MAX_SECTIONS = 4000;
const MAX_IMAGE_BYTES = 8 * MiB;
const MAX_IMAGES_BYTES = 32 * MiB;
const MAX_IMAGES = 128;
const MAX_PLACEMENTS = 512;
const enc = new TextEncoder();
const XML_ENTITIES = new Set(['amp','lt','gt','quot','apos']);
const tokens = value => String(value || '').trim().split(/\s+/);
const elements = (root, name) => Array.from(root.getElementsByTagNameNS('*', name));
const first = (root, name) => root.getElementsByTagNameNS('*', name)[0];
const plain = (value, limit) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, limit);
const invalid = () => new Error('EPUB의 목차나 본문 구조를 읽을 수 없습니다.');
const tooLarge = () => new Error('EPUB에서 가져올 본문이 너무 큽니다.');

function reference(base, href) {
  if (!href || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(href) || href.includes('\\')) return null;
  const index = href.indexOf('#');
  const target = index < 0 ? href : href.slice(0, index);
  if (target.includes('?')) return null;
  const parts = target.startsWith('/') ? [] : base.split('/').slice(0, -1);
  try {
    const fragment = index < 0 ? '' : decodeURIComponent(href.slice(index + 1));
    if (!target) return base ? { path:base, fragment } : null;
    for (const encoded of target.replace(/^\//, '').split('/')) {
      const part = decodeURIComponent(encoded);
      if (!part || /[\/\\\u0000-\u001f\u007f]/.test(part)) return null;
      if (part === '..') {
        if (!parts.length) return null;
        parts.pop();
      } else if (part !== '.') parts.push(part);
    }
    return parts.length ? { path:parts.join('/'), fragment } : null;
  } catch { return null; }
}

async function readXml(zip, path, limit, parseXml, decodeEntity) {
  const bytes = await zip.read(path, limit);
  let charset = 'utf-8';
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0x3c && bytes[1] === 0)) charset = 'utf-16le';
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] === 0x3c)) charset = 'utf-16be';
  // EPUB 2 XHTML often carries an external DOCTYPE. Strip it before parsing;
  // documents with internal subsets or entity declarations are rejected.
  let source = new TextDecoder(charset, { fatal:true }).decode(bytes).replace(/<!DOCTYPE\s+[\w:.-]+(?:\s+(?:PUBLIC|SYSTEM)(?:\s+(?:"[^"]*"|'[^']*')){1,2})?\s*>/i, '');
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw invalid();
  source = source.replace(/<!\[CDATA\[[\s\S]*?\]\]>|&([a-zA-Z][a-zA-Z0-9]{1,31});/g, (value, name) => {
    if (!name || XML_ENTITIES.has(name)) return value;
    const decoded = decodeEntity(name, value);
    return !decoded || decoded === value ? value : Array.from(decoded, char => `&#${char.codePointAt(0)};`).join('');
  });
  const doc = parseXml(source);
  if (!doc.documentElement || first(doc, 'parsererror')) throw invalid();
  return doc;
}

function addTocLabel(toc, base, href, label) {
  const target = reference(base, href), name = plain(label, 240);
  if (!target || !name) return;
  let labels = toc.get(target.path);
  if (!labels) toc.set(target.path, labels = new Map());
  if (!labels.has(target.fragment)) labels.set(target.fragment, name);
}

async function readToc(xml, manifest, spine) {
  const toc = new Map();
  const nav = [...manifest.values()].find(item => item.properties.includes('nav'));
  if (nav) {
    const doc = await xml(nav.path);
    const list = elements(doc, 'nav').find(node => tokens(node.getAttributeNS('http://www.idpf.org/2007/ops', 'type')).includes('toc') || node.getAttribute('role') === 'doc-toc');
    if (list) for (const link of elements(list, 'a')) addTocLabel(toc, nav.path, link.getAttribute('href'), link.textContent);
  }
  if (!toc.size) {
    const ncx = manifest.get(spine.getAttribute('toc'));
    if (ncx) {
      const doc = await xml(ncx.path);
      for (const point of elements(doc, 'navPoint')) {
        const children = Array.from(point.children);
        const content = children.find(node => node.localName === 'content');
        const label = children.find(node => node.localName === 'navLabel');
        addTocLabel(toc, ncx.path, content?.getAttribute('src'), label?.textContent);
      }
    }
  }
  return toc;
}

const SKIP = new Set(['script','style','noscript','template','nav','svg','math','video','audio','object','iframe','rt','rp']);
const BLOCK = new Set(['address','article','aside','blockquote','dd','div','dl','dt','figcaption','figure','footer','h1','h2','h3','h4','h5','h6','header','hr','li','main','ol','p','pre','section','table','tr','ul']);

export function normalizeSection(text, images) {
  // Apply the original text normalization while tracking offsets through each
  // whitespace edit. Images never contribute characters to the TXT or TOC.
  function replace(pattern, value) {
    let index = 0, delta = 0;
    text = text.replace(pattern, (match, at) => {
      while (index < images.length && images[index].offset <= at + match.length) {
        const image = images[index++];
        image.offset = image.offset <= at ? image.offset + delta : at + delta + value.length;
      }
      delta += value.length - match.length;
      return value;
    });
    while (index < images.length) images[index++].offset += delta;
  }
  replace(/ *\n */g, '\n');
  replace(/\n{3,}/g, '\n\n');
  replace(/^\s+|\s+$/g, '');
  return text;
}

function documentSections(doc, labels, fallback, imagePath) {
  const body = first(doc, 'body');
  if (doc.documentElement.localName !== 'html' || !body) throw invalid();
  const sections = [];
  let label = labels?.get('') || plain(first(body, 'h1')?.textContent || first(body, 'h2')?.textContent || first(doc, 'title')?.textContent, 240) || fallback;
  let chunks = [], images = [], length = 0, pre = false;
  const append = text => { chunks.push(text); length += text.length; };
  const flush = () => {
    const text = normalizeSection(chunks.join(''), images);
    if (text || images.length) sections.push({ label, text, images });
    chunks = []; images = []; length = 0;
  };
  let node = body.firstChild;
  while (node) {
    const tag = node.localName?.toLowerCase();
    const skip = SKIP.has(tag) || node.nodeType === 1 && node.hasAttribute('hidden');
    if (!skip) {
      const chapter = labels?.get(node.nodeType === 1 ? node.getAttribute('id') || node.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'id') || node.getAttribute('name') : null);
      if (chapter) { flush(); label = chapter; }
      if (tag === 'pre') pre = true;
      if (BLOCK.has(tag)) append('\n\n');
      if (tag === 'br') append('\n');
      if (tag === 'img') {
        const path = imagePath(node.getAttribute('src'));
        if (path) images.push({ path, offset:length });
      }
      if (node.nodeType === 3 || node.nodeType === 4) append(pre ? node.data.replace(/\r\n?/g, '\n') : node.data.replace(/[\t\r\n\f ]+/g, ' '));
      if (tag !== 'img' && node.firstChild) { node = node.firstChild; continue; }
    }
    for (;;) {
      const endTag = node.localName?.toLowerCase();
      if (BLOCK.has(endTag)) append('\n\n');
      if (endTag === 'pre') pre = false;
      if (node.nextSibling) { node = node.nextSibling; break; }
      node = node.parentNode;
      if (node === body) { node = null; break; }
    }
  }
  flush();
  return sections;
}

async function readRaster(zip, item, limit) {
  if (!item || !Object.hasOwn(EPUB_COVER_TYPES, item.type)) return null;
  const size = zip.sizeOf(item.path);
  if (!size || size > limit) return null;
  const bytes = await zip.read(item.path, limit);
  return rasterBlob(bytes,item.type);
}

export function rasterBlob(bytes,type) {
  if (!Object.hasOwn(EPUB_COVER_TYPES, type)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = bytes.length >= 12 && (
    type === 'image/png' && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a
    || type === 'image/jpeg' && view.getUint16(0) === 0xffd8 && bytes[2] === 0xff
    || type === 'image/gif' && view.getUint32(0) === 0x47494638 && [55,57].includes(bytes[4]) && bytes[5] === 97
    || type === 'image/webp' && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250);
  return signature ? new Blob([bytes], { type }) : null;
}

async function readCover(zip, manifest, meta, assets, loaded) {
  const declared = [...manifest.values()].find(item => item.properties.includes('cover-image'));
  const legacyId = elements(meta, 'meta').find(node => node.getAttribute('name') === 'cover')?.getAttribute('content');
  const item = declared || manifest.get(legacyId);
  const cached = assets[loaded.get(item?.path)];
  return cached && cached.size <= MAX_EPUB_COVER_BYTES ? cached : readRaster(zip, item, MAX_EPUB_COVER_BYTES);
}

async function verifyEncryption(zip, xml, manifest) {
  if (zip.sizeOf('META-INF/encryption.xml') === undefined) return;
  const doc = await xml('META-INF/encryption.xml');
  const fontPaths = new Set([...manifest.values()].filter(item => /\.(?:otf|ttf|woff2?)$/i.test(item.path)).map(item => item.path));
  for (const item of elements(doc, 'EncryptedData')) {
    const algorithm = first(item, 'EncryptionMethod')?.getAttribute('Algorithm');
    const target = reference('', first(item, 'CipherReference')?.getAttribute('URI'));
    if (!['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'].includes(algorithm) || !fontPaths.has(target?.path)) {
      throw new Error('DRM 또는 암호화된 EPUB은 가져올 수 없습니다.');
    }
  }
}

export async function extractEpub(file, { signal, parseXml, decodeEntity }) {
  const zip = await openEpubZip(file, { signal });
  const xml = (path, limit = 2 * MiB) => readXml(zip, path, limit, parseXml, decodeEntity);
  const container = await xml('META-INF/container.xml');
  const rootFile = elements(container, 'rootfile').find(node => node.getAttribute('media-type') === 'application/oebps-package+xml');
  const packagePath = reference('', rootFile?.getAttribute('full-path'))?.path;
  if (!packagePath) throw invalid();
  const pkg = await xml(packagePath);
  const meta = first(pkg, 'metadata'), spine = first(pkg, 'spine'), list = first(pkg, 'manifest');
  if (pkg.documentElement.localName !== 'package' || !meta || !spine || !list) throw invalid();
  const refs = elements(spine, 'itemref');
  if (elements(meta, 'meta').some(node => node.getAttribute('property') === 'rendition:layout' && node.textContent.trim() === 'pre-paginated')
    || refs.some(node => tokens(node.getAttribute('properties')).includes('rendition:layout-pre-paginated'))) throw new Error('고정 레이아웃 EPUB은 아직 가져올 수 없습니다.');
  const manifest = new Map();
  for (const node of elements(list, 'item')) {
    const target = reference(packagePath, node.getAttribute('href'));
    const id = node.getAttribute('id');
    if (id && target && !target.fragment) manifest.set(id, { path:target.path, type:node.getAttribute('media-type'), properties:tokens(node.getAttribute('properties')) });
  }
  await verifyEncryption(zip, xml, manifest);
  const toc = await readToc(xml, manifest, spine);
  const name = file.name.replace(/\.epub$/i, '') || 'EPUB';
  const parts = [], seen = new Set(), illustrations = [], assets = [], loaded = new Map();
  const rasterItems = new Map([...manifest.values()].filter(item => Object.hasOwn(EPUB_COVER_TYPES, item.type)).map(item => [item.path, item]));
  let sourceBytes = 0, bodyBytes = 0, bodyChars = 0, imageBytes = 0, placements = 0;
  async function imageIndex(path) {
    if (loaded.has(path)) return loaded.get(path);
    let index = -1;
    if (assets.length < MAX_IMAGES) {
      const size = zip.sizeOf(path);
      if (size && size <= MAX_IMAGE_BYTES && imageBytes + size <= MAX_IMAGES_BYTES) {
        imageBytes += size; // A corrupt asset still consumes the inflation budget.
        const blob = await readRaster(zip, rasterItems.get(path), size).catch(() => null);
        signal?.throwIfAborted();
        if (blob) { index = assets.length; assets.push(blob); }
      }
    }
    loaded.set(path, index);
    return index;
  }
  for (const ref of refs) {
    signal?.throwIfAborted();
    if (ref.getAttribute('linear') === 'no') continue;
    const item = manifest.get(ref.getAttribute('idref'));
    if (!item) throw invalid();
    if (seen.has(item.path) || item.properties.includes('nav') || /^image\//.test(item.type)) continue;
    if (item.type !== 'application/xhtml+xml') throw invalid();
    seen.add(item.path);
    sourceBytes += zip.sizeOf(item.path) || 0;
    if (sourceBytes > MAX_READING_BYTES) throw tooLarge();
    const doc = await xml(item.path, 4 * MiB);
    const imagePath = src => {
      if (placements >= MAX_PLACEMENTS) return null;
      const target = reference(item.path, src);
      if (!target || target.fragment || !rasterItems.has(target.path)) return null;
      placements++;
      return target.path;
    };
    for (const section of documentSections(doc, toc.get(item.path), '본문 ' + seen.size, imagePath)) {
      const label = section.label.replace(/[<>]/g, '').trim() || '본문 ' + seen.size;
      const heading = `< EP.${parts.length + 1} : ${label} >\n\n`;
      const previousImages = illustrations.length;
      for (const image of section.images) {
        const index = await imageIndex(image.path);
        if (index >= 0) illustrations.push({ offset:bodyChars + heading.length + image.offset, index });
      }
      if (!section.text && illustrations.length === previousImages) continue;
      const text = heading + section.text + '\n\n';
      const bytes = enc.encode(text);
      bodyChars += text.length;
      bodyBytes += bytes.length;
      if (bodyBytes > MAX_BODY_BYTES || parts.length >= MAX_SECTIONS) throw tooLarge();
      parts.push(bytes);
    }
  }
  if (!parts.length) throw new Error('이 EPUB에는 가져올 텍스트 본문이 없습니다.');
  const coverBlob = await readCover(zip, manifest, meta, assets, loaded).catch(() => null);
  signal?.throwIfAborted();
  const metadata = {
    title:plain(first(meta, 'title')?.textContent, 300) || name,
    author:plain(elements(meta, 'creator').slice(0, 8).map(node => node.textContent).join(', '), 300),
    description:plain(first(meta, 'description')?.textContent, 4000),
    sourceLanguage:plain(first(meta, 'language')?.textContent, 40),
    tags:elements(meta, 'subject').slice(0, 30).map(node => plain(node.textContent, 100)).filter(Boolean)
  };
  return { name, parts, metadata, coverBlob, illustrations, assets };
}

export async function importLocalEpub(file, { signal } = {}) {
  let entity;
  const { name, parts, metadata, coverBlob, illustrations, assets } = await extractEpub(file, {
    signal,
    parseXml:source => new DOMParser().parseFromString(source, 'application/xml'),
    decodeEntity:(_name, value) => {
      // Only the matched reference reaches the textarea.
      entity ??= document.createElement('textarea');
      entity.innerHTML = value;
      return entity.value;
    }
  });
  const { importLocalFile } = await import('./library-store.mjs');
  const normalized = new File(parts, name + '.txt', { type:'text/plain;charset=utf-8' });
  return importLocalFile(normalized, 'utf-8', { signal, metadata, coverBlob, illustrations, assets, relativePath:file.webkitRelativePath });
}
