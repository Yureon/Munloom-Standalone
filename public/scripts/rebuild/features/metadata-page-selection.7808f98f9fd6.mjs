import { showConfirmDialog } from './ui/dialog-prompts.mjs';
export async function collectMetadataScope({page,api,scope,activeMetadataOperation,filters,toast,sync,refreshOverview,clearScopedSelection,selectTab}) {
  if (page.scopedCollecting || activeMetadataOperation()) return toast('다른 메타데이터 수집 작업이 진행 중입니다.', true);
  const providerIds = page.providers.filter(provider => provider.enabled).map(provider => provider.id);
  if (!providerIds.length) return toast('활성화된 메타데이터 공급자가 없습니다.', true);
  const payload = scope === 'selected'
    ? { scope, novelIds:Array.from(page.selectedWorkIds), providerIds }
    : { scope, query:page.query, filters:filters(), providerIds };
  page.scopedCollecting = true;
  sync();
  try {
    const preview = await api.previewScopedMetadataCollection(payload);
    if (!preview.count) return toast('수집할 작품이 없습니다.');
    const message = `${preview.count.toLocaleString()}개 작품을 수집 큐에 넣을까요? ${preview.mode === 'missing' ? '메타데이터가 없는 작품을 수집합니다.' : '기존 웹 메타데이터도 다시 조회합니다. 수동 적용 값은 보호합니다.'}`;
    if (!await showConfirmDialog({ title:scope === 'selected' ? '선택 작품 수집' : '필터 결과 수집', message, confirmLabel:'수집 큐에 추가', returnFocus:document.getElementById(scope === 'selected' ? 'metadata-collect-selected-btn' : 'metadata-collect-filtered-btn') })) return;
    const result = await api.collectScopedMetadata({ ...payload, selectionHash:preview.selectionHash });
    toast(result.job ? `${result.selectedCount.toLocaleString()}개 작품을 수집 큐에 등록했습니다.` : '수집할 작품이 없습니다.');
    await refreshOverview();
    if (result.job) { if (scope === 'selected') clearScopedSelection(); selectTab('jobs'); }
  } catch (error) { toast(`범위 수집 실패: ${error.message || error}`, true); }
  finally { page.scopedCollecting = false; sync(); }
}

