const crypto = require('crypto');
const path = require('path');
const {stripSuffix}=require('./illustrated-presets');
const { decodeSketchPacked, decodedSketchSimilarity } = require('./library-fingerprint-sketch');

// Weak ownership: no process-wide cache of base64 strings or retained catalog generations.
const decodedSignalSketches = new WeakMap();
const EMPTY_SKETCH = new Uint32Array(0);
function signalSketch(signal, field) {
  const value = signal.fingerprint?.[field];
  if (!value) return EMPTY_SKETCH;
  // Packed worker sketches are already decoded; avoid a per-signal cache
  // object and redundant references on this dominant worker path.
  if (value instanceof Uint32Array) return value;
  let entry = decodedSignalSketches.get(signal);
  if (!entry) { entry = Object.create(null); decodedSignalSketches.set(signal, entry); }
  if (!entry[field] || entry[field].value !== value) {
    entry[field] = { value, decoded:decodeSketchPacked(value) };
  }
  return entry[field].decoded;
}

const LIBRARY_VARIANT_GROUPING_PASS = 'v628-library-variant-grouping-pass';
const LIBRARY_VARIANT_PRESENTATION_PASS = 'v628-library-variant-presentation-pass';
const LIBRARY_VARIANT_RANGE_SHAPE_PASS = 'v628-library-variant-range-shape-pass';
const LIBRARY_VARIANT_SIMILARITY_PASS = 'v642-library-variant-similarity-pass';
const LIBRARY_VARIANT_REPRESENTATIVE_PASS = 'v642-library-variant-representative-quality-pass';
const LIBRARY_VARIANT_LARGE_GROUP_PASS = 'v649-library-variant-large-group-linear-pass';
const LIBRARY_VARIANT_COARSE_BUCKET_PASS = 'v673-library-variant-coarse-bucket-pass';
const LIBRARY_VARIANT_MANUAL_STABILITY_PASS = 'v724-library-variant-manual-stability-pass';
const LIBRARY_VARIANT_INCREMENTAL_TOPOLOGY_PASS = 'v817-library-variant-incremental-topology-pass';
const EXACT_CONTENT_FAST_PATH_THRESHOLD = 64;
const MAX_PAIRWISE_COMPONENT = 128;
const VARIANT_SHELF_SEARCH_KEY_MAX_CHARS = 8192;
const VARIANT_SHELF_SEARCH_SYNOPSIS_MAX_CHARS = 512;
const LIBRARY_VARIANT_SEARCH_BUDGET_PASS = 'v844-library-variant-search-budget-pass';

const RANGE_UNIT = String.raw`(?:화|회|편|장|권|부|chapter|chap|ch|episode|ep|book|vol(?:ume)?)`;
const COMPLETE_OR_RELEASE = String.raw`(?:완결|완외|완|完|연재중|연재|미\s*완(?:결)?|미\s*完|작업완료|작업중|외전|번외|에필(?:로그)?|후기|후일담|외포|포함|본편|#?ex|공금|갠소)`;
const COPY_NAME_SUFFIX = /(?:\s+-\s*|_+)(?:복사본|copy)(?:\s*[（(]\s*[1-9]\d{0,2}\s*[)）])?$/iu;
const COPY_RELEASE_MARKER = String.raw`(?:완결|완외|완|完|작업완료|외전|번외|에필(?:로그)?|후기|후일담|외포|포함|#?ex|공금|갠소)`;
const TRAILING_METADATA_GENRE = String.raw`(?:판타지|퓨전\s*판타지|현대\s*판타지|무협|현대|로맨스|로판|BL|라이트\s*노벨|게임|스포츠|대체역사|공포|미스터리|SF)`;

