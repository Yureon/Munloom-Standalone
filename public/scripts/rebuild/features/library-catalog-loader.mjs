export const LIBRARY_ACCESS_CACHE_LAZY_PASS='v595-library-access-cache-lazy-pass';
export const LIBRARY_ACCESS_SNAPSHOT_NONBLOCKING_PASS='v612-library-access-snapshot-nonblocking-pass';
export const LIBRARY_CATALOG_LOADER_PASS='v298-library-catalog-loader-pass';
export const LIBRARY_CATALOG_LOADER_V389_PASS='v389-library-catalog-loader-pass';
export const TXT_READER_MULTI_ACCESS_SNAPSHOT_CACHE_PURGE_PASS='v389-reader-access-snapshot-cache-purge-pass';
export const TXT_READER_MULTI_REVOKED_CURRENT_READER_PASS='v392-reader-access-revoked-current-reader-pass';
export const LIBRARY_METADATA_ACCESS_UI_PASS='v588-library-metadata-access-ui-pass';
const ACCESS_SNAPSHOT_STORAGE_KEY='txt-reader.multi.userAccessSnapshot.v1';
let reconcileImport=null;
function loadReconcile(){if(!reconcileImport)reconcileImport=import('./library-access-reconcile.mjs').catch(error=>{reconcileImport=null;throw error});return reconcileImport}
export function hasMetadataAccessPermission(s={}){return!!(s?.userId&&(s.metadataAccessAllowed===true||s.appPermissions?.metadataAccess===true))}
export function syncLibraryMetadataAccessUi(app,s=app?.state?.userAccessSnapshot||null){const allowed=hasMetadataAccessPermission(s||{});for(const el of[app?.els?.libraryMetadataPageLink,app?.els?.listActionMetadata])if(el){const visible=allowed&&!(app.isLocalLibrary&&el===app.els.libraryMetadataPageLink);el.hidden=!visible;el.setAttribute?.('aria-hidden',String(!visible));el.dataset.metadataAccessPermissionPass=LIBRARY_METADATA_ACCESS_UI_PASS}if(app?.state)app.state.metadataAccessAllowed=allowed;return{allowed,pass:LIBRARY_METADATA_ACCESS_UI_PASS}}
function getStoredAccessSignature(userId){try{const raw=localStorage.getItem(`${ACCESS_SNAPSHOT_STORAGE_KEY}:${userId||'anonymous'}`);return raw?String(JSON.parse(raw)?.signature||''):''}catch{return''}}
function setStoredAccessSignature(s,signature){try{localStorage.setItem(`${ACCESS_SNAPSHOT_STORAGE_KEY}:${s.userId||'anonymous'}`,JSON.stringify({signature,userId:s.userId||'',accessVersion:s.accessVersion||1,accessibleNovelCount:s.accessibleNovelCount||0,updatedAt:Date.now(),purge:null}))}catch{}}
export const isAllNovelsAccessible=s=>s?.allNovelsAccessible===true||s?.libraryAccess?.mode==='all';
export const buildAccessSignature=s=>String(s?.accessSignature||`${s?.userId||''}:${s?.accessVersion||1}:${isAllNovelsAccessible(s)?'all':s?.libraryAccess?.mode||'restricted'}`);
export const isNovelAllowedBySnapshot=(s={},id='')=>!id||isAllNovelsAccessible(s)||(Array.isArray(s.accessibleNovelIds)&&s.accessibleNovelIds.includes(String(id)));
async function reconcileReaderAccessSnapshot(app,deps={}){
  if(!app?.api||typeof app.api.userAccessSnapshot!=='function')return null;
  const state=app.state,userId=String(state.userId||''),request={};
  state.userAccessSnapshotRequest=request;
  const valid=()=>app.state===state&&state.userAccessSnapshotRequest===request&&String(state.userId||'')===userId;
  try{
    const s=await app.api.userAccessSnapshot({noRedirect:true});
    if(!valid()||!s||s.ok===false||!s.userId||(userId&&String(s.userId)!==userId))return null;
    const signature=buildAccessSignature(s),previous=getStoredAccessSignature(s.userId);
    state.userAccessSnapshot=s;state.userAccessSnapshotPass=LIBRARY_ACCESS_SNAPSHOT_NONBLOCKING_PASS;
    syncLibraryMetadataAccessUi(app,s);
    if(globalThis.document?.dispatchEvent&&typeof globalThis.CustomEvent==='function')globalThis.document.dispatchEvent(new CustomEvent('txt-reader:user-access-updated',{detail:{accessVersion:s.accessVersion||0}}));
    if(!isAllNovelsAccessible(s)&&(!previous||previous!==signature)){
      const detail=Promise.resolve().then(()=>valid()?app.api.userAccessSnapshot({noRedirect:true,includeNovelIds:true}):null);
      detail.catch(()=>{});
      const operation=loadReconcile().then(({reconcileRestrictedAccessDetails})=>reconcileRestrictedAccessDetails(app,s,signature,deps,detail,valid)).catch(error=>{
        if(valid())state.userAccessSnapshotError=error?.message||String(error);
        return null;
      });
      state.userAccessReconcilePromise=operation;
    }else{
      state.userAccessReconcilePromise=null;
      setStoredAccessSignature(s,signature);
    }
    return s;
  }catch(error){
    if(valid())state.userAccessSnapshotError=error?.message||String(error);
    return null;
  }
}
export async function loadLibraryCatalogRuntime(app,options={},deps={}){const opts=options&&typeof options==='object'?options:{},source=String(opts.source||'library-load');if(typeof app.api?.get==='function'&&!(opts.adultPreferencePrepared===true&&app.state.libraryAdultPreferenceReady===true))await(await import('./library-adult-display.mjs')).restoreLibraryAdultPreference(app);const accessSnapshotPromise=reconcileReaderAccessSnapshot(app,deps);if(app?.state)app.state.userAccessSnapshotPromise=accessSnapshotPromise;if(app?.state?.libraryViewMode==='shelf'&&typeof deps.loadShelfPage==='function'){deps.status?.(app,'sync','서재 불러오는 중…');const result=await deps.loadShelfPage(app,{reset:true,source,preserveScroll:opts.preserveScroll===true,preserveLoadedWindow:opts.preserveLoadedWindow===true,preserveLiveScroll:opts.preserveLiveScroll===true,preserveExcludeNovelIds:Array.isArray(opts.preserveExcludeNovelIds)?opts.preserveExcludeNovelIds:[]});deps.status?.(app,'sync','서재 동기화 완료');return app.state.libraryShelfItems||result}if(typeof deps.loadFullCatalog==='function')return deps.loadFullCatalog(app,{source,resetScroll:!!opts.resetScroll,scrollAnchor:opts.scrollAnchor||null});throw Error('파일 탐색 로더가 연결되지 않았습니다.')}
