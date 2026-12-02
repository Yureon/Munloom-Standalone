'use strict';
// Validate the matching source archive, not the provenance of the supplied digest.
// Generated WASM and compiler output are qualified separately in the runtime image.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
function backendFiles(root){
 const out=[];
 function visit(rel){
  const name=path.basename(rel);
  if (['node_modules','target','.git','.env'].includes(name)||name.startsWith('.env.')||rel==='server/services/metadata-site-adapter-providers'||/^server\/resources\/language-packs\/[^/]+\.json$/.test(rel)||/^server\/native\/[^/]+\/[^/]+\.wasm$/.test(rel))return;
  const p=path.join(root,rel),st=fs.lstatSync(p);
  if(st.isDirectory()){for(const child of fs.readdirSync(p).sort())visit(rel+'/'+child);return;}
  if(!st.isFile())throw Error('Nonregular source input: '+rel);
  out.push([rel,digest(fs.readFileSync(p))]);
 }
 for(const rel of ['server','server.js','docker-entrypoint.sh','package.json','package-lock.json'])visit(rel);
 return out.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
}
function verifyBackend(source,runtime){assert.equal(digest(JSON.stringify(backendFiles(source))),digest(JSON.stringify(backendFiles(runtime))),'Backend source mismatch');}
function verify(source,runtime){
 const proof=require(path.join(runtime,'tools/frontend-build-proof.js'));
 const receipt=proof.verify(runtime,{outputsOnly:true});
 assert.equal(proof.sourceDigest(source),receipt.sourceId,'Frontend source mismatch');
 verifyBackend(source,runtime);
}
if(require.main===module){try{verify(process.argv[2],process.argv[3]);console.log('PREBUILT_SOURCE_OK');}catch(e){console.error('Prebuilt source check: '+e.message);process.exitCode=1;}}
module.exports={backendFiles,verifyBackend,verify};