function compact(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000]+/gu, ' ')
    .replace(/\++/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function normalizeWorkVariantKey(value) {
  return compact(value).toLocaleLowerCase('ko-KR').replace(/[^\p{L}\p{N}]+/gu, '');
}

function stripTextExtension(value) {
  const basename = String(value || '').replaceAll('\\', '/').split('/').pop() || '';
  const stripped=stripSuffix(basename);
  if(stripped!==basename)return compact(stripped.normalize('NFKC'));
  const normalized=basename.normalize('NFKC'),normalizedBase=stripSuffix(normalized);
  return compact(normalizedBase!==normalized?normalizedBase:normalized.replace(/(?:\.(?:txt|text))+$/iu,''));
}

function hasExplicitCopySuffix(value) {
  const basename = stripTextExtension(value);
  if (!basename) return false;
  if (COPY_NAME_SUFFIX.test(basename) && basename.replace(COPY_NAME_SUFFIX, '').trim()) return true;
  if (/(?:\(\s*[1-9]\d{0,2}\s*\)|（\s*[1-9]\d{0,2}\s*）|@[^/]{1,80}[-_]\s*[1-9]\d{0,2})$/u.test(basename)) return true;
  return new RegExp(String.raw`${COPY_RELEASE_MARKER}[\s)\]}）]*[-_]\s*[1-9]\d{0,2}$`, 'iu').test(basename);
}

function rangeUnit(value) {
  if (/(?:권|부|book|vol)/iu.test(value)) return 'volume';
  if (/(?:화|회|편|장|chapter|chap|ch|episode|ep)/iu.test(value)) return 'episode';
  return 'unknown';
}

function plausible(start, end) {
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end >= start && end <= 10_000_000;
}

function sourcePriority(source) {
  if (source === 'explicit-range') return 0;
  if (source === 'space-range') return 1;
  return 2;
}

function addRange(target, signal) {
  if (!plausible(signal.start, signal.end)) return;
  const key = `${signal.start}\0${signal.end}\0${signal.unit}`;
  const current = target.get(key);
  if (!current || sourcePriority(signal.source) < sourcePriority(current.source)) target.set(key, signal);
}

function buildVariantShelfSearchKey(preferred, ordered = []) {
  const values = [
    preferred?.signal?.baseTitle,
    preferred?.signal?.metadataTitle,
    preferred?.signal?.author
  ];
  for (const item of ordered) {
    values.push(item?.novel?.title, item?.novel?.singlePath, item?.novel?.categoryPath, item?.signal?.author);
    const synopsis = compact(item?.signal?.synopsis || '').slice(0, VARIANT_SHELF_SEARCH_SYNOPSIS_MAX_CHARS);
    if (synopsis) values.push(synopsis);
  }
  const out = [];
  const seen = new Set();
  let used = 0;
  for (const value of values) {
    const text = compact(value).toLocaleLowerCase('ko-KR');
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const separator = out.length ? 1 : 0;
    const remaining = VARIANT_SHELF_SEARCH_KEY_MAX_CHARS - used - separator;
    if (remaining <= 0) break;
    const clipped = text.slice(0, remaining);
    if (!clipped) break;
    out.push(clipped);
    used += clipped.length + separator;
  }
  return out.join(' ');
}

function extractWorkRanges(value) {
  const raw = stripTextExtension(value);
  if (!raw) return [];
  const found = new Map();
  const occupied = [];
  const overlaps = match => occupied.some(([start, end]) => match.index < end && match.index + match[0].length > start);
  const reserve = match => occupied.push([match.index, match.index + match[0].length]);
  const explicitPattern = new RegExp(
    String.raw`(?<!\d)(?:prol(?:ogue)?\.?\s*[-.]?\s*)?(\d{1,7})(?!\d)\s*(${RANGE_UNIT})?\s*[-~～–—]\s*(\d{1,7})(?!\d)\s*(${RANGE_UNIT})?`,
    'giu'
  );
  for (const match of raw.matchAll(explicitPattern)) {
    reserve(match);
    addRange(found, {
      start:Number.parseInt(match[1] || '', 10),
      end:Number.parseInt(match[3] || '', 10),
      unit:rangeUnit(`${match[2] || ''}${match[4] || ''}`),
      source:'explicit-range'
    });
  }
  const spacePattern = new RegExp(
    String.raw`(?<!\d)(\d{1,7})(?!\d)\s+(\d{1,7})(?!\d)\s*(${RANGE_UNIT})?\s*(?=${COMPLETE_OR_RELEASE}|[,()[\]{}@]|$)`,
    'giu'
  );
  for (const match of raw.matchAll(spacePattern)) {
    if (overlaps(match)) continue;
    reserve(match);
    addRange(found, {
      start:Number.parseInt(match[1] || '', 10),
      end:Number.parseInt(match[2] || '', 10),
      unit:rangeUnit(match[3] || ''),
      source:'space-range'
    });
  }
  const prologueEndPattern = /\bprol(?:ogue)?\.?\s*[-~～–—]\s*(\d{1,7})(?!\d)/giu;
  for (const match of raw.matchAll(prologueEndPattern)) {
    if (overlaps(match)) continue;
    reserve(match);
    addRange(found, { start:0, end:Number.parseInt(match[1] || '', 10), unit:'episode', source:'implicit-end' });
  }
  const markedCountPattern = new RegExp(String.raw`(?<!\d)(\d{1,7})(?!\d)\s*(${RANGE_UNIT})(?![\p{L}\p{N}])`, 'giu');
  for (const match of raw.matchAll(markedCountPattern)) {
    if (overlaps(match)) continue;
    reserve(match);
    const unit = rangeUnit(match[2] || '');
    const end = Number.parseInt(match[1] || '', 10);
    addRange(found, {
      start:unit === 'volume' ? end : 1,
      end,
      unit,
      source:unit === 'volume' ? 'single-unit' : 'implicit-end'
    });
  }
  const statusCountPattern = new RegExp(
    String.raw`(?:^|[\s([{@,+])(?<end>\d{1,7})(?!\d)\s*(?:\[[^\]]{0,80}\]\s*)?(?=${COMPLETE_OR_RELEASE})`,
    'giu'
  );
  for (const match of raw.matchAll(statusCountPattern)) {
    if (overlaps(match)) continue;
    addRange(found, { start:1, end:Number.parseInt(match.groups?.end || '', 10), unit:'unknown', source:'implicit-end' });
  }
  const withoutCopySuffix = raw.replace(/\s*[[(（]\s*\d{1,3}\s*[\])）]\s*$/u, '').trim();
  const identifierLike = /^(?:file|scalog)\b/iu.test(withoutCopySuffix)
    || /\b(?:19|20)\d{2}[.\/-]\d{1,2}[.\/-]\d{1,2}\b/u.test(withoutCopySuffix)
    || /\b\d{8}\b/u.test(withoutCopySuffix);
  if (!identifierLike) {
    const endOnly = withoutCopySuffix.match(new RegExp(
      String.raw`(?:^|\s)[-~～–—]\s*(\d{2,7})(?!\d)\s*(?:${RANGE_UNIT})?\s*(?=${COMPLETE_OR_RELEASE}|@|[,()[\]{}]|$)`,
      'iu'
    ));
    const endOnlyValue = Number.parseInt(endOnly?.[1] || '', 10);
    if (endOnly && !overlaps(endOnly) && endOnlyValue >= 20 && endOnlyValue <= 10_000_000 && (endOnlyValue < 1900 || endOnlyValue > 2099)) {
      addRange(found, { start:1, end:endOnlyValue, unit:rangeUnit(endOnly[0] || ''), source:'implicit-end' });
    }
    const bareTrailing = withoutCopySuffix.match(/(?:^|\s)(\d{2,5})$/u);
    const end = Number.parseInt(bareTrailing?.[1] || '', 10);
    if (bareTrailing && !overlaps(bareTrailing) && end >= 20 && end <= 20_000 && (end < 1900 || end > 2099)) {
      addRange(found, { start:1, end, unit:'unknown', source:'implicit-end' });
    }
  }
  return [...found.values()].sort((left, right) =>
    sourcePriority(left.source) - sourcePriority(right.source)
      || left.start - right.start
      || left.end - right.end
      || left.unit.localeCompare(right.unit)
  );
}

function extractWorkRange(value) {
  const ranges = extractWorkRanges(value);
  if (!ranges.length) return null;
  const nonVolume = ranges.filter(item => item.unit !== 'volume');
  const selected = nonVolume.length ? nonVolume : ranges;
  return {
    start:Math.min(...selected.map(item => item.start)),
    end:Math.max(...selected.map(item => item.end)),
    unit:selected.some(item => item.unit === 'episode') ? 'episode' : selected.every(item => item.unit === 'volume') ? 'volume' : 'unknown',
    source:[...selected].sort((a, b) => sourcePriority(a.source) - sourcePriority(b.source))[0]?.source || 'implicit-end',
    intervals:selected.map(({ start, end }) => ({ start, end }))
  };
}

function stripCopySuffix(value) {
  let out = compact(value);
  out = out.replace(COPY_NAME_SUFFIX, '');
  out = out.replace(/\s*[[(（]\s*[1-9]\d{0,2}\s*[\])）]\s*$/u, '');
  out = out.replace(/(@[^/]{1,80})[-_]\s*[1-9]\d{0,2}\s*$/u, '$1');
  out = out.replace(new RegExp(String.raw`(${COPY_RELEASE_MARKER})[\s)\]}）]*[-_]\s*[1-9]\d{0,2}\s*$`, 'iu'), '$1');
  return compact(out);
}

function extractAuthor(value) {
  const raw = stripCopySuffix(stripTextExtension(value));
  const match = raw.match(/@\s*([^@]{1,100})\s*$/u);
  if (match) {
    const tail = compact(match[1]).replace(/[-_]\s*[1-9]\d{0,2}\s*$/u, '').trim();
    const metadataBoundary = tail.search(new RegExp(
      String.raw`\s+(?=(?:(?:\d{1,7}\s*[-~～–—]\s*\d{1,7})|(?:[-~～–—]\s*\d{2,7})|(?:\d{1,7}\s+\d{1,7}\s*(?:${COMPLETE_OR_RELEASE}))|(?:${COMPLETE_OR_RELEASE})(?:\s|$)))`,
      'iu'
    ));
    const author = compact(metadataBoundary >= 0 ? tail.slice(0, metadataBoundary) : tail);
    const trailingMetadata = compact(metadataBoundary >= 0 ? tail.slice(metadataBoundary) : '');
    return {
      author,
      withoutAuthor:compact(`${raw.slice(0, match.index)} ${trailingMetadata}`)
    };
  }
  const genreAuthor = raw.match(new RegExp(String.raw`\[\s*${TRAILING_METADATA_GENRE}\s*,\s*([^\],]{1,80})\s*\]\s*$`, 'iu'));
  if (genreAuthor) {
    return { author:compact(genreAuthor[1]), withoutAuthor:compact(raw.slice(0, genreAuthor.index)) };
  }
  const taggedAuthor = raw.match(new RegExp(String.raw`\[\s*${TRAILING_METADATA_GENRE}\s*\]\s*\[\s*(?:완결|완|完)\s*\]\s*[-–—]\s*([^\[\]@]{1,80})\s*$`, 'iu'));
  if (taggedAuthor) {
    return { author:compact(taggedAuthor[1]), withoutAuthor:compact(raw.slice(0, taggedAuthor.index)) };
  }
  const bracketAuthor = raw.match(/\[\s*([^\[\],@]{1,40})\s*\]\s*((?:(?:\(\s*(?:완결|완|完)\s*\)|완결|완|完|작업완료)\s*){0,2})\s*$/u);
  if (bracketAuthor && extractWorkRanges(raw.slice(0, bracketAuthor.index)).length
    && /(?:완결|완|完)/u.test(raw)
    && !new RegExp(String.raw`^(?:${TRAILING_METADATA_GENRE}|완결|완|完|미완|외전|텍본|스캔|수정|개정판|합본|TS|성인|19금)$`, 'iu').test(compact(bracketAuthor[1]))) {
    return { author:compact(bracketAuthor[1]), withoutAuthor:compact(`${raw.slice(0, bracketAuthor.index)} ${bracketAuthor[2]}`) };
  }
  return { author:'', withoutAuthor:raw };
}

function removeVariantDecorations(value) {
  let out = compact(value);
  out = out.replace(new RegExp(String.raw`(?<!\d)(?:prol(?:ogue)?\.?\s*[-.]?\s*)?\d{1,7}(?!\d)\s*(?:${RANGE_UNIT})?\s*[-~～–—]\s*\d{1,7}(?!\d)\s*(?:${RANGE_UNIT})?`, 'giu'), ' ');
  out = out.replace(new RegExp(String.raw`(?<!\d)\d{1,7}(?!\d)\s+\d{1,7}(?!\d)\s*(?:${RANGE_UNIT})?\s*(?=${COMPLETE_OR_RELEASE}|[,()[\]{}]|$)`, 'giu'), ' ');
  out = out.replace(new RegExp(String.raw`(?<!\d)\d{1,7}(?!\d)\s*(?:${RANGE_UNIT})(?![\p{L}\p{N}])`, 'giu'), ' ');
  out = out.replace(new RegExp(String.raw`(?:^|\s)[-~～–—]\s*\d{1,7}(?!\d)\s*(?:${RANGE_UNIT})?`, 'giu'), ' ');
  out = out.replace(new RegExp(String.raw`(?:^|\s)\d{2,5}(?=\s*(?:${COMPLETE_OR_RELEASE}|$))`, 'giu'), ' ');
  out = out.replace(new RegExp(String.raw`(?:^|[\s()[\]{}+,_-])(?:${COMPLETE_OR_RELEASE})(?=$|[\s()[\]{}+,_-])`, 'giu'), ' ');
  out = out.replace(new RegExp(String.raw`\[\s*(?:${TRAILING_METADATA_GENRE}|완결|완|完)\s*\]`, 'giu'), ' ');
  out = out.replace(/[()[\]{}（）]+/gu, ' ');
  out = out.replace(/[._]+/gu, ' ');
  out = out.replace(/\s*[-_]+\s*$/u, ' ');
  return compact(out);
}

function normalizeSimilarityText(value, limit = 12000) {
  return compact(value).toLocaleLowerCase('ko-KR').replace(/[^\p{L}\p{N}]+/gu, '').slice(0, limit);
}

function ngramSet(value, width = 3) {
  const text = normalizeSimilarityText(value);
  const out = new Set();
  if (!text) return out;
  if (text.length <= width) { out.add(text); return out; }
  for (let index = 0; index <= text.length - width; index += 1) out.add(text.slice(index, index + width));
  return out;
}

function textSimilarity(left, right) {
  const aText = normalizeSimilarityText(left);
  const bText = normalizeSimilarityText(right);
  if (!aText || !bText) return null;
  if (aText === bText) return 1;
  const a = ngramSet(aText, aText.length < 24 || bText.length < 24 ? 2 : 3);
  const b = ngramSet(bText, aText.length < 24 || bText.length < 24 ? 2 : 3);
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const item of a) if (b.has(item)) intersection += 1;
  const jaccard = intersection / Math.max(1, a.size + b.size - intersection);
  const containment = intersection / Math.max(1, Math.min(a.size, b.size));
  return Math.max(jaccard, containment * 0.94);
}

