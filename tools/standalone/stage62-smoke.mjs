import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import vm from 'node:vm';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {openTemporary}=await load('source-ui.mjs');
const base=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'))).base;
const id='b'.repeat(64),file=new File(['Fixture text.'],'Fixture.txt');
class El extends EventTarget{constructor(tag){super();this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.open=false;if(tag==='iframe')this.contentWindow={location:{pathname:'about:blank'}};}append(...items){for(const item of items){item.parent=this;this.children.push(item);}}remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k];}removeAttribute(k){delete this.attrs[k];}showModal(){this.open=true;}close(){this.open=false;this.dispatchEvent(new Event('close'));}set src(v){this._src=v;this.contentWindow.location=new URL(v,'https://test.invalid');}get src(){return this._src;}}
const body=new El('body'),doc=new EventTarget();Object.assign(doc,{body,documentElement:{dataset:{siteLanguage:'ko'}},createElement:t=>new El(t),querySelector:sel=>sel==='.standalone-temporary'?body.children.find(x=>x.className==='standalone-temporary')||null:null});
const win=new EventTarget(),locationUrl=new URL('https://test.invalid'+base+'local-library.html');let assigned='';Object.assign(win,{location:locationUrl});globalThis.window=win;globalThis.document=doc;globalThis.location={href:locationUrl.href,origin:locationUrl.origin,assign:v=>assigned=v};

