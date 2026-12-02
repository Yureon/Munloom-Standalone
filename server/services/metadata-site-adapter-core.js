"use strict";
const node_crypto_1 = require("node:crypto");

const METADATA_ADAPTER_CPU_GUARD_PASS = 'v672-metadata-adapter-cpu-guard-pass';
const NORMALIZE_CACHE_MAX = 2048;
const JSON_DOCUMENT_MAX_COUNT = 32;
const JSON_DOCUMENT_MAX_TOTAL_BYTES = 8 * 1024 * 1024;
const normalizeCache = new Map();
const NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', hellip: '…'
};
function decodeHtmlEntities(value) {
    return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (_match, entity) => {
        if (entity.startsWith('#x') || entity.startsWith('#X')) {
            const code = Number.parseInt(entity.slice(2), 16);
            return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        }
        if (entity.startsWith('#')) {
            const code = Number.parseInt(entity.slice(1), 10);
            return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        }
        return NAMED_ENTITIES[entity.toLowerCase()] ?? '';
    });
}
function cleanText(value, maximum = 5000) {
    if (typeof value !== 'string')
        return '';
    return decodeHtmlEntities(value)
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maximum);
}
const AUTHOR_UI_SUFFIX_PATTERN = /\s+(?:선호\s*작(?:품)?(?:\s*(?:알림|등록|추가))?|관심\s*작품(?:\s*(?:등록|추가))?|관심\s*작가|작품\s*정보|상세\s*정보|작품\s*소개|작가\s*(?:홈|정보|프로필)|연재본\s*보기|무료로\s*첫\s*권\s*보기|첫\s*화\s*보기|알림\s*(?:설정|받기)|구독\s*(?:하기)?|찜\s*(?:하기)?|좋아요(?:\s*\d+)?|관심(?:\s*\d+)?\s+공유|연관\s*콘텐츠|세트\s*보기|단행본\s*보기|연재상태|카테고리|태그|키워드|해시태그|공지|가격\s*정보|평점|총\s*\d+\s*(?:화|편|권))(?:\s+.*)?$/iu;
const AUTHOR_UI_ONLY_PATTERN = /^(?:작가|글|글쓴이|저자|원작|writer|author|선호\s*작(?:품)?|관심\s*작품|관심\s*작가|작품\s*정보|상세\s*정보|작품\s*소개|연재본\s*보기|무료로\s*첫\s*권\s*보기|알림|구독|찜|좋아요|공유|완결|연재중?|장르|이용가)$/iu;
function cleanMetadataAuthor(value, maximum = 300) {
    const author = cleanText(value, Math.max(500, Number(maximum) || 300))
        // Treat `글` as a role label only when it is syntactically separated from
        // the actual name. Authors such as `글이술술` are legitimate names and
        // must not lose their first syllable during provider normalization.
        .replace(/^(?:(?:작가|글쓴이|저자|원작|writer|author)\s*(?:[:：|·/-]\s*)?|글(?:\s+|[:：|·/-]\s*))/iu, '')
        .replace(AUTHOR_UI_SUFFIX_PATTERN, '')
        .replace(/\s+#.*$/u, '')
        .replace(/^[|·,:：/\-]+|[|·,:：/\-]+$/gu, '')
        .replace(/\s+/gu, ' ')
        .trim()
        .slice(0, Math.max(1, Number(maximum) || 300));
    if (!author || AUTHOR_UI_ONLY_PATTERN.test(author)) return null;
    if (/@(?:txt|in_txt|serviceType)@|바로가기|자동완성|작품명\s*[·ㆍ]?\s*작가명|출판사명\s*검색/iu.test(author)) return null;
    if (!/[\p{L}\p{N}]/u.test(author)) return null;
    return author;
}
function normalizeMatchText(value) {
    const source = typeof value === 'string' ? value : String(value == null ? '' : value);
    if (source.length <= 1000 && normalizeCache.has(source)) {
        const cached = normalizeCache.get(source);
        normalizeCache.delete(source);
        normalizeCache.set(source, cached);
        return cached;
    }
    const normalized = source.normalize('NFKC').toLocaleLowerCase('ko-KR')
        .replace(/\.(?:txt|text)$/i, '')
        .replace(/[\[({<][^\])}>]{0,40}(?:완결|연재|웹소설|단행본|합본|개정판|19세|완전판|이용권|독점|선공개)[^\])}>]{0,40}[\])}>]/gi, ' ')
        .replace(/(?:^|\s)(?:완결|연재중?|웹소설|단행본|합본|외전|본편|개정판)(?:\s|$)/gi, ' ')
        .replace(/\b\d{1,5}\s*[-~–]\s*\d{1,5}\s*(?:화|편|권)/gi, ' ')
        .replace(/\b\d{1,5}\s*(?:화|편|권)/gi, ' ')
        .replace(/[^\p{L}\p{N}]+/gu, '')
        .trim();
    if (source.length <= 1000) {
        normalizeCache.set(source, normalized);
        while (normalizeCache.size > NORMALIZE_CACHE_MAX) normalizeCache.delete(normalizeCache.keys().next().value);
    }
    return normalized;
}
function bigramsNormalized(normalized) {
    if (normalized.length < 2)
        return normalized ? [normalized] : [];
    const output = new Array(Math.max(0, normalized.length - 1));
    for (let index = 0; index < normalized.length - 1; index += 1)
        output[index] = normalized.slice(index, index + 2);
    return output;
}
function diceSimilarityNormalized(left, right) {
    const a = bigramsNormalized(left);
    const b = bigramsNormalized(right);
    if (!a.length || !b.length)
        return 0;
    const counts = new Map();
    for (const item of a)
        counts.set(item, (counts.get(item) ?? 0) + 1);
    let intersection = 0;
    for (const item of b) {
        const count = counts.get(item) ?? 0;
        if (count <= 0)
            continue;
        counts.set(item, count - 1);
        intersection += 1;
    }
    return (2 * intersection) / (a.length + b.length);
}
function metadataTitleSimilarity(left, right) {
    const a = normalizeMatchText(left);
    const b = normalizeMatchText(right);
    if (!a || !b)
        return 0;
    if (a === b)
        return 1;
    const longer = Math.max(a.length, b.length);
    const shorter = Math.min(a.length, b.length);
    const containment = a.includes(b) || b.includes(a);
    const containmentScore = containment ? Math.max(0.76, Math.min(0.96, shorter / longer)) : 0;
    return Math.max(containmentScore, diceSimilarityNormalized(a, b));
}
function metadataCandidateMatchScore(expectedTitle, expectedAuthor, candidateTitle, candidateAuthor) {
    const titleScore = metadataTitleSimilarity(expectedTitle, candidateTitle);
    let score = titleScore * 0.9;
    const safeCandidateAuthor = cleanMetadataAuthor(candidateAuthor, 300);
    if (expectedAuthor && safeCandidateAuthor)
        score += metadataTitleSimilarity(expectedAuthor, safeCandidateAuthor) * 0.1;
    else
        score += 0.05;
    return Math.max(0, Math.min(1, Math.round(score * 1000) / 1000));
}
function parseAttributes(source) {
    const attributes = {};
    for (const match of source.matchAll(/([:\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
        const key = (match[1] ?? '').toLowerCase();
        if (!key)
            continue;
        attributes[key] = decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? '');
    }
    return attributes;
}
function metaMap(html) {
    const result = new Map();
    for (const match of html.matchAll(/<meta\b([^>]*)>/gi)) {
        const attributes = parseAttributes(match[1] ?? '');
        const key = (attributes.property ?? attributes.name ?? '').toLowerCase();
        const content = attributes.content ?? '';
        if (key && content && !result.has(key))
            result.set(key, content);
    }
    return result;
}
function jsonDocuments(html) {
    const documents = [];
    let parsedBytes = 0;
    const trimmed = html.trim();
    if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && trimmed.length <= JSON_DOCUMENT_MAX_TOTAL_BYTES) {
        try {
            documents.push(JSON.parse(trimmed));
            parsedBytes += Buffer.byteLength(trimmed, 'utf8');
        }
        catch { /* handled by caller when JSON is required */ }
    }
    if (documents.length >= JSON_DOCUMENT_MAX_COUNT || parsedBytes >= JSON_DOCUMENT_MAX_TOTAL_BYTES) return documents;
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        if (documents.length >= JSON_DOCUMENT_MAX_COUNT || parsedBytes >= JSON_DOCUMENT_MAX_TOTAL_BYTES) break;
        const attributes = parseAttributes(match[1] ?? '');
        const raw = (match[2] ?? '').trim();
        if (!raw || raw.length > 4 * 1024 * 1024)
            continue;
        const type = (attributes.type ?? '').toLowerCase();
        const likelyJson = type.includes('json') || attributes.id === '__NEXT_DATA__' || raw.startsWith('{') || raw.startsWith('[');
        if (!likelyJson)
            continue;
        const bytes = Buffer.byteLength(raw, 'utf8');
        if (parsedBytes + bytes > JSON_DOCUMENT_MAX_TOTAL_BYTES) break;
        try {
            documents.push(JSON.parse(raw));
            parsedBytes += bytes;
        }
        catch { /* ignored: unrelated inline script */ }
    }
    return documents;
}
function objectRecords(value, maximum = 20_000) {
    const limit = Math.max(1, Math.min(100_000, Number(maximum) || 20_000));
    const queueLimit = Math.max(limit, Math.min(400_000, limit * 4));
    const output = [];
    const queue = [value];
    let cursor = 0;
    const seen = new Set();
    while (cursor < queue.length && output.length < limit) {
        const current = queue[cursor++];
        if (!current || typeof current !== 'object')
            continue;
        if (seen.has(current))
            continue;
        seen.add(current);
        if (Array.isArray(current)) {
            for (let index = 0; index < current.length && queue.length < queueLimit; index += 1)
                queue.push(current[index]);
            continue;
        }
        const record = current;
        output.push(record);
        for (const key of Object.keys(record)) {
            if (queue.length >= queueLimit) break;
            queue.push(record[key]);
        }
    }
    return output;
}
function firstString(record, keys, maximum = 5000) {
    for (const key of keys) {
        const value = record[key];
        if (typeof value === 'string') {
            const text = cleanText(value, maximum);
            if (text)
                return text;
        }
        if (typeof value === 'number' && Number.isFinite(value))
            return String(value);
        if (Array.isArray(value)) {
            const joined = value.map((item) => {
                if (typeof item === 'string')
                    return cleanText(item, maximum);
                if (item && typeof item === 'object')
                    return firstString(item, ['name', 'title', 'label'], maximum);
                return '';
            }).filter(Boolean).join(', ');
            if (joined)
                return joined.slice(0, maximum);
        }
        if (value && typeof value === 'object') {
            const nested = firstString(value, ['name', 'title', 'label', 'text', 'value'], maximum);
            if (nested)
                return nested;
        }
    }
    return '';
}
function textList(value, maximumItems = 30) {
    const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,|>#/]/) : value ? [value] : [];
    const output = [];
    const seen = new Set();
    for (const item of items) {
        let text = '';
        if (typeof item === 'string')
            text = cleanText(item, 100);
        else if (item && typeof item === 'object')
            text = firstString(item, ['name', 'title', 'label', 'text'], 100);
        const normalized = text.replace(/^#/, '').trim();
        const key = normalized.toLocaleLowerCase('ko-KR');
        if (!normalized || seen.has(key))
            continue;
        seen.add(key);
        output.push(normalized);
        if (output.length >= maximumItems)
            break;
    }
    return output;
}
function firstList(record, keys) {
    for (const key of keys) {
        const list = textList(record[key]);
        if (list.length)
            return list;
    }
    return [];
}
function statusFrom(...values) {
    const text = values.map((value) => cleanText(typeof value === 'string' ? value : JSON.stringify(value ?? ''), 500)).join(' ').toLocaleLowerCase('ko-KR');
    if (/완결|\b(?:completed?|finished|ended)\b/.test(text))
        return 'completed';
    if (/휴재|hiatus|paused/.test(text))
        return 'hiatus';
    if (/연재|ongoing|serializing|serial/.test(text))
        return 'ongoing';
    return null;
}
function providerDocumentGate(html, providerName, options = {}) {
    const text = cleanText(String(html || ''), 60000);
    if (/captcha|recaptcha|cf-chl-|cloudflare\s*(?:ray|challenge)|자동화된\s*요청|비정상적인\s*접근|접근(?:이|을)?\s*제한|요청이\s*차단|잠시\s*후\s*다시\s*(?:시도|이용)/iu.test(text)) {
        throw Object.assign(new Error(`${providerName}가 자동화 요청 또는 접근을 제한했습니다.`), { code:options.blockCode || 'METADATA_PROVIDER_ACCESS_BLOCKED' });
    }
    if (options.ignoreAgeVerification !== true && /(?:성인|연령|본인)\s*(?:인증|확인).*?(?:필요|완료|진행|요구)|19세\s*이상.*?(?:이용|열람)|서비스 이용을 위해 연령 확인이 필요/iu.test(text)) {
        throw Object.assign(new Error(`${providerName} 성인·본인 인증이 필요합니다.`), { code:'METADATA_PLAYWRIGHT_AGE_VERIFICATION_REQUIRED' });
    }
    if (/로그인\s*(?:후|이)\s*(?:이용|필요)|로그인이\s*필요|회원\s*로그인|nidlogin/iu.test(text) && !/property=["']og:title["']/iu.test(String(html || ''))) {
        throw Object.assign(new Error(`${providerName} 로그인이 필요합니다.`), { code:'METADATA_PLAYWRIGHT_LOGIN_REQUIRED' });
    }
}
function detailMetadataScore(item) {
    if (!item || typeof item !== 'object') return 0;
    return Number(Boolean(item.title)) * 3 + Number(Boolean(item.author)) * 2 + Number(Boolean(item.synopsis)) * 4
        + Math.min(3, (item.genres || []).length) + Math.min(3, (item.tags || []).length)
        + Number(Boolean(item.publicationStatus)) + Number(Boolean(item.publicationYear)) + Number(Boolean(item.coverUrl)) * 2;
}
function isDetailMetadataSufficient(item) {
    return detailMetadataScore(item) >= 9 && Boolean(item.title) && Boolean(item.synopsis || item.author);
}
function needsDetailFieldEnrichment(item, options = {}) {
    if (!isDetailMetadataSufficient(item)) return true;
    const genres = Array.isArray(item.genres) ? item.genres.filter(Boolean) : [];
    const tags = Array.isArray(item.tags) ? item.tags.filter(Boolean) : [];
    if (options.requireCover === true && !item.coverUrl) return true;
    if (options.requireGenre === true && !genres.length) return true;
    if (options.requireTags === true && !tags.length) return true;
    if (options.requireClassification === true && !genres.length && !tags.length) return true;
    return false;
}
function mergeDetailMetadata(items, overrides = {}) {
    const parsed = (Array.isArray(items) ? items : []).filter(Boolean).sort((a, b) => detailMetadataScore(b) - detailMetadataScore(a));
    if (!parsed.length) return null;
    const primary = parsed[0];
    const first = (key) => primary[key] || parsed.find((item) => item[key])?.[key] || null;
    const coverUrl = parsed.map((item) => item.coverUrl).find((value) => absoluteHttpsUrl(value || '', primary.sourceUrl || overrides.sourceUrl || 'https://example.invalid')) || null;
    return {
        ...primary,
        ...overrides,
        title:first('title'),
        author:cleanMetadataAuthor(first('author'), 300),
        synopsis:first('synopsis'),
        genres:mergeUniqueText(...parsed.map((item) => item.genres || [])),
        tags:mergeUniqueText(...parsed.map((item) => item.tags || [])),
        publicationStatus:first('publicationStatus'),
        publicationYear:first('publicationYear'),
        sourceLanguage:first('sourceLanguage') || 'ko',
        coverUrl,
        rawSha256:(0, node_crypto_1.createHash)('sha256').update(parsed.map((item) => item.rawSha256 || '').join('\n')).digest('hex')
    };
}
function parseDetailDocumentList(adapter, documents, sourceUrl, remoteId, descriptionMax, canonicalSource) {
    const parsed = [];
    let deferredAccessError = null;
    for (const document of Array.isArray(documents) ? documents : []) {
        try {
            const item = adapter.parseDetail(document.body, document.finalUrl || document.requestUrl || sourceUrl, descriptionMax);
            if (item) parsed.push(item);
        } catch (error) {
            if (error && ['METADATA_PLAYWRIGHT_LOGIN_REQUIRED','METADATA_PLAYWRIGHT_AGE_VERIFICATION_REQUIRED','METADATA_PROVIDER_ACCESS_BLOCKED','METADATA_MUNPIA_ACCESS_BLOCKED'].includes(error.code)) {
                deferredAccessError = deferredAccessError || error;
                continue;
            }
            throw error;
        }
    }
    if (!parsed.length && deferredAccessError) throw deferredAccessError;
    return mergeDetailMetadata(parsed, {
        remoteId:String(remoteId || parsed[0]?.remoteId || ''),
        sourceUrl:canonicalSource || parsed[0]?.sourceUrl || sourceUrl
    });
}
function shouldFetchDetailFallbackFor(adapter, documents, sourceUrl, remoteId, descriptionMax, requirements = {}) {
    const list = Array.isArray(documents) ? documents : [];
    if (!list.length) return true;
    try {
        const merged = parseDetailDocumentList(adapter, list, sourceUrl, remoteId, descriptionMax, sourceUrl);
        return needsDetailFieldEnrichment(merged, requirements);
    } catch {
        // A blocked/guest/mobile variant must not prevent a later authenticated
        // or alternate-device detail request from recovering the same URL.
        return true;
    }
}
function absoluteHttpsUrl(value, baseUrl) {
    if (!value)
        return null;
    try {
        const url = new URL(value, baseUrl);
        return url.protocol === 'https:' ? url.toString() : null;
    }
    catch {
        return null;
    }
}
function strictHttpsUrl(value) {
    if (typeof value !== 'string' || value.trim().length < 8 || value.trim().length > 2000)
        return null;
    try {
        const url = new URL(value.trim());
        if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443'))
            return null;
        // Fragments never reach the provider. Drop them before canonicalizing a
        // recognized detail URL instead of rejecting a user-pasted share link.
        url.hash = '';
        return url;
    }
    catch {
        return null;
    }
}
function hasOnlySearchParams(url, allowed) {
    for (const key of url.searchParams.keys())
        if (!allowed.has(key))
            return false;
    return true;
}

function mergeUniqueText(...groups) {
    const output = [];
    const seen = new Set();
    for (const group of groups) {
        for (const value of group) {
            const text = cleanText(value, 100).trim();
            const key = text.toLocaleLowerCase('ko-KR');
            if (!text || seen.has(key))
                continue;
            seen.add(key);
            output.push(text);
            if (output.length >= 30)
                return output;
        }
    }
    return output;
}

module.exports = {
  METADATA_ADAPTER_CPU_GUARD_PASS,
  decodeHtmlEntities,
  cleanText,
  cleanMetadataAuthor,
  normalizeMatchText,
  bigramsNormalized,
  diceSimilarityNormalized,
  metadataTitleSimilarity,
  metadataCandidateMatchScore,
  parseAttributes,
  metaMap,
  jsonDocuments,
  objectRecords,
  firstString,
  textList,
  firstList,
  statusFrom,
  providerDocumentGate,
  detailMetadataScore,
  isDetailMetadataSufficient,
  needsDetailFieldEnrichment,
  mergeDetailMetadata,
  parseDetailDocumentList,
  shouldFetchDetailFallbackFor,
  absoluteHttpsUrl,
  strictHttpsUrl,
  hasOnlySearchParams,
  mergeUniqueText,
};
