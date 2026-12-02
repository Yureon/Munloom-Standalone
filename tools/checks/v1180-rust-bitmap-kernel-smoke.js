'use strict';
// Direct ABI parity plus end-to-end JS/WASM wrapper benchmark, including copies.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{performance}=require('node:perf_hooks');
const bitmap=require('../../server/services/library-shelf-bitmap');
const x=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path.resolve(__dirname,'../../server/native/shelf-bitmap/shelf-bitmap.wasm')))).exports;
assert.equal(x.bitmap_abi(),1);assert.equal(bitmap.kernelStatus(),'rust-wasm');assert.equal(x.bitmap_ptr(0),0);assert.equal(x.bitmap_ptr(131073),0);assert.equal(x.bitmap_combine(1,3),0);
let seed=1180;const random=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
let cases=0;const timings=[];
for(const words of [1,31,511,512,391,2500,8192,131072]){
 const a=Uint32Array.from({length:words},random),b=Uint32Array.from({length:words},random);
 for(const op of [0,1,2]){const expected=a.slice();bitmap.jsCombine(expected,b,op);const p=x.bitmap_ptr(words);assert(p>0&&p%4===0);const view=new Uint32Array(x.memory.buffer,p,words*2);view.set(a);view.set(b,words);assert.equal(x.bitmap_combine(words,op),1);assert.deepEqual(view.subarray(0,words),expected);const actual=a.slice();bitmap.combine(actual,b,op);assert.deepEqual(actual,expected);cases++;}
 if(words<512)continue;
 const js=a.slice(),rust=a.slice(),iterations=Math.max(20,Math.min(1500,Math.floor(2e6/words))),samples={js:[],rust:[]};
 const run=(fn,target)=>{const t=performance.now();for(let i=0;i<iterations;i++){target.set(a);fn(target,b,i%3);}return (performance.now()-t)/iterations;};
 for(let i=0;i<3;i++){run(bitmap.jsCombine,js);run(bitmap.combine,rust);}
 for(let i=0;i<7;i++)for(const name of i%2?['rust','js']:['js','rust'])samples[name].push(run(name==='js'?bitmap.jsCombine:bitmap.combine,name==='js'?js:rust));
 assert.deepEqual(js,rust);assert.equal(bitmap.kernelStatus(),'rust-wasm');const median=v=>v.sort((a,b)=>a-b)[3];timings.push({words,jsMs:median(samples.js),wasmWrapperMs:median(samples.rust)});
}
console.log(JSON.stringify({pass:'v1180-rust-bitmap-kernel',cases,timings,includesBoundaryCopies:true}));