let released=0,flushes=0,confirmations=0,allowClose=false,disposed=0;
globalThis.confirm=()=>{confirmations++;return allowClose;};
const mount=(rememberPosition=true)=>{openTemporary(file,{token:id,rememberPosition,release:()=>released++});const dialog=body.children[0],frame=dialog.children.find(x=>x.tag==='iframe'),button=dialog.children.find(x=>x.tag==='button');return {dialog,frame,button,ready:win.__munloomTemporaryReaderReady,exit:win.__munloomTemporaryExit,lookup:win.__munloomTemporarySource};};
const settle=()=>new Promise(r=>setImmediate(r));
let {dialog,frame,button,ready,exit,lookup}=mount();assert(!button.hidden);assert(!ready({},id,true));assert(!exit({},id));assert(!ready(frame.contentWindow,'a'.repeat(64),true));assert(!exit(frame.contentWindow,'a'.repeat(64)));assert(ready(frame.contentWindow,id,false));assert(!button.hidden);assert(ready(frame.contentWindow,id,true));assert(button.hidden);assert.equal(dialog.dataset.readerFallback,'false');
let resolveSave;frame.contentWindow.TxtReaderRebuild={api:{dispose(){assert.equal(flushes,2);assert.equal(released,0);disposed++;}},state:{current:{novel:{id:'local-'+id}}},reader:{flushStandaloneProgress(options){assert.equal(options.exit,true);assert.equal(frame.contentWindow.TxtReaderRebuild.state.standaloneExitPending,true);flushes++;return new Promise(r=>resolveSave=r);}}};
assert(exit(frame.contentWindow,id));assert(exit(frame.contentWindow,id));assert.equal(flushes,1);assert(dialog.open);assert.equal(released,0);resolveSave({saved:false});await settle();assert(dialog.open);assert.equal(confirmations,1);assert(!button.disabled);assert.equal(frame.contentWindow.TxtReaderRebuild.state.standaloneExitPending,undefined);assert.equal(released,0);assert.equal(disposed,0);assert(lookup(frame.contentWindow,id));
assert(exit(frame.contentWindow,id));resolveSave({saved:true});await settle();assert.equal(flushes,2);assert.equal(frame.contentWindow.TxtReaderRebuild.state.standaloneExitPending,true);assert.equal(frame.inert,true);assert.equal(released,1);assert.equal(disposed,1);assert(!dialog.open);assert.equal(body.children.length,0);assert.equal(win.__munloomTemporaryExit,undefined);assert.equal(win.__munloomTemporaryReaderReady,undefined);assert.equal(lookup(frame.contentWindow,id),null);assert(!exit(frame.contentWindow,id));assert(!ready(frame.contentWindow,id,true));
// Before boot completes, cancel without writing a partially restored position.
({dialog,frame,button,ready,exit}=mount());frame.contentWindow.TxtReaderRebuild={state:{current:{},standaloneDirectBootPending:true},reader:{flushStandaloneProgress(){throw Error('must not save');}}};assert(!button.hidden);button.onclick();await settle();assert.equal(released,2);assert.equal(confirmations,1);
// Failed save with explicit consent still performs exactly one release.
({dialog,frame,button,ready,exit}=mount());allowClose=true;frame.contentWindow.TxtReaderRebuild={state:{current:{}},reader:{flushStandaloneProgress:async()=>{throw Error('storage error');}}};assert(exit(frame.contentWindow,id));await settle();assert.equal(confirmations,2);assert.equal(released,3);
// Volatile files have no reading-state write.
({dialog,frame,button,ready,exit}=mount(false));frame.contentWindow.TxtReaderRebuild={state:{current:{}},reader:{flushStandaloneProgress(){throw Error('must not save volatile');}}};assert(ready(frame.contentWindow,id,true));assert(exit(frame.contentWindow,id));await settle();assert.equal(released,4);assert.equal(confirmations,2);
// Stage 90: a range transport failure must not close or navigate the reader
// before the user chooses recovery and the progress checkpoint succeeds.
let failed,recovers=0,recoverySaves=0,hardwareRefresh=0;
const range={kind:'remote-range',name:'Fixture.cbz',size:10,token:id,subscribeFailure(fn){failed=fn;return()=>{failed=null;};}};
openTemporary(range,{token:id,rememberPosition:true,release:()=>released++,onRecover:()=>{assert(!doc.querySelector('.standalone-temporary'));recovers++;}});
const recoveryDialog=body.children[0],recoveryFrame=recoveryDialog.children.find(x=>x.tag==='iframe'),recoveryButton=recoveryDialog.children.find(x=>x.className==='standalone-remote-reader-recover');assert(recoveryButton.hidden);
recoveryFrame.contentWindow.TxtReaderRebuild={state:{current:{}},reader:{flushStandaloneProgress:async opts=>{recoverySaves++;return {saved:opts?.exit===true};}},hardwareInput:{refresh(){hardwareRefresh++;}}};
win.__munloomTemporaryReaderReady(recoveryFrame.contentWindow,id,true);win.dispatchEvent(new Event('offline'));await settle();assert.equal(recoverySaves,1);doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));assert.equal(hardwareRefresh,1);assert(recoveryDialog.open);failed();assert(!recoveryButton.hidden);assert.equal(recovers,0);
recoveryButton.onclick();await settle();assert.equal(recoverySaves,2);assert.equal(recovers,1);assert.equal(released,5);assert.equal(failed,null);assert(!recoveryDialog.open);win.dispatchEvent(new Event('online'));assert.equal(hardwareRefresh,1);
console.log(JSON.stringify({pass:'stage90-temporary-reader-recovery',offlineCheckpoint:true,foregroundInputRefresh:true,userInitiatedRecovery:true,savedBeforeReopen:true,releaseOnce:true,listenerCleanup:true}));
// Execute the emitted native navigation branch, not a reimplementation.
const ui=fs.readFileSync(path.join(root,'scripts/rebuild/features/ui.mjs'),'utf8');const start=ui.indexOf('    app.openSidebar = () => {\n      try {');assert(start>=0);const end=ui.indexOf('    app.toggleSidebar = app.openSidebar;',start);assert(end>start);const branch=ui.slice(start,end);assert(ui.includes("        app.openSidebar();"));
let navigations=0,handled=0;const child={},parent={__munloomTemporaryExit:(caller,token)=>{assert.equal(caller,child);assert.equal(token,id);handled++;return true;}};const app={isLocalLibrary:true};const ctx={app,URL,location:{href:'https://test.invalid/local-reader.html?standaloneSource=temporary&sourceToken='+id},window:child,parent,buildLibraryPageUrlForReader:()=>'/library'};child.location={assign:()=>navigations++};vm.runInNewContext(branch,ctx);assert(app.openSidebar());assert.equal(handled,1);assert.equal(navigations,0);ctx.parent=child;assert(app.openSidebar());assert.equal(navigations,1);ctx.parent=parent;ctx.location.href='https://test.invalid/local-reader.html?standaloneSource=opfs&sourceToken='+id;assert(app.openSidebar());assert.equal(navigations,2);assert.equal(handled,1);
console.log(JSON.stringify({pass:'standalone-stage62-native-reader-exit',wrongOwnerRejected:true,wrongTokenRejected:true,readyFallbackHidden:true,failedBootFallback:true,duplicateExitCoalesced:true,failedSaveStay:true,explicitDiscard:true,releaseOnce:true,leaseRevoked:true,volatileNoWrite:true,bootPendingNoWrite:true,actualGeneratedNavigationBranch:true,topLevelRoutePreserved:true,browser:false}));