function variantSourceForNovel(novel = {}) {
  if (!novel.isMultiFile) return { path:String(novel.singlePath || ''), name:String(novel.fileName || novel.title || ''), episodeCount:0 };
  if (novel.variantSource) return novel.variantSource;
  const firstPath = String(novel.episodes?.[0]?.path || '').replaceAll('\\', '/');
  const directory = firstPath.includes('/') ? firstPath.slice(0, firstPath.lastIndexOf('/')) : '';
  return {
    path:directory,
    name:novel.isVirtualEpisodeGroup ? String(novel.title || '') : directory.split('/').pop() || String(novel.title || ''),
    episodeCount:Array.isArray(novel.episodes) ? novel.episodes.length : Math.max(0, Number(novel.episodeCount) || 0)
  };
}

function isAutomaticVariantCandidate(novel) {
  return !!(novel && (novel.singlePath || (novel.isMultiFile && variantSourceForNovel(novel).episodeCount >= 2)));
}

function deriveVariantSignal(novel, options = {}) {
  const source = variantSourceForNovel(novel);
  const sourcePath = source.path;
  const sourceName = stripTextExtension(novel?.isMultiFile ? source.name : sourcePath || source.name);
  const explicitCopy = hasExplicitCopySuffix(sourceName);
  const copyStripped = stripCopySuffix(sourceName);
  const parsed = extractAuthor(copyStripped);
  const fileAuthor = parsed.author;
  const withoutAuthor = parsed.withoutAuthor;
  const range = extractWorkRange(withoutAuthor);
  const complete = !/(?:미\s*(?:완결|완|完)|연재중|작업중)/iu.test(withoutAuthor)
    && /(?:완결|작업완료|(?<!\p{L})완(?!\p{L})|完)/iu.test(withoutAuthor);
  const releaseMarked = new RegExp(COMPLETE_OR_RELEASE, 'iu').test(withoutAuthor);
  const baseTitle = removeVariantDecorations(withoutAuthor) || compact(novel?.title || sourceName) || 'Untitled';
  const metadataTitle = compact(novel?.title || '');
  const author = compact(novel?.author || fileAuthor || '');
  const baseKey = normalizeWorkVariantKey(baseTitle);
  const metadataKey = normalizeWorkVariantKey(metadataTitle);
  const normalizedSource = normalizeWorkVariantKey(copyStripped);
  const normalizedAuthor = normalizeWorkVariantKey(author);
  const synopsis = compact(novel?.description || novel?.synopsis || '').slice(0, 12000);
  const fingerprint = options.fingerprintService && typeof options.fingerprintService.getCached === 'function'
    ? options.fingerprintService.getCached(novel, { queueRefresh:options.queueFingerprintWork !== false })
    : novel?.contentFingerprint || null;
  return {
    id:String(novel?.id || ''),
    sourceName,
    sourcePath,
    isMultiFile:!!novel?.isMultiFile,
    episodeCount:source.episodeCount,
    supplemental:/(?:외전|번외|후일담|에필(?:로그)?|후기|외포)/iu.test(withoutAuthor),
    baseTitle,
    baseKey,
    metadataTitle,
    metadataKey,
    author,
    fileAuthor,
    normalizedAuthor,
    normalizedSource,
    synopsis,
    hasAppliedMetadata:!!novel?.metadata,
    explicitCopy,
    range,
    complete,
    releaseMarked,
    fingerprint,
    hasEvidence:(novel?.isMultiFile && source.episodeCount >= 2) || explicitCopy || !!range || releaseMarked || !!novel?.metadata || !!fingerprint
  };
}

function titleCandidateKeysForSignal(signal = {}) {
  const exact = new Set([
    signal.baseKey ? `title:${signal.baseKey}` : '',
    signal.metadataKey ? `title:${signal.metadataKey}` : ''
  ].filter(Boolean));
  const coarse = new Set();
  const titles = [...new Set([signal.metadataKey, signal.baseKey].filter(Boolean))];
  for (const title of titles) {
    const lengthBand = Math.floor(title.length / 3);
    if (title.length >= 5) coarse.add(`title:${title.slice(0, 8)}:${title.slice(-6)}:${lengthBand}`);
    if (signal.normalizedAuthor && title.length >= 4) coarse.add(`author-title:${signal.normalizedAuthor}:${title.slice(0, 6)}:${title.slice(-4)}:${lengthBand}`);
  }
  return { exact:[...exact], coarse:[...coarse] };
}

function variantTitleCandidateKeysForNovel(novel) {
  return titleCandidateKeysForSignal(deriveVariantSignal(novel, { queueFingerprintWork:false }));
}

function variantCandidateBucketIsActive(kind, key, count) {
  const size = Math.max(0, Number(count) || 0);
  if (size < 2) return false;
  if (String(kind || '') === 'exact') return !(String(key || '').startsWith('title:') && size > 128);
  if (String(kind || '') === 'coarse') return size <= 64;
  return false;
}

function topologyTitleToken(kind, key) {
  return `${kind}\0${key}`;
}

function authorsCompatible(left, right) {
  return !left || !right || left === right;
}

function rangesUseCompatibleUnits(left, right) {
  const leftUnit = String(left?.unit || 'unknown');
  const rightUnit = String(right?.unit || 'unknown');
  if (leftUnit === rightUnit) return true;
  if (leftUnit === 'volume' || rightUnit === 'volume') return false;
  return leftUnit === 'unknown' || rightUnit === 'unknown';
}

function rangeSimilarity(left, right) {
  if (!left || !right || !rangesUseCompatibleUnits(left, right)) return null;
  const leftStart = Number(left.start) || 0;
  const rightStart = Number(right.start) || 0;
  const leftEnd = Number(left.end) || 0;
  const rightEnd = Number(right.end) || 0;
  if (!leftEnd || !rightEnd) return null;
  const overlap = Math.max(0, Math.min(leftEnd, rightEnd) - Math.max(leftStart, rightStart) + 1);
  const span = Math.max(1, Math.max(leftEnd, rightEnd) - Math.min(leftStart, rightStart) + 1);
  return overlap / span;
}

