'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),path=require('node:path');
const sqlite=require('../../server/repositories/fingerprint-sqlite-store');
const sketch=require('../../server/services/library-fingerprint-sketch');
const seed=Buffer.from('deadbeef12345678','hex');
const backing=Buffer.concat([Buffer.alloc(5,255),seed,Buffer.alloc(7,255)]);
assert.equal(sqlite.decode({json:'{}',prefix:backing.subarray(5,13),middle:new Uint8Array(0)}).prefixSketch,seed.toString('base64'));
assert.deepEqual(sqlite.decode({json:'{"prefixSketch":"bad!"}',prefix:null,middle:null}),{prefixSketch:'bad!'});
assert.equal(sqlite.decode({json:'{}',prefix:backing.subarray(5,13),middle:new Uint8Array(0)}).middleSketch,'');
for(let i=0;i<4096;i++){
  const bytes=Buffer.alloc(i%257);for(let j=0;j<bytes.length;j++)bytes[j]=(i*31+j*17)&255;
  const text=bytes.toString('base64');const at=i%(text.length+1);
  const cases=[text,text.slice(0,at)+'! 한글\n='+text.slice(at),text.replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')];
  for(const value of cases)assert.deepEqual(Array.from(sketch.decodeSketchPacked(value)),sketch.decodeSketch(value));
  const [json,prefix,middle]=sqlite.encode({prefixSketch:text,middleSketch:cases[1]});
  assert.deepEqual(sqlite.decode({json,prefix,middle}),{prefixSketch:text,middleSketch:cases[1]});
}
const typed=new Uint32Array([1,2,0xffffffff]);assert.equal(sketch.decodeSketchPacked(typed),typed);
console.log(JSON.stringify({pass:'v1187-fingerprint-binary',cases:4096*3,sqliteRoundTrips:4096,offsetView:true,packedIdentity:true}));
const baseline=process.env.TXT_READER_QA_FINGERPRINT_BASELINE_ROOT;
if(baseline){
 const old=require(path.join(baseline,'server/repositories/fingerprint-sqlite-store'));
 const rows=Array.from({length:16384},(_,i)=>({json:'{"bytes":12345}',prefix:new Uint8Array(Buffer.alloc(192,i%256)),middle:new Uint8Array(Buffer.alloc(192,(i+1)%256))}));
 function run(fn){let sum=0;const start=performance.now();for(let j=0;j<6;j++)for(const row of rows){const v=fn(row);sum+=v.prefixSketch.charCodeAt(0)+v.middleSketch.charCodeAt(0);}return {ms:performance.now()-start,sum};}
 run(old.decode);run(sqlite.decode);const a=[],b=[];
 for(let i=0;i<7;i++){let x,y;if(i%2){y=run(sqlite.decode);x=run(old.decode);}else{x=run(old.decode);y=run(sqlite.decode);}assert.equal(x.sum,y.sum);a.push(x.ms);b.push(y.ms);}
 console.log(JSON.stringify({benchmark:'SQLite row BLOB conversion only',calls:16384*6,baselineMs:a,currentMs:b,baselineMedian:a.slice().sort((a,b)=>a-b)[3],currentMedian:b.slice().sort((a,b)=>a-b)[3]}));
}
