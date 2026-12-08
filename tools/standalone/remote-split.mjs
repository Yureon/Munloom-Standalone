import {beginBackupJob} from './backup-jobs.mjs';
// Transfer a saved immutable split set or a freshly generated set, one object at a time.
// Saved files or an opt-in sealed checkpoint support resume after reload.
import {readSplitManifest,verifySplitPart,prepareSplit,preparedSplitHash,MAX_MANIFEST,MAX_PARTS,MAX_TOTAL,MAX_SPLIT_PART,restoreSplit} from './split-backup.mjs';
import {hashBlob,withStagedSplitFiles,supportsDiskText} from './source-store.mjs';
import {encryptBackup,decryptBackup,readBoundedBlob,ENCRYPTION_OVERHEAD} from './remote-crypto.mjs';
import {s3BucketUrl} from './s3-storage.mjs';
import {remoteOptions} from './remote-options.mjs';
import {splitCheckpoint} from './split-checkpoint.mjs';
import {CLOUD_SPLIT_DIRECTORY} from './cloud-split.mjs';
import {operationError,button,tr,labelText,labelAttr,downloadFile,managementField} from './source-ui.mjs';
const HEX=/^[a-f0-9]{64}$/;
const objectName=/^[a-f0-9]{64}(?:\.munloom-set|\.[0-9]{4}\.munloom-part)$/;
export function resumeDestination(target,credentials,ask){
 const kind=credentials.s3?'s3':credentials.bearer?'bearer':'basic';
 const account=kind==='s3'?credentials.s3.accessKey:kind==='basic'?credentials.username||'':ask();
 if(typeof account!=='string'||account.length>512||kind==='bearer'&&!account.trim())throw Error('Backup account identity required');
 return JSON.stringify(['v2',target,kind,account,credentials.s3?.region||'']);
}
export function splitDirectory(value,origin){
 // Canonical path validation rejects escaped separators and ambiguous segments.
 return s3BucketUrl(value,origin).href;
}
function objectUrl(directory,name){if(!objectName.test(name))throw Error('Invalid split object name');return directory+name;}
function httpError(status){return Object.assign(Error(`Split backup storage HTTP ${status}`),{status});}
// Only a transport TypeError (e.g. failed fetch) or selected transient HTTP
// statuses are retried. Never retry invalid data, crypto errors or conflicts.
function transient(error){return error?.splitTransportFailure===true||[408,500,502,503,504].includes(error?.status);}
function closeResponse(r){return r.body?.cancel().catch(()=>{});}
export function createSplitTransfer({directory,origin,transfer,passphrase=''}){
 directory=splitDirectory(directory,origin);if(typeof transfer!=='function')throw Error('Missing split transfer adapter');
 if(passphrase&&(typeof passphrase!=='string'||passphrase.length<12||passphrase.length>1024))throw Error('Use an encryption passphrase of 12–1024 characters');
 async function request(args){try{return await transfer(args);}catch(error){if(error?.name==='TypeError'&&!args.signal?.aborted)throw Object.assign(Error('Split backup transport interrupted',{cause:error}),{splitTransportFailure:true});throw error;}}
 async function read(name,max,signal,{missing=false}={}){
  signal?.throwIfAborted();const response=await request({url:objectUrl(directory,name),method:'GET',signal});
  if(response.status!==200){await closeResponse(response);if(missing&&response.status===404)return null;throw httpError(response.status);}
  const wireMax=max+(passphrase?ENCRYPTION_OVERHEAD:0);let blob=await readBoundedBlob(response,wireMax,signal);
  if(passphrase)blob=await decryptBackup(blob,passphrase,{maxBytes:wireMax,signal});
  signal?.throwIfAborted();if(!blob.size||blob.size>max)throw Error('Invalid remote split object size');return new File([blob],name);
 }
 async function same(name,expected,signal,{missing=false}={}){
  const existing=await read(name,expected.size,signal,{missing});if(!existing)return false;
  if(existing.size!==expected.size||await hashBlob(existing,signal)!==expected.rawHash)throw Error('Remote split object conflict; existing file was not overwritten');return true;
 }
 async function ensure(file,expected,signal,{verified=false}={}){
  // Existing bytes are read and verified, never trusted on ETag or size alone.
  if(!file||file.name!==expected.file||file.size!==expected.size)throw Error('Invalid or incomplete split backup set');
  const exists=await same(file.name,expected,signal,{missing:true});
  // Selected files and checkpoint reads are verified again in the transfer
  // phase, including before skipping an existing remote object. Only a
  // freshly prepared exact File with a computed digest may skip this pass.
  if(!verified)await verifySplitPart(file,{...expected,file:file.name},{signal});
  signal?.throwIfAborted();if(exists){await transfer.confirmUploaded?.(file.name);return 'skipped';}
  const body=transfer.resumeBody?.(file.name,expected.rawHash)??(passphrase?await encryptBackup(file,passphrase,{maxBytes:file.size+ENCRYPTION_OVERHEAD,signal}):file);
  signal?.throwIfAborted();const result=await request({url:objectUrl(directory,file.name),method:'PUT',body,signal,rawHash:expected.rawHash});
  const status=result.status;await closeResponse(result);
  if(![200,201,204,412].includes(status))throw httpError(status);
  // 412 covers a simultaneous create; only accept it if exact bytes match.
  await same(file.name,expected,signal);await transfer.confirmUploaded?.(file.name);return status===412?'skipped':'uploaded';
 }
 async function upload(files,{signal,onProgress=()=>{}}={}){
  if(files.length<2||files.length>MAX_PARTS+1)throw Error('Invalid or incomplete split backup set');
  const map=new Map(files.map(f=>[f.name,f]));if(map.size!==files.length)throw Error('Duplicate split file names');
  const manifests=files.filter(f=>/\.munloom-set$/.test(f.name));if(manifests.length!==1)throw Error('Select one split backup manifest and all its parts');
  const manifest=manifests[0],m=await readSplitManifest(manifest,{signal});if(m.parts.length+1!==files.length)throw Error('Invalid or incomplete split backup set');
  return uploadSnapshot(manifest,i=>map.get(m.parts[i].file),{signal,onProgress});
 }
 async function uploadSnapshot(manifest,readPart,{signal,onProgress=()=>{},uploadJournal}={}){
  const m=await readSplitManifest(manifest,{signal}),manifestExpected={size:manifest.size,rawHash:await hashBlob(manifest,signal)};
  for(const [i,row] of m.parts.entries()){await verifySplitPart(await readPart(i),row,{signal});onProgress({phase:'validate',done:i+1,total:m.parts.length});}
  if(uploadJournal){if(!passphrase||typeof transfer.attachUploadJournal!=='function')throw Error('Encrypted cloud checkpoint required');await transfer.attachUploadJournal({...uploadJournal,passphrase,expected:new Map([...m.parts,{...manifestExpected,file:manifest.name}].map(row=>[row.file,row])),signal});}
  await same(manifest.name,manifestExpected,signal,{missing:true});
  let uploaded=0,skipped=0,done=0;const total=m.parts.length+1;
  for(const [i,row] of [...m.parts,{...manifestExpected,file:manifest.name}].entries()){
   signal?.throwIfAborted();const file=i===m.parts.length?manifest:await readPart(i);
   const outcome=await ensure(file,row,signal);if(outcome==='uploaded')uploaded++;else skipped++;
   onProgress({phase:'transfer',done:++done,total,uploaded,skipped});
  }
  return {set:m.set,uploaded,skipped,parts:m.parts.length};
 }
 // Own the staged exporter for this operation. Retain only the current
 // File plus small descriptors; the producer is not advanced until it is verified.
 async function uploadDirect({signal,onProgress=()=>{},prepare=prepareSplit}={}){
  signal?.throwIfAborted();onProgress({phase:'prepare',done:0,total:0});
  const prepared=await prepare({signal});
  try{
   signal?.throwIfAborted();const {set,count}=prepared;
   if(!HEX.test(set)||!Number.isSafeInteger(count)||count<1||count>MAX_PARTS)throw Error('Invalid prepared split backup');
   const name=`${set}.munloom-set`,total=count+1,parts=[];let bytes=0,uploaded=0,skipped=0,retries=0;
   onProgress({phase:'transfer',set,done:0,total,uploaded,skipped});
   // A newly generated namespace must not already advertise a completed set.
   // Do not modify any object in that namespace if a manifest exists.
   if(await read(name,MAX_MANIFEST,signal,{missing:true}))throw Error('Remote split manifest already exists; no parts were written');
   async function send(file,row,done,verified=false){
    let outcome;try{outcome=await ensure(file,row,signal,{verified});}catch(error){signal?.throwIfAborted();if(!transient(error))throw error;retries++;onProgress({phase:'retry',set,done:done-1,total,uploaded,skipped,retries});outcome=await ensure(file,row,signal,{verified});}
    if(outcome==='uploaded')uploaded++;else skipped++;
    onProgress({phase:'transfer',set,done,total,uploaded,skipped,retries});
   }
   for(let i=0;i<count;i++){
    signal?.throwIfAborted();const file=await prepared.nextPart(),expected=`${set}.${String(i).padStart(4,'0')}.munloom-part`;
    if(!file||file.name!==expected||!Number.isSafeInteger(file.size)||file.size<=0||file.size>MAX_SPLIT_PART)throw Error('Invalid prepared split part');
    bytes+=file.size;if(bytes>MAX_TOTAL)throw Error('Prepared split backup exceeds total limit');
    const proof=preparedSplitHash(file),row={file:expected,size:file.size,rawHash:proof??await hashBlob(file,signal)};
    await send(file,row,i+1,proof!==undefined);parts.push(row);
   }
   // The final manifest must describe exactly the verified objects, in order.
   signal?.throwIfAborted();const file=await prepared.nextPart(),data=await readSplitManifest(file,{signal});
   if(data.set!==set||data.parts.length!==count||!parts.every((row,i)=>['file','size','rawHash'].every(k=>row[k]===data.parts[i][k])))throw Error('Prepared split manifest differs from transferred parts');
   await send(file,{file:name,size:file.size,rawHash:await hashBlob(file,signal)},total);
   return {set,uploaded,skipped,parts:count,retries};
  }finally{await prepared.cleanup();}
 }
 async function manifest(set,{signal}={}){
  if(typeof set!=='string'||!HEX.test(set))throw Error('Invalid split backup set ID');const file=await read(`${set}.munloom-set`,MAX_MANIFEST,signal);return {file,data:await readSplitManifest(file,{signal})};
 }
 async function part(set,index,{signal}={}){
  // Re-read and verify the manifest on every independent download; no stale
  // in-memory manifest or credential state is used after a reload.
  const {data}=await manifest(set,{signal});if(!Number.isSafeInteger(index)||index<0||index>=data.parts.length)throw Error('Invalid split part number');
  const row=data.parts[index],file=await read(row.file,row.size,signal);return verifySplitPart(file,row,{signal});
 }
 async function restoreDirect(set,{signal,onProgress=()=>{},stage=withStagedSplitFiles,restore=restoreSplit}={}){const {file,data}=await manifest(set,{signal});return stage(data.parts,async row=>verifySplitPart(await read(row.file,row.size,signal),row,{signal}),parts=>restore([file,...parts],{signal}),{signal,onProgress});}
 return {upload,uploadSnapshot,uploadDirect,manifest,part,restoreDirect,supportsUploadJournal:typeof transfer.attachUploadJournal==='function'};
}
export function installRemoteSplit(panel,{cloud=false,app}={}){
 const section=document.createElement('details');section.className='standalone-source-panel standalone-remote standalone-remote-split';if(cloud)section.dataset.standaloneCloudSplit='true';else section.dataset.standaloneRemoteSplit='true';
 const summary=document.createElement('summary');if(cloud){const caption=document.createElement('span');labelText(caption,'Google Drive / OneDrive 분할 백업','Google Drive / OneDrive split backup');summary.append(caption,document.createTextNode(' · Dropbox / Box'));}else labelText(summary,'원격 분할 백업','Remote split backup');
 const note=document.createElement('p');labelText(note,'먼저 로컬 분할 백업을 저장하세요. 동일한 모든 파일을 다시 선택하면 검증된 원격 조각을 건너뜁니다. 기존 원격 폴더와 조건부 파일 생성(If-None-Match)이 필요합니다. 암호화 암호를 입력하지 않으면 평문으로 전송됩니다.','Save a local split backup first. Reselect the complete identical set to skip verified remote parts. Requires an existing remote directory and conditional file creation (If-None-Match). Without a passphrase, uploads are plaintext.');
 if(cloud)labelText(note,'기존 폴더의 실제 ID와 쓰기 가능한 OAuth 토큰을 입력하세요. 동일 세트 재선택으로 재개합니다. Google Drive에서 중복 파일명이 발견되면 중단합니다. 암호가 없으면 평문으로 전송됩니다.','Enter an existing folder ID and a writable OAuth token. Reselect an identical set to resume. Duplicate Google Drive names stop the operation. Without a passphrase, uploads are plaintext.');
 const form=document.createElement('form');form.onsubmit=e=>e.preventDefault();
 function field(type,ko,en){const el=document.createElement('input');el.type=type;el.autocomplete='off';labelAttr(el,'aria-label',ko,en);labelAttr(el,'placeholder',ko,en);if(type==='file'||type==='number'){form.append(el);return el;}return managementField(form,el,ko,en);}
 let directory,options;
 if(cloud){
  const provider=document.createElement('select');labelAttr(provider,'aria-label','클라우드 저장소','Cloud storage');for(const [v,n] of [['google','Google Drive'],['onedrive','OneDrive'],['dropbox','Dropbox'],['box','Box (Beta)']]){const option=document.createElement('option');option.value=v;option.textContent=n;provider.append(option);}managementField(form,provider,'클라우드 저장소','Cloud storage');
  directory=field('text','클라우드 백업 폴더 ID','Cloud backup folder ID');directory.maxLength=512;
  const token=field('password','OAuth 액세스 토큰','OAuth access token'),phrase=field('password','백업 암호화 암호 (선택, 12자 이상)','Backup encryption passphrase (optional, 12+ characters)');token.autocomplete=phrase.autocomplete='new-password';
  const scopes=document.createElement('p');scopes.textContent='Dropbox OAuth: account_info.read / files.metadata.read / files.content.read / files.content.write';scopes.hidden=true;form.append(scopes);options={read(){return {credentials:{provider:provider.value,folderId:directory.value.trim(),token:token.value},passphrase:phrase.value};},clear(){token.value=phrase.value='';},disable(v){for(const el of [provider,token,phrase])el.disabled=v;}};provider.onchange=()=>{directory.value='';options.clear();scopes.hidden=provider.value!=='dropbox';restoreRemote.hidden=!['dropbox','box'].includes(provider.value)||!supportsDiskText();};
 }else{directory=field('url','원격 백업 폴더 URL (끝에 /)','Remote backup directory URL (ending in /)');options=remoteOptions(form);}
 const directNote=document.createElement('p');labelText(directNote,'로컬 파일 저장 없이 분할 백업을 생성하여 전송합니다. 암호가 없으면 평문으로 전송됩니다. 작업이 종료되면 직접 생성한 세트는 재개할 수 없습니다.','Create and upload a split backup without saving local files. Without a passphrase, uploads are plaintext. Directly generated sets cannot be resumed after the operation ends.');form.append(directNote);
 const files=field('file','분할 백업 파일 선택','Select split backup files');files.multiple=true;files.accept='.munloom-set,.munloom-part';const fileLabel=document.createElement('label');labelText(fileLabel,'분할 백업 파일 선택','Select split backup files');files.id=cloud?'standalone-cloud-split-files':'standalone-remote-split-files';fileLabel.htmlFor=files.id;form.insertBefore(fileLabel,files);
 const set=field('text','분할 백업 세트 ID','Split backup set ID');set.maxLength=64;const number=field('number','조각 번호 (1부터)','Part number (starting at 1)');number.min='1';number.max=String(MAX_PARTS);number.step='1';number.value='1';
 const partLabel=document.createElement('label');labelText(partLabel,'조각 번호 (1부터)','Part number (starting at 1)');number.id=cloud?'standalone-cloud-split-number':'standalone-remote-split-number';partLabel.htmlFor=number.id;form.insertBefore(partLabel,number);
 const status=document.createElement('p');status.setAttribute('role','status');const progress=document.createElement('progress');progress.hidden=true;labelAttr(progress,'aria-label','분할 백업 진행률','Split backup progress');
 let controller;
 const checkpointStatus=document.createElement('p');checkpointStatus.setAttribute('role','status');
 async function refreshCheckpoint(){try{const job=await splitCheckpoint.status();checkpointStatus.textContent=job?(job.ready?tr('재개용 백업 준비 완료','Resumable backup ready'):tr('미완료 로컬 백업','Incomplete local backup'))+` · ${job.set} · ${job.next}/${job.count+1}`:tr('저장된 재개용 백업 없음','No saved resumable backup');if(!controller){resume.disabled=exportLocal.disabled=!job?.ready;prepare.disabled=!!job;discard.disabled=!job;}}catch(e){checkpointStatus.textContent=String(e.message||e);resume.disabled=exportLocal.disabled=prepare.disabled=discard.disabled=true;}}
 function checkpointButtons(disabled){for(const el of [prepare,resume,discard,refresh,exportLocal])el.disabled=disabled;}
 async function localCheckpoint(action){
  if(controller)return;
  if(action==='prepare'&&!confirm(tr('재개용 백업을 브라우저에 평문으로 저장합니다. 최대 2 GiB이며 원격 암호화와 별개입니다. 완료 후 직접 삭제하세요.','Save a plaintext resumable backup in this browser, up to 2 GiB. This is separate from remote encryption. Delete it manually when finished.')))return;
  let exportNumber;if(action==='export'){const value=prompt(tr('내려받을 로컬 조각 번호 (목록 파일은 0, 첫 조각은 1)','Local part number to download (0 for manifest, 1 for first part)'));if(value===null)return;if(!/^\d+$/.test(value))return;exportNumber=Number(value);if(!confirm(tr('암호화되지 않은 로컬 백업 파일을 저장할까요?','Download an unencrypted local backup file?')))return;}
  if(action==='discard'&&!confirm(tr('로컬 재개용 백업만 삭제할까요? 원격 파일은 삭제하지 않습니다.','Delete only the local resumable backup? Remote files will not be deleted.')))return;
  controller=new AbortController();const signal=controller.signal;checkpointButtons(true);const fields=[directory,files,set,number,upload,direct,manifest,part,restoreRemote];for(const f of fields)f.disabled=true;options.disable(true);cancel.disabled=false;progress.hidden=true;
  const timer=setTimeout(()=>controller?.abort(),30*60*1000);
  let release;try{release=await beginBackupJob(app,signal,{owner:section,status,cancel:controller.abort.bind(controller),progress,purpose:'backup'});if(action==='discard'){await splitCheckpoint.clear();}else if(action==='export'){downloadFile(await splitCheckpoint.exportPart(exportNumber,{signal}));labelText(status,'조각 검증 및 다운로드 요청','Part verified; download requested');}else{const result=await splitCheckpoint.prepare({signal,onProgress:event=>{set.value=event.set;progress.hidden=false;progress.max=event.total;progress.value=event.done;status.textContent=tr('재개용 백업 준비 중…','Preparing resumable backup…')+` ${event.done}/${event.total}`;}});set.value=result.set;labelText(status,'재개용 백업 준비 완료','Resumable backup ready');}}catch(e){status.textContent=operationError(e,'transfer');}finally{release?.();clearTimeout(timer);controller=null;options.disable(false);for(const f of fields)f.disabled=false;cancel.disabled=true;checkpointButtons(false);await refreshCheckpoint();}
 }
 async function run(action){
  if(controller)return;let config,target;try{config=options.read();target=cloud?CLOUD_SPLIT_DIRECTORY:splitDirectory(directory.value.trim(),location.origin);}catch(e){status.textContent=operationError(e,'transfer');return;}
  if(action==='restore-direct'&&(!cloud||!['dropbox','box'].includes(config.credentials.provider)||!supportsDiskText()))return;
  if(action==='restore-direct'&&!confirm(tr('기존 항목을 유지하고 복원할까요?','Restore while preserving existing items?')+'\n'+tr('복원 중 임시 평문 데이터가 기기에 저장됩니다.','Temporary plaintext data is stored on this device during restore.')))return;
  if(!confirm(tr('선택한 원격 저장소와 통신할까요? 업로드 시 소설과 독서 기록이 포함됩니다.','Connect to the selected storage? Uploads contain novels and reading records.')+'\n'+(cloud?config.credentials.provider+' / '+config.credentials.folderId:new URL(target).origin)))return;
  controller=new AbortController();const signal=controller.signal;
  // Reset deadline per explicit operation (upload may contain many large parts).
  const timer=setTimeout(()=>controller?.abort(),30*60*1000);
  const fields=[directory,files,set,number,upload,direct,manifest,part,restoreRemote];for(const f of fields)f.disabled=true;checkpointButtons(true);options.disable(true);cancel.disabled=false;progress.hidden=true;labelText(status,'처리 중…','Working…');
  let release;try{
   release=await beginBackupJob(app,signal,{owner:section,status,cancel:controller.abort.bind(controller),progress,purpose:['manifest','part','restore-direct'].includes(action)?'restore':'backup'});
   const transport=cloud?await window.__munloomCloudSplit(config.credentials):args=>window.__munloomSplitTransfer({...args,...config.credentials});
   const session=createSplitTransfer({directory:target,origin:location.origin,passphrase:config.passphrase,transfer:transport});
   if(action==='resume'){
    const destination=cloud?JSON.stringify(['v2',config.credentials.provider,config.credentials.folderId,await transport.identity(signal)]):resumeDestination(target,config.credentials,()=>prompt(tr('재개용 백업 계정 구분값을 입력하세요. 동일한 계정에는 같은 값을 사용하세요.','Enter a backup account label. Use the same label for the same account.')));
    const persistSession=cloud&&session.supportsUploadJournal&&!!config.passphrase&&confirm(tr('암호화된 전송 세션과 현재 조각을 이 브라우저에 저장하여 재시작 후 이어 보낼까요? 추가 저장 공간이 필요하며 동일한 백업 암호가 필요합니다.','Save the encrypted upload session and current part in this browser to resume after restart? Extra storage and the same backup passphrase are required.'));
    const result=await splitCheckpoint.resume(session,{target:destination,encrypted:!!config.passphrase,persistSession,confirmExpired:()=>confirm(tr('이전 전송 세션이 만료되었거나 사용할 수 없습니다. 현재 암호화된 조각을 처음부터 다시 전송할까요?','The previous upload session is expired or unavailable. Restart this encrypted part from the beginning?')),signal,onProgress:event=>{progress.hidden=false;progress.max=event.total;progress.value=event.done;status.textContent=(event.phase==='validate'?tr('분할 파일 검증 중…','Validating split files…'):tr('분할 파일 전송 중…','Transferring split files…'))+` ${event.done}/${event.total}`;}});set.value=result.set;status.textContent=tr('분할 백업 전송 완료','Split backup uploaded')+` · ${tr('전송','Uploaded')}: ${result.uploaded} · ${tr('건너뜀','Skipped')}: ${result.skipped}`;
   }else if(action==='upload'){
    const result=await session.upload([...files.files],{signal,onProgress:event=>{progress.hidden=false;progress.max=event.total;progress.value=event.done;status.textContent=(event.phase==='validate'?tr('분할 파일 검증 중…','Validating split files…'):tr('분할 파일 전송 중…','Transferring split files…'))+` ${event.done}/${event.total}`;}});set.value=result.set;status.textContent=tr('분할 백업 전송 완료','Split backup uploaded')+` · ${tr('전송','Uploaded')}: ${result.uploaded} · ${tr('건너뜀','Skipped')}: ${result.skipped}`;
   }else if(action==='direct'){
    set.value='';
    const result=await session.uploadDirect({signal,onProgress:event=>{if(event.set)set.value=event.set;if(event.phase==='prepare'){labelText(status,'분할 백업 준비 중…','Preparing split backup…');return;}progress.hidden=false;progress.max=event.total;progress.value=event.done;status.textContent=(event.phase==='retry'?tr('현재 조각 재시도 중…','Retrying current part…'):tr('분할 파일 전송 중…','Transferring split files…'))+` ${event.done}/${event.total}`;}});
    set.value=result.set;status.textContent=tr('분할 백업 전송 완료','Split backup uploaded')+` · ${tr('전송','Uploaded')}: ${result.uploaded} · ${tr('건너뜀','Skipped')}: ${result.skipped}`;
   }else if(action==='restore-direct'){const result=await session.restoreDirect(set.value.trim(),{signal,onProgress:event=>{progress.hidden=false;progress.max=event.total;progress.value=event.done;status.textContent=`${tr('분할 파일 검증 중…','Validating split files…')} ${event.done}/${event.total}`;}});status.textContent=`${tr('복원 완료','Restore complete')} · ${result.added} / ${result.ordinary.count}`;await app.standaloneRefreshSources?.();location.reload();
   }else if(action==='manifest'){
    const result=await session.manifest(set.value.trim(),{signal});downloadFile(result.file);number.max=String(result.data.parts.length);number.value='1';status.textContent=tr('목록 파일 검증 및 다운로드 요청','Manifest verified; download requested')+` · ${result.data.parts.length}`;
   }else{
    const n=Number(number.value);const file=await session.part(set.value.trim(),n-1,{signal});downloadFile(file);if(n<Number(number.max))number.value=String(n+1);labelText(status,'조각 검증 및 다운로드 요청','Part verified; download requested');
   }
  }catch(e){status.textContent=operationError(e,'transfer');if(action==='direct'&&set.value)status.textContent+=' · '+tr('미완료 세트가 원격에 남을 수 있습니다.','An incomplete set may remain on remote storage.');}finally{release?.();clearTimeout(timer);controller=null;if(cloud)options.clear();options.disable(false);for(const f of fields)f.disabled=false;cancel.disabled=true;checkpointButtons(false);if(section.open)await refreshCheckpoint();}
 }
 const direct=button('분할 백업 생성 및 전송','Create and upload split backup',()=>void run('direct'));direct.dataset.remoteSplitDirect='true';form.insertBefore(direct,fileLabel);form.insertBefore(note,fileLabel);
 const upload=button('분할 세트 전송 또는 재개','Upload or resume split set',()=>void run('upload')),manifest=button('목록 파일 내려받기','Download manifest',()=>void run('manifest')),part=button('선택한 조각 내려받기','Download selected part',()=>void run('part')),cancel=button('취소','Cancel',()=>controller?.abort());cancel.disabled=true;
 const restoreRemote=button('분할 백업 복원','Restore split backup',()=>void run('restore-direct'));restoreRemote.hidden=true;restoreRemote.dataset.dropboxSplitRestore='true';restoreRemote.dataset.backupPurpose='restore';
 const exportLocal=button('로컬 재개용 백업 조각 저장','Download local checkpoint part',()=>void localCheckpoint('export'));exportLocal.disabled=true;
 const prepare=button('재개용 백업 준비','Prepare resumable backup',()=>void localCheckpoint('prepare')),resume=button('저장된 백업 전송 또는 재개','Upload or resume saved backup',()=>void run('resume')),discard=button('재개용 로컬 백업 삭제','Delete local resumable backup',()=>void localCheckpoint('discard')),refresh=button('재개용 백업 상태 새로고침','Refresh resumable backup status',()=>void refreshCheckpoint());
 prepare.dataset.splitCheckpointPrepare='true';resume.dataset.splitCheckpointResume='true';discard.dataset.splitCheckpointDelete='true';resume.disabled=discard.disabled=true;
 const checkpointNote=document.createElement('p');labelText(checkpointNote,'재개용 백업은 별도 선택 기능입니다. 준비가 완료된 후 브라우저를 종료해도 다시 전송할 수 있습니다. 두 패널에서 같은 로컬 세트를 사용합니다.','Resumable backup is optional. Once preparation completes, upload can resume after browser closure. Both panels share the same local set.');
 form.insertBefore(checkpointNote,fileLabel);for(const el of [prepare,resume,discard,refresh,exportLocal,checkpointStatus])form.insertBefore(el,fileLabel);
 direct.dataset.backupPurpose='backup';upload.dataset.backupPurpose='backup';prepare.dataset.backupPurpose='backup';resume.dataset.backupPurpose='backup';manifest.dataset.backupPurpose='restore';part.dataset.backupPurpose='restore';files.dataset.backupPurpose='backup';fileLabel.dataset.backupPurpose='backup';number.dataset.backupPurpose='restore';partLabel.dataset.backupPurpose='restore';directNote.dataset.backupPurpose=checkpointNote.dataset.backupPurpose='backup';
 for(const control of [discard,refresh,exportLocal,checkpointStatus])control.dataset.backupPurpose='backup';
 const clear=()=>{controller?.abort();options.clear();files.value='';};section.addEventListener('toggle',()=>{if(!section.open)clear();else void refreshCheckpoint();});window.addEventListener('pagehide',clear);
 form.append(upload,manifest,part,restoreRemote,cancel);section.append(summary,form,progress,status);panel.append(section);
}
