import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
// Deterministic IDB transaction adapter: ordered requests, scoped key ranges,
// rollback of writes, and instrumentation of materialized records. Not a real browser.
const root=process.cwd();
const base=pathToFileURL(path.join(root,'public/scripts/rebuild/')).href;
const stores=new Map(['books','texts','state','segments','manifests','stages','progress'].map(n=>[n,new Map()]));
let abortOnBookAdd=null,afterPreparedBatch=null;let stats={};const add=(k,n=1)=>stats[k]=(stats[k]||0)+n;
const reset=()=>stats={};const snap=()=>({...stats});
const inside=(k,r)=>r==null||typeof r==='object'&&(r.lower===undefined||(r.lowerOpen?k>r.lower:k>=r.lower))&&(r.upper===undefined||(r.upperOpen?k<r.upper:k<=r.upper))||k===r;
const db={objectStoreNames:{contains:n=>stores.has(n)},close(){},transaction(names,mode){
 names=Array.isArray(names)?names:[names];add('transactions');const work=new Map(names.map(n=>[n,mode==='readwrite'?new Map(stores.get(n)):stores.get(n)]));
 let pending=0,done=false;const tx={error:null};
 const finish=()=>setImmediate(()=>{if(pending||done)return;done=true;if(mode==='readwrite')for(const [n,m] of work)stores.set(n,m);if(mode==='readwrite'&&names.includes('segments')&&names.includes('stages')&&!names.includes('books')&&[...work.get('stages').values()].some(row=>row.parent)){add('preparedBatches');if(afterPreparedBatch){const hook=afterPreparedBatch;afterPreparedBatch=null;hook();}}tx.oncomplete?.();});
 tx.abort=()=>{if(done)return;done=true;setImmediate(()=>tx.onabort?.());};
 const req=fn=>{const r={};pending++;setImmediate(()=>{if(done)return;try{r.result=fn();r.onsuccess?.({target:r});}catch(e){tx.error=e;tx.abort();}finally{pending--;finish();}});return r;};
 tx.objectStore=n=>{const m=work.get(n);assert(m,n);const keys=(range)=>[...m.keys()].sort().filter(k=>inside(k,range));return{
 count:range=>req(()=>keys(range).length),get:k=>req(()=>{add(n+'Get');if(n==='texts'&&String(k).startsWith('cover:'))add('coverPayloadReads');return structuredClone(m.get(k));}),getKey:k=>req(()=>{if(n==='texts'&&String(k).startsWith('cover:'))add('coverKeyReads');return m.has(k)?k:undefined;}),
 getAllKeys:range=>req(()=>keys(range)),
 add:v=>req(()=>{if(n==='segments'&&names.includes('books'))add('finalSegmentWrites');const key=n==='segments'?v.key:v.id;if(m.has(key))throw Error('duplicate');m.set(key,structuredClone(v));if(n==='books'&&abortOnBookAdd)abortOnBookAdd.abort();}),
 getAll:(range,count)=>req(()=>{const ks=keys(range).slice(0,count??Infinity);add(n+'GetAll');add(n+'Rows',ks.length);stats[n+'Peak']=Math.max(stats[n+'Peak']||0,ks.length);return ks.map(k=>structuredClone(m.get(k)));}),
 put:v=>req(()=>{m.set(n==='segments'?v.key:v.id,structuredClone(v));}),
 delete:k=>req(()=>{if(typeof k==='object'){add(n+'RangeDelete');for(const key of keys(k))m.delete(key);}else m.delete(k);}),
 openCursor:range=>{const ks=keys(range);let i=0;const r={};const advance=()=>{pending++;setImmediate(()=>{if(done)return;const k=ks[i++];if(k!==undefined)add(n+'CursorRows');r.result=k===undefined?null:{key:k,value:structuredClone(m.get(k)),delete:()=>m.delete(k),continue:advance};r.onsuccess?.();pending--;finish();});};advance();return r;}
 };};finish();return tx;
}};
globalThis.indexedDB={open(){const r={result:db};setImmediate(()=>r.onsuccess?.());return r;}};
globalThis.IDBKeyRange={bound:(lower,upper,lowerOpen=false,upperOpen=false)=>({lower,upper,lowerOpen,upperOpen}),lowerBound:(lower,lowerOpen)=>({lower,lowerOpen})};
globalThis.location={origin:'https://reader.test'};
const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
const store=await import(base+'local/library-store.mjs'),{LocalLibraryApi}=await import(base+'local/library-api.mjs');
import {zip} from '../test-fixtures/illustrated-zip.mjs';
import {createRequire} from 'node:module';
import {builtin,normalize,matchPreset} from '../../public/scripts/rebuild/shared/illustrated-preset-rules.mjs';
import {loadIllustratedPresets} from '../../public/scripts/rebuild/local/illustrated-preset-sync.mjs';
import {extractIllustratedZip,importLocalIllustratedZip} from '../../public/scripts/rebuild/local/illustrated-import.mjs';
import {openLocalComic,importLocalCbz} from '../../public/scripts/rebuild/local/cbz-import.mjs';
const require=createRequire(import.meta.url),{register}=require('../../server/routes/illustrated-preset-routes');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAEklEQVR4nGP8z4AdMOEQJ0MCAGSRAQfIidsoAAAAAElFTkSuQmCC','base64');
const custom=normalize({id:'custom',name:'Custom',enabled:true,suffix:'_art.zip',textFile:'text/body.txt',manifestFile:'meta.json',arrayField:'pictures',offsetField:'position',fileField:'path',availableField:'',widthField:'',heightField:'',imageDir:'art/',mode:'utf16',base:0});
const marker=normalize({...custom,id:'marker',suffix:'_marks.zip',mode:'marker',markerPrefix:'[IMAGE:',markerSuffix:']'});
const snapshot=(presets,revision='a')=>({schema:1,presets,revision:revision.repeat(64)});
const response=value=>new Response(JSON.stringify(value),{status:200});
const fetcher=value=>async(url,options)=>{assert.equal(url,'/api/illustrated-presets');assert.equal(options.cache,'no-store');assert.equal(options.credentials,'same-origin');return response(value);};
assert.equal((await loadIllustratedPresets({online:false})).presets[0].id,'novelpia');
const current=snapshot([custom,marker]);assert.deepEqual(await loadIllustratedPresets({fetcher:fetcher(current)}),current);
assert.deepEqual(await loadIllustratedPresets({online:false}),current);
assert.deepEqual(await loadIllustratedPresets({fetcher:async()=>{throw Error('offline');}}),current);
// A slower response from a different tab must not resurrect a deleted preset.
let release,entered;const pending=new Promise(r=>entered=r);const older=loadIllustratedPresets({fetcher:async()=>{entered();return new Promise(r=>release=()=>r(response(current)));}});await pending;
const empty=snapshot([],'b');assert.deepEqual(await loadIllustratedPresets({fetcher:fetcher(empty)}),empty);release();assert.deepEqual(await older,empty);
assert.deepEqual(await loadIllustratedPresets({online:false}),empty);
assert.equal(matchPreset(empty.presets,'Story'+builtin.suffix),null);
await assert.rejects(loadIllustratedPresets({fetcher:fetcher(snapshot([{...builtin,name:'bad'}]))}),/cannot be edited/);assert.deepEqual(await loadIllustratedPresets({online:false}),empty);
const ac=new AbortController();await assert.rejects(loadIllustratedPresets({signal:ac.signal,fetcher:async()=>{ac.abort();throw ac.signal.reason;}}),{name:'AbortError'});
await loadIllustratedPresets({fetcher:fetcher(current)});
// Server read endpoint exposes active, never saved/pending rules; Owner remains separate.
const routes=new Map(),app={};for(const method of ['get','put','post'])app[method]=(url,...handlers)=>routes.set(method+url,handlers);
const owner=()=>{},reader=()=>{},origin=()=>{},csrf=()=>{};let noStore=0;
register({app,registry:{snapshot:()=>({presets:[builtin],revision:'pending',activePresets:[custom],activeRevision:'a'.repeat(64)})},requireOwnerOnly:owner,requireUserSession:reader,requireSameOrigin:origin,requireCsrf:csrf,setNoStore(){noStore++;}});
const readRoute=routes.get('get/api/illustrated-presets');assert.equal(readRoute[0],reader);let payload;readRoute[1]({}, {json(v){payload=v;}});assert.deepEqual(payload,snapshot([custom]));assert.equal(noStore,1);assert.equal(routes.get('get/api/admin/illustrated-presets')[0],owner);
console.log(JSON.stringify({activeOnly:true,readerAuthRegistration:true,offlineReuse:true,emptyDeletionPreserved:true,lateResponseFenced:true,invalidSnapshotRejected:true,cancelled:true}));
const raw='A가😀\r\nB\rC';
function archive(name,entries){return new File([zip(entries)],name,{type:'application/zip'});}
function customArchive(p,positions){return archive('Story'+p.suffix,{'text/body.txt':raw,'meta.json':JSON.stringify({pictures:positions.map(position=>({position,path:'x.png'}))}),'art/x.png':png});}
for(const [mode,position,expected] of [['utf16',6,5],['codepoint',5,5],['byte',10,5],['line',1,5]]){
 const p={...custom,mode};const parsed=await extractIllustratedZip(customArchive(p,[position]),p);assert.equal(parsed.text,'A가😀\nB\nC');assert.deepEqual(parsed.illustrations,[{offset:expected,index:0}]);
 const one={...p,base:1};assert.deepEqual((await extractIllustratedZip(customArchive(one,[position+1]),one)).illustrations,parsed.illustrations);
}
const mf=archive('Markers_marks.zip',{'text/body.txt':'A가[IMAGE:x.png]😀\r\nB[IMAGE:x.png]C','art/x.png':png});const mp=await extractIllustratedZip(mf,marker);assert.equal(mp.text,'A가😀\nBC');assert.deepEqual(mp.illustrations,[{offset:2,index:0},{offset:6,index:0}]);assert.equal(mp.assets.length,1);
const legacy=archive('Legacy'+builtin.suffix,{'book.txt':raw,'illustrations.json':JSON.stringify({format:'novelpia-illustrated-txt',version:1,text_file:'book.txt',illustrations:[{file:'illustrations/x.png',utf16_offset:6,available:true}]}),'illustrations/x.png':png});assert.deepEqual((await extractIllustratedZip(legacy,builtin)).illustrations,[{offset:5,index:0}]);
const imported=await importLocalIllustratedZip(mf,marker);assert(!imported.duplicate);assert.equal(imported.book.title,'Markers');assert.equal(imported.book.illustrationCount,1);const id=imported.book.id;
assert.equal(await store.readLocalRange(id,0,mp.text.length),mp.text);assert.deepEqual((await store.getLocalReaderSnapshot(id)).manifest.illustrations,mp.illustrations);assert.deepEqual(Buffer.from(await (await store.readLocalIllustration(id,0)).arrayBuffer()),png);
assert((await importLocalIllustratedZip(mf,marker)).duplicate);assert.equal((await store.listLocalBooks()).length,1);
const {createLocalLibraryBackup,restoreLocalLibraryBackup}=await import(base+'local/library-backup.mjs');const backup=await createLocalLibraryBackup({bookIds:[id]});await store.deleteLocalBook(id);assert.equal((await restoreLocalLibraryBackup(backup)).count,1);assert.deepEqual((await store.getLocalReaderSnapshot(id)).manifest.illustrations,mp.illustrations);assert.deepEqual(Buffer.from(await (await store.readLocalIllustration(id,0)).arrayBuffer()),png);
// Unmatched ZIP uses image-only validation, even if its filename formerly matched a deleted rule.
const imageOnly=archive('Only'+builtin.suffix,{'1.png':png});const comic=await importLocalCbz(imageOnly,{imageZip:true});assert.equal(comic.book.comicExtension,'zip');assert.equal((await openLocalComic(imageOnly,{imageZip:true})).count,1);await assert.rejects(openLocalComic(legacy,{imageZip:true}));
const cbz=archive('Comic.cbz',{'1.png':png});assert.equal((await importLocalCbz(cbz)).book.isComic,true);
// CRC, traversal, split surrogate, invalid UTF-8 and cancellation fail before saving.
await assert.rejects(extractIllustratedZip(customArchive(custom,[3]),custom),/coordinate/);
await assert.rejects(extractIllustratedZip(archive('Bad_art.zip',{'text/body.txt':raw,'meta.json':'{"pictures":[{"position":1,"path":"../x.png"}]}','art/x.png':png}),custom),/reference/);
await assert.rejects(extractIllustratedZip(archive('Bad_art.zip',{'text/body.txt':Buffer.from([0xff]),'meta.json':'{"pictures":[]}' }),custom));
const broken=zip({'text/body.txt':raw,'meta.json':JSON.stringify({pictures:[{position:4,path:'x.png'}]}),'art/x.png':png});broken.writeUInt32LE(123,broken.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]))+16);await assert.rejects(extractIllustratedZip(new File([broken],'Bad_art.zip'),custom));
const stop=new AbortController();stop.abort();let saves=0;await assert.rejects(importLocalIllustratedZip(mf,marker,{signal:stop.signal,store:()=>{saves++;}}));assert.equal(saves,0);
console.log(JSON.stringify({pass:'v1222-local-illustrated-presets',coordinateModes:5,oneBased:true,crlfRemap:true,deduplicatedImage:true,legacy:true,storedTextAndImages:true,duplicateProtected:true,backupRoundtrip:true,imageZipAfterDeletion:true,cbzUnchanged:true,invalidRejected:true,adapter:true}));

