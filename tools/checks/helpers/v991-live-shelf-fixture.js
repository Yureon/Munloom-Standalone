'use strict';
const express=require('express'),{once}=require('node:events');
const {createNovelsRouter}=require('../../../server/routes/novels-routes');
const {SHELF_LIVE_PAGING_PASS}=require('../../../server/routes/novels-shelf-live-paging');
const book=i=>({id:'id-'+i,title:'Book '+String(i).padStart(5,'0'),singlePath:'allowed/'+i+'.txt',fileName:i+'.txt',categoryPath:'allowed',isMultiFile:false});
async function createLiveShelfFixture(count=1200){
 const state={library:Array.from({length:count},(_,i)=>book(i)),revision:1,accessVersion:1,access:{mode:'all'},requests:[],mutateEachRequest:false};
 const shared={favorites:['id-0','id-1','id-2'],recents:[{novelId:'id-0',ts:2},{novelId:'id-1',ts:1}],userTags:[],novelUserTags:{},sharedVersion:1,sharedUpdatedAt:1};
 const presentation=items=>{
  const source=state.presentationRevisionLag?items.map((item,i)=>i===0?{...item,title:'AAA stale snapshot'}:item):items;
  return {items:source.slice().sort((a,b)=>a.title.localeCompare(b.title)),metadataRevision:state.revision-(state.presentationRevisionLag||0),fingerprintRevision:state.revision,preferenceRevision:state.revision,hiddenVariantCount:0,byAlias:new Map(source.map(item=>[item.id,item])),reviewGroups:[]};
 };
 const web=express();web.use('/api/novels/shelf',(req,_res,next)=>{state.requests.push(req.query);if(state.mutateEachRequest){state.revision++;state.library=[...state.library,{...book('tail-'+state.revision),title:'ZZZ tail '+state.revision}];}next();});
 web.use('/api',createNovelsRouter({libraryPath:'/fixture',libraryService:{getLibraryCachedForRequestAsync:async()=>state.library,getShelfTitleCatalog:()=>state.library,setLibraryMetaHeaders(res){res.setHeader('X-Library-Signature','catalog-'+state.revision);}},contentService:{},sessionStore:{getSession:token=>['fixture','other'].includes(token)?{kind:'user',userId:token,libraryAccess:state.access}:null},accountService:{getUserLibraryAccess:()=>state.access,getUserAccessSnapshot:()=>({accessVersion:state.accessVersion,libraryAccess:state.access})},userStateServiceManager:{readShelfStateForUserId:()=>shared},metadataService:{getPresentationRevision:()=>state.revision,enrichNovel:item=>item},libraryContentFingerprintService:{getRevision:()=>state.revision},libraryVariantPreferenceService:{getRevision:()=>state.revision},variantPresentationManager:{getVariantPresentationAsync:async items=>presentation(items),getVariantPresentation:presentation},setNoStore:res=>res.setHeader('Cache-Control','no-store')}));
 const server=web.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
 async function page(query={},user='fixture'){
  const params=new URLSearchParams({limit:'48',scope:'all',sort:'title',pagingMode:SHELF_LIVE_PAGING_PASS});
  for(const [key,value] of Object.entries(query)){
   if(key==='livePaging')continue;
   if(key==='boundaryIds'){params.set(key,JSON.stringify(value));continue;}
   params.delete(key);for(const item of Array.isArray(value)?value:[value])if(item!=null)params.append(key,String(item));
  }
  const response=await fetch(base+'/api/novels/shelf?'+params,{headers:{Cookie:'session_token='+user}});return {status:response.status,body:await response.json()};
 }
 return {state,web,server,base,page,shared,book,pass:SHELF_LIVE_PAGING_PASS,change(fn){state.library=fn(state.library);state.revision++;},async close(){server.closeAllConnections();await new Promise(r=>server.close(r));}};
}
module.exports={createLiveShelfFixture,book};
