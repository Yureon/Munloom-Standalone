import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {localCoverRenderer}=await import(pathToFileURL(resolve(process.argv[2],'scripts/rebuild/local/book-presentation.mjs')));
const doc=globalThis.document={hidden:false};
let observers=[],live=new Set(),created=0,revoked=0;
const savedCreate=URL.createObjectURL,savedRevoke=URL.revokeObjectURL;
URL.createObjectURL=()=>{const url='blob:fixture/'+ ++created;live.add(url);return url;};
URL.revokeObjectURL=url=>{assert(live.delete(url),'double/unknown revoke');revoked++;};
globalThis.IntersectionObserver=class{
 constructor(callback){this.callback=callback;this.targets=new Set();observers.push(this);}
 observe(target){this.targets.add(target);}
 unobserve(target){this.targets.delete(target);}
 disconnect(){this.targets.clear();}
 emit(...changes){this.callback(changes.map(([card,isIntersecting])=>({target:card.parentElement,isIntersecting})));}
};
function card(id,key=''){
 const listeners=new Map(),classes=new Set();
 const image={dataset:{localCoverId:id,localCoverKey:key},ownerDocument:doc,isConnected:true,hidden:true,src:'',addEventListener(k,v){listeners.set(k,v);},removeEventListener(k,v){if(listeners.get(k)===v)listeners.delete(k);},removeAttribute(k){if(k==='src')this.src='';},error(){listeners.get('error')?.();},listeners};
 image.parentElement={classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},querySelector:()=>image};
 return {image,parentElement:image.parentElement,querySelectorAll:()=>[image]};
}
const settle=()=>new Promise(r=>setImmediate(r));
const pending=[];let running=0,peak=0;
const renderer=localCoverRenderer({readCover:(id,opts)=>new Promise((resolve,reject)=>{running++;peak=Math.max(peak,running);pending.push({id,key:opts.coverKey,finish(blob=new Blob(['cover'])){running--;resolve(blob);},fail(){running--;reject(Error('read failed'));}});})});
let a=card('a','shared'),b=card('b','shared'),c=card('c'),d=card('d');renderer.append([a,b,c,d]);let io=observers.at(-1);io.emit([a,true],[b,true],[c,true],[d,true]);await settle();assert.deepEqual(pending.map(x=>x.id),['a','c']);assert.equal(peak,2); // distinct keys occupy slots
io.emit([d,false]);renderer.remove([a]);assert(!a.image.src);pending[0].finish();await settle();assert(b.image.src);assert(!a.image.src);assert.equal(pending.length,2);assert.equal(live.size,1); // invisible queued d never read
renderer.append([a]);io.emit([a,true]);assert.equal(a.image.src,b.image.src);assert.equal(pending.length,2);renderer.remove([b]);assert.equal(live.size,1);io.emit([a,false]);assert.equal(live.size,0);assert.equal(a.image.listeners.size,0);
// A removed and re-added node receives only its current key, not stale data.
renderer.remove([c]);c.image.dataset.localCoverKey='new';renderer.append([c]);io.emit([c,true]);await settle();assert.equal(pending.at(-1).key,'new');pending[1].finish();await settle();assert(!c.image.src);pending[2].finish();await settle();assert(c.image.src);c.image.error();assert.equal(live.size,0);
// A generation clear cannot publish a late result or disturb a new same-key job.
let e=card('e'),f=card('f');renderer.append([e]);io.emit([e,true]);await settle();const old=pending.at(-1);renderer.clear();renderer.append([e,f]);const fresh=observers.at(-1);fresh.emit([e,true],[f,true]);await settle();assert.equal(running,2);old.finish();await settle();assert(!e.image.src);const newer=pending.filter(x=>x.id==='e').at(-1);assert.notEqual(newer,old);newer.finish();await settle();assert(e.image.src);pending.find(x=>x.id==='f').fail();await settle();assert(!f.image.src);fresh.emit([f,false],[f,true]);await settle();pending.at(-1).finish();await settle();assert(f.image.src);renderer.clear();assert.equal(live.size,0);assert.equal(created,revoked);assert.equal(running,0);assert.equal(peak,2);
// A job cancelled synchronously before its database callback never starts.
let g=card('g');renderer.append([g]);let n=pending.length;observers.at(-1).emit([g,true]);renderer.remove([g]);await settle();assert.equal(pending.length,n);renderer.clear();
// No IntersectionObserver: dedupe and lifecycle still work.
delete globalThis.IntersectionObserver;let h=card('h','fallback'),i=card('i','fallback');renderer.append([h,i]);await settle();assert.equal(pending.length,n+1);pending.at(-1).finish();await settle();assert.equal(h.image.src,i.image.src);renderer.clear();assert.equal(live.size,0);assert.equal(created,revoked);
// Same-snapshot atomic replacement: loaded keyed covers are handed off,
// unkeyed/changed/unused resources are not retained and pending jobs are fenced.
let before=card('before','handoff'),legacy=card('legacy'),unused=card('unused','unused');renderer.append([before,legacy,unused]);await settle();pending.filter(x=>['before','legacy'].includes(x.id)).forEach(x=>x.finish());await settle();pending.at(-1).finish();await settle();const oldURL=before.image.src,legacyURL=legacy.image.src;assert(oldURL&&legacyURL&&unused.image.src);let next=card('before','handoff'),nextLegacy=card('legacy'),newKey=card('unused','new-key');let beforeReads=pending.length;renderer.replace([next,nextLegacy,newKey],()=>{before.image.isConnected=legacy.image.isConnected=unused.image.isConnected=false;});await settle();assert.equal(next.image.src,oldURL);assert(!live.has(legacyURL));assert.equal(pending.length-beforeReads,2);pending.slice(beforeReads).forEach(x=>x.finish());await settle();assert(nextLegacy.image.src&&nextLegacy.image.src!==legacyURL);assert(newKey.image.src);assert.equal(live.size,3);renderer.clear();assert.equal(live.size,0);
// With IntersectionObserver, transfer is immediate, but a subsequent
// non-intersecting notification releases the handed-off resource.
globalThis.IntersectionObserver=class{constructor(cb){this.cb=cb;observers.push(this);}observe(){}unobserve(){}disconnect(){}emit(card,visible){this.cb([{target:card.parentElement,isIntersecting:visible}]);}};
let oldCard=card('a','io-key'),nextCard=card('a','io-key');renderer.append([oldCard]);observers.at(-1).emit(oldCard,true);await settle();pending.at(-1).finish();await settle();const url=oldCard.image.src;beforeReads=pending.length;renderer.replace([nextCard],()=>{oldCard.image.isConnected=false;});assert.equal(nextCard.image.src,url);observers.at(-1).emit(nextCard,true);await settle();assert.equal(pending.length,beforeReads);observers.at(-1).emit(nextCard,false);assert.equal(live.size,0);renderer.clear();
// A failing commit cannot retain any pinned URL.
oldCard=card('a','fail-key');renderer.append([oldCard]);observers.at(-1).emit(oldCard,true);await settle();pending.at(-1).finish();await settle();assert.throws(()=>renderer.replace([card('a','fail-key')],()=>{throw Error('commit failed');}),/commit failed/);assert.equal(live.size,0);assert.equal(created,revoked);
URL.createObjectURL=savedCreate;URL.revokeObjectURL=savedRevoke;
console.log(JSON.stringify({pass:'stage114',distinctKeyConcurrency:peak,queuedCancellation:true,generationIsolation:true,lateResultBlocked:true,retry:true,fallback:true,atomicHandoff:true,unkeyedRejected:true,failedCommitCleanup:true,created,revoked}));
