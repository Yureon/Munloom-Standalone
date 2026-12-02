"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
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
        // Illustrated ZIP packaging is not part of the work's title. Strip only
        // the terminal packaging marker, leaving genuine in-title words intact.
        .replace(/(?:[_\s]*txt\s*(?:\+\s*|\s+)일러스트)(?:\.zip)?\s*$/iu, '')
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

module.exports = {
  METADATA_ADAPTER_CPU_GUARD_PASS,
  JSON_DOCUMENT_MAX_COUNT,
  JSON_DOCUMENT_MAX_TOTAL_BYTES,
  decodeHtmlEntities,
  cleanText,
  cleanMetadataAuthor,
  normalizeMatchText,
  metadataTitleSimilarity,
  metadataCandidateMatchScore
};
