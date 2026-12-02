'use strict';
const HARDWARE_ACTION_IDS=Object.freeze(['searchOpen','searchNext','searchPrev','readerNext','readerPrev','readerPageNext','readerPagePrev','readerChapterNext','readerChapterPrev','fullscreen','readerChromeToggle','readerLibrary','bookmarksOpen','settingsOpen','themeToggle','uiNext','uiPrev','uiActivate','uiBack','uiIncrease','uiDecrease','uiScrollDown','uiScrollUp']);
const UI_DEFAULTS={uiNext:['button:13','axis:1:+'],uiPrev:['button:12','axis:1:-'],uiActivate:['button:0','button:10'],uiBack:['button:1','button:8'],uiIncrease:['button:15','axis:0:+'],uiDecrease:['button:14','axis:0:-']};
const LEGACY_UI={uiNext:'axis:1:+',uiPrev:'axis:1:-',uiActivate:'button:10',uiBack:'button:8',uiIncrease:'axis:0:+',uiDecrease:'axis:0:-'};
const DEFAULTS={readerNext:'button:15',readerPrev:'button:14',readerPageNext:'button:13',readerPagePrev:'button:12',readerChapterNext:'button:5',readerChapterPrev:'button:4',searchOpen:'button:1',searchNext:'button:7',searchPrev:'button:6',fullscreen:'button:3',bookmarksOpen:'button:0',settingsOpen:'button:9',themeToggle:'button:2',...UI_DEFAULTS};
function normalizeGamepadBinding(value) {
  if(typeof value!=='string'||value.length>128)return '';
  const parts=value.split('&');
  if(parts.length>8||!parts.every(part=>/^(?:button:(?:[0-9]|[1-5][0-9]|6[0-3])|axis:(?:[0-9]|1[0-5]):[+-])$/.test(part))||new Set(parts).size!==parts.length)return '';
  const axes=new Set();for(const part of parts)if(part.startsWith('axis:')){const axis=part.split(':')[1];if(axes.has(axis))return '';axes.add(axis);}
  return parts.sort((a,b)=>{const x=a.split(':'),y=b.split(':');return (x[0]===y[0]?0:x[0]==='button'?-1:1)||Number(x[1])-Number(y[1])||(x[2]||'').localeCompare(y[2]||'');}).join('&');
}
function normalizeGamepadPrefs(value){
  const input=value && typeof value==='object' && !Array.isArray(value)?value:{};
  let source=input.mappings && typeof input.mappings==='object' && !Array.isArray(input.mappings)?input.mappings:{};
  if(Object.entries(LEGACY_UI).every(([id,key])=>JSON.stringify(Array.isArray(source[id])?source[id]:[source[id]])===JSON.stringify([key])))source={...source,...UI_DEFAULTS};
  const readerSeen=new Set(),uiSeen=new Set(),mappings={};
  for(const id of HARDWARE_ACTION_IDS){
    const seen=id.startsWith('ui')?uiSeen:readerSeen;
    const raw=Object.hasOwn(source,id)?source[id]:DEFAULTS[id];
    mappings[id]=[];
    for(const value of Array.isArray(raw)?raw:[raw]){
      const binding=normalizeGamepadBinding(value);
      if(!binding || seen.has(binding))continue;
      seen.add(binding);mappings[id].push(binding);
    }
  }
  const defaults={libraryLeft:['button:14','axis:0:-'],libraryRight:['button:15','axis:0:+'],libraryUp:['button:12','axis:1:-'],libraryDown:['button:13','axis:1:+'],libraryActivate:['button:0'],libraryBack:['button:1'],libraryMenu:['button:2'],librarySearch:['button:3'],libraryRegionPrev:['button:4'],libraryRegionNext:['button:5']};
  const librarySource=input.libraryMappings&&typeof input.libraryMappings==='object'&&!Array.isArray(input.libraryMappings)?input.libraryMappings:{},libraryMappings={},librarySeen=new Set();
  for(const id of Object.keys(defaults)){
    const raw=Object.hasOwn(librarySource,id)?librarySource[id]:defaults[id];libraryMappings[id]=[];
    for(const value of Array.isArray(raw)?raw:[raw]){
      const binding=normalizeGamepadBinding(value);
      if(!binding||librarySeen.has(binding))continue;
      librarySeen.add(binding);libraryMappings[id].push(binding);
    }
  }
  const deviceProfiles={};const raw=input.deviceProfiles&&typeof input.deviceProfiles==='object'&&!Array.isArray(input.deviceProfiles)?input.deviceProfiles:{};
  for(const [key,profile] of Object.entries(raw).slice(-24)){
    if(!key||key.length>250||key[0]!=='['||!profile||typeof profile!=='object'||Array.isArray(profile))continue;
    const normalized=normalizeGamepadPrefs({enabled:true,mappings:profile.mappings,libraryMappings:profile.libraryMappings});
    deviceProfiles[key]={name:String(profile.name||'게임패드').slice(0,100),mappings:normalized.mappings,libraryMappings:normalized.libraryMappings};
  }
  return{enabled:input.enabled===true,mappings,libraryMappings,deviceProfiles};
}
module.exports={HARDWARE_ACTION_IDS,normalizeGamepadPrefs,normalizeGamepadBinding};
