import {snapshotSmartShelfLedger,readSmartShelfFields,writeSmartShelfFields,restoreSmartShelfBackup} from './smart-shelf-state.mjs';
import {beginBackupJob} from './backup-jobs.mjs';
import {makeExternalMetadataSnapshot,unpackExternalMetadata,applyExternalMetadataEntries,METADATA_MAX_BYTES} from './external-metadata-transfer.mjs';

// One ordinary staged export plus one raw source per part. No entire portable
// archive is assembled. Manifest is emitted last; incomplete sets are rejected.
import {listSources,getSource,sourceFile,registerOpfs,parseDirect,hashBlob,newToken,sourceLimit,isDirectSource,snapshotValidatedBackupSource,rangeSourceLimit,isLargeTextFile,inspectStoredSource} from './source-store.mjs';
import {prepareStagedLocalBackup,restoreLocalLibraryBackup,joinVolumes,LOCAL_BACKUP_MAX_BYTES} from './scripts/rebuild/local/library-backup.mjs';
import {SHA256Stream} from './scripts/rebuild/local/sha256-stream.mjs';
import {operationError,button,tr,downloadFile,labelText} from './source-ui.mjs';
const HEX=/^[a-f0-9]{64}$/;
export const MAX_PARTS=2048,MAX_MANIFEST=2*1024**2,MAX_TOTAL=64*1024**3,MAX_SPLIT_PART=LOCAL_BACKUP_MAX_BYTES;
export const SOURCE_CHUNK_BYTES=16*1024**2;
const validLarge=(name,size)=>validName(name)&&Number.isSafeInteger(size)&&size>sourceLimit(name)&&(size<=rangeSourceLimit(name)||isLargeTextFile(name,size));
const invalid=()=>Error('Invalid or incomplete split backup set');
// Only files constructed from owned, immutable snapshot bytes in prepareSplit
// can carry this proof. It never applies to picker files or IndexedDB reads.
const preparedHashes=new WeakMap();
export const preparedSplitHash=file=>preparedHashes.get(file);
const validName=name=>typeof name==='string'&&name.length<=512&&!/[\\/\x00-\x1f\x7f]/.test(name)&&isDirectSource(name);
export async function prepareSplit({signal,prepare=prepareStagedLocalBackup,sources=listSources,read=sourceFile,metadata=makeExternalMetadataSnapshot,smartShelves=null,smartShelfLedger=snapshotSmartShelfLedger}={}){
 const ordinary=await prepare({signal});try{
 const rows=(await sources()).filter(r=>r.kind==='linked'||r.kind==='opfs');const plan=[];for(const row of rows){if(row.largeArchive===true||row.largeText===true){if(row.kind!=='opfs'||!validLarge(row.name,row.size)||!HEX.test(row.token)||!HEX.test(row.hash)||isLargeTextFile(row.name,row.size)!==(row.largeText===true)||row.largeText===true&&!HEX.test(row.rawHash||''))throw invalid();const count=Math.ceil(row.size/SOURCE_CHUNK_BYTES);for(let index=0;index<count;index++)plan.push({row,index,count});}else plan.push({row});if(plan.length+ordinary.count>MAX_PARTS)throw invalid();}const annotations=await metadata({signal,omitEmpty:true});if(ordinary.count+plan.length+Number(!!annotations)>MAX_PARTS||ordinary.bytes>MAX_TOTAL)throw invalid();
 const shelfFields=smartShelves?writeSmartShelfFields(await smartShelves()):writeSmartShelfFields(null,await smartShelfLedger());const set=newToken(),parts=[];let next=0,total=0,closed=false,busy=false,failed=false,large=null;
 const count=ordinary.count+plan.length+Number(!!annotations);
 return {set,count,async nextPart(){if(closed||busy||failed||next>count)throw invalid();busy=true;try{signal?.throwIfAborted();if(next===count){const text=JSON.stringify({schema:1,set,parts,...shelfFields});const payload=new Blob([text]);const manifest=new Blob([text,'\n',await hashBlob(payload,signal)]);if(manifest.size>MAX_MANIFEST)throw invalid();next++;return new File([manifest],`${set}.munloom-set`);}
 let blob,descriptor,expectedRawHash,ownedRawHash;
 if(next<ordinary.count){const stream=ordinary.stream(next,{signal});blob=await new Response(stream).blob();if(!ordinary.isComplete(stream)||blob.size>LOCAL_BACKUP_MAX_BYTES)throw invalid();descriptor={kind:'ordinary',index:next};}
 else if(next===ordinary.count+plan.length&&annotations){blob=annotations;descriptor={kind:'metadata'};}
 else{const {row:record,index,count}=plan[next-ordinary.count];
 if(index===undefined){blob=await read(record);if(!HEX.test(record.token)||!HEX.test(record.hash)||!validName(blob.name)||blob.size>sourceLimit(blob.name))throw invalid();const snapshot=await snapshotValidatedBackupSource(blob,record.token,{expectedHash:record.hash,signal});blob=snapshot.file;ownedRawHash=snapshot.rawHash;descriptor={kind:'source',token:record.token,hash:record.hash,name:blob.name};if(record.kind==='opfs')expectedRawHash=record.rawHash;}
 else{if(index===0){const file=await read(record);if(file.name!==record.name||file.size!==record.size)throw invalid();await inspectStoredSource(file,record.token,{expectedHash:record.hash,expectedRawHash:record.largeText?record.rawHash:'',signal,diskBacked:true});large={file,hash:new SHA256Stream(),token:record.token};}if(!large||large.token!==record.token)throw invalid();const start=index*SOURCE_CHUNK_BYTES,end=Math.min(record.size,start+SOURCE_CHUNK_BYTES);const bytes=new Uint8Array(await large.file.slice(start,end).arrayBuffer());signal?.throwIfAborted();if(bytes.length!==end-start)throw invalid();const chunkHash=new SHA256Stream();for(let at=0;at<bytes.length;at+=1024**2){signal?.throwIfAborted();const view=bytes.subarray(at,at+1024**2);large.hash.update(view);chunkHash.update(view);if(at+view.length<bytes.length)await new Promise(resolve=>setTimeout(resolve,0));}signal?.throwIfAborted();ownedRawHash=chunkHash.digestHex();blob=new Blob([bytes]);descriptor={kind:'source-chunk',token:record.token,hash:record.hash,name:record.name,index,count,totalSize:record.size,...(record.largeText?{rawSourceHash:record.rawHash}:{})};if(index===count-1){if(large.hash.digestHex()!==(record.largeText?record.rawHash:record.hash))throw invalid();large=null;}}
 }
 const name=`${set}.${String(next).padStart(4,'0')}.munloom-part`;total+=blob.size;if(total>MAX_TOTAL)throw invalid();signal?.throwIfAborted();const rawHash=ownedRawHash??await hashBlob(blob,signal);if(expectedRawHash!==undefined&&expectedRawHash!==rawHash)throw Error('Stored original bytes changed');parts.push({...descriptor,file:name,size:blob.size,rawHash});next++;const file=new File([blob],name);preparedHashes.set(file,rawHash);return file;
 }catch(e){failed=true;large=null;throw e;}finally{busy=false;}},async cleanup(){if(!closed){closed=true;large=null;await ordinary.cleanup();}}};
 }catch(e){await ordinary.cleanup();throw e;}
}
// Shared descriptor validation for local restore and remote part transfer.
// The manifest checksum is integrity evidence, not a signature or authorization.
export async function readSplitManifest(file,{signal}={}){
 signal?.throwIfAborted();if(!file||file.size<=64||file.size>MAX_MANIFEST)throw invalid();
 const text=await file.text(),end=text.lastIndexOf('\n'),checksum=text.slice(end+1),body=text.slice(0,end);if(end<0||!HEX.test(checksum)||await hashBlob(new Blob([body]),signal)!==checksum)throw invalid();
 const m=JSON.parse(body);if(m.schema!==1||typeof m.set!=='string'||!HEX.test(m.set)||file.name!==`${m.set}.munloom-set`||!Array.isArray(m.parts)||!m.parts.length||m.parts.length>MAX_PARTS)throw invalid();
 let total=0,ordinary=0,hasSources=false,hasMetadata=false,group=null;const seen=new Set();
 for(const [i,row] of m.parts.entries()){
  signal?.throwIfAborted();if(!row||row.file!==`${m.set}.${String(i).padStart(4,'0')}.munloom-part`||!Number.isSafeInteger(row.size)||row.size<=0||typeof row.rawHash!=='string'||!HEX.test(row.rawHash))throw invalid();total+=row.size;if(total>MAX_TOTAL)throw invalid();
  if(group&&row.kind!=='source-chunk')throw invalid();
  if(row.kind==='ordinary'){if(hasSources||row.index!==ordinary||row.size>LOCAL_BACKUP_MAX_BYTES)throw invalid();ordinary++;}
  else if(row.kind==='source'){if(hasMetadata||typeof row.token!=='string'||!HEX.test(row.token)||seen.has(row.token)||typeof row.hash!=='string'||!HEX.test(row.hash)||!validName(row.name)||row.size>sourceLimit(row.name))throw invalid();seen.add(row.token);hasSources=true;}
  else if(row.kind==='source-chunk'){if(hasMetadata||typeof row.token!=='string'||!HEX.test(row.token)||typeof row.hash!=='string'||!HEX.test(row.hash)||!validLarge(row.name,row.totalSize)||(isLargeTextFile(row.name,row.totalSize)?typeof row.rawSourceHash!=='string'||!HEX.test(row.rawSourceHash):row.rawSourceHash!==undefined)||row.count!==Math.ceil(row.totalSize/SOURCE_CHUNK_BYTES)||!Number.isSafeInteger(row.index)||row.index<0||row.index>=row.count||row.size!==Math.min(SOURCE_CHUNK_BYTES,row.totalSize-row.index*SOURCE_CHUNK_BYTES))throw invalid();if(!group){if(row.index!==0||seen.has(row.token))throw invalid();seen.add(row.token);group={token:row.token,hash:row.hash,name:row.name,totalSize:row.totalSize,count:row.count,rawSourceHash:row.rawSourceHash,next:0};}if(row.token!==group.token||row.hash!==group.hash||row.name!==group.name||row.totalSize!==group.totalSize||row.count!==group.count||row.rawSourceHash!==group.rawSourceHash||row.index!==group.next++)throw invalid();if(group.next===group.count)group=null;hasSources=true;}
  else if(row.kind==='metadata'){if(hasMetadata||i!==m.parts.length-1||row.size>METADATA_MAX_BYTES)throw invalid();hasMetadata=true;hasSources=true;}
  else throw invalid();
 }
 if(!ordinary||group)throw invalid();const shelfFields=readSmartShelfFields(m);if(m.smartShelves!==undefined)m.smartShelves=shelfFields.smartShelves;if(m.smartShelfLedger!==undefined)m.smartShelfLedger=shelfFields.smartShelfLedger;return m;
}
export async function verifySplitPart(part,row,{signal}={}){
 signal?.throwIfAborted();if(!part||part.name!==row.file||part.size!==row.size||await hashBlob(part,signal)!==row.rawHash)throw invalid();return part;
}
export async function validateSplit(files,{signal}={}){
 if(files.length<2||files.length>MAX_PARTS+1)throw invalid();const map=new Map(files.map(f=>[f.name,f]));if(map.size!==files.length)throw invalid();const manifests=files.filter(f=>f.name.endsWith('.munloom-set'));if(manifests.length!==1)throw invalid();
 const m=await readSplitManifest(manifests[0],{signal});if(m.parts.length!==files.length-1)throw invalid();
 const ordinary=[],entries=[];let metadata=[],chunks=[];
 for(const row of m.parts){const part=await verifySplitPart(map.get(row.file),row,{signal});if(row.kind==='ordinary')ordinary.push(part);else if(row.kind==='metadata')metadata=await unpackExternalMetadata(part,{signal});else if(row.kind==='source-chunk'){chunks.push(part);if(row.index===row.count-1){const file=new File(chunks,row.name);chunks=[];if(file.size!==row.totalSize)throw invalid();const proof=await inspectStoredSource(file,row.token,{expectedHash:row.hash,expectedRawHash:row.rawSourceHash||row.hash,signal,diskBacked:true});entries.push({record:{...row,kind:'source',size:row.totalSize,...proof},file});}}else{const file=new File([part],row.name);await parseDirect(file,row.token,{expectedHash:row.hash,signal});entries.push({record:row,file});}}
 const archive=await joinVolumes(ordinary);const magic='TXT-READER-LOCAL-BACKUP/1\n';if(await archive.slice(0,magic.length).text()!==magic||await hashBlob(archive.slice(0,-64),signal)!==await archive.slice(-64).text())throw invalid();
 return {ordinary,entries,metadata,...readSmartShelfFields(m)};
}
export async function restoreSplit(files,{signal}={}){
 const {ordinary,entries,metadata,smartShelves,smartShelfLedger}=await validateSplit(files,{signal});let added=0;
 // Fail on conflicts before publishing anything; never remove external originals.
 async function exists(record){const old=await getSource(record.token);if(!old)return false;if(old.kind==='folder'||old.name!==record.name||old.hash!==record.hash||await hashBlob(await sourceFile(old),signal)!==record.rawHash)throw Error('Source ID conflict');return true;}
 for(const {record} of entries)await exists(record);
 if(entries.length&&typeof navigator.storage?.getDirectory!=='function')throw Error('OPFS unavailable');
 try{for(const {record,file} of entries){signal?.throwIfAborted();if(!await exists(record)){await registerOpfs(file,{token:record.token,expectedHash:record.hash,expectedRawHash:record.rawHash,signal,diskBacked:record.largeArchive===true||record.largeText===true});added++;}}
 const result=await restoreLocalLibraryBackup(ordinary,{signal,mergeReadingData:true,directIds:entries.map(e=>'local-'+e.record.token),preserveExisting:true});const metadataResult=metadata.length?await applyExternalMetadataEntries(metadata,{signal}):null;signal?.throwIfAborted();const smartShelfResult=smartShelves.length||smartShelfLedger?restoreSmartShelfBackup(smartShelves,smartShelfLedger):null;return {added,ordinary:result,metadata:metadataResult,smartShelves:smartShelfResult};
 }catch(e){throw Error(`Restore stopped after ${added} source additions; retry the same set. ${e.message}`,{cause:e});}
}
export function installSplitBackup(panel,app){
 const section=document.createElement('details');section.className='standalone-source-panel';section.dataset.standaloneLocalSplit='true';const summary=document.createElement('summary');labelText(summary,'분할 통합 백업','Split portable backup');const note=document.createElement('p');labelText(note,'각 파일을 순서대로 저장하고 마지막 목록 파일까지 보관하세요. 복원 시 동일 세트의 모든 파일을 선택하세요.','Save each part and the final manifest. Select every file from the same set when restoring.');const status=document.createElement('p');status.setAttribute('role','status');let prepared,controller,release,closing,busy=false,index=0;
 const input=document.createElement('input');input.type='file';input.multiple=true;input.accept='.munloom-set,.munloom-part';input.hidden=true;
 function close(){if(closing)return closing;const old=prepared,unlock=release;prepared=null;release=null;controller=null;closing=Promise.resolve().then(()=>old?.cleanup()).catch(e=>{status.textContent=operationError(e,'backup');}).finally(()=>{unlock?.();next.disabled=true;start.disabled=restore.disabled=false;cancel.disabled=true;closing=null;});return closing;}
 const start=button('분할 백업 준비','Prepare split backup',async()=>{if(busy||prepared||closing)return;busy=true;controller=new AbortController();start.disabled=restore.disabled=true;cancel.disabled=false;labelText(status,'처리 중…','Working…');try{release=await beginBackupJob(app,controller.signal,{owner:section,status,cancel:()=>cancel.click(),purpose:'backup'});prepared=await prepareSplit({signal:controller.signal});controller.signal.throwIfAborted();index=0;next.disabled=false;status.textContent=`0 / ${prepared.count+1}`;}catch(e){status.textContent=operationError(e,'backup');await close();}finally{busy=false;}});
 const next=button('다음 파일 저장','Save next part',async()=>{if(busy||!prepared)return;busy=true;next.disabled=true;try{const file=await prepared.nextPart();controller.signal.throwIfAborted();downloadFile(file);status.textContent=`${++index} / ${prepared.count+1}`;if(index>prepared.count)await close();else next.disabled=false;}catch(e){status.textContent=operationError(e,'backup');await close();}finally{busy=false;}});next.disabled=true;
 const restore=button('분할 백업 복원','Restore split backup',()=>input.click());const cancel=button('취소','Cancel',()=>{controller?.abort();if(!busy&&controller)void close();});cancel.disabled=true;
 input.onchange=async()=>{const files=[...input.files];input.value='';if(!files.length||busy||prepared||closing||!confirm(tr('기존 항목을 유지하고 복원할까요?','Restore while preserving existing items?')))return;busy=true;controller=new AbortController();start.disabled=restore.disabled=true;cancel.disabled=false;labelText(status,'처리 중…','Working…');try{release=await beginBackupJob(app,controller.signal,{owner:section,status,cancel:()=>cancel.click(),purpose:'restore'});const r=await restoreSplit(files,{signal:controller.signal});status.textContent=`${tr('복원 완료','Restore complete')} · ${r.added} / ${r.ordinary.count}`;await app.standaloneRefreshSources?.();location.reload();}catch(e){status.textContent=operationError(e,'backup');}finally{busy=false;await close();}};
 start.dataset.backupPurpose='backup';next.dataset.backupPurpose='backup';restore.dataset.backupPurpose='restore';
 const stop=()=>{controller?.abort();if(!busy&&controller)void close();};window.addEventListener('pagehide',stop);section.addEventListener('toggle',()=>{if(!section.open)stop();});section.addEventListener('munloom:backup-group-close',stop);section.append(summary,note,start,next,restore,cancel,input,status);panel.append(section);
}
