import assert from 'node:assert/strict';
import { fixture } from '../test-fixtures/reader-page-dom.mjs';
const f=fixture(390,844,{length:30000,pageCount:2});
const row=f.app.els.content.querySelectorAll('.reader-vrow')[0];
row.dataset.fileCharExact='0';
const move=async()=>{
 const task=f.controller.turn(1,'test');
 for(let i=0;i<15;i++){await Promise.resolve();f.frame();}
 return task;
};
assert.equal(await move(),false,'unresolved cursor must not claim an advance');
const first=f.metrics.extensions;
assert(first>=1);
assert.equal(await move(),false,'identical unresolved edge must be rejected');
assert.equal(f.metrics.extensions,first,'failed identical edge must not load/measure again during burst');
assert.equal(f.reader.scrollTop,0,'failed turn may not advance pixel-only');
f.controller.dispose();
console.log(JSON.stringify({pass:'v1051-failed-edge-backpressure',extensions:first}));
