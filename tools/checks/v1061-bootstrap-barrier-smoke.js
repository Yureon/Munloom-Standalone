#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const {spawnSync}=require('child_process');
const root=path.resolve(__dirname,'../..');
const base=fs.mkdtempSync(path.join(os.tmpdir(),'v1061-boot-barrier-'));
const shardDir=path.join(base,'metadata-candidate-shards');fs.mkdirSync(shardDir);
const manifest={version:1,shardCount:32,candidateRevision:3,stateRevision:3,revisions:[3,...Array(31).fill(0)]};
const compress=obj=>zlib.gzipSync(Buffer.from(JSON.stringify(obj)));
const shard=path.join(shardDir,'shard-00.json.gz');
const primary={schemaVersion:1,shardIndex:0,candidateRevision:3,candidates:{'one':{id:'one',workKey:'x',updatedAt:'2026-01-01T00:00:00Z'}}};
fs.writeFileSync(shard,compress(primary));
fs.writeFileSync(path.join(base,'work-metadata.json.gz'),compress({schemaVersion:1,revision:3,revisions:{applied:0,candidates:3,settings:0,collection:0},maintenance:{candidateCompactionVersion:2},candidateShards:manifest,candidates:{},applied:{},settings:{providers:{},providerDefinitions:{}}}));
const inline=`const path=require('path');const appPath=require.resolve('./server/app');const handoff=require('./server/services/metadata-startup-handoff');require.cache[appPath]={id:appPath,filename:appPath,loaded:true,exports:{start(){const store=handoff.takePreparedMetadataStore();if(!store||!store.isInitialized())throw Error('START_WITHOUT_METADATA');console.log('START_WITH_METADATA:'+store.getStorageStats().candidateCount);return null},async stop(){}}};require('./server/bootstrap').bootPromise.catch(()=>{});`;
function boot(){return spawnSync(process.execPath,['-e',inline],{cwd:root,encoding:'utf8',timeout:15000,env:{...process.env,TXT_READER_DATA_DIR:base}})}
try{
  const good=boot();
  assert.equal(good.status,0,`${good.stderr}\n${good.stdout}`);
  assert.match(good.stdout,/START_WITH_METADATA:1/);
  // An uncommitted primary revision must never permit the API to listen.
  fs.rmSync(shard);
  const bad=boot();
  assert.notEqual(bad.status,0,'startup must fail when committed candidate shard is missing');
  assert.doesNotMatch(bad.stdout,/START_WITH_METADATA/);
  assert.match(bad.stderr,/metadata-async-startup/);
  console.log(JSON.stringify({pass:'v1061-bootstrap-barrier-smoke',readyBeforeListen:true,missingRevisionBlocksListen:true}));
}finally{fs.rmSync(base,{recursive:true,force:true})}
