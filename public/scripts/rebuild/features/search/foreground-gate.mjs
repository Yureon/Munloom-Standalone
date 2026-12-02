// Park an active search without a polling timer. Keep completed work so returning
// to the page resumes the same run instead of downloading and matching it again.
export function createSearchForegroundGate({signal, validate, initialPaused=false,
  document:doc=globalThis.document, window:win=globalThis.window}={}) {
  let pagePaused=initialPaused,disposed=false;
  const pending=new Set();
  const aborted=()=>new DOMException('검색 취소','AbortError');
  const active=()=>!pagePaused&&!doc?.hidden&&doc?.visibilityState!=='hidden';
  const check=()=>{if(disposed||signal?.aborted)throw aborted();validate?.();};
  const wake=()=>{
    if(!active())return;
    for(const waiter of pending){
      pending.delete(waiter);
      try{check();waiter.resolve();}catch(error){waiter.reject(error);}
    }
  };
  const leave=()=>{pagePaused=true;};
  const resume=()=>{pagePaused=false;wake();};
  const listeners=[[doc,'visibilitychange',wake],[win,'pagehide',leave],[win,'pageshow',resume],[signal,'abort',dispose]];
  function dispose(){
    if(disposed)return;
    disposed=true;
    for(const [target,type,fn] of listeners)target?.removeEventListener?.(type,fn);
    for(const waiter of pending)waiter.reject(aborted());
    pending.clear();
  }
  for(const [target,type,fn] of listeners)target?.addEventListener?.(type,fn);
  if(signal?.aborted)dispose();
  return {
    wait(){
      try{check();}catch(error){return Promise.reject(error);}
      if(active())return Promise.resolve();
      return new Promise((resolve,reject)=>pending.add({resolve,reject}));
    },
    dispose,
  };
}
