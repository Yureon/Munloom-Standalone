import assert from 'node:assert/strict';
import fs from 'node:fs';
import {syncReaderSettingsScope,selectLibraryReaderSettingsType} from '../../public/scripts/rebuild/features/settings/reader-settings-scope.mjs';
import {readerControlPrefs} from '../../public/scripts/rebuild/features/reader/control-prefs.mjs';
const node=(...attrs)=>({hidden:false,inert:false,hasAttribute:k=>attrs.includes(k),setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]}});
const [text,image,preprocess,picker,textLabel,imageLabel,common]=[node('data-reader-settings-text'),node('data-reader-settings-image'),node('data-reader-settings-text','data-reader-settings-server-only'),node('data-reader-settings-library-picker'),node('data-reader-settings-text','data-reader-settings-active-label'),node('data-reader-settings-image','data-reader-settings-active-label'),node()];
const panel={dataset:{settingsContext:'library'},querySelectorAll:()=>[text,image,preprocess,picker,textLabel,imageLabel]};
const prefs={readerReadingMode:'paged',readerPageCount:2,imageReaderControls:{readerReadingMode:'scroll',readerPageCount:1},showIllustrations:false};
const app={state:{prefs,current:{novel:{isComic:true}}},els:{settingsPanel:panel,readerControlTypePicker:{querySelectorAll:()=>options},lwSlider:node(),readerIllustrationSizeSlider:node()}};
const options=[{value:"text"},{value:"image"}];
const original=JSON.stringify(prefs);
assert.equal(syncReaderSettingsScope(app),'text');assert(!text.hidden&&image.hidden&&!preprocess.hidden&&!picker.hidden&&textLabel.hidden&&imageLabel.hidden);
assert.deepEqual(options.map(option=>option.checked),[true,false]);
assert(selectLibraryReaderSettingsType(app,'image'));assert.deepEqual(options.map(option=>option.checked),[false,true]);assert(text.hidden&&text.inert&&image['aria-hidden']==='false'&&preprocess.hidden&&!picker.hidden&&!common.hidden);assert.equal(readerControlPrefs(app,'image').readerReadingMode,'scroll');
panel.dataset.settingsContext='reader';assert.equal(syncReaderSettingsScope(app),'image');assert(picker.hidden&&!imageLabel.hidden&&textLabel.hidden);assert(!selectLibraryReaderSettingsType(app,'text'));
app.state.current.novel.isComic=false;assert.equal(syncReaderSettingsScope(app),'text');assert(!text.hidden&&!text.inert&&image.hidden&&!textLabel.hidden&&imageLabel.hidden);assert.equal(readerControlPrefs(app,'text').readerPageCount,2);
panel.dataset.settingsContext='library';assert.equal(syncReaderSettingsScope(app),'image');assert(!picker.hidden);
app.isLocalLibrary=true;assert(selectLibraryReaderSettingsType(app,'text'));assert(preprocess.hidden&&!text.hidden);assert(selectLibraryReaderSettingsType(app,'image'));assert(preprocess.hidden);assert.equal(JSON.stringify(prefs),original);
const html=fs.readFileSync('public/fragments/deferred/settings.html','utf8'),controls=fs.readFileSync('public/scripts/rebuild/features/settings/controls.mjs','utf8');
assert.equal((html.match(/id="reader-control-type-picker"/g)||[]).length,1);assert(html.includes('data-reader-settings-server-only'));assert(controls.includes("type !== 'image' && p.showIllustrations === false"));assert(controls.includes('prefs.imageReaderControls = { ...prefs.imageReaderControls, ...patch }'));
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const bundle='public/scripts/rebuild/bundles';assert(fs.readdirSync(bundle).filter(x=>x.endsWith('.mjs')).some(x=>fs.readFileSync(`${bundle}/${x}`,'utf8').includes('data-reader-settings-library-picker')),'reader settings scope not rebuilt');
}
console.log(JSON.stringify({pass:'v1189-reader-settings-scope',liveReaderAutoType:true,librarySelection:true,localPreprocess:true,inert:true,preferencePreservation:true,bundleParity:process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'}));
