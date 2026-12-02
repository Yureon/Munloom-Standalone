import assert from 'node:assert/strict';
import fs from 'node:fs';
import {LocalReaderApi} from '../../public/scripts/rebuild/local/reader-api.mjs';
import {openLocalComic,localComicContent} from '../../public/scripts/rebuild/local/cbz-import.mjs';
import {readerLoadedChunkLimit} from '../../public/scripts/rebuild/features/reader/chunk-window.mjs';
import {zip} from '../test-fixtures/illustrated-zip.mjs';
globalThis.location={origin:'https://reader.test'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WluI1sAAAAASUVORK5CYII=','base64');
const file=new File([zip(Object.fromEntries(Array.from({length:80},(_,i)=>[`page-${i+1}.png`,png])))],'test.cbz');
const comic=await openLocalComic(file),id='local-'+'a'.repeat(64),book={id,title:'comic',isComic:true,contentHash:'a'.repeat(64),chars:240};
const archive=localComicContent(book,comic.count);let reads=0,active=0,peak=0;
const wrapped={count:comic.count,async readPage(...args){reads++;active++;peak=Math.max(peak,active);try{return await comic.readPage(...args);}finally{active--;}}};
class Fixture extends LocalReaderApi{async book(){return {book,comic:wrapped,...archive};}}
const api=new Fixture({deviceId:'test'}),loadedChunks=new Map();let mounted=[],viewer=[];
const image=src=>({getAttribute:()=>src,currentSrc:src,dataset:{readerImageSource:src},src});
const app={api,state:{loadedChunks,current:{novel:book},readerVirtual:{rowElementPool:new Map()}},els:{reader:{querySelectorAll:()=>mounted,ownerDocument:{querySelectorAll:()=>viewer}}}};api.attach(app);
const request=n=>api.request(`/api/novels/${id}/content?chunk=${n}`);
const payload=await request(1);assert(payload.__localComic);assert.equal(reads,0);assert.equal(payload.illustrations.length,4);assert(!payload.illustrations.some(i=>i.src));
const [a,b]=await Promise.all([api.prepareComicPayload(payload),api.prepareComicPayload(payload)]);assert.equal(reads,4);assert.equal(peak,1);assert.deepEqual(a.data.illustrations,b.data.illustrations);assert.equal(a.data.illustrations[0].width,1);assert.equal(a.data.illustrations[0].height,1);
const first=a.data.illustrations[0].src;assert.deepEqual(Buffer.from(await(await fetch(first)).arrayBuffer()),png);a.release();assert.equal(api.comicImageDiagnostics().urls,4);loadedChunks.set(1,b.data);b.release();assert.equal(api.comicImageDiagnostics().urls,4);
// Projection and viewer references must outlive eviction from the physical window.
mounted=[image(first)];viewer=[image(b.data.illustrations[1].src)];app.state.readerVirtual.rowElementPool.set('row',{el:{querySelectorAll:()=>[image(b.data.illustrations[2].src)]}});loadedChunks.clear();api.sweepComicImages();assert.equal(api.comicImageDiagnostics().urls,3);
const unpin=api.pinComicImage(first);mounted=[];viewer=[];app.state.readerVirtual.rowElementPool.clear();api.sweepComicImages();assert.equal(api.comicImageDiagnostics().urls,1);assert((await fetch(first)).ok);unpin();assert.equal(api.comicImageDiagnostics().urls,0);await assert.rejects(fetch(first));
let maxUrls=0;for(let i=1;i<=20;i++){const lease=await api.prepareComicPayload(await request(i));loadedChunks.set(i,lease.data);while(loadedChunks.size>8)loadedChunks.delete(loadedChunks.keys().next().value);lease.release();maxUrls=Math.max(maxUrls,api.comicImageDiagnostics().urls);}assert.equal(maxUrls,32);assert.equal(api.comicImageDiagnostics().urls,32);
const saved=await api.prepareComicPayload(await request(1));assert.notEqual(saved.data.illustrations[0].src,first);saved.release();assert.equal(api.comicImageDiagnostics().urls,32);
// A queued stale extraction must not start; the active extraction retains
// its slot until its actual asynchronous operation settles.
const originalRead=wrapped.readPage;let resume,entered;const started=new Promise(r=>entered=r),hold=new Promise(r=>resume=r);let blockedOnce=false;
wrapped.readPage=async(...args)=>{if(!blockedOnce){blockedOnce=true;entered();await hold;}return originalRead.apply(wrapped,args);};
const beforeQueue=reads,firstPending=api.prepareComicPayload(await request(1));await started;
const stale=new AbortController(),secondPending=api.prepareComicPayload(await request(2),{signal:stale.signal});const checked=assert.rejects(secondPending,{name:'AbortError'});await new Promise(r=>setImmediate(r));stale.abort();resume();const ready=await firstPending;ready.release();await checked;assert.equal(reads-beforeQueue,4);wrapped.readPage=originalRead;
const controller=new AbortController();controller.abort();await assert.rejects(api.prepareComicPayload(payload,{signal:controller.signal}),{name:'AbortError'});await assert.rejects(api.prepareComicPayload({...payload,contentHash:'b'.repeat(64)}));assert.equal(api.comicImageDiagnostics().leases,0);
assert.equal(readerLoadedChunkLimit(app),8);const costly={illustrations:Array.from({length:4},()=>({width:4000,height:4000,encodedBytes:10*1024**2}))};loadedChunks.set(1,costly);loadedChunks.set(2,costly);loadedChunks.set(3,costly);loadedChunks.set(4,costly);assert.equal(readerLoadedChunkLimit(app),4);assert.equal(readerLoadedChunkLimit({api:{isLocal:false},state:app.state}),2);api.dispose();assert.equal(api.comicImageDiagnostics().urls,0);
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){const dir='public/scripts/rebuild/bundles',chunks=fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).map(x=>fs.readFileSync(`${dir}/${x}`,'utf8'));for(const marker of ['prepareComicPayload','sweepComicImages','localComicIndex'])assert(chunks.some(x=>x.includes(marker)),`Missing compiled ${marker}`);}
console.log(JSON.stringify({pass:'v1198-local-comic-lifetime',realArchivePages:80,descriptorReads:0,peakExtraction:peak,sharedUrls:true,maxRetainedUrls:maxUrls,projectionViewerPoolProtected:true,revocation:true,revisionGuard:true,staleQueuedExtractionSkipped:true,viewerPreloadPin:true,softBudget:true}));
