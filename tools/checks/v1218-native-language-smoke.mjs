import bundledLanguagePacks from '../../server/resources/bundled-site-language-packs.js';
const {readBundledLanguagePack}=bundledLanguagePacks;
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';
import {EN,EN_UI_SLOTS} from '../../public/scripts/rebuild/features/settings/site-language-en.mjs';
import {translateMessage} from '../../public/scripts/rebuild/features/settings/site-language-messages.mjs';
const require=createRequire(import.meta.url),{createSiteLanguageService,normalizeLanguageMap}=require('../../server/services/site-language-service');
const root=path.resolve('public/scripts/offline-language'),read=p=>JSON.parse(fs.readFileSync(p,'utf8')),docs='docs/validation/v1218-';
const before=read(docs+'native-language-before.json'),add=read(docs+'native-language-additions.json'),cor=read(docs+'language-alias-corrections.json'),aliases=read(docs+'language-canonical-aliases.json'),baselines=read('server/resources/language-bundle-baselines-v1022.json').languages;
// The current language audit guards declared English fallback keys. These
// older release checks reconstruct their respective native dictionaries.
const completion=read('docs/validation/v1222-language-completion-additions.json');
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
const tokens=s=>[...s.matchAll(/\{[A-Za-z][A-Za-z0-9_]*\}/g)].map(m=>m[0]).sort();
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'v1218-languages-'));let cells=0,added=0,corrected=0,direct=0,dynamic=0,upgrades=0,custom=0,shared=0;
try{
 const service=createSiteLanguageService({siteLanguagesDir:tmp,bundledSiteLanguagesDir:root});
 for(const file of fs.readdirSync(root).filter(x=>x.endsWith('.mjs'))){
  const pack=readBundledLanguagePack(path.join(root,file)),{id}=pack,latestMap=pack.map,map={...latestMap},{default:offline}=await import('../../public/scripts/offline-language/'+id+'.mjs');assert.deepEqual(offline,pack,id);for(const changes of [completion[id],loginUx[id],sharedChapterUx[id]])for(const [key,value] of Object.entries(changes)){assert.equal(latestMap[key],value,id+' declared release addition '+key);delete map[key];}assert(Object.keys(map).length<=6400);cells+=Object.keys(map).length;
  assert.deepEqual(Object.keys(EN).filter(k=>!Object.hasOwn(map,k)&&!declaredFallbacks[id]?.includes(k)),[],id+' missing');for(const [k,v] of Object.entries(map))assert.deepEqual(tokens(k),tokens(v),id+' variables '+k);
  if(!add[id]){assert.equal(before[id].length,0);continue;}
  const merged={...EN,...map},old={...map};assert.equal(Object.keys(add[id]).length,48);assert.deepEqual(Object.keys(add[id]).sort(),before[id].slice().sort());
  for(const [k,v] of Object.entries(add[id])){assert.equal(map[k],v);assert(v.trim()===v&&v.length<=800&&!/[가-힣]/u.test(v));assert.deepEqual(tokens(k),tokens(v));if(v===EN[k])shared++;added++;delete old[k];if(!tokens(k).length){assert.equal(translateMessage(k,merged,EN_UI_SLOTS),v,id+' label '+k);direct++;}}
  for(const key of ["작품 선택", "백업할 작품을 선택하세요.", "선택한 작품이 변경되었습니다.", "분할 백업 파일을 모두 선택하세요.", "분할 파일을 각각 저장하고, 복원할 때 모두 선택하세요.", "다운로드 이어받기", "비어 있는 로컬 서재에서 복원하세요.", "다른 기기와 읽기 위치가 다릅니다.", "이 기기 위치로 돌아가기"])delete old[key];
  for(const [k,v] of Object.entries(cor[id])){assert.equal(map[k],v.after);assert.deepEqual(tokens(v.before),tokens(v.after));old[k]=v.before;corrected++;}
  for(const [key,canonical] of Object.entries(aliases[id])){
   // Distinct source values are essential for the two repeated-name legacy keys.
   const vars={v0:'13',v1:'47'},fill=s=>s.replace(/\{(v[01])\}/g,(_,k)=>vars[k]);
   assert.equal(map[key],map[canonical].replace(/\{v[01]\}/g,'{value}'));
   assert.equal(translateMessage(fill(canonical),merged,EN_UI_SLOTS),fill(map[canonical]),id+' canonical '+canonical);dynamic++;
  }
  const dimension='{v0} {v1}×{v2}px · 화면 표시 {v3}×{v4} CSS px · DPR {v5} · {v6}';
  const explanations=['현재 표시 크기를 채울 만큼의 원본 픽셀이 있습니다.','현재 표시에서는 가로 기준 약 3배 확대됩니다. 원본 해상도를 높이지 않는 한 세부 묘사를 복구할 수 없습니다.'];
  for(const explanation of explanations){
   const dims=['표시 이미지','800','400','320','160','2',explanation],fill=(s,values)=>s.replace(/\{v([0-6])\}/g,(_,i)=>values[i]);
   const translated=[...dims];translated[0]=map['표시 이미지'];translated[6]=translateMessage(explanation,merged,EN_UI_SLOTS);assert(translated[6]&&!/[가-힣]/u.test(translated[6]));
   assert.equal(translateMessage(fill(dimension,dims),merged,EN_UI_SLOTS),fill(map[dimension],translated),id+' nested display dimensions');dynamic++;
  }
  const norm=normalizeLanguageMap(old),sorted=Object.fromEntries(Object.keys(norm).sort().map(k=>[k,norm[k]])),sha256=createHash('sha256').update(JSON.stringify(sorted)).digest('hex');assert([baselines[id],...(baselines[id].additional||[])].some(x=>x.entries===Object.keys(norm).length&&x.sha256===sha256));
  const filePath=path.join(tmp,id+'.json'),previous={...pack,map:old,name:'QA owner label',enabled:false},bytes=JSON.stringify(previous);fs.writeFileSync(filePath,bytes);
  for(const result of [service.getLanguage(id),await service.getLanguageAsync(id)]){assert.deepEqual({...result.map},latestMap);assert.equal(result.name,previous.name);assert.equal(result.enabled,false);upgrades++;}assert.equal(fs.readFileSync(filePath,'utf8'),bytes);
  const alias='(선택 {v0} · 제외 {v1})',edited={...previous,map:{...old,[alias]:'QA {v0} selected {v1} excluded','owner.private':'QA private','이미지 밝기':'QA custom'}},editedBytes=JSON.stringify(edited);fs.writeFileSync(filePath,editedBytes);
  for(const result of [service.getLanguage(id),await service.getLanguageAsync(id)]){assert.equal(result.map[alias],edited.map[alias]);assert.equal(result.map['owner.private'],'QA private');assert.equal(result.map['이미지 밝기'],'QA custom');assert.equal(result.name,previous.name);assert.equal(result.enabled,false);for(const [k,v] of Object.entries(add[id]))assert.equal(result.map[k],v);custom++;}assert.equal(fs.readFileSync(filePath,'utf8'),editedBytes);
 }
 assert.equal(added,960);assert.equal(dynamic,360);assert.equal(direct,620);assert.equal(upgrades,40);assert.equal(custom,40);console.log(JSON.stringify({pass:'v1218-native-language',languages:23,updatedLanguages:20,added,corrected,remaining:0,serverOfflineCells:cells,variableMismatches:0,direct,dynamic,sharedTerms:shared,pristineUpgradeChecks:upgrades,ownerOverrideChecks:custom,ownerFilesUnmodified:true}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
