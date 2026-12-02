import {matchPreset} from '../shared/illustrated-preset-rules.mjs';
import {createFileResultList} from '../features/ui/file-result-list.mjs';
import {createEl} from '../core/utils.mjs';
import {setSiteLanguageText,t} from '../features/settings/site-language-runtime.mjs';
import {isLocalReadingSource} from '../shared/document-source-types.mjs';

import {getLocalBookRecord,loadLocalState,localBookTrashedAt,updateLocalState} from './library-store.mjs';
import {SHA256Stream} from './sha256-stream.mjs';
import {formatLocalStorageBytes,localStorageCapacity} from './storage-capacity.mjs';

const checkpointMaxAge=7*24*60*60*1000;
const checkpointBucketLimit=128;
const encoder=new TextEncoder();

async function fileCheckpoint(file,prefix,signal){
 let hash;
 if(file.size<=2*1024**2&&globalThis.crypto?.subtle){
  const bytes=await new Blob([prefix,file]).arrayBuffer();
  signal.throwIfAborted();
  hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
 }else{
  const digest=new SHA256Stream().update(prefix),reader=file.stream().getReader();
  const abort=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',abort,{once:true});
  try{
   for(;;){
    signal.throwIfAborted();
    const {done,value}=await reader.read();
    signal.throwIfAborted();
    if(done)break;
    digest.update(value);
   }
   hash=digest.digestHex();
  }finally{
   signal.removeEventListener('abort',abort);
   void reader.cancel().catch(()=>{});
   reader.releaseLock();
  }
 }
 return hash;
}

async function importWithCheckpoint(file,encoding,signal,importFile,presets){
 const preset=matchPreset(presets||[],file.name);
 // A changed rule must re-interpret the source, not reuse a comic/raw checkpoint.
 if(preset)return importFile(file,encoding,{signal,illustratedPreset:preset});
 const comic=/\.(?:cbz|zip)$/i.test(file.name),text=/\.te?xt$/i.test(file.name);
 const descriptor=JSON.stringify([file.webkitRelativePath||file.name,encoding,file.size]);
 const prefix=encoder.encode(comic?'local-cbz-v1\0':descriptor);
 const key=new SHA256Stream().update(encoder.encode(descriptor)).digestHex();
 const bucket='local-import-source.v2.'+key[0];
 const previous=(await loadLocalState(bucket).catch(()=>null))?.completed?.find(row=>row[0]===key&&Date.now()-row[3]<checkpointMaxAge);
 let fingerprint;
 if(previous){
  fingerprint=await fileCheckpoint(file,prefix,signal).catch(()=>null);
  signal.throwIfAborted();
  const book=fingerprint&&fingerprint===previous[1]&&await getLocalBookRecord(previous[2]).catch(()=>null);
  if(book&&!localBookTrashedAt(book))return {duplicate:true};
 }
 signal.throwIfAborted();
 const result=await importFile(file,encoding,{signal,rawHashPrefix:text&&!fingerprint?prefix:null,...(presets&&/\.zip$/i.test(file.name)?{imageZip:true}:{})});
 fingerprint ||= comic?result.book?.contentHash:(result.sourceHash||null);
 // ZIP documents read selected entries only. Record a descriptor on their first
 // import and require a complete byte match before skipping any later import.
 if(result.book){
  const at=Date.now();
  await updateLocalState(bucket,state=>({completed:[[key,fingerprint,result.book.id,at],
   ...(state.completed||[]).filter(row=>row[0]!==key&&at-row[3]<checkpointMaxAge)].slice(0,checkpointBucketLimit)})).catch(()=>{});
 }
 return result;
}

