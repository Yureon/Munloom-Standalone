import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chapterEdgeEvidence,stampPageBoundary,pageBoundaryRecoveryEvidence,createVisitedPageBoundaries,PAGE_BOUNDARY_RECOVERY_PASS} from '../../public/scripts/rebuild/features/reader/chapter-pagination-budget.mjs';
import {deferPassiveSpreadAnchor} from '../../public/scripts/rebuild/features/reader/spread-anchor-ownership.mjs';
import {pruneChunkWindow} from '../../public/scripts/rebuild/features/reader/chunk-window.mjs';
import {ensureVirtualState} from '../../public/scripts/rebuild/features/reader/virtual-layout.mjs';
const scope={current:{},session:1,chapter:{},hash:'hash',layout:'layout',origin:0,first:1,last:1000};
const row=chunk=>({id:`${chunk}:b:0`,type:'body',chunk,fileCharStart:(chunk-1)*100,fileCharEnd:chunk*100-1,globalBlockEstimated:false});
const cursor=chunk=>({rowId:row(chunk).id,fileChar:row(chunk).fileCharStart,kind:'row-start',phase:0});
const stateFor=chunks=>{const rows=chunks.map(row);return{rows,rowIndexById:new Map(rows.map((r,i)=>[r.id,i]))};};
const loadedFor=chunks=>new Map(chunks.map(n=>[n,{}]));
const state=stateFor([1,2,3,4,5]);const start=stampPageBoundary(scope,state,cursor(1)),end=stampPageBoundary(scope,state,cursor(5));
assert.equal(start.sourceChunk,1);assert.equal(end.sourceChunk,5);
assert.equal(stampPageBoundary({...scope,hash:''},state,cursor(1)),null);assert.equal(stampPageBoundary(scope,state,{...cursor(1),fileChar:10000}),null);assert.equal(stampPageBoundary(scope,state,{...cursor(1),kind:'illustration'}),null);
const ledger=createVisitedPageBoundaries();ledger.ensure(scope);assert(ledger.record(start,end));assert.equal(ledger.next(start).sourceChunk,5);assert.equal(ledger.previous(end).sourceChunk,1);
let loaded=loadedFor([1,3,4]),pruned=stateFor([1,3,4]);
assert.equal(chapterEdgeEvidence(scope,pruned,loaded,start,end).coverage,'unknown');
assert.deepEqual(pageBoundaryRecoveryEvidence(scope,pruned,loaded,start,ledger.next(start)),{coverage:'gap',missing:2});
assert.deepEqual(pageBoundaryRecoveryEvidence(scope,pruned,loaded,start,cursor(5)),{coverage:'unknown',missing:null});
loaded=loadedFor([3,5]);pruned=stateFor([3,5]);
assert.deepEqual(pageBoundaryRecoveryEvidence(scope,pruned,loaded,end,ledger.previous(end)),{coverage:'gap',missing:4});
loaded=loadedFor([4,5]);pruned=stateFor([4,5]);assert.equal(pageBoundaryRecoveryEvidence(scope,pruned,loaded,end,start).missing,3);
assert.equal(pageBoundaryRecoveryEvidence(scope,pruned,loaded,end,{...start,rowId:'8:b:0'}).coverage,'unknown');
loaded=loadedFor([1,2,3,4,5]);assert.equal(pageBoundaryRecoveryEvidence(scope,state,loaded,end,start).coverage,'verified');
// Reverse-observed boundaries are reload evidence, not replacements for a
// verified forward edge, and disappear on source/layout/episode changes.
assert.equal(ledger.record(start,stampPageBoundary(scope,state,cursor(3)),{reverse:true}),false);assert.equal(ledger.next(start).sourceChunk,5);
ledger.ensure({...scope,layout:'different'});assert.equal(ledger.count(),0);ledger.ensure(scope);
const full=stateFor(Array.from({length:140},(_,i)=>i+1));
for(let i=1;i<140;i++)assert(ledger.record(stampPageBoundary(scope,full,cursor(i)),stampPageBoundary(scope,full,cursor(i+1))));
assert.equal(ledger.count(),128);assert.equal(ledger.previous(cursor(2)),null);assert.equal(ledger.previous(cursor(140)).sourceChunk,139);
ledger.invalidateFrom(cursor(140).fileChar);assert.equal(ledger.previous(cursor(140)),null);assert.equal(ledger.count(),127);ledger.ensure({...scope,hash:'new'});assert.equal(ledger.count(),0);
// An active single-page repair owns only the staged transaction; ordinary
// one-page and scroll viewport behavior retains the old guard.
let active=true;const app={state:{current:{novel:{}},prefs:{readerReadingMode:'paged',readerPageCount:1},loadedChunks:loadedFor(Array.from({length:19},(_,i)=>i+1))},els:{},readerPages:{ownsActiveSpreadPosition:()=>active}};
assert(deferPassiveSpreadAnchor(app,null,{notify:false}));pruneChunkWindow(app);assert.equal(app.state.loadedChunks.size,19);assert.equal(ensureVirtualState(app).pagePruneDeferred,true);
active=false;assert.equal(deferPassiveSpreadAnchor(app,null,{notify:false}),false);app.state.prefs.readerReadingMode='scroll';active=true;assert.equal(deferPassiveSpreadAnchor(app,null,{notify:false}),false);
const reader=fs.readFileSync('public/scripts/rebuild/features/reader.mjs','utf8');assert(reader.includes("direction<0?'prepend':'append'"));assert(reader.includes("schedulePruneChunkWindow(app,{source:'page-recovery-finished'})"));
console.log(JSON.stringify({pass:PAGE_BOUNDARY_RECOVERY_PASS,evictedForward:true,evictedReverse:true,multipleGapOrder:true,unverifiedTargetRejected:true,sourceRevisionScope:true,layoutScope:true,retainedBoundaries:128,reverseEvidenceNotCanonical:true,partialImageBoundaryRejected:true,activePruneDeferred:true,singlePageStaging:true}));
