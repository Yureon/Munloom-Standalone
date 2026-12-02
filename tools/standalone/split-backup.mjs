// One ordinary staged export plus one raw source per part. No entire portable
// archive is assembled. Manifest is emitted last; incomplete sets are rejected.
import {listSources,getSource,sourceFile,registerOpfs,parseDirect,hashBlob,newToken,sourceLimit,isDirectSource,snapshotBackupFile} from './source-store.mjs';
import {prepareStagedLocalBackup,restoreLocalLibraryBackup,joinVolumes,LOCAL_BACKUP_MAX_BYTES} from './scripts/rebuild/local/library-backup.mjs';
import {button,tr,downloadFile} from './source-ui.mjs';
const HEX=/^[a-f0-9]{64}$/,MAX_PARTS=2048,MAX_MANIFEST=2*1024**2,MAX_TOTAL=64*1024**3;
const invalid=()=>Error('Invalid or incomplete split backup set');
const validName=name=>typeof name==='string'&&name.length<=512&&!/[\\/\x00-\x1f\x7f]/.test(name)&&isDirectSource(name);
export async function prepareSplit({signal,prepare=prepareStagedLocalBackup,sources=listSources,read=sourceFile}={}){
 const ordinary=await prepare({signal});try{
 const rows=(await sources()).filter(r=>r.kind==='linked'||r.kind==='opfs');if(ordinary.count+rows.length>MAX_PARTS||ordinary.bytes>MAX_TOTAL)throw invalid();
 const set=newToken(),parts=[];let next=0,total=0,closed=false,busy=false;
 const count=ordinary.count+rows.length;
 return {count,async nextPart(){if(closed||busy||next>count)throw invalid();busy=true;try{signal?.throwIfAborted();if(next===count){const text=JSON.stringify({schema:1,set,parts});const payload=new Blob([text]);const manifest=new Blob([text,'\n',await hashBlob(payload,signal)]);if(manifest.size>MAX_MANIFEST)throw invalid();next++;return new File([manifest],`${set}.munloom-set`);}
 let blob,descriptor;
 if(next<ordinary.count){const stream=ordinary.stream(next,{signal});blob=await new Response(stream).blob();if(!ordinary.isComplete(stream)||blob.size>LOCAL_BACKUP_MAX_BYTES)throw invalid();descriptor={kind:'ordinary',index:next};}
 else{const record=rows[next-ordinary.count];blob=await read(record);if(!HEX.test(record.token)||!HEX.test(record.hash)||!validName(blob.name)||blob.size>sourceLimit(blob.name))throw invalid();blob=await snapshotBackupFile(blob,signal);await parseDirect(blob,record.token,{expectedHash:record.hash,signal});descriptor={kind:'source',token:record.token,hash:record.hash,name:blob.name};}
 const name=`${set}.${String(next).padStart(4,'0')}.munloom-part`;total+=blob.size;if(total>MAX_TOTAL)throw invalid();parts.push({...descriptor,file:name,size:blob.size,rawHash:await hashBlob(blob,signal)});next++;return new File([blob],name);
 }finally{busy=false;}},async cleanup(){if(!closed){closed=true;await ordinary.cleanup();}}};
 }catch(e){await ordinary.cleanup();throw e;}
}
export async function validateSplit(files,{signal}={}){
 if(files.length<2||files.length>MAX_PARTS+1)throw invalid();const map=new Map(files.map(f=>[f.name,f]));if(map.size!==files.length)throw invalid();const manifests=files.filter(f=>f.name.endsWith('.munloom-set'));if(manifests.length!==1||manifests[0].size>MAX_MANIFEST)throw invalid();
 const text=await manifests[0].text(),end=text.lastIndexOf('\n'),checksum=text.slice(end+1),body=text.slice(0,end);if(end<0||!HEX.test(checksum)||await hashBlob(new Blob([body]),signal)!==checksum)throw invalid();const m=JSON.parse(body);
 if(m.schema!==1||!HEX.test(m.set)||manifests[0].name!==`${m.set}.munloom-set`||!Array.isArray(m.parts)||m.parts.length!==files.length-1)throw invalid();
 const ordinary=[],entries=[],seen=new Set();let total=0;
 for(const [i,row] of m.parts.entries()){signal?.throwIfAborted();const name=`${m.set}.${String(i).padStart(4,'0')}.munloom-part`,part=map.get(name);if(row.file!==name||!part||!Number.isSafeInteger(row.size)||row.size<=0||row.size!==part.size||!HEX.test(row.rawHash)||await hashBlob(part,signal)!==row.rawHash)throw invalid();total+=part.size;if(total>MAX_TOTAL)throw invalid();
 if(row.kind==='ordinary'){if(entries.length||row.index!==ordinary.length||part.size>LOCAL_BACKUP_MAX_BYTES)throw invalid();ordinary.push(part);}
 else if(row.kind==='source'){if(!HEX.test(row.token)||seen.has(row.token)||!HEX.test(row.hash)||!validName(row.name)||part.size>sourceLimit(row.name))throw invalid();seen.add(row.token);const file=new File([part],row.name);await parseDirect(file,row.token,{expectedHash:row.hash,signal});entries.push({record:row,file});}else throw invalid();}
 const archive=await joinVolumes(ordinary);const magic='TXT-READER-LOCAL-BACKUP/1\n';if(await archive.slice(0,magic.length).text()!==magic||await hashBlob(archive.slice(0,-64),signal)!==await archive.slice(-64).text())throw invalid();
 return {ordinary,entries};
}
export async function restoreSplit(files,{signal}={}){
 const {ordinary,entries}=await validateSplit(files,{signal});let added=0;
 // Fail on conflicts before publishing anything; never remove external originals.
 async function exists(record){const old=await getSource(record.token);if(!old)return false;if(old.kind==='folder'||old.name!==record.name||old.hash!==record.hash||await hashBlob(await sourceFile(old),signal)!==record.rawHash)throw Error('Source ID conflict');return true;}
 for(const {record} of entries)await exists(record);
 if(entries.length&&typeof navigator.storage?.getDirectory!=='function')throw Error('OPFS unavailable');
 try{for(const {record,file} of entries){signal?.throwIfAborted();if(!await exists(record)){await registerOpfs(file,{token:record.token,expectedHash:record.hash,signal});added++;}}
 const result=await restoreLocalLibraryBackup(ordinary,{signal,mergeReadingData:true,directIds:entries.map(e=>'local-'+e.record.token),preserveExisting:true});return {added,ordinary:result};
 }catch(e){throw Error(`Restore stopped after ${added} source additions; retry the same set. ${e.message}`,{cause:e});}
}
export function installSplitBackup(panel,app){
 const section=document.createElement('details');section.className='standalone-source-panel';const summary=document.createElement('summary');summary.textContent=tr('분할 통합 백업','Split portable backup');const note=document.createElement('p');note.textContent=tr('각 파일을 순서대로 저장하고 마지막 목록 파일까지 보관하세요. 복원 시 동일 세트의 모든 파일을 선택하세요.','Save each part and the final manifest. Select every file from the same set when restoring.');const status=document.createElement('p');status.setAttribute('role','status');let prepared,controller,busy=false,index=0;
 const input=document.createElement('input');input.type='file';input.multiple=true;input.accept='.munloom-set,.munloom-part';input.hidden=true;
 async function close(){const old=prepared;prepared=null;controller=null;await old?.cleanup();next.disabled=true;start.disabled=restore.disabled=false;cancel.disabled=true;}
 const start=button('분할 백업 준비','Prepare split backup',async()=>{if(busy||prepared)return;busy=true;controller=new AbortController();start.disabled=restore.disabled=true;cancel.disabled=false;try{prepared=await prepareSplit({signal:controller.signal});index=0;next.disabled=false;status.textContent=`0 / ${prepared.count+1}`;}catch(e){status.textContent=e.message;await close();}finally{busy=false;}});
 const next=button('다음 파일 저장','Save next part',async()=>{if(busy||!prepared)return;busy=true;next.disabled=true;try{const file=await prepared.nextPart();downloadFile(file);status.textContent=`${++index} / ${prepared.count+1}`;if(index>prepared.count)await close();else next.disabled=false;}catch(e){status.textContent=e.message;await close();}finally{busy=false;}});next.disabled=true;
 const restore=button('분할 백업 복원','Restore split backup',()=>input.click());const cancel=button('취소','Cancel',()=>{controller?.abort();if(!busy)void close();});cancel.disabled=true;
 input.onchange=async()=>{const files=[...input.files];input.value='';if(!files.length||busy||prepared||!confirm(tr('기존 항목을 유지하고 복원할까요?','Restore while preserving existing items?')))return;busy=true;controller=new AbortController();start.disabled=restore.disabled=true;cancel.disabled=false;try{const r=await restoreSplit(files,{signal:controller.signal});status.textContent=`${tr('복원 완료','Restore complete')} · ${r.added} / ${r.ordinary.count}`;await app.standaloneRefreshSources?.();location.reload();}catch(e){status.textContent=e.message;}finally{busy=false;await close();}};
 window.addEventListener('pagehide',()=>{controller?.abort();if(!busy)void close();});section.append(summary,note,start,next,restore,cancel,input,status);panel.append(section);
}
