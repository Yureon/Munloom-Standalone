import assert from 'node:assert/strict';
import {LocalReaderApi} from '../../public/scripts/rebuild/local/reader-api.mjs';
import {buildRowsForLoadedEntry} from '../../public/scripts/rebuild/features/reader/virtual-row-index-utils.mjs';
globalThis.location={origin:'https://reader.test'};
const id='local-'+'a'.repeat(64),text='테스트 본문 '.repeat(100),book={id,title:'fixture',contentHash:'a'.repeat(64),chars:text.length,illustrationCount:2,segmentPrefix:'gen1',addedAt:1};
const manifest={totalChunks:2,totalChars:text.length,chunks:[{chunk:1,charStart:0,charEnd:400},{chunk:2,charStart:400,charEnd:text.length}],illustrations:[{offset:15,index:0},{offset:40,index:0},{offset:420,index:1}]};
let reads=0,unknown=false;
class Fixture extends LocalReaderApi{async book(){return {book,manifest,text};}async readIllustration(_id,index){reads++;if(unknown)return new Blob(['bad'],{type:'image/png'});const b=Buffer.alloc(64);Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(b);b.writeUInt32BE(index?400:800,16);b.writeUInt32BE(index?600:400,20);return new Blob([b],{type:'image/png'});}}
const api=new Fixture({deviceId:'fixture'}),args={novelId:id,chunk:1};
const measured=await api.measurementContent(args);assert.equal(api.imageUrls.size,0);assert.equal(api.imageRequests.size,0);assert.equal(measured.measurementOnly,true);assert.deepEqual(measured.illustrations.map(x=>[x.id,x.offset,x.width,x.height,x.src]),[['epub-0',15,800,400,undefined],['epub-1',40,800,400,undefined]]);
const entry={...measured,chunk:1};assert.equal(buildRowsForLoadedEntry(entry,{measurementOnly:true}).flatMap(r=>r.illustrations||[]).length,2);assert.equal(buildRowsForLoadedEntry(entry).flatMap(r=>r.illustrations||[]).length,0);
const next=await api.measurementContent({...args,chunk:2});assert.equal(next.illustrations[0].offset,20);assert.equal(api.imageUrls.size,0);
const full=await api.content(args);assert.deepEqual(measured.illustrations,full.illustrations.map(({src,...rest})=>rest));assert.equal(api.imageUrls.size,1);
const abort=new AbortController();abort.abort();await assert.rejects(api.measurementContent(args,{signal:abort.signal}));unknown=true;await assert.rejects(api.measurementContent({...args,chunk:2}));assert.equal(api.imageUrls.size,1);api.dispose();assert.equal(api.imageUrls.size,0);
console.log(JSON.stringify({pass:'v1222-local-measurement-smoke',reads,metadataOnly:true,normalRowRejectsMetadata:true,placementParity:true,abortedRejected:true,unknownDimensionsRejected:true}));
