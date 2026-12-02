import {canUseLibraryAction} from './library-list-actions.mjs';
import {showConfirmDialog} from './ui/dialog-prompts.mjs';
import {getStorageScope} from '../core/storage.mjs';
import {clearCurrentIfDeletedRuntime} from './library-action-orchestrator.mjs';
import {isCurrentDeletedByTarget} from './library-mutation-actions.mjs';

export function canDeleteVariantFile(app,item){
  return !!(item?.id&&!item.isMultiFile&&!item.isVirtualEpisodeGroup&&typeof app?.api?.deleteNovel==='function'&&canUseLibraryAction(app,{type:'novel',novel:item},'delete'));
}
export async function deleteVariantFile(app,item,{confirm=showConfirmDialog,returnFocus}={}){
  if(!canDeleteVariantFile(app,item))throw Error('이 파일을 삭제할 권한이 없거나 삭제 가능한 원본 파일을 찾지 못했습니다.');
  const scope=getStorageScope(),actor=app.state.userAccessSnapshot?.userId;
  const id=String(item.id),path=String(item.relativePath||[item.categoryPath,item.fileName||item.title].filter(Boolean).join(' / '));
  if(!await confirm({title:'라이브러리 파일 삭제',message:path+'\n\n'+'선택한 파일만 휴지통으로 이동합니다. 다른 판본은 유지됩니다.',confirmLabel:'파일 삭제',danger:true,returnFocus}))return null;
  if(getStorageScope()!==scope||app.state.userAccessSnapshot?.userId!==actor)throw Object.assign(Error('취소됨'),{name:'AbortError'});
  // Server authorization is checked again by the existing file operation route.
  // A lost response never triggers an automatic destructive replay.
  try{
    const result=await app.api.deleteNovel(id);
    if(result?.success!==true||result.trashed!==true||String(result.novelId)!==id||!result.trashId)throw Object.assign(Error('서버 응답 형식이 올바르지 않습니다.'),{code:'INVALID_JSON_RESPONSE'});
    if(getStorageScope()===scope&&app.state.userAccessSnapshot?.userId===actor)clearCurrentIfDeletedRuntime(app,{type:'novel',novel:{id}},{isCurrentDeletedByTarget});
    return result;
  }catch(error){
    if(!error.status||error.status>=500||error.status===408||error.operationApplied)error.resultUnknown=true;
    throw error;
  }
}
export async function refreshAfterVariantDelete(app,deps={}){
  app.state.libraryShelfFacetsLoaded=false;
  try{await app.library?.loadShelf?.({reset:true,preserveScroll:true,preserveLoadedWindow:true,source:'variant-file-deleted'});}
  catch{deps.toast?.(app,'warn','라이브러리 파일 삭제','파일은 삭제됐지만 목록 갱신에 실패했습니다');}
}
