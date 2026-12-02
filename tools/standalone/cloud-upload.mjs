// Shared upload engine. Durable callers must supply an authenticated session
// and the exact original wire body; the engine itself stores nothing.
// A lost final response remains ambiguous: the split caller verifies the named
// remote object before retrying; the single-file caller reports the failure.
import {readBoundedBlob} from './remote-crypto.mjs';
const CHUNK=10*1024**2, MAX_RECOVERIES=3;
const transient=e=>e instanceof TypeError||[408,500,502,503,504].includes(e?.status);
const error=status=>Object.assign(Error(`Cloud upload HTTP ${status}`),{status});
const close=async r=>{await r.body?.cancel().catch(()=>{});};
async function json(r,signal){return JSON.parse(await (await readBoundedBlob(r,1024**2,signal)).text());}
function googleOffset(r){const range=r.headers.get('range');if(range===null)return null;const m=/^bytes=0-(\d+)$/.exec(range);return m?Number(m[1])+1:NaN;}
function oneOffset(result){const ranges=result?.nextExpectedRanges;if(!Array.isArray(ranges)||ranges.length!==1||typeof ranges[0]!=='string')return NaN;const m=/^(\d+)-$/.exec(ranges[0]);return m?Number(m[1]):NaN;}
export async function uploadCloudSession({provider,upload,body,auth,request,signal,resume=false}){
 const google=provider==='google';if(!google&&provider!=='onedrive'||!(body instanceof Blob)||body.size<=0)throw Error('Invalid cloud upload session');
 const headers=google?{...auth,'Content-Type':'application/octet-stream'}:{'Content-Type':'application/octet-stream'};
 const alignment=google?256*1024:320*1024;
 let offset=0,recoveries=0;
 const advance=(next,end)=>{if(!Number.isSafeInteger(next)||next<offset||next>end||next>=body.size||next%alignment!==0)throw Error('Unexpected cloud upload range');if(next===offset&&++recoveries>MAX_RECOVERIES)throw Error('Cloud upload made no progress');offset=next;};
 // Probe before any replay, including after a browser restart. Unknown
 // or expired sessions fail closed; the named remote object is verified by
 // the caller independently before any saved session is used.
 async function query(allowComplete,initialResume=false){
  let probe;
  for(;;){
   try{probe=await request(upload,google?{method:'PUT',headers:{...auth,'Content-Range':`bytes */${body.size}`},body:new Blob([])}:{method:'GET'},signal);signal?.throwIfAborted();
    if([408,500,502,503,504].includes(probe.status)){const status=probe.status;await close(probe);throw error(status);}break;
   }catch(e){signal?.throwIfAborted();if(!transient(e)||++recoveries>MAX_RECOVERIES)throw e;}
  }
  signal?.throwIfAborted();if(google&&allowComplete&&[200,201].includes(probe.status))return {result:await json(probe,signal)};
  if(probe.status!==(google?308:200)){const status=probe.status;await close(probe);const failure=error(status);if(initialResume&&[404,410].includes(status))failure.sessionUnavailable=true;throw failure;}
  const next=google?googleOffset(probe):oneOffset(await json(probe,signal));if(google)await close(probe);
  // A missing Range could be a CORS-filtered header rather than zero bytes.
  // Fail closed instead of blindly replaying previously committed bytes.
  if(next===null)throw Error('Google upload Range header unavailable');return {next};
 }
 if(resume){const checked=await query(true,true);if(checked.result)return checked;const next=checked.next;if(!Number.isSafeInteger(next)||next<0||next>=body.size||next%alignment!==0)throw Error('Unexpected cloud upload range');offset=next;}
 while(offset<body.size){signal?.throwIfAborted();const end=Math.min(offset+CHUNK,body.size),last=end===body.size;let r;
  try{r=await request(upload,{method:'PUT',headers:{...headers,'Content-Range':`bytes ${offset}-${end-1}/${body.size}`},body:body.slice(offset,end)},signal);signal?.throwIfAborted();
   if([409,412].includes(r.status)){await close(r);return {conflict:true};}
   if([200,201].includes(r.status)&&last)return {result:await json(r,signal)};
   if(r.status===(google?308:202)){const next=google?googleOffset(r):oneOffset(await json(r,signal));if(google)await close(r);if(next===null)throw Error('Google upload Range header unavailable');advance(next,end);continue;}
   const status=r.status;await close(r);throw error(status);
  }catch(e){signal?.throwIfAborted();if(last&&offset===0||!(transient(e)||!google&&e?.status===416)||++recoveries>MAX_RECOVERIES)throw e;}
  const checked=await query(last);if(checked.result)return checked;advance(checked.next,end);
 }
 throw Error('Incomplete cloud upload');
}
