import {hasLibraryManagementPermissionSnapshot} from './library-list-actions.mjs';
import {getUiLocale} from '../core/ui-locale.mjs';
import { createEl } from '../core/utils.mjs';
import { applyLibraryVariantMergeInPlace, libraryVariantIds } from './library-variant-local-merge.mjs';
import { activateModalFocus } from './ui/modal-focus-manager.mjs';
import { showConfirmDialog } from './ui/dialog-prompts.mjs';
import {canDeleteVariantFile,deleteVariantFile,refreshAfterVariantDelete} from './library-variant-file-delete.mjs';

export const LIBRARY_VARIANT_GROUP_DIALOG_PASS = 'v725-library-variant-group-dialog-pass';
export const LIBRARY_VARIANT_DIALOG_STATE_PASS = 'v725-library-variant-dialog-state-pass';
export const LIBRARY_VARIANT_COMPARE_UI_PASS = 'v725-library-variant-compare-ui-pass';
export const LIBRARY_VARIANT_UNDO_UI_PASS = 'v725-library-variant-undo-ui-pass';
export const LIBRARY_VARIANT_FOCUS_PASS = 'v734-library-variant-focus-pass';

const DIALOG_STATE_LIMIT = 24;

function text(value) { return String(value || '').trim(); }
function uniqueIds(novel = {}) {
  return [...new Set([novel.id, ...(Array.isArray(novel.variantMemberIds) ? novel.variantMemberIds : [])].map(text).filter(Boolean))];
}
function sameGroup(left = {}, right = {}) {
  const ids = new Set(uniqueIds(left));
  return uniqueIds(right).some(id => ids.has(id));
}
function percent(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `${Math.round(Math.max(0, Math.min(1, number)) * 100)}%` : '';
}
function similarityReasons(similarity = null) {
  if (!similarity) return [];
  if (similarity.manualIncluded) return ['수동 묶음'];
  if (similarity.titleOnlyMatch) return ['작품 제목 일치', '본문 동일성 미확인 · 표시 전용 묶음'];
  const out = [];
  if (Number.isFinite(Number(similarity.score))) out.push(`종합 ${percent(similarity.score)}`);
  const breakdown = similarity.breakdown || {};
  if (Number(breakdown.title) >= .9) out.push(`제목 ${percent(breakdown.title)}`);
  if (Number(breakdown.author) === 1) out.push('작가 일치');
  else if (breakdown.author != null && Number(breakdown.author) === 0) out.push('작가 불일치');
  if (Number(breakdown.synopsis) >= .7) out.push(`소개 ${percent(breakdown.synopsis)}`);
  if (Number(breakdown.prefix) >= .75) out.push(`본문 ${percent(breakdown.prefix)}`);
  if (Number(breakdown.range) >= .5) out.push(`회차 범위 ${percent(breakdown.range)}`);
  if (similarity.folderTitleMatch) out.push('회차 폴더·판본 제목 일치');
  if (similarity.exactContent) out.push('본문 표본 일치');
  if (similarity.contentStrong || similarity.contentIdentityStrong || similarity.contentReview) out.push('본문 유사도 높음');
  return out.slice(0, 6);
}
function itemSubtitle(novel = {}) {
  return [text(novel.author), text(novel.categoryPath), novel.isMultiFile ? `${Number(novel.episodeCount || 0).toLocaleString('ko-KR')}화` : text(novel.fileName)].filter(Boolean).join(' · ');
}
function formatBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  if (!bytes) return '';
  const units = ['B','KB','MB','GB'];
  let amount = bytes;
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) { amount /= 1024; index += 1; }
  const digits = index === 0 ? 0 : amount >= 100 ? 0 : amount >= 10 ? 1 : 2;
  return `${amount.toFixed(digits)} ${units[index]}`;
}
function formatDate(value) {
  const ms = Math.max(0, Number(value) || 0);
  if (!ms) return '';
  try { return new Intl.DateTimeFormat(getUiLocale(), { year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date(ms)); }
  catch { return ''; }
}
function formatRange(compare = {}, novel = {}) {
  const start = Number(compare?.rangeStart ?? novel?.rangeStart) || 0;
  const end = Number(compare?.rangeEnd ?? novel?.rangeEnd) || 0;
  const unit = (compare?.rangeUnit || novel?.rangeUnit) === 'volume' ? '권' : '화';
  if (end || compare?.rangeStart === 0 || novel?.rangeStart === 0) return start !== end ? `${start.toLocaleString('ko-KR')}–${end.toLocaleString('ko-KR')}${unit}` : `${end.toLocaleString('ko-KR')}${unit}`;
  if (novel?.isMultiFile && Number(novel.episodeCount) > 0) return `${Number(novel.episodeCount).toLocaleString('ko-KR')}화`;
  return '';
}
function relationLabel(value) {
  const labels = { canonical:'현재 대표작', superseded:'이전/부분 판본', 'duplicate-copy':'동일본', 'alternate-edition':'다른 판본' };
  return labels[text(value)] || '';
}
function modeLabel(novel = {}, grouped = false) {
  if (novel.variantGroupMode === 'manual') return '수동 묶음';
  if (grouped || novel.variantGroupMode === 'auto') return '자동 묶음';
  return '단독 작품';
}
function qualityReasons(compare = null) {
  if (!compare) return [];
  const out = [];
  if (compare.manual) out.push('사용자 지정 대표작');
  if (Number(compare.rangeSpan) > 0) out.push(`표기 범위 ${Number(compare.rangeSpan).toLocaleString('ko-KR')}개`);
  if (compare.complete) out.push('완결 범위');
  if (Number(compare.rangeEnd) > 0) out.push(`회차 ${formatRange(compare)}`);
  if (Number(compare.bytes) > 0) out.push(`본문 ${formatBytes(compare.bytes)}`);
  if (Number(compare.metadataCompleteness) > 0) out.push(`메타데이터 ${Number(compare.metadataCompleteness)}/3`);
  if ((Array.isArray(compare.reasons) ? compare.reasons : []).includes('decode-clean')) out.push('디코딩 상태 양호');
  return out.slice(0, 5);
}
function createFacts(novel = {}, compare = null) {
  const values = [];
  const bytes = formatBytes(compare?.bytes);
  const date = formatDate(compare?.mtimeMs);
  const range = formatRange(compare, novel);
  if (bytes) values.push(['파일', bytes]);
  if (date) values.push(['수정', date]);
  if (range) values.push(['회차', range]);
  if (novel.isMultiFile && Number(novel.episodeCount) > 0) values.push(['구성', `회차 파일 ${Number(novel.episodeCount).toLocaleString('ko-KR')}개 · 표시 묶음`]);
  if (!values.length) return null;
  return createEl('div', { class:'library-variant-compare-facts' }, values.map(([label, value]) => createEl('span', {}, [
    createEl('small', { text:label }), createEl('strong', { text:value })
  ])));
}
function createBreakdown(similarity = null) {
  const breakdown = similarity?.breakdown || null;
  if (!breakdown) return null;
  const definitions = [
    ['title','제목'], ['author','작가'], ['synopsis','소개'], ['prefix','본문 앞부분'], ['middle','본문 중간'], ['range','회차 범위']
  ];
  const rows = definitions.flatMap(([key, label]) => {
    const raw = breakdown[key];
    if (raw == null || !Number.isFinite(Number(raw))) return key==='prefix'||key==='middle'?[createEl('div',{class:'library-variant-breakdown-row'},[createEl('span',{text:label}),createEl('span',{text:'본문 비교 대기 또는 불가'})])]:[];
    const score = Math.max(0, Math.min(1, Number(raw)));
    return [createEl('div', { class:'library-variant-breakdown-row' }, [
      createEl('span', { class:'library-variant-breakdown-label', text:label }),
      createEl('span', { class:'library-variant-breakdown-track', 'aria-hidden':'true' }, [
        createEl('span', { class:'library-variant-breakdown-fill', style:{ width:`${Math.round(score * 100)}%` } })
      ]),
      createEl('strong', { class:'library-variant-breakdown-value', text:percent(score) })
    ])];
  });
  if (!rows.length) return null;
  return createEl('details', { class:'library-variant-breakdown' }, [
    createEl('summary', { text:'유사도 상세' }),
    createEl('div', { class:'library-variant-breakdown-grid' }, rows)
  ]);
}
function searchMatches(novel = {}, query = '') {
  const q = text(query).toLocaleLowerCase('ko-KR');
  if (!q) return true;
  return [novel.title, novel.author, novel.fileName, novel.categoryPath]
    .map(value => text(value).toLocaleLowerCase('ko-KR'))
    .some(value => value.includes(q));
}
function dialogStateStore(app) {
  if (!(app?.state?.libraryVariantDialogState instanceof Map)) app.state.libraryVariantDialogState = new Map();
  return app.state.libraryVariantDialogState;
}
function dialogStateKey(novel = {}, mode = '') { return `${text(mode)}:${text(novel.id)}`; }
function readDialogState(app, key) { return dialogStateStore(app).get(key) || { query:'', scrollTop:0 }; }
function writeDialogState(app, key, value = {}) {
  const store = dialogStateStore(app);
  if (store.has(key)) store.delete(key);
  store.set(key, { pass:LIBRARY_VARIANT_DIALOG_STATE_PASS, query:text(value.query).slice(0, 80), scrollTop:Math.max(0, Number(value.scrollTop) || 0) });
  while (store.size > DIALOG_STATE_LIMIT) store.delete(store.keys().next().value);
}

function captureShelfVisualAnchor(app, sourceNovel = {}) {
  const box = app?.els?.novelList;
  if (!box) return null;
  const ids = new Set(libraryVariantIds(sourceNovel));
  const card = Array.from(box.querySelectorAll?.('.library-shelf-card[data-novel-id]') || [])
    .find(node => ids.has(text(node.dataset?.novelId)));
  let boxTop = 0;
  let cardTop = 0;
  try {
    boxTop = Number(box.getBoundingClientRect?.().top) || 0;
    cardTop = card ? (Number(card.getBoundingClientRect?.().top) || boxTop) : boxTop;
  } catch {}
  return { scrollTop:Math.max(0, Number(box.scrollTop) || 0), offset:Math.round(cardTop - boxTop) };
}

function restoreShelfVisualAnchor(app, representativeId = '', snapshot = null) {
  const box = app?.els?.novelList;
  if (!box || !snapshot) return;
  const card = representativeId
    ? Array.from(box.querySelectorAll?.('.library-shelf-card[data-novel-id]') || []).find(node => text(node.dataset?.novelId) === text(representativeId))
    : null;
  if (!card) { box.scrollTop = Math.max(0, Number(snapshot.scrollTop) || 0); return; }
  try {
    const boxTop = Number(box.getBoundingClientRect?.().top) || 0;
    const cardTop = Number(card.getBoundingClientRect?.().top) || boxTop;
    const delta = Math.round(cardTop - boxTop - (Number(snapshot.offset) || 0));
    if (Math.abs(delta) > 1) box.scrollTop = Math.max(0, (Number(box.scrollTop) || 0) + delta);
  } catch {
    box.scrollTop = Math.max(0, Number(snapshot.scrollTop) || 0);
  }
}

function createRow({ novel, similarity = null, grouped = false, current = false, onMerge, onExclude, onSeparate, onDelete } = {}) {
  const reasons = similarityReasons(similarity);
  const compare = novel?.variantCompare || null;
  const quality = qualityReasons(compare);
  const relation = relationLabel(novel?.relation);
  const badges = [modeLabel(novel, grouped), relation, current ? '현재 카드' : ''].filter(Boolean);
  const actions = [];
  if (typeof onMerge === 'function') actions.push(createEl('button', { type:'button', class:'library-variant-group-row-action primary', text:'묶기' }));
  if (typeof onExclude === 'function') actions.push(createEl('button', { type:'button', class:'library-variant-group-row-action caution', text:'다른 작품으로 지정', title:'향후 자동 중복 판정에서도 서로 묶이지 않도록 저장합니다.' }));
  if (typeof onSeparate === 'function') actions.push(createEl('button', { type:'button', class:'library-variant-group-row-action danger-soft', text:'분리' }));
  if (typeof onDelete === 'function') actions.push(createEl('button',{type:'button',class:'library-variant-group-row-action danger-soft',text:'파일 삭제'}));
  const row = createEl('article', { class:`library-variant-group-row${current ? ' is-current' : ''}${grouped ? ' is-grouped' : ''}`, dataset:{ variantCompareUiPass:LIBRARY_VARIANT_COMPARE_UI_PASS,variantId:text(novel?.id) } }, [
    createEl('div', { class:'library-variant-group-row-copy' }, [
      badges.length ? createEl('div', { class:'library-variant-row-badges' }, badges.map(value => createEl('span', { text:value }))) : null,
      createEl('strong', { class:'library-variant-group-row-title', text:text(novel?.title || novel?.fileName || novel?.id || '작품') }),
      createEl('span', { class:'library-variant-group-row-sub', text:itemSubtitle(novel) || text(novel?.id) }),
      createFacts(novel, compare),
      quality.length && (grouped || novel?.variantGroupMode === 'manual' || novel?.variantGroupMode === 'auto')
        ? createEl('div', { class:'library-variant-quality-reasons' }, [createEl('small', { text:'대표 선정 기준' }), createEl('span', { text:quality.join(' · ') })])
        : null,
      reasons.length ? createEl('span', { class:'library-variant-group-row-reasons' }, reasons.map(reason => createEl('span', { text:reason }))) : null,
      createBreakdown(similarity),
      grouped ? createEl('span', { class:'library-variant-group-row-note', text:novel?.variantGroupMode === 'manual' ? '수동 묶음에 포함됨' : '현재 중복 묶음에 포함됨' }) : null
    ]),
    actions.length ? createEl('div', { class:'library-variant-group-row-actions' }, actions) : null
  ]);
  let index = 0;
  if (typeof onMerge === 'function') actions[index++].addEventListener('click', () => onMerge(novel));
  if (typeof onExclude === 'function') actions[index++].addEventListener('click', () => onExclude(novel));
  if (typeof onSeparate === 'function') actions[index++].addEventListener('click', () => onSeparate(novel));
  if (typeof onDelete === 'function') actions[index++].addEventListener('click',event=>onDelete(novel,event.currentTarget));
  return row;
}

function buildVariantMemberNovel(baseNovel, item) {
  return {
    id:item.id,
    title:item.title || item.fileName || item.id,
    fileName:item.fileName || '',
    categoryPath:item.categoryPath || '',
    singlePath:item.relativePath||'',
    relativePath:item.relativePath||'',
    author:item.author || '',
    rangeStart:item.rangeStart ?? null,
    rangeEnd:item.rangeEnd ?? null,
    rangeUnit:item.rangeUnit || 'unknown',
    isMultiFile:!!item.isMultiFile,
    isVirtualEpisodeGroup:!!item.isVirtualEpisodeGroup,
    episodeCount:Number(item.episodeCount) || 0,
    relation:item.relation || '',
    variantGroupMode:baseNovel.variantGroupMode || '',
    variantCompare:item.variantCompare || null,
    similarity:item.similarity || null
  };
}

export function openLibraryVariantGroupDialog(app, novel, mode = 'merge', deps = {}) {
  const api = app?.api;
  if (!api || !novel?.id) return Promise.resolve(null);
  const canEdit = app?.state?.userAccessSnapshot?.featurePermissions?.variantEdit!==false && hasLibraryManagementPermissionSnapshot(app?.state?.userAccessSnapshot);
  if (!canEdit && mode !== 'candidates') return Promise.resolve(null);
  const normalizedMode = ['merge','candidates','separate'].includes(mode) ? mode : 'merge';
  const stateKey = dialogStateKey(novel, normalizedMode);
  const savedState = readDialogState(app, stateKey);
  let busy = false;
  let settled = false;
  let searchTimer = 0;
  let requestSerial = 0;
  let cachedCurrent = null;
  let cachedSuggestions = [];
  let uncertain=false,candidateSerial=0;
  const requests=new Set();
  const returnFocus = deps.returnFocus?.() || document.activeElement;
  let returnFocusNovelId = text(novel.id);
  const titleMap = { merge:'다른 작품과 묶기', candidates:'중복 후보 보기', separate:'묶음에서 분리' };
  const descMap = {
    merge:'실제 파일은 변경하지 않고 카드형 서재의 표시 묶음만 수동으로 지정합니다.',
    candidates:'자동 판정 근거와 판본 정보를 비교해 묶거나, 서로 다른 작품으로 고정할 수 있습니다.',
    separate:'선택한 구성원을 묶음에서 분리하고 다시 자동으로 붙지 않도록 기억합니다.'
  };

  const status = createEl('p', { class:'library-variant-group-status', role:'status', 'aria-live':'polite', text:'불러오는 중…' });
  const list = createEl('div', { class:'library-variant-group-list', tabindex:'-1' });
  const search = createEl('input', { class:'library-variant-group-search', type:'search', placeholder:normalizedMode === 'candidates' ? '현재 묶음·후보에서 검색' : '작품명 또는 작가로 검색', autocomplete:'off', maxlength:'80', value:savedState.query || '' });
  const close = createEl('button', { class:'library-variant-group-close', type:'button', 'aria-label':'닫기', text:'×' });
  const refresh=createEl('button',{type:'button',class:'library-variant-group-done',text:'새로고침'});
  const exclusionNote = normalizedMode === 'separate' ? null : createEl('div', { class:'library-variant-exclusion-note' }, [
    createEl('strong', { text:'다른 작품으로 지정' }),
    createEl('span', { text:'은 두 작품이 향후 자동 중복 판정에서도 다시 묶이지 않도록 기억합니다. 실행 직후에는 되돌릴 수 있습니다.' })
  ]);
  const dialog = createEl('section', { class:'library-variant-group-dialog', role:'dialog', 'aria-modal':'true', 'aria-labelledby':'library-variant-group-title', dataset:{ libraryVariantGroupDialogPass:LIBRARY_VARIANT_GROUP_DIALOG_PASS, libraryVariantDialogStatePass:LIBRARY_VARIANT_DIALOG_STATE_PASS } }, [
    createEl('header', { class:'library-variant-group-header' }, [
      createEl('div', {}, [createEl('h2', { id:'library-variant-group-title', text:titleMap[normalizedMode] }), createEl('p', { text:descMap[normalizedMode] })]),
      close
    ]),
    normalizedMode !== 'separate' ? createEl('div', { class:'library-variant-group-search-wrap' }, [search]) : null,
    exclusionNote,
    status,
    list,
    createEl('footer', { class:'library-variant-group-footer' }, [refresh,createEl('button', { type:'button', class:'library-variant-group-done close-done', text:'닫기' })])
  ]);
  const overlay = createEl('div', { class:'library-variant-group-overlay' }, dialog);
  document.body.append(overlay);
  const done = dialog.querySelector('.close-done');
  let deactivateFocus = () => {};

  return new Promise(resolve => {
    const persistDialogState = () => writeDialogState(app, stateKey, { query:normalizedMode === 'separate' ? '' : search.value, scrollTop:list.scrollTop });
    const finish = value => {
      if (settled) return;
      settled = true;
      clearTimeout(searchTimer);
      requestSerial++;candidateSerial++;for(const controller of requests)controller.abort();requests.clear();
      persistDialogState();
      deactivateFocus();
      overlay.remove();
      const refreshedFocus = returnFocusNovelId
        ? Array.from(app?.els?.novelList?.querySelectorAll?.('[data-novel-id]') || []).find(node => text(node.dataset?.novelId) === returnFocusNovelId)?.querySelector?.('.library-shelf-menu-btn,.library-action-btn,.library-shelf-open-btn')
        : null;
      try { (refreshedFocus || (returnFocus?.isConnected ? returnFocus : null))?.focus?.({ preventScroll:true }); } catch {}
      resolve(value);
    };
    const setBusy = value => {
      busy = !!value;
      if(busy){clearTimeout(searchTimer);requestSerial++;candidateSerial++;for(const controller of requests)controller.abort();requests.clear();}
      close.disabled = busy;
      if (done) done.disabled = busy;
      search.disabled = busy;
      refresh.disabled=busy;
      for(const button of list.querySelectorAll('button'))button.disabled=busy||uncertain;
      dialog.classList.toggle('is-busy', busy);
    };
    const reload = async source => {
      app.state.libraryShelfFacetsLoaded = false;
      await app.library?.loadShelf?.({ reset:true, preserveScroll:true, preserveLoadedWindow:true, source });
    };
    const showMutationToast = (result, success, options = {}) => {
      const token = text(result?.undo?.token);
      if (!token || typeof deps.actionToast !== 'function') {
        deps.toast?.(app, 'success', '서재 묶음', success);
        return;
      }
      const anchor = options.undoAnchor || captureShelfVisualAnchor(app, novel);
      deps.actionToast(app, 'success', '서재 묶음', success, {
        label:'실행 취소',
        timeout:8500,
        onAction:async () => {
          const undone = await api.undoNovelVariant(novel.id, token);
          if (options.undoReload !== false) {
            await reload('variant-manual-undo');
            restoreShelfVisualAnchor(app, text(undone?.item?.id || novel.id), anchor);
          }
          deps.toast?.(app, 'success', '실행 취소', '이전 중복·판본 상태를 복원했습니다.');
        }
      });
    };
    const mutate = async (label, work, success, options = {}) => {
      if (busy) return null;
      persistDialogState();
      setBusy(true);
      status.classList.remove('error');
      status.textContent = label;
      try {
        const result = await work();
        let handledLocally = false;
        if (typeof options.applyLocal === 'function') handledLocally = options.applyLocal(result) === true;
        if (!handledLocally && options.reload !== false) await reload(options.reloadSource || 'variant-manual-group-updated');
        showMutationToast(result, success, options);
        finish(result || true);
        return result;
      } catch (error) {
        setBusy(false);
        status.classList.add('error');
        status.textContent = error?.message || '서재 묶음을 변경하지 못했습니다.';
        return null;
      }
    };
    const merge = candidate => {
      const visualAnchor = captureShelfVisualAnchor(app, novel);
      return mutate(
        '수동 묶음을 저장하는 중…',
        () => api.mergeNovelVariant(novel.id, candidate.id),
        '두 작품을 하나의 카드 묶음으로 표시합니다.',
        {
          undoAnchor:visualAnchor,
          applyLocal:result => {
            const applied = applyLibraryVariantMergeInPlace(app.state, novel, candidate, result?.item || {});
            if (!applied.applied) return false;
            returnFocusNovelId = applied.representativeId || returnFocusNovelId;
            app.library?.render?.({ source:'variant-manual-merge-local', followActive:false });
            restoreShelfVisualAnchor(app, applied.representativeId, visualAnchor);
            return true;
          }
        }
      );
    };
    const exclude = async candidate => {
      const candidateTitle = text(candidate?.title || candidate?.fileName || '선택한 작품');
      const sourceTitle = text(novel?.title || novel?.fileName || '현재 작품');
      const confirmed = await showConfirmDialog({ title:'다른 작품으로 지정', message:`‘${sourceTitle}’과(와) ‘${candidateTitle}’을(를) 서로 다른 작품으로 지정할까요?\n\n앞으로 자동 중복 판정에서도 서로 묶이지 않습니다.\n실행 직후에는 되돌릴 수 있습니다.`, confirmLabel:'다른 작품으로 지정', danger:true });
      if (!confirmed) return null;
      return mutate('서로 다른 작품으로 저장하는 중…', () => api.excludeNovelVariant(novel.id, candidate.id), '두 작품이 다시 자동으로 묶이지 않도록 저장했습니다.', { reload:false, undoReload:false });
    };
    const separate = member => {
      const visualAnchor = captureShelfVisualAnchor(app, novel);
      return mutate('묶음에서 분리하는 중…', () => api.separateNovelVariant(novel.id, member.id), '선택한 작품을 묶음에서 분리했습니다.', { undoAnchor:visualAnchor });
    };
    const removeFile=async(item,trigger)=>{
      if(busy||uncertain)return;
      setBusy(true);status.classList.remove('error');
      try{
        const result=await deleteVariantFile(app,item,{returnFocus:trigger});
        if(!result){setBusy(false);return;}
        const scrollTop=list.scrollTop,id=String(item.id);
        const current=cachedCurrent||novel;
        const variants=(current.variants||[]).filter(member=>String(member.id)!==id);
        const nextId=String(current.id)!==id?String(current.id):String(variants[0]?.id||'');
        cachedCurrent={...current,id:nextId||current.id,variants};
        cachedSuggestions=cachedSuggestions.filter(suggestion=>String(suggestion.novel?.id)!==id);
        if(nextId){novel={...novel,...cachedCurrent};returnFocusNovelId=nextId;}
        setBusy(false);renderCandidateRows(search.value);list.scrollTop=scrollTop;
        status.textContent='파일을 휴지통으로 이동했습니다.';
        (list.querySelector('button')||close).focus?.({preventScroll:true});
        deps.toast?.(app,'success','라이브러리 파일 삭제','파일을 휴지통으로 이동했습니다.');
        if(nextId)await loadCandidates();
        if(!settled&&!busy)list.scrollTop=scrollTop;
        await refreshAfterVariantDelete(app,deps);
      }catch(error){uncertain=error.resultUnknown===true;setBusy(false);status.classList.add('error');status.textContent=uncertain?'작업 결과를 먼저 확인해 주세요.':error.message;}
    };
    const deleteAction=item=>!uncertain&&canDeleteVariantFile(app,item)?removeFile:null;

    const renderSearchRows = (items, suggestions = []) => {
      list.replaceChildren();
      const suggestionById = new Map(suggestions.map(item => [text(item?.novel?.id), item]));
      const filtered = (Array.isArray(items) ? items : []).filter(item => item?.id && !sameGroup(novel, item));
      if (!filtered.length) {
        list.append(createEl('div', { class:'library-variant-group-empty', text:'조건에 맞는 다른 작품이 없습니다.' }));
        return;
      }
      for (const item of filtered.slice(0, 30)) {
        const suggestion = suggestionById.get(text(item.id));
        list.append(createRow({ novel:item, similarity:suggestion?.similarity || null, onMerge:canEdit ? merge : null, onExclude:canEdit && suggestion ? exclude : null,onDelete:deleteAction(item) }));
      }
    };

    const renderCandidateRows = query => {
      const current = cachedCurrent || novel;
      const suggestions = cachedSuggestions;
      list.replaceChildren();
      const variants = (Array.isArray(current.variants) ? current.variants : [])
        .map(item => buildVariantMemberNovel(current, item))
        .filter(item => searchMatches(item, query));
      const matchedSuggestions = suggestions.filter(item => searchMatches(item?.novel, query));
      if (variants.length) {
        list.append(createEl('h3', { class:'library-variant-group-section-title', text:'현재 묶음' }));
        for (const member of variants) list.append(createRow({ novel:member, similarity:member.similarity, grouped:true, current:text(member.id) === text(current.id),onDelete:deleteAction(member) }));
      }
      if (matchedSuggestions.length || !text(query)) list.append(createEl('h3', { class:'library-variant-group-section-title', text:'검토 후보' }));
      if (!matchedSuggestions.length) list.append(createEl('div', { class:'library-variant-group-empty', text:text(query) ? '검색 조건에 맞는 중복 후보가 없습니다.' : '추가로 검토할 중복 후보가 없습니다.' }));
      else for (const suggestion of matchedSuggestions) list.append(createRow({ novel:suggestion.novel, similarity:suggestion.similarity, onMerge:canEdit ? merge : null, onExclude:canEdit ? exclude : null,onDelete:deleteAction(suggestion.novel) }));
      status.textContent = text(query)
        ? `현재 묶음 ${variants.length.toLocaleString('ko-KR')}개 · 후보 ${matchedSuggestions.length.toLocaleString('ko-KR')}개 표시`
        : suggestions.length ? `검토 후보 ${suggestions.length.toLocaleString('ko-KR')}개` : '자동 판정에서 추가 검토가 필요한 후보가 없습니다.';
    };

    const loadCandidates = async () => {
      const serial=++candidateSerial,controller=new AbortController();requests.add(controller);
      try {
        const payload = await (normalizedMode==='separate'&&typeof api.novelVariantMembers==='function'?api.novelVariantMembers(novel.id,{signal:controller.signal}):api.novelVariantCandidates(novel.id,{signal:controller.signal}));
        if(settled||serial!==candidateSerial||busy)return;
        let current = payload?.novel || novel;
        if(!current.variants?.length&&current.id)current={...current,variants:[{...current,relativePath:current.singlePath||current.mutationPermissionPath||'',relation:'canonical'}]};
        const suggestions = Array.isArray(payload?.suggestions) ? payload.suggestions : [];
        cachedCurrent = current;novel={...novel,...current};returnFocusNovelId=text(current.id)||returnFocusNovelId;
        cachedSuggestions = suggestions;
        if (normalizedMode === 'separate') {
          list.replaceChildren();
          const variants = Array.isArray(current.variants) ? current.variants : [];
          if (variants.length < 2) list.append(createEl('div', { class:'library-variant-group-empty', text:'현재 분리할 중복 묶음이 없습니다.' }));
          else for (const item of variants) {
            const member = buildVariantMemberNovel(current, item);
            list.append(createRow({ novel:member, similarity:item.similarity, grouped:true, current:text(item.id) === text(current.id), onSeparate:canEdit ? separate : null }));
          }
          status.textContent = `${variants.length.toLocaleString('ko-KR')}개 구성원`;
          return;
        }
        if (normalizedMode === 'candidates') {
          renderCandidateRows(search.value);
          return;
        }
        app.state.libraryVariantDialogSuggestions = suggestions;
        if (text(search.value)) await runSearch(search.value);
        else {
          const suggestedNovels = suggestions.map(item => item.novel).filter(Boolean);
          renderSearchRows(suggestedNovels, suggestions);
          status.textContent = suggestions.length ? `자동 추천 ${suggestions.length.toLocaleString('ko-KR')}개 · 검색으로 다른 작품도 찾을 수 있습니다.` : '자동 추천 후보는 없습니다. 작품명을 검색해 수동으로 묶을 수 있습니다.';
        }
      } catch (error) {
        if(settled||serial!==candidateSerial||error.name==='AbortError')return;
        status.classList.add('error');
        status.textContent = error?.message || '중복 후보를 불러오지 못했습니다.';
      }finally{requests.delete(controller);}
    };

    const runSearch = async value => {
      if(settled||busy||uncertain)return;
      const query = text(value).slice(0, 80);
      if (normalizedMode === 'candidates') {
        renderCandidateRows(query);
        return;
      }
      const serial = ++requestSerial;
      if (!query) {
        const suggestions = Array.isArray(app.state.libraryVariantDialogSuggestions) ? app.state.libraryVariantDialogSuggestions : [];
        renderSearchRows(suggestions.map(item => item.novel).filter(Boolean), suggestions);
        status.textContent = suggestions.length ? `자동 추천 ${suggestions.length.toLocaleString('ko-KR')}개` : '작품명을 입력해 주세요.';
        return;
      }
      status.classList.remove('error');
      status.textContent = '서재에서 찾는 중…';
      try {
        const controller=new AbortController();requests.add(controller);
        let payload;try{payload=await api.novelShelf({ scope:'all', sort:'title', query, limit:30 },{signal:controller.signal});}finally{requests.delete(controller);}
        if (settled||busy||serial !== requestSerial) return;
        const suggestions = Array.isArray(app.state.libraryVariantDialogSuggestions) ? app.state.libraryVariantDialogSuggestions : [];
        renderSearchRows(payload?.items || [], suggestions);
        status.textContent = `${Math.min(30, Number(payload?.items?.length) || 0).toLocaleString('ko-KR')}개 표시`;
      } catch (error) {
        if (settled||busy||serial !== requestSerial||error.name==='AbortError') return;
        status.classList.add('error');
        status.textContent = error?.message || '작품 검색에 실패했습니다.';
      }
    };

    search.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => void runSearch(search.value), normalizedMode === 'candidates' ? 80 : 280);
    });
    list.addEventListener('scroll', persistDialogState, { passive:true });
    close.addEventListener('click', () => { if (!busy) finish(null); });
    done?.addEventListener('click', () => { if (!busy) finish(null); });
    refresh.addEventListener('click',()=>{if(busy)return;if(uncertain){finish(null);void refreshAfterVariantDelete(app,deps);}else void loadCandidates();});
    overlay.addEventListener('click', event => { if (event.target === overlay && !busy) finish(null); });
    deactivateFocus = activateModalFocus({
      overlay, dialog, initialFocus:normalizedMode === 'separate' ? close : search, returnFocus,
      onRequestClose:() => { if (!busy) finish(null); }, accessibleName:titleMap[normalizedMode]
    });
    void loadCandidates().finally(() => {
      requestAnimationFrame(() => {
        if(settled||busy)return;
        list.scrollTop = Math.max(0, Number(savedState.scrollTop) || 0);
        if (normalizedMode !== 'separate') search.focus?.({ preventScroll:true });
        else close.focus?.({ preventScroll:true });
      });
    });
  });
}
