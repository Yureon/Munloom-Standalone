'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),a=require('node:assert/strict'),{verify}=require('./dependency-runtime-identity');
const t=fs.mkdtempSync(path.join(os.tmpdir(),'runtime-identity-'));
try{
 const m={dependencies:{demo:'2.0.0'}},lock=JSON.stringify({packages:{'':m,'node_modules/demo':{version:'2.0.0'}}}),hash=crypto.createHash('sha256').update(lock).digest('hex');
 fs.writeFileSync(path.join(t,'package.json'),JSON.stringify(m));fs.writeFileSync(path.join(t,'package-lock.json'),lock);fs.mkdirSync(path.join(t,'node_modules/demo'),{recursive:true});const pkg=path.join(t,'node_modules/demo/package.json');
 fs.writeFileSync(pkg,JSON.stringify({name:'demo',version:'2.0.0'}));a.deepEqual(verify(t,hash),{demo:'2.0.0'});a.throws(()=>verify(t,'0'.repeat(64)),/lock hash mismatch/);
 fs.writeFileSync(pkg,JSON.stringify({name:'demo',version:'1.0.0'}));a.throws(()=>verify(t,hash),/Installed version mismatch/);fs.unlinkSync(pkg);a.throws(()=>verify(t,hash));
 console.log('DEPENDENCY_RUNTIME_IDENTITY_FIXTURE_PASS (synthetic installed package tree)');
}finally{fs.rmSync(t,{recursive:true,force:true});}