// Stage 63 Fix 2: exercise the generated progress entry with injected storage
// and viewport adapters. Deliberately hold the previous write while exiting.
const progressSource=fs.readFileSync(path.join(root,'scripts/rebuild/features/reader/progress.mjs'),'utf8');
const from=progressSource.indexOf('export async function saveProgress('),to=progressSource.indexOf('function acknowledgeProgress(',from);
assert(from>=0&&to>from);const saveCode=progressSource.slice(from,to).replace('export async function','async function').replace("const {persistDirectProgress}=await import('../../../../direct-resume.mjs');",'const {persistDirectProgress}=fixture;');
let block=21,samples=0,committed=[],allowWrite;
const progressApp={isLocalLibrary:true,state:{current:{},progress:{byNovel:{},readMeta:{},positions:{}}}};
const adapter={READER_PROGRESS_DUPLICATE_COALESCE_PASS:'fixture',URL,location:{href:'https://test.invalid/local-reader.html?standaloneSource=temporary&rememberPosition=1'},snapshotProgress:()=>{samples++;return {novelId:'local-'+id,globalBlockIndex:block,chunk:1,ratio:block/100,documentRatio:block/100,ts:100};},progressSnapshotSignature:s=>String(s.globalBlockIndex),getStorageScope:()=>'',persistProgress:()=>({persistencePromise:Promise.resolve({idbResult:{ok:true}})}),monitorProgressPersistence:()=>{},syncProgressState:async()=>({synced:true}),fixture:{async persistDirectProgress(snap){if(snap.globalBlockIndex===21)await new Promise(r=>allowWrite=r);committed.push(snap.globalBlockIndex);return {shared:{progress:{byNovel:{[snap.novelId]:snap}}}};}}};
const save=vm.runInNewContext(saveCode+';saveProgress;',adapter);
const oldSave=save(progressApp);await settle();assert.equal(typeof allowWrite,'function');block=40;progressApp.state.standaloneExitPending=true;
const finalSave=save(progressApp,{standaloneClose:true,standaloneExit:true,immediate:true});await settle();assert.deepEqual(committed,[]);block=32;
assert.equal((await save(progressApp,{lifecycle:true,keepalive:true})).reason,'standalone-reader-exit-pending');
assert.equal((await save(progressApp,{standaloneClose:true})).reason,'standalone-reader-exit-pending');assert.equal(samples,2);
allowWrite();await oldSave;const last=await finalSave;assert(last.saved);assert.equal(last.snapshot.globalBlockIndex,40);assert.deepEqual(committed,[21,40]);
assert.equal((await save(progressApp,{lifecycle:true})).reason,'standalone-reader-exit-pending');assert.equal(samples,2);
// A rejected exit leaves the reader usable again.
delete progressApp.state.standaloneExitPending;block=42;await save(progressApp);assert.deepEqual(committed,[21,40,42]);
// A newer canonical row from another writer is not falsely acknowledged.
adapter.fixture.persistDirectProgress=async snap=>({shared:{progress:{byNovel:{[snap.novelId]:{...snap,globalBlockIndex:77,ts:snap.ts+1}}}}});
progressApp.state.standaloneExitPending=true;block=43;const conflict=await save(progressApp,{standaloneClose:true,standaloneExit:true});assert.equal(conflict.saved,false);
console.log(JSON.stringify({pass:'standalone-stage63-fix2-exit-progress-fence',generatedSaveEntry:true,queuedWriteOrder:committed,blockedLateSamples:true,exitSnapshot:40,resumedAfterCancel:true,conflictNotAcknowledged:true,storageAdapter:true,browser:false}));

