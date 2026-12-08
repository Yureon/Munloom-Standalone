import {syncLibraryShelfChromeRuntime} from './scripts/rebuild/features/library-shelf-runtime.mjs';
import {watchBackupJobs,dismissBackupJob} from './backup-jobs.mjs';
import {button,managementDialog} from './source-ui.mjs';
import {deferTools} from './shelf-tools.mjs';
import {installRemoteLibrary} from './remote-library-ui.mjs';
import {installUnifiedSearch,installRecentRemote} from './unified-search.mjs';
import {installSourceUi,tr,labelText,labelAttr} from './source-ui.mjs';
import {installFolderBrowser} from './folder-browser.mjs';
import {mountShelfEntry} from './shelf-entry.mjs';
// Move exactly one live registration block, not clones of file pickers.
export function attachRegistrationBlock(group,controls,home){
 group.hidden=!controls.querySelector('button');group.append(controls);
 return ()=>{if(controls.parentElement===group)home.after(controls);};
}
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
  const title=document.createElement('h2');managementDialog(drawer,title,'standalone-workspace-title');labelText(title,'서재 메뉴');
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
  const importExtras=document.createElement('section');importExtras.className='standalone-import-extras';
  importExtras.dataset.standaloneImportActions='true';
  const importGroup=(ko,en)=>{const group=document.createElement('section');group.className='local-import-section standalone-import-group';const h=document.createElement('h3');labelText(h,ko,en);group.append(h);return group;};
  const registration=importGroup('연결 서재 및 저장 공간','Connected library & storage');registration.dataset.standaloneImportRegistration='true';
  const temporary=importGroup('임시 읽기','Temporary read'),browse=importGroup('탐색','Browse'),cloud=importGroup('원격 서재 탐색','Browse remote library');const cloudActions=document.createElement('div');cloudActions.className='local-import-actions standalone-provider-list';cloud.append(cloudActions);
  const temporaryActions=document.createElement('div'),browseActions=document.createElement('div');temporaryActions.className=browseActions.className='local-import-actions';temporary.append(temporaryActions);browse.append(browseActions);quick.append(temporary,browse);
  const directNote=document.createElement('p');labelText(directNote,'TXT 최대 32 MiB, EPUB·CBZ·지원 ZIP 최대 128 MiB. 대형 파일은 일반 가져오기를 사용하세요. 통합 백업에서 원본을 보존할 수 있습니다.','Direct TXT up to 32 MiB; EPUB, CBZ and supported ZIP up to 128 MiB. Use ordinary import for larger files. Portable backup can include originals.');
  importExtras.append(registration,quick,cloud,directNote,status);quickHome.append(importExtras);document.body.append(quickHome);
  app.standaloneAttachImportActions=(importPanel,heading)=>{
    labelText(heading,'파일·폴더 가져오기','Import files & folders');
    importPanel.querySelector('.local-import-drop')?.append(importNote);
    const drop=importPanel.querySelector('.local-import-drop');
    const ordinaryHeading=document.createElement('h3');labelText(ordinaryHeading,'로컬 파일');drop?.prepend(ordinaryHeading);
    const encoding=importPanel.querySelector('.local-import-field');const advanced=document.createElement('details');advanced.className='standalone-import-advanced local-import-section';const advancedTitle=document.createElement('summary');labelText(advancedTitle,'고급 설정');advanced.append(advancedTitle);if(encoding){encoding.before(advanced);advanced.append(encoding);}
    status.textContent='';if(app.standaloneSourceRegistrationBusy?.())labelText(status,'처리 중…','Working…');
    const releaseRegistration=attachRegistrationBlock(registration,registrationActions,registrationHome);importPanel.append(importExtras);
    // Only the three ordinary entry points are shown at first. Move the live
    // picker (not a clone) into the drop-zone row; retain advanced operations.
    const dropActions=drop?.querySelector('.local-import-actions'),quickRead=drop?.querySelector('#standalone-quick-read-btn');
    const temporaryNodes=Array.from(temporaryActions.childNodes);
    if(!encoding)drop?.after(advanced);
    if(dropActions)dropActions.append(...temporaryNodes);
    if(quickRead)advanced.append(quickRead);
    advanced.append(registration,browse,directNote);quick.hidden=!!dropActions;

    // These are views of the existing controls, not duplicate connection forms.
    const sourceTabs=document.createElement('div');sourceTabs.className='library-scope-tabs standalone-import-source-tabs';sourceTabs.dataset.standaloneSourceTabs='true';sourceTabs.setAttribute('role','group');labelAttr(sourceTabs,'aria-label','검색 대상');
    const deviceGroups=[drop,advanced,quick].filter(Boolean);const sourceView=(value)=>{for(const node of deviceGroups)node.classList.toggle('standalone-import-source-hidden',value==='remote');cloud.classList.toggle('standalone-import-source-hidden',value==='device');for(const tab of sourceTabs.children){const active=tab.dataset.importSource===value;tab.classList.toggle('active',active);tab.setAttribute('aria-pressed',String(active));}};
    for(const [value,label] of [['device','로컬 파일'],['remote','원격 서재 탐색']]){const tab=button(label,undefined,()=>sourceView(value));tab.className='library-scope-tab';tab.dataset.importSource=value;sourceTabs.append(tab);}if(drop)drop.before(sourceTabs);else importPanel.prepend(sourceTabs);sourceView('device');
    return ()=>{sourceView('all');sourceTabs.remove();if(encoding&&advanced.parentElement)advanced.before(encoding);if(quickRead&&dropActions)dropActions.append(quickRead);temporaryActions.append(...temporaryNodes);quick.append(browse);quick.hidden=false;importExtras.prepend(registration,quick);importExtras.insertBefore(directNote,status);advanced.remove();ordinaryHeading.remove();importNote.remove();if(importExtras.parentElement===importPanel){releaseRegistration();quickHome.append(importExtras);for(const b of importExtras.querySelectorAll('button'))b.disabled=false;for(const b of registrationActions.querySelectorAll('button'))b.disabled=!!app.standaloneSourceRegistrationBusy?.();}};
  };
  const libraries=document.createElement('div');libraries.className='standalone-tool-group';const {registrationActions}=installSourceUi(libraries,app,{quickActions:temporaryActions,quickStatus:status});const registrationHome=document.createComment('source registration home');registrationActions.before(registrationHome);installFolderBrowser(browseActions,app,{status});browse.hidden=!browseActions.querySelector('button');installRemoteLibrary(cloudActions,app);for(const [kind,name] of [['google','Google Drive'],['onedrive','OneDrive'],['dropbox','Dropbox'],['box','Box (Beta)'],['dav-basic','WebDAV'],['s3','S3 / R2 / MinIO']]){const entry=document.createElement('button');entry.type='button';entry.textContent=name;entry.dataset.standaloneImportProvider=kind;entry.onclick=()=>app.standaloneBrowseRemote(entry,kind);cloudActions.append(entry);}const unified=installUnifiedSearch(libraries,app);installRecentRemote(libraries,app);libraries.addEventListener('click',event=>{if(event.target.closest('[data-standalone-recent-shelf]')&&drawer.open)drawer.close();});
  const adult=document.getElementById('library-adult-toggle');let adultValue=adult?.getAttribute('aria-checked');
  const adultObserver=new MutationObserver(()=>{const next=adult?.getAttribute('aria-checked');if(next===adultValue)return;adultValue=next;window.dispatchEvent(new Event('munloom-adult-display-change'));});if(adult)adultObserver.observe(adult,{attributes:true,attributeFilter:['aria-checked']});
  window.addEventListener('pagehide',event=>{if(!event.persisted)adultObserver.disconnect();});
  const backup=document.createElement('details');backup.className='standalone-tool-group standalone-backup-group';backup.dataset.standaloneBackup='idle';const heading=document.createElement('summary');labelText(heading,'백업 및 기기 동기화','Backups & device sync');
  const backupStatus=document.createElement('p');backupStatus.setAttribute('role','status');backupStatus.hidden=true;backup.append(heading,backupStatus);
  const navigation=document.createElement('div');navigation.className='standalone-backup-nav local-import-nav';navigation.setAttribute('role','group');labelAttr(navigation,'aria-label','백업 및 기기 동기화','Backups & device sync');
  const purposeButtons=new Map();let purpose='backup',destination='local',groups=[];
  const destinations=document.createElement('div');destinations.className='standalone-backup-destinations local-import-nav';destinations.setAttribute('role','group');labelAttr(destinations,'aria-label','백업 및 기기 동기화','Backups & device sync');
  const destinationButtons=new Map();
  for(const [key,ko,en] of [['local','로컬 백업','Local backups'],['remote','원격 백업','Remote backups']]){const b=button(ko,en,()=>choose(purpose,key));b.dataset.backupDestination=key;destinationButtons.set(key,b);destinations.append(b);}
  const help=document.createElement('p');help.className='standalone-backup-help';
  const ordinary=button('일반 서재 백업 및 복원','Ordinary library backup & restore',()=>app.standaloneOpenLocalBackup?.(ordinary));ordinary.dataset.standaloneOrdinaryBackup='true';
  const jobs=document.createElement('section');jobs.className='standalone-job-monitor local-import-section';jobs.dataset.standaloneJobs='true';jobs.hidden=true;
  const jobTitle=document.createElement('strong');labelText(jobTitle,'작업 관리','Job management');
  const jobName=document.createElement('span');jobName.setAttribute('role','status');
  const jobProgress=document.createElement('progress');jobProgress.hidden=true;labelAttr(jobProgress,'aria-label','백업 진행률','Backup progress');
  const jobCancel=button('현재 작업 취소','Cancel current job',()=>{const job=jobState.job;if(job&&!job.signal?.aborted)job.cancel?.();renderJob();});
  const jobOpen=button('작업 화면 열기','Open job controls',()=>{const entry=jobState.job||jobState.sync||jobState.last,owner=entry?.owner;if(!owner)return;showWorkspaceSection('backup');labelText(title,'백업 및 기기 동기화','Backups & device sync');const group=owner.closest('.standalone-backup-subgroup')?.dataset.backupGroup;choose(group==='sync'?'sync':entry.purpose==='restore'?'restore':'backup',group==='remote'?'remote':'local');owner.open=true;owner.querySelector('summary')?.focus();});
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
    const devices=group('기기 동기화','Device sync','sync');sync.installPortableSync(devices,app,{lightweight:true});cloud.installCloudBackup(devices,app,{reading:true});sync.installPortableSync(devices,app,{lightweight:true,dropbox:true});sync.installPortableSync(devices,app,{profiles:true});sync.installPortableSync(devices,app);sync.installPortableSync(devices,app,{metadata:true});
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
  const sections={sources:libraries.querySelector('.standalone-source-panel'),recent:libraries.querySelector('[data-standalone-recent]'),backup};
  let returnFocus=null;
  const nativeList=document.getElementById('novel-list'),searchWrap=document.querySelector('.library-search-wrap'),nativeSearch=searchWrap?.querySelector('#search');
  const pins=document.createElement('div');pins.className='standalone-smart-pins';pins.dataset.standaloneSmartPins='true';pins.hidden=true;pins.setAttribute('role','group');labelAttr(pins,'aria-label','스마트 서재');header.append(pins);app.standaloneSmartPinHost=pins;
  mountShelfEntry({initialSource:'all',app,unified,nativeList,searchWrap,nativeSearch,header,bulkBar:document.getElementById('library-bulk-selection-bar'),closeWorkspace:()=>{if(drawer.open){returnFocus=null;drawer.close();}},syncChrome:syncLibraryShelfChromeRuntime});
  function showWorkspaceSection(key){
    const selected=sections[key==='jobs'?'backup':key];
    // Keep existing mounted controls and operation ownership, but do not show
    // unrelated collapsed tool cards above the selected task.
    libraries.hidden=selected===backup;
    for(const section of Object.values(sections))if(section){section.hidden=section!==selected;section.open=section===selected;}
    return selected;
  }
  function openWorkspace(key,trigger,initialPurpose='backup'){
    returnFocus=trigger||document.getElementById('library-toolbar-menu-btn');
    if(!drawer.open)drawer.showModal();
    const labels={sources:'연결 서재 및 저장 공간',recent:'최근 독서 및 이어 읽기',backup:'백업 및 기기 동기화',jobs:'작업 관리'};
    labelText(title,labels[key]||'서재 메뉴');
    const selected=showWorkspaceSection(key);
    if(key==='jobs'){choose('jobs');jobs.scrollIntoView({block:'nearest'});jobOpen.hidden?dismissWorkspace.focus():jobOpen.focus();return;}
    if(selected){if(key==='backup')choose(initialPurpose,'local');selected.scrollIntoView({block:'nearest'});selected.querySelector('summary')?.focus({preventScroll:true});}
    else dismissWorkspace.focus({preventScroll:true});
  }
  app.standaloneOpenSources=trigger=>openWorkspace('sources',trigger);
  // Resolve the external file/permission before closing this workspace. A
  // successful handoff opens one new surface, not a second stacked dialog.
  app.standaloneLeaveSourceWorkspace=()=>{
    if(!drawer.open||!sections.sources?.open||sections.sources.hidden)return undefined;
    const trigger=returnFocus?.isConnected?returnFocus:document.getElementById('library-toolbar-menu-btn');returnFocus=null;
    drawer.close();sections.sources.open=false;trigger?.focus({preventScroll:true});return trigger;
  };
  drawer.addEventListener('close',()=>{if(drawer.open)return;for(const section of Object.values(sections))if(section)section.open=false;if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});returnFocus=null;});
  function menuActions(event){
    const {list,close,trigger}=event.detail;
    const add=(key,ko,en,action)=>{const entry=button(ko,en,()=>{close();action();});entry.className='control-toolbar-menu-item';entry.dataset.standaloneMenu=key;list.append(entry);};
    add('temporary','임시 파일 읽기 (저장 안 함)','Temporary file (no file saved)',()=>{app.standaloneImportFiles(undefined,trigger);quick.querySelector('[data-standalone-temporary]').click();});
    const folder=quick.querySelector('[data-standalone-folder]');if(folder)add('folder','폴더 탐색','Browse folder',()=>{app.standaloneImportFiles(undefined,trigger);folder.click();});
    add('remote','원격 서재 탐색','Browse remote library',()=>app.standaloneBrowseRemote(trigger));
    add('sources','연결 서재 및 저장 공간','Connected library & storage',()=>openWorkspace('sources',trigger));
    add('recent','최근 독서 및 이어 읽기','Recent reading & resume',()=>openWorkspace('recent',trigger));
    add('backup','백업 및 기기 동기화','Backups & device sync',()=>openWorkspace('backup',trigger));
    add('jobs','작업 관리','Job management',()=>openWorkspace('jobs',trigger));
    add('search-source','검색 대상','Search source',()=>app.standaloneOpenUnifiedFilters?.(trigger));
    if(app.standaloneUnifiedViewMode?.()){add('selection','선택',undefined,()=>app.standaloneToggleUnifiedSelection?.());add('trash','휴지통 열기',undefined,()=>app.standaloneOpenUnifiedTrash?.());add('remember','검색 결과 다시 열기',undefined,()=>app.standaloneToggleRememberShelf?.());list.lastElementChild.setAttribute('aria-pressed',String(app.standaloneRemembersShelf?.()===true));}
    menuStatus=document.createElement('p');menuStatus.className='standalone-menu-status';menuStatus.setAttribute('role','status');menuStatus.textContent=offline.textContent;list.append(menuStatus);
  }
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
