import { SHORTCUT_ACTIONS } from './shortcut-model.mjs';
export const LIBRARY_GAMEPAD_ACTIONS=Object.freeze([
  {id:'libraryLeft',label:'서재 · 왼쪽 책',bindings:['button:14','axis:0:-']},
  {id:'libraryRight',label:'서재 · 오른쪽 책',bindings:['button:15','axis:0:+']},
  {id:'libraryUp',label:'서재 · 위쪽 책',bindings:['button:12','axis:1:-']},
  {id:'libraryDown',label:'서재 · 아래쪽 책',bindings:['button:13','axis:1:+']},
  {id:'libraryActivate',label:'서재 · 선택 실행 / 책 열기',bindings:['button:0']},
  {id:'libraryBack',label:'서재 · 뒤로 / 닫기',bindings:['button:1']},
  {id:'libraryMenu',label:'서재 · 책 메뉴',bindings:['button:2']},
  {id:'librarySearch',label:'서재 · 작품 검색',bindings:['button:3']},
  {id:'libraryRegionPrev',label:'서재 · 이전 구역',bindings:['button:4']},
  {id:'libraryRegionNext',label:'서재 · 다음 구역',bindings:['button:5']}
]);
export const ALL_GAMEPAD_ACTIONS=Object.freeze([...SHORTCUT_ACTIONS,...LIBRARY_GAMEPAD_ACTIONS]);
export const isLibraryGamepadAction=id=>LIBRARY_GAMEPAD_ACTIONS.some(action=>action.id===id);
export const libraryMappingGroup=(prefs,id)=>isLibraryGamepadAction(id)?prefs.libraryMappings:prefs.mappings;
export const gamepadActionContext=id=>isLibraryGamepadAction(id)?'library':id.startsWith('ui')?'ui':'reader';
export const UI_GAMEPAD_DEFAULTS=Object.freeze({uiNext:['button:13','axis:1:+'],uiPrev:['button:12','axis:1:-'],uiActivate:['button:0','button:10'],uiBack:['button:1','button:8'],uiIncrease:['button:15','axis:0:+'],uiDecrease:['button:14','axis:0:-']});
const LEGACY_UI={uiNext:'axis:1:+',uiPrev:'axis:1:-',uiActivate:'button:10',uiBack:'button:8',uiIncrease:'axis:0:+',uiDecrease:'axis:0:-'};
function uiDefaults(source){return Object.entries(LEGACY_UI).every(([id,key])=>JSON.stringify(Array.isArray(source[id])?source[id]:[source[id]])===JSON.stringify([key]))?{...source,...UI_GAMEPAD_DEFAULTS}:source;}

