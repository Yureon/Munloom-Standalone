'use strict';
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { Worker } = require('node:worker_threads');
const { packVariantFingerprints, unpackVariantFingerprints } = require('../../server/services/library-variant-fingerprint-transfer');
const { projectFingerprintForVariantWorker, projectNovelForVariantWorker } = require('../../server/services/library-variant-worker-payload');
const { decodeSketchPacked } = require('../../server/services/library-fingerprint-sketch');
const { createLibraryVariantPresentationWorkerPool } = require('../../server/services/library-variant-presentation-worker-pool');
const { createLibraryVariantPresentationAsyncBuilder } = require('../../server/services/library-variant-presentation-async-builder');
function encode(i) { const b=Buffer.alloc(192); for(let j=0;j<48;j++) b.writeUInt32BE((j*100000+i*17)>>>0,j*4);return b.toString('base64'); }
function fp(i) {return {bytes:100000+i,mtimeMs:1700000000000+i,prefixHash:'prefix-'+Math.floor(i/2),middleHash:'middle-'+i,prefixSketch:encode(i),middleSketch:encode(i+1),replacementRatio:i%3/1000};}
const edge = [null,{},undefined,fp(3),{prefixSketch:'invalid',middleSketch:'AA=='},{prefixSketch:' !'+encode(4)+'\n',middleSketch:'/////w==',bytes:Infinity,mtimeMs:-1,replacementRatio:'0.2'}, {prefixSketch:'____-w==',middleSketch:'ab=c'}];
const transfer=packVariantFingerprints(edge);
const moved=structuredClone(transfer.packedFingerprints,{transfer:transfer.transferList});
assert(transfer.transferList.every(b=>b.byteLength===0));
const unpacked=unpackVariantFingerprints(moved,edge.length);
for(let i=0;i<edge.length;i++){
  const expected=projectFingerprintForVariantWorker(edge[i]);const actual=unpacked[i];
  if(!expected){assert.equal(actual,null);continue;}
  for(const k of Object.keys(expected)){
    if(k.endsWith('Sketch'))assert.deepEqual(decodeSketchPacked(actual[k]),decodeSketchPacked(expected[k]));else assert.equal(actual[k],expected[k]);
  }
}
assert.deepEqual(packVariantFingerprints([null,undefined]),{fingerprints:[],transferList:[]});
// Deterministic malformed/truncated/URL-safe base64 regression cases.
let seed=127;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=_- !\n가';
const malformed=Array.from({length:3000},()=>({prefixSketch:Array.from({length:rand()%150},()=>alphabet[rand()%alphabet.length]).join('')}));
const malformedPacked=packVariantFingerprints(malformed);const malformedRows=unpackVariantFingerprints(malformedPacked.packedFingerprints,malformed.length);
for(let i=0;i<malformed.length;i++)assert.deepEqual(decodeSketchPacked(malformedRows[i].prefixSketch),decodeSketchPacked(malformed[i].prefixSketch));
assert.throws(()=>unpackVariantFingerprints({...moved,format:2},edge.length));
assert.throws(()=>unpackVariantFingerprints({...moved,offsets:new Uint32Array(2)},edge.length));
const count=1200;
const library=Array.from({length:count},(_,i)=>({id:'book-'+i,title:'작품 '+Math.floor(i/2),singlePath:`작품 ${Math.floor(i/2)}${i%2?' (1)':''}.txt`,author:'작가 '+Math.floor(i/2)%30,description:'줄거리 '+Math.floor(i/2),metadata:{id:i},tags:['원본'],contentFingerprint:i%7?fp(i):null}));
const preferenceSnapshot={manualGroups:{manual:['book-0','book-3']},exclusions:{'book-4\0book-5':true},representatives:{}};
(async()=>{
  const pool=createLibraryVariantPresentationWorkerPool({maxWorkers:1,maxPending:3});
  try{
    const projected=library.map(projectNovelForVariantWorker),raw=library.map(n=>n.contentFingerprint);
    const original=await pool.run({library:projected,fingerprints:raw.map(projectFingerprintForVariantWorker),preferenceSnapshot});
    const {transferList,...payload}=packVariantFingerprints(raw);const byteCount=transferList.reduce((n,b)=>n+b.byteLength,0);
    const pending=pool.run({library:projected,...payload,preferenceSnapshot},transferList);
    const second=packVariantFingerprints(raw);const queued=pool.run({library:projected,packedFingerprints:second.packedFingerprints,preferenceSnapshot},second.transferList);
    assert(second.transferList.some(b=>b.byteLength>0),'queued task must retain ownership until dispatch');
    assert.deepEqual(await pending,original);assert.deepEqual(await queued,original);
    assert(transferList.every(b=>b.byteLength===0));assert(second.transferList.every(b=>b.byteLength===0));
    const metrics=pool.getStatus().metrics;assert.equal(metrics.transferredTasks,2);assert.equal(metrics.transferredBytes,byteCount*2);
    // Builder path, hydration, opt-out, and legacy injected pool compatibility.
    const builder=createLibraryVariantPresentationAsyncBuilder({variantWorkerPool:pool,variantSnapshotCacheEnabled:false,libraryVariantPreferenceService:{list:()=>preferenceSnapshot}});
    const packed=await builder.build(library);const oldEnv=process.env.LIBRARY_VARIANT_PACKED_TRANSFER;
    try{process.env.LIBRARY_VARIANT_PACKED_TRANSFER='0';const legacy=await builder.build(library);assert.deepEqual(packed.value,legacy.value);assert.deepEqual(packed.topology,legacy.topology);}
    finally{if(oldEnv===undefined)delete process.env.LIBRARY_VARIANT_PACKED_TRANSFER;else process.env.LIBRARY_VARIANT_PACKED_TRANSFER=oldEnv;}
    assert(packed.value.items.some(n=>n.tags?.[0]==='원본'));
    assert.equal(pool.getStatus().metrics.transferredTasks,3);
    const legacyBuilder=createLibraryVariantPresentationAsyncBuilder({variantSnapshotCacheEnabled:false,variantWorkerPool:{run(payload,transfers){assert(Array.isArray(payload.fingerprints));assert.equal(transfers.length,0);return pool.run(payload);}}});
    await legacyBuilder.build(library.slice(0,10));await legacyBuilder.close();
    console.log(JSON.stringify({pass:'v1171-variant-transfer-parity',rows:count,items:original.value.items.length,edgeCases:edge.length,transferredBytes:byteCount,queuedOwnership:true,detached:true,legacyOptOut:true}));
  }finally{await pool.close();}
  // Test real worker pool rejection and shutdown without transferring queued
  // or rejected task ownership. Running task has already transferred ownership.
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'variant-transfer-'));
  const workerScript=path.join(dir,'worker.js');
  fs.writeFileSync(workerScript,"require('node:worker_threads').parentPort.on('message', m => { if(!m.payload.hang) require('node:worker_threads').parentPort.postMessage({id:m.id,ok:true,result:m.payload.bytes?.[0]}); });");
  const stopped=createLibraryVariantPresentationWorkerPool({workerScript,maxWorkers:1,maxPending:2,taskTimeoutMs:5000});
  const make=()=>new Uint8Array([42]);
  try {
    const running=make(),waiting=make(),busy=make();
    const a=stopped.run({hang:true,bytes:running},[running.buffer]);const aRejected=assert.rejects(a,{code:'LIBRARY_VARIANT_PRESENTATION_WORKER_CLOSED'});
    const b=stopped.run({bytes:waiting},[waiting.buffer]);const bRejected=assert.rejects(b,{code:'LIBRARY_VARIANT_PRESENTATION_WORKER_CLOSED'});
    await assert.rejects(stopped.run({bytes:busy},[busy.buffer]),{code:'LIBRARY_VARIANT_PRESENTATION_WORKER_BUSY'});
    assert.equal(running.byteLength,0);assert.equal(waiting.byteLength,1);assert.equal(busy.byteLength,1);
    await stopped.close();await Promise.all([aRejected,bRejected]);assert.equal(waiting.byteLength,1);
  } finally {await stopped.close();}
  const timed=createLibraryVariantPresentationWorkerPool({workerScript,maxWorkers:1,maxPending:2,taskTimeoutMs:300});
  try {
    const first=make();assert.equal(await timed.run({bytes:first},[first.buffer]),42);assert.equal(first.byteLength,0);
    const hang=make();await assert.rejects(timed.run({hang:true,bytes:hang},[hang.buffer]),{code:'LIBRARY_VARIANT_PRESENTATION_TASK_TIMEOUT'});
    assert.equal(hang.byteLength,0);const retry=make();assert.equal(await timed.run({bytes:retry},[retry.buffer]),42);
    assert.equal(timed.getStatus().metrics.timedOutRunning,1);
  } finally {await timed.close();fs.rmSync(dir,{recursive:true,force:true});}
  console.log(JSON.stringify({pass:'v1171-transfer-lifecycle',busyRetainsOwnership:true,queuedCloseRetainsOwnership:true,runningTimeoutAndRetry:true}));
  if(process.argv.includes('--benchmark')){
    // Echo-only worker isolates message transport from grouping. The preparation
    // cost is included separately; production response is not measured here.
    const raw=Array.from({length:80000},(_,i)=>i%5?fp(i):null);
    const worker=new Worker(`require('node:worker_threads').parentPort.on('message', p=>require('node:worker_threads').parentPort.postMessage(p.packedFingerprints?.rows.length ?? p.fingerprints.length))`,{eval:true});
    const run=async packed=>{const start=performance.now();const {transferList,...payload}=packed?packVariantFingerprints(raw):{fingerprints:raw.map(projectFingerprintForVariantWorker),transferList:[]};const prepared=performance.now();const reply=new Promise((resolve,reject)=>{const fail=err=>{worker.off('message',done);reject(err);};const done=value=>{worker.off('messageerror',fail);resolve(value);};worker.once('message',done);worker.once('messageerror',fail);});worker.postMessage(payload,transferList);const sent=performance.now();assert.equal(await reply,raw.length);return {prep:prepared-start,dispatch:sent-prepared,total:performance.now()-start};};
    try{await run(false);await run(true);const a=[],b=[];for(let i=0;i<5;i++){if(i%2){b.push(await run(true));a.push(await run(false));}else{a.push(await run(false));b.push(await run(true));}}const med=arr=>Object.fromEntries(['prep','dispatch','total'].map(k=>[k,+arr.map(x=>x[k]).sort((x,y)=>x-y)[2].toFixed(2)]));console.log(JSON.stringify({benchmark:'fingerprint-only-echo',rows:raw.length,present:64000,legacy:med(a),packed:med(b),node:process.version}));}finally{await worker.terminate();}
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
