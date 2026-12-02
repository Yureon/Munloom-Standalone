'use strict';
const {fork}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
const RSS_LIMIT=256*1024*1024, RSS_SAMPLE_MS=50;
// Best-effort resident memory sampling, not a hard allocation quota.
async function readRss(pid){if(!Number.isInteger(pid)||pid<=0)return null;const text=await fs.promises.readFile(`/proc/${pid}/status`,'utf8');const m=/^VmRSS:\s+(\d+)\s+kB$/m.exec(text);return m?Number(m[1])*1024:null;}
const MAX_INPUT=24*1024*1024, IDLE_MS=5000, MAX_JOBS=32, RSS_RECYCLE=192*1024*1024;
function enabled(){return process.env.IMAGE_NATIVE_ENGINE==='sharp';}
function createNativeImageEngine({workerPath=path.join(__dirname,'native-image-worker.js'),idleMs=IDLE_MS, forkWorker=fork,rssLimit=RSS_LIMIT,sampleMs=RSS_SAMPLE_MS,readWorkerRss=readRss}={}){
  let child=null,retiring=null,job=null,idle=null,seq=0,jobs=0,disabledUntil=0,stopped=false;
  const stats={starts:0,completed:0,unsupported:0,busy:0,failed:0,timeout:0,retired:0,memoryAborts:0,rssSamples:0,rssSampleErrors:0,peakWorkerRss:0,lastWorkerRss:0,lastFailure:null};
  function observe(rss){if(Number.isFinite(rss)&&rss>0){stats.lastWorkerRss=rss;stats.peakWorkerRss=Math.max(stats.peakWorkerRss,rss);}}
  function sample(c,current){if(c!==child||job!==current)return;current.sampleTimer=setTimeout(async()=>{
    if(c!==child||job!==current)return;
    try{const rss=await readWorkerRss(c.pid);if(c!==child||job!==current)return;if(Number.isFinite(rss)&&rss>0){stats.rssSamples++;observe(rss);if(rss>rssLimit){finish(c,null,"memory");return;}}}
    catch{if(c!==child||job!==current)return;stats.rssSampleErrors++;}
    sample(c,current);
  },sampleMs);current.sampleTimer.unref?.();}
  function retire(c=child){if(!c||c!==child)return;clearTimeout(idle);idle=null;child=null;retiring=c;stats.retired++;try{c.kill('SIGKILL');}catch{}if(c.exitCode!=null||c.signalCode!=null)retiring=null;}
  function finish(c,result,reason){if(c!==child||!job)return;const current=job;job=null;clearTimeout(current.timer);clearTimeout(current.sampleTimer);if(reason==='timeout')stats.timeout++;else if(reason==='memory')stats.memoryAborts++;else if(reason==='failure')stats.failed++;else if(result)stats.completed++;else stats.unsupported++;
    if(reason){stats.lastFailure=reason;disabledUntil=Date.now()+30000;retire(c);}current.resolve(result);
  }
  function start(){const c=forkWorker(workerPath,[],{stdio:['ignore','ignore','ignore','ipc'],serialization:'advanced',execArgv:[],env:{...process.env,UV_THREADPOOL_SIZE:'1',MALLOC_ARENA_MAX:'2'}});child=c;jobs=0;stats.starts++;
    c.on('message',message=>{if(c!==child||!job||message?.id!==job.id)return;observe(message.rss);if(message.rss>rssLimit){finish(c,null,"memory");return;}const result=Buffer.isBuffer(message.data)&&message.data.length<=job.maxOutputBytes?message.data:null;finish(c,result);jobs++;
      if(jobs>=MAX_JOBS||!Number.isFinite(message.rss)||message.rss>RSS_RECYCLE)retire(c);else{idle=setTimeout(()=>retire(c),idleMs);idle.unref?.();}
    });
    const fail=()=>{if(c!==child)return;if(job)finish(c,null,'failure');else retire(c);};c.once('error',fail);c.once('disconnect',fail);const exited=()=>{fail();if(retiring===c)retiring=null;};c.once('exit',exited);c.once('close',exited);return c;
  }
  function available(){return !stopped&&enabled()&&Date.now()>=disabledUntil&&!job&&!retiring;}
  function render(request,timeoutMs){if(stopped||!enabled()||Date.now()<disabledUntil||!Buffer.isBuffer(request?.data)||!request.data.length||request.data.length>MAX_INPUT||!Number.isFinite(timeoutMs)||timeoutMs<250||!Number.isInteger(request.maxOutputBytes)||request.maxOutputBytes<1||request.maxOutputBytes>MAX_INPUT)return Promise.resolve(null);if(job||retiring){stats.busy++;return Promise.resolve(null);}clearTimeout(idle);idle=null;
    return new Promise(resolve=>{let c;try{c=child||start();}catch{stats.failed++;stats.lastFailure="failure";disabledUntil=Date.now()+30000;resolve(null);return;}const id=++seq;job={id,resolve,maxOutputBytes:request.maxOutputBytes,timer:setTimeout(()=>finish(c,null,'timeout'),timeoutMs),sampleTimer:null};
      if(process.platform==='linux')sample(c,job);
      try{c.send({...request,id},error=>{if(error&&job?.id===id)finish(c,null,'failure');});}catch{finish(c,null,'failure');}
    });
  }
  function stop(){stopped=true;if(job)finish(child,null,'failure');retire();}
  return {render,stop,available,getStatus:()=>({...stats,active:!!job,running:!!child,retiring:!!retiring,rssLimitBytes:rssLimit,rssRecycleBytes:RSS_RECYCLE,rssSampling:process.platform==='linux',rssSampleMs:sampleMs,enabled:enabled(),backoff:Date.now()<disabledUntil})};
}
const engine=createNativeImageEngine();
// Read only through the caller's already-validated open handle, never reopen a path.
async function readBounded(handle,limit=12*1024*1024){const stat=await handle.stat();if(!stat.isFile()||stat.size<=0||stat.size>limit)return null;const data=Buffer.allocUnsafe(stat.size);let offset=0;while(offset<data.length){const {bytesRead}=await handle.read(data,offset,data.length-offset,offset);if(!bytesRead)return null;offset+=bytesRead;}return data;}
// Restrict illustration transcoding to simple RGB/RGBA PNGs. Color profiles,
// gamma, EXIF, palettes, animation and other chunks retain the original engine.
function simpleDisplayPng(data){if(data.length<33||data[24]!==8||![2,6].includes(data[25]))return false;for(let p=8,count=0;p+12<=data.length&&count<4096;count++){const end=p+12+data.readUInt32BE(p);if(end>data.length)return false;const type=data.toString('ascii',p+4,p+8);if(!['IHDR','IDAT','IEND','sRGB','pHYs'].includes(type))return false;if(type==='IEND')return end===data.length;p=end;}return false;}
module.exports={enabled,engine,createNativeImageEngine,readBounded,simpleDisplayPng};
