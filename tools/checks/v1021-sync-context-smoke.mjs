import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const observe = process.argv.includes('--observe');
const results = [];
function check(name, actual, expected) {
  let passed = true;
  try { assert.deepEqual(actual, expected); } catch { passed = false; }
  results.push({ name, passed, actual, expected });
}
class MemoryStorage {
  map = new Map();
  writes = 0;
  get length(){ return this.map.size; }
  key(i){ return [...this.map.keys()][i] ?? null; }
  getItem(k){ return this.map.get(k) ?? null; }
  setItem(k,v){ this.writes++;this.map.set(k,String(v)); }
  removeItem(k){ this.map.delete(k); }
}
globalThis.localStorage = new MemoryStorage();
globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
globalThis.document = Object.assign(new EventTarget(), { visibilityState:'visible' });
const storage = await import('../../public/scripts/rebuild/core/storage.mjs');
const { createState } = await import('../../public/scripts/rebuild/state/app-state.mjs');
const { putDevicePatch } = await import('../../public/scripts/rebuild/features/sync/device-state-write.mjs');
const { putSharedPatch } = await import('../../public/scripts/rebuild/features/sync/shared-state-write.mjs');
const { hydrateServerState, refreshSyncState, applyServerStateData } = await import('../../public/scripts/rebuild/features/sync/server-state-hydration.mjs');
const pref = await import('../../public/scripts/rebuild/features/sync/preference-change-sync.mjs');
const pending = await import('../../public/scripts/rebuild/features/sync/preference-sync-pending.mjs');
const devicePending = await import('../../public/scripts/rebuild/features/sync/device-preference-pending.mjs');
const { pushPeriodicState, buildPeriodicSyncEnvelope } = await import('../../public/scripts/rebuild/features/sync/periodic-state-push.mjs');
const { installPeriodicDeviceSync } = await import('../../public/scripts/rebuild/features/sync/periodic-device-sync.mjs');
const { applyUiFontChoice } = await import('../../public/scripts/rebuild/features/settings/ui-fonts.mjs');
const { saveCurrentDeviceName, updateKnownDeviceSeen } = await import('../../public/scripts/rebuild/features/sync/device-management.mjs');
function scope(name){ storage.setStorageScope('sync-context-'+name); }
function app(){ const state=createState({profile:'mobile'}); state.deviceId='device-context-test'; state.deviceName='Test'; state.shared={viewerPrefs:{},favorites:['initial']}; state.sharedVersion=1; state.deviceVersion=1; return {state,api:{}}; }
function deferred(){ let resolve,reject; const promise=new Promise((yes,no)=>{resolve=yes;reject=no;}); return {promise,resolve,reject}; }
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const server=(version=2)=>({stateBootstrapPass:'v850-user-state-bootstrap-pass',sharedVersion:version,deviceVersion:version,shared:{viewerPrefs:{themeMode:'dark'},favorites:['remote']},device:{prefs:{brightness:72}}});
const deviceResponse=p=>({success:true,deviceVersion:p.syncVersion,device:{prefs:p.prefs}});

// Queued calls must retain their originating identity, including A -> B -> A.
for (const kind of ['device','shared']) {
  scope('queued-'+kind); const a=app(), calls=[];
  a.api.putDevice=async p=>{calls.push(p);return deviceResponse(p);};
  a.api.putShared=async p=>{calls.push(p);return {success:true,sharedVersion:2,shared:{favorites:p.favorites}};};
  const write=kind==='device'?putDevicePatch:putSharedPatch;
  const requests=[write(a,kind==='device'?{prefs:{brightness:55}}:{favorites:['old']}),write(a,kind==='device'?{prefs:{brightness:56}}:{favorites:['older']})];
  scope('other-'+kind); scope('queued-'+kind);
  const done=await Promise.all(requests);
  check(kind+' queued ABA sends nothing',calls.length,0);
  check(kind+' queued ABA returns aborted',done.map(x=>x.reason),['aborted','aborted']);
}

// In-flight success, error and queue cleanup cannot touch a replacement state.
for (const kind of ['device','shared']) {
  scope('inflight-'+kind); const a=app(), gate=deferred();
  a.api.putDevice=()=>gate.promise; a.api.putShared=()=>gate.promise;
  const request=kind==='device'?putDevicePatch(a,{prefs:{brightness:55}}):putSharedPatch(a,{favorites:['old']});
  await turn(); const replacement=app().state; replacement.shared={favorites:['new']}; a.state=replacement;
  gate.resolve(kind==='device'?{success:true,deviceVersion:20,device:{prefs:{brightness:55}}}:{success:true,sharedVersion:20,shared:{favorites:['old']}});
  const result=await request;
  check(kind+' old success aborted',result.synced,false);
  check(kind+' new version intact',a.state[kind+'Version'],1);
  check(kind+' new shared intact',a.state.shared,{favorites:['new']});
}

