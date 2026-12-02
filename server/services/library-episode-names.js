const { isIllustratedBundle, isComicArchive } = require('./illustrated-bundle-service');
const { stripSuffix } = require('./illustrated-presets');
const { isConvertedBookPath } = require('./epub-content-service');
const isStandaloneBook = value => isIllustratedBundle(value) || isConvertedBookPath(value) || isComicArchive(value);

const EPISODE_SEQUENCE_KOREAN_NUMBERED = String.raw`(?:제\s*)?\d{1,7}\s*(?:화|회|편|장|권|부)`;
const EPISODE_SEQUENCE_LATIN_NUMBERED = String.raw`(?:vol(?:ume)?|book|ep|episode|chapter|chap|ch)\s*[.\-_:：]?\s*[\divxlcdm]{1,12}`;
const EPISODE_SEQUENCE_SPECIAL = String.raw`(?:prologue|epilogue|interlude|extra|side\s*story|프롤로그|에필로그|막간|외전|번외|서장|종장)(?:\s*\d{1,4})?`;
const EPISODE_SEQUENCE_MARKER = String.raw`(?:${EPISODE_SEQUENCE_KOREAN_NUMBERED}|${EPISODE_SEQUENCE_LATIN_NUMBERED}|${EPISODE_SEQUENCE_SPECIAL})`;
const EPISODE_SEQUENCE_PREFIXED_PATTERN = new RegExp(String.raw`^(.{1,200}?)[\s._-]+${EPISODE_SEQUENCE_MARKER}(?:\s*[-_.:：]?\s*.*)?$`, 'iu');
const EPISODE_SEQUENCE_NUMERIC_SUFFIX_PATTERN = /^(.{2,200}?)[\s._-]+0*(\d{1,4})$/u;
const EPISODE_SEQUENCE_RANGE_LIKE = /\d\s*[-~～–—]\s*\d/u;
const EPISODE_VOLUME_SERIES_PATTERN = /^(.{2,200}?)(?:\s*[\[(（]\s*|\s*)0*(\d{1,4})\s*(?:권|book|vol(?:ume)?)\s*[\])）]?$/iu;
const EPISODE_RANGE_SEGMENT_PATTERN = /^(.{2,200}?)\s+0*(\d{1,4})\s+0*(\d{1,7})\s*[-~～–—]\s*0*(\d{1,7})(?:\s*(?:화|회|편|장))?$/iu;

