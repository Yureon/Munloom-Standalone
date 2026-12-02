import {showConfirmDialog} from './rebuild/features/ui/dialog-prompts.mjs';
import {pollForegroundStatus} from './rebuild/core/foreground-poll.mjs';
import {getStorageScopeRevision} from './rebuild/core/storage.mjs';
const bindings=new WeakMap();
export function bindServerRestartButton({button,status,card=null,get,post,isCurrent=()=>true,captureContext=()=>()=>true}) {
  if(!button || !status)return;
  if(bindings.has(button))return bindings.get(button);
  let disposed=false,busy=false,snapshot=null,snapshotContext=null,cooldownTimer=0,pending=null,restarting=null;
  const tokens=new Set();
  const token=()=>{
    const scope=getStorageScopeRevision(),context=captureContext(),controller=new AbortController();
    const task={controller,signal:controller.signal,isCurrent:()=>!disposed&&isCurrent()&&!controller.signal.aborted&&scope===getStorageScopeRevision()&&context()};
    tokens.add(task);return task;
  };
  const assertCurrent=task=>{if(!task.isCurrent())throw new DOMException('Restart UI operation cancelled','AbortError');};
  const read=async(task,signal)=>{
    assertCurrent(task);
    const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,8000);
    task.signal.addEventListener('abort',abort,{once:true});signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)abort();
    try{return await get('/api/system/restart/status',{signal:controller.signal,timeoutMs:8000});}
    finally{clearTimeout(timer);task.signal.removeEventListener('abort',abort);signal?.removeEventListener('abort',abort);}
  };
  const scheduleCooldown=task=>{
    clearTimeout(cooldownTimer);cooldownTimer=0;
    if(task.isCurrent()&&snapshot?.cooldownSeconds>0&&!globalThis.document?.hidden)cooldownTimer=setTimeout(()=>{
      cooldownTimer=0;if(task.isCurrent()&&button.isConnected&&!globalThis.document?.hidden)void refresh();
    },snapshot.cooldownSeconds*1000+500);
  };
  const refresh=()=>{
    if(disposed||!isCurrent())return Promise.resolve();
    if(busy){if(restarting?.isCurrent())return Promise.resolve();restarting?.controller.abort();busy=false;}
    if(pending?.isCurrent())return pending.promise;
    pending?.controller.abort();
    if(!snapshotContext?.isCurrent()){snapshot=null;button.disabled=true;}
    const task=token();pending=task;
    task.promise=(async()=>{
      try {
        const next=await read(task);assertCurrent(task);snapshot=next;snapshotContext=task;
        if(card)card.hidden=false;scheduleCooldown(task);
        button.disabled=!snapshot.supported||snapshot.pending||snapshot.cooldownSeconds>0;
        status.textContent=snapshot.pending?'재시작 준비 중입니다.':snapshot.cooldownSeconds>0?`다시 재시작하려면 ${snapshot.cooldownSeconds}초 기다려 주세요.`:snapshot.message||'현재 서버를 재시작합니다. 모든 사용자의 연결이 잠시 끊깁니다.';
      }catch(error){if(task.isCurrent()){button.disabled=true;if(card&&[401,403].includes(Number(error.status)))card.hidden=true;else status.textContent='재시작 상태를 불러오지 못했습니다. 설정을 다시 열어 주세요.';}}
      finally{tokens.delete(task);if(pending===task)pending=null;}
    })();return task.promise;
  };
  const click=async()=>{
    if(disposed||!isCurrent()||busy||!snapshot?.supported||snapshot.pending||snapshot.cooldownSeconds>0||!snapshotContext?.isCurrent())return;
    const task=token();restarting=task;busy=true;button.disabled=true;
    try {
      if(!await showConfirmDialog({title:'서버 재시작',message:'모든 사용자의 연결이 잠시 끊깁니다. 저장을 마친 뒤 서버를 재시작할까요?',confirmLabel:'재시작',danger:true,returnFocus:button,signal:task.signal}))return;
      assertCurrent(task);status.textContent='재시작을 요청하는 중…';const previous=snapshot.instanceId;
      try{await post('/api/system/restart',{confirm:'RESTART',instanceId:previous},{timeoutMs:10000,signal:task.signal});}
      catch(error){if(Number(error.status)>=400&&Number(error.status)<500)throw error;}
      assertCurrent(task);status.textContent='서버가 다시 연결될 때까지 기다리는 중…';const end=Date.now()+90000;
      const result=await pollForegroundStatus({signal:task.signal,intervalMs:1500,initialDelayMs:1500,maxPolls:60,
        readStatus:async({signal})=>{
          assertCurrent(task);if(Date.now()>=end)return{pending:false,expired:true};
          try{const next=await read(task,signal);assertCurrent(task);return next.instanceId!==previous?{pending:false,next}:{pending:true};}
          catch(error){if(!task.isCurrent()||signal.aborted||[401,403].includes(Number(error.status)))throw error;return{pending:true};}
        }
      });
      assertCurrent(task);
      if(result?.next){snapshot=result.next;snapshotContext=task;status.textContent='서버 재시작이 완료되었습니다.';scheduleCooldown(task);}
      else status.textContent='아직 재연결을 확인하지 못했습니다. 잠시 후 상태를 다시 확인해 주세요.';
    }catch(error){if(task.isCurrent())status.textContent=`재시작 요청 실패: ${error.message||error}`;}
    finally{tokens.delete(task);if(restarting===task){restarting=null;busy=false;if(task.isCurrent())button.disabled=!snapshot?.supported||snapshot.pending||Number(snapshot.cooldownSeconds)>0;}}
  };
  const visible=()=>{if(!globalThis.document?.hidden)void refresh();};
  button.addEventListener('click',click);
  globalThis.document?.addEventListener?.('visibilitychange',visible);
  refresh.dispose=()=>{
    if(disposed)return;disposed=true;clearTimeout(cooldownTimer);cooldownTimer=0;
    tokens.forEach(task=>task.controller.abort());tokens.clear();
    button.removeEventListener('click',click);globalThis.document?.removeEventListener?.('visibilitychange',visible);
    if(bindings.get(button)===refresh)bindings.delete(button);
  };
  bindings.set(button,refresh);void refresh();return refresh;
}
