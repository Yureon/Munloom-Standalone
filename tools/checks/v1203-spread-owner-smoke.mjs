import assert from 'node:assert/strict';
import fs from 'node:fs';
import {deferPassiveSpreadAnchor} from '../../public/scripts/rebuild/features/reader/spread-anchor-ownership.mjs';
import {restoreVirtualViewportAnchor,ensureVirtualState} from '../../public/scripts/rebuild/features/reader/virtual-layout.mjs';
import {fixture} from '../test-fixtures/reader-page-dom.mjs';
const f=fixture(820,500,{length:24000,pageCount:2});
f.app.readerPages=f.controller;
assert(!deferPassiveSpreadAnchor(f.app));
assert(await f.settle(f.controller.turn(1,'fixture')));
assert(f.controller.ownsCommittedSpreadPosition());
const before=f.reader.scrollTop;
assert(deferPassiveSpreadAnchor(f.app,null,{notify:false}));
const v=ensureVirtualState(f.app);
// Real public virtual viewport restore: the prune fallback must not move
// the source cursor even if the old row is no longer present.
const result=restoreVirtualViewportAnchor(f.app,null,{source:'chunk-window-prune',fallbackDeltaPx:90});
assert.equal(result.reason,'committed spread owns position');assert.equal(f.reader.scrollTop,before);
f.frame();assert.equal(f.reader.scrollTop,before);
// Simulate browser scroll clamping / stale pixel correction after a render.
f.reader.scrollTop=before+95;f.controller.refresh();f.frame();assert.equal(f.reader.scrollTop,before);
assert(f.controller.ownsCommittedSpreadPosition());
v.pendingScrollTarget={chunk:1};assert(!deferPassiveSpreadAnchor(f.app,v));v.pendingScrollTarget=null;
v.pendingSliderMeasureTarget={chunk:1};assert(!deferPassiveSpreadAnchor(f.app,v));v.pendingSliderMeasureTarget=null;
let endChecks=0;f.app.state.readerPositionAnchorOwner={kind:'chapter-end',isInScope:()=>true,recheck(){endChecks++}};
assert(deferPassiveSpreadAnchor(f.app));assert.equal(endChecks,1);f.app.state.readerPositionAnchorOwner=null;
f.controller.cancel();assert(!deferPassiveSpreadAnchor(f.app));f.reader.scrollTop=0;f.controller.refresh();f.frame();assert.equal(f.reader.scrollTop,0);
f.app.state.prefs.readerPageCount=1;assert(!deferPassiveSpreadAnchor(f.app));f.controller.dispose();
const bridge=fs.readFileSync('public/scripts/rebuild/features/reader/paged-mode-bridge.mjs','utf8');assert(bridge.includes('controller?.ownsCommittedSpreadPosition()===true'));
const layout=fs.readFileSync('public/scripts/rebuild/features/reader/virtual-layout.mjs','utf8');assert(layout.includes('!spreadOwns && !episodeBottomAnchor')&&layout.includes('mode === \'prepend\' && prev && !spreadOwns'));
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const dir='public/scripts/rebuild/bundles',chunks=fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).map(x=>fs.readFileSync(`${dir}/${x}`,'utf8'));
 assert(chunks.some(x=>x.includes('committed spread owns position')),'new anchor policy missing from bundle');
}
console.log(JSON.stringify({pass:'v1203-spread-owner',actualVirtualRestore:true,clampedTopRebased:true,explicitTargetsPriority:true,scopeCancellation:true,endOwnerPriority:true}));