function pairAnalysis(left, right, options = {}) {
  const preferenceService = options.preferenceService || null;
  const excluded = !!(preferenceService && typeof preferenceService.isExcluded === 'function' && preferenceService.isExcluded(left.signal.id, right.signal.id));
  const manualIncluded = !!(preferenceService && typeof preferenceService.isIncluded === 'function' && preferenceService.isIncluded(left.signal.id, right.signal.id));
  const title = Math.max(
    textSimilarity(left.signal.baseTitle, right.signal.baseTitle) ?? 0,
    textSimilarity(left.signal.metadataTitle, right.signal.metadataTitle) ?? 0
  );
  const authorKnown = !!(left.signal.normalizedAuthor && right.signal.normalizedAuthor);
  const author = authorKnown ? (left.signal.normalizedAuthor === right.signal.normalizedAuthor ? 1 : 0) : null;
  const synopsis = textSimilarity(left.signal.synopsis, right.signal.synopsis);
  const prefix = decodedSketchSimilarity(signalSketch(left.signal, 'prefixSketch'), signalSketch(right.signal, 'prefixSketch'));
  const middle = decodedSketchSimilarity(signalSketch(left.signal, 'middleSketch'), signalSketch(right.signal, 'middleSketch'));
  const range = rangeSimilarity(left.signal.range, right.signal.range);
  const signals = [
    ['title', title, 25],
    ['author', author, 15],
    ['synopsis', synopsis, 20],
    ['prefix', prefix, 30],
    ['middle', middle, 5],
    ['range', range, 5]
  ];
  let weighted = 0;
  let availableWeight = 0;
  const breakdown = {};
  for (const [key, value, weight] of signals) {
    breakdown[key] = value == null ? null : Math.max(0, Math.min(1, Number(value) || 0));
    if (value == null) continue;
    weighted += breakdown[key] * weight;
    availableWeight += weight;
  }
  const score = availableWeight ? weighted / availableWeight : 0;
  const authorConflict = authorKnown && author === 0;
  const exactSource = left.signal.normalizedSource && left.signal.normalizedSource === right.signal.normalizedSource;
  const filenameEvidence = exactSource || left.signal.explicitCopy || right.signal.explicitCopy
    || (left.signal.baseKey && left.signal.baseKey === right.signal.baseKey && left.signal.hasEvidence && right.signal.hasEvidence);
  const bothHaveRanges = !!(left.signal.range && right.signal.range);
  const filenameRangeCompatible = exactSource || left.signal.explicitCopy || right.signal.explicitCopy
    || !bothHaveRanges || (range != null && range > 0);
  const metadataStrong = title >= 0.94 && !authorConflict && (synopsis == null ? left.signal.hasAppliedMetadata && right.signal.hasAppliedMetadata : synopsis >= 0.82);
  const contentStrong = prefix != null && prefix >= 0.90 && (middle == null || middle >= 0.72);
  const contentIdentityStrong = prefix != null && prefix >= 0.98 && title >= 0.88 && !authorConflict && (middle == null || middle >= 0.90);
  const contentReview = prefix != null && prefix >= 0.88 && !authorConflict && (middle == null || middle >= 0.65)
    && (author === 1 || (synopsis != null && synopsis >= 0.70));
  const exactContent = !!(left.signal.fingerprint?.prefixHash && left.signal.fingerprint.prefixHash === right.signal.fingerprint?.prefixHash
    && (!left.signal.fingerprint.middleHash || !right.signal.fingerprint?.middleHash || left.signal.fingerprint.middleHash === right.signal.fingerprint.middleHash));
  const folderPair = !!(left.signal.isMultiFile || right.signal.isMultiFile);
  const folderTitleMatch = folderPair && left.signal.baseKey?.length >= 4
    && left.signal.baseKey === right.signal.baseKey
    && (!bothHaveRanges || (range != null && range > 0));
  const evidenceAuto = (!folderPair || folderTitleMatch) && (
    (score >= 0.92 && (contentStrong || metadataStrong))
    || folderTitleMatch
    || exactContent
    || contentIdentityStrong
    || (prefix == null && synopsis == null && filenameEvidence && filenameRangeCompatible && title >= 0.98)
  );
  // Work identity and safe file cleanup are different decisions. Partial samples
  // (e.g. different headers) or differing synopses must not disable an exact,
  // distinctive filename match after background enrichment finishes.
  const exactWorkTitle = !folderPair && left.signal.baseKey?.length >= 8
    && left.signal.baseKey === right.signal.baseKey
    && filenameEvidence && (!bothHaveRanges || (range != null && range > 0));
  const titleOnlyMatch = !excluded && !manualIncluded && !authorConflict && !evidenceAuto && !!exactWorkTitle;
  const auto = !excluded && (manualIncluded || (!authorConflict && (evidenceAuto || titleOnlyMatch)));
  const review = !excluded && !manualIncluded && !authorConflict && !auto && ((score >= 0.82 && title >= 0.82) || contentReview);
  return {
    pass:LIBRARY_VARIANT_SIMILARITY_PASS,
    leftId:left.signal.id,
    rightId:right.signal.id,
    score:Number(score.toFixed(4)),
    confidence:score >= 0.92 ? 'high' : score >= 0.82 ? 'review' : 'low',
    auto,
    review,
    excluded,
    manualIncluded,
    authorConflict,
    exactContent,
    metadataStrong,
    contentStrong,
    contentIdentityStrong,
    contentReview,
    filenameEvidence,
    titleOnlyMatch,
    folderTitleMatch,
    filenameRangeCompatible,
    breakdown
  };
}

function manualPreferenceGroups(preferenceService = null) {
  try {
    if (preferenceService && typeof preferenceService.forEachManualGroup === 'function') {
      const out = [];
      preferenceService.forEachManualGroup((groupId, memberIds) => {
        const normalized = [...new Set((Array.isArray(memberIds) ? memberIds : []).map(value => String(value || '')).filter(Boolean))];
        if (groupId && normalized.length >= 2) out.push({ groupId:String(groupId), memberIds:normalized });
      });
      return out;
    }
    const groups = preferenceService && typeof preferenceService.list === 'function' ? preferenceService.list().manualGroups || {} : {};
    return Object.entries(groups).map(([groupId, memberIds]) => ({
      groupId:String(groupId || ''),
      memberIds:[...new Set((Array.isArray(memberIds) ? memberIds : []).map(value => String(value || '')).filter(Boolean))]
    })).filter(group => group.groupId && group.memberIds.length >= 2);
  } catch { return []; }
}

function manualPreferenceMemberIds(preferenceService = null) {
  return new Set(manualPreferenceGroups(preferenceService).flatMap(group => group.memberIds));
}

function manualGroupForMember(preferenceService = null, novelId = '') {
  if (!preferenceService || typeof preferenceService.getManualGroupForNovel !== 'function') return null;
  try { return preferenceService.getManualGroupForNovel(String(novelId || '')) || null; } catch { return null; }
}

function componentHasManualPreference(component = [], preferenceService = null) {
  return component.some(member => !!manualGroupForMember(preferenceService, member?.signal?.id)?.groupId);
}

function componentIsSingleManualGroup(component = [], preferenceService = null) {
  if (component.length < 2) return false;
  let groupId = '';
  for (const member of component) {
    const group = manualGroupForMember(preferenceService, member?.signal?.id);
    if (!group?.groupId) return false;
    if (!groupId) groupId = String(group.groupId);
    else if (groupId !== String(group.groupId)) return false;
  }
  return !!groupId;
}

function buildManualAtomicSeeds(component = [], preferenceService = null) {
  const manualBuckets = new Map();
  const standalone = [];
  for (const member of component.slice().sort((a, b) => String(a.signal.id).localeCompare(String(b.signal.id)))) {
    const group = manualGroupForMember(preferenceService, member?.signal?.id);
    if (!group?.groupId) { standalone.push([member]); continue; }
    const list = manualBuckets.get(String(group.groupId)) || [];
    list.push(member);
    manualBuckets.set(String(group.groupId), list);
  }
  const seeds = [...manualBuckets.values(), ...standalone];
  return seeds.sort((left, right) => String(left[0]?.signal?.id || '').localeCompare(String(right[0]?.signal?.id || '')));
}

