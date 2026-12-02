'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{spawnSync}=require('node:child_process');
const {identity,probe}=require('../update-health-probe');
(async()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'munloom-health-'));let server;
try{
 const expected={build:'rebuild-v1222',sourceId:'a'.repeat(64),publicDigest:'b'.repeat(64),assetRevision:'c'.repeat(12)};
 fs.mkdirSync(path.join(root,'public'));fs.writeFileSync(path.join(root,'frontend-build-receipt.json'),JSON.stringify({schema:1,...expected}));fs.writeFileSync(path.join(root,'public/metadata-assets.json'),JSON.stringify({assetRevision:expected.assetRevision}));assert.deepEqual(identity(root),expected);
 const body={ok:true,packageBuild:expected.build,activeBuild:expected.build,activeAssetRevision:expected.assetRevision,pendingBuild:'',restarting:false};let response=body,status=200,requests=0,stall=false;
 server=http.createServer((req,res)=>{requests++;if(stall)return;res.statusCode=status;res.end(typeof response==='string'?response:JSON.stringify(response));});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port+'/healthz';const check=(e=expected)=>probe(e,{root,url,timeoutMs:500});
 assert.equal((await check()).reason,'ready');assert.equal((await check({...expected,sourceId:'d'.repeat(64)})).code,42);assert.equal(requests,1);
 response={...body,packageBuild:'rebuild-v1221'};assert.equal((await check()).reason,'runtime-build-mismatch');
 response={...body,activeAssetRevision:'d'.repeat(12)};assert.equal((await check()).reason,'same-build-active-revision-mismatch');
 response={...body,activeBuild:'rebuild-v1221',pendingBuild:expected.build};assert.equal((await check()).reason,'ready-pending-activation');
 response={...body,activeBuild:'rebuild-v1221'};assert.equal((await check()).reason,'unexpected-active-release');
 response={...body,restarting:true};assert.equal((await check()).reason,'service-not-ready');status=503;assert.equal((await check()).reason,'http-status');status=200;response='secret invalid body';const invalid=await check();assert.equal(invalid.reason,'invalid-health-json');assert(!JSON.stringify(invalid).includes('secret'));
 stall=true;assert.equal((await check()).reason,'transport-error');stall=false;
 const stdin=spawnSync(process.execPath,['-','invalid-json'],{input:fs.readFileSync(path.join(__dirname,'../update-health-probe.js')),encoding:'utf8'});assert.equal(stdin.status,42,'stdin must actually execute probe');
 console.log(JSON.stringify({pass:'v1222-update-health-probe',realHttp:true,receiptIdentity:true,revisionMismatch:true,pendingActivation:true,transportTimeout:true,privateOutput:true,stdinExecution:true}));
 }finally{server?.closeAllConnections();await new Promise(resolve=>server?server.close(resolve):resolve());fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
