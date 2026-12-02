#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const src = fs.readFileSync(path.join(root, 'public/scripts/service-worker-register.js'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
const build = JSON.parse(fs.readFileSync(path.join(root, 'public/version.json'), 'utf8')).buildId;
assert.match(sw, /await precacheStaticAssets\(cache, PRECACHE_URLS, 3\);/);
assert.doesNotMatch(sw, /await prepareLocalApp\(\)\.catch\(\(\)=>null\)/, 'offline app download must not block SW install');
assert.match(sw, /automaticLocalAppPreparationStarted/);

function createHarness({activeBuild=build, acceptSkipWaiting=true}={}) {
  const timers=[];
  const listenerSets={};
  const logs={register:[], skip:[],created:[],urls:[],unregister:0, storage:new Map(), fail:[]};
  const parent={insertBefore(element){ logs.created.push(element); }};
  const deferred={src:`https://reader.test/asset-revisions/123456789abc/scripts/rebuild/library-page.mjs?v=${build}`,parentNode:parent,nextSibling:null};
  const preloads=[{rel:'x-deferred-modulepreload'}];
  const registration={waiting:null,installing:null,addEventListener(){},update:async()=>null,unregister:async()=>{logs.unregister+=1;return true;}};
  const listeners=(type)=>listenerSets[type]||(listenerSets[type]=new Set());
  const fire=(type,arg)=>{for(const cb of [...listeners(type)])cb(arg||{});};
  const swClient={
    controller:{scriptURL:'https://reader.test/sw-rebuild-v1120.js',postMessage(message){logs.skip.push(message);}},
    register:async(url)=>{logs.register.push(url);return registration;},
    addEventListener(type,cb){listeners(type).add(cb);},
    removeEventListener(type,cb){listeners(type).delete(cb);},
    getRegistration:async()=>registration
  };
  const installedWorker={state:'installed',scriptURL:`https://reader.test/sw-${build}.js`,postMessage(message){
    logs.skip.push(message);
    if(message.type==='TXT_READER_SKIP_WAITING'&&acceptSkipWaiting){
      swClient.controller={scriptURL:`https://reader.test/sw-${build}.js`,postMessage(msg){logs.skip.push(msg);}};
      fire('controllerchange');
      fire('message',{source:swClient.controller,data:{type:'TXT_READER_CLIENT_BUILD_ACCEPTED',build,revision:'123456789abc'}});
    }
  }};
  const document={
    currentScript:{src:`https://reader.test/service-worker-register.js?v=${build}`,dataset:{}},
    readyState:'complete',documentElement:{dataset:{},removeAttribute(){}},body:{dataset:{},append(){}},
    querySelector(sel){return sel==='script[data-library-entry-module]'?deferred:sel==='meta[name="txt-reader-entry-revision"]'?{content:'123456789abc'}:null;},
    querySelectorAll(sel){return sel==='link[data-library-deferred-preload]'?preloads:[];},
    getElementById(){return null;},
    createElement(tag){return{tag,type:'',src:'',dataset:{},style:{},append(){},remove(){},focus(){},setAttribute(){},addEventListener(){}};},
    addEventListener(){},dispatchEvent(){}
  };
  const set=(cb,delay)=>{const entry={cb,delay,cleared:false};timers.push(entry);return entry;};
  const clear=(entry)=>{if(entry)entry.cleared=true;};
  const sandbox={console,URL,Date,Promise,Math,Set,AbortController,DOMException,CustomEvent:function(){},document,
    navigator:{serviceWorker:swClient,onLine:true},
    location:{protocol:'https:',hostname:'reader.test',pathname:'/library.html',href:'https://reader.test/library.html',replace(url){logs.urls.push(url);},reload(){logs.urls.push('reload');}},
    fetch:async()=>({ok:true,status:200,text:async()=>JSON.stringify({allowed:false,activeBuild,pendingBuild:'',packageBuild:build})}),
    sessionStorage:{getItem(key){return logs.storage.get(key)||null;},setItem(key,value){logs.storage.set(key,value);},removeItem(key){logs.storage.delete(key);}},
    window:{addEventListener(){},removeEventListener(){},setTimeout:set,clearTimeout:clear},setTimeout:set,clearTimeout:clear,globalThis:null};
  sandbox.globalThis=sandbox;
  vm.runInNewContext(src,sandbox,{filename:'service-worker-register.js'});
  sandbox.window.__TXT_READER_LIBRARY_ENTRY_FAILED__=(error)=>logs.fail.push(error?.message||String(error));
  const fireTimer=(delay)=>{const t=timers.find(t=>t.delay===delay&&!t.cleared);assert(t,`expected live ${delay}ms timer`);t.cleared=true;t.cb();};
  return{logs,timers,swClient,registration,installedWorker,fireTimer,fire};
}
async function flush(n=25) {for(let i=0;i<n;i++)await Promise.resolve();}
(async()=>{
  let h=createHarness();
  await flush();
  assert.equal(h.logs.created.length,0,'old worker must not run the entry');
  h.registration.waiting=h.installedWorker;
  h.fireTimer(6000);
  await flush(100);
  assert.equal(h.logs.created.length,1,'stalled worker should activate and launch the entry');
  assert.equal(h.logs.unregister,0,'normal recovery must not unregister');
  assert.equal(h.logs.urls.length,0,'normal worker promotion must not navigate');
  assert(h.logs.skip.some(msg=>msg.type==='TXT_READER_SKIP_WAITING'),'waiting worker must be asked to activate');

  h=createHarness({acceptSkipWaiting:false});
  await flush();
  h.registration.waiting=h.installedWorker;
  h.fireTimer(6000);
  await flush(80);
  h.fireTimer(7500);
  await flush(80);
  assert.equal(h.logs.unregister,1,'stuck controller may be repaired by a single unregister');
  assert.equal(h.logs.urls.length,1,'stuck controller triggers one navigation');
  assert.equal(h.logs.storage.get('txt-reader.library-worker-recovery-v1122'),build,'repair must have a per-build guard');

  h=createHarness({activeBuild:'rebuild-v1120'});
  await flush();
  h.fireTimer(6000);
  await flush(60);
  assert.equal(h.logs.unregister,0,'must never reset worker without active release verification');
  assert.equal(h.logs.urls.length,0,'mismatched server release must not trigger reload');
  console.log(JSON.stringify({pass:'v1122-library-worker-recovery-smoke-pass', delayedWorkerActivation:true, oneTimeRecovery:true, activeReleaseGuard:true}));
})().catch(err=>{console.error(err);process.exitCode=1;});