function sketchCandidateKeys(value, prefix = 'sketch') {
  return decodedSketchCandidateKeys(decodeSketchPacked(value), prefix);
}

function decodedSketchCandidateKeys(values, prefix) {
  const keys = new Set();
  for (let index = 0; index < Math.min(12, values.length); index += 1) {
    keys.add(`${prefix}-value:${values[index].toString(16).padStart(8, '0')}`);
  }
  for (let index = 0; index + 1 < Math.min(16, values.length); index += 2) {
    keys.add(`${prefix}-band:${values[index].toString(16).padStart(8, '0')}:${values[index + 1].toString(16).padStart(8, '0')}`);
  }
  return keys;
}

function createDisjointSet(size) {
  const parent = Array.from({ length:size }, (_, index) => index);
  function find(index) {
    let cursor = index;
    while (parent[cursor] !== cursor) { parent[cursor] = parent[parent[cursor]]; cursor = parent[cursor]; }
    return cursor;
  }
  function union(left, right) {
    const a = find(left); const b = find(right);
    if (a !== b) parent[b] = a;
  }
  return { find, union };
}

function buildCandidateComponents(source, options = {}) {
  const manualIds = manualPreferenceMemberIds(options.preferenceService);
  const members = [];
  for (const novel of source) {
    if (!novel) continue;
    const novelId = String(novel.id || '');
    const manuallyIncluded = manualIds.has(novelId);
    if (!manuallyIncluded && !isAutomaticVariantCandidate(novel)) continue;
    const signal = deriveVariantSignal(novel, options);
    if (!manuallyIncluded && !signal.baseKey && !signal.metadataKey) continue;
    members.push({ novel, signal });
  }
  const dsu = createDisjointSet(members.length);
  const exactBuckets = new Map();
  const coarseBuckets = new Map();
  const topologyOut = options.incrementalTopologyOut && typeof options.incrementalTopologyOut === 'object'
    ? options.incrementalTopologyOut
    : null;
  const topologyTitleBuckets = topologyOut ? new Map() : null;
  const topologyTitleKeysById = topologyOut ? new Map() : null;
  members.forEach((member, index) => {
    const signal = member.signal;
    const titleKeys = titleCandidateKeysForSignal(signal);
    const exactKeys = new Set([...titleKeys.exact, signal.fingerprint?.prefixHash ? `content:${signal.fingerprint.prefixHash}` : ''].filter(Boolean));
    const coarseKeys = new Set(titleKeys.coarse);
    if (signal.fingerprint?.prefixSketch) {
      for (const key of sketchCandidateKeys(signal.fingerprint.prefixSketch, 'prefix')) coarseKeys.add(key);
    }
    if (signal.fingerprint?.middleSketch) {
      for (const key of sketchCandidateKeys(signal.fingerprint.middleSketch, 'middle')) coarseKeys.add(key);
    }
    if (topologyOut) {
      const id = String(signal.id || '');
      const tokens = [];
      for (const key of titleKeys.exact) {
        const token = topologyTitleToken('exact', key);
        tokens.push(token);
        const list = topologyTitleBuckets.get(token) || [];
        list.push(id);
        topologyTitleBuckets.set(token, list);
      }
      for (const key of titleKeys.coarse) {
        const token = topologyTitleToken('coarse', key);
        tokens.push(token);
        const list = topologyTitleBuckets.get(token) || [];
        list.push(id);
        topologyTitleBuckets.set(token, list);
      }
      if (id) topologyTitleKeysById.set(id, tokens);
    }
    for (const key of exactKeys) {
      const list = exactBuckets.get(key) || []; list.push(index); exactBuckets.set(key, list);
    }
    for (const key of coarseKeys) {
      const list = coarseBuckets.get(key) || []; list.push(index); coarseBuckets.set(key, list);
    }
  });
  const inactiveExactTitleKeys = options.inactiveExactTitleKeys instanceof Set
    ? options.inactiveExactTitleKeys
    : new Set([...exactBuckets.entries()].filter(([key, indexes]) => key.startsWith('title:') && indexes.length > 128).map(([key]) => key));
  const inactiveCoarseKeys = options.inactiveCoarseKeys instanceof Set
    ? options.inactiveCoarseKeys
    : new Set([...coarseBuckets.entries()].filter(([, indexes]) => indexes.length > 64).map(([key]) => key));
  for (const [key,indexes] of exactBuckets.entries()) {
    if (key.startsWith('title:') && inactiveExactTitleKeys.has(key)) continue;
    for (let position = 1; position < indexes.length; position += 1) dsu.union(indexes[0], indexes[position]);
  }
  for (const [key,indexes] of coarseBuckets.entries()) {
    if (indexes.length < 2 || inactiveCoarseKeys.has(key)) continue;
    for (let position = 1; position < indexes.length; position += 1) dsu.union(indexes[0], indexes[position]);
  }
  const indexById = new Map(members.map((member, index) => [String(member.signal.id || ''), index]));
  for (const group of manualPreferenceGroups(options.preferenceService)) {
    const indexes = group.memberIds.map(id => indexById.get(id)).filter(index => Number.isInteger(index));
    for (let position = 1; position < indexes.length; position += 1) dsu.union(indexes[0], indexes[position]);
  }
  const components = new Map();
  members.forEach((member, index) => {
    const root = dsu.find(index);
    const list = components.get(root) || [];
    list.push(member);
    components.set(root, list);
  });
  const componentValues = [...components.values()];
  if (topologyOut) {
    const componentById = new Map();
    for (const component of componentValues) {
      const ids = Object.freeze(component.map(member => String(member && member.signal && member.signal.id || '')).filter(Boolean));
      for (const id of ids) componentById.set(id, ids);
    }
    topologyOut.pass = LIBRARY_VARIANT_INCREMENTAL_TOPOLOGY_PASS;
    topologyOut.componentById = componentById;
    topologyOut.titleBuckets = topologyTitleBuckets;
    topologyOut.titleKeysById = topologyTitleKeysById;
    topologyOut.inactiveExactTitleKeys = new Set(inactiveExactTitleKeys);
    topologyOut.inactiveCoarseKeys = new Set(inactiveCoarseKeys);
  }
  return { members, components:componentValues };
}


function componentHasUniformExactContent(component = []) {
  if (component.length < EXACT_CONTENT_FAST_PATH_THRESHOLD
    || component.some(item => !item.signal.fingerprint?.prefixHash || !item.signal.fingerprint?.middleHash)) return false;
  const prefixHashes = new Set(component.map(item => String(item.signal.fingerprint?.prefixHash || '')).filter(Boolean));
  if (prefixHashes.size !== 1) return false;
  const sourceTitles = new Set(component.map(item => item.signal.baseKey).filter(Boolean));
  const metadataTitles = new Set(component.map(item => item.signal.metadataKey).filter(Boolean));
  if (sourceTitles.size !== 1 && metadataTitles.size !== 1) return false;
  const middleHashes = new Set(component.map(item => String(item.signal.fingerprint?.middleHash || '')).filter(Boolean));
  return middleHashes.size <= 1;
}

function excludedAdjacency(component = [], preferenceService = null) {
  const ids = new Set(component.map(item => String(item.signal.id || '')).filter(Boolean));
  const adjacency = new Map();
  if (preferenceService && typeof preferenceService.forEachExcludedNeighbor === 'function') {
    try {
      for (const left of ids) {
        preferenceService.forEachExcludedNeighbor(left, right => {
          const normalizedRight = String(right || '');
          if (!ids.has(normalizedRight)) return;
          if (!adjacency.has(left)) adjacency.set(left, new Set());
          adjacency.get(left).add(normalizedRight);
        });
      }
      return adjacency;
    } catch {}
  }
  let exclusions = {};
  try { exclusions = preferenceService && typeof preferenceService.list === 'function' ? preferenceService.list().exclusions || {} : {}; } catch {}
  for (const key of Object.keys(exclusions)) {
    if (exclusions[key] !== true) continue;
    const [left, right] = String(key).split('\0');
    if (!ids.has(left) || !ids.has(right)) continue;
    if (!adjacency.has(left)) adjacency.set(left, new Set());
    if (!adjacency.has(right)) adjacency.set(right, new Set());
    adjacency.get(left).add(right);
    adjacency.get(right).add(left);
  }
  return adjacency;
}

