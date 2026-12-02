#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createMetadataStoreService}=require('../../server/services/metadata-store-service.js');
const {createMetadataCandidateShardStore}=require('../../server/services/metadata-candidate-shard-store.js');
const {prepareMetadataStore,takePreparedMetadataStore}=require('../../server/services/metadata-startup-handoff.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1061-metadata-async-'));
const shardDir=path.join(dir,'shards'); fs.mkdirSync(shardDir);
const filePath=path.join(dir,'metadata.json');
const revisions=[3,0,0,0,0,0,0,0];
const manifest={version:1,shardCount:8,candidateRevision:3,stateRevision:3,revisions};
const candidate={id:'candidate-1',workKey:'novel-one',updatedAt:'2026-01-01T00:00:00Z',data:{title:'Example'}};
const payload={schemaVersion:1,shardIndex:0,candidateRevision:3,candidates:{'candidate-1':candidate}};
const gzip=source=>zlib.gzipSync(Buffer.from(JSON.stringify(source)));
const shardPath=path.join(shardDir,'shard-00.json.gz');
fs.writeFileSync(shardPath,gzip(payload));
fs.writeFileSync(filePath+'.gz',gzip({schemaVersion:1,revision:3,revisions:{applied:0,candidates:3,settings:0,collection:0},maintenance:{candidateCompactionVersion:2},candidateShards:manifest,candidates:{},applied:{},settings:{providers:{},providerDefinitions:{}}}));
// This fixture tests legacy gzip revision recovery. Do not allow a background
// SQLite migration to replace the very manifest whose missing shard is tested.
const options={sqlite:false,storePath:filePath,candidateShardDir:shardDir,candidateShardCount:8,logger:{warn(){},error(){}}};
let asyncStore=null,syncStore=null,staleStore=null;
try {
  asyncStore=createMetadataStoreService({...options,deferStartupLoad:true,maxInlineShardBytes:0});
  assert.equal(asyncStore.isInitialized(),false,'deferred store must be unavailable before initialization');
  assert.throws(()=>prepareMetadataStore(asyncStore),/uninitialized/,'app handoff must reject incomplete state');
  let heartbeat=false;
  const pending=asyncStore.initializeAsync();
  assert.strictEqual(asyncStore.initializeAsync(),pending,'async boot must be a single flight');
  setTimeout(()=>{heartbeat=true},0);
  await pending;
  assert(heartbeat,'event loop must process timers during isolated candidate load');
  assert.equal(asyncStore.isInitialized(),true);
  assert.equal(asyncStore.getStartupDiagnostics().candidateSource,'candidate-shards-bounded-async-isolated');
  assert.equal(asyncStore.getStorageStats().candidateCount,1);
  syncStore=createMetadataStoreService(options);
  assert.equal(syncStore.getStorageStats().candidateCount,1);
  assert.deepEqual(asyncStore.listCandidatesForNovel({id:'novel-one',title:'Example'},20),syncStore.listCandidatesForNovel({id:'novel-one',title:'Example'},20));
  prepareMetadataStore(asyncStore);
  assert.strictEqual(takePreparedMetadataStore(),asyncStore);
  assert.equal(takePreparedMetadataStore(),null,'startup handoff is one-shot');

  // Only the exact manifest commit revision may be published. If the primary
  // was replaced before manifest commit, its predecessor must come from .bak.
  fs.copyFileSync(shardPath,shardPath+'.bak');
  fs.writeFileSync(shardPath,gzip({...payload,candidateRevision:4,candidates:{'candidate-new':{id:'candidate-new'}}}));
  const recovered=createMetadataCandidateShardStore({baseDir:shardDir,shardCount:8});
  const fromBackup=await recovered.loadBoundedIsolatedAsync(manifest,{}, {maxInlineShardBytes:0});
  assert.equal(fromBackup.candidates['candidate-1'].id,'candidate-1');
  assert.equal(fromBackup.candidates['candidate-new'],undefined);
  assert.equal(fromBackup.source,'candidate-shards-bounded-async-isolated');

  // Exercise the real >256 KiB branch rather than only forcing it via an
  // option. Korean UTF-8 text must survive arbitrary child stdout chunking.
  const largeDir=path.join(dir,'large-shards');fs.mkdirSync(largeDir);
  const longKoreanTitle='한글테스트'.repeat(2500);
  const largeCandidate={id:'large-candidate',workKey:'large-work',updatedAt:'2026-01-01T00:00:00Z',
    data:{title:longKoreanTitle,description:crypto.randomBytes(420*1024).toString('base64')}};
  const largeShardPath=path.join(largeDir,'shard-00.json.gz');
  fs.writeFileSync(largeShardPath,gzip({...payload,candidateRevision:1,candidates:{'large-candidate':largeCandidate}}));
  assert(fs.statSync(largeShardPath).size>256*1024,'fixture must exceed inline startup threshold');
  const largeStore=createMetadataCandidateShardStore({baseDir:largeDir,shardCount:8});
  let largeHeartbeat=false;
  const largePromise=largeStore.loadBoundedIsolatedAsync({...manifest,revisions:[1,...Array(7).fill(0)]});
  setTimeout(()=>{largeHeartbeat=true},0);
  const largeLoaded=await largePromise;
  assert(largeHeartbeat);
  assert.equal(largeLoaded.source,'candidate-shards-bounded-async-isolated');
  assert.equal(largeLoaded.candidates['large-candidate'].data.title,longKoreanTitle);

  // Fail closed rather than expose an empty/partially loaded metadata store.
  fs.rmSync(shardPath+'.bak');
  staleStore=createMetadataStoreService({...options,deferStartupLoad:true});
  await assert.rejects(staleStore.initializeAsync(),/revision 3 is unavailable/);
  assert.equal(staleStore.isInitialized(),false);
  const beforeFailedClose=fs.readFileSync(filePath+'.gz');
  await staleStore.close();
  assert.deepEqual(fs.readFileSync(filePath+'.gz'),beforeFailedClose,'failed load must not flush partial state');
  console.log(JSON.stringify({pass:'v1061-metadata-async-boot-smoke',eventLoopHeartbeat:true,singleFlight:true,syncParity:true,exactBackup:true,largeShard:true,koreanUtf8:true,failClosed:true}));
} finally {
  for(const store of [asyncStore,syncStore,staleStore])if(store)await store.close().catch(()=>{});
  fs.rmSync(dir,{recursive:true,force:true});
}
