// Loaded with settings; the server operation continues if this observer is disposed.
import {pollForegroundStatus} from '../../core/foreground-poll.mjs';
import {getStorageScopeRevision} from '../../core/storage.mjs';
const bindings=new WeakMap();
export function bindLibraryRefreshControls(app,onDeferred,{isCurrent=()=>true}={}) {
  const refreshCard=document.getElementById('settings-library-refresh-card'),refreshButton=document.getElementById('settings-library-refresh-btn'),refreshStatus=document.getElementById('settings-library-refresh-status');
  if(!refreshButton||bindings.has(refreshButton))return;
  let disposed=false,pending=null,restart=null;
  const active=()=>!disposed&&isCurrent();
  const captureContext=()=>{const state=app.state,api=app.api;return()=>app.state===state&&app.api===api;};
  void import('../../../server-restart-client.mjs').then(({bindServerRestartButton})=>{
    if(!active())return;
    restart=bindServerRestartButton({button:document.getElementById('settings-server-restart-btn'),status:document.getElementById('settings-server-restart-status'),card:document.getElementById('settings-server-restart-card'),get:(...args)=>app.api.get(...args),post:(...args)=>app.api.post(...args),isCurrent:active,captureContext});
    if(restart){onDeferred(document,'server-restart-permission','txt-reader:user-access-updated',restart);onDeferred(document,'server-restart-settings','txt-reader:library-settings-opened',restart);}
  }).catch(()=>{});
  const syncRefreshPermission=()=>{
    if(!active())return;
    if(pending&&!pending.isCurrent()){pending.controller.abort();pending=null;refreshButton.disabled=false;}
    if(refreshCard)refreshCard.hidden=!app.state?.userAccessSnapshot?.subAdminCapabilities?.includes('libraryRefresh');
    refreshButton.disabled=!!pending;
  };
  syncRefreshPermission();onDeferred(document,'library-refresh-permission','txt-reader:user-access-updated',syncRefreshPermission);
  onDeferred(refreshButton,'library-refresh-click','click',()=>{
    if(!active())return Promise.resolve();
    if(pending?.isCurrent())return pending.promise;
    pending?.controller.abort();
    const state=app.state,api=app.api,library=app.library,scope=getStorageScopeRevision(),controller=new AbortController();
    const task={controller,isCurrent:()=>active()&&!controller.signal.aborted&&app.state===state&&app.api===api&&app.library===library&&scope===getStorageScopeRevision()};pending=task;
    refreshButton.disabled=true;if(refreshStatus)refreshStatus.textContent='서버의 라이브러리를 다시 검사하는 중…';
    task.promise=(async()=>{
      try {
        await api.post('/api/library/refresh',{}, {signal:controller.signal});if(!task.isCurrent())return;
        const status=await pollForegroundStatus({signal:controller.signal,
          readStatus:options=>{if(!task.isCurrent())throw new DOMException('Library refresh observer cancelled','AbortError');return api.get('/api/library/refresh/status',options);},
          onStatus:status=>{if(task.isCurrent()&&refreshStatus&&status.pending)refreshStatus.textContent=status.phase==='preparing'?'파일 검사 완료 · 서재 카드 목록을 준비하고 저장하는 중…':'서버의 라이브러리를 다시 검사하는 중…';}
        });
        if(!task.isCurrent())return;
        if(status?.pending){if(refreshStatus)refreshStatus.textContent='서버에서 갱신을 계속 진행하고 있습니다. 갱신 버튼을 누르면 진행 상태를 다시 확인할 수 있습니다.';return;}
        if(status?.error)throw Error(status.error);
        await library?.load?.({source:'operator-library-refresh',resetScroll:false});
        if(task.isCurrent()&&refreshStatus)refreshStatus.textContent=`갱신 완료 · ${Number(status?.count||0).toLocaleString()}개 작품`;
      }catch(error){if(task.isCurrent()&&refreshStatus)refreshStatus.textContent=`갱신 실패: ${error.message||error}`;}
      finally{if(pending===task){pending=null;if(active())refreshButton.disabled=false;}}
    })();return task.promise;
  });
  const dispose=()=>{if(disposed)return;disposed=true;pending?.controller.abort();pending=null;restart?.dispose?.();if(bindings.get(refreshButton)===dispose)bindings.delete(refreshButton);};
  bindings.set(refreshButton,dispose);return dispose;
}
