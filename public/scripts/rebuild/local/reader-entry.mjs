import {mountAppShell} from '../core/app-shell.mjs';
import {boot} from '../main.mjs';
import {buildLocalReaderLibraryUrl} from '../features/library-navigation-context.mjs';
async function startLocalReader(){
document.body.dataset.localReader='true';
try{
 await mountAppShell('site');
 const app=await boot({profile:'site',local:true});
 document.documentElement.dataset.appReady='true';document.documentElement.removeAttribute('aria-busy');window.__TXT_READER_ENTRY_READY__?.();
 if(!app.state.current){const back=document.createElement('a');back.href=buildLocalReaderLibraryUrl();back.textContent='서재로 돌아가기';app.els.content?.append(back);}
}catch(error){window.__TXT_READER_REBUILD_BOOT_ERROR__=error.message;document.documentElement.removeAttribute('aria-busy');if(typeof window.__TXT_READER_ENTRY_FAILED__==='function')window.__TXT_READER_ENTRY_FAILED__(error);else{document.getElementById('boot-skeleton')?.remove();const main=document.createElement('main'),text=document.createElement('p'),back=document.createElement('a');text.textContent=error.message;back.href=buildLocalReaderLibraryUrl();back.textContent='서재로 돌아가기';main.append(text,back);document.body.append(main);}}
}
startLocalReader();
