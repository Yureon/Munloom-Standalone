'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=path.resolve(process.env.QA_PROJECT_ROOT||path.join(__dirname,'../..'));
const {createLibraryContentFingerprintService}=require(path.join(root,'server/services/library-content-fingerprint-service'));
const {loadShardedFingerprintStore}=require(path.join(root,'server/services/library-fingerprint-sharded-store'));
const observe=process.argv.includes('--observe'),delay=ms=>new Promise(r=>setTimeout(r,ms));
async function drain(service){const deadline=Date.now()+10000;do{await delay(20);const s=service.getStatus();if(!s.active&&!s.queueLength)return;}while(Date.now()<deadline);throw Error('work did not drain');}
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'reader-v1114-restart-')),library=path.join(temp,'library');fs.mkdirSync(library);
 const names=['work 1.txt','work ①.txt','work A.txt','work Ａ.txt','note(ㅎㅅㅇ).txt','note(ᄒᄉᄋ).txt'];
 const novels=names.map((singlePath,i)=>({id:'work-'+i,singlePath})),warnings=[];
 const safeJoinUnderLibrary=rel=>{const target=path.resolve(library,rel||'');if(target!==library&&!target.startsWith(library+path.sep))throw Error('Invalid path');return target;};
 const options={cachePath:path.join(temp,'cache.json'),libraryService:{safeJoinUnderLibrary},backgroundWalkerEnabled:false,logger:{warn:(...args)=>warnings.push(args.join(' '))}};
 for(let i=0;i<names.length;i++)fs.writeFileSync(path.join(library,names[i]),'Chapter '+i+'\n'+'A separate narrative record '+i+'. '.repeat(100));
 let service=createLibraryContentFingerprintService(options);
 try{
  // Seed an ordinary legacy-compatible ASCII key; adding Unicode must not erase it.
  service.request(novels[0]);await drain(service);const seeded=service.getCached(novels[0]);assert(seeded);await service.flush();await service.stop();
  service=createLibraryContentFingerprintService(options);const asciiPreserved=service.getCached(novels[0])?.prefixHash===seeded.prefixHash;
  for(const n of novels.slice(1))service.request(n);await drain(service);await service.flush();
  const before=novels.map(n=>service.getCached(n)?.prefixHash||null);await service.stop();
  service=createLibraryContentFingerprintService(options);
  const after=novels.map(n=>service.getCached(n)),exactKeys=after.filter((v,i)=>v?.relativePath===names[i]).length;
  const diskKeys=Object.keys(loadShardedFingerprintStore({compressedCachePath:path.join(temp,'cache.json.gz')}).entries);
  // Changed Unicode content must refresh its own record, without changing its ASCII peer.
  fs.appendFileSync(path.join(library,names[1]),' Changed ending.');
  const beforeSignature=after[1]?.sourceSignature;service.request(novels[1],{priority:'high'});await drain(service);
  const changedOwnRecord=!!beforeSignature&&service.getCached(novels[1])?.sourceSignature!==beforeSignature;
  const peerUnchanged=service.getCached(novels[0])?.sourceSignature===after[0]?.sourceSignature;
  const result={pass:'v1114-fingerprint-path-cache-restart',observe,asciiPreserved,exactKeys,diskKeysPreserved:names.every(n=>diskKeys.includes(n)),hashesSurviveRestart:after.every((v,i)=>v?.prefixHash===before[i]),distinctHashes:new Set(after.filter(Boolean).map(v=>v.prefixHash)).size,changedOwnRecord,peerUnchanged,warnings};
  console.log(JSON.stringify(result));
  if(!observe){assert(asciiPreserved);assert.equal(exactKeys,names.length);assert(result.diskKeysPreserved);assert(result.hashesSurviveRestart);assert.equal(result.distinctHashes,names.length);assert(changedOwnRecord);assert(peerUnchanged);assert.deepEqual(warnings,[]);}
 }finally{await service.stop();fs.rmSync(temp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
