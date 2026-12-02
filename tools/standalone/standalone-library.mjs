import {deferTools} from './shelf-tools.mjs';
import {installRemoteLibrary} from './remote-library-ui.mjs';
import {installUnifiedSearch,installRecentRemote} from './unified-search.mjs';
import {installSourceUi,tr,labelText} from './source-ui.mjs';
import {installFolderBrowser} from './folder-browser.mjs';
// The common importer owns copied-file imports, including the TXT read shortcut.
export function installStandaloneLibrary(app){
  const anchor=document.getElementById('library-shelf-summary');
  if(!anchor||document.querySelector('.standalone-tools'))return;
  const panel=document.createElement('section');panel.className='standalone-tools';
  const title=document.createElement('strong');title.textContent='Munloom Standalone';
  const status=document.createElement('span');status.setAttribute('role','status');labelText(status,'가져온 파일은 이 기기에 저장됩니다.','Imported files stay on this device.');
  const offline=document.createElement('span');offline.setAttribute('role','status');const offlineState=document.createElement('span'),updateState=document.createElement('span');offline.append(offlineState,updateState);
  const sync=()=>{const d=document.documentElement.dataset;
    if(d.standaloneCacheError==='true'||d.standaloneStatusError==='true')labelText(offlineState,'오프라인 준비 실패 · 온라인에서 다시 열어 주세요.','Offline preparation failed; reopen online.');
    else if(d.localAppReady==='true')labelText(offlineState,'오프라인 앱 준비 완료','Offline app ready');
    else labelText(offlineState,'오프라인 앱 준비 중','Preparing offline app');
    if(d.standaloneUpdate==='ready')labelText(updateState,' · 업데이트 준비 완료 (앱의 모든 탭을 닫고 다시 여세요)',' · Update ready (close all app tabs and reopen)');else updateState.textContent='';
  };
  const observer=new MutationObserver(sync);observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-local-app-ready','data-standalone-cache-error','data-standalone-status-error','data-standalone-update']});
  window.addEventListener('pagehide',event=>{if(!event.persisted)observer.disconnect();});sync();
  const quick=document.createElement('div');quick.className='standalone-quick-actions';
  const importButton=document.createElement('button');importButton.type='button';importButton.dataset.standaloneGeneralImport='true';labelText(importButton,'파일·폴더 가져오기','Import files & folders');importButton.onclick=()=>{try{app.standaloneImportFiles(undefined,importButton);}catch(error){status.textContent=String(error.message||error);}};
  quick.append(importButton);
  const libraries=document.createElement('div');libraries.className='standalone-tool-group';installSourceUi(libraries,app,{quickActions:quick,quickStatus:status});installFolderBrowser(quick,app,{status});installRemoteLibrary(quick,app);installUnifiedSearch(libraries,app);installRecentRemote(libraries,app);
  const backup=document.createElement('details');backup.className='standalone-tool-group standalone-backup-group';backup.dataset.standaloneBackup='idle';const heading=document.createElement('summary');labelText(heading,'백업 및 기기 동기화','Backups & device sync');
  const backupStatus=document.createElement('p');backupStatus.setAttribute('role','status');backupStatus.hidden=true;backup.append(heading,backupStatus);
  const deferred=deferTools(()=>Promise.all([import('./portable-backup.mjs'),import('./split-backup.mjs'),import('./remote-backup.mjs'),import('./cloud-ui.mjs'),import('./portable-sync.mjs'),import('./remote-split.mjs')]),([portable,split,remote,cloud,sync,remoteSplit])=>{
    const contents=document.createDocumentFragment();
    const group=(ko,en)=>{const box=document.createElement('section');box.className='standalone-backup-subgroup';const label=document.createElement('h3');labelText(label,ko,en);box.append(label);contents.append(box);return box;};
    const local=group('로컬 백업','Local backups');portable.installPortableBackup(local,app);split.installSplitBackup(local,app);
    const external=group('원격 백업','Remote backups');remote.installRemoteBackup(external);cloud.installCloudBackup(external,app);remoteSplit.installRemoteSplit(external);remoteSplit.installRemoteSplit(external,{cloud:true});
    const devices=group('기기 동기화','Device sync');sync.installPortableSync(devices,app,{lightweight:true});sync.installPortableSync(devices,app,{profiles:true});sync.installPortableSync(devices,app);
    backup.append(contents);
  },state=>{
    backup.dataset.standaloneBackup=state;backupStatus.hidden=state==='ready';
    if(state==='loading'){backup.setAttribute('aria-busy','true');labelText(backupStatus,'백업 도구 준비 중…','Preparing backup tools…');}
    else{backup.removeAttribute('aria-busy');if(state==='failed')labelText(backupStatus,'백업 도구를 불러오지 못했습니다. 저장 중인 작업을 종료한 뒤 온라인에서 앱을 다시 열어 주세요.','Backup tools could not be loaded. Finish any active work and reopen the app online.');}
  });
  backup.addEventListener('toggle',()=>{if(backup.open)void deferred.ensure();});
  panel.append(title,offline,quick,status,libraries,backup);anchor.after(panel);
}