// Fix 3: exercise the emitted direct goBlock path with the actual common
// intent cancellation module. Deferred viewport callbacks must not survive
// an explicit seek, including those scheduled during manifest resolution.
const {cancelReaderPositionCorrections}=await load('scripts/rebuild/features/reader/page-intent.mjs');
const readerSource=fs.readFileSync(path.join(root,'scripts/rebuild/features/reader.mjs'),'utf8');
const startJump=readerSource.indexOf('async function goBlock('),endJump=readerSource.indexOf('async function goEpisode(',startJump);
assert(startJump>=0&&endJump>startJump);
const jumpSource=readerSource.slice(startJump,endJump);
let waits=[],moves=[],nextTimer=0,timers=new Map(),cleared=[];
const clock={clearTimeout:id=>{cleared.push(id);timers.delete(id);},cancelAnimationFrame:id=>{timers.delete(id);}};
const oldAnchor=app=>{const timer=++nextTimer;timers.set(timer,()=>{moves.push({stale:true});});app.state.readerVirtual.viewportTransitionTimers.push(timer);app.state.readerVirtual.pendingViewportTransitionAnchor={block:21};return timer;};
const runTimers=()=>{for(const fn of timers.values())fn();timers.clear();};
const ctxJump={stabilizeDirectSeek:async()=>'matched',URL,location:{href:'https://test.invalid/local-reader.html?standaloneSource=temporary'},cancelReaderPositionCorrections,clearPendingSliderMeasureTarget(app){app.state.readerVirtual.pendingSliderMeasureTarget=null;},isReaderPaged:app=>app.paged===true,ensureBlockManifest:()=>new Promise(r=>waits.push(r)),resolveGlobalBlock:(_app,n)=>({chunk:n>=100?2:1,globalBlockIndex:n,blockIndex:n%100,exact:n!==7}),goChunkInternal:async(_app,chunk,options)=>moves.push({chunk,options}),scrollToVirtualTarget:(_app,target)=>moves.push(target),status:()=>{}};
const goBlock=vm.runInNewContext(jumpSource+';goBlock;',ctxJump);
const newApp=()=>({isLocalLibrary:true,els:{reader:{ownerDocument:{defaultView:clock}}},state:{current:{novel:{id:'local-'+id}},readerSessionId:1,readerPositionInputVersion:0,loadedChunks:new Map([[1,{}]]),readerVirtual:{viewportTransitionTimers:[],pendingSliderMeasureTarget:{block:21}}}});
let ja=newApp();const firstTimer=oldAnchor(ja),seek=goBlock(ja,40);assert(cleared.includes(firstTimer));const lateTimer=oldAnchor(ja);waits.shift()();await seek;assert(cleared.includes(lateTimer));runTimers();assert.equal(moves.length,1);assert.equal(moves[0].globalBlockIndex,40);assert.equal(moves[0].source,'nav-slider');assert.equal(moves[0].directScroll,true);assert.equal(moves[0].charAnchor,true);assert.equal(moves[0].charIndex,undefined);assert.equal(ja.state.readerVirtual.pendingViewportTransitionAnchor,null);
// A genuine new input, changed reader/session or changed reading mode wins.
for(const supersede of [a=>a.state.readerPositionInputVersion++,a=>a.state.current={novel:{}},a=>a.state.readerSessionId++,a=>a.state.current.chapterView={},a=>a.paged=true,a=>a.state.standaloneExitPending=true]){ja=newApp();moves=[];const task=goBlock(ja,40);supersede(ja);waits.shift()();await task;assert.equal(moves.length,0);}
// Cross-chunk exact seek passes through the existing navigation intent.
ja=newApp();moves=[];let task=goBlock(ja,140);waits.shift()();await task;assert.equal(moves[0].chunk,2);assert.equal(moves[0].options.source,'nav-slider');assert.equal(moves[0].options.targetAddress.globalBlockIndex,140);assert.equal(moves[0].options.targetAddress.directScroll,true);
// Character/center navigation, estimated blocks, comics, paged and ordinary
// sources retain their old target semantics (no measured slider promotion).
for(const [configure,n,options] of [[()=>{},40,{charIndex:123}],[()=>{},40,{align:'center'}],[()=>{},7,{}],[a=>a.state.current.novel.isComic=true,40,{}],[a=>a.paged=true,40,{}],[a=>a.isLocalLibrary=false,40,{}]]){ja=newApp();configure(ja);moves=[];task=goBlock(ja,n,options);waits.shift()();await task;assert.equal(moves.length,1);assert.equal(moves[0].source,undefined);assert.equal(moves[0].directScroll,undefined);assert.equal(moves[0].charIndex,options.charIndex);}
ja=newApp();moves=[];ctxJump.location.href='https://test.invalid/local-reader.html';task=goBlock(ja,40);waits.shift()();await task;assert.equal(moves[0].source,undefined);assert.equal(ja.state.readerPositionInputVersion,0);
console.log(JSON.stringify({pass:'standalone-stage63-fix3-direct-seek-intent',generatedGoBlock:true,actualIntentCancellation:true,cancelledOldTimers:2,supersedingInputAndScopeCases:6,measuredBlock:true,crossChunk:true,legacyNavigationCases:7,browser:false}));

