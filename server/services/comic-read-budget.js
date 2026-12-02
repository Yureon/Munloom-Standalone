'use strict';
function createComicReadBudget({maxActive=4,maxBytes=96*1024**2,maxQueued=32,maxWaitMs=15000,maxBypass=3,reserveAfterMs=1000}={}){
  let active=0,bytes=0,peakActive=0,peakBytes=0,rejected=0;
  const queue=[];
  const busy=()=>Object.assign(Error('CBZ read budget busy'),{code:'ILLUSTRATED_BUNDLE_INVALID',status:503,statusCode:503});
  function pump(){
    while(queue.length&&active<maxActive){
      const head=queue[0];let index=0;
      if(bytes+head.weight>maxBytes){
        if(head.bypassed>=maxBypass||Date.now()-head.enqueuedAt>=reserveAfterMs)break;
        index=queue.findIndex(job=>bytes+job.weight<=maxBytes);
        if(index<0)break;
        for(let i=0;i<index;i++)queue[i].bypassed++;
      }
      const [job]=queue.splice(index,1);job.signal?.removeEventListener('abort',job.abort);clearTimeout(job.timer);active++;bytes+=job.weight;peakActive=Math.max(peakActive,active);peakBytes=Math.max(peakBytes,bytes);
      // Release only when actual read/CRC work settles, not when a caller stops waiting.
      Promise.resolve().then(job.task).then(job.resolve,job.reject).finally(()=>{active--;bytes-=job.weight;pump();});
    }
  }
  function run(weight,task,{signal}={}){
    if(signal?.aborted)return Promise.reject(signal.reason||Object.assign(Error('Aborted'),{name:'AbortError'}));
    if(!Number.isSafeInteger(weight)||weight<1||weight>maxBytes||queue.length>=maxQueued){rejected++;return Promise.reject(busy());}
    return new Promise((resolve,reject)=>{
      const job={weight,task,resolve,reject,signal,abort:null,timer:null,bypassed:0,enqueuedAt:Date.now()};
      const remove=error=>{const index=queue.indexOf(job);if(index<0)return;queue.splice(index,1);clearTimeout(job.timer);signal?.removeEventListener('abort',job.abort);reject(error);pump();};
      job.abort=()=>remove(signal.reason||Object.assign(Error('Aborted'),{name:'AbortError'}));
      signal?.addEventListener('abort',job.abort,{once:true});queue.push(job);pump();
      if(queue.includes(job))job.timer=setTimeout(()=>{rejected++;remove(busy());},maxWaitMs);
    });
  }
  return {run,diagnostics:()=>({active,bytes,queued:queue.length,peakActive,peakBytes,rejected,maxActive,maxBytes,maxQueued,maxWaitMs})};
}
// Hold the admission slot until the actual response flush/close. Do not
// release on disconnect while an archive read is still running. A cancelled
// queued request never enters the service. Plain response fixture objects
// are supported without manufacturing a finish event.
function createComicResponseLimiter(){
  const gate=createComicReadBudget({maxActive:4,maxBytes:96*1024**2,maxQueued:32});
  async function run(res,work){
    if(res.destroyed||res.writableEnded)return;
    if(typeof res.once!=='function'||typeof res.removeListener!=='function')return gate.run(24*1024**2,work);
    const controller=new AbortController();let ended=false,settle;
    const done=new Promise(resolve=>settle=resolve);
    const finish=()=>{if(ended)return;ended=true;controller.abort();settle();};
    res.once('finish',finish);res.once('close',finish);
    if(res.destroyed||res.writableFinished)finish();
    try{
      return await gate.run(24*1024**2,async()=>{
        if(ended)return;
        const result=await work();
        if(!ended&&res.headersSent)await done;
        return result;
      },{signal:controller.signal});
    }catch(error){if(!ended)throw error;}
    finally{res.removeListener('finish',finish);res.removeListener('close',finish);}
  }
  return {run,diagnostics:gate.diagnostics};
}
module.exports={createComicReadBudget,createComicResponseLimiter};
