'use strict';
// Run in the exact deployed image, without volumes or network. No credential access.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function verify(root,expected){
 assert.match(expected,/^[a-f0-9]{64}$/);
 const bytes=fs.readFileSync(path.join(root,'package-lock.json'));assert.equal(sha(bytes),expected,'Deployed lock hash mismatch');
 const lock=JSON.parse(bytes),manifest=JSON.parse(fs.readFileSync(path.join(root,'package.json')));
 assert.deepEqual(manifest.dependencies,lock.packages[''].dependencies,'Deployed direct dependencies differ from lock');
 for(const name of Object.keys(manifest.dependencies||{})){
  assert.match(name,/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/);
  const installed=JSON.parse(fs.readFileSync(path.join(root,'node_modules',name,'package.json')));
  assert.equal(installed.name,name);assert.equal(installed.version,lock.packages['node_modules/'+name].version,'Installed version mismatch: '+name);
 }
 return Object.fromEntries(Object.keys(manifest.dependencies||{}).sort().map(name=>[name,lock.packages['node_modules/'+name].version]));
}
if(require.main===module){
 const [, ,root,expected,nativeRoot,nativeExpected]=process.argv;
 const result={rootLock:expected,runtime:verify(root,expected)};
 if(nativeRoot){result.nativeLock=nativeExpected;result.native=verify(nativeRoot,nativeExpected);const sharp=require(path.join(nativeRoot,'node_modules/sharp'));assert.equal(sharp.versions.sharp,result.native.sharp);}
 console.log(JSON.stringify(result));
}
module.exports={verify};