function partitionExactContentComponent(component = [], options = {}) {
  const adjacency = excludedAdjacency(component, options.preferenceService);
  const byAuthor = new Map();
  for (const member of component.slice().sort((a, b) => String(a.signal.id).localeCompare(String(b.signal.id)))) {
    const authorKey = member.signal.normalizedAuthor || '__unknown_author__';
    const list = byAuthor.get(authorKey) || [];
    list.push(member);
    byAuthor.set(authorKey, list);
  }
  const groups = [];
  for (const members of byAuthor.values()) {
    const authorGroups = [];
    for (const member of members) {
      const id = String(member.signal.id || '');
      const blocked = adjacency.get(id) || new Set();
      let target = null;
      for (const group of authorGroups) {
        let conflict = false;
        for (const blockedId of blocked) {
          if (group.ids.has(blockedId)) { conflict = true; break; }
        }
        if (!conflict) { target = group; break; }
      }
      if (!target) { target = { members:[], ids:new Set() }; authorGroups.push(target); }
      target.members.push(member);
      target.ids.add(id);
    }
    groups.push(...authorGroups.map(group => group.members));
  }
  return groups;
}

function partitionOversizedComponent(component = [], options = {}) {
  if (component.length <= MAX_PAIRWISE_COMPONENT) return [component];
  const manualBuckets = new Map();
  const automatic = [];
  for (const member of component) {
    const manual = manualGroupForMember(options.preferenceService, member.signal.id);
    if (!manual?.groupId) { automatic.push(member); continue; }
    const key = String(manual.groupId);
    const list = manualBuckets.get(key) || [];
    list.push(member);
    manualBuckets.set(key, list);
  }

  // A shared publisher header can give hundreds of unrelated files the same
  // prefix hash. Splitting such a component by metadata title + author + hash
  // strands versions of the *same* filename title when their ranges, metadata,
  // or cached middle samples differ. Rebuild small title families first, then
  // run the normal complete-link/author/range checks inside each family.
  const dsu = createDisjointSet(automatic.length);
  const familySizes = new Array(automatic.length).fill(1);
  function unionBounded(left, right) {
    const leftRoot = dsu.find(left);
    const rightRoot = dsu.find(right);
    if (leftRoot === rightRoot || familySizes[leftRoot] + familySizes[rightRoot] > MAX_PAIRWISE_COMPONENT) return;
    dsu.union(leftRoot, rightRoot);
    familySizes[dsu.find(leftRoot)] = familySizes[leftRoot] + familySizes[rightRoot];
  }
  const titleBuckets = new Map();
  automatic.forEach((member, index) => {
    const signal = member.signal;
    const keys = new Set([
      signal.baseKey ? `source:${signal.baseKey}` : '',
      signal.metadataKey && signal.metadataKey.length >= 8 ? `metadata:${signal.metadataKey}` : ''
    ].filter(Boolean));
    for (const key of keys) {
      const list = titleBuckets.get(key) || [];
      list.push(index);
      titleBuckets.set(key, list);
    }
  });
  for (const [key, indexes] of titleBuckets) {
    // A very common metadata title is not evidence that thousands of sources
    // are the same work. The source title retains the existing 128-item cap.
    if (key.startsWith('metadata:') && indexes.length > 64) continue;
    if (indexes.length > MAX_PAIRWISE_COMPONENT) {
      if (key.startsWith('source:')) {
        // Preserve bounded comparisons for a genuine large family.
        const sorted = indexes.slice().sort((a, b) => String(automatic[a].signal.id).localeCompare(String(automatic[b].signal.id)));
        for (let offset = 0; offset < sorted.length; offset += MAX_PAIRWISE_COMPONENT) {
          for (let pos = offset + 1; pos < Math.min(offset + MAX_PAIRWISE_COMPONENT, sorted.length); pos += 1) unionBounded(sorted[offset], sorted[pos]);
        }
      }
      continue;
    }
    for (let index = 1; index < indexes.length; index += 1) unionBounded(indexes[0], indexes[index]);
  }
  const families = new Map();
  automatic.forEach((member, index) => {
    const root = dsu.find(index);
    const list = families.get(root) || [];
    list.push(member);
    families.set(root, list);
  });
  const out = [...manualBuckets.values()].map(members => members.slice().sort((a, b) => String(a.signal.id).localeCompare(String(b.signal.id))));
  for (const family of families.values()) {
    const ordered = family.slice().sort((a, b) => String(a.signal.id).localeCompare(String(b.signal.id)));
    for (let index = 0; index < ordered.length; index += MAX_PAIRWISE_COMPONENT) out.push(ordered.slice(index, index + MAX_PAIRWISE_COMPONENT));
  }
  return out;
}

function groupPreferenceKey(members) {
  const titleKeys = [...new Set(members.flatMap(item => [item.signal.metadataKey, item.signal.baseKey]).filter(Boolean))].sort();
  const authors = [...new Set(members.map(item => item.signal.normalizedAuthor).filter(Boolean))].sort();
  return crypto.createHash('sha256').update(`library-work-v642\0${titleKeys.join('\0')}\0${authors.join('\0')}`).digest('hex').slice(0, 40);
}

function representativeQuality(member, manualId = '') {
  const signal = member.signal;
  const fp = signal.fingerprint || {};
  const rangeEnd = Number(signal.range?.end) || 0;
  const rangeStart = signal.range ? Number(signal.range.start) : 1;
  const intervals = signal.range ? (signal.range.intervals || [signal.range]).slice().sort((a, b) => a.start - b.start) : [];
  let rangeSpan = 0;
  let coveredEnd = -1;
  for (const interval of intervals) {
    rangeSpan += Math.max(0, interval.end - Math.max(interval.start, coveredEnd + 1) + 1);
    coveredEnd = Math.max(coveredEnd, interval.end);
  }
  const bytes = Math.max(0, Number(fp.bytes) || Number(member.novel?.fileBytes) || 0);
  const mtimeMs = Math.max(0, Number(fp.mtimeMs) || Number(member.novel?.fileMtimeMs) || 0);
  const metadataCompleteness = [member.novel?.author, member.novel?.description || member.novel?.synopsis, member.novel?.coverUrl].filter(Boolean).length;
  const replacementPenalty = Math.min(100, Math.max(0, Number(fp.replacementRatio) || 0) * 10000);
  const score = (signal.id === manualId ? 1_000_000_000 : 0)
    + Math.min(100_000_000, rangeSpan * 100)
    + (signal.complete ? 2000 : 0)
    + Math.min(5000, Math.log2(bytes + 1) * 180)
    + metadataCompleteness * 120
    - replacementPenalty * 40
    - (signal.explicitCopy ? 300 : 0)
    + Math.min(9_999_999_999_999, mtimeMs) / 1e15;
  return {
    pass:LIBRARY_VARIANT_REPRESENTATIVE_PASS,
    score:Number(score.toFixed(3)),
    manual:signal.id === manualId,
    rangeSpan,
    rangeStart:signal.range ? rangeStart : null,
    rangeUnit:signal.range?.unit || 'unknown',
    rangeEnd:rangeEnd || null,
    complete:!!signal.complete,
    bytes,
    mtimeMs,
    replacementRatio:Number((Number(fp.replacementRatio) || 0).toFixed(6)),
    metadataCompleteness,
    reasons:[
      signal.id === manualId ? 'manual-representative' : '',
      rangeSpan ? `range-span:${rangeSpan}` : '',
      rangeEnd ? `range-end:${rangeEnd}` : '',
      signal.complete ? 'complete' : '',
      bytes ? `bytes:${bytes}` : '',
      replacementPenalty === 0 && fp.prefixHash ? 'decode-clean' : ''
    ].filter(Boolean)
  };
}

function rangeCovers(container, contained) {
  if (!container || !contained) return false;
  const intervals = (container.intervals || [container]).slice().sort((a, b) => a.start - b.start);
  return (contained.intervals || [contained]).every(part => {
    let cursor = part.start;
    for (const interval of intervals) {
      if (interval.end < cursor) continue;
      if (interval.start > cursor) return false;
      cursor = interval.end + 1;
      if (cursor > part.end) return true;
    }
    return false;
  });
}

