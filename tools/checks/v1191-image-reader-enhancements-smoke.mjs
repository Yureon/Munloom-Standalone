import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {IMAGE_DISPLAY_DEFAULTS,normalizeImageDisplayPrefs,imageDisplayPrefs,imageWorkProfileKey,hasImageWorkProfile,setImageWorkProfile,patchImageDisplayPrefs,normalizeImageWorkProfiles,detectImageMargins,imageHorizontalDirection,imageDisplayFilter,applyImageReaderDisplay} from '../../public/scripts/rebuild/features/reader/control-prefs.mjs';
import {loadedComicJumpPages} from '../../public/scripts/rebuild/features/reader/jump-panel.mjs';
const require=createRequire(import.meta.url),{normalizeDevicePrefs}=require('../../server/services/state-normalizer-theme');
const app={state:{prefs:{imageReaderControls:{imageContrast:123,readerReadingMode:'paged'}},current:{novel:{isComic:true,id:'comic-A'}}}};
assert.equal(imageWorkProfileKey(app),'server:comic-A');assert(!hasImageWorkProfile(app));assert.equal(imageDisplayPrefs(app).imageContrast,123);
assert(setImageWorkProfile(app,true));assert(hasImageWorkProfile(app));patchImageDisplayPrefs(app,{imageContrast:155,imageSepia:80,imageDirection:'rtl',imageFit:'native'});
assert.equal(imageDisplayPrefs(app).imageContrast,155);assert.equal(imageDisplayPrefs(app,{work:false}).imageContrast,123);assert.equal(imageHorizontalDirection(app,1),-1);
assert.equal(imageDisplayFilter({...IMAGE_DISPLAY_DEFAULTS,imageSepia:80}),'sepia(0.8)');
app.api={isLocal:true};assert(!hasImageWorkProfile(app));assert.equal(imageDisplayPrefs(app).imageContrast,123);assert.equal(imageHorizontalDirection(app,1),1);
setImageWorkProfile(app,true);patchImageDisplayPrefs(app,{imageContrast:88});app.api.isLocal=false;assert.equal(imageDisplayPrefs(app).imageContrast,155);
patchImageDisplayPrefs(app,{imageBrightness:83},{work:false});assert.equal(imageDisplayPrefs(app).imageBrightness,100);assert.equal(imageDisplayPrefs(app,{work:false}).imageBrightness,83);
const normalized=normalizeDevicePrefs(app.state.prefs);assert.deepEqual(normalized.imageReaderControls,app.state.prefs.imageReaderControls);assert.equal(normalized.imageReaderControls.readerReadingMode,'paged');
assert(setImageWorkProfile(app,false));assert(!hasImageWorkProfile(app));assert.equal(imageDisplayPrefs(app).imageBrightness,83);
for(let i=0;i<40;i++){app.state.current.novel.id='comic-'+i;setImageWorkProfile(app,true);patchImageDisplayPrefs(app,{imageGamma:60+i});}
assert.equal(app.state.prefs.imageReaderControls.imageWorkProfiles.length,32);assert(!app.state.prefs.imageReaderControls.imageWorkProfiles.some(v=>v[0]==='server:comic-0'));
assert.equal(normalizeImageWorkProfiles([['__proto__',{}],['server:bad\u0000',{}],['server:valid',{imageDirection:'bad',imageFit:'url(evil)',imageSepia:999}]]).length,1);
assert.deepEqual(normalizeDevicePrefs({imageReaderControls:{imageFit:'bad',imageDirection:'evil',imageWorkProfiles:[['server:A',{imageSepia:999,unknown:'x',imageFit:'native'}],['evil',{}]]}}).imageReaderControls,{imageWorkProfiles:[['server:A',{imageSepia:100,imageFit:'native'}]]});
function raster(w,h,border,inside,bounds){const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const rgb=x>=bounds[0]&&x<bounds[2]&&y>=bounds[1]&&y<bounds[3]?inside:border;data.set([...rgb,255],(y*w+x)*4);}return data;}
for(const color of [[255,255,255],[0,0,0]]){const data=raster(100,120,color,[90,120,150],[12,18,90,105]);assert.deepEqual(detectImageMargins(data,100,120),{imageCropTop:13,imageCropRight:8,imageCropBottom:10,imageCropLeft:10});}
assert.equal(detectImageMargins(raster(100,100,[255,255,255],[255,255,255],[20,20,80,80]),100,100),null);assert.equal(detectImageMargins(new Uint8ClampedArray(4),100,100),null);
const nodes=Array.from({length:30},(_,i)=>({complete:true,naturalWidth:100,naturalHeight:120,closest:s=>s==='.reader-vrow'?{dataset:{globalBlock:String(i)}}:{dataset:{illustrationId:`cbz-page-${i+1}`}}}));nodes[15].complete=false;nodes.push(nodes[16]);
const selected=loadedComicJumpPages({querySelectorAll:()=>nodes},15);assert.equal(selected.length,12);assert(!selected.some(v=>v.block===15));assert.equal(new Set(selected.map(v=>v.block)).size,12);assert(selected.every(v=>v.page===v.block+1));
app.state.current.novel.id='new';const values=new Map();let layouts=0;app.els={reader:{dataset:{},style:{setProperty:(k,v)=>values.set(k,v)}}};app.reader={applyImageCropLayout(fn){layouts++;fn();}};
applyImageReaderDisplay(app);patchImageDisplayPrefs(app,{imageDirection:'rtl',imageFit:'screen'});applyImageReaderDisplay(app);assert.equal(layouts,1);assert.equal(app.els.reader.dataset.comicDirection,'rtl');assert.equal(app.els.reader.dataset.comicFit,'screen');
patchImageDisplayPrefs(app,{imageSepia:50});applyImageReaderDisplay(app);assert.equal(layouts,1);assert(values.get('--reader-comic-filter').includes('sepia(0.5)'));
app.state.current.novel.isComic=false;applyImageReaderDisplay(app);assert.equal(app.els.reader.dataset.comicDirection,'ltr');assert.equal(values.get('--reader-comic-filter'),'none');assert.equal(imageHorizontalDirection(app,1),1);
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const dir='public/scripts/rebuild/bundles',chunks=fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).map(x=>fs.readFileSync(`${dir}/${x}`,'utf8'));for(const marker of ['imageWorkProfiles','comicDirection','data-image-detect','reader-comic-jump-previews'])assert(chunks.some(x=>x.includes(marker)),`Missing compiled ${marker}`);
}
console.log(JSON.stringify({pass:'v1191-image-reader-enhancements',profiles:32,sourceNamespaceIsolation:true,roundtrip:true,marginWhiteBlack:true,blankRejected:true,loadedThumbnails:12,paintOnly:true,rtlLayoutInvalidation:true,bundleParity:process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'}));
