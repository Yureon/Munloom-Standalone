'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib');
const sql=require('../../server/repositories/metadata-sqlite-shards');
const {DatabaseSync}=require('node:sqlite');
const {createMetadataAppliedShardStore}=require('../../server/services/metadata-applied-shard-store');
const {createMetadataStoreService}=require('../../server/services/metadata-store-service');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'v1211-membership-'));
const opts={baseDir:path.join(root,'metadata-applied-shards'),shardCount:8,sqlite:true,maxResidentSynopsisBytes:4*1024*1024};
const clone=x=>JSON.parse(JSON.stringify(x));
const record=i=>({id:'a'+i,novelId:'n'+i,aliases:['alias'+i],workKey:'w'+i,data:{title:'작품 '+i,synopsis:'소개 '+i}});
const readIds=sql.readSnapshotIds;
(async()=>{
 const records={};for(let i=0;i<512;i++)records['a'+i]=record(i);
 const expected=clone(records),writer=createMetadataAppliedShardStore(opts);writer.initializeEmpty();writer.markAll(records);
 const manifest=await writer.flush(records,1,1);assert.equal(writer.getStats().residentMembershipIds,0);
 let reads=0;sql.readSnapshotIds=(...args)=>{reads++;return readIds(...args)};
 const store=createMetadataAppliedShardStore(opts),loaded=store.load(manifest).applied;
 assert.equal(reads,0);assert.deepEqual(clone(loaded),expected);assert.equal(store.getStats().residentMembershipIds,0);assert.equal(store.getStats().deferredMembershipShards,8);
 const shard=store.shardIndexForId('a0'),same=Object.keys(loaded).filter(k=>store.shardIndexForId(k)===shard),deleted=same[1],unchanged=same[2],unchangedRecord=loaded[unchanged];
 const added=Array.from({length:1000},(_,i)=>i+10000).find(i=>store.shardIndexForId('a'+i)===shard),addedId='a'+added;
 loaded.a0.data.synopsis='수정';expected.a0.data.synopsis='수정';delete loaded[deleted];delete expected[deleted];loaded[addedId]=record(added);expected[addedId]=record(added);
 store.markRecords(['a0',deleted,addedId]);const before=store.getStats();
 // Fail the new read before any snapshot is written; retry must retain dirty IDs.
 sql.readSnapshotIds=()=>{throw Error('injected membership read error')};await assert.rejects(store.flush(loaded,2,2),/injected/);assert.deepEqual(store.manifest(1,1),manifest);assert.equal(store.getStats().dirtyShards,1);
 sql.readSnapshotIds=(...args)=>{reads++;return readIds(...args)};
 const next=await store.flush(loaded,2,2);assert.equal(reads,1);assert.equal(store.getStats().sqliteSerializedRecords-before.sqliteSerializedRecords,2);assert.equal(store.getStats().synopsisLazyLoads,before.synopsisLazyLoads);assert.equal(loaded[unchanged],unchangedRecord);assert.equal(store.getStats().residentMembershipIds,0);
 const fresh=createMetadataAppliedShardStore(opts);assert.deepEqual(clone(fresh.load(next).applied),expected);assert.deepEqual(clone(createMetadataAppliedShardStore(opts).load(manifest).applied),clone(records));
 // Full rewrite and reloaded state continue to preserve exact record ordering.
 const rewritten=await store.flush(loaded,3,3,{forceAll:true});assert.equal(store.getStats().residentMembershipIds,0);const full=createMetadataAppliedShardStore(opts).load(rewritten).applied;assert.deepEqual(clone(full),expected);
 for(let i=0;i<8;i++)assert.deepEqual([...readIds(opts.baseDir,rewritten.sqliteTokens[i],i,3)],Object.keys(full).filter(k=>store.shardIndexForId(k)===i));
 // Normal asynchronous startup must only build applied indexes once, with alias/work and source-link lookup preserved.
 const gzip=x=>zlib.gzipSync(Buffer.from(JSON.stringify(x)));
 const main={schemaVersion:1,revision:3,revisions:{applied:3,candidates:0,settings:0,collection:0},maintenance:{candidateCompactionVersion:2},settings:{providers:{},providerDefinitions:{}},applied:{},candidates:{},appliedShards:rewritten};
 fs.writeFileSync(path.join(root,'work-metadata.json.gz'),gzip(main));fs.writeFileSync(path.join(root,'work-metadata-applied.json.gz'),gzip(rewritten));
 const svcOpts={storePath:path.join(root,'work-metadata.json'),sqlite:true,appliedShardCount:8,candidateShardCount:8,logger:{warn(){},error(){}}};
 const svc=createMetadataStoreService({...svcOpts,deferStartupLoad:true});try{await svc.initializeAsync();const s=svc.getStorageStats();assert.equal(s.appliedRecords.metrics.indexRebuilds,1);assert.equal(s.appliedCount,512);assert.equal(s.appliedShards.residentMembershipIds,0);assert.equal(svc.getAppliedForNovel({id:'n0',title:'작품 0'}).data.synopsis,'수정');assert.equal(svc.getAppliedForNovel({id:'alias0',title:'작품 0'}).id,'a0');}finally{await svc.close();}
 // Startup candidate compaction must still rebuild the reference index when
 // two previously linked candidates merge. Test both main and cover links.
 const legacyDir=path.join(root,'compaction');fs.mkdirSync(legacyDir);
 const novel={id:'legacy-novel',title:'중복 작품',author:'작가'},workKey='legacy-work';
 const candidate=(id,date)=>({id,novelId:novel.id,aliases:[novel.id],workKey,providerId:'fixture',updatedAt:date,data:{title:novel.title,author:novel.author,synopsis:'같은 소개'}});
 const legacy={schemaVersion:1,revision:1,maintenance:{candidateCompactionVersion:0},settings:{providers:{},providerDefinitions:{}},candidates:{c1:candidate('c1','2026-01-01'),c2:candidate('c2','2026-01-02')},applied:{a:{id:'a',novelId:novel.id,aliases:[novel.id],workKey,candidateId:'c1',coverCandidateId:'c2',data:{title:novel.title}}}};
 const legacyOpts={...svcOpts,storePath:path.join(legacyDir,'metadata.json')};fs.writeFileSync(legacyOpts.storePath+'.gz',gzip(legacy));
 const compacted=createMetadataStoreService(legacyOpts);try{assert.equal(compacted.getStorageStats().appliedRecords.metrics.indexRebuilds,2);const candidates=compacted.listCandidatesForNovel(novel);assert.equal(candidates.length,1);const id=candidates[0].id,applied=compacted.getAppliedForNovel(novel);assert.equal(applied.candidateId,id);assert.equal(applied.coverCandidateId,id);compacted.removeCandidate(novel,id);assert.equal(compacted.getAppliedForNovel(novel).candidateId,'');assert.equal(compacted.getAppliedForNovel(novel).coverCandidateId,'');await compacted.flush();}finally{await compacted.close();}
 const restarted=createMetadataStoreService(legacyOpts);try{assert.equal(restarted.getAppliedForNovel(novel).candidateId,'');assert.equal(restarted.getStorageStats().appliedRecords.metrics.indexRebuilds,1);}finally{await restarted.close();}
 // Missing members must be rejected, not silently treated as deletions.
 const db=new DatabaseSync(sql.filename(opts.baseDir));try{db.prepare('DELETE FROM members WHERE token=? AND id=?').run(rewritten.sqliteTokens[shard],'a0');}finally{db.close();}
 assert.throws(()=>readIds(opts.baseDir,rewritten.sqliteTokens[shard],shard,3),/Incomplete/);
 console.log(JSON.stringify({pass:'v1211-metadata-membership',records:512,noStartupMembershipReads:true,noResidentIds:true,deltaReads:1,serializedDeltaRows:2,unchangedSynopsisNoHydration:true,failedReadRetry:true,oldSnapshotPreserved:true,fullRewriteOrder:true,singleAsyncStartupIndexBuild:true,aliasLookup:true,compactionRebuildAndReferenceCleanup:true,missingMemberRejected:true}));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{sql.readSnapshotIds=readIds;fs.rmSync(root,{recursive:true,force:true});});
