import {localCoverRenderer} from './book-presentation.mjs';
import {LocalReaderApi,localSnapshot} from './reader-api.mjs';
import {readLocalCatalogSnapshot,loadLocalState,loadLocalStates,updateLocalState,getLocalBook,getLocalBookRecord,getLocalCover,readLocalShelfDescriptions,updateLocalBookMetadata,mutateLocalBookRecords,deleteLocalBook,localBookTrashedAt,subscribeLocalLibraryChanges} from './library-store.mjs';
import {loadLocal,saveLocal} from '../core/storage.mjs';
import {createLocalScopeCounts,createLocalCatalogSelection,localCatalogBook,createLocalFacetSelection,folderPath} from './catalog.mjs';
import {buildShelfTitleIndex} from './title-index.mjs';
const fail=message=>Object.assign(new Error(message),{status:400});
const cursor=n=>n?btoa(JSON.stringify({offset:n})):'';
const offset=p=>{if(p.has('offset'))return Math.max(0,Number(p.get('offset'))||0);try{return JSON.parse(atob(p.get('cursor'))).offset||0;}catch{return 0;}};
const text=value=>String(value||'').trim();
const restoreTrashedBook=book=>localBookTrashedAt(book)?{...book,localDeletedAt:0,localHiddenAt:0}:null;
const cancelled=()=>new DOMException('취소됨','AbortError');
const check=signal=>{if(signal?.aborted)throw signal.reason||cancelled();};
const fingerprint=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(v=>v.toString(16).padStart(2,'0')).join('');
export class LocalLibraryApi extends LocalReaderApi{
 constructor(options){super(options);this.catalog=null;this.catalogSnapshot=null;this.selection=createLocalCatalogSelection();this.scopeCounts=createLocalScopeCounts();this.facetSelection=createLocalFacetSelection();this.titleIndexCache=new WeakMap();this.serial=0;this.disposed=false;this.coverReads=new Map();this.tokens=new Map();this.tokenExpiries=new Map();this.jobs=new Map();this.covers=new Map();this.coverBytes=0;this.unwatch=subscribeLocalLibraryChanges(change=>{if(change.kind==='catalog'){if(change.journal!==1){this.catalogSnapshot=null;this.selection.clear();this.scopeCounts.clear();this.facetSelection.clear();}this.invalidate();}});}
 watchShelfCovers(box){
  if(this.coverRoot===box)return;
  this.stopShelfCovers();
  const renderer=localCoverRenderer();
  this.coverRoot=box;
  renderer.mount(box);
  this.coverVisibility=()=>{if(box.ownerDocument.hidden)renderer.clear();else renderer.mount(box);};
  box.ownerDocument.addEventListener('visibilitychange',this.coverVisibility);
  const elements=nodes=>Array.from(nodes).filter(node=>node.nodeType===1);
  this.coverObserver=new MutationObserver(changes=>{
   for(const change of changes)renderer.remove(elements(change.removedNodes));
   for(const change of changes)renderer.append(elements(change.addedNodes).filter(node=>box.contains(node)));
  });
  this.coverObserver.observe(box,{childList:true,subtree:true});
  this.coverRenderer=renderer;
 }
 stopShelfCovers(){
  this.coverRoot?.ownerDocument.removeEventListener('visibilitychange',this.coverVisibility);
  this.coverObserver?.disconnect();this.coverRenderer?.clear();
  this.coverObserver=this.coverRenderer=this.coverRoot=this.coverVisibility=null;
 }
 attach(app){this.app=app;}
 invalidate(){this.catalog=null;this.serial++;}
 dispose(){this.stopShelfCovers();super.dispose();this.unwatch?.();this.coverReads.clear();for(const item of this.covers.values())URL.revokeObjectURL(item.url);this.covers.clear();this.coverBytes=0;this.catalog=null;this.catalogSnapshot=null;this.selection.clear();this.scopeCounts.clear();this.facetSelection.clear();this.titleIndexCache=new WeakMap();this.tokens.clear();this.tokenExpiries.clear();this.jobs.clear();}
 async books(){if(!this.catalog){const pending=readLocalCatalogSnapshot(this.catalogSnapshot).then(snapshot=>{if(this.catalog===pending)this.catalogSnapshot=snapshot;return snapshot.rows;}).catch(error=>{if(this.catalog===pending)this.catalog=null;throw error;});this.catalog=pending;}return this.catalog;}
 selectionIds(id,{renew=false}={}){
  const ids=this.tokens.get(id);if(!ids)throw Object.assign(fail('선택한 작품을 다시 선택하세요.'),{status:410});
  const now=Date.now(),expiresAt=this.tokenExpiries.get(id)??now+3600000;
  if(expiresAt<=now){this.tokens.delete(id);this.tokenExpiries.delete(id);throw Object.assign(fail('선택 범위가 만료되었습니다. 다시 선택하세요.'),{status:410});}
  this.tokenExpiries.set(id,renew?now+3600000:expiresAt);return ids;
 }
 async savedJobs(){const jobs=(await loadLocalState('local-file-jobs.v1'))?.jobs||[];this.jobs=new Map(jobs.map(job=>[job.id,job]));return jobs;}
 async userData(){
  const [readerState,legacyState,migrated]=await loadLocalStates(['reader-state','local-shelf.v2','local-common-shell.v1']);
  let saved=readerState||{},legacy=legacyState||{};
  if(!migrated){
   const favorites=[...new Set([...(saved.shared?.favorites||[]),...(loadLocal('favorites',null)||[]),...(legacy.favorites||[])])];
   const seed={};for(const key of ['bookmarks','recents','userTags','novelUserTags']){const value=loadLocal(key,null);if(value!==null)seed[key]=value;}
   if(!seed.recents?.length&&!saved.shared?.recents?.length&&legacy.recent)seed.recents=Object.entries(legacy.recent).map(([novelId,ts])=>({novelId,ts}));
   saved=await updateLocalState('reader-state',current=>current.localCommonShellMigrated?current:{...current,localCommonShellMigrated:true,shared:{...current.shared,...seed,favorites:[...new Set([...(current.shared?.favorites||[]),...favorites])]}});saveLocal('favorites',saved.shared.favorites);await updateLocalState('local-common-shell.v1',()=>({migrated:true}));
  }
  const own={};for(const key of ['bookmarks','favorites','recents','userTags','novelUserTags']){const value=saved.shared?.[key]??loadLocal(key,null);if(value!==null)own[key]=value;}
  if(own.recents===undefined&&legacy.recent)own.recents=Object.entries(legacy.recent).map(([novelId,ts])=>({novelId,ts}));
  return{success:true,...saved,shared:{...saved.shared,...own},device:{...saved.device,prefs:{...saved.device?.prefs,...loadLocal('prefs',{})}},stateBootstrapPass:'v850-user-state-bootstrap-pass'};
 }
 async stateForQuery(){return this.app?.state?.serverStateHydrated?this.app.state:(await this.userData()).shared;}
 async preference(){const [policy,display]=await loadLocalStates(['library-adult-tags','library-display']);return{showAdultWorks:true,...display,adultTags:policy?.tags??['19세']};}
 async select(p,signal,{facets=false}={}){
  for(let retry=0;retry<3;retry++){check(signal);if(this.disposed)throw cancelled();const revision=this.serial;
   const [books,state,preference]=await Promise.all([this.books(),this.stateForQuery(),this.preference()]);check(signal);
   if(revision!==this.serial)continue;if(this.disposed)throw cancelled();
   const snapshot=this.catalogSnapshot?.rows===books?this.catalogSnapshot:{rows:books};
   const selected=facets?this.facetSelection.get(snapshot,p,state,preference):{books:this.selection.select(snapshot,p,state,preference)};
   return{...selected,state,preference,revision,all:books,snapshot};
  }throw cancelled();
 }

