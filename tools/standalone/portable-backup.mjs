import {snapshotSmartShelfLedger,readSmartShelfFields,writeSmartShelfFields,restoreSmartShelfBackup,restoreSmartShelfSync} from './smart-shelf-state.mjs';
import {beginBackupJob} from './backup-jobs.mjs';
import {makeExternalMetadataSnapshot,unpackExternalMetadata,applyExternalMetadataEntries,METADATA_MAX_BYTES} from './external-metadata-transfer.mjs';

import {registeredRemoteIds,REMOTE_ID_LIMIT,createProfileStore,profileTransfer} from './remote-profiles.mjs';
import {reconcileReading,validateReadingLedger} from './reading-sync.mjs';
import {updateLocalState} from './scripts/rebuild/local/library-store.mjs';
import {listSources,getSource,sourceFile,parseDirect,registerOpfs,hashBlob,isDirectSource,sourceLimit,snapshotBackupFile} from './source-store.mjs';
import {prepareStagedLocalBackup,restoreLocalLibraryBackup,LOCAL_BACKUP_MAX_BYTES} from './scripts/rebuild/local/library-backup.mjs';
import {verifyBackup} from './remote-backup.mjs';
import {button,tr,downloadFile,labelText} from './source-ui.mjs';
const MAGIC='MUNLOOM-PORTABLE/1\n',MAX=256*1024**2,MAX_RECORDS=512,MAX_HEADER=1024**2;
const hex=/^[a-f0-9]{64}$/;
const validName=name=>typeof name==='string'&&name.length>0&&name.length<=512&&!/[\\/\x00-\x1f\x7f]/.test(name)&&isDirectSource(name);
const bad=()=>Error('Invalid or oversized portable backup');
export async function packPortable(ordinary,entries,{signal,readingLedger=null,metadata=null,smartShelves=null,smartShelfLedger=null,connections=null,origin=globalThis.location?.origin}={}){
 const shelfFields=writeSmartShelfFields(smartShelves,smartShelfLedger);await verifyBackup(ordinary,signal);if(entries.length>MAX_RECORDS)throw bad();
 const rows=[],parts=[ordinary],seen=new Set();let bytes=ordinary.size;
 for(const {record,file:original} of entries){
  signal?.throwIfAborted();if(!hex.test(record.token)||seen.has(record.token)||!hex.test(record.hash)||!validName(original.name)||!Number.isSafeInteger(original.size)||original.size>sourceLimit(original.name)||original.size<=0)throw bad();
  seen.add(record.token);bytes+=original.size;if(bytes>MAX)throw bad();
  const file=await snapshotBackupFile(original,signal);
  await parseDirect(file,record.token,{expectedHash:record.hash,signal});
  const rawHash=await hashBlob(file,signal);if(record.kind==='opfs'&&record.rawHash!==undefined&&record.rawHash!==rawHash)throw Error('Stored original bytes changed');
  rows.push({token:record.token,hash:record.hash,name:file.name,size:file.size,rawHash});parts.push(file);
 }
 if(metadata){await unpackExternalMetadata(metadata,{signal});parts.push(metadata);}
 const connectionBlob=connections?new Blob([JSON.stringify({format:'munloom-remote-connections/1',...profileTransfer(connections,origin)})]):null;if(connectionBlob){if(connectionBlob.size>2*1024**2)throw bad();parts.push(connectionBlob);}
 const header=new TextEncoder().encode(JSON.stringify({ordinaryBytes:ordinary.size,rows,...(metadata?{metadataBytes:metadata.size}:{}),...(connectionBlob?{connectionBytes:connectionBlob.size}:{}),...(readingLedger?{readingLedger:validateReadingLedger(readingLedger)}:{}),...shelfFields}));if(header.length>MAX_HEADER)throw bad();const length=new Uint8Array(4);new DataView(length.buffer).setUint32(0,header.length);
 const payload=new Blob([MAGIC,length,header,...parts]);if(payload.size+64>MAX)throw bad();return new Blob([payload,await hashBlob(payload,signal)],{type:'application/octet-stream'});
}
export async function unpackPortable(blob,{signal,origin=globalThis.location?.origin}={}){
 if(!(blob instanceof Blob)||blob.size>MAX||blob.size<=MAGIC.length+4+64||await blob.slice(0,MAGIC.length).text()!==MAGIC)throw bad();
 const end=blob.size-64,checksum=await blob.slice(end).text();if(!hex.test(checksum)||await hashBlob(blob.slice(0,end),signal)!==checksum)throw Error('Portable backup checksum mismatch');
 const length=new DataView(await blob.slice(MAGIC.length,MAGIC.length+4).arrayBuffer()).getUint32(0);let pos=MAGIC.length+4;if(!length||length>MAX_HEADER||pos+length>end)throw bad();
 const h=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await blob.slice(pos,pos+length).arrayBuffer()));pos+=length;
 if(!Array.isArray(h?.rows)||h.rows.length>MAX_RECORDS||!Number.isSafeInteger(h.ordinaryBytes)||h.ordinaryBytes<=0||h.ordinaryBytes>LOCAL_BACKUP_MAX_BYTES||pos+h.ordinaryBytes>end)throw bad();
 const ordinary=blob.slice(pos,pos+h.ordinaryBytes);await verifyBackup(ordinary,signal);pos+=h.ordinaryBytes;const entries=[],seen=new Set();
 for(const row of h.rows){signal?.throwIfAborted();if(!hex.test(row?.token)||seen.has(row.token)||!hex.test(row.hash)||!hex.test(row.rawHash)||!validName(row.name)||!Number.isSafeInteger(row.size)||row.size<=0||row.size>sourceLimit(row.name)||pos+row.size>end)throw bad();
  seen.add(row.token);const file=new File([blob.slice(pos,pos+row.size)],row.name);pos+=row.size;if(await hashBlob(file,signal)!==row.rawHash)throw bad();await parseDirect(file,row.token,{expectedHash:row.hash,signal});entries.push({record:row,file});
 }
 let metadata=[];if(h.metadataBytes!==undefined){if(!Number.isSafeInteger(h.metadataBytes)||h.metadataBytes<=0||h.metadataBytes>METADATA_MAX_BYTES||pos+h.metadataBytes>end)throw bad();metadata=await unpackExternalMetadata(blob.slice(pos,pos+h.metadataBytes),{signal});pos+=h.metadataBytes;}
 let connections=null;if(h.connectionBytes!==undefined){if(!Number.isSafeInteger(h.connectionBytes)||h.connectionBytes<=0||h.connectionBytes>2*1024**2||pos+h.connectionBytes!==end)throw bad();const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await blob.slice(pos,end).arrayBuffer()));connections={format:'munloom-remote-connections/1',...profileTransfer(data,origin)};pos=end;}
 if(pos!==end)throw bad();return {ordinary,entries,metadata,connections,...readSmartShelfFields(h),readingLedger:h.readingLedger?validateReadingLedger(h.readingLedger):null};
}
export async function createPortable({signal,syncReading=false,syncMetadata=false,includeConnections=false}={}){
 const connections=includeConnections?{format:'munloom-remote-connections/1',...createProfileStore().load()}:null;
 const sources=(await listSources()).filter(row=>row.kind==='linked'||row.kind==='opfs');if(sources.some(row=>row.largeArchive===true||row.largeText===true))throw Error('Large OPFS originals exceed the single-file portable backup limit; use split portable backup');if(sources.length>MAX_RECORDS)throw bad();
 const readingLedger=syncReading?(await updateLocalState('reader-state',current=>reconcileReading(current))).standaloneReadingSync.ledger:null;
 let prepared;try{
  prepared=await prepareStagedLocalBackup({signal});if(prepared.count!==1||prepared.bytes>LOCAL_BACKUP_MAX_BYTES)throw Error('Ordinary library exceeds single-volume limit; use ordinary multivolume export.');
  const stream=prepared.stream(0,{signal}),ordinary=await new Response(stream).blob();if(!prepared.isComplete(stream))throw Error('Incomplete ordinary backup');
  const entries=[];let bytes=ordinary.size;for(const record of sources){signal?.throwIfAborted();const file=await sourceFile(record);bytes+=file.size;if(bytes>MAX)throw bad();entries.push({record,file});}
  const metadata=await makeExternalMetadataSnapshot({signal,registeredOnly:syncMetadata,omitEmpty:true});return await packPortable(ordinary,entries,{signal,readingLedger,metadata,connections,smartShelfLedger:snapshotSmartShelfLedger()});
 }finally{await prepared?.cleanup().catch(()=>{});}
}
export async function restorePortable(blob,{signal,syncReading=false,remoteIds=[],syncMetadata=false,syncSmartShelves=false,restoreConnections=false}={}){
 const {ordinary,entries,readingLedger,metadata,smartShelves,smartShelfLedger,connections}=await unpackPortable(blob,{signal}),ids=[];if(!Array.isArray(remoteIds)||remoteIds.length>REMOTE_ID_LIMIT||remoteIds.some(id=>typeof id!=='string'||!/^local-[a-f0-9]{64}$/.test(id)))throw Error('Invalid remote reading identities');if(syncReading&&remoteIds.length){const known=new Set(registeredRemoteIds());if(remoteIds.some(id=>!known.has(id)))throw Error('Remote reading identity no longer registered');}if(syncReading&&!readingLedger)throw Error('Peer snapshot lacks a reading ledger. Use new snapshot URLs on both devices.');let added=0,skipped=0;const accepted=connections&&(typeof restoreConnections==='function'?await restoreConnections(connections):restoreConnections===true);signal?.throwIfAborted();const profileStore=accepted?createProfileStore():null;profileStore?.previewTransfer(connections);
 // Validate all collisions before writing. A handle is device-specific and
 // cannot be restored on another device; every new original goes to OPFS.
 async function existingMatch(record){const existing=await getSource(record.token);if(!existing)return false;if(existing.kind==='folder'||existing.hash!==record.hash||existing.name!==record.name)throw Error('Source ID conflict');const original=await sourceFile(existing);if(await hashBlob(original,signal)!==record.rawHash)throw Error('Existing original differs');return true;}
 for(const {record} of entries)await existingMatch(record);
 if(entries.length&&typeof navigator.storage?.getDirectory!=='function')throw Error('OPFS unavailable; source originals cannot be restored on this browser.');
 try{
  for(const {record,file} of entries){signal?.throwIfAborted();if(await existingMatch(record))skipped++;else{await registerOpfs(file,{token:record.token,expectedHash:record.hash,expectedRawHash:record.rawHash,signal});added++;}ids.push('local-'+record.token);}
  let connectionResult=null,restoredRemoteIds=[];if(profileStore){signal?.throwIfAborted();connectionResult=profileStore.mergeTransfer(connections);const incoming=new Set(connections.recent.map(r=>JSON.stringify([r.profileId,r.key,r.mode,r.token])));restoredRemoteIds=profileStore.load().recent.filter(r=>incoming.has(JSON.stringify([r.profileId,r.key,r.mode,r.token]))).map(r=>'local-'+r.token);}
  const ordinaryResult=await restoreLocalLibraryBackup(ordinary,{signal,mergeReadingData:true,directIds:[...new Set([...ids,...restoredRemoteIds,...(syncReading?remoteIds:[])])],preserveExisting:true,readingLedger:syncReading?readingLedger:null});const metadataResult=metadata.length?await applyExternalMetadataEntries(metadata,{signal,newer:syncMetadata,registeredOnly:syncMetadata}):null;signal?.throwIfAborted();const smartShelfResult=smartShelves.length||smartShelfLedger?(syncSmartShelves?restoreSmartShelfSync(smartShelves,smartShelfLedger):restoreSmartShelfBackup(smartShelves,smartShelfLedger)):null;return {added,skipped,connections:connectionResult,ordinary:ordinaryResult,smartShelves:smartShelfResult,smartShelfChanges:smartShelfResult?.changes??smartShelfResult?.added??0,metadata:metadataResult,metadataChanges:(metadataResult?.added||0)+(metadataResult?.updated||0)};
 }catch(e){throw Error(`Portable restore stopped after ${added} source additions. Existing entries are preserved; retry the same backup after resolving the error. ${e.message||e}`,{cause:e});}
}
export async function restorePortableOwnSmartShelves(blob,{signal}={}){
 const {smartShelves,smartShelfLedger}=await unpackPortable(blob,{signal});signal?.throwIfAborted();const result=restoreSmartShelfSync(smartShelves,smartShelfLedger);return {added:0,smartShelfChanges:result.changes};
}
export function installPortableBackup(panel,app){
 const section=document.createElement('details');section.className='standalone-source-panel';const summary=document.createElement('summary');labelText(summary,'통합 백업 및 복원','Portable backup & restore');const note=document.createElement('p');labelText(note,'일반 서재와 접근 가능한 연결·OPFS 원본을 포함합니다. 총 256 MiB, 일반 서재 128 MiB 이하. 폴더 권한은 제외되며 신규 원본은 OPFS로 복원됩니다. 기존 항목을 덮어쓰지 않습니다.','Includes ordinary library and accessible linked/OPFS originals. Total 256 MiB; ordinary library 128 MiB. Folder permissions are excluded; new originals restore to OPFS. Existing entries are not overwritten.');
 const includeConnections=document.createElement('input');includeConnections.type='checkbox';const connectionLabel=document.createElement('label');const connectionText=document.createElement('span');labelText(connectionText,'저장된 연결','Saved connections');connectionLabel.append(includeConnections,connectionText);
 const status=document.createElement('p');status.setAttribute('role','status');const input=document.createElement('input');input.type='file';input.accept='.munloom-portable';input.hidden=true;let controller;
 async function run(purpose,fn){if(controller)return;controller=new AbortController();const signal=controller.signal;exportButton.disabled=restoreButton.disabled=includeConnections.disabled=true;cancel.disabled=false;labelText(status,'처리 중…','Working…');let release;try{release=await beginBackupJob(app,signal,{owner:section,status,cancel:controller.abort.bind(controller),purpose});await fn(signal);}catch(e){status.textContent=String(e.message||e);}finally{release?.();controller=null;exportButton.disabled=restoreButton.disabled=includeConnections.disabled=false;cancel.disabled=true;}}
 const exportButton=button('통합 백업 저장','Export portable backup',()=>void run('backup',async signal=>{if(!confirm(tr('연결 원본을 포함한 백업을 만들까요?','Create a backup containing linked originals?')))return;if(includeConnections.checked&&!confirm(tr('주소와 파일 경로는 개인정보일 수 있습니다. 인증정보는 포함되지 않으며 가져오기는 기존 연결을 덮어쓰지 않습니다.','Addresses and file paths can be private. Credentials are excluded; imports do not overwrite existing connections.')))return;const blob=await createPortable({signal,includeConnections:includeConnections.checked});downloadFile(new File([blob],'munloom-portable.munloom-portable'));labelText(status,'백업 완료','Backup complete');}));
 const restoreButton=button('통합 백업 복원','Restore portable backup',()=>input.click()),cancel=button('취소','Cancel',()=>controller?.abort());cancel.disabled=true;
 input.onchange=()=>{const file=input.files?.[0];input.value='';if(file&&confirm(tr('누락 항목만 추가하고 기존 항목은 유지할까요?','Add missing items and preserve existing items?')))void run('restore',async signal=>{const r=await restorePortable(file,{signal,restoreConnections:preview=>confirm(tr('저장된 연결','Saved connections')+' · '+preview.profiles.length+' / '+preview.recent.length+'\n'+tr('복원','Restore')+'?')});status.textContent=`${tr('복원 완료','Restore complete')} · ${r.added} / ${r.skipped} · ${r.ordinary.count} books`;await app.standaloneRefreshSources?.();location.reload();});};
 window.addEventListener('pagehide',()=>controller?.abort());
 exportButton.dataset.backupPurpose='backup';restoreButton.dataset.backupPurpose='restore';
 section.append(summary,note,connectionLabel,exportButton,restoreButton,cancel,input,status);panel.append(section);
}
