import { createLocalChapterParser } from '../local/chapter-parser.mjs';

export const EPUB_TYPE = 'application/epub+zip';
export const MAX_EPUB_TEXT_BYTES = 8 * 1024 ** 2;
export const MAX_EPUB_COVER_BYTES = 4 * 1024 ** 2;
export const EPUB_TEXT_LIMIT = 'EPUB으로 내보낼 본문은 최대 8 MiB입니다.';
export const EPUB_COVER_TYPES = Object.freeze({ 'image/jpeg':'jpg', 'image/png':'png', 'image/gif':'gif', 'image/webp':'webp' });
const DOC_CHARS = 128 * 1024;
const encode = new TextEncoder();
const xmlHeader = '<?xml version="1.0" encoding="utf-8"?>';
const escape = value => String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"']/g,
  char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' })[char]);
const entry = (name, text) => ({ name, buffer:encode.encode(text) });

function sections(text, title) {
  const parser = createLocalChapterParser();
  parser.append(text);
  const { chapters, truncated } = parser.finish();
  if (truncated || chapters.length > 4000) throw new Error('EPUB으로 내보낼 회차가 너무 많습니다.');
  if (!chapters.length) return [{ title, start:0, end:text.length }];
  const sections = [];
  if (text.slice(0, chapters[0].start).trim()) sections.push({ title, start:0, end:chapters[0].start });
  for (const chapter of chapters) {
    const newline = text.indexOf('\n', chapter.start);
    sections.push({ title:`${chapter.number} · ${chapter.title}`, start:newline < 0 ? chapter.end : newline + 1, end:chapter.end });
  }
  return sections;
}

function xhtml(title, lang, body, epub = false) {
  return xmlHeader + `<html xmlns="http://www.w3.org/1999/xhtml"${epub ? ' xmlns:epub="http://www.idpf.org/2007/ops"' : ''} xml:lang="${lang}" lang="${lang}"><head><title>${escape(title)}</title><link rel="stylesheet" href="book.css"/></head><body>${body}</body></html>`;
}

function normalizedIllustrations(raw, illustrations) {
  const sorted = [...illustrations].sort((a, b) => a.offset - b.offset);
  let removed = 0, newline = raw.indexOf('\r\n');
  return sorted.map(({ offset, index }) => {
    while (newline >= 0 && newline < offset) {
      removed++;
      newline = raw.indexOf('\r\n', newline + 2);
    }
    return { offset:offset - removed, index };
  });
}

function renderParagraphs(text) {
  return escape(text.trim()).split(/\n(?:[ \t]*\n)+/)
    .filter(Boolean).map(line => '<p>' + line.replaceAll('\n', '<br/>') + '</p>').join('');
}

export function createEpubEntries({ text, title, author, description, language, identifier, cover, modified, assets = [], illustrations = [], deferChapters = false }) {
  const raw = String(text ?? '');
  const body = raw.replace(/\r\n?/g, '\n');
  const name = String(title || 'Munloom').trim() || 'Munloom';
  const lang = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(language || '') ? language : 'und';
  const date = new Date(modified || Date.now()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const manifest = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="css" href="book.css" media-type="text/css"/>'];
  const chapters = [], spine = [], toc = [];
  const ext = Object.hasOwn(EPUB_COVER_TYPES, cover?.type) ? EPUB_COVER_TYPES[cover.type] : '';
  if (ext && cover.bytes?.length > 0 && cover.bytes.length <= MAX_EPUB_COVER_BYTES) {
    const href = 'cover.' + ext;
    manifest.push(`<item id="cover-image" href="${href}" media-type="${cover.type}" properties="cover-image"/>`,
      '<item id="cover-page" href="cover.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="cover-page" linear="no"/>');
    chapters.push({ name:'EPUB/' + href, buffer:cover.bytes }, entry('EPUB/cover.xhtml',
      xhtml(name, lang, `<div class="cover"><img src="${href}" alt="${escape(name)}"/></div>`)));
  }
  const imagePaths = assets.map(({ type, bytes, size, loadBuffer }, index) => {
    const id = 'illustration-' + (index + 1);
    const href = 'images/' + id + '.' + EPUB_COVER_TYPES[type];
    manifest.push(`<item id="${id}" href="${href}" media-type="${type}"/>`);
    chapters.push({ name:'EPUB/' + href, store:true, ...(loadBuffer ? { loadBuffer, bytes:size } : { buffer:bytes }) });
    return href;
  });
  const placements = normalizedIllustrations(raw, illustrations);
  let illustration = 0;
  for (const section of sections(body, name)) {
    let start = section.start, part = 0;
    do {
      let end = Math.min(start + DOC_CHARS, section.end);
      if (end < section.end) {
        const breakAt = body.lastIndexOf('\n', end);
        if (breakAt > start) end = breakAt + 1;
        else if (/^[\uD800-\uDBFF]$/.test(body[end - 1])) end--;
      }
      const id = 'chapter-' + (toc.length + 1), href = id + '.xhtml';
      const label = part++ ? `${section.title} (${part})` : section.title;
      const partStart=start, partEnd=end, first=illustration;
      // Boundary anchors belong to the next part, except at the end of the book.
      while(illustration<placements.length&&(placements[illustration].offset<partEnd||partEnd===body.length))illustration++;
      const last=illustration;
      const render=()=>{
        let paragraphs='', cursor=partStart;
        for(let i=first;i<last;i++){
          const { offset,index }=placements[i];
          const position=Math.max(cursor,offset);
          paragraphs+=renderParagraphs(body.slice(cursor,position))
            + `<div class="illustration"><img src="${imagePaths[index]}" alt=""/></div>`;
          cursor=position;
        }
        paragraphs+=renderParagraphs(body.slice(cursor,partEnd));
        return xhtml(label,lang,`<h1>${escape(label)}</h1>`+paragraphs);
      };
      const partName='EPUB/'+href;
      chapters.push(deferChapters?{name:partName,loadBuffer:()=>encode.encode(render())}:entry(partName,render()));
      manifest.push(`<item id="${id}" href="${href}" media-type="application/xhtml+xml"/>`);
      spine.push(`<itemref idref="${id}"/>`);
      toc.push(`<li><a href="${href}">${escape(label)}</a></li>`);
      start = end;
    } while (start < section.end);
  }
  return [
    { ...entry('mimetype', EPUB_TYPE), store:true },
    entry('META-INF/container.xml', xmlHeader + '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    entry('EPUB/package.opf', xmlHeader + `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">${escape(identifier)}</dc:identifier><dc:title>${escape(name)}</dc:title><dc:language>${lang}</dc:language>${author ? '<dc:creator>' + escape(author) + '</dc:creator>' : ''}${description ? '<dc:description>' + escape(description) + '</dc:description>' : ''}<meta property="dcterms:modified">${date}</meta></metadata><manifest>${manifest.join('')}</manifest><spine>${spine.join('')}</spine></package>`),
    entry('EPUB/book.css', 'body{line-height:1.65}h1{line-height:1.3;font-size:1.3em}p{margin:0 0 1em;overflow-wrap:anywhere}.cover{text-align:center}.cover img{max-width:100%;height:auto}'
      + (assets.length ? '.illustration{text-align:center}.illustration img{max-width:100%;height:auto}' : '')),
    entry('EPUB/nav.xhtml', xhtml(name, lang, '<nav epub:type="toc" id="toc"><h1>' + escape(name) + '</h1><ol>' + toc.join('') + '</ol></nav>', true)),
    ...chapters
  ];
}
