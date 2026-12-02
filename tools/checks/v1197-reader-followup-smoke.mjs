import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {spawnSync} from 'node:child_process';import {createRequire} from 'node:module';
import {selectRelativeBookmark} from '../../public/scripts/rebuild/features/bookmarks.mjs';
import {createComicZoomMemory} from '../../public/scripts/rebuild/features/reader/control-prefs.mjs';
import {createOfflineImageReadGate} from '../../public/scripts/rebuild/core/offline-store.mjs';
import {usesDurableReaderChunkCache,readChunkPayloadFromCache,hasChunkPayloadInCache,writeChunkPayloadToCache} from '../../public/scripts/rebuild/features/reader/cache-store.mjs';
import {getAdaptivePrefetchRadius} from '../../public/scripts/rebuild/features/reader/prefetch-queue.mjs';
const require=createRequire(import.meta.url);
const hash='a'.repeat(64),base={globalBlockIndex:7,chunk:1};
const make=side=>({...base,comicHalfCursor:{id:'cbz-page-8',contentHash:hash,side}});
const left=make('left'),right=make('right'),previous={globalBlockIndex:6},next={globalBlockIndex:8};
const list=[right,next,previous,left],opts={contentHash:hash,direction:'ltr'};
assert.equal(selectRelativeBookmark(list,left,1,opts),right);assert.equal(selectRelativeBookmark(list,right,-1,opts),left);
assert.equal(selectRelativeBookmark(list,right,1,opts),next);assert.equal(selectRelativeBookmark(list,left,-1,opts),previous);
assert.equal(selectRelativeBookmark(list,right,1,{...opts,direction:'rtl'}),left);assert.equal(selectRelativeBookmark(list,left,-1,{...opts,direction:'rtl'}),right);
assert.equal(selectRelativeBookmark(list,left,1,{...opts,contentHash:'b'.repeat(64)}),next);
assert.equal(selectRelativeBookmark([left,right],base,1,opts),right);assert.equal(selectRelativeBookmark([left,right],left,-1,opts),right); // wrap
assert.equal(selectRelativeBookmark([previous,left,right],base,-1,opts),previous);
const app={state:{current:{novel:{id:'x',isComic:true}},readerSessionId:3,prefs:{imageReaderControls:{imageInlineZoom:true,imageRememberZoom:true}}}};
const memory=createComicZoomMemory(app);assert.equal(memory.read(),1);memory.remember(2);assert.equal(memory.read(),2);memory.remember(5);assert.equal(memory.read(),4);app.state.readerSessionId++;assert.equal(memory.read(),1);memory.remember(2);app.state.current.chapterView={};assert.equal(memory.read(),1);memory.remember(2);app.state.prefs.imageReaderControls.imageRememberZoom=false;assert.equal(memory.read(),1);memory.remember(2);app.state.prefs.imageReaderControls.imageRememberZoom=true;assert.equal(memory.read(),1);memory.remember(3);memory.clear();assert.equal(memory.read(),1);
// Real asynchronous gate: held transactions are never counted as finished
// until they actually settle. Stale jobs do not open a transaction.
let active=0,peak=0,started=[];const releases=[];const gate=createOfflineImageReadGate(2);let valid=true;
const read=(id,current=()=>true)=>gate(()=>new Promise(resolve=>{started.push(id);active++;peak=Math.max(peak,active);releases.push(()=>{active--;resolve(id);});}),current);
const a=read(1),b=read(2),c=read(3,()=>valid),d=read(4);await Promise.resolve();assert.deepEqual(started,[1,2]);valid=false;releases.shift()();assert.equal(await a,1);await new Promise(r=>setImmediate(r));assert.equal(await c,false);assert.deepEqual(started,[1,2,4]);releases.shift()();releases.shift()();assert.deepEqual(await Promise.all([b,d]),[2,4]);assert.equal(peak,2);
assert.equal(getAdaptivePrefetchRadius(app,{radius:10}),2);app.api={isLocal:true};assert.equal(getAdaptivePrefetchRadius(app,{radius:10}),0);assert(!usesDurableReaderChunkCache(app,app.state.current));assert.equal(await readChunkPayloadFromCache(app,app.state.current,1),null);assert.equal(await hasChunkPayloadInCache(app,app.state.current,1),false);assert.equal(await writeChunkPayloadToCache(app,app.state.current,1,{content:'x'}),false);app.state.current.novel.isComic=false;assert(usesDurableReaderChunkCache(app,app.state.current));assert.equal(getAdaptivePrefetchRadius(app,{radius:10}),10);
const result=spawnSync(process.execPath,['tools/checks/v1084-recovery-and-presets.js','--guard-only'],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);assert(result.stdout.includes('"entryRecoveryFixture":"pass"'));
// A generated Korean-only literal must not enter the authored-source catalog.
const root=fs.mkdtempSync(path.join(os.tmpdir(),'v1197-i18n-'));
try{for(const dir of ['server','public/scripts/rebuild/bundles','public/scripts/rebuild/.bundle-stage-test'])fs.mkdirSync(path.join(root,dir),{recursive:true});
 fs.writeFileSync(path.join(root,'public/scripts/rebuild/source.mjs'),'const text="실제 원문";');
 for(const dir of ['bundles','.bundle-stage-test'])fs.writeFileSync(path.join(root,'public/scripts/rebuild',dir,'chunk.mjs'),'const text="생성된 원문";');
 const {entries}=require('../i18n-source-catalog').collectSources(root);assert(entries.some(x=>x.key==='실제 원문'));assert(!entries.some(x=>x.key==='생성된 원문'));
}finally{fs.rmSync(root,{recursive:true,force:true});}
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const dir='public/scripts/rebuild/bundles',chunks=fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).map(x=>fs.readFileSync(`${dir}/${x}`,'utf8'));
 for(const marker of ['restoreComicInlineZoom','comicInlineZoom','comicHalfCursor'])assert(chunks.some(x=>x.includes(marker)),`Missing compiled ${marker}`);
}
console.log(JSON.stringify({pass:'v1197-reader-followup',bookmarkLtrRtl:true,legacyAndStaleFallback:true,zoomMemoryScope:true,offlineReadPeak:peak,staleReadSkipped:true,comicPrefetchRadius:2,guardFixture:true,generatedSourceExcluded:true}));
