import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {resolveReaderPageBoundary}=await load('scripts/rebuild/features/reader/paged-page-geometry.mjs');
const {measureTextSpread,validTextBoundary}=await load('provisional-layout.mjs');
// Canonical geometry defers a line crossing the bottom as a whole.
const edge=resolveReaderPageBoundary([{top:0,bottom:19},{top:20,bottom:39},{top:40,bottom:59}],50);
assert.equal(edge.next,40);assert.equal(edge.clip,10);
// The measured adapter cannot publish invalid/non-advancing/split edges.
const text='a😀b\n';for(const leaf of [{start:1,end:3},{start:0,end:2},{start:0,end:0},{start:0,end:6},null])assert.equal(measureTextSpread(text,0,1,()=>true,text.length,()=>leaf),null);
let calls=[];const spread=measureTextSpread(text,0,2,()=>{throw Error('legacy fit called');},text.length,(_text,start,end,i)=>{calls.push([start,end,i]);return {start,end:i===0?3:end};});
assert.deepEqual(calls,[[0,5,0],[3,5,1]]);assert.equal(spread.end,text.length);assert(spread.leaves.every(l=>validTextBoundary(text,l.start)&&validTextBoundary(text,l.end)));assert.equal(spread.leaves.map(l=>text.slice(l.start,l.end)).join(''),text);
const source=fs.readFileSync(path.join(root,'provisional-layout.mjs'),'utf8');assert(source.includes('import {resolveReaderPageBoundary}')&&source.includes('resolveReaderPageBoundary(boxes,cap)')&&source.includes('measureTextSpread(page.text,start,n,fits,limit,canonicalForwardLeaf)'));
console.log(JSON.stringify({pass:'standalone-stage44-shared-canonical-line-geometry',crossingLineDeferred:true,invalidAdapterEdgesRejected:true,lossless:true,browser:false}));
