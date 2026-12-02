'use strict';
const os = require('node:os');
const { performance } = require('node:perf_hooks');
const v8 = require('node:v8');
const PASS = 'v1179-resource-scheduler-pass';
const noop = () => {};
const LATENCY_BOUNDS=[5,10,20,40,80,160,320,640,1280,2560,5120,10240];
const KINDS = ['fingerprint','signature','metadata','thumbnail','maintenance','disk-prune','library-refresh','content-warmup','reader-prefetch','reader','shelf'];
function createResourceScheduler(options = {}) {
  const enabled = options.enabled !== false;
  const maxBackground = Math.max(1, Math.min(8, Math.floor(Number(options.maxBackground) || Math.max(1, Math.min(2, os.availableParallelism() - 1)))));
  const now = options.now || (() => performance.now());
  const sample = options.sample || (() => ({availableBytes:process.availableMemory?.(),heapUsed:process.memoryUsage().heapUsed,heapLimit:v8.getHeapStatistics().heap_size_limit}));
  const eventLoop = options.eventLoop || (() => performance.eventLoopUtilization());
  const counters = Object.fromEntries(KINDS.map(k => [k,{active:0,started:0,finished:0,deferred:0}]));
  const latency=Object.fromEntries(['shelf','initialContent','pageContent','searchContent','prefetchContent'].map(kind=>[kind,{counts:Array(LATENCY_BOUNDS.length+1).fill(0),samples:0,overlap:0,withBackground:Array(LATENCY_BOUNDS.length+1).fill(0)}]));
  let background = 0, foreground = 0, peakBackground = 0, lastSampleAt = now(), lastLoop = eventLoop(), pressure = {}, lastReason = '';
  let activity = () => false, activityAt = -Infinity, activityBusy = false;
  function observe(fn) { activity = typeof fn === 'function' ? fn : () => false; activityAt=-Infinity; }
  function observedBusy() {
    const at=now();
    if(at-activityAt>=100){
      activityAt=at;
      try {activityBusy=!!activity();} catch {activityBusy=true;}
    }
    return activityBusy;
  }
  function samplePressure() {
    const at = now();
    if (at - lastSampleAt >= 1000 || !Object.hasOwn(pressure,'heapRatio')) {
      const nextLoop = eventLoop();
      const active = nextLoop.active - lastLoop.active, idle = nextLoop.idle - lastLoop.idle;
      const utilization = active >= 0 && idle >= 0 && active + idle > 0 ? active / (active + idle) : 0;
      const values = sample();
      pressure = {eventLoopUtilization:utilization,availableBytes:Number.isFinite(values.availableBytes)?values.availableBytes:null,heapRatio:values.heapLimit>0?values.heapUsed/values.heapLimit:0};
      lastSampleAt=at;lastLoop=nextLoop;
    }
    return pressure;
  }
  function reason(allowForeground = false) {
    if (!enabled) return '';
    const p=samplePressure();
    if ((p.availableBytes !== null && p.availableBytes < 128*1024*1024) || p.heapRatio >= .85) return 'memory-pressure';
    if (p.eventLoopUtilization >= .85) return 'event-loop-pressure';
    if (!allowForeground && (foreground > 0 || observedBusy())) return 'foreground-active';
    return '';
  }
  function lease(kind, isBackground) {
    if (!enabled) return noop;
    const c=counters[kind]; if(!c)throw Error('unknown resource class');
    c.active++;c.started++;
    if(isBackground){background++;peakBackground=Math.max(peakBackground,background);}else foreground++;
    let done=false;
    return () => {if(done)return;done=true;c.active--;c.finished++;if(isBackground)background--;else foreground--;};
  }
  function tryAcquire(kind, {allowForeground=false} = {}) {
    if(!enabled)return noop;
    const c=counters[kind];if(!c)throw Error('unknown resource class');
    const blocked=background>=maxBackground?'background-capacity':reason(allowForeground);
    if(blocked){c.deferred++;lastReason=blocked;return null;}
    return lease(kind,true);
  }
  function track(kind) {return lease(kind,false);}
  function middleware(req,res,next) {
    // Mounted after authentication; do not count health checks, standalone cover URLs or static files.
    if(!enabled)return next();
    const pathname=String(req.path||'');
    if(!/^\/api\/novels(?:\/|$)/.test(pathname)||!['GET','HEAD','POST'].includes(req.method))return next();
    const kind=/^\/api\/novels(?:\/shelf(?:\/|$)|\/tree$|$)/.test(pathname)?'shelf':'reader';
    // Both canonical content endpoints: episode content has no /content suffix.
    const content=kind==='reader' && /^\/api\/novels\/[^/]+\/(?:content|episodes\/[^/]+)\/?$/.test(pathname);
    const search=content && /^(1|true)$/i.test(String(req.get?.('X-Search-Scan')||req.headers?.['x-search-scan']||req.query?.searchScan||'').trim());
    const speculative=content && req.method==='GET' && !search && (req.get?.('X-Reader-Prefetch')||req.headers?.['x-reader-prefetch'])==='1';
    const measured=kind==='shelf' ? latency.shelf : content
      ? latency[search?'searchContent':speculative?'prefetchContent':Number(req.query?.chunk||1)===1?'initialContent':'pageContent'] : null;
    const started=measured ? now() : 0;
    const overlap=background>0;
    // Speculative reads consume the shared background budget, never a foreground
    // lease. Reject rather than queue when pressure or direct reading is present.
    const release=speculative?tryAcquire('reader-prefetch'):track(kind);
    if(!release){
      res.setHeader('Cache-Control','no-store');
      return res.status(503).json({error:'reader_prefetch_deferred'});
    }
    const done=()=>{
      res.removeListener('finish',done);res.removeListener('close',done);release();
      if(!measured || !res.writableFinished || res.statusCode>=400)return;
      const elapsed=Math.max(0,now()-started);
      const bucket=LATENCY_BOUNDS.findIndex(bound=>elapsed<=bound);
      const index=bucket<0?LATENCY_BOUNDS.length:bucket;
      measured.counts[index]++;
      measured.samples++;
      if(overlap){measured.overlap++;measured.withBackground[index]++;}
    };
    res.once('finish',done);res.once('close',done);
    try {return next();} catch(error){done();throw error;}
  }
  function percentile(counts,samples) {
    if(!samples)return {upperMs:null,overMaximumMs:false};
    let seen=0;
    const p95=counts.findIndex(count=>(seen+=count)>=Math.ceil(samples*.95));
    return {upperMs:LATENCY_BOUNDS[p95]??null,overMaximumMs:p95===LATENCY_BOUNDS.length};
  }
  function latencyStatus() {
    return Object.fromEntries(Object.entries(latency).map(([kind,{counts,samples,overlap,withBackground}])=>
      [kind,{samples,p95:percentile(counts,samples),backgroundAtStart:overlap,
        backgroundP95:percentile(withBackground,overlap),
        idleP95:percentile(counts.map((count,i)=>count-withBackground[i]),samples-overlap)}]));
  }
  return {enabled,observe,tryAcquire,track,middleware,foregroundBusy:()=>!!reason(),getStatus:()=>({pass:PASS,enabled,maxBackground,background,foreground,peakBackground,lastReason,pressure:{...pressure},requestLatency:latencyStatus(),classes:Object.fromEntries(KINDS.map(k=>[k,{...counters[k]}]))})};
}
module.exports={createResourceScheduler,RESOURCE_SCHEDULER_PASS:PASS};
