import {markImportOrigin} from './shelf-origin.mjs';
import {registerFolder,registerLinked,isDirectSource} from './source-store.mjs';
import {tr,button as action,labelText,managementDialog,managementHeader} from './source-ui.mjs';
import {isLocalReadingSource} from './scripts/rebuild/shared/document-source-types.mjs';
// Read-only, bounded on-demand traversal. Explicitly saved directory/file
// handles live in the standalone source catalog.
export function installFolderBrowser(panel, app,{status:pickerStatus}={}){
  if(typeof globalThis.showDirectoryPicker!=='function')return;
  const button=document.createElement('button');button.type='button';button.dataset.standaloneFolder='true';labelText(button,'폴더 탐색','Browse folder');panel.append(button);
  let picking=false;
  button.onclick=async()=>{
    if(picking)return;const release=app.standaloneBeginSourceOperation?app.standaloneBeginSourceOperation():()=>{};if(!release)return;picking=true;button.disabled=true;
    try{
      const root=await globalThis.showDirectoryPicker({mode:'read'});
      open(root);
    }catch(error){if(error.name!=='AbortError'){const status=pickerStatus||panel.querySelector('[role=status]');if(status)status.textContent=String(error.message||error);}}
    finally{picking=false;button.disabled=false;release();}
  };
  app.standaloneBrowseFolder=open;
  function open(root){
    const previous=document.activeElement;
    const dialog=document.createElement('dialog');dialog.className='standalone-folder-dialog';
    const title=document.createElement('h2');labelText(title,'폴더 탐색','Browse folder');managementDialog(dialog,title,'standalone-folder-title');
    const note=document.createElement('p');labelText(note,'읽기 전용입니다. 지원 파일은 임시 읽기 또는 원본 연결이 가능하며 일반 가져오기는 복사합니다.','Read only. Supported files allow temporary reading or saved links; normal import copies files.');
    const remember=action('폴더 연결 저장','Remember folder',async()=>{try{await registerFolder(root);remember.disabled=true;await app.standaloneRefreshSources?.();}catch(e){status.textContent=String(e.message||e);}});
    const breadcrumb=document.createElement('p');breadcrumb.setAttribute('data-user-content','');
    const back=document.createElement('button');back.type='button';labelText(back,'상위 폴더','Parent folder');
    const more=document.createElement('button');more.type='button';labelText(more,'더 보기','More');
    const close=document.createElement('button');close.type='button';labelText(close,'닫기','Close');
    const status=document.createElement('p');status.setAttribute('role','status');
    const list=document.createElement('div');list.className='standalone-folder-list';
    let stack=[root],iterator=null,epoch=0,busy=false,closed=false,done=false;
    const closeDialog=()=>{if(dialog.open)dialog.close();};
    close.onclick=closeDialog;
    dialog.addEventListener('close',()=>{closed=true;epoch++;void iterator?.return?.().catch(()=>{});dialog.remove();if(previous?.isConnected&&previous.getClientRects().length)previous.focus({preventScroll:true});else if(button.isConnected&&button.getClientRects().length)button.focus({preventScroll:true});},{once:true});
    function state(){back.disabled=busy||stack.length<2;more.disabled=busy||done;}
    async function load(reset=false){
      if(closed||busy)return;
      const token=++epoch;busy=true;state();
      try{
        if(reset){await iterator?.return?.();list.replaceChildren();iterator=stack.at(-1).values();done=false;breadcrumb.textContent=stack.map(h=>h.name).join(' / ');}
        let shown=0,visited=0;
        // At most 200 directory entries per click; ignored non-reading files count against this bound.
        while(visited<200&&shown<80&&!closed&&token===epoch){
          const row=await iterator.next();if(closed||token!==epoch)return;
          if(row.done){done=true;break;}
          visited++;const handle=row.value;
          if(handle.kind!=='directory'&&(handle.kind!=='file'||!isLocalReadingSource(handle.name)))continue;
          shown++;const item=document.createElement('button');item.type='button';item.textContent=(handle.kind==='directory'?'📁 ':'📄 ')+handle.name;item.setAttribute('data-user-content','');
          item.onclick=async()=>{
            if(closed||busy)return;
            if(handle.kind==='directory'){stack.push(handle);await load(true);return;}
            busy=true;state();
            try{const file=await handle.getFile();if(closed)return;closeDialog();app.standaloneImportFiles?.([markImportOrigin(file,'local-folder')]);}
            catch(error){if(!closed)status.textContent=String(error.message||error);}
            finally{busy=false;if(!closed)state();}
          };
          if(handle.kind==='file'&&isDirectSource(handle.name)){
            const row=document.createElement('div');row.className='standalone-source-row';row.append(item);
            const quick=action('임시 읽기','Temporary read',async()=>{if(closed||busy)return;busy=true;try{const file=await handle.getFile();closeDialog();app.standaloneOpenTemporary(file);}catch(e){status.textContent=String(e.message||e);}finally{busy=false;}});
            const link=action('연결 저장','Save link',async()=>{if(closed||busy)return;busy=true;try{await registerLinked(handle);link.disabled=true;await app.standaloneRefreshSources?.();labelText(status,'연결 저장 완료','Connection saved');}catch(e){status.textContent=String(e.message||e);}finally{busy=false;}});
            row.append(quick,link);list.append(row);
          }else list.append(item);
        }
        status.textContent=done?tr('폴더 끝','End of folder'):tr('더 보기를 눌러 다음 항목을 확인할 수 있습니다.','Choose More to load the next entries.');
      }catch(error){if(!closed)status.textContent=String(error.message||error);done=true;}
      finally{busy=false;if(!closed)state();}
    }
    back.onclick=()=>{if(!busy&&stack.length>1){stack.pop();void load(true);}};more.onclick=()=>void load();
    const nav=document.createElement('div');nav.className='local-import-actions standalone-folder-nav';nav.append(back,remember);dialog.append(managementHeader(title,close),note,breadcrumb,nav,list,more,status);document.body.append(dialog);dialog.showModal();void load(true);
  }
}
