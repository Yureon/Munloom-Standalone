import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL,fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
const root=path.resolve(process.argv[2]),here=path.dirname(fileURLToPath(import.meta.url)),load=n=>import(pathToFileURL(path.join(root,n)).href);
const recovery=JSON.parse(fs.readFileSync(path.join(here,'stage141-recovery-labels.json'),'utf8')).locales;
const authored=JSON.parse(fs.readFileSync(path.join(here,'stage36-labels.json'),'utf8'));
const continuation=JSON.parse(fs.readFileSync(path.join(here,'stage36b-labels.json'),'utf8'));
const finalOverlay=JSON.parse(fs.readFileSync(path.join(here,'stage36c-labels.json'),'utf8'));
const audit=JSON.parse(execFileSync('python3',['-B','-c',`import sys,json;from pathlib import Path;sys.path.insert(0,sys.argv[1]);from language_catalog import locale_overlays,check_stage36_value; p=Path(sys.argv[1]).parents[1]/'public';e,n,c=locale_overlays(p,include_recovery=False,include_stage36b=False);_,old,before=locale_overlays(p,include_recovery=False,include_stage36=False)
for bad in ('Unencrypted backup 3 GiB {size}','Unencrypted backup 2 GB {size}','Unencrypted backup 2 GiB {different}'):
 try:check_stage36_value('test','test','Save 2 GiB {size}',bad)
 except ValueError:pass
 else:raise AssertionError('accepted changed numeric limit, identifier or placeholder')
print(json.dumps(dict(english=e,native=n,coverage=c,old=old,before=before)))`,here],{encoding:'utf8',maxBuffer:8*1024*1024}));
const {EN,EN_UI_SLOTS}=await load('scripts/rebuild/features/settings/site-language-en.mjs');
const {translateMessage}=await load('scripts/rebuild/features/settings/site-language-messages.mjs');
const {normalizeSiteLanguagePacks}=await load('scripts/rebuild/features/settings/site-language-runtime.mjs');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'),'utf8'));
const full=new Set(['ja','zh-cn','zh-tw']);let added=0,remaining=0;
// Stage 90: retain the explicit inventory gate, including two new recovery labels.
assert.equal(Object.keys(audit.english).length,380,'Stage 135 locale inventory must contain 380 keys');assert.equal(Object.keys(authored.locales).length,23);
const required=['작업 관리','현재 작업 취소','검색 인덱스 관리','재개용 백업 준비','재개용 백업을 브라우저에 평문으로 저장합니다. 최대 2 GiB이며 원격 암호화와 별개입니다. 완료 후 직접 삭제하세요.','암호화되지 않은 로컬 백업 파일을 저장할까요?'];
for(const [code,rows] of Object.entries(authored.locales)){
 const name=`scripts/offline-language/${code}.mjs`,bytes=fs.readFileSync(path.join(root,name));assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.files[name]);
 const pack=(await load(name)).default,map=normalizeSiteLanguagePacks([pack])[0].map,merged={...EN,...map};
 const original=JSON.parse(fs.readFileSync(path.resolve(here,'../../public',name),'utf8').trim().slice('export default '.length,-1));
 const prior={...original.map,...audit.old[code]},stage36Expected={...prior,...rows},expected={...stage36Expected,...continuation.locales[code],...finalOverlay.locales[code]};assert.deepEqual(pack.map,{...expected,...(recovery[code]||{})});
 assert.equal(Object.keys(rows).length,full.has(code)?56:41,code);for(const k of required)assert(rows[k],code+': '+k);
 let count=0;for(const [ko,en] of Object.entries(audit.english)){
  assert.equal(EN[ko],en);const actual=translateMessage(ko,merged,EN_UI_SLOTS);assert.equal(actual,expected[ko]||en,code+': '+ko);
  if(Object.hasOwn(rows,ko)){assert.equal(authored.source[ko],en);assert(!prior[ko]||prior[ko]===en);assert.notEqual(actual,en);added++;}
  if((stage36Expected[ko]||en)===en)count++;
 }
 assert.equal(count,audit.coverage[code].englishFallback);assert.equal(audit.before[code].englishFallback-count,Object.keys(rows).length);if(full.has(code))assert.equal(count,0);remaining+=count;
}
assert.equal(added,988);assert.equal(remaining,3062);
console.log(JSON.stringify({pass:'standalone-stage36-locale-overlay',inventory:380,localePacks:23,newTranslations:added,remainingEnglishFallback:remaining,complete:[...full],previousTranslationsPreserved:true,sourceLimitsAndPlaceholders:true,offlineManifest:true,nativeSpeakerReview:false}));
