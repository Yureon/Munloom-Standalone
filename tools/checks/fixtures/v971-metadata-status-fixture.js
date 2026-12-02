'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const express = require('express');
const { createMetadataStoreService } = require('../../../server/services/metadata-store-service');
const { createNovelsRouter } = require('../../../server/routes/novels-routes');
const { createMetadataRouter } = require('../../../server/routes/metadata-routes');

function fixture({siteLanguage='ko',themeColors=null,serviceFactory=null} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'v971-metadata-'));
  const storePath = path.join(dir,'metadata.json');
  const store = createMetadataStoreService({ storePath });
  const novels = Array.from({length:36},(_,i) => ({id:'work-'+i,title:'Work '+String.fromCharCode(65+Math.floor(i/26))+String.fromCharCode(65+i%26)+' story',author:'Author',singlePath:'Allowed/work-'+i+'.txt',categoryPath:i%2 ? 'Allowed/Fantasy' : 'Allowed/Modern',isMultiFile:false,episodes:[],progressAliases:['legacy-'+i]}));
  novels.push({id:'denied',title:'Denied work',singlePath:'Denied/secret.txt',categoryPath:'Denied',episodes:[]});
  const provider = {id:'fixture',name:'Fixture',enabled:true,adapterKey:'fixture',adapter:{revision:1}};
  for (const novel of novels.slice(0,30)) store.recordCollectionOutcome(novel,true,'error');
  store.recordCollectionOutcome(novels[30],true,'empty');
  for (const novel of novels.slice(31,33)) store.saveCandidate(novel,provider,{title:novel.title,sourceUrl:'https://example.test/'+novel.id,remoteId:novel.id},{matchScore:0.7});
  store.recordCollectionOutcome(novels[36],true,'error');
  const collected = [];
  const metadataService = serviceFactory?.(store,novels) || {
    enabled:true, enrichNovel:novel => store.enrichNovel(novel), getPresentationRevision:() => store.getAppliedRevision(), getRevision:() => store.getRevision(),
    getPresentationChangesSince:revision => store.getAppliedPresentationChangesSince(revision),
    getCollectionState:novel => store.getCollectionState(novel), getCollectionRevision:() => store.getCollectionRevision(),
    listProviders:() => [provider], listJobs:() => [], listJobsForRequester:() => [], queueStatus:() => ({queued:0,running:0}),
    refreshAll:async items => {collected.push(items.map(n=>n.id));return {count:items.length};},
    collectMissing:async items => {collected.push(items.map(n=>n.id));return {count:items.length};}
  };
  const libraryService = { getLibraryCached:() => novels, getLibraryCachedForRequestAsync:async () => novels, setLibraryMetaHeaders:res => res.setHeader('X-Library-Signature','v971-fixture') };
  const sessionStore = {getSession:token => token === 'owner' ? {kind:'owner'} : ['reader','editor'].includes(token) ? {kind:'user',userId:token} : null};
  const accountService = {getUserAppPermissions:() => ({metadataAccess:true}),getUserLibraryAccess:id => id === 'editor' ? {mode:'all',folders:[]} : {mode:'folders',folders:['Allowed']},getUserAccessSnapshot:() => ({accessVersion:1}),getUser:() => ({id:'reader',role:'user'})};
  const web = express(); web.use(express.json());
  const novelsRouter = createNovelsRouter({libraryPath:dir,libraryService,metadataService,contentService:{},sessionStore,accountService,setNoStore:res=>res.setHeader('Cache-Control','no-store')});
  web.use('/api',novelsRouter);
  web.use('/api',createMetadataRouter({metadataService,coverService:{},libraryService,sessionStore,accountService,playwrightService:{},variantPresentationManager:novelsRouter.variantPresentationManager,selectShelfNovelsForMetadata:novelsRouter.selectShelfNovelsForMetadata}));
  web.get('/api/site-languages',(_req,res)=>res.json({languages:[]}));
  web.get('/api/theme-bootstrap',(_req,res)=>res.json({ok:true,sessionKind:'user',userId:'editor',prefs:{siteLanguage,themeMode:'dark',...(themeColors?{themeColors}:{})}}));
  if (process.env.TXT_READER_QA_FONT_DIR) web.use('/qa-fonts',express.static(process.env.TXT_READER_QA_FONT_DIR));
  web.get('/status-fixture',(_req,res)=>{
    let html=fs.readFileSync(path.join(__dirname,'../../../public/metadata.html'),'utf8');
    html=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag => /type="module"/.test(tag) && /metadata-page(?:\.[a-f0-9]{12})?\.mjs/.test(tag) ? tag : '');
    if (process.env.TXT_READER_QA_FONT_DIR) html=html.replace('</head>','<link rel="stylesheet" href="/qa-fonts/400.css"><style>body{font-family:"Noto Sans KR",sans-serif!important}</style></head>');
    res.send(html);
  });
  web.use('/asset-revisions/:revision',express.static(path.join(__dirname,'../../../public')));
  web.use(express.static(path.join(__dirname,'../../../public')));
  return {web,store,storePath,dir,novels,provider,collected,close:async()=>{if(metadataService.stop)await metadataService.stop();else await store.close();fs.rmSync(dir,{recursive:true,force:true});}};
}
module.exports={fixture};
