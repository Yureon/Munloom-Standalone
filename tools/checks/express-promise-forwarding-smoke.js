'use strict';
// Exercise the actual wrapper without claiming Express 5 is installed. The
// observer simulates Express 5's extra promise rejection forwarding.
const assert=require('node:assert/strict'),Module=require('node:module');
const load=Module._load;
let wrap;
try {
 Module._load=function(id,...args){if(id==='express')return {};return load.call(this,id,...args);};
 ({wrapAsyncHandler:wrap}=require('../../server/utils/async-route'));
} finally {Module._load=load;}
(async()=>{
 const expected=new Error('synthetic rejection');
 for(const handler of [async()=>{throw expected;},()=>({then(_resolve,reject){reject(expected);}}),()=>{throw expected;}]){
  const calls=[];const next=err=>calls.push(err);
  const returned=wrap(handler)({}, {}, next);
  if(returned&&typeof returned.then==='function')await returned.catch(next);
  assert.deepEqual(calls,[expected],'one error delivery');
 }
 const calls=[];const value=await wrap(async()=>42)({}, {},e=>calls.push(e));
 assert.equal(value,42);assert.deepEqual(calls,[]);
 assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname,'../../server/app.js'),'utf8'),/app\.set\('query parser', 'extended'\)/);
 console.log('EXPRESS_PROMISE_FORWARDING_PASS (simulated Express5 observer; not a real Express installation)');
})().catch(e=>{console.error(e);process.exitCode=1;});
