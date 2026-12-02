'use strict';

const fs = require('node:fs');
const path = require('node:path');
// One optional WASM instance, synchronous calls only; active scratch words
// are overwritten before use and no request-owned references are retained.
// The JS kernel is also the reference fallback for missing/invalid native builds.
let wasm = null;
let attempted = false;
function jsCombine(target, source, op) {
  if(op===0){for(let i=0;i<target.length;i++)target[i]&=source[i];}
  else if(op===1){for(let i=0;i<target.length;i++)target[i]|=source[i];}
  else {for(let i=0;i<target.length;i++)target[i]&=~source[i];}
}
function loadKernel() {
  if (attempted) return wasm;
  attempted = true;
  if (process.env.LIBRARY_SHELF_RUST_BITMAP === '0') return null;
  try {
    const binary = fs.readFileSync(path.join(__dirname,'../native/shelf-bitmap/shelf-bitmap.wasm'));
    const exports = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports;
    if (!(exports.memory instanceof WebAssembly.Memory) || typeof exports.bitmap_ptr !== 'function' || typeof exports.bitmap_combine !== 'function' || exports.bitmap_abi?.() !== 1) return null;
    // Small deterministic ABI/parity check before trusting an optional binary.
    const ptr=exports.bitmap_ptr(2);
    if (!ptr || ptr%4) return null;
    const view=new Uint32Array(exports.memory.buffer,ptr,4);
    for (let op=0;op<3;op++) {
      const a=Uint32Array.of(0xaaaaaaaa,0xffffffff), b=Uint32Array.of(0x55555555,0x80000000);
      const expected=a.slice();jsCombine(expected,b,op);
      view.set(a,0);view.set(b,2);
      if (exports.bitmap_combine(2,op)!==1 || view[0]!==expected[0] || view[1]!==expected[1]) return null;
    }
    wasm=exports;
  } catch { /* optional accelerator; JS remains authoritative */ }
  return wasm;
}
function combine(target, source, op) {
  if (target.length!==source.length || (op!==0&&op!==1&&op!==2)) throw Error('invalid bitmap operation');
  // Copying across the WASM boundary can exceed the cost of a small JS loop.
  const kernel=target.length>=512 ? loadKernel() : null;
  if (kernel) {
    try {
      const ptr=kernel.bitmap_ptr(target.length);
      if (ptr && ptr%4===0) {
        const view=new Uint32Array(kernel.memory.buffer,ptr,target.length*2);
        view.set(target,0);view.set(source,target.length);
        if (kernel.bitmap_combine(target.length,op)===1) {target.set(view.subarray(0,target.length));return target;}
      }
    } catch {wasm=null;}
  }
  jsCombine(target,source,op);return target;
}
function empty(size) {return new Uint32Array(Math.ceil(size/32));}
function full(size) {const bits=empty(size);bits.fill(0xffffffff);if(size%32)bits[bits.length-1]=0xffffffff >>> (32-size%32);return bits;}
function set(bits,index) {bits[index>>>5]|=1<<(index&31);}
function clear(bits,index) {bits[index>>>5]&=~(1<<(index&31));}
function has(bits,index) {return !!(bits[index>>>5] & (1<<(index&31)));}
function* positions(bits,size) {
  for(let word=0;word<bits.length;word++) {
    let value=bits[word];
    while(value) {const bit=31-Math.clz32(value & -value);const index=word*32+bit;if(index<size)yield index;value=(value&(value-1))>>>0;}
  }
}
module.exports={empty,full,set,clear,has,positions,combine,jsCombine,kernelStatus:()=>loadKernel()?'rust-wasm':'javascript'};
