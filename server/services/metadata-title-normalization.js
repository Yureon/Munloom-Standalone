'use strict';

const METADATA_TITLE_NORMALIZATION_SETTINGS_PASS = 'v774-metadata-title-normalization-settings-pass';

const DEFAULT_TITLE_NORMALIZATION_STRIP_TOKENS = Object.freeze([
  '독점','단행본','이용권','선공개','완결','연재','연재중','웹소설','합본','합본판','개정판','완전판','특별판','세트',
  '19세','19금','성인','무료','유료','e-book','ebook','이북'
]);

const DEFAULT_TITLE_NORMALIZATION_EDITION_TOKENS = Object.freeze([
  '단행본','합본','합본판','세트','e-book','ebook','이북','개정판','완전판','특별판'
]);

const OPEN_TO_CLOSE = Object.freeze({ '[':']', '(':')', '（':'）', '{':'}', '<':'>', '【':'】' });
const OUTER_WRAPPER_RE = /^\s*([\[(（{<【])\s*(.*?)\s*([\])）}>】])\s*$/u;
const LEADING_BADGE_RE = /^\s*[[(（{<【]\s*([^\])）}>】]{1,120})\s*[\])）}>】]\s*/u;
const TRAILING_BADGE_RE = /\s*[[(（{<【]\s*([^\])）}>】]{1,120})\s*[\])）}>】]\s*$/u;

function cleanText(value, max = 300) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function normalizeToken(value) {
  let token = cleanText(value, 80).normalize('NFKC');
  const match = token.match(OUTER_WRAPPER_RE);
  if (match && OPEN_TO_CLOSE[match[1]] === match[3]) token = cleanText(match[2], 80).normalize('NFKC');
  token = token.replace(/^[\s,;|·+&/_:：\-]+|[\s,;|·+&/_:：\-]+$/gu, '').trim();
  return token.slice(0, 40);
}

function normalizeTokenList(value, fallback = []) {
  const input = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[\n\r,;]+/u)
      : fallback;
  const out = [];
  const seen = new Set();
  for (const raw of input || []) {
    const token = normalizeToken(raw);
    const key = token.toLocaleLowerCase('ko-KR');
    if (!token || seen.has(key)) continue;
    seen.add(key);
    out.push(token);
    if (out.length >= 64) break;
  }
  return out;
}

function normalizeTitleNormalizationSettings(value = {}, options = {}) {
  const source = value && typeof value === 'object' ? value : {};
  const defaults = options.defaults !== false;
  const stripFallback = defaults ? DEFAULT_TITLE_NORMALIZATION_STRIP_TOKENS : [];
  const editionFallback = defaults ? DEFAULT_TITLE_NORMALIZATION_EDITION_TOKENS : [];
  return {
    enabled:source.enabled !== false,
    stripTokens:normalizeTokenList(Object.prototype.hasOwnProperty.call(source, 'stripTokens') ? source.stripTokens : stripFallback, stripFallback),
    editionTokens:normalizeTokenList(Object.prototype.hasOwnProperty.call(source, 'editionTokens') ? source.editionTokens : editionFallback, editionFallback),
    defaults:{
      stripTokens:[...DEFAULT_TITLE_NORMALIZATION_STRIP_TOKENS],
      editionTokens:[...DEFAULT_TITLE_NORMALIZATION_EDITION_TOKENS]
    },
    pass:METADATA_TITLE_NORMALIZATION_SETTINGS_PASS
  };
}

function escapedTokenPattern(tokens) {
  return normalizeTokenList(tokens, [])
    .sort((a,b) => b.length - a.length || a.localeCompare(b, 'ko'))
    .map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
}

function tokenRegex(tokens, flags = 'giu') {
  const source = escapedTokenPattern(tokens);
  return source ? new RegExp(`(?:${source})`, flags) : null;
}

function tokenSet(tokens) {
  return new Set(normalizeTokenList(tokens, []).map(token => token.toLocaleLowerCase('ko-KR')));
}

