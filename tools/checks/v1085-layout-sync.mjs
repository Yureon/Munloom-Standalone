import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createControlLayoutSync} from '../../public/scripts/rebuild/features/control-layout-sync.mjs';
import {normalizeControlLayout} from '../../public/scripts/rebuild/features/control-layout-model.mjs';
import {setStorageScope,loadLocal,saveLocal} from '../../public/scripts/rebuild/core/storage.mjs';
import {setSettingsSyncScope} from '../../public/scripts/rebuild/features/sync/settings-sync-toggle.mjs';
const require=createRequire(import.meta.url);
const {normalizeUserState,mergeSharedState,validateSharedState,applyStateJournalEntry,createEmptyUserState}=require('../../server/services/state-normalizer');
const memory=new Map();
globalThis.localStorage={getItem:key=>memory.get(key)??null,setItem:(key,value)=>memory.set(key,String(value)),removeItem:key=>memory.delete(key)};
globalThis.window=new EventTarget();globalThis.document=new EventTarget();document.hidden=false;document.visibilityState='visible';
let online=true;Object.defineProperty(globalThis,'navigator',{value:{get onLine(){return online;}},configurable:true});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const profile=span=>({columns:16,buttons:[{id:'settings-btn',visible:true,slot:2,span}]});
let server={},version=1,writes=0,fail=false,hold=null;
function client(){let painted,status;const app={state:{deviceId:'device-test',shared:{...server},sharedConfirmed:{...server},sharedVersion:version},api:{async putShared(payload){writes++;if(hold)await hold;if(fail)throw Object.assign(new Error('rejected'),{status:400});server=mergeSharedState(server,payload);version++;return{success:true,shared:server,sharedVersion:version};}}};const sync=createControlLayoutSync(app,{apply:value=>painted=value,status:value=>status=value});return{app,sync,get model(){return painted;},get status(){return status;}};}
setStorageScope('account-a');setSettingsSyncScope('layout',false);
let a=client();a.sync.receiveShared(undefined);let model=normalizeControlLayout(null);model.reader.profiles.desktop=profile(3);a.sync.changed(model,'reader','desktop');await wait(300);assert.equal(server.controlLayout.reader.profiles.desktop.buttons[0].span,3);assert.equal(loadLocal('controlLayoutPending.v1085',{}).reader,undefined);assert.match(a.status,/계정 서버/);
// Pending edits survive a failed response and an offline restart.
fail=true;model.reader.profiles.desktop=profile(4);a.sync.changed(model,'reader','desktop');await wait(300);assert(loadLocal('controlLayoutPending.v1085',{}).reader);assert.match(a.status,/대기/);a.sync.dispose();online=false;a=client();a.sync.receiveShared(server.controlLayout);assert.equal(a.model.reader.profiles.desktop.buttons[0].span,4);const offlineWrites=writes;await wait(250);assert.equal(writes,offlineWrites);online=true;fail=false;a.sync.receiveShared(server.controlLayout);await wait(300);assert.equal(server.controlLayout.reader.profiles.desktop.buttons[0].span,4);a.sync.dispose();
// A newer edit made during an outstanding request must remain queued.
a=client();a.sync.receiveShared(server.controlLayout);let release;hold=new Promise(r=>release=r);model.reader.profiles.desktop=profile(2);a.sync.changed(model,'reader','desktop');await wait(250);model.reader.profiles.desktop=profile(3);a.sync.changed(model,'reader','desktop');release();hold=null;await wait(550);assert.equal(server.controlLayout.reader.profiles.desktop.buttons[0].span,3);assert.deepEqual(loadLocal('controlLayoutPending.v1085',{}),{});a.sync.dispose();
// Account changes cancel completion side effects, including pending cleanup.
a=client();a.sync.receiveShared(server.controlLayout);hold=new Promise(r=>release=r);model.reader.profiles.desktop=profile(1);a.sync.changed(model,'reader','desktop');await wait(250);setStorageScope('account-b');release();hold=null;await wait(300);assert.equal(loadLocal('controlLayout.v1',null),null);setStorageScope('account-a');assert(loadLocal('controlLayoutPending.v1085',{}).reader);a.sync.dispose();
// Local-only readers never send server writes or join an account scope.
setStorageScope('local',{localDevice:true});let localCalls=0;const local=createControlLayoutSync({isLocalLibrary:true,state:{deviceId:'local'},api:{putShared(){localCalls++;}}},{apply(){}});local.changed(model,'reader','desktop');local.receiveShared(server.controlLayout);await wait(250);assert.equal(localCalls,0);local.dispose();
// Server merge keeps unrelated profiles and persisted journal replay identical.
const first={controlLayout:{reader:{profiles:{phone:profile(1)}}}},second={controlLayout:{reader:{profiles:{desktop:profile(4)}},sheet:{buttons:[{id:'list-action-delete',visible:false}]}}};
const merged=mergeSharedState(mergeSharedState({},first),second);assert.equal(merged.controlLayout.reader.profiles.phone.buttons[0].span,1);assert.equal(merged.controlLayout.reader.profiles.desktop.buttons[0].span,4);assert.equal(normalizeUserState({shared:merged}).shared.controlLayout.sheet.buttons[0].visible,false);
assert.deepEqual(mergeSharedState(merged,{controlLayoutMigration:true,controlLayout:{sheet:{buttons:[]}}}).controlLayout,merged.controlLayout);
const replay=createEmptyUserState();applyStateJournalEntry(replay,{op:'shared-state',sharedPatch:first,sharedVersion:1});applyStateJournalEntry(replay,{op:'shared-state',sharedPatch:second,sharedVersion:2});assert.deepEqual(replay.shared.controlLayout,merged.controlLayout);
assert.equal(validateSharedState({controlLayout:[]}).ok,false);assert.equal(validateSharedState({controlLayout:{x:'x'.repeat(70000)}}).ok,false);assert.equal(validateSharedState({controlLayoutMigration:'yes'}).ok,false);
const hostile=JSON.parse('{"reader":{"profiles":{"__proto__":{"buttons":[]},"desktop":{"columns":999,"buttons":[{"id":"safe","span":999},{"id":"safe"},{"id":"<script>"}]}}},"unknown":true}');const cleaned=normalizeUserState({shared:{controlLayout:hostile}}).shared.controlLayout;assert.equal(cleaned.reader.profiles.desktop.columns,20);assert.equal(cleaned.reader.profiles.desktop.buttons.length,1);assert.equal(cleaned.reader.profiles.desktop.buttons[0].span,4);assert.equal(Object.prototype.buttons,undefined);assert.equal(cleaned.unknown,undefined);
console.log(JSON.stringify({pass:'v1085-layout-sync',checks:['settings sync toggle independent','failed save retained','offline restart recovery','new edits during in-flight save','account scope cancellation','local-only no network','profile merge','one-time migration','journal replay','payload limits and normalization']}));
