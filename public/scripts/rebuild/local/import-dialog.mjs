import {createEl} from '../core/utils.mjs';
import {importLocalFile,compactLocalMetadataBatch,collectAbandonedLocalBackupStages,listLocalBooks} from './library-store.mjs';
import {setSiteLanguageText,t} from '../features/settings/site-language-runtime.mjs';
import {requestLocalPersistence,localStorageCapacity,formatLocalStorageBytes,formatLocalStorageCapacity} from './storage-capacity.mjs';
import {createLocalImportBatch} from './import-batch.mjs';
import {documentSourceExtension,LOCAL_READING_EXTENSIONS} from '../shared/document-source-types.mjs';

async function importFile(file,encoding,options){
 if(options.illustratedPreset){
  const {importLocalIllustratedZip}=await import('./illustrated-import.mjs');
  return importLocalIllustratedZip(file,options.illustratedPreset,options);
 }
 if(/\.(?:cbz|zip)$/i.test(file.name)){
  const {importLocalCbz}=await import('./cbz-import.mjs');
  return importLocalCbz(file,options);
 }
 if(/\.epub$/i.test(file.name)){
  const {importLocalEpub}=await import('./epub-import.mjs');
  return importLocalEpub(file,options);
 }
 if(documentSourceExtension(file.name)){
  const {importLocalDocument}=await import('./document-import.mjs');
  return importLocalDocument(file,{...options,encoding});
 }
 return importLocalFile(file,encoding,options);
}

