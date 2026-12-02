// Bounded, demand-driven frame sampling after an explicit reader open.
// These are animation-frame callback intervals, not compositor paint metrics.
export function sampleReaderOpenFrames(win,{valid,hasContent,startedAt,now=()=>performance.now(),sampleCount=8}={}){
 const timing={firstFrameOpportunityMs:null,frameIntervalMs:null,samples:0,maxFrameGapMs:null,slowFrameGaps:null,estimatedFrameIntervalMs:null};
 if(!win?.requestAnimationFrame||!valid())return timing;
 const gaps=[];let previous=null,attempts=0;
 function frame(timestamp){
  if(!valid()||++attempts>sampleCount+3)return;
  if(!hasContent()){previous=null;win.requestAnimationFrame(frame);return;}
  if(previous!==null){
   const gap=timestamp-previous;
   if(!Number.isFinite(gap)||gap<=0||gap>1000)return;
   gaps.push(gap);
   if(gaps.length===1){timing.firstFrameOpportunityMs=Math.round(now()-startedAt);timing.frameIntervalMs=Math.round(gap);}
   timing.samples=gaps.length;timing.maxFrameGapMs=Math.round(Math.max(...gaps));
   if(gaps.length>=4){
    const sorted=gaps.slice().sort((a,b)=>a-b),baseline=sorted[Math.floor((sorted.length-1)/4)];
    timing.estimatedFrameIntervalMs=Math.round(baseline*10)/10;
    timing.slowFrameGaps=gaps.filter(value=>value>baseline*1.75).length;
   }
  }
  previous=timestamp;
  if(gaps.length<sampleCount)win.requestAnimationFrame(frame);
 }
 win.requestAnimationFrame(frame);return timing;
}
// A late font stylesheet can temporarily make exact measurement impossible.
// Wait only on explicit navigation and only while the current intent is valid.
export async function waitForReaderMeasurementFonts(doc,{signal,valid=()=>true,timeoutMs=450}={}){
 if(signal?.aborted||!valid())return false;
 if(doc?.fonts?.status!=='loading')return true;
 const win=doc.defaultView||globalThis;
 return new Promise(resolve=>{
  let timer,settled=false;
  const finish=()=>{if(settled)return;settled=true;win.clearTimeout(timer);signal?.removeEventListener('abort',finish);resolve(!signal?.aborted&&valid()&&doc.fonts.status!=='loading');};
  timer=win.setTimeout(finish,timeoutMs);signal?.addEventListener('abort',finish,{once:true});
  Promise.resolve(doc.fonts.ready).then(finish,finish);
  if(signal?.aborted)finish();
 });
}
