import { createMetadataActivePoll } from './metadata-wait-policy.mjs';
import { setSiteLanguageText as setText, setSiteLanguageAttribute as setAttribute } from './settings/site-language-runtime.mjs';
import { cleanMetadataText as cleanText } from './metadata-page-view-helpers.mjs';

export const METADATA_JOB_SUMMARY_RUNTIME_PASS = 'v865-metadata-job-summary-runtime-pass';

export function createMetadataPageJobSummaryRuntime({
  page,
  api,
  terminalStatuses,
  toast,
  syncDetailCollectionLock,
  syncWorkFilterControls,
  manualCoverLimitBytes,
  getHistoryRuntime,
  onCollectionJobsSettled
} = {}) {
  if (!page || !api) throw new TypeError('metadata job summary runtime requires page and api');
  const TERMINAL = terminalStatuses instanceof Set ? terminalStatuses : new Set(['completed','failed','cancelled']);

  function historyRuntime() {
    return typeof getHistoryRuntime === 'function' ? getHistoryRuntime() : null;
  }

  function activeBulkJob(type = 'collect-bulk') {
    return page.jobs.find(job => job.type === type && !TERMINAL.has(job.status)) || null;
  }

  function activeMetadataOperation() {
    return activeBulkJob('apply-pending-bulk') || activeBulkJob('collect-bulk');
  }

  function updateSummary() {
    const enabled = page.metadataAvailableForLocale ? page.providers.filter(provider => provider.enabled).length : 0;
    const providers = document.getElementById('metadata-summary-providers');
    setText(providers, page.metadataAvailableForLocale ? `${enabled}/${page.providers.length}` : '0/0');
    const queued = document.getElementById('metadata-summary-queued');
    setText(queued, String(page.queue.queued ?? page.jobs.filter(job=>job.status==='queued').length));
    const running = document.getElementById('metadata-summary-running');
    setText(running, String(page.queue.running ?? page.jobs.filter(job=>job.status==='running').length));
    const failed = document.getElementById('metadata-summary-failed');
    setText(failed, page.jobsHistoryLoaded === true ? String(page.jobs.filter(job=>job.status==='failed').length) : '—');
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

  function beginMetadataJobsRequest() {
    page.jobsController?.abort?.();
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    page.jobsController = controller;
    page.jobsRequestKind = 'active';
    const serial = ++page.jobsSerial;
    return { controller, serial };
  }

  function metadataJobsRequestStillCurrent(serial, controller) {
    return serial === page.jobsSerial && page.jobsController === controller && !controller?.signal.aborted;
  }

  function finishMetadataJobsRequest(serial, controller) {
    if (serial === page.jobsSerial && page.jobsController === controller) { page.jobsController = null; page.jobsRequestKind = ''; }
  }

  function mergeActiveJobs(payload) {
    const incoming = Array.isArray(payload?.jobs) ? payload.jobs : [];
    const active = new Set(page.jobs.filter(job => !TERMINAL.has(job.status)).map(job => String(job.id)));
    const settled = incoming.some(job => active.has(String(job.id)) && TERMINAL.has(job.status) && job.mode !== 'cover-retry');
    if (page.jobsHistoryLoaded === true) {
      const byId = new Map(page.jobs.map(job => [String(job.id || ''), job]));
      for (const job of incoming) byId.set(String(job.id || ''), job);
      page.jobs = Array.from(byId.values()).sort((a,b)=>String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    } else {
      page.jobs = incoming;
      page.jobsTotal = incoming.length;
      page.jobsNextCursor = '';
    }
    page.queue = payload?.queue || page.queue;
    const runtime = historyRuntime();
    runtime?.syncMetadataJobControls?.();
    runtime?.patchPolledJobs?.(incoming);
    if (settled && typeof onCollectionJobsSettled === 'function') onCollectionJobsSettled();
  }

  function activeRequestIds() {
    return page.jobs.filter(job => !TERMINAL.has(job.status)).map(job => String(job.id || '')).filter(Boolean).slice(0,100);
  }

  async function refreshOverview() {
    const overviewSerial = ++page.overviewSerial;
    let refreshed=true;
    const preserveHistory = page.jobsController && page.jobsRequestKind === 'history';
    const { controller, serial:jobsSerial } = preserveHistory ? {} : beginMetadataJobsRequest();
    const activeIds = activeRequestIds();
    const [providersResult,jobsResult] = await Promise.allSettled([
      api.metadataProviders(),
      preserveHistory ? Promise.resolve(null) : api.metadataJobs(100, { activeOnly:true, jobIds:activeIds, ...(controller ? { signal:controller.signal } : {}) })
    ]);
    if (overviewSerial === page.overviewSerial) {
      if (providersResult.status === 'fulfilled') {
        const providersPayload = providersResult.value;
        page.metadataAvailableForLocale = providersPayload.metadataAvailableForLocale !== false;
        page.requestedSiteLanguage = cleanText(providersPayload.requestedSiteLanguage || page.requestedSiteLanguage || 'ko',40);
        page.providers = page.metadataAvailableForLocale && Array.isArray(providersPayload.providers) ? providersPayload.providers : [];
        page.manualCoverMaxBytes = manualCoverLimitBytes(providersPayload);
        page.queue = providersPayload.queue || page.queue || {};
        page.featurePermissions=providersPayload.featurePermissions;
        if (typeof providersPayload.canEdit === 'boolean') page.canEdit = providersPayload.canEdit;
        syncWorkFilterControls();
      } else {
        refreshed=false;
        toast(`공급자 상태 불러오기 실패: ${providersResult.reason?.message || providersResult.reason}`,true,{ retry:refreshOverview });
      }
    }
    if (!preserveHistory && metadataJobsRequestStillCurrent(jobsSerial,controller)) {
      if (jobsResult.status === 'fulfilled') {
        mergeActiveJobs(jobsResult.value);
        if (page.canEdit == null) page.canEdit = true;
      } else if (jobsResult.reason?.name === 'AbortError') {
        // A newer jobs request owns the active snapshot.
      } else if (Number(jobsResult.reason?.status) === 403) { if (!page.featurePermissions) page.canEdit = false; }
      else {
        refreshed=false;
        toast(`작업 상태 불러오기 실패: ${jobsResult.reason?.message || jobsResult.reason}`,true,{ retry:refreshOverview });
      }
      finishMetadataJobsRequest(jobsSerial,controller);
    }
    if (overviewSerial !== page.overviewSerial) return false;
    updateSummary();
    syncDetailCollectionLock();
    schedulePoll();
    return refreshed;
  }

  async function refreshJobsOnly({ silent = false } = {}) {
    if (page.jobsController && page.jobsRequestKind === 'history') { schedulePoll(); return false; }
    const { controller, serial } = beginMetadataJobsRequest();
    try {
      const jobsPayload = await api.metadataJobs(100, { activeOnly:true, jobIds:activeRequestIds(), ...(controller ? { signal:controller.signal } : {}) });
      if (!metadataJobsRequestStillCurrent(serial,controller)) return false;
      mergeActiveJobs(jobsPayload);
      if(page.canEdit==null)page.canEdit = true;
      updateSummary();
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
    beginMetadataJobsRequest,
    metadataJobsRequestStillCurrent,
    finishMetadataJobsRequest,
    refreshOverview,
    refreshJobsOnly,
    schedulePoll
  };
}
