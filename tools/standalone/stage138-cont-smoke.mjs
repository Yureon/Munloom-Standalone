import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=name=>import(pathToFileURL(resolve(process.argv[2],name)).href);
const {localCatalogQuery,createLocalCatalogSelection}=await load('scripts/rebuild/local/catalog.mjs');
const {buildUnifiedIndex,createUnifiedOrdinaryProjection,searchUnifiedIndex,allowUnifiedRow}=await load('unified-search.mjs');
const {rowOrigins,originName}=await load('shelf-origin.mjs');
const {createShelfSnapshot}=await load('shelf-tools.mjs');
const id=i=>'local-'+i.toString(16).padStart(64,'0');
const books=Array.from({length:4096},(_,i)=>({id:id(i),title:i%7?'Ｎovel '+(4096-i):'',fileName:'File '+i+'.txt',path:'P/'+i,localRelativePath:'relative '+i,author:i%2?'Author':'',tags:i%5?['판타지','FANTASY']:['19세'],genres:['판타지','FANTASY'],folderPath:'Folder '+i%10,importOrigins:[undefined,[],['local-file','google','local-file'],['unknown'],['box','local-folder']][i%5],addedAt:i,localHiddenAt:i%97===0?1:0,localDeletedAt:i%103===0?1:0,hasLocalCover:i%2===0,localCoverKey:'cover '+i}));
const state={favorites:new Set([id(1),id(2),id(0),id(97)]),recents:[{novelId:id(1),ts:100},{novelId:id(2),ts:200}],novelUserTags:{[id(1)]:['FANTASY','Custom'],[id(2)]:['restricted']}};
let comparisons=0;
// Empty adult-tag list forces the generic path without hiding any books.
// The shortcut must preserve scope, sort, hidden/deleted records, and URL
// semantics; adult, detail and query paths remain on the generic matcher.
for(const scope of ['all','favorites','recent'])for(const sort of ['title','recent','random'])for(const detail of [{},{q:'author'},{tag:'판타지'},{excludeTag:'fantasy'},{folder:'folder 1'},{metadataStatus:'missing'}]){
 const p=new URLSearchParams({scope,sort,randomSeed:'fixture',...detail});const fast=localCatalogQuery(p,state,{showAdultWorks:true}),reference=localCatalogQuery(p,state,{showAdultWorks:false,adultTags:[]});
 assert.deepEqual(books.filter(fast.matches).sort(fast.compare),books.filter(reference.matches).sort(reference.compare));comparisons++;
}
const p=new URLSearchParams(),selection=createLocalCatalogSelection(),snap={rows:books,revision:'r1'},preference={showAdultWorks:true};
const selected=selection.select(snap,p,state,preference);assert.strictEqual(selection.select(snap,p,state,preference),selected);
const hidden=selection.select(snap,p,state,{showAdultWorks:false,adultTags:['19세','restricted']});assert(!hidden.some(b=>b.tags.includes('19세')||b.id===id(2)));assert(hidden.length<selected.length);
const history={favorites:[...state.favorites],recents:[state.recents],novelUserTags:state.novelUserTags};
const projection=createUnifiedOrdinaryProjection(),allow=row=>allowUnifiedRow(row,preference,state);
const sources=[{kind:'linked',token:'a'.repeat(64),name:'Linked'}];
const build=(sources,cache)=>buildUnifiedIndex(selected,sources,undefined,history,new Map(),allow,cache?{ordinaryProjection:projection,snapshot:snap}:{});
const cold=build(sources,false),tracked=build(sources,true);assert.deepEqual(tracked,cold);assert.deepEqual(build(sources,true),cold);
const byId=new Map(selected.map(b=>[b.id,b]));
for(const row of tracked.filter(r=>r.kind==='ordinary')){const b=byId.get(row.id),tags=[...new Set([...(b.tags||[]),...(b.genres||[]),...(history.novelUserTags[b.id]||[])])],origins=rowOrigins(b.kind?b:{...b,kind:'ordinary'});assert.deepEqual(row.tags,tags);assert.deepEqual(row.origins,origins);const text=[b.title,b.fileName,b.path,b.author,b.folderPath,b.localRelativePath,b.title||b.fileName||b.id,b.author||'',...tags,...origins.flatMap(key=>[originName(key),originName(key,true)])].join(' ').normalize('NFKC').toLocaleLowerCase();assert.equal(row.searchText,text);assert.equal(row.coverKey,b.hasLocalCover?b.localCoverKey:'');}
const noExternal=build([],true),noExternal2=build([],true);assert.deepEqual(noExternal,build([],false));assert.notStrictEqual(noExternal,noExternal2);noExternal.reverse();assert.deepEqual(build([],true),noExternal2);assert.equal(searchUnifiedIndex(noExternal2,'custom',{browse:true}).total,1);
// A visibility callback sees complete pre-search fields, and is reapplied on reuse.
const allowOnly=row=>row.id!==id(1);assert(!buildUnifiedIndex(selected,[],undefined,history,new Map(),allowOnly,{ordinaryProjection:projection,snapshot:snap}).some(r=>r.id===id(1)));
let now=0,reads=0;const cache=createShelfSnapshot(async()=>({id:++reads}),{ttl:30,now:()=>now});assert.equal(cache.peek(),undefined);const first=await cache.get();assert.strictEqual(cache.peek(),first);now=29;assert.strictEqual(cache.peek(),first);now=30;assert.equal(cache.peek(),undefined);assert.equal(reads,1);const second=await cache.get();assert.notStrictEqual(second,first);cache.invalidate();assert.equal(cache.peek(),undefined);assert.equal(reads,2);
let release;const pendingCache=createShelfSnapshot(()=>new Promise(r=>release=r));const pending=pendingCache.get();await Promise.resolve();pendingCache.invalidate();release({id:'obsolete'});await pending;assert.equal(pendingCache.peek(),undefined);
// Exercise the actual staged render helper with controlled frames. No live
// commit is permitted until all batches have finished, even on supersession.
const {renderUnifiedReplacement}=await load('unified-filters.mjs');
const renderRows=Array.from({length:48},(_,i)=>i);let active=true,commits=[],frames=0,made=0;
assert(await renderUnifiedReplacement(renderRows,{current:()=>active,make:i=>{made++;return i;},commit:rows=>commits.push(rows),yieldFrame:async()=>{frames++;assert.equal(commits.length,0);}}));
assert.equal(frames,2);assert.equal(made,48);assert.deepEqual(commits,[renderRows]);
commits=[];made=0;assert.equal(await renderUnifiedReplacement(renderRows,{current:()=>active,make:i=>{made++;return i;},commit:rows=>commits.push(rows),yieldFrame:async()=>{active=false;}}),false);assert.equal(made,20);assert.equal(commits.length,0);
active=true;assert.equal(await renderUnifiedReplacement([0],{current:()=>active,make:i=>{queueMicrotask(()=>{active=false;});return i;},commit:rows=>commits.push(rows)}),false);assert.equal(commits.length,0);
active=true;assert(await renderUnifiedReplacement([],{current:()=>active,make:i=>i,commit:rows=>commits.push(rows)}));assert.deepEqual(commits,[[]]);
console.log(JSON.stringify({pass:'stage138-cont',nativeComparisons:comparisons,rows:tracked.length,projectionParity:true,adultPolicy:true,snapshotFreshness:true,staleCompletionRejected:true,atomicRenderCommit:true,supersededRenderRejected:true,browser:false}));

