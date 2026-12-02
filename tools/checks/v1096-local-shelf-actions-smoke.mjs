import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
globalThis.location={pathname:'/library.html'};
const {localBookLinkAction,syncLocalSelectionChoices}=await import('../../public/scripts/rebuild/local/library-page.mjs');
const script=readFileSync(path.join(root,'public/scripts/rebuild/local/library-page.mjs'),'utf8');
// Reproduction: preventDefault on a second listener does NOT cancel a
// previous listener's reading/navigation side effect.
const legacyLink=new EventTarget();let legacyReads=0;
legacyLink.addEventListener('click',()=>{legacyReads++;});
legacyLink.addEventListener('click',event=>event.preventDefault());
legacyLink.dispatchEvent(new Event('click',{cancelable:true}));
assert.equal(legacyReads,1,'legacy capture/preventDefault wiring still reads the book');
let selected=0,reads=0;
const link=new EventTarget();let selecting=true;
link.addEventListener('click',event=>{
 const action=localBookLinkAction(event,selecting);
 if(action==='select'){selected++;return;}
 if(action==='native')return;
 reads++;
});
const click=()=>{const e=new Event('click',{cancelable:true});Object.defineProperty(e,'button',{value:0});link.dispatchEvent(e);return e;};
assert.equal(click().defaultPrevented,true);
assert.equal(selected,1);assert.equal(reads,0,'selection must not invoke read side effect');
selecting=false;click();assert.equal(reads,1);assert.equal(selected,1);
const modifier=new Event('click',{cancelable:true});Object.defineProperties(modifier,{button:{value:0},ctrlKey:{value:true}});
link.dispatchEvent(modifier);assert.equal(modifier.defaultPrevented,false);assert.equal(reads,1,'modifier uses native navigation');

const calls=[];
const choice=id=>({dataset:{localSelectId:id},setAttribute:(k,v)=>calls.push([id,k,v]),set textContent(value){this.label=value;},get textContent(){return this.label;}});
const a=choice('a'),b=choice('b'),c=choice('c'),grid={querySelectorAll:selector=>{assert.equal(selector,'.local-selection-choice');return [a,b,c];}};
syncLocalSelectionChoices(grid,new Set(['a','c']));
assert.equal(a.textContent,'✓ 선택됨');assert.equal(b.textContent,'○ 선택');assert.equal(c.textContent,'✓ 선택됨');
assert.deepEqual(calls.map(x=>x[2]),['true','false','true']);
syncLocalSelectionChoices(grid,new Set(['b']));
assert.equal(a.textContent,'○ 선택');assert.equal(b.textContent,'✓ 선택됨');
// Integration wiring: selection/all-selection must call DOM sync, NOT full render.
assert.match(script,/selectAll\.addEventListener\('click',\(\)=>\{for\(const b of visibleBooks\(\)\)selectedBooks\.add\(b\.id\);syncSelection\(\);\}\)/);
assert.match(script,/choice\.addEventListener\('click',\(\)=>toggleSelectedBook\(book\.id\)\)/);
assert.match(script,/if\(action==='select'\)\{toggleSelectedBook\(book\.id\);return;\}/);
assert.doesNotMatch(script,/link\.addEventListener\('click',event=>\{event\.preventDefault\(\);if\(selectedBooks/);
assert.match(script,/if\(scope==='favorites'\)\{render\(\);return;\}/);
console.log(JSON.stringify({pass:'v1096-local-shelf-actions',selectDoesNotNavigate:true,selectionSyncNoRerender:true,modifierNavigation:true,favoriteFilteredRerender:true}));
