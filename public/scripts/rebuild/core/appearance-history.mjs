import '../../local-appearance-boot.js';
const api=()=>globalThis.TxtReaderLocalAppearance;
const localKeys=['themeMode','themePresetId','themeColors','readerBg','readerText','uiFontFamily','uiFontSize','fontFamily','fontFamilyShared','fontFamilyDevice','readerFontSize','lineHeight','brightness'];
const signatures=new WeakMap();
export function recordAccountAppearance(app){
 const user=app?.state?.userAccessSnapshot?.userId;
 if(!user||app.isLocalLibrary||user==='owner'||String(user).includes('!'))return;
 const prefs=api().project(app.state.prefs),signature=JSON.stringify(prefs);if(signatures.get(app)===signature)return;signatures.set(app,signature);
 // Defaults may use a named preset without a concrete palette. Store the colors actually displayed.
 if(!prefs.themeColors&&globalThis.document&&typeof getComputedStyle==='function'){
  const style=getComputedStyle(document.documentElement),palette={};
  if(typeof style.getPropertyValue==='function')for(const [key,name] of Object.entries({bg:'--bg',surface:'--surface',text:'--text',accent:'--accent',readerBg:'--reader-bg',readerText:'--reader-text'}))palette[key]=style.getPropertyValue(name).trim();
  Object.assign(prefs,api().project({themeColors:palette}));
 }
 api().record(prefs);
}
export function applyLocalReaderAppearance(app,deviceSettings={}){
 if(!app.isLocalLibrary)return;
 const selected=api().resolve();
 const own={};for(const key of localKeys)own[key]=app.state.prefs[key];
 Object.assign(app.state.prefs,deviceSettings,selected.prefs);
 if(selected.source==='account')app.localAppearanceReference={expected:JSON.stringify(api().project(app.state.prefs)),own};
}
export function prefsForAppearancePersistence(app){
 const prefs=app.state.prefs,reference=app.localAppearanceReference;
 if(!reference)return prefs;
 if(JSON.stringify(api().project(prefs))!==reference.expected){
  // An explicit style change becomes a local choice; reopening must not undo it.
  api().setMode('local');app.localAppearanceReference=null;return prefs;
 }
 return {...prefs,...reference.own};
}
