'use strict';
// Compare the actual prior release with the new service/worker/cache pipeline.
// Run with real npm dependencies for release qualification.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Worker}=require('node:worker_threads');
const baseline=process.env.TXT_READER_QA_CONTENT_BASELINE_ROOT;
if(!baseline)throw Error('Set TXT_READER_QA_CONTENT_BASELINE_ROOT to extracted v1173 release');
const current=path.resolve(__dirname,'../..');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'v1174-content-parity-'));
const old=require(path.join(baseline,'server/services/content-service')).createContentService({chunkIndexDir:path.join(temp,'old-index'),workerThreadsEnabled:false});
const next=require(path.join(current,'server/services/content-service')).createContentService({chunkIndexDir:path.join(temp,'new-index'),workerThreadsEnabled:false});
const optionKeys=['removeNoise','chapterSpacing','collapseBreaks','splitDense','dialogueBreak','paragraphOptimize','aggressive'];
const opts=mask=>Object.fromEntries(optionKeys.map((k,i)=>[k,!!(mask&(1<<i))]));
const fixtures=['','\uFEFF','A\r\u200b\nB','제 1화\r\n한글 문장입니다.다음 문장입니다.\r\n\r\n"대사입니다." 이어지는 설명입니다.','광\uE0001\uE001고\nht\uE0002\uE001tps://x\n정상\uE0003\uE001 문장','짧은 줄\n다음 줄\n프롤로그\n본문.다음','A\t \u2028B\u00a0\u2029C\n😀\ud800\u200d\n','제 1화\r\n문장이 너무 붙어있다.다음이다. \r\n\r\n'.repeat(300),'문장입니다.다음 문장입니다. '.repeat(1000)];
async function callWorker(root,payload){const w=new Worker(path.join(root,'server/workers/content-entry-worker.js'));try{return await new Promise((resolve,reject)=>{w.once('error',reject);w.once('message',m=>m.ok?resolve(m.result):reject(Error(m.error.message)));w.postMessage({id:1,payload});});}finally{await w.terminate();}}
async function main(){let formatCases=0,workerCases=0;for(const t of fixtures)for(let mask=0;mask<128;mask++)for(const preservePositionMarkers of [false,true]){const o=opts(mask);assert.deepEqual(next.formatNovelText(t,o,{preservePositionMarkers}),old.formatNovelText(t,o,{preservePositionMarkers}));formatCases++;}
 const file=path.join(temp,'novel.txt');fs.writeFileSync(file,'\uFEFF'+('제 1화\r\n한글 문장입니다.다음 문장입니다.\r\n\r\n😀 끝.\r\n').repeat(9000),'utf8');const st=fs.statSync(file);const statSig=[st.size,Math.floor(st.mtimeMs),st.ino,st.dev].join(':');
 for(const mask of [0,15,127]){const payload={filePath:file,statSig,preprocessOptions:opts(mask),chunkSize:4093,chunkBoundaryLookahead:12000,maxTextFileBytes:16*1024*1024,optionKey:'case-'+mask};const a=await callWorker(baseline,payload),b=await callWorker(current,payload);for(const key of ['text','textHash','chunkBounds','formatStats','sourceEncoding'])assert.deepEqual(b[key],a[key]);workerCases++;
 const pa={...payload,storageMode:'normalized-disk-cache',normalizedContentDir:path.join(temp,'old-disk')},pb={...pa,normalizedContentDir:path.join(temp,'new-disk')};const ad=await callWorker(baseline,pa),bd=await callWorker(current,pb);for(const key of ['cacheKey','textHash','totalChars','totalChunks','formatStats','sourceEncoding'])assert.deepEqual(bd[key],ad[key]);const descriptor=(root,key)=>path.join(root,key.slice(0,2),key);const ap=descriptor(pa.normalizedContentDir,ad.cacheKey),bp=descriptor(pb.normalizedContentDir,bd.cacheKey);assert(fs.readFileSync(ap+'.text').equals(fs.readFileSync(bp+'.text')));for(const ext of ['.index.json','.meta.json']){const a=JSON.parse(fs.readFileSync(ap+ext)),b=JSON.parse(fs.readFileSync(bp+ext));delete a.createdAt;delete b.createdAt;assert.deepEqual(b,a,ext+' differs');}assert.equal(b.text,fs.readFileSync(bp+'.text').toString('utf16le'));workerCases++;}
 console.log(JSON.stringify({pass:'v1174-content-pipeline-parity-pass',formatCases,workerCases,priorRelease:true,decoderStub:process.env.TXT_READER_QA_DECODER_STUB==='1'}));}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{old.closeWorkerPool();next.closeWorkerPool();fs.rmSync(temp,{recursive:true,force:true});});
