import {mountAppShell} from '../core/app-shell.mjs';
import {boot} from '../main.mjs';
import {installLocalLibraryTools} from './library-tools.mjs';
async function start(){
 document.body.dataset.localReader='true';
 try{
  await mountAppShell('library');document.getElementById('library-panel-title').textContent='로컬 서재';
  const app=await boot({profile:'library',local:true});
  await installLocalLibraryTools(app);
  document.documentElement.dataset.appReady='true';document.documentElement.removeAttribute('aria-busy');
  window.__TXT_READER_ENTRY_READY__?.();
 }catch(error){
  try{(await import('../core/boot-recovery.mjs')).cleanupFailedBoot(window.TxtReaderRebuild);}catch{}window.__TXT_READER_REBUILD_BOOT_OK__=false;
  window.__TXT_READER_REBUILD_BOOT_ERROR__=error.stack||error.message;document.documentElement.removeAttribute('aria-busy');
  if(typeof window.__TXT_READER_ENTRY_FAILED__==='function')window.__TXT_READER_ENTRY_FAILED__(error);
  else{document.getElementById('boot-skeleton')?.remove();const panel=document.createElement('main'),message=document.createElement('p'),retry=document.createElement('button');message.textContent=error.message;retry.textContent='다시 시도';retry.onclick=()=>location.reload();panel.append(message,retry);document.body.append(panel);}
  console.error(error);
 }
}
start();
