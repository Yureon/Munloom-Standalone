import assert from 'node:assert/strict';
import fs from 'node:fs';
import {LocalReaderApi,LOCAL_ILLUSTRATION_PARITY_PASS} from '../../public/scripts/rebuild/local/reader-api.mjs';
import {rasterSize} from '../../public/scripts/rebuild/shared/comic-source-types.mjs';
import {estimateSpreadIllustrationHeight} from '../../public/scripts/rebuild/features/reader/illustration-quality.mjs';
import {applyLocalSettingsCapabilities} from '../../public/scripts/rebuild/features/settings/local-capabilities.mjs';
const id='local-'+'a'.repeat(64),text='1화 : 처음\n\n본문 검색어\n\n2화 : 다음\n\n마지막';
const book={id,title:'fixture',contentHash:'a'.repeat(64),chars:text.length,illustrationCount:3,segmentPrefix:'gen1',addedAt:1};
const manifest={totalChunks:1,totalChars:text.length,chunks:[{chunk:1,charStart:0,charEnd:text.length}],illustrations:[{offset:0,index:0},{offset:3,index:0},{offset:5,index:1},{offset:8,index:2}]};
const header=(w,h)=>{const b=Buffer.alloc(64);Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(b);b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return new Blob([b],{type:'image/png'});};
let reads=0,active=0,peak=0;
class Fixture extends LocalReaderApi{async book(){return {book,manifest,text};}async readIllustration(_id,index){reads++;active++;peak=Math.max(active,peak);try{await new Promise(r=>setImmediate(r));return index===0?header(book.segmentPrefix==='gen1'?800:320,400):index===1?header(400,600):new Blob(['unknown'],{type:'image/avif'});}finally{active--;}}}
globalThis.location={origin:'https://reader.test'};
const api=new Fixture({deviceId:'test'}),req=opts=>api.content({novelId:id,chunk:1},opts);
const scan=await req({headers:{'X-Search-Scan':'1'}});assert.equal(scan.content,text);assert.equal(scan.searchScanLoadMitigationPass,LOCAL_ILLUSTRATION_PARITY_PASS);assert.deepEqual(scan.illustrations,[]);assert.equal(reads,0);assert.equal(api.imageUrls.size,0);
assert.equal((await api.request(`/api/novels/${id}/content?searchScan=true`)).illustrations.length,0);
const [a,b]=await Promise.all([req(),req()]);assert.deepEqual(a,b);assert.equal(reads,3);assert(peak<=2);assert.deepEqual(a.illustrations.map(x=>[x.id,x.offset,x.width,x.height]),[['epub-0',0,800,400],['epub-1',3,800,400],['epub-2',5,400,600],['epub-3',8,undefined,undefined]]);assert.equal(a.illustrations[0].src,a.illustrations[1].src);
const app={state:{current:{novel:book,contentHash:book.contentHash},prefs:{}},els:{}};assert.equal(estimateSpreadIllustrationHeight(app,a.illustrations[0],400,993,36,100),224);
assert.equal((await req()).illustrations[0].src,a.illustrations[0].src);assert.equal(reads,3);
book.segmentPrefix='gen2';const replacement=await req();assert.equal(replacement.illustrations[0].width,320);assert.notEqual(replacement.illustrations[0].src,a.illustrations[0].src);assert.equal(reads,6);
const chapters=await api.chapters({novelId:id}),same=await api.chapters({novelId:id}),rebuilt=await api.chapters({novelId:id,rebuild:true});assert.equal(chapters,same);assert.notEqual(chapters,rebuilt);assert.deepEqual(chapters,rebuilt);assert.equal(chapters.chapters.length,2);
assert.deepEqual(rasterSize(new Uint8Array(await header(800,400).arrayBuffer()),'image/png'),[800,400]);assert.deepEqual(rasterSize(new Uint8Array(4),'image/jpeg'),[]);
const urls=[...api.imageUrls.values()].map(x=>x.src);api.dispose();assert.equal(api.imageUrls.size,0);for(const src of urls)await assert.rejects(fetch(src));
const nodes={};for(const id of ['open-device-management-advanced-btn','settings-logout-btn','open-preprocess-editor-btn']){const parent={setAttribute(){}};nodes[id]={parent,closest:()=>parent,matches:()=>true,setAttribute(){}};}
globalThis.document={getElementById:()=>null};applyLocalSettingsCapabilities({isLocalLibrary:true,els:{settingsPanel:{querySelector:q=>nodes[q.slice(1)]}}});for(const n of Object.values(nodes))assert(n.disabled&&n.parent.hidden&&n.parent.inert);
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){const dir='public/scripts/rebuild/bundles';assert(fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).some(x=>fs.readFileSync(`${dir}/${x}`,'utf8').includes(LOCAL_ILLUSTRATION_PARITY_PASS)));}
console.log(JSON.stringify({pass:LOCAL_ILLUSTRATION_PARITY_PASS,textOnlyScan:true,duplicateReads:3,peakReads:peak,dimensions:true,unknownFallback:true,revision:true,chapterRebuild:true,settingsCapabilities:true,dispose:true}));
