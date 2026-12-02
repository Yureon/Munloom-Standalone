import {localizedFileInput,syncLocalizedFileInput} from '../core/localized-file-input.mjs';
import { coverThumbnailUrl } from '../core/cover-assets.mjs';
import { metadataComparison, metadataFieldChanged } from './metadata-comparison.mjs';
import { createEl, installImageFallback } from '../core/utils.mjs';
import { activateModalFocus } from './ui/modal-focus-manager.mjs';
import { showConfirmDialog } from './ui/dialog-prompts.mjs';
import { pollForegroundStatus } from '../core/foreground-poll.mjs';

export const LIBRARY_METADATA_RUNTIME_PASS = 'v578-library-metadata-runtime-bulk-pass';
export const LIBRARY_METADATA_LOCALE_PASS = 'v643-library-metadata-locale-pass';
export const LIBRARY_METADATA_MANUAL_EDIT_PASS = 'v630-library-metadata-manual-candidate-delete-pass';

const FIELD_LABELS = Object.freeze({
  title:'제목', author:'작가', synopsis:'소개글', genres:'장르', tags:'태그',
  publicationStatus:'연재 상태', publicationYear:'출간 연도', sourceLanguage:'언어', cover:'표지'
});
const TERMINAL_JOB = new Set(['completed','failed','cancelled']);
let activeController = null;

export const LIBRARY_METADATA_DIRTY_GUARD_PASS = 'v734-library-metadata-dirty-guard-pass';
export const LIBRARY_METADATA_DRAFT_GUARD_PASS = 'v744-library-metadata-draft-guard-pass';
export const LIBRARY_METADATA_JOB_LOCK_PASS = 'v744-library-metadata-job-lock-pass';

function manualFileKey(file) {
  return file ? [String(file.name || ''), Number(file.size) || 0, Number(file.lastModified) || 0].join(':') : '';
}

function captureManualDraft(root = document, fallbackFile = null) {
  const form = root?.querySelector?.('[data-metadata-manual-form]');
  if (!form) return null;
  const fields = Object.fromEntries(Array.from(form.querySelectorAll('[data-metadata-manual-field]')).map(node => [String(node.dataset.metadataManualField || ''), String(node.value || '')]));
  const clears = Object.fromEntries(Array.from(form.querySelectorAll('[data-metadata-manual-clear-field]')).map(node => [String(node.dataset.metadataManualClearField || ''), !!node.checked]));
  const inputFile = form.querySelector('[data-metadata-manual-cover-file]')?.files?.[0] || null;
  const file = inputFile || fallbackFile || null;
  return { fields, clears, file, fileKey:manualFileKey(file), open:!!form.open };
}


function manualDraftChanged(draft, baseline) {
  if (!draft || !baseline) return false;
  const fieldNames = new Set([...Object.keys(draft.fields || {}), ...Object.keys(baseline.fields || {})]);
  for (const name of fieldNames) if (String(draft.fields?.[name] ?? '') !== String(baseline.fields?.[name] ?? '')) return true;
  const clearNames = new Set([...Object.keys(draft.clears || {}), ...Object.keys(baseline.clears || {})]);
  for (const name of clearNames) if (!!draft.clears?.[name] !== !!baseline.clears?.[name]) return true;
  return String(draft.fileKey || '') !== String(baseline.fileKey || '');
}

function restoreManualDraft(root, draft, baseline, controller) {
  const form = root?.querySelector?.('[data-metadata-manual-form]');
  if (!form || !draft || !baseline) return;
  form.open = !!draft.open;
  for (const input of Array.from(form.querySelectorAll('[data-metadata-manual-field]'))) {
    const name = String(input.dataset.metadataManualField || '');
    if (String(draft.fields?.[name] ?? '') !== String(baseline.fields?.[name] ?? '')) input.value = String(draft.fields?.[name] ?? '');
  }
  for (const input of Array.from(form.querySelectorAll('[data-metadata-manual-clear-field]'))) {
    const name = String(input.dataset.metadataManualClearField || '');
    if (!!draft.clears?.[name] !== !!baseline.clears?.[name]) input.checked = !!draft.clears?.[name];
  }
  const fileChanged = String(draft.fileKey || '') !== String(baseline.fileKey || '');
  controller.manualDraftFile = fileChanged ? draft.file || null : null;
  const fileInput = form.querySelector('[data-metadata-manual-cover-file]');
  if (fileChanged && draft.file && fileInput && typeof DataTransfer === 'function') {
    try { const transfer = new DataTransfer(); transfer.items.add(draft.file); fileInput.files = transfer.files; syncLocalizedFileInput(fileInput); } catch {}
  }
  if (fileChanged && draft.file && fileInput && !fileInput.files?.length) {
    const note = createEl('small', { class:'metadata-manual-preserved-file', text:`선택 유지: ${draft.file.name || '표지 이미지'}` });
    fileInput.after(note);
  }
}

function metadataManualDirty(controller) {
  if (!controller || controller.closed || !controller.manualBaseline) return false;
  return manualDraftChanged(captureManualDraft(document, controller.manualDraftFile), controller.manualBaseline);
}

function text(value, max = 4000) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}


function manualCoverLimitBytes(source = null) {
  const raw = Number(source?.manualCoverMaxBytes);
  return Number.isFinite(raw) ? Math.max(64 * 1024, Math.min(20 * 1024 * 1024, Math.trunc(raw))) : 5 * 1024 * 1024;
}

function formatByteLimit(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value >= 1024 * 1024) return `${Math.round(value / (1024 * 1024) * 10) / 10}MB`;
  return `${Math.round(value / 1024)}KB`;
}

function autoApplyPercent(source) {
  const provider = Array.isArray(source) ? source.find(item => Number.isFinite(Number(item?.autoApplyThreshold))) || source[0] : source;
  const raw = Number(provider?.autoApplyThresholdPercent ?? (Number(provider?.autoApplyThreshold) * 100));
  return Number.isFinite(raw) ? `${Math.round(raw * 10) / 10}%` : '95%';
}

function button(label, action, extra = {}) {
  return createEl('button', { type:'button', class:`metadata-btn${extra.primary ? ' primary' : ''}${extra.danger ? ' danger' : ''}`, dataset:{ metadataAction:action }, disabled:extra.disabled ? 'disabled' : null, text:label });
}

function fieldValue(data, field) {
  if (!data) return '';
  if (field === 'cover') return data.coverUrl || '';
  const value = data[field];
  if (Array.isArray(value)) return value.join(', ');
  return value == null ? '' : String(value);
}

