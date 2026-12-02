import {sortSources,sourcePage,SOURCE_PAGE_SIZE} from './shelf-tools.mjs';
import {textCheckpoint} from './text-checkpoint.mjs';
import {cacheSetting,enableTextCache,disableTextCache,textCache} from './text-cache.mjs';
import {standaloneLabel} from './labels.mjs';
import {t,currentSiteLanguage,setSiteLanguageText,setSiteLanguageAttribute} from './scripts/rebuild/features/settings/site-language-runtime.mjs';
import {newToken,isDirectSource,sourceLimit,listSources,registerLinked,registerFolder,registerOpfs,removeSource,sourceFile,permission} from './source-store.mjs';
import {buildReaderPageUrl} from './scripts/rebuild/features/library-navigation-actions.mjs';
import {localStorageCapacity,requestLocalPersistence,formatLocalStorageCapacity} from './scripts/rebuild/local/storage-capacity.mjs';
export const tr=(ko,en)=>{const lang=currentSiteLanguage();if(lang==='ko')return ko;const key=ko.trim(),translated=t(key,lang),value=translated!==key?translated:standaloneLabel(key,lang)||en.trim();return (ko.match(/^\s*/)?.[0]||'')+value+(ko.match(/\s*$/)?.[0]||'');};
// Retain the Korean source in the common runtime so an already-mounted
// control can be translated again when the user changes language or the
// asynchronous dictionary arrives. Never bind user titles/paths/credentials.
export function labelText(element,ko,en){setSiteLanguageText(element,ko);return element;}
export function labelAttr(element,name,ko,en){setSiteLanguageAttribute(element,name,ko);return element;}
export function labelOption(value,ko,en){return labelText(new Option('',value),ko,en);}

