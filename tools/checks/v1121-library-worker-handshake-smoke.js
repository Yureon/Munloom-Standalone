#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'public/scripts/service-worker-register.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/library.html'),'utf8');
const build=JSON.parse(fs.readFileSync(path.join(root,'public/version.json'),'utf8')).buildId;
assert.match(html,/data-library-entry-module="1"/);
assert.doesNotMatch(html,/rel="modulepreload"/,'eager modulepreload must not reach an old SW');
assert.doesNotMatch(html,/<script[^>]+type="module"[^>]+library-page\.mjs/,'parser must not eagerly load entry');

const revision='aaaabbbbcccc';
function harness({controllerBuild='rebuild-v1120',hasServiceWorker=true}={}){
  const swListeners={},windowListeners={},created=[],messages=[],delayed=[];
  const deferred={src:'https://reader.test/asset-revisions/aaaabbbbcccc/scripts/rebuild/library-page.mjs?v='+build,parentNode:{insertBefore(el){created.push(el);}},nextSibling:null};
  const preloads=[{rel:'x-deferred-modulepreload'},{rel:'x-deferred-modulepreload'}];
  const element = tag => ({tag,type:'',src:'',dataset:{},style:{},setAttribute(){},addEventListener(){},append(){},remove(){},focus(){}});
  const document={currentScript:{src:'https://reader.test/service-worker-register.js?v='+build,dataset:{}},readyState:'complete',documentElement:{dataset:{},removeAttribute(){}},body:{dataset:{},append(){}},querySelector(s){return s==='script[data-library-entry-module]'?deferred:s==='meta[name="txt-reader-entry-revision"]'?{content:revision}:null;},querySelectorAll(s){return s.includes('link[data-library-deferred-preload]')?preloads:[];},getElementById(){return null;},createElement:element,addEventListener(){},dispatchEvent(){}};
  const serviceWorker={controller:{scriptURL:'https://reader.test/sw-'+controllerBuild+'.js',postMessage(m){messages.push(m);}},register:async()=>({waiting:null,addEventListener(){},update:async()=>{}}),addEventListener(type,fn){swListeners[type]=fn;},removeEventListener(){}};
  const sandbox={console,URL,Promise,Date,Math,Set,AbortController,DOMException,sessionStorage:{getItem(){return "closed"},setItem(){},removeItem(){}},CustomEvent:function(){},document,location:{pathname:'/library.html',href:'https://reader.test/library.html',protocol:'https:',hostname:'reader.test',replace(){},reload(){}},navigator:hasServiceWorker?{serviceWorker}:{},fetch:async()=>({ok:true,status:200,text:async()=>JSON.stringify({allowed:false,activeBuild:build,pendingBuild:'',packageBuild:build})}),window:{addEventListener(type,fn){windowListeners[type]=fn;},removeEventListener(){},setTimeout:()=>1,clearTimeout(){}},setTimeout(fn,ms){delayed.push({fn,ms});return delayed.length;},clearTimeout(){},globalThis:null};
  sandbox.globalThis=sandbox;
  vm.runInNewContext(source,sandbox);
  return {created,messages,swListeners,document,serviceWorker,preloads,delayed};
}
(async()=>{
  let h=harness();
  assert.equal(h.created.length,0,'old worker must not start new build ESM');
  assert.equal(h.preloads[0].rel,'x-deferred-modulepreload');
  h.swListeners.message({source:h.serviceWorker.controller,data:{type:'TXT_READER_CLIENT_BUILD_ACCEPTED',build:'rebuild-v1120',revision}});
  assert.equal(h.created.length,0,'old worker ACK ignored');
  h.serviceWorker.controller.scriptURL='https://reader.test/sw-'+build+'.js';
  h.swListeners.controllerchange();
  assert.equal(h.created.length,0,'must wait for current worker READY acceptance');
  assert(h.messages.some(m=>m.type==='TXT_READER_CLIENT_BUILD_READY'&&m.build===build),'current worker receives READY');
  h.swListeners.message({source:{},data:{type:'TXT_READER_CLIENT_BUILD_ACCEPTED',build,revision}});
  assert.equal(h.created.length,0,'non-controller ACK ignored');
  h.swListeners.message({source:h.serviceWorker.controller,data:{type:'TXT_READER_CLIENT_BUILD_ACCEPTED',build,revision}});
  assert.equal(h.created.length,1,'entry starts after matching worker ACK');
  assert.equal(h.created[0].type,'module');
  assert(h.preloads.every(item=>item.rel==='modulepreload'),'preloads switch only at correct time');
  h.swListeners.message({source:h.serviceWorker.controller,data:{type:'TXT_READER_CLIENT_BUILD_ACCEPTED',build,revision}});
  assert.equal(h.created.length,1,'duplicate ACK may not duplicate entry');
  h=harness({controllerBuild:build});
  assert.equal(h.created.length,0,'same-build worker still requires READY handshake');
  h.swListeners.message({source:h.serviceWorker.controller,data:{type:'TXT_READER_CLIENT_BUILD_ACCEPTED',build,revision}});
  assert.equal(h.created.length,1);
  h=harness({hasServiceWorker:false});
  assert.equal(h.created.length,1,'without SW the library still boots');
  console.log(JSON.stringify({pass:'v1121-library-worker-handshake-smoke-pass',staleWorkerGate:true,readyAcceptance:true,preloadGate:true,noWorkerFallback:true}));
})().catch(e=>{console.error(e);process.exitCode=1;});
