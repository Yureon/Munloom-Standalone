import { metadataNode as node } from './metadata-page-view-helpers.mjs';

export function metadataJobRenderSignature(job) {
    return JSON.stringify([
      job?.status || '', job?.message || '', job?.cursor || 0, job?.total || 0, job?.progress || 0,
      job?.succeeded || 0, job?.autoApplied || 0, job?.candidateOnly || job?.pendingCandidates || 0, job?.failed || 0, job?.empty || 0, job?.retriedItems || 0, job?.itemRetryAttempts || 0, job?.actionRequiredFailures || 0,
      job?.appliedCount || 0, job?.skipped || 0, job?.manualReview || 0, job?.lastError || '', job?.lastErrorCode || '', job?.failureClass || '', job?.actionRequired || false, job?.retryExhausted || false, job?.nextAttemptAt || 0, job?.updatedAt || '',
      job?.retryableFailureCount || 0,
      Array.isArray(job?.recentFailures) ? job.recentFailures.slice(-50) : []
    ]);
  }

export function renderJobCard(job, openFailureIds = new Set()) {
    const collectBulk = job.type === 'collect-bulk';
    const applyBulk = job.type === 'apply-pending-bulk';
    const bulk = collectBulk || applyBulk;
    const processed = Number(job.cursor)||0;
    const total = Number(job.total)||0;
    const progress = bulk && total ? Math.max(0,Math.min(100,Math.round((processed/total)*100))) : Math.round((Number(job.progress)||0)*100);
    const refreshBulk = collectBulk && (job.mode === 'refresh' || job.bulkScope === 'refresh-all');
    const rediscoverBulk = refreshBulk && job.rediscoverAll === true;
    const title = applyBulk ? '메타데이터 후보 자동 합성/적용' : rediscoverBulk ? '서재 전체 메타데이터 재탐색' : refreshBulk ? '서재 전체 메타데이터 갱신/합성' : collectBulk ? '서재 전체 미수집 작품 수집' : (job.novel?.title || job.type || job.id);
    const stats = applyBulk
      ? `처리 ${processed.toLocaleString()}/${total.toLocaleString()} · 적용 ${Number(job.appliedCount||0).toLocaleString()} · 건너뜀 ${Number(job.skipped||0).toLocaleString()} · 검토 대기 ${Number(job.manualReview||0).toLocaleString()} · 실패 ${Number(job.failed||0).toLocaleString()}`
      : `처리 ${processed.toLocaleString()}/${total.toLocaleString()} · 성공 ${Number(job.succeeded||0).toLocaleString()} · 자동 적용 ${Number(job.autoApplied||0).toLocaleString()} · 검토 대기 ${Number(job.candidateOnly||job.pendingCandidates||0).toLocaleString()} · 실패 ${Number(job.failed||0).toLocaleString()}${Number(job.actionRequiredFailures||0) ? ` (조치 필요 ${Number(job.actionRequiredFailures).toLocaleString()})` : ''} · 재시도 작품 ${Number(job.retriedItems||0).toLocaleString()} · 후보 없음 ${Number(job.empty||0).toLocaleString()}`;
    return node('article',{ class:`metadata-job-card${bulk ? ' metadata-job-card-bulk' : ''}`, dataset:{ jobId:job.id } },[
      node('div',{ class:'metadata-job-copy' },[
        node('strong',{ text:title }),
        node('span',{ text:`${job.status} · ${job.message || ''}` }),
        bulk ? node('div',{ class:'metadata-job-progress', role:'progressbar', 'aria-valuemin':'0', 'aria-valuemax':'100', 'aria-valuenow':String(progress) },[node('span',{ style:`width:${progress}%` })]) : null,
        bulk ? node('small',{ text:stats }) : job.lastError ? node('small',{ text:`${job.actionRequired ? '사용자 조치 필요 · ' : job.failureClass === 'retryable-exhausted' ? '재시도 한도 초과 · ' : job.failureClass === 'permanent' ? '재시도 안 함 · ' : ''}${job.lastErrorCode ? `${job.lastErrorCode} · ` : ''}${job.lastError}` }) : node('small',{ text:job.updatedAt || job.createdAt || '' }),
        bulk && Array.isArray(job.recentFailures) && job.recentFailures.length ? node('details',{ class:'metadata-job-failures', open:openFailureIds.has(String(job.id || '')) },[
          node('summary',{ text:`최근 실패 ${job.recentFailures.length}건 보기` }),
          node('div',{ class:'metadata-job-failure-list' },job.recentFailures.slice(-50).reverse().map(item => node('div',{ class:'metadata-job-failure-item' },[
            node('strong',{ text:item.title || item.novelId || '작품' }),
            node('span',{ text:item.message || item.code || '수집 실패' }),
            item.failureClass ? node('small',{ text:`분류 ${item.failureClass}${item.actionRequired ? ' · 사용자 조치 필요' : ''}${Number(item.itemAttempts) > 1 ? ` · 작품 시도 ${item.itemAttempts}회` : ''}` }) : null,
            ...(Array.isArray(item.attempts) ? item.attempts.map(attempt => node('small',{ text:`${attempt.providerName || attempt.providerId || '-'} · ${attempt.stage || attempt.status || '-'} · ${attempt.error || attempt.message || attempt.code || ''}` })) : [])
          ])))
        ]) : null
      ]),
      collectBulk && Number(job.retryableFailureCount) > 0 && ['completed','failed','cancelled'].includes(job.status)
        ? node('button',{type:'button',class:'metadata-page-button',dataset:{retryFailedJobId:job.id},text:`실패 ${job.retryableFailureCount}건 재시도`})
        : null,
      ['queued','running'].includes(job.status) ? node('button',{ type:'button', class:'metadata-page-button', dataset:{ cancelJobId:job.id }, text:'취소' }) : null
    ]);
  }

export function captureJobRenderFocus(target) {
    const focusedJob = document.activeElement instanceof Element ? document.activeElement.closest('[data-job-id]') : null;
    const focusedCancel = document.activeElement instanceof Element ? document.activeElement.closest('[data-cancel-job-id]') : null;
    return {
      openFailureIds:new Set(Array.from(target.querySelectorAll('[data-job-id] .metadata-job-failures[open]')).map(details => String(details.closest('[data-job-id]')?.dataset?.jobId || '')).filter(Boolean)),
      focusedJobId:String(focusedJob?.dataset?.jobId || ''),
      focusedCancelId:String(focusedCancel?.dataset?.cancelJobId || '')
    };
  }

export function restoreJobRenderFocus(target, state) {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && document.contains(active)) return;
      if (state.focusedCancelId) target.querySelector(`[data-cancel-job-id="${state.focusedCancelId}"]`)?.focus?.({ preventScroll:true });
      else if (state.focusedJobId) target.querySelector(`[data-job-id="${state.focusedJobId}"] summary`)?.focus?.({ preventScroll:true });
    });
  }

