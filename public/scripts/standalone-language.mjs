import {CHINESE_STANDALONE_PACKS} from './standalone-language-zh.mjs';
import {JAPANESE_STANDALONE_PACK} from './standalone-language-ja.mjs';
import {applySiteLanguage,installSiteLanguageRuntime,normalizeSiteLanguage,t,readCachedServerDefaultLanguage,fetchServerDefaultLanguage,ensureEnglishMap} from './rebuild/features/settings/site-language-runtime.mjs';
// Login is a server-wide public surface, never a previous account's locale.
// Offline pages keep the device override and last explicit authenticated preference.
const login=location.pathname==='/login.html'||document.body?.hasAttribute('data-login-palette');
let pref='auto',serverPack=null;
let choice=null,last=null;
try{choice=localStorage.getItem('txtReaderOfflineLanguage');last=localStorage.getItem('txtReaderLastAccountLanguage');}catch{}
const explicitOffline=choice&&choice!=='follow'?choice:last&&last!=='auto'?last:null;
const cached=readCachedServerDefaultLanguage();
pref=normalizeSiteLanguage(!login&&explicitOffline?explicitOffline:cached);
if((login||!explicitOffline)&&navigator.onLine!==false){
 const current=await fetchServerDefaultLanguage({dictionary:true});
 if(current){pref=current.language;serverPack=current.pack;}
}
if(pref!=='ko'&&pref!=='en'&&!pref.startsWith('site:'))pref='auto';
const publicPacks=[JAPANESE_STANDALONE_PACK,...CHINESE_STANDALONE_PACKS];
// Small, source-matched offline UI translations accompany the login bootstrap.
// They are part of the local-library critical cache, not downloaded per launch.
const bundledCodes=new Set(['ja','zh-cn','zh-tw','ar','cs','de','el','es','fr','hi','id','it','ms','nl','pl','pt-br','ro','ru','sv','th','tr','uk','vi']);
if(!serverPack&&pref.startsWith('site:')&&bundledCodes.has(pref.slice(5))){
 try{
  const {default:subset}=await import(`./offline-language/${pref.slice(5)}.mjs`);
  const previous=publicPacks.find(pack=>pack.id===subset.id);
  if(previous)publicPacks.splice(publicPacks.indexOf(previous),1);
  publicPacks.push({...subset,map:{...(previous?.map||{}),...subset.map}});
 }catch{}
}

const extraCodes=new Set(['ar','cs','de','el','es','fr','hi','id','it','ms','nl','pl','pt-br','ro','ru','sv','th','tr','uk','vi']);
if(pref.startsWith('site:')&&extraCodes.has(pref.slice(5))&&!serverPack&&!publicPacks.some(pack=>pack.id===pref.slice(5))){
 try{const {default:pack}=await import(`./language-bootstrap/${pref.slice(5)}.mjs`);publicPacks.push(pack);}catch{}
}
if(serverPack&&pref==='site:'+serverPack.id){
 const index=publicPacks.findIndex(pack=>pack.id===serverPack.id);
 if(index>=0)publicPacks.splice(index,1);
 publicPacks.push(serverPack);
}
// A missing custom server dictionary cannot trigger an authenticated catalog fetch on login.
if(pref.startsWith('site:')&&!publicPacks.some(pack=>pack.id===pref.slice(5)))pref='auto';
const app={state:{prefs:{siteLanguage:pref},siteLanguages:publicPacks,siteLanguagesLoaded:true},els:{}};
if(pref!=='ko')await ensureEnglishMap();
applySiteLanguage(app);installSiteLanguageRuntime(app,{loadCatalog:false});
globalThis.txtReaderTranslateUiMessage=text=>t(text);
