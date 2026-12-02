export const SHORTCUT_ACTIONS = [
  { id: 'searchOpen', category: '검색', label: '검색 열기', desc: '현재 작품의 본문 검색창을 엽니다.', defaultKey: '/' },
  { id: 'searchNext', category: '검색', label: '다음 검색 결과', desc: '검색 결과가 있을 때 다음 결과로 이동합니다.', defaultKey: 'F3' },
  { id: 'searchPrev', category: '검색', label: '이전 검색 결과', desc: '검색 결과가 있을 때 이전 결과로 이동합니다.', defaultKey: 'Shift+F3' },
  { id: 'readerNext', category: '리더', label: '다음 화면', desc: '화면 이동 비율에 맞춰 아래로 이동합니다. 기본: 오른쪽·아래.', defaultKey: 'ArrowRight', alternateDefaultKeys:['ArrowDown'] },
  { id: 'readerPrev', category: '리더', label: '이전 화면', desc: '같은 단위로 위로 이동합니다. 기본: 왼쪽·위.', defaultKey: 'ArrowLeft', alternateDefaultKeys:['ArrowUp'] },
  { id: 'readerPageNext', category: '리더', label: '다음 화면 보조', desc: 'PageDown으로 한 화면씩 아래로 이동합니다.', defaultKey: 'PageDown' },
  { id: 'readerPagePrev', category: '리더', label: '이전 화면 보조', desc: 'PageUp으로 한 화면씩 위로 이동합니다.', defaultKey: 'PageUp' },
  { id: 'readerChapterNext', category: '리더', label: '다음 화', desc: '리더의 다음 화 버튼과 같은 동작입니다.', defaultKey: '' },
  { id: 'readerChapterPrev', category: '리더', label: '이전 화', desc: '리더의 이전 화 버튼과 같은 동작입니다.', defaultKey: '' },
  { id: 'fullscreen', category: '리더', label: '전체화면 전환', desc: '전체화면을 켜거나 끕니다.', defaultKey: 'F' },
  { id: 'readerChromeToggle', category: '리더', label: '상단/하단바 전환', desc: '리더의 상단바와 하단바를 함께 표시하거나 숨깁니다.', defaultKey: '' },
  { id: 'readerLibrary', category: '리더', label: '서재로 돌아가기', desc: '리더의 서재 복귀 버튼과 같은 동작입니다.', defaultKey: '' },
  { id: 'bookmarksOpen', category: '도구', label: '북마크 열기', desc: '북마크 패널을 엽니다.', defaultKey: 'B' },
  { id: 'settingsOpen', category: '도구', label: '설정 열기', desc: '설정 패널을 엽니다.', defaultKey: ',' },
  { id: 'themeToggle', category: '도구', label: '다크/라이트 전환', desc: '현재 테마 모드를 전환합니다.', defaultKey: 'T' },
  { id: 'uiNext', category: '화면 조작', label: '다음 항목', desc: 'Tab', defaultKey: '' },
  { id: 'uiPrev', category: '화면 조작', label: '이전 항목', desc: 'Shift+Tab', defaultKey: '' },
  { id: 'uiActivate', category: '화면 조작', label: '선택 실행', desc: 'Enter / Space', defaultKey: '' },
  { id: 'uiBack', category: '화면 조작', label: '뒤로 / 닫기', desc: 'Esc', defaultKey: '' },
  { id: 'uiIncrease', category: '화면 조작', label: '설정값 높이기', desc: '숫자·슬라이더·선택 메뉴를 조절합니다.', defaultKey: '' },
  { id: 'uiDecrease', category: '화면 조작', label: '설정값 낮추기', desc: '숫자·슬라이더·선택 메뉴를 조절합니다.', defaultKey: '' },
  { id: 'uiScrollDown', category: '화면 조작', label: '아래로 스크롤', defaultKey: '' },
  { id: 'uiScrollUp', category: '화면 조작', label: '위로 스크롤', defaultKey: '' }
];

