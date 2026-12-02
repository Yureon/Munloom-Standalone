import assert from 'node:assert/strict';
import {normalizeAtomicPageCursor} from '../../public/scripts/rebuild/features/reader/paged-spread-cursor-transaction.mjs';
let tests=0;
const figure={dataset:{illustrationId:'img7',fileChar:'41228'},getBoundingClientRect:()=>({top:760,bottom:1370,height:610})};
const row={dataset:{virtualId:'row9'},querySelectorAll:()=>[figure]};
const content={querySelectorAll:()=>[row]};
const reader={getBoundingClientRect:()=>({top:0})};
const partial={kind:'illustration',phase:1,fileChar:41228,imageOrder:0,illustrationId:'img7',rowId:'row9'};
const before=normalizeAtomicPageCursor(content,reader,partial,0,0,980);
assert.equal(before.kind,'illustration-before');assert.equal(before.phase,0);tests++;
// Right leaf begins at 980: the image is still crossing it; this case must
// stay unresolved, rather than pretending to consume or skip the illustration.
assert.equal(normalizeAtomicPageCursor(content,reader,partial,980,0,1960).kind,'illustration-after');tests++;
// A taller image that begins at the current leaf top cannot be silently skipped.
figure.getBoundingClientRect=()=>({top:980,bottom:2200,height:1220});
assert.equal(normalizeAtomicPageCursor(content,reader,partial,980,0,1960),null);tests++;
figure.getBoundingClientRect=()=>({top:1200,bottom:1600,height:400});
assert.equal(normalizeAtomicPageCursor(content,reader,partial,980,0,1960).phase,0);tests++;
console.log(JSON.stringify({pass:'v1052-partial-illustration-source-edge',tests}));
