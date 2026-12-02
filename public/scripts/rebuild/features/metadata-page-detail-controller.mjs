import {localizedFileInput,syncLocalizedFileInput} from '../core/localized-file-input.mjs';
import { createMetadataDetailActions } from './metadata-page-detail-actions.mjs';
import { metadataComparison, metadataFieldChanged } from './metadata-comparison.mjs';
import { METADATA_FIELD_LABELS as FIELD_LABELS, metadataNode as node, cleanMetadataText as cleanText, metadataCoverVisual, metadataFields, metadataValueText as valueText, metadataPageButton as pageButton, metadataTagList as tagList } from './metadata-page-view-helpers.mjs';

export const METADATA_PAGE_DETAIL_CONTROLLER_PASS = 'v832-metadata-page-detail-controller-pass';

export function createMetadataPageDetailController({ page, api, terminalStatuses = new Set(), jobLockPass = '', manualProviderId = 'manual', manualProviderLabel = '수동 입력', callbacks = {} } = {}) {
  if (!page || !api) throw new Error('metadata detail controller requires page and api');
  const requireCallback = name => {
    const callback = callbacks?.[name];
    if (typeof callback !== 'function') throw new Error(`metadata detail callback missing: ${name}`);
    return callback;
  };
  const call = (name, ...args) => requireCallback(name)(...args);
  function manualCoverLimitBytes(source = null) {
    const raw = Number(source?.manualCoverMaxBytes ?? page.manualCoverMaxBytes);
    return Number.isFinite(raw) ? Math.max(64 * 1024, Math.min(20 * 1024 * 1024, Math.trunc(raw))) : 5 * 1024 * 1024;
  }

  function formatByteLimit(bytes) {
    const value = Math.max(0, Number(bytes) || 0);
    if (value >= 1024 * 1024) return `${Math.round(value / (1024 * 1024) * 10) / 10}MB`;
    return `${Math.round(value / 1024)}KB`;
  }

  function metadataManualFileKey(file) {
    return file ? [String(file.name || ''), Number(file.size) || 0, Number(file.lastModified) || 0].join(':') : '';
  }

  function capturePageManualDraft(root = document, fallbackFile = page.manualDraftFile) {
    const form = root?.querySelector?.('[data-manual-metadata-form]');
    if (!form) return null;
    const fields = Object.fromEntries(Array.from(form.querySelectorAll('[data-manual-field]')).map(input => [String(input.dataset.manualField || ''), String(input.value || '')]));
    const clears = Object.fromEntries(Array.from(form.querySelectorAll('[data-manual-clear-field]')).map(input => [String(input.dataset.manualClearField || ''), !!input.checked]));
    const inputFile = form.querySelector('[data-manual-cover-file]')?.files?.[0] || null;
    const file = inputFile || fallbackFile || null;
    return { fields, clears, file, fileKey:metadataManualFileKey(file), open:!!form.open };
  }

  function pageManualDraftChanged(draft, baseline) {
    if (!draft || !baseline) return false;
    const fieldNames = new Set([...Object.keys(draft.fields || {}), ...Object.keys(baseline.fields || {})]);
    for (const name of fieldNames) if (String(draft.fields?.[name] ?? '') !== String(baseline.fields?.[name] ?? '')) return true;
    const clearNames = new Set([...Object.keys(draft.clears || {}), ...Object.keys(baseline.clears || {})]);
    for (const name of clearNames) if (!!draft.clears?.[name] !== !!baseline.clears?.[name]) return true;
    return String(draft.fileKey || '') !== String(baseline.fileKey || '');
  }

  function pageManualDirty() {
    if (!page.selected || page.manualWorkId !== String(page.selected.id || '') || !page.manualBaseline) return false;
    return pageManualDraftChanged(capturePageManualDraft(document, page.manualDraftFile), page.manualBaseline);
  }

  function resetPageManualDraftState() {
    page.manualBaseline = null;
    page.manualDraftFile = null;
    page.manualWorkId = '';
    page.resetManualDraftOnRender = false;
  }

  function restorePageManualDraft(root, draft, baseline) {
    const form = root?.querySelector?.('[data-manual-metadata-form]');
    if (!form || !draft || !baseline) return;
    form.open = !!draft.open;
    for (const input of Array.from(form.querySelectorAll('[data-manual-field]'))) {
      const name = String(input.dataset.manualField || '');
      if (String(draft.fields?.[name] ?? '') !== String(baseline.fields?.[name] ?? '')) input.value = String(draft.fields?.[name] ?? '');
    }
    for (const input of Array.from(form.querySelectorAll('[data-manual-clear-field]'))) {
      const name = String(input.dataset.manualClearField || '');
      if (!!draft.clears?.[name] !== !!baseline.clears?.[name]) input.checked = !!draft.clears?.[name];
    }
    const fileChanged = String(draft.fileKey || '') !== String(baseline.fileKey || '');
    page.manualDraftFile = fileChanged ? draft.file || null : null;
    const fileInput = form.querySelector('[data-manual-cover-file]');
    if (fileChanged && draft.file && fileInput && typeof DataTransfer === 'function') {
      try { const transfer = new DataTransfer(); transfer.items.add(draft.file); fileInput.files = transfer.files; syncLocalizedFileInput(fileInput); } catch {}
    }
    if (fileChanged && draft.file && fileInput && !fileInput.files?.length) fileInput.after(node('small',{ class:'metadata-manual-preserved-file', text:`선택 유지: ${draft.file.name || '표지 이미지'}` }));
  }

  function candidateStateKey(group) {
    return String(group?.id || group?.representativeId || '');
  }

  function candidateSignature(group) {
    return JSON.stringify({
      representativeId:String(group?.representativeId || ''),
      data:group?.data || {},
      providers:(Array.isArray(group?.providers) ? group.providers : []).map(provider => [String(provider?.candidateId || ''), String(provider?.providerId || ''), Number(provider?.matchScore) || 0]),
      coverVariantCount:Number(group?.coverVariantCount) || 0
    });
  }

  function candidateSignatureMap(payload) {
    return new Map(metadataCandidateGroups(payload).map(group => [candidateStateKey(group), candidateSignature(group)]).filter(([key]) => key));
  }

  function captureCandidateUiState(payload = page.selectedPayload) {
    const body = document.getElementById('metadata-detail-body');
    if (!body || !payload) return null;
    const signatures = candidateSignatureMap(payload);
    const states = new Map();
    for (const card of Array.from(body.querySelectorAll('[data-candidate-id]'))) {
      const key = String(card.dataset.candidateGroupId || card.dataset.candidateId || '');
      if (!key) continue;
      states.set(key, {
        signature:signatures.get(key) || '',
        checked:Array.from(card.querySelectorAll('[data-candidate-field]:checked')).map(input => String(input.value || '')),
        details:Array.from(card.querySelectorAll('details')).map(details => !!details.open)
      });
    }
    return states;
  }

  function restoreCandidateUiState(states, payload, root = document) {
    if (!(states instanceof Map) || !states.size) return 0;
    const signatures = candidateSignatureMap(payload);
    let invalidated = 0;
    for (const [key,state] of states) {
      if (!signatures.has(key) || signatures.get(key) !== state.signature) { invalidated += 1; continue; }
      const card = Array.from(root.querySelectorAll?.('[data-candidate-id]') || []).find(item => String(item.dataset.candidateGroupId || item.dataset.candidateId || '') === key);
      if (!card) { invalidated += 1; continue; }
      const checked = new Set(state.checked || []);
      for (const input of Array.from(card.querySelectorAll('[data-candidate-field]'))) input.checked = checked.has(String(input.value || ''));
      Array.from(card.querySelectorAll('details')).forEach((details,index) => { if (index < (state.details || []).length) details.open = !!state.details[index]; });
    }
    return invalidated;
  }

  function activeSelectedCollectionJob() {
    if (page.pendingDetailCollections?.has(String(page.selected?.id || ''))) return { status:'registering' };
    const explicitId = String(page.activeDetailJobId || '');
    if (explicitId) {
      const explicit = page.jobs.find(job => String(job?.id || '') === explicitId);
      if (!explicit || !terminalStatuses.has(String(explicit.status || ''))) return explicit || { id:explicitId, status:'queued' };
    }
    const selectedId = String(page.selected?.id || '');
    return page.jobs.find(job => {
      if (terminalStatuses.has(String(job?.status || ''))) return false;
      const jobNovelId = String(job?.novel?.id || job?.novelId || '');
      return selectedId && jobNovelId === selectedId;
    }) || null;
  }

  function syncDetailCollectionLock() {
    const job = activeSelectedCollectionJob();
    const locked = !!job;
    for (const action of ['collect-search','collect-url']) {
      const button = document.querySelector(`[data-metadata-action="${action}"]`);
      if (!button) continue;
      button.disabled = locked;
      button.dataset.metadataJobLocked = locked ? '1' : '0';
      button.textContent = locked ? '수집 중…' : action === 'collect-search' ? '자동 검색' : '공식 URL 수집';
    }
  }

  function metadataProviderName(providerId) {
    const id = String(providerId || '');
    if (id === manualProviderId) return manualProviderLabel;
    return page.providers.find(provider => String(provider?.id || '') === id)?.name || id || '적용됨';
  }



  function setDetailStatus(message, error = false) {
    const target = document.getElementById('metadata-detail-status');
    if (!target) return;
    target.textContent = cleanText(message,1000);
    target.classList.toggle('error', !!error);
    target.hidden = !message;
  }

  function appliedProviderSummary(applied) {
    const sources = Object.values(applied?.fieldSources || {}).flatMap(value => Array.isArray(value) ? value : [value]).filter(Boolean);
    const names = Array.from(new Set(sources.map(item => String(item.providerName || item.providerId || '').trim()).filter(Boolean)));
    if (applied?.composed && names.length > 1) return `자동 합성 · ${names.join(' + ')}`;
    return names[0] || applied?.providerId || '-';
  }

  function renderApplied(applied, canEdit) {
    const section = node('section',{ class:'metadata-detail-section' });
    section.append(node('div',{ class:'metadata-detail-section-head' },[
      node('h3',{ text:'현재 적용 정보' }),
      canEdit ? pageButton('기존 메타데이터 연결','relink-metadata') : null,
      applied && (page.featurePermissions ? page.featurePermissions.metadataDelete!==false : canEdit) ? pageButton('적용 정보 제거','remove-applied') : null
    ]));
    if (!applied) {
      section.append(node('p',{ class:'metadata-detail-help', text:'아직 적용된 웹 메타데이터가 없습니다.' }));
      return section;
    }
    const data = applied.data || {};
    section.append(node('div',{ class:'metadata-detail-applied' },[
      metadataCoverVisual('metadata-detail-cover', data.coverUrl, data.title, '적용된 작품 표지'),
      node('div',{ class:'metadata-detail-copy' },[
        node('strong',{ 'data-user-content':data.title?'':null,text:data.title || '제목 없음' }),
        data.author ? node('span',{ text:`작가 · ${data.author}` }) : null,
        data.synopsis ? node('p',{ 'data-user-content':'',text:data.synopsis }) : null,
        tagList(data),
        node('small',{ text:`${appliedProviderSummary(applied)} · ${applied.updatedAt || applied.createdAt || ''}` })
      ])
    ]));
    return section;
  }

  function renderCollect(payload) {
    const canEdit = !!payload.canEdit;
    const providers = Array.isArray(payload.providers) ? payload.providers : page.providers;
    const metadataAvailableForLocale = payload.metadataAvailableForLocale !== false && page.metadataAvailableForLocale !== false;
    const activeCollectionJob = activeSelectedCollectionJob();
    const collectionLocked = !!activeCollectionJob;
    const section = node('section',{ class:'metadata-detail-section' },[
      node('div',{ class:'metadata-detail-section-head' },[node('h3',{ text:'인터넷에서 수집' }), pageButton('후보 새로고침','refresh-detail')]),
      node('p',{ class:'metadata-detail-help', text:'선택한 공급자부터 조회하고 필요한 필드가 부족하면 다른 활성 공급자로 이어서 수집합니다. 동일 작품으로 안전하게 판정된 후보의 표지·소개·장르·태그 등을 자동 합성하며, 애매한 결과만 수동 검토 후보로 남깁니다.' })
    ]);
    if (!metadataAvailableForLocale) {
      section.append(node('div',{ class:'metadata-page-empty metadata-locale-restriction', role:'note' },[
        node('strong',{ text:'한국어 사이트 언어에서만 제공됩니다.' }),
      ]));
      return section;
    }
    if (payload.featurePermissions ? payload.featurePermissions.metadataCollect===false : !canEdit) {
      section.append(node('p',{ class:'metadata-detail-help', text:'현재 계정에는 수집·적용 권한이 없습니다.' }));
      return section;
    }
    section.append(node('div',{ class:'metadata-collect-grid' },[
      node('div',{ class:'metadata-provider-checks' },providers.map(provider => node('label',{},[
        node('input',{ type:'checkbox', value:provider.id, checked:provider.enabled, disabled:!provider.enabled, dataset:{ detailProvider:provider.id } }),
        node('span',{ text:provider.name })
      ]))),
      node('input',{ class:'metadata-official-url', type:'url', inputMode:'url', maxlength:2048, placeholder:'선택 사항: 공식 작품 URL', dataset:{ detailOfficialUrl:'1' } }),
      node('div',{ class:'metadata-inline-buttons', dataset:{ metadataPageJobLockPass:jobLockPass } },[
        pageButton(collectionLocked ? '수집 중…' : '자동 검색','collect-search',{ primary:true, disabled:collectionLocked }),
        pageButton(collectionLocked ? '수집 중…' : '공식 URL 수집','collect-url',{ disabled:collectionLocked })
      ]),
      collectionLocked ? node('p',{ class:'metadata-detail-help', text:`이 작품의 수집 작업이 진행 중입니다${activeCollectionJob?.message ? ` · ${activeCollectionJob.message}` : ''}. 완료될 때까지 중복 실행을 막습니다.` }) : null,

    ]));
    return section;
  }

  function renderManualEditor(payload) {
    if (!payload.canEdit) return null;
    const coverMaxBytes = manualCoverLimitBytes(payload);
    const data = payload.applied?.data || {};
    const input = (field, label, attrs = {}) => node('label',{ class:'metadata-manual-field' },[
      node('span',{ class:'metadata-manual-field-head' },[
        node('span',{ text:label }),
        node('span',{ class:'metadata-manual-clear-label' },[
          node('input',{ type:'checkbox', dataset:{ manualClearField:field }, 'aria-label':`${label} 기존 값 비우기` }),
          node('span',{ text:'기존 값 비우기' })
        ])
      ]),
      node('input',{ type:'text', maxlength:attrs.maxlength || 300, value:attrs.value ?? data[field] ?? '', placeholder:attrs.placeholder || '', dataset:{ manualField:field } })
    ]);
    return node('details',{ class:'metadata-detail-section metadata-manual-editor', dataset:{ manualMetadataForm:'1' } },[
      node('summary',{ class:'metadata-manual-summary' },[
        node('span',{ class:'metadata-manual-summary-title', text:'직접 입력' }),
        node('span',{ class:'metadata-manual-summary-state', text:'열기' })
      ]),
      node('div',{ class:'metadata-manual-body' },[
        node('p',{ class:'metadata-detail-help', text:'입력한 항목과 선택한 표지만 현재 작품 정보에 덮어씁니다. 비워 둔 항목은 기존 값을 유지합니다.' }),
        node('label',{ class:'metadata-manual-cover-upload' },[
          node('span',{ class:'metadata-manual-field-head' },[node('span',{ text:'표지 이미지 업로드' }),node('span',{ class:'metadata-manual-clear-label' },[node('input',{ type:'checkbox', dataset:{ manualClearField:'cover' }, 'aria-label':'기존 표지 비우기' }),node('span',{ text:'기존 표지 비우기' })])]),
          localizedFileInput(node('input',{ type:'file', accept:'image/*,.jpg,.jpeg,.jfif,.png,.webp,.gif,.avif,.bmp,.file', dataset:{ manualCoverFile:'1' } })),
          node('small',{ text:`JPEG, PNG, WebP, GIF, AVIF, BMP, .file · 최대 ${formatByteLimit(coverMaxBytes)}` })
        ]),
        node('div',{ class:'metadata-manual-grid' },[
          input('title','제목'),
          input('author','작가',{ maxlength:160 }),
          input('publicationStatus','연재 상태',{ maxlength:80, placeholder:'예: 연재 중, 완결' }),
          input('publicationYear','출간 연도',{ maxlength:4, value:data.publicationYear || '', placeholder:'예: 2026' }),
          input('sourceLanguage','언어',{ maxlength:24, placeholder:'예: ko' }),
          input('genres','장르',{ maxlength:1000, value:(data.genres || []).join(', '), placeholder:'쉼표로 구분' }),
          input('tags','태그',{ maxlength:1600, value:(data.tags || []).join(', '), placeholder:'쉼표로 구분' }),
          node('label',{ class:'metadata-manual-field metadata-manual-synopsis' },[
            node('span',{ class:'metadata-manual-field-head' },[node('span',{ text:'소개글' }),node('span',{ class:'metadata-manual-clear-label' },[node('input',{ type:'checkbox', dataset:{ manualClearField:'synopsis' }, 'aria-label':'소개글 기존 값 비우기' }),node('span',{ text:'기존 값 비우기' })])]),
            node('textarea',{ maxlength:8000, rows:5, value:data.synopsis || '', placeholder:'작품 소개를 입력하세요.', dataset:{ manualField:'synopsis' } })
          ])
        ]),
        node('div',{ class:'metadata-manual-actions' },[
          pageButton('입력 내용과 표지 저장','save-manual',{ primary:true })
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

  function renderCandidateProviders(group) {
    const providers = Array.isArray(group?.providers) ? group.providers : [];
    if (!providers.length) return null;
    return node('div',{ class:'metadata-candidate-provider-list' },providers.map(provider => {
      const label = `${provider.providerName || provider.providerId || '공급자'} · ${Math.round((Number(provider.matchScore)||0)*100)}%`;
      return provider.sourceUrl
        ? node('a',{ class:'metadata-candidate-provider', href:provider.sourceUrl, target:'_blank', rel:'noopener noreferrer', title:'공식 작품 페이지 열기', text:label })
        : node('span',{ class:'metadata-candidate-provider', text:label });
    }));
  }

  function renderCandidates(payload) {
    const canEdit = !!payload.canEdit;
    const groups = metadataCandidateGroups(payload);
    const candidateCount = Math.max(groups.reduce((total, group) => total + Math.max(1, Number(group.count) || 1), 0), Number(payload.candidateCount) || 0);
    const groupedCount = Math.max(0, candidateCount - groups.length);
    const title = groupedCount
      ? `수집 후보 ${candidateCount}건 · 동일 정보 기준 ${groups.length}묶음 · 중복 ${groupedCount}건 정리`
      : `수집 후보 ${candidateCount}건`;
    const section = node('section',{ class:'metadata-detail-section' },[
      node('div',{ class:'metadata-detail-section-head' },[node('h3',{ text:title })])
    ]);
    if (!groups.length) {
      section.append(node('p',{ class:'metadata-detail-help', text:'수집된 후보가 없습니다.' }));
      return section;
    }
    if (groupedCount) section.append(node('p',{ class:'metadata-detail-help', text:`내용이 같은 후보 ${groupedCount}건을 공급자 출처를 유지한 채 묶었습니다. 묶음 적용은 일치율과 공급자 우선순위가 가장 높은 대표 후보를 사용합니다.` }));
    for (const group of groups) {
      const data = group.data || {};
      const fields = metadataFields(group);
      const representativeId = String(group.representativeId || '');
      const groupId = String(group.id || '');
      const count = Math.max(1, Number(group.count) || 1);
      const card = node('article',{ class:`metadata-candidate-page-card${count > 1 ? ' metadata-candidate-grouped' : ''}`, dataset:{ candidateId:representativeId, candidateGroupId:groupId, candidateGroupCount:String(count), coverRetryCandidateId:group.coverRetryCandidateId || '' } },[
        node('div',{ class:'metadata-detail-candidate-main' },[
          metadataCoverVisual('metadata-detail-cover', data.coverUrl, data.title, '후보 작품 표지'),
          node('div',{ class:'metadata-detail-copy' },[
            node('div',{ class:'metadata-candidate-title-row' },[
              node('strong',{ 'data-user-content':data.title?'':null,text:data.title || '제목 없음' }),
              node('span',{ class:'metadata-candidate-score', text:`일치 ${Math.round((Number(group.matchScore)||0)*100)}%${count > 1 ? ` · 동일 후보 ${count}개` : ''}` })
            ]),
            data.author ? node('span',{ 'data-user-content':'',text:data.author }) : null,
            renderCandidateProviders(group),
            Number(group.coverVariantCount) > 1 ? node('small',{ class:'metadata-candidate-cover-variants', text:`표지 ${Number(group.coverVariantCount)}종 · 적용 시 대표 공급자의 표지를 사용합니다.` }) : null,
            data.synopsis ? node('p',{ 'data-user-content':'',text:data.synopsis }) : null,
            tagList(data),
            group.coverError ? node('p',{class:'metadata-detail-help',role:'status',text:group.coverError}) : null
          ])
        ]),
        metadataComparison(payload.applied?.data || {}, data, fields, FIELD_LABELS),
        canEdit ? node('div',{ class:'metadata-candidate-fields' },fields.map(field => node('label',{},[
          node('input',{ type:'checkbox', checked:metadataFieldChanged(payload.applied?.data || {}, data, field), value:field, dataset:{ candidateField:field } }),
          node('span',{},[node('strong',{ text:FIELD_LABELS[field] }), valueText(data,field) && !['synopsis','cover'].includes(field) ? node('small',{ text:valueText(data,field).slice(0,150) }) : null])
        ]))) : null,
        (canEdit||payload.featurePermissions?.metadataDelete!==false||payload.featurePermissions?.metadataCollect!==false) ? node('div',{ class:'metadata-inline-buttons metadata-candidate-actions' },[
          canEdit ? pageButton(count > 1 ? '묶음 선택 항목 적용' : '선택 항목 적용','apply-candidate',{ primary:true, disabled:fields.length < 1 }) : null,
          group.coverRetryCandidateId && payload.featurePermissions?.metadataCollect!==false ? pageButton('표지 다시 받기','retry-cover',{dataset:{coverRetryCandidateId:group.coverRetryCandidateId}}) : null,
          payload.featurePermissions?.metadataDelete!==false ? pageButton(count > 1 ? '묶음 전체 삭제' : '후보 삭제','delete-candidate',{ danger:true }) : null
        ]) : null
      ]);
      section.append(card);
    }
    return section;
  }


  function renderDetail(payload, options = {}) {
    const body = document.getElementById('metadata-detail-body');
    if (!body || !page.selected) return 0;
    const selectedId = String(page.selected.id || '');
    const sameManualWork = page.manualWorkId === selectedId;
    const previousBaseline = sameManualWork ? page.manualBaseline : null;
    const previousDraft = sameManualWork && !page.resetManualDraftOnRender ? capturePageManualDraft(body, page.manualDraftFile) : null;
    const preserveManualDraft = !!previousDraft && !!previousBaseline && pageManualDraftChanged(previousDraft, previousBaseline);
    const candidateUiState = options.candidateUiState instanceof Map ? options.candidateUiState : captureCandidateUiState(page.selectedPayload);
    page.resetManualDraftOnRender = false;
    document.getElementById('metadata-work-detail-empty').hidden = true;
    document.getElementById('metadata-work-detail-content').hidden = false;
    document.getElementById('metadata-detail-title').toggleAttribute('data-user-content',!!(page.selected.title||page.selected.fileName));
    document.getElementById('metadata-detail-title').textContent = page.selected.title || page.selected.fileName || '작품';
    document.getElementById('metadata-detail-subtitle').toggleAttribute('data-user-content',!!(page.selected.author||page.selected.categoryPath));
    document.getElementById('metadata-detail-subtitle').textContent = [page.selected.author,page.selected.categoryPath].filter(Boolean).join(' · ') || '웹 메타데이터 후보를 검토합니다.';
    const deleteFile = document.getElementById('metadata-detail-delete-file');
    if (deleteFile) { deleteFile.hidden = payload.canDeleteFile !== true || !payload.deleteFileTarget?.novelId; deleteFile.disabled = page.fileDeleting === true; }
    const readerLink = document.getElementById('metadata-detail-reader-link');
    readerLink.href = `/library.html?focusNovelId=${encodeURIComponent(page.selected.id)}&view=shelf`;
    body.replaceChildren(...[renderApplied(payload.applied,!!payload.canEdit),renderManualEditor(payload),renderCollect(payload),renderCandidates(payload)].filter(Boolean));
    page.manualBaseline = capturePageManualDraft(body, null);
    page.manualWorkId = selectedId;
    if (preserveManualDraft) restorePageManualDraft(body, previousDraft, previousBaseline);
    else page.manualDraftFile = null;
    const invalidated = restoreCandidateUiState(candidateUiState, payload, body);
    syncDetailCollectionLock();
    return invalidated;
  }


  function selectedDetailProviders() {
    return Array.from(document.querySelectorAll('[data-detail-provider]:checked')).map(input => input.value).filter(Boolean);
  }


  function installBrowserCapturePairing(pairing) {
    const workflow = { ...pairing, readerOrigin:location.origin };
    page.browserCapturePairing = workflow;
    globalThis.__TXT_READER_METADATA_CAPTURE_PAIRING = workflow;
    globalThis.__TXT_READER_METADATA_CAPTURE_HELPER_IMPORT = async payload => {
      const workId = String(payload?.workId || '');
      if (!page.selected || workId !== String(page.selected.id)) {
        const message = '현재 선택한 작품과 브라우저 캡처 작업이 일치하지 않습니다.';
        setDetailStatus(`브라우저 캡처 가져오기 실패: ${message}`,true);
        return { ok:false, error:message };
      }
      const serial = page.detailSelectionSerial || 0;
      const current = () => String(page.selected?.id || '') === workId && (page.detailSelectionSerial || 0) === serial;
      let result;
      try {
        result = await api.importMetadataBrowserCapture(workId, {
          pairingToken:String(payload?.pairingToken || ''),
          capture:payload?.capture || null
        });
      } catch (error) {
        if (current()) setDetailStatus(`브라우저 캡처 가져오기 실패: ${error.message || error}`,true);
        return { ok:false, error:String(error.message || error) };
      }

      if (!current()) return { ok:true, replayed:!!result.replayed, providerName:result.providerName || result.providerId || '', candidateId:result.candidate?.id || '', warnings:result.warnings || [] };
      // The server mutation already succeeded at this point. UI refresh failures must
      // not be reported back to Metadata Helper as if the candidate import failed.
      page.browserCapturePairing = null;
      globalThis.__TXT_READER_METADATA_CAPTURE_PAIRING = null;
      const replayText = result.replayed ? ' · 이미 저장된 동일 캡처 요청을 확인했습니다.' : '';
      setDetailStatus(`${result.providerName || '공급자'} 브라우저 캡처 후보를 저장했습니다${replayText}${(result.warnings || []).length ? ` · ${result.warnings.join(' · ')}` : ''}`);
      try {
        await Promise.all([call('loadSelectedDetail', true),call('refreshOverview')]);
        if (current()) await call('refreshSelectedWorkSummary', result?.applied ?? page.selectedPayload?.applied);
      } catch (refreshError) {
        if (current()) setDetailStatus(`${result.providerName || '공급자'} 후보 저장은 완료됐지만 화면 갱신이 지연됐습니다. 새로고침하면 확인할 수 있습니다. · ${cleanText(refreshError?.message || refreshError,240)}`,false);
      }
      return { ok:true, replayed:!!result.replayed, providerName:result.providerName || result.providerId || '', candidateId:result.candidate?.id || '', warnings:result.warnings || [] };
    };
  }

  const {saveCurrentManualMetadata,confirmPendingManualEdit,handleDetailAction} = createMetadataDetailActions({page,api,callbacks,call,pageManualDirty,resetPageManualDraftState,capturePageManualDraft,pageManualDraftChanged,manualCoverLimitBytes,formatByteLimit,setDetailStatus,installBrowserCapturePairing,renderDetail,selectedDetailProviders,syncDetailCollectionLock});

  return {
    manualCoverLimitBytes,
    pageManualDirty,
    resetPageManualDraftState,
    captureCandidateUiState,
    syncDetailCollectionLock,
    metadataProviderName,
    setDetailStatus,
    renderDetail,
    confirmPendingManualEdit,
    handleDetailAction,
    saveCurrentManualMetadata,
    installBrowserCapturePairing
  };
}