// Lazy asset staging: images are validated/staged individually, then all live
// references become visible in a single transaction. Cancellation and decode
// failure cannot publish a book or orphan a staged image.
const stageCount=()=>stores.get('stages').size;
const stagedBefore=stageCount(),beforeBooks=(await store.listLocalBooks()).length;
const testImages=[new Blob([png],{type:'image/png'}),new Blob([png],{type:'image/png'})];
let reads=0;
const save=await store.importLocalFile(new File(['staged unique content'],'staged.txt'),'utf-8',{
 illustrations:[{offset:1,index:0},{offset:2,index:1}],assetSource:{sizes:testImages.map(b=>b.size),async read(i){reads++;assert.equal((await store.listLocalBooks()).length,beforeBooks);return testImages[i];}}
});
assert.equal(reads,2);assert.equal(save.book.illustrationCount,2);assert.equal(stageCount(),stagedBefore);
assert.deepEqual(Buffer.from(await(await store.readLocalIllustration(save.book.id,1)).arrayBuffer()),png);
const beforeFailure=(await store.listLocalBooks()).length;
const ac2=new AbortController();
await assert.rejects(store.importLocalFile(new File(['staged canceled content'],'cancel.txt'),'utf-8',{
 signal:ac2.signal,illustrations:[{offset:1,index:0},{offset:2,index:1}],assetSource:{sizes:testImages.map(b=>b.size),async read(i){if(i===1)ac2.abort();return testImages[i];}}
}),{name:'AbortError'});
assert.equal(stageCount(),stagedBefore);assert.equal((await store.listLocalBooks()).length,beforeFailure);
await assert.rejects(store.importLocalFile(new File(['staged invalid content'],'invalid.txt'),'utf-8',{
 illustrations:[{offset:1,index:0},{offset:2,index:1}],assetSource:{sizes:testImages.map(b=>b.size),async read(i){if(i===1)throw Error('decode failed');return testImages[i];}}
}),/decode failed/);
assert.equal(stageCount(),stagedBefore);assert.equal((await store.listLocalBooks()).length,beforeFailure);
console.log(JSON.stringify({lazyAssetStaging:true,reads,atomicPublication:true,cancelCleanup:true,decodeFailureCleanup:true,adapter:true}));

const extended=normalize({...custom,encoding:'utf-16le',suffixAliases:'_images.zip'});
const extendedSnapshot={...snapshot([extended],'c'),schema:2};
await assert.rejects(loadIllustratedPresets({fetcher:fetcher(snapshot([extended],'c'))}),/Invalid illustrated preset snapshot/);
assert.deepEqual(await loadIllustratedPresets({fetcher:fetcher(extendedSnapshot)}),extendedSnapshot);
assert.deepEqual(await loadIllustratedPresets({online:false}),extendedSnapshot);
console.log(JSON.stringify({extendedSnapshotSchema:2,offlineExtendedRules:true,legacySchemaCannotTruncate:true}));
