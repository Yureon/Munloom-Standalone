import {hasLibraryManagementPermissionSnapshot} from './library-list-actions.mjs';
import { createEl } from '../core/utils.mjs';
import { activateModalFocus } from './ui/modal-focus-manager.mjs';
import {canDeleteVariantFile,deleteVariantFile,refreshAfterVariantDelete} from './library-variant-file-delete.mjs';

export const LIBRARY_VARIANT_REPRESENTATIVE_DIALOG_PASS = 'v693-library-variant-representative-dialog-pass';
export const LIBRARY_VARIANT_REPRESENTATIVE_FOCUS_PASS = 'v734-library-variant-representative-focus-pass';
export const LIBRARY_VARIANT_REPRESENTATIVE_RADIO_PASS = 'v747-library-variant-native-radio-pass';

function relationLabel(value) {
  const key = String(value || '');
  if (key === 'canonical') return '현재 대표';
  if (key === 'duplicate-copy') return '중복본';
  if (key === 'superseded') return '이전 판본';
  if (key === 'alternate-edition') return '다른 판본';
  return '중복 후보';
}

function variantSubtitle(item = {}) {
  const path = String(item.relativePath || '').trim();
  const category = String(item.categoryPath || '').trim();
  const fileName = String(item.fileName || '').trim();
  return path || [category, fileName].filter(Boolean).join(' › ') || fileName || String(item.id || '');
}

function sortedVariants(novel = {}) {
  const currentId = String(novel.id || '');
  return (Array.isArray(novel.variants) ? novel.variants : [])
    .filter(item => item && item.id)
    .slice()
    .sort((left, right) => {
      const currentDelta = Number(String(right.id || '') === currentId) - Number(String(left.id || '') === currentId);
      if (currentDelta) return currentDelta;
      return String(left.title || left.fileName || left.id).localeCompare(String(right.title || right.fileName || right.id), 'ko', { numeric:true, sensitivity:'base' });
    });
}