// Process one file at a time. A failed file must not discard the rest of a batch.
export function createLocalImportBatch({status,encoding,files,folder,fileButton,folderButton,importFile,preparePresets,refresh,isDisposed,isBlocked=()=>false,onBusy=()=>{}}){
 const progress=createEl('progress',{class:'local-import-progress',max:'1',value:'0',hidden:true,'aria-label':'파일 가져오기'});
 const view=createFileResultList({onRetry:entry=>{if(busy||closed||isBlocked()||!entry.file)return;change(entry,'pending');void run([entry]);}});
 const retry=createEl('button',{type:'button',text:'다시 시도',hidden:true});
 const stop=createEl('button',{type:'button',text:'중단',hidden:true});
 const capacityNotice=createEl('p',{role:'status',hidden:true});
 const accept=createEl('button',{type:'button',text:'가져오기',hidden:true});
 const decline=createEl('button',{type:'button',text:'취소',hidden:true});
 const capacityActions=createEl('div',{class:'local-import-results-actions',hidden:true},[accept,decline]);
 const actions=createEl('div',{class:'local-import-results-actions',hidden:true},[retry,stop]);
 status.after(capacityNotice,capacityActions,progress,view.element,actions);
 let entries=[],counts={},busy=false,closed=false,controller=null,work=[],resolveCapacity=null,ignored=0;
 const names={added:'완료',duplicate:'중복본',failed:'실패',pending:'대기',canceled:'취소'};
 function change(entry,state,error=''){
  if(entry.state!==state){counts[entry.state]=(counts[entry.state]||0)-1;counts[state]=(counts[state]||0)+1;entry.state=state;}
  entry.error=error;if(!closed)view.update(entry);
 }
 function summary(){
  status.replaceChildren();
  for(const state of ['added','duplicate','failed','canceled']){
   const count=counts[state]||0;if(!count)continue;
   if(status.childNodes.length)status.append(document.createTextNode(' · '));
   const label=createEl('span');setSiteLanguageText(label,names[state]);
   status.append(label,document.createTextNode(' '+count));
  }
  if(ignored){if(status.childNodes.length)status.append(document.createTextNode(' · '));status.append(document.createTextNode(t('지원하지 않는 파일')+' '+ignored));}
  if(!entries.length&&!ignored)status.textContent=t('파일을 선택하세요.');
 }
 async function confirmCapacity(selected,signal){
  const bytes=selected.reduce((total,entry)=>total+entry.file.size,0);
  const {available}=await localStorageCapacity();
  if(signal.aborted||closed)return false;
  if(available===null||bytes<=available)return true;
  capacityNotice.replaceChildren(
   document.createTextNode(t('파일 크기')+' '+formatLocalStorageBytes(bytes)+' '),
   document.createTextNode('(≈ '+formatLocalStorageBytes(available)+' · '+t('사이트 저장 공간')+' '+t('· 남은').replace(/^·\s*/, '')+')')
  );
  capacityActions.hidden=capacityNotice.hidden=accept.hidden=decline.hidden=false;
  decline.focus();
  try{
   return await new Promise(resolve=>{resolveCapacity=resolve;});
  }finally{
   resolveCapacity=null;
   capacityActions.hidden=capacityNotice.hidden=accept.hidden=decline.hidden=true;
  }
 }
 accept.onclick=()=>resolveCapacity?.(true);
 decline.onclick=()=>resolveCapacity?.(false);
 async function run(selected){
  if(busy||closed||isBlocked())return;
  busy=true;controller=new AbortController();work=selected;onBusy(true);
  fileButton.disabled=folderButton.disabled=encoding.disabled=true;
  status.textContent=t('진행 중');
  actions.hidden=false;stop.hidden=false;stop.disabled=false;retry.hidden=true;progress.hidden=false;progress.max=Math.max(1,work.length);progress.value=0;
  const selectedEncoding=encoding.value;let changed=false;
  try{
   view.setBusy(true);
   const signal=controller.signal;
   if (!await confirmCapacity(work,signal)) controller.abort();
   let presets;
   // One immutable active-rule snapshot for the entire batch. Non-ZIP imports do not fetch.
   let presetError;
   if(!signal.aborted&&preparePresets&&work.some(entry=>/\.zip$/i.test(entry.file.name)))try{presets=(await preparePresets({signal})).presets;}catch(error){presetError=error;}
   for(let i=0;i<work.length;i++){
    const entry=work[i];if(controller.signal.aborted)break;
    status.textContent=(i+1)+'/'+work.length+' · '+entry.name;
    try{
     if(presetError&&/\.zip$/i.test(entry.file.name))throw presetError;
     const result=await importWithCheckpoint(entry.file,selectedEncoding,signal,importFile,presets);
     change(entry,result.duplicate&&!result.restored&&!result.illustrationsAdded?'duplicate':'added');
     changed ||= entry.state==='added';
     entry.file=null; // Only failed/unprocessed files are retained for an explicit retry.
    }catch(error){
     if(controller.signal.aborted||error.name==='AbortError'){change(entry,'canceled');break;}
     change(entry,'failed',String(error.message||error));
    }
    progress.value=i+1;
   }
   for(const entry of work)if(entry.state==='pending')change(entry,'canceled');
  }finally{
   // Publish committed files even when the dialog was closed during another read.
   let refreshError='';
   if(changed&&!isDisposed())try{await refresh();}catch(error){refreshError=String(error.message||error);}
   work=[];controller=null;busy=false;onBusy(false);
   if(!closed){fileButton.disabled=folderButton.disabled=encoding.disabled=false;files.value=folder.value='';stop.hidden=true;progress.hidden=true;view.setBusy(false);retry.hidden=!entries.some(e=>e.file&&(e.state==='failed'||e.state==='canceled'));actions.hidden=retry.hidden;summary();if(refreshError)status.append(document.createTextNode(' · '+refreshError));}
  }
 }
 async function ingest(list){
  if(busy||closed||isBlocked())return;
  const supplied=Array.from(list||[]);
  entries=supplied.filter(file=>isLocalReadingSource(file.name)).map(file=>({file,name:file.webkitRelativePath||file.name,state:'pending',error:''}));
  ignored=supplied.length-entries.length;counts={pending:entries.length};view.setEntries(entries);
  if(!entries.length){files.value=folder.value='';retry.hidden=actions.hidden=true;summary();return;}
  return run(entries.slice());
 }
 retry.onclick=()=>{if(busy||closed||isBlocked())return;const pending=entries.filter(e=>e.file&&(e.state==='failed'||e.state==='canceled'));for(const entry of pending)change(entry,'pending');void run(pending);};
 stop.onclick=()=>{controller?.abort();resolveCapacity?.(false);stop.disabled=true;};
 return {ingest,isBusy:()=>busy,dispose(){if(closed)return;closed=true;controller?.abort();resolveCapacity?.(false);entries.length=0;work.length=0;view.clear();retry.onclick=stop.onclick=accept.onclick=decline.onclick=null;}};
}
