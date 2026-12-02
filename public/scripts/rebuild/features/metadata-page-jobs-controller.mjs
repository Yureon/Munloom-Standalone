import { metadataJobRenderSignature, renderJobCard, captureJobRenderFocus, restoreJobRenderFocus } from './metadata-job-cards.mjs';
import { patchMetadataJobCard } from './metadata-job-card-patch.mjs';
import { createMetadataActivePoll } from './metadata-wait-policy.mjs';
import { setSiteLanguageText as setText, setSiteLanguageAttribute as setAttribute } from './settings/site-language-runtime.mjs';
import { pruneMetadataJobRenderSignatures } from './metadata-job-render-cache.mjs';
import { metadataNode as node, cleanMetadataText as cleanText } from './metadata-page-view-helpers.mjs';

export const METADATA_PAGE_JOBS_CONTROLLER_PASS = 'v825-metadata-page-jobs-controller-pass';

export function createMetadataPageJobsController({
  page,
  api,
  terminalStatuses,
  toast,
  syncDetailCollectionLock,
  syncWorkFilterControls,
  manualCoverLimitBytes
} = {}) {
  if (!page || !api) throw new TypeError('metadata page jobs controller requires page and api');
  const TERMINAL = terminalStatuses instanceof Set ? terminalStatuses : new Set(['completed','failed','cancelled']);

  function activeBulkJob(type = 'collect-bulk') {
    return page.jobs.find(job => job.type === type && !TERMINAL.has(job.status)) || null;
  }

  function activeMetadataOperation() {
    return activeBulkJob('apply-pending-bulk') || activeBulkJob('collect-bulk');
  }

  function updateSummary() {
    const enabled = page.metadataAvailableForLocale ? page.providers.filter(provider => provider.enabled).length : 0;
    setText(document.getElementById('metadata-summary-providers'), page.metadataAvailableForLocale ? `${enabled}/${page.providers.length}` : '0/0');
    setText(document.getElementById('metadata-summary-queued'), String(page.queue.queued ?? page.jobs.filter(job=>job.status==='queued').length));
    setText(document.getElementById('metadata-summary-running'), String(page.queue.running ?? page.jobs.filter(job=>job.status==='running').length));
    setText(document.getElementById('metadata-summary-failed'), String(page.jobs.filter(job=>job.status==='failed').length));
    const collectBulk = activeBulkJob('collect-bulk');
    const refreshBulk = collectBulk && (collectBulk.mode === 'refresh' || collectBulk.bulkScope === 'refresh-all') ? collectBulk : null;
    const rediscoverBulk = refreshBulk && refreshBulk.rediscoverAll === true ? refreshBulk : null;
    const applyBulk = activeBulkJob('apply-pending-bulk');
    const operation = applyBulk || collectBulk;
    const state = document.getElementById('metadata-work-bulk-state');
    setText(state, applyBulk
      ? `후보 적용 ${Number(applyBulk.cursor||0).toLocaleString()}/${Number(applyBulk.total||0).toLocaleString()} · 적용 ${Number(applyBulk.appliedCount||0).toLocaleString()} · ${applyBulk.status}`
      : collectBulk
        ? `${rediscoverBulk ? '전체 재탐색' : refreshBulk ? '전체 갱신' : '전체 수집'} ${Number(collectBulk.cursor||0).toLocaleString()}/${Number(collectBulk.total||0).toLocaleString()} · 자동 합성 ${Number(collectBulk.autoApplied||0).toLocaleString()} · 검토 대기 ${Number(collectBulk.candidateOnly||collectBulk.pendingCandidates||0).toLocaleString()} · ${collectBulk.status}`
        : '대기 중인 전체 작업 없음');
    const bulkDisabledReason = !page.metadataAvailableForLocale
      ? '한국어 사이트 언어에서만 메타데이터 공급자를 사용할 수 있습니다.'
      : page.featurePermissions?.metadataCollect === false
        ? '메타데이터 편집 권한이 필요합니다.'
        : operation
          ? '다른 전체 메타데이터 작업이 진행 중입니다. 완료하거나 취소한 뒤 다시 실행하세요.'
          : '';
    for (const id of ['metadata-collect-all-btn','metadata-collect-missing-btn','metadata-apply-pending-btn']) {
      const button = document.getElementById(id);
      if (!button) continue;
      if(id==='metadata-apply-pending-btn'&&page.featurePermissions){button.disabled=!page.metadataAvailableForLocale||!!operation||page.featurePermissions.metadataEdit===false;continue;}
      if (button.disabled !== !!bulkDisabledReason) button.disabled = !!bulkDisabledReason;
      setAttribute(button, 'title', bulkDisabledReason);
    }
    const bulkReason = document.getElementById('metadata-bulk-disabled-reason');
    if (bulkReason) { setText(bulkReason, bulkDisabledReason); if (bulkReason.hidden !== !bulkDisabledReason) bulkReason.hidden = !bulkDisabledReason; }
    const rediscoverToggle = document.getElementById('metadata-rediscover-all-toggle');
    const rediscoverDisabled = !page.metadataAvailableForLocale || page.featurePermissions?.metadataCollect === false || !!operation;
    if (rediscoverToggle && rediscoverToggle.disabled !== rediscoverDisabled) rediscoverToggle.disabled = rediscoverDisabled;
    document.getElementById('metadata-bulk-banner')?.classList.toggle('active',!!operation);
  }

  function metadataJobRequestOptions(cursor = '') {
    return {
      cursor,
      status:page.jobStatusFilter,
      provider:page.jobProviderFilter,
      type:page.jobTypeFilter,
      query:page.jobQuery
    };
  }

  function syncMetadataJobControls() {
    const status = document.getElementById('metadata-jobs-status');
    const provider = document.getElementById('metadata-jobs-provider');
    const type = document.getElementById('metadata-jobs-type');
    const query = document.getElementById('metadata-jobs-query');
    if (status) status.value = page.jobStatusFilter;
    if (type) type.value = page.jobTypeFilter;
    if (query && document.activeElement !== query) query.value = page.jobQuery;
    if (provider) {
      const current = page.jobProviderFilter;
      const definitions = [{value:'',label:'전체'}, ...page.providers.map(item => ({value:String(item.id || ''),label:item.name || item.id || 'Provider'}))];
      let options = Array.from(provider.options || []);
      if (options.length !== definitions.length || options.some((option,index) => option.value !== definitions[index].value)) {
        options = definitions.map(item => node('option',{value:item.value}));
        provider.replaceChildren(...options);
      }
      options.forEach((option,index) => setText(option,definitions[index].label));
      if (provider.value !== current) provider.value = current;
      if (provider.value !== current) { page.jobProviderFilter = ''; provider.value = ''; }
    }
    const state = document.getElementById('metadata-jobs-result-state');
    setText(state, `${Number(page.jobs.length || 0).toLocaleString('ko-KR')}개 표시${Number.isFinite(Number(page.jobsTotal)) ? ` · 전체 ${Number(page.jobsTotal || 0).toLocaleString('ko-KR')}개` : ''}`);
    const more = document.getElementById('metadata-jobs-more');
    if (more) { if (more.hidden !== !page.jobsNextCursor) more.hidden = !page.jobsNextCursor; if (more.disabled) more.disabled = false; }
  }

  function beginMetadataJobsRequest() {
    page.jobsController?.abort?.();
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    page.jobsController = controller;
    page.jobsRequestKind = 'history';
    const serial = ++page.jobsSerial;
    return { controller, serial };
  }

  function metadataJobsRequestStillCurrent(serial, controller) {
    return serial === page.jobsSerial && page.jobsController === controller && !controller?.signal.aborted;
  }

  function finishMetadataJobsRequest(serial, controller) {
    if (serial === page.jobsSerial && page.jobsController === controller) { page.jobsController = null; page.jobsRequestKind = ''; }
  }

  function applyMetadataJobsPayload(payload, { append = false } = {}) {
    const incoming = Array.isArray(payload?.jobs) ? payload.jobs : [];
    if (append) {
      const merged = new Map(page.jobs.map(job => [String(job.id || ''), job]));
      for (const job of incoming) merged.set(String(job.id || ''), job);
      page.jobs = Array.from(merged.values());
    } else page.jobs = incoming;
    page.jobsNextCursor = String(payload?.nextCursor || '');
    if (payload?.activePoll !== true) page.jobsHistoryLoaded = true;
    page.jobsTotal = Number.isFinite(Number(payload?.total)) ? Number(payload.total) : page.jobs.length;
    page.queue = payload?.queue || page.queue;
    syncMetadataJobControls();
  }

  async function loadMetadataJobs({ append = false, silent = false } = {}) {
    const cursor = append ? page.jobsNextCursor : '';
    if (append && !cursor) return false;
    window.clearTimeout(page.pollTimer);
    page.pollTimer = 0;
    const { controller, serial } = beginMetadataJobsRequest();
    const more = document.getElementById('metadata-jobs-more');
    if (more && append) { more.disabled = true; more.textContent = '불러오는 중…'; }
    try {
      const payload = await api.metadataJobs(50, { ...metadataJobRequestOptions(cursor), ...(controller ? { signal:controller.signal } : {}) });
      if (!metadataJobsRequestStillCurrent(serial,controller)) return false;
      applyMetadataJobsPayload(payload,{ append });
      if(page.canEdit==null)page.canEdit = true;
      renderJobs();
      updateSummary();
      syncDetailCollectionLock();
      schedulePoll();
      return true;
    } catch (error) {
      if (!metadataJobsRequestStillCurrent(serial,controller) || error?.name === 'AbortError') return false;
      if (Number(error?.status) === 403) { if (!page.featurePermissions) page.canEdit = false; }
      else if (!silent) toast(`작업 이력 불러오기 실패: ${error?.message || error}`,true,{ retry:()=>loadMetadataJobs({ append:false }) });
      schedulePoll();
      return false;
    } finally {
      if (more && metadataJobsRequestStillCurrent(serial,controller)) { more.disabled = false; more.textContent = '이전 작업 더 보기'; }
      finishMetadataJobsRequest(serial,controller);
    }
  }

  function renderJobs() {
    const target = document.getElementById('metadata-jobs-list');
    if (!target) return;
    const state = captureJobRenderFocus(target);
    const existing = new Map([...target.querySelectorAll('[data-job-id]')].map(card => [card.dataset.jobId,card]));
    const cards = page.jobs.map(job => {
      const id=String(job.id||''),signature=metadataJobRenderSignature(job),previous=existing.get(id);
      const card=previous&&page.jobRenderSignatures.get(id)===signature?previous:
        previous?patchMetadataJobCard(previous,renderJobCard(job,state.openFailureIds)):renderJobCard(job,state.openFailureIds);
      page.jobRenderSignatures.set(id,signature);
      return card;
    });
    const retained=new Set(cards);
    for(const card of [...target.children])if(!retained.has(card))card.remove();
    let cursor=target.firstElementChild;
    for(const card of cards){if(card===cursor)cursor=cursor.nextElementSibling;else target.insertBefore(card,cursor);}
    if(!cards.length)target.append(node('div',{class:'metadata-page-empty',text:'수집 작업이 없습니다.'}));
    pruneMetadataJobRenderSignatures(page.jobRenderSignatures,page.jobs);
    restoreJobRenderFocus(target,state);
  }

  function patchPolledJobs(refreshed = []) {
    const target = document.getElementById('metadata-jobs-list');
    if (!target) return;
    if (!page.jobs.length) return renderJobs();
    const state = captureJobRenderFocus(target);
    target.querySelector('.metadata-page-empty')?.remove?.();
    const incoming = Array.isArray(refreshed) ? refreshed : [];
    for (let index = incoming.length - 1; index >= 0; index -= 1) {
      const job = incoming[index];
      const id = String(job?.id || '');
      if (!id) continue;
      const signature = metadataJobRenderSignature(job);
      let card = Array.from(target.querySelectorAll('[data-job-id]')).find(item => String(item.dataset.jobId || '') === id) || null;
      if (!card || page.jobRenderSignatures.get(id) !== signature) {
        const replacement = renderJobCard(job,state.openFailureIds);
        card = card ? patchMetadataJobCard(card,replacement) : replacement;
        page.jobRenderSignatures.set(id,signature);
      }
      if (!card.isConnected) target.append(card);
    }
    let cursor = target.firstElementChild;
    const cards = new Map([...target.querySelectorAll('[data-job-id]')].map(card => [card.dataset.jobId,card]));
    for (const job of page.jobs) {
      const card = cards.get(String(job.id || ''));
      if (!card) continue;
      if (card === cursor) cursor = cursor.nextElementSibling;
      else target.insertBefore(card,cursor);
    }
    pruneMetadataJobRenderSignatures(page.jobRenderSignatures,page.jobs);
    restoreJobRenderFocus(target,state);
  }

  async function refreshOverview() {
    const overviewSerial = ++page.overviewSerial;
    const { controller, serial:jobsSerial } = beginMetadataJobsRequest();
    const [providersResult,jobsResult] = await Promise.allSettled([
      api.metadataProviders(),
      api.metadataJobs(50, { ...metadataJobRequestOptions(''), ...(controller ? { signal:controller.signal } : {}) })
    ]);
    if (overviewSerial === page.overviewSerial) {
      if (providersResult.status === 'fulfilled') {
        const providersPayload = providersResult.value;
        page.metadataAvailableForLocale = providersPayload.metadataAvailableForLocale !== false;
        page.requestedSiteLanguage = cleanText(providersPayload.requestedSiteLanguage || page.requestedSiteLanguage || 'ko',40);
        page.providers = page.metadataAvailableForLocale && Array.isArray(providersPayload.providers) ? providersPayload.providers : [];
        page.manualCoverMaxBytes = manualCoverLimitBytes(providersPayload);
        page.queue = providersPayload.queue || {};
        syncWorkFilterControls();
      } else toast(`공급자 상태 불러오기 실패: ${providersResult.reason?.message || providersResult.reason}`,true,{ retry:refreshOverview });
    }
    if (metadataJobsRequestStillCurrent(jobsSerial,controller)) {
      if (jobsResult.status === 'fulfilled') {
        applyMetadataJobsPayload(jobsResult.value,{ append:false });
        if(page.canEdit==null)page.canEdit = true;
      } else if (jobsResult.reason?.name === 'AbortError') {
        // A newer filtered/manual jobs request owns the list.
      } else if (Number(jobsResult.reason?.status) === 403) { if (!page.featurePermissions) page.canEdit = false; }
      else toast(`작업 상태 불러오기 실패: ${jobsResult.reason?.message || jobsResult.reason}`,true,{ retry:refreshOverview });
      finishMetadataJobsRequest(jobsSerial,controller);
    }
    if (overviewSerial !== page.overviewSerial) return;
    updateSummary(); renderJobs(); syncDetailCollectionLock(); schedulePoll();
  }

  async function refreshJobsOnly({ silent = false } = {}) {
    if (page.jobsController && page.jobsRequestKind === 'history') { schedulePoll(); return false; }
    const { controller, serial } = beginMetadataJobsRequest();
    try {
      const activeIds = page.jobs.filter(job => !TERMINAL.has(job.status)).map(job => String(job.id || '')).filter(Boolean).slice(0,100);
      const jobsPayload = await api.metadataJobs(50, { ...metadataJobRequestOptions(''), activeOnly:true, jobIds:activeIds, ...(controller ? { signal:controller.signal } : {}) });
      if (!metadataJobsRequestStillCurrent(serial,controller)) return false;
      const refreshed = Array.isArray(jobsPayload.jobs) ? jobsPayload.jobs : [];
      const byId = new Map(page.jobs.map(job => [String(job.id || ''), job]));
      for (const job of refreshed) byId.set(String(job.id || ''), job);
      page.jobs = Array.from(byId.values()).sort((a,b)=>String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      if (jobsPayload.activePoll !== true) page.jobsTotal = Number.isFinite(Number(jobsPayload.total)) ? Number(jobsPayload.total) : page.jobsTotal;
      page.queue = jobsPayload.queue || page.queue;
      if(page.canEdit==null)page.canEdit = true;
      syncMetadataJobControls();
      updateSummary();
      patchPolledJobs(refreshed);
      syncDetailCollectionLock();
      schedulePoll();
      return true;
    } catch (error) {
      if (!metadataJobsRequestStillCurrent(serial,controller) || error?.name === 'AbortError') return false;
      if (Number(error?.status) === 403) { if (!page.featurePermissions) page.canEdit = false; }
      else if (!silent) toast(`작업 상태 불러오기 실패: ${error?.message || error}`,true);
      schedulePoll();
      return false;
    } finally {
      finishMetadataJobsRequest(serial,controller);
    }
  }

  const activePoll = createMetadataActivePoll(page);
  function schedulePoll() {
    activePoll.schedule(refreshJobsOnly, () => page.jobs.some(job => !TERMINAL.has(job.status)));
  }

  return {
    activeBulkJob,
    activeMetadataOperation,
    updateSummary,
    metadataJobRequestOptions,
    syncMetadataJobControls,
    beginMetadataJobsRequest,
    metadataJobsRequestStillCurrent,
    finishMetadataJobsRequest,
    applyMetadataJobsPayload,
    loadMetadataJobs,
    metadataJobRenderSignature,
    renderJobCard,
    renderJobs,
    patchPolledJobs,
    refreshOverview,
    refreshJobsOnly,
    schedulePoll
  };
}
