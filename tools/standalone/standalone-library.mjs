import {installRemoteLibrary} from './remote-library-ui.mjs';
import {installCloudBackup} from './cloud-ui.mjs';
import {installUnifiedSearch} from './unified-search.mjs';
import {installSplitBackup} from './split-backup.mjs';
import {installPortableSync} from './portable-sync.mjs';
import {installPortableBackup} from './portable-backup.mjs';
import {installSourceUi,tr} from './source-ui.mjs';
import {installRemoteBackup} from './remote-backup.mjs';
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
  const status=document.createElement('span');status.setAttribute('role','status');status.textContent=tr('파일은 이 기기에만 저장됩니다.','Files stay on this device.');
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
  const quick=document.createElement('div');quick.className='standalone-quick-actions';quick.append(button,input);installFolderBrowser(quick,app);installRemoteLibrary(quick,app);
  const libraries=document.createElement('div');libraries.className='standalone-tool-group';installSourceUi(libraries,app);installUnifiedSearch(libraries,app);
  const backup=document.createElement('details');backup.className='standalone-tool-group standalone-backup-group';const heading=document.createElement('summary');heading.textContent=tr('백업 및 기기 동기화','Backups & device sync');backup.append(heading);installPortableBackup(backup,app);installSplitBackup(backup,app);installRemoteBackup(backup);installCloudBackup(backup,app);installPortableSync(backup,app);installPortableSync(backup,app,{lightweight:true});installPortableSync(backup,app,{profiles:true});
  panel.append(title,offline,quick,status,libraries,backup);anchor.after(panel);
}
