import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {LocalLibraryApi}=await load('scripts/rebuild/local/library-api.mjs');
const {createLocalCatalogSelection,filterLocalCatalog,localCatalogQuery}=await load('scripts/rebuild/local/catalog.mjs');
const {selectUnifiedOrdinary,buildUnifiedIndex,searchUnifiedIndex,unifiedHistory}=await load('unified-search.mjs');
const token=n=>n.toString(16).padStart(64,'0'),id=n=>'local-'+token(n);
const rows=Array.from({length:4096},(_,i)=>({id:id(i),title:`Ｎovel ${i}`,author:'Author',fileName:`original ${i}.txt`,tags:i%5?['fantasy']:['19세'],genres:['genre'],localHiddenAt:i%11===0?1:0,metadata:{private:'not in projection'}}));
const state={favorites:new Set([id(1),id(2),id(5)]),recents:[{novelId:id(1),ts:20}],novelUserTags:{[id(2)]:['My tag'],[id(3)]:['restricted']}};
const preference={showAdultWorks:false,adultTags:['19세','restricted']};
// Use actual LocalLibraryApi.select and native selection cache, with only the
// IndexedDB snapshot and query-state access replaced by a deterministic fixture.
const api=Object.create(LocalLibraryApi.prototype);let reads=0;
Object.assign(api,{catalogSnapshot:{rows},selection:createLocalCatalogSelection(),serial:0,disposed:false,books:async()=>{reads++;return rows;},stateForQuery:async()=>state,preference:async()=>preference});
const signal=new AbortController().signal;const first=await api.select(new URLSearchParams(),signal);const diag=api.selection.diagnostics();assert.equal(diag.full,1);assert.equal(diag.tested,4096);
const second=await selectUnifiedOrdinary({api,state},signal);assert.strictEqual(second.books,first.books);assert.strictEqual(second.state,state);assert.strictEqual(second.preference,preference);assert.equal(api.selection.diagnostics().tested,4096);assert.equal(api.selection.diagnostics().hits,1);
assert.deepEqual(second.books,filterLocalCatalog(rows,new URLSearchParams(),state,preference));assert(!second.books.some(b=>b.id===id(3)||b.id===id(5)||b.id===id(11)));
const mixed=buildUnifiedIndex(second.books,[{kind:'opfs',token:token(5000),name:'External.txt'}],{profiles:[],recent:[]},unifiedHistory({}, {},state));assert(!mixed.some(r=>'metadata' in r));
assert.equal(searchUnifiedIndex(mixed,'my tag',{browse:true}).rows[0].id,id(2));assert.equal(searchUnifiedIndex(mixed,'author genre 2',{browse:true}).rows.some(r=>r.id===id(2)),true);
assert.equal(searchUnifiedIndex(mixed,'',{browse:true,scope:'favorites',kind:'ordinary'}).total,2);assert.equal(searchUnifiedIndex(mixed,'',{browse:true,scope:'recent'}).rows[0].id,id(1));
// Native URL search remains contiguous and cannot activate projection mode.
const native=localCatalogQuery(new URLSearchParams({q:'author novel',standaloneProjection:'true'}),state);assert(!native.matches(rows[1]));
const projected=localCatalogQuery(new URLSearchParams({q:'author novel'}),{}, {standaloneProjection:true});assert(projected.matches(mixed.find(r=>r.id===id(1))));
const cancelled=new AbortController();cancelled.abort();await assert.rejects(selectUnifiedOrdinary({api},cancelled.signal),{name:'AbortError'});assert.equal(reads,2);
let release;const slow={select:()=>new Promise(r=>release=r)};const controller=new AbortController(),pending=selectUnifiedOrdinary({api:slow},controller.signal);controller.abort();release(first);await assert.rejects(pending,{name:'AbortError'});
console.log(JSON.stringify({pass:'standalone-stage61-shared-catalog',nativeRows:rows.length,visible:second.books.length,nativeSelectionReused:true,nativeRowRetests:0,customTagsSearch:true,projectionScope:true,legacyUrlSemantics:true,abortBeforeAndAfter:true,storage:'fixture',browser:false}));