export function openLibraryVariantRepresentativeDialog(app, novel, deps = {}) {
  const canEdit = app?.state?.userAccessSnapshot?.featurePermissions?.variantEdit!==false && hasLibraryManagementPermissionSnapshot(app?.state?.userAccessSnapshot);
  let variants = sortedVariants(novel);
  if (!novel?.isVariantGroup || variants.length < 2) return Promise.resolve(null);
  const api = app?.api;
  if (!api || typeof api.setNovelVariantRepresentative !== 'function') {
    deps.toast?.(app, 'error', '대표작 설정', '대표작 설정 API가 연결되지 않았습니다.');
    return Promise.resolve(null);
  }

  let currentId = String(novel.id || '');
  let manualId = String(novel.variantManualRepresentativeId || '');
  let selectedId = currentId;
  let busy = false;
  let uncertain=false,removeFile=()=>{};
  let settled = false;
  let returnFocus = deps.returnFocus?.() || document.activeElement;

  const status = createEl('div', { class:'library-variant-representative-status', role:'status', 'aria-live':'polite', text:manualId ? '수동으로 지정한 대표작이 적용 중입니다.' : '현재 대표작은 품질 기준으로 자동 선정되었습니다.' });
  const list = createEl('div', { class:'library-variant-representative-list', role:'radiogroup', 'aria-label':'대표작 후보', dataset:{ libraryVariantRepresentativeRadioPass:LIBRARY_VARIANT_REPRESENTATIVE_RADIO_PASS } });

  const rows = new Map();
  const syncRows = () => {
    for (const [id, row] of rows) {
      const selected = id === selectedId;
      row.classList.toggle('selected', selected);
      const input = row.querySelector('input[type="radio"]');
      if (input) input.checked = selected;
    }
  };

  const renderVariants=()=>{
  rows.clear();list.replaceChildren();
  variants.forEach(item => {
    const id = String(item.id || '');
    const selected = id === selectedId;
    const row = createEl('div', {
      class:`library-variant-representative-row${selected ? ' selected' : ''}`,
      dataset:{ variantRepresentativeId:id }
    }, [
      createEl('input', { type:'radio', name:'library-variant-representative', value:id, checked:selected ? 'checked' : null, disabled:!canEdit, 'aria-label':String(item.title || item.fileName || id) }),
      createEl('span', { class:'library-variant-representative-copy' }, [
        createEl('span', { class:'library-variant-representative-title', text:String(item.title || item.fileName || id) }),
        createEl('span', { class:'library-variant-representative-path', text:variantSubtitle(item), title:variantSubtitle(item) }),
        createEl('span', { class:'library-variant-representative-meta' }, [
          createEl('span', { text:relationLabel(item.relation) }),
          item.author ? createEl('span', { text:String(item.author) }) : null,
          id === manualId ? createEl('strong', { text:'수동 지정' }) : null
        ])
      ]),
      createEl('span',{class:'library-variant-representative-row-actions'},[
        id === currentId ? createEl('span', { class:'library-variant-representative-current', text:'현재' }) : null,
        canDeleteVariantFile(app,item)?createEl('button',{type:'button',class:'library-variant-representative-button danger-soft',text:'파일 삭제',title:variantSubtitle(item),dataset:{variantDeleteId:id}}):null
      ])
    ]);
    const choose = () => { if (!busy && canEdit) { selectedId = id; syncRows(); } };
    row.addEventListener('click', choose);
    row.querySelector('input')?.addEventListener('change',choose);
    row.querySelector('[data-variant-delete-id]')?.addEventListener('click',event=>{event.stopPropagation();void removeFile(item,event.currentTarget);});
    rows.set(id, row);
    list.append(row);
  });
  };
  renderVariants();

  const closeButton = createEl('button', { class:'library-variant-representative-close', type:'button', 'aria-label':'닫기', text:'×' });
  const autoButton = createEl('button', { class:'library-variant-representative-button secondary', type:'button', text:'자동 선정으로 되돌리기', disabled:canEdit && manualId ? null : 'disabled' });
  const cancelButton = createEl('button', { class:'library-variant-representative-button secondary', type:'button', text:'취소' });
  const saveButton = createEl('button', { class:'library-variant-representative-button primary', type:'button', text:'대표작으로 설정',disabled:!canEdit });

  const dialog = createEl('section', {
    class:'library-variant-representative-dialog',
    role:'dialog',
    'aria-modal':'true',
    'aria-labelledby':'library-variant-representative-title',
    dataset:{ libraryVariantRepresentativeDialogPass:LIBRARY_VARIANT_REPRESENTATIVE_DIALOG_PASS }
  }, [
    createEl('header', { class:'library-variant-representative-header' }, [
      createEl('div', {}, [
        createEl('h2', { id:'library-variant-representative-title', text:'중복 묶음 대표작 선택' }),
        createEl('p', { text:`카드형 서재에서 이 묶음을 대표할 파일을 선택합니다. 트리·탐색기형의 실제 파일 구조는 변경하지 않습니다.` })
      ]),
      closeButton
    ]),
    status,
    list,
    createEl('footer', { class:'library-variant-representative-actions' }, [autoButton, cancelButton, saveButton])
  ]);
  const overlay = createEl('div', { class:'library-variant-representative-overlay' }, dialog);
  document.body.append(overlay);
  let deactivateFocus = () => {};
  let refreshController=null,refreshSerial=0;

  return new Promise(resolve => {
    const finish = value => {
      if (settled) return;
      settled = true;refreshSerial++;refreshController?.abort();
      deactivateFocus();
      overlay.remove();
      try { returnFocus?.focus?.({ preventScroll:true }); } catch {}
      resolve(value);
    };
    const setBusy = value => {
      busy = !!value;
      saveButton.disabled = !canEdit||busy||uncertain||variants.length<2||!selectedId;
      cancelButton.disabled = busy;
      closeButton.disabled = busy;
      autoButton.disabled = !canEdit || busy || uncertain || !manualId || variants.length<2;
      for (const row of rows.values()){row.classList.toggle('busy',busy);for(const input of row.querySelectorAll('input,button'))input.disabled=!canEdit||busy||uncertain;}
    };
    const reload = async source => {
      app.state.libraryShelfFacetsLoaded = false;
      await app.library?.loadShelf?.({ reset:true, preserveScroll:true, preserveLoadedWindow:true, source });
    };
    const applyRepresentative = async representativeId => {
      setBusy(true);
      status.classList.remove('error');
      status.textContent = representativeId ? '대표작 설정을 저장하는 중…' : '자동 선정으로 되돌리는 중…';
      try {
        const result = await api.setNovelVariantRepresentative(currentId, representativeId);
        if(result?.ok!==true||!result.representativeId)throw Object.assign(Error('서버 응답 형식이 올바르지 않습니다.'),{code:'INVALID_JSON_RESPONSE'});
        deps.toast?.(app, 'success', '대표작 설정', representativeId ? '선택한 파일을 카드형 서재의 대표작으로 설정했습니다.' : '대표작을 자동 선정으로 되돌렸습니다.');
        finish(result || true);
        try{await reload(representativeId ? 'variant-representative-updated' : 'variant-representative-auto');}catch{deps.toast?.(app,'warn','대표작 설정','작업은 완료됐지만 목록 갱신에 실패했습니다.');}
      } catch (error) {
        setBusy(false);
        status.classList.add('error');
        status.textContent = error?.message || '대표작 설정을 저장하지 못했습니다.';
      }
    };
    removeFile=async(item,trigger)=>{
      if(busy||uncertain)return;
      refreshSerial++;refreshController?.abort();setBusy(true);status.classList.remove('error');
      try{
        const result=await deleteVariantFile(app,item,{returnFocus:trigger});
        if(!result){setBusy(false);return;}
        const top=list.scrollTop,id=String(item.id);
        variants=variants.filter(member=>String(member.id)!==id);
        if(currentId===id)currentId=String(variants[0]?.id||'');
        if(manualId===id)manualId='';
        if(!variants.some(member=>String(member.id)===selectedId))selectedId=currentId;
        renderVariants();setBusy(false);list.scrollTop=top;
        status.textContent='파일을 휴지통으로 이동했습니다.';
        (list.querySelector('input:checked')||closeButton).focus?.({preventScroll:true});
        deps.toast?.(app,'success','라이브러리 파일 삭제','파일을 휴지통으로 이동했습니다.');
        const serial=++refreshSerial;refreshController?.abort();const controller=new AbortController();refreshController=controller;
        if(currentId&&typeof api.novelVariantCandidates==='function'){
          try{
            const data=await api.novelVariantCandidates(currentId,{signal:controller.signal});
            if(!settled&&!busy&&serial===refreshSerial){
              const fresh=data.novel;
              if(fresh?.id){currentId=String(fresh.id);manualId=String(fresh.variantManualRepresentativeId||'');
                variants=sortedVariants(fresh.variants?.length?fresh:{...fresh,variants:variants.filter(member=>String(member.id)===currentId)});
                if(!variants.some(member=>String(member.id)===selectedId))selectedId=currentId;
                renderVariants();setBusy(false);list.scrollTop=top;
                (list.querySelector('input:checked')||closeButton).focus?.({preventScroll:true});
              }
            }
          }catch(error){if(!settled&&error.name!=='AbortError')status.textContent='파일은 삭제됐지만 목록 갱신에 실패했습니다';}
        }
        await refreshAfterVariantDelete(app,deps);
      }catch(error){uncertain=error.resultUnknown===true;setBusy(false);status.classList.add('error');status.textContent=uncertain?'작업 결과를 먼저 확인해 주세요.':error.message;}
    };

    closeButton.addEventListener('click', () => { if (!busy) finish(null); });
    cancelButton.addEventListener('click', () => { if (!busy) finish(null); });
    saveButton.addEventListener('click', () => { if (!busy && selectedId) void applyRepresentative(selectedId); });
    autoButton.addEventListener('click', () => { if (!busy && manualId) void applyRepresentative(''); });
    overlay.addEventListener('click', event => { if (event.target === overlay && !busy) finish(null); });
    deactivateFocus = activateModalFocus({
      overlay, dialog, initialFocus:() => dialog.querySelector('.library-variant-representative-row.selected input[type="radio"]') || closeButton,
      returnFocus, onRequestClose:() => { if (!busy) finish(null); }, accessibleName:'중복 묶음 대표작 선택'
    });
  });
}