function availableFields(candidate) {
  const data = candidate?.data || {};
  return Object.keys(FIELD_LABELS).filter(field => {
    if (field === 'cover') return !!(data.coverAssetId && data.coverUrl);
    return Array.isArray(data[field]) ? data[field].length > 0 : data[field] != null && String(data[field]).trim() !== '';
  });
}

function ensureModal() {
  let overlay = document.getElementById('library-metadata-overlay');
  if (overlay) return overlay;
  overlay = createEl('div', { id:'library-metadata-overlay', class:'library-metadata-overlay', hidden:'hidden', dataset:{ metadataRuntimePass:LIBRARY_METADATA_RUNTIME_PASS } }, [
    createEl('section', { id:'library-metadata-modal', class:'library-metadata-modal', role:'dialog', tabindex:'-1', 'aria-modal':'true', 'aria-labelledby':'library-metadata-title' }, [
      createEl('header', { class:'library-metadata-header' }, [
        createEl('div', {}, [
          createEl('h2', { id:'library-metadata-title', text:'작품 웹 메타데이터' }),
          createEl('p', { id:'library-metadata-subtitle', class:'library-metadata-subtitle', text:'표지·소개글·태그 후보를 검토하고 적용합니다.' })
        ]),
        createEl('div', { class:'metadata-inline-actions' }, [
          createEl('a', { id:'library-metadata-page-open', class:'metadata-btn', href:'/metadata.html', text:'전용 화면' }),
          button('닫기', 'close')
        ])
      ]),
      createEl('div', { id:'library-metadata-status', class:'library-metadata-status', role:'status', 'aria-live':'polite' }),
      createEl('div', { id:'library-metadata-body', class:'library-metadata-body' })
    ])
  ]);
  document.body.append(overlay);
  return overlay;
}

function metadataCoverPreview(url, title, alt) {
  url = coverThumbnailUrl(url);
  if (!url) return null;
  const fallback = () => createEl('div', {
    class:'metadata-cover-preview metadata-work-cover-fallback',
    text:(String(title || '?').trim().slice(0, 1) || '?'),
    dataset:{ assetFallback:'cover' }
  });
  return installImageFallback(
    createEl('img', { class:'metadata-cover-preview', src:url, alt, loading:'lazy', decoding:'async' }),
    fallback,
    { label:'library-metadata-cover', url }
  );
}

function appliedProviderSummary(applied) {
  const sources = Object.values(applied?.fieldSources || {}).flatMap(value => Array.isArray(value) ? value : [value]).filter(Boolean);
  const names = Array.from(new Set(sources.map(item => String(item.providerName || item.providerId || '').trim()).filter(Boolean)));
  if (applied?.composed && names.length > 1) return `자동 합성 · ${names.join(' + ')}`;
  return `공급자 ${names[0] || applied?.providerId || '-'}`;
}

function appliedCard(applied, canEdit) {
  if (!applied) return createEl('section', { class:'metadata-section' }, [
    createEl('h3', { text:'현재 적용 정보' }),
    createEl('p', { class:'metadata-empty', text:'아직 적용된 웹 메타데이터가 없습니다.' })
  ]);
  const data = applied.data || {};
  return createEl('section', { class:'metadata-section' }, [
    createEl('div', { class:'metadata-section-heading' }, [
      createEl('h3', { text:'현재 적용 정보' }),
      canEdit ? button('적용 정보 제거', 'remove-applied', { danger:true }) : null
    ]),
    createEl('div', { class:'metadata-applied-card' }, [
      metadataCoverPreview(data.coverUrl, data.title, '적용된 작품 표지'),
      createEl('div', { class:'metadata-copy' }, [
        createEl('strong', { 'data-user-content':data.title?'':null,text:data.title || '제목 없음' }),
        data.author ? createEl('span', { text:`작가 · ${data.author}` }) : null,
        data.synopsis ? createEl('p', { 'data-user-content':'',text:data.synopsis }) : null,
        [...(data.genres || []), ...(data.tags || [])].length ? createEl('div', { class:'metadata-tag-list' }, [...(data.genres || []), ...(data.tags || [])].slice(0,20).map(tag => createEl('span', { text:`#${tag}` }))) : null,
        createEl('small', { text:`${appliedProviderSummary(applied)} · ${applied.updatedAt || applied.createdAt || ''}` })
      ])
    ])
  ]);
}

function metadataCandidateGroups(payload) {
  const groups = Array.isArray(payload?.candidateGroups) ? payload.candidateGroups.filter(Boolean) : [];
  if (groups.length) return groups;
  return (Array.isArray(payload?.candidates) ? payload.candidates : []).map(candidate => ({
    id:`legacy_${candidate.id}`,
    count:1,
    grouped:false,
    representativeId:candidate.id,
    matchScore:candidate.matchScore,
    data:candidate.data || {},
    coverError:candidate.coverError || '', coverRetryCandidateId:candidate.canRetryCover ? candidate.id : '',
    providers:[{
      candidateId:candidate.id,
      providerId:candidate.providerId || '',
      providerName:candidate.providerName || candidate.providerId || '',
      matchScore:candidate.matchScore,
      sourceUrl:candidate.sourceUrl || '',
      hasCover:!!(candidate.data?.coverAssetId && candidate.data?.coverUrl)
    }],
    coverVariantCount:candidate.data?.coverUrl ? 1 : 0
  }));
}

function candidateProviderLinks(group) {
  const providers = Array.isArray(group?.providers) ? group.providers : [];
  if (!providers.length) return null;
  return createEl('div', { class:'metadata-candidate-provider-list' }, providers.map(provider => {
    const label = `${provider.providerName || provider.providerId || '공급자'} · ${Math.round((Number(provider.matchScore) || 0) * 100)}%`;
    return provider.sourceUrl
      ? createEl('a', { class:'metadata-candidate-provider', href:provider.sourceUrl, target:'_blank', rel:'noopener noreferrer', text:label })
      : createEl('span', { class:'metadata-candidate-provider', text:label });
  }));
}