// A stale-version response is not an acknowledgement of unsent device settings.
scope('stale-device'); {
  const a=app(); a.state.prefs.brightness=100; devicePending.acceptDevicePreferenceSnapshot(a);
  a.state.prefs.brightness=63; devicePending.observeDevicePreferenceChanges(a);
  a.api.putDevice=async()=>({success:true,skipped:true,reason:'stale_device_version',deviceVersion:5,device:{prefs:{brightness:90}}});
  check('stale retry remains unsynced',(await putDevicePatch(a,{prefs:{brightness:63}})).synced,false);
  check('stale rejection preserves pending device edit',devicePending.readPendingDevicePreferences(a.state.deviceId).brightness,63);
}

// A slower GET cannot replace a newer GET; old account errors have no UI effects.
scope('refresh-order'); {
  const a=app(), first=deferred(), second=deferred(); let count=0, renders=0;
  a.api.userState=()=>++count===1?first.promise:second.promise;
  const hooks={renderSyncDevicePanel(){renders++;}};
  const old=refreshSyncState(a,{silent:true},hooks), latest=refreshSyncState(a,{silent:true},hooks);
  second.resolve(server(8)); await latest; first.resolve(server(2)); await old;
  check('out-of-order GET keeps latest version',a.state.sharedVersion,8);
  check('superseded GET does not render',renders,1);
}
for (const failure of [false,true]) {
  scope('hydrate-'+failure); const a=app(), gate=deferred(); let renders=0;
  a.api.userStateBootstrap=()=>gate.promise;
  const request=hydrateServerState(a,{silent:true,renderSyncDevicePanel(){renders++;}});
  scope('hydrate-replacement-'+failure); a.state=app().state; a.state.serverStateHydrated=true;
  const replacementPrefs=storage.loadLocal('prefs',null); // Policy migration may seed the new context synchronously.
  if(failure)gate.reject(new Error('old request')); else gate.resolve(server());
  check('old hydration '+failure+' reports cancelled',await request,false);
  check('old hydration '+failure+' leaves ready state',a.state.serverStateHydrated,true);
  check('old hydration '+failure+' leaves preferences',a.state.prefs.brightness,100);
  check('old hydration '+failure+' has no render',renders,0);
  check('old hydration '+failure+' does not persist new scope',storage.loadLocal('prefs',null),replacementPrefs);
}

// Server snapshots older than a completed write must not roll it back.
scope('version-regression'); {
  const a=app(); a.state.sharedVersion=12; a.state.deviceVersion=12;
  a.state.shared={favorites:['newest']}; a.state.device={prefs:{brightness:99}};
  applyServerStateData(a,server(2),{mergeContent:true});
  check('old snapshot shared version retained',a.state.sharedVersion,12);
  check('old snapshot device version retained',a.state.deviceVersion,12);
  check('old snapshot shared content retained',a.state.shared.favorites,['newest']);
  check('old snapshot device content retained',a.state.device.prefs.brightness,99);
}

// Shared/device preference baselines are per context, not just per app object.
scope('pref-baseline'); {
  const a=app(); a.state.prefs.themeMode='light'; pref.observeSharedPreferenceChanges(a); devicePending.acceptDevicePreferenceSnapshot(a);
  scope('pref-baseline-next'); a.state=app().state; a.state.prefs.themeMode='dark'; a.state.prefs.brightness=61;
  check('new context establishes shared baseline',pref.observeSharedPreferenceChanges(a).changed,false);
  devicePending.observeDevicePreferenceChanges(a);
  check('new context does not record shared edits',pending.readPendingPreferenceSync().viewerPrefs,{});
  check('new context does not record device edits',devicePending.readPendingDevicePreferences(a.state.deviceId),{});
  await pref.flushSharedPreferenceChanges(a);
}

