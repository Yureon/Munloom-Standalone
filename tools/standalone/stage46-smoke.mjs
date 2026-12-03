import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createProvisionalEngine}=await load('provisional-engine-ui.mjs');
const {splitContentBlocks}=await load('scripts/rebuild/features/reader/text-blocks.mjs');
// Model the parent/child identity and lease lifecycle independently of browser
// rendering. Browser smoke separately runs the actual iframe boot and refresh.
class Element extends EventTarget{
 constructor(tag){super();this.tag=tag;this.children=[];this.dataset={};this.attrs=new Map();this.inert=false;if(tag==='iframe')this.contentWindow={location:{href:'about:blank'},focus(){}};}
 append(...items){for(const el of items){el.parent=this;this.children.push(el);}}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(el=>el!==this);this.parent=null;}
 setAttribute(k,v){this.attrs.set(k,String(v));}
 removeAttribute(k){this.attrs.delete(k);}
 set src(v){this._src=v;if(this.contentWindow)this.contentWindow.location={href:v};}
 get src(){return this._src;}
}
const elems=(node,predicate)=>[...(predicate(node)?[node]:[]),...node.children.flatMap(x=>elems(x,predicate))];
globalThis.window={};globalThis.document={createElement:tag=>new Element(tag)};
const texts=['First chapter.\n\n','Second chapter.\n\n','Third chapter.\n\n'];
function reader(count,mutate=false){let offset=0,block=0;const pages=texts.slice(0,count).map((text,i)=>{if(mutate&&i===0)text='Worst chapter.\n\n';const p={chunk:i+1,charStart:offset,charEnd:offset+text.length,blockStart:block,blockCount:splitContentBlocks(text).length,text};offset=p.charEnd;block+=p.blockCount;return p;});return {count,get:n=>pages[n-1],locate:at=>pages.find(p=>p.charStart<=at&&at<p.charEnd)?.chunk};}
let active=true,sequence=0,failures=0,restored=null,finished=0;
const dialog=new Element('dialog'),canonical=new Element('iframe');
const controller=createProvisionalEngine({dialog,canonical,file:{name:'Novel.txt'},readerUrl:(token,kind)=>`https://app.invalid/local-reader.html?standaloneSource=${kind}&sourceToken=${token}`,newToken:()=>String(++sequence).padStart(64,'0'),button:(ko,en,fn)=>Object.assign(new Element('button'),{onclick:fn}),labelText:(el,ko,en)=>el.textContent=en,active:()=>active,atPreview:async()=>0,restorePreview:at=>restored=at,finish:()=>finished++,failed:()=>failures++,rememberPosition:false,canonicalId:'local-'+'a'.repeat(64),confirmResume:()=>true});
const frames=()=>elems(dialog,e=>e.tag==='iframe'),control=name=>elems(dialog,e=>e.dataset.earlyAction===name)[0];
const token=f=>new URL(f.src).searchParams.get('sourceToken');
const lookup=f=>window.__munloomProvisionalSource?.(f.contentWindow,token(f));
function ready(f,ok=true){const snap=lookup(f);assert(snap);if(ok)f.contentWindow.TxtReaderRebuild={state:{standaloneProvisional:true,current:{novel:snap.book,contentHash:snap.book.contentHash}},reader:{getViewportAddress:()=>({fileCharIndex:snap.entry.fileCharIndex})}};window.__munloomProvisionalReady(f.contentWindow,token(f),ok);}
try{
 controller.update(reader(1),'utf-8');assert(await controller.open());assert.equal(frames().length,1);const first=frames()[0];assert(first.inert);assert(first.dataset.provisionalPending);assert.equal(window.__munloomProvisionalSource({},token(first)),null);ready(first);assert(!first.inert);assert.equal(first.dataset.provisionalEngine,'true');const firstSnap=lookup(first);assert.equal(firstSnap.manifest.totalChunks,1);
 assert.equal(await controller.open(true),false);assert.equal(sequence,1);assert(control('refresh').disabled);
 // Candidate boot failure leaves the old frame, position and capability alive.
 controller.update(reader(2),'utf-8');assert(await controller.open(true));assert.equal(frames().length,2);const rejected=frames()[1],rejectedSnap=lookup(rejected);assert(first.inert);assert.equal(lookup(first),firstSnap);assert.equal(await controller.open(true),false);assert(controller.requestBack(first.contentWindow,token(first)));assert.equal(frames().length,2);ready(rejected,false);assert.deepEqual(frames(),[first]);assert(!first.inert);assert.equal(lookup(first),firstSnap);assert.throws(()=>rejectedSnap.readTextRange(0,1),/expired/);assert.equal(failures,1);
 // A bounded boot deadline rolls back without revoking the live reader.
 const realTimer=globalThis.setTimeout;let expire;
 globalThis.setTimeout=(fn,ms,...args)=>{if(ms===45000)expire=fn;return realTimer(fn,ms,...args);};
 try{assert(await controller.open(true));assert(expire);const timed=frames()[1],timedSnap=lookup(timed);expire();assert.deepEqual(frames(),[first]);assert(!first.inert);assert.throws(()=>timedSnap.readTextRange(0,1),/expired/);assert.equal(failures,2);}finally{globalThis.setTimeout=realTimer;}
 controller.update(reader(2,true),'utf-8');assert.equal(await controller.open(true),false);assert.deepEqual(frames(),[first]);assert(!first.inert);assert.equal(failures,3);
 controller.update(reader(2),'utf-8');first.contentWindow.TxtReaderRebuild.reader.getViewportAddress=()=>({fileCharIndex:5});assert(await controller.open(true));const replacement=frames()[1],next=lookup(replacement);assert.equal(next.entry.fileCharIndex,5);assert.equal(next.manifest.totalChunks,2);assert.equal(next.manifest.chunks[0],firstSnap.manifest.chunks[0]);const staleToken=token(first),staleWindow=first.contentWindow;ready(replacement);assert.deepEqual(frames(),[replacement]);assert(!replacement.inert);assert.equal(window.__munloomProvisionalSource(staleWindow,staleToken),null);assert.throws(()=>firstSnap.readTextRange(0,1),/expired/);assert.equal(lookup(replacement),next);
 // Late ready notifications cannot commit a stale candidate or replace a live reader.
 window.__munloomProvisionalReady(staleWindow,staleToken,true);assert.deepEqual(frames(),[replacement]);
 controller.update(reader(3),'utf-8');assert(await controller.open(true));const cancelled=frames()[1],cancelledSnap=lookup(cancelled),late=window.__munloomProvisionalReady,cancelToken=token(cancelled);control('back').onclick();assert.equal(frames().length,0);assert.equal(restored,5);assert.equal(window.__munloomProvisionalSource,undefined);assert.throws(()=>cancelledSnap.readTextRange(0,1),/expired/);late(cancelled.contentWindow,cancelToken,true);assert.equal(frames().length,0);assert.equal(finished,0);
 // Native back from a ready provisional reader returns to the preview.
 controller.update(reader(2),'utf-8');assert(await controller.open());const native=frames()[0];ready(native);assert(control('back').hidden);assert(!controller.requestBack({},token(native)));assert(controller.requestBack(native.contentWindow,token(native)));assert.equal(frames().length,0);assert.equal(restored,0);
 // Closing during prefix construction cannot publish a late iframe.
 const interrupted=controller.open();controller.reset();assert.equal(await interrupted,false);assert.equal(frames().length,0);assert.equal(controller.available,false);
 // First boot failure cleans all hooks and frames.
 controller.update(reader(1),'utf-8');assert(await controller.open());ready(frames()[0],false);assert.equal(frames().length,0);assert.equal(window.__munloomProvisionalReady,undefined);
 console.log(JSON.stringify({pass:'standalone-stage46-transactional-prefix-refresh',sameCountSkipped:true,verifiedMetadataReused:true,failedBootRollback:true,timeoutRollback:true,prefixChangeRollback:true,anchor:5,staleLeaseRevoked:true,cancelledRefresh:true,browser:false}));
}finally{active=false;controller.dispose();}