{
// Fix 4: an instantaneous match must not accept a drifting viewport; only
// one bounded correction is permitted and newer input/hidden state wins.
const {observeDirectViewport,stabilizeDirectSeek,settleDirectResume}=await load('direct-resume.mjs');
let tick=0,block=40,live=true,calls=0;
const rect={scrollTop:100,clientHeight:400,clientWidth:300,scrollHeight:2000,ownerDocument:{hidden:false,fonts:{status:'loaded'}}};
const vapp={els:{reader:rect},state:{readerVirtual:{}},reader:{getViewportAddress:()=>({globalBlockIndex:block})}};
const observed=(app,expected,valid)=>observeDirectViewport(app,expected,valid,{now:()=>tick,pause:async()=>{tick+=50;if(tick===100){block=43;rect.scrollTop=130;}},quiet:200,limit:800});
assert.equal(await stabilizeDirectSeek(vapp,40,()=>live,()=>{calls++;block=40;rect.scrollTop=100;return ()=>live;},observed),'reapplied');assert.equal(calls,1);assert.equal(block,40);
tick=0;block=40;calls=0;live=true;
const cancelled=await stabilizeDirectSeek(vapp,40,()=>live,()=>{calls++;return ()=>true;},(app,expected,valid)=>observeDirectViewport(app,expected,valid,{now:()=>tick,pause:async()=>{tick+=50;live=false;},quiet:200,limit:800}));assert.equal(cancelled,'cancelled');assert.equal(calls,0);
rect.ownerDocument.hidden=true;assert.equal((await observeDirectViewport(vapp,40,()=>true)).status,'cancelled');rect.ownerDocument.hidden=false;
const pending=vapp.state.readerVirtual;pending.pendingSliderMeasureTarget={globalBlockIndex:40};tick=0;
assert.equal((await observeDirectViewport(vapp,40,()=>true,{now:()=>tick,pause:async()=>{tick+=50;},quiet:200,limit:300})).status,'unsettled');delete pending.pendingSliderMeasureTarget;
let correctionCalls=0;const resumeNovel={id:'local-'+id,contentHash:'fixture'},resumeCurrent={novel:resumeNovel,contentHash:'fixture'};
const resumeApp={...vapp,state:{current:resumeCurrent,readerSessionId:1,readerPositionInputVersion:0},reader:{...vapp.reader,goBlock:async(n,opts)=>{assert.equal(n,40);assert.equal(opts.charIndex,9081);assert.equal(opts.standaloneResumeCorrection,true);correctionCalls++;return 'matched';}}};
const resumeOpts={source:'standalone-direct-resume',globalBlockIndex:40,charIndex:9081};
assert.equal(await settleDirectResume(resumeApp,resumeNovel,resumeOpts,resumeCurrent,0,async()=>({status:'drifted'})),'matched');assert.equal(correctionCalls,1);
assert.equal(await settleDirectResume(resumeApp,resumeNovel,resumeOpts,resumeCurrent,0,async()=>{resumeApp.state.readerPositionInputVersion++;return {status:'drifted'};}),'skipped');assert.equal(correctionCalls,1);
assert(readerSource.includes("openLoadOptions.source='nav-slider';"));assert(readerSource.includes("opts.source==='standalone-direct-resume'&&!imageReader&&!isReaderPaged(app)"));
console.log(JSON.stringify({pass:'standalone-stage63-fix4-settled-direct-position',initialMatchThenDrift:true,oneCorrection:true,newInputWins:true,hiddenCancelled:true,pendingMeasureTimeout:true,exactResumeCharPreserved:true,browser:false}));

}

