import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL,fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
const root=path.resolve(process.argv[2]),here=path.dirname(fileURLToPath(import.meta.url)),load=n=>import(pathToFileURL(path.join(root,n)).href);
const recovery=JSON.parse(fs.readFileSync(path.join(here,'stage141-recovery-labels.json'),'utf8')).locales;
const authored=JSON.parse(fs.readFileSync(path.join(here,'stage36b-labels.json'),'utf8'));
const finalOverlay=JSON.parse(fs.readFileSync(path.join(here,'stage36c-labels.json'),'utf8'));
const audit=JSON.parse(execFileSync('python3',['-B','-c',`import sys,json;from pathlib import Path;sys.path.insert(0,sys.argv[1]);from language_catalog import locale_overlays
p=Path(sys.argv[1]).parents[1]/'public';e,n,c=locale_overlays(p,include_recovery=False,include_stage36c=False);_,old,before=locale_overlays(p,include_recovery=False,include_stage36b=False);print(json.dumps(dict(english=e,native=n,coverage=c,old=old,before=before)))`,here],{encoding:'utf8',maxBuffer:8*1024*1024}));
const {EN,EN_UI_SLOTS}=await load('scripts/rebuild/features/settings/site-language-en.mjs');
const {translateMessage}=await load('scripts/rebuild/features/settings/site-language-messages.mjs');
const {normalizeSiteLanguagePacks}=await load('scripts/rebuild/features/settings/site-language-runtime.mjs');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'),'utf8'));
const completed=new Set(['de','es','fr','it','nl','pl','pt-br','ru']);let added=0,remaining=0;const full=[];
// Stage 90: retain the explicit inventory gate, including two new recovery labels.
assert.equal(Object.keys(audit.english).length,380,'Stage 135 locale inventory must contain 380 keys');assert.equal(Object.keys(authored.locales).length,23);assert.equal(Object.keys(authored.source).length,154);
for(const [code,rows] of Object.entries(authored.locales)){
 const name=`scripts/offline-language/${code}.mjs`,bytes=fs.readFileSync(path.join(root,name));assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.files[name]);
 const pack=(await load(name)).default,map=normalizeSiteLanguagePacks([pack])[0].map,merged={...EN,...map};
 const original=JSON.parse(fs.readFileSync(path.resolve(here,'../../public',name),'utf8').trim().slice('export default '.length,-1));
 const prior={...original.map,...audit.old[code]},stage36bExpected={...prior,...rows},expected={...stage36bExpected,...finalOverlay.locales[code]};assert.deepEqual(pack.map,{...expected,...(recovery[code]||{})});assert.deepEqual(pack.map,{...original.map,...audit.native[code],...finalOverlay.locales[code],...(recovery[code]||{})});
 assert.equal(Object.keys(rows).length,completed.has(code)?(code==='it'||code==='nl'?154:153):0,code);
 let count=0;for(const [ko,en] of Object.entries(audit.english)){
  assert.equal(EN[ko],en);const actual=translateMessage(ko,merged,EN_UI_SLOTS);assert.equal(actual,expected[ko]||en,code+': '+ko);
  if(Object.hasOwn(rows,ko)){assert.equal(authored.source[ko],en);assert(!prior[ko]||prior[ko]===en);assert.notEqual(actual,en);added++;}
  if((stage36bExpected[ko]||en)===en)count++;
 }
 assert.equal(count,audit.coverage[code].englishFallback);assert.equal(audit.before[code].englishFallback-count,Object.keys(rows).length);if(completed.has(code))assert.equal(count,0);if(!count)full.push(code);remaining+=count;
}
assert.equal(added,1226);assert.equal(remaining,1836);assert.equal(full.length,11);
console.log(JSON.stringify({pass:'standalone-stage36b-locale-overlay',inventory:380,localePacks:23,newTranslations:added,remainingEnglishFallback:remaining,complete:full,previousTranslationsPreserved:true,offlineManifest:true,nativeSpeakerReview:false}));
