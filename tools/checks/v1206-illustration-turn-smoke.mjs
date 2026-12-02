import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fixture} from '../test-fixtures/reader-page-dom.mjs';
import {createReaderPageController} from '../../public/scripts/rebuild/features/reader/paged-mode.mjs';
import {deferPassiveSpreadAnchor} from '../../public/scripts/rebuild/features/reader/spread-anchor-ownership.mjs';
import {saveProgress} from '../../public/scripts/rebuild/features/reader/progress.mjs';
let stageChecks=0;
const f=fixture(820,500,{length:30000,pageCount:2,createController:(app,options)=>createReaderPageController(app,{...options,prepareFrame:()=>{if(f.controller.isStagingSpreadPosition()){assert(f.controller.ownsActiveSpreadPosition());assert(deferPassiveSpreadAnchor(app,null,{notify:false}));stageChecks++;}}})});
f.app.readerPages=f.controller;
assert(!f.controller.ownsCommittedSpreadPosition());assert(!f.controller.ownsActiveSpreadPosition());
assert(await f.settle(f.controller.turn(1,'fixture')));assert(stageChecks>0);assert(!f.controller.ownsActiveSpreadPosition());assert(!f.controller.isStagingSpreadPosition());
let records=f.controller.getContentCursorDiagnostics().recentSpreadTurns;assert.equal(records.length,1);assert.equal(records[0].reason,'committed');assert(records[0].ok);assert(records[0].before);assert(records[0].observed);
assert(await f.settle(f.controller.turn(-1,'fixture')));assert.equal(f.controller.getContentCursorDiagnostics().recentSpreadTurns.length,2);f.controller.dispose();
assert.equal((await saveProgress({readerPages:{isStagingSpreadPosition:()=>true},state:{}})).reason,'spread-turn-staging');
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){const dir='public/scripts/rebuild/bundles';assert(fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).some(x=>fs.readFileSync(`${dir}/${x}`,'utf8').includes('spread-turn-v1206')),'v1206 runtime not compiled');}
console.log(JSON.stringify({pass:'v1206-illustration-turn-smoke',firstTurnOwnership:true,stageChecks,saveBlocked:true,history:true}));
