import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(resolve(process.argv[2],n)).href);
const {buildUnifiedFolders,unifiedFacets}=await load('unified-filters.mjs');
const {createShelfSnapshot}=await load('shelf-tools.mjs');
const {canOfferStoredCopy}=await load('remote-library-ui.mjs');
const {LocalReaderApi}=await load('scripts/rebuild/local/reader-api.mjs');
const books=Array.from({length:12510},(_,i)=>({kind:'ordinary',id:String(i),title:'Book '+i,author:'Author '+i,folderPath:'Folder '+i%171,tags:['Tag '+i%10],origins:['local']}));
const allTree=buildUnifiedFolders(books),ordinaryTree=buildUnifiedFolders(books,'ordinary');
assert.strictEqual(buildUnifiedFolders(books),allTree);assert.equal(allTree.get('').count,12510);assert.equal(ordinaryTree.get('').count,12510);
buildUnifiedFolders(books,'linked');assert.notStrictEqual(buildUnifiedFolders(books,'ordinary'),ordinaryTree);
const allFacets=unifiedFacets(books),linkedFacets=unifiedFacets(books,'linked');assert.strictEqual(unifiedFacets(books),allFacets);assert.equal(allFacets.author.length,12510);assert.equal(linkedFacets.author.length,0);
const other=unifiedFacets(books,'ordinary');assert.notStrictEqual(unifiedFacets(books),allFacets);assert.equal(other.author.length,12510); // >25,000 combined
const fresh=books.slice(1);assert.equal(buildUnifiedFolders(fresh).get('').count,12509);assert.equal(unifiedFacets(fresh).author.length,12509);
let time=0,reads=0;const snap=createShelfSnapshot(()=>{if(++reads===2)throw Error('temporary failure');return {reads};},{ttl:30,now:()=>time});
assert.equal((await snap.get()).reads,1);time=30;await assert.rejects(snap.get(),/temporary failure/);assert.equal((await snap.get()).reads,3);
for(const prefix of ['Cloud library','Remote library'])for(const code of [502,503,504])assert(canOfferStoredCopy(Error(`${prefix} HTTP ${code}`)));
for(const err of [Error('Cloud library HTTP 401'),Error('Cloud library HTTP 403'),Error('Remote library HTTP 404'),Error('Cloud library HTTP 429'),Error('Remote revision or account changed'),Error('Google OAuth HTTP 503'),Error('Cloud library HTTP 503 (authorization expired)'),new TypeError('Failed to fetch'),new DOMException('Timed out','TimeoutError')])assert(!canOfferStoredCopy(err));
const cancelled=new AbortController();cancelled.abort();assert(!canOfferStoredCopy(Error('Cloud library HTTP 503'),cancelled.signal));
function fixture(){
 let seq=0,calls=0;const frames=new Map(),timers=new Map(),chunk={chunk:1},state={token:'1'};
 const win={requestAnimationFrame(fn){frames.set(++seq,fn);return seq;},cancelAnimationFrame(id){frames.delete(id);},setTimeout(fn){timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);}};
 const api=new LocalReaderApi({deviceId:'test'});const app={state:{loadedChunks:new Map([[1,chunk]])},els:{reader:{ownerDocument:{defaultView:win},querySelectorAll:()=>[]}}};api.attach(app);
 const pages=[{page:{localComicIndex:0},state,key:'one',load:async()=>{calls++;return {src:'blob:test',bytes:1};}}];
 const ctrl=new AbortController();const drain=queue=>{for(const [id,fn] of [...queue]){queue.delete(id);fn();}};
 return {api,app,chunk,state,pages,ctrl,frames,timers,drain,get calls(){return calls;}};
}
{
 const f=fixture();f.api.finishDeferredComicPages(f.pages,f.chunk,f.ctrl.signal);f.api.finishDeferredComicPages(f.pages,f.chunk,f.ctrl.signal);assert.equal(f.frames.size,1);assert.equal(f.api.standaloneComicJobs.size,1);f.api.dispose();assert.equal(f.frames.size,0);assert.equal(f.api.standaloneComicJobs.size,0);assert.equal(f.calls,0);
}
{
 const f=fixture();f.api.finishDeferredComicPages(f.pages,f.chunk,f.ctrl.signal);f.drain(f.frames);assert.equal(f.timers.size,1);f.ctrl.abort();assert.equal(f.timers.size,0);assert.equal(f.api.standaloneComicJobs.size,0);assert.equal(f.calls,0);f.api.dispose();
}
{
 const f=fixture();f.api.finishDeferredComicPages(f.pages,f.chunk,f.ctrl.signal);f.drain(f.frames);f.app.state.loadedChunks.clear();f.drain(f.timers);assert.equal(f.calls,0);assert.equal(f.api.standaloneComicJobs.size,0);f.api.dispose();
}
{
 const f=fixture();f.api.finishDeferredComicPages(f.pages,f.chunk,f.ctrl.signal);f.drain(f.frames);f.drain(f.timers);await new Promise(r=>setImmediate(r));assert.equal(f.calls,1);assert.equal(f.state.src,'blob:test');assert.equal(f.api.standaloneComicJobs.size,0);f.api.dispose();
}
{
 const f=fixture();let complete;f.pages[0].load=()=>new Promise(r=>{complete=r;});f.api.finishDeferredComicPages(f.pages,f.chunk,f.ctrl.signal);f.drain(f.frames);f.drain(f.timers);f.api.dispose();complete({src:'blob:late',bytes:1});await new Promise(r=>setImmediate(r));assert.equal(f.state.src,undefined);assert.equal(f.api.standaloneComicJobs.size,0);
}
console.log(JSON.stringify({pass:'stage108',catalog:books.length,projectionReuse:true,projectionBudget:true,expiredSnapshotRetry:true,explicitTransientErrorsOnly:true,deferredComicJobs:5}));