function candidateCard(group, canEdit, applied = {}) {
  const data = group?.data || {};
  const fields = availableFields(group);
  const count = Math.max(1, Number(group?.count) || 1);
  const representativeId = String(group?.representativeId || '');
  const groupId = String(group?.id || '');
  const fieldNodes = fields.map(field => createEl('label', { class:'metadata-field-option' }, [
    createEl('input', { type:'checkbox', checked:metadataFieldChanged(applied, data, field) ? 'checked' : null, value:field, dataset:{ metadataCandidateField:representativeId } }),
    createEl('span', { text:FIELD_LABELS[field] }),
    fieldValue(data, field) && field !== 'synopsis' && field !== 'cover' ? createEl('small', { text:fieldValue(data, field).slice(0,180) }) : null
  ]));
  return createEl('article', { class:`metadata-candidate${count > 1 ? ' metadata-candidate-grouped' : ''}`, dataset:{ metadataCandidateId:representativeId, metadataCandidateGroupId:groupId, metadataCandidateGroupCount:String(count), coverRetryCandidateId:group.coverRetryCandidateId || '' } }, [
    createEl('div', { class:'metadata-candidate-main' }, [
      metadataCoverPreview(data.coverUrl, data.title, '후보 작품 표지'),
      createEl('div', { class:'metadata-copy' }, [
        createEl('div', { class:'metadata-candidate-title-row' }, [
          createEl('strong', { 'data-user-content':data.title?'':null,text:data.title || '제목 없음' }),
          createEl('span', { class:'metadata-score', text:`일치 ${Math.round((Number(group.matchScore) || 0) * 100)}%${count > 1 ? ` · 동일 후보 ${count}개` : ''}` })
        ]),
        data.author ? createEl('span', { 'data-user-content':'',text:data.author }) : null,
        candidateProviderLinks(group),
        group.coverError ? createEl('p',{class:'metadata-help',role:'status',text:group.coverError}) : null,
        Number(group.coverVariantCount) > 1 ? createEl('small', { class:'metadata-candidate-cover-variants', text:`표지 ${Number(group.coverVariantCount)}종 · 대표 공급자 표지를 적용합니다.` }) : null,
        data.synopsis ? createEl('p', { 'data-user-content':'',text:data.synopsis }) : null,
        [...(data.genres || []), ...(data.tags || [])].length ? createEl('div', { class:'metadata-tag-list' }, [...(data.genres || []), ...(data.tags || [])].slice(0,20).map(tag => createEl('span', { text:`#${tag}` }))) : null
      ])
    ]),
    metadataComparison(applied, data, fields, FIELD_LABELS),
    canEdit ? createEl('div', { class:'metadata-candidate-fields' }, fieldNodes) : null,
    canEdit ? createEl('div', { class:'metadata-inline-actions metadata-candidate-actions' }, [
      button(count > 1 ? '묶음 선택 항목 적용' : '선택 항목 적용', 'apply-candidate', { primary:true, disabled:fields.length < 1 }),
      group.coverRetryCandidateId ? button('표지 다시 받기','retry-cover') : null,
      button(count > 1 ? '묶음 전체 삭제' : '후보 삭제', 'delete-candidate', { danger:true })
    ]) : null
  ]);
}

function manualEditor(payload) {
  if (!payload.canEdit) return null;
  const coverMaxBytes = manualCoverLimitBytes(payload);
  const data = payload.applied?.data || {};
  const field = (name, label, attrs = {}) => createEl('label', { class:'metadata-manual-field' }, [
    createEl('span', { class:'metadata-manual-field-head' }, [
      createEl('span', { text:label }),
      createEl('span', { class:'metadata-manual-clear-label' }, [
        createEl('input', { type:'checkbox', dataset:{ metadataManualClearField:name }, 'aria-label':`${label} 기존 값 비우기` }),
        createEl('span', { text:'기존 값 비우기' })
      ])
    ]),
    createEl('input', { type:'text', maxlength:String(attrs.maxlength || 300), value:attrs.value ?? data[name] ?? '', placeholder:attrs.placeholder || '', dataset:{ metadataManualField:name } })
  ]);
  return createEl('details', { class:'metadata-section metadata-manual-editor', dataset:{ metadataManualForm:'1' } }, [
    createEl('summary', { class:'metadata-manual-summary' }, [
      createEl('span', { class:'metadata-manual-summary-title', text:'직접 입력' }),
      createEl('span', { class:'metadata-manual-summary-state', text:'열기' })
    ]),
    createEl('div', { class:'metadata-manual-body' }, [
      createEl('p', { class:'metadata-help', text:'입력한 항목과 선택한 표지만 덮어쓰며 비워 둔 항목은 기존 값을 유지합니다.' }),
      createEl('label', { class:'metadata-manual-cover-upload' }, [
        createEl('span', { class:'metadata-manual-field-head' }, [createEl('span', { text:'표지 이미지 업로드' }),createEl('span', { class:'metadata-manual-clear-label' }, [createEl('input', { type:'checkbox', dataset:{ metadataManualClearField:'cover' }, 'aria-label':'기존 표지 비우기' }),createEl('span', { text:'기존 표지 비우기' })])]),
        localizedFileInput(createEl('input', { type:'file', accept:'image/*,.jpg,.jpeg,.jfif,.png,.webp,.gif,.avif,.bmp,.file', dataset:{ metadataManualCoverFile:'1' } })),
        createEl('small', { text:`JPEG, PNG, WebP, GIF, AVIF, BMP, .file · 최대 ${formatByteLimit(coverMaxBytes)}` })
      ]),
      createEl('div', { class:'metadata-manual-grid' }, [
        field('title','제목'),
        field('author','작가',{ maxlength:160 }),
        field('publicationStatus','연재 상태',{ maxlength:80, placeholder:'예: 연재 중, 완결' }),
        field('publicationYear','출간 연도',{ maxlength:4, value:data.publicationYear || '', placeholder:'예: 2026' }),
        field('sourceLanguage','언어',{ maxlength:24, placeholder:'예: ko' }),
        field('genres','장르',{ maxlength:1000, value:(data.genres || []).join(', '), placeholder:'쉼표로 구분' }),
        field('tags','태그',{ maxlength:1600, value:(data.tags || []).join(', '), placeholder:'쉼표로 구분' }),
        createEl('label', { class:'metadata-manual-field metadata-manual-synopsis' }, [
          createEl('span', { class:'metadata-manual-field-head' }, [createEl('span', { text:'소개글' }),createEl('span', { class:'metadata-manual-clear-label' }, [createEl('input', { type:'checkbox', dataset:{ metadataManualClearField:'synopsis' }, 'aria-label':'소개글 기존 값 비우기' }),createEl('span', { text:'기존 값 비우기' })])]),
          createEl('textarea', { maxlength:'8000', rows:'5', placeholder:'작품 소개를 입력하세요.', dataset:{ metadataManualField:'synopsis' } }, [data.synopsis || ''])
        ])
      ]),
      createEl('div', { class:'metadata-manual-actions' }, [
        button('입력 내용과 표지 저장', 'save-manual', { primary:true })
      ])
    ])
  ]);
}