// Only exact row identities and presentation signatures are eligible. Staging
// cannot replace the old action until commit; an abandoned stage is harmless.
const {createUnifiedCardPool}=await load('unified-card.mjs');
const pool=createUnifiedCardPool(),row={id:'same'},calls=[];let oldCurrent=true,newCurrent=false;
const old={read:()=>{if(oldCurrent)calls.push('old');},favorite:()=>{if(oldCurrent)calls.push('old-star');},menu:()=>{if(oldCurrent)calls.push('old-menu');}};
const next={read:()=>{if(newCurrent)calls.push('new');},favorite:()=>{if(newCurrent)calls.push('new-star');},menu:()=>{if(newCurrent)calls.push('new-menu');}};
const card=pool.create(row,'same',old,(_row,actions)=>({isConnected:true,disabled:false,querySelector(){return this.disabled?{}:null;},actions}));
card.actions.read();oldCurrent=false;newCurrent=true;
const abandoned=pool.stage([card]);assert.strictEqual(abandoned.take(row,'same',next),card);card.actions.read();assert.deepEqual(calls,['old']);
const stage=pool.stage([card]);assert.equal(stage.take({...row},'same',next),null);assert.strictEqual(stage.take(row,'same',next),card);assert.equal(stage.take(row,'same',next),null);card.actions.favorite();stage.commit();card.actions.read();card.actions.favorite();card.actions.menu();old.read();assert.deepEqual(calls,['old','new','new-star','new-menu']);
card.isConnected=false;card.actions.read();assert.equal(pool.stage([card]).take(row,'same',old),null);card.isConnected=true;card.disabled=true;assert.equal(pool.stage([card]).take(row,'same',old),null);card.disabled=false;assert.equal(pool.stage([card]).take(row,'changed-progress',old),null);assert.deepEqual(calls,['old','new','new-star','new-menu']);
console.log(JSON.stringify({pass:'stage138-card-pool',exactIdentity:true,signatureFence:true,stagedActionFence:true,abandonedStage:true,detachedGuard:true,disabledGuard:true}));
