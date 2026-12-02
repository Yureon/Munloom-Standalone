import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import zlib from 'node:zlib';import {createRequire} from 'node:module';
import {collectVirtualMeasureUpdates} from '../../public/scripts/rebuild/features/reader/virtual-row-measurement.mjs';
const require=createRequire(import.meta.url),{createMetadataCandidateShardStore}=require('../../server/services/metadata-candidate-shard-store');
const {createMetadataStoreService}=require('../../server/services/metadata-store-service');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'reliability-1061-')),shards=path.join(dir,'shards');fs.mkdirSync(shards);
const manifest={version:1,shardCount:8,revisions:[1,...Array(7).fill(0)]},file=path.join(shards,'shard-00.json.gz');
const payload=candidates=>({schemaVersion:1,shardIndex:0,candidateRevision:1,candidates});
const write=value=>fs.writeFileSync(file,zlib.gzipSync(JSON.stringify(value)));
const create=()=>createMetadataCandidateShardStore({baseDir:shards,shardCount:8});
try{
  const candidates={};for(let i=0;i<3;i++)candidates['ordinary-'+i]={id:'ordinary-'+i,workKey:'work-'+i,updatedAt:'2026-01-01',data:{description:'a'.repeat(1024*1024)}};
  candidates.oversized={id:'oversized',workKey:'large',updatedAt:'2026-10-01',data:{description:'b'.repeat(9*1024*1024)}};write(payload(candidates));
  const retained=create().loadBounded(manifest,{}, {maxCandidateResidentBytes:8*1024*1024});
  assert.equal(retained.retained,3);assert(!retained.candidates.oversized);
  // A concatenated gzip whose last member is one byte cannot bypass inline bounds.
  const json=JSON.stringify(payload({large:{id:'large',data:{description:'x'.repeat(16*1024*1024)}}}));
  fs.writeFileSync(file,Buffer.concat([zlib.gzipSync(json.slice(0,-1)),zlib.gzipSync(json.slice(-1))]));
  let heartbeat=false;const promise=create().loadBoundedIsolatedAsync(manifest);setTimeout(()=>heartbeat=true,0);
  const loaded=await promise;assert(heartbeat);assert(loaded.asynchronous);assert.equal(loaded.retained,1);
  await assert.rejects(create().loadBoundedIsolatedAsync(manifest,{}, {maxInlineShardBytes:0,maxShardUncompressedBytes:8*1024*1024}),/revision 1 is unavailable/);
  await assert.rejects(create().loadBoundedIsolatedAsync(manifest,{}, {maxInlineShardBytes:0,maxCandidateResidentBytes:8*1024*1024,isolatedMaxBufferBytes:1024}),{code:'METADATA_CANDIDATE_BOOT_BUDGET_INVALID'});
  const storePath=path.join(dir,'metadata.json');
  fs.writeFileSync(storePath+'.gz',zlib.gzipSync(JSON.stringify({schemaVersion:1,revision:1,revisions:{candidates:1},candidateShards:manifest,candidates:{},applied:{},settings:{providers:{},providerDefinitions:{}}})));
  const before=fs.readFileSync(storePath+'.gz');
  const store=createMetadataStoreService({storePath,candidateShardDir:shards,candidateShardCount:8,deferStartupLoad:true,maxInlineShardBytes:0,logger:{warn(){}}});
  assert.throws(()=>store.setProviderSettings("test",{}),{code:"METADATA_STORE_NOT_READY"});
  const init=store.initializeAsync();const rejected=assert.rejects(init,e=>e.name==='AbortError');await store.close();await rejected;
  assert.equal(store.isInitialized(),false);assert.equal(store.getStartupDiagnostics().closed,true);
  await assert.rejects(store.initializeAsync(),{code:'METADATA_STORE_CLOSED'});assert.deepEqual(fs.readFileSync(storePath+'.gz'),before);
  let rectReads=0;const nodes=Array.from({length:32},(_,i)=>({dataset:{virtualId:String(i)},getBoundingClientRect(){rectReads++;return{height:40.25};},ownerDocument:{defaultView:{getComputedStyle:()=>({marginTop:'.25px',marginBottom:'.5px'})}}}));
  const app={state:{readerVirtual:{measureCache:new Map()}},els:{content:{querySelectorAll:()=>nodes}}};
  const updates=collectVirtualMeasureUpdates(app);assert.equal(rectReads,32);assert.equal(updates.size,32);assert.equal(app.state.readerVirtual.lastRowMeasuredMarginHeight.marginPxTotal,24);
  console.log(JSON.stringify({pass:'v1061-reliability-regressions',ordinarySurvivors:retained.retained,concatenatedGzipIsolated:true,shardCap:true,closeWhileLoading:true,rowRectReads:rectReads}));
}finally{fs.rmSync(dir,{recursive:true,force:true});}
