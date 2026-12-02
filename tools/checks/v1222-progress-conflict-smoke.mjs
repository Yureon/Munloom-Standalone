import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {syncProgressState,checkRemoteProgressOnResume,cancelRemoteProgressProbe,clearProgressConflictNotice} from '../../public/scripts/rebuild/features/reader/progress.mjs';
import {setStorageScope,getStorageScope} from '../../public/scripts/rebuild/core/storage.mjs';
const require=createRequire(import.meta.url),normalizer=require('../../server/services/state-normalizer'),{createStateWriteService}=require('../../server/services/state-write-service');
const own='android-device-12345678',other='tablet-device-12345678',writer='a'.repeat(32),tab2='b'.repeat(32),id=n=>n.toString(16).padStart(32,'0');
const snap=(n,{device=own,session=writer,base=0,seq=n,ratio=n/10}={})=>({novelId:'book',episodeId:null,chunk:n,totalChunks:10,ratio,ts:1700000000000+n,sourceDeviceId:device,sourceDeviceName:device===own?'Android':'Tablet',progressBaseVersion:base,progressMutationId:id(n),progressWriterId:session,progressWriterSequence:seq});
const serviceFixture=()=>{let data=normalizer.createEmptyUserState();const service=createStateWriteService({syncStateService:{get:()=>data,set:v=>(data=v),saveSoon:()=>true},normalizer});return {service,get:()=>data,send(s,v){return service.saveProgressDelta({snapshot:s,expectedProgressVersion:s.progressBaseVersion,previousProgressMutationId:s.previousProgressMutationId,syncVersion:v},s.novelId)}};};
// Server: newest lifecycle commit arrives first; older writes cannot rewind it.
{
 const f=serviceFixture(),newer=f.send(snap(2),1);assert.equal(newer.progressSnapshot.progressWriterSequence,2);
 const old=f.send(snap(1),2);assert.equal(old.reason,'progress_superseded_on_same_device');assert.equal(old.progressSnapshot.chunk,2);
 const newerStill=f.send(snap(3),2);assert.equal(newerStill.reason,'progress_changed_on_same_device');
 const otherTab=f.send(snap(4,{session:tab2}),2);assert.equal(otherTab.reason,'progress_changed_on_same_device');
 const remote=f.send(snap(5,{device:other,session:tab2}),2);assert.equal(remote.reason,'progress_changed_on_another_device');assert.equal(f.get().shared.progress.byNovel.book.chunk,2);
 const reverse=f.send({...snap(6,{base:1,ratio:.1}),previousProgressMutationId:id(2)},2);assert.equal(reverse.progressSnapshot.ratio,.1,'newer intentional reverse must remain valid');
}
// Lightweight DOM adapter for actual actionToast and client conflict handling.
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.listeners={};this.textContent='';this.className='';this.classList={add:(c)=>{if(!this.className.split(' ').includes(c))this.className+=' '+c;},remove:c=>this.className=this.className.split(' ').filter(x=>x!==c).join('')};}
 setAttribute(k,v){this.attrs[k]=String(v);if(k==='id')this.id=v;if(k==='hidden')this.hidden=true;}
 removeAttribute(k){delete this.attrs[k];}
 addEventListener(k,fn){(this.listeners[k]??=[]).push(fn);}
 async click(){for(const fn of this.listeners.click||[])await fn({});}
 append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
 contains(n){return n===this||this.children.some(c=>c.contains(n));}
 matches(q){return q.startsWith('.')&&this.className.split(' ').includes(q.slice(1));}
 querySelectorAll(q){return this.children.flatMap(c=>[...(c.matches(q)?[c]:[]),...c.querySelectorAll(q)]);}
 querySelector(q){return this.querySelectorAll(q)[0]||null;}
}
const body=new Element('body'),values=new Map(),timers=new Map();let timer=0;
const priorScope=getStorageScope();
Object.assign(globalThis,{Node:Element,document:{body,createElement:t=>new Element(t),createTextNode:t=>Object.assign(new Element('#text'),{textContent:t}),getElementById:id=>{const visit=n=>n.id===id?n:n.children.map(visit).find(Boolean);return visit(body)||null;}},window:{setTimeout:fn=>{timers.set(++timer,fn);return timer;},clearTimeout:id=>timers.delete(id)},requestAnimationFrame:fn=>{fn();return 1;},localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}});
const make=(s,api)=>{const novel={id:'book'};return {state:{deviceId:own,sharedVersion:0,shared:{},current:{novel},novelById:new Map([['book',novel]]),progress:{byNovel:{book:s},lastRead:s,readMeta:{'book-single':s},positions:{}}},api:{patchProgressNovel:api}};};
const toasts=()=>body.querySelectorAll('.toast-progress-sync');
try{
 setStorageScope('progress-conflict-fixture');
 const f=serviceFixture();f.send(snap(1),1);
 const pending=snap(2);let calls=0;const app=make(pending,async(_id,p)=>{calls++;return f.service.saveProgressDelta(p,'book')});
 const result=await syncProgressState(app,{snapshot:pending,lifecycle:true});assert(result.synced);assert.equal(calls,2);assert.equal(f.get().shared.progress.byNovel.book.chunk,2);assert.equal(toasts().length,0);
 const older=snap(1),app2=make(older,async(_id,p)=>f.service.saveProgressDelta(p,'book'));
 await syncProgressState(app2,{snapshot:older});assert.equal(app2.state.progress.byNovel.book.chunk,2);assert.equal(toasts().length,0);assert.equal(app2.state.current.novel.id,'book');
 const differentTab=snap(3,{session:tab2}),app3=make(differentTab,async(_id,p)=>f.service.saveProgressDelta(p,'book'));await syncProgressState(app3,{snapshot:differentTab});assert.equal(f.get().shared.progress.byNovel.book.chunk,2);assert.equal(toasts().length,0);
 const remote={...snap(4,{device:other,session:tab2}),serverProgressVersion:10};delete remote.progressBaseVersion;
 const denied={reason:'progress_changed_on_another_device',skipped:true,sharedVersion:10,progressSnapshot:remote};
 let resolve;const delayed=make(snap(5),()=>new Promise(r=>{resolve=r;}));const outstanding=syncProgressState(delayed,{snapshot:delayed.state.progress.byNovel.book});await new Promise(r=>setImmediate(r));delayed.state.progress.byNovel.book=snap(6);resolve(denied);await outstanding;assert.equal(toasts().length,0);
 const local=snap(7),app4=make(local,async()=>denied);await syncProgressState(app4,{snapshot:local});assert.equal(toasts().length,1);const card=toasts()[0];assert.equal(card.querySelectorAll('.progress-sync-row').length,2);assert.equal(card.querySelectorAll('.toast-action-btn').length,2);assert(card.querySelector('.toast-close-btn'));
 await syncProgressState(app4,{snapshot:local});assert.equal(toasts().length,1,'duplicate notice must not create another card');
 let restore;app4.reader={async openNovel(novel,opts){assert.equal(app4.state.progressRestoreSource,app4.state.current);restore=opts;app4.state.current={novel};return app4.state.current;}};
 await card.querySelectorAll('.toast-action-btn')[1].click();assert.equal(restore.progressConflictBase.progressMutationId,remote.progressMutationId);assert.equal(restore.chunk,remote.chunk);assert.equal(app4.state.progressRestoreSource,null);
 const undo=toasts().find(x=>x!==card);assert(undo);await undo.querySelector('.toast-action-btn').click();assert.equal(restore.chunk,local.chunk);
 const same={...remote,chunk:local.chunk,ratio:local.ratio,fileCharIndex:30};const localSame={...snap(8),fileCharIndex:30};const beforeCount=toasts().length;const app5=make(localSame,async()=>({...denied,progressSnapshot:same}));await syncProgressState(app5,{snapshot:localSame});assert.equal(toasts().length,beforeCount,'same source position not a new alert');assert.equal(app5.state.progress.byNovel.book.serverProgressVersion,10);
 // A different committed version must offer a fresh decision and keep the current position explicitly.
 const localKeep=snap(9),remoteKeep={...remote,serverProgressVersion:11};let rebasedPayload;
 const app6=make(localKeep,async(_id,p)=>{if(p.expectedProgressVersion!==11)return {...denied,sharedVersion:11,progressSnapshot:remoteKeep};rebasedPayload=p;return {sharedVersion:12,progressSnapshot:{...p.snapshot,serverProgressVersion:12}};});
 await syncProgressState(app6,{snapshot:localKeep});const keepCard=toasts().at(-1);await keepCard.querySelectorAll('.toast-action-btn')[0].click();assert.equal(rebasedPayload.expectedProgressVersion,11);assert.equal(rebasedPayload.snapshot.chunk,9);assert.equal(app6.state.progress.byNovel.book.serverProgressVersion,12);
 // The old v1 offer history must not suppress a real offer, especially one
 // received while the document was hidden. A real conflict remains actionable
 // without a timeout, and only an explicit dismissal suppresses the same version.
 body.replaceChildren();timers.clear();
 values.set('txt-reader.rebuild.scope.progress-conflict-fixture.progressConflicts.v1',JSON.stringify([{local,remote}]));
 document.hidden=true;
 const hiddenApp=make(local,async()=>denied);
 await syncProgressState(hiddenApp,{snapshot:local,lifecycle:true});
 assert.equal(toasts().length,1);assert.equal(timers.size,0,'decision card must not expire in background');
 document.hidden=false;
 await syncProgressState(hiddenApp,{snapshot:local});assert.equal(toasts().length,1);
 await toasts()[0].querySelector('.toast-close-btn').click();
 for(const fn of [...timers.values()])fn();timers.clear();
 assert.equal(toasts().length,0);
 await syncProgressState(hiddenApp,{snapshot:local});assert.equal(toasts().length,0,'explicitly dismissed version should stay quiet in current reader');
 // Read-only foreground lookup against actual service data: no progress PUT is
 // required to find a newer position, and the local baseline is not replaced.
 const fresh=serviceFixture();
 const confirmed=fresh.send(snap(1),1).progressSnapshot;
 const committed=fresh.send(snap(2,{device:other,session:tab2,base:confirmed.serverProgressVersion}),2).progressSnapshot;
 assert.equal(committed.sourceDeviceId,other);
 let writes=0,gets=0;
 const resume=make(confirmed,async(_id,p)=>{writes++;return fresh.service.saveProgressDelta(p,'book')});
 resume.api.userStateProgressNovel=async(novelId,opts)=>{gets++;assert.equal(novelId,'book');assert.equal(opts.timeoutMs,5000);return fresh.service.getUserStateProgressNovelResponse({get:()=>own},novelId,opts.episodeId);};
 const p1=checkRemoteProgressOnResume(resume),p2=checkRemoteProgressOnResume(resume);assert.equal(p1,p2);
 assert.equal(await p1,true);assert.equal(gets,1);assert.equal(writes,0);assert.equal(resume.state.progress.byNovel.book,confirmed);assert.equal(toasts().length,1);
 let opened;resume.reader={async openNovel(novel,opts){opened=opts;resume.state.current={novel};return resume.state.current;}};
 await toasts()[0].querySelectorAll('.toast-action-btn')[1].click();assert.equal(opened.chunk,committed.chunk);assert.equal(opened.progressConflictBase.serverProgressVersion,committed.serverProgressVersion);
 clearProgressConflictNotice(resume);body.replaceChildren();timers.clear();
 // A probe can find a conflict before the current position is a pending
 // mutation. Keep must create a fresh guarded write, not silently close.
 const keepFixture=serviceFixture(),keepConfirmed=keepFixture.send(snap(1,{ratio:0}),1).progressSnapshot;
 const keepRemote=keepFixture.send(snap(2,{device:other,session:tab2,base:keepConfirmed.serverProgressVersion}),2).progressSnapshot;
 let keepRequest;
 const probeKeep=make(keepConfirmed,async(_id,p)=>{keepRequest=p;return keepFixture.service.saveProgressDelta(p,'book');});
 probeKeep.els={};probeKeep.state.current.totalChunks=10;probeKeep.state.current.chunk=1;probeKeep.state.current.ratio=0;probeKeep.state.prefs={};
 probeKeep.api.userStateProgressNovel=async(novelId,opts)=>keepFixture.service.getUserStateProgressNovelResponse({get:()=>own},novelId,opts.episodeId);
 assert.equal(await checkRemoteProgressOnResume(probeKeep),true);
 await toasts()[0].querySelectorAll('.toast-action-btn')[0].click();
 assert.equal(keepRequest?.expectedProgressVersion,keepRemote.serverProgressVersion,'confirmed position keep must write against offered version');
 assert.equal(keepFixture.get().shared.progress.byNovel.book.sourceDeviceId,own);assert.equal(keepFixture.get().shared.progress.byNovel.book.chunk,1);
 assert.notEqual(keepRequest.snapshot.progressMutationId,keepConfirmed.progressMutationId);assert.equal(keepRequest.snapshot.fileCharIndex,null);
 clearProgressConflictNotice(probeKeep);body.replaceChildren();timers.clear();
 // Own-device position changes, a known committed version, and disabled
 // alerts must never turn an ordinary resume into a cross-device prompt.
 for(const scenario of ['same-device','already-known','disabled','hidden','local']){
   const candidate=make(scenario==='already-known'?committed:confirmed,async()=>{throw Error('unexpected write')});let reads=0;
   candidate.api.userStateProgressNovel=async()=>{reads++;return {sharedVersion:3,shared:{progress:{byNovel:{book:scenario==='same-device'?{...committed,sourceDeviceId:own}:committed}}}};};
   if(scenario==='disabled')candidate.state.shared.syncPolicy={share:{otherDeviceAlert:false}};
   if(scenario==='hidden')document.hidden=true;
   if(scenario==='local')candidate.isLocalLibrary=true;
   assert.equal(await checkRemoteProgressOnResume(candidate),false);assert.equal(toasts().length,0);
   assert.equal(reads,['disabled','hidden','local'].includes(scenario)?0:1);document.hidden=false;
 }
 // A delayed lookup cannot act after a second suspension, a reader change,
 // or an account ABA transition. The transport may ignore abort, so check
 // ownership again after its response arrives.
 for(const scenario of ['suspend','reader-change','scope-aba']){
   const candidate=make(confirmed,async()=>{throw Error('unexpected write')});let finish,signal;
   candidate.api.userStateProgressNovel=(_id,opts)=>{signal=opts.signal;return new Promise(r=>{finish=r;});};
   const result=checkRemoteProgressOnResume(candidate);await Promise.resolve();
   if(scenario==='suspend'){document.hidden=true;cancelRemoteProgressProbe(candidate);assert(signal.aborted);}
   if(scenario==='reader-change')candidate.state.current={novel:{id:'other-book'}};
   if(scenario==='scope-aba'){setStorageScope('temporary-other-account');setStorageScope('progress-conflict-fixture');}
   finish({sharedVersion:2,shared:{progress:{byNovel:{book:committed}}}});
   assert.equal(await result,false);assert.equal(toasts().length,0);document.hidden=false;
 }
 // A persistent offer must retire when the server has resolved that version
 // (or a later one) with a same-device write; an older response cannot hide it.
 const retire=make(confirmed,async()=>{throw Error('unexpected write')});let observed=committed;
 retire.api.userStateProgressNovel=async()=>({sharedVersion:observed.serverProgressVersion,shared:{progress:{byNovel:{book:observed}}}});
 assert.equal(await checkRemoteProgressOnResume(retire),true);assert.equal(toasts().length,1);
 observed={...confirmed,sourceDeviceId:own};assert.equal(await checkRemoteProgressOnResume(retire),false);assert.equal(toasts().length,1);
 observed={...committed,sourceDeviceId:own,serverProgressVersion:committed.serverProgressVersion+1};assert.equal(await checkRemoteProgressOnResume(retire),false);
 for(const fn of [...timers.values()])fn();timers.clear();assert.equal(toasts().length,0,'resolved persistent notice must retire');
 // Unknown character coordinates must not be normalized to the start, nor
 // should already persisted legacy zero coordinates suppress a real change.
 assert.equal(normalizer.normalizeProgressSnapshotInput({...snap(1),fileCharIndex:null}).fileCharIndex,undefined);
 assert.equal(normalizer.normalizeProgressSnapshotInput({...snap(1),fileCharIndex:0}).fileCharIndex,0);
 const zeroLocal={...snap(8),fileCharIndex:0},zeroRemote={...remote,fileCharIndex:0};
 const zeroApp=make(zeroLocal,async()=>({...denied,progressSnapshot:zeroRemote}));
 await syncProgressState(zeroApp,{snapshot:zeroLocal});assert.equal(toasts().length,1,'different fallback chunks with legacy zero fileChar must offer a decision');
 clearProgressConflictNotice(zeroApp);body.replaceChildren();timers.clear();
 const zeroSame={...zeroLocal,sourceDeviceId:other,serverProgressVersion:10};delete zeroSame.progressBaseVersion;
 const sameZeroApp=make(zeroLocal,async()=>({...denied,progressSnapshot:zeroSame}));await syncProgressState(sameZeroApp,{snapshot:zeroLocal});assert.equal(toasts().length,0,'actual identical start/fallback remains quiet');
 console.log(JSON.stringify({pass:'v1222-progress-conflict',sameDeviceOrder:true,lifecycleRetry:true,otherTabNoOverwrite:true,staleResponseIgnored:true,realRemoteCard:true,duplicateCard:false,restoreAndUndo:true,keepCurrent:true,samePositionQuiet:true,hiddenOfferPersistent:true,legacyOfferHistoryIgnored:true,explicitDismissal:true,readOnlyResumeProbe:true,confirmedPositionKeep:true,sameDeviceResumeQuiet:true,scopeAndReaderGuard:true,resolvedNoticeRetired:true,unknownCharacterPreserved:true,legacyZeroFallback:true,domAdapter:true}));
}finally{setStorageScope(priorScope);delete globalThis.document;delete globalThis.window;delete globalThis.Node;delete globalThis.localStorage;delete globalThis.requestAnimationFrame;}
