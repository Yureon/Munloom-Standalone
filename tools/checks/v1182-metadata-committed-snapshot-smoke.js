'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createMetadataStoreService}=require('../../server/services/metadata-store-service');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'v1182-committed-'));
(async()=>{
 const opts={storePath:path.join(root,'work-metadata.json'),candidateShardCount:8,appliedShardCount:8,sqlite:true,logger:{warn(){}}};
 const novel={id:'novel-1',title:'작품 1'};
 let s=createMetadataStoreService(opts);try{s.saveCandidate(novel,{id:'test',name:'test'},{title:'작품 1',author:'작가',sourceUrl:'https://example.invalid/1'});await s.flush();}finally{await s.close();}
 const manifestPath=opts.storePath+'.gz',before=fs.readFileSync(manifestPath),manifest=JSON.parse(zlib.gunzipSync(before)).candidateShards;assert(manifest.sqliteTokens.some(Boolean));
 const dbPath=path.join(root,'metadata-candidate-shards','records-v1.sqlite');const db=new DatabaseSync(dbPath);try{const token=manifest.sqliteTokens.find(Boolean);assert(token);const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all();assert(tables.some(x=>x.name==='snapshots'));console.log('Committed candidate token:',token);/* Corrupt by removing the committed store, not the manifest. */}finally{db.close();}
 fs.renameSync(dbPath,dbPath+'.unavailable');
 s=createMetadataStoreService({...opts,deferStartupLoad:true});try{await assert.rejects(s.initializeAsync());assert.equal(s.isInitialized(),false);}finally{await s.close();}
 assert.deepEqual(fs.readFileSync(manifestPath),before,'failed startup must not publish partial candidate state');assert(!fs.existsSync(dbPath),'missing database must not be silently recreated');
 fs.renameSync(dbPath+'.unavailable',dbPath);s=createMetadataStoreService({...opts,deferStartupLoad:true});try{await s.initializeAsync();assert.equal(s.listCandidatesForNovel(novel).length,1);}finally{await s.close();}
 console.log(JSON.stringify({pass:'v1182-metadata-committed-snapshot',missingCommittedDbRejected:true,manifestPreserved:true,restored:true}));
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(root,{recursive:true,force:true}));