function providerControls(providers, canManageProviderSettings) {
  const statusLabel = profile => {
    const status = String(profile?.status || 'unsupported');
    if (!profile?.supported) return 'Playwright 미지원';
    if (status === 'ready') return 'Playwright 로그인됨';
    if (status === 'login_active') return '로그인 진행 중';
    if (status === 'verification_required') return '성인 인증 필요';
    if (status === 'expired') return '재로그인 필요';
    if (status === 'unknown') return '프로필 확인 필요';
    return 'Playwright 미로그인';
  };
  const rows = providers.map(provider => createEl('article', { class:'metadata-provider-row', dataset:{ metadataProviderId:provider.id } }, [
    createEl('div', { class:'metadata-provider-summary' }, [
      createEl('label', {}, [
        createEl('input', { type:'checkbox', checked:provider.enabled ? 'checked' : null, disabled:canManageProviderSettings ? null : 'disabled', dataset:{ metadataProviderEnabled:provider.id } }),
        createEl('strong', { text:provider.name })
      ]),
      createEl('small', { text:provider.browserProfileSupported ? statusLabel(provider.browserProfile) : '확장 프로그램 캡처 사용 가능' })
    ]),
    canManageProviderSettings ? createEl('div', { class:'metadata-provider-actions' }, [
      createEl('label', {}, [createEl('input', { type:'checkbox', checked:provider.autoApply ? 'checked' : null, dataset:{ metadataProviderAuto:provider.id } }), createEl('span', { text:`${autoApplyPercent(provider)} 이상 자동 적용` })]),
      createEl('p', { class:'metadata-help', text:'Playwright 로그인 프로필과 전역 공급자 설정은 소유자 관리 페이지에서 설정합니다. 현재 브라우저의 로그인 세션은 Metadata Helper 확장 프로그램으로 캡처할 수 있습니다.' }),
      createEl('div', { class:'metadata-inline-actions' }, [button('설정 저장', 'save-provider'), createEl('a', { class:'metadata-btn', href:'/admin/users.html#metadata', text:'소유자 메타데이터 설정 열기' })])
    ]) : null
  ]));
  return createEl('details', { class:'metadata-section metadata-provider-settings' }, [
    createEl('summary', { text:'공급자와 로그인 방식' }),
    createEl('p', { class:'metadata-help', text:'Cookie 직접 입력 기능은 제거되었습니다. 서버 Playwright 영구 프로필 또는 Metadata Helper 확장 프로그램을 사용합니다.' }),
    ...rows
  ]);
}

function captureMetadataModalView() {
  const modal = document.getElementById('library-metadata-modal');
  const focusedCandidate = document.activeElement instanceof Element ? document.activeElement.closest('[data-metadata-candidate-id]') : null;
  const action = document.activeElement instanceof Element ? document.activeElement.closest('[data-metadata-action]') : null;
  let modalTop = 0;
  try { modalTop = Number(modal?.getBoundingClientRect?.().top) || 0; } catch {}
  let anchorId = '';
  let anchorOffset = 0;
  for (const card of Array.from(modal?.querySelectorAll?.('[data-metadata-candidate-id]') || [])) {
    let rect = null;
    try { rect = card.getBoundingClientRect?.(); } catch {}
    if (!rect || Number(rect.bottom) < modalTop + 1) continue;
    anchorId = String(card.dataset.metadataCandidateId || '');
    anchorOffset = Math.round((Number(rect.top) || modalTop) - modalTop);
    break;
  }
  return {
    scrollTop:Math.max(0,Number(modal?.scrollTop)||0),
    anchorId,
    anchorOffset,
    focusedCandidateId:String(focusedCandidate?.dataset?.metadataCandidateId || ''),
    focusedAction:String(action?.dataset?.metadataAction || '')
  };
}

function restoreMetadataModalView(snapshot) {
  if (!snapshot) return;
  requestAnimationFrame(() => {
    const modal = document.getElementById('library-metadata-modal');
    if (!modal) return;
    const anchor = snapshot.anchorId
      ? Array.from(modal.querySelectorAll?.('[data-metadata-candidate-id]') || []).find(card => String(card.dataset.metadataCandidateId || '') === snapshot.anchorId)
      : null;
    if (anchor) {
      let modalTop = 0;
      let anchorTop = 0;
      try {
        modalTop = Number(modal.getBoundingClientRect?.().top) || 0;
        anchorTop = Number(anchor.getBoundingClientRect?.().top) || modalTop;
      } catch {}
      const delta = Math.round(anchorTop - modalTop - (Number(snapshot.anchorOffset)||0));
      if (Math.abs(delta) > 1) modal.scrollTop = Math.max(0,(Number(modal.scrollTop)||0) + delta);
    } else {
      const maxTop = Math.max(0,(Number(modal.scrollHeight)||0) - (Number(modal.clientHeight)||0));
      modal.scrollTop = Math.min(maxTop,Math.max(0,Number(snapshot.scrollTop)||0));
    }
    if (snapshot.focusedCandidateId && snapshot.focusedAction) {
      const card = Array.from(modal.querySelectorAll?.('[data-metadata-candidate-id]') || []).find(item => String(item.dataset.metadataCandidateId || '') === snapshot.focusedCandidateId);
      const replacement = card?.querySelector?.(`[data-metadata-action="${snapshot.focusedAction}"]`);
      const active = document.activeElement;
      if (replacement && (!active || active === document.body || !document.contains(active))) replacement.focus({ preventScroll:true });
    }
  });
}

function activeNovelCollectionJob(controller) {
  const explicitId = String(controller?.activeCollectionJobId || '');
  if (explicitId) {
    const explicit = (controller.jobs || []).find(job => String(job?.id || '') === explicitId);
    if (!explicit || !TERMINAL_JOB.has(String(explicit.status || ''))) return explicit || { id:explicitId, status:'queued' };
  }
  const novelId = String(controller?.novel?.id || '');
  return (controller?.jobs || []).find(job => {
    if (TERMINAL_JOB.has(String(job?.status || ''))) return false;
    const jobNovelId = String(job?.novel?.id || job?.novelId || '');
    return novelId && jobNovelId === novelId;
  }) || null;
}

function jobsSection(jobs, canEdit) {
  const list = (jobs || []).slice(0,20).map(job => createEl('li', { class:`metadata-job metadata-job-${job.status}` }, [
    createEl('div', {}, [
      createEl('strong', { text:job.novel?.title || job.type || job.id }),
      createEl('span', { text:`${job.status} · ${job.message || ''}` }),
      job.lastError ? createEl('small', { text:job.lastError }) : null
    ]),
    canEdit && ['queued','running'].includes(job.status) ? createEl('button', { type:'button', class:'metadata-btn', dataset:{ metadataAction:'cancel-job', metadataJobId:job.id }, text:'취소' }) : null
  ]));
  return createEl('details', { class:'metadata-section' }, [
    createEl('summary', { text:`최근 수집 작업 ${jobs?.length || 0}건` }),
    list.length ? createEl('ul', { class:'metadata-job-list' }, list) : createEl('p', { class:'metadata-empty', text:'수집 작업이 없습니다.' })
  ]);
}

