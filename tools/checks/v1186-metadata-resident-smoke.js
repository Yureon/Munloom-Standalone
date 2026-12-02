'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const sql=require('../../server/repositories/metadata-sqlite-shards');
const {createMetadataAppliedShardStore}=require('../../server/services/metadata-applied-shard-store');
const {createMetadataCandidateShardStore}=require('../../server/services/metadata-candidate-shard-store');
const root=path.resolve(__dirname,'../..');
const digest=x=>require('node:crypto').createHash('sha256').update(JSON.stringify(x)).digest('hex');
function fileDigest(f){const h=require('node:crypto').createHash('sha256'),fd=fs.openSync(f,'r'),b=Buffer.allocUnsafe(65536);try{for(let n;(n=fs.readSync(fd,b,0,b.length,null))>0;)h.update(b.subarray(0,n));return h.digest('hex');}finally{fs.closeSync(fd);}}
const clone=x=>JSON.parse(JSON.stringify(x));
const limit={maxCandidates:1600,maxCandidatesPerWork:5,maxCandidateResidentBytes:8*1024*1024,protectedIds:new Set(['c1','c20','c500'])};
function child(source,dir,mode){
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,mode+'.json'),'utf8'));
 const create=require(path.join(source,'server/services/metadata-'+mode+'-shard-store'))[mode==='applied'?'createMetadataAppliedShardStore':'createMetadataCandidateShardStore'];
 const store=create({baseDir:path.join(dir,mode),shardCount:8,sqlite:true,maxResidentSynopsisBytes:4*1024*1024});
 const initialRss=process.memoryUsage().rss;const start=performance.now();const r=mode==='applied'?store.load(manifest):store.loadBounded(manifest,{},limit);const ms=performance.now()-start;
 global.gc();const heap=process.memoryUsage().heapUsed,peak=process.resourceUsage().maxRSS;
 const records=r[mode==='candidate'?'candidates':mode];const hash=mode==='applied'?digest(Object.entries(records).map(([id,record])=>[id,record.data.title,record.data.synopsis])):digest(records);
 console.log(JSON.stringify({hash,count:Object.keys(records).length,seen:r.seen,removed:r.removed,logicalBytes:r.logicalBytes,ms,heap,peak,initialRss}));
}
async function prepare(dir){
  const scale=process.env.TXT_READER_QA_METADATA_BASELINE_ROOT?{applied:4800,candidate:20002}:{applied:800,candidate:3000};
  const sample=path.join(dir,'sample'),rows=Object.assign(Object.create(null),{z:{x:'z'},'42':{x:'42'},'2':{x:'2'},'01':{x:'01'},'4294967295':{x:'large'},a:{x:'a'}});
  const a=sql.writeSnapshot(sample,0,1,rows,'',0,null);const updated={...rows,'1':{x:'new'},z:{x:'changed'}};const b=sql.writeSnapshot(sample,0,2,updated,a.token,1,new Set(['1','z']));
  assert.deepEqual(Object.entries(sql.readSnapshot(sample,b.token,0,2)),Object.entries(updated));
  assert.throws(()=>sql.readSnapshot(sample,b.token,0,2,1),/oversized/);assert.throws(()=>sql.readSnapshot(sample,b.token,0,3),/Missing committed/);assert.deepEqual(clone(sql.readSnapshot(sample,a.token,0,1)),clone(rows));
  const db=new DatabaseSync(sql.filename(sample));db.prepare('DELETE FROM members WHERE token=? AND id=?').run(b.token,'z');db.close();assert.throws(()=>sql.readSnapshot(sample,b.token,0,2),/Incomplete/);
  const opts={baseDir:path.join(dir,'applied'),shardCount:8,sqlite:true,maxResidentSynopsisBytes:4*1024*1024};const writer=createMetadataAppliedShardStore(opts);const records={};
  for(let i=0;i<scale.applied;i++)records['a'+i]={id:'a'+i,data:{title:'작품 '+i,synopsis:'소개 내용 '.repeat(380)+i},aliases:['id'+i]};
  writer.initializeEmpty();writer.markAll(records);const manifest=await writer.flush(records,1,1);fs.writeFileSync(path.join(dir,'applied.json'),JSON.stringify(manifest));
  const reader=createMetadataAppliedShardStore(opts);const loaded=reader.load(manifest).applied;const unchangedId=Object.keys(loaded).find(k=>reader.shardIndexForId(k)===0),unchanged=loaded[unchangedId];const changed=Object.keys(loaded).find(k=>k!==unchangedId&&reader.shardIndexForId(k)===0);const before=reader.getStats();const deltaStarted=performance.now();
  loaded[changed].data.synopsis='변경된 시놉시스';reader.markRecord(changed);const committed=await reader.flush(loaded,2,2);const after=reader.getStats();const delta={current:{ms:performance.now()-deltaStarted,lazyLoads:after.synopsisLazyLoads-before.synopsisLazyLoads}};assert.equal(after.sqliteSerializedRecords-before.sqliteSerializedRecords,1);assert.equal(after.synopsisLazyLoads,before.synopsisLazyLoads,'delta flush must not hydrate unchanged compact rows');assert.equal(loaded[unchangedId],unchanged);assert.equal(loaded[changed].data.synopsis,'변경된 시놉시스');assert.equal(loaded[unchangedId].data.synopsis,'소개 내용 '.repeat(380)+unchangedId.slice(1));
  if(process.env.TXT_READER_QA_METADATA_BASELINE_ROOT){
    const oldCreate=require(path.join(process.env.TXT_READER_QA_METADATA_BASELINE_ROOT,'server/services/metadata-applied-shard-store')).createMetadataAppliedShardStore;
    const old=oldCreate(opts),oldRecords=old.load(manifest).applied,oldBefore=old.getStats();const start=performance.now();oldRecords[changed].data.synopsis='변경된 시놉시스';old.markRecord(changed);await old.flush(oldRecords,2,2);delta.baseline={ms:performance.now()-start,lazyLoads:old.getStats().synopsisLazyLoads-oldBefore.synopsisLazyLoads};
  }
  const restarted=createMetadataAppliedShardStore(opts).load(committed).applied;assert.equal(restarted[changed].data.synopsis,'변경된 시놉시스');assert.equal(restarted[unchangedId].data.synopsis,unchanged.data.synopsis);
  const cand=createMetadataCandidateShardStore({baseDir:path.join(dir,'candidate'),shardCount:8,sqlite:true});const candidates={};for(let i=0;i<scale.candidate;i++)candidates['c'+i]={id:'c'+i,workKey:'w'+(i%650),updatedAt:new Date(1700000000000+(i%123)*1000).toISOString(),data:{synopsis:'후보 소개 '.repeat(160)+i}};
  cand.initializeEmpty();cand.markAll(candidates);const cm=await cand.flush(candidates,1,1);fs.writeFileSync(path.join(dir,'candidate.json'),JSON.stringify(cm));
  console.log(JSON.stringify({scale,delta}));
}
async function main(){
 if(process.argv[2]==='child')return child(process.argv[3],process.argv[4],process.argv[5]);
 if(process.argv[2]==='prepare')return prepare(process.argv[3]);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1186-meta-'));
 try{
  const prep=spawnSync(process.execPath,[__filename,'prepare',dir],{encoding:'utf8',timeout:90000});assert.equal(prep.status,0,prep.stderr||prep.stdout);const {scale,delta}=JSON.parse(prep.stdout.trim().split('\n').at(-1));
  const run=(source,mode)=>{const r=spawnSync(process.execPath,['--expose-gc',__filename,'child',source,dir,mode],{encoding:'utf8',timeout:90000});assert.equal(r.status,0,r.stderr||r.stdout);return JSON.parse(r.stdout.trim().split('\n').at(-1));};
  const result={};for(const mode of ['applied','candidate']){const file=sql.filename(path.join(dir,mode));const beforeHash=fileDigest(file);const current=run(root,mode),repeat=run(root,mode);assert.equal(current.hash,repeat.hash);const base=process.env.TXT_READER_QA_METADATA_BASELINE_ROOT;let old=null;if(base){old=run(base,mode);for(const field of ['hash','count','seen','removed','logicalBytes'])assert.equal(current[field],old[field],mode+' '+field);}assert.equal(beforeHash,fileDigest(file));result[mode]={current,repeat,baseline:old};}
  console.log(JSON.stringify({pass:'v1186-metadata-resident',rowOrder:true,byteLimit:true,missingSnapshot:true,missingMember:true,deltaNoHydration:true,restartParity:true,applied:scale.applied,candidates:scale.candidate,delta,results:result}));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