export function button(ko,en,fn){const b=document.createElement('button');b.type='button';labelText(b,ko,en);b.onclick=fn;return b;}
export function filePicker(panel,labelKo,labelEn,callback){const input=document.createElement('input');input.type='file';input.dataset.standalonePicker=labelEn.startsWith('Temporary')?'temporary':'opfs';input.accept='.txt,.text,.epub,.cbz,.zip';input.hidden=true;const b=button(labelKo,labelEn,()=>input.click());input.onchange=()=>{const file=input.files?.[0];input.value='';if(file)void callback(file);};panel.append(b,input);return b;}
function readerUrl(token,kind,rememberPosition=false){const url=new URL(buildReaderPageUrl('local-'+token,'',{local:true}),location.origin);url.searchParams.set('standaloneSource',kind);url.searchParams.set('sourceToken',token);if(rememberPosition)url.searchParams.set('rememberPosition','1');return url.href;}
export function openTemporary(file,{token=newToken(),release=()=>{},rememberPosition=false}={}){
 if(!isDirectSource(file?.name))throw Error('Unsupported reading file');
 if(document.querySelector('.standalone-temporary'))throw Error('Close the current reader first');
 if(file.size>sourceLimit(file.name))throw Error('Direct file size limit');
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid source ID');
 const dialog=document.createElement('dialog'),frame=document.createElement('iframe');dialog.className='standalone-temporary';labelAttr(frame,'title','임시 리더','Temporary reader');
 let closing=false,movingPreview=false;const finish=async()=>{
  if(closing||movingPreview)return;closing=true;close.disabled=true;let timer;
  try{
   const reader=frame.contentWindow?.TxtReaderRebuild;
   if(rememberPosition&&reader?.state?.current){
    const result=await Promise.race([reader.reader.flushStandaloneProgress(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Save timeout')),5000);})]);
    if(!result?.saved)throw Error('Reading position not confirmed');
   }
  }catch(e){if(!confirm(tr('독서 위치 저장을 확인하지 못했습니다. 그래도 닫을까요?','Reading position was not confirmed saved. Close anyway?'))){closing=false;close.disabled=false;return;}}
  finally{clearTimeout(timer);}
  dialog.close();
 };
 const close=button('임시 읽기 종료','Close temporary reader',()=>void finish());
 dialog.addEventListener('cancel',e=>{e.preventDefault();void finish();});
 // The preview is deliberately separate from the canonical reader. It never
 // writes reading progress, and is discarded on encoding retry/failure.
 let scanPanel,scanNotify;
 if(file.kind==='remote-range'&&/\.te?xt$/i.test(file.name)){
  scanPanel=document.createElement('section');scanPanel.className='standalone-text-scan';scanPanel.dataset.textScan='waiting';
  const status=document.createElement('p');status.setAttribute('role','status');labelText(status,'원격 TXT 읽기 준비 중…','Preparing remote TXT…');
  const meter=document.createElement('progress');meter.max=file.size;meter.value=0;labelAttr(meter,'aria-label','본문 인덱싱 진행률','Text indexing progress');
  const count=document.createElement('span');count.className='standalone-text-scan-count';count.setAttribute('aria-hidden','true');
  const details=document.createElement('details');details.hidden=true;const summary=document.createElement('summary');labelText(summary,'앞부분 미리 읽기','Preview beginning');
  const note=document.createElement('p');labelText(note,'임시 미리보기입니다. 인코딩이 바뀔 수 있으며 읽은 위치는 저장되지 않습니다. 정식 리더는 전체 인덱싱 후 열립니다.','Temporary preview. Encoding may change; preview position is not saved. The full reader opens after indexing.');
  const preview=document.createElement('pre');preview.setAttribute('data-user-content','');preview.tabIndex=0;details.append(summary,note,preview);
  const hidePreview=()=>{details.open=false;preview.textContent='';scanPanel.hidden=true;};
  const dismiss=button('리더로 이동','Continue to reader',hidePreview);dismiss.hidden=true;dismiss.dataset.previewAction='default';
  const resume=button('미리 읽던 위치로 이동','Continue from preview position',async()=>{
   if(movingPreview||closing||!dialog.open||!details.open||scanPanel.dataset.textScan!=='ready')return;
   const text=preview.textContent,owner=frame.contentWindow;
   movingPreview=true;close.disabled=dismiss.disabled=resume.disabled=true;
   try{
    const {visiblePreviewOffset,resumePreview}=await import('./preview-resume.mjs');
    const active=()=>dialog.open&&!closing&&frame.contentWindow===owner&&details.open&&scanPanel.dataset.textScan==='ready'&&preview.textContent===text;
    if(!active())return;
    const offset=visiblePreviewOffset(preview,scanPanel);
    if(offset===null)throw Error('No visible text anchor');
    if(rememberPosition&&!confirm(tr('기존 독서 위치 대신 미리 읽던 위치로 이동할까요?','Move to the preview position instead of the saved reading position?')))return;
    const address=await resumePreview(owner.TxtReaderRebuild,'local-'+token,text,offset,active);
    if(!address)throw Error('Preview position not verified');
    hidePreview();
   }catch{if(dialog.open&&!closing&&!scanPanel.hidden)labelText(status,'미리 읽던 위치로 이동하지 못했습니다. 기존 위치로 리더를 열 수 있습니다.','Could not move to the preview position. You can continue to the reader at its existing position.');}
   finally{movingPreview=false;close.disabled=dismiss.disabled=resume.disabled=false;}
  });resume.hidden=true;resume.dataset.previewAction='resume';
  scanPanel.append(status,meter,count,dismiss,resume,details);
  summary.addEventListener('click',event=>{if(movingPreview)event.preventDefault();});
  details.addEventListener('toggle',()=>{if(!details.open&&scanPanel.dataset.textScan==='ready'){preview.textContent='';scanPanel.hidden=true;}});
  scanNotify=(caller,requested,event)=>{
   if(caller!==frame.contentWindow||requested!==token||closing||!dialog.open||!event)return;
   // The parser finishing is not the same as the canonical reader opening.
   // Only the owning iframe's reader entry may complete this transition.
   if(event.phase==='reader-ready'){
    if(scanPanel.dataset.textScan!=='indexed')return;
    event={phase:'ready',loaded:file.size,total:file.size};
   }else if(event.phase==='reader-error')event={phase:'error',loaded:0,total:file.size};
   else if(event.phase==='ready')return;
   if(event.total!==file.size||!['scan','retry','indexed','ready','error'].includes(event.phase))return;
   const phase=scanPanel.dataset.textScan;
   if(phase==='ready'||phase==='error'||phase==='indexed'&&!['ready','error'].includes(event.phase))return;
   const previous=scanPanel.dataset.textScan;scanPanel.dataset.textScan=event.phase;
   if(event.phase==='error'){preview.textContent='';details.open=false;scanPanel.hidden=true;return;}
   if(event.phase==='retry'){preview.textContent='';details.open=false;details.hidden=true;labelText(status,'문자 인코딩 재검사 중…','Retrying text encoding…');}
   if(event.phase==='scan'){if(previous!=='scan')labelText(status,'원격 TXT 인덱싱 중…','Indexing remote TXT…');if(typeof event.preview==='string'&&event.preview.length<=64*1024){
    // The same encoding pass publishes monotonically growing snapshots.
    // Append without replacing the text node or resetting the user's scroll.
    const old=preview.textContent;if(event.preview.startsWith(old)&&event.preview.length>old.length){
     const top=preview.scrollTop,tail=event.preview.slice(old.length);if(preview.firstChild?.nodeType===3)preview.firstChild.appendData(tail);else preview.append(document.createTextNode(tail));preview.scrollTop=top;details.hidden=false;
    }
   }}
   const loaded=Number.isSafeInteger(event.loaded)?Math.max(0,Math.min(file.size,event.loaded)):0;meter.value=loaded;count.textContent=`${Math.floor(loaded/file.size*100)}%`;
   if(event.phase==='indexed')labelText(status,'정식 리더 준비 중…','Preparing full reader…');
   if(event.phase==='ready'){labelText(status,'본문 인덱싱 완료','Text indexing complete');if(details.open){dismiss.hidden=false;resume.hidden=!preview.textContent;}else{preview.textContent='';scanPanel.hidden=true;}}
  };
  Object.defineProperty(window,'__munloomTemporaryTextProgress',{value:scanNotify,configurable:true});
 }
 const lookup=(caller,requested)=>caller===frame.contentWindow&&requested===token?file:null;
 Object.defineProperty(window,'__munloomTemporarySource',{value:lookup,configurable:true});
 const leave=()=>{release();if(rememberPosition&&dialog.open)dialog.close();};window.addEventListener('pagehide',leave);
 dialog.addEventListener('close',()=>{window.removeEventListener('pagehide',leave);if(window.__munloomTemporarySource===lookup)delete window.__munloomTemporarySource;if(scanNotify&&window.__munloomTemporaryTextProgress===scanNotify)delete window.__munloomTemporaryTextProgress;scanPanel?.replaceChildren();release();frame.src='about:blank';dialog.remove();},{once:true});
 frame.addEventListener('load',()=>{try{if(frame.contentWindow.location.pathname.endsWith('/local-library.html'))dialog.close();}catch{dialog.close();}});
 dialog.append(close,frame);if(scanPanel)dialog.append(scanPanel);document.body.append(dialog);dialog.showModal();frame.src=readerUrl(token,'temporary',rememberPosition);
}
export async function openSaved(record){
 if(record.kind==='linked'&&!await permission(record.handle,{prompt:true}))throw Error('Read permission was not granted.');
 location.assign(readerUrl(record.token,record.kind));
}
export function downloadFile(file){const a=document.createElement('a'),url=URL.createObjectURL(file);a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
export function installSourceUi(panel,app,{quickActions,quickStatus}={}){
 const section=document.createElement('details');section.className='standalone-source-panel';const summary=document.createElement('summary');labelText(summary,'연결 서재 및 저장 공간','Connected library & storage');section.append(summary);
 const info=document.createElement('p');labelText(info,'TXT 최대 32 MiB, EPUB·CBZ·지원 ZIP 최대 128 MiB. 대형 파일은 일반 가져오기를 사용하세요. 통합 백업에서 원본을 보존할 수 있습니다.','Direct TXT up to 32 MiB; EPUB, CBZ and supported ZIP up to 128 MiB. Use ordinary import for larger files. Portable backup can include originals.');section.append(info);
 const search=document.createElement('input');search.type='search';labelAttr(search,'placeholder','연결 서재 검색','Search connected library');labelAttr(search,'aria-label','연결 서재 검색','Search connected library');const status=document.createElement('p');status.setAttribute('role','status');const list=document.createElement('div');list.className='standalone-source-list';
 let busy=false,refreshEpoch=0,rows=null,offset=0,searchTimer;
 async function run(fn){if(busy)return;busy=true;section.setAttribute('aria-busy','true');try{await fn();await refresh();}catch(e){status.textContent=String(e.message||e);}finally{busy=false;section.removeAttribute('aria-busy');}}
 const temporary=filePicker(quickActions||section,'임시 파일 읽기 (저장 안 함)','Temporary file (no file saved)',file=>{try{openTemporary(file);}catch(e){(quickStatus||status).textContent=String(e.message||e);}});temporary.dataset.standaloneTemporary='true';
 if(typeof globalThis.showOpenFilePicker==='function')section.append(button('원본 파일 연결','Link original file',()=>run(async()=>{const [handle]=await showOpenFilePicker({multiple:false,types:[{description:'Reading files',accept:{'text/plain':['.txt','.text'],'application/epub+zip':['.epub'],'application/zip':['.zip'],'application/vnd.comicbook+zip':['.cbz']}}]});if(handle){await registerLinked(handle);labelText(status,'연결 저장 완료','Connection saved');}})));
 if(typeof navigator.storage?.getDirectory==='function'&&typeof globalThis.FileSystemFileHandle?.prototype?.createWritable==='function')filePicker(section,'OPFS에 파일 보관','Save file in OPFS',file=>run(async()=>{await registerOpfs(file);labelText(status,'OPFS 저장 완료','Saved in OPFS');}));
 const cacheLabel=document.createElement('label'),cacheToggle=document.createElement('input');cacheToggle.type='checkbox';cacheToggle.checked=!!cacheSetting();cacheLabel.append(cacheToggle,document.createTextNode(tr('원격 TXT 본문 캐시 (기기에 평문 보관)','Remote TXT cache (plaintext on this device)')));const cacheStatus=document.createElement('p');
 const cacheRefresh=async()=>{try{const v=await textCache.stats();cacheStatus.textContent=`${v.count} · ${(v.bytes/1024**2).toFixed(2)} MiB`;}catch{labelText(cacheStatus,'캐시 용량 확인 불가','Cache size unavailable');}};
 cacheToggle.onchange=()=>void run(async()=>{if(cacheToggle.checked){if(!confirm(tr('원격 소설 본문을 이 기기에 평문으로 보관할까요? 최대 64 MiB, 4개 작품 및 전송 재개용 원본 최대 32 MiB. 연결 인증은 계속 필요합니다.','Store remote novel text in plaintext on this device? Up to 64 MiB and 4 books plus one raw download checkpoint up to 32 MiB. Remote authentication is still required.'))){cacheToggle.checked=false;return;}enableTextCache();}else{disableTextCache();await Promise.all([textCache.clear(),textCheckpoint.clear()]);}await cacheRefresh();});
 section.append(cacheLabel,button('원격 본문 캐시 비우기','Clear remote text cache',()=>void run(async()=>{disableTextCache();cacheToggle.checked=false;await Promise.all([textCache.clear(),textCheckpoint.clear()]);await cacheRefresh();})),cacheStatus);
 const capacity=document.createElement('p'),count=document.createElement('p'),paging=document.createElement('div');count.setAttribute('role','status');paging.className='standalone-source-paging';
 const previous=button('이전','Previous',()=>{offset-=SOURCE_PAGE_SIZE;render();}),next=button('다음','Next',()=>{offset+=SOURCE_PAGE_SIZE;render();});paging.append(previous,next);paging.hidden=true;
 section.append(button('저장소 영속성 요청','Request persistent storage',()=>run(async()=>{const r=await requestLocalPersistence();status.textContent=r.granted?tr('영속성 허용됨','Persistence granted'):tr('영속성 미허용 또는 미지원','Persistence unavailable or declined');})),capacity,search,button('목록 새로고침','Refresh list',()=>void app.standaloneRefreshSources()),count,list,paging,status);
 function render(){
  if(!section.open||!rows)return;
  const found=sourcePage(rows,search.value,{offset});offset=found.offset;
  list.replaceChildren();count.textContent=found.total?`${found.total} · ${offset+1}–${offset+found.rows.length}`:tr('작품 없음','No entries');
  paging.hidden=found.total<=SOURCE_PAGE_SIZE;previous.disabled=offset===0;next.disabled=offset+found.rows.length>=found.total;
  for(const record of found.rows){
   const row=document.createElement('div');row.className='standalone-source-row';const label=document.createElement('span');label.textContent=record.name+' · '+record.kind;label.setAttribute('data-user-content','');row.append(label);
   if(record.kind==='folder'){row.append(button('탐색','Browse',()=>run(async()=>{if(!await permission(record.handle,{prompt:true}))throw Error('Folder permission declined.');app.standaloneBrowseFolder(record.handle);})));}
   else {const readButton=button('읽기','Read',()=>run(()=>openSaved(record)));readButton.dataset.standaloneRead='true';row.append(readButton,button('원본 내보내기','Export original',()=>run(async()=>{if(record.kind==='linked'&&!await permission(record.handle,{prompt:true}))throw Error('Permission declined.');downloadFile(await sourceFile(record));})),button('일반 서재에 복사','Copy to local library',()=>run(async()=>{if(record.kind==='linked'&&!await permission(record.handle,{prompt:true}))throw Error('Permission declined.');app.standaloneImportFiles([await sourceFile(record)]);})));}
   row.append(button(record.kind==='opfs'?'보관본 삭제':'연결 기록 제거',record.kind==='opfs'?'Delete stored copy':'Forget connection',()=>{if(confirm(tr('이 항목을 제거합니까? 연결 원본은 삭제되지 않습니다.','Remove this entry? External originals will not be deleted.')))void run(()=>removeSource(record));}));list.append(row);
  }
 }
 async function refresh(){
  if(!section.open)return;
  const epoch=++refreshEpoch,snapshot=await listSources();if(epoch!==refreshEpoch||!section.open)return;
  rows=sortSources(snapshot);render();
  const c=await localStorageCapacity(),f=formatLocalStorageCapacity(c);if(epoch!==refreshEpoch||!section.open)return;capacity.textContent=(f?`${f.usage} / ${f.quota} · ${tr('사용 가능 추정','Estimated available')} ${f.available}`:tr('저장 공간 추정 불가','Storage estimate unavailable'))+' · '+(c.persistent===true?tr('영속성 허용','Persistent'):tr('영속성 미확인','Persistence not granted'));
 }
 search.addEventListener('input',()=>{clearTimeout(searchTimer);offset=0;searchTimer=setTimeout(render,120);});
 app.standaloneRefreshSources=()=>refresh().catch(e=>{if(section.open)status.textContent=String(e.message||e);});app.standaloneOpenTemporary=openTemporary;
 section.addEventListener('toggle',()=>{if(section.open){void app.standaloneRefreshSources();void cacheRefresh();}else{refreshEpoch++;clearTimeout(searchTimer);rows=null;offset=0;list.replaceChildren();count.textContent='';paging.hidden=true;}});panel.append(section);
}
