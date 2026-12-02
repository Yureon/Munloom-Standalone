'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=path.resolve(process.env.QA_PROJECT_ROOT||path.join(__dirname,'../..'));
const {createLibraryContentFingerprintService}=require(path.join(root,'server/services/library-content-fingerprint-service'));
const {writeZip}=require('../test-fixtures/illustrated-zip');
const observe=process.argv.includes('--observe'),delay=ms=>new Promise(r=>setTimeout(r,ms));
async function drain(service){
 const deadline=Date.now()+10000;
 do{await delay(20);const s=service.getStatus();if(!s.active&&!s.queueLength)return;}while(Date.now()<deadline);
 throw Error('fingerprint work did not drain');
}
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'reader-v1114-paths-')),library=path.join(temp,'library');fs.mkdirSync(library);
 const names=['plain.txt','작품？.txt','작품 ①.txt','작품 1.txt','작품 Ａ.txt','작품 A.txt','각.txt','각.txt','메모(ㅎㅅㅇ).txt','메모(ᄒᄉᄋ).txt',' leading.txt','폴더①/문서.txt','폴더1/문서.txt','그림①_TXT+일러스트.zip','그림1_TXT+일러스트.zip'];
 const novels=names.map((singlePath,i)=>({id:'work-'+i,singlePath})),warnings=[];
 for(let i=0;i<names.length;i++){
  const file=path.join(library,names[i]),text='Chapter '+(i+1)+'\n'+'Unique narrative for record '+i+'. '.repeat(200);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  if(names[i].endsWith('.zip'))writeZip(file,[{name:'book.txt',data:text,deflate:true},{name:'illustrations.json',data:'[]'}]);
  else fs.writeFileSync(file,text);
 }
 const service=createLibraryContentFingerprintService({cachePath:path.join(temp,'cache.json'),libraryService:{safeJoinUnderLibrary:rel=>path.resolve(library,rel||'')},backgroundWalkerEnabled:false,logger:{warn:(...args)=>warnings.push(args.join(' '))}});
 try{
  const admitted=novels.filter(n=>service.request(n)).length;await drain(service);
  const cached=novels.map(n=>service.getCached(n)),status=service.getStatus();
  const result={pass:'v1114-fingerprint-unicode-paths',observe,rawFiles:names.length,admitted,completed:status.metrics.completed,failed:status.metrics.failed,identitiesPreserved:cached.filter((v,i)=>v?.relativePath===names[i]).length,uniqueFingerprints:new Set(cached.filter(Boolean).map(v=>v.prefixHash)).size,illustratedSources:cached.filter(v=>v?.sourceKind==='illustrated-text-v1').length,warnings};
  console.log(JSON.stringify(result));
  if(!observe){assert.equal(admitted,names.length);assert.equal(status.metrics.failed,0);assert.equal(status.metrics.completed,names.length);assert.equal(result.identitiesPreserved,names.length);assert.equal(result.uniqueFingerprints,names.length);assert.equal(result.illustratedSources,2);assert.deepEqual(warnings,[]);}
 }finally{await service.stop();fs.rmSync(temp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
