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
  // Keep the management UI out of the shelf-header status row. A single
  // native disclosure stays available in card, tree and explorer views.
  const drawer=document.createElement('details');drawer.className='standalone-drawer';drawer.dataset.standaloneDrawer='true';
  const toggle=document.createElement('summary');toggle.className='standalone-drawer-toggle';
  const hint=document.createElement('span');hint.className='standalone-drawer-job';hint.hidden=true;
  const panel=document.createElement('section');panel.className='standalone-tools';
  const title=document.createElement('strong');title.textContent='Munloom Standalone';
  const status=document.createElement('span');status.setAttribute('role','status');labelText(status,'가져온 파일은 이 기기에 저장됩니다.','Imported files stay on this device.');
  const offline=document.createElement('span');offline.className='standalone-drawer-offline';offline.setAttribute('role','status');const offlineState=document.createElement('span'),updateState=document.createElement('span');offline.append(offlineState,updateState);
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
  function renderJob(){const {job,sync,last}=jobState;hint.hidden=!job&&!sync&&!last;if(job){if(job.signal?.aborted)labelText(hint,'작업 취소 중…','Cancelling job…');else labelText(hint,'처리 중…','Working…');}else if(sync)labelText(hint,'동기화 대기 중','Waiting for sync');else if(last)labelText(hint,'작업 관리','Job management');jobs.hidden=!job&&!sync&&!last&&!(backup.open&&purpose==='jobs');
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
  toggle.append(title,offline,hint);panel.append(quick,status,libraries,jobs,backup);
  drawer.append(toggle,panel);header.append(drawer);
}