// Duplicate flush calls may share a request only while the pending patch is unchanged.
scope('pref-coalesce'); {
  const a=app(), gate=deferred(); let calls=0;
  a.api.putShared=async p=>{calls++;if(calls===1)await gate.promise;return {success:true,sharedVersion:calls+1,shared:{viewerPrefs:p.viewerPrefs}};};
  pending.recordPendingViewerPrefs({themeMode:'dark'},{basePrefs:{}});
  const first=pref.flushSharedPreferenceChanges(a), second=pref.flushSharedPreferenceChanges(a);
  check('same preference flush shares promise',first===second,true);
  await turn();gate.resolve();await Promise.all([first,second]);
  check('same preference flush sends one write',calls,1);
  pending.recordPendingViewerPrefs({themeMode:'light'},{basePrefs:{themeMode:'dark'}});
  await pref.flushSharedPreferenceChanges(a);
  check('later preference edit still sent',calls,2);
}

scope('periodic-ack'); {
  const a=app(), gate=deferred(); a.api.putDevice=()=>gate.promise;
  const envelope=buildPeriodicSyncEnvelope(a), request=pushPeriodicState(a,envelope);
  await turn(); a.state=app().state;
  gate.resolve({success:true,deviceVersion:2,device:{prefs:{}}});await request;
  check('old periodic result leaves new acknowledgement empty',a.state.periodicDeviceAckHash,undefined);
}
scope('periodic-stop'); {
  const a=app();let writes=0;a.state.serverStateHydrated=true;
  a.api.putDevice=async p=>{writes++;return deviceResponse(p);};
  const controller=installPeriodicDeviceSync(a),request=controller.push();controller.stop();await request;
  check('stop prevents work after lazy import',writes,0);
}

scope('font-queue'); {
  const a=app(), gate=deferred(); a.state.sharedSyncRequest=gate.promise;
  let applied=0;const request=applyUiFontChoice(a,'serif',()=>{applied++;});await turn();
  scope('font-queue-next');a.state=app().state;const before=a.state.prefs.uiFontFamily;
  gate.resolve();await request;
  check('old UI font queue leaves new font',a.state.prefs.uiFontFamily,before);
  check('old UI font queue does not apply',applied,0);
}

