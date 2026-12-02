'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('node:assert/strict');
const {createLibrarySignatureCoordinator}=require('../../server/services/library-signature-coordinator');
(async()=>{
const root=fs.mkdtempSync(path.join(os.tmpdir(),'reader-v1053-signature-'));
try{
 for(let i=0;i<11;i++)fs.mkdirSync(path.join(root,'dir'+i));
 const read=dir=>{const st=fs.statSync(dir);return `${Math.floor(st.mtimeMs||0)}:${st.size||0}`;};
 const signatures=new Map([[root,read(root)],...Array.from({length:11},(_,i)=>{const dir=path.join(root,'dir'+i);return [dir,read(dir)];})]);
 const cache={signatureGeneration:1,signature:read(root),directorySignatures:signatures,
   data:[],signatureCheckCursor:0,signaturePriorityPaths:new Map(),effectiveDeepSignatureCheckTtlMs:1000};
 const metrics=new Proxy({}, {get:(o,k)=>o[k]||0,set:(o,k,v)=>(o[k]=v,true)});
 const coord=createLibrarySignatureCoordinator({libraryPath:root,libraryCache:cache,metrics,
   resolveCachedDirectoryPath:input=>path.resolve(root,input),scheduleLibraryRefresh:()=>{},
   baseTtlMs:1000,maxTtlMs:10000,concurrency:2,shardSize:3,shardMinIntervalMs:0,priorityMax:2,priorityTtlMs:300000});
 const targets=[];
 for(let i=0;i<4;i++){
   const result=await coord.inspectLibrarySignaturesAsync();
   assert.equal(result.changed,false);
   assert.equal(result.stale,false);
   targets.push(result.targetCount);
 }
 assert.deepEqual(targets,[4,3,3,2]);
 assert.equal(cache.signatureCheckCursor,0,'completed sweep resets cursor');
 assert.equal(metrics.signatureSweepRootTargetsChecked,1,'root only once per sweep');
 const target=path.join(root,'dir10');
 assert.equal(coord.touchLibrarySignaturePriority(target),target);
 const result=await coord.inspectLibrarySignaturesAsync();
 assert.equal(result.changed,false);
 assert.equal(result.targetCount,5,'priority path adds one target outside first shard');
 // Replace catalog with a new signature generation and path list; cache must be discarded.
 const added=path.join(root,'newdir');fs.mkdirSync(added);
 cache.directorySignatures=new Map([...signatures,[added,read(added)]]);
 cache.signatureGeneration++;
 coord.resetLibrarySignatureSweep();
 assert.equal((await coord.inspectLibrarySignaturesAsync()).totalTargetCount,13);
 console.log(JSON.stringify({pass:'v1053-library-signature-sweep',checks:8,targets}));
}finally{fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