 async cover(book){
  if(this.disposed||!book.hasLocalCover)return '';
  // Explicit cover references are immutable and can be shared by several TXT
  // records. Old records without a reference still use their own cache key.
  const sharedCoverKey=book.localCoverKey!==book.id ? book.localCoverKey : '';
  const key=sharedCoverKey ? JSON.stringify(['cover',sharedCoverKey])
   : JSON.stringify(['book',book.id,book.segmentPrefix||'',book.metadataVersion||0]);
  const cached=this.covers.get(key);
  if(cached){this.covers.delete(key);this.covers.set(key,cached);return cached.url;}
  if(this.coverReads.has(key))return this.coverReads.get(key);
  const pending=getLocalCover(book.id,{coverKey:sharedCoverKey}).then(blob=>{
   if(this.disposed||!blob)return '';
   const url=URL.createObjectURL(blob);this.covers.set(key,{url,size:blob.size});this.coverBytes+=blob.size;
   while(this.covers.size>100||this.coverBytes>64*1024**2){const oldest=this.covers.keys().next().value;if(oldest===key)break;const previous=this.covers.get(oldest);this.covers.delete(oldest);this.coverBytes-=previous.size;URL.revokeObjectURL(previous.url);}
   return url;
  }).finally(()=>{if(this.coverReads.get(key)===pending)this.coverReads.delete(key);});
  this.coverReads.set(key,pending);return pending;
 }
 async page(books,p,{covers=false,limit=100,signal}={}){
  const size=Math.max(1,Math.min(2000,Number(p.get('limit'))||limit)),focus=p.get('focusNovelId'),index=focus?books.findIndex(b=>b.id===focus):-1;
  const start=p.has('offset')?offset(p):index>=0?Math.floor(index/size)*size:offset(p),slice=books.slice(start,start+size);
  const items=[];
  for(let i=0;i<slice.length;i+=8){
   check(signal);if(this.disposed)throw cancelled();
   const batch=slice.slice(i,i+8);
   if(!covers){items.push(...batch.map(localCatalogBook));continue;}
   const descriptions=await readLocalShelfDescriptions(batch,{signal});
   check(signal);if(this.disposed)throw cancelled();
   items.push(...batch.map(book=>({...localCatalogBook(book),description:descriptions.get(book.id)})));
  }
  check(signal);if(this.disposed)throw cancelled();
  return{success:true,items,total:books.length,offset:start,limit:size,nextCursor:start+size<books.length?cursor(start+size):'',hasMore:start+size<books.length,snapshotRevision:'local-'+this.serial,focus:focus?{found:index>=0,index,offset:start}:null};
 }
 async request(path,options={}){
  check(options.signal);if(this.disposed)throw cancelled();
  const u=new URL(path,location.origin),p=u.searchParams,route=u.pathname,method=String(options.method||'GET').toUpperCase(),body=options.body||{};
  if(u.origin!==location.origin)throw fail('로컬 리더에서는 외부 요청을 지원하지 않습니다.');
  if(route==='/api/user-access/snapshot')return{...localSnapshot(),subAdminAllowed:true,personalTrashAccessAllowed:false,metadataAccessAllowed:true,downloadAllowed:true,trashAccessAllowed:true,trashPermanentDeleteAllowed:true,featurePermissions:{variantEdit:false},appPermissions:{subAdmin:true,metadataAccess:true,trashAccess:true}};
  if(['/api/user-state','/api/user-state/bootstrap'].includes(route)&&method==='GET')return this.userData();
  if(route==='/api/library/display-preference'){if(method!=='GET')await updateLocalState('library-display',current=>({...current,showAdultWorks:body.showAdultWorks!==false}));return{success:true,preference:await this.preference(),policyRevision:'local'};}
  if(route==='/api/library/adult-tags'){
   let policy=await loadLocalState('library-adult-tags')||{tags:['19세'],revision:'initial'};
   if(method!=='GET'){
    if(!Array.isArray(body.tags)||body.tags.length>64||body.tags.some(tag=>typeof tag!=='string'||!tag.trim()||tag.length>100))throw fail('태그 목록을 확인하세요.');
    policy=await updateLocalState('library-adult-tags',current=>{if(!current.revision)current={tags:['19세'],revision:'initial'};if(body.expectedRevision!==current.revision)throw Object.assign(fail('다른 창에서 설정이 변경되었습니다. 다시 불러온 뒤 저장하세요.'),{status:409});return{tags:[...new Set(body.tags.map(tag=>tag.normalize('NFKC').trim().replace(/^#+/,'').replace(/\s+/g,' ').toLocaleLowerCase('ko-KR')))],revision:crypto.randomUUID()};});
   }return{success:true,policy};
  }
  if(route==='/api/novels/shelf/shuffle')return{success:true,ok:true,seed:String(Date.now()),shuffle:{allowed:true,remainingMs:0,nextAllowedAt:0,cooldownMs:0}};
  if(route==='/api/novels/bulk-jobs'&&method==='GET')return{jobs:(await this.savedJobs()).filter(job=>!p.get('status')||p.get('status')===job.status)};
  if(['/api/novels/batch/move','/api/novels/batch/delete'].includes(route)){
   const deleting=route.endsWith('/delete'),items=body.items||[],targets=new Map(items.map(item=>[item.novelId,folderPath(item.targetCategoryPath)])),ids=[...targets.keys()];
   const changed=await mutateLocalBookRecords(ids,b=>b.localDeletedAt?null:deleting?{...b,localDeletedAt:Date.now()}:{...b,folderPath:targets.get(b.id)}),done=new Set(changed.map(b=>b.id));if(changed.length)this.invalidate();
   return{success:true,results:items.map(item=>({novelId:item.novelId,ok:done.has(item.novelId),status:done.has(item.novelId)?200:404}))};
  }
  if(['/api/novels/bulk-jobs/move','/api/novels/bulk-jobs/delete'].includes(route)&&method==='POST'){
   const action=route.split('/').at(-1),requestId=text(body.requestId)||crypto.randomUUID(),requestFingerprint=await fingerprint([action,body.selectionToken,[...new Set(body.excludeNovelIds||[])].sort(),folderPath(body.targetCategoryPath)]);
   const previous=(await this.savedJobs()).find(job=>job.requestId===requestId);if(previous){if(previous.requestFingerprint&&previous.requestFingerprint!==requestFingerprint)throw Object.assign(fail('같은 작업 ID의 내용이 변경되었습니다.'),{status:409,code:'LOCAL_JOB_CONFLICT'});return{job:previous};}
   const excluded=new Set(body.excludeNovelIds||[]),ids=this.selectionIds(body.selectionToken).filter(id=>!excluded.has(id));
   const job={id:crypto.randomUUID(),requestId,requestFingerprint,action,status:'completed',total:ids.length,processed:ids.length,succeeded:0,failed:0,skipped:0,metadata:{targetCategoryPath:body.targetCategoryPath},failures:[],failureTotal:0};
   const result=await mutateLocalBookRecords(ids,b=>b.localDeletedAt?null:action==='delete'?{...b,localDeletedAt:Date.now()}:{...b,folderPath:folderPath(body.targetCategoryPath)},{journal:changed=>({...job,succeeded:changed.length,skipped:ids.length-changed.length}),jobRequest:{id:requestId,fingerprint:requestFingerprint}});if(result.records.length)this.invalidate();return{job:result.job};
  }
  if(route.startsWith('/api/novels/bulk-jobs/')){await this.savedJobs();const id=route.split('/')[4],job=route.includes('/by-request/')?[...this.jobs.values()].find(j=>j.requestId===route.split('/').at(-1)):this.jobs.get(id);if(!job)throw Object.assign(fail('작업 결과를 찾을 수 없습니다.'),{status:404});return{job};}
  if(route==='/api/library/refresh')return{success:true};
  if(route==='/api/library/refresh/status')return{phase:'idle',running:false};
  if(route==='/api/novels/shelf/selection-token'&&method==='POST'){
   const query=new URLSearchParams();for(const[k,v]of Object.entries(body))for(const value of Array.isArray(v)?v:[v])query.append(k,value);
   const {books}=await this.select(query,options.signal),id=crypto.randomUUID();this.tokens.set(id,books.map(b=>b.id));this.tokenExpiries.set(id,Date.now()+3600000);while(this.tokens.size>4){const oldest=this.tokens.keys().next().value;this.tokens.delete(oldest);this.tokenExpiries.delete(oldest);}return{success:true,selectionToken:id,total:books.length,expiresAt:new Date(this.tokenExpiries.get(id)).toISOString()};
  }
  const token=/^\/api\/novels\/shelf\/selection-token\/([^/]+)\/(items|refresh|release)$/.exec(route);
  if(token){
   if(token[2]==='release'){this.tokens.delete(token[1]);this.tokenExpiries.delete(token[1]);return{success:true};}
   const ids=this.selectionIds(token[1],{renew:token[2]==='refresh'}),expiresAt=new Date(this.tokenExpiries.get(token[1])).toISOString();
   if(token[2]==='refresh')return{success:true,selectionToken:token[1],total:ids.length,expiresAt};
   const excluded=new Set(p.getAll('exclude')),selected=ids.filter(id=>!excluded.has(id)),start=offset(p),limit=Number(p.get('limit'))||500;
   return{success:true,selectionToken:token[1],expiresAt,items:selected.slice(start,start+limit).map(id=>({id,novelId:id})),ids:selected.slice(start,start+limit),total:selected.length,offset:start,nextOffset:start+limit<selected.length?start+limit:null};
  }
  if(['/api/novels','/api/novels/tree','/api/novels/shelf','/api/novels/shelf/selection'].includes(route)){
   const selected=await this.select(p,options.signal);let books=selected.books;
   if(route.endsWith('/tree')&&p.get('scope')==='focus')books=books.filter(b=>folderPath(b.folderPath)===folderPath(p.get('folderPath')));
   let titleIndex=this.titleIndexCache.get(books);if(!titleIndex){titleIndex=buildShelfTitleIndex(books);this.titleIndexCache.set(books,titleIndex);}const initial=p.get('titleInitial'),group=titleIndex.find(item=>item.key===initial);if(group&&!p.has('offset'))p.set('offset',String(group.index));
   const page=await this.page(books,p,{covers:route.endsWith('/shelf'),signal:options.signal});if(selected.revision!==this.serial)throw cancelled();
   const counts=this.scopeCounts.get(selected.all,selected.state,selected.preference,selected.snapshot);
   return{...page,titleIndex,titleJump:initial?{key:initial,found:!!group,index:group?.index??-1}:null,novels:page.items,counts,ids:page.items.map(b=>b.id)};
  }
  if(route.startsWith('/api/novels/shelf/filter')){
   const context=(()=>{try{return JSON.parse(p.get('facetContext')||'{}');}catch{return{};}})(),query=new URLSearchParams();query.set('scope',context.scope||'all');query.set('q',context.query||context.q||'');
   const names={publicationStatuses:'status',authors:'author',categories:'category',tags:'tag',metadataStatuses:'metadataStatus',metadataProviderIds:'metadataProvider',folderPaths:'folder',excludedPublicationStatuses:'excludeStatus',excludedTags:'excludeTag',excludedFolderPaths:'excludeFolder'};for(const[k,name]of Object.entries(names))for(const v of context.filters?.[k]||[])query.append(name,v);
   const {books,state,facets}=await this.select(query,options.signal,{facets:true});
   if(route.endsWith('/filters'))return{success:true,total:books.length,facets,userTags:state.userTags||[],tagPage:{total:facets.tags.length,hasMore:false,nextCursor:''},facetTotals:Object.fromEntries(Object.entries(facets).map(([k,v])=>[k,v.length]))};
   const kind=route.endsWith('filter-folders')?'folders':route.endsWith('filter-tags')?'tags':p.get('kind'),all=(facets[kind]||facets[{status:'publicationStatuses',author:'authors',category:'categories',metadataStatus:'metadataStatuses',metadataProvider:'metadataProviderIds'}[kind]]||[]).filter(item=>(!p.get('q')||item.value.toLocaleLowerCase().includes(p.get('q').toLocaleLowerCase()))&&item.count>=Number(p.get('minCount')||1)),start=offset(p),limit=Number(p.get('limit'))||500;
   return{items:all.slice(start,start+limit),total:all.length,offset:start,nextOffset:start+limit<all.length?start+limit:null,nextCursor:start+limit<all.length?cursor(start+limit):'',hasMore:start+limit<all.length};
  }
  // Keep the old local API usable for a tab running a cached client.
  if(route.startsWith('/api/library/personal-trash')){
   if(method==='GET'){const books=await this.books(),items=books.filter(b=>b.localHiddenAt&&!b.localDeletedAt&&(!p.get('query')||b.title.includes(p.get('query')))),start=offset(p),limit=Number(p.get('limit'))||80;return{items:items.slice(start,start+limit).map(localCatalogBook),total:items.length,nextOffset:start+limit<items.length?start+limit:null};}
   const selectedIds=body.selectionToken?this.selectionIds(body.selectionToken):null,excluded=new Set(body.excludeNovelIds||[]);
   const folder=folderPath(body.categoryPath),ids=selectedIds?selectedIds.filter(id=>!excluded.has(id)):body.ids||body.novelIds||[body.novelId].filter(Boolean);
   await mutateLocalBookRecords(body.categoryPath?[]:ids,b=>b.localDeletedAt?null:({...b,localHiddenAt:route.endsWith('/restore')?0:Date.now()}),body.categoryPath?{selectFolder:folder}:{});this.invalidate();return{success:true};
  }
  if(route==='/api/trash'&&method==='GET'){
   const all=(await this.books()).filter(b=>localBookTrashedAt(b)&&(!p.get('q')||[b.title,b.fileName,b.folderPath].join(' ').toLocaleLowerCase().includes(p.get('q').toLocaleLowerCase())));
   const sort=p.get('sort');all.sort((a,b)=>sort==='title'?a.title.localeCompare(b.title):sort==='path'?[a.folderPath,a.fileName].join('/').localeCompare([b.folderPath,b.fileName].join('/')):sort==='deleted_asc'?localBookTrashedAt(a)-localBookTrashedAt(b):localBookTrashedAt(b)-localBookTrashedAt(a));
   const revision=JSON.stringify(all.map(b=>[b.id,localBookTrashedAt(b)])),start=offset(p),limit=Math.max(1,Math.min(200,Number(p.get('limit'))||80));
   return{success:true,revision,items:all.slice(start,start+limit).map(b=>({id:b.id,trashId:b.id,title:b.title,originalRelativePath:[b.folderPath,b.fileName].filter(Boolean).join('/'),deletedAt:localBookTrashedAt(b),type:'file',size:b.size})),total:all.length,nextOffset:start+limit<all.length?start+limit:null,offset:start,hasMore:start+limit<all.length};
  }
  if(route==='/api/trash/usage'){const ids=p.getAll('id'),items=(await this.books()).filter(b=>localBookTrashedAt(b)&&(!ids.length||ids.includes(b.id))).map(b=>({id:b.id,bytes:b.size,sizeBytes:b.size,fileCount:1,sizeExact:true}));return{success:true,totalBytes:items.reduce((n,b)=>n+b.bytes,0),sizeExact:true,items};}
  if(route==='/api/trash/batch/restore'||route==='/api/trash/batch/permanent-delete'){
   const ids=[...new Set(body.trashIds||[])].slice(0,100);
   const results=[];
   if(route.endsWith('/restore')){const changed=await mutateLocalBookRecords(ids,restoreTrashedBook),restored=new Set(changed.map(b=>b.id));for(const trashId of ids)results.push({trashId,ok:restored.has(trashId)});}
   else for(const trashId of ids){try{await deleteLocalBook(trashId,{requireTrashed:true});results.push({trashId,ok:true});}catch(error){results.push({trashId,ok:false,message:error.message});}}
   this.invalidate();const successCount=results.filter(r=>r.ok).length;return{success:true,results,successCount,failureCount:ids.length-successCount};
  }
  const trash=/^\/api\/trash\/([^/]+)(?:\/(restore))?$/.exec(route);
  if(trash){const book=await getLocalBookRecord(trash[1]);check(options.signal);if(!localBookTrashedAt(book))throw fail('휴지통 항목을 찾을 수 없습니다.');if(trash[2]==='restore'){const changed=await mutateLocalBookRecords([trash[1]],restoreTrashedBook);if(!changed.length)throw fail('휴지통 항목을 찾을 수 없습니다.');}else if(method==='DELETE')await deleteLocalBook(trash[1],{requireTrashed:true});this.invalidate();return{success:true,originalRelativePath:[book.folderPath,book.fileName].filter(Boolean).join('/')};}
  const match=/^\/api\/novels\/(local-[a-f0-9]{64})(?:\/(meta|episodes|rename|move|metadata))?$/.exec(route);
  if(match){
   const id=match[1],action=match[2],book=await (action==='meta'?getLocalBook(id):getLocalBookRecord(id));check(options.signal);if(!book)throw fail('로컬 작품을 찾을 수 없습니다.');
   if(action==='meta')return{novel:{...localCatalogBook(book),coverUrl:await this.cover(book)}};
   if(action==='episodes')return{novel:localCatalogBook(book),episodes:[]};
   if(action==='rename'&&method==='PATCH'){if(!text(body.title))throw fail('제목을 입력해 주세요.');const changed=await updateLocalBookMetadata(id,{title:text(body.title)},{expectedVersion:Number(book.metadataVersion)||0});this.invalidate();return{success:true,novel:localCatalogBook(changed)};}
   if(action==='move'&&method==='PATCH'){const changed=await mutateLocalBookRecords([id],b=>b.localDeletedAt?null:{...b,folderPath:folderPath(body.targetCategoryPath)});if(!changed.length)throw fail('작품이 삭제되었거나 변경되었습니다.');this.invalidate();return{success:true,novel:localCatalogBook(changed[0])};}
   if(!action&&method==='DELETE'){await mutateLocalBookRecords([id],b=>b.localDeletedAt?null:{...b,localDeletedAt:Date.now()});this.invalidate();return{success:true};}
  }
  if(route==='/api/folders/rename'||route==='/api/folders/move'||route==='/api/folders'&&method==='DELETE'){
   const from=folderPath(body.categoryPath),to=route.endsWith('/rename')?[...from.split('/').slice(0,-1),text(body.newName)].filter(Boolean).join('/'):[folderPath(body.targetCategoryPath),from.split('/').at(-1)].filter(Boolean).join('/');
   if(!from||route.endsWith('/rename')&&!text(body.newName)||to.startsWith(from+'/'))throw fail('폴더 경로를 확인하세요.');
   if(method!=='DELETE'&&to===from)return{success:true,unchanged:true};
   const changed=await mutateLocalBookRecords([],b=>method==='DELETE'?{...b,localDeletedAt:Date.now()}:{...b,folderPath:to+folderPath(b.folderPath).slice(from.length)},{selectFolder:from});if(changed.length)this.invalidate();return{success:true,changedCount:changed.length,unchanged:!changed.length};
  }
  if(route==='/api/site-languages')return{items:[],languages:[]};
  return super.request(path,options);
 }
}