function render(controller) {
  const body = document.getElementById('library-metadata-body');
  const subtitle = document.getElementById('library-metadata-subtitle');
  if (!body || controller.closed) return;
  const viewState = captureMetadataModalView();
  const previousBaseline = controller.manualBaseline;
  const previousDraft = controller.resetManualDraftOnRender ? null : captureManualDraft(body, controller.manualDraftFile);
  const preserveManualDraft = !!previousDraft && !!previousBaseline && manualDraftChanged(previousDraft, previousBaseline);
  controller.resetManualDraftOnRender = false;
  if (subtitle) subtitle.textContent = `${controller.novel.title || controller.novel.fileName || '작품'} · 신뢰 후보는 자동 합성하고 애매한 결과만 검토합니다.`;
  const payload = controller.payload || {};
  const canEdit = !!payload.canEdit;
  const canManageProviderSettings = !!payload.canManageProviderSettings;
  const metadataAvailableForLocale = payload.metadataAvailableForLocale !== false;
  const providers = metadataAvailableForLocale && Array.isArray(payload.providers) ? payload.providers : [];
  const candidateGroups = metadataCandidateGroups(payload);
  const candidateCount = Math.max(candidateGroups.reduce((total, group) => total + Math.max(1, Number(group.count) || 1), 0), Number(payload.candidateCount) || 0);
  const groupedCandidateCount = Math.max(0, candidateCount - candidateGroups.length);
  const activeCollectionJob = activeNovelCollectionJob(controller);
  const collectionLocked = !!activeCollectionJob;
  const collect = createEl('section', { class:'metadata-section' }, [
    createEl('div', { class:'metadata-section-heading' }, [
      createEl('h3', { text:'인터넷에서 수집' }),
      metadataAvailableForLocale && canEdit ? createEl('div', { class:'metadata-inline-actions' }, [
        createEl('a', { class:'metadata-btn', href:'/metadata.html', text:'서재 전체 작업은 메타데이터 관리에서' })
      ]) : null
    ]),
    metadataAvailableForLocale
      ? createEl('p', { class:'metadata-help', text:'자동 검색 또는 지원되는 공식 작품 URL을 사용합니다. 강한 일치 후보는 동일 작품으로 확인된 다른 공급자의 표지·소개·장르·태그 등을 자동 합성해 적용하고, 애매한 결과만 후보로 남깁니다.' })
      : createEl('div', { class:'metadata-empty metadata-locale-restriction', role:'note' }, [
        createEl('strong', { text:'한국어 사이트 언어에서만 제공됩니다.' }),
      ]),
    metadataAvailableForLocale
      ? (canEdit ? createEl('div', { class:'metadata-collect-controls' }, [
        createEl('div', { class:'metadata-provider-select' }, providers.map(provider => createEl('label', {}, [
          createEl('input', { type:'checkbox', value:provider.id, checked:provider.enabled ? 'checked' : null, disabled:provider.enabled ? null : 'disabled', dataset:{ metadataCollectProvider:provider.id } }),
          createEl('span', { text:provider.name })
        ]))),
        createEl('input', { id:'metadata-official-url', type:'url', inputmode:'url', maxlength:'2048', placeholder:'선택 사항: 네이버 시리즈·카카오페이지·노벨피아·문피아·조아라 공식 작품 URL' }),
        createEl('div', { class:'metadata-inline-actions', dataset:{ metadataCollectionLockPass:LIBRARY_METADATA_JOB_LOCK_PASS } }, [button(collectionLocked ? '수집 중…' : '이 작품 자동 검색', 'collect-search', { primary:true, disabled:collectionLocked }), button(collectionLocked ? '수집 중…' : '이 작품 URL 수집', 'collect-url', { disabled:collectionLocked })]),
        collectionLocked ? createEl('p', { class:'metadata-help', text:`이 작품의 수집 작업이 진행 중입니다${activeCollectionJob?.message ? ` · ${activeCollectionJob.message}` : ''}. 완료될 때까지 중복 실행을 막습니다.` }) : null
      ]) : createEl('p', { class:'metadata-empty', text:'현재 계정은 메타데이터를 조회할 수 있지만 수집·적용 권한은 없습니다.' }))
      : null
  ]);
  body.replaceChildren(...[
    appliedCard(payload.applied, canEdit),
    manualEditor(payload),
    collect,
    createEl('section', { class:'metadata-section' }, [
      createEl('div', { class:'metadata-section-heading' }, [createEl('h3', { text:groupedCandidateCount ? `수집 후보 ${candidateCount}건 · 동일 정보 기준 ${candidateGroups.length}묶음 · 중복 ${groupedCandidateCount}건 정리` : `수집 후보 ${candidateCount}건` }), button('새로고침', 'refresh')]),
      groupedCandidateCount ? createEl('p', { class:'metadata-help', text:`내용이 같은 후보 ${groupedCandidateCount}건을 공급자 출처와 함께 묶었습니다.` }) : null,
      candidateGroups.length ? createEl('div', { class:'metadata-candidate-list' }, candidateGroups.map(group => candidateCard(group, canEdit, payload.applied?.data || {}))) : createEl('p', { class:'metadata-empty', text:'수집된 후보가 없습니다.' })
    ]),
    metadataAvailableForLocale ? providerControls(providers, canManageProviderSettings) : null,
    jobsSection(controller.jobs || [], canEdit)
  ].filter(Boolean));
  const newBaseline = captureManualDraft(body, null);
  controller.manualBaseline = newBaseline;
  if (preserveManualDraft) restoreManualDraft(body, previousDraft, previousBaseline, controller);
  else controller.manualDraftFile = null;
  restoreMetadataModalView(viewState);
}

