import { createEl } from '../core/utils.mjs';
import {getSharedLibraryFocusedPath,setSharedLibraryFocusedPath} from './library-focused-path.mjs';
import { persistLibraryUi } from '../state/app-state.mjs';

export const LIBRARY_EMPTY_RENDERER_PASS = 'v297-library-empty-renderer-pass';

export function renderLibraryEmptyStateRuntime(app, box, options = {}, deps = {}) {
  if (!box) return false;
  box.classList.remove('library-virtual-active');
  delete box.dataset.libraryVirtualActive;
  if (app?.state) app.state.libraryVirtualWindowRenderCache = null;
  box.replaceChildren(createLibraryFileEmptyState(app));
  if (options.resetScroll) box.scrollTop = 0;
  deps.recordLibraryVirtualRender?.(app, {
    mode:'full',
    kind:'informational-empty-state',
    blocking:false,
    reason:'empty-list',
    rowCount:0,
    renderedRows:0,
    source:options.source,
    at:Date.now()
  });
  box.classList.remove('novel-list-rendering');
  return true;
}


export function createLibraryFileEmptyState(app) {
  const state=app.state;
  const hasSearch=!!String(state.libraryFilter||'').trim();
  const focused=!!getSharedLibraryFocusedPath(state);
  const actions=createEl('div',{class:'library-empty-actions'});
  const clearSearch=()=>{
    state.libraryFilter='';
    if(app.els?.search)app.els.search.value='';
    persistLibraryUi(state);
  };
  if(hasSearch){
    const clear=createEl('button',{type:'button',text:'검색 지우기'});
    clear.addEventListener('click',()=>{
      clearSearch();
      app.library?.render?.({source:'empty-clear-search',resetScroll:true});
    });
    actions.append(clear);
  }
  if(focused){
    const all=createEl('button',{type:'button',text:'최상위 폴더 보기'});
    all.addEventListener('click',()=>{
      setSharedLibraryFocusedPath(state,'',{mirrorTree:true,mirrorExplorer:true});
      clearSearch();
      Promise.resolve(app.library?.loadFullCatalog?.({source:'empty-show-all',folderPath:'',force:true,resetScroll:true}))
       .catch(error=>{message.textContent=error?.message||'최상위 폴더를 불러오지 못했습니다.';});
    });
    actions.append(all);
  }
  const message=createEl('span',{text:hasSearch?'검색어를 지우면 현재 폴더의 목록으로 돌아갑니다.':'라이브러리 접근 범위와 폴더 상태를 확인해 주세요.'});
  return createEl('div',{class:'list-empty-state'},[
    createEl('strong',{text:hasSearch?'검색 결과가 없습니다.':'표시할 작품이 없습니다.'}),
    message,actions.children.length?actions:null
  ]);
}
