import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(resolve(process.argv[2],n)).href);
const {LocalReaderApi}=await load('scripts/rebuild/local/reader-api.mjs');
const {createOfflineImageReadGate}=await load('scripts/rebuild/core/offline-store.mjs');
const {createCommittedChunkPublisher}=await load('provisional-reader.mjs');
const {createProvisionalSnapshot}=await load('provisional-session.mjs');
const {refreshProvisionalReader}=await load('provisional-refresh.mjs');
const {splitContentBlocks}=await load('scripts/rebuild/features/reader/text-blocks.mjs');
const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
// Actual gate, with deliberately stalled underlying work. The queued jobs
// settle before the running read finishes; no extra work starts after close.
for(const limit of [1,2]){
 const gate=createOfflineImageReadGate(limit),hold=deferred();let starts=0;
 const running=Array.from({length:limit},()=>gate(async()=>{starts++;await hold.promise;return 'done';},()=>true));
 await tick();assert.equal(starts,limit);
 const queued=Array.from({length:100},()=>gate(()=>{starts++;return 'unexpected';},()=>true));
 gate.close();gate.close();assert.deepEqual(await Promise.all(queued),Array(100).fill(false));
 assert.equal(await gate(()=>{starts++;},()=>true),false);assert.equal(starts,limit);
 hold.resolve();assert.deepEqual(await Promise.all(running),Array(limit).fill('done'));await tick();assert.equal(starts,limit);
}
{
 const gate=createOfflineImageReadGate(1);let calls=0;const pending=gate(()=>++calls,()=>true);gate.close();assert.equal(await pending,false);assert.equal(calls,0);
}
// Disposing real API instance closes both gates and prevents post-exit
// illustration bookkeeping or a response to an unsignalled request.
{
 const api=new LocalReaderApi({deviceId:'qa'}),hold=deferred();let starts=0;
 const running=[api.comicRead(async()=>{starts++;await hold.promise;},()=>true),...Array.from({length:2},()=>api.illustrationRead(async()=>{starts++;await hold.promise;},()=>true))];await tick();
 const waiting=[api.comicRead(()=>++starts,()=>true),api.illustrationRead(()=>++starts,()=>true)];
 api.standaloneDirect=Promise.resolve({});api.standaloneProvisionalCandidate={};api.dispose();
 assert.equal(api.standaloneDirect,null);assert.equal(api.standaloneProvisionalCandidate,null);assert.deepEqual(await Promise.all(waiting),[false,false]);assert.equal(starts,3);
 assert.equal(await api.illustration({},0),null);assert.equal(api.legacyIllustrationKeys.size,0);hold.resolve();await Promise.all(running);
}
{
 const api=new LocalReaderApi({deviceId:'qa'}),hold=deferred();const id='local-'+'a'.repeat(64);
 globalThis.location=new URL('https://app.invalid/local-reader.html');api.book=()=>hold.promise;
 const result=api.request('/api/novels/'+id+'/meta');api.dispose();hold.resolve({book:{id},manifest:{}});await assert.rejects(result,{name:'AbortError'});
}
// Use actual verified immutable prefix snapshots, not a fake proof.
const parts=['First chapter.\n\n','Second chapter.\n\n'],text=parts.join(''),chunks=[];let chars=0,blocks=0;
const add=part=>{const n=splitContentBlocks(part).length;chunks.push({chunk:chunks.length+1,charStart:chars,charEnd:chars+part.length,blockStart:blocks,blockCount:n});chars+=part.length;blocks+=n;};
const publish=createCommittedChunkPublisher(chunks,(a,b)=>text.slice(a,b),()=>true);
add(parts[0]);const old=await createProvisionalSnapshot(publish(),{token:'a'.repeat(64),name:'Novel.txt',encoding:'utf-8',at:5});
add(parts[1]);const next=await createProvisionalSnapshot(publish(),{token:'b'.repeat(64),name:'Novel.txt',encoding:'utf-8',at:5,previous:old});
function fixture(){const api=new LocalReaderApi({deviceId:'qa'});api.standaloneDirect=Promise.resolve(old);const hold=deferred(),entered=deferred();let calls=0,commits=0;
 const state={standaloneProvisional:true,current:{novel:old.book,contentHash:old.book.contentHash},loadedChunks:new Map([[1,{}]])};
 const app={api,state,reader:{getViewportAddress:()=>({fileCharIndex:5}),async openNovel(book){calls++;entered.resolve();await hold.promise;state.current={novel:book,contentHash:book.contentHash};return state.current;}}};
 return {api,hold,entered,app,get calls(){return calls;},get commits(){return commits;},refresh:()=>refreshProvisionalReader(app,old,next,{active:()=>true,commit:()=>{commits++;return true;}})};
}
{
 const f=fixture();const refresh=f.refresh();await f.entered.promise;f.api.dispose();f.hold.resolve();assert.equal(await refresh,'failed');assert.equal(f.api.standaloneDirect,null);assert.equal(f.api.standaloneProvisionalCandidate,null);assert.equal(f.commits,0);assert.equal(f.calls,1);
}
{
 const f=fixture();const a=f.refresh(),b=f.refresh();await f.entered.promise;assert.equal(await b,'unsupported');f.hold.resolve();assert.equal(await a,'committed');assert.equal(f.commits,1);assert.equal(f.calls,1);f.api.dispose();
}
console.log(JSON.stringify({pass:'stage115-reader-lifecycle',queuedCancelled:200,gateCloseBeforeStart:true,apiDispose:true,staleResponseBlocked:true,provisionalDisposeRace:true,concurrentRefreshBlocked:true,browser:false}));
