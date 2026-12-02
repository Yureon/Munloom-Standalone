import bundledLanguagePacks from '../../server/resources/bundled-site-language-packs.js';
const {readBundledLanguagePack}=bundledLanguagePacks;
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {EN} from '../../public/scripts/rebuild/features/settings/site-language-en.mjs';
import {translateMessage} from '../../public/scripts/rebuild/features/settings/site-language-messages.mjs';
const require=createRequire(import.meta.url),{createSiteLanguageService}=require('../../server/services/site-language-service');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),bundle=path.join(root,'public/scripts/offline-language');
const keys=['로컬 서재','서버 서재','내 로컬 작품','로컬 작품','TXT 가져오기','파일 가져오기','TXT 추가','폴더 추가','오프라인 앱 언어','최근 로그인 사용자 / 서버 기본값','브라우저 언어','카드 너비','표시 항목 전체 선택','로컬 작품 삭제','사이트 저장 공간','사용량 상세','TXT 최적화','로컬 카드 크기','작품 정보','파일 크기순','추가한 순','최근 읽은 순','뒤로','파일은 서버로 전송되지 않습니다.','대용량 TXT 다운로드는 파일 저장 API를 지원하는 브라우저에서 이용해 주세요.','버튼·액션창 배치','액션창','리더 상단 버튼','서재 상단 버튼','배치','중앙','상단','하단','로그인·오프라인 기본 언어','서버 기본 언어','작품 메뉴','메뉴 닫기','작품 정보 · 메타데이터','TXT 추출','{v0} 메뉴'];
const knownMissing=JSON.parse(fs.readFileSync(new URL('./fixtures/v1185-native-language-missing.json',import.meta.url)));
const packs=fs.readdirSync(bundle).filter(n=>n.endsWith('.mjs')).map(n=>readBundledLanguagePack(path.join(bundle,n)));assert.equal(packs.length,23);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1111-language-owner-'));let inspected=0;
try{
 const service=createSiteLanguageService({siteLanguagesDir:dir,bundledSiteLanguagesDir:bundle});
 for(const pack of packs){
  const{default:offline}=await import('../../public/scripts/offline-language/'+pack.id+'.mjs');
  assert.deepEqual(Object.keys(EN).filter(key=>!Object.hasOwn(pack.map,key)).sort(),(knownMissing[pack.id]||[]).slice().sort());
  for(const key of keys){const text=pack.map[key];assert(text?.trim()&&!/[가-힣]/.test(text),pack.id+' nonlocal value '+key);assert.equal(offline.map[key],text,pack.id+' offline parity '+key);assert.deepEqual(text.match(/\{v\d+\}/g)||[],key.match(/\{v\d+\}/g)||[],pack.id+' variables');inspected++;}
  assert.equal(translateMessage('설정 메뉴',pack.map),pack.map['{v0} 메뉴'].replace('{v0}','설정'),pack.id+' user title is not recursively translated');
  const stored={id:pack.id,name:'Owner label',enabled:false,map:{'작품 메뉴':'Owner custom menu','owner.private':'Keep private'}},file=path.join(dir,pack.id+'.json'),bytes=JSON.stringify(stored);fs.writeFileSync(file,bytes);
  for(const result of [service.getLanguage(pack.id),await service.getLanguageAsync(pack.id)]){assert.equal(result.name,stored.name);assert.equal(result.enabled,false);assert.equal(result.map['작품 메뉴'],stored.map['작품 메뉴']);assert.equal(result.map['owner.private'],'Keep private');assert.equal(result.map['로컬 서재'],pack.map['로컬 서재']);}
  assert.equal(fs.readFileSync(file,'utf8'),bytes,'installed owner file must not be rewritten');
 }
 console.log(JSON.stringify({pass:'v1111-local-language-smoke',languages:23,phrases:keys.length,cells:inspected,catalogParity:true,offlineParity:true,variablesPreserved:true,userTitleNotTranslated:true,ownerOverridesAndFlagsPreserved:true,ownerFilesUnmodified:true}));
}finally{fs.rmSync(dir,{recursive:true,force:true});}
