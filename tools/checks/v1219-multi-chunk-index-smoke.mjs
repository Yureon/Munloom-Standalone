import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {chapterScanBudget,chapterScanRangeAllowed,chapterEdgeCoverage,CHAPTER_SCAN_MAX_CHARS,CHAPTER_SCAN_MAX_CHUNKS} from '../../public/scripts/rebuild/features/reader/chapter-pagination-budget.mjs';
import {createChapterSpreadIndex,CHAPTER_MULTI_CHUNK_PASS,CHAPTER_SPREAD_LIMIT} from '../../public/scripts/rebuild/features/reader/chapter-spread-index.mjs';
const range={first:2,last:9},meta=new Map(Array.from({length:8},(_,i)=>[i+2,{exact:true,charStart:i*40000,charEnd:(i+1)*40000}]));
const loaded=new Map([[9,{content:'a'.repeat(40000)}]]);
assert.equal(CHAPTER_SCAN_MAX_CHUNKS,8);assert.equal(CHAPTER_SCAN_MAX_CHARS,320000);
assert.deepEqual(chapterScanBudget(range,loaded,meta),{ok:true,chars:320000,missing:7});
assert.equal(chapterScanRangeAllowed({first:2,last:10}),false);assert.equal(chapterScanBudget(range,loaded).reason,'source size unknown');
assert.equal(chapterScanBudget(range,new Map([[9,{content:'a'.repeat(40001)}]]),meta).reason,'character limit');
const rows=Array.from({length:8},(_,i)=>({id:'r'+i,type:'body',chunk:i+2,fileCharStart:i*40000,fileCharEnd:(i+1)*40000,globalBlockEstimated:false}));const state={rows,rowIndexById:new Map(rows.map((r,i)=>[r.id,i]))};
const cursor=i=>({fileChar:i*40000,phase:0,rowId:'r'+i,kind:'text-glyph'});
const full=new Map(rows.map(r=>[r.chunk,{content:''}]));assert.equal(chapterEdgeCoverage(range,state,full,cursor(0),cursor(7)),'verified');
full.delete(5);assert.equal(chapterEdgeCoverage(range,state,full,cursor(0),cursor(7)),'gap');assert.equal(chapterEdgeCoverage(range,state,full,cursor(0),cursor(1)),'verified');
state.rowIndexById.set('r7',0);assert.equal(chapterEdgeCoverage(range,state,full,cursor(0),cursor(7)),'unknown');
state.rowIndexById.set('r7',7);assert.equal(chapterEdgeCoverage(range,state,full,cursor(7),cursor(0)),'unknown');
const index=createChapterSpreadIndex(),scope={...range,current:{},session:1,chapter:{},layout:'test',origin:0};index.ensure(scope);assert(index.seed(cursor(0)));for(let i=1;i<8;i++){if(i===3)full.set(5,{content:''});assert.equal(chapterEdgeCoverage(scope,state,full,cursor(i-1),cursor(i)),'verified');assert(index.record(cursor(i-1),cursor(i)));}assert(index.finish(cursor(7)));assert.equal(index.previous(cursor(7)).fileChar,240000);assert.equal(index.diagnostics().multiChunkPass,CHAPTER_MULTI_CHUNK_PASS);assert.equal(CHAPTER_SPREAD_LIMIT,512);
// Execute the actual explicit end preparation function with an injected loader.
const source=fs.readFileSync('public/scripts/rebuild/features/reader.mjs','utf8'),start=source.indexOf('async function prepareChapterEndPagination('),end=source.indexOf('\nasync function reloadCurrent',start);
async function prep({oversize=false,cancel=false,tooMany=false,changedRange=false}={}){
 const current={novel:{id:'x'},chapterView:{},totalChunks:tooMany?10:9};let r={first:2,last:current.totalChunks},calls=[];const coords=new Map(meta);if(oversize)coords.set(2,{exact:true,charStart:0,charEnd:40001});
 const app={state:{current,readerSessionId:1,readerPositionInputVersion:1,loadedChunks:new Map([[r.last,{content:'a'.repeat(40000)}]]),readerCoordinates:{manifestByChunk:coords}}};
 const f=vm.runInNewContext(source.slice(start,end)+'\nprepareChapterEndPagination',{AbortController,setTimeout,clearTimeout,toast(){},isReaderPaged:()=>true,readerControlPrefs:()=>({readerPageCount:2}),chapterViewChunks:()=>r,isReaderRequestCurrent:()=>true,chapterScanRangeAllowed,chapterScanBudget,CHAPTER_SCAN_MAX_CHARS,ensureBlockManifest:async()=>{if(changedRange)r={...r,last:10};return{};},rebuildVirtualRows(){},loadChunk:async(a,c)=>{calls.push(c);const entry={content:'a'.repeat(40000)};a.state.loadedChunks.set(c,entry);if(cancel)a.state.readerPositionInputVersion++;return entry;}});
 return {ok:await f(app),calls};
}
assert.deepEqual(await prep(),{ok:true,calls:[8,7,6,5,4,3,2]});assert.deepEqual(await prep({oversize:true}),{ok:false,calls:[]});assert.deepEqual(await prep({tooMany:true}),{ok:false,calls:[]});assert.deepEqual(await prep({changedRange:true}),{ok:false,calls:[]});assert.deepEqual(await prep({cancel:true}),{ok:false,calls:[8]});
console.log(JSON.stringify({pass:CHAPTER_MULTI_CHUNK_PASS,chunks:8,chars:320000,overBudgetRejected:true,unknownSizeRejected:true,sourceGapRejected:true,staleRowRejected:true,reverseLookup:true,preflightLoads:7,cancelledAfterOne:true,changedRangeRejected:true}));
