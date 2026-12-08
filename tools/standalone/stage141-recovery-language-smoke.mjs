import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=path.resolve(process.argv[2]),here=path.dirname(fileURLToPath(import.meta.url)),load=name=>import(pathToFileURL(path.join(root,name)).href);
const {source,locales}=JSON.parse(fs.readFileSync(path.join(here,'stage141-recovery-labels.json'),'utf8'));
const {EN}=await load('scripts/rebuild/features/settings/site-language-en.mjs');
const {normalizeSiteLanguagePacks,ensureEnglishMap,applySiteLanguage}=await load('scripts/rebuild/features/settings/site-language-runtime.mjs');
const {tr,operationError}=await load('source-ui.mjs');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'),'utf8'));
assert.equal(Object.keys(source).length,29);assert.equal(Object.keys(locales).length,23);
for(const [ko,en] of Object.entries(source))assert.equal(EN[ko],en);
// Load the exact runtime map and switch real application language preferences.
// No claim of browser-level locale switch or native-speaker review.
await ensureEnglishMap();
globalThis.document={documentElement:{dataset:{}},body:null,getElementById:()=>null};
globalThis.MutationObserver=class{observe(){}disconnect(){}takeRecords(){return[];}};
const cases=[ [new DOMException('full','QuotaExceededError'),'local','Device storage is insufficient.'],[Error('Cloud library HTTP 401'),'remote','Authorization expired or is invalid. Reconnect'],[Error('Storage HTTP 409'),'sync','Remote file conflict.'],[Error('Encrypted backup authentication failed'),'transfer','The passphrase may be incorrect'],[new TypeError('Failed to fetch'),'remote','The request could not complete.'] ];
const app={state:{prefs:{},siteLanguagesLoaded:true,siteLanguages:[]}};let native=0,fallback=0,adapter=0;
for(const name of Object.keys(manifest.files).filter(n=>/^scripts\/offline-language\/[^/]+\.mjs$/.test(n))){
 const bytes=fs.readFileSync(path.join(root,name));assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.files[name]);
 const pack=(await load(name)).default,code=pack.id,rows=locales[code]||{};
 app.state.siteLanguages=normalizeSiteLanguagePacks([pack]);app.state.prefs.siteLanguage='site:'+code;applySiteLanguage(app);
 assert.equal(document.documentElement.dataset.siteLanguage,'site:'+code);
 for(const [ko,en] of Object.entries(source)){
  const expected=rows[ko]||en;assert.equal(tr(ko,en),expected,code+': '+ko);
  if(rows[ko]){assert.equal(pack.map[ko],expected);native++;}else{assert.equal(pack.map[ko],undefined);fallback++;}
 }
 for(const [e,context,prefix] of cases){const [ko,en]=Object.entries(source).find(([,v])=>v.startsWith(prefix));const suffix=/HTTP (\d+)/.exec(e.message)?.[1];assert.equal(operationError(e,context), (rows[ko]||en)+(suffix?' · HTTP '+suffix:''));adapter++;}
 const partial=Error('Restore stopped after 2 source additions; retry the same set. unknown cause');
 const keys=Object.keys(source);assert.equal(operationError(partial,'transfer'),(rows[keys[0]]||source[keys[0]])+' · '+(rows[keys[1]]||source[keys[1]])+': 2 · unknown cause');
}
assert.equal(native,667);assert.equal(fallback,0);assert.equal(adapter,115);
console.log(JSON.stringify({pass:'stage141-recovery-language',native,fallback,adapter,localePacks:23,nativeSpeakerReview:false}));