async function load(controller, quiet = false) {
  if (controller.closed) return;
  controller.loadAbort?.abort();
  const abort = new AbortController(); controller.loadAbort = abort;
  const serial = ++controller.loadSerial;
  if (!quiet) controller.setStatus('메타데이터를 불러오는 중…');
  try {
    const [payload, jobsPayload] = await Promise.all([
      controller.app.api.novelMetadata(controller.novel.id, { signal:abort.signal }),
      controller.app.api.metadataJobs(50, { signal:abort.signal }).catch(() => ({ jobs:[] }))
    ]);
    if (controller.closed || serial !== controller.loadSerial) return;
    controller.payload = payload;
    controller.jobs = Array.isArray(jobsPayload?.jobs) ? jobsPayload.jobs : [];
    render(controller);
    if (!quiet) controller.setStatus('메타데이터를 불러왔습니다.');
  } catch (error) {
    if (!controller.closed && serial === controller.loadSerial && !abort.signal.aborted) controller.setStatus(`불러오기 실패: ${error?.message || error}`, true);
  } finally {
    abort.abort();
    if (controller.loadAbort === abort) controller.loadAbort = null;
  }
}

function selectedProviderIds(root) {
  return Array.from(root.querySelectorAll('[data-metadata-collect-provider]:checked')).map(node => node.value).filter(Boolean);
}

async function pollJob(controller, jobId) {
  if (controller.closed) return null;
  controller.pollAbort?.abort();
  const abort = new AbortController(); controller.pollAbort = abort;
  const token = ++controller.pollToken;
  const valid = () => !controller.closed && controller.pollToken === token && !abort.signal.aborted;
  const message = job => `${job.message || job.status} · ${Math.round((Number(job.progress) || 0) * 100)}%${job.lastError ? ` · ${job.lastError}` : ''}`;
  try {
    const payload = await pollForegroundStatus({
      signal:abort.signal, initialDelayMs:0, maxPolls:240,
      readStatus: async options => {
        const payload = await controller.app.api.metadataJob(jobId, options);
        return { ...payload, pending:!!payload?.job && !TERMINAL_JOB.has(payload.job.status) };
      },
      onStatus: payload => { if (valid() && payload.job) controller.setStatus(message(payload.job), payload.job.status === 'failed'); }
    });
    const job = payload?.job;
    if (!valid() || !job || !TERMINAL_JOB.has(job.status)) return null;
    controller.activeCollectionJobId = '';
    await load(controller, true);
    if (!valid()) return null;
    if (job.status === 'completed') await refreshLibraryPresentation(controller, controller.payload);
    if (valid()) controller.setStatus(message(job), job.status === 'failed');
    return job;
  } catch (error) {
    if (!valid()) return null;
    throw error;
  } finally {
    abort.abort();
    if (controller.pollAbort === abort) controller.pollAbort = null;
  }
}

async function refreshLibraryPresentation(controller, response) {
  const patch = response && response.novelPatch;
  if (patch && typeof controller.options.refreshLibraryNovel === 'function') return controller.options.refreshLibraryNovel(patch);
  return controller.options.refreshLibrary?.();
}

