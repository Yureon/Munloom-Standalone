import {deferTools} from './shelf-tools.mjs';
import {installRemoteLibrary} from './remote-library-ui.mjs';
import {installUnifiedSearch} from './unified-search.mjs';
import {installSourceUi,tr} from './source-ui.mjs';
import {installFolderBrowser} from './folder-browser.mjs';
import {importLocalFile} from './scripts/rebuild/local/library-store.mjs';
import {buildReaderPageUrl} from './scripts/rebuild/features/library-navigation-actions.mjs';
// A deliberately non-destructive first implementation: the chosen TXT is imported
// with the existing transaction/duplicate policy, then opened using the common reader.
export function installStandaloneLibrary(app){
  const anchor=document.getElementById('library-shelf-summary');
  if(!anchor||document.querySelector('.standalone-tools'))return;
  const panel=document.createElement('section');panel.className='standalone-tools';
  const title=document.createElement('strong');title.textContent='Munloom Standalone';
  const button=document.createElement('button');button.type='button';button.textContent=tr('TXT 추가 후 바로 읽기','Import TXT and read');
  const input=document.createElement('input');input.id='standalone-import-and-read';input.type='file';input.accept='.txt,.text,text/plain';input.hidden=true;
  const status=document.createElement('span');status.setAttribute('role','status');status.textContent=tr('가져온 파일은 이 기기에 저장됩니다.','Imported files stay on this device.');
  button.onclick=()=>input.click();
  input.onchange=async()=>{
    const file=input.files?.[0];input.value='';if(!file)return;
    button.disabled=true;status.textContent=tr('TXT 저장 중…','Saving TXT…');
    try{const result=await importLocalFile(file);location.assign(buildReaderPageUrl(result.book.id,'',{local:true}));}
    catch(error){status.textContent=String(error.message||error);button.disabled=false;}
  };
  const offline=document.createElement('span');offline.setAttribute('role','status');offline.textContent=tr('오프라인 앱 준비 중','Preparing offline app');
  const sync=()=>{offline.textContent=document.documentElement.dataset.standaloneCacheError==='true'||document.documentElement.dataset.standaloneStatusError==='true'?tr('오프라인 준비 실패 · 온라인에서 다시 열어 주세요.','Offline preparation failed; reopen online.'):document.documentElement.dataset.localAppReady==='true'?tr('오프라인 앱 준비 완료','Offline app ready'):tr('오프라인 앱 준비 중','Preparing offline app');if(document.documentElement.dataset.standaloneUpdate==='ready')offline.textContent+=tr(' · 업데이트 준비 완료 (앱의 모든 탭을 닫고 다시 여세요)',' · Update ready (close all app tabs and reopen)');};
  const observer=new MutationObserver(sync);observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-local-app-ready','data-standalone-cache-error','data-standalone-status-error','data-standalone-update']});
  window.addEventListener('pagehide',event=>{if(!event.persisted)observer.disconnect();});sync();
  const quick=document.createElement('div');quick.className='standalone-quick-actions';quick.append(button,input);
  const libraries=document.createElement('div');libraries.className='standalone-tool-group';installSourceUi(libraries,app,{quickActions:quick,quickStatus:status});installFolderBrowser(quick,app,{status});installRemoteLibrary(quick,app);installUnifiedSearch(libraries,app);
  const backup=document.createElement('details');backup.className='standalone-tool-group standalone-backup-group';backup.dataset.standaloneBackup='idle';const heading=document.createElement('summary');heading.textContent=tr('백업 및 기기 동기화','Backups & device sync');
  const backupStatus=document.createElement('p');backupStatus.setAttribute('role','status');backupStatus.hidden=true;backup.append(heading,backupStatus);
  const deferred=deferTools(()=>Promise.all([import('./portable-backup.mjs'),import('./split-backup.mjs'),import('./remote-backup.mjs'),import('./cloud-ui.mjs'),import('./portable-sync.mjs')]),([portable,split,remote,cloud,sync])=>{
    const contents=document.createDocumentFragment();
    const group=(ko,en)=>{const box=document.createElement('section');box.className='standalone-backup-subgroup';const label=document.createElement('h3');label.textContent=tr(ko,en);box.append(label);contents.append(box);return box;};
    const local=group('로컬 백업','Local backups');portable.installPortableBackup(local,app);split.installSplitBackup(local,app);
    const external=group('원격 백업','Remote backups');remote.installRemoteBackup(external);cloud.installCloudBackup(external,app);
    const devices=group('기기 동기화','Device sync');sync.installPortableSync(devices,app,{lightweight:true});sync.installPortableSync(devices,app,{profiles:true});sync.installPortableSync(devices,app);
    backup.append(contents);
  },state=>{
    backup.dataset.standaloneBackup=state;backupStatus.hidden=state==='ready';
    if(state==='loading'){backup.setAttribute('aria-busy','true');backupStatus.textContent=tr('백업 도구 준비 중…','Preparing backup tools…');}
    else{backup.removeAttribute('aria-busy');if(state==='failed')backupStatus.textContent=tr('백업 도구를 불러오지 못했습니다. 저장 중인 작업을 종료한 뒤 온라인에서 앱을 다시 열어 주세요.','Backup tools could not be loaded. Finish any active work and reopen the app online.');}
  });
  backup.addEventListener('toggle',()=>{if(backup.open)void deferred.ensure();});
  panel.append(title,offline,quick,status,libraries,backup);anchor.after(panel);
}
