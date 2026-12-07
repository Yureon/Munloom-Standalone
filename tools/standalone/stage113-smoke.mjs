import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(resolve(process.argv[2],n)).href);
const {buildUnifiedIndex,createUnifiedExternalProjection,createUnifiedExternalTextCache,allowUnifiedRow,searchUnifiedIndex}=await load('unified-search.mjs');
const {buildUnifiedFolders,unifiedFacets,createUnifiedAggregationTracker,unifiedAggregateStats}=await load('unified-filters.mjs');
const {pruneUnifiedWindowCards}=await load('unified-window.mjs');
const token=n=>n.toString(16).padStart(64,'0');
let sources=[{kind:'linked',token:token(1),name:'Linked',createdAt:1},{kind:'opfs',token:token(2),name:'Stored',createdAt:2}];
const N=1000;
let remote={profiles:[{id:'p',provider:'google',label:'Drive'}],recent:[{profileId:'p',token:token(3),mode:'full',name:'Remote',key:'file',trail:['root'],at:0,registered:true}],indexes:[{profileId:'p',identity:'rev',at:1,truncated:false,rows:Array.from({length:N},(_,i)=>({key:'file'+i,name:'Book '+i,trail:['folder'+i%20],path:'Folder '+i%20}))}]};
let metadata=new Map([['external:linked:'+token(1),{title:'Linked alias',author:'Writer',tags:['Fantasy'],rating:'general',hasCover:true,coverRevision:'cover1'}]]),history={},showAdultWorks=true;
const projection=createUnifiedExternalProjection(),textCache=createUnifiedExternalTextCache(),tracker=createUnifiedAggregationTracker();
const allow=r=>allowUnifiedRow(r,{showAdultWorks},{novelUserTags:history.novelUserTags});
const cold=()=>buildUnifiedIndex([],sources,remote,history,metadata,allow);
const build=()=>{const rows=buildUnifiedIndex([],sources,remote,history,metadata,allow,{externalProjection:projection,externalTextCache:textCache,aggregationTracker:tracker});const expected=cold();assert.deepEqual(rows,expected);assert.deepEqual(searchUnifiedIndex(rows,'book',{browse:true}),searchUnifiedIndex(expected,'book',{browse:true}));assert.deepEqual(buildUnifiedFolders(rows),buildUnifiedFolders(expected));assert.deepEqual(unifiedFacets(rows),unifiedFacets(expected));return rows;};
let first=build();assert.equal(projection.diagnostics().entries,3);assert.equal(projection.diagnostics().projected,3);
// Production stores return new objects; not merely object identity reuse.
sources=structuredClone(sources);remote=structuredClone(remote);metadata=structuredClone(metadata);
let second=build();assert(second.every((r,i)=>r.kind==='remote-index'?r!==first[i]:r===first[i]));assert.equal(projection.diagnostics().reused,3);const unchanged=unifiedAggregateStats(second);
// Fresh mutable inputs cannot mutate the detached old projection.
const old=second.find(r=>r.kind==='remote');remote.recent[0].trail[0]='new-root';remote.indexes[0].rows[0].trail[0]='new-folder';remote.indexes[0].rows[0].path='New Folder';assert.equal(old.remote.trail[0],'root');
metadata.get('external:linked:'+token(1)).coverRevision='cover2';history={favorites:['local-'+token(2)],novelUserTags:{['local-'+token(2)]:['custom']}};remote.recent[0].token=token(4);
let before=projection.diagnostics(),third=build(),after=projection.diagnostics();assert.equal(after.projected-before.projected,3);assert.equal(after.reused-before.reused,0);assert.equal(third.find(r=>r.kind==='linked').externalCoverKey,'cover2');assert.equal(third.find(r=>r.kind==='remote').readingId,'local-'+token(4));assert.equal(third.find(r=>r.kind==='opfs').favorite,true);assert.equal(third.find(r=>r.kind==='remote-index'&&r.hit.key==='file0').hit.trail[0],'new-folder');
const changed=unifiedAggregateStats(third);assert.equal(third.find(r=>r.kind==='remote').remote.trail[0],'new-root');
// Small source-only catalog exercises actual incremental aggregate reuse.
const savedIndexes=remote.indexes;remote.indexes=[];tracker.clear();projection.clear();const smallFirst=build();const smallNext=build();assert(smallNext.every((r,i)=>r===smallFirst[i]));const smallUnchanged=unifiedAggregateStats(smallNext);assert.equal(smallUnchanged.folders.updates,0);assert.equal(smallUnchanged.facets.updates,0);remote.indexes=savedIndexes;
showAdultWorks=false;const hidden=build();assert.equal(hidden.length,1);assert.equal(hidden[0].kind,'linked');assert.equal(projection.diagnostics().entries,1);
metadata.get('external:linked:'+token(1)).rating='adult';assert.equal(build().length,0);assert.equal(projection.diagnostics().entries,0);showAdultWorks=true;build();
// Duplicate input keys must not enroll a single row object twice.
sources.push({...sources[0]});const duplicates=build().filter(r=>r.kind==='linked');assert.equal(duplicates.length,2);assert.notStrictEqual(duplicates[0],duplicates[1]);sources.pop();
// Both memory limits and unsupported data fallback are explicit.
const limited=createUnifiedExternalProjection();limited.begin();for(let i=0;i<5000;i++)limited.project({kind:'linked',id:String(i)},[],()=>String(i));limited.end();assert.equal(limited.diagnostics().entries,256);limited.begin();limited.project({kind:'linked',id:'large',title:'x'.repeat(1024*1024)},[],()=> 'x');limited.end();assert.equal(limited.diagnostics().entries,0);limited.begin();limited.project({kind:'linked',id:'date',value:new Date()},[],()=> 'x');limited.end();assert.equal(limited.diagnostics().entries,0);projection.clear();assert.equal(projection.diagnostics().entries,0);
// A fake DOM adapter counts actual detach operations of the production helper.
function fixture(){let removes=0;const root={children:[],querySelectorAll(){return this.children.filter(p=>p.dataset?.unifiedPageOffset!==undefined);}};function node(parent,dataset={}){const n={parentElement:parent,dataset,children:[],get childElementCount(){return this.children.length;},remove(){removes++;this.parentElement.children=this.parentElement.children.filter(x=>x!==this);this.parentElement=null;}};parent.children.push(n);return n;}const pages=[0,48,96].map(i=>node(root,{unifiedPageOffset:String(i)}));for(const p of pages)for(let i=0;i<48;i++)node(p);return {root,pages,get removes(){return removes;}};}
let f=fixture(),retained=f.pages[1].children.slice();assert.deepEqual(pruneUnifiedWindowCards(f.root,f.pages[0].children.slice()),{pages:1,cards:0});assert.equal(f.removes,1);assert.equal(f.root.children.length,2);assert.deepEqual(f.pages[1].children,retained);assert.deepEqual(pruneUnifiedWindowCards(f.root,retained.slice(0,2)),{pages:0,cards:2});assert.equal(f.pages[1].children.length,46);assert.equal(f.removes,3);
console.log(JSON.stringify({pass:'stage113',externalRows:N+3,indexRowsCold:N,unchangedReused:3,changedProjected:3,smallUnchangedAggregate:smallUnchanged,unchangedAggregate:unchanged,changedAggregate:changed,policyRechecked:true,detachedInputs:true,duplicateIsolation:true,bounded:true,wholePageDetach:1,oldCardDetach:48,partialFallback:true}));
