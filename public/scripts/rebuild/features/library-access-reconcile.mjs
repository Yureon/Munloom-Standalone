import { persistBookData, persistProgress } from '../state/app-state.mjs';
import { purgeReaderCacheOutsideAllowedNovelIds, purgeSearchCacheManifestOutsideAllowedNovelIds } from './reader/cache-store.mjs';
import { clearLibraryBulkSelectionState } from './library-bulk-selection.mjs';
import { filterLocalStateForAllowedNovelIds } from './library-access-state-filter.mjs';

const ACCESS_SNAPSHOT_STORAGE_KEY='txt-reader.multi.userAccessSnapshot.v1';
const REVOKED_READER_PASS='v392-reader-access-revoked-current-reader-pass';
export const LIBRARY_ACCESS_RECONCILE_LAZY_PASS='v860-library-access-state-boundary-pass';

function setStoredAccessSignature(snapshot,signature,purge){
  try{localStorage.setItem(`${ACCESS_SNAPSHOT_STORAGE_KEY}:${snapshot.userId||'anonymous'}`,JSON.stringify({signature,userId:snapshot.userId||'',accessVersion:snapshot.accessVersion||1,accessibleNovelCount:snapshot.accessibleNovelCount||0,updatedAt:Date.now(),purge:{removed:purge.removed||0,bytes:purge.bytes||0,stateRemoved:purge.state?.removedTotal||0}}))}catch{}
}

function pruneRuntimeLibraryState(app, allowedNovelIds = []) {
  const allowed = new Set((Array.isArray(allowedNovelIds) ? allowedNovelIds : []).map(value => String(value || '')).filter(Boolean));
  const before = {
    novels:Array.isArray(app?.state?.novels) ? app.state.novels.length : 0,
    shelfItems:Array.isArray(app?.state?.libraryShelfItems) ? app.state.libraryShelfItems.length : 0,
    novelMap:app?.state?.novelById instanceof Map ? app.state.novelById.size : 0
  };
  if (Array.isArray(app?.state?.novels)) app.state.novels = app.state.novels.filter(item => allowed.has(String(item?.id || '')));
  if (app?.state) app.state.libraryShelfCardRevision=null;
  if (Array.isArray(app?.state?.libraryShelfItems)) app.state.libraryShelfItems = app.state.libraryShelfItems.filter(item => allowed.has(String(item?.id || '')));
  if (app?.state?.novelById instanceof Map) app.state.novelById = new Map(Array.from(app.state.novelById.entries()).filter(([id]) => allowed.has(String(id))));
  const after = {
    novels:Array.isArray(app?.state?.novels) ? app.state.novels.length : 0,
    shelfItems:Array.isArray(app?.state?.libraryShelfItems) ? app.state.libraryShelfItems.length : 0,
    novelMap:app?.state?.novelById instanceof Map ? app.state.novelById.size : 0
  };
  return { before, after, removed:Object.fromEntries(Object.keys(before).map(key => [key, Math.max(0, before[key] - after[key])])) };
}

async function persistRestrictedLocalState(app) {
  const result = { bookDataSaved:false, progressSaved:false, progressError:'' };
  try { persistBookData(app.state); result.bookDataSaved = true; } catch (error) { result.bookDataError = error?.message || String(error); }
  try {
    const pending = persistProgress(app.state, { immediate:true });
    const progressResult = pending?.persistencePromise ? await pending.persistencePromise : pending;
    result.progressSaved = progressResult?.localSaved !== false && !progressResult?.idbError;
    if (progressResult?.idbError) result.progressError = progressResult.idbError?.message || String(progressResult.idbError);
  } catch (error) { result.progressError = error?.message || String(error); }
  return result;
}

