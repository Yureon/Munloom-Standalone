#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const { createMetadataBrowserResponseCache } = require('../../server/services/metadata-provider-request-cache');
const { createMetadataProviderCollectionCoordinator } = require('../../server/services/metadata-provider-collection-coordinator');
function deferred() { let resolve, reject; const promise = new Promise((res, rej) => { resolve=res; reject=rej; }); return { promise, resolve, reject }; }
function fixture(fetchProvider) {
  const provider = { id:'p', name:'P', browserProfileSupported:true, adapter:{ requestProfile:'html' } };
  const coordinator = createMetadataProviderCollectionCoordinator({
    store:{}, transport:{fetchProvider}, coverService:{},
    playwrightService:{ canFetch:()=>true, fetchProvider },
    effectiveProviderSettings:()=>({requestIntervalMs:1}),
    getEnabledProvider:()=>provider
  });
  return { provider, coordinator };
}
(async () => {
  const slow = deferred(); const calls = new Map();
  const cache = createMetadataBrowserResponseCache({ fetchProvider: async (_, url) => {
    calls.set(url,(calls.get(url)||0)+1);
    return url.endsWith('/slow') ? slow.promise : {body:url,rendered:false};
  }});
  const provider={id:'p'},ctx={},opts={method:'GET',profile:'html'};
  const first=cache(provider,'https://example.test/slow',opts,ctx);
  await new Promise(resolve => setImmediate(resolve));
  for (let i=0;i<65;i++) await cache(provider,`https://example.test/fast/${i}`,opts,ctx);
  const joined=cache(provider,'https://example.test/slow',opts,ctx);
  await new Promise(resolve => setImmediate(resolve));
  // An older slow in-flight request MUST survive eviction of settled responses.
  assert.equal(calls.get('https://example.test/slow'),1,'slow in-flight request was evicted and duplicate external request started');
  slow.resolve({body:'slow',rendered:false});
  assert.equal((await first).body,'slow');assert.equal((await joined).body,'slow');

  let transportCalls=0;
  const f=fixture(async (_, url) => ({body:`body-${++transportCalls}-${url}`,finalUrl:url,rendered:true}));
  const sameCtx={};
  await f.coordinator.providerFetch(f.provider,{url:'https://example.test/one',renderRequired:true},'request',sameCtx);
  await f.coordinator.providerFetch(f.provider,{url:'https://example.test/one',renderRequired:true,preferBrowserProfile:true},'request',sameCtx);
  assert.equal(transportCalls,2,'profile-preferred browser request must not reuse public-mode response');

  const coordinatorSlow=deferred(), coordinatorCalls=new Map();
  const race=fixture(async(_,url)=>{
    coordinatorCalls.set(url,(coordinatorCalls.get(url)||0)+1);
    return url.endsWith('/hold') ? coordinatorSlow.promise : {body:url,finalUrl:url};
  });
  const context={};
  const held=race.coordinator.providerFetch(race.provider,{url:'https://example.test/hold'},'request',context);
  await new Promise(resolve=>setImmediate(resolve));
  for(let i=0;i<65;i++)await race.coordinator.providerFetch(race.provider,{url:`https://example.test/f/${i}`},'request',context);
  const joinedHeld=race.coordinator.providerFetch(race.provider,{url:'https://example.test/hold'},'request',context);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(coordinatorCalls.get('https://example.test/hold'),1,'provider cache evicted a pending request');
  coordinatorSlow.resolve({body:'hold',finalUrl:'https://example.test/hold'});
  assert.equal((await held).body,'hold');assert.equal((await joinedHeld).body,'hold');

  let fetches=0;
  const limited=fixture(async(_,url)=>{fetches++;return {body:url,finalUrl:url};});
  const manyCtx={};
  for(let i=0;i<80;i++)await limited.coordinator.providerFetch(limited.provider,{url:`https://example.test/id/${i}`},'request',manyCtx);
  await limited.coordinator.providerFetch(limited.provider,{url:'https://example.test/id/0'},'request',manyCtx);
  assert.equal(fetches,81,'completed provider response cache must have a bounded retention policy');
  console.log(JSON.stringify({pass:'v1098-metadata-cache-races-pass',cases:4}));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
