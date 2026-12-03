import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {buildUnifiedIndex,searchUnifiedIndex}=await load('unified-search.mjs');
const {openSaved,openTemporary,copySavedToLibrary}=await load('source-ui.mjs');
const {parseDirect,readerSource}=await load('source-store.mjs');
const base=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'))).base;
const id='b'.repeat(64),file=new File(['First paragraph.\n\nSecond paragraph.'],'Fixture.txt');
const parsed=await parseDirect(file,id);
const books=Array.from({length:205},(_,i)=>({id:'ordinary-'+i,title:'Book '+i}));books.push({id:'hidden',title:'Hidden',localHiddenAt:1},{id:'deleted',title:'Deleted',localDeletedAt:1});
const remote={profiles:[{id:'p',label:'NAS'}],recent:[{profileId:'p',key:'a',mode:'full',name:'Remote.txt'}],indexes:[{profileId:'p',at:1,rows:[{name:'Indexed.txt',key:'b',trail:[],path:'/'}]}]};
const sources=[{kind:'linked',name:'Linked.txt',token:id},{kind:'opfs',name:'Vault.txt',token:'c'.repeat(64)},{kind:'folder',name:'Folder',token:'d'.repeat(64)}];
const index=buildUnifiedIndex(books,sources,remote);assert.equal(searchUnifiedIndex(index,'').total,0);assert.equal(searchUnifiedIndex(index,'',{browse:true}).total,209);assert.equal(searchUnifiedIndex(index,'',{browse:true,offset:200}).rows.length,9);assert.equal(searchUnifiedIndex(index,'',{browse:true,kind:'linked'}).total,1);assert.equal(searchUnifiedIndex(index,'indexed',{browse:true}).rows[0].kind,'remote-index');assert.equal(searchUnifiedIndex(index,'hidden',{browse:true}).total,0);
class El extends EventTarget{constructor(tag){super();this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.open=false;if(tag==='iframe')this.contentWindow={location:{pathname:'about:blank'}};}append(...items){for(const item of items){item.parent=this;this.children.push(item);}}remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k];}removeAttribute(k){delete this.attrs[k];}showModal(){this.open=true;}close(){this.open=false;this.dispatchEvent(new Event('close'));}set src(v){this._src=v;this.contentWindow.location=new URL(v,'https://test.invalid');}get src(){return this._src;}}
const body=new El('body'),doc=new EventTarget();Object.assign(doc,{body,documentElement:{dataset:{siteLanguage:'ko'}},createElement:t=>new El(t),querySelector:sel=>sel==='.standalone-temporary'?body.children.find(x=>x.className==='standalone-temporary')||null:null});
const win=new EventTarget(),locationUrl=new URL('https://test.invalid'+base+'local-library.html');let assigned='';Object.assign(win,{location:locationUrl});globalThis.window=win;globalThis.document=doc;globalThis.location={href:locationUrl.href,origin:locationUrl.origin,assign:v=>assigned=v};
let prompts=0,queries=0,reads=0;const record={token:id,kind:'linked',name:file.name,hash:parsed.book.contentHash,handle:{kind:'file',async requestPermission(){prompts++;return 'granted';},async queryPermission(){queries++;return 'prompt';},async getFile(){reads++;return file;}}};
await openSaved(record);assert.equal(assigned,'');assert.equal(prompts,1);assert.equal(queries,0);const dialog=body.children[0],frame=dialog.children.find(x=>x.tag==='iframe'),lookup=win.__munloomTemporarySource;assert(dialog.open);assert.equal(new URL(frame.src).pathname,base+'local-reader.html');assert.equal(new URL(frame.src).searchParams.get('rememberPosition'),'1');assert.equal(lookup({},id),null);assert.equal(lookup(frame.contentWindow,'a'.repeat(64)),null);assert.equal(lookup(frame.contentWindow,id).file,file);
// Actual source adapter running with the selected frame identity, not a
// second requestPermission call. An independent top-level URL fails closed.
const outerLocation=globalThis.location;globalThis.parent=win;globalThis.window=frame.contentWindow;globalThis.location=new URL(frame.src);assert.equal((await readerSource('local-'+id)).book.contentHash,record.hash);globalThis.window=win;globalThis.parent=win;globalThis.location=outerLocation;
win.dispatchEvent(new Event('pagehide'));assert(!dialog.open);assert.equal(lookup(frame.contentWindow,id),null);assert.equal(body.children.length,0);assert.equal(win.__munloomTemporarySource,undefined);
let released=0;openTemporary(file,{release:()=>released++});const temp=body.children[0],tf=temp.children.find(x=>x.tag==='iframe'),tl=win.__munloomTemporarySource,tt=new URL(tf.src).searchParams.get('sourceToken');assert.equal(tl(tf.contentWindow,tt),file);win.dispatchEvent(new Event('pagehide'));assert.equal(released,1);assert.equal(tl(tf.contentWindow,tt),null);assert.equal(body.children.length,0);
let imported;await copySavedToLibrary({standaloneImportFiles:files=>imported=files},record);assert.deepEqual(imported,[file]);assert.equal(queries,0);assert.equal(reads,2);
await assert.rejects(openSaved({...record,handle:{...record.handle,requestPermission:async()=> 'denied'}}),/not granted/);assert.equal(body.children.length,0);
await openSaved({kind:'opfs',token:id});assert.equal(new URL(assigned).searchParams.get('standaloneSource'),'opfs');assert.equal(body.children.length,0);
const batch=fs.readFileSync(path.join(root,'scripts/rebuild/local/import-batch.mjs'),'utf8');assert(batch.includes("changed ||= entry.state==='added'||entry.state==='duplicate'"));
console.log(JSON.stringify({pass:'standalone-stage54-unified-shelf-linked-session',browseRows:209,paged:true,permissionsInOwner:true,wrongOwnerRejected:true,linkedHashPreserved:true,pagehideRevoked:true,releaseOnce:true,copyDelegated:true,opfsRoutePreserved:true,duplicateRefresh:true,browser:false}));
