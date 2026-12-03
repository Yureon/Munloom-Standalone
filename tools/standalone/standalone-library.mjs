import {watchBackupJobs,dismissBackupJob} from './backup-jobs.mjs';
import {button} from './source-ui.mjs';
import {deferTools} from './shelf-tools.mjs';
import {installRemoteLibrary} from './remote-library-ui.mjs';
import {installUnifiedSearch,installRecentRemote} from './unified-search.mjs';
import {installSourceUi,tr,labelText,labelAttr} from './source-ui.mjs';
import {installFolderBrowser} from './folder-browser.mjs';
// The common importer owns copied-file imports, including the TXT read shortcut.
export function installStandaloneLibrary(app){
  const anchor=document.getElementById('library-shelf-summary');
  const header=anchor?.closest('.sb-header');
  if(!header||document.querySelector('.standalone-tools'))return;
  // All extra tools belong to the common shelf menu, not a second header.
  const drawer=document.createElement('dialog');drawer.className='standalone-workspace';drawer.dataset.standaloneWorkspace='true';drawer.setAttribute('aria-labelledby','standalone-workspace-title');
  const toggle=document.createElement('header');toggle.className='standalone-workspace-head';
  const hint=document.createElement('span');hint.className='standalone-workspace-job';hint.hidden=true;
  const panel=document.createElement('section');panel.className='standalone-tools';
  const title=document.createElement('h2');title.id='standalone-workspace-title';labelText(title,'서재 메뉴');
  const status=document.createElement('span');status.setAttribute('role','status');
  const importNote=document.createElement('p');labelText(importNote,'가져온 파일은 이 기기에 저장됩니다.','Imported files stay on this device.');
  const offline=document.createElement('span');offline.className='standalone-workspace-offline';offline.setAttribute('role','status');const offlineState=document.createElement('span'),updateState=document.createElement('span');offline.append(offlineState,updateState);
  let menuStatus;
  const sync=()=>{const d=document.documentElement.dataset;
    if(d.standaloneCacheError==='true'||d.standaloneStatusError==='true')labelText(offlineState,'오프라인 준비 실패 · 온라인에서 다시 열어 주세요.','Offline preparation failed; reopen online.');
    else if(d.localAppReady==='true')labelText(offlineState,'오프라인 앱 준비 완료','Offline app ready');
    else labelText(offlineState,'오프라인 앱 준비 중','Preparing offline app');
    if(d.standaloneUpdate==='ready')labelText(updateState,' · 업데이트 준비 완료 (앱의 모든 탭을 닫고 다시 여세요)',' · Update ready (close all app tabs and reopen)');else updateState.textContent='';
    const menu=document.getElementById('library-toolbar-menu-btn');menu?.toggleAttribute('data-standalone-update-ready',d.standaloneUpdate==='ready');
    if(menuStatus?.isConnected)menuStatus.textContent=offline.textContent;
  };
  const observer=new MutationObserver(sync);observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-local-app-ready','data-standalone-cache-error','data-standalone-status-error','data-standalone-update']});
  window.addEventListener('pagehide',event=>{if(!event.persisted)observer.disconnect();});sync();
  const quick=document.createElement('div');quick.className='standalone-quick-actions';
  // The native import dialog owns copying/importing. Move the same temporary
  // read and connection controls into it only for the lifetime of that dialog.
  const quickHome=document.createElement('div');quickHome.hidden=true;quickHome.dataset.standaloneImportHome='true';
  const importExtras=document.createElement('section');importExtras.className='local-import-section standalone-import-extras';
  importExtras.dataset.standaloneImportActions='true';
  quick.classList.add('local-import-actions');importExtras.append(quick,status);quickHome.append(importExtras);document.body.append(quickHome);
  app.standaloneAttachImportActions=(importPanel,heading)=>{
    labelText(heading,'파일·폴더 가져오기','Import files & folders');
    importPanel.querySelector('.local-import-drop')?.append(importNote);
    status.textContent='';importPanel.append(importExtras);
    return ()=>{importNote.remove();if(importExtras.parentElement===importPanel)quickHome.append(importExtras);};
  };
  const libraries=document.createElement('div');libraries.className='standalone-tool-group';installSourceUi(libraries,app,{quickActions:quick,quickStatus:status});installFolderBrowser(quick,app,{status});installRemoteLibrary(quick,app);installUnifiedSearch(libraries,app);installRecentRemote(libraries,app);
  const backup=document.createElement('details');backup.className='standalone-tool-group standalone-backup-group';backup.dataset.standaloneBackup='idle';const heading=document.createElement('summary');labelText(heading,'백업 및 기기 동기화','Backups & device sync');
  const backupStatus=document.createElement('p');backupStatus.setAttribute('role','status');backupStatus.hidden=true;backup.append(heading,backupStatus);
  const navigation=document.createElement('div');navigation.className='standalone-backup-nav';navigation.setAttribute('role','group');labelAttr(navigation,'aria-label','백업 및 기기 동기화','Backups & device sync');
  const purposeButtons=new Map();let purpose='backup',groups=[];
  const help=document.createElement('p');help.className='standalone-backup-help';
  const ordinary=button('일반 서재 백업 및 복원','Ordinary library backup & restore',()=>app.standaloneOpenLocalBackup?.(ordinary));ordinary.dataset.standaloneOrdinaryBackup='true';
  const jobs=document.createElement('section');jobs.className='standalone-job-monitor';jobs.dataset.standaloneJobs='true';jobs.hidden=true;
  const jobTitle=document.createElement('strong');labelText(jobTitle,'작업 관리','Job management');
  const jobName=document.createElement('span');jobName.setAttribute('role','status');
  const jobProgress=document.createElement('progress');jobProgress.hidden=true;labelAttr(jobProgress,'aria-label','백업 진행률','Backup progress');
  const jobCancel=button('현재 작업 취소','Cancel current job',()=>{const job=jobState.job;if(job&&!job.signal?.aborted)job.cancel?.();renderJob();});
  const jobOpen=button('작업 화면 열기','Open job controls',()=>{const entry=jobState.job||jobState.sync||jobState.last,owner=entry?.owner;if(!owner)return;backup.open=true;choose(owner.closest('.standalone-backup-subgroup')?.dataset.backupGroup==='sync'?'sync':entry.purpose==='restore'?'restore':'backup');owner.open=true;owner.querySelector('summary')?.focus();});
  const syncStop=button('동기화 중단','Stop sync',()=>jobState.sync?.stop?.());
  const dismiss=button('작업 상태 닫기','Dismiss job status',dismissBackupJob);
  jobCancel.dataset.backupJobCancel='true';jobOpen.dataset.backupJobOpen='true';dismiss.dataset.backupJobDismiss='true';
  // Keep only one job state subscription; never mirror credentials or raw errors.
  let jobState={job:null,sync:null,last:null},jobObserver,watchedSignal;
  function renderJob(){const {job,sync,last}=jobState;hint.hidden=!job&&!sync&&!last;const menu=document.getElementById('library-toolbar-menu-btn');if(menu){menu.toggleAttribute('data-standalone-job',!!(job||sync));if(job||sync)labelAttr(menu,'aria-description','작업 관리','Job management');else menu.removeAttribute('aria-description');}if(job){if(job.signal?.aborted)labelText(hint,'작업 취소 중…','Cancelling job…');else labelText(hint,'처리 중…','Working…');}else if(sync)labelText(hint,'동기화 대기 중','Waiting for sync');else if(last)labelText(hint,'작업 관리','Job management');jobs.hidden=!job&&!sync&&!last&&!(backup.open&&purpose==='jobs');
    jobCancel.hidden=!job?.cancel;jobCancel.disabled=!!job?.signal?.aborted;jobOpen.hidden=!(job||sync||last)?.owner;syncStop.hidden=!sync;dismiss.hidden=!!job||!!sync||!last;
    if(job){if(job.signal?.aborted)labelText(jobName,'작업 취소 중…','Cancelling job…');else labelText(jobName,'처리 중…','Working…');}
    else if(sync)labelText(jobName,'동기화 대기 중','Waiting for sync');else if(last)labelText(jobName,'작업 종료 · 상세 결과는 작업 화면에서 확인하세요.','Job ended. Check its controls for the result.');else labelText(jobName,'실행 중인 작업 없음','No active jobs');
    const name=(job||sync||last)?.owner?.querySelector('summary')?.textContent;if(name){const suffix=document.createElement('span');suffix.setAttribute('data-user-content','');suffix.textContent=' · '+name;jobName.append(suffix);}
    jobProgress.hidden=!job;jobProgress.removeAttribute('value');if(job){const progress=job.progress;if(progress&&!progress.hidden&&progress.max>0&&Number.isFinite(progress.value)){jobProgress.max=progress.max;jobProgress.value=progress.value;jobProgress.hidden=false;}
      else{const match=/^(\d+)\s*\/\s*(\d+)$/.exec(job.status?.textContent||'');if(match&&Number(match[2])>0&&Number(match[1])<=Number(match[2])){jobProgress.max=Number(match[2]);jobProgress.value=Number(match[1]);jobProgress.hidden=false;}}}
  }
  function choose(next){purpose=next;backup.dataset.backupPurpose=next;for(const [key,b] of purposeButtons)b.setAttribute('aria-pressed',String(key===next));for(const group of groups){group.hidden=next==='jobs'||(group.dataset.backupGroup==='sync')!==(next==='sync');const h=group.querySelector('h3');if(group.dataset.backupGroup==='local'){if(next==='restore')labelText(h,'로컬 복원','Local restore');else labelText(h,'로컬 백업','Local backups');}else if(group.dataset.backupGroup==='remote'){if(next==='restore')labelText(h,'원격 복원','Remote restore');else labelText(h,'원격 백업','Remote backups');}}ordinary.hidden=next==='sync'||next==='jobs';
    if(next==='backup')labelText(help,'저장할 위치와 백업 형식을 선택하세요.','Choose a backup destination and format.');else if(next==='restore')labelText(help,'복원할 백업의 저장 위치를 선택하세요. 기존 파일은 덮어쓰지 않습니다.','Choose where your backup is stored. Existing files are not overwritten.');else if(next==='sync')labelText(help,'동기화할 데이터의 범위를 선택하세요.','Choose which data to sync.');else labelText(help,'현재 작업을 확인하거나 취소할 수 있습니다. 재개용 백업은 백업 메뉴에서 관리하세요.','Check or cancel the current job. Manage resumable backups in the Backup menu.');renderJob();}
  for(const [key,ko,en] of [['backup','백업','Backup'],['restore','복원','Restore'],['sync','기기 동기화','Device sync'],['jobs','작업 관리','Job management']]){const b=button(ko,en,()=>choose(key));b.dataset.backupView=key;purposeButtons.set(key,b);navigation.append(b);}
  jobs.append(jobTitle,jobName,jobProgress,jobOpen,jobCancel,syncStop,dismiss);
  const stopWatching=()=>{jobObserver?.disconnect();watchedSignal?.removeEventListener('abort',renderJob);watchedSignal=null;};
  const unsubscribe=watchBackupJobs(state=>{stopWatching();jobState=state;const job=state.job;jobObserver=new MutationObserver(renderJob);for(const el of [job?.status,job?.progress,(job||state.sync||state.last)?.owner?.querySelector('summary')])if(el)jobObserver.observe(el,{childList:true,characterData:true,subtree:true,attributes:true});watchedSignal=job?.signal;watchedSignal?.addEventListener('abort',renderJob,{once:true});renderJob();});
  window.addEventListener('pagehide',event=>{if(!event.persisted){unsubscribe();stopWatching();}});
  const deferred=deferTools(()=>Promise.all([import('./portable-backup.mjs'),import('./split-backup.mjs'),import('./remote-backup.mjs'),import('./cloud-ui.mjs'),import('./portable-sync.mjs'),import('./remote-split.mjs')]),([portable,split,remote,cloud,sync,remoteSplit])=>{
    const contents=document.createDocumentFragment();
    const group=(ko,en,key)=>{const box=document.createElement('section');box.className='standalone-backup-subgroup';box.dataset.backupGroup=key;groups.push(box);const label=document.createElement('h3');labelText(label,ko,en);box.append(label);contents.append(box);return box;};
    const local=group('로컬 백업','Local backups','local');portable.installPortableBackup(local,app);split.installSplitBackup(local,app);
    const external=group('원격 백업','Remote backups','remote');remote.installRemoteBackup(external,app);cloud.installCloudBackup(external,app);remoteSplit.installRemoteSplit(external,{app});remoteSplit.installRemoteSplit(external,{cloud:true,app});
    const devices=group('기기 동기화','Device sync','sync');sync.installPortableSync(devices,app,{lightweight:true});sync.installPortableSync(devices,app,{profiles:true});sync.installPortableSync(devices,app);
    backup.append(navigation,help,ordinary,contents);choose(purpose);
  },state=>{
    backup.dataset.standaloneBackup=state;backupStatus.hidden=state==='ready';
    if(state==='loading'){backup.setAttribute('aria-busy','true');labelText(backupStatus,'백업 도구 준비 중…','Preparing backup tools…');}
    else{backup.removeAttribute('aria-busy');if(state==='failed')labelText(backupStatus,'백업 도구를 불러오지 못했습니다. 저장 중인 작업을 종료한 뒤 온라인에서 앱을 다시 열어 주세요.','Backup tools could not be loaded. Finish any active work and reopen the app online.');}
  });
  backup.addEventListener('toggle',()=>{if(backup.open)void deferred.ensure();renderJob();});
  const dismissWorkspace=button('닫기','Close',()=>drawer.close());dismissWorkspace.dataset.standaloneWorkspaceClose='true';
  toggle.append(title,dismissWorkspace,offline,hint);panel.append(libraries,jobs,backup);
  drawer.append(toggle,panel);document.body.append(drawer);
  const sections={sources:libraries.querySelector('.standalone-source-panel'),search:libraries.querySelector('[data-standalone-unified]'),recent:libraries.querySelector('[data-standalone-recent]'),backup};
  let returnFocus=null;
  function openWorkspace(key,trigger){
    returnFocus=trigger||document.getElementById('library-toolbar-menu-btn');
    if(!drawer.open)drawer.showModal();
    const labels={sources:'연결 서재 및 저장 공간',search:'전체 서재 검색',recent:'최근 독서 및 이어 읽기',backup:'백업 및 기기 동기화',jobs:'작업 관리'};
    labelText(title,labels[key]||'서재 메뉴');
    if(key==='jobs'){backup.open=true;choose('jobs');jobs.scrollIntoView({block:'nearest'});jobOpen.hidden?dismissWorkspace.focus():jobOpen.focus();return;}
    const selected=sections[key];
    for(const section of Object.values(sections))if(section)section.open=section===selected;
    if(selected){if(key==='backup')choose('backup');selected.scrollIntoView({block:'nearest'});(key==='search'?selected.querySelector('input[type=search]'):selected.querySelector('summary'))?.focus({preventScroll:true});}
    else dismissWorkspace.focus({preventScroll:true});
  }
  drawer.addEventListener('close',()=>{if(drawer.open)return;for(const section of Object.values(sections))if(section)section.open=false;if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});returnFocus=null;});
  function menuActions(event){
    const {list,close,trigger}=event.detail;
    const add=(key,ko,en,action)=>{const entry=button(ko,en,()=>{close();action();});entry.className='control-toolbar-menu-item';entry.dataset.standaloneMenu=key;list.append(entry);};
    add('temporary','임시 파일 읽기 (저장 안 함)','Temporary file (no file saved)',()=>{app.standaloneImportFiles(undefined,trigger);quick.querySelector('[data-standalone-temporary]').click();});
    const folder=quick.querySelector('[data-standalone-folder]');if(folder)add('folder','폴더 탐색','Browse folder',()=>{app.standaloneImportFiles(undefined,trigger);folder.click();});
    add('remote','원격 서재 탐색','Browse remote library',()=>app.standaloneBrowseRemote(trigger));
    add('sources','연결 서재 및 저장 공간','Connected library & storage',()=>openWorkspace('sources',trigger));
    add('search','전체 서재 검색','Search all libraries',()=>openWorkspace('search',trigger));
    add('recent','최근 독서 및 이어 읽기','Recent reading & resume',()=>openWorkspace('recent',trigger));
    add('backup','백업 및 기기 동기화','Backups & device sync',()=>openWorkspace('backup',trigger));
    add('jobs','작업 관리','Job management',()=>openWorkspace('jobs',trigger));
    menuStatus=document.createElement('p');menuStatus.className='standalone-menu-status';menuStatus.setAttribute('role','status');menuStatus.textContent=offline.textContent;list.append(menuStatus);
  }
  // Contextual entry points: retain the existing local query and scope tabs;
  // a distinct button exposes the broader source-aware search on demand.
  const searchWrap=document.querySelector('.library-search-wrap');
  if(searchWrap){const searchButton=button('전체 서재 검색','Search all libraries',()=>{const query=searchWrap.querySelector('input[type=search],input[type=text]');app.standaloneSetUnifiedQuery?.(query?.value||'');openWorkspace('search',searchButton);});searchButton.dataset.standaloneSearchAll='true';searchButton.className='standalone-search-all';labelAttr(searchButton,'aria-label','전체 서재 검색','Search all libraries');labelAttr(searchButton,'title','전체 서재 검색','Search all libraries');const label=document.createElement('span');labelText(label,'전체 서재 검색','Search all libraries');const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');const path=document.createElementNS(icon.namespaceURI,'path');path.setAttribute('d','M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6M7 10h6m-3-3v6');icon.append(path);searchButton.replaceChildren(icon,label);searchWrap.append(searchButton);}
  app.standaloneInstallDataActions=root=>{const actions=root?.querySelector('#open-read-data-btn')?.closest('.data-adv-actions');if(!actions||actions.querySelector('[data-standalone-settings-backup]'))return;const entry=button('백업 및 기기 동기화','Backups & device sync',()=>openWorkspace('backup',entry));entry.dataset.standaloneSettingsBackup='true';entry.className='setting-action-btn setting-action-btn--full';actions.append(entry);};
  app.standaloneInstallDataActions(app.els?.settingsPanel);
  document.addEventListener('munloom:library-menu-actions',menuActions);
  window.addEventListener('pagehide',event=>{if(!event.persisted)document.removeEventListener('munloom:library-menu-actions',menuActions);});
}
