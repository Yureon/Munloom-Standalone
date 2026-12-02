import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {IMAGE_DISPLAY_DEFAULTS,normalizeImageDisplayPrefs,imageDisplayFilter,imageCropInset,imageDisplayPrefs,readerControlPrefs,applyImageReaderDisplay} from '../../public/scripts/rebuild/features/reader/control-prefs.mjs';
import {readBridgedDeviceSettings,publishBridgedDeviceSettings} from '../../public/scripts/rebuild/local/device-preferences-bridge.mjs';
const require=createRequire(import.meta.url),{normalizeDevicePrefs}=require('../../server/services/state-normalizer-theme');
assert.deepEqual(normalizeImageDisplayPrefs(null),IMAGE_DISPLAY_DEFAULTS);
const patch={imageInvert:true,imageBrightness:77,imageContrast:145,imageGamma:155,imageSaturation:0,imageCropEnabled:true,imageCropTop:10,imageCropRight:15,imageCropBottom:20,imageCropLeft:5};
const prefs={brightness:115,imageReaderControls:{...patch,readerReadingMode:'paged'},readerReadingMode:'scroll'};
const app={state:{prefs,current:{novel:{isComic:true}}}};
assert.deepEqual(imageDisplayPrefs(app),{...IMAGE_DISPLAY_DEFAULTS,...patch});assert.equal(readerControlPrefs(app).readerReadingMode,'paged');
assert.equal(imageDisplayFilter(patch,'gamma'),'invert(1) brightness(0.77) contrast(1.45) url(#gamma) saturate(0)');
assert.equal(imageCropInset(patch),'inset(10% 15% 20% 5%)');assert.equal(imageCropInset({...patch,imageCropEnabled:false}),'none');assert.equal(imageDisplayFilter(IMAGE_DISPLAY_DEFAULTS),'none');
assert.deepEqual(normalizeDevicePrefs({imageReaderControls:prefs.imageReaderControls}).imageReaderControls,{readerReadingMode:'paged',...patch});
const bad={imageReaderControls:{imageBrightness:999,imageGamma:-1,imageCropTop:100,imageCropBottom:100,imageCropLeft:'url(evil)',imageInvert:'true',imageSaturation:NaN,evil:1}};
assert.deepEqual(normalizeDevicePrefs(bad).imageReaderControls,{imageBrightness:150,imageGamma:50,imageCropTop:40,imageCropBottom:40});
assert.equal(normalizeImageDisplayPrefs(bad.imageReaderControls).imageCropLeft,0);assert.equal(normalizeImageDisplayPrefs(bad.imageReaderControls).imageInvert,false);
const store=new Map(),storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};assert(publishBridgedDeviceSettings(prefs,{storage,accountId:'fixture'}));assert.deepEqual(readBridgedDeviceSettings(storage).imageReaderControls,prefs.imageReaderControls);
const values=new Map();let writes=0,relayouts=0;
const reader={style:{setProperty(k,v){writes++;values.set(k,v)}}};app.els={reader};app.reader={applyImageCropLayout(fn){relayouts++;fn()}};
app.state.prefs.imageReaderControls={imageInvert:true};applyImageReaderDisplay(app);assert.equal(values.get('--reader-comic-filter'),'invert(1)');const count=writes;applyImageReaderDisplay(app);assert.equal(writes,count);
app.state.prefs.imageReaderControls={imageContrast:120};applyImageReaderDisplay(app);assert.equal(relayouts,0);
app.state.prefs.imageReaderControls={imageCropEnabled:true,imageCropTop:10};applyImageReaderDisplay(app);assert.equal(relayouts,1);assert.equal(values.get('--reader-comic-crop'),'inset(10% 0% 0% 0%)');
app.state.current.novel.isComic=false;applyImageReaderDisplay(app);assert.equal(values.get('--reader-comic-filter'),'none');assert.equal(values.get('--reader-comic-crop'),'none');assert.equal(relayouts,1);assert.equal(prefs.brightness,115);
const html=fs.readFileSync('public/fragments/deferred/settings.html','utf8'),style=fs.readFileSync('public/styles/app.css','utf8');for(const key of Object.keys(IMAGE_DISPLAY_DEFAULTS))assert(html.includes(`data-image-display-pref="${key}"`));assert(style.includes('.reader-comic-book .reader-comic-page img'));assert(style.includes('object-view-box:var(--reader-comic-crop,none)'));
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const dir='public/scripts/rebuild/bundles',chunks=fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).map(x=>fs.readFileSync(`${dir}/${x}`,'utf8'));assert(chunks.some(x=>x.includes('txt-reader-comic-gamma-v1190')),'image display runtime not compiled');assert(chunks.some(x=>x.includes('data-image-display-pref')),'image display settings not compiled');
}
console.log(JSON.stringify({pass:'v1190-image-display',neutralLegacy:true,deviceRoundtrip:true,bounds:true,bridge:true,scope:true,unchangedNoWrites:true,cropRelayoutOnly:true,bundleParity:process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'}));
