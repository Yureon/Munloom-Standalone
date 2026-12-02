'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {registerSharedChapterRoutes,createSharedChapterStore}=require('../../server/routes/shared-chapter-routes');
(async()=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),'munloom-share-'));try{
 const novel={id:'book',singlePath:'book.txt'};await fs.writeFile(path.join(root,novel.singlePath),'EP.1 A\ntext\nEP.2 B\ntext');
 const handlers={};const router={get:(url,...f)=>handlers.GET=f,put:(url,...f)=>handlers.PUT=f};let grant=true,allowed=true;
 const session={kind:'user',userId:'editor'},accountService={getUserAccessSnapshot:()=>({enabled:true,appPermissions:{metadataAccess:grant,features:{metadataEdit:grant}}}),getUserLibraryAccess:()=>({mode:allowed?'all':'none'})},sessionStore={getSession:()=>session};
 const index=prefs=>({version:1,contentHash:'hash-'+prefs,preprocessSignature:prefs,totalChars:20,totalChunks:1,chunkBounds:[[0,20]],chapters:[{id:'a',number:1,title:'A',start:0,end:10},{id:'b',number:2,title:'B',start:10,end:20}]});
 const contentService={parsePreprocessOptionsFromQuery:q=>q.mode||'default',serializePreprocessOptions:x=>x,getInternalChapterIndexAsync:async(f,p)=>index(p)};
 const middleware=()=>{};registerSharedChapterRoutes({router,dataDir:root,libraryPath:root,contentService,sessionStore,accountService,getAuthorizedNovelForRead:async()=>({novel,auth:{session,access:{mode:allowed?'all':'none'}}}),setNoStore:()=>{},requireSameOrigin:middleware,requireCsrf:middleware,checkApiWriteLimit:()=>true,createRequestAbortContext:()=>({signal:new AbortController().signal,cleanup(){}})});
 assert.equal(handlers.PUT.length,3);assert.equal(handlers.PUT[0],middleware);assert.equal(handlers.PUT[1],middleware);
 const body={pattern:'EP.',contentHash:'hash-default',preprocessSignature:'default',revision:''};
 async function call(method,body={},query={}){const out={status:200};const res={status(n){out.status=n;return this;},json(v){out.body=v;return this;}};await handlers[method].at(-1)({params:{novelId:'book'},headers:{cookie:'session_token=valid'},body,query},res);return out;}
 assert.equal((await call('GET')).body.shared,null);
 grant=false;assert.equal((await call('PUT',body)).status,403);grant=true;
 const publish=await call('PUT',body);assert.equal(publish.status,200,JSON.stringify(publish));assert.equal(publish.body.shared.chapterCount,2);assert(!('sourceRevision' in publish.body.shared));
 grant=false;const read=await call('GET');assert.equal(read.body.canPublish,false);assert.equal(read.body.shared.pattern,'EP.');const alternate=await call('GET',{}, {mode:'alternate'});assert.equal(alternate.body.shared.contentHash,'hash-alternate');grant=true;
 assert.equal((await call('PUT',body)).status,409);assert.equal((await call('PUT',{...body,revision:publish.body.revision,contentHash:'wrong'})).status,409);
 allowed=false;assert.equal((await call('GET')).status,403);assert.equal((await call('PUT',body)).status,403);allowed=true;
 await fs.appendFile(path.join(root,novel.singlePath),'!');assert.equal((await call('GET')).body.shared,null);
 const store=createSharedChapterStore(root);assert.equal((await store.read('book')).revision,publish.body.revision);await assert.rejects(store.write('book',publish.body.revision,{},()=>false),e=>e.statusCode===403);
 console.log(JSON.stringify({pass:'v1222-shared-chapter-route',permission:true,acl:true,revision:true,sourceChange:true,preview:true,storage:true,middlewareWiring:true,mockedContentService:true}));
 }finally{await fs.rm(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
