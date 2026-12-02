'use strict';
// Run inside the qualified container using stdin. Do not require QA tools in
// the production image. Only fixed diagnostic fields are printed.
const fs=require('node:fs'),path=require('node:path');
const hash=/^[a-f0-9]{64}$/,rev=/^[a-f0-9]{12}$/,build=/^rebuild-v\d+$/;
function identity(root){
 const r=JSON.parse(fs.readFileSync(path.join(root,'frontend-build-receipt.json'),'utf8'));
 const assetRevision=JSON.parse(fs.readFileSync(path.join(root,'public/metadata-assets.json'),'utf8')).assetRevision;
 if(r.schema!==1||!build.test(r.build)||!hash.test(r.sourceId)||!hash.test(r.publicDigest)||!rev.test(assetRevision))throw Error('invalid package identity');
 return {build:r.build,sourceId:r.sourceId,publicDigest:r.publicDigest,assetRevision};
}
async function probe(expected,{root='/app',url='http://127.0.0.1:3000/healthz',timeoutMs=5000}={}){
 const result=(code,reason,details={})=>({code,reason,...details});
 let actual;try{actual=identity(root);}catch{return result(42,'package-identity-unreadable');}
 if(Object.keys(actual).some(k=>actual[k]!==expected[k]))return result(42,'package-identity-mismatch',{actual,expected});
 try{
  const r=await fetch(url,{signal:AbortSignal.timeout(timeoutMs),redirect:'error'});
  if(!r.ok)return result(1,'http-status',{status:r.status});
  let j;try{j=await r.json();}catch{return result(1,'invalid-health-json');}
  if(j?.ok!==true||j.restarting===true)return result(1,'service-not-ready');
  const safeBuild=x=>typeof x==='string'&&build.test(x)?x:'';
  const activeBuild=safeBuild(j.activeBuild),pendingBuild=safeBuild(j.pendingBuild),activeAssetRevision=typeof j.activeAssetRevision==='string'&&rev.test(j.activeAssetRevision)?j.activeAssetRevision:'';
  const details={packageBuild:safeBuild(j.packageBuild),activeBuild,pendingBuild,activeAssetRevision,packageAssetRevision:actual.assetRevision};
  if(j.packageBuild!==expected.build)return result(42,'runtime-build-mismatch',details);
  if(activeBuild===expected.build&&activeAssetRevision!==expected.assetRevision)return result(1,'same-build-active-revision-mismatch',details);
  if(activeBuild!==expected.build&&(!activeBuild||pendingBuild!==expected.build))return result(1,'unexpected-active-release',details);
  return result(0,activeBuild===expected.build?'ready':'ready-pending-activation',details);
 }catch(e){const c=e?.cause?.code||e?.name||'UNKNOWN';return result(1,'transport-error',{error:/^[A-Za-z0-9_]+$/.test(c)?c:'UNKNOWN'});}
}
module.exports={identity,probe};
if(require.main===module||process.argv[1]==='-'){
 const args=process.argv.slice(2);if(args[0]==='--identity'){try{console.log(JSON.stringify(identity(args[1]||'.')));}catch{console.error('Invalid qualified package identity');process.exitCode=42;}}
 else {let expected;try{expected=JSON.parse(args[0]);}catch{console.error('Invalid expected identity');process.exitCode=42;}
 if(expected)probe(expected).then(r=>{console.log(JSON.stringify(r));process.exitCode=r.code;}).catch(()=>{console.error('Unexpected probe failure');process.exitCode=1;});}
}
