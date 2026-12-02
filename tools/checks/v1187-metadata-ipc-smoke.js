'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {PassThrough}=require('node:stream');
const {writeCandidateFrames,createCandidateFrameReader}=require('../../server/services/metadata-candidate-ipc');
const {createMetadataCandidateShardStore}=require('../../server/services/metadata-candidate-shard-store');
const root=path.resolve(__dirname,'../..');
const opts={maxCandidates:20002,maxCandidatesPerWork:40,maxCandidateResidentBytes:48*1024*1024,maxInlineShardBytes:0};
const digest=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
async function frames(){
 const candidates=JSON.parse('{"2":{"id":"2","data":{"title":"한글😀\\n"}},"constructor":{"id":"constructor"},"__proto__":{"id":"__proto__"}}');
 candidates.large={id:'large',data:{synopsis:'긴 문장 😀\n'.repeat(40000)}};
 const result={candidates,seen:6,retained:4,removed:2,logicalBytes:1234567,warnings:['경고']};
 const stream=new PassThrough({highWaterMark:1024});const chunks=[];stream.on('data',b=>chunks.push(b));await writeCandidateFrames(stream,result);const data=Buffer.concat(chunks);
 const reader=createCandidateFrameReader(data.length,4);for(let i=0;i<data.length;i+=997)reader.push(data.subarray(i,i+997));const parsed=reader.finish();assert.deepEqual(parsed.result,result);assert.equal(parsed.bytes,data.length);assert.equal(Object.getPrototypeOf(parsed.result.candidates),Object.prototype);
 const bad=[data.subarray(0,data.length-1),Buffer.concat([data,Buffer.from('[]\n')]),Buffer.from('["a",{"id":"a"}]\n["a",{"id":"a"}]\n'),Buffer.from('["a",{"id":"b"}]\n'),Buffer.from('{"summary":{"retained":99,"seen":99,"removed":0,"logicalBytes":0,"warnings":[]}}\n'),Buffer.from('bad\n')];
 for(const value of bad)assert.throws(()=>{const r=createCandidateFrameReader(4*1024*1024,10);r.push(value);r.finish();},{code:'METADATA_CANDIDATE_BOOT_INVALID_JSON'});
 assert.throws(()=>createCandidateFrameReader(data.length-1,4).push(data),{code:'METADATA_CANDIDATE_BOOT_TOO_LARGE'});
 assert.throws(()=>createCandidateFrameReader(data.length,3).push(data),{code:'METADATA_CANDIDATE_BOOT_INVALID_JSON'});
 return {frameBytes:data.length,invalid:bad.length+2};
}
async function prepare(dir,count){
 const store=createMetadataCandidateShardStore({baseDir:dir,shardCount:8,sqlite:true});const candidates={};
 for(let i=0;i<count;i++){const id='candidate-'+i;candidates[id]={id,workKey:'work-'+(i%1000),updatedAt:new Date(1700000000000+i*1000).toISOString(),data:{title:'작품 '+i,synopsis:'한국어 소개와 emoji 😀\n'.repeat(35)+i}};}
 store.initializeEmpty();store.markAll(candidates);const manifest=await store.flush(candidates,1,1);fs.writeFileSync(path.join(dir,'fixture-manifest.json'),JSON.stringify(manifest));
}
async function read(source,dir,mode){
 const create=require(path.join(source,'server/services/metadata-candidate-shard-store')).createMetadataCandidateShardStore;
 const store=create({baseDir:dir,shardCount:8,sqlite:true});const manifest=JSON.parse(fs.readFileSync(path.join(dir,'fixture-manifest.json'),'utf8'));
 const start=performance.now();const r=mode==='sync'?store.loadBoundedIsolated(manifest,{},opts):await store.loadBoundedIsolatedAsync(manifest,{},opts);const ms=performance.now()-start;
 const peak=process.resourceUsage().maxRSS;global.gc();const heap=process.memoryUsage().heapUsed;
 console.log(JSON.stringify({hash:digest(r.candidates),retained:r.retained,seen:r.seen,removed:r.removed,logicalBytes:r.logicalBytes,ms,peak,heap,ipcBytes:r.ipcOutputBytes,parseMs:r.ipcParseMs}));
}
async function main(){
 if(process.argv[2]==='prepare')return prepare(process.argv[3],Number(process.argv[4]));
 if(process.argv[2]==='read')return read(process.argv[3],process.argv[4],process.argv[5]);
 const protocol=await frames(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1187-ipc-'));
 try{
 const baseline=process.env.TXT_READER_QA_METADATA_BASELINE_ROOT,count=baseline?20002:1200;
 function run(args){const r=spawnSync(process.execPath,['--expose-gc',__filename,...args],{encoding:'utf8',timeout:90000});assert.equal(r.status,0,r.stderr||r.stdout);return r.stdout.trim().split('\n').at(-1);}
 run(['prepare',dir,String(count)]);
 const cur=JSON.parse(run(['read',root,dir,'async'])),sync=JSON.parse(run(['read',root,dir,'sync']));
 const parity=(a,b)=>{for(const key of ['hash','retained','seen','removed','logicalBytes'])assert.equal(a[key],b[key],key);};parity(cur,sync);
 let comparison=null;if(baseline){const old=JSON.parse(run(['read',baseline,dir,'async'])),repeat=JSON.parse(run(['read',root,dir,'async']));parity(cur,old);parity(cur,repeat);comparison={baseline:old,current:cur,repeat};}
 const store=createMetadataCandidateShardStore({baseDir:dir,shardCount:8,sqlite:true});const manifest=JSON.parse(fs.readFileSync(path.join(dir,'fixture-manifest.json'),'utf8'));const c=new AbortController();const pending=store.loadBoundedIsolatedAsync(manifest,{}, {...opts,signal:c.signal});c.abort();await assert.rejects(pending,{code:'METADATA_CANDIDATE_BOOT_ABORTED'});
 assert.equal((await store.loadBoundedIsolatedAsync(manifest,{},opts)).retained,count);
 console.log(JSON.stringify({pass:'v1187-metadata-ipc',count,protocol,syncParity:true,abortRetry:true,comparison}));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