const LIBRARY_KEYBOARD_ACTIONS = [
  { id:'libraryLeft', category:'서재 탐색', label:'서재 · 왼쪽 책', defaultKey:'ArrowLeft' },
  { id:'libraryRight', category:'서재 탐색', label:'서재 · 오른쪽 책', defaultKey:'ArrowRight' },
  { id:'libraryUp', category:'서재 탐색', label:'서재 · 위쪽 책', defaultKey:'ArrowUp' },
  { id:'libraryDown', category:'서재 탐색', label:'서재 · 아래쪽 책', defaultKey:'ArrowDown' },
  { id:'libraryActivate', category:'서재 탐색', label:'서재 · 선택 실행 / 책 열기', defaultKey:'Enter', alternateDefaultKeys:['Space'] },
  { id:'libraryBack', category:'서재 탐색', label:'서재 · 뒤로 / 닫기', defaultKey:'Escape' },
  { id:'libraryMenu', category:'서재 탐색', label:'서재 · 책 메뉴', defaultKey:'Shift+F10' },
  { id:'librarySearch', category:'서재 탐색', label:'서재 · 작품 검색', defaultKey:'/' },
  { id:'libraryRegionPrev', category:'서재 탐색', label:'서재 · 이전 구역', defaultKey:'' },
  { id:'libraryRegionNext', category:'서재 탐색', label:'서재 · 다음 구역', defaultKey:'' },
  { id:'librarySettingsOpen', category:'도구', label:'설정 열기', defaultKey:',', inheritFrom:'settingsOpen' },
  { id:'libraryBookmarksOpen', category:'도구', label:'북마크 열기', defaultKey:'B', inheritFrom:'bookmarksOpen' },
  { id:'libraryThemeToggle', category:'도구', label:'다크/라이트 전환', defaultKey:'T', inheritFrom:'themeToggle' }
];
export const KEYBOARD_ACTIONS = Object.freeze([...SHORTCUT_ACTIONS,...LIBRARY_KEYBOARD_ACTIONS]);
export const shortcutActionContext = id => id.startsWith('library')?'library':id.startsWith('ui')?'ui':'reader';
export const READER_KEYBOARD_NAV_ACTIONS = Object.freeze([
  'readerChromeToggle','readerLibrary','readerNext','readerPageNext','readerPrev','readerPagePrev','fullscreen'
]);

const DEFAULT_SHORTCUTS = Object.freeze(KEYBOARD_ACTIONS.reduce((acc, action) => {
  acc[action.id] = Object.freeze([action.defaultKey, ...(action.alternateDefaultKeys || [])].filter(Boolean));
  return acc;
}, {}));

export function normalizeKeyName(value) {
  if (value === ' ') return 'Space';
  if (value === '+') return 'Plus';
  const raw = String(value || '').trim();
  if (!raw) return '';
  const aliases = {
    ' ': 'Space', Spacebar: 'Space', Esc: 'Escape', Del: 'Delete', Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown'
  };
  const aliased = aliases[raw] || raw;
  if (aliased.length === 1) return aliased.toUpperCase();
  if (/^f\d{1,2}$/i.test(aliased)) return aliased.toUpperCase();
  return aliased;
}

export function normalizeShortcutString(value) {
  let raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || raw.length > 40) return '';
  if(raw==='+')raw='Plus';
  else if(raw.endsWith('++'))raw=raw.slice(0,-1)+'Plus';
  const parts = raw.split('+').map(part => part.trim()).filter(Boolean);
  if (!parts.length) return '';
  const key = normalizeKeyName(parts.pop());
  if (!key) return '';
  const mods = new Set();
  parts.forEach(part => {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control') mods.add('Ctrl');
    else if (lower === 'alt' || lower === 'option') mods.add('Alt');
    else if (lower === 'shift') mods.add('Shift');
    else if (lower === 'meta' || lower === 'cmd' || lower === 'command') mods.add('Meta');
  });
  return ['Ctrl','Alt','Shift','Meta'].filter(mod => mods.has(mod)).concat(key).join('+');
}

export function defaultShortcuts() {
  return Object.fromEntries(Object.entries(DEFAULT_SHORTCUTS).map(([id, keys]) => [id, [...keys]]));
}

export function normalizeShortcutBindings(value) {
  return [...new Set((Array.isArray(value) ? value : [value]).map(normalizeShortcutString).filter(Boolean))];
}

export function normalizeShortcutMap(value) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const out = defaultShortcuts();
  KEYBOARD_ACTIONS.forEach(action => {
    if (!Object.hasOwn(input, action.id)) {
      if(action.inheritFrom)out[action.id]=[...out[action.inheritFrom]];
      return;
    }
    const raw=input[action.id];
    out[action.id] = normalizeShortcutBindings(raw);
    // Older releases stored one key and supplied these arrow aliases implicitly.
    // Arrays are explicit, so removing an individual alias stays removed.
    if(typeof raw==='string' && out[action.id][0]===action.defaultKey){
      out[action.id].push(...(action.alternateDefaultKeys || []));
    }
  });
  for(const action of KEYBOARD_ACTIONS){
    if(!action.alternateDefaultKeys)continue;
    const raw=input[action.id];
    if(Array.isArray(raw) || (raw!==undefined && raw!==action.defaultKey))continue;
    out[action.id]=out[action.id].filter(key=>key===action.defaultKey || !KEYBOARD_ACTIONS.some(other=>other.id!==action.id && shortcutActionContext(other.id)===shortcutActionContext(action.id) && out[other.id].includes(key)));
  }
  // New navigation defaults must not override existing shelf tool assignments.
  for(const action of LIBRARY_KEYBOARD_ACTIONS){
    if(Object.hasOwn(input,action.id)||action.inheritFrom)continue;
    out[action.id]=out[action.id].filter(key=>!LIBRARY_KEYBOARD_ACTIONS.some(other=>other.id!==action.id && (other.inheritFrom || Object.hasOwn(input,other.id)) && out[other.id].includes(key)));
  }
  return out;
}
