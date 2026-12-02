import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {chapterEdgeEvidence,chapterEdgeCoverage,CHAPTER_GAP_RECOVERY_PASS} from '../../public/scripts/rebuild/features/reader/chapter-pagination-budget.mjs';
import {isReaderRequestCurrent,resolveReaderChunkLoadJoin} from '../../public/scripts/rebuild/features/reader/request-guards.mjs';
const scope={first:1,last:10000000},rows=[1,3,5,10000000].map(chunk=>({id:`${chunk}:b:0`,type:'body',chunk,fileCharStart:chunk*100,fileCharEnd:chunk*100+99,globalBlockEstimated:false}));
const state={rows,rowIndexById:new Map(rows.map((r,i)=>[r.id,i]))},loaded=new Map(rows.map(r=>[r.chunk,{}]));
const cursor=i=>({rowId:rows[i].id,fileChar:rows[i].fileCharStart,phase:0,kind:'row-start'});
assert.deepEqual(chapterEdgeEvidence(scope,state,loaded,cursor(0),cursor(2)),{coverage:'gap',missing:2});assert.deepEqual(chapterEdgeEvidence(scope,state,loaded,cursor(2),cursor(0)),{coverage:'gap',missing:4});
loaded.set(2,{});assert.deepEqual(chapterEdgeEvidence(scope,state,loaded,cursor(0),cursor(2)),{coverage:'gap',missing:4});loaded.set(4,{});assert.equal(chapterEdgeCoverage(scope,state,loaded,cursor(0),cursor(2)),'verified');assert.equal(chapterEdgeCoverage(scope,state,loaded,cursor(2),cursor(0)),'unknown');
let checks=0;assert.equal(chapterEdgeEvidence(scope,state,{has(i){checks++;return loaded.has(i);}},cursor(0),cursor(3)).missing,6);assert.equal(checks,6);
assert.equal(chapterEdgeEvidence(scope,state,loaded,{...cursor(0),fileChar:null},cursor(2)).coverage,'unknown');state.rowIndexById.set(rows[2].id,0);assert.equal(chapterEdgeEvidence(scope,state,loaded,cursor(0),cursor(2)).coverage,'unknown');
// Execute the actual load path with a controllable response and cancellation.
const reader=fs.readFileSync('public/scripts/rebuild/features/reader.mjs','utf8');const loadSource=reader.slice(reader.indexOf('async function loadChunk('),reader.indexOf('\nasync function ensureBlockManifest('));
async function loadCase(mode,direction=1){
 const current={novel:{id:'fixture'},chapterView:{id:'chapter'},totalChunks:3};const app={state:{current,readerSessionId:1,loadedChunks:new Map([[1,{}],[3,{}]]),loadingChunks:new Set(),scrollSideEffects:{scheduleExtend(){}}}};
 let valid=true,loads=0,commits=0,reports=0;
 const load=vm.runInNewContext(loadSource+'\nloadChunk',{Number,Map,chapterViewChunks:()=>({first:1,last:3}),chunkKey:()=> 'book:2',snapshotVirtualScroll:()=>({}),setChunkLoading(){},loadChunkPayload:async()=>{loads++;if(mode==='cancel')valid=false;if(mode==='session')app.state.readerSessionId++;if(mode==='error'){valid=false;throw Error('cancelled');}return {currentChunk:2};},isReaderRequestCurrent,resolveReaderChunkLoadJoin,commitLoadedChunk:async()=>{commits++;app.state.loadedChunks.set(2,{chunk:2});return {chunk:2};},resetVirtualDocument(){},reportChunkLoadFailure:()=>{reports++;return false;}});
 if(mode==='pre-cancel')valid=false;
 const result=await load(app,2,direction<0?'prepend':'append',{source:'page-gap-recovery',canCommit:()=>valid});
 assert.equal(app.state.loadingChunks.size,0);assert.equal(commits,mode==='success'?1:0);assert.equal(app.state.loadedChunks.has(2),mode==='success');assert.equal(reports,0);assert.equal(loads,mode==='pre-cancel'?0:1);assert.equal(!!result,mode==='success');
}
for(const direction of [1,-1])for(const mode of ['success','cancel','session','error','pre-cancel'])await loadCase(mode,direction);
const commitSource=fs.readFileSync('public/scripts/rebuild/features/reader/load-chunk-side-effects.mjs','utf8');const source=commitSource.slice(commitSource.indexOf('export async function commitLoadedChunk'),commitSource.indexOf('\nasync function yieldBeforeVirtualRebuild')).replace('export ','');
let rebuilds=0,publishes=0,yields=0;const commit=vm.runInNewContext(source+'\ncommitLoadedChunk',{chapterViewChunks:()=>({first:1,last:3}),recordBufferAppendCurrentChunkRetain(){},setToolbarTitle(){},splitContentBlocks:()=>[],registerChunkBlocks(){},limitChunkTextCache(){},writeChunkPayloadToCache:async()=>{},yieldBeforeVirtualRebuild:async()=>{yields++;},nowForCommitDiagnostics:()=>0,rebuildVirtualRows:()=>rebuilds++,recordChunkCommitBudget(){},updateNav:()=>publishes++,updateProgressFromViewport:()=>publishes++});
const current={novel:{id:'fixture'},chapterView:{id:'chapter'},chunk:1,totalChunks:3,contentHash:'hash'},app={state:{current,loadedChunks:new Map([[1,{}],[3,{}]]),chunkTextCache:new Map()}};const data={currentChunk:2,totalChunks:3,content:'middle',contentHash:'hash'};
assert.equal(await commit(app,{current,targetChunk:2,data,mode:'append',options:{canCommit:()=>false}}),null);
for(const wrong of [{currentChunk:3},{currentChunk:undefined},{totalChunks:4},{contentHash:'changed'},{contentHash:undefined}])assert.equal(await commit(app,{current,targetChunk:2,data:{...data,...wrong},mode:'append',options:{canCommit:()=>true}}),null);assert.equal(app.state.loadedChunks.size,2);assert.equal(current.totalChunks,3);assert.equal(current.contentHash,'hash');
assert(await commit(app,{current,targetChunk:2,data,mode:'append',options:{canCommit:()=>true}}));assert.equal(app.state.loadedChunks.get(2).content,'middle');assert.equal(current.chunk,1);assert.equal(rebuilds,1);assert.equal(yields,0);assert.equal(publishes,0);
console.log(JSON.stringify({pass:CHAPTER_GAP_RECOVERY_PASS,directionalGap:true,multipleMissing:true,hugeRangeChecks:checks,unknownRejected:true,guardedLoaderCases:10,wrongChunkRejected:true,wrongCountAndHashRejected:true,commitWithoutYield:true,stagingProgressNotPublished:true}));
