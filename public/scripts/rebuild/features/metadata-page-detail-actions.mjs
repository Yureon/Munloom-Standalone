import { withMetadataDeadline } from './metadata-wait-policy.mjs';
import { showChoiceDialog, showConfirmDialog } from './ui/dialog-prompts.mjs';
import { METADATA_FIELD_LABELS as FIELD_LABELS, cleanMetadataText as cleanText } from './metadata-page-view-helpers.mjs';

export function createMetadataDetailActions({page,api,callbacks,call,pageManualDirty,resetPageManualDraftState,capturePageManualDraft,pageManualDraftChanged,manualCoverLimitBytes,formatByteLimit,setDetailStatus,installBrowserCapturePairing,renderDetail,selectedDetailProviders,syncDetailCollectionLock}) {
  const pending = new Map();
  function scopeForSelection() {
    const id = String(page.selected?.id || ''), serial = page.detailSelectionSerial || 0;
    return { id, current:() => !!id && String(page.selected?.id || '') === id && (page.detailSelectionSerial || 0) === serial };
  }
  function once(scope,action,task) {
    const key = scope.id + ':' + action;
    if (pending.has(key)) return pending.get(key);
    const result = Promise.resolve().then(task).finally(() => { if (pending.get(key) === result) pending.delete(key); });
    pending.set(key,result);
    return result;
  }
  function saveCurrentManualMetadata() {
    const scope = scopeForSelection();
    return once(scope,'save',() => saveManual(scope));
  }
  function handleDetailAction(action,trigger) {
    if (action === 'save-manual') return saveCurrentManualMetadata();
    const scope = scopeForSelection();
    const collection = ['collect-search','collect-url','retry-cover'].includes(action);
    return once(scope,collection ? 'collect' : action,async () => {
      if (!scope.current()) return;
      if (collection) { page.pendingDetailCollections ||= new Set(); page.pendingDetailCollections.add(scope.id); syncDetailCollectionLock(); }
      try { return await performDetailAction(action,trigger,scope); }
      finally { if (collection) { page.pendingDetailCollections.delete(scope.id); syncDetailCollectionLock(); } }
    });
  }
  async function startBrowserCapture(scope) {
    if (!page.metadataAvailableForLocale) return setDetailStatus('한국어 사이트 언어에서만 메타데이터 공급자를 사용할 수 있습니다.',true);
    if (!page.selected) return;
    try {
      setDetailStatus('브라우저 캡처 연결을 만드는 중…');
      const payload = await api.createMetadataBrowserCapturePairing(scope.id);
      if (!payload?.pairing) throw new Error('브라우저 캡처 연결 정보를 받지 못했습니다.');
      if (!scope.current()) return;
      installBrowserCapturePairing(payload.pairing);
      renderDetail(page.selectedPayload || {});
      setDetailStatus('캡처 연결이 준비되었습니다. Metadata Helper를 열어 “이 작품의 캡처 작업 시작”을 누른 뒤 로그인된 공식 작품 상세 페이지에서 다시 Helper를 여십시오.');
    } catch (error) { if (scope.current()) setDetailStatus(`브라우저 캡처 시작 실패: ${error.message || error}`,true); }
  }

  async function saveManual(scope) {
    if (!scope.current() || !page.selectedPayload) return false;
    const form = document.querySelector('[data-manual-metadata-form]');
    if (!form) return true;
    const submittedDraft = capturePageManualDraft(document,page.manualDraftFile);
    const coverFile = form.querySelector('[data-manual-cover-file]')?.files?.[0] || page.manualDraftFile || null;
    const values = Object.fromEntries(Array.from(form.querySelectorAll('[data-manual-field]')).map(input => [input.dataset.manualField, cleanText(input.value, input.dataset.manualField === 'synopsis' ? 8000 : 1600)]));
    const clearFields = Array.from(form.querySelectorAll('[data-manual-clear-field]:checked')).map(input => String(input.dataset.manualClearField || '')).filter(Boolean);
    const list = value => String(value || '').split(/[,;\n]/u).map(item => cleanText(item,100)).filter(Boolean);
    const payload = {
      title:values.title, author:values.author, synopsis:values.synopsis,
      publicationStatus:values.publicationStatus,
      publicationYear:values.publicationYear ? Number(values.publicationYear) : null,
      sourceLanguage:values.sourceLanguage,
      genres:list(values.genres), tags:list(values.tags), clearFields
    };
    const coverMaxBytes = manualCoverLimitBytes(page.selectedPayload);
    if (coverFile && coverFile.size > coverMaxBytes) { setDetailStatus(`표지 이미지는 ${formatByteLimit(coverMaxBytes)} 이하여야 합니다.`,true); return false; }
    if (!coverFile && !clearFields.length && !Object.entries(payload).some(([key,value]) => key === 'clearFields' ? false : key === 'publicationYear' ? Number.isInteger(value) : Array.isArray(value) ? value.length : !!value)) { setDetailStatus('저장할 메타데이터나 표지 이미지를 하나 이상 입력하세요.',true); return false; }
    try {
      if (coverFile) {
        setDetailStatus('표지 이미지를 업로드하는 중…');
        const uploaded = await api.uploadManualNovelCover(scope.id,coverFile);
        payload.coverAssetId = uploaded?.cover?.assetId || '';
        if (!payload.coverAssetId) throw new Error('업로드된 표지 정보를 확인할 수 없습니다.');
      }
      const result = await api.saveManualNovelMetadata(scope.id,payload);
      if (!scope.current()) return true;
      const editedDuringSave = pageManualDraftChanged(capturePageManualDraft(document,page.manualDraftFile),submittedDraft);
      page.resetManualDraftOnRender = !editedDuringSave;
      if (!editedDuringSave) page.manualDraftFile = null;
      setDetailStatus(editedDuringSave ? '저장했습니다. 저장 중 수정한 내용은 입력란에 남겨 두었습니다.' : coverFile ? '직접 입력한 메타데이터와 표지를 저장했습니다.' : '직접 입력한 메타데이터를 저장했습니다.');
      await call('loadSelectedDetail', true);
      if (!scope.current()) return true;
      await call('refreshSelectedWorkSummary', result?.applied || null);
      return !editedDuringSave;
    } catch (error) {
      if (scope.current()) setDetailStatus(`직접 입력 저장 실패: ${error.message || error}`,true);
      return false;
    }
  }

  async function confirmPendingManualEdit({ returnFocus = null } = {}) {
    if (!pageManualDirty()) return true;
    if (page.navigationGuardPending) return false;
    const scope = scopeForSelection();
    page.navigationGuardPending = true;
    try {
      const choice = await showChoiceDialog({
        title:'저장하지 않은 변경사항',
        message:'직접 입력한 메타데이터가 저장되지 않았습니다. 저장한 뒤 이동하거나, 변경을 버리거나, 현재 작품에서 계속 편집할 수 있습니다.',
        cancelLabel:'계속 편집',
        returnFocus,
        choices:[
          { value:'save', label:'저장 후 이동', primary:true },
          { value:'discard', label:'변경 버리고 이동', danger:true }
        ]
      });
      if (!scope.current()) return false;
      if (choice === 'save') return await saveCurrentManualMetadata();
      if (choice === 'discard') { resetPageManualDraftState(); return true; }
      return false;
    } finally {
      page.navigationGuardPending = false;
    }
  }

  async function performDetailAction(action, trigger, scope) {
    if (!page.selected || !page.selectedPayload) return;
    if (action === 'delete-file') {
      const { deleteMetadataPageFile } = await withMetadataDeadline(import('./metadata-page-file-delete.mjs'), '파일 삭제 화면');
      if (!scope.current()) return;
      return deleteMetadataPageFile({ page,api,trigger,callbacks,confirm:showConfirmDialog });
    }
    if (action === 'refresh-detail') return call('loadSelectedDetail');
    if (action === 'relink-metadata') {
      const novelId=String(page.selected?.id||'');if(!novelId||!page.selectedPayload?.canEdit)return;
      const {openMetadataRelink}=await import('./metadata-page-relink.mjs');
      if (!scope.current()) return;
      await openMetadataRelink({api,novelId,trigger,onLinked:async result=>{if(!scope.current())return;await call('loadSelectedDetail',true);if(!scope.current())return;await call('refreshSelectedWorkSummary',result?.applied||null);}});
      return;
    }
    if (action === 'browser-capture') return startBrowserCapture(scope);
    if (action === 'collect-search' || action === 'collect-url') {
      if (!page.metadataAvailableForLocale) return setDetailStatus('한국어 사이트 언어에서만 메타데이터 공급자를 사용할 수 있습니다.',true);
      const url = action === 'collect-url' ? cleanText(document.querySelector('[data-detail-official-url]')?.value,2048) : '';
      if (action === 'collect-url' && !url) return setDetailStatus('공식 작품 URL을 입력하세요.',true);
      try {
        setDetailStatus('수집 작업을 등록하는 중…');
        const response = await api.collectNovelMetadata(scope.id,{ url,providerIds:selectedDetailProviders() });
        if (!scope.current()) return;
        page.activeDetailJobId = String(response?.job?.id || '');
        if (!page.activeDetailJobId) throw new Error('수집 작업 ID를 확인할 수 없습니다.');
        syncDetailCollectionLock();
        if (!scope.current()) return;
        await call('refreshOverview');
        if (!scope.current()) return;
        await call('pollJob', page.activeDetailJobId);
      } catch (error) {
        if (!scope.current()) return;
        page.activeDetailJobId = '';
        syncDetailCollectionLock();
        setDetailStatus(`수집 실패: ${error.message || error}`,true);
      }
      return;
    }
    if (action === 'retry-cover') {
      const id = trigger.closest('[data-candidate-id]')?.dataset.coverRetryCandidateId;
      if (!id || page.activeDetailJobId) return;
      trigger.disabled = true;
      try {
        const response = await api.post(`/api/novels/${encodeURIComponent(scope.id)}/metadata/candidates/${encodeURIComponent(id)}/cover/retry`, {});
        if (!scope.current()) return;
        page.activeDetailJobId = String(response?.job?.id || '');
        if (!page.activeDetailJobId) throw new Error('표지 작업 ID가 없습니다.');
        syncDetailCollectionLock();
        if (!scope.current()) return;
        await call('pollJob', page.activeDetailJobId);
      } catch (error) {if (!scope.current()) return;page.activeDetailJobId=''; syncDetailCollectionLock(); setDetailStatus(`표지 재시도 실패: ${error.message || error}`,true);}
      finally {trigger.disabled=false;}
      return;
    }
    if (action === 'apply-candidate') {
      const card = trigger.closest('[data-candidate-id]');
      const candidateId = card?.dataset.candidateId || '';
      const candidateGroupId = card?.dataset.candidateGroupId || '';
      const fields = Array.from(card?.querySelectorAll('[data-candidate-field]:checked') || []).map(input=>input.value);
      if (!fields.length) return setDetailStatus('적용할 항목을 선택하세요.',true);
      if (!await showConfirmDialog({ title:'선택 항목 적용', message:`${page.selected.title || '이 작품'}의 ${fields.map(field => FIELD_LABELS[field]).join(', ')} 항목을 선택한 후보 값으로 변경할까요?\n현재 정보와 비교에서 변경 내용을 확인할 수 있습니다.`, confirmLabel:'선택 항목 적용', returnFocus:trigger })) return;
      if (!scope.current()) return;
      try {
        const result = await api.applyNovelMetadata(scope.id,candidateGroupId ? { candidateGroupId,fields } : { candidateId,fields });
        if (!scope.current()) return;
        setDetailStatus('메타데이터를 적용했습니다.');
        await call('loadSelectedDetail', true);
        if (!scope.current()) return;
        await call('refreshSelectedWorkSummary', result?.applied || null);
      } catch (error) { if (scope.current()) setDetailStatus(`적용 실패: ${error.message || error}`,true); }
      return;
    }
    if (action === 'delete-candidate') {
      const card = trigger.closest('[data-candidate-id]');
      const candidateId = card?.dataset.candidateId || '';
      const candidateGroupId = card?.dataset.candidateGroupId || '';
      const grouped = Number(card?.dataset.candidateGroupCount || 1) > 1;
      if ((!candidateGroupId && !candidateId) || !await showConfirmDialog({ title:grouped ? '후보 묶음 삭제' : '수집 후보 삭제', message:grouped ? '내용이 같은 이 후보 묶음을 모두 삭제할까요? 이미 적용된 정보는 유지됩니다.' : '이 수집 후보를 삭제할까요? 이미 적용된 정보는 유지됩니다.', confirmLabel:'후보 삭제', danger:true, returnFocus:trigger })) return;
      if (!scope.current()) return;
      try {
        if (candidateGroupId) await api.deleteMetadataCandidateGroup(scope.id,candidateGroupId);
        else await api.deleteMetadataCandidate(scope.id,candidateId);
        if (!scope.current()) return;
        setDetailStatus(grouped ? '동일 메타데이터 후보 묶음을 삭제했습니다.' : '수집 후보를 삭제했습니다.');
        await call('loadSelectedDetail', true);
        if (!scope.current()) return;
        await call('refreshOverview');
      } catch (error) { if (scope.current()) setDetailStatus(`후보 삭제 실패: ${error.message || error}`,true); }
      return;
    }
    if (action === 'save-manual') return saveCurrentManualMetadata();
    if (action === 'remove-applied') {
      if (!await showConfirmDialog({ title:'웹 메타데이터 제거', message:'적용된 웹 메타데이터를 제거할까요?\nTXT 원본은 변경되지 않습니다.', confirmLabel:'적용 정보 제거', danger:true, returnFocus:trigger })) return;
      if (!scope.current()) return;
      try {
        await api.deleteNovelMetadata(scope.id);
        if (!scope.current()) return;
        setDetailStatus('적용 정보를 제거했습니다.');
        await call('loadSelectedDetail', true);
        if (!scope.current()) return;
        await call('refreshSelectedWorkSummary', null);
      } catch (error) { if (scope.current()) setDetailStatus(`제거 실패: ${error.message || error}`,true); }
    }
  }

  return {saveCurrentManualMetadata,confirmPendingManualEdit,handleDetailAction};
}
