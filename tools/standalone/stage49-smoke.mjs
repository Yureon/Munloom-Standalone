import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createCommittedChunkPublisher}=await load('provisional-reader.mjs');
const {createProvisionalSnapshot}=await load('provisional-session.mjs');
const {refreshProvisionalReader}=await load('provisional-refresh.mjs');
const {LocalReaderApi}=await load('scripts/rebuild/local/reader-api.mjs');
const {createProvisionalEngine}=await load('provisional-engine-ui.mjs');
const {splitContentBlocks}=await load('scripts/rebuild/features/reader/text-blocks.mjs');
const parts=['First chapter.\n\n','Second chapter.\n\n','Third chapter.\n\n'],text=parts.join(''),chunks=[];let chars=0,blocks=0,seq=0;
const add=part=>{const n=splitContentBlocks(part).length;chunks.push({chunk:chunks.length+1,charStart:chars,charEnd:chars+part.length,blockStart:blocks,blockCount:n});chars+=part.length;blocks+=n;};
const publish=createCommittedChunkPublisher(chunks,(a,b)=>text.slice(a,b),()=>true),opts=(x={})=>({token:String(++seq).padStart(64,'0'),name:'Novel.txt',encoding:'utf-8',...x});
add(parts[0]);const early=publish(),old=await createProvisionalSnapshot(early,opts({at:5}));add(parts[1]);const later=publish(),next=await createProvisionalSnapshot(later,opts({previous:old,at:5}));
const base=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'),'utf8')).base;
function fixture(mode='success'){
 const api=new LocalReaderApi({deviceId:'test'});api.standaloneDirect=Promise.resolve(old);globalThis.location=new URL('https://app.invalid'+base+'local-reader.html?standaloneSource=provisional&sourceToken='+old.book.id.slice(6));
 const state={standaloneProvisional:true,current:{novel:old.book,contentHash:old.book.contentHash},loadedChunks:new Map([[1,{}]])};let at=5,calls=[];
 const app={api,state,reader:{getViewportAddress:()=>({fileCharIndex:at}),async openNovel(book,entry){calls.push(book.id);const snap=await api.book(book.id);assert.equal(snap.book.id,book.id);assert.notEqual(book,snap.book);assert.equal(entry.fileCharIndex,5);assert.equal(entry.totalChunks,snap.manifest.totalChunks);assert.equal((await api.book(old.book.id)).book.contentHash,old.book.contentHash);
  if(book.id===next.book.id&&mode==='preflight')return null;
  state.current={novel:book,contentHash:snap.book.contentHash};state.loadedChunks=new Map([[entry.chunk,{}]]);
  if(book.id===next.book.id&&mode==='late')return null;
  if(book.id===old.book.id&&mode==='unrecoverable')return null;
  if(book.id===next.book.id&&mode==='unrecoverable')return null;
  return state.current;
 }}};return {app,calls};
}
for(const [mode,expected] of [['success','committed'],['preflight','preserved'],['late','preserved'],['unrecoverable','failed']]){
 const {app,calls}=fixture(mode);let commits=0;
 assert.equal(await refreshProvisionalReader(app,old,next,{active:()=>true,commit:()=>{commits++;return true;}}),expected);assert.equal(app.api.standaloneProvisionalCandidate,null);
 assert.equal(commits,mode==='success'?1:0);assert.equal((await app.api.standaloneDirect).book.id,mode==='success'?next.book.id:old.book.id);assert.equal(calls.length,['late','unrecoverable'].includes(mode)?2:1);
 if(expected!=='failed')assert.equal(app.state.current.novel.id,mode==='success'?next.book.id:old.book.id);
 if(mode==='success')await assert.rejects(app.api.book(old.book.id),/Direct source mismatch/);
 app.api.dispose();
}
const {app,calls}=fixture();assert.equal(await refreshProvisionalReader(app,old,next,{active:()=>true,commit:()=>false}),'preserved');assert.equal(calls.length,2);assert.equal(app.state.current.novel.id,old.book.id);
// Parent lifecycle: real snapshot capabilities and same iframe identity; only
// the reader open is modeled. Stage 46 retains the separate-frame fallback test.
class Element extends EventTarget{
 constructor(tag){super();this.tag=tag;this.children=[];this.dataset={};if(tag==='iframe'){const w={location:{href:'about:blank'},focus(){},history:{replaceState(_s,_t,url){w.location={href:url};}}};this.contentWindow=w;}}
 append(...els){for(const el of els){el.parent=this;this.children.push(el);}}remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;}setAttribute(){}removeAttribute(){}set src(v){this._src=v;if(this.contentWindow)this.contentWindow.location={href:v};}get src(){return this._src;}
}
const walk=(e,tag)=>[...(e.tag===tag?[e]:[]),...e.children.flatMap(x=>walk(x,tag))];globalThis.window={};globalThis.document={createElement:t=>new Element(t)};
const dialog=new Element('dialog');let restored,errors=0,disposals=0;
const controller=createProvisionalEngine({dialog,canonical:new Element('iframe'),file:{name:'Novel.txt'},readerUrl:(t,k)=>`https://app.invalid/local-reader.html?standaloneSource=${k}&sourceToken=${t}`,newToken:()=>opts().token,button:(ko,en,fn)=>Object.assign(new Element('button'),{onclick:fn}),labelText:(el,ko,en)=>el.textContent=en,active:()=>true,atPreview:async()=>5,restorePreview:a=>restored=a,finish(){},failed:()=>errors++,rememberPosition:false});
const token=f=>new URL(f.contentWindow.location.href).searchParams.get('sourceToken');
try{
 controller.update(early,'utf-8');assert(await controller.open());const frame=walk(dialog,'iframe')[0],w=frame.contentWindow,firstToken=token(frame),first=window.__munloomProvisionalSource(w,firstToken);const readerApp={api:{dispose(){disposals++;}},state:{standaloneProvisional:true,current:{novel:first.book,contentHash:first.book.contentHash}},reader:{getViewportAddress:()=>({fileCharIndex:5})},standaloneRefreshPrefix:async(a,b,h)=>{assert.equal(a,first);assert(h.active());assert.equal(walk(dialog,'iframe').length,1);assert.equal(b.entry.fileCharIndex,5);readerApp.state.current={novel:b.book,contentHash:b.book.contentHash};return h.commit()?'committed':'failed';}};w.TxtReaderRebuild=readerApp;window.__munloomProvisionalReady(w,firstToken,true);
 controller.update(later,'utf-8');assert(await controller.open(true));assert.deepEqual(walk(dialog,'iframe'),[frame]);assert(!frame.inert);assert.equal(disposals,0);assert.notEqual(token(frame),firstToken);assert.equal(window.__munloomProvisionalSource(w,firstToken),null);assert.throws(()=>first.readTextRange(0,1),/expired/);assert.equal(window.__munloomProvisionalSource(w,token(frame)).manifest.totalChunks,2);
 // A safely preserved failure uses the old two-phase iframe path.
 add(parts[2]);controller.update(publish(true),'utf-8');readerApp.standaloneRefreshPrefix=async()=> 'preserved';assert(await controller.open(true));assert.equal(walk(dialog,'iframe').length,2);const rejected=walk(dialog,'iframe')[1];window.__munloomProvisionalReady(rejected.contentWindow,token(rejected),false);assert.deepEqual(walk(dialog,'iframe'),[frame]);assert(!frame.inert);assert.equal(errors,1);
 // A failed same-frame refresh cannot expose a partially opened reader.
 readerApp.standaloneRefreshPrefix=async()=> 'failed';assert.equal(await controller.open(true),false);assert.equal(walk(dialog,'iframe').length,0);assert.equal(restored,5);assert.equal(errors,2);assert.equal(disposals,1);
}finally{controller.dispose();}
console.log(JSON.stringify({pass:'standalone-stage49-reuse-provisional-frame',actualLocalReaderApi:true,readerOpenMock:true,sameFrame:true,oldLeaseRevoked:true,preflightRollback:true,postOpenRollback:true,failedRecoveryPreview:true,browser:false}));
