import bundledLanguagePacks from '../../server/resources/bundled-site-language-packs.js';
const {readBundledLanguagePack}=bundledLanguagePacks;
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {formatGamepadBinding,normalizeGamepadPrefs} from '../../public/scripts/rebuild/features/settings/gamepad-model.mjs';
import {confirmsKeyboardInput,usableGamepadNames} from '../../public/scripts/rebuild/features/hardware-access.mjs';
import {EN,EN_HARDWARE_ACCESS} from '../../public/scripts/rebuild/features/settings/site-language-en.mjs';
assert.equal(formatGamepadBinding('button:12'),'십자키 ↑ 위');
assert.equal(formatGamepadBinding('button:15'),'십자키 → 오른쪽');
assert.match(formatGamepadBinding('button:0'),/A.*✕.*아래/);
assert.match(formatGamepadBinding('button:4'),/LB.*L1/);
assert.equal(formatGamepadBinding('axis:1:-'),'왼쪽 스틱 ↑ 위');
assert.equal(formatGamepadBinding('axis:2:+'),'오른쪽 스틱 → 오른쪽');
assert.equal(formatGamepadBinding('button:12',{mapping:'unknown'}),'추가 버튼 13');
assert.equal(formatGamepadBinding('axis:0:+',{mapping:'unknown'}),'추가 축 1 +');
assert.equal(formatGamepadBinding('button:63'),'추가 버튼 64');
assert.equal(formatGamepadBinding('bogus'),'미지정');
const key={isTrusted:true,code:'KeyA',key:'a'};
assert(confirmsKeyboardInput(key));
for(const patch of [{isTrusted:false},{isComposing:true},{keyCode:229},{code:''},{key:'Unidentified'},{key:'Process'},{key:'Dead'}])assert(!confirmsKeyboardInput({...key,...patch}));
const app={state:{prefs:{gamepad:normalizeGamepadPrefs({enabled:true})}},isLibraryProfile:true},state={supported:true,enabled:true,connected:1,names:['QA Pad','QA Pad'],error:''};
assert.deepEqual(usableGamepadNames(app,state),['QA Pad']);
for(const patch of [{supported:false},{enabled:false},{connected:0},{error:'denied'}])assert.deepEqual(usableGamepadNames(app,{...state,...patch}),[]);
app.state.prefs.gamepad=normalizeGamepadPrefs({enabled:true,mappings:Object.fromEntries(Object.keys(app.state.prefs.gamepad.mappings).map(id=>[id,[]])),libraryMappings:Object.fromEntries(Object.keys(app.state.prefs.gamepad.libraryMappings).map(id=>[id,[]]))});
assert.deepEqual(usableGamepadNames(app,state),[]);
const knownMissing=JSON.parse(fs.readFileSync('tools/checks/fixtures/v1185-native-language-missing.json'));
const packs=fs.readdirSync('public/scripts/offline-language').filter(name=>name.endsWith('.mjs'));
for(const file of packs){const pack=readBundledLanguagePack('public/scripts/offline-language/'+file);
 for(const [key,en] of Object.entries(EN_HARDWARE_ACCESS)){
  assert(pack.map[key]?.trim(),file+' '+key);assert.notEqual(pack.map[key],en,file+' English fallback '+key);
  assert.deepEqual(pack.map[key].match(/\{v\d+\}/g)||[],key.match(/\{v\d+\}/g)||[]);
 }
 assert.deepEqual(Object.keys(EN).filter(key=>!Object.hasOwn(pack.map,key)).sort(),(knownMissing[pack.id]||[]).slice().sort());
}
console.log(JSON.stringify({pass:'v1062-hardware-access-unit',standardDirections:true,unknownLayoutSafe:true,trustedKeyboardOnly:true,disabledOrUnmappedHidden:true,languages:packs.length,newLocalizedCells:packs.length*Object.keys(EN_HARDWARE_ACCESS).length}));