// A replacement context must neither wait on nor be cleaned up by an old queue.
for (const kind of ['device','shared']) {
  scope('queue-independent-'+kind); const a=app(),gate=deferred();let calls=0;
  a.api.putDevice=async p=>++calls===1?gate.promise:deviceResponse(p);
  a.api.putShared=async p=>++calls===1?gate.promise:{success:true,sharedVersion:3,shared:{favorites:p.favorites}};
  const write=kind==='device'?putDevicePatch:putSharedPatch;
  const first=write(a,kind==='device'?{prefs:{brightness:65}}:{favorites:['old']});await turn();
  scope('queue-independent-new-'+kind);a.state=app().state;
  const second=write(a,kind==='device'?{prefs:{brightness:68}}:{favorites:['new']});await turn();
  check(kind+' new context starts independently',calls,2);
  gate.resolve(kind==='device'?{success:true,deviceVersion:2,device:{prefs:{brightness:65}}}:{success:true,sharedVersion:2,shared:{favorites:['old']}});
  const done=await Promise.all([first,second]);
  check(kind+' old context remains aborted',done[0].reason,'aborted');
  check(kind+' new context succeeds',done[1].synced,true);
  check(kind+' new queue cleared correctly',a.state[kind+'SyncRequest'],null);
}
scope('snapshot-during-write'); {
  const a=app(),gate=deferred();a.api.putShared=()=>gate.promise;
  const request=putSharedPatch(a,{favorites:['local']});await turn();
  const newest=server(12);newest.shared.favorites=['newest'];
  applyServerStateData(a,newest,{mergeContent:false});
  check('GET preserves remote favorites and overlays outstanding local addition',a.state.shared.favorites,['newest','local']);
  gate.resolve({success:true,sharedVersion:2,shared:{favorites:['local']}});await request;
  check('older PUT response keeps newer confirmed version',a.state.sharedVersion,12);
  check('queue cleanup keeps newer confirmed content',a.state.shared.favorites,['newest']);
}
scope('coalesce-empty-gap'); {
  const a=app(),gate=deferred();let calls=0;
  a.api.putShared=async p=>{if(++calls===1)await gate.promise;return{success:true,sharedVersion:calls+1,shared:{viewerPrefs:p.viewerPrefs}};};
  pending.recordPendingViewerPrefs({themeMode:'dark'},{basePrefs:{}});
  const request=pref.flushSharedPreferenceChanges(a);await turn();pending.clearPendingViewerPrefsIfMatched({themeMode:'dark'});
  await pref.flushSharedPreferenceChanges(a);gate.resolve();await request;
  pending.recordPendingViewerPrefs({themeMode:'dark'},{basePrefs:{themeMode:'dark'}});
  await pref.flushSharedPreferenceChanges(a);
  check('empty pending gap does not pin deduplication forever',calls,2);
}
scope('new-edit-inflight'); {
  const a=app(),gate=deferred(),sent=[];
  a.api.putShared=async p=>{sent.push(p.viewerPrefs.themeMode);if(sent.length===1)await gate.promise;return{success:true,sharedVersion:sent.length+1,shared:{viewerPrefs:p.viewerPrefs}};};
  pending.recordPendingViewerPrefs({themeMode:'dark'},{basePrefs:{}});
  const first=pref.flushSharedPreferenceChanges(a);await turn();
  pending.recordPendingViewerPrefs({themeMode:'light'},{basePrefs:{}});
  const second=pref.flushSharedPreferenceChanges(a);gate.resolve();await Promise.all([first,second]);
  check('changed in-flight preference is not coalesced away',sent,['dark','light']);
  check('changed in-flight preference eventually acknowledged',pending.readPendingPreferenceSync().viewerPrefs,{});
}
scope('periodic-same-state-switch'); {
  const a=app();let calls=0;a.state.serverStateHydrated=true;
  a.api.putDevice=async p=>{calls++;return deviceResponse(p);};const controller=installPeriodicDeviceSync(a);
  await controller.push();await controller.push();check('unchanged periodic sync skips repeat',calls,1);
  scope('periodic-same-state-other');await controller.push();
  check('new scope resets periodic payload and acknowledgement caches',calls,2);controller.stop();
}
scope('real-remote-conflict'); {
  pending.recordPendingViewerPrefs({themeMode:'light'},{basePrefs:{themeMode:'cream'}});
  pending.clearPendingViewerPrefsIfMatched({themeMode:'dark'}, {confirmedPrefs:{themeMode:'sepia'}});
  pending.reconcilePendingPreferenceConflicts({themeMode:'sepia'},12);
  check('newer remote edit still reports a genuine conflict',pending.readPendingPreferenceSync().conflicts,['themeMode']);
  check('genuine conflict preserves the local edit',pending.readPendingPreferenceSync().viewerPrefs,{themeMode:'light'});
}
scope('stop-during-hydration'); {
  const a=app(),gate=deferred();let reads=0,writes=0;
  a.api.userStateBootstrap=()=>{reads++;return gate.promise;};a.api.putDevice=async p=>{writes++;return deviceResponse(p);};
  const controller=installPeriodicDeviceSync(a),request=controller.push();
  for(let i=0;i<30&&!reads;i++)await turn();check('hydration request started for stop test',reads,1);
  controller.stop();gate.resolve(server());await request;
  check('stop during hydration prevents applying snapshot',a.state.serverStateHydrated===true,false);
  check('stop during hydration prevents PUT',writes,0);
}

scope('device-management-followup'); {
  const a=app(),gate=deferred();a.els={};let pushes=0;a.state.prefs.serverCommNotify=false;
  a.api.putShared=()=>gate.promise;a.deviceSync={async push(){pushes++;}};
  const request=saveCurrentDeviceName(a);await turn();
  scope('device-management-followup-new');a.state=app().state;a.state.prefs.serverCommNotify=false;
  gate.resolve({success:true,sharedVersion:2,shared:{syncPolicy:{}}});
  const result=await request;
  check('old device-name followup is aborted',result?.reason,'aborted');
  check('old device-name followup does not start new periodic sync',pushes,0);
}
scope('known-device-writes'); {
  const a=app();const before=localStorage.writes;
  updateKnownDeviceSeen(a,{devices:[]});
  check('known-device baseline written once',localStorage.writes-before,2);
  const saved=localStorage.writes;updateKnownDeviceSeen(a,{devices:[]});
  check('unchanged device summary performs no storage writes',localStorage.writes-saved,0);
}
const report={pass:'v1021-sync-context-pass',mode:observe?'before':'assert',assertions:results.length,failed:results.filter(x=>!x.passed).length,results};
const output=process.argv.find(x=>x.startsWith('--report='))?.slice(9);
if(output)fs.writeFileSync(fileURLToPath(new URL(output, 'file:///'+process.cwd().replaceAll('\\','/')+'/')),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
if(!observe)assert.equal(report.failed,0,'sync context regressions failed');
