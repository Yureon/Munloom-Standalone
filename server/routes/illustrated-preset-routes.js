'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {normalize,match,getActivePresets,matchedSuffix,ruleSchema}=require('../services/illustrated-presets');
const {readLibraryForRequest}=require('../services/library-request-access');
function register({app,registry,illustratedBundleService,libraryService,libraryPath,requireOwnerOnly,requireUserSession,requireSameOrigin,requireCsrf,setNoStore}){
 const url='/api/admin/illustrated-presets';let previewBusy=false;
 if(requireUserSession)app.get('/api/illustrated-presets',requireUserSession,(req,res)=>{
  setNoStore(res);const {activePresets,activeRevision}=registry.snapshot();
  res.json({schema:ruleSchema(activePresets),presets:activePresets,revision:activeRevision});
 });
 const respond=(res,error)=>res.status(error.statusCode||error.status||500).json({error:error.statusCode||error.status?error.message:'Preset operation failed',code:error.code||'ILLUSTRATED_PRESET_ERROR'});
 const invalid=()=>Object.assign(Error('Invalid library ZIP path'),{statusCode:400});
 async function samplePath(relative){
   if(typeof relative!=='string'||relative.length>1000||path.isAbsolute(relative)||relative.includes('\\')||!relative.toLowerCase().endsWith('.zip')||relative.split('/').some(p=>!p||p==='.'||p==='..'||p==='.txt-reader-trash'))throw invalid();
   const file=path.resolve(libraryPath,relative),root=await fs.promises.realpath(libraryPath),real=await fs.promises.realpath(file),stat=await fs.promises.lstat(file);
   if(!real.startsWith(root+path.sep)||!stat.isFile()||stat.isSymbolicLink())throw invalid();return real;
 }
 app.get(url,requireOwnerOnly,(req,res)=>{setNoStore(res);res.json(registry.snapshot());});
 app.get(url+'/status',requireOwnerOnly,async(req,res)=>{setNoStore(res);try{const rows=await readLibraryForRequest(libraryService),counts=new Map(getActivePresets().map(p=>[p.id,0]));for(const row of rows){const p=!row.isMultiFile&&match(row.singlePath);if(p)counts.set(p.id,counts.get(p.id)+1);}res.json({recognized:[...counts].map(([id,count])=>({id,count}))});}catch(e){respond(res,e);}});
 app.put(url,requireOwnerOnly,requireSameOrigin,requireCsrf,(req,res)=>{setNoStore(res);try{res.json(registry.save(req.body?.presets,req.body?.revision));}catch(e){respond(res,e);}});
 const action=handler=>async(req,res)=>{setNoStore(res);if(previewBusy)return res.status(409).json({error:'Preset preview is busy'});previewBusy=true;try{res.json(await handler(req.body||{}));}catch(e){respond(res,e);}finally{previewBusy=false;}};
 app.post(url+'/preview',requireOwnerOnly,requireSameOrigin,requireCsrf,action(async body=>{
   const preset=normalize(body.preset),file=await samplePath(body.path);
   if(!matchedSuffix(preset,body.path))throw invalid();return illustratedBundleService.previewPreset(file,preset);
 }));
 app.post(url+'/discover',requireOwnerOnly,requireSameOrigin,requireCsrf,action(async body=>illustratedBundleService.discoverPreset(await samplePath(body.path))));
 app.post(url+'/upload',requireOwnerOnly,requireSameOrigin,requireCsrf,async(req,res)=>{
  setNoStore(res);if(previewBusy)return res.status(409).json({error:'Preset preview is busy'});
  const limit=64*1024*1024;
  let dir,timer;const controller=new AbortController(),abort=()=>controller.abort();
  previewBusy=true;
  try{
   if(req.get('content-type')!=='application/zip')throw Object.assign(Error('Expected ZIP upload'),{statusCode:415});
   const length=Number(req.get('content-length'));if(!Number.isSafeInteger(length)||length<22||length>limit)throw Object.assign(Error('ZIP upload exceeds 64 MiB or length is missing'),{statusCode:413});
   const encoded=req.get('x-illustrated-preset')||'';if(encoded.length>10000)throw invalid();
   let preset=null;if(encoded){try{preset=normalize(JSON.parse(Buffer.from(encoded,'base64').toString('utf8')));}catch(e){if(e.statusCode)throw e;throw invalid();}}
   dir=await fs.promises.mkdtemp(path.join(os.tmpdir(),'txt-reader-preset-'));
   const file=path.join(dir,'sample.zip');let bytes=0;
   const guard=new Transform({transform(chunk,enc,done){bytes+=chunk.length;done(bytes>limit||bytes>length?Object.assign(Error('ZIP upload exceeds size limit'),{statusCode:413}):null,chunk);}});
   req.once('aborted',abort);res.once('close',abort);timer=setTimeout(abort,60000);
   await pipeline(req,guard,fs.createWriteStream(file,{flags:'wx',mode:0o600}),{signal:controller.signal});
   clearTimeout(timer);if(bytes!==length)throw invalid();controller.signal.throwIfAborted();
   const result=preset?await illustratedBundleService.previewUploadedPreset(file,preset):await illustratedBundleService.discoverPreset(file);
   await fs.promises.rm(dir,{recursive:true,force:true});dir=null;previewBusy=false;
   if(!res.destroyed)res.json(result);
  }catch(e){if(!res.destroyed&&!res.headersSent)respond(res,e);}
  finally{clearTimeout(timer);req.removeListener('aborted',abort);res.removeListener('close',abort);if(dir)await fs.promises.rm(dir,{recursive:true,force:true}).catch(()=>{});previewBusy=false;}
 });
 app.post(url+'/audit',requireOwnerOnly,requireSameOrigin,requireCsrf,action(async body=>{
  const rows=await readLibraryForRequest(libraryService),start=Number(body.offset||0);
  if(!Number.isSafeInteger(start)||start<0)throw invalid();
  const candidates=rows.filter(row=>!row.isMultiFile&&match(row.singlePath));
  const results=[];
  for(const row of candidates.slice(start,start+8)){
   const preset=match(row.singlePath);
   try{const report=await illustratedBundleService.previewPreset(await samplePath(row.singlePath),preset);results.push({title:row.title,presetId:preset.id,ok:true,illustrations:report.illustrations});}
   catch(error){results.push({title:row.title,presetId:preset.id,ok:false,code:error.code||'ILLUSTRATED_PRESET_ERROR',error:String(error.statusCode&&error.message||'Archive validation failed').slice(0,240)});}
  }
  return {scope:'matched-catalog-entries',total:candidates.length,offset:start,next:start+8<candidates.length?start+8:null,results};
 }));
}
// Production uses the shared safe router; register() also supports isolated route fixtures.
function createIllustratedPresetRouter(options){
 const {createAsyncSafeRouter}=require('../utils/async-route');
 const router=createAsyncSafeRouter();
 register({...options,app:router});
 return router;
}
module.exports={register,createIllustratedPresetRouter};
