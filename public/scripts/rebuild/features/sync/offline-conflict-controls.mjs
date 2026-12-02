import {readPendingLocalSharedSettings,clearPendingLocalSharedSettings} from '../../local/device-preferences-bridge.mjs';
import {readPendingBridgedControlLayout,clearPendingBridgedControlLayout,reconcileOfflineControlLayout} from '../../local/control-layout-bridge.mjs';
import {reconcileOfflineGamepadBindings} from '../../local/shared-gamepad-reconcile.mjs';
import {resolveOfflineGamepadDecisions,resolveOfflineLayoutDecisions,countLayoutPatch,gamepadConflictLabels} from '../../local/offline-conflict-decisions.mjs';
import {recordPendingViewerPrefs} from './preference-sync-pending.mjs';
import {sharedGamepadBindings,applySharedGamepadBindings} from '../settings/gamepad-model.mjs';
import {captureSyncContext} from './sync-context.mjs';
import {showChoiceDialog} from '../ui/dialog-prompts.mjs';
import {toast} from '../ui/notifications.mjs';

export const OFFLINE_SHARED_CONFLICT_UI_PASS='v1128-offline-shared-conflict-ui';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const descriptions={sheet:'액션창', 'reader:phone':'리더 · 휴대폰','reader:tablet':'리더 · 태블릿','reader:desktop':'리더 · 데스크탑',
 'library:phone':'서재 · 휴대폰','library:tablet':'서재 · 태블릿','library:desktop':'서재 · 데스크탑'};
