import {createEl} from '../core/utils.mjs';
import {activateModalFocus} from './ui/modal-focus-manager.mjs';
import {showConfirmDialog} from './ui/dialog-prompts.mjs';

// Fetch only when opened/searched. Closing the dialog aborts the active GET.
export async function openMetadataRelink({api,novelId,trigger,onLinked}={}) {
  const el=(tag,attrs={},children=[])=>createEl(tag,attrs,children);
  const overlay=el('div',{class:'ui-dialog-overlay'}),panel=el('div',{class:'ui-dialog-panel',tabindex:'-1'});
  const title=el('h2',{class:'ui-dialog-title',id:'metadata-relink-title',text:'기존 메타데이터 연결'});
  const help=el('p',{class:'metadata-detail-help',text:'파일 연결이 끊긴 적용 기록을 선택하세요. 제목만 같은 기록은 자동으로 연결하지 않습니다.'});
  const form=el('form'),input=el('input',{class:'ui-dialog-input',type:'search','aria-label':'검색',placeholder:'검색'}),search=el('button',{class:'ui-dialog-btn secondary',type:'submit',text:'검색'});
  form.style.cssText='display:flex;gap:.5rem;flex-wrap:wrap';input.style.cssText='flex:1;min-width:0';form.append(input,search);
  const status=el('p',{role:'status'}),list=el('div'),actions=el('div',{class:'ui-dialog-actions'}),previous=el('button',{class:'ui-dialog-btn secondary',type:'button',text:'이전'}),next=el('button',{class:'ui-dialog-btn secondary',type:'button',text:'다음'}),close=el('button',{class:'ui-dialog-btn secondary',type:'button',text:'닫기'});
  list.style.cssText='display:grid;gap:.5rem;overflow:auto;max-height:min(44dvh,24rem);min-height:3rem;overflow-wrap:anywhere';overlay.style.cssText='align-items:center;padding:1rem';panel.style.cssText='width:min(460px,100%);max-height:calc(100% - 2rem);overflow:auto;border-radius:16px';
  actions.append(previous,next,close);panel.append(title,help,form,status,list,actions);panel.setAttribute('aria-labelledby',title.id);overlay.append(panel);document.body.append(overlay);
  let closed=false,controller=null,serial=0,offset=0,nextOffset=null,busy=false,query='';
  const dispose=()=>{if(closed||busy)return;closed=true;controller?.abort();deactivate();overlay.remove();};
  const deactivate=activateModalFocus({overlay,dialog:panel,initialFocus:input,returnFocus:trigger,onRequestClose:dispose,accessibleName:'기존 메타데이터 연결'});
  close.addEventListener('click',dispose);overlay.addEventListener('click',event=>{if(event.target===overlay)dispose();});requestAnimationFrame(()=>overlay.classList.add('open'));
  function controls(){previous.disabled=busy||offset===0;next.disabled=busy||nextOffset==null;search.disabled=busy;close.disabled=busy;}
  async function load(start=0){
    controller?.abort();controller=new AbortController();const own=++serial,signal=controller.signal;offset=start;nextOffset=null;controls();list.replaceChildren();status.textContent='불러오는 중…';
    try {
      const payload=await api.orphanMetadata({query,offset,limit:20},{signal});if(closed||own!==serial||signal.aborted)return;
      nextOffset=payload.nextOffset;status.textContent=payload.items?.length?'연결할 기록을 선택하세요.':'연결할 기존 기록이 없습니다.';
      for(const item of payload.items||[]){
        const button=el('button',{class:'ui-dialog-btn secondary',type:'button'});button.style.cssText='display:grid;text-align:start;white-space:normal;max-width:100%;overflow-wrap:anywhere';
        button.append(el('strong',{'data-user-content':'',text:[item.title,item.author].filter(Boolean).join(' · ')||item.recordId}),el('small',{'data-user-content':'',text:item.previousPath||''}));
        button.addEventListener('click',async()=>{
          if(busy||closed)return;busy=true;controls();for(const b of list.querySelectorAll('button'))b.disabled=true;
          let committed=false;
          try {
            const confirmed=await showConfirmDialog({title:'기존 메타데이터 연결',message:'선택한 적용 기록을 현재 작품에 연결합니다. 표지와 선택 필드도 함께 유지합니다.',confirmLabel:'연결',returnFocus:button});if(!confirmed)return;
            const result=await api.relinkNovelMetadata(novelId,{recordId:item.recordId,bindingRevision:item.bindingRevision});committed=true;status.textContent='메타데이터를 연결했습니다.';await onLinked?.(result);busy=false;dispose();
          }catch{status.textContent=committed?'작업은 완료됐지만 목록 갱신에 실패했습니다.':'연결에 실패했습니다. 대상이나 기록이 변경되었는지 확인하고 다시 검색하세요.';}
          finally{busy=false;if(!closed){controls();for(const b of list.querySelectorAll('button'))b.disabled=false;}}
        });list.append(button);
      }
    }catch(error){if(error?.name!=='AbortError'&&!closed&&own===serial)status.textContent='목록을 불러오지 못했습니다.';}
    finally{if(!closed&&own===serial)controls();}
  }
  form.addEventListener('submit',event=>{event.preventDefault();if(busy)return;query=input.value.trim().slice(0,160);void load(0);});previous.addEventListener('click',()=>void load(Math.max(0,offset-20)));next.addEventListener('click',()=>{if(nextOffset!=null)void load(nextOffset);});
  await load(0);
  return {close:dispose};
}
