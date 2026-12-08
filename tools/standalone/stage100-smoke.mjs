import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {removalPolicy,selectionKey,removalCounts,removeUnifiedRow,runUnifiedRemoval,UNIFIED_SELECTION_LIMIT,installUnifiedBulk}=await load('unified-bulk.mjs');
const {createProfileStore}=await load('remote-profiles.mjs');
const ref={profileId:'99999999-9999-4999-8999-999999999999',key:'id',mode:'full',name:'Book.txt',trail:[],token:'a'.repeat(64),registered:true,at:0};
const rows=[{kind:'ordinary',id:'same',title:'Local'},{kind:'linked',id:'same',title:'Link'},{kind:'opfs',id:'copy',title:'Copy'},{kind:'remote',id:'same',remote:ref,title:'Cloud'}];
assert.deepEqual(removalCounts(rows),{trash:1,copy:1,reference:2});assert.equal(new Set(rows.map(selectionKey)).size,4);assert.equal(removalPolicy('remote-index'),null);assert.equal(removalPolicy('folder'),null);
const calls=[];const deps={resolve:async row=>{calls.push(['resolve',row.kind]);return row;},trash:async id=>{calls.push(['trash',id]);return{success:true};},forget:r=>{calls.push(['forget',r]);return true;},remove:async row=>calls.push(['remove',row.kind])};
const result=await runUnifiedRemoval([...rows,rows[0]],{remove:(row,signal)=>removeUnifiedRow(row,{...deps,signal})});assert.equal(result.done.length,4);assert.equal(result.failed.length,0);assert.deepEqual(calls.map(x=>x[0]),['resolve','trash','resolve','remove','resolve','remove','resolve','forget']);assert.equal(calls.at(-1)[1],ref);
await assert.rejects(runUnifiedRemoval([{kind:'remote-index'}],{remove:()=>assert.fail('must not mutate index')}),/Unsupported/);
await assert.rejects(runUnifiedRemoval(Array.from({length:UNIFIED_SELECTION_LIMIT+1},(_,id)=>({kind:'ordinary',id})),{remove:()=>assert.fail('over cap')}),/Selection limit/);
const aborted=new AbortController();const seen=[];const partial=await runUnifiedRemoval(rows,{signal:aborted.signal,remove:async row=>{seen.push(row);if(row.kind==='linked')throw Error('mock failure');if(row.kind==='opfs')aborted.abort();}});assert.deepEqual(partial.done,[rows[0],rows[2]]);assert.deepEqual(partial.failed,[rows[1]]);assert.deepEqual(partial.pending,[rows[3]]);assert.equal(seen.length,3);
const guard=new AbortController();await assert.rejects(removeUnifiedRow(rows[0],{...deps,signal:guard.signal,resolve:async()=>{guard.abort();return rows[0];},trash:()=>assert.fail('aborted after resolve')}),{name:'AbortError'});
await assert.rejects(removeUnifiedRow(rows[0],{...deps,resolve:async()=>{throw Error('stale');},trash:()=>assert.fail('stale row')}),/stale/);
await assert.rejects(removeUnifiedRow(rows[0],{...deps,trash:async()=>({success:false})}),/Trash operation failed/);
await assert.rejects(removeUnifiedRow(rows[3],{...deps,forget:()=>false}),/Remote reference changed/);
let raw=null;const store=createProfileStore({origin:'https://app.invalid',base:'/test/',storage:{getItem:()=>raw,setItem:(_,v)=>raw=v,removeItem:()=>raw=null}});
store.save({id:ref.profileId,provider:'google',label:'Drive',scope:'',endpoint:'',prefix:'',region:''});store.register(ref);
assert.equal(store.forgetExact({...ref,token:'b'.repeat(64)}),false);assert.equal(store.forgetExact({...ref,registered:false}),false);assert.equal(store.load().recent.length,1);assert.equal(store.forgetExact(ref),true);assert.equal(store.load().recent.length,0);assert.equal(store.load().profiles.length,1);assert.equal(store.forgetExact(ref),false);
const ui=fs.readFileSync(path.join(root,'unified-search.mjs'),'utf8');assert(ui.includes('if(fileView)return bulk.decorate(renderUnifiedFileRow'));assert(ui.includes('cardPool.create(row,signature,actions,(item,bound)=>bulk.decorate(renderUnifiedCard(item,bound),item))'));assert(ui.includes('forget:ref=>createProfileStore().forgetExact(ref)'));assert(ui.includes('if(bulk.busy)return;pendingInvalidation=false;bulk.reset();'));assert(ui.includes('function changed(){if(bulk.busy)return;bulk.reset();')); const build=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'),'utf8'));assert(build.files['unified-bulk.mjs']);
const library=fs.readFileSync(path.join(root,'standalone-library.mjs'),'utf8');assert(library.includes('browse.hidden=!browseActions.querySelector'));assert(library.includes('installRemoteLibrary(cloudActions,app)'));
// Minimal DOM adapter exercises the real selection controller without a browser.
// No simulated UI PASS is treated as a real-browser result.
class Element extends EventTarget{
 constructor(tag){super();this.tag=tag;this.children=[];this.dataset={};this.attributes=new Map();this.isConnected=true;this.hidden=false;this.inert=false;this.textContent='';}
 append(...items){this.children.push(...items);}
 prepend(...items){this.children.unshift(...items);}
 setAttribute(k,v){this.attributes.set(k,String(v));}
 getAttribute(k){return this.attributes.get(k)??null;}
 toggleAttribute(k,force){if(force)this.attributes.set(k,'');else this.attributes.delete(k);}
 querySelectorAll(selector){const out=[];const walk=el=>{if(selector==='[data-unified-id]'&&el.dataset.unifiedId!==undefined)out.push(el);for(const c of el.children)walk(c);};for(const c of this.children)walk(c);return out;}
}
globalThis.document={createElement:tag=>new Element(tag),documentElement:{dataset:{siteLanguage:'ko'}}};globalThis.window=new EventTarget();
const results=new Element('div'),filter=new Element('select'),controls=installUnifiedBulk({app:{},results,filter,remove:()=>assert.fail('unexpected mutation'),changed:()=>{},active:()=>true});
const control=key=>controls.bar.children.find(el=>el.dataset[key]!==undefined);
const addCard=row=>{const card=new Element('div');card.dataset.unifiedId=row.id;card.append(new Element('button'));results.append(controls.decorate(card,row));return card;};
const a=addCard(rows[0]),b=addCard(rows[1]),idx=addCard({kind:'remote-index',id:'index',title:'Index'});
const checkbox=card=>card.children[0].children[0];const count=()=>control('unifiedSelectionCount').textContent;
assert(a.children[0].hidden&&controls.bar.hidden);control('unifiedBulkToggle').onclick();assert(!controls.bar.hidden&&!a.children[0].hidden&&a.children[1].inert);assert(idx.children[0].hidden);assert.equal(count(),'0 / 100');
checkbox(a).checked=true;checkbox(a).dispatchEvent(new Event('change'));assert.equal(count(),'1 / 100');assert(a.attributes.has('data-unified-selected'));
control('unifiedBulkSelectList').onclick();assert.equal(count(),'2 / 100');assert(checkbox(b).checked);
const extra=addCard(rows[2]);assert(!extra.children[0].hidden&&!checkbox(extra).checked);for(let i=0;i<100;i++)addCard({kind:'ordinary',id:'more-'+i,title:'More '+i});control('unifiedBulkSelectList').onclick();assert.equal(count(),'2 / 100','selection cap must not partially select a list');
controls.reset();assert.equal(count(),'0 / 100');assert(control('unifiedBulkToggle').hidden);assert(a.children[0].hidden&&!a.children[1].inert&&!a.attributes.has('data-unified-selected'));
console.log('Stage 100 PASS: per-source removal routing, deduplication, stale identity, registry guard, cancellation, failure accounting, limit, selection DOM adapter and integration');