export function inspectOfflineSharedConflicts(app,shared=app?.state?.sharedConfirmed){
 const accountId=app?.state?.userId;
 if(!accountId||!shared)return{gamepad:[],layout:[],count:0};
 const gamepadPending=readPendingLocalSharedSettings(accountId);
 const layoutPending=readPendingBridgedControlLayout(accountId);
 const gamepad=gamepadPending?reconcileOfflineGamepadBindings(gamepadPending.base,gamepadPending.gamepadBindings,shared.viewerPrefs?.gamepadBindings).conflicts:[];
 const layout=layoutPending?reconcileOfflineControlLayout(layoutPending,shared.controlLayout).conflicts:[];
 return{gamepad,layout,count:gamepad.length+layout.length};
}
export function renderOfflineSharedConflictControl(app,parent){
 if(!parent)return 0;
 const overview=inspectOfflineSharedConflicts(app),id='offline-shared-conflicts-v1128';
 let region=parent.querySelector('[data-offline-shared-conflict]');
 if(!overview.count){region?.remove();return 0;}
 if(!region){region=document.createElement('div');region.dataset.offlineSharedConflict=id;region.className='settings-sync-actions';
  const description=document.createElement('span');description.dataset.offlineConflictSummary='true';
  const review=document.createElement('button');review.type='button';review.textContent='로컬 설정 충돌 검토';
  let resolving=false;
  review.addEventListener('click',async()=>{if(resolving)return;resolving=true;review.disabled=true;
   try{await reviewOfflineSharedConflicts(app);}
   catch(error){toast(app,'error','설정 충돌 처리 실패',error.message||String(error));}
   finally{resolving=false;review.disabled=false;renderOfflineSharedConflictControl(app,parent);}
  });region.append(description,review);parent.append(region);
 }
 region.querySelector('[data-offline-conflict-summary]').textContent=`로컬 리더 설정 충돌 ${overview.count}건 · 자동 덮어쓰기 보류`;
 return overview.count;
}
async function freshState(app,context){
 const result=await (app.api.userStateBootstrap?.()||app.api.userState?.());
 if(!context.isCurrent()||!result?.shared||!Number.isSafeInteger(result.sharedVersion)||result.sharedVersion<Number(app.state.sharedVersion||0))throw new Error('최신 서버 상태를 확인할 수 없습니다. 다시 시도해 주세요.');
 return result;
}
export async function reviewOfflineSharedConflicts(app){
 const account=String(app?.state?.userId||'');if(!account)return false;
 const context=captureSyncContext(app);
 const fresh=await freshState(app,context),server=fresh.shared;
 const gamepadPending=readPendingLocalSharedSettings(account),layoutPending=readPendingBridgedControlLayout(account);
 const gamepadConflicts=gamepadPending?reconcileOfflineGamepadBindings(gamepadPending.base,gamepadPending.gamepadBindings,server.viewerPrefs?.gamepadBindings).conflicts:[];
 const layoutConflicts=layoutPending?reconcileOfflineControlLayout(layoutPending,server.controlLayout).conflicts:[];
 if(!gamepadConflicts.length&&!layoutConflicts.length)return false;
 const choices={},gLabels=new Map(gamepadConflictLabels({conflicts:gamepadConflicts}).map(v=>[v.key,v.label]));
 for(const [type,keys] of [['gamepad',gamepadConflicts],['layout',layoutConflicts]]){
  for(const key of keys){if(!context.isCurrent())return false;
   const selected=await showChoiceDialog({title:'로컬 설정 충돌 해결',
    message:`${type==='gamepad'?'게임패드':'버튼 배치'} · ${type==='gamepad'?gLabels.get(key):descriptions[key]||key}\n서버와 로컬에서 모두 변경됐습니다. 어느 값을 적용할까요?`,
    choices:[{value:'local',label:'로컬 변경 사용',primary:true},{value:'server',label:'서버 설정 유지'}],cancelLabel:'나중에 결정'});
   if(!selected||!context.isCurrent())return false;choices[`${type}/${key}`]=selected;
  }
 }
 // A server write may happen while the user is considering a choice.
 const verified=await freshState(app,context);
 if(verified.sharedVersion!==fresh.sharedVersion)throw new Error('선택 중 서버 설정이 변경됐습니다. 다시 검토해 주세요.');
 const sameGamepad=readPendingLocalSharedSettings(account),sameLayout=readPendingBridgedControlLayout(account);
 if(!eq(gamepadPending,sameGamepad)||!eq(layoutPending,sameLayout))throw new Error('선택 중 로컬 설정이 변경됐습니다. 다시 검토해 주세요.');
 let count=0;
 if(gamepadPending && gamepadConflicts.length){
  const decision=resolveOfflineGamepadDecisions(gamepadPending.base,gamepadPending.gamepadBindings,verified.shared.viewerPrefs?.gamepadBindings,
   Object.fromEntries(gamepadConflicts.map(key=>[key,choices[`gamepad/${key}`]])));
  if(decision.unresolved.length)throw new Error('일부 버튼 매핑이 겹칩니다. 관련 단축키를 확인해 주세요.');
  const old=sharedGamepadBindings(verified.shared.viewerPrefs?.gamepadBindings);
  if(!eq(old,decision.bindings)){
   const saved=recordPendingViewerPrefs({gamepadBindings:decision.bindings},{basePrefs:verified.shared.viewerPrefs||{}});
   if(saved.storage!=='local')throw new Error('게임패드 설정을 영구 저장하지 못했습니다.');
   app.state.prefs.gamepadBindings=decision.bindings;
   app.state.prefs.gamepad=applySharedGamepadBindings(app.state.prefs.gamepad,decision.bindings);
  }
  if(!clearPendingLocalSharedSettings(account,gamepadPending.gamepadBindings))throw new Error('로컬 게임패드 기록이 변경되어 다시 검토해야 합니다.');
  count+=gamepadConflicts.length;
 }
 if(layoutPending && layoutConflicts.length){
  const decision=resolveOfflineLayoutDecisions(layoutPending,verified.shared.controlLayout,
    Object.fromEntries(layoutConflicts.map(key=>[key,choices[`layout/${key}`]])));
  if(decision.unresolved.length)throw new Error('배치 변경사항이 충돌하여 병합할 수 없습니다.');
  if(countLayoutPatch(decision.patch) && !app.controlLayout?.stageOfflineResolution?.(decision.patch))throw new Error('배치 변경사항을 저장할 수 없습니다. 서재를 다시 열어 주세요.');
  if(!clearPendingBridgedControlLayout(account,layoutPending.patch))throw new Error('로컬 배치 기록이 변경되어 다시 검토해야 합니다.');
  count+=layoutConflicts.length;
 }
 toast(app,'success','로컬 설정 충돌 처리',`${count}건을 선택한 기준에 따라 처리했습니다. 서버 저장 상태는 설정 동기화에서 확인하세요.`);
 try{globalThis.dispatchEvent?.(new Event('txt-reader:preference-sync-pending'));}catch{}
 return true;
}