export const GAMEPAD_DEFAULTS = Object.freeze({
  readerNext:'button:15', readerPrev:'button:14', readerPageNext:'button:13', readerPagePrev:'button:12',
  readerChapterNext:'button:5', readerChapterPrev:'button:4', searchOpen:'button:1', searchNext:'button:7',
  searchPrev:'button:6', fullscreen:'button:3', bookmarksOpen:'button:0', settingsOpen:'button:9', themeToggle:'button:2',
  ...UI_GAMEPAD_DEFAULTS
});
export function normalizeGamepadBinding(value) {
  if(typeof value!=='string'||value.length>128)return '';
  const parts=value.split('&');
  if(parts.length>8||!parts.every(part=>/^(?:button:(?:[0-9]|[1-5][0-9]|6[0-3])|axis:(?:[0-9]|1[0-5]):[+-])$/.test(part))||new Set(parts).size!==parts.length)return '';
  const axes=new Set();for(const part of parts)if(part.startsWith('axis:')){const axis=part.split(':')[1];if(axes.has(axis))return '';axes.add(axis);}
  return parts.sort((a,b)=>{const x=a.split(':'),y=b.split(':');return (x[0]===y[0]?0:x[0]==='button'?-1:1)||Number(x[1])-Number(y[1])||(x[2]||'').localeCompare(y[2]||'');}).join('&');
}
// Gamepad.id is browser-supplied and may omit vendor identifiers. Port/index is
// intentionally excluded so reconnections reuse the same per-model profile.
export function gamepadDeviceKey(pad){
  if(!pad)return '';
  return JSON.stringify([String(pad.id||'알 수 없는 게임패드').replace(/[\x00-\x1f\x7f]/g,'').slice(0,120),pad.mapping==='standard'?'standard':'unknown',Math.max(0,Math.min(64,pad.buttons?.length||0)),Math.max(0,Math.min(16,pad.axes?.length||0))]);
}
export function gamepadProfileForPad(prefs,pad){
  const normalized=normalizeGamepadPrefs(prefs),profile=normalized.deviceProfiles[gamepadDeviceKey(pad)];
  return profile?{enabled:normalized.enabled,mappings:profile.mappings,libraryMappings:profile.libraryMappings}:normalized;
}
export function saveGamepadDeviceProfile(prefs,key,name,changed){
  const next=normalizeGamepadPrefs(prefs);
  if(!key)return {...next,enabled:changed.enabled,mappings:changed.mappings,libraryMappings:changed.libraryMappings};
  const entries=Object.entries(next.deviceProfiles).filter(([id])=>id!==key);
  // Bound storage growth and keep the edited profile even after many devices.
  next.deviceProfiles=Object.fromEntries(entries.slice(-23));
  next.deviceProfiles[key]={name:String(name||key).slice(0,100),mappings:changed.mappings,libraryMappings:changed.libraryMappings};
  next.enabled=changed.enabled;
  return normalizeGamepadPrefs(next);
}
export function normalizeGamepadPrefs(value) {
  const input=value && typeof value==='object' && !Array.isArray(value)?value:{};
  const source=uiDefaults(input.mappings && typeof input.mappings==='object' && !Array.isArray(input.mappings)?input.mappings:{});
  const readerSeen=new Set(),uiSeen=new Set(),mappings={};
  for(const action of SHORTCUT_ACTIONS){
    const seen=action.id.startsWith('ui')?uiSeen:readerSeen;
    const raw=Object.hasOwn(source,action.id)?source[action.id]:GAMEPAD_DEFAULTS[action.id];
    mappings[action.id]=[];
    for(const binding of (Array.isArray(raw)?raw:[raw]).map(normalizeGamepadBinding)){
      if(!binding || seen.has(binding))continue;
      seen.add(binding);mappings[action.id].push(binding);
    }
  }
  const librarySource=input.libraryMappings&&typeof input.libraryMappings==='object'&&!Array.isArray(input.libraryMappings)?input.libraryMappings:{};
  const librarySeen=new Set(),libraryMappings={};
  for(const action of LIBRARY_GAMEPAD_ACTIONS){
    const raw=Object.hasOwn(librarySource,action.id)?librarySource[action.id]:action.bindings;
    libraryMappings[action.id]=[];
    for(const binding of (Array.isArray(raw)?raw:[raw]).map(normalizeGamepadBinding)){
      if(!binding||librarySeen.has(binding))continue;
      librarySeen.add(binding);libraryMappings[action.id].push(binding);
    }
  }
  const deviceProfiles={};
  const raw=input.deviceProfiles && typeof input.deviceProfiles==='object' && !Array.isArray(input.deviceProfiles)?input.deviceProfiles:{};
  for(const [key,profile] of Object.entries(raw).slice(-24)){
    if(!key || key.length>250 || key[0]!=='[' || !profile || typeof profile!=='object'||Array.isArray(profile))continue;
    const resolved=normalizeGamepadProfileMappings(profile);
    deviceProfiles[key]={name:String(profile.name||'게임패드').slice(0,100),...resolved};
  }
  return {enabled:input.enabled===true,mappings,libraryMappings,deviceProfiles};
}
function normalizeGamepadProfileMappings(profile){
  const normalized=normalizeGamepadPrefs({enabled:true,mappings:profile.mappings,libraryMappings:profile.libraryMappings});
  return {mappings:normalized.mappings,libraryMappings:normalized.libraryMappings};
}
// The account shares bindings and per-model profiles, but never the local
// Gamepad API enable switch. Keep this representation separate from `gamepad`.
export function sharedGamepadBindings(value){
  const raw=value && typeof value==='object'?value:{};
  const prefs=normalizeGamepadPrefs(raw);
  return {mappings:prefs.mappings,libraryMappings:prefs.libraryMappings,deviceProfiles:prefs.deviceProfiles};
}
export function applySharedGamepadBindings(local,bindings){
  const localPrefs=normalizeGamepadPrefs(local);
  if(!bindings || typeof bindings!=='object')return localPrefs;
  return normalizeGamepadPrefs({...sharedGamepadBindings(bindings),enabled:localPrefs.enabled});
}
// Standard layout positions: https://w3c.github.io/gamepad/#remapping
const STANDARD_BUTTON_LABELS=Object.freeze([
  'A / ✕ · 아래 버튼','B / ○ · 오른쪽 버튼','X / □ · 왼쪽 버튼','Y / △ · 위 버튼',
  'LB / L1 · 왼쪽 어깨','RB / R1 · 오른쪽 어깨','LT / L2 · 왼쪽 트리거','RT / R2 · 오른쪽 트리거',
  '보기 / 선택 (View / Select)','메뉴 / 시작 (Menu / Start)','왼쪽 스틱 누르기 (L3)','오른쪽 스틱 누르기 (R3)',
  '십자키 ↑ 위','십자키 ↓ 아래','십자키 ← 왼쪽','십자키 → 오른쪽','홈 / 가이드'
]);
const STANDARD_AXIS_LABELS=Object.freeze({
  '0:-':'왼쪽 스틱 ← 왼쪽','0:+':'왼쪽 스틱 → 오른쪽','1:-':'왼쪽 스틱 ↑ 위','1:+':'왼쪽 스틱 ↓ 아래',
  '2:-':'오른쪽 스틱 ← 왼쪽','2:+':'오른쪽 스틱 → 오른쪽','3:-':'오른쪽 스틱 ↑ 위','3:+':'오른쪽 스틱 ↓ 아래'
});
export function formatGamepadBinding(value, options={}) {
  const binding=normalizeGamepadBinding(value);if(!binding)return '미지정';
  if(binding.includes('&')){const parts=binding.split('&').sort((a,b)=>{const weight=x=>/^button:[4-7]$/.test(x)?0:1;return weight(a)-weight(b);});return parts.map(part=>formatGamepadBinding(part,options).split(' · ')[0]).join(' + ');}
  const [kind,index,direction]=binding.split(':');
  const standard=options?.mapping===undefined||options.mapping==='standard';
  if(standard){
    const label=kind==='button'?STANDARD_BUTTON_LABELS[Number(index)]:STANDARD_AXIS_LABELS[index+':'+direction];
    if(label)return label;
  }
  return kind==='button'?`추가 버튼 ${Number(index)+1}`:`추가 축 ${Number(index)+1} ${direction}`;
}
// Separate press/release thresholds prevent analog jitter from producing many taps.
export function pressedGamepadInputs(pad, previous=new Set(), resume=false) {
  const inputs=new Set();
  Array.from(pad?.buttons || []).slice(0,64).forEach((button,index)=>{
    const key=`button:${index}`,value=Number(button?.value)||0;
    if(button?.pressed || value>=(resume || previous.has(key)?0.35:0.65))inputs.add(key);
  });
  Array.from(pad?.axes || []).slice(0,16).forEach((value,index)=>{
    for(const direction of ['-','+']){
      const key=`axis:${index}:${direction}`,amount=Number(value)*(direction==='-'?-1:1);
      if(amount>=(resume || previous.has(key)?0.35:0.65))inputs.add(key);
    }
  });
  return inputs;
}
