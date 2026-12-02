import {fileURLToPath} from 'node:url';
import bundledLanguagePacks from '../../server/resources/bundled-site-language-packs.js';
const {readBundledLanguagePack}=bundledLanguagePacks;
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {EN} from '../../public/scripts/rebuild/features/settings/site-language-en.mjs';
import {translateMessage} from '../../public/scripts/rebuild/features/settings/site-language-messages.mjs';
const r=spawnSync(process.execPath,[new URL('./v1112-complete-language-source-smoke.mjs',import.meta.url).pathname,'--english-only'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);console.log(r.stdout.trim());
const root=new URL('../../public/scripts/offline-language/',import.meta.url),known=JSON.parse(fs.readFileSync(new URL('./fixtures/v1185-native-language-missing.json',import.meta.url)));
const tokens=s=>[...s.matchAll(/\{[A-Za-z][A-Za-z0-9_]*\}/g)].map(m=>m[0]).sort();
const coverage={};let parity=0,legacyVariableMismatches=0;
for(const file of fs.readdirSync(root).filter(n=>n.endsWith('.mjs'))){
 const pack=readBundledLanguagePack(fileURLToPath(new URL(file,root)));const {default:offline}=await import('../../public/scripts/offline-language/'+pack.id+'.mjs');assert.deepEqual(offline.map,pack.map,pack.id+' server/offline parity');
 const missing=Object.keys(EN).filter(k=>!Object.hasOwn(pack.map,k)).sort();assert.deepEqual(missing,[],pack.id+' missing native catalog keys');assert.deepEqual(known[pack.id],[],pack.id+' fallback fixture must be empty');
 const merged={...EN,...pack.map};for(const key of missing)assert.equal(merged[key],EN[key]);
 for(const [key,value] of Object.entries(pack.map)){assert(typeof value==='string'&&value.trim(),pack.id+' empty translation '+key);if(JSON.stringify(tokens(key))!==JSON.stringify(tokens(value)))legacyVariableMismatches++;parity++;}
 assert.equal(translateMessage('CBZ · 로컬 · 1.0 MB',merged,{}).includes('로컬'),false,pack.id+' mixed format label');
 coverage[pack.id]=missing.length;
}
assert.equal(Object.keys(coverage).length,23);
assert.equal(legacyVariableMismatches,0,'All bundled native templates must preserve variables');
console.log(JSON.stringify({pass:'v1185-language-audit',nativeMissing:coverage,totalMissing:Object.values(coverage).reduce((a,b)=>a+b,0),serverOfflineCells:parity,legacyVariableMismatches,englishFallback:true}));
