'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),a=require('node:assert/strict'),p=require('../prebuilt-source-proof');
const t=fs.mkdtempSync(path.join(os.tmpdir(),'source-proof-'));
try {
 for(const n of ['a','b']){const d=path.join(t,n);fs.mkdirSync(path.join(d,'server/native/example'),{recursive:true});for(const f of ['server.js','docker-entrypoint.sh','package.json','package-lock.json','server/main.js'])fs.writeFileSync(path.join(d,f),'fixture');fs.writeFileSync(path.join(d,'server/native/example/example.wasm'),n);}
 p.verifyBackend(t+'/a',t+'/b');fs.writeFileSync(t+'/b/server/main.js','different');a.throws(()=>p.verifyBackend(t+'/a',t+'/b'),/Backend source mismatch/);
 fs.copyFileSync(t+'/a/server/main.js',t+'/b/server/main.js');fs.writeFileSync(t+'/b/server/unexpected.js','unexpected');a.throws(()=>p.verifyBackend(t+'/a',t+'/b'),/Backend source mismatch/);
 fs.unlinkSync(t+'/b/server/unexpected.js');fs.symlinkSync('main.js',t+'/b/server/link.js');a.throws(()=>p.verifyBackend(t+'/a',t+'/b'),/Nonregular source input/);
 console.log('BACKEND_SOURCE_PROOF_PASS (real filesystem; generated WASM excluded)');
}finally{fs.rmSync(t,{recursive:true,force:true});}
