import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL,fileURLToPath} from 'node:url';
const root=path.resolve(process.argv[2]);const here=path.dirname(fileURLToPath(import.meta.url));
const load=name=>import(pathToFileURL(path.join(root,name)).href);
const {EN,EN_UI_SLOTS}=await load('scripts/rebuild/features/settings/site-language-en.mjs');
const {translateMessage}=await load('scripts/rebuild/features/settings/site-language-messages.mjs');
const {normalizeSiteLanguagePacks}=await load('scripts/rebuild/features/settings/site-language-runtime.mjs');
const authored=JSON.parse(fs.readFileSync(path.join(here,'stage24-labels.json'),'utf8'));
const later=JSON.parse(fs.readFileSync(path.join(here,'stage36-labels.json'),'utf8'));
const continuation=JSON.parse(fs.readFileSync(path.join(here,'stage36b-labels.json'),'utf8'));
const finalOverlay=JSON.parse(fs.readFileSync(path.join(here,'stage36c-labels.json'),'utf8'));
const manifest=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'),'utf8'));
const complete=new Set(['ja','zh-cn','zh-tw']);const expectedFull=175,expectedPriority=37;let checked=0;
const tokens=['OAuth','If-None-Match','S3','OPFS','TXT','EPUB','CBZ','ZIP','.munloom-reading','HTTPS','CORS','URL','URI','CSS','MiB','Google','Microsoft','OneDrive'];
const priority=['Google 계정 연결','Google 인증 창을 열어 Google 스크립트를 로드하고 Drive 전체 읽기 권한을 요청할까요?','Microsoft 로그인 창을 열고 OneDrive 읽기 권한을 요청할까요?','원격 분할 백업','분할 세트 전송 또는 재개','현재 폴더 인덱스 갱신','백업 암호화 암호 (선택, 12자 이상)','선택한 원격 저장소와 통신할까요? 업로드 시 소설과 독서 기록이 포함됩니다.'];
assert.equal(Object.keys(authored.locales).length,23);assert.equal(Object.keys(authored.source).length,expectedFull);
for(const [ko,en] of Object.entries(authored.source))assert.equal(EN[ko],en,ko);
for(const [locale,rows] of Object.entries(authored.locales)){
 const name=`scripts/offline-language/${locale}.mjs`;assert(manifest.files[name]);const pack=(await load(name)).default;const map=normalizeSiteLanguagePacks([pack])[0].map,merged={...EN,...map};
 assert.equal(Object.keys(rows).length,complete.has(locale)?expectedFull:expectedPriority,locale);
 for(const key of priority)assert(rows[key],locale+':'+key);
 for(const [ko,value] of Object.entries(rows)){
  const english=authored.source[ko];assert(english&&value.trim()&&value!==ko&&value!==english,locale+':'+ko);
  for(const token of tokens)if(english.includes(token))assert(value.includes(token),`${locale}: missing ${token}: ${ko}`);
  assert.equal(translateMessage(ko,merged,EN_UI_SLOTS),value,locale+':'+ko);checked++;
 }
 for(const [ko,en] of Object.entries(authored.source))if(!Object.hasOwn(rows,ko))assert.equal(translateMessage(ko,merged,EN_UI_SLOTS),finalOverlay.locales[locale][ko]??continuation.locales[locale][ko]??later.locales[locale][ko]??en,locale+': fallback or later translation '+ko);
}
assert.equal(checked,1265);
console.log(JSON.stringify({pass:'standalone-stage24-locale-completion',localePacks:23,newCells:checked,fullInventoryLocales:[...complete],priorityLocales:20,priorityKeys:expectedPriority,stage24BaselineFallbackPerPartialLocale:138,technicalMarkers:true,offlineManifest:true,browserSwitch:false}));
