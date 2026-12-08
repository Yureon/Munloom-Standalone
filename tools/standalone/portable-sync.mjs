import {beginBackupJob,registerBackupSync} from './backup-jobs.mjs';
import {makeExternalMetadataSnapshot,restoreExternalMetadataSnapshot,unpackExternalMetadata,currentMetadataKeys,METADATA_MAX_BYTES} from './external-metadata-transfer.mjs';
import {PROFILE_MAX_BYTES,makeProfileState,restoreProfileState,unpackProfileState} from './profile-state-file.mjs';
import {READING_MAX_BYTES,makeReadingState,restoreReadingState,unpackReadingState,readingIds} from './reading-state-file.mjs';
import {readBoundedBlob} from './remote-crypto.mjs';
import {registeredRemoteIds} from './remote-profiles.mjs';
import {s3ObjectUrl} from './s3-storage.mjs';
import {remoteOptions} from './remote-options.mjs';
import {encryptedTransport,ENCRYPTION_OVERHEAD} from './remote-crypto.mjs';
import {boxSyncTargets} from './box-snapshot.mjs';
import {validBoxId} from './box-library.mjs';
import {dropboxSyncTargets} from './dropbox-snapshot.mjs';
import {validDropboxId} from './dropbox-protocol.mjs';
import {validCloudToken} from './cloud-request-policy.mjs';
// An explicit, foreground-only two-peer snapshot exchange. There is no server
// account or password persistence. Each device owns a different remote file.
import {createPortable,restorePortable,unpackPortable,restorePortableOwnSmartShelves} from './portable-backup.mjs';
import {operationError,button,tr,labelText,managementField,labelAttr} from './source-ui.mjs';
export const SYNC_MAX_BYTES=64*1024**2;
export const SYNC_INTERVAL_MS=15*60*1000;
export function syncDialogAllowsRun(owner,{manual=false,root=globalThis.document}={}){
 const dialogs=[...root.querySelectorAll('dialog[open]')];
 if(!dialogs.length)return true;
 const workspace=owner?.closest?.('dialog[data-standalone-workspace]');
 return manual&&!!workspace&&dialogs.length===1&&dialogs[0]===workspace&&!owner.closest('[hidden],[inert]');
}
export const strongEtag=value=>typeof value==='string'&&/^"[\x21\x23-\x7e]{1,256}"$/.test(value);
export function syncEndpoints(own,peer,origin,suffix='.munloom-portable'){
 const targets=[own,peer].map(value=>new URL(value));
 if(targets.some(u=>u.protocol!=='https:'||u.origin===origin||u.username||u.password||u.search||u.hash||!u.pathname.endsWith(suffix))||targets[0].origin!==targets[1].origin||targets[0].href===targets[1].href)throw Error('Use two different HTTPS snapshot file URLs on the same external storage origin.');
 return targets.map(u=>u.href);
}
async function bounded(response,signal){
 if(Number(response.headers.get('content-length'))>SYNC_MAX_BYTES)throw Error('Sync snapshot exceeds 64 MiB');
 const reader=response.body?.getReader();if(!reader)throw Error('Snapshot body missing');let size=0;const parts=[];
 try{for(;;){signal?.throwIfAborted();const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>SYNC_MAX_BYTES)throw Error('Sync snapshot exceeds 64 MiB');parts.push(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return new Blob(parts);
}
export function createSnapshotExchange({own,peer,transfer,make=createPortable,restore=restorePortable,validate=unpackPortable,read=bounded,restoreOwn=true,restoreOwnState=null,maxBytes=SYNC_MAX_BYTES,peerContext=()=>''}){
 let ownTag=null,peerTag=null,ownDigest=null,observedOwn,busy=false,lastContext;
 const digest=blob=>blob.slice(-64).text();
 async function get(url,etag,signal){
  const response=await transfer({url,method:'GET',etag,signal});
  if(signal?.aborted){await response.body?.cancel().catch(()=>{});signal.throwIfAborted();}
  if(response.status===304){if(!etag)throw Error('Unexpected 304');return {unchanged:true};}
  if(response.status===404){await response.body?.cancel().catch(()=>{});return {missing:true};}
  if(response.status!==200){await response.body?.cancel().catch(()=>{});throw Error(`Storage GET HTTP ${response.status}`);}
  const tag=response.headers.get('etag');if(!strongEtag(tag)){await response.body?.cancel().catch(()=>{});throw Error('Storage must expose a strong ETag for safe sync');}
  const blob=await read(response,signal);await validate(blob,{signal});signal?.throwIfAborted();return {tag,blob};
 }
 return {async sync(signal){
  if(busy)throw Error('Sync is already running');busy=true;
  try{
   signal?.throwIfAborted();let additions=0;const context=await peerContext();signal?.throwIfAborted();if(context!==lastContext){peerTag=null;lastContext=context;}
   const mine=await get(own,ownTag,signal);signal?.throwIfAborted();
   if(!mine.unchanged){
    // Pin the first verified observation, even if the initial sync is interrupted
    // before upload. A retry may restore the same snapshot, never adopt a new one.
    const observed=mine.tag??null;
    if(observedOwn!==undefined&&(observedOwn!==observed||ownTag!==null))throw Error('Own remote snapshot changed outside this session; stop and review before restarting.');
    observedOwn=observed;
    if(mine.blob){if(restoreOwn||restoreOwnState){const r=await (restoreOwn?restore:restoreOwnState)(mine.blob,{signal});additions+=r.added+(r.ordinary?.count||0)+(r.ordinary?.records||0)+(r.metadataChanges||0)+(r.smartShelfChanges||0);}signal?.throwIfAborted();ownDigest=await digest(mine.blob);signal?.throwIfAborted();ownTag=mine.tag;}
   }
   const theirs=await get(peer,peerTag,signal);signal?.throwIfAborted();
   if(theirs.blob){const r=await restore(theirs.blob,{signal});additions+=r.added+(r.ordinary?.count||0)+(r.ordinary?.records||0)+(r.metadataChanges||0)+(r.smartShelfChanges||0);signal?.throwIfAborted();peerTag=theirs.tag;}
   else if(theirs.missing)peerTag=null;
   signal?.throwIfAborted();const snapshot=await make({signal});signal?.throwIfAborted();if(snapshot.size>maxBytes)throw Error('Snapshot exceeds the transfer limit.');
   const nextDigest=await digest(snapshot);signal?.throwIfAborted();if(ownTag&&nextDigest===ownDigest){return {additions,uploaded:false};}
   const response=await transfer({url:own,method:'PUT',etag:ownTag,body:snapshot,signal});
   await response.body?.cancel().catch(()=>{});
   if(response.status===412||response.status===409)throw Error('Remote snapshot conflict; no overwrite attempted again.');
   if(!response.ok)throw Error(`Storage PUT HTTP ${response.status}`);
   // Some servers omit ETag on PUT. Stop rather than issue an unsafe write.
   const tag=response.headers.get('etag');if(!strongEtag(tag))throw Error('Upload returned no strong ETag. Restart after reviewing the remote file.');
   ownTag=tag;ownDigest=nextDigest;observedOwn=tag;signal?.throwIfAborted();return {additions,uploaded:true};
  }finally{busy=false;}
 }};
}
export function installPortableSync(panel,app,{lightweight=false,profiles=false,metadata=false,dropbox=false}={}){
 const section=document.createElement('details');section.className='standalone-source-panel';const summary=document.createElement('summary');if(dropbox){section.dataset.standaloneDropboxSync='true';const caption=document.createElement('span');labelText(caption,'자동 독서 기록 동기화','Automatic reading-state sync');summary.append(document.createTextNode('Dropbox / Box · '),caption);}else if(metadata){labelText(summary,'작품 정보');summary.append(document.createTextNode(' · '));const sync=document.createElement('span');labelText(sync,'기기 동기화','Device sync');summary.append(sync);}else if(profiles)labelText(summary,'연결 설정 동기화','Connection settings sync');else if(lightweight)labelText(summary,'독서 기록만 동기화','Reading-state sync only');else labelText(summary,'기기 간 추가 동기화 (선택)','Device snapshot sync (optional)');
 const note=document.createElement('p');labelText(note,'두 기기에 서로 다른 원격 파일을 지정하고 반대쪽 주소를 연결하세요. 일반 서재와 연결 원본을 전송하며 누락 항목만 추가합니다. 읽기 상태 동기화 옵션은 북마크·즐겨찾기 변경과 삭제 및 최근 독서 위치에만 적용됩니다. 양쪽 기기에 등록된 동일 원격 작품 ID도 읽기 상태 병합에 포함됩니다. 작품 자체의 삭제는 전파하지 않습니다. 서재가 열린 동안 15분마다, 최대 64 MiB. 인증 정보는 저장하지 않습니다.','Use a different remote file for each device and point to the other device’s file. Ordinary library and linked originals are transferred; only missing data is added. Optional reading-state sync handles bookmark/favorite edits and removals and recent reading positions. Matching registered remote book IDs also participate. Book deletion is not propagated. Runs every 15 minutes while the shelf is visible; 64 MiB maximum. Credentials are not saved.');
 if(lightweight)labelText(note,'소설 원본 없이 등록된 작품의 독서 위치·북마크·즐겨찾기만 교환합니다. 최대 2 MiB. 두 기기에 서로 다른 .munloom-reading URL을 지정하세요. 서재가 열린 동안 1분마다 동기화합니다.','Exchange reading positions, bookmarks and favorites for registered books only, without book files. Up to 2 MiB. Use distinct .munloom-reading URLs for each device. Sync every minute while the shelf is visible.');
 if(dropbox)labelText(note,'같은 Dropbox / Box 폴더에서 기기마다 다른 파일명을 사용하세요. 암호화 필수, 최대 2 MiB. 서재가 보이는 동안 1분마다 동기화하며 토큰과 암호는 저장하지 않습니다.','Use a different filename for each device in the same Dropbox / Box folder. Encryption required, up to 2 MiB. Sync every minute while the shelf is visible; tokens and passphrases are not saved.');
 if(profiles)labelText(note,'연결 설정의 누락 항목만 교환합니다. 암호화 필수, 최대 2 MiB. 기존 설정 수정·삭제는 전파되지 않습니다.','Exchange missing connection settings only. Encryption required, up to 2 MiB. Existing edits and deletions are not propagated.');
 if(metadata){labelText(note,'등록 작품의 정보와 표지를 암호화하여 동기화합니다.','Synchronize registered book information and covers with encryption.');note.append(document.createTextNode(' · 32 MiB'));}
 if(!metadata&&!profiles&&!lightweight){const extra=document.createElement('span');labelText(extra,'작품 정보');extra.append(document.createTextNode(' · '));const c=document.createElement('span');labelText(c,'표지');extra.append(c);const smart=document.createElement('span');labelText(smart,'스마트 서재의 변경·삭제도 동기화합니다. 작품 파일은 삭제하지 않습니다.','Smart shelf edits and deletions are also synchronized. Book files are not deleted.');note.append(document.createElement('br'),extra,document.createElement('br'),smart);}
 const suffix=metadata?'.munloom-metadata':profiles?'.munloom-profile-sync':lightweight?'.munloom-reading':'.munloom-portable';
 const form=document.createElement('form');form.onsubmit=e=>e.preventDefault();
 function field(type,ko,en,placeholder){const input=document.createElement('input');input.type=type;input.placeholder=placeholder;labelAttr(input,'aria-label',ko,en);input.autocomplete='off';return managementField(form,input,ko,en);}
 let cloudProvider;if(dropbox){cloudProvider=document.createElement('select');labelAttr(cloudProvider,'aria-label','클라우드 저장소','Cloud storage');for(const [v,n] of [['dropbox','Dropbox'],['box','Box (Beta)']]){const o=document.createElement('option');o.value=v;o.textContent=n;cloudProvider.append(o);}managementField(form,cloudProvider,'클라우드 저장소','Cloud storage');}
 const own=dropbox?field('text','이 기기 전용 파일명','This device’s filename','munloom-device-a.munloom-reading'):field('url','이 기기 전용 URL','This device’s URL','https://example.invalid/device-a'+suffix),peer=dropbox?field('text','다른 기기 파일명','Other device’s filename','munloom-device-b.munloom-reading'):field('url','다른 기기 URL','Other device’s URL','https://example.invalid/device-b'+suffix);
 let options;if(dropbox){const folder=field('text','클라우드 백업 폴더 ID','Cloud backup folder ID','id:…'),token=field('password','OAuth 액세스 토큰','OAuth access token',''),phrase=field('password','백업 암호화 암호 (필수, 12자 이상)','Backup encryption passphrase (required, 12+ characters)','');token.autocomplete=phrase.autocomplete='new-password';const scopes=document.createElement('p');scopes.textContent='Dropbox OAuth: account_info.read / files.metadata.read / files.content.read / files.content.write';form.append(scopes);options={read(){if(!(cloudProvider.value==='box'?validBoxId(folder.value.trim())&&folder.value.trim()!=='0':validDropboxId(folder.value.trim()))||!validCloudToken(token.value))throw Error('Invalid cloud backup credentials or folder ID');if(phrase.value.length<12||phrase.value.length>1024)throw Error('Use an encryption passphrase of 12–1024 characters');return {credentials:{provider:cloudProvider.value,folderId:folder.value.trim(),token:token.value,own:own.value.trim(),peer:peer.value.trim()},passphrase:phrase.value};},clear(){token.value=phrase.value='';},disable(v){for(const el of [cloudProvider,folder,token,phrase])el.disabled=v;}};cloudProvider.onchange=()=>{folder.value='';folder.placeholder=cloudProvider.value==='box'?'123456789':'id:…';options.clear();scopes.hidden=cloudProvider.value!=='dropbox';};}else options=remoteOptions(form);
 const reading=document.createElement('input');reading.type='checkbox';const readingLabel=document.createElement('label');readingLabel.append(reading,document.createTextNode(tr('북마크·즐겨찾기 변경 및 삭제와 최신 독서 위치 동기화','Sync bookmark/favorite edits and removals, and recent reading positions')));if(profiles){readingLabel.replaceChildren(reading,document.createTextNode(tr('최근 원격 작품 경로도 교환','Also exchange recent remote book paths')));form.append(readingLabel);}else if(!lightweight&&!metadata)form.append(readingLabel);
 const status=document.createElement('p');status.setAttribute('role','status');let session=null,controller=null,timer=0,epoch=0,unregisterSync;const lock=Symbol();
 function unlock(){if(app.standaloneSyncLock===lock)delete app.standaloneSyncLock;}
 const eligible=manual=>session&&!document.hidden&&navigator.onLine!==false&&syncDialogAllowsRun(section,{manual});
 function clear(){clearTimeout(timer);timer=0;}
 function stop(message){unregisterSync?.();unregisterSync=null;epoch++;clear();controller?.abort();session=null;if(!controller)unlock();options.clear();options.disable(false);start.disabled=false;now.disabled=stopButton.disabled=true;for(const f of [own,peer,reading])f.disabled=false;if(message)status.textContent=message;}
 function schedule(){clear();if(session&&!document.hidden&&navigator.onLine!==false)timer=setTimeout(()=>void tick(),lightweight||profiles||metadata?60000:SYNC_INTERVAL_MS);}
 async function tick(manual=false){clear();if(!eligible(manual)||controller){schedule();return;}const generation=epoch,active=session;controller=new AbortController();const signal=controller.signal;const deadline=setTimeout(()=>controller?.abort(),180000);now.disabled=true;labelText(status,'동기화 중…','Synchronizing…');
  let release;try{release=await beginBackupJob(app,signal,{owner:section,status,cancel:controller.abort.bind(controller),purpose:'sync'});signal.throwIfAborted();const result=await active.sync(signal);if(generation!==epoch||signal.aborted)return;await app.standaloneRefreshSources?.();if(generation!==epoch||signal.aborted)return;status.textContent=`${tr('동기화 완료','Sync complete')} · +${result.additions} · ${result.uploaded?tr('전송 완료','Uploaded'):tr('변경 없음','Unchanged')}`;}
  catch(e){if(e.code==='BACKUP_BUSY'&&generation===epoch){status.textContent=operationError(e,'sync');}else if(generation===epoch&&!signal.aborted)stop(operationError(e,'sync'));else if(generation===epoch)labelText(status,'동기화 일시 중지','Sync paused');}
  finally{release?.();clearTimeout(deadline);controller=null;if(session){now.disabled=false;schedule();}else unlock();}
 }
 const start=button('동기화 시작','Start sync',()=>{try{if(controller||app.standaloneSyncLock)throw Error('Stop the active sync session first');const [mine,theirs]=dropbox?(cloudProvider.value==='box'?boxSyncTargets:dropboxSyncTargets)(own.value.trim(),peer.value.trim()):syncEndpoints(own.value.trim(),peer.value.trim(),location.origin,suffix);const config=options.read();if((profiles||metadata)&&!config.passphrase)throw Error('An encryption passphrase is required');if(config.credentials.s3){s3ObjectUrl(own.value.trim(),location.origin);s3ObjectUrl(peer.value.trim(),location.origin);}if(!confirm((metadata?tr('등록 작품의 정보와 표지를 암호화하여 동기화합니다.','Synchronize registered book information and covers with encryption.')+' · 32 MiB':profiles?tr('암호화된 연결 설정을 외부 저장소와 교환할까요? 기존 항목은 유지되며 인증정보는 포함되지 않습니다.','Exchange encrypted connection settings with this storage? Existing entries are preserved; credentials are excluded.'):lightweight?tr('독서 기록과 북마크·즐겨찾기 삭제 기록을 외부 서버와 교환할까요? 소설 원본은 전송하지 않습니다. 암호화 암호 입력 시 암호화합니다.','Exchange reading state, including bookmark and favorite removals, with the selected remote storage? No book files are sent. Encryption is enabled with a passphrase.'):tr('선택한 외부 서버로 소설과 독서 기록을 전송하고 누락 데이터를 자동 복원할까요? 이 기기 전용 원격 파일은 기존 내용 병합 후 교체됩니다. 암호화 암호를 입력한 경우에만 전송 전 암호화합니다.','Send novel files and reading records to this external server and automatically restore missing data? This device’s remote file will be replaced after merging its previous contents. Encryption before transfer is enabled only with a passphrase.'))+(!metadata&&!profiles&&!lightweight?'\n'+tr('작품 정보','Book information')+' · '+(tr('표지','Cover'))+'\n'+tr('스마트 서재의 변경·삭제도 동기화합니다. 작품 파일은 삭제하지 않습니다.','Smart shelf edits and deletions are also synchronized. Book files are not deleted.'):'')+'\n'+(dropbox?config.credentials.provider+' / '+config.credentials.folderId+' / '+config.credentials.own+' ↔ '+config.credentials.peer:new URL(mine).origin)))return;const syncReading=reading.checked;if(!profiles&&syncReading&&!confirm(tr('두 기기 모두 읽기 상태 동기화를 활성화하세요. 북마크와 즐겨찾기 삭제가 반영되며, 이 기기의 기존 원격 스냅샷은 복원하지 않고 교체합니다. 작품 파일 삭제는 동기화하지 않습니다.','Enable reading-state sync on both devices. Bookmark and favorite removals propagate; this device’s old remote snapshot is replaced without restoring it. Book files are not deleted.')))return;let dropboxAdapter;const dropboxTransport=async args=>(await (dropboxAdapter??=(config.credentials.provider==='box'?window.__munloomBoxSync(config.credentials):window.__munloomDropboxSync(config.credentials))))(args);session=metadata?createSnapshotExchange({own:mine,peer:theirs,make:args=>makeExternalMetadataSnapshot({...args,registeredOnly:true}),restore:(blob,args)=>restoreExternalMetadataSnapshot(blob,{...args,newer:true,registeredOnly:true}),validate:unpackExternalMetadata,read:(r,signal)=>readBoundedBlob(r,METADATA_MAX_BYTES,signal),maxBytes:METADATA_MAX_BYTES,peerContext:async()=>[...await currentMetadataKeys()].sort().join(','),transfer:encryptedTransport(args=>window.__munloomMetadataTransfer({...args,...config.credentials}),config.passphrase,METADATA_MAX_BYTES)}):profiles?createSnapshotExchange({own:mine,peer:theirs,make:args=>makeProfileState({...args,includeRecent:syncReading}),restore:(blob,args)=>restoreProfileState(blob,{...args,includeRecent:syncReading}),validate:unpackProfileState,read:(r,signal)=>readBoundedBlob(r,PROFILE_MAX_BYTES,signal),maxBytes:PROFILE_MAX_BYTES,transfer:encryptedTransport(args=>window.__munloomProfileTransfer({...args,...config.credentials}),config.passphrase,PROFILE_MAX_BYTES)}):lightweight?createSnapshotExchange({own:mine,peer:theirs,make:makeReadingState,restore:restoreReadingState,validate:unpackReadingState,read:(r,signal)=>readBoundedBlob(r,READING_MAX_BYTES,signal),maxBytes:READING_MAX_BYTES,peerContext:async()=>[...await readingIds()].sort().join(','),transfer:encryptedTransport(dropbox?dropboxTransport:args=>window.__munloomReadingTransfer({...args,...config.credentials}),config.passphrase,READING_MAX_BYTES+(dropbox?ENCRYPTION_OVERHEAD:0))}):createSnapshotExchange({own:mine,peer:theirs,restoreOwn:!syncReading,restoreOwnState:syncReading?restorePortableOwnSmartShelves:null,make:args=>createPortable({...args,syncReading,syncMetadata:true}),restore: (blob,args)=>restorePortable(blob,{...args,syncReading,syncMetadata:true,syncSmartShelves:true,remoteIds:syncReading?registeredRemoteIds():[]}),transfer:encryptedTransport(args=>window.__munloomPortableTransfer({...args,...config.credentials}),config.passphrase,SYNC_MAX_BYTES)});app.standaloneSyncLock=lock;unregisterSync=registerBackupSync({owner:section,stop:()=>stop(tr('동기화 중지','Sync stopped'))});epoch++;start.disabled=true;stopButton.disabled=now.disabled=false;options.clear();options.disable(true);for(const f of [own,peer,reading])f.disabled=true;void tick(true);}catch(e){status.textContent=operationError(e,'sync');}}),now=button('지금 동기화','Sync now',()=>void tick(true)),stopButton=button('중지','Stop',()=>stop(tr('동기화 중지','Sync stopped')));now.disabled=stopButton.disabled=true;
 document.addEventListener('visibilitychange',()=>{if(document.hidden){clear();controller?.abort();}else if(session)void tick();});window.addEventListener('offline',()=>{clear();controller?.abort();});window.addEventListener('online',()=>{if(session)void tick();});window.addEventListener('pagehide',()=>stop());if(dropbox)section.addEventListener('toggle',()=>{if(!section.open&&!session)options.clear();});
 form.append(start,now,stopButton);section.append(summary,note,form,status);panel.append(section);
}
