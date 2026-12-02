// Coalesce device-library notifications without doing IDB/DOM work in a
// hidden or back/forward-cached document. No polling is needed to resume.
export function createLocalForegroundRefresh(run,{document:doc=globalThis.document,window:win=globalThis.window,onError=()=>{},delayMs=100,isEligible=()=>true}={}){
 let dirty=false,catalogDirty=false,timer=0,running=null,paused=false,disposed=false,lifecycle=0;
 const active=()=>!disposed&&!paused&&!doc.hidden&&isEligible();
 const clear=()=>{win.clearTimeout(timer);timer=0;};
 async function drain(){
  if(running||!active()||!dirty)return running;
  clear();
  let deferred=false;
  running=Promise.resolve().then(async()=>{
   while(dirty&&active()){
    const catalog=catalogDirty;dirty=false;catalogDirty=false;
    // Resuming a document cannot make its pre-hide request current again.
    const generation=lifecycle,current=()=>active()&&generation===lifecycle;
    try{
     const completed=await run(catalog,current);
     if(completed===false||!current()){dirty=true;catalogDirty||=catalog;deferred=true;break;}
    }catch(error){dirty=true;catalogDirty||=catalog;if(current())onError(error);else deferred=true;break;}
   }
  }).finally(()=>{running=null;if(deferred&&dirty&&active())void request(false);});
  return running;
 }
 function resume(immediate=false){
  if(!dirty||!active())return;
  if(running)return running;
  if(immediate)return drain();
  if(!timer)timer=win.setTimeout(()=>{timer=0;void drain();},delayMs);
 }
 function request(catalog=true,{immediate=false}={}){
  if(disposed)return Promise.resolve();dirty=true;catalogDirty||=catalog;
  return resume(immediate)||Promise.resolve();
 }
 const visibility=()=>{if(doc.hidden){lifecycle++;clear();}else void request();};
 const hide=()=>{paused=true;lifecycle++;clear();};
 const show=event=>{if(paused||event.persisted){paused=false;void request();}};
 doc.addEventListener('visibilitychange',visibility);win.addEventListener('pagehide',hide);win.addEventListener('pageshow',show);
 return{request,resume,dispose(){if(disposed)return;disposed=true;lifecycle++;clear();doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',hide);win.removeEventListener('pageshow',show);},isActive:active};
}