// A browser queues dialog close, and pagehide may freeze the document first.
const immediateClose=El.prototype.close;El.prototype.close=function(){this.open=false;};
try{
 const baselineReleased=released,baselineConfirms=confirmations;let pageDisposals=0,lateSave,lateRecovers=0;
 openTemporary(range,{token:id,rememberPosition:true,release:()=>released++,onRecover:()=>lateRecovers++});
 const oldDialog=body.children[0],oldFrame=oldDialog.children.find(x=>x.tag==='iframe'),oldRecovery=oldDialog.children.find(x=>x.className==='standalone-remote-reader-recover'),oldLookup=win.__munloomTemporarySource;
 oldFrame.contentWindow.TxtReaderRebuild={api:{dispose(){pageDisposals++;}},state:{current:{}},reader:{flushStandaloneProgress:()=>new Promise(r=>lateSave=r)}};
 failed();oldRecovery.onclick();assert(lateSave);win.dispatchEvent(new Event('pagehide'));
 assert.equal(pageDisposals,1,'pagehide must dispose synchronously');assert.equal(released,baselineReleased+1);assert.equal(body.children.length,0);assert.equal(failed,null);assert.equal(win.__munloomTemporarySource,undefined);assert.equal(oldLookup(oldFrame.contentWindow,id),null);
 const next=mount(false);lateSave({saved:false});oldDialog.dispatchEvent(new Event('close'));await settle();assert.equal(confirmations,baselineConfirms);assert.equal(lateRecovers,0);assert.equal(released,baselineReleased+1);assert.equal(win.__munloomTemporarySource,next.lookup);assert(next.lookup(next.frame.contentWindow,id));
 win.dispatchEvent(new Event('pagehide'));assert.equal(released,baselineReleased+2);assert.equal(body.children.length,0);next.dialog.dispatchEvent(new Event('close'));assert.equal(released,baselineReleased+2);
 for(let i=0;i<100;i++){const item=mount(false);win.dispatchEvent(new Event('pagehide'));assert.equal(body.children.length,0);assert.equal(win.__munloomTemporarySource,undefined);item.dialog.dispatchEvent(new Event('close'));}
 assert.equal(released,baselineReleased+102);
 console.log(JSON.stringify({pass:'stage140-pagehide',repeatedCloses:100,synchronousDispose:true,lateSaveIgnored:true,staleCloseFenced:true,recoverySuppressed:true,actualBrowser:false}));
}finally{El.prototype.close=immediateClose;}
