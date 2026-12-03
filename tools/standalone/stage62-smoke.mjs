import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import vm from 'node:vm';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {openTemporary}=await load('source-ui.mjs');
const base=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'))).base;
const id='b'.repeat(64),file=new File(['Fixture text.'],'Fixture.txt');
class El extends EventTarget{constructor(tag){super();this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.open=false;if(tag==='iframe')this.contentWindow={location:{pathname:'about:blank'}};}append(...items){for(const item of items){item.parent=this;this.children.push(item);}}remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k];}removeAttribute(k){delete this.attrs[k];}showModal(){this.open=true;}close(){this.open=false;this.dispatchEvent(new Event('close'));}set src(v){this._src=v;this.contentWindow.location=new URL(v,'https://test.invalid');}get src(){return this._src;}}
const body=new El('body'),doc=new EventTarget();Object.assign(doc,{body,documentElement:{dataset:{siteLanguage:'ko'}},createElement:t=>new El(t),querySelector:sel=>sel==='.standalone-temporary'?body.children.find(x=>x.className==='standalone-temporary')||null:null});
const win=new EventTarget(),locationUrl=new URL('https://test.invalid'+base+'local-library.html');let assigned='';Object.assign(win,{location:locationUrl});globalThis.window=win;globalThis.document=doc;globalThis.location={href:locationUrl.href,origin:locationUrl.origin,assign:v=>assigned=v};

let released=0,flushes=0,confirmations=0,allowClose=false;
globalThis.confirm=()=>{confirmations++;return allowClose;};
const mount=(rememberPosition=true)=>{openTemporary(file,{token:id,rememberPosition,release:()=>released++});const dialog=body.children[0],frame=dialog.children.find(x=>x.tag==='iframe'),button=dialog.children.find(x=>x.tag==='button');return {dialog,frame,button,ready:win.__munloomTemporaryReaderReady,exit:win.__munloomTemporaryExit,lookup:win.__munloomTemporarySource};};
const settle=()=>new Promise(r=>setImmediate(r));
let {dialog,frame,button,ready,exit,lookup}=mount();assert(!button.hidden);assert(!ready({},id,true));assert(!exit({},id));assert(!ready(frame.contentWindow,'a'.repeat(64),true));assert(!exit(frame.contentWindow,'a'.repeat(64)));assert(ready(frame.contentWindow,id,false));assert(!button.hidden);assert(ready(frame.contentWindow,id,true));assert(button.hidden);assert.equal(dialog.dataset.readerFallback,'false');
let resolveSave;frame.contentWindow.TxtReaderRebuild={state:{current:{novel:{id:'local-'+id}}},reader:{flushStandaloneProgress(options){assert.equal(options.exit,true);assert.equal(frame.contentWindow.TxtReaderRebuild.state.standaloneExitPending,true);flushes++;return new Promise(r=>resolveSave=r);}}};
assert(exit(frame.contentWindow,id));assert(exit(frame.contentWindow,id));assert.equal(flushes,1);assert(dialog.open);assert.equal(released,0);resolveSave({saved:false});await settle();assert(dialog.open);assert.equal(confirmations,1);assert(!button.disabled);assert.equal(frame.contentWindow.TxtReaderRebuild.state.standaloneExitPending,undefined);assert.equal(released,0);assert(lookup(frame.contentWindow,id));
assert(exit(frame.contentWindow,id));resolveSave({saved:true});await settle();assert.equal(flushes,2);assert.equal(frame.contentWindow.TxtReaderRebuild.state.standaloneExitPending,true);assert.equal(frame.inert,true);assert.equal(released,1);assert(!dialog.open);assert.equal(body.children.length,0);assert.equal(win.__munloomTemporaryExit,undefined);assert.equal(win.__munloomTemporaryReaderReady,undefined);assert.equal(lookup(frame.contentWindow,id),null);assert(!exit(frame.contentWindow,id));assert(!ready(frame.contentWindow,id,true));
// Before boot completes, cancel without writing a partially restored position.
({dialog,frame,button,ready,exit}=mount());frame.contentWindow.TxtReaderRebuild={state:{current:{},standaloneDirectBootPending:true},reader:{flushStandaloneProgress(){throw Error('must not save');}}};assert(!button.hidden);button.onclick();await settle();assert.equal(released,2);assert.equal(confirmations,1);
// Failed save with explicit consent still performs exactly one release.
({dialog,frame,button,ready,exit}=mount());allowClose=true;frame.contentWindow.TxtReaderRebuild={state:{current:{}},reader:{flushStandaloneProgress:async()=>{throw Error('storage error');}}};assert(exit(frame.contentWindow,id));await settle();assert.equal(confirmations,2);assert.equal(released,3);
// Volatile files have no reading-state write.
({dialog,frame,button,ready,exit}=mount(false));frame.contentWindow.TxtReaderRebuild={state:{current:{}},reader:{flushStandaloneProgress(){throw Error('must not save volatile');}}};assert(ready(frame.contentWindow,id,true));assert(exit(frame.contentWindow,id));await settle();assert.equal(released,4);assert.equal(confirmations,2);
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
