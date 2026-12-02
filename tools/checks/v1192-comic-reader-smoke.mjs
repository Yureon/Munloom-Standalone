import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createRequire} from 'node:module';
import {zip} from '../test-fixtures/illustrated-zip.mjs';
import {IMAGE_DISPLAY_DEFAULTS,imageDisplayPrefs,patchImageDisplayPrefs,comicAutoCropForImage} from '../../public/scripts/rebuild/features/reader/control-prefs.mjs';
import {applyBlockManifest} from '../../public/scripts/rebuild/features/reader/coordinates.mjs';
import {exactComicPageCount} from '../../public/scripts/rebuild/features/reader/jump-panel.mjs';
import {comicSplitOrder,originalIllustrationUrl} from '../../public/scripts/rebuild/features/reader/illustration-viewer.mjs';
import {renderVirtualBodyHtml} from '../../public/scripts/rebuild/features/reader/virtual-row-renderer.mjs';
import {canonicalIllustration} from '../../public/scripts/rebuild/core/offline-store.mjs';
const require=createRequire(import.meta.url),{normalizeDevicePrefs}=require('../../server/services/state-normalizer-theme');
const {createIllustratedBundleService}=require('../../server/services/illustrated-bundle-service');
const {createNovelsImageRouteHandlers}=require('../../server/routes/novels-image-route-handlers');
const {setNoStore}=require('../../server/middleware/cache-policy');
const current={novel:{id:'comic',isComic:true}},app={state:{current,prefs:{},readerSessionId:1}};
for(const k of ['imageAdaptive','imageRememberZoom','imageAutoCrop'])assert.equal(IMAGE_DISPLAY_DEFAULTS[k],false);
patchImageDisplayPrefs(app,{imageAdaptive:true,imageAutoCrop:true,imageRememberZoom:true});assert.deepEqual(normalizeDevicePrefs(app.state.prefs).imageReaderControls,app.state.prefs.imageReaderControls);
assert.deepEqual(comicSplitOrder('rtl'),['right','left']);assert.deepEqual(comicSplitOrder('ltr'),['left','right']);
const rev='1'.repeat(64);const data={novelId:'comic',contentHash:rev,totalChars:90,totalBlocks:30,chunks:[{chunk:1,blockStart:0,blockCount:16,charStart:0,charEnd:48},{chunk:2,blockStart:16,blockCount:14,charStart:48,charEnd:90}]};
applyBlockManifest(app,data);assert.equal(exactComicPageCount(app),30);applyBlockManifest(app,{...data,chunks:[data.chunks[0],{...data.chunks[1],blockStart:17}]});assert.equal(exactComicPageCount(app),0);applyBlockManifest(app,data);app.state.current={novel:{id:'other',isComic:true}};assert.equal(exactComicPageCount(app),0);app.state.current=current;
// Actual auto-trim algorithm, instrumented canvas boundary. No geometry changes.
const pixel=new Uint8ClampedArray(100*100*4);for(let y=0;y<100;y++)for(let x=0;x<100;x++){const v=x>=10&&x<90&&y>=15&&y<85?90:255;pixel.set([v,v,v,255],(y*100+x)*4);}
let analyses=0;const createImage=src=>{const props=new Map();return {complete:true,naturalWidth:100,naturalHeight:100,currentSrc:src,closest:()=>true,style:{setProperty:(k,v)=>props.set(k,v),getPropertyValue:k=>props.get(k)},ownerDocument:{createElement:()=>({getContext:()=>({drawImage(){},getImageData(){analyses++;return {data:pixel};}})})},props};};
const first=createImage('source-a'),clone=createImage('source-a');assert(comicAutoCropForImage(app,first));assert(comicAutoCropForImage(app,clone));assert.equal(analyses,1);assert.equal(first.props.get('--reader-comic-auto-inset'),'inset(13% 8% 13% 8%)');assert.deepEqual(clone.props,first.props);
for(let i=0;i<129;i++)comicAutoCropForImage(app,createImage('source-'+i));comicAutoCropForImage(app,first);assert.equal(analyses,131);app.state.readerSessionId++;comicAutoCropForImage(app,first);assert.equal(analyses,132);
app.state.current={novel:{id:'text',isComic:false}};assert(!comicAutoCropForImage(app,first));app.state.current=current;
const base='https://reader.test';globalThis.location={origin:base};const src='/api/novels/comic/illustrations/0?rev='+rev;
assert.equal(canonicalIllustration(src+'&w=160&format=thumbnail'),'');assert.equal(canonicalIllustration(src+'&w=1200&format=comic-preview'),'');assert(canonicalIllustration(src+'&w=original'));
assert.equal(new URL(originalIllustrationUrl(src+'&w=1200&format=comic-preview',base)).searchParams.get('w'),'original');
const row={id:'comic-row',chunk:1,blockIndex:0,globalBlockIndex:0,text:'■',illustrations:[{id:'cbz-page-1',offset:0,src}]};
const html=renderVirtualBodyHtml(app,row);assert(html.includes('format=comic-preview'));assert(html.includes('data-reader-image-preview="1"'));assert(html.includes('format=display'));app.api={isLocal:true};assert(!renderVirtualBodyHtml(app,row).includes('format=comic-preview'));app.api={};
const root=fs.mkdtempSync(path.join(os.tmpdir(),'comic-v1192-'));const previous=process.env.IMAGE_NATIVE_ENGINE;process.env.IMAGE_NATIVE_ENGINE='imagemagick';
try{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WluI1sAAAAASUVORK5CYII=','base64');
 const file=path.join(root,'comic.cbz');fs.writeFileSync(file,zip(Object.fromEntries(Array.from({length:18},(_,i)=>[`page-${i+1}.png`,png]))));
 const service=createIllustratedBundleService({cacheDir:path.join(root,'cache')});const comic=await service.loadComic(file);assert.equal(comic.pages.length,18);assert.equal(comic.entry.totalChars,54);assert.equal(comic.entry.chunkBounds.length,2);
 const image=await service.image(file,0,'original',{revision:comic.imageRevision});assert.deepEqual(image.data,png);assert.equal(await service.comicThumbnail(file,0,comic.imageRevision),null);
 assert.deepEqual(await service.comicDisplayPreview(file,0,1200,comic.imageRevision),image);assert.equal(await service.comicDisplayPreview(file,0,1200,rev),null);
 let allow=true;const handlers=createNovelsImageRouteHandlers({setNoStore,getAuthorizedNovelForRead:async()=>allow?{novel:{id:'comic',singlePath:'comic.cbz'},auth:{access:{mode:'all'}}}:null,libraryPath:root,illustratedBundleService:service,sendRouteError:(_res,e)=>{throw e;}});
 function res(){return {headers:{},setHeader(k,v){this.headers[k]=v;},getHeader(k){return this.headers[k];},status(n){this.statusCode=n;return this;},send(data){this.data=data;return this;},end(){return this;}};}
 const req={params:{novelId:'comic',index:'0'},query:{rev:comic.imageRevision,w:'1200',format:'comic-preview'},headers:{}};
 let out=res();await handlers.illustration(req,out);assert.deepEqual(out.data,png);assert.equal(out.headers['X-Reader-Illustration-Variant'],'original');assert(out.headers['Cache-Control'].includes('no-store'));
 out=res();await handlers.illustration({...req,query:{...req.query,w:'160',format:'thumbnail'}},out);assert.equal(out.statusCode,404);assert.equal(out.data,undefined);
 out=res();await handlers.illustration({...req,query:{...req.query,rev:'bad'}},out);assert.equal(out.statusCode,400);allow=false;out=res();await handlers.illustration(req,out);assert.equal(out.data,undefined);
}finally{if(previous===undefined)delete process.env.IMAGE_NATIVE_ENGINE;else process.env.IMAGE_NATIVE_ENGINE=previous;fs.rmSync(root,{recursive:true,force:true});}
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const dir='public/scripts/rebuild/bundles',chunks=fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).map(x=>fs.readFileSync(`${dir}/${x}`,'utf8'));
 for(const marker of ['imageAutoCrop','imageAdaptive','imageRememberZoom','comic-thumbnail','reader-image-viewer-half-frame','comic-pinch'])assert(chunks.some(x=>x.includes(marker)),`Missing compiled ${marker}`);
}
console.log(JSON.stringify({pass:'v1192-comic-reader',autoCropCache:128,sessionIsolation:true,physicalPageCount:true,invalidManifestRejected:true,originalCacheIsolation:true,adaptiveOptIn:true,localAdaptiveExcluded:true,disabledSharpFallback:true,thumbnailNoOriginalFallback:true,authorization:true}));
