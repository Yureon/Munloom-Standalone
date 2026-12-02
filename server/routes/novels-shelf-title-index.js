'use strict';

const INITIALS = ['ㄱ','ㄱ','ㄴ','ㄷ','ㄷ','ㄹ','ㅁ','ㅂ','ㅂ','ㅅ','ㅅ','ㅇ','ㅈ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
const TITLE_KEYS = [...new Set(INITIALS), ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '0-9', '#'];
function titleInitialForNovel(novel) {
  const title = String(novel?.title || novel?.fileName || '').trim().normalize('NFKC');
  const first = title.codePointAt(0);
  if (first >= 0xac00 && first <= 0xd7a3) return INITIALS[Math.floor((first - 0xac00) / 588)];
  if (first >= 0x1100 && first <= 0x1112) return INITIALS[first - 0x1100];
  const latin = title.normalize('NFD').replace(/\p{M}/gu, '').charAt(0).toUpperCase();
  if (/^[A-Z]$/.test(latin)) return latin;
  return /^[0-9]$/.test(latin) ? '0-9' : '#';
}
function normalizeTitleInitial(value) { return TITLE_KEYS.includes(String(value || '')) ? String(value) : ''; }
function buildShelfTitleIndex(items) {
  const groups = new Map();
  items.forEach((novel, index) => {
    const key = titleInitialForNovel(novel);
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { key, count:1, index });
  });
  return TITLE_KEYS.filter(key => groups.has(key)).map(key => groups.get(key));
}
module.exports = { titleInitialForNovel, normalizeTitleInitial, buildShelfTitleIndex };
