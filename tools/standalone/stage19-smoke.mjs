import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL,fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';
const root=path.resolve(process.argv[2]),load=name=>import(pathToFileURL(path.join(root,name)).href);
const here=path.dirname(fileURLToPath(import.meta.url));
const audit=JSON.parse(execFileSync('python3',['-B','-c',`import sys,json;from pathlib import Path;sys.path.insert(0,sys.argv[1]);from language_catalog import locale_overlays; e,n,c=locale_overlays(Path(sys.argv[1]).parents[1]/'public');print(json.dumps({'english':e,'native':n,'coverage':c}))`,here],{encoding:'utf8',maxBuffer:8*1024*1024}));
const {EN,EN_UI_SLOTS}=await load('scripts/rebuild/features/settings/site-language-en.mjs');
const {translateMessage}=await load('scripts/rebuild/features/settings/site-language-messages.mjs');
const {normalizeSiteLanguagePacks}=await load('scripts/rebuild/features/settings/site-language-runtime.mjs');
const {standaloneLabels}=await load('labels.mjs');const authored=JSON.parse(fs.readFileSync(path.join(here,'stage19-labels.json'),'utf8'));
const manifest=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'),'utf8'));
assert.equal(Object.keys(audit.native).length,23);assert(Object.keys(audit.english).length>=220);
for(const [ko,en] of Object.entries(audit.english))assert.equal(EN[ko],en,ko);
for(const [code,overlay] of Object.entries(audit.native)){
 const name=`scripts/offline-language/${code}.mjs`;assert(manifest.files[name]);const pack=(await load(name)).default;
 const originalText=fs.readFileSync(path.resolve(here,'../../public',name),'utf8').trim();const original=JSON.parse(originalText.slice('export default '.length,-1));
 assert.deepEqual(pack.map,{...original.map,...overlay});
 const normalized=normalizeSiteLanguagePacks([pack])[0].map,merged={...EN,...normalized};
 const translations=authored.rows[code].split('|');for(let i=0;i<authored.keys.length;i++)assert.equal(translateMessage(authored.keys[i],merged,EN_UI_SLOTS),translations[i],code+':'+authored.keys[i]);
 for(const [ko,value] of Object.entries(standaloneLabels[code]))assert.equal(normalized[ko],overlay[ko]??value,code+':'+ko);
 let native=0;for(const [ko,en] of Object.entries(audit.english)){const actual=translateMessage(ko,merged,EN_UI_SLOTS);assert(actual&&actual!==ko,code+':'+ko);if(actual!==en)native++;}
 assert.equal(native,audit.coverage[code].native,code);assert.equal(Object.keys(audit.english).length-native,audit.coverage[code].englishFallback);
}
const {tr,labelText,labelAttr}=await load('source-ui.mjs');assert.equal(typeof labelText,'function');assert.equal(typeof labelAttr,'function');
// Default Korean remains exact; explicit English fallback keeps whitespace.
globalThis.document={documentElement:{dataset:{siteLanguage:'ko'}}};assert.equal(tr(' 연결 ', ' Connect '),' 연결 ');globalThis.document.documentElement.dataset.siteLanguage='en';assert.equal(tr(' 연결 ',' Connect '),' Connect ');
console.log(JSON.stringify({pass:'standalone-stage19-language-overlay',localePacks:23,inventoryKeys:Object.keys(audit.english).length,authoredKeys:authored.keys.length,coverage:audit.coverage,englishFallback:true,existingPacksPreserved:true,offlineManifest:true,browserSwitch:false}));
