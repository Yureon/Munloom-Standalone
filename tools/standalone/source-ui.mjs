import {sortSources,sourcePage,SOURCE_PAGE_SIZE} from './shelf-tools.mjs';
import {textCheckpoint} from './text-checkpoint.mjs';
import {cacheSetting,enableTextCache,disableTextCache,textCache} from './text-cache.mjs';
import {standaloneLabel} from './labels.mjs';
import {t,currentSiteLanguage} from './scripts/rebuild/features/settings/site-language-runtime.mjs';
import {newToken,isDirectSource,sourceLimit,listSources,registerLinked,registerFolder,registerOpfs,removeSource,sourceFile,permission} from './source-store.mjs';
import {buildReaderPageUrl} from './scripts/rebuild/features/library-navigation-actions.mjs';
import {localStorageCapacity,requestLocalPersistence,formatLocalStorageCapacity} from './scripts/rebuild/local/storage-capacity.mjs';
export const tr=(ko,en)=>{const lang=currentSiteLanguage();if(lang==='ko')return ko;const translated=t(ko,lang);return standaloneLabel(ko,lang)||(translated!==ko?translated:en);};
export function button(ko,en,fn){const b=document.createElement('button');b.type='button';b.textContent=tr(ko,en);b.onclick=fn;return b;}
export function filePicker(panel,labelKo,labelEn,callback){const input=document.createElement('input');input.type='file';input.dataset.standalonePicker=labelEn.startsWith('Temporary')?'temporary':'opfs';input.accept='.txt,.text,.epub,.cbz,.zip';input.hidden=true;const b=button(labelKo,labelEn,()=>input.click());input.onchange=()=>{const file=input.files?.[0];input.value='';if(file)void callback(file);};panel.append(b,input);return b;}
function readerUrl(token,kind,rememberPosition=false){const url=new URL(buildReaderPageUrl('local-'+token,'',{local:true}),location.origin);url.searchParams.set('standaloneSource',kind);url.searchParams.set('sourceToken',token);if(rememberPosition)url.searchParams.set('rememberPosition','1');return url.href;}
export function openTemporary(file,{token=newToken(),release=()=>{},rememberPosition=false}={}){
 if(!isDirectSource(file?.name))throw Error('Unsupported reading file');
 if(document.querySelector('.standalone-temporary'))throw Error('Close the current reader first');
 if(file.size>sourceLimit(file.name))throw Error('Direct file size limit');
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid source ID');
 const dialog=document.createElement('dialog'),frame=document.createElement('iframe');dialog.className='standalone-temporary';frame.title=tr('임시 리더','Temporary reader');
 let closing=false;const finish=async()=>{
  if(closing)return;closing=true;close.disabled=true;let timer;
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
 const lookup=(caller,requested)=>caller===frame.contentWindow&&requested===token?file:null;
 Object.defineProperty(window,'__munloomTemporarySource',{value:lookup,configurable:true});
 const leave=()=>{release();if(rememberPosition&&dialog.open)dialog.close();};window.addEventListener('pagehide',leave);
 dialog.addEventListener('close',()=>{window.removeEventListener('pagehide',leave);if(window.__munloomTemporarySource===lookup)delete window.__munloomTemporarySource;release();frame.src='about:blank';dialog.remove();},{once:true});
 frame.addEventListener('load',()=>{try{if(frame.contentWindow.location.pathname.endsWith('/local-library.html'))dialog.close();}catch{dialog.close();}});
 dialog.append(close,frame);document.body.append(dialog);dialog.showModal();frame.src=readerUrl(token,'temporary',rememberPosition);
}
export async function openSaved(record){
 if(record.kind==='linked'&&!await permission(record.handle,{prompt:true}))throw Error('Read permission was not granted.');
 location.assign(readerUrl(record.token,record.kind));
}
export function downloadFile(file){const a=document.createElement('a'),url=URL.createObjectURL(file);a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
export function installSourceUi(panel,app,{quickActions,quickStatus}={}){
 const section=document.createElement('details');section.className='standalone-source-panel';const summary=document.createElement('summary');summary.textContent=tr('연결 서재 및 저장 공간','Connected library & storage');section.append(summary);
 const info=document.createElement('p');info.textContent=tr('TXT 최대 32 MiB, EPUB·CBZ·지원 ZIP 최대 128 MiB. 대형 파일은 일반 가져오기를 사용하세요. 통합 백업에서 원본을 보존할 수 있습니다.','Direct TXT up to 32 MiB; EPUB, CBZ and supported ZIP up to 128 MiB. Use ordinary import for larger files. Portable backup can include originals.');section.append(info);
 const search=document.createElement('input');search.type='search';search.placeholder=tr('연결 서재 검색','Search connected library');search.setAttribute('aria-label',search.placeholder);const status=document.createElement('p');status.setAttribute('role','status');const list=document.createElement('div');list.className='standalone-source-list';
 let busy=false,refreshEpoch=0,rows=null,offset=0,searchTimer;
 async function run(fn){if(busy)return;busy=true;section.setAttribute('aria-busy','true');try{await fn();await refresh();}catch(e){status.textContent=String(e.message||e);}finally{busy=false;section.removeAttribute('aria-busy');}}
 const temporary=filePicker(quickActions||section,'임시 파일 읽기 (저장 안 함)','Temporary file (no file saved)',file=>{try{openTemporary(file);}catch(e){(quickStatus||status).textContent=String(e.message||e);}});temporary.dataset.standaloneTemporary='true';
 if(typeof globalThis.showOpenFilePicker==='function')section.append(button('원본 파일 연결','Link original file',()=>run(async()=>{const [handle]=await showOpenFilePicker({multiple:false,types:[{description:'Reading files',accept:{'text/plain':['.txt','.text'],'application/epub+zip':['.epub'],'application/zip':['.zip'],'application/vnd.comicbook+zip':['.cbz']}}]});if(handle){await registerLinked(handle);status.textContent=tr('연결 저장 완료','Connection saved');}})));
 if(typeof navigator.storage?.getDirectory==='function'&&typeof globalThis.FileSystemFileHandle?.prototype?.createWritable==='function')filePicker(section,'OPFS에 파일 보관','Save file in OPFS',file=>run(async()=>{await registerOpfs(file);status.textContent=tr('OPFS 저장 완료','Saved in OPFS');}));
 const cacheLabel=document.createElement('label'),cacheToggle=document.createElement('input');cacheToggle.type='checkbox';cacheToggle.checked=!!cacheSetting();cacheLabel.append(cacheToggle,document.createTextNode(tr('원격 TXT 본문 캐시 (기기에 평문 보관)','Remote TXT cache (plaintext on this device)')));const cacheStatus=document.createElement('p');
 const cacheRefresh=async()=>{try{const v=await textCache.stats();cacheStatus.textContent=`${v.count} · ${(v.bytes/1024**2).toFixed(2)} MiB`;}catch{cacheStatus.textContent=tr('캐시 용량 확인 불가','Cache size unavailable');}};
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
   row.append(button(record.kind==='opfs'?'보관본 삭제':'연결 해제',record.kind==='opfs'?'Delete stored copy':'Forget connection',()=>{if(confirm(tr('이 항목을 제거합니까? 연결 원본은 삭제되지 않습니다.','Remove this entry? External originals will not be deleted.')))void run(()=>removeSource(record));}));list.append(row);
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
