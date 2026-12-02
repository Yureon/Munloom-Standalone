// Loaded only with settings. Requests and continuations belong to their account and UI instance.
import {ADULT_CONTENT_TAG} from '../../core/adult-content.mjs';
import {getStorageScopeRevision} from '../../core/storage.mjs';
import {activateModalFocus} from './modal-focus-manager.mjs';
const editors=new WeakMap();
export function bindLibraryAdultTagControls(app,onDeferred,{isCurrent=()=>true}={}) {
  const card=document.getElementById('settings-adult-tags-card');
  if(!card||editors.has(card)||typeof app.api?.get!=='function')return;
  const input=document.getElementById('settings-adult-tags-input'),save=document.getElementById('settings-adult-tags-save'),defaults=document.getElementById('settings-adult-tags-defaults'),refresh=document.getElementById('settings-adult-tags-refresh'),status=document.getElementById('settings-adult-tags-status');
  const open=document.getElementById('settings-adult-tags-open'),close=document.getElementById('settings-adult-tags-close'),overlay=document.getElementById('settings-adult-tags-overlay'),panel=document.getElementById('settings-adult-tags-panel');
  if(![input,save,defaults,refresh,status].every(Boolean))return;
  const editor={revision:null,busy:false,dirty:false};editors.set(card,editor);
  let disposed=false,releaseFocus=null,request=null,editRevision=0;
  const active=()=>!disposed&&isCurrent();
  const capture=()=>{const state=app.state,api=app.api,scope=getStorageScopeRevision(),controller=new AbortController();return{state,api,controller,isCurrent:()=>active()&&!controller.signal.aborted&&app.state===state&&app.api===api&&scope===getStorageScopeRevision()};};
  let account=capture();
  const sync=()=>{input.disabled=defaults.disabled=editor.busy||editor.revision===null;save.disabled=editor.busy||editor.revision===null||!editor.dirty;refresh.disabled=editor.busy;};
  const closeOwned=()=>{if(!releaseFocus)return;releaseFocus();releaseFocus=null;overlay?.classList.remove('open');if(overlay){overlay.hidden=true;overlay.setAttribute('aria-hidden','true');}};
  const context=()=>{
    if(!active())return null;
    if(!account.isCurrent()){
      account.controller.abort();request?.controller.abort();request=null;closeOwned();account=capture();editRevision++;
      Object.assign(editor,{revision:null,busy:false,dirty:false});input.value='';status.textContent='';
      const summary=document.getElementById('settings-adult-tags-summary');if(summary)summary.textContent='';sync();
    }
    return account;
  };
  const accept=data=>{
    if(!Array.isArray(data?.policy?.tags)||typeof data.policy.revision!=='string')throw Error('태그 설정을 확인하지 못했습니다.');
    input.value=data.policy.tags.join('\n');editor.revision=data.policy.revision;editor.dirty=false;editRevision++;
    const summary=document.getElementById('settings-adult-tags-summary');if(summary)summary.textContent=data.policy.tags.length?`${data.policy.tags.length}개 태그 · ${data.policy.tags.slice(0,3).join(', ')}${data.policy.tags.length>3?' 외':''}`:'판별 태그가 없습니다.';
  };
  const begin=ctx=>{const task={controller:new AbortController(),isCurrent:()=>ctx.isCurrent()&&account===ctx&&request===task&&!task.controller.signal.aborted};request=task;editor.busy=true;sync();return task;};
  const finish=(task,ctx)=>{if(request!==task)return;request=null;editor.busy=false;if(ctx.isCurrent())sync();};
  const load=async(ctx=context())=>{
    if(!ctx||!ctx.isCurrent()||editor.busy)return;
    const task=begin(ctx);status.textContent='이 계정의 판별 태그를 불러오는 중…';
    try{const data=await ctx.api.get('/api/library/adult-tags',{signal:task.controller.signal});if(!task.isCurrent())return;accept(data);status.textContent=app.isLocalLibrary?'이 기기에 저장된 판별 태그입니다.':'이 계정에 저장된 판별 태그입니다.';}
    catch(error){if(task.isCurrent())status.textContent=`불러오기 실패: ${error.message||error}`;}
    finally{finish(task,ctx);}
  };
  onDeferred(input,'account-adult-tags-input','input',()=>{if(!context()||editor.busy)return;editor.dirty=true;editRevision++;sync();status.textContent=app.isLocalLibrary?'변경한 태그를 저장하면 로컬 서재에 적용됩니다.':'변경한 태그를 저장하면 이 계정에 적용됩니다.';});
  onDeferred(defaults,'account-adult-tags-defaults','click',()=>{if(!context()||editor.busy||editor.revision===null)return;input.value=ADULT_CONTENT_TAG;editor.dirty=true;editRevision++;sync();status.textContent='기본 태그를 입력했습니다. 태그 저장을 눌러 적용하세요.';});
  onDeferred(refresh,'account-adult-tags-refresh','click',async()=>{
    const ctx=context(),revision=editRevision;if(!ctx||editor.busy)return;
    if(editor.dirty){const {showConfirmDialog}=await import('./dialog-prompts.mjs');if(!ctx.isCurrent()||revision!==editRevision)return;if(!await showConfirmDialog({title:'태그 다시 불러오기',message:'저장하지 않은 태그 변경을 버리고 다시 불러올까요?',confirmLabel:'다시 불러오기',returnFocus:refresh,signal:ctx.controller.signal}))return;}
    if(ctx.isCurrent()&&revision===editRevision)await load(ctx);
  });
  onDeferred(save,'account-adult-tags-save','click',async()=>{
    const ctx=context();if(!ctx||editor.busy||editor.revision===null||!editor.dirty)return;
    if(ctx.state?.libraryBulkSelectionBusy){status.textContent='서재의 일괄 작업이 끝난 뒤 저장하세요.';return;}
    const tags=input.value.split(/[\r\n,]+/).map(value=>value.trim()).filter(Boolean);
    if(tags.length>64||tags.some(value=>value.length>100)){status.textContent='태그는 최대 64개, 태그마다 100자까지 입력할 수 있습니다.';return;}
    const task=begin(ctx),library=app.library;status.textContent='이 계정의 판별 태그를 저장하는 중…';let saved=false;
    try {
      const data=await ctx.api.post('/api/library/adult-tags',{tags,expectedRevision:editor.revision},{signal:task.controller.signal});if(!task.isCurrent())return;accept(data);saved=true;
      if(typeof library?.load==='function'){
        await ctx.state?.libraryAdultPreferenceRequest?.catch?.(()=>{});if(!task.isCurrent()||app.library!==library)return;
        const {resetLibraryAdultDisplayCaches}=await import('../library-adult-display.mjs');if(!task.isCurrent()||app.library!==library)return;
        resetLibraryAdultDisplayCaches(app);ctx.state.libraryAdultPolicyRevision=editor.revision;library.render?.({source:'account-adult-tags-change',followActive:false});
        await library.load({source:'account-adult-tags-change',resetScroll:false});if(!task.isCurrent())return;
      }
      status.textContent=app.isLocalLibrary?'저장했습니다. 이 기기의 로컬 서재에 적용됩니다.':'저장했습니다. 이 계정의 모든 기기에 적용됩니다.';
    }catch(error){if(task.isCurrent())status.textContent=`${saved?'태그는 저장됨 · 서재 재조회 실패':'저장 실패'}: ${error.message||error}`;}
    finally{finish(task,ctx);}
  });
  const dismiss=async()=>{
    const ctx=context(),revision=editRevision;if(!ctx||editor.busy)return;
    if(editor.dirty){const {showConfirmDialog}=await import('./dialog-prompts.mjs');if(!ctx.isCurrent()||revision!==editRevision)return;if(!await showConfirmDialog({title:'태그 변경 취소',message:'저장하지 않은 변경을 버리고 닫을까요?',confirmLabel:'변경 버리기',returnFocus:close,signal:ctx.controller.signal}))return;if(!ctx.isCurrent()||revision!==editRevision)return;editor.dirty=false;editor.revision=null;}
    if(ctx.isCurrent())closeOwned();
  };
  onDeferred(open,'account-adult-tags-open','click',()=>{
    const ctx=context();if(!ctx||!overlay||releaseFocus)return;
    overlay.hidden=false;overlay.classList.add('open');overlay.setAttribute('aria-hidden','false');releaseFocus=activateModalFocus({overlay,dialog:panel,initialFocus:close,returnFocus:open,onRequestClose:dismiss,accessibleName:'19금 판별 태그 관리'});
    if(!editor.dirty)void load(ctx);
  });
  onDeferred(close,'account-adult-tags-close','click',dismiss);onDeferred(overlay,'account-adult-tags-backdrop','click',event=>{if(event.target===overlay)void dismiss();});
  onDeferred(document,'account-adult-tags-scope','txt-reader:user-access-updated',()=>context());
  sync();return()=>{if(disposed)return;disposed=true;account.controller.abort();request?.controller.abort();request=null;closeOwned();if(editors.get(card)===editor)editors.delete(card);};
}
