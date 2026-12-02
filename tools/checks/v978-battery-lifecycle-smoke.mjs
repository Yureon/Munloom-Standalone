#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { installPeriodicDeviceSync } from '../../public/scripts/rebuild/features/sync/periodic-device-sync.mjs';
import { installPrefetchQueue, scheduleReaderPrefetch, abortReaderPrefetch } from '../../public/scripts/rebuild/features/reader/prefetch-queue.mjs';
const root = new URL('../../', import.meta.url);
const read = path => fs.readFileSync(new URL(path, root), 'utf8');
const results = {};
function harness() {
  let now = 120000, id = 0, fired = 0;
  const timers = new Map(), window = new EventTarget(), document = new EventTarget();
  document.hidden = false; document.visibilityState = 'visible'; document.readyState = 'complete';
  const navigator = { onLine:true };
  const setTimeout = (fn, delay=0) => { const n=++id; timers.set(n,{fn,at:now+Number(delay)}); return n; };
  const clearTimeout = n => timers.delete(n);
  Object.assign(window,{setTimeout,clearTimeout});
  class ClockDate extends Date { constructor(...args){super(...(args.length?args:[now]));} static now(){return now;} }
  const context = vm.createContext({window,document,navigator,setTimeout,clearTimeout,Date:ClockDate,AbortController,CustomEvent:class extends Event { constructor(type,opts){super(type);this.detail=opts?.detail;} },console});
  return {window,document,navigator,context,timers,get fired(){return fired;},
    async advance(ms){const end=now+ms;let count=0;while(true){await new Promise(setImmediate);const entry=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!entry||entry[1].at>end)break;assert(++count<5000,'timer loop');now=entry[1].at;timers.delete(entry[0]);fired++;await entry[1].fn();}now=end;await new Promise(setImmediate);},
    visibility(hidden){document.hidden=hidden;document.visibilityState=hidden?'hidden':'visible';document.dispatchEvent(new Event('visibilitychange'));},
    online(value){navigator.onLine=value;window.dispatchEvent(new Event(value?'online':'offline'));}
  };
}
function section(source, start, end) { const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert(a>=0&&b>a);return source.slice(a,b); }
function deferred(){let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return{promise,resolve,reject};}
// Exercise the production clock function with a deterministic wall clock and DOM write counters.
{
 const h=harness();let writes=0,fits=0;const element=()=>({style:{display:''},get textContent(){return this.text||'';},set textContent(v){writes++;this.text=v;}});
 const app={els:{safeClock:element(),safeProgress:element(),toolbarNetworkMode:element()},state:{prefs:{showClock:true}}};
 Object.assign(h.context,{app,formatClockForPrefs:(_p,d)=>String(Math.floor(d.getTime()/60000)),scheduleSafeAreaCollisionFit:()=>fits++});
 vm.runInContext(section(read('public/scripts/rebuild/features/ui.mjs'),'function startClock(app) {','function installGlobalErrorCapture')+'\nglobalThis.stop=startClock(app);',h.context);
 await h.advance(600000);assert.equal(writes,11);assert.equal(fits,11);const foregroundTicks=h.fired;
 h.visibility(true);const baseline=h.fired;await h.advance(600000);assert.equal(h.fired,baseline);assert.equal(writes,11);
 h.visibility(false);assert.equal(writes,12);app.state.prefs.showClock=false;app.refreshClock();assert.equal(h.timers.size,0);
 app.state.prefs.showClock=true;app.refreshClock();assert.equal(h.timers.size,1);h.window.dispatchEvent(new Event('pagehide'));assert.equal(h.timers.size,0);
 h.window.dispatchEvent(new Event('pageshow'));assert.equal(h.timers.size,1);h.context.stop();assert.equal(h.timers.size,0);
 results.clock={foregroundTicksPer10Minutes:foregroundTicks,hiddenTicksPer10Minutes:0,disabledTicks:0};
}
// Real sync module: no duplicate initial pageshow write, no wakeups while hidden/offline,
// dirty payloads still sync on return and unchanged payloads still skip the PUT.
{
 const h=harness();Object.assign(globalThis,{window:h.window,document:h.document});Object.defineProperty(globalThis,'navigator',{configurable:true,value:h.navigator});
 let puts=0;const app={state:{serverStateHydrated:true,prefs:{showClock:true},deviceId:'battery-test',deviceName:'test',collapsedFolders:new Set()},api:{putDevice:async()=>({success:true,deviceVersion:++puts,device:{}})}};
 const sync=installPeriodicDeviceSync(app);h.window.dispatchEvent(new Event('pageshow'));assert.equal(puts,0);await h.advance(1200);assert.equal(puts,1);
 await h.advance(600000);assert.equal(puts,1);assert(sync.state.skippedUnchangedPushes>0);
 h.visibility(true);const baseline=h.fired;app.state.deviceName='changed while hidden';await h.advance(600000);assert.equal(h.fired,baseline);assert.equal(puts,1);
 h.visibility(false);await new Promise(r=>setImmediate(r));await app.state.deviceSyncRequest;assert.equal(puts,2);
 h.online(false);const offlineBaseline=h.fired;await h.advance(600000);assert.equal(h.fired,offlineBaseline);h.online(true);await new Promise(r=>setImmediate(r));
 h.window.dispatchEvent(new Event('pagehide'));assert.equal(h.timers.size,0);h.window.dispatchEvent(new Event('pageshow'));assert.equal(h.timers.size,1);sync.stop();assert.equal(h.timers.size,0);
 results.sync={initialPuts:1,unchangedPuts:0,hiddenTicksPer10Minutes:0,offlineTicksPer10Minutes:0,resumeDirtyPuts:1};
}
// Real speculative queue: neither hidden nor offline may enqueue timers or network work.
{
 const h=harness();Object.assign(globalThis,{window:h.window,document:h.document});Object.defineProperty(globalThis,'navigator',{configurable:true,value:h.navigator});let calls=0;
 const app={state:{current:{novel:{id:'battery'},chunk:1,totalChunks:5},prefs:{readerCache:true},loadedChunks:new Map(),readerSessionId:1},api:{content:async()=>{calls++;return{};}}};installPrefetchQueue(app);
 h.visibility(true);scheduleReaderPrefetch(app,1);await h.advance(600000);assert.equal(h.timers.size,0);assert.equal(calls,0);
 h.visibility(false);h.online(false);scheduleReaderPrefetch(app,1);assert.equal(h.timers.size,0);h.online(true);scheduleReaderPrefetch(app,1);assert(h.timers.size>0);abortReaderPrefetch(app);assert.equal(h.timers.size,0);assert.equal(app.readerPrefetch.state.queue.length,0);
 results.prefetch={hiddenRequests:0,offlineRequests:0,cancelledQueue:true};
}
// Execute actual bulk polling with its UI/persistence collaborators stubbed, retaining job identity.
{
 const h=harness();let calls=0,persisted='';Object.assign(h.context,{persistActiveBulkJob:(_a,j)=>persisted=j.id,syncBulkDurabilityControls(){},setLibraryBulkOperationProgress(){},status(){},syncLibraryBulkSelectionUi(){}});
 vm.runInContext(section(read('public/scripts/rebuild/features/library-bulk-selection.mjs'),'function sleepBulkPoll(','async function fetchBulkJobFailurePreview'),h.context);
 const app={state:{},api:{bulkNovelJob:async id=>({job:{id,status:++calls===1?'running':'completed',total:10,completed:calls===1?1:10}})}};
 h.context.app=app;const pending=vm.runInContext("pollBulkServerJob(app,'durable-job','delete')",h.context);await new Promise(setImmediate);assert.equal(calls,1);h.visibility(true);await h.advance(600000);assert.equal(calls,1);assert.equal(persisted,'durable-job');assert.equal(h.timers.size,0);
 h.visibility(false);const result=await pending;assert.equal(result.status,'completed');assert.equal(calls,2);
 h.online(false);const leaving=vm.runInContext("pollBulkServerJob(app,'durable-job','delete')",h.context);h.window.dispatchEvent(new Event('pagehide'));await assert.rejects(leaving,e=>e.monitoringOnly&&e.jobId==='durable-job');
 results.bulk={hiddenRequestsPer10Minutes:0,resumedSameJob:true,exitPreservesJob:true};
}
// The actual health monitor: 2-minute healthy cadence, no hidden/offline wakeups,
// aborted hidden requests cannot show a false failure, and BFcache restores monitoring.
{
 const h=harness();let calls=0,abortOnNext=false;const pending=deferred();
 h.context.fetch=async(_url,{signal})=>{calls++;if(abortOnNext){signal.addEventListener('abort',()=>pending.reject(new DOMException('hidden','AbortError')),{once:true});return pending.promise;}return{ok:true,json:async()=>({ok:true,status:'ok',instanceId:'stable'})};};
 vm.runInContext(read('public/scripts/server-connection-status.js'),h.context);await h.advance(600000);assert.equal(calls,6);
 h.visibility(true);let baseline=h.fired;await h.advance(600000);assert.equal(h.fired,baseline);assert.equal(calls,6);
 h.visibility(false);await new Promise(setImmediate);assert.equal(calls,7);h.online(false);baseline=h.fired;await h.advance(600000);assert.equal(h.fired,baseline);
 abortOnNext=true;h.online(true);h.visibility(true);await new Promise(setImmediate);assert.equal(h.timers.size,0);abortOnNext=false;h.visibility(false);await new Promise(setImmediate);assert.equal(h.timers.size,1);
 h.window.dispatchEvent(new Event('pagehide'));assert.equal(h.timers.size,0);h.window.dispatchEvent(new Event('pageshow'));await new Promise(setImmediate);assert.equal(h.timers.size,1);
 results.health={initialPlus10Minutes:6,hiddenRequestsPer10Minutes:0,offlineRequestsPer10Minutes:0,falseFailureOnAbort:false,bfcacheResume:true};
}
// Run the complete updater with a registered worker stub; verify timer lifecycle and startup coalescing.
{
 const h=harness();let calls=0;h.document.documentElement={dataset:{}};h.document.body={dataset:{}};h.document.querySelector=()=>null;h.document.getElementById=()=>null;
 h.navigator.serviceWorker=new EventTarget();h.navigator.serviceWorker.register=async()=>Object.assign(new EventTarget(),{update:async()=>{}});
 Object.assign(h.context,{URL,location:{href:'http://localhost/',protocol:'http:',hostname:'localhost'},sessionStorage:{getItem(){return null;},removeItem(){}},fetch:async()=>{calls++;return{ok:true,status:200,text:async()=>JSON.stringify({activeBuild:'rebuild-v978',allowed:false})};}});
 // Read the current declared build, so this check survives subsequent release bumps.
 const src=read('public/scripts/service-worker-register.js');const build=src.match(/var PACKAGE_BUILD = '([^']+)'/)[1];
 h.context.fetch=async()=>{calls++;return{ok:true,status:200,text:async()=>JSON.stringify({activeBuild:build,allowed:false})};};
 vm.runInContext(src,h.context);await new Promise(setImmediate);h.window.dispatchEvent(new Event('pageshow'));await new Promise(setImmediate);assert.equal(calls,1);
 await h.advance(600000);assert.equal(calls,11);h.visibility(true);const baseline=h.fired;await h.advance(600000);assert.equal(h.fired,baseline);assert.equal(calls,11);
 h.visibility(false);await new Promise(setImmediate);assert.equal(calls,12);h.online(false);assert.equal(h.timers.size,0);await h.advance(600000);assert.equal(calls,12);
 h.online(true);await new Promise(setImmediate);assert.equal(calls,13);h.window.dispatchEvent(new Event('pagehide'));assert.equal(h.timers.size,0);await h.advance(600000);h.window.dispatchEvent(new Event('pageshow'));await new Promise(setImmediate);assert.equal(calls,14);assert.equal(h.timers.size,1);
 results.updater={startupRequests:1,hiddenRequestsPer10Minutes:0,offlineRequestsPer10Minutes:0,bfcacheResume:true};
}
// Owner login uses production refresh/action/close functions and production event wiring.
{
 const h=harness();const nodes=new Map();const node=()=>({hidden:false,style:{},dataset:{},classList:{add(){},remove(){},toggle(){}},removeAttribute(){},value:'',textContent:''});
 h.document.getElementById=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};h.document.querySelector=()=>node();h.document.body=node();h.document.documentElement=node();h.document.readyState='loading';
 let calls=0,shots=0;const response=deferred(),action=deferred();
 const api={metadataProviderBrowserLoginSession:async()=>{calls++;return response.promise;},metadataProviderBrowserScreenshotUrl:()=>{shots++;return'/shot';},metadataProviderBrowserLoginAction:()=>action.promise,cancelMetadataProviderBrowserLogin:async()=>({})};
 h.context.ApiClient=class{constructor(){return api;}};
 const source=read('public/scripts/admin/metadata.mjs').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
 vm.runInContext(source+'\nbindEvents=()=>{};selectMetadataTab=()=>{};loadProviders=async()=>{};globalThis.test={state,refreshLoginScreen,sendLoginAction,closeLogin,start};',h.context);
 const t=h.context.test;t.start();t.state.login={providerId:'provider',sessionId:'session'};
 const first=t.refreshLoginScreen();t.refreshLoginScreen();assert.equal(calls,1,'no overlapping status request');h.visibility(true);response.resolve({session:{currentUrl:'https://example.test'}});await first;assert.equal(shots,0,'hidden response cannot trigger screenshot');await h.advance(600000);assert.equal(calls,1);assert.equal(h.timers.size,0);
 h.visibility(false);await new Promise(setImmediate);assert.equal(calls,2);assert.equal(shots,1);await h.advance(1400);assert.equal(calls,3);
 const late=t.sendLoginAction({action:'reload'});await t.closeLogin(false);action.resolve({session:{sessionId:'session'}});await late;assert.equal(t.state.login,null);assert.equal(h.timers.size,0);await h.advance(600000);assert.equal(calls,3);
 results.ownerLogin={maxConcurrentStatusRequests:1,hiddenScreenshotRequests:0,hiddenStatusRequestsPer10Minutes:0,closedSessionNotResurrected:true};
}
console.log(JSON.stringify({pass:'v978-battery-lifecycle-pass',simulatedMinutes:10,results},null,2));
