import assert from 'node:assert/strict';
import fs from 'node:fs';
import {EN,EN_UI_SLOTS} from '../../public/scripts/rebuild/features/settings/site-language-en.mjs';
import {translateMessage} from '../../public/scripts/rebuild/features/settings/site-language-messages.mjs';
import {legacyBrandSource} from '../../public/scripts/rebuild/features/settings/brand-labels.mjs';
const labels=['Munloom · 사용자 관리','Munloom 서재','Munloom · 개인용 웹소설 뷰어','Munloom 메타데이터','Munloom · 오프라인','Munloom Owner 진단 요약 (민감 정보 제외)','로컬 서재 · Munloom','로컬 리더 · Munloom','Cookie 직접 입력은 사용하지 않습니다. 사이트 아이디와 비밀번호는 중계된 로그인 페이지에만 전달되고 Munloom 설정·DB·로그에 저장되지 않습니다.'];
let cases=0;
for(const map of [EN,...fs.readdirSync('public/scripts/offline-language').filter(n=>n.endsWith('.mjs')).map(n=>JSON.parse(fs.readFileSync('public/scripts/offline-language/'+n,'utf8').trim().slice(15,-1)).map)]){
 for(const label of labels){const legacy=legacyBrandSource(label);assert.notEqual(legacy,label);assert(Object.hasOwn(map,legacy));const value=translateMessage(label,map,EN_UI_SLOTS);assert(value.includes('Munloom'),value);assert(!/TXT\s+Reader/i.test(value),value);assert.equal(translateMessage(legacy,map,EN_UI_SLOTS),map[legacy]);cases++;}
}
assert.equal(translateMessage('Munloom 서재',{...EN,'TXT Reader 서재':'Owner custom library · TXT Reader'},EN_UI_SLOTS),'Owner custom library · Munloom');
assert.equal(translateMessage('Munloom 서재',{...EN,'TXT Reader 서재':'Owner custom title'},EN_UI_SLOTS),'Owner custom title');
assert.equal(translateMessage('Munloom 서재',{...EN,'Munloom 서재':'New custom title'},EN_UI_SLOTS),'New custom title');
assert.equal(translateMessage('My novel TXT Reader',EN,EN_UI_SLOTS),null);
const manifest=JSON.parse(fs.readFileSync('public/manifest.json','utf8'));assert.equal(manifest.name,'Munloom');assert.equal(manifest.short_name,'Munloom');assert.equal(manifest.id,'/');assert.equal(manifest.scope,'/');assert.equal(manifest.start_url,'/library.html');
for(const name of ['index','login','offline','library','local-library','local-reader','mobile','site','metadata','admin/users','admin/users-static']){const html=fs.readFileSync('public/'+name+'.html','utf8');assert(/<title>[^<]*Munloom/.test(html),name);assert(!/TXT\s+Reader/i.test(html),name);}
for(const name of ['login','offline']){const html=fs.readFileSync('public/'+name+'.html','utf8');assert(html.includes('Mun<span>loom</span>'));}
const pkg=JSON.parse(fs.readFileSync('package.json')),lock=JSON.parse(fs.readFileSync('package-lock.json'));assert.equal(pkg.name,'munloom');assert.equal(lock.name,pkg.name);assert.equal(lock.packages[''].name,pkg.name);assert.deepEqual(lock.packages[''].bin,pkg.bin);assert.equal(pkg.bin['txt-reader'],pkg.bin.munloom);assert.deepEqual(pkg.dependencies,lock.packages[''].dependencies);assert.deepEqual(pkg.devDependencies,lock.packages[''].devDependencies);
console.log(JSON.stringify({pass:'v1222-munloom-brand',localizedLabels:cases,legacyOverrides:true,pwaIdentity:true,packageLock:true,userTextUntouched:true}));
