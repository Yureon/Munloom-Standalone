#!/usr/bin/env python3
"""Bounded authenticated read-only workload. Called only inside disposable CI.
No credentials, response bodies, URLs containing IDs or session values in reports.
"""
import concurrent.futures as cf
import json, math, subprocess, threading, time, urllib.request
from pathlib import Path


def summary(values):
    s=sorted(values)
    def pct(p): return round(s[max(0,math.ceil(len(s)*p)-1)],3) if s else None
    return {'count':len(s),'p50Ms':pct(.5),'p95Ms':pct(.95),'maxMs':pct(1)}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl): return None


def observe(base, cookie, paths, verify, *, seconds=30, workers=4, sample=None):
    if not (1<=seconds<=1800 and 1<=workers<=8): raise ValueError('invalid workload bounds')
    if base!='http://127.0.0.1:3000': raise ValueError('disposable fixture origin required')
    if not paths or len(paths)>8 or any(not p.startswith('/') or p.startswith('//') for p in paths.values()): raise ValueError('invalid endpoint')
    started=time.monotonic(); deadline=started+seconds; stop=threading.Event(); samples=[]; errors=[]; counts={k:[] for k in paths}; lock=threading.Lock()
    def run(worker):
        op=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
        endpoints=list(paths.items()); i=worker
        while time.monotonic()<deadline and not stop.is_set():
            label,path=endpoints[i%len(endpoints)];i+=1;t=time.monotonic()
            try:
                req=urllib.request.Request(base+path,headers={'Cookie':cookie,'Origin':base,'Accept':'application/json'})
                with op.open(req,timeout=10) as res:
                    if res.status!=200: raise ValueError('unexpected status')
                    data=res.read(8*1024*1024+1)
                    if len(data)>8*1024*1024: raise ValueError('response limit')
                    verify(label,json.loads(data))
                with lock: counts[label].append((time.monotonic()-t)*1000)
            except Exception as exc:
                # Do not expose arbitrary exception strings, response or token.
                with lock: errors.append({'endpoint':label,'type':type(exc).__name__,'status':getattr(exc,'code',None)})
                stop.set()
            stop.wait(.1)
    def measure():
        if sample is None: return
        try: samples.append({'elapsedSeconds':round(time.monotonic()-started,3),**sample()})
        except Exception as exc:
            errors.append({'endpoint':'resource-sample','type':type(exc).__name__});stop.set()
    measure()
    with cf.ThreadPoolExecutor(max_workers=workers) as pool:
        futures=[pool.submit(run,i) for i in range(workers)]
        while not all(f.done() for f in futures):
            if stop.wait(min(5,max(.1,deadline-time.monotonic()))): break
            if time.monotonic()<deadline: measure()
        for f in futures:f.result()
    measure()
    if len(samples)>=2 and samples[0].get('memoryEvents') is not None and samples[-1].get('memoryEvents') is not None:
        def events(s):return dict((k,int(v)) for k,v in (line.split() for line in s.splitlines()))
        first,last=events(samples[0]['memoryEvents']),events(samples[-1]['memoryEvents'])
        for key in ('oom','oom_kill','oom_group_kill'):
            if last.get(key,0)>first.get(key,0):errors.append({'endpoint':'resource-sample','type':'OOM-counter-increased','counter':key})
    return {'fixture':'disposable-real-http-service','requestedSeconds':seconds,'elapsedSeconds':round(time.monotonic()-started,3),'workers':workers,'endpoints':{k:summary(v) for k,v in counts.items()},'resourceSamples':samples,'errors':errors,'pass':not errors and all(counts.values()),'scope':'synthetic single-work read workload, not production load or device power'}


def docker_sample():
    # Read cgroup counters from the exact deployed fixture, not process RSS guesses.
    data=subprocess.check_output(['docker','exec','munloom','node','-e',"const fs=require('fs');const read=n=>{try{return fs.readFileSync('/sys/fs/cgroup/'+n,'utf8').trim()}catch{return null}};console.log(JSON.stringify({memoryCurrent:read('memory.current'),memoryPeak:read('memory.peak'),memoryMax:read('memory.max'),memoryEvents:read('memory.events'),cpuStat:read('cpu.stat')}))"],text=True,timeout=10)
    result=json.loads(data)
    if result['memoryCurrent'] is None: raise RuntimeError('cgroup v2 memory unavailable')
    return result


def write_report(report, target):
    if target:
        p=Path(target);p.parent.mkdir(parents=True,exist_ok=True)
        with p.open('x',encoding='utf-8') as f: json.dump(report,f,indent=2);f.write('\n')
    print(json.dumps(report,separators=(',',':')),flush=True)
