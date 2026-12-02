#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  getLibraryShelfPreviousLoadDistance,
  restoreShelfScrollView,
  LIBRARY_SHELF_BIDIRECTIONAL_AUTOLOAD_PASS,
  LIBRARY_SHELF_APPEND_PRUNE_ANCHOR_PASS,
  loadLibraryShelfPageRuntime
} from '../../public/scripts/rebuild/features/library-shelf-runtime.mjs';

const runtime = fs.readFileSync('public/scripts/rebuild/features/library-shelf-runtime.mjs', 'utf8') + '\n' + fs.readFileSync('public/scripts/rebuild/features/library-shelf-render-runtime.mjs', 'utf8') + '\n' + fs.readFileSync('public/scripts/rebuild/features/library-shelf-controls.mjs', 'utf8');
assert.equal(LIBRARY_SHELF_BIDIRECTIONAL_AUTOLOAD_PASS, 'v796-library-shelf-bidirectional-autoload-pass');
assert.equal(LIBRARY_SHELF_APPEND_PRUNE_ANCHOR_PASS, 'v796-library-shelf-append-prune-anchor-pass');

// Upward paging must use the actual previous-loader sentinel rather than only scrollTop.
const previousLoader = {
  offsetTop:0,
  offsetHeight:60,
  getBoundingClientRect:() => ({ top:-40, bottom:20 })
};
const previousBox = {
  scrollTop:4200,
  clientHeight:900,
  querySelector:selector => selector === '.library-shelf-previous-loader' ? previousLoader : null,
  getBoundingClientRect:() => ({ top:0, bottom:900 })
};
assert.equal(getLibraryShelfPreviousLoadDistance(previousBox), 0, 'visible previous sentinel must trigger even when raw scrollTop is large');

// A prepend must prefer the visible anchor even if the old window was also near-bottom.
// Otherwise a short/bounded window can jump to the bottom and hide newly prepended rows.
let scrollTop = 20;
const anchor = { dataset:{ novelId:'anchor' }, getBoundingClientRect:() => ({ top:220, bottom:320 }) };
const restoreBox = {
  clientHeight:600,
  scrollHeight:1800,
  get scrollTop(){ return scrollTop; },
  set scrollTop(value){ scrollTop = Number(value) || 0; },
  getBoundingClientRect:() => ({ top:0, bottom:600 }),
  querySelectorAll:() => [anchor]
};
const restored = restoreShelfScrollView(restoreBox, {
  anchorId:'anchor',
  anchorOffset:20,
  scrollTop:20,
  bottomDistance:0,
  nearBottom:true
}, { preferAnchor:true });
assert.equal(restored, true);
assert.equal(scrollTop, 220, 'prepend must restore the visible anchor, not snap to bottom distance');



