"use strict";
// Pure, bounded extraction. Download allowlists, DNS pinning and byte limits
// remain the responsibility of the existing transport/cover service.
module.exports = function createDetailImageCandidates({parseAttributes, absoluteHttpsUrl, cleanText, metadataTitleSimilarity}) {
  const decorative = value => /(?:logo|avatar|profile|icon|favicon|placeholder|spinner|sprite|badge|banner|loading)/iu.test(String(value || ''));
  function primaryDetailHtml(html) {
    const source = String(html || '').slice(0, 4 * 1024 * 1024);
    const body = source.match(/<main\b[^>]*>([\s\S]*?)<\/main>/iu)?.[1]
      ?? source.match(/<body\b[^>]*>([\s\S]*?)<\/body>/iu)?.[1] ?? source;
    const stack = []; let blocked = 0, output = '', offset = 0;
    for (const match of body.matchAll(/<\/?([a-z][a-z0-9-]*)\b[^>]*>/giu)) {
      if (!blocked) output += body.slice(offset, match.index);
      const tag = match[1].toLowerCase(), closing = match[0].startsWith('</');
      if (closing) {
        const index = stack.map(item => item.tag).lastIndexOf(tag);
        if (index >= 0) { for (const item of stack.splice(index)) if (item.blocked) blocked--; }
        if (!blocked) output += match[0];
      } else {
        const attrs = parseAttributes(match[0]);
        const marker = `${attrs.id || ''} ${attrs.class || ''} ${attrs['data-role'] || ''}`;
        const exclude = /^(?:header|footer|nav|aside|script|style)$/u.test(tag)
          || /(?:^|[\s_-])(?:related|recommend(?:ation|ed)?|review|comment|similar)(?:$|[\s_-])/iu.test(marker);
        if (!blocked && !exclude) output += match[0];
        if (!/^(?:img|source|br|hr|meta|link|input|wbr)$/u.test(tag) && !match[0].endsWith('/>')) {
          stack.push({tag, blocked:exclude}); if (exclude) blocked++;
        }
      }
      offset = match.index + match[0].length;
    }
    if (!blocked) output += body.slice(offset);
    return output;
  }
  function imageUrls(attributes, baseUrl) {
    const values = ['data-src','data-original','data-original-src','data-lazy-src','data-image','data-cover','data-url'].map(key => attributes[key]);
    for (const key of ['data-srcset','srcset']) {
      values.push(...String(attributes[key] || '').split(',').map(value => value.trim().split(/\s+/u)[0]));
    }
    values.push(attributes.src);
    return [...new Set(values.map(value => absoluteHttpsUrl(value || '', baseUrl)).filter(value => value && !decorative(value)))].slice(0, 3);
  }
  function bodyCoverUrls(html, baseUrl, title, {allowNearbySource = false} = {}) {
    const scope = primaryDetailHtml(html), candidates = [];
    const heading = scope.search(/<h1\b/iu);
    let scanned = 0;
    const ancestors = [];
    for (const match of scope.matchAll(/<\/?([a-z][a-z0-9-]*)\b([^>]*)>/giu)) {
      const tag = match[1].toLowerCase();
      if (match[0].startsWith('</')) {const index=ancestors.map(item=>item.tag).lastIndexOf(tag); if(index>=0)ancestors.splice(index); continue;}
      const attrs = parseAttributes(match[2]);
      if (!['img','source'].includes(tag)) {
        if (!['br','hr','meta','link','input','wbr'].includes(tag) && !match[0].endsWith('/>')) ancestors.push({tag,marker:`${attrs.id || ''} ${attrs.class || ''}`});
        continue;
      }
      if (++scanned > 256) break;
      const attributes = parseAttributes(match[2]);
      const marker = `${attributes.id || ''} ${attributes.class || ''} ${attributes['data-role'] || ''} ${ancestors.map(item=>item.marker).join(' ')}`;
      const label = cleanText(attributes.alt || attributes.title || attributes['aria-label'] || '', 500);
      if (decorative(marker) || decorative(label)) continue;
      const score = title && label ? metadataTitleSimilarity(title, label) : 0;
      const nearby = heading >= 0 && Math.abs(match.index - heading) <= 2000;
      if (score < 0.8 && !/(?:cover|book[-_]?image|novel[-_]?image|poster)/iu.test(marker)
          && !(allowNearbySource && nearby && match[1].toLowerCase() === 'source')) continue;
      for (const url of imageUrls(attributes, baseUrl)) candidates.push({url, score:score * 100 + Number(nearby) * 10});
    }
    return [...new Set(candidates.sort((a,b) => b.score-a.score).map(item => item.url))].slice(0, 3);
  }
  function detailCoverCandidates(meta, html, baseUrl, title, options) {
    const urls = ['og:image:secure_url','og:image','twitter:image','twitter:image:src']
      .map(key => absoluteHttpsUrl(meta.get(key) || '', baseUrl)).filter(value => value && !decorative(value));
    const body = bodyCoverUrls(html, baseUrl, title, options);
    return [...new Set([...new Set(urls)].slice(0, body.length ? 2 : 3).concat(body))].slice(0, 3);
  }
  return {primaryDetailHtml, imageUrls, bodyCoverUrls, detailCoverCandidates};
};
