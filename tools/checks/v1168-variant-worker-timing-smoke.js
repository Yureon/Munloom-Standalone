'use strict';
const assert=require('node:assert/strict');
const {createLibraryVariantPresentationWorkerPool}=require('../../server/services/library-variant-presentation-worker-pool');
(async()=>{
  const pool=createLibraryVariantPresentationWorkerPool({maxWorkers:1,maxPending:3});
  try{
    const payload={library:[{id:'one',title:'테스트',singlePath:'test.txt'}],fingerprints:[],preferences:{}};
    await Promise.all([pool.run(payload),pool.run(payload)]);
    const status=pool.getStatus(),m=status.metrics;
    assert.equal(m.started,2);assert.equal(m.completed,2);assert.equal(m.executionSamples,2);
    for(const key of ['queueWaitMsTotal','queueWaitMsMax','executionMsTotal','executionMsMax','dispatchMsTotal','dispatchMsMax'])assert(Number.isFinite(m[key])&&m[key]>=0,key);
    assert(m.queueWaitMsTotal>=m.queueWaitMsMax);assert(m.executionMsTotal>=m.executionMsMax);assert(m.dispatchMsTotal>=m.dispatchMsMax);assert(m.queueWaitMsMax>0);
    console.log(JSON.stringify({pass:'v1168-variant-worker-timing',metrics:m}));
  }finally{await pool.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