export function closeCurrentReaderForRevokedAccess(app,snapshot,deps={}){
  const current=app?.state?.current,novelId=current?.novel?.id||current?.novelId||'';
  if(!novelId||snapshot.accessibleNovelIds.includes(String(novelId)))return false;
  const abort=app.state.chunkFetchAbort;abort?.abort?.();
  Object.assign(app.state,{current:null,readerSessionId:(Number(app.state.readerSessionId)||0)+1,chunkFetchAbort:null,readerFolderManifest:null,readerFolderManifestRequest:null,readerBlockManifest:null,readerBlockManifestRequest:null,currentChunks:[],chunkWindow:null,virtualDocument:null});
  if(app.els?.reader)app.els.reader.style.display='none';if(app.els?.empty)app.els.empty.style.display='flex';if(app.els?.toolbarTitle)app.els.toolbarTitle.textContent='소설을 선택하세요';
  deps.status?.(app,'reader','접근 권한이 변경되어 현재 작품을 닫았습니다.');deps.toast?.(app,'warn','접근 권한 변경','현재 열람 중이던 작품의 접근 권한이 회수되어 목록으로 돌아왔습니다.');
  app.state.userAccessRevokedCurrentReader={pass:REVOKED_READER_PASS,novelId,userId:snapshot.userId||'',accessVersion:snapshot.accessVersion||1,at:Date.now()};return true;
}

export async function reconcileRestrictedAccessDetails(app,baseSnapshot,signature,deps={},detailRequest=null,isCurrent=()=>true){
  const state=app.state,userId=String(state.userId||''),snapshot=state.userAccessSnapshot;
  const valid=()=>isCurrent()&&app.state===state&&String(state.userId||'')===userId&&state.userAccessSnapshot===snapshot;
  const detailed=await(detailRequest||app.api.userAccessSnapshot({noRedirect:true,includeNovelIds:true}));
  if(!valid()||!detailed||detailed.ok===false||!Array.isArray(detailed.accessibleNovelIds)||String(detailed.userId||'')!==String(baseSnapshot.userId||''))return null;
  const allowed=detailed.accessibleNovelIds;
  const readerClosed=closeCurrentReaderForRevokedAccess(app,detailed,deps);
  const stateFilter=filterLocalStateForAllowedNovelIds(app.state,allowed);
  const runtime=pruneRuntimeLibraryState(app,allowed);
  const bulkSelection=clearLibraryBulkSelectionState(app,{force:true,reason:'access-version-changed'});
  const persistence=await persistRestrictedLocalState(app);
  if(!valid())return null;
  // Keep an in-flight database purge scoped to its original account even if
  // the active app changes while IndexedDB is opening or iterating records.
  const cacheApp={state:{userId:baseSnapshot.userId,userAccessSnapshot:{userId:baseSnapshot.userId,accessVersion:detailed.accessVersion}}};
  const reader=await purgeReaderCacheOutsideAllowedNovelIds(cacheApp,allowed,{allAccessVersionsForUser:true});
  if(!valid())return null;
  const search=reader?.available===false
    ? await purgeSearchCacheManifestOutsideAllowedNovelIds(cacheApp,allowed)
    : {available:reader?.available!==false,removed:Number(reader?.searchManifestsRemoved)||0,affectedNovels:reader?.affectedNovels||[],reusedReaderPurge:true};
  if(!valid())return null;
  const purge={...reader,reader,search,state:stateFilter,runtime,bulkSelection,persistence,readerClosed,removed:(Number(reader?.removed)||0)+(Number(search?.removed)||0),bytes:Number(reader?.bytes)||0,pass:LIBRARY_ACCESS_RECONCILE_LAZY_PASS};
  if(purge.removed||stateFilter?.removedTotal)deps.status?.(app,'sync',`권한 변경 상태 정리 ${stateFilter?.removedTotal||0}개 · 캐시 ${purge.removed}개`);
  app.state.userAccessSnapshot={...baseSnapshot,...detailed};app.state.userAccessSnapshotPurge=purge;setStoredAccessSignature(detailed,detailed.accessSignature||signature,purge);return detailed;
}
