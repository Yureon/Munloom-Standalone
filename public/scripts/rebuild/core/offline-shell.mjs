import {REBUILD_VERSION} from './utils.mjs';

function requestLocalAppStatus(worker, prepare, signal) {
  return new Promise((resolve,reject)=>{
    const channel = new MessageChannel();
    let settled=false;
    const finish = (error,value) => {
      if (settled) return;
      settled=true;
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      channel.port1.onmessage=null;
      channel.port1.onmessageerror=null;
      channel.port1.close();
      if (error) {
        channel.port2.close();
        reject(error);
      } else resolve(value);
    };
    const abort = () => finish(signal.reason || new DOMException('Aborted','AbortError'));
    const timer = setTimeout(()=>finish(new Error('오프라인 앱 준비를 완료하지 못했습니다.')),90000);
    signal.addEventListener('abort',abort,{once:true});
    channel.port1.onmessage = event=>finish(null,event.data);
    channel.port1.onmessageerror = () => finish(new Error('오프라인 앱 준비를 완료하지 못했습니다.'));
    try {
      // This is a passive watcher, not an explicit user-requested download.
      worker.postMessage({type:prepare?'TXT_READER_PREPARE_LOCAL_APP':'TXT_READER_LOCAL_APP_STATUS',...(prepare?{automatic:true}:{})},[channel.port2]);
    } catch (error) { finish(error); }
  });
}

export function watchLocalAppStatus(onStatus) {
  const workers = navigator.serviceWorker;
  if (!workers) return () => {};
  let pending=null,lastWorker,lastPrepare,paused=false,disposed=false;
  const cancel = () => { pending?.abort(); pending=null; };
  const refresh = () => {
    if (paused || disposed) return;
    const worker=workers.controller, prepare=navigator.onLine!==false;
    if (document.hidden) {
      // Visibility must be checked before the same-worker shortcut. A hidden
      // watcher releases its port; the worker can pause automatic preparation.
      if(pending || worker!==lastWorker || prepare!==lastPrepare){
        cancel();lastWorker=lastPrepare=undefined;
      }
      return;
    }
    if (worker===lastWorker && prepare===lastPrepare) return;
    cancel();
    lastWorker=worker;
    lastPrepare=prepare;
    if (!worker) return; // controllerchange starts the first request.
    const request=new AbortController();
    pending=request;
    const current=()=>!paused&&!disposed&&!document.hidden&&pending===request&&workers.controller===worker&&(navigator.onLine!==false)===prepare;
    const report=value=>{
      if(!current())return;
      // Let the next foreground or connectivity event retry an incomplete check.
      if(value?.ready!==true)lastWorker=undefined;
      onStatus(value);
    };
    void requestLocalAppStatus(worker,prepare,request.signal)
      .then(report,()=>report({ready:false}))
      .finally(()=>{if(pending===request)pending=null;});
  };
  const leave = () => {
    paused=true;
    if (pending) { cancel();lastWorker=undefined; }
  };
  const resume = () => { paused=false;refresh(); };
  const listeners=[
    [workers,'controllerchange',refresh],[window,'online',refresh],[window,'offline',refresh],
    [document,'visibilitychange',refresh],[window,'pagehide',leave],[window,'pageshow',resume]
  ];
  for (const [target,event,handler] of listeners) target.addEventListener(event,handler);
  refresh();
  return () => {
    disposed=true;
    cancel();
    for (const [target,event,handler] of listeners) target.removeEventListener(event,handler);
  };
}

export async function prepareOfflineShell(signal) {
  if (!globalThis.navigator?.serviceWorker?.controller) throw new Error('오프라인 화면 준비를 위해 온라인에서 페이지를 새로 연 뒤 다시 시도해 주세요.');
  const resources=[...new Set([
    ...performance.getEntriesByType('resource').map(row=>row.name),
    ...Array.from(document.querySelectorAll('script[src],link[rel="stylesheet"]')).map(node=>node.src||node.href),
    `/styles/deferred/reader-illustration-viewer.css?v=${REBUILD_VERSION}`
  ])].filter(value=>{try{return new URL(value,location.origin).origin===location.origin;}catch{return false;}});
  const channel=new MessageChannel(),worker=navigator.serviceWorker.controller;
  const requestId=globalThis.crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    let settled=false;
    const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);channel.port1.close();if(error){channel.port2.close();try{worker?.postMessage({type:'TXT_READER_CANCEL_OFFLINE',requestId});}catch{}}error?reject(error):resolve(result);};
    const abort=()=>finish(signal.reason||new DOMException('Aborted','AbortError'));
    const timer=setTimeout(()=>finish(new Error('오프라인 화면 저장이 지연되었습니다. 다시 시도해 주세요.')),90000);
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted){abort();return;}
    channel.port1.onmessage=event=>event.data?.ok?finish(null,event.data):finish(new Error(event.data?.error||'오프라인 화면 저장에 실패했습니다.'));
    try{worker.postMessage({type:'TXT_READER_PREPARE_OFFLINE',build:REBUILD_VERSION,path:location.pathname,resources,requestId},[channel.port2]);}catch(error){finish(error);}
  });
}
