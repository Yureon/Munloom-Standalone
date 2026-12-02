'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const fp=require('../../server/repositories/fingerprint-sqlite-store');
function child(source,dir){
 const Module=require('node:module'),load=Module._load;let decoder='real';
 try{require.resolve('iconv-lite',{paths:[source]});require.resolve('jschardet',{paths:[source]});}catch{decoder='utf8-fixture-stub';Module._load=function(request,parent,isMain){if(request==='./text-decoder-service'&&/library-content-fingerprint-service\.js$/.test(String(parent?.filename||'')))return {decodeTextBuffer:b=>({text:b.toString('utf8'),encoding:'utf8'})};return load.call(this,request,parent,isMain);};}
 const create=require(path.join(source,'server/services/library-content-fingerprint-service')).createLibraryContentFingerprintService;Module._load=load;
 const service=create({cachePath:path.join(dir,'cache.json'),libraryService:{safeJoinUnderLibrary:p=>path.join(dir,p)},backgroundWalkerEnabled:false,logger:{warn(){}}});
 assert.equal(service.getStatus().entryCount,16384);const sample=service.getCached({singlePath:'한글/작품123.txt'},{queueRefresh:false});assert(sample);assert.equal(sample.prefixSketch,Buffer.alloc(1024,123).toString('base64'));assert.equal(sample.middleSketch,'non-canonical-123');assert.equal(sample.sourceBytes,12345);
 global.gc();const heap=process.memoryUsage().heapUsed;const rss=process.resourceUsage().maxRSS;
 console.log(JSON.stringify({heap,rss,decoder,retained:service.getStatus().bootstrapSourceRetained??'legacy',sample}));return service.stop();
}
(async()=>{if(process.argv[2]==='child')return child(process.argv[3],process.argv[4]);const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1185-fp-'));try{
 const records=Object.create(null),now=Date.now();for(let i=0;i<16384;i++){const key=`한글/작품${i}.txt`;records[key]={relativePath:key,sourceBytes:12345,bytes:12345,mtimeMs:10,encoding:'utf8',prefixHash:'hash-'+i,prefixSketch:Buffer.alloc(1024,i%256).toString('base64'),middleSketch:'non-canonical-'+i,computedAt:now,verifiedAt:now};}
 const db=path.join(dir,'cache.json.gz.d');fp.write(db,records,Object.keys(records),{updatedAt:now,shardCount:32},true);const file=fp.filename(db);const before=fs.readFileSync(file);
 const run=source=>{const r=spawnSync(process.execPath,['--expose-gc',__filename,'child',source,dir],{encoding:'utf8',timeout:60000});assert.equal(r.status,0,r.stderr||r.stdout);return JSON.parse(r.stdout.trim().split('\n').at(-1));};
 const a=run(root),b=run(root);assert.equal(a.retained,false);assert.deepEqual(a.sample,b.sample);assert(before.equals(fs.readFileSync(file)),'read-only restart must not rewrite DB');
 let comparison=null;if(process.env.TXT_READER_QA_FINGERPRINT_BASELINE_ROOT){const old=run(process.env.TXT_READER_QA_FINGERPRINT_BASELINE_ROOT);assert.deepEqual(old.sample,a.sample);comparison={baselineHeap:old.heap,baselinePeakRssKiB:old.rss,currentHeap:a.heap,currentPeakRssKiB:a.rss};}
 console.log(JSON.stringify({pass:'v1185-fingerprint-bootstrap',records:16384,sourceReleased:true,restartParity:true,dbUnchanged:true,comparison,decoder:a.decoder}));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
