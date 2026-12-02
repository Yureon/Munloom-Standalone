import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fixture} from '../test-fixtures/reader-page-dom.mjs';
import {buildReaderAnchorRegressionReport} from '../../public/scripts/rebuild/features/reader/anchor-regression-report.mjs';
import {buildVirtualLayoutDiagnosticsSnapshot,buildVirtualLayoutDiagnosticsReportSurface,READER_DIAGNOSTICS_CONSISTENCY_PASS} from '../../public/scripts/rebuild/features/reader/virtual-layout-diagnostics.mjs';
import {getVirtualLayoutDiagnosticsExportContract} from '../../public/scripts/rebuild/features/reader/virtual-layout-diagnostics-export.mjs';
import {VIRTUAL_RENDER_WINDOW_POLICY,getVirtualOverscanPx} from '../../public/scripts/rebuild/features/reader/virtual-render-window.mjs';
import {READER_ANCHOR_TRACE_LIMIT,traceCapturedAnchor} from '../../public/scripts/rebuild/features/reader/virtual-anchor-trace.mjs';
import {resolveAnchorRowSnapshot} from '../../public/scripts/rebuild/features/reader/virtual-layout-anchor-utils.mjs';
import {buildReaderManualDiagnosticsHistorySummary} from '../../public/scripts/rebuild/features/reader/manual-diagnostics-snapshot.mjs';
import {ensureVirtualState,restoreVirtualViewportAnchor} from '../../public/scripts/rebuild/features/reader/virtual-layout.mjs';
const rows=Array.from({length:8000},(_,i)=>({id:`row-${i}`,type:i===0?'header':'body'}));
const index=new Map(rows.map((row,i)=>[row.id,i]));
let scans=0;rows.findIndex=function(...args){scans++;return Array.prototype.findIndex.apply(this,args);};
const v={rows,rowIndexById:index};
for(let i=0;i<100;i++)assert.equal(resolveAnchorRowSnapshot(v,{rowId:'row-7999',rowIndex:0}).rowIndex,7999);
assert.equal(scans,0);index.set('row-7999',0);assert.equal(resolveAnchorRowSnapshot(v,{rowId:'row-7999'}).rowIndex,7999);assert.equal(scans,1);
let normalizedReads=0;const trace=Array.from({length:32},(_,i)=>({seq:i+1,mode:'single-file',event:i<2?'restore':'capture',applied:i===0,reason:i===1?'ownership':'',suppressedBy:i===1?'spread-anchor-ownership':'',rowId:'row-7999',rowType:'body',capturedRowId:'row-0',capturedRowType:'header',get source(){normalizedReads++;return 'fixture';}}));
const diag=buildVirtualLayoutDiagnosticsSnapshot({app:{state:{current:{novel:{id:'test'}},prefs:{}}},v:{rows:[],anchorTrace:trace,anchorTraceStats:{pushed:40,dropped:8,maxEvents:32}},constants:{anchorTraceLimit:32}});
assert.equal(normalizedReads,32);assert.equal(diag.anchorTrace[0].rowType,'body');assert.equal(diag.anchorTrace[0].capturedRowType,'header');assert.equal(diag.anchorTraceSummary.count,16);assert.equal(diag.anchorTraceSummary.appliedCount,0);assert.equal(diag.anchorTraceSummary.retainedCount,32);assert.equal(diag.anchorTraceSummary.retainedAppliedCount,1);assert.equal(diag.anchorTraceSummary.retainedSuppressedCount,1);assert.equal(diag.anchorTraceStats.dropped,8);
const surface=buildVirtualLayoutDiagnosticsReportSurface(diag);assert(surface.exportShapeReport.valid);for(const [k,value] of Object.entries(surface.exportShapeReport.summary))assert.deepEqual(surface[k],value);
const contract=getVirtualLayoutDiagnosticsExportContract();for(const [key,value] of Object.entries(VIRTUAL_RENDER_WINDOW_POLICY))assert.equal(contract[key],value);assert.equal(contract.anchorTraceLimit,READER_ANCHOR_TRACE_LIMIT);assert.equal(getVirtualOverscanPx({}, {clientHeight:1000}),2600);assert.equal(getVirtualOverscanPx({}, {clientHeight:1000},{comic:true,lowMemory:true}),1700);
const history=buildReaderManualDiagnosticsHistorySummary({state:{readerManualDiagnosticsHistory:[{source:'__proto__',pcDragSmooth:true},{source:'constructor',searchJumpOk:false},{source:'__proto__',mobileScrollSmooth:true}]}});assert.equal(history.trendBundle,history.recoverySummary.trendBundle);assert.equal(history.trendBundle.bySource.__proto__,2);assert.equal(history.trendBundle.bySource.constructor,1);assert.equal(history.recent.at(-1).recordedAt,history.trendBundle.latestAt);
// The real page controller owns an active page move. An attempted passive
// restore must still return the identical result, without changing scrollTop.
let release;const pendingExtension=new Promise(r=>{release=r});const f=fixture(820,993,{pageCount:2,length:30000,extend:()=>pendingExtension});f.app.readerPages=f.controller;
const state=ensureVirtualState(f.app);const pending=f.controller.turn(1,'page-button');await Promise.resolve();assert(f.controller.ownsActiveSpreadPosition());
const anchor=traceCapturedAnchor(f.app,state,f.reader,'fixture-capture',{rowId:'row-1',rowIndex:0,offsetPx:0,anchorOffsetPx:36},{anchorType:'viewport'});
const top=f.reader.scrollTop;const result=restoreVirtualViewportAnchor(f.app,anchor,{source:'fixture-prune'});assert.deepEqual(result,{applied:false,reason:'committed spread owns position'});assert.equal(f.reader.scrollTop,top);const last=state.anchorTrace.at(-1);assert.equal(last.event,'restore');assert.equal(last.traceId,anchor.traceId);assert.equal(last.suppressedBy,'spread-anchor-ownership');
release();assert(await f.settle(pending));const report=buildReaderAnchorRegressionReport(f.app);assert.equal(report.virtualDiagnostics.diagnosticsConsistencyPass,READER_DIAGNOSTICS_CONSISTENCY_PASS);assert(report.anchorTrace.some(x=>x.suppressedBy==='spread-anchor-ownership'));assert(Object.hasOwn(report.progress.viewportAddress,'fileCharIndex'));assert.deepEqual(report.spreadNavigation,report.virtualDiagnostics.spreadNavigation);f.controller.dispose();
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){const dir='public/scripts/rebuild/bundles';assert(fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).some(x=>fs.readFileSync(`${dir}/${x}`,'utf8').includes(READER_DIAGNOSTICS_CONSISTENCY_PASS)));}
console.log(JSON.stringify({pass:READER_DIAGNOSTICS_CONSISTENCY_PASS,normalizedReads,retainedCount:32,summaryWindow:16,retainedApplied:1,retainedSuppressed:1,indexLookupScans:0,staleIndexFallback:true,ownershipReturnUnchanged:true,traceCorrelated:true,manualSourceKeys:true,policyParity:true,fileCharField:true}));
