import assert from 'node:assert/strict';
import {normalizeControlLayout,resolveControlSlots,layoutProfile} from '../../public/scripts/rebuild/features/control-layout-model.mjs';
import {buildLibraryPageUrlForReader} from '../../public/scripts/rebuild/features/library-navigation-context.mjs';
import fs from 'node:fs';import vm from 'node:vm';
const old={reader:{size:'large',buttons:[{id:'bookmark-btn',visible:false},{id:'settings-btn',visible:true}]},sheet:{position:'top',size:'large'}};
const migrated=normalizeControlLayout(old);assert.equal(migrated.reader.profiles.phone.buttons[0].visible,false);assert.equal(migrated.reader.profiles.desktop.buttons[1].id,'settings-btn');assert.equal(migrated.sheet.position,undefined);
assert.deepEqual([390,768,1707].map(layoutProfile),['phone','tablet','desktop']);assert.deepEqual(['phone','tablet','desktop'].map(id=>migrated.reader.profiles[id].columns),[6,10,16]);
for(const columns of [4,6,10,16,20]){
 const input=Array.from({length:30},(_,i)=>({id:'item-'+i,slot:i%3===0?columns:i%4===0?99999:1,span:i%4+1,visible:i%9!==0})),placed=resolveControlSlots(input,columns),used=new Set();
 assert.equal(placed.length,input.filter(item=>item.visible!==false).length);
 for(const item of placed){assert(item.column+item.span-1<=columns);for(let i=item.slot;i<item.slot+item.span;i++){assert(!used.has(i));used.add(i);}}
}
const edge=resolveControlSlots([{id:'wide',slot:72,span:4},{id:'another',slot:72,span:4}],6);assert(edge.every(item=>item.row<=12&&item.column+item.span-1<=6));
const separate=normalizeControlLayout(null);separate.reader.profiles.phone.buttons.push({id:'fs-btn',slot:2,span:3});assert.equal(separate.reader.profiles.tablet.buttons.length,0);
const bad=normalizeControlLayout({reader:{profiles:{phone:{columns:999,buttons:[{id:'<bad>'},{id:'a',slot:-1,span:999},{id:'a'}]}}}});assert.equal(bad.reader.profiles.phone.columns,20);assert.equal(bad.reader.profiles.phone.buttons.length,1);assert.equal(bad.reader.profiles.phone.buttons[0].span,4);
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:false}});assert.match(buildLibraryPageUrlForReader({state:{}}),/^\/local-library\.html/);
globalThis.navigator.onLine=true;assert.match(buildLibraryPageUrlForReader({state:{userAccessSnapshot:{offlineRestored:true}}}),/^\/local-library\.html/);assert.match(buildLibraryPageUrlForReader({state:{}},{locationObject:{origin:'https://reader.test',href:'https://reader.test/site.html?novelId=a'}}),/^\/library\.html\?/);
const box={URL,Request,Response,Headers,AbortController,DOMException,setTimeout,clearTimeout,self:{location:{origin:'https://reader.test'},addEventListener(){}}};vm.createContext(box);vm.runInContext(fs.readFileSync('public/sw.js','utf8'),box);vm.runInContext('localNavigation=async()=>new Response("local");',box);
const direct=await box.offlineLibraryNavigation(new Request('https://reader.test/library.html'));assert.equal(direct.status,302);assert.equal(direct.headers.get('location'),'https://reader.test/local-library.html');
vm.runInContext('updateClientStateFromNavigation=()=>false; removeReplacedClientState=async()=>false;',box);
for(const failure of ['network','server']){box.fetch=async()=>{if(failure==='network')throw new TypeError('offline');return new Response('unavailable',{status:503});};const result=await box.networkFirstNavigation(new Request('https://reader.test/library.html'));await result.stateTask;assert.equal(result.response.status,302);assert.equal(result.response.headers.get('location'),'https://reader.test/local-library.html');}
assert.equal(await box.offlineLibraryNavigation(new Request('https://reader.test/site.html')),null);
console.log(JSON.stringify({pass:'v1082-control-layout-model',legacyMigration:true,collisionFree:true,rowSpans:true,responsiveProfiles:true,offlineReaderTarget:true,offlineLibraryRedirect:true}));