function relationForMember(member, preferred, analysis) {
  if (member.novel.id === preferred.novel.id) return 'canonical';
  if (analysis?.titleOnlyMatch) return 'alternate-edition';
  if (member.signal.isMultiFile || preferred.signal.isMultiFile || member.signal.supplemental || preferred.signal.supplemental) return 'alternate-edition';
  const memberStart = Number(member.signal.range?.start) || 0;
  const memberEnd = Number(member.signal.range?.end) || 0;
  const preferredStart = Number(preferred.signal.range?.start) || 0;
  const preferredEnd = Number(preferred.signal.range?.end) || 0;
  const memberBytes = Math.max(0, Number(member.signal.fingerprint?.bytes) || Number(member.novel?.fileBytes) || 0);
  const preferredBytes = Math.max(0, Number(preferred.signal.fingerprint?.bytes) || Number(preferred.novel?.fileBytes) || 0);
  const compatibleUnits = rangesUseCompatibleUnits(member.signal.range, preferred.signal.range);
  const bothRanges = !!(member.signal.range && preferred.signal.range);
  const rangeSuperset = bothRanges && compatibleUnits
    && preferredStart <= memberStart && preferredEnd >= memberEnd && (preferredStart < memberStart || preferredEnd > memberEnd);
  if (rangeSuperset && rangeCovers(preferred.signal.range, member.signal.range)) return 'superseded';
  // Similar samples and a larger byte count do not prove coverage of a different
  // episode interval. Keep partial/parallel editions available for review.
  if (bothRanges && (!compatibleUnits || memberStart !== preferredStart || memberEnd !== preferredEnd)) return 'alternate-edition';
  if (!bothRanges && analysis?.contentStrong && preferredBytes > memberBytes * 1.08) return 'superseded';
  const sizeRatio = memberBytes && preferredBytes ? Math.min(memberBytes, preferredBytes) / Math.max(memberBytes, preferredBytes) : 1;
  const rangesEquivalent = (!member.signal.range && !preferred.signal.range) || (bothRanges && compatibleUnits
    && rangeCovers(member.signal.range, preferred.signal.range) && rangeCovers(preferred.signal.range, member.signal.range));
  const leftFp = member.signal.fingerprint || {};
  const rightFp = preferred.signal.fingerprint || {};
  const sampleConflict = ['prefixHash', 'middleHash'].some(key => leftFp[key] && rightFp[key] && leftFp[key] !== rightFp[key]);
  if (!sampleConflict && sizeRatio >= 0.98 && rangesEquivalent && (member.signal.explicitCopy
    || member.signal.normalizedSource === preferred.signal.normalizedSource || analysis?.exactContent)) return 'duplicate-copy';
  return 'alternate-edition';
}

function buildPresentedGroup(members, pairMap, collator, options = {}) {
  const manualGroups = new Map();
  if (options.preferenceService && typeof options.preferenceService.getManualGroupForNovel === 'function') {
    for (const member of members) {
      const group = options.preferenceService.getManualGroupForNovel(member.signal.id);
      if (group?.groupId) manualGroups.set(group.groupId, group);
    }
  }
  const manualGroup = manualGroups.size === 1
    ? [...manualGroups.values()][0]
    : null;
  const memberIds = new Set(members.map(member => String(member.signal.id || '')));
  const manualGroupId = manualGroup && manualGroup.memberIds.every(id => memberIds.has(String(id || ''))) ? String(manualGroup.groupId || '') : '';
  const preferenceKey = manualGroupId ? `manual:${manualGroupId}` : groupPreferenceKey(members);
  const manualId = options.preferenceService && typeof options.preferenceService.getRepresentative === 'function'
    ? options.preferenceService.getRepresentative(preferenceKey)
    : '';
  const qualityById = new Map(members.map(member => [member.signal.id, representativeQuality(member, manualId)]));
  const ordered = members.slice().sort((left, right) => {
    const delta = qualityById.get(right.signal.id).score - qualityById.get(left.signal.id).score;
    if (delta !== 0) return delta;
    const titleCmp = collator.compare(String(left.novel.title || ''), String(right.novel.title || ''));
    if (titleCmp !== 0) return titleCmp;
    return collator.compare(String(left.novel.singlePath || ''), String(right.novel.singlePath || ''));
  });
  const preferred = ordered[0];
  const aliases = ordered.map(item => String(item.novel.id || '')).filter(Boolean);
  let variantConfidence = 1;
  const variants = ordered.map(item => {
    const key = [item.signal.id, preferred.signal.id].sort().join('\0');
    const comparison = item.signal.id === preferred.signal.id ? null : pairMap.get(key) || pairAnalysis(item, preferred, options);
    if (comparison && Number.isFinite(Number(comparison.score))) variantConfidence = Math.min(variantConfidence, Number(comparison.score));
    return {
      id:String(item.novel.id || ''),
      title:String(item.novel.title || ''),
      fileName:item.novel.isMultiFile ? String(item.novel.title || '') : stripTextExtension(item.novel.singlePath),
      relativePath:String(item.signal.sourcePath || item.novel.categoryPath || ''),
      isMultiFile:!!item.novel.isMultiFile,
      isVirtualEpisodeGroup:!!item.novel.isVirtualEpisodeGroup,
      episodeCount:item.signal.episodeCount,
      rangeUnit:item.signal.range?.unit || 'unknown',
      categoryPath:String(item.novel.categoryPath || ''),
      author:item.signal.author || '',
      rangeStart:item.signal.range ? Number(item.signal.range.start) : null,
      rangeEnd:Number(item.signal.range?.end) || null,
      complete:!!item.signal.complete,
      explicitCopy:!!item.signal.explicitCopy,
      relation:relationForMember(item, preferred, comparison),
      similarity:comparison,
      representativeQuality:qualityById.get(item.signal.id)
    };
  });
  // Inspect all member pairs, not just comparisons against the representative.
  let titleOnlyGroup = variants.some(item => item.similarity?.titleOnlyMatch);
  if (!titleOnlyGroup) {
    for (const pair of pairMap.values()) {
      if (pair.titleOnlyMatch && memberIds.has(pair.leftId) && memberIds.has(pair.rightId)) { titleOnlyGroup = true; break; }
    }
  }
  const groupId = crypto.createHash('sha256').update(`library-variant-v642\0${preferenceKey}\0${aliases.slice().sort().join('\0')}`).digest('hex').slice(0, 32);
  const hiddenVariantCount = Math.max(0, ordered.length - 1);
  const representative = {
    ...preferred.novel,
    modifiedAt:Math.max(...ordered.map(item => Number(item.novel.modifiedAt) || 0)),
    title:preferred.signal.hasAppliedMetadata
      ? (preferred.novel.title || preferred.signal.metadataTitle || preferred.signal.baseTitle)
      : (preferred.signal.baseTitle || preferred.novel.title),
    author:preferred.signal.author || preferred.novel.author || '',
    variantGroupId:groupId,
    variantPreferenceKey:preferenceKey,
    variantManualRepresentativeId:manualId && aliases.includes(manualId) ? manualId : '',
    variantCount:ordered.length,
    hiddenVariantCount,
    isVariantGroup:hiddenVariantCount > 0,
    variantMemberIds:aliases,
    progressAliases:aliases,
    variants,
    variantGroupMode:manualGroupId ? 'manual' : 'auto',
    variantManualGroupId:manualGroupId,
    representativeQuality:qualityById.get(preferred.signal.id),
    variantConfidence,
    variantTitleOnly:!!titleOnlyGroup,
    variantSimilarityPass:LIBRARY_VARIANT_SIMILARITY_PASS,
    shelfSearchKey:buildVariantShelfSearchKey(preferred, ordered),
    variantSearchBudgetPass:LIBRARY_VARIANT_SEARCH_BUDGET_PASS
  };
  return { representative, aliases, preferenceKey };
}

function standaloneNovel(member) {
  return {
    ...member.novel,
    author:member.signal.author || member.novel.author || '',
    representativeQuality:representativeQuality(member, ''),
    variantCount:1,
    hiddenVariantCount:0,
    isVariantGroup:false,
    variantMemberIds:[member.signal.id],
    progressAliases:[member.signal.id],
    variants:[],
    variantGroupMode:'single',
    variantManualGroupId:'',
    variantSimilarityPass:LIBRARY_VARIANT_SIMILARITY_PASS
  };
}

