// A single optional warmup, paused while hidden and cancelled on teardown.
export function scheduleForegroundIdle(task,{window:win=globalThis.window,document:doc=globalThis.document,isCurrent=()=>true}={}){
 let handle=0,idle=false,disposed=false,paused=false,generation=0;
 const cancel=()=>{generation++;if(handle){if(idle)win.cancelIdleCallback?.(handle);else win.clearTimeout(handle);}handle=0;};
 const cleanup=()=>{if(disposed)return;disposed=true;cancel();doc.removeEventListener('visibilitychange',schedule);win.removeEventListener('pagehide',hide);win.removeEventListener('pageshow',show);};
 function schedule(){
  cancel();if(disposed||paused||doc.hidden)return;if(!isCurrent()){cleanup();return;}
  const token=generation,run=()=>{if(token!==generation||disposed)return;handle=0;if(paused||doc.hidden)return;if(!isCurrent()){cleanup();return;}cleanup();void Promise.resolve().then(()=>{if(isCurrent()&&!doc.hidden)return task();}).catch(()=>{});};
  idle=typeof win.requestIdleCallback==='function';handle=idle?win.requestIdleCallback(run,{timeout:5000}):win.setTimeout(run,2500);
 }
 function hide(event){if(!event.persisted)cleanup();else{paused=true;cancel();}}
 function show(){paused=false;schedule();}
 doc.addEventListener('visibilitychange',schedule);win.addEventListener('pagehide',hide);win.addEventListener('pageshow',show);schedule();return cleanup;
}
