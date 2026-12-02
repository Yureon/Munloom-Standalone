import {
  normalizeSiteLanguage, normalizeServerDefaultLanguage, cacheServerDefaultLanguage,
  readCachedServerDefaultLanguage, fetchServerDefaultLanguage,
  applySiteLanguage, installSiteLanguageRuntime, loadSiteLanguagePacks, syncSiteLanguageInput
} from '../rebuild/features/settings/site-language-runtime.mjs';

export const OWNER_SITE_LANGUAGE_RUNTIME_PASS = 'v643-owner-site-language-runtime-pass';
const select = document.getElementById('owner-site-language-select');
const status = document.getElementById('owner-default-language-status');
const app = {state:{prefs:{siteLanguage:readCachedServerDefaultLanguage()},siteLanguages:[],siteLanguagesLoaded:false},els:{siteLanguageSelect:select}};
let committed=app.state.prefs.siteLanguage;
function announceLanguageChange(){
 document.dispatchEvent(new CustomEvent('txt-reader-site-language-changed',{detail:{preference:app.state.prefs.siteLanguage,resolved:document.documentElement.dataset.siteLanguage||'ko',pass:OWNER_SITE_LANGUAGE_RUNTIME_PASS}}));
}
async function applyCommitted(){
 app.state.prefs.siteLanguage=committed;
 await loadSiteLanguagePacks(app,{applyAfterLoad:false});
 applySiteLanguage(app);syncSiteLanguageInput(app);announceLanguageChange();
}
if(select)select.disabled=true;
const current=await fetchServerDefaultLanguage();
if(current){committed=current.language;await applyCommitted();if(status)status.textContent='현재 기본 언어를 불러왔습니다.';}
else {await applyCommitted();if(status)status.textContent='서버 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.';}
installSiteLanguageRuntime(app,{loadCatalog:false});
if(select){
 select.disabled=!current;
 select.addEventListener('change',async()=>{
  const requested=normalizeServerDefaultLanguage(normalizeSiteLanguage(select.value));
  select.disabled=true;
  try{
   const api=globalThis.AdminUsersCore.createJsonApi();
   await api.refreshCsrf();
   const data=await api.fetchJson('/api/admin/site-language-default',{method:'PUT',body:JSON.stringify({language:requested})});
   if(data?.ok!==true||data.language!==requested)throw Error('invalid_language');
   committed=requested;cacheServerDefaultLanguage(committed);await applyCommitted();
   if(status)status.textContent='서버 기본 언어가 저장됐습니다.';
  }catch(error){app.state.prefs.siteLanguage=committed;applySiteLanguage(app);syncSiteLanguageInput(app);if(status)status.textContent='저장 실패: '+error.message;}
  finally{select.disabled=false;}
 });
}
globalThis.__txtReaderOwnerSiteLanguageApp=app;
