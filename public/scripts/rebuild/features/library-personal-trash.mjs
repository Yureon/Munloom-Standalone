import { createEl } from '../core/utils.mjs';
import { activateModalFocus } from './ui/modal-focus-manager.mjs';
import { showConfirmDialog } from './ui/dialog-prompts.mjs';
import { toast } from './ui.mjs';
import { getUiLocale } from '../core/ui-locale.mjs';

const endpoint='/api/library/personal-trash';
const note='본인 서재에서만 숨깁니다. 실제 파일과 다른 사용자의 서재는 유지됩니다.';
export async function hidePersonalWorks(app, body) {
  if (!await showConfirmDialog({title:'내 휴지통으로 이동',message:note,confirmLabel:'내 휴지통으로 이동'})) return false;
  try {
    await app.api.post(endpoint+'/hide',body);
    const excluded=body.novelIds || (app.state.libraryShelfItems || []).map(item=>String(item.id)).filter(id=>!(body.excludeNovelIds || []).includes(id));
    try{await app.library?.load?.({preserveScroll:true,preserveLoadedWindow:true,preserveExcludeNovelIds:excluded,scrollAnchor:app.library?.captureScrollAnchor?.(),source:'personal-trash-updated',followActive:false});}
    catch(error){toast(app,'warn','휴지통','작업은 완료됐지만 목록 갱신에 실패했습니다.');return true;}
    toast(app,'success','내 휴지통으로 이동',note);
    return true;
  } catch(error) { toast(app,'error','휴지통',error.message); return false; }
}

export async function openPersonalTrash(app) {
  if (document.querySelector('[data-personal-trash-dialog]')) return;
  const returnFocus=document.activeElement;
  const overlay=createEl('div',{class:'library-trash-overlay','data-personal-trash-dialog':'true'});
  const panel=createEl('section',{class:'library-trash-dialog library-personal-trash-dialog',role:'dialog','aria-modal':'true','aria-labelledby':'personal-trash-title','aria-describedby':'personal-trash-description',tabindex:'-1'});
  const count=createEl('span',{class:'library-trash-count',text:'0'});
  const title=createEl('h2',{id:'personal-trash-title'},[createEl('span',{text:'내 휴지통'}),count]);
  const description=createEl('p',{id:'personal-trash-description',text:note});
  const icon=createEl('span',{class:'library-trash-symbol','aria-hidden':'true'});
  icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></svg>';
  const closeButton=createEl('button',{class:'library-trash-close',type:'button','aria-label':'휴지통 닫기',title:'닫기',text:'✕'});
  const header=createEl('header',{class:'library-trash-header'},[icon,createEl('div',{class:'library-trash-heading'},[title,description]),closeButton]);
  const search=createEl('input',{type:'search',placeholder:'검색','aria-label':'검색',autocomplete:'off'});
  const filters=createEl('div',{class:'library-trash-filters library-trash-filters--personal'},[search]);
  const list=createEl('div',{class:'library-trash-list',role:'list'});
  const status=createEl('p',{class:'library-trash-status',role:'status','aria-live':'polite'});
  const more=createEl('button',{type:'button',class:'library-trash-load-more',text:'더 보기',hidden:true});
  const refresh=createEl('button',{type:'button',text:'새로고침'});
  const done=createEl('button',{type:'button',class:'library-trash-done',text:'닫기'});
  const footer=createEl('footer',{class:'library-trash-actions'},[refresh,done]);
  const content=createEl('div',{class:'library-trash-content'},[filters,status,list,more]);
  panel.append(header,content,footer);overlay.append(panel);document.body.append(overlay);
  let deactivate=()=>{},controller=null,closed=false,timer=0,next=null,generation=0;
  function close(){if(closed)return;closed=true;clearTimeout(timer);controller?.abort();deactivate();overlay.remove();document.removeEventListener('txt-reader:user-access-updated',accessChanged);}
  deactivate=activateModalFocus({overlay,dialog:panel,initialFocus:closeButton,returnFocus,onRequestClose:close});
  done.addEventListener('click',close);closeButton.addEventListener('click',close);refresh.addEventListener('click',()=>void load());overlay.addEventListener('click',event=>{if(event.target===overlay)close();});
  function accessChanged(){const access=app.state.userAccessSnapshot?.libraryAccess;if(app.state.userAccessSnapshot?.personalTrashAccessAllowed===false||!access||access.mode==='none'||access.mode==='folders'&&!access.folders?.length)close();}
  document.addEventListener('txt-reader:user-access-updated',accessChanged);
  async function load(append=false,resetScroll=false){
    const scrollTop=resetScroll?0:content.scrollTop;
    const current=++generation;controller?.abort();controller=new AbortController();more.disabled=refresh.disabled=true;content.setAttribute('aria-busy','true');status.textContent='';
    try{
      const query=new URLSearchParams({offset:String(append?next||0:0),limit:'80',query:search.value});
      const payload=await app.api.get(endpoint+'?'+query,{signal:controller.signal});
      if(closed||current!==generation)return;
      next=payload.nextOffset;more.hidden=next===null;
      if(!append)list.replaceChildren();
      count.textContent=Number(payload.total||0).toLocaleString(getUiLocale());
      if(!payload.items.length&&!append)list.append(createEl('div',{class:'library-trash-empty',text:'휴지통이 비어 있습니다.'}));
      for(const item of payload.items){
        const row=createEl('article',{class:'library-trash-item',role:'listitem'});
        const name=createEl('div',{class:'library-trash-item-main'},[createEl('strong',{class:'library-trash-item-title','data-user-content':'',text:item.title}),createEl('div',{class:'library-trash-item-path-value','data-user-content':'',text:item.categoryPath})]);
        const restore=createEl('button',{type:'button',class:'library-trash-restore',text:'복원'});
        row.append(name,createEl('div',{class:'library-trash-item-buttons'},[restore]));list.append(row);
        restore.addEventListener('click',async()=>{
          restore.disabled=true;
          try{await app.api.post(endpoint+'/restore',{ids:[item.id]});if(!closed)await load();await app.library?.load?.({preserveScroll:true,preserveLoadedWindow:true,scrollAnchor:app.library?.captureScrollAnchor?.(),source:'personal-trash-restored',followActive:false});}
          catch(error){if(!closed){toast(app,'error','복원 실패',error.message);restore.disabled=false;}}
        });
      }
      if(!append)content.scrollTop=scrollTop;
    }catch(error){if(!closed&&current===generation&&error.name!=='AbortError')status.textContent=error.message;}
    finally{if(!closed&&current===generation){more.disabled=refresh.disabled=false;content.removeAttribute('aria-busy');}}
  }
  search.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>void load(false,true),260);});
  more.addEventListener('click',()=>void load(true));
  await load();
}
