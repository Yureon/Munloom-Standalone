import bundledLanguagePacks from '../../server/resources/bundled-site-language-packs.js';
const {readBundledLanguagePack}=bundledLanguagePacks;
import zlib from 'node:zlib';
import os from 'node:os';
import {normalizeSiteLanguagePacks} from '../../public/scripts/rebuild/features/settings/site-language-runtime.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {EN,EN_UI_SLOTS} from '../../public/scripts/rebuild/features/settings/site-language-en.mjs';
import {translateMessage} from '../../public/scripts/rebuild/features/settings/site-language-messages.mjs';
const require=createRequire(import.meta.url),{collectSources}=require('../i18n-source-catalog');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),source=collectSources(root),exclusions=JSON.parse(fs.readFileSync(path.join(root,'tools/checks/fixtures/v970-english-source-exclusions.json')));
const keys=[...new Set(source.entries.map(e=>e.key))].filter(k=>!Object.hasOwn(exclusions,k)),tokens=s=>[...s.matchAll(/\{[A-Za-z][A-Za-z0-9_]*\}/g)].map(m=>m[0]).sort();
assert.deepEqual(keys.filter(k=>!Object.hasOwn(EN,k)),[],'English catalog must cover every audited UI source');
for(const key of keys){assert(EN[key]?.trim()&&!/[가-힣]/u.test(EN[key]),'English value '+key);assert.deepEqual(tokens(EN[key]),tokens(key),'English variables '+key);}
const examples=[['This title · 진행 47% · 최근 열람','This title'],['My TXT 즐겨찾기 등록','My TXT'],['저장 실패: 메타데이터 저장에 실패했습니다.',null],['현재 화면: 390px · 태블릿. 서버 저장 대기',null],['추가 2권 · 중복 1권 제외',null],['기본 프리셋 적용',null],['원본 896×1344px · 화면 표시 600×900 CSS px · DPR 1.5 · 현재 표시 크기를 채울 만큼의 원본 픽셀이 있습니다.',null]];
for(const [text,user]of examples){const value=translateMessage(text,EN,EN_UI_SLOTS);assert(value&&!/[가-힣]/.test(value),'dynamic English translation '+text);if(user)assert(value.includes(user),'user content preserved');}
if(process.argv.includes('--english-only')){console.log(JSON.stringify({pass:'v1112-complete-english-source-coverage',sourceKeys:keys.length,catalogKeys:Object.keys(EN).length,missing:0,variables:true,dynamicExamples:examples.length}));process.exit(0);}
const packs=fs.readdirSync(path.join(root,'public/scripts/offline-language')).filter(n=>n.endsWith('.mjs')).map(n=>readBundledLanguagePack(path.join(root,'public/scripts/offline-language',n)));assert.equal(packs.length,23);let inspected=0;
for(const pack of packs){
 const{default:offline}=await import('../../public/scripts/offline-language/'+pack.id+'.mjs');assert.deepEqual(Object.keys(offline.map).sort(),Object.keys(pack.map).sort(),pack.id+' complete offline catalog');
 assert.deepEqual(keys.filter(k=>!Object.hasOwn(pack.map,k)),[],pack.id+' source coverage');assert.deepEqual(Object.keys(EN).filter(k=>!Object.hasOwn(pack.map,k)),[],pack.id+' English parity');
 for(const[key,value]of Object.entries(pack.map)){assert(key.length<=260&&value.length<=800&&value.trim(),pack.id+' bounds '+key);assert(!/[가-힣]|⁇|<unk>|ZXQ[A-Z]QXZ/.test(value),pack.id+' invalid value '+key);assert.deepEqual(tokens(value),tokens(key),pack.id+' variables '+key);assert.equal(offline.map[key],value,pack.id+' offline value '+key);if((value.replace(/\{[^}]+\}/g,'').match(/[A-Za-z]/g)||[]).length>=30)assert(value!==EN[key],pack.id+' English sentence fallback '+key);inspected++;}
 for(const [text,user]of examples){const value=translateMessage(text,pack.map,EN_UI_SLOTS);assert(value&&!/[가-힣]/.test(value),pack.id+' dynamic message '+text);if(user)assert(value.includes(user),pack.id+' user text preserved');}
}
const {createSiteLanguageService,normalizeLanguageMap,MAX_LANGUAGE_ENTRIES}=require('../../server/services/site-language-service'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1112-owner-merge-'));
try{
 const pack=packs.find(p=>p.id==='de'),previous=JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('./fixtures/v1112-language-pack-de-before.json.gz',import.meta.url)))),legacyFile=path.join(dir,'de.json'),legacyBytes=JSON.stringify({...previous,name:'Owner German',enabled:false});fs.writeFileSync(legacyFile,legacyBytes);const upgradedService=createSiteLanguageService({siteLanguagesDir:dir,bundledSiteLanguagesDir:path.join(root,'public/scripts/offline-language')});for(const result of [upgradedService.getLanguage('de'),await upgradedService.getLanguageAsync('de')]){assert.deepEqual({...result.map},{...pack.map},'unedited v1111 dictionary receives corrected native defaults');assert.equal(result.name,'Owner German');assert.equal(result.enabled,false);}assert.equal(fs.readFileSync(legacyFile,'utf8'),legacyBytes,'legacy owner file untouched');
 const old=Object.fromEntries(Object.entries(pack.map).slice(0,5290));for(let i=0;i<600;i++)old['owner.private.'+i]='Custom '+i;
 const file=path.join(dir,'de.json'),bytes=JSON.stringify({id:'de',name:'Owner German',enabled:false,map:old});fs.writeFileSync(file,bytes);const service=createSiteLanguageService({siteLanguagesDir:dir,bundledSiteLanguagesDir:path.join(root,'public/scripts/offline-language')});
 for(const result of [service.getLanguage('de'),await service.getLanguageAsync('de')]){assert.equal(result.enabled,false);assert.equal(result.name,'Owner German');for(const key of Object.keys(pack.map))assert(Object.hasOwn(result.map,key),'merged bundle '+key);for(let i=0;i<600;i++)assert.equal(result.map['owner.private.'+i],'Custom '+i);assert.equal(Object.keys(normalizeSiteLanguagePacks([{...result,enabled:true}])[0].map).length,Object.keys(result.map).length,'browser merged map is not truncated');}
 assert.equal(fs.readFileSync(file,'utf8'),bytes,'owner file is not rewritten');assert.equal(Object.keys(normalizeLanguageMap(Object.fromEntries(Array.from({length:MAX_LANGUAGE_ENTRIES+100},(_,i)=>['k'+i,'v'])))).length,MAX_LANGUAGE_ENTRIES,'upload normalization remains bounded');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
const placeholderKeys=JSON.parse(fs.readFileSync(new URL('./fixtures/v1112-english-placeholder-keys.json',import.meta.url)));assert.deepEqual(placeholderKeys.filter(key=>packs.every(pack=>pack.map[key]===EN[key])),[],'English placeholders must not remain across all native packs');
console.log(JSON.stringify({pass:'v1112-complete-language-source-coverage',sourceKeys:keys.length,catalogKeys:Object.keys(EN).length,languages:packs.length,cells:inspected,missing:0,offlineParity:true,variableMismatches:0,v1111BundleUpgrade:true,englishSentenceFallbacks:0,ownerMergePreserved:true,uploadLimit:MAX_LANGUAGE_ENTRIES}));
