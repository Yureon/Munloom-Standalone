#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'public/scripts/service-worker-register.js'),'utf8');
const worker=fs.readFileSync(path.join(root,'public/sw.js'),'utf8');
const build=JSON.parse(fs.readFileSync(path.join(root,'public/version.json'),'utf8')).buildId;
assert.match(worker,/data.type === 'TXT_READER_CLIENT_BOOT_COMPLETE'/);
assert.doesNotMatch(worker,/Promise\.allSettled\(\[persistClientBuildStates\(\), prepareLocalApp\(\)\]\)/);
assert.match(source,/offlinePrecacheTimer = window\.setTimeout/);
assert.match(source,/TXT_READER_CLIENT_BOOT_COMPLETE/);
assert.match(source,/Promise\.all\(\[authorizeSystemUpdate\(false\), registrationTask\]\)/);
function harness(storage=new Map()) {
  const urls=[],messages=[],timers=[],swEvents={};
  const on=(name,fn)=>{swEvents[name]??=[];swEvents[name].push(fn)};
  const el=()=>({style:{},dataset:{},classList:{toggle(){}},isConnected:true,append(){},setAttribute(){},addEventListener(){},focus(){},remove(){}});
  const body=el();
  const doc={currentScript:{src:`https://reader.test/service-worker-register.js?v=${build}`,dataset:{}},readyState:'complete',body,
    documentElement:{dataset:{},removeAttribute(){}},querySelector(){return null},querySelectorAll(){return []},getElementById(){return null},createElement:el,addEventListener(){},removeEventListener(){},dispatchEvent(){},visibilityState:'visible'};
  const current={scriptURL:`https://reader.test/sw-${build}.js`,postMessage(message){messages.push(message)}};
  const registration={waiting:null,update:async()=>null,addEventListener(){}};
  const sw={controller:current,register:async()=>registration,addEventListener:on,removeEventListener(){}};
  const setTimeoutMock=(fn,ms)=>{let t={fn,ms,cancel:false};timers.push(t);return t};
  const clearTimeoutMock=t=>{if(t)t.cancel=true};
  const location={pathname:'/library.html',href:`https://reader.test/library.html?library_boot_retry=${build}`,protocol:'https:',hostname:'reader.test',replace(url){urls.push(url)},reload(){urls.push('reload')}};
  const sandbox={console,URL,Promise,Date,Math,Set,AbortController,MessageChannel:class {constructor(){this.port1={postMessage(){},close(){}};this.port2={close(){}};}},CustomEvent:function(){},document:doc,navigator:{serviceWorker:sw,onLine:true},
    fetch:async()=>({ok:true,status:200,text:async()=>JSON.stringify({activeBuild:build,pendingBuild:'',allowed:false,packageBuild:build}),json:async()=>({activeBuild:build,pendingBuild:'',allowed:false,packageBuild:build})}),
    location,sessionStorage:{getItem(k){return storage.get(k)||null},setItem(k,v){storage.set(k,v)},removeItem(k){storage.delete(k)}},
    window:{addEventListener(){},removeEventListener(){},setTimeout:setTimeoutMock,clearTimeout:clearTimeoutMock},
    setTimeout:setTimeoutMock,clearTimeout:clearTimeoutMock,globalThis:null};
  sandbox.globalThis=sandbox;
  vm.runInNewContext(source,sandbox,{filename:'service-worker-register.js'});
  return{urls,timers,messages,storage,finishBoot(){sandbox.window.__TXT_READER_LIBRARY_ENTRY_READY__?.()},fireTimer(ms){const timer=timers.find(t=>t.ms===ms&&!t.cancel);assert(timer,`missing timer ${ms}`);timer.cancel=true;timer.fn();},fail(error){sandbox.window.__TXT_READER_LIBRARY_ENTRY_FAILED__(new Error(error||'library entry timed out'))}};
}
async function flush(){for(let i=0;i<40;i++)await Promise.resolve()}
(async()=>{
 const storage=new Map();
 let h=harness(storage);
 h.fail('library entry timed out');
 await flush();
 assert.equal(h.urls.length,1,'iOS standalone failed page should auto-reload one more time');
 assert.equal(storage.get('txt-reader.library-entry-secondary-retry-v1123'),build,'secondary retry must be limited to this build');
 assert.equal(new URL(h.urls[0]).searchParams.get('library_boot_retry'),build);
 assert.equal(new URL(h.urls[0]).searchParams.get('library_secondary_retry'),build,'URL must also bound retries when sessionStorage is blocked');
 h=harness(storage);
 h.fail('library entry timed out');
 await flush();
 assert.equal(h.urls.length,0,'repeated failure must not loop reload');
 h=harness(new Map());
 h.finishBoot();
 assert(!h.messages.some(m=>m.type==='TXT_READER_CLIENT_BOOT_COMPLETE'),'local app cache must not start during initial entry');
 h.fireTimer(8000);
 assert(h.messages.some(m=>m.type==='TXT_READER_CLIENT_BOOT_COMPLETE'&&m.build===build),'completed boot requests the delayed offline preparation');
 console.log(JSON.stringify({pass:'v1123-ios-entry-recovery-smoke-pass',oncePerBuildRetry:true,offlinePrefetchDeferred:true,postBootTrigger:true}));
})().catch(error=>{console.error(error);process.exitCode=1});
