import { showConfirmDialog } from './ui/dialog-prompts.mjs';

export function createMetadataBulkActions({page,api,toast,activeMetadataOperation,refreshOverview,selectTab,updateSummary}) {
async function collectMissing() {
  if (!page.metadataAvailableForLocale) return toast('한국어 사이트 언어에서만 메타데이터 공급자를 사용할 수 있습니다.',true);
  if (activeMetadataOperation()) return toast('다른 전체 메타데이터 작업이 이미 진행 중입니다.',true);
  const enabledProviders = page.providers.filter(provider=>provider.enabled).map(provider=>provider.id);
  if (!enabledProviders.length) return toast('활성화된 메타데이터 공급자가 없습니다.',true);
  if (!await showConfirmDialog({ title:'미수집 작품 전체 수집', message:'현재 접근 가능한 서재에서 메타데이터가 없는 모든 작품을 수집할까요?\n작품 수 제한 없이 하나의 영속 작업으로 순차 처리합니다.', confirmLabel:'전체 수집', returnFocus:document.getElementById('metadata-collect-missing-btn') || document.getElementById('metadata-collect-all-btn') })) return;
  const buttons = ['metadata-collect-all-btn','metadata-collect-missing-btn'].map(id=>document.getElementById(id)).filter(Boolean);
  buttons.forEach(button => { button.disabled=true; });
  try {
    const response = await api.collectMissingMetadata({ providerIds:enabledProviders });
    const recovered = Number(response.recoveredApplied)||0;
    const pending = Number(response.pendingCandidates)||0;
    const recoveredText = recovered ? ` 기존 후보 ${recovered.toLocaleString()}건은 자동 적용했습니다.` : '';
    const pendingText = pending ? ` 일치가 불확실한 후보 ${pending.toLocaleString()}건은 수동 검토 대상으로 유지합니다.` : '';
    if (!response.job) toast(`수집할 미수집 작품이 없습니다.${recoveredText}${pendingText}`);
    else toast(`${Number(response.count||0).toLocaleString()}개 작품의 전체 수집 작업을 ${response.reused ? '이어갑니다' : '등록했습니다'}.${recoveredText}${pendingText}`);
    await refreshOverview();
    selectTab('jobs');
  } catch (error) { toast(`전체 수집 실패: ${error.message || error}`,true); }
  finally { updateSummary(); }
}

async function refreshAllMetadata() {
  if (!page.metadataAvailableForLocale) return toast('한국어 사이트 언어에서만 메타데이터 공급자를 사용할 수 있습니다.',true);
  if (activeMetadataOperation()) return toast('다른 전체 메타데이터 작업이 이미 진행 중입니다.',true);
  const enabledProviders = page.providers.filter(provider=>provider.enabled).map(provider=>provider.id);
  if (!enabledProviders.length) return toast('활성화된 메타데이터 공급자가 없습니다.',true);
  const rediscoverAll = document.getElementById('metadata-rediscover-all-toggle')?.checked === true;
  const confirmMessage = rediscoverAll
    ? '전체 재탐색이 켜져 있습니다. 현재 접근 가능한 모든 작품을 적용 상태와 관계없이 활성 Provider에서 다시 탐색할까요? 수동 메타데이터 작품도 탐색 대상에 포함되지만, 현재 수동 적용 값 자체는 자동으로 덮어쓰지 않습니다.'
    : '현재 접근 가능한 서재의 웹 메타데이터를 전체 갱신할까요? 기존 웹 적용 작품도 활성 Provider를 다시 조회한 뒤 제목/작가 정체성을 보존하면서 표지·소개·장르·태그·누락 필드를 자동 합성합니다. 수동 메타데이터는 변경하지 않습니다.';
  if (!await showConfirmDialog({ title:rediscoverAll ? '전체 메타데이터 재탐색' : '웹 메타데이터 전체 갱신', message:confirmMessage, confirmLabel:rediscoverAll ? '전체 재탐색' : '전체 갱신', returnFocus:document.getElementById('metadata-collect-all-btn') })) return;
  const button = document.getElementById('metadata-collect-all-btn');
  if (button) button.disabled = true;
  try {
    const response = await api.refreshAllMetadata({ providerIds:enabledProviders, rediscoverAll });
    if (!response.job) toast(rediscoverAll ? '전체 재탐색 대상으로 등록할 작품이 없습니다.' : '갱신할 웹 메타데이터 작품이 없습니다. 수동 메타데이터는 보호됩니다.');
    else toast(`${Number(response.count||0).toLocaleString()}개 작품의 ${rediscoverAll ? '전체 재탐색' : '전체 메타데이터 갱신/합성'} 작업을 ${response.reused ? '이어갑니다' : '등록했습니다'}.`);
    await refreshOverview();
    selectTab('jobs');
  } catch (error) { toast(`전체 메타데이터 갱신 실패: ${error.message || error}`,true); }
  finally { updateSummary(); }
}

async function applyPendingCandidates() {
  if (!page.metadataAvailableForLocale) return toast('한국어 사이트 언어에서만 메타데이터 공급자를 사용할 수 있습니다.',true);
  if (activeMetadataOperation()) return toast('다른 전체 메타데이터 작업이 이미 진행 중입니다.',true);
  if (!await showConfirmDialog({ title:'신뢰 후보 일괄 적용', message:'현재 접근 가능한 서재의 신뢰 후보를 일괄 적용하고, 이미 적용된 웹 메타데이터도 보유 후보로 다시 자동 합성할까요?\n수동 메타데이터는 변경하지 않습니다.', confirmLabel:'일괄 적용', returnFocus:document.getElementById('metadata-apply-pending-btn') })) return;
  const button = document.getElementById('metadata-apply-pending-btn');
  if (button) button.disabled = true;
  try {
    const response = await api.applyPendingMetadata();
    const manual = Number(response.manualReview)||0;
    const manualText = manual ? ` 기준 미달 또는 불확실 후보 ${manual.toLocaleString()}건은 검토 대기로 유지합니다.` : '';
    if (!response.job) toast(`자동 합성하거나 적용할 신뢰 후보가 없습니다.${manualText}`);
    else toast(`${Number(response.count||0).toLocaleString()}개 작품의 후보 자동 합성/적용 작업을 ${response.reused ? '이어갑니다' : '등록했습니다'}.${manualText}`);
    await refreshOverview();
    selectTab('jobs');
  } catch (error) { toast(`후보 자동 합성/적용 실패: ${error.message || error}`,true); }
  finally { updateSummary(); }
}

  return { collectMissing, refreshAllMetadata, applyPendingCandidates };
}
