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
    const settingsStatus=app.els?.settingsPanel?.querySelector('[data-standalone-settings-status]');if(settingsStatus)settingsStatus.textContent=offline.textContent;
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
  const libraries=document.createElement('div');libraries.className='standalone-tool-group';installSourceUi(libraries,app,{quickActions:quick,quickStatus:status});installFolderBrowser(quick,app,{status});installRemoteLibrary(quick,app);const unified=installUnifiedSearch(libraries,app);installRecentRemote(libraries,app);
  const adult=document.getElementById('library-adult-toggle');let adultValue=adult?.getAttribute('aria-checked');
  const adultObserver=new MutationObserver(()=>{const next=adult?.getAttribute('aria-checked');if(next===adultValue)return;adultValue=next;window.dispatchEvent(new Event('munloom-adult-display-change'));});if(adult)adultObserver.observe(adult,{attributes:true,attributeFilter:['aria-checked']});
  window.addEventListener('pagehide',event=>{if(!event.persisted)adultObserver.disconnect();});
  const backup=document.createElement('details');backup.className='standalone-tool-group standalone-backup-group';backup.dataset.standaloneBackup='idle';const heading=document.createElement('summary');labelText(heading,'백업 및 기기 동기화','Backups & device sync');
  const backupStatus=document.createElement('p');backupStatus.setAttribute('role','status');backupStatus.hidden=true;backup.append(heading,backupStatus);
  const navigation=document.createElement('div');navigation.className='standalone-backup-nav';navigation.setAttribute('role','group');labelAttr(navigation,'aria-label','백업 및 기기 동기화','Backups & device sync');
  const purposeButtons=new Map();let purpose='backup',destination='local',groups=[];
  const destinations=document.createElement('div');destinations.className='standalone-backup-destinations';destinations.setAttribute('role','group');labelAttr(destinations,'aria-label','백업 및 기기 동기화','Backups & device sync');
  const destinationButtons=new Map();
  for(const [key,ko,en] of [['local','로컬 백업','Local backups'],['remote','원격 백업','Remote backups']]){const b=button(ko,en,()=>choose(purpose,key));b.dataset.backupDestination=key;destinationButtons.set(key,b);destinations.append(b);}
  const help=document.createElement('p');help.className='standalone-backup-help';
  const ordinary=button('일반 서재 백업 및 복원','Ordinary library backup & restore',()=>app.standaloneOpenLocalBackup?.(ordinary));ordinary.dataset.standaloneOrdinaryBackup='true';
  const jobs=document.createElement('section');jobs.className='standalone-job-monitor';jobs.dataset.standaloneJobs='true';jobs.hidden=true;
  const jobTitle=document.createElement('strong');labelText(jobTitle,'작업 관리','Job management');
  const jobName=document.createElement('span');jobName.setAttribute('role','status');
  const jobProgress=document.createElement('progress');jobProgress.hidden=true;labelAttr(jobProgress,'aria-label','백업 진행률','Backup progress');
  const jobCancel=button('현재 작업 취소','Cancel current job',()=>{const job=jobState.job;if(job&&!job.signal?.aborted)job.cancel?.();renderJob();});
  const jobOpen=button('작업 화면 열기','Open job controls',()=>{const entry=jobState.job||jobState.sync||jobState.last,owner=entry?.owner;if(!owner)return;backup.open=true;const group=owner.closest('.standalone-backup-subgroup')?.dataset.backupGroup;choose(group==='sync'?'sync':entry.purpose==='restore'?'restore':'backup',group==='remote'?'remote':'local');owner.open=true;owner.querySelector('summary')?.focus();});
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
  function choose(next,where=destination){purpose=next;destination=where==='remote'?'remote':'local';backup.dataset.backupPurpose=next;backup.dataset.backupDestination=destination;for(const [key,b] of purposeButtons)b.setAttribute('aria-pressed',String(key===next));
    const transfer=next==='backup'||next==='restore';destinations.hidden=!transfer;
    for(const [key,b] of destinationButtons){b.setAttribute('aria-pressed',String(key===destination));if(key==='local'){if(next==='restore')labelText(b,'로컬 복원','Local restore');else labelText(b,'로컬 백업','Local backups');}else{if(next==='restore')labelText(b,'원격 복원','Remote restore');else labelText(b,'원격 백업','Remote backups');}}
    // Hide, rather than close, another tool: a prepared split set and a live
    // transfer must survive navigation. Explicit tool close retains its policy.
    for(const group of groups){const key=group.dataset.backupGroup;group.hidden=next==='jobs'||key!==(next==='sync'?'sync':destination);const h=group.querySelector('h3');if(key==='local'){if(next==='restore')labelText(h,'로컬 복원','Local restore');else labelText(h,'로컬 백업','Local backups');}else if(key==='remote'){if(next==='restore')labelText(h,'원격 복원','Remote restore');else labelText(h,'원격 백업','Remote backups');}}ordinary.hidden=!transfer||destination!=='local';
    if(next==='backup')labelText(help,'저장할 위치와 백업 형식을 선택하세요.','Choose a backup destination and format.');else if(next==='restore')labelText(help,'복원할 백업의 저장 위치를 선택하세요. 기존 파일은 덮어쓰지 않습니다.','Choose where your backup is stored. Existing files are not overwritten.');else if(next==='sync')labelText(help,'동기화할 데이터의 범위를 선택하세요.','Choose which data to sync.');else labelText(help,'현재 작업을 확인하거나 취소할 수 있습니다. 재개용 백업은 백업 메뉴에서 관리하세요.','Check or cancel the current job. Manage resumable backups in the Backup menu.');renderJob();}
  for(const [key,ko,en] of [['backup','백업','Backup'],['restore','복원','Restore'],['sync','기기 동기화','Device sync'],['jobs','작업 관리','Job management']]){const b=button(ko,en,()=>choose(key));b.dataset.backupView=key;purposeButtons.set(key,b);navigation.append(b);}
  jobs.append(jobTitle,jobName,jobProgress,jobOpen,jobCancel,syncStop,dismiss);
  const stopWatching=()=>{jobObserver?.disconnect();watchedSignal?.removeEventListener('abort',renderJob);watchedSignal=null;};
  const unsubscribe=watchBackupJobs(state=>{stopWatching();jobState=state;const job=state.job;jobObserver=new MutationObserver(renderJob);for(const el of [job?.status,job?.progress,(job||state.sync||state.last)?.owner?.querySelector('summary')])if(el)jobObserver.observe(el,{childList:true,characterData:true,subtree:true,attributes:true});watchedSignal=job?.signal;watchedSignal?.addEventListener('abort',renderJob,{once:true});renderJob();});
  window.addEventListener('pagehide',event=>{if(!event.persisted){unsubscribe();stopWatching();}});
  const deferred=deferTools(()=>Promise.all([import('./portable-backup.mjs'),import('./split-backup.mjs'),import('./remote-backup.mjs'),import('./cloud-ui.mjs'),import('./portable-sync.mjs'),import('./remote-split.mjs'),import('./external-metadata-tools.mjs')]),([portable,split,remote,cloud,sync,remoteSplit,metadata])=>{
    const contents=document.createDocumentFragment();
    const group=(ko,en,key)=>{const box=document.createElement('section');box.className='standalone-backup-subgroup';box.dataset.backupGroup=key;groups.push(box);const label=document.createElement('h3');labelText(label,ko,en);box.append(label);contents.append(box);return box;};
    const local=group('로컬 백업','Local backups','local');portable.installPortableBackup(local,app);split.installSplitBackup(local,app);metadata.installExternalMetadataTools(local,app);
    const external=group('원격 백업','Remote backups','remote');remote.installRemoteBackup(external,app);cloud.installCloudBackup(external,app);remoteSplit.installRemoteSplit(external,{app});remoteSplit.installRemoteSplit(external,{cloud:true,app});
    const devices=group('기기 동기화','Device sync','sync');sync.installPortableSync(devices,app,{lightweight:true});sync.installPortableSync(devices,app,{profiles:true});sync.installPortableSync(devices,app);sync.installPortableSync(devices,app,{metadata:true});
    backup.append(navigation,help,destinations,ordinary,contents);choose(purpose);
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
  let returnFocus=null,mainActive=false,searchButton=null;
  const nativeList=document.getElementById('novel-list'),searchWrap=document.querySelector('.library-search-wrap'),nativeSearch=searchWrap?.querySelector('#search');
  const mainShelf=document.createElement('section');mainShelf.className='standalone-main-shelf';mainShelf.dataset.standaloneMainShelf='true';mainShelf.hidden=true;
  nativeList?.after(mainShelf);
  const inputHome=document.createComment('unified search input home');unified.input.before(inputHome);
  // Both entry points start from the native search, not a hidden prior query.
  // Do this before revealing the workspace so an old scope cannot flash.
  function resetUnifiedEntry(){
    unified.filter.value='all';unified.scope.value='all';unified.resetDetails();
    app.standaloneSetUnifiedQuery(nativeSearch?.value||'');unified.refresh();
  }
  function setMainShelf(active){
    if(!nativeList||!searchWrap||!nativeSearch||!searchButton||mainActive===active)return;
    if(active&&(app.state?.libraryBulkSelectionMode||app.state?.libraryBulkSelectionBusy))return;
    mainActive=active;nativeList.inert=active;document.body.toggleAttribute('data-standalone-main-active',active);
    searchButton.setAttribute('aria-pressed',String(active));mainShelf.hidden=!active;
    const key=active?'일반 서재':'전체 서재 검색';labelText(document.getElementById('library-panel-title'),active?'전체 서재 검색':'로컬 서재');labelText(searchButton.querySelector('span'),key);labelAttr(searchButton,'aria-label',key);labelAttr(searchButton,'title',key);searchButton.querySelector('path')?.setAttribute('d',active?'M19 12H5m7-7-7 7 7 7':'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6M7 10h6m-3-3v6');
    if(active){
      if(drawer.open)drawer.close();
      mainShelf.append(unified.section);unified.section.open=true;
      searchWrap.insertBefore(unified.input,searchButton);
      unified.input.classList.add('standalone-main-query');resetUnifiedEntry();mainShelf.scrollTop=0;
      unified.input.focus({preventScroll:true});
    }else{
      unified.section.open=false;inputHome.after(unified.input);unified.input.classList.remove('standalone-main-query');libraries.insertBefore(unified.section,sections.recent);unified.refresh();
      searchButton.focus({preventScroll:true});
    }
  }
  function openWorkspace(key,trigger,initialPurpose='backup'){
    if(key==='search'){if(mainActive)setMainShelf(false);resetUnifiedEntry();}
    returnFocus=trigger||document.getElementById('library-toolbar-menu-btn');
    if(!drawer.open)drawer.showModal();
    const labels={sources:'연결 서재 및 저장 공간',search:'전체 서재 검색',recent:'최근 독서 및 이어 읽기',backup:'백업 및 기기 동기화',jobs:'작업 관리'};
    labelText(title,labels[key]||'서재 메뉴');
    if(key==='jobs'){backup.open=true;choose('jobs');jobs.scrollIntoView({block:'nearest'});jobOpen.hidden?dismissWorkspace.focus():jobOpen.focus();return;}
    const selected=sections[key];
    for(const section of Object.values(sections))if(section&&!(mainActive&&section===unified.section))section.open=section===selected;
    if(selected){if(key==='backup')choose(initialPurpose,'local');selected.scrollIntoView({block:'nearest'});(key==='search'?selected.querySelector('input[type=search]'):selected.querySelector('summary'))?.focus({preventScroll:true});}
    else dismissWorkspace.focus({preventScroll:true});
  }
  drawer.addEventListener('close',()=>{if(drawer.open)return;for(const section of Object.values(sections))if(section&&!(mainActive&&section===unified.section))section.open=false;if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});returnFocus=null;});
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
  if(searchWrap&&nativeList&&nativeSearch){searchButton=button('전체 서재 검색','Search all libraries',()=>setMainShelf(!mainActive));searchButton.setAttribute('aria-pressed','false');searchButton.dataset.standaloneSearchAll='true';searchButton.className='standalone-search-all';labelAttr(searchButton,'aria-label','전체 서재 검색','Search all libraries');labelAttr(searchButton,'title','전체 서재 검색','Search all libraries');const label=document.createElement('span');labelText(label,'전체 서재 검색','Search all libraries');const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');const path=document.createElementNS(icon.namespaceURI,'path');path.setAttribute('d','M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6M7 10h6m-3-3v6');icon.append(path);searchButton.replaceChildren(icon,label);searchWrap.append(searchButton);}
  const bulkBar=document.getElementById('library-bulk-selection-bar');
  const syncBulk=()=>{if(searchButton)searchButton.disabled=!mainActive&&!!bulkBar&&!bulkBar.hidden;};
  const bulkObserver=new MutationObserver(syncBulk);if(bulkBar)bulkObserver.observe(bulkBar,{attributes:true,attributeFilter:['hidden']});syncBulk();
  window.addEventListener('pagehide',event=>{if(!event.persisted)bulkObserver.disconnect();});
  app.standaloneInstallDataActions=root=>{
    const grid=root?.querySelector('#data-panel .data-adv-grid');if(!grid||grid.querySelector('[data-standalone-settings-backup]'))return;
    const card=(key,ko)=>{const section=document.createElement('section');section.className='data-adv-card standalone-settings-card';section.dataset.standaloneSettingsCard=key;const heading=document.createElement('h3');heading.className='data-adv-card-title';labelText(heading,ko);const actions=document.createElement('div');actions.className='data-adv-actions data-adv-actions--stack';section.append(heading,actions);return {section,actions};};
    const entry=(target,key,ko,run)=>{const b=button(ko,undefined,()=>run(b));b.className='setting-action-btn setting-action-btn--full';b.dataset[key]='true';target.append(b);return b;};
    const storage=card('storage','연결 서재 및 저장 공간');
    entry(storage.actions,'standaloneSettingsStorage','저장 공간 관리',b=>app.standaloneOpenStorage?.(b));
    entry(storage.actions,'standaloneSettingsSources','연결 서재 및 저장 공간',b=>openWorkspace('sources',b));
    const backupCard=card('backup','백업 및 기기 동기화');
    entry(backupCard.actions,'standaloneSettingsBackup','백업',b=>openWorkspace('backup',b,'backup'));
    entry(backupCard.actions,'standaloneSettingsRestore','복원',b=>openWorkspace('backup',b,'restore'));
    entry(backupCard.actions,'standaloneSettingsSync','기기 동기화',b=>openWorkspace('backup',b,'sync'));
    const status=document.createElement('p');status.className='data-adv-note';status.dataset.standaloneSettingsStatus='true';status.setAttribute('role','status');status.textContent=offline.textContent;storage.section.append(status);
    grid.prepend(storage.section,backupCard.section);
  };
  app.standaloneInstallDataActions(app.els?.settingsPanel);
  document.addEventListener('munloom:library-menu-actions',menuActions);
  window.addEventListener('pagehide',event=>{if(!event.persisted)document.removeEventListener('munloom:library-menu-actions',menuActions);});
}
