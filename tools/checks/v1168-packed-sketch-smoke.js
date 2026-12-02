'use strict';
const assert = require('node:assert/strict');
const {performance} = require('node:perf_hooks');
const sketch = require('../../server/services/library-fingerprint-sketch');
const originalDecode = sketch.decodeSketchPacked;
let decodes = 0;
sketch.decodeSketchPacked = value => {decodes++;return originalDecode(value);};
const variant = require('../../server/services/library-variant-service');
function encode(values) { const b=Buffer.alloc(values.length*4);values.forEach((v,i)=>b.writeUInt32BE(v>>>0,i*4));return b.toString('base64'); }
function legacy(left,right) {
  const a=sketch.decodeSketch(left),b=sketch.decodeSketch(right);if(!a.length||!b.length)return null;
  let ai=0,bi=0,n=0;while(ai<a.length&&bi<b.length){if(a[ai]===b[bi]){n++;ai++;bi++;}else if(a[ai]<b[bi])ai++;else bi++;}
  return n/Math.max(1,Math.min(a.length,b.length));
}
const values=[undefined,null,'','invalid','AA==',encode([0,0,1,0xffffffff]),encode([0,2,0x80000000,0xffffffff]),encode([0,1]),encode([9,2,1])];
for(const a of values)for(const b of values){assert.deepEqual(Array.from(originalDecode(a)),sketch.decodeSketch(a));assert.equal(sketch.decodedSketchSimilarity(originalDecode(a),originalDecode(b)),legacy(a,b));}
const n=128;
const encoded=Array.from({length:n},(_,i)=>encode(Array.from({length:48},(_,j)=>j*100000+i*(j%5))));
const members=encoded.map((v,i)=>({signal:variant.deriveVariantSignal({id:'book-'+i,title:'테스트 작품',singlePath:'테스트 작품 1-20.txt',contentFingerprint:{prefixSketch:v,middleSketch:encoded[(i+1)%n]}})}));
let comparisons=0;decodes=0;
for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
  const a=members[i],b=members[j],result=variant.pairAnalysis(a,b);comparisons++;
  assert.equal(result.breakdown.prefix,legacy(a.signal.fingerprint.prefixSketch,b.signal.fingerprint.prefixSketch));
  assert.equal(result.breakdown.middle,legacy(a.signal.fingerprint.middleSketch,b.signal.fingerprint.middleSketch));
}
assert.equal(decodes,n*2,'pair comparisons decode each present sketch only once');
const before=decodes;members[0].signal.fingerprint.prefixSketch=encode([1,2,3]);
assert.equal(variant.pairAnalysis(members[0],members[1]).breakdown.prefix,legacy(members[0].signal.fingerprint.prefixSketch,members[1].signal.fingerprint.prefixSketch));assert.equal(decodes,before+1);
console.log(JSON.stringify({pass:'v1168-packed-sketch-parity',edgeCases:values.length**2,comparisons,legacyPairDecodes:comparisons*4,packedPairDecodes:n*2,mutationInvalidated:true}));
if(process.argv.includes('--benchmark')){
  const packed=encoded.map(originalDecode);const run=(fn)=>{let sum=0;const start=performance.now();for(let r=0;r<15;r++)for(let i=0;i<n;i++)for(let j=i+1;j<n;j++)sum+=fn(i,j);return {ms:performance.now()-start,sum};};
  const old=()=>run((i,j)=>legacy(encoded[i],encoded[j]));const fast=()=>run((i,j)=>sketch.decodedSketchSimilarity(packed[i],packed[j]));old();fast();const a=[],b=[];for(let i=0;i<5;i++){const x=i%2?fast():old(),y=i%2?old():fast();assert.equal(x.sum,y.sum);a.push(i%2?y.ms:x.ms);b.push(i%2?x.ms:y.ms);}
  const median=v=>v.sort((x,y)=>x-y)[2];console.log(JSON.stringify({benchmark:'synthetic-sketch-comparison-only',node:process.version,comparisonsPerRun:comparisons*15,legacyMedianMs:+median(a).toFixed(2),packedMedianMs:+median(b).toFixed(2),speedup:+(median(a)/median(b)).toFixed(2)}));
}
