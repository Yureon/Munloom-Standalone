import bundledLanguagePacks from '../../server/resources/bundled-site-language-packs.js';
const {readBundledLanguagePack}=bundledLanguagePacks;
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {EN,EN_UI_SLOTS} from '../../public/scripts/rebuild/features/settings/site-language-en.mjs';
import {translateMessage} from '../../public/scripts/rebuild/features/settings/site-language-messages.mjs';
const require=createRequire(import.meta.url),{createSiteLanguageService,normalizeLanguageMap}=require('../../server/services/site-language-service');
const root=path.resolve('public/scripts/offline-language');
const readJson=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const before=readJson('docs/validation/v1217-native-language-before.json'),additions=readJson('docs/validation/v1217-native-language-additions.json');
const corrections=readJson('docs/validation/v1217-language-alias-corrections.json');
const after=readJson('docs/validation/v1218-native-language-before.json');
const nextAdditions=readJson('docs/validation/v1218-native-language-additions.json'),nextCorrections=readJson('docs/validation/v1218-language-alias-corrections.json');
const baselines=readJson('server/resources/language-bundle-baselines-v1022.json').languages;
// The current language audit guards declared English fallback keys. These
// older release checks reconstruct their respective native dictionaries.
const completion=readJson('docs/validation/v1222-language-completion-additions.json');
// The v1222 login UI adds five new labels per language. Reconstruct the
// historical dictionary without these later additions, but verify every value
// against the declared release delta before removing it from the test copy.
const loginUx=JSON.parse(fs.readFileSync('docs/validation/v1222-munloom-ux-language-additions.json','utf8'));
assert.deepEqual(Object.keys(loginUx).filter(id=>id!=='en').sort(),Object.keys(completion).sort());
for(const [id,changes] of Object.entries(completion)){
 assert.equal(Object.keys(loginUx[id]).length,5);
 for(const key of Object.keys(loginUx[id]))assert(!Object.hasOwn(changes,key),id+' overlapping release additions '+key);
}
for(const [key,value] of Object.entries(loginUx.en))assert.equal(EN[key],value,'English login UX '+key);
const sharedChapterUx=JSON.parse(fs.readFileSync('docs/validation/v1222-shared-chapter-language-additions.json','utf8'));
const declaredFallbacks=Object.fromEntries(Object.entries(completion).map(([id,map])=>[id,[...Object.keys(map),...Object.keys(loginUx[id]),...Object.keys(sharedChapterUx[id])]]));
const tokens=s=>Array.from(s.matchAll(/\{[A-Za-z][A-Za-z0-9_]*\}/g),m=>m[0]).sort();
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'v1217-languages-'));
let cells=0,templateTests=0,parity=0,sharedTerms=0,upgradeTests=0,editedTests=0,aliasCorrections=0;
try{
 const service=createSiteLanguageService({siteLanguagesDir:tmp,bundledSiteLanguagesDir:root});
 for(const file of fs.readdirSync(root).filter(x=>x.endsWith('.mjs'))){
  const pack=readBundledLanguagePack(path.join(root,file)),{id}=pack,{default:offline}=await import('../../public/scripts/offline-language/'+id+'.mjs');
  assert.deepEqual(offline,pack,id+' full server/offline record');
  const latestMap=pack.map,map={...latestMap};
  for(const changes of [completion[id],loginUx[id],sharedChapterUx[id]])for(const [key,value] of Object.entries(changes)){assert.equal(latestMap[key],value,id+' declared release addition '+key);delete map[key];}
  // Preserve the historical v1217 contract, reconstructing it from the
  // explicitly documented v1218 changes rather than weakening the assertions.
  for(const [key,value] of Object.entries(nextAdditions[id]||{})){assert.equal(latestMap[key],value);delete map[key];}
  for(const [key,change] of Object.entries(nextCorrections[id]||{})){assert.equal(latestMap[key],change.after);map[key]=change.before;}
  parity+=Object.keys(map).length;
  assert(Object.keys(map).length<=6400);
  for(const [key,value] of Object.entries(map))assert.deepEqual(tokens(value),tokens(key),id+' variable parity '+key);
  const currentMissing=Object.keys(EN).filter(k=>!Object.hasOwn(map,k)&&!declaredFallbacks[id]?.includes(k)).sort();
  assert.deepEqual(currentMissing,after[id].slice().sort());
  const added=additions[id];if(!added){assert.equal(before[id].length,0);assert.equal(currentMissing.length,0);continue;}
  assert.equal(Object.keys(added).length,72);assert.equal(before[id].length,120);
  assert.deepEqual(before[id].filter(k=>!Object.hasOwn(added,k)).sort(),currentMissing);
  for(const [key,value] of Object.entries(added)){
   assert(before[id].includes(key));assert.equal(map[key],value);assert(value.trim()===value&&value.length<=800&&!/[가-힣]/u.test(value));assert.deepEqual(tokens(value),tokens(key));cells++;
   // Identical legitimate loanwords/abbreviations must not be confused with missing keys.
   if(value===EN[key]){assert(['세피아','{v0}번째 구간','{value}초'].includes(key),id+' unexpected English fallback '+key);sharedTerms++;}
   if(!tokens(key).length)assert.equal(translateMessage(key,map,EN_UI_SLOTS),value,id+' direct UI label '+key);
  }
  // The real message translator must preserve source title, device name and numbers.
  for(const [key,vars] of [
    ['{v0} · 진행 {v1}%',{v0:'QA-Title',v1:'47'}],['{v0} 이어보기',{v0:'QA-Title'}],['{v0}번째 구간',{v0:'42'}],
    ['{v0}에서 저장된 읽기 위치가 있습니다{v1}.',{v0:'QA-Device',v1:' (47%)'}],['{v0}에서 저장한 위치로 이동했습니다.',{v0:'QA-Device'}],
    ['{value}초',{value:'37'}],['선택 범위 {value} 남음.',{value:'24'}],['외 {value}개',{value:'19'}],['제외 {value}개',{value:'23'}]
  ]){
   const interpolate=s=>s.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g,(_,name)=>vars[name]);
   const merged={...EN,...map};assert.equal(translateMessage(interpolate(key),merged,EN_UI_SLOTS),interpolate(added[key]),id+' dynamic '+key);templateTests++;
  }
  // Reconstruct the previous shipped dictionary. A pristine installed copy may
  // acquire defaults, but existing custom text, flags and private keys must survive.
  const oldMap={...map};for(const key of Object.keys(added))delete oldMap[key];
  for(const key of ["작품 선택", "백업할 작품을 선택하세요.", "선택한 작품이 변경되었습니다.", "분할 백업 파일을 모두 선택하세요.", "분할 파일을 각각 저장하고, 복원할 때 모두 선택하세요.", "다운로드 이어받기", "비어 있는 로컬 서재에서 복원하세요.", "다른 기기와 읽기 위치가 다릅니다.", "이 기기 위치로 돌아가기"])delete oldMap[key];
  for(const [key,change] of Object.entries(corrections[id])){assert.equal(map[key],change.after);assert.deepEqual(tokens(change.before),tokens(change.after));oldMap[key]=change.before;aliasCorrections++;}
  const duration=map['{value}초'].replace('{value}','24');assert.equal(translateMessage('선택 범위 24초 남음.',{...EN,...map},EN_UI_SLOTS),added['선택 범위 {value} 남음.'].replace('{value}',duration),id+' nested time');templateTests++;
  const normalized=normalizeLanguageMap(oldMap),sorted=Object.fromEntries(Object.keys(normalized).sort().map(k=>[k,normalized[k]]));
  const sha256=createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
  assert([baselines[id],...(baselines[id].additional||[])].some(b=>b.entries===Object.keys(normalized).length&&b.sha256===sha256),id+' exact prior baseline');
  const filePath=path.join(tmp,id+'.json'),old={...pack,map:oldMap,name:'QA owner label',enabled:false},bytes=JSON.stringify(old);
  fs.writeFileSync(filePath,bytes);
  for(const result of [service.getLanguage(id),await service.getLanguageAsync(id)]){assert.deepEqual({...result.map},{...latestMap});assert.equal(result.name,old.name);assert.equal(result.enabled,false);upgradeTests++;}
  assert.equal(fs.readFileSync(filePath,'utf8'),bytes);
  const custom={...old,map:{...oldMap,'이미지 밝기':'QA custom brightness','{v0}초':'QA {v0} seconds','owner.private':'QA private'}},editedBytes=JSON.stringify(custom);fs.writeFileSync(filePath,editedBytes);
  for(const result of [service.getLanguage(id),await service.getLanguageAsync(id)]){assert.equal(result.map['이미지 밝기'],'QA custom brightness');assert.equal(result.map['owner.private'],'QA private');assert.equal(result.map['{v0}초'],'QA {v0} seconds');assert.equal(result.map['이미지 대비'],map['이미지 대비']);assert.equal(result.enabled,false);editedTests++;}
  assert.equal(fs.readFileSync(filePath,'utf8'),editedBytes);
 }
 assert.equal(cells,1440);assert.equal(templateTests,200);assert.equal(upgradeTests,40);assert.equal(editedTests,40);assert.equal(Object.values(after).flat().length,960);
 console.log(JSON.stringify({pass:'v1217-native-language',languages:23,updatedLanguages:20,added:cells,remaining:960,sharedTerms,aliasCorrections,serverOfflineCells:parity,variableMismatches:0,templates:templateTests,pristineUpgradeChecks:upgradeTests,ownerOverrideChecks:editedTests,ownerFilesUnmodified:true}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
