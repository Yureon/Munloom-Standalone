#!/usr/bin/env node
import assert from 'node:assert/strict';
import { installPeriodicDeviceSync, DEVICE_SYNC_DIRTY_EVENT } from '../../public/scripts/rebuild/features/sync/periodic-device-sync.mjs';
import { observeDevicePreferenceChanges, acceptDevicePreferenceSnapshot } from '../../public/scripts/rebuild/features/sync/device-preference-pending.mjs';
import { setStorageScope } from '../../public/scripts/rebuild/core/storage.mjs';

const turn = () => new Promise(resolve => setImmediate(resolve));
function harness() {
  const win = new EventTarget(), doc = new EventTarget(), nav = {onLine:true};
  let now=0, counter=0, wakeups=0;
  const timers = new Map();
  Object.assign(doc,{visibilityState:'visible',hidden:false});
  win.setTimeout=(fn,delay=0)=>{const id=++counter;timers.set(id,{fn,at:now+Number(delay)});return id;};
  win.clearTimeout=id=>timers.delete(id);
  return {win,doc,nav,timers,get wakeups(){return wakeups;},async flush(){for(let i=0;i<8;i++)await turn();},
    async advance(ms){const end=now+ms;await this.flush();for(let safety=0;safety<1000;safety++){
      const first=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!first || first[1].at>end)break;
      now=first[1].at;timers.delete(first[0]);wakeups++;await first[1].fn();await this.flush();
    } now=end; await this.flush();},
    hidden(v){doc.hidden=v;doc.visibilityState=v?'hidden':'visible';doc.dispatchEvent(new Event('visibilitychange'));},
    online(v){nav.onLine=v;win.dispatchEvent(new Event(v?'online':'offline'));}
  };
}
const h=harness();
Object.assign(globalThis,{window:h.win,document:h.doc,dispatchEvent:h.win.dispatchEvent.bind(h.win)});
Object.defineProperty(globalThis,'navigator',{configurable:true,value:h.nav});
setStorageScope('v1031-event-driven-test');
let writes=0;
const app={state:{serverStateHydrated:true,deviceId:'v1031-device',deviceName:'Tablet',deviceVersion:0,prefs:{brightness:100,readerFontSize:18},collapsedFolders:new Set()},api:{putDevice:async payload=>({success:true,deviceVersion:++writes,device:{prefs:payload.prefs}})}};
const sync=installPeriodicDeviceSync(app);
acceptDevicePreferenceSnapshot(app);
await h.advance(1200);
assert.equal(writes,1,'initial write retained');
await h.advance(10*60_000);
assert.equal(writes,1,'no unnecessary idle PUT');
assert.equal(sync.state.idleReconcileChecks,2,'10 min has two safety checks rather than twenty');
const baselineChecks=sync.state.idleReconcileChecks;
let previousValue=18;
for(let i=0;i<100;i++){
  app.state.prefs.readerFontSize=19+i;
  observeDevicePreferenceChanges(app);
}
assert.equal(sync.state.eventDrivenPushes,0);
await h.advance(1199);
assert.equal(writes,1,'slider input remains coalesced');
await h.advance(1);
assert.equal(writes,2,'slider changes are synced after debounce');
assert.equal(sync.state.eventDrivenPushes,1);
assert.equal(sync.state.idleReconcileChecks,baselineChecks);

h.hidden(true);
const hiddenWake=h.wakeups;
for(let i=0;i<20;i++){
  app.state.prefs.brightness=70+i;
  observeDevicePreferenceChanges(app);
}
await h.advance(10*60_000);
assert.equal(h.wakeups,hiddenWake,'hidden page must not schedule work');
assert.equal(writes,2);
h.hidden(false);await h.flush();
assert.equal(writes,3,'visible restore flushes hidden edits');

h.online(false);
const offlineWake=h.wakeups;
app.state.deviceName='Offline device';h.win.dispatchEvent(new Event(DEVICE_SYNC_DIRTY_EVENT));
await h.advance(600000);
assert.equal(h.wakeups,offlineWake,'offline page must not schedule work');
assert.equal(writes,3);
h.online(true);await h.flush();
assert.equal(writes,4,'network restore flushes edits');

app.state.collapsedFolders.add('novel-folder');
h.win.dispatchEvent(new Event(DEVICE_SYNC_DIRTY_EVENT));
await h.advance(1200);
assert.equal(writes,5,'folder changes sync by event');

h.win.dispatchEvent(new Event('pagehide'));
const pageWake=h.wakeups;
await h.advance(600000);assert.equal(pageWake,h.wakeups,'pagehide prevents timer wakeups');
h.win.dispatchEvent(new Event('pageshow'));await h.flush();
assert.equal(writes,5,'pageshow unchanged payload must skip PUT');

sync.stop();
assert.equal(h.timers.size,0,'stop cancels all scheduled work');
app.state.prefs.brightness=55;observeDevicePreferenceChanges(app);
await h.advance(600000);assert.equal(writes,5,'stop detaches the dirty listener');
// An edit made while a device PUT is in flight must not be acknowledged by
// the older write, nor stranded until the long idle watchdog.
{
  const next=harness();
  Object.assign(globalThis,{window:next.win,document:next.doc,dispatchEvent:next.win.dispatchEvent.bind(next.win)});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:next.nav});
  setStorageScope('v1031-inflight-test');
  let release, starts=0;
  const firstResponse=new Promise(resolve=>{release=resolve;});
  const b={state:{serverStateHydrated:true,deviceId:'v1031-inflight-device',deviceName:'Reader',deviceVersion:0,
      prefs:{readerFontSize:18},collapsedFolders:new Set()},
    api:{putDevice:async payload=>{starts++;if(starts===1)await firstResponse;return {success:true,deviceVersion:starts,device:{prefs:payload.prefs}};}}};
  const ctl=installPeriodicDeviceSync(b);acceptDevicePreferenceSnapshot(b);
  const old=ctl.push();await next.flush();assert.equal(starts,1);
  b.state.prefs.readerFontSize=26;observeDevicePreferenceChanges(b);
  await next.advance(1200);assert.equal(starts,1,'inflight write should not duplicate concurrently');
  release();await old;await next.flush();
  await next.advance(1200);
  assert.equal(starts,2,'newer edit must flush after old write');
  ctl.stop();assert.equal(next.timers.size,0);
}
console.log(JSON.stringify({pass:'v1031-event-driven-sync-battery-pass',initialWrites:1,unchangedWritesPer10Minutes:0,
  idleChecksPer10Minutes:2,rapidEditsCoalesced:100,eventWrites:2,hiddenWakeups:0,offlineWakeups:0,stoppedWakeups:0},null,2));
