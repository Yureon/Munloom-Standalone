import {persistBookData} from '../state/app-state.mjs';
import {persistAndSync} from './bookmarks/model.mjs';
import {captureSyncContext,abortedSyncResult} from './sync/sync-context.mjs';
import {toast} from './ui.mjs';

// The caller may remove a card immediately, but success is shown only after
// persistence. A failed write restores this edit without undoing a later edit.
export function syncRecentEdit(app, recentChanges, {beforeRecents} = {}) {
  const context=captureSyncContext(app),afterRecents=app.state.recents;
  const request=(async()=>{
  let result;
  try {
    result=await persistAndSync(app,{fields:[],recentChanges});
    if(!context.isCurrent())return abortedSyncResult();
    if(result?.synced!==true)throw result?.error || new Error('서버 동기화에 실패했습니다.');
    toast(app,'info','최근 항목','목록에서 제거했습니다.');
    return result;
  } catch(error) {
    if(!context.isCurrent())return abortedSyncResult();
    if(Array.isArray(beforeRecents) && app.state.recents===afterRecents){
      app.state.recents=beforeRecents;
      persistBookData(app.state);
    }
    app.library?.render?.({source:'recent-sync-failed',followActive:false});
    toast(app,'error','최근 항목 동기화 실패','서버 동기화에 실패했습니다.');
    // A server shelf card may not exist in this device's old recents array.
    // Reload that shelf on failure so its optimistic removal is undone too.
    if(app.state.libraryViewMode==='shelf' && app.state.libraryShelfScope==='recent'){
      try {await app.library?.load?.({source:'recent-sync-failed',preserveScroll:true});}catch{}
    }
    return {...(result || {}),synced:false,reason:result?.reason || 'request-failed',error};
  }
  })();
  app.state.recentEditSyncRequest=request;
  return request.finally(()=>{if(context.isCurrent() && app.state.recentEditSyncRequest===request)app.state.recentEditSyncRequest=null;});
}
