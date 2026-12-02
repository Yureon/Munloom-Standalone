import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {scanRangeText,TEXT_SCAN_BLOCK:B}=await load('range-text.mjs');
const {parseDirect}=await load('source-store.mjs'),{createProvisionalNavigation}=await load('provisional-reader.mjs'),{previewAddress,resumePreview}=await load('preview-resume.mjs');
const token='a'.repeat(64),id='local-'+token;
const body=new File(['a'.repeat(23999)+'😀\r\n\r\n'+ '문장😀\r\n\r\n'.repeat(120000)],'Novel.txt');
const canonical=await parseDirect(body,token),snapshot={...canonical,readTextRange:(a,b)=>canonical.text.slice(a,b)},hash=canonical.book.contentHash;
let release,shown,done=false,requests=0;const gate=new Promise(r=>release=r),ready=new Promise(r=>shown=r),events=[];
const file={size:body.size,closed:false,async readRange(a,b){requests++;if(a>=B)await gate;return body.slice(a,b);}};
const scan=scanRangeText(file,id,{progressive:true,onProgress:e=>{if(e.committedReader){events.push(e.committedReader);if(e.committedReader.count>=2)shown(e.committedReader);}}}).then(v=>{done=true;return v;});
let timeout;try{
 const early=await Promise.race([ready,new Promise((_,rej)=>timeout=setTimeout(()=>rej(Error('No committed chunks')),5000))]);assert(!done);assert(!early.complete);assert(early.count>=2);const before=requests;
 const nav=createProvisionalNavigation();nav.update(early);const first=nav.open(0);assert(first);assert.equal(first.text,canonical.text.slice(first.charStart,first.charEnd));assert(!/[\uD800-\uDBFF]$/.test(first.text));assert.equal(first.charEnd,23999);
 const second=nav.move(1);assert(second.text.startsWith('😀'));assert.equal(first.charEnd,second.charStart);assert.equal(nav.move(-1).text,first.text);assert.equal(nav.move(-1),null);
 const start=second.charStart+1;assert.equal(nav.open(start).chunk,2);assert.equal(early.locate(start),2);assert.equal(early.locate(-1),null);assert.throws(()=>early.get(early.count+1));assert.equal(requests,before);
 assert.throws(()=>nav.update({...early,get:n=>({...early.get(n),blockCount:999999})}),/changed/);assert.equal(nav.current.chunk,2);
 release();const result=await scan;assert.equal(result.hash,hash);assert.deepEqual(result.manifest,canonical.manifest);const final=events.at(-1);assert(final.complete);assert.equal(final.count,result.manifest.totalChunks);assert.throws(()=>early.get(early.count+1));assert.equal(early.locate(early.get(early.count).charEnd),null);
 nav.update(final);assert.deepEqual(nav.current,second);for(let n=1;n<=final.count;n++){const page=final.get(n),c=result.manifest.chunks[n-1];for(const k of ['chunk','charStart','charEnd','blockStart','blockCount'])assert.equal(page[k],c[k]);assert.equal(page.text,snapshot.readTextRange(c.charStart,c.charEnd));}
 const address=previewAddress(snapshot,id,hash,second.text,1,second.charStart,second);assert(address);assert.equal(address.fileCharIndex,second.charStart);assert.equal(address.chunk,2);assert.equal(previewAddress(snapshot,id,hash,second.text,1,second.charStart,{...second,blockStart:second.blockStart+1}),null);
 assert.equal(previewAddress(snapshot,id,hash,second.text,1,second.charStart,{...second,charEnd:second.charEnd+1}),null);
 const stored={globalBlockIndex:88},app={state:{current:{novel:{id},contentHash:hash},readerSessionId:4,readerPositionInputVersion:0,loadedChunks:new Map(),progress:{byNovel:{[id]:stored}}},api:{book:async()=>snapshot},reader:{goPosition:async a=>{app.state.loadedChunks.set(a.chunk,{});}}};
 assert.deepEqual(await resumePreview(app,id,second.text,1,()=>true,second.charStart,second),address);assert.equal(app.state.progress.byNovel[id],stored);assert.equal(await resumePreview(app,id,second.text,1,()=>false,second.charStart,second),null);
 file.closed=true;assert.throws(()=>final.get(1),/expired/);nav.reset();assert.equal(nav.current,null);assert.equal(nav.count,0);
 console.log(JSON.stringify({earlyChunks:early.count,finalChunks:final.count,stableChunkParity:true,handoffFileChar:address.fileCharIndex,networkFreeNavigation:true}));
}finally{clearTimeout(timeout);release();await scan.catch(()=>{});}
// Invalid UTF-8 after a committed prefix revokes the old index completely.
const invalid=new File([new Uint8Array(B+10).fill(97),new Uint8Array([0xb0,0xa1])],'Novel.txt');let old;
const retried=await scanRangeText({size:invalid.size,readRange:async(a,b)=>invalid.slice(a,b)},id,{progressive:true,onProgress:e=>{if(e.encoding==='utf-8'&&e.committedReader?.count)old=e.committedReader;}});assert(old);assert.equal(retried.encoding,'euc-kr');assert.throws(()=>old.get(1),/expired/);assert.throws(()=>old.locate(0),/expired/);
// Closing/aborting and transport failure must revoke previously issued pages.
const ac=new AbortController();let issued;await assert.rejects(scanRangeText({size:body.size,readRange:async(a,b)=>body.slice(a,b)},id,{progressive:true,signal:ac.signal,onProgress:e=>{if(e.committedReader?.count){issued=e.committedReader;ac.abort();}}}),{name:'AbortError'});assert(issued);assert.throws(()=>issued.get(1),/expired/);
let failed;await assert.rejects(scanRangeText({size:body.size,readRange:async(a,b)=>{if(a>=B)throw Error('fixture failure');return body.slice(a,b);}},id,{progressive:true,onProgress:e=>{if(e.committedReader?.count)failed=e.committedReader;}}),/fixture failure/);assert(failed);assert.throws(()=>failed.get(1),/expired/);
console.log(JSON.stringify({pass:'standalone-stage39-provisional-index',encodingRetryRevoked:true,cancelRevoked:true,transportFailureRevoked:true,canonicalReaderBeforeComplete:false,progressWrite:false,browser:false}));
