#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'public/scripts/service-worker-register.js'),'utf8');
const next=JSON.parse(fs.readFileSync(path.join(root,'public/version.json'),'utf8')).buildId;
const old='rebuild-v1123';
assert.notEqual(old,next);
assert.match(source,/function ensureTargetWorkerRegistration\(registration\)/);
assert.match(source,/ensureTargetWorkerRegistration\(registration\)\.then/);
assert.doesNotMatch(source,/설치할 새 버전을 찾지 못했습니다\. 페이지를 새로고침한 뒤 다시 확인하십시오\./);
async function scenario(pending) {
  const registrations=[];
  const controller={scriptURL:`https://reader.test/sw-${old}.js`,state:'activated',postMessage(){}};
  const doc={currentScript:{src:`https://reader.test/service-worker-register.js?v=${old}`,dataset:{updateUi:'silent'}},body:{dataset:{},append(){}},
    documentElement:{dataset:{},removeAttribute(){}},readyState:'complete',visibilityState:'visible',
    addEventListener(){},removeEventListener(){},getElementById(){return null},querySelector(){return null},querySelectorAll(){return []},dispatchEvent(){},createElement(){return {style:{},isConnected:true,append(){},setAttribute(){},remove(){}}}};
  const registrationFor=(build)=>({active:build===old?controller:null,installing:build===next?{scriptURL:`https://reader.test/sw-${next}.js`,state:'installed'}:null,
    waiting:null,update:async()=>null,addEventListener(){}});
  const navigator={onLine:true,serviceWorker:{controller,addEventListener(){},removeEventListener(){},register:async (url,opts)=>{
    assert.equal(opts.scope,'/');registrations.push(url);return registrationFor(url.match(/(rebuild-v\d+)/)[1]);
  }}};
  const timers=[];
  const fakeTimeout=(fn)=>{timers.push(fn);return timers.length};
  const auth={activeBuild:old,pendingBuild:pending?next:'',packageBuild:next,allowed:true,ok:true,reason:'ok',updateAvailable:!!pending};
  const location={href:`https://reader.test/metadata.html`,pathname:'/metadata.html',hostname:'reader.test',protocol:'https:',reload(){},replace(){}};
  const sandbox={console,Math,Date,Set,URL,Promise,JSON,AbortController,document:doc,navigator,location,
    window:{addEventListener(){},removeEventListener(){},setTimeout:fakeTimeout,clearTimeout(){}},
    setTimeout:fakeTimeout,clearTimeout(){},
    sessionStorage:{getItem(){return null},setItem(){},removeItem(){}},
    fetch:async()=>({ok:true,status:200,text:async()=>JSON.stringify(auth)}),
    CustomEvent:class {},globalThis:null};
  sandbox.globalThis=sandbox;
  vm.runInNewContext(source,sandbox,{filename:'service-worker-register.js'});
  for(let i=0;i<75;i++)await Promise.resolve();
  return registrations;
}
(async()=>{
  const pending=await scenario(true);
  assert.deepEqual(pending,[`/sw-${old}.js`,`/sw-${next}.js`],'the pending worker must be explicitly registered, not just the old page worker');
  const noPending=await scenario(false);
  assert.deepEqual(noPending,[`/sw-${old}.js`],'normal startup must not add duplicate registrations');
  console.log(JSON.stringify({pass:'v1124-update-worker-registration-smoke-pass',pendingWorkerInstalled:true,noUpdateUnchanged:true}));
})().catch(e=>{console.error(e);process.exitCode=1});