async function handleAction(controller, action, target) {
  if (controller.closed) return;
  const app = controller.app;
  if (action === 'close') return controller.close();
  if (action === 'refresh') return load(controller);
  if (action === 'retry-cover') {
    const id = target.closest('[data-metadata-candidate-id]')?.dataset.coverRetryCandidateId;
    if (!id || controller.activeCollectionJobId) return;
    target.disabled=true;
    try {
      const response=await app.api.post(`/api/novels/${encodeURIComponent(controller.novel.id)}/metadata/candidates/${encodeURIComponent(id)}/cover/retry`,{});
      controller.activeCollectionJobId=String(response?.job?.id || '');
      if (!controller.activeCollectionJobId) throw new Error('표지 작업 ID가 없습니다.');
      render(controller); await pollJob(controller,controller.activeCollectionJobId);
    } catch(error) {controller.activeCollectionJobId=''; render(controller); controller.setStatus(`표지 재시도 실패: ${error.message || error}`,true);}
    finally {target.disabled=false;}
    return;
  }
  if (action === 'collect-search' || action === 'collect-url') {
    if (controller.payload?.metadataAvailableForLocale === false) return controller.setStatus('한국어 사이트 언어에서만 메타데이터 공급자를 사용할 수 있습니다.', true);
    const root = document.getElementById('library-metadata-body');
    const url = action === 'collect-url' ? text(document.getElementById('metadata-official-url')?.value, 2048) : '';
    if (action === 'collect-url' && !url) return controller.setStatus('공식 작품 URL을 입력하세요.', true);
    controller.setStatus('수집 작업을 등록하는 중…');
    try {
      const response = await app.api.collectNovelMetadata(controller.novel.id, { url, providerIds:selectedProviderIds(root) });
      controller.activeCollectionJobId = String(response?.job?.id || '');
      render(controller);
      if (!controller.activeCollectionJobId) throw new Error('수집 작업 ID를 확인할 수 없습니다.');
      await pollJob(controller, controller.activeCollectionJobId);
    } catch (error) {
      controller.activeCollectionJobId = '';
      render(controller);
      controller.setStatus(`수집 실패: ${error?.message || error}`, true);
    }
    return;
  }
  if (action === 'apply-pending') {
    if (controller.payload?.metadataAvailableForLocale === false) return controller.setStatus('한국어 사이트 언어에서만 메타데이터 공급자를 사용할 수 있습니다.', true);
    if (!await showConfirmDialog({ title:'신뢰 후보 일괄 적용', message:'현재 접근 가능한 서재의 신뢰 후보를 일괄 적용하고, 이미 적용된 웹 메타데이터도 보유 후보로 다시 자동 합성할까요?\n수동 메타데이터는 변경하지 않습니다.', confirmLabel:'일괄 적용', returnFocus:target })) return;
    try {
      const response = await app.api.applyPendingMetadata();
      const manual = Number(response.manualReview) || 0;
      const manualText = manual ? ` · 검토 대기 ${manual.toLocaleString()}건` : '';
      if (!response.job) controller.setStatus(`자동 합성하거나 적용할 신뢰 후보가 없습니다${manualText}.`);
      else controller.setStatus(`${Number(response.count || 0).toLocaleString()}개 작품의 후보 자동 합성/적용 작업을 ${response.reused ? '이어갑니다' : '등록했습니다'}${manualText}.`);
      await load(controller, true);
    } catch (error) { controller.setStatus(`후보 자동 합성/적용 실패: ${error?.message || error}`, true); }
    return;
  }
  if (action === 'collect-missing') {
    if (controller.payload?.metadataAvailableForLocale === false) return controller.setStatus('한국어 사이트 언어에서만 메타데이터 공급자를 사용할 수 있습니다.', true);
    if (!await showConfirmDialog({ title:'미수집 작품 전체 수집', message:'현재 접근 가능한 서재에서 메타데이터가 없는 모든 작품을 수집할까요?\n작품 수 제한 없이 하나의 영속 작업으로 순차 처리합니다.', confirmLabel:'전체 수집', returnFocus:target })) return;
    try {
      const response = await app.api.collectMissingMetadata({ providerIds:selectedProviderIds(document.getElementById('library-metadata-body')) });
      if (!response.job) controller.setStatus('수집할 미수집 작품이 없습니다.');
      else controller.setStatus(`${Number(response.count || 0).toLocaleString()}개 작품의 전체 수집 작업을 ${response.reused ? '이어갑니다.' : '등록했습니다.'}`);
      await load(controller, true);
    } catch (error) { controller.setStatus(`전체 수집 실패: ${error?.message || error}`, true); }
    return;
  }
  if (action === 'refresh-all') {
    if (controller.payload?.metadataAvailableForLocale === false) return controller.setStatus('한국어 사이트 언어에서만 메타데이터 공급자를 사용할 수 있습니다.', true);
    if (!await showConfirmDialog({ title:'웹 메타데이터 전체 갱신', message:'현재 접근 가능한 서재의 웹 메타데이터를 전체 갱신할까요?\n기존 웹 적용 작품도 다시 수집해 호환 Provider 필드를 자동 합성하며 수동 메타데이터는 변경하지 않습니다.', confirmLabel:'전체 갱신', returnFocus:target })) return;
    try {
      const response = await app.api.refreshAllMetadata({ providerIds:selectedProviderIds(document.getElementById('library-metadata-body')) });
      if (!response.job) controller.setStatus('갱신할 웹 메타데이터 작품이 없습니다. 수동 메타데이터는 보호됩니다.');
      else controller.setStatus(`${Number(response.count || 0).toLocaleString()}개 작품의 전체 메타데이터 갱신/합성 작업을 ${response.reused ? '이어갑니다.' : '등록했습니다.'}`);
      await load(controller, true);
    } catch (error) { controller.setStatus(`전체 메타데이터 갱신 실패: ${error?.message || error}`, true); }
    return;
  }
  if (action === 'apply-candidate') {
    const card = target.closest('[data-metadata-candidate-id]');
    const candidateId = card?.dataset?.metadataCandidateId || '';
    const candidateGroupId = card?.dataset?.metadataCandidateGroupId || '';
    const fields = Array.from(card?.querySelectorAll('[data-metadata-candidate-field]:checked') || []).map(node => node.value);
    if (!fields.length) return controller.setStatus('적용할 항목을 하나 이상 선택하세요.', true);
    if (!await showConfirmDialog({ title:'선택 항목 적용', message:`${controller.novel.title || '이 작품'}의 ${fields.map(field => FIELD_LABELS[field]).join(', ')} 항목을 선택한 후보 값으로 변경할까요?\n현재 정보와 비교에서 변경 내용을 확인할 수 있습니다.`, confirmLabel:'선택 항목 적용', returnFocus:target })) return;
    try {
      const response = await app.api.applyNovelMetadata(controller.novel.id, candidateGroupId ? { candidateGroupId, fields } : { candidateId, fields });
      controller.setStatus('선택한 메타데이터를 적용했습니다.');
      await load(controller, true);
      await refreshLibraryPresentation(controller,response);
    } catch (error) { controller.setStatus(`적용 실패: ${error?.message || error}`, true); }
    return;
  }
  if (action === 'delete-candidate') {
    const card = target.closest('[data-metadata-candidate-id]');
    const candidateId = card?.dataset?.metadataCandidateId || '';
    const candidateGroupId = card?.dataset?.metadataCandidateGroupId || '';
    const grouped = Number(card?.dataset?.metadataCandidateGroupCount || 1) > 1;
    if ((!candidateGroupId && !candidateId) || !await showConfirmDialog({ title:grouped ? '후보 묶음 삭제' : '수집 후보 삭제', message:grouped ? '내용이 같은 이 후보 묶음을 모두 삭제할까요? 이미 적용된 정보는 유지됩니다.' : '이 수집 후보를 삭제할까요? 이미 적용된 정보는 유지됩니다.', confirmLabel:'후보 삭제', danger:true, returnFocus:target })) return;
    try {
      if (candidateGroupId) await app.api.deleteMetadataCandidateGroup(controller.novel.id,candidateGroupId);
      else await app.api.deleteMetadataCandidate(controller.novel.id,candidateId);
      controller.setStatus(grouped ? '동일 메타데이터 후보 묶음을 삭제했습니다.' : '수집 후보를 삭제했습니다.');
      await load(controller,true);
    } catch (error) { controller.setStatus(`후보 삭제 실패: ${error?.message || error}`,true); }
    return;
  }
  if (action === 'save-manual') {
    const form = target.closest('[data-metadata-manual-form]');
    const coverFile = form?.querySelector('[data-metadata-manual-cover-file]')?.files?.[0] || controller.manualDraftFile || null;
    const values = Object.fromEntries(Array.from(form?.querySelectorAll('[data-metadata-manual-field]') || []).map(input => [input.dataset.metadataManualField, text(input.value,input.dataset.metadataManualField === 'synopsis' ? 8000 : 1600)]));
    const clearFields = Array.from(form?.querySelectorAll('[data-metadata-manual-clear-field]:checked') || []).map(input => String(input.dataset.metadataManualClearField || '')).filter(Boolean);
    const list = value => String(value || '').split(/[,;\n]/u).map(item => text(item,100)).filter(Boolean);
    const payload = {
      title:values.title, author:values.author, synopsis:values.synopsis,
      publicationStatus:values.publicationStatus,
      publicationYear:values.publicationYear ? Number(values.publicationYear) : null,
      sourceLanguage:values.sourceLanguage,
      genres:list(values.genres), tags:list(values.tags), clearFields
    };
    const coverMaxBytes = manualCoverLimitBytes(controller.payload);
    if (coverFile && coverFile.size > coverMaxBytes) return controller.setStatus(`표지 이미지는 ${formatByteLimit(coverMaxBytes)} 이하여야 합니다.`,true);
    if (!coverFile && !clearFields.length && !Object.entries(payload).some(([key,value]) => key === 'clearFields' ? false : key === 'publicationYear' ? Number.isInteger(value) : Array.isArray(value) ? value.length : !!value)) return controller.setStatus('저장할 메타데이터나 표지 이미지를 하나 이상 입력하세요.',true);
    try {
      if (coverFile) {
        controller.setStatus('표지 이미지를 업로드하는 중…');
        const uploaded = await app.api.uploadManualNovelCover(controller.novel.id,coverFile);
        payload.coverAssetId = uploaded?.cover?.assetId || '';
        if (!payload.coverAssetId) throw new Error('업로드된 표지 정보를 확인할 수 없습니다.');
      }
      const response = await app.api.saveManualNovelMetadata(controller.novel.id,payload);
      controller.resetManualDraftOnRender = true;
      controller.manualDraftFile = null;
      controller.setStatus(coverFile ? '직접 입력한 메타데이터와 표지를 저장했습니다.' : '직접 입력한 메타데이터를 저장했습니다.');
      await load(controller,true);
      await refreshLibraryPresentation(controller,response);
    } catch (error) { controller.setStatus(`직접 입력 저장 실패: ${error?.message || error}`,true); }
    return;
  }
  if (action === 'remove-applied') {
    if (!await showConfirmDialog({ title:'웹 메타데이터 제거', message:'현재 적용된 웹 메타데이터를 제거할까요?\n원본 TXT 파일은 변경되지 않습니다.', confirmLabel:'적용 정보 제거', danger:true, returnFocus:target })) return;
    try {
      const response = await app.api.deleteNovelMetadata(controller.novel.id);
      controller.setStatus('적용 정보를 제거했습니다.');
      await load(controller, true);
      await refreshLibraryPresentation(controller,response);
    } catch (error) { controller.setStatus(`제거 실패: ${error?.message || error}`, true); }
    return;
  }
  if (action === 'save-provider') {
    const row = target.closest('[data-metadata-provider-id]');
    const providerId = row?.dataset?.metadataProviderId || '';
    try {
      await app.api.updateMetadataProvider(providerId, {
        enabled:!!row.querySelector('[data-metadata-provider-enabled]')?.checked,
        autoApply:!!row.querySelector('[data-metadata-provider-auto]')?.checked
      });
      controller.setStatus('공급자 설정을 저장했습니다.');
      await load(controller, true);
    } catch (error) { controller.setStatus(`설정 저장 실패: ${error?.message || error}`, true); }
    return;
  }
  if (action === 'cancel-job') {
    try { await app.api.cancelMetadataJob(target.dataset.metadataJobId || ''); controller.setStatus('취소를 요청했습니다.'); await load(controller, true); }
    catch (error) { controller.setStatus(`취소 실패: ${error?.message || error}`, true); }
  }
}

