import {beginBackupJob} from './backup-jobs.mjs';
import {s3ObjectUrl} from './s3-storage.mjs';
import {remoteOptions} from './remote-options.mjs';
import {encryptedTransport} from './remote-crypto.mjs';
import {prepareStagedLocalBackup,restoreLocalLibraryBackup,LOCAL_BACKUP_MAX_BYTES} from './scripts/rebuild/local/library-backup.mjs';
import {SHA256Stream} from './scripts/rebuild/local/sha256-stream.mjs';
import {operationError,tr,button,downloadFile,labelText,managementField,labelAttr} from './source-ui.mjs';
const magic='TXT-READER-LOCAL-BACKUP/1\n';
export async function verifyBackup(blob,signal){
 if(blob.size>LOCAL_BACKUP_MAX_BYTES||blob.size<=magic.length+64||await blob.slice(0,magic.length).text()!==magic)throw Error('Expected a single-volume Munloom backup (max 128 MiB).');
 const expected=await blob.slice(-64).text(),digest=new SHA256Stream();
 const reader=blob.slice(0,-64).stream().getReader();try{for(;;){signal?.throwIfAborted();const {done,value}=await reader.read();if(done)break;digest.update(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 if(digest.digestHex()!==expected)throw Error('Backup checksum mismatch.');return blob;
}
export async function boundedResponse(response,signal){
 if(Number(response.headers.get('content-length'))>LOCAL_BACKUP_MAX_BYTES)throw Error('Remote backup exceeds 128 MiB.');
 const reader=response.body?.getReader();if(!reader)throw Error('Remote response body unavailable.');const parts=[];let size=0;
 try{for(;;){signal?.throwIfAborted();const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>LOCAL_BACKUP_MAX_BYTES)throw Error('Remote backup exceeds 128 MiB.');parts.push(value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}return verifyBackup(new Blob(parts),signal);
}
export function installRemoteBackup(panel,app){
 const section=document.createElement('details');section.className='standalone-source-panel standalone-remote';const summary=document.createElement('summary');labelText(summary,'HTTPS 백업 전송 (선택)','HTTPS backup transfer (optional)');
 const note=document.createElement('p');labelText(note,'HTTPS·CORS를 지원하는 저장소의 파일 URL을 입력하세요. 일반 서재의 단일 백업(128 MiB 이하)을 직접 전송하거나 내려받습니다. 암호화 암호를 입력하면 전송 전에 암호화하며 외부 파일과 OPFS 보관본은 포함되지 않습니다. 비밀번호는 저장하지 않습니다. 자동 동기화가 아니며 누락 데이터만 수동 병합할 수 있습니다.','Enter an HTTPS storage file URL with CORS enabled. Transfer a single ordinary-library backup (up to 128 MiB). An optional passphrase encrypts the backup before transfer; linked/OPFS files are excluded. Passwords are not saved. Manual missing-data merge is available; this is not automatic sync.');
 const form=document.createElement('form');form.onsubmit=e=>e.preventDefault();
 function field(type,placeholder){const f=document.createElement('input');f.type=type;f.placeholder=placeholder;labelAttr(f,'aria-label','URL');f.autocomplete='off';return managementField(form,f,'URL');}
 const endpoint=field('url','https://storage.example/munloom-2026.txtreader-backup'),options=remoteOptions(form);
 const status=document.createElement('p');status.setAttribute('role','status');let controller;
 async function run(method,merge=false){
  if(controller)return;
  const url=endpoint.value.trim();let config;
  let target;try{config=options.read();target=config.credentials.s3?s3ObjectUrl(url,location.origin):new URL(url);if(target.protocol!=='https:'||target.origin===location.origin||target.username||target.password||target.search||target.hash||target.pathname.endsWith('/')||!target.pathname.endsWith('.txtreader-backup'))throw Error('Enter an external HTTPS .txtreader-backup file URL without credentials or query parameters.');}catch(e){status.textContent=operationError(e,'transfer');return;}
  if(!confirm(tr('이 외부 저장소와 통신할까요? 업로드 시 일반 서재와 독서 기록이 전송됩니다.','Connect to this external storage? Uploading sends your ordinary library and reading data.')+'\n'+target.origin))return;
  options.disable(true);controller=new AbortController();const signal=controller.signal;const timer=setTimeout(()=>controller?.abort(),180000);let prepared,release;
  upload.disabled=download.disabled=mergeButton.disabled=true;cancel.disabled=false;labelText(status,'처리 중…','Working…');
  try{
   release=await beginBackupJob(app,signal,{owner:section,status,cancel:controller.abort.bind(controller),purpose:method==='PUT'?'backup':'restore'});let body;if(method==='PUT'){
    prepared=await prepareStagedLocalBackup({signal});if(prepared.count!==1||prepared.bytes>LOCAL_BACKUP_MAX_BYTES)throw Error('Use the normal multivolume backup for libraries over 128 MiB.');
    const stream=prepared.stream(0,{signal});body=await new Response(stream).blob();if(!prepared.isComplete(stream))throw Error('Backup preparation incomplete.');await verifyBackup(body,signal);
   }
   const transfer=encryptedTransport(args=>window.__munloomBackupTransfer({...args,...config.credentials}),config.passphrase,LOCAL_BACKUP_MAX_BYTES);const response=await transfer({url:target.href,method,body,signal});
   if(!response.ok)throw Error(`Storage HTTP ${response.status}`);
   if(method==='GET'){
    const blob=await boundedResponse(response,signal);
    if(merge){
     if(!confirm(tr('백업 무결성 검사 완료. 기존 작품과 읽기 기록을 유지하고 누락된 작품 및 기록만 추가할까요?','Backup integrity verified. Add missing books and reading records without overwriting existing ones?')))return;
     const result=await restoreLocalLibraryBackup(blob,{signal,mergeReadingData:true});status.textContent=tr('병합 완료','Merge complete')+` · ${result.count} books, ${result.records||0} reading records`;location.reload();
    }else{downloadFile(new File([blob],'munloom-remote.txtreader-backup'));labelText(status,'검증된 백업 다운로드 완료 · 일반 서재의 백업 복원 메뉴에서 선택하세요.','Verified backup downloaded. Select it in the ordinary library restore menu.');}
   }
   else{await response.body?.cancel().catch(()=>{});labelText(status,'백업 전송 완료','Backup uploaded');}
  }catch(e){status.textContent=operationError(e,'transfer');}finally{await prepared?.cleanup().catch(()=>{});release?.();clearTimeout(timer);controller=null;options.clear();options.disable(false);upload.disabled=download.disabled=mergeButton.disabled=false;cancel.disabled=true;}
 }
 const upload=button('현재 백업 새 파일로 전송','Upload current backup (new file)',()=>void run('PUT')),download=button('백업 내려받기','Download backup',()=>void run('GET')),mergeButton=button('다운로드 후 누락 데이터 병합','Download & merge missing data',()=>void run('GET',true)),cancel=button('취소','Cancel',()=>controller?.abort());cancel.disabled=true;
 upload.dataset.backupPurpose='backup';download.dataset.backupPurpose='restore';mergeButton.dataset.backupPurpose='restore';
 window.addEventListener('pagehide',()=>{controller?.abort();options.clear();});
 form.append(upload,download,mergeButton,cancel);section.append(summary,note,form,status);panel.append(section);
}
