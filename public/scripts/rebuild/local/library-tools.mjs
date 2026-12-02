import {createEl} from '../core/utils.mjs';
import {getLocalBookRecord,subscribeLocalLibraryChanges} from './library-store.mjs';
import {localStorageCapacity,formatLocalStorageCapacity} from './storage-capacity.mjs';
import {exportLocalTxt} from './txt-export.mjs';
import {actionToast,toast} from '../features/ui.mjs';
import {localBookSnapshot} from './book-data.mjs';
import {getScopedStorageKey} from '../core/storage.mjs';
import {closeListActionSheet} from '../features/library-list-actions.mjs';
import {createLocalImportDialog} from './import-dialog.mjs';
import {createLocalForegroundRefresh} from './foreground-refresh.mjs';
import {watchLocalAppStatus} from '../core/offline-shell.mjs';
import {setSiteLanguageAttribute,setSiteLanguageText} from '../features/settings/site-language-runtime.mjs';
export async function installLocalLibraryTools(app){
 app.localLibraryToolsCleanup?.();
 const disposers=[],on=(node,type,fn,options)=>{node.addEventListener(type,fn,options);disposers.push(()=>node.removeEventListener(type,fn,options));};
 let disposed=false,capacityPending=null,capacityDirty=false,epubJob=null,downloadJob=null;
 const byId=id=>document.getElementById(id);
 byId('library-panel-title').textContent='로컬 서재';
 for(const id of ['library-scope-local','library-logout-btn']){const node=byId(id);if(node){node.hidden=true;node.setAttribute('data-local-unavailable','true');}}
 byId('library-server-page-link').hidden=false;
 const trash=byId('library-trash-btn');
 setSiteLanguageText(trash,'휴지통');
 setSiteLanguageAttribute(trash,'title','휴지통');
 setSiteLanguageAttribute(trash,'aria-label','휴지통');
 setSiteLanguageText(byId('library-trash-title').querySelector('[data-library-trash-label]'),'휴지통');
 setSiteLanguageText(byId('library-trash-description'),'로컬 서재');
 for(const id of ['list-action-delete','library-bulk-delete'])setSiteLanguageText(byId(id),'휴지통으로 이동');
 const add=byId('library-local-page-link');add.textContent='파일 추가';add.href='#';add.title='로컬 파일 가져오기';add.setAttribute('aria-label','로컬 파일 가져오기');
 const capacityFill=createEl('span');
 const meter=createEl('button',{type:'button',class:'library-filter-trigger local-capacity-trigger',title:'브라우저 저장 공간 사용률','aria-label':'브라우저 저장 공간 사용률'},[createEl('span',{'aria-hidden':'true',text:'▰'}),createEl('span',{class:'local-capacity-track','aria-hidden':'true'},capacityFill)]);
 byId('library-shelf-summary').after(meter);
 const updateCapacity=()=>{
  if(disposed||document.hidden)return;
  capacityDirty=true;
  if(!capacityPending)capacityPending=(async()=>{
   do{
    capacityDirty=false;
    const capacity=await localStorageCapacity();
    if(disposed||document.hidden)return;
    if(capacityDirty)continue;
    const info=formatLocalStorageCapacity(capacity);
    const percent=info?.percent??0;
    capacityFill.style.width=percent+'%';
    meter.title=info?`${Math.round(percent)}% · ${info.usage} / ${info.quota}`:'정보 없음';
    meter.setAttribute('aria-label','브라우저 저장 공간 사용률 · '+meter.title);
   }while(capacityDirty);
  })().finally(()=>capacityPending=null);
  return capacityPending;
 };
 const foreground=createLocalForegroundRefresh(async(catalog,active)=>{
  const revision=app.localBookDataRevision||0;
  await app.localBookDataWrite?.catch(()=>{});if(app.localPendingBookEdits?.length||!active()||revision!==(app.localBookDataRevision||0))return false;
  const {shared}=await app.api.userData();if(app.localPendingBookEdits?.length||!active()||revision!==(app.localBookDataRevision||0))return false;
  for(const field of ['favorites','bookmarks','recents','userTags','novelUserTags'])if(shared[field]!==undefined)app.state[field]=field==='favorites'?new Set(shared[field]):shared[field];
  app.state.localBookDataBaseline=localBookSnapshot(app.state);app.state.libraryShelfFacetsLoaded=false;
  if(catalog&&app.api.catalog!==null)app.api.invalidate();
  await app.library.load({source:'local-catalog-change',resetScroll:false,preserveScroll:true,preserveLoadedWindow:true});
  if(catalog&&active())void updateCapacity();return true;
 },{
  isEligible:()=>!app.localPendingBookEdits?.length,
  onError:error=>{if(!disposed)toast(app,'error','로컬 작품 정보를 불러오지 못했습니다.',error.message);}
 });
 const refresh=(catalog=true)=>foreground.request(catalog,{immediate:true});
 disposers.push(()=>foreground.dispose(),subscribeLocalLibraryChanges(change=>void foreground.request(change.kind==='catalog')));
 on(document,'txt-reader:local-catalog-changed',()=>void foreground.request());
 on(window,'storage',event=>{if(['favorites','bookmarks','recents','userTags','novelUserTags'].some(key=>event.key===getScopedStorageKey(key)))void foreground.request(false);});
 void import('./illustrated-preset-sync.mjs').then(m=>m.warmIllustratedPresets()).catch(()=>{});
 const importer=createLocalImportDialog({refresh,isDisposed:()=>disposed,readBooks:()=>app.api.books()});
 async function download(ids,book){
  if(ids.length>1){
   if(downloadJob)return;
   const job=downloadJob=new AbortController();
   const notice=actionToast(app,'info','선택 작품 다운로드',`ZIP 준비 중 · 0/${ids.length}`,{
    timeout:0,label:'중단',onAction:()=>job.abort()
   });
   const label=notice?.element.querySelector('.toast-msg');
   try{
    const {exportLocalTxtZip}=await import('./txt-zip.mjs');
    job.signal.throwIfAborted();
    const result=await exportLocalTxtZip(ids,{signal:job.signal,onProgress:({completed,total,name})=>{
     if(label)label.textContent=`${completed}/${total}개 처리 · ${name}`;
    }});
    if(result?.count&&!disposed)toast(app,'success','선택 작품 다운로드',`${result.count}개 작품의 ZIP을 준비했습니다.`);
    return result;
   }finally{notice?.close();downloadJob=null;}
  }
  if(!ids.length)return;
  book??=await getLocalBookRecord(ids[0]);
  if(book?.isComic)return(await import('./cbz-import.mjs')).exportLocalCbz(book.id);
  return exportLocalTxt(ids[0],{book});
 }
 on(document,'click',event=>{
  const button=event.target.closest?.('#library-local-page-link,#list-action-metadata,#list-action-download,#list-action-export-epub,#library-bulk-download');if(!button)return;
  event.preventDefault();event.stopImmediatePropagation();
  const run=async()=>{
   if(button.id==='library-local-page-link')return importer.open(add);
   if(button.id==='library-bulk-download'){let ids=[...app.state.libraryBulkSelectedNovelIds||[]];const token=app.state.libraryBulkFilterSelectionToken;if(token)ids=app.api.selectionIds(token).filter(id=>!app.state.libraryBulkFilterSelectionExcludedIds?.has(id));return download(ids);}
   const book=app.state.libraryActionTarget?.novel;if(!book?.id)return;
   closeListActionSheet(app);
   if(button.id==='list-action-download')return download([book.id],book);
   if(button.id==='list-action-export-epub'){
    if(epubJob)return;
    const job=epubJob=new AbortController();
    try{const {exportLocalEpub}=await import('./epub-export.mjs');return await exportLocalEpub(book.id,{signal:job.signal});}
    finally{epubJob=null;}
   }
   const {showLocalBookInfo}=await import('./book-presentation.mjs');return showLocalBookInfo(book);
  };void run().catch(error=>{if(!disposed&&error.name!=='AbortError')toast(app,'error','작업 실패',error.message);});
 },{capture:true});
 on(meter,'click',()=>importer.open(meter));
 on(document,'visibilitychange',()=>{if(!document.hidden)void updateCapacity();});
 on(document,'dragover',event=>{if(event.dataTransfer?.types.includes('Files'))event.preventDefault();});
 on(document,'drop',event=>{
  if(!event.dataTransfer?.files.length||importer.isOpen())return;
  event.preventDefault();importer.open(add,event.dataTransfer.files);
 });
 const cleanup=()=>{if(disposed)return;disposed=true;downloadJob?.abort();epubJob?.abort();importer.close();disposers.splice(0).forEach(fn=>fn());meter.remove();};
 app.localLibraryToolsCleanup=cleanup;
 on(window,'pagehide',event=>{if(event.persisted)return;cleanup();app.api.dispose();});
 void updateCapacity();
 // An online local shelf can prepare its reader; an offline visit only
 // checks existing files, including a shelf opened via partial recovery.
 disposers.push(watchLocalAppStatus(value=>{
  document.documentElement.dataset.localAppReady=String(value?.ready===true);
 }));
}
