'use strict';
// Keep normalization aligned with the browser model; covered by parity checks.
const SHORTCUT_ACTIONS = [
  {id:'searchOpen',defaultKey:'/'},
  {id:'searchNext',defaultKey:'F3'},
  {id:'searchPrev',defaultKey:'Shift+F3'},
  {id:'readerNext',defaultKey:'ArrowRight',alternateDefaultKeys:['ArrowDown']},
  {id:'readerPrev',defaultKey:'ArrowLeft',alternateDefaultKeys:['ArrowUp']},
  {id:'readerPageNext',defaultKey:'PageDown'},
  {id:'readerPagePrev',defaultKey:'PageUp'},
  {id:'readerChapterNext',defaultKey:''},
  {id:'readerChapterPrev',defaultKey:''},
  {id:'fullscreen',defaultKey:'F'},
  {id:'readerChromeToggle',defaultKey:''},
  {id:'readerLibrary',defaultKey:''},
  {id:'bookmarksOpen',defaultKey:'B'},
  {id:'settingsOpen',defaultKey:','},
  {id:'themeToggle',defaultKey:'T'},
  {id:'uiNext',defaultKey:''},
  {id:'uiPrev',defaultKey:''},
  {id:'uiActivate',defaultKey:''},
  {id:'uiBack',defaultKey:''},
  {id:'uiIncrease',defaultKey:''},
  {id:'uiDecrease',defaultKey:''},
  {id:'uiScrollDown',defaultKey:''},
  {id:'uiScrollUp',defaultKey:''},
];
const LIBRARY_KEYBOARD_ACTIONS = [
  {id:'libraryLeft',defaultKey:'ArrowLeft'},
  {id:'libraryRight',defaultKey:'ArrowRight'},
  {id:'libraryUp',defaultKey:'ArrowUp'},
  {id:'libraryDown',defaultKey:'ArrowDown'},
  {id:'libraryActivate',defaultKey:'Enter',alternateDefaultKeys:['Space']},
  {id:'libraryBack',defaultKey:'Escape'},
  {id:'libraryMenu',defaultKey:'Shift+F10'},
  {id:'librarySearch',defaultKey:'/'},
  {id:'libraryRegionPrev',defaultKey:''},
  {id:'libraryRegionNext',defaultKey:''},
  {id:'librarySettingsOpen',defaultKey:',',inheritFrom:'settingsOpen'},
  {id:'libraryBookmarksOpen',defaultKey:'B',inheritFrom:'bookmarksOpen'},
  {id:'libraryThemeToggle',defaultKey:'T',inheritFrom:'themeToggle'}
];
const KEYBOARD_ACTIONS = [...SHORTCUT_ACTIONS,...LIBRARY_KEYBOARD_ACTIONS];
const shortcutActionContext = id => id.startsWith('library')?'library':id.startsWith('ui')?'ui':'reader';
const DEFAULT_SHORTCUTS = Object.freeze(KEYBOARD_ACTIONS.reduce((acc, action) => {
  acc[action.id] = Object.freeze([action.defaultKey, ...(action.alternateDefaultKeys || [])].filter(Boolean));
  return acc;
}, {}));

function normalizeKeyName(value) {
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

function normalizeShortcutString(value) {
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

function defaultShortcuts() {
  return Object.fromEntries(Object.entries(DEFAULT_SHORTCUTS).map(([id, keys]) => [id, [...keys]]));
}

function normalizeShortcutBindings(value) {
  return [...new Set((Array.isArray(value) ? value : [value]).map(normalizeShortcutString).filter(Boolean))];
}

function normalizeShortcutMap(value) {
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
  for(const action of LIBRARY_KEYBOARD_ACTIONS){
    if(Object.hasOwn(input,action.id)||action.inheritFrom)continue;
    out[action.id]=out[action.id].filter(key=>!LIBRARY_KEYBOARD_ACTIONS.some(other=>other.id!==action.id && (other.inheritFrom || Object.hasOwn(input,other.id)) && out[other.id].includes(key)));
  }
  return out;
}

module.exports={normalizeShortcutMap};
