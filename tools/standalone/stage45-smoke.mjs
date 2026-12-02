import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {scanRangeText,TEXT_SCAN_BLOCK:B}=await load('range-text.mjs');
const {createProvisionalSnapshot,captureProvisionalAnchor,installProvisionalWriteBarrier}=await load('provisional-session.mjs');
const {parseDirect,readerSource}=await load('source-store.mjs');
const {previewAddress,resumePreview}=await load('preview-resume.mjs');
const body=new File(['EP.1: Test\r\n'+'a'.repeat(23999)+'😀\r\n\r\n'+'문장😀\r\n\r\n'.repeat(60000)],'Novel.txt'),token='a'.repeat(64),id='local-'+token;
let release,shown,done=false,requests=0,last,active=true;
const gate=new Promise(r=>release=r),ready=new Promise(r=>shown=r);
const file={size:body.size,closed:false,async readRange(a,b){requests++;if(a>=B)await gate;return body.slice(a,b);}};
const scan=scanRangeText(file,id,{progressive:true,onProgress:e=>{if(e.committedReader){last=e.committedReader;if(last.count>=2)shown(last);}}}).then(v=>{done=true;return v;});
let timer;
try{
 const early=await Promise.race([ready,new Promise((_,rej)=>timer=setTimeout(()=>rej(Error('No committed chunks')),5000))]);assert(!done);
 const canonical=await parseDirect(body,token),before=requests;
 const p=await createProvisionalSnapshot(early,{token:'b'.repeat(64),name:body.name,encoding:'utf-8',active:()=>active,at:early.get(2).charStart});
 assert.equal(p.book.contentHash,createHash('sha256').update(canonical.text.slice(0,p.manifest.totalChars)).digest('hex'));
 assert.notEqual(p.book.id,id);assert.notEqual(p.book.contentHash,canonical.book.contentHash);assert.equal(p.manifest.totalChunks,early.count);assert.deepEqual(p.manifest.chunks,canonical.manifest.chunks.slice(0,early.count));
 assert.equal(p.readTextRange(0,4096),canonical.text.slice(0,4096));assert.throws(()=>p.readTextRange(0,p.manifest.totalChars+1));
 const a={fileCharIndex:early.get(2).charStart+5};const app={state:{standaloneProvisional:true,current:{novel:p.book,contentHash:p.book.contentHash}},reader:{getViewportAddress:()=>a}};
 const anchor=captureProvisionalAnchor(app,p);assert(anchor);assert.equal(anchor.at,a.fileCharIndex);assert.equal(captureProvisionalAnchor({...app,state:{...app.state,standaloneProvisional:false}},p),null);
 const sw={};globalThis.window=sw;globalThis.parent={__munloomProvisionalSource:(caller,t)=>caller===sw&&t===p.book.id.slice(6)&&active?p:null};
 const base=JSON.parse((await import('node:fs')).readFileSync(path.join(root,'standalone-assets.json'),'utf8')).base;
 globalThis.location=new URL('https://app.invalid'+base+'local-reader.html?standaloneSource=provisional&sourceToken='+p.book.id.slice(6));
 assert.equal(await readerSource(p.book.id),p);await assert.rejects(readerSource(id));
 const {LocalReaderApi}=await load('scripts/rebuild/local/reader-api.mjs');const api=new LocalReaderApi({deviceId:'test'});
 assert.equal(await api.book(p.book.id),p);assert.equal((await api.request('/api/novels/'+p.book.id+'/meta')).novel,p.book);
 assert.equal(await api.request('/api/novels/'+p.book.id+'/block-manifest'),p.manifest);
 const content=await api.request('/api/novels/'+p.book.id+'/content?chunk=2');assert.equal(content.content,early.get(2).text);
 const chapters=await api.request('/api/novels/'+p.book.id+'/chapters');assert.equal(chapters.totalChars,p.manifest.totalChars);
 await assert.rejects(api.request('/api/user-state/shared',{method:'PUT',body:{}}),/read-only/);
 assert.equal(requests,before);assert(!done);
 release();await scan;assert(last.complete);
 const next=await createProvisionalSnapshot(last,{token:'c'.repeat(64),name:body.name,encoding:'utf-8',at:anchor.at,previous:p});
 assert.equal(next.entry.fileCharIndex,anchor.at);assert.equal(next.book.contentHash,canonical.book.contentHash);assert.notEqual(next.book.id,p.book.id);assert.equal(p.manifest.totalChunks,early.count);
 const changed={...p,readTextRange:()=>''};await assert.rejects(createProvisionalSnapshot(last,{token:'d'.repeat(64),name:body.name,encoding:'utf-8',previous:changed}),/prefix changed/);
 const full={...canonical,readTextRange:(a,b)=>canonical.text.slice(a,b)};const stored={globalBlockIndex:999};const canonApp={state:{current:{novel:{id},contentHash:canonical.book.contentHash},readerSessionId:4,readerPositionInputVersion:0,loadedChunks:new Map(),progress:{byNovel:{[id]:stored}}},api:{book:async()=>full},reader:{goPosition:async a=>canonApp.state.loadedChunks.set(a.chunk,{})}};
 const target=await resumePreview(canonApp,id,anchor.page.text,anchor.offset,()=>true,anchor.page.charStart,anchor.page);assert.equal(target.fileCharIndex,anchor.at);assert.equal(canonApp.state.progress.byNovel[id],stored);
 active=false;assert.throws(()=>p.readTextRange(0,1),/expired/);await assert.rejects(readerSource(p.book.id),/expired/);
 file.closed=true;assert.throws(()=>next.readTextRange(0,1),/expired/);
 console.log(JSON.stringify({prefixChunks:p.manifest.totalChunks,fullChunks:next.manifest.totalChunks,actualReaderApi:true,networkFree:true,anchor:anchor.at,canonicalHandoff:true}));
}finally{clearTimeout(timer);release();await scan.catch(()=>{});}
class Storage {constructor(){this.data=new Map([['existing','saved']]);}getItem(k){return this.data.get(k)??null;}setItem(k,v){this.data.set(k,v);}removeItem(k){this.data.delete(k);}clear(){this.data.clear();}}
class DB {transaction(s,m){return [s,m];}}
class Factory {deleteDatabase(){return true;}open(){const request=new EventTarget();request.transaction={abort(){request.aborted=true;}};return request;}}
const env={Storage,IDBDatabase:DB,IDBFactory:Factory,window:{},parent:{},location:{href:'https://app.invalid/local-reader.html?standaloneSource=provisional'}};
assert.throws(()=>installProvisionalWriteBarrier({...env,parent:env.window}),/context/);installProvisionalWriteBarrier(env);
const s=new Storage();assert.equal(s.getItem('existing'),'saved');s.setItem('existing','temp');assert.equal(s.getItem('existing'),'temp');assert.equal(s.data.get('existing'),'saved');s.removeItem('existing');assert.equal(s.getItem('existing'),null);assert.equal(s.data.get('existing'),'saved');assert.throws(()=>s.clear(),{name:'ReadOnlyError'});
assert.deepEqual(new DB().transaction('store','readonly'),['store','readonly']);assert.throws(()=>new DB().transaction('store','readwrite'),{name:'ReadOnlyError'});assert.throws(()=>new Factory().deleteDatabase(),{name:'ReadOnlyError'});const r=new Factory().open();const e=new Event('upgradeneeded');Object.defineProperty(e,'oldVersion',{value:1});r.dispatchEvent(e);assert(r.aborted);
console.log(JSON.stringify({pass:'standalone-stage45-provisional-common-reader',storageGuardMock:true,browser:false}));