export async function openLibraryMetadataModal(app, novel, options = {}) {
  if (activeController && activeController.close?.() === false) return activeController;
  const overlay = ensureModal();
  const body = document.getElementById('library-metadata-body');
  const statusNode = document.getElementById('library-metadata-status');
  const controller = {
    app, novel, options, payload:null, jobs:[], closed:false, pollToken:0, pollAbort:null, loadAbort:null, loadSerial:0, deactivateFocus:() => {}, manualBaseline:null, manualDraftFile:null, resetManualDraftOnRender:false, discardConfirmPending:false, activeCollectionJobId:'',
    setStatus(message, error = false) {
      if (controller.closed || !statusNode) return;
      statusNode.textContent = message || '';
      statusNode.classList.toggle('error', !!error);
      statusNode.hidden = !message;
    },
    close({ force = false } = {}) {
      if (controller.closed) return true;
      if (!force && metadataManualDirty(controller)) {
        controller.setStatus('저장하지 않은 변경사항이 있습니다. 계속 편집하거나 저장한 뒤 닫아 주세요.');
        document.querySelector('[data-metadata-manual-form]')?.scrollIntoView?.({ block:'nearest' });
        if (!controller.discardConfirmPending) {
          controller.discardConfirmPending = true;
          showConfirmDialog({ title:'저장하지 않은 변경사항', message:'직접 입력한 메타데이터 변경사항이 저장되지 않았습니다.\n\n저장하지 않고 닫을까요?', confirmLabel:'변경 버리고 닫기', danger:true, returnFocus:document.activeElement }).then(discard => {
            controller.discardConfirmPending = false;
            if (discard && !controller.closed) controller.close({ force:true });
          });
        }
        return false;
      }
      controller.closed = true;
      controller.pollToken += 1;
      controller.pollAbort?.abort(); controller.loadAbort?.abort();
      controller.payload = null; controller.jobs = []; controller.manualBaseline = null; controller.manualDraftFile = null;
      controller.deactivateFocus();
      overlay.hidden = true;
      overlay.classList.remove('open');
      overlay.removeEventListener('click', onClick);
      overlay.removeEventListener('change', onManualChange);
      body?.replaceChildren();
      window.removeEventListener('beforeunload', onBeforeUnload);
      activeController = null;
      requestAnimationFrame(() => {
        const refreshed = typeof controller.options.returnFocus === 'function' ? controller.options.returnFocus() : null;
        if (refreshed?.isConnected) refreshed.focus?.({ preventScroll:true });
      });
      return true;
    }
  };
  const onClick = event => {
    if (event.target === overlay) return controller.close();
    const target = event.target instanceof Element ? event.target.closest('[data-metadata-action]') : null;
    if (!target || target.disabled || target.dataset.metadataPending === '1') return;
    target.dataset.metadataPending = '1';
    target.disabled = true;
    target.setAttribute('aria-busy','true');
    void Promise.resolve(handleAction(controller, target.dataset.metadataAction || '', target)).finally(() => {
      if (!target.isConnected) return;
      delete target.dataset.metadataPending;
      target.removeAttribute('aria-busy');
      target.disabled = false;
    });
  };
  const onManualChange = event => {
    const input = event.target instanceof Element ? event.target.closest('[data-metadata-manual-cover-file]') : null;
    if (input) controller.manualDraftFile = input.files?.[0] || null;
  };
  const onBeforeUnload = event => {
    if (!metadataManualDirty(controller)) return;
    event.preventDefault();
    event.returnValue = '';
  };
  overlay.addEventListener('click', onClick);
  overlay.addEventListener('change', onManualChange);
  window.addEventListener('beforeunload', onBeforeUnload);
  overlay.hidden = false;
  overlay.classList.add('open');
  const modal = document.getElementById('library-metadata-modal');
  if (modal) modal.scrollTop = 0;
  controller.deactivateFocus = activateModalFocus({
    overlay, dialog:modal, initialFocus:modal, onRequestClose:() => controller.close(),
    returnFocus:controller.options.returnFocus?.() || document.activeElement, accessibleName:'작품 웹 메타데이터'
  });
  body?.replaceChildren(createEl('div', { class:'metadata-loading', text:'메타데이터를 불러오는 중…' }));
  activeController = controller;
  const dedicatedLink = document.getElementById('library-metadata-page-open');
  if (dedicatedLink) dedicatedLink.href = `/metadata.html?novelId=${encodeURIComponent(novel.id)}`;
  await load(controller);
  return controller;
}
