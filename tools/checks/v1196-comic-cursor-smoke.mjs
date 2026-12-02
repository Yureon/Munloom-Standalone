import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {createComicHalfNavigator,normalizeComicHalfCursor} from '../../public/scripts/rebuild/features/reader/control-prefs.mjs';
import {openOptionsFromSnapshot} from '../../public/scripts/rebuild/features/library-paths.mjs';
import {sameBookmarkPosition} from '../../public/scripts/rebuild/features/bookmarks.mjs';
const require=createRequire(import.meta.url);
const {normalizeProgressSnapshotInput,normalizeProgressStateInput}=require('../../server/services/state-normalizer-progress');
const {sanitizeBookmarkList}=require('../../server/services/state-normalizer-lists');
const hash='a'.repeat(64),id='cbz-page-8';
const cursor={id,contentHash:hash,side:'right'};
const row={dataset:{chunk:'1',block:'7'}},image={complete:true,naturalWidth:1600,naturalHeight:1000,dataset:{},isConnected:true};
let support=true;
const rect={top:0,bottom:400,height:400};
const figure={dataset:{illustrationId:id},querySelector:()=>image,closest:()=>row,getBoundingClientRect:()=>rect};
const app={state:{current:{novel:{id:'comic',isComic:true},contentHash:hash},readerSessionId:1,prefs:{imageReaderControls:{readerReadingMode:'paged',readerPageCount:1,imageSplit:true}}},els:{reader:{getBoundingClientRect:()=>rect,ownerDocument:{defaultView:{CSS:{supports:()=>support}}}},content:{querySelectorAll:()=>[figure]}}};
const nav=createComicHalfNavigator(app),address={chunk:1,blockIndex:7};
nav.sync();assert(nav.canStep(1));assert(!nav.canStep(-1));assert(nav.step(1));assert(!nav.canStep(1));assert(nav.canStep(-1));assert.deepEqual(nav.capture(address),cursor);assert.equal(nav.capture({...address,blockIndex:6}),null);
const snap={novelId:'comic',episodeId:null,chunk:1,blockIndex:7,globalBlockIndex:7,ratio:.5,comicHalfCursor:cursor};
assert.deepEqual(normalizeProgressSnapshotInput(snap).comicHalfCursor,cursor);
assert.deepEqual(normalizeProgressStateInput({lastRead:snap,byNovel:{comic:snap},readMeta:{'comic-single':snap}}).byNovel.comic.comicHalfCursor,cursor);
assert.deepEqual(sanitizeBookmarkList([{...snap,id:'bookmark-1'}])[0].comicHalfCursor,cursor);
const restore=openOptionsFromSnapshot({},snap);assert.deepEqual(restore.comicHalfCursor,cursor);assert.equal(restore.globalBlockIndex,7);
app.state.current={...app.state.current};app.state.readerSessionId++;assert.equal(nav.capture(address),null);assert(nav.restore(restore.comicHalfCursor));assert.equal(image.dataset.comicHalf,'right');
app.state.prefs.imageReaderControls={...app.state.prefs.imageReaderControls,imageDirection:'rtl'};assert(nav.restore(cursor));assert.equal(image.dataset.comicHalf,'right');assert(nav.canStep(1));
image.complete=false;app.state.readerSessionId++;assert(nav.restore({...cursor,side:'left'}));assert.equal(image.dataset.comicHalf,undefined);image.complete=true;nav.sync();assert.equal(image.dataset.comicHalf,'left');
assert(!nav.restore({...cursor,contentHash:'b'.repeat(64)}));assert.equal(image.dataset.comicHalf,'left');
assert(!nav.restore({...cursor,id:'cbz-page-9'}));support=false;assert(!nav.restore(cursor));assert.equal(nav.capture(address),null);
for(const invalid of [null,[],{...cursor,id:'../a'},{...cursor,side:'middle'},{...cursor,contentHash:'invalid'}]){
 assert.equal(normalizeComicHalfCursor(invalid),null);assert(!Object.hasOwn(normalizeProgressSnapshotInput({...snap,comicHalfCursor:invalid}),'comicHalfCursor'));
 assert(!Object.hasOwn(sanitizeBookmarkList([{...snap,comicHalfCursor:invalid}])[0],'comicHalfCursor'));
}
assert(!Object.hasOwn(normalizeProgressSnapshotInput({novelId:'comic'}),'comicHalfCursor'));
assert(sameBookmarkPosition(snap,{...snap}));assert(!sameBookmarkPosition(snap,{...snap,comicHalfCursor:{...cursor,side:'left'}}));assert(!sameBookmarkPosition(snap,{...snap,comicHalfCursor:undefined}));
const p=fs.readFileSync('public/scripts/rebuild/features/reader/progress.mjs','utf8');assert(p.includes('!canHalf(1)')&&p.includes('!canHalf(-1)')&&p.includes('snapshot.comicHalfCursor?JSON.stringify'));
const controller=fs.readFileSync('public/scripts/rebuild/features/reader/paged-mode.mjs','utf8');assert(controller.includes('options.onComicHalfMove?.(dir,source)'));
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const dir='public/scripts/rebuild/bundles',chunks=fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).map(x=>fs.readFileSync(`${dir}/${x}`,'utf8'));
 for(const marker of ['comicHalfCursor','restoreComicHalf','canStepComicHalf','--reader-comic-source-ratio'])assert(chunks.some(x=>x.includes(marker)),`Missing compiled ${marker}`);
}
console.log(JSON.stringify({pass:'v1196-comic-cursor',halfOrder:true,scope:true,revision:true,physicalCoordinateMatch:true,progressRoundtrip:true,bookmarkRoundtrip:true,resume:true,decodeDelay:true,invalidRejected:true,legacyCompatible:true}));
