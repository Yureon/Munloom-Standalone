import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeDefaultToolbar,isLegacyDefault} from '../../public/scripts/rebuild/features/control-layout-defaults.mjs';
import {normalizeControlLayout,resolveControlSlots,makeToolbarPreset} from '../../public/scripts/rebuild/features/control-layout-model.mjs';
const require=createRequire(import.meta.url),server=require('../../server/services/state-normalizer-control-layout');
const reader=['reader-toolbar-menu-btn','menu-btn','toolbar-title','reader-chapter-toolbar-btn','novel-search-btn','offline-ready-btn','bookmark-btn','fs-btn','theme-toggle-btn','reader-shortcut-quick-btn','settings-btn'];
const library=['library-toolbar-menu-btn','library-adult-toggle','library-shortcut-btn','library-settings-page-btn','library-local-page-link','library-metadata-page-link','library-personal-trash-btn','library-trash-btn','library-logout-btn'];
for(const kind of ['reader','library'])for(const columns of [4,6,10,16,20]){
 const ids=kind==='reader'?reader:library,profile=makeDefaultToolbar(kind,ids,columns),positions=resolveControlSlots(profile.buttons,columns);
 assert(positions.every(p=>p.row===1));assert(positions.reduce((sum,p)=>sum+p.span,0)<=columns);assert(profile.buttons.find(p=>p.id===kind+'-toolbar-menu-btn').visible);
 const persisted=server.normalizeControlLayout({[kind]:{profiles:{desktop:profile}}})[kind].profiles.desktop;assert.equal(persisted.preset,'default');assert.deepEqual(persisted.buttons.map(p=>p.span),profile.buttons.map(p=>p.span));
}
assert.equal(makeDefaultToolbar('library',library,6).buttons.find(p=>p.id==='library-settings-page-btn').span,2);
const legacy={columns:6,buttons:reader.filter(id=>id!=='toolbar-title').map(id=>({id,visible:true,slot:1,span:1}))};assert(isLegacyDefault('reader',legacy,'phone'));assert.equal(normalizeControlLayout({reader:{profiles:{phone:legacy}}}).reader.profiles.phone.preset,'default');
const custom={...legacy,buttons:legacy.buttons.map((p,i)=>({...p,slot:i+2}))};assert.equal(normalizeControlLayout({reader:{profiles:{phone:custom}}}).reader.profiles.phone.preset,'custom');assert.deepEqual(normalizeControlLayout({reader:{profiles:{phone:custom}}}).reader.profiles.phone.buttons,custom.buttons);
const wide={columns:20,preset:'custom',buttons:[{id:'toolbar-title',span:17,slot:2},{id:'settings-btn',span:18,slot:1}]};const cleaned=normalizeControlLayout({reader:{profiles:{desktop:wide}}}).reader.profiles.desktop;assert.equal(cleaned.buttons[0].span,17);assert.equal(cleaned.buttons[1].span,4);assert.equal(server.normalizeControlLayout({reader:{profiles:{desktop:wide}}}).reader.profiles.desktop.buttons[0].span,17);
const placed=resolveControlSlots([{id:'toolbar-title',span:16,slot:2},{id:'reader-toolbar-menu-btn',span:1,slot:1}],20);assert.equal(placed[0].span,16);assert.equal(placed[0].slot,2);
assert.equal(makeToolbarPreset('reader','default',reader,16).preset,'default');assert.equal(makeToolbarPreset('reader','wide',reader,16).preset,'custom');
console.log(JSON.stringify({pass:'v1087-title-defaults',singleRowDefaults:true,legacyDefaultsMigrated:true,customPreserved:true,titleWideSpan:true,serverRoundTrip:true}));
