import {mergeLayoutPatch} from './control-layout-patch.mjs';
import {loadLocal,saveLocal,saveLocalIfChanged} from '../core/storage.mjs';
import {captureSyncContext} from './sync/sync-context.mjs';
import {putSharedPatch} from './sync/shared-state-write.mjs';
import {normalizeControlLayout} from './control-layout-model.mjs';
import { publishBridgedControlLayout, readPendingBridgedControlLayout, clearPendingBridgedControlLayout, reconcileOfflineControlLayout } from '../local/control-layout-bridge.mjs';
const CACHE='controlLayout.v1',PENDING='controlLayoutPending.v1085',SOURCE='controlLayoutServerSource.v1085';
const SHARED_REFRESH_COALESCE_MS=5000;
const clone=value=>JSON.parse(JSON.stringify(value));
function leaves(patch){const result=[];for(const kind of ['reader','library'])for(const [profile,value] of Object.entries(patch[kind]?.profiles||{}))if(['phone','tablet','desktop'].includes(profile))result.push([kind,profile,value]);if(patch.sheet)result.push(['sheet',null,patch.sheet]);return result;}
export function createControlLayoutSync(app,{apply,status=()=>{}}){
 const context=captureSyncContext(app),local=app.isLocalLibrary===true,legacy=loadLocal(SOURCE,false)?null:loadLocal(CACHE,null);
 let pending=loadLocal(PENDING,{})||{},ready=false,disposed=false,timer=0,inFlight=false,reading=false,base=null,migrate=!!legacy,offlineConflict=false;
 let lastSharedRead=-Infinity,reconnectPending=globalThis.navigator?.onLine===false,lastStatus;
 const current=()=>!disposed&&context.isCurrent();
 function show(state){
  const value=local&&!state?'로컬 서재 · 이 기기에 저장':state;
  if(value===lastStatus)return;
  lastStatus=value;
  status(value);
 }
 function paint(){if(!current())return;const model=normalizeControlLayout(mergeLayoutPatch(base||{},pending));saveLocalIfChanged(CACHE,model);publishBridgedControlLayout(model,{accountId:app.state.userId});apply(model);}
 function schedule(){
  if(!current()||local||!ready||globalThis.navigator?.onLine===false||(!migrate&&!Object.keys(pending).length))return;
  clearTimeout(timer);timer=setTimeout(()=>{timer=0;void flush();},200);
 }
 async function flush(){
  if(!current()||local||!ready||inFlight||globalThis.navigator?.onLine===false)return;
  const migration=migrate&&!base,patch=migration?normalizeControlLayout(legacy):clone(pending);
  if(!leaves(patch).length){show('계정 서버에 저장 · 기기 간 공유');return;}
  inFlight=true;show('서버에 저장 중…');let again=false;
  try{
   const result=await putSharedPatch(app,{controlLayout:patch,...(migration?{controlLayoutMigration:true}:{})},{isCurrent:current});
   if(!current())return;
   if(result.synced){
    base=app.state.sharedConfirmed?.controlLayout||result.shared?.controlLayout||base;
    migrate=false;saveLocal(SOURCE,true);
    if(!migration)for(const [kind,profile,value] of leaves(patch)){
     const now=profile?pending[kind]?.profiles?.[profile]:pending[kind];
     if(JSON.stringify(now)!==JSON.stringify(value))continue;
     if(profile){delete pending[kind].profiles[profile];if(!Object.keys(pending[kind].profiles).length)delete pending[kind];}else delete pending[kind];
    }
    saveLocal(PENDING,pending);paint();again=leaves(pending).length>0;
    show(again?'서버 저장 대기':'계정 서버에 저장 · 기기 간 공유');
   }else show('서버 저장 대기 · 연결 복구 시 다시 저장');
  }catch{if(current())show('서버 저장 대기 · 연결 복구 시 다시 저장');}
  finally{inFlight=false;if(again)schedule();}
 }
 function receiveShared(value){
  if(!current()||local)return;
  lastSharedRead=Date.now();
  ready=true;base=value&&typeof value==='object'?clone(value):null;
  const offline=readPendingBridgedControlLayout(app.state.userId);
  if(offline){
   const resolved=reconcileOfflineControlLayout(offline,base);
   if(resolved.conflicts.length){offlineConflict=true;show('로컬 배치 충돌 · 서버 배치를 유지합니다');}
   else if(leaves(resolved.patch).length){
    pending=mergeLayoutPatch(pending,resolved.patch);
    if(saveLocal(PENDING,pending))clearPendingBridgedControlLayout(app.state.userId,offline.patch);
   }else clearPendingBridgedControlLayout(app.state.userId,offline.patch);
  }
  if(base){migrate=false;saveLocal(SOURCE,true);}else if(!migrate)saveLocal(SOURCE,true);
  if(!migrate||base)paint();
  show(offlineConflict?'로컬 배치 충돌 · 서버 배치를 유지합니다':leaves(pending).length||migrate?'서버 저장 대기':'계정 서버에 저장 · 기기 간 공유');schedule();
 }
 async function resume(event){
  if(!current()||local||reading||document.hidden||globalThis.navigator?.onLine===false||(event?.type==='pageshow'&&!event.persisted))return;
  if(!reconnectPending&&Date.now()-lastSharedRead<SHARED_REFRESH_COALESCE_MS){schedule();return;}
  const reconnect=reconnectPending;
  reconnectPending=false;
  reading=true;
  try{const data=await (app.api.userStateBootstrap?.()||app.api.userState());if(!current())return;const {applyServerStateData}=await import('./sync/server-state-hydration.mjs');if(current())applyServerStateData(app,data,{mergeContent:false});}
  catch{reconnectPending||=reconnect;}
  finally{reading=false;if(current())schedule();}
 }
 const offline=()=>{reconnectPending=true;clearTimeout(timer);timer=0;};
 if(!local){window.addEventListener('online',resume);window.addEventListener('offline',offline);window.addEventListener('pageshow',resume);document.addEventListener('visibilitychange',resume);}
 show(local?'':'서버 설정 확인 중…');
 return{
  receiveShared,
  stageOfflineResolution(patch){
   // A legacy offline conflict must not be able to publish a local shelf profile.
   const shared={};if(patch?.reader)shared.reader=patch.reader;if(patch?.sheet)shared.sheet=patch.sheet;
   if(!current()||local||!ready||!leaves(shared).length)return false;
   const next=mergeLayoutPatch(pending,shared);
   if(!saveLocal(PENDING,next))return false;
   pending=next;offlineConflict=false;paint();show('선택한 로컬 배치를 서버에 저장 대기');schedule();
   return true;
  },
  changed(model,kind,profile){
   if(!current())return;saveLocal(CACHE,model);
   if(local){const queued=publishBridgedControlLayout(model,{fromLocal:true,kind,profile});if(kind==='library')show(queued?'로컬 서재 배치 저장 완료':'로컬 서재 배치를 저장하지 못했습니다.');else show(queued?'로컬 배치 저장 · 다음 로그인 시 동기화':'로컬 배치 저장 · 계정 연결 후 동기화 가능');return;}
   publishBridgedControlLayout(model,{accountId:app.state.userId});
   const patch=kind==='sheet'?{sheet:clone(model.sheet)}:{[kind]:{profiles:{[profile]:clone(model[kind].profiles[profile])}}};
   pending=mergeLayoutPatch(pending,patch);saveLocal(PENDING,pending);show('서버 저장 대기');schedule();
  },
  dispose(){disposed=true;clearTimeout(timer);window.removeEventListener('online',resume);window.removeEventListener('offline',offline);window.removeEventListener('pageshow',resume);document.removeEventListener('visibilitychange',resume);}
 };
}