function createLibraryEpisodeNameHelpers({ collator }) {
  function isTxtDirEntry(entry) {
    return !!(entry && entry.isFile && entry.isFile() && entry.name && (entry.name.toLowerCase().endsWith('.txt') || isStandaloneBook(entry.name)));
  }

  function sanitizeNodeName(name) {
    const s = String(name || '').trim();
    if (!s) return '';
    if (s.includes('/') || s.includes('\\')) return '';
    if (s === '.' || s === '..') return '';
    if (/[<>:"|?*\x00-\x1F]/.test(s)) return '';
    return s;
  }

  function normalizeTxtBaseName(name) {
    const clean = sanitizeNodeName(name);
    if (!clean) return '';
    const base=stripSuffix(clean);return base!==clean?base:clean.replace(/\.txt$/iu, '');
  }

  function isLikelyEpisodeFileName(name) {
    if (isStandaloneBook(name)) return false;
    const base = normalizeTxtBaseName(name);
    if (!base) return false;

    return (
      /^(?:\d{1,4})$/.test(base) ||
      /^(?:\d{1,4})\s*(?:화|회|편|장|권|부)$/.test(base) ||
      /^(?:제\s*)?\d{1,4}\s*(?:화|회|편|장|권|부)$/.test(base) ||
      /^(?:제\s*)?\d{1,4}\s*(?:화|회|편|장|권|부)(?:\s*[-_.:：)）\]]?\s*.+)$/i.test(base) ||
      /^(?:[[(（]?\s*(?:제\s*)?\d{1,4}\s*(?:화|회|편|장|권|부)\s*[\])）]?)(?:\s*[-_.:：]?\s*.+)?$/i.test(base) ||
      /^(?:vol(?:ume)?|book)\s*[.:-]?\s*\d{1,4}(?:\s*[-_.:：]?\s*.+)?$/i.test(base) ||
      /^(?:ep|episode|chapter|ch)\s*[.:-]?\s*[\divxlcdm]+(?:\s*[-_.:：]?\s*.+)?$/i.test(base) ||
      /^(?:prologue|epilogue|interlude|extra|side\s*story|프롤로그|에필로그|막간|외전|번외|서장|종장)$/.test(base)
    );
  }

  function cleanDerivedEpisodeTitle(value) {
    return String(value || '').normalize('NFKC').trim().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').slice(0, 300);
  }

  function normalizeDerivedEpisodeTitle(value) {
    return cleanDerivedEpisodeTitle(value).toLocaleLowerCase('ko-KR');
  }

  function analyzePrefixedEpisodeFileName(name) {
    const base = normalizeTxtBaseName(name).normalize('NFKC').trim();
    if (!base) return null;
    const volumeSeries = base.match(EPISODE_VOLUME_SERIES_PATTERN);
    if (volumeSeries) {
      const title = cleanDerivedEpisodeTitle(volumeSeries[1] || '');
      const number = Number.parseInt(volumeSeries[2] || '', 10);
      if (title && Number.isSafeInteger(number) && number > 0) {
        return { title, key:normalizeDerivedEpisodeTitle(title), number, kind:'volume-series' };
      }
    }
    const rangeSegment = base.match(EPISODE_RANGE_SEGMENT_PATTERN);
    if (rangeSegment) {
      const title = cleanDerivedEpisodeTitle(rangeSegment[1] || '');
      const part = Number.parseInt(rangeSegment[2] || '', 10);
      const start = Number.parseInt(rangeSegment[3] || '', 10);
      const end = Number.parseInt(rangeSegment[4] || '', 10);
      if (title && Number.isSafeInteger(part) && Number.isSafeInteger(start) && Number.isSafeInteger(end) && end >= start) {
        return { title, key:normalizeDerivedEpisodeTitle(title), number:part, start, end, kind:'range-segment' };
      }
    }
    const match = base.match(EPISODE_SEQUENCE_PREFIXED_PATTERN);
    if (!match) return null;
    const title = cleanDerivedEpisodeTitle(match[1] || '');
    return title ? { title, key:normalizeDerivedEpisodeTitle(title), kind:'filename-prefix' } : null;
  }

  function analyzeNumericSuffixEpisodeFileName(name) {
    const base = normalizeTxtBaseName(name).normalize('NFKC').trim();
    if (!base || EPISODE_SEQUENCE_RANGE_LIKE.test(base) || new RegExp(EPISODE_SEQUENCE_MARKER, 'iu').test(base)) return null;
    const match = base.match(EPISODE_SEQUENCE_NUMERIC_SUFFIX_PATTERN);
    if (!match) return null;
    const title = cleanDerivedEpisodeTitle(match[1] || '');
    const number = Number.parseInt(match[2] || '', 10);
    if (!title || /\d$/u.test(title) || !Number.isSafeInteger(number) || number < 0 || number > 9999) return null;
    return { title, key:normalizeDerivedEpisodeTitle(title), number, kind:'numeric-suffix' };
  }

  function qualifiesNumericSuffixSequence(numbers, rowCount) {
    if (rowCount < 3 || rowCount > 500 || numbers.length !== rowCount) return false;
    const ordered = numbers.slice().sort((a, b) => a - b);
    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    if (first !== 0 && first !== 1) return false;
    const span = last - first + 1;
    return span > 0 && ordered.length / span >= 0.8;
  }

  function classifyDerivedEpisodeGroups(entries) {
    const txtEntries = Array.isArray(entries) ? entries.filter(entry => !isStandaloneBook(entry.name)) : [];
    const prefixGroups = new Map();
    const numericGroups = new Map();
    for (const entry of txtEntries) {
      const prefix = analyzePrefixedEpisodeFileName(entry.name);
      if (prefix) {
        const group = prefixGroups.get(prefix.key) || { title:prefix.title, kind:prefix.kind, entries:[] };
        group.entries.push(entry);
        prefixGroups.set(prefix.key, group);
        continue;
      }
      const numeric = analyzeNumericSuffixEpisodeFileName(entry.name);
      if (numeric) {
        const group = numericGroups.get(numeric.key) || { title:numeric.title, kind:numeric.kind, entries:[], numbers:[] };
        group.entries.push(entry);
        group.numbers.push(numeric.number);
        numericGroups.set(numeric.key, group);
      }
    }
    const accepted = [];
    for (const group of prefixGroups.values()) if (group.entries.length >= 2) accepted.push(group);
    for (const group of numericGroups.values()) {
      const unique = [...new Set(group.numbers)];
      if (qualifiesNumericSuffixSequence(unique, group.entries.length)) accepted.push(group);
    }
    const claimed = new Set();
    const groups = [];
    for (const group of accepted.sort((a, b) => collator.compare(a.title, b.title))) {
      const available = group.entries.filter(entry => !claimed.has(entry.name));
      if (available.length < (group.kind === 'numeric-suffix' ? 3 : 2)) continue;
      available.forEach(entry => claimed.add(entry.name));
      groups.push({ ...group, entries:available });
    }
    return { groups, claimed };
  }

  return { isTxtDirEntry, sanitizeNodeName, normalizeTxtBaseName, isLikelyEpisodeFileName, normalizeDerivedEpisodeTitle, classifyDerivedEpisodeGroups };
}

module.exports = { createLibraryEpisodeNameHelpers, isStandaloneBook };
