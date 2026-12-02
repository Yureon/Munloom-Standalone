// Shared by the server chapter service, the offline reader and EPUB export.
export const MAX_CHAPTERS = 50000;
export const CHAPTER_PARSER_REVISION = 2;
const MAX_LINE_LENGTH = 512;
const MAX_TITLE_LENGTH = 240;
const LEGACY = 2, FORMAL = 1, PLAIN = 0;
const LEGACY_EP = /^<\s*EP\s*\.\s*(\d{1,7})\s*[:：]\s*([^<>\r\n]{1,240})\s*>$/iu;
const NUMBER_FIRST = /^(?:[제第]\s*)?([0-9０-９]{1,7})\s*(회차|화|회|장|편|話)(.*)$/u;
const LABEL_FIRST = /^(EP(?:ISODE)?|CH(?:APTER)?)\s*[.．]?\s*([0-9０-９]{1,7})(.*)$/iu;
const WRAPPERS = new Map(Object.entries({
  '<':'>', '＜':'＞', '[':']', '［':'］', '【':'】', '〈':'〉', '《':'》', '(':')', '（':'）', '「':'」'
}));
const TITLE_SEPARATOR = /^\s*[:：.．·|｜/／–—-]\s*/u;
const BODY_REFERENCE = /^(?:에서(?:도|는|의)?|에선|에게|에는|에도|으로|부터|까지|마다|보다|이후(?:에|로|부터)?|이전(?:에|까지)?|째|의|를|을|가|이|도|은|는)(?:\s|$)/u;
const SENTENCE_END = /[.!?。！？…]$/u;

export const MAX_CHAPTER_PATTERN_LENGTH = 120;
const PATTERN_FIELD = /\{(?:번호|number|제목|title)\}/gu;
const NUMBER_FIELD = /^(?:\{번호\}|\{number\})$/u;
const fieldName = token => NUMBER_FIELD.test(token) ? 'number' : 'title';

export function normalizeChapterPattern(value = '') {
  if (typeof value !== 'string' || value.length > MAX_CHAPTER_PATTERN_LENGTH || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error('회차 구분 문구를 한 줄로 120자 이내에서 입력하세요.');
  }
  const pattern = value.trim().normalize('NFC');
  const fields = (pattern.match(PATTERN_FIELD) || []).map(fieldName);
  if (new Set(fields).size !== fields.length || (fields.includes('title') && !fields.includes('number')) ||
      /[{}]/u.test(pattern.replace(PATTERN_FIELD,'')) ||
      (fields.length && !NUMBER_FIELD.test(pattern) && !pattern.replace(PATTERN_FIELD,'').trim())) {
    throw new Error('구분할 고정 문구를 넣고 {number}와 {title}은 각각 한 번만 사용하세요.');
  }
  return pattern;
}

function customHeadingReader(pattern) {
  const fields = [...pattern.matchAll(PATTERN_FIELD)];
  if (!fields.length) return source => source.normalize('NFC') === pattern ? {title:source} : null;
  let cursor = 0;
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const parts = fields.map(field => {
    const literal = escape(pattern.slice(cursor,field.index));
    cursor = field.index + field[0].length;
    return literal + (fieldName(field[0]) === 'number' ? '([0-9０-９]{1,7})' : '(.{1,240}?)');
  });
  const matcher = new RegExp('^' + parts.join('') + escape(pattern.slice(cursor)) + '$','u');
  const numberIndex = fields.findIndex(field=>fieldName(field[0]) === 'number') + 1;
  const titleIndex = fields.findIndex(field=>fieldName(field[0]) === 'title') + 1;
  return source => {
    const match = matcher.exec(source.normalize('NFC'));
    if (!match) return null;
    const number = chapterNumber(match[numberIndex]);
    const title = titleIndex ? match[titleIndex].trim() : '';
    return {number,title:(title || source).slice(0,MAX_TITLE_LENGTH)};
  };
}

function headingWrapperEnd(heading, close) {
  const open = heading[0];
  let depth = 1;
  for (let index = 1; index < heading.length; index++) {
    if (heading[index] === open) depth++;
    if (heading[index] === close && --depth === 0) return index;
  }
  return -1;
}

function chapterNumber(digits) {
  return Number(digits.replace(/[０-９]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0)));
}

function readTitle(tail) {
  if (!tail.trim()) return { title:'', separated:false };
  const delimiter = tail.match(TITLE_SEPARATOR);
  if (delimiter) return { title:tail.slice(delimiter[0].length).trim(), separated:true };
  const title = tail.trim();
  const close = WRAPPERS.get(title[0]);
  if (close && title.endsWith(close)) return { title:title.slice(1,-1).trim(), separated:true };
  if (!/^\s/u.test(tail) || title.length > 120 || BODY_REFERENCE.test(title) || SENTENCE_END.test(title)) return null;
  return { title, separated:false };
}

