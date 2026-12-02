(function(root){
 'use strict';
 var HISTORY='txt-reader.localAppearanceHistory.v1',MODE='txt-reader.localAppearanceMode.v1',LOCAL_PREFS='txt-reader.rebuild.scope.!device-local-library-v1!.prefs';
 var colors=['bg','surface','text','accent','readerBg','readerText'];
 var ranges={uiFontSize:[12,22],readerFontSize:[10,40],lineHeight:[1.2,3.5],brightness:[50,130]};
 var fontKeys=['uiFontFamily','fontFamily','fontFamilyShared','fontFamilyDevice'];
 function read(key){try{var value=JSON.parse(root.localStorage.getItem(key)||'null');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch(_){return {};}}
 function write(key,value){try{var text=JSON.stringify(value);if(root.localStorage.getItem(key)!==text)root.localStorage.setItem(key,text);return true;}catch(_){return false;}}
 function color(value){return /^#[0-9a-f]{6}$/i.test(String(value||''));}
 function project(source){
  source=source&&typeof source==='object'?source:{};var out={};
  if(source.themeMode==='light'||source.themeMode==='dark')out.themeMode=source.themeMode;
  if(/^[a-z0-9-]{1,64}$/i.test(source.themePresetId||''))out.themePresetId=source.themePresetId;
  var palette={};colors.forEach(function(key){if(color(source.themeColors&&source.themeColors[key]))palette[key]=source.themeColors[key];});if(Object.keys(palette).length)out.themeColors=palette;
  ['readerBg','readerText'].forEach(function(key){if(color(source[key]))out[key]=source[key];});
  Object.keys(ranges).forEach(function(key){if(source[key]!=null&&source[key]!==''&&Number.isFinite(Number(source[key])))out[key]=Math.max(ranges[key][0],Math.min(ranges[key][1],Number(source[key])));});
  fontKeys.forEach(function(key){var value=source[key];if(typeof value!=='string'||value.length>160||/[;{}<>\r\n]|url\s*\(|@import/i.test(value))return;if(value===''||/^var\(--font-[a-z0-9_-]+\)$/i.test(value)||/^["'][^"'\\]{1,140}["']$/.test(value))out[key]=value;});
  return out;
 }
 function history(){
  var saved=read(HISTORY),prefs=project(saved.prefs);
  if(saved.version===1&&Object.keys(prefs).length)return prefs;
  // Upgrade fallback: use only the last active ordinary reader scope, never enumerate accounts.
  var scope='';try{scope=root.localStorage.getItem('txt-reader.rebuild.activeThemeScope')||'';}catch(_){}
  if(!scope||scope==='owner'||!/^[a-zA-Z0-9._@-]{1,160}$/.test(scope))return null;
  prefs=project(read('txt-reader.rebuild.scope.'+scope+'.prefs'));
  return Object.keys(prefs).length?prefs:null;
 }
 function selection(){var value=read(MODE);return value.mode==='local'?'local':'account';}
 function resolve(){var account=history(),mode=selection(),own=project(read(LOCAL_PREFS));return{mode:mode,hasHistory:!!account,source:mode==='account'&&account?'account':'local',prefs:mode==='account'&&account?account:own};}
 function font(value){var names={'var(--font-ui)':'"Pretendard",system-ui,sans-serif','var(--font-rd)':'"Noto Serif KR",Georgia,serif','var(--font-noto-sans)':'"Noto Sans KR",system-ui,sans-serif','var(--font-nanum-m)':'"Nanum Myeongjo",serif','var(--font-nanum-g)':'"Nanum Gothic",sans-serif','var(--font-nanum-bg)':'"Nanum Barun Gothic",sans-serif','var(--font-ibm)':'"IBM Plex Sans KR",sans-serif','var(--font-coding)':'"Nanum Gothic Coding",monospace'};return names[value]||value;}
 function apply(){
  if(!root.document)return;var state=resolve(),prefs=state.prefs,style=root.document.documentElement.style;
  var palette=prefs.themeColors||{},dark=prefs.themeMode==='dark',has=Object.keys(prefs).length>0;
  root.document.documentElement.dataset.localAppearance=state.source;
  if(has){root.document.documentElement.dataset.theme=dark?'dark':'light';style.colorScheme=dark?'dark':'light';}else{delete root.document.documentElement.dataset.theme;style.removeProperty('color-scheme');}
  var defaults=dark?{bg:'#17191d',surface:'#22262b',text:'#ece5d8',accent:'#b7c4b3'}:{bg:'#f1ece3',surface:'#fffaf2',text:'#201a15',accent:'#7a4f2d'};
  ['bg','surface','text','accent'].forEach(function(key){var name=key==='surface'?'panel':key;style.removeProperty('--local-'+name);if(has)style.setProperty('--local-'+name,palette[key]||defaults[key]);});
  style.removeProperty('--local-muted');style.removeProperty('--local-border');style.removeProperty('--local-soft');
  if(has){style.setProperty('--local-muted','color-mix(in srgb, var(--local-text) 64%, var(--local-bg) 36%)');style.setProperty('--local-border','color-mix(in srgb, var(--local-text) 18%, var(--local-bg) 82%)');style.setProperty('--local-soft','color-mix(in srgb, var(--local-accent) 16%, var(--local-panel) 84%)');}
  style.removeProperty('--local-font');style.removeProperty('--local-font-size');if(prefs.uiFontFamily)style.setProperty('--local-font',font(prefs.uiFontFamily));if(prefs.uiFontSize)style.setProperty('--local-font-size',prefs.uiFontSize+'px');
  style.removeProperty('font-family');style.removeProperty('font-size');if(prefs.uiFontFamily)style.fontFamily=font(prefs.uiFontFamily);if(prefs.uiFontSize)style.fontSize=prefs.uiFontSize+'px';
  if(root.location&&root.location.pathname==='/local-reader.html'&&has){
   colors.forEach(function(key){var name=key==='readerBg'?'reader-bg':key==='readerText'?'reader-text':key;var value=palette[key]||defaults[key];if(color(value))style.setProperty('--'+name,value);});
   if(prefs.readerBg)style.setProperty('--reader-bg',prefs.readerBg);if(prefs.readerText)style.setProperty('--reader-text',prefs.readerText);
   style.backgroundColor=palette.bg||defaults.bg;if(prefs.uiFontFamily)style.setProperty('--font-ui',font(prefs.uiFontFamily));if(prefs.uiFontSize)style.setProperty('--ui-fs',prefs.uiFontSize+'px');
  }
  return state;
 }
 var api={project:project,history:history,resolve:resolve,selection:selection,apply:apply,localPrefs:function(){return read(LOCAL_PREFS);},record:function(prefs){var clean=project(prefs);if(Object.keys(clean).length)write(HISTORY,{version:1,prefs:clean});},setMode:function(mode){write(MODE,{mode:mode==='local'?'local':'account'});}};
 root.TxtReaderLocalAppearance=api;if(typeof module==='object'&&module.exports)module.exports=api;
 if(root.document&&root.location&&(['/local-library.html','/local-reader.html'].includes(root.location.pathname)||/local-appearance-boot\.js/.test(root.document.currentScript&&root.document.currentScript.src||'')))apply();
})(typeof globalThis==='object'?globalThis:this);
