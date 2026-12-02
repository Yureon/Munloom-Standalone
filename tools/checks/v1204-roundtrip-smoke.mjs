import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fixture} from '../test-fixtures/reader-page-dom.mjs';
import {capSpreadToVisitedEdge} from '../../public/scripts/rebuild/features/reader/paged-spread-cursor-transaction.mjs';
import {capturePageContentCursor,resolvePageContentCursorScrollTop} from '../../public/scripts/rebuild/features/reader/paged-content-cursor.mjs';
import {createReaderPageController} from '../../public/scripts/rebuild/features/reader/paged-mode.mjs';
import {cancelReaderPositionCorrections} from '../../public/scripts/rebuild/features/reader/page-intent.mjs';
// Real controller, deterministic glyph fixture. Separate browser fixtures use
// actual DOM and exercise explicit chapter end + reverse + forward.
const f=fixture(820,500,{length:30000,pageCount:2});
const move=async(dir)=>{const p=f.controller.turn(dir,'page-button');for(let i=0;i<90;i++){await Promise.resolve();f.frame();}return p;};
assert(await move(1));assert(await move(1));
const end=f.reader.scrollTop;
assert(await move(-1));const previous=f.reader.scrollTop;assert(previous<end);
assert(await move(1));assert.equal(f.reader.scrollTop,end);
const {reader,content}=f.app.els;const inset=parseFloat(f.properties.get('--reader-page-inset-top'))||0;
const plan=f.controller.getContentCursorDiagnostics().spread;assert(plan.ok);
// Choose the first complete glyph line after the second leaf's start.
const cap=capturePageContentCursor(content,reader,inset+plan.secondOffset+32);assert(cap);
const top=resolvePageContentCursorScrollTop(content,reader,cap,inset);assert(top<plan.nextTop);
const visit={from:plan.start,to:cap};
const result=capSpreadToVisitedEdge(plan,visit,content,reader,[],inset);assert.equal(result.end,cap);assert.equal(result.nextTop,top);
assert.equal(capSpreadToVisitedEdge(plan,{...visit,to:{...cap,kind:'illustration',phase:1}},content,reader,[],inset),plan);
assert.equal(capSpreadToVisitedEdge(plan,{...visit,from:{...plan.start,rowId:'other'}},content,reader,[],inset),plan);
const edge=top-reader.scrollTop+inset;
assert.equal(capSpreadToVisitedEdge(plan,visit,content,reader,[{top:edge-2,bottom:edge+2,kind:'image'}],inset),plan);
assert.equal(capSpreadToVisitedEdge(plan,{...visit,to:{...plan.end,fileChar:plan.end.fileChar+1}},content,reader,[],inset),plan);
assert.equal(capSpreadToVisitedEdge(plan,{...visit,to:plan.leftEnd},content,reader,[],inset),plan);
// Explicit page intent invalidates the old deferred virtual correction scope.
const version=f.app.state.readerPositionInputVersion||0;cancelReaderPositionCorrections(f.app);assert.equal(f.app.state.readerPositionInputVersion,version+1);
f.controller.dispose();
// Repeated scroll displacement during every preparation frame is NOT stable
// even when correction returns it to exactly the destination each time.
let jitter=false;
const g=fixture(820,500,{length:30000,pageCount:2,createController:(app,options)=>createReaderPageController(app,{...options,prepareFrame:()=>{if(jitter)app.els.reader.scrollTop+=12;}})});
const start=g.reader.scrollTop;jitter=true;const pending=g.controller.turn(1,'fixture');for(let i=0;i<90;i++){await Promise.resolve();g.frame();}
assert.equal(await pending,false);assert.equal(g.reader.scrollTop,start);assert.equal(g.controller.getContentCursorDiagnostics().lastTurnFailure?.reason,'layout-not-settled');g.controller.dispose();
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const chunks=fs.readdirSync('public/scripts/rebuild/bundles').filter(x=>x.endsWith('.mjs')).map(x=>fs.readFileSync('public/scripts/rebuild/bundles/'+x,'utf8'));
 // Exported function identifier may be renamed by esbuild. A dedicated
 // runtime diagnostic marker survives minification and is checked below.
 assert(chunks.some(x=>x.includes('visited-spread-edge-v1204')),'v1204 source change not compiled');
}
console.log(JSON.stringify({pass:'v1204-roundtrip-smoke',ordinaryRoundtrip:true,visitedBoundaryCap:true,noAtomicClip:true,scopeInvalidated:true,repeatedCorrectionRejected:true}));