function buildLibraryVariantPresentation(library = [], options = {}) {
  const collator = options.collator || new Intl.Collator('ko', { numeric:true, sensitivity:'base' });
  const source = Array.isArray(library) ? library : [];
  if (options.queueFingerprintWork !== false) options.fingerprintService?.requestLibrary?.(source, { limit:Number(options.fingerprintBackgroundBatch) || 64 });
  const manualIds = manualPreferenceMemberIds(options.preferenceService);
  const standalone = source.filter(novel => !novel || (!isAutomaticVariantCandidate(novel) && !manualIds.has(String(novel?.id || '')))).map(novel => ({
    ...novel,
    variantCount:1,
    hiddenVariantCount:0,
    isVariantGroup:false,
    variantMemberIds:[String(novel?.id || '')].filter(Boolean),
    progressAliases:[String(novel?.id || '')].filter(Boolean),
    variants:[],
    variantGroupMode:'single',
    variantManualGroupId:'',
    variantSimilarityPass:LIBRARY_VARIANT_SIMILARITY_PASS
  }));
  const { components } = buildCandidateComponents(source, options);
  const items = standalone.slice();
  const reviewGroups = [];

  for (const originalComponent of components) {
    try {
      if (originalComponent.length < 2) { items.push(standaloneNovel(originalComponent[0])); continue; }
      if (options.queueFingerprintWork !== false) options.fingerprintService?.requestCandidates?.(originalComponent.map(item => item.novel));

      if (componentIsSingleManualGroup(originalComponent, options.preferenceService)) {
        const presented = buildPresentedGroup(originalComponent, new Map(), collator, options).representative;
        presented.variantManualStabilityPass = LIBRARY_VARIANT_MANUAL_STABILITY_PASS;
        items.push(presented);
        continue;
      }

      // Exact-content and large-component fast paths are automatic grouping
      // optimizations. A manual preference is a stronger contract and must not
      // be partitioned by author or coarse bucket heuristics.
      if (componentHasUniformExactContent(originalComponent) && !componentHasManualPreference(originalComponent, options.preferenceService)) {
        const exactGroups = partitionExactContentComponent(originalComponent, options);
        for (const members of exactGroups) {
          if (members.length >= 2) {
            const presented = buildPresentedGroup(members, new Map(), collator, options).representative;
            presented.variantLargeGroupPass = LIBRARY_VARIANT_LARGE_GROUP_PASS;
            items.push(presented);
          } else if (members.length === 1) items.push(standaloneNovel(members[0]));
        }
        continue;
      }

      for (const component of partitionOversizedComponent(originalComponent, options)) {
        if (componentIsSingleManualGroup(component, options.preferenceService)) {
          const presented = buildPresentedGroup(component, new Map(), collator, options).representative;
          presented.variantManualStabilityPass = LIBRARY_VARIANT_MANUAL_STABILITY_PASS;
          items.push(presented);
          continue;
        }
        if (component.length < 2) { items.push(standaloneNovel(component[0])); continue; }
        const pairMap = new Map();
        const reviewPairs = [];
        for (let left = 0; left < component.length; left += 1) {
          for (let right = left + 1; right < component.length; right += 1) {
            const analysis = pairAnalysis(component[left], component[right], options);
            pairMap.set([component[left].signal.id, component[right].signal.id].sort().join('\0'), analysis);
            if (analysis.review) reviewPairs.push(analysis);
          }
        }
        const autoGroups = [];
        // Manual groups are indivisible seeds. Without this, the greedy automatic
        // clique builder could attach one manual member to an automatic group first
        // and strand another explicitly grouped member in a separate card.
        const atomicSeeds = buildManualAtomicSeeds(component, options.preferenceService);
        for (const seed of atomicSeeds) {
          const compatible = autoGroups.find(group => seed.every(member => group.every(existing => {
            const key = [member.signal.id, existing.signal.id].sort().join('\0');
            return pairMap.get(key)?.auto === true;
          })));
          if (compatible) compatible.push(...seed);
          else autoGroups.push(seed.slice());
        }
        for (const members of autoGroups) {
          if (members.length >= 2) items.push(buildPresentedGroup(members, pairMap, collator, options).representative);
          else items.push(standaloneNovel(members[0]));
        }
        if (reviewPairs.length) {
          reviewGroups.push({
            id:crypto.createHash('sha256').update(`library-review-v642\0${component.map(item => item.signal.id).sort().join('\0')}`).digest('hex').slice(0, 32),
            title:component[0].signal.metadataTitle || component[0].signal.baseTitle,
            members:component.map(item => ({ id:item.signal.id, title:item.novel.title, relativePath:item.signal.sourcePath, author:item.signal.author })),
            pairs:reviewPairs
          });
        }
      }
    } finally {
      // A large catalog can retain the original components until the end of
      // the build. Release packed sketches as soon as each group is complete.
      for (const member of originalComponent) decodedSignalSketches.delete(member.signal);
    }
  }

  items.sort((a, b) => {
    const titleCmp = collator.compare(String(a.title || ''), String(b.title || ''));
    if (titleCmp !== 0) return titleCmp;
    return collator.compare(String(a.categoryPath || ''), String(b.categoryPath || ''));
  });
  const byAlias = new Map();
  for (const item of items) {
    const aliases = Array.isArray(item.progressAliases) ? item.progressAliases : [item.id];
    for (const alias of aliases) if (alias) byAlias.set(String(alias), item);
  }
  const reviewCounts = new Map();
  for (const group of reviewGroups) {
    for (const pair of Array.isArray(group && group.pairs) ? group.pairs : []) {
      for (const id of [pair && pair.leftId, pair && pair.rightId].map(value => String(value || '')).filter(Boolean)) {
        reviewCounts.set(id, (reviewCounts.get(id) || 0) + 1);
      }
    }
  }
  for (const item of items) {
    const aliases = Array.isArray(item.progressAliases) ? item.progressAliases : [item.id];
    item.variantReviewCandidateCount = aliases.reduce((sum, id) => sum + Math.max(0, Number(reviewCounts.get(String(id || ''))) || 0), 0);
  }
  return {
    pass:LIBRARY_VARIANT_PRESENTATION_PASS,
    groupingPass:LIBRARY_VARIANT_GROUPING_PASS,
    similarityPass:LIBRARY_VARIANT_SIMILARITY_PASS,
    largeGroupPass:LIBRARY_VARIANT_LARGE_GROUP_PASS,
    coarseBucketPass:LIBRARY_VARIANT_COARSE_BUCKET_PASS,
    manualStabilityPass:LIBRARY_VARIANT_MANUAL_STABILITY_PASS,
    representativePass:LIBRARY_VARIANT_REPRESENTATIVE_PASS,
    items,
    byAlias,
    reviewGroups,
    hiddenVariantCount:items.reduce((sum, item) => sum + Math.max(0, Number(item.hiddenVariantCount) || 0), 0)
  };
}

module.exports = {
  LIBRARY_VARIANT_SEARCH_BUDGET_PASS,
  VARIANT_SHELF_SEARCH_KEY_MAX_CHARS,
  VARIANT_SHELF_SEARCH_SYNOPSIS_MAX_CHARS,
  buildVariantShelfSearchKey,
  LIBRARY_VARIANT_GROUPING_PASS,
  LIBRARY_VARIANT_PRESENTATION_PASS,
  LIBRARY_VARIANT_RANGE_SHAPE_PASS,
  LIBRARY_VARIANT_SIMILARITY_PASS,
  LIBRARY_VARIANT_REPRESENTATIVE_PASS,
  LIBRARY_VARIANT_COARSE_BUCKET_PASS,
  LIBRARY_VARIANT_MANUAL_STABILITY_PASS,
  LIBRARY_VARIANT_INCREMENTAL_TOPOLOGY_PASS,
  variantSourceForNovel,
  normalizeWorkVariantKey,
  hasExplicitCopySuffix,
  extractWorkRanges,
  extractWorkRange,
  deriveVariantSignal,
  variantTitleCandidateKeysForNovel,
  variantCandidateBucketIsActive,
  buildLibraryVariantPresentation,
  authorsCompatible,
  textSimilarity,
  pairAnalysis,
  representativeQuality,
  groupPreferenceKey,
  sketchCandidateKeys
};
