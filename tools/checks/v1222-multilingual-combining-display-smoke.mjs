import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import { readerDisplayText, renderVirtualBodyHtml, READER_COMBINING_STACK_PASS } from '../../public/scripts/rebuild/features/reader/virtual-row-renderer.mjs';
import { chapterSourceToRenderedOffset, chapterRenderedToSourceOffset } from '../../public/scripts/rebuild/features/reader/chapter-text-presentation.mjs';
import { builtin, decodePresetText, interpretLegacy } from '../../public/scripts/rebuild/shared/illustrated-preset-rules.mjs';
import { extractIllustratedZip } from '../../public/scripts/rebuild/local/illustrated-import.mjs';
import { zip } from '../test-fixtures/illustrated-zip.mjs';
const samples = [
 '한글(館山)과 漢字, 한글', '日本語 か\u3099 漢字 葛\u{E0100}', '简体中文 繁體中文',
 'English cafe\u0301 résumé', 'Tiếng Việt', 'Français e\u0301', 'Ελληνικά α\u0313\u0301\u0345',
 'Русский и\u0306', 'العَرَبِيَّةُ', 'שָׁלוֹם', 'ภาษาไทย กิ่', 'हिन्दी क्षि', 'বাংলা',
 'தமிழ்', 'မြန်မာ', 'བོད་ཡིག', 'ខ្មែរ', '𠮷 👩🏽‍💻 🇰🇷 1️⃣', 'a\u0301\u034f\u0323',
 'математика x\u20d7', 'e\u0301\u0323\u0304'
];
for(const s of samples) assert.equal(readerDisplayText(s),s,`normal text changed: ${s}`);
const stacks=['\u0334\u035c\u0316\u0329\u0330\u0317\u0320\u0331','\u0301\u0301\u0301','\u1ab0\u1dc0\u20d0\ufe20','\u0300\u034f\u0301\u0327\u0323'];
let cases=0;
const bases=['가','日','中','A','ă','é','α','Я','ع','ש','ก','क','ব','த','မ','བ','ខ','𠮷','a','x','e'];
for(const [i,s] of samples.entries()) for(const stack of stacks){
 const raw=`${s} ${bases[i]}${stack} Z`,clean=readerDisplayText(raw);
 assert.equal(clean.length,raw.length);assert.equal(clean,`${s} ${bases[i]}${'\u034f'.repeat(stack.length)} Z`);assert.equal(readerDisplayText(clean),clean);cases++;
}
const marks=stacks[0],raw=`한글(館山) 샷${marks} 캔${marks}\n\n${samples.join(' | ')} <script> & 마지막`,at=raw.indexOf('마지막');
const file='illustrations/x.png',manifest={format:'novelpia-illustrated-txt',version:1,text_file:'book.txt',illustrations:[{id:'test',available:true,utf16_offset:at,file}]};
const bytes=new TextEncoder().encode(raw);assert.equal(decodePresetText(builtin,bytes),raw);assert.throws(()=>decodePresetText(builtin,Uint8Array.of(0xff,0xff)));
assert.equal(interpretLegacy(raw,manifest,new Set([file])).items[0].offset,at);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAEklEQVR4nGP8z4AdMOEQJ0MCAGSRAQfIidsoAAAAAElFTkSuQmCC','base64');
const archive=zip({'book.txt':raw,'illustrations.json':JSON.stringify(manifest),[file]:png});
const imported=await extractIllustratedZip(new File([archive],'Fixture'+builtin.suffix),builtin);
assert.equal(imported.text,raw);assert.deepEqual(imported.illustrations,[{offset:at,index:0}]);
const require=createRequire(import.meta.url),{createIllustratedBundleService}=require('../../server/services/illustrated-bundle-service');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'reader-combining-'));
try {
 const archivePath=path.join(tmp,'Fixture'+builtin.suffix);fs.writeFileSync(archivePath,archive);
 const service=createIllustratedBundleService({libraryPath:tmp,cacheDir:path.join(tmp,'cache')});
 const loaded=await service.load(archivePath,{preset:builtin});assert.equal(loaded.raw,raw);assert.equal(loaded.illustrations[0].offset,at);assert.equal(fs.readFileSync(loaded.bookPath,'utf8'),raw);assert.deepEqual(fs.readFileSync(archivePath),archive);
} finally {fs.rmSync(tmp,{recursive:true,force:true});}

const row={id:'fixture',type:'body',chunk:1,start:0,text:raw,fileCharStart:120,globalBlockEstimated:false,illustrations:[{id:'test',offset:at,width:8,height:4,src:'blob:fixture'}]};
const app={state:{prefs:{},search:{},current:{novel:{id:'fixture'},contentHash:'hash'},loadedChunks:new Map([[1,{fileCharStart:120}]])},els:{}};
const strip=s=>s.replace(/<[^>]*>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
for(const chapterBody of [false,true]) for(const measurementOnly of [false,true]){
 const target={...row,chapterBody};
 const html=renderVirtualBodyHtml(app,target,{measurementOnly});
 assert.equal(strip(html),readerDisplayText(raw));
 assert(html.includes(`data-file-char="${120+at}"`));assert(html.includes('&lt;script&gt;'));assert.equal(row.text,raw);
 // Search the ORIGINAL marks, not the substituted display. Annotation ranges
 // also retain source coordinates even when an image cuts the row.
 app.state.search={highlights:{chunk:1,query:marks,index:raw.indexOf(marks),matchLength:marks.length}};
 app.state.bookmarks=[{novelId:'fixture',highlight:{hash:'hash',start:120+raw.indexOf(marks),end:120+raw.indexOf(marks)+3}}];
 const highlighted=renderVirtualBodyHtml(app,target,{measurementOnly});
 assert(highlighted.includes('reader-search-target'));assert(highlighted.includes('reader-saved-highlight'));assert.equal(strip(highlighted),strip(html));
 app.state.search={};app.state.bookmarks=[];
 if(chapterBody){assert.equal(chapterRenderedToSourceOffset(target,chapterSourceToRenderedOffset(target,raw.indexOf('캔'))),raw.indexOf('캔'));}
}
const stress='한'+'\u0316'.repeat(100000);assert.equal(readerDisplayText(stress),'한'+'\u034f'.repeat(100000));
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const dir='public/scripts/rebuild/bundles';assert(fs.readdirSync(dir).filter(n=>n.endsWith('.mjs')).some(n=>fs.readFileSync(`${dir}/${n}`,'utf8').includes(READER_COMBINING_STACK_PASS)),'Combining display protection missing in emitted bundle');
}
console.log(JSON.stringify({pass:READER_COMBINING_STACK_PASS,normalSamples:samples.length,stackCases:cases,zipDecode:true,serverZipLoad:true,localZipImport:true,illustrationCoordinates:true,sourceSearch:true,annotations:true,measurementParity:true,stressUnits:stress.length}));