export function createLocalImportDialog({refresh,isDisposed,readBooks=()=>listLocalBooks({includeTrashed:true})}){
 let current=null;
 function close({restoreFocus=false}={}){
  if(!current)return;
  const {dialog,batch,trigger,stopMaintenance}=current;
  stopMaintenance?.();
  current=null;
  batch.dispose();
  if(dialog.open)dialog.close();
  dialog.remove();
  if(restoreFocus&&trigger?.isConnected&&!trigger.closest('[hidden],[inert]'))trigger.focus({preventScroll:true});
 }
 function open(trigger,droppedFiles){
  if(current?.dialog.open){
   if(droppedFiles?.length&&current.showImport())void current.batch.ingest(droppedFiles);
   return;
  }
  close();
  const dialog=createEl('dialog',{class:'local-import-dialog','aria-labelledby':'local-import-title'});
  const title=createEl('h2',{id:'local-import-title',text:'로컬 파일 가져오기'});
  const header=createEl('header',{class:'local-import-header'},[title]);
  const note=createEl('p',{text:'파일을 끌어 놓거나 폴더째 추가하세요. 파일은 서버로 전송되지 않습니다.'});
  const formats=createEl('p',{class:'local-import-formats',text:'TXT · EPUB · CBZ · 이미지 ZIP · 일러스트본 ZIP · Markdown · HTML · FB2 · DOCX · ODT'});
  const encoding=createEl('select',{id:'local-encoding','aria-label':'문자 인코딩'},
   [['auto','자동 감지'],['utf-8','UTF-8'],['euc-kr','CP949 / EUC-KR'],['utf-16le','UTF-16 LE'],['utf-16be','UTF-16 BE']]
    .map(([value,label])=>createEl('option',{value,text:label})));
  const files=createEl('input',{id:'local-files',type:'file',accept:LOCAL_READING_EXTENSIONS,multiple:true,hidden:true});
  const folder=createEl('input',{id:'local-folder-files',type:'file',multiple:true,hidden:true,webkitdirectory:'',directory:''});
  const fileButton=createEl('button',{id:'local-add-files',type:'button',class:'primary',text:'파일 추가'});
  const folderButton=createEl('button',{id:'local-add-folder',type:'button',text:'폴더 추가',hidden:!('webkitdirectory' in folder)&&!('directory' in folder)});
  const dismiss=createEl('button',{type:'button',text:'닫기'});
  const status=createEl('p',{id:'local-message',role:'status','aria-live':'polite'});
  const quota=createEl('p',{id:'local-quota',role:'status',text:'브라우저 저장 공간 확인 중…'});
  const localSize=createEl('p',{hidden:true});
  const cacheStatus=createEl('p',{role:'status'});
  const cacheCheck=createEl('button',{id:'local-import-cache-check',type:'button',text:'캐시 정리'});
  const cacheClear=createEl('button',{id:'local-import-cache-clear',type:'button',text:'캐시 삭제',hidden:true});
  const cacheCancel=createEl('button',{type:'button',text:'취소',hidden:true});
  const protection=createEl('p',{role:'status'});
  const persist=createEl('button',{id:'local-persist',type:'button',text:'저장 데이터 보호 요청',disabled:true});
  const compact=createEl('button',{id:'local-metadata-compact',type:'button',text:'중복 메타데이터 정리'});
  const cancelCompact=createEl('button',{id:'local-metadata-compact-cancel',type:'button',text:'중단',hidden:true});
  const compactStatus=createEl('p',{id:'local-metadata-compact-status',role:'status','aria-live':'polite'});
  const backup=createEl('button',{id:'local-library-backup',type:'button',class:'primary',text:'백업'});
  const backupFolder=createEl('button',{type:'button',text:'폴더에 백업',hidden:typeof globalThis.showDirectoryPicker!=='function'});
  const cancelBackup=createEl('button',{type:'button',text:'중단',hidden:true});
  const restore=createEl('button',{id:'local-library-restore',type:'button',text:'복원'});
  const backupFile=createEl('input',{id:'local-library-backup-file',type:'file',accept:'.txtreader-backup',multiple:true,hidden:true});
  const backupStatus=createEl('p',{id:'local-library-backup-status',role:'status','aria-live':'polite'});
  const continueBackup=createEl('button',{type:'button',text:t('계속')});
  const chooseAgain=createEl('button',{type:'button',text:t('다시 선택')});
  const backupCapacityActions=createEl('div',{class:'local-import-actions',hidden:'hidden'},[continueBackup,chooseAgain]);
  function confirmBackupSpace(signal){
   backupCapacityActions.hidden=false;
   chooseAgain.focus();
   return new Promise(resolve=>{
    const finish=value=>{
     signal.removeEventListener('abort',abort);
     continueBackup.onclick=chooseAgain.onclick=null;
     backupCapacityActions.hidden=true;
     resolve(value);
    };
    const abort=()=>finish(false);
    continueBackup.onclick=()=>finish(true);
    chooseAgain.onclick=()=>finish(false);
    if(signal.aborted)abort();
    else signal.addEventListener('abort',abort,{once:true});
   });
  }
  const mergeReading=createEl('input',{type:'checkbox'});
  const mergeReadingLabel=createEl('label',{class:'local-import-check'},[mergeReading,document.createTextNode(t('기존 작품의 누락된 읽기 기록도 복원'))]);
  const backupNote=createEl('p',{text:t('기존 작품은 유지하고 백업에만 있는 작품을 복원합니다.')});
  const selectBooks=createEl('input',{type:'checkbox'});
  const scopeLabel=createEl('label',{class:'local-import-check'},[selectBooks,document.createTextNode(t('선택한 작품만 백업'))]);
  const bookList=createEl('select',{multiple:true,size:6,hidden:true,'aria-label':t('작품 선택')});
  let selectionLoading=false,selectionReady=false,selectionGeneration=0;
  async function loadSelection(){
   const generation=++selectionGeneration;
   bookList.hidden=!selectBooks.checked;
   selectionReady=false;
   if(!selectBooks.checked){selectionLoading=false;syncControls();return;}
   selectionLoading=true;syncControls();
   try{
    const selected=new Set(Array.from(bookList.selectedOptions,option=>option.value));
    const books=await readBooks();
    if(!active()||generation!==selectionGeneration)return;
    const options=document.createDocumentFragment();
    for(const book of books){const option=new Option(book.title||book.fileName,book.id);option.selected=selected.has(book.id);option.setAttribute('data-user-content','');options.append(option);}
    bookList.replaceChildren(options);selectionReady=true;
   }catch(error){if(active()&&generation===selectionGeneration)backupStatus.textContent=String(error.message||error);}
   finally{if(generation===selectionGeneration){selectionLoading=false;if(active())syncControls();}}
  }
  selectBooks.onchange=()=>void loadSelection();
  bookList.onchange=()=>syncControls();
  const downloadList=createEl('div',{class:'local-backup-downloads'});
  let pendingDownloads=null,downloadAbort=null,downloadUrl=null;
  function clearDownloads(){
   downloadAbort?.abort();downloadAbort=null;
   const old=pendingDownloads;pendingDownloads=null;
   downloadList.replaceChildren();
   return old?old.cleanup().catch(error=>console.warn('백업 임시 데이터 정리 실패',error)):Promise.resolve();
  }

  let maintenance=null,maintenanceCursor='',maintenanceVisited=0,maintenanceMigrated=0,maintenanceDone=false;
  let cacheBusy=false,pickerPending=false,capacityState=null,view='import';
  const stopMaintenance=()=>{maintenance?.abort();downloadAbort?.abort();};
  const onVisibility=()=>{if(document.hidden)stopMaintenance();};
  let capacityGeneration=0,persistencePending=false,cacheScope=null,protectionMessage='';
  async function refreshCapacity(){
   const generation=++capacityGeneration;
   const [capacity,books]=await Promise.all([localStorageCapacity(),view==='storage'?Promise.resolve().then(readBooks).catch(()=>null):null]);
   if(current?.dialog!==dialog||isDisposed()||generation!==capacityGeneration)return;
   const info=formatLocalStorageCapacity(capacity);
   quota.textContent=info?`이 사이트 사용량 ${info.usage} / 할당량 약 ${info.quota} (여유 추정 ${info.available})`:'브라우저 저장 공간 정보는 이 환경에서 제공되지 않습니다.';
   localSize.hidden=!books;
   if(books){
    const bytes=books.reduce((total,book)=>total+(Math.max(Number(book.storedBytes)||0,Number(book.size)||0)),0);
    localSize.hidden=false;
    localSize.textContent=t('로컬 서재')+' ≈ '+formatLocalStorageBytes(bytes);
   }
   protection.textContent=capacity.persistent===true?'· 저장 데이터 보호 승인됨':protectionMessage;
   capacityState=capacity;
   persist.hidden=!capacity.canRequestPersistence;syncControls();
  }
  // Keep a single native dialog and a single operation owner. Hidden views
  // retain their results, but cannot launch work while another view is busy.
  const actions=(...children)=>createEl('div',{class:'local-import-actions'},children);
  const section=(label,...children)=>createEl('section',{class:'local-import-section'},[createEl('h3',{text:label}),...children]);
  const importPanel=createEl('div',{class:'local-import-view',id:'local-import-view-import'},[
   createEl('div',{class:'local-import-drop'},[note,formats,actions(fileButton,folderButton)]),
   createEl('label',{class:'local-import-field'},[createEl('span',{text:'문자 인코딩'}),encoding]),files,folder,status]);
  const backupPanel=createEl('div',{class:'local-import-view',id:'local-import-view-backup',hidden:true},[
   section('백업',scopeLabel,bookList,actions(backup,backupFolder)),
   section('복원',backupNote,mergeReadingLabel,actions(restore)),backupFile,backupStatus,backupCapacityActions,downloadList,actions(cancelBackup)]);
  const storagePanel=createEl('div',{class:'local-import-view',id:'local-import-view-storage',hidden:true},[
   section('사이트 저장 공간',quota,localSize,protection,actions(persist)),
   section('본문 캐시',cacheStatus,actions(cacheCheck,cacheClear,cacheCancel)),
   section('메타데이터',compactStatus,actions(compact,cancelCompact))]);
  const panels={import:importPanel,backup:backupPanel,storage:storagePanel};
  const navigation=createEl('nav',{class:'local-import-nav','aria-label':'로컬 서재'});
  const navButtons={};
  for(const [key,label] of [['import','가져오기'],['backup','백업 및 복원'],['storage','저장 공간 관리']]){
   const button=createEl('button',{type:'button',text:label,'aria-controls':panels[key].id,'aria-pressed':String(key==='import')});
   button.onclick=()=>showView(key);navButtons[key]=button;navigation.append(button);
  }
  header.append(dismiss);
  dialog.append(header,navigation,importPanel,backupPanel,storagePanel);
  const batch=createLocalImportBatch({status,encoding,files,folder,fileButton,folderButton,importFile,preparePresets:async options=>(await import('./illustrated-preset-sync.mjs')).loadIllustratedPresets(options),refresh:async()=>{try{return await refresh();}finally{if(active())void refreshCapacity();}},isDisposed,isBlocked:()=>view!=='import'||blocked(),onBusy:()=>syncControls()});
  const active=()=>current?.dialog===dialog&&!isDisposed();
  const blocked=()=>!!(maintenance||downloadAbort||cacheBusy||pickerPending||persistencePending||selectionLoading);
  const busy=()=>blocked()||batch.isBusy();
  function syncControls(){
   if(!active())return;
   const locked=busy();
   for(const [key,button] of Object.entries(navButtons))button.disabled=locked&&key!==view;
   fileButton.disabled=folderButton.disabled=encoding.disabled=locked;
   selectBooks.disabled=mergeReading.disabled=locked;
   bookList.disabled=locked||!selectionReady;
   backup.disabled=backupFolder.disabled=locked||(selectBooks.checked&&(!selectionReady||!bookList.selectedOptions.length));
   restore.disabled=compact.disabled=cacheCheck.disabled=locked;
   cacheClear.disabled=cacheCancel.disabled=locked;
   persist.disabled=locked||!capacityState?.canRequestPersistence||capacityState.persistent===true;
   for(const button of downloadList.querySelectorAll('button'))button.disabled=locked;
  }
  function showView(key){
   if(!active()||(key!==view&&busy()))return false;
   if(key===view)return true;
   view=key;
   for(const [name,panel] of Object.entries(panels)){panel.hidden=name!==key;navButtons[name].setAttribute('aria-pressed',String(name===key));}
   dialog.scrollTop=0;
   if(key==='storage')void refreshCapacity();
   if(key==='backup'&&selectBooks.checked)void loadSelection();
   syncControls();return true;
  }
  current={dialog,batch,trigger,showImport:()=>showView('import'),stopMaintenance:()=>{stopMaintenance();clearDownloads();document.removeEventListener('visibilitychange',onVisibility);}};
  document.addEventListener('visibilitychange',onVisibility);
  function hideCacheActions(){
   cacheScope=null;
   cacheClear.hidden=cacheCancel.hidden=true;
  }
  cacheCheck.onclick=async()=>{
   if(busy()||!active()||view!=='storage')return;
   cacheBusy=true;syncControls();cacheStatus.textContent=t('진행 중');hideCacheActions();
   try{
    const {restoreOfflineAccount}=await import('../core/offline-store.mjs');
    const snapshot=await restoreOfflineAccount();
    if(!active())return;
    if(!snapshot?.userId){cacheStatus.textContent=t('본문 캐시')+' · '+t('정보 없음');return;}
    const scope={state:{userAccessSnapshot:snapshot}};
    const {getReaderCacheStats}=await import('../features/reader/cache-store.mjs');
    const stats=await getReaderCacheStats(scope);
    if(!active())return;
    cacheStatus.textContent=t('본문 캐시')+' · '+(stats.available?formatLocalStorageBytes(stats.bytes):t('정보 없음'));
    if(stats.entries){
     cacheScope=scope;cacheClear.hidden=cacheCancel.hidden=false;
     cacheStatus.append(document.createTextNode(' · '+t('이 기기')+' · '+t('캐시 삭제')));
    }
   }catch{if(active())cacheStatus.textContent=t('정보 없음');}
   finally{cacheBusy=false;syncControls();}
  };
  cacheCancel.onclick=()=>{if(active()&&!busy()&&view==='storage'){hideCacheActions();cacheStatus.textContent='';}};
  cacheClear.onclick=async()=>{
   if(busy()||!active()||view!=='storage')return;
   const scope=cacheScope;
   hideCacheActions();
   if(!scope)return;
   cacheBusy=true;syncControls();
   try{
    const {restoreOfflineAccount}=await import('../core/offline-store.mjs');
    const snapshot=await restoreOfflineAccount();
    if(!active())return;
    const {clearReaderTextCache}=await import('../features/reader/cache-store.mjs');
    const cleared=snapshot?.userId===scope.state.userAccessSnapshot.userId&&await clearReaderTextCache(scope);
    if(active())cacheStatus.textContent=t(cleared?'캐시 삭제 완료':'캐시 삭제 실패');
   }catch{if(active())cacheStatus.textContent=t('캐시 삭제 실패');}
   finally{cacheBusy=false;syncControls();if(active())void refreshCapacity();}
  };
  const runBackup=async (file,directory=null)=>{
   if(busy()||!active()||view!=='backup')return;
   if(!file&&selectBooks.checked&&(!selectionReady||!bookList.selectedOptions.length)){backupStatus.textContent=t('백업할 작품을 선택하세요.');return;}
   const job=maintenance=new AbortController();syncControls();cancelBackup.hidden=false;let lastProgress=0,completedParts=0;
   setSiteLanguageText(backupStatus,'진행 중');
   const onProgress=({phase,bytes,totalBytes,records,total})=>{
    if(!active())return;
    if(phase==='writing')completedParts=records;
    const now=Date.now();if(phase!=='committing'&&phase!=='writing'&&now-lastProgress<200)return;lastProgress=now;
    const labels={reading:'본문 읽는 중',checksum:'무결성 검사 중',restoring:'복원 데이터 준비 중',committing:'최종 저장 중',writing:'분할 파일 저장 중'};
    backupStatus.textContent=t(labels[phase]||'진행 중')+(totalBytes?' · '+Math.floor(100*bytes/totalBytes)+'%':records?' · '+records+(total?'/'+total:''):'');
   };
   try{
    const {prepareStagedLocalBackup,restoreLocalLibraryBackup,writeStagedLocalLibraryBackup}=await import('./library-backup.mjs');
    if(file){
     const capacity=await localStorageCapacity();job.signal.throwIfAborted();if(!active())return;
     const bytes=file.reduce((n,item)=>n+item.size,0);
     // Restoration stages data before atomic publish. This is a conservative
     // warning, not an exact quota calculation (existing works may be skipped).
     if(capacity.available!==null&&bytes*2>=capacity.available){
      backupStatus.textContent=`복원에는 임시 저장 공간이 필요합니다. 백업 ${formatLocalStorageBytes(bytes)} · 여유 추정 ${formatLocalStorageBytes(capacity.available)}. 계속할까요?`;
      if(!await confirmBackupSpace(job.signal)){if(active())setSiteLanguageText(backupStatus,'취소');return;}
      job.signal.throwIfAborted();if(!active())return;
     }
     await clearDownloads();job.signal.throwIfAborted();if(!active())return;
     const {count,skipped,records}=await restoreLocalLibraryBackup(file,{signal:job.signal,mergeReadingData:mergeReading.checked,onProgress});
     if(active()){
      backupStatus.textContent=`새로 복원 ${count}권 · 이미 보유 ${skipped}권`+(records===undefined?'':' · '+t('복구한 읽기 기록')+' '+records);
     }
     // A commit can finish while the dialog is closing. Refresh the shelf, not a detached view.
     if(!isDisposed())await refresh();
    }else{
     const bookIds=selectBooks.checked?Array.from(bookList.selectedOptions,option=>option.value):null;
     const [capacity,books]=await Promise.all([localStorageCapacity(),Promise.resolve().then(readBooks).catch(()=>null)]);
     if(!active())return;
     job.signal.throwIfAborted();
     const selectedIds=bookIds?new Set(bookIds):null;
     const estimatedBytes=books?.reduce((total,book)=>selectedIds&&!selectedIds.has(book.id)?total:
      total+Math.max(Number(book.storedBytes)||0,Number(book.size)||0),0);
     if(estimatedBytes>0&&capacity.available!==null&&estimatedBytes>=capacity.available){
      backupStatus.textContent=t(`백업에 임시 저장 공간이 필요합니다. 선택 범위 약 ${formatLocalStorageBytes(estimatedBytes)}, 브라우저 여유 추정 ${formatLocalStorageBytes(capacity.available)}. 더 적은 작품을 골라 다시 시작하거나 현재 범위로 계속할 수 있습니다.`);
      const confirmed=await confirmBackupSpace(job.signal);
      if(!active())return;
      job.signal.throwIfAborted();
      if(!confirmed){if(active())setSiteLanguageText(backupStatus,'취소');return;}
     }
     await clearDownloads();job.signal.throwIfAborted();if(!active())return;
     const stamp=new Date().toISOString().replace(/[:.]/g,'-');
     const name=(index,count,prefix)=>count===1?prefix+'.txtreader-backup':prefix+'-'+String(index+1).padStart(3,'0')+'-of-'+count+'.txtreader-backup';
     if(directory){
      // Unique batch names avoid overwriting previous backups. Each file is
      // closed before the next opens; abort discards an uncommitted write.
      const prefix='local-library-'+stamp+'-'+crypto.randomUUID();
      await writeStagedLocalLibraryBackup(async(stream,index,count,signal)=>{
       const handle=await directory.getFileHandle(name(index,count,prefix),{create:true});
       signal.throwIfAborted();
       const writable=await handle.createWritable();
       try{await stream.pipeTo(writable,{signal});}catch(error){await writable.abort().catch(()=>{});throw error;}
      },{signal:job.signal,bookIds,onProgress});
      if(active())setSiteLanguageText(backupStatus,'완료');
     }else{
      const prepared=await prepareStagedLocalBackup({signal:job.signal,bookIds,onProgress});
      if(!active()||job.signal.aborted){await prepared.cleanup();job.signal.throwIfAborted();return;}
      pendingDownloads=prepared;
      const requested=new Set();
      const partButtons=[];
      const downloadSummary=()=>`${prepared.count}개 중 ${requested.size}개 다운로드 요청 · 복원 시 모든 파일을 함께 선택하세요.`;
      const downloadPart=async(index,filename)=>{
       if(downloadAbort||!active()||view!=='backup'||pendingDownloads!==prepared||(maintenance&&maintenance!==job)||batch.isBusy()||cacheBusy||pickerPending||persistencePending||selectionLoading)return;
       const abort=downloadAbort=new AbortController();cancelBackup.hidden=false;
       syncControls();
       try{
        const stream=prepared.stream(index,{signal:abort.signal});
        let bytes=0,last=0;
        const progress=new TransformStream({transform(chunk,controller){
         abort.signal.throwIfAborted();bytes+=chunk.byteLength;
         if(active()&&Date.now()-last>=200){last=Date.now();backupStatus.textContent=`${index+1}/${prepared.count} · ${formatLocalStorageBytes(bytes)} 생성 중`;}
         controller.enqueue(chunk);
        }});
        const part=await new Response(stream.pipeThrough(progress,{signal:abort.signal}),{headers:{'Content-Type':'application/octet-stream'}}).blob();
        if(!prepared.isComplete(stream))throw Error('백업 파일 생성이 완료되지 않았습니다.');
        if(!active()||abort.signal.aborted||pendingDownloads!==prepared)return;
        const href=URL.createObjectURL(part);
        // Only one retained download URL per dialog. Revoke the previous
        // one when a later file is ready, otherwise retain for 60 seconds.
        if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl=href;
        const link=createEl('a',{href,download:filename});
        document.body.append(link);link.click();link.remove();
        setTimeout(()=>{URL.revokeObjectURL(href);if(downloadUrl===href)downloadUrl=null;},60000);
        requested.add(index);
        partButtons[index].textContent=`${filename} · 다시 받기`;
        if(active())backupStatus.textContent=downloadSummary();
       }catch(error){if(active())backupStatus.textContent=abort.signal.aborted?t('취소'):String(error.message||error);}
       finally{if(downloadAbort===abort)downloadAbort=null;if(active()){cancelBackup.hidden=!maintenance;syncControls();}}
      };
      for(let index=0;index<prepared.count;index++){
       const filename=name(index,prepared.count,prepared.count===1?'local-library':'local-library-'+stamp);
       const button=createEl('button',{type:'button',text:filename});
       partButtons.push(button);
       button.onclick=()=>void downloadPart(index,filename);downloadList.append(createEl('div',{},[button]));
      }
      if(prepared.count===1){await downloadPart(0,'local-library.txtreader-backup');}
      else backupStatus.textContent=downloadSummary();
     }
    }
   }catch(error){if(active())backupStatus.textContent=(job.signal.aborted?t('취소'):String(error.message||error))+(directory&&completedParts?' · '+completedParts+'개 파일 저장됨 (미완료 백업)':'');}
   finally{cancelBackup.hidden=true;
    if(maintenance===job)maintenance=null;
    if(active()){syncControls();if(file&&selectBooks.checked)void loadSelection();void refreshCapacity();}
   }
  };
  backup.onclick=()=>void runBackup(null);
  cancelBackup.onclick=stopMaintenance;
  backupFolder.onclick=async()=>{
   if(busy()||!active()||view!=='backup')return;
   pickerPending=true;syncControls();
   try{const directory=await globalThis.showDirectoryPicker({mode:'readwrite'});pickerPending=false;if(active())await runBackup(null,directory);}
   catch(error){if(active()&&error?.name!=='AbortError')backupStatus.textContent=String(error.message||error);}
   finally{pickerPending=false;syncControls();}
  };
  restore.onclick=()=>{if(!busy()&&active()&&view==='backup')backupFile.click();};
  backupFile.onchange=()=>{const files=Array.from(backupFile.files||[]);backupFile.value='';if(files.length)void runBackup(files);};
  const maintenanceStatus=(label)=>{const span=createEl('span');setSiteLanguageText(span,label);compactStatus.replaceChildren(span,document.createTextNode(` · ${maintenanceMigrated} / ${maintenanceVisited}`));};
  compact.onclick=async()=>{
   if(busy()||!active()||view!=='storage'||document.hidden)return;
   if(maintenanceDone){maintenanceCursor='';maintenanceVisited=maintenanceMigrated=0;maintenanceDone=false;}
   const job=maintenance=new AbortController();syncControls();cancelCompact.hidden=false;
   maintenanceStatus('진행 중');
   try{
    while(active()&&!job.signal.aborted&&!document.hidden){
     const result=await compactLocalMetadataBatch({after:maintenanceCursor,limit:32,signal:job.signal});
     maintenanceVisited+=result.visited;maintenanceMigrated+=result.migrated;maintenanceCursor=result.next;maintenanceDone=result.done;
     if(!active())return;maintenanceStatus(result.done?'완료':'진행 중');if(result.done)break;
     // Yield between committed batches; no background recurring work.
     await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(active()&&!maintenanceDone)maintenanceStatus('취소');
   }catch(error){if(active()){maintenanceStatus(job.signal.aborted?'취소':'작업 실패');if(!job.signal.aborted)compactStatus.append(document.createTextNode(' · '+String(error.message||error)));}}
   finally{if(maintenance===job)maintenance=null;if(active()){syncControls();cancelCompact.hidden=true;void refreshCapacity();}}
  };
  cancelCompact.onclick=stopMaintenance;
  fileButton.onclick=()=>{if(active()&&view==='import'&&!busy())files.click();};
  folderButton.onclick=()=>{if(active()&&view==='import'&&!busy())folder.click();};
  dismiss.onclick=()=>close({restoreFocus:true});
  persist.onclick=async()=>{
   if(busy()||!active()||view!=='storage')return;
   persistencePending=true;syncControls();
   const result=await requestLocalPersistence();
   if(current?.dialog!==dialog||isDisposed())return;
   persistencePending=false;
   protectionMessage=result.granted?'브라우저가 저장 데이터 보호를 승인했습니다.':'브라우저가 저장 데이터 보호 요청을 승인하지 않았습니다. 브라우저 정책에 따라 데이터를 정리할 수 있으니 중요한 TXT는 원본을 보관하세요.';
   // Re-read capacity without erasing a denial message.
   await refreshCapacity();
  };
  files.onchange=()=>void batch.ingest(files.files);
  folder.onchange=()=>void batch.ingest(folder.files);
  dialog.ondragover=event=>{if(event.dataTransfer?.types.includes('Files'))event.preventDefault();};
  dialog.ondrop=event=>{
   if(!event.dataTransfer?.files.length)return;
   event.preventDefault();
   event.stopPropagation();
   if(showView('import'))void batch.ingest(event.dataTransfer.files);
  };
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(active())close({restoreFocus:true});});
  dialog.addEventListener('close',()=>{if(current?.dialog===dialog)close({restoreFocus:true});},{once:true});
  document.body.append(dialog);
  try{dialog.showModal();}
  catch(error){close();throw error;}
  fileButton.focus();
  syncControls();
  void collectAbandonedLocalBackupStages().catch(()=>{});
  void refreshCapacity();
  if(droppedFiles?.length)void batch.ingest(droppedFiles);
 }
 return {open,close,isOpen:()=>current?.dialog.open===true};
}
