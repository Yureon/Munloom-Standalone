'use strict';
const {performance}=require('node:perf_hooks');
function scanBudget(){
  let items=0,started=performance.now();
  return function(){
    if(++items%32!==0||performance.now()-started<8)return;
    // Skipped records do not reach the buffered writer. Yield to pending
    // reader requests without creating a promise for every scanned record.
    return new Promise(resolve=>setImmediate(()=>{started=performance.now();resolve();}));
  };
}
module.exports={scanBudget};
