'use strict';
const assert = require('node:assert/strict');
const { createLibraryVariantPresentationAsyncCoordinator } = require('../../server/services/library-variant-presentation-async-coordinator');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes,no) => { resolve=yes; reject=no; });
  return {promise,resolve,reject};
}
function fixture() {
  const source = [{id:'work'}];
  let generation=1;
  let cached=null;
  const starts=[];
  const coordinator=createLibraryVariantPresentationAsyncCoordinator({
    asyncBuilder:{build(_source, rev) {
      const deferredResult=deferred();
      starts.push({ revision:rev.metadataRevision, ...deferredResult });
      return deferredResult.promise;
    },getStatus:()=>({})},
    getCurrentRevisions:()=>({metadataRevision:generation,fingerprintRevision:0,preferenceRevision:0}),
    tryReusable:(_source,rev)=>cached?.metadataRevision===rev.metadataRevision ? cached : null,
    finalize:(_source,_enriched,value,_topology,rev,opts={})=>{
      value.metadataRevision=rev.metadataRevision;
      if(opts.cache!==false)cached=value;
      return value;
    },
    empty:()=>({items:[]})
  });
  return {
    starts,coordinator,source,
    advance:()=>{generation+=1;},
    cached:()=>cached,
    complete:(i)=>{const task=starts[i]; assert(task,'missing async build '+i);
      task.resolve({value:{items:[{id:'work',title:'generation'+task.revision}]},topology:{},enriched:source});}
  };
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
(async () => {
  {
    const f=fixture();
    const older=f.coordinator.get(f.source,{allowStale:true});
    f.advance();
    const newer=f.coordinator.get(f.source,{allowStale:true});
    assert.equal(f.starts.length,2,'new metadata generation must not join old in-flight view');
    f.complete(1);
    assert.equal((await newer).metadataRevision,2,'new request must get generation 2');
    f.complete(0);
    assert.equal((await older).metadataRevision,1,'old caller may receive its stale result');
    assert.equal(f.cached().metadataRevision,2,'late stale build must not overwrite fresh presentation cache');
    assert.equal((await f.coordinator.get(f.source)).metadataRevision,2,'subsequent strict read must reuse current view');
  }
  {
    const f=fixture();
    const old=f.coordinator.get(f.source,{allowStale:true});
    f.advance();
    const strict=f.coordinator.get(f.source);
    assert.equal(f.starts.length,2,'strict request must have a current generation worker');
    f.complete(1); await strict;
    f.complete(0); await old;
    assert.equal(f.cached()?.metadataRevision,2,'stale live work must not corrupt a completed strict cache');
  }
  {
    const f=fixture();
    const first=f.coordinator.get(f.source,{allowStale:true});
    const second=f.coordinator.get(f.source,{allowStale:true});
    assert.equal(f.starts.length,1,'same generation should coalesce');
    f.complete(0);
    const [a,b]=await Promise.all([first,second]);
    assert.strictEqual(a,b,'coalesced promises should share the resulting object');
    assert.equal(f.cached().metadataRevision,1);
  }
  {
    const f=fixture();
    const old=f.coordinator.get(f.source);
    f.advance();
    const fresh=f.coordinator.get(f.source);
    assert.equal(f.starts.length,2,'strict generations must not share a stale pending promise');
    f.complete(1); await fresh;
    f.complete(0); await old;
    assert.equal(f.cached().metadataRevision,2);
  }
  console.log(JSON.stringify({pass:'v1103-presentation-generation-race',separateGenerations:true,preventStaleCacheOverwrite:true,coalesceSameGeneration:true,strictRebase:true}));
})().catch(err=>{console.error(err.stack||err);process.exitCode=1;});
