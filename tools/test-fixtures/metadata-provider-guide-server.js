'use strict';
const express=require('express'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createMetadataStoreService}=require('../../server/services/metadata-store-service');
const {createMetadataService}=require('../../server/services/metadata-service');
const {createMetadataRouter}=require('../../server/routes/metadata-routes');
function fixture(){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'v969-provider-guide-')),web=express();let externalRequests=0;
  const store=createMetadataStoreService({storePath:path.join(temp,'metadata.json')});
  const service=createMetadataService({store,queuePath:path.join(temp,'queue.json'),bulkDir:path.join(temp,'batches'),enabled:false,pollMs:10000,coverService:{cacheRemoteCover:async()=>{externalRequests++;throw Error('preview must not fetch covers');}},transport:{fetchProvider:async()=>{externalRequests++;throw Error('preview must not fetch remote pages');}}});
  const sessionStore={getSession:token=>token==='owner'?{kind:'owner'}:token==='user'?{kind:'user',userId:'reader'}:null};
  web.use(express.json({limit:'256kb'}));web.get('/api/csrf',(_req,res)=>res.json({csrfToken:'fixture-csrf'}));
  web.use('/api',createMetadataRouter({metadataService:service,coverService:{},libraryService:{getLibraryCached:()=>[]},sessionStore,accountService:{getUserLibraryAccess:()=>({mode:'all'}),getUserAppPermissions:()=>({metadataAccess:true})},playwrightService:{},
    requireSameOrigin:(req,res,next)=>req.get('origin')===`${req.protocol}://${req.get('host')}`?next():res.status(403).json({error:'origin blocked'}),
    requireCsrf:(req,res,next)=>req.get('X-CSRF-Token')==='fixture-csrf'?next():res.status(403).json({error:'csrf blocked'}),
    checkApiWriteLimit:req=>req.get('X-Test-Rate-Limit')!=='blocked'}));
  return {web,store,service,get externalRequests(){return externalRequests;},async close(){await service.stop();await store.close();fs.rmSync(temp,{recursive:true,force:true});}};
}
module.exports={fixture};
