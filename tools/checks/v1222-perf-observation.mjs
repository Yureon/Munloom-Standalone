import assert from 'node:assert/strict';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import {createLibraryShelfSearchIndex} from '../../server/services/library-shelf-search-index.js';
import {createChapterSpreadIndex,CHAPTER_SPREAD_LIMIT} from '../../public/scripts/rebuild/features/reader/chapter-spread-index.mjs';
const rounds=Number(process.env.TXT_READER_QA_PERF_ROUNDS||30);assert(Number.isInteger(rounds)&&rounds>=5&&rounds<=600);
const pct=(xs,p)=>{const sorted=[...xs].sort((a,b)=>a-b);return +sorted[Math.max(0,Math.ceil(sorted.length*p)-1)].toFixed(3)};
const stats=xs=>({count:xs.length,p50Ms:pct(xs,.5),p95Ms:pct(xs,.95),maxMs:pct(xs,1)});
const delay=monitorEventLoopDelay({resolution:10});delay.enable();
const rows=Array.from({length:12510},(_,i)=>({id:'n'+i,title:'작품 '+i+' alpha group'+(i%10),author:'fixture',tags:['novel']}));
const search=createLibraryShelfSearchIndex(),queries=Array.from({length:10},(_,i)=>'group'+i),latency=[],pages=[];
const cursor=i=>({rowId:`${Math.floor(i/4)+1}:b:0`,fileChar:i*1000,phase:0,kind:'text-glyph',sourceChunk:Math.floor(i/4)+1});
const scope={current:{},session:1,chapter:{},hash:'fixture',layout:'820x500',origin:0,first:1,last:1000};
const yieldLoop=()=>new Promise(r=>setTimeout(r,15));
const mem=()=>{if(global.gc)global.gc();const {heapUsed,rss,arrayBuffers}=process.memoryUsage();return {heapUsed,rss,arrayBuffers}};
await yieldLoop();const before=mem();let peak=before.rss;const started=performance.now();
for(let n=0;n<rounds;n++){
 for(const q of queries){const t=performance.now();const result=search.filterBase(rows,q,{revision:'fixture'});latency.push(performance.now()-t);assert.equal(result.length,1251);}
 const t=performance.now(),index=createChapterSpreadIndex();index.ensure(scope);assert(index.seed(cursor(0)));
 for(let i=1;i<=2400;i++){assert(index.record(cursor(i-1),cursor(i)));assert(index.diagnostics().count<=CHAPTER_SPREAD_LIMIT);}
 assert(index.finish(cursor(2400)));assert.equal(index.previous(cursor(2400)).fileChar,2399000);pages.push(performance.now()-t);
 peak=Math.max(peak,process.memoryUsage().rss);await yieldLoop();
}
const after=mem();await yieldLoop();delay.disable();console.log(JSON.stringify({fixture:'synthetic-shelf-and-chapter-index',node:process.version,platform:process.platform,arch:process.arch,rounds,libraryRows:rows.length,pageStartsPerRound:2401,elapsedMs:Math.round(performance.now()-started),search:stats(latency),chapterIndex:stats(pages),memory:{before,after,peakSampledRss:peak,gcExposed:typeof global.gc==='function'},eventLoop:{p95Ms:+(delay.percentile(95)/1e6).toFixed(3),maxMs:+(delay.max/1e6).toFixed(3)},scope:'not full HTTP service, device battery, or production load'},null,2));
