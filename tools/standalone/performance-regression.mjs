// Deterministic correctness and work-count gates; wall times are diagnostic only.
// Usage: node --expose-gc tools/standalone/performance-regression.mjs CURRENT_SITE [BASELINE_SITE]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';
const roots=process.argv.slice(2);assert(roots.length===1||roots.length===2,'Expected current site and optional baseline site');
const compare=roots.length===2,warmup=compare?2:1,repetitions=compare?6:2;
const names=['current','baseline'].slice(0,roots.length),sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const versions=await Promise.all(roots.map(async(root,i)=>{
 const load=n=>import(pathToFileURL(path.resolve(root,n)).href);
 return {name:names[i],revision:JSON.parse(readFileSync(path.resolve(root,'standalone-assets.json'),'utf8')).revision,
 search:await load('unified-search.mjs'),filters:await load('unified-filters.mjs'),range:await load('remote-range.mjs'),text:await load('range-text.mjs'),cache:await load('text-cache.mjs'),sync:await load('reading-sync.mjs')};
}));
const median=a=>{const b=[...a].sort((x,y)=>x-y),i=b.length>>1;return b.length%2?b[i]:(b[i-1]+b[i])/2;};
console.log(JSON.stringify({kind:'environment',node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model,availableParallelism:os.availableParallelism(),gc:typeof global.gc==='function',warmup,repetitions,versions:versions.map(({name,revision})=>({name,revision})),timingGate:false}));
function timed(fn){const t=performance.now(),value=fn();return {value,ms:performance.now()-t};}
async function workload(name,run){
 const data=Object.fromEntries(names.map(n=>[n,[]]));let proof;
 for(let i=0;i<warmup+repetitions;i++)for(const v of i%2?[...versions].reverse():versions){
  global.gc?.();const {proof:actual,...metrics}=await run(v);if(proof===undefined)proof=actual;else assert.deepEqual(actual,proof,`${name}: output parity`);
  if(i>=warmup)data[v.name].push(metrics);
 }
 const summary=Object.fromEntries(names.map(n=>[n,Object.fromEntries(Object.keys(data[n][0]).map(k=>[k,median(data[n].map(x=>x[k]))]))]));
 console.log(JSON.stringify({kind:name,summary,samples:data,proof}));
}
const make=n=>Array.from({length:n},(_,i)=>({id:'local-'+i.toString(16).padStart(64,'0'),title:`작품 ${n-i} ${i%3===0?'판타지':'현대'}`,fileName:`소설 ${i}.txt`,author:`작가 ${i%500}`,folderPath:`장르 ${i%20}/작가 ${i%500}/분류 ${i%7}`,tags:[i%3===0?'판타지':'현대','태그 '+i%70],publicationStatus:i%2?'complete':'ongoing',addedAt:i}));
for(const n of compare?[1000,5000,10000]:[1000,10000]){
 const books=make(n),history={favorites:books.filter((_,i)=>i%10===0).map(b=>b.id)},snapshot={rows:books,revision:'1'};
 await workload(`shelf-${n}`,v=>{
  const {buildUnifiedIndex,createUnifiedOrdinaryProjection,searchUnifiedIndex,allowUnifiedRow}=v.search;
  const projection=createUnifiedOrdinaryProjection(),tracker=v.filters.createUnifiedAggregationTracker(),build=()=>buildUnifiedIndex(books,[],undefined,history,undefined,r=>allowUnifiedRow(r,{showAdultWorks:true}),{ordinaryProjection:projection,snapshot,aggregationTracker:tracker});
  const {value:index,ms:coldMs}=timed(build);assert.equal(index.length,n);
  const opts={browse:true,details:{tag:['판타지']},limit:48},filter=timed(()=>searchUnifiedIndex(index,'',opts));assert.equal(filter.value.total,Math.ceil(n/3));assert.equal(filter.value.rows.length,48);
  const page=timed(()=>searchUnifiedIndex(index,'',{...opts,offset:48}));assert.equal(page.value.offset,48);assert.equal(page.value.rows.length,48);assert(!page.value.rows.some(r=>filter.value.rows.some(s=>s.id===r.id)));
  const folders=timed(()=>v.filters.buildUnifiedFolders(index)),direct=timed(()=>searchUnifiedIndex(index,'',{browse:true,directFolder:true,folder:JSON.stringify(['ordinary','장르 1','작가 1','분류 1']),limit:48}));assert(direct.value.total>0);
  const warm=timed(build);assert.deepEqual(warm.value.map(r=>r.id),index.map(r=>r.id));
  const proof=sha({index:index.map(r=>r.id),filter:filter.value.rows.map(r=>r.id),page:page.value.rows.map(r=>r.id),folders:[...folders.value],direct:direct.value.rows.map(r=>r.id),total:direct.value.total});
  return {proof,coldMs,warmMs:warm.ms,filterMs:filter.ms,cachePageMs:page.ms,foldersMs:folders.ms,directMs:direct.ms};
 });
}
const span=256*1024,size=span*32,etag='"benchmark"',token='b'.repeat(64);
for(const [name,ranges] of [['same',Array(8).fill(0)],['paired',[0,0,1,1,2,2,3,3]],['distinct',[0,1,2,3,4,5,6,7]]])await workload(`range-${name}`,async v=>{
 let calls=0,bytes=0,active=0,peak=0;const reader=v.range.createRangeReader({name:'Fixture.txt',size,etag,token,request:async(a,b,s)=>{calls++;bytes+=b-a;active++;peak=Math.max(active,peak);try{await delay(5,undefined,{signal:s});return new Response(new Uint8Array(b-a).fill(a/span),{status:206,headers:{etag,'content-range':`bytes ${a}-${b-1}/${size}`}});}finally{active--;}}});
 try{const t=performance.now(),results=await Promise.all(ranges.map(n=>reader.readRange(n*span,(n+1)*span))),ms=performance.now()-t;assert(results.every(b=>b.size===span));const proof=await Promise.all(results.map(async(b,i)=>{const a=new Uint8Array(await b.arrayBuffer());assert(a.every(x=>x===ranges[i]));return a[0];}));assert(peak<=2);if(v.name==='current'){assert.equal(calls,new Set(ranges).size);assert.equal(bytes,calls*span);}return {proof,ms,calls,bytes,peak};}finally{reader.close();}
});
const line=Buffer.from('한글 소설 테스트 문장입니다. English text.\r\n');
for(const mib of compare?[1,8,32]:[1]){
 const raw=Buffer.alloc(Math.floor(mib*1024**2/line.length)*line.length);raw.fill(line);let calls=0;
 const file={size:raw.length,readRange:async(a,b)=>{calls++;return new Blob([raw.subarray(a,b)]);}};
 const r=await versions[0].text.scanRangeText(file,'audit',{encoding:'utf-8',progressive:true});const row={schema:1,id:'audit',size:raw.length,generation:'audit',hash:r.hash,encoding:r.encoding,chars:r.chars,bytes:r.chars*2,segments:r.segments,at:0};
 assert.equal(createHash('sha256').update(row.segments.join('')).digest('hex'),row.hash);
 await workload(`text-cache-${mib}MiB`,async v=>{calls=0;const t=performance.now();const hit=await v.cache.scanCachedRangeText(file,'audit',{cache:{get:async()=>row,touch:async()=>true},generation:'audit',checkpoint:null,progressive:true});const ms=performance.now()-t;assert.equal(hit.hash,r.hash);assert.deepEqual(hit.manifest,r.manifest);assert.equal(hit.readTextRange(0,Math.min(65536,hit.chars)),r.readTextRange(0,Math.min(65536,hit.chars)));assert.equal(calls,1);return {proof:sha(hit.manifest),ms,calls};});
}
const device='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',peer='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
for(const n of compare?[250,1000,1500]:[250]){
 const bookmarks=Array.from({length:n},(_,i)=>({id:'mark-'+i,novelId:'local-'+i.toString(16).padStart(64,'0'),title:'Bookmark '+i,chunk:i%15+1})).reverse(),base=versions[0].sync.reconcileReading({shared:{bookmarks,favorites:[]}},{deviceId:()=>device}),incoming=structuredClone(base.standaloneReadingSync.ledger);
 for(let i=0;i<incoming.rows.length;i+=5){const r=incoming.rows[i];r.value=null;r.clock+=n;r.device=peer;}
 await workload(`reading-sync-${n}`,v=>{const {value,ms}=timed(()=>v.sync.reconcileReading(base,{incoming}));assert.equal(value.shared.bookmarks.length,n-Math.ceil(n/5));return {proof:sha(value),ms};});
}
console.log(JSON.stringify({pass:'standalone-performance-regression',wallTimeIsDiagnostic:true,actualBrowser:false,realProvider:false}));