function readHeading(source) {
  const legacy = source.match(LEGACY_EP);
  if (legacy && legacy[2].trim()) return { number:Number(legacy[1]), title:legacy[2].trim(), kind:LEGACY };
  // Preserve the older meaning of a closed EP marker with an empty subtitle.
  if (/^<\s*EP\s*\.\s*\d{1,7}\s*[:：]\s*>$/iu.test(source)) return null;
  const markup = source.match(/^#{1,6}[ \t]*/u);
  let heading = markup ? source.slice(markup[0].length).replace(/[ \t]+#{1,6}$/u, '') : source;
  const close = WRAPPERS.get(heading[0]);
  let suffix = '';
  if (close) {
    const end = headingWrapperEnd(heading, close);
    if (end < 1) return null;
    suffix = heading.slice(end + 1);
    heading = heading.slice(1,end).trim();
  }
  const korean = heading.match(NUMBER_FIRST);
  const labeled = korean ? null : heading.match(LABEL_FIRST);
  if (!korean && !labeled) return null;
  const number = chapterNumber(korean ? korean[1] : labeled[2]);
  const internal = readTitle((korean || labeled)[3]);
  const external = readTitle(suffix);
  if (!internal || !external || (internal.title && external.title)) return null;
  const title = internal.title || external.title || (korean ? `${number}${korean[2]}` : `${labeled[1].toUpperCase()} ${number}`);
  if (title.length > MAX_TITLE_LENGTH) return null;
  const closedLegacyLabel = close === '>' && labeled?.[1].toUpperCase() === 'EP' && !internal.title && !external.title;
  const kind = !closedLegacyLabel && (markup || close || internal.separated || external.separated) ? FORMAL : PLAIN;
  return { number, title, kind };
}

// Stronger markers bound which numbers can be inserted on either side of them.
// In particular, a plain reference must not replace an existing EP anchor.
function mergeHeadings(candidates, anchors, accept) {
  const result = [];
  let last = -1, anchorIndex = 0;
  for (const candidate of candidates) {
    const next = anchors[anchorIndex];
    if (candidate === next) {
      anchorIndex++;
    } else if (candidate.number <= last || candidate.number >= (next?.number ?? Infinity) || !accept(candidate,last,next)) {
      continue;
    }
    result.push(candidate);
    last = candidate.number;
  }
  return result;
}

function selectHeadings(candidates) {
  const legacy = mergeHeadings(candidates, [], candidate => candidate.kind === LEGACY);
  const formal = mergeHeadings(candidates, legacy, candidate => candidate.kind === FORMAL);
  if (formal.length === candidates.length) return formal;
  const nextByNumber = new Map();
  for (let i = candidates.length - 1; i >= 0; i--) {
    const candidate = candidates[i];
    candidate.nextConsecutive = nextByNumber.get(candidate.number + 1);
    nextByNumber.set(candidate.number, candidate);
  }
  return mergeHeadings(candidates, formal, (candidate,last,next) => candidate.kind === PLAIN && (
    candidate.number === last + 1 && last >= 0 ||
    candidate.number + 1 === next?.number ||
    candidate.nextConsecutive && candidate.nextConsecutive.start < (next?.start ?? Infinity)
  ));
}

function selectNumberHeadings(candidates) {
  // Prefer the longest consecutive series so isolated dates or a short
  // sequence in the body cannot displace a longer chapter sequence.
  const runs = new Map();
  let best = null;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const heading = candidates[i];
    const next = runs.get(heading.number + 1);
    const run = {heading, next, length:1 + (next?.length ?? 0)};
    if (run.length >= (runs.get(heading.number)?.length ?? 0)) runs.set(heading.number, run);
    if (run.length >= (best?.length ?? 0)) best = run;
  }
  if (!best || best.length < 2) return [];
  const headings = [];
  for (let run = best; run; run = run.next) headings.push(run.heading);
  return headings;
}

export function createLocalChapterParser(pattern = '') {
  pattern = normalizeChapterPattern(pattern);
  const readCustom = pattern ? customHeadingReader(pattern) : null;
  const numberOnly = NUMBER_FIELD.test(pattern);
  const candidates = [];
  let carry = '', longLine = false, lineStart = 0, total = 0, truncated = false;
  function completeLine() {
    if (longLine || truncated) return;
    const source = carry.trimStart();
    if (!readCustom && !/^[<＜[［【〈《(（「#제第0-9０-９eEcC]/u.test(source)) return;
    const heading = readCustom ? readCustom(source.trimEnd()) : readHeading(source.trimEnd());
    if (!heading) return;
    if (readCustom && !numberOnly) {
      heading.number ??= candidates.length + 1;
      if (heading.number <= (candidates.at(-1)?.number ?? -1)) return;
    }
    if (candidates.length >= MAX_CHAPTERS * 2) { truncated = true; return; }
    candidates.push({ ...heading, start:lineStart + carry.length - source.length });
  }
  return {
    append(part) {
      const text = String(part ?? '');
      let cursor = 0, next;
      while ((next = text.indexOf('\n', cursor)) >= 0) {
        if (!longLine) {
          if (carry.length + next - cursor <= MAX_LINE_LENGTH) carry += text.slice(cursor,next);
          else longLine = true;
        }
        completeLine();
        carry = '';
        longLine = false;
        lineStart = total + next + 1;
        cursor = next + 1;
      }
      if (!longLine && cursor < text.length) {
        if (carry.length + text.length - cursor <= MAX_LINE_LENGTH) carry += text.slice(cursor);
        else { carry = ''; longLine = true; }
      }
      total += text.length;
    },
    finish() {
      completeLine();
      const headings = truncated ? [] : numberOnly ? selectNumberHeadings(candidates) :
        readCustom ? candidates : selectHeadings(candidates);
      if (truncated || headings.length > MAX_CHAPTERS) return { chapters:[], truncated:true, totalChars:total };
      const chapters = headings.map(({number,title,start},index) => ({
        id:`ep:${number}:${index}`, number, title:title.normalize('NFC'), start, end:headings[index+1]?.start ?? total
      }));
      return { chapters, truncated:false, totalChars:total };
    }
  };
}