function badgeOnly(value, tokens) {
  const source = cleanText(value, 120).normalize('NFKC').toLocaleLowerCase('ko-KR');
  if (!source) return false;
  const regex = tokenRegex(tokens, 'giu');
  if (!regex) return false;
  const remainder = source
    .replace(regex, '')
    .replace(/[\s,.;/|·+&\-_:：]+/gu, '');
  return remainder === '';
}

function extractBadgeTokensFromGroup(value, tokens) {
  const regex = tokenRegex(tokens, 'giu');
  if (!regex) return [];
  return Array.from(String(value || '').matchAll(regex), match => normalizeToken(match[0]).toLocaleLowerCase('ko-KR')).filter(Boolean);
}

function extractProviderCandidateTitleBadges(value, config = null) {
  const settings = normalizeTitleNormalizationSettings(config || {});
  if (!settings.enabled) return [];
  const recognitionTokens = [...settings.stripTokens, ...settings.editionTokens];
  let title = cleanText(value, 300).normalize('NFKC');
  const badges = [];
  for (let pass = 0; pass < 12; pass += 1) {
    const before = title;
    const start = title.match(LEADING_BADGE_RE);
    if (start && badgeOnly(start[1], recognitionTokens)) {
      badges.push(...extractBadgeTokensFromGroup(start[1], recognitionTokens));
      title = title.slice(start[0].length).trim();
    }
    const end = title.match(TRAILING_BADGE_RE);
    if (end && badgeOnly(end[1], recognitionTokens)) {
      badges.push(...extractBadgeTokensFromGroup(end[1], recognitionTokens));
      title = title.slice(0, Math.max(0, title.length - end[0].length)).trim();
    }
    title = title.replace(/^[\s|·,:：/\-]+|[\s|·,:：/\-]+$/gu, '').trim();
    if (title === before) break;
  }
  return Array.from(new Set(badges)).slice(0, 12);
}

function cleanProviderCandidateTitle(value, config = null) {
  const settings = normalizeTitleNormalizationSettings(config || {});
  let title = cleanText(value, 300).normalize('NFKC');
  if (!settings.enabled || !settings.stripTokens.length) return cleanText(title, 300);
  for (let pass = 0; pass < 12; pass += 1) {
    const before = title;
    const start = title.match(LEADING_BADGE_RE);
    if (start && badgeOnly(start[1], settings.stripTokens)) title = title.slice(start[0].length).trim();
    const end = title.match(TRAILING_BADGE_RE);
    if (end && badgeOnly(end[1], settings.stripTokens)) title = title.slice(0, Math.max(0, title.length - end[0].length)).trim();
    title = title.replace(/^[\s|·,:：/\-]+|[\s|·,:：/\-]+$/gu, '').trim();
    if (title === before) break;
  }
  return cleanText(title, 300);
}

function isEditionBadge(value, config = null) {
  const settings = normalizeTitleNormalizationSettings(config || {});
  if (!settings.enabled) return false;
  return tokenSet(settings.editionTokens).has(normalizeToken(value).toLocaleLowerCase('ko-KR'));
}

function previewProviderCandidateTitle(value, config = null) {
  const settings = normalizeTitleNormalizationSettings(config || {});
  const badges = extractProviderCandidateTitleBadges(value, settings);
  return {
    input:cleanText(value, 300),
    title:cleanProviderCandidateTitle(value, settings),
    badges,
    editionBadges:badges.filter(value => isEditionBadge(value, settings)),
    pass:METADATA_TITLE_NORMALIZATION_SETTINGS_PASS
  };
}

module.exports = {
  METADATA_TITLE_NORMALIZATION_SETTINGS_PASS,
  DEFAULT_TITLE_NORMALIZATION_STRIP_TOKENS,
  DEFAULT_TITLE_NORMALIZATION_EDITION_TOKENS,
  normalizeTokenList,
  normalizeTitleNormalizationSettings,
  extractProviderCandidateTitleBadges,
  cleanProviderCandidateTitle,
  isEditionBadge,
  previewProviderCandidateTitle
};