// State-level regression around the exact post-budget region visible in the report:
// 576 loaded with a 480-card DOM window. Downward append must advance to 624 while
// pruning only the oldest 48; upward prepend must rewind the same window symmetrically.
const total = 900;
const catalog = Array.from({ length:total }, (_, index) => ({ id:`n${index}`, title:`Novel ${index}`, fileName:`n${index}.txt`, isMultiFile:false }));
const encode = offset => Buffer.from(JSON.stringify({ pass:'v566-library-shelf-cursor-pass', offset }), 'utf8').toString('base64url');
const decode = cursor => cursor ? Number(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')).offset) || 0 : 0;
const windowItems = catalog.slice(96, 576);
const state = {
  libraryShelfScope:'all', libraryShelfSort:'title', libraryFilter:'', libraryShelfFilters:{},
  libraryShelfItems:windowItems.map(item => ({ ...item })), novelById:new Map(windowItems.map(item => [item.id,{ ...item }])),
  libraryShelfNextCursor:encode(576), libraryShelfLoading:false, libraryShelfLoadedCount:576, libraryShelfDroppedCount:96,
  libraryShelfTotal:total, libraryShelfCounts:{ all:total, favorites:0, recent:0 }, libraryShelfDomLimit:480,
  libraryFullCatalogLoaded:false, favorites:new Set(), recents:[], current:null, progress:{}
};
const fakeBox = {
  clientHeight:600, scrollHeight:6000, scrollTop:5200, dataset:{}, classList:{ remove(){} },
  querySelector(){ return null; }, querySelectorAll(){ return []; }, getBoundingClientRect(){ return { top:0, bottom:600 }; }
};
const calls = [];
const app = { state, els:{ novelList:fakeBox }, api:{ async novelShelf(query){
  calls.push({ ...query });
  const offset = Number.isFinite(Number(query.offset)) && Number(query.offset) >= 0 ? Math.floor(Number(query.offset)) : decode(query.cursor || '');
  const limit = Math.max(1, Number(query.limit) || 48);
  const items = catalog.slice(offset, offset + limit);
  return { items, total, offset, nextCursor:offset + items.length < total ? encode(offset + items.length) : '', counts:{ all:total, favorites:0, recent:0 }, focus:{ requested:'', found:false, index:-1, offset } };
} } };
const deps = { syncLibraryChrome(){}, renderLibrary(){}, toast(){ throw new Error('unexpected toast'); } };
const appended = await loadLibraryShelfPageRuntime(app, { reset:false, source:'v796-down' }, deps);
assert.equal(appended.loaded, true);
assert.equal(state.libraryShelfDroppedCount, 144);
assert.equal(state.libraryShelfLoadedCount, 624);
assert.equal(state.libraryShelfItems.length, 480);
assert.equal(state.libraryShelfItems[0].id, 'n144');
assert.equal(state.libraryShelfItems.at(-1).id, 'n623');
assert.equal(decode(state.libraryShelfNextCursor), 624);
const prepended = await loadLibraryShelfPageRuntime(app, { reset:false, prepend:true, source:'v796-up' }, deps);
assert.equal(prepended.loaded, true);
assert.equal(state.libraryShelfDroppedCount, 96);
assert.equal(state.libraryShelfLoadedCount, 576);
assert.equal(state.libraryShelfItems.length, 480);
assert.equal(state.libraryShelfItems[0].id, 'n96');
assert.equal(state.libraryShelfItems.at(-1).id, 'n575');
assert.equal(decode(state.libraryShelfNextCursor), 576);

// Fail closed on the v795 bottom-prune bug: do not preserve an arbitrary offscreen
// card at index prunedCount. Capture the visible viewport before pruning instead.
assert(runtime.includes('const pruneScrollView = prunedCount > 0 ? captureShelfScrollView(box) : null;'), 'append prune must capture the visible shelf anchor');
assert(runtime.includes('restoreShelfScrollView(box, pruneScrollView, { preferAnchor:true });'), 'append prune must restore the visible anchor after DOM mutation');
assert(!runtime.includes('existingCards[Math.min(prunedCount'), 'offscreen prune-count anchor must not return');

// Scroll itself must advance paging activity so scrollbar drag/inertial/accessibility
// scrolling can request more than the first bounded chain in either direction.
assert(runtime.includes("on(app.els.novelList, 'scroll', () => {"), 'scroll listener missing');
assert(runtime.includes('Math.abs(nextTop - libraryShelfLastObservedScrollTop) > 0.5'), 'real scroll movement gate missing');
assert(runtime.includes('markAutoLoadUserActivity();\n    }\n    scheduleShelfScrollWork();'), 'scroll movement must mark paging activity before evaluating boundaries');
assert(runtime.includes('libraryShelfLastObservedScrollTop = top;'), 'rendered position must synchronize to suppress programmatic restore echoes');

// Both directions must remain wired to the shared scheduler and explicit prepend/append contracts.
assert(runtime.includes("prepend:true, source:`auto-previous-${source}`"), 'upward autoload prepend contract missing');
assert(runtime.includes("source:`auto-next-${source}`"), 'downward autoload append contract missing');
assert(runtime.includes('getLibraryShelfPreviousLoadDistance(box)'), 'upward sentinel distance not consumed');
assert(runtime.includes('getLibraryShelfNextLoadDistance(box)'), 'downward sentinel distance not consumed');
assert(runtime.includes("options.source === 'shelf-load-previous-complete'"), 'prepend render must request anchor-first restoration');

console.log(JSON.stringify({
  pass:'v796-library-shelf-bidirectional-paging-pass',
  downwardAppendPruneAnchor:true,
  upwardPrependAnchor:true,
  scrollActivity:true,
  previousSentinel:true
}));
