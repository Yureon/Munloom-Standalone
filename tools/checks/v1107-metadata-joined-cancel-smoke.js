'use strict';
const assert = require('node:assert/strict');
const {createMetadataProviderCollectionCoordinator} = require('../../server/services/metadata-provider-collection-coordinator');
const tick = () => new Promise(resolve => setImmediate(resolve));
async function run(cancelled) {
  let release, calls = 0;
  const response = new Promise(resolve => { release = resolve; });
  const provider = {id:'fixture', name:'Fixture', adapter:{requestProfile:'html'}};
  const coordinator = createMetadataProviderCollectionCoordinator({
    store:{}, coverService:{}, transport:{fetchProvider:() => {calls++; return response;}},
    effectiveProviderSettings:() => ({}), getEnabledProvider:() => provider
  });
  const abort = new AbortController(), context = {signal:abort.signal};
  const request = {url:'https://fixture.invalid/book'};
  const first = coordinator.providerFetch(provider, request, 'detail', context);
  const joined = coordinator.providerFetch(provider, request, 'detail', context);
  const results = Promise.allSettled([first, joined]);
  await tick();
  if (cancelled) abort.abort();
  release({body:'fixture response'});
  const settled = await results;
  assert.equal(calls, 1, 'same-context pending requests must share transport');
  if (cancelled) {
    assert(settled.every(row => row.status === 'rejected' && row.reason.name === 'AbortError'),
      'every waiter must reject cancellation; got '+settled.map(row => row.status).join(','));
    await assert.rejects(coordinator.providerFetch(provider,request,'detail',context), {name:'AbortError'});
  } else {
    assert(settled.every(row => row.status === 'fulfilled'));
    assert.equal((await coordinator.providerFetch(provider,request,'detail',context)).body, 'fixture response');
    assert.equal(calls,1,'successful response should remain reusable');
  }
  return settled.map(row => row.status);
}
(async () => {
  const normal=await run(false), cancelled=await run(true);
  console.log(JSON.stringify({pass:'v1107-metadata-joined-cancel', normal, cancelled, sharedTransport:true}));
})().catch(error => {console.error(error);process.exitCode=1;});
