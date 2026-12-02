const permissionRequests = new WeakMap();
const setDeleteHidden = (trigger,hidden) => { if (trigger.hidden !== hidden) trigger.hidden = hidden; };

export async function refreshMetadataPageFilePermission({ page,api,trigger }) {
  const selectedId = String(page.selected?.id || '');
  const detailSerial = page.detailSerial;
  if (!selectedId || globalThis.navigator?.onLine === false || page.detailController || page.fileDeleting || !trigger || trigger.isConnected === false) return;
  const pending = permissionRequests.get(page);
  if (pending?.selectedId === selectedId && pending.detailSerial === detailSerial && pending.trigger === trigger) return;
  const request = { selectedId,detailSerial,trigger };
  permissionRequests.set(page,request);
  const current = () => permissionRequests.get(page) === request && String(page.selected?.id || '') === selectedId && page.detailSerial === detailSerial && !page.fileDeleting && trigger.isConnected !== false;
  try {
    const fresh = await api.novelMetadata(selectedId);
    if (!current()) return;
    if (page.selectedPayload) Object.assign(page.selectedPayload,{ canDeleteFile:fresh.canDeleteFile,deleteFileTarget:fresh.deleteFileTarget });
    setDeleteHidden(trigger,fresh.canDeleteFile !== true || !fresh.deleteFileTarget?.novelId);
  } catch {
    if (current()) setDeleteHidden(trigger,true);
  } finally {
    if (permissionRequests.get(page) === request) permissionRequests.delete(page);
  }
}

export async function deleteMetadataPageFile({ page,api,trigger,callbacks,confirm }) {
  const selectedId = String(page.selected?.id || '');
  const detailSerial = page.detailSerial;
  if (!selectedId || page.fileDeleting || !trigger || trigger.isConnected === false) return false;
  const current = () => String(page.selected?.id || '') === selectedId && page.detailSerial === detailSerial && trigger.isConnected !== false;
  // A permission refresh started before this action must not overwrite its
  // freshly checked permission, including when confirmation is cancelled.
  permissionRequests.delete(page);
  let deleted = false;
  page.fileDeleting = true;
  trigger.disabled = true;
  try {
    const fresh = await api.novelMetadata(selectedId);
    if (!current()) return false;
    const target = fresh.deleteFileTarget;
    page.selectedPayload = fresh;
    if (fresh.canDeleteFile !== true || !target?.novelId) {
      setDeleteHidden(trigger,true);
      callbacks.toast('이 파일을 삭제할 권한이 없거나 삭제 가능한 원본 파일을 찾지 못했습니다.',true);
      return false;
    }
    const path = [target.categoryPath,target.name].filter(Boolean).join(' / ');
    if (!await confirm({ title:'라이브러리 파일 삭제',message:`${path || page.selected.title}\n\n선택한 원본 파일을 휴지통으로 이동할까요? 등록된 다른 판본은 유지됩니다. 저장하지 않은 이 파일의 편집 내용은 버려집니다.`,confirmLabel:'파일 삭제',danger:true,returnFocus:trigger })) return false;
    if (!current()) return false;
    await api.deleteNovel(target.novelId);
    deleted = true;
    page.selectedWorkIds?.delete(selectedId);
    page.selectedWorkIds?.delete(String(target.novelId));
    if (String(page.selected?.id || '') === selectedId) callbacks.clearSelectedWork();
    callbacks.toast('파일을 휴지통으로 이동했습니다.');
    await callbacks.loadWorks(true,{ preserveView:true,preserveSelection:true,preserveLoadedCount:true,skipDirtyGuard:true });
    await callbacks.refreshOverview();
    return true;
  } catch (error) {
    if (Number(error?.status) === 403 && current()) {
      setDeleteHidden(trigger,true);
      if (page.selectedPayload) page.selectedPayload.canDeleteFile = false;
    }
    callbacks.toast(`${deleted ? '파일은 삭제됐지만 목록 갱신에 실패했습니다' : '파일 삭제 실패'}: ${error.message || error}`,true);
    return false;
  } finally {
    page.fileDeleting = false;
    if (trigger.isConnected !== false) trigger.disabled = false;
  }
}
