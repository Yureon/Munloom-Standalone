import { getScopedStorageKey } from '../core/storage.mjs';
import {captureSyncContext} from './sync/sync-context.mjs';
import { persistBookData } from '../state/app-state.mjs';
import { actionToast, showLoading, status, toast } from './ui.mjs';
import { canUseLibraryAction,hasLibraryManagementPermissionSnapshot } from './library-list-actions.mjs';
import { chooseLibraryMoveTarget } from './library-move-picker.mjs';
import { validateLibraryMoveTarget } from './library-drag-drop-contract.mjs';
import { formatFolderPath, getCurrentLibraryPath, normalizePromptCategory } from './library-paths.mjs';
import { getProgressAliasesForNovel, isNovelFavoriteForState } from './library-model.mjs';
import { openLibraryTrash } from './library-trash-runtime.mjs';
import { showConfirmDialog } from './ui/dialog-prompts.mjs';

export const LIBRARY_BULK_SELECTION_PASS = 'v722-library-bulk-selection-pass';
export const LIBRARY_BULK_UNDO_PASS = 'v722-library-bulk-undo-pass';
export const LIBRARY_BULK_RANGE_SELECTION_PASS = 'v723-library-bulk-range-selection-pass';
export const LIBRARY_BULK_BATCH_MUTATION_PASS = 'v744-library-bulk-outcome-accounting-pass';
export const LIBRARY_BULK_SELECTION_POLICY_PASS = 'v723-library-bulk-selection-policy-pass';
export const LIBRARY_BULK_BATCH_CHUNK_SIZE = 20;
export const LIBRARY_BULK_PERMISSION_REASON_PASS = 'v734-library-bulk-permission-reason-pass';
export const LIBRARY_BULK_FILTER_SCOPE_PASS = 'v746-library-bulk-filter-scope-pass';
export const LIBRARY_BULK_SELECTION_TOKEN_PASS = 'v748-library-bulk-selection-token-expiry-pass';
export const LIBRARY_BULK_SERVER_JOB_PASS = 'v748-library-bulk-server-job-reconnect-pass';
export const LIBRARY_BULK_FAILURE_REPORT_PASS = 'v748-library-bulk-failure-report-ui-pass';
export const LIBRARY_BULK_DURABILITY_UI_PASS = 'v752-library-bulk-durability-degraded-ui-pass';
const LIBRARY_BULK_ACTIVE_JOB_STORAGE_KEY = 'txtReaderActiveBulkJobV748';
const LIBRARY_BULK_SELECTION_REFRESH_THRESHOLD_MS = 2 * 60 * 1000;
export const LIBRARY_BULK_SHARED_CAPACITY_PASS = 'v747-library-bulk-shared-capacity-pass';
const LIBRARY_BULK_TOKEN_MATERIALIZE_PAGE_SIZE = 1000;
const LIBRARY_BULK_FILTER_CONFIRM_THRESHOLD = 5000;

function selectedSet(app) {
  if (!(app?.state?.libraryBulkSelectedNovelIds instanceof Set)) app.state.libraryBulkSelectedNovelIds = new Set();
  return app.state.libraryBulkSelectedNovelIds;
}

function selectedNovelMap(app) {
  if (!(app?.state?.libraryBulkSelectedNovels instanceof Map)) app.state.libraryBulkSelectedNovels = new Map();
  return app.state.libraryBulkSelectedNovels;
}

function virtualSelectionExclusions(app) {
  if (!(app?.state?.libraryBulkFilterSelectionExcludedIds instanceof Set)) app.state.libraryBulkFilterSelectionExcludedIds = new Set();
  return app.state.libraryBulkFilterSelectionExcludedIds;
}

function virtualSelection(app) {
  const token = String(app?.state?.libraryBulkFilterSelectionToken || '');
  const key = String(app?.state?.libraryBulkFilterSelectionKey || '');
  if (!token || !key || key !== currentBulkFilterKey(app)) return null;
  const total = Math.max(0, Number(app.state.libraryBulkFilterSelectionTotal) || 0);
  const excluded = virtualSelectionExclusions(app);
  const expiresAt = Math.max(0, Number(app.state.libraryBulkFilterSelectionExpiresAt) || 0);
  return { token, total, excluded, count:Math.max(0, total - excluded.size), key, expiresAt };
}

function selectedCount(app) {
  return virtualSelection(app)?.count ?? selectedNovels(app).length;
}

function clearVirtualSelection(app, { release = true } = {}) {
  const token = String(app?.state?.libraryBulkFilterSelectionToken || '');
  app.state.libraryBulkFilterSelectionToken = '';
  app.state.libraryBulkFilterSelectionTotal = 0;
  app.state.libraryBulkFilterSelectionKey = '';
  app.state.libraryBulkFilterSelectionExpiresAt = 0;
  virtualSelectionExclusions(app).clear();
  if (release && token && app?.api?.releaseNovelShelfSelectionToken) {
    Promise.resolve(app.api.releaseNovelShelfSelectionToken(token)).catch(() => {});
  }
}

function parseExpiry(value) {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatRemainingMs(ms) {
  const seconds = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  if (seconds >= 60) return `${Math.floor(seconds / 60)}분 ${seconds % 60}초`;
  return `${seconds}초`;
}

function persistActiveBulkJob(app, job = null) {
  const id = String(job?.id || app?.state?.libraryBulkServerJobId || '');
  if (!id) return;
  const payload = { id, action:String(job?.action || app?.state?.libraryBulkServerJobAction || ''), savedAt:Date.now() };
  try { sessionStorage.setItem(getScopedStorageKey(LIBRARY_BULK_ACTIVE_JOB_STORAGE_KEY), JSON.stringify(payload)); } catch {}
}

function clearPersistedActiveBulkJob() {
  try { sessionStorage.removeItem(getScopedStorageKey(LIBRARY_BULK_ACTIVE_JOB_STORAGE_KEY)); } catch {}
}

function readPersistedActiveBulkJob() {
  try { const parsed=JSON.parse(sessionStorage.getItem(getScopedStorageKey(LIBRARY_BULK_ACTIVE_JOB_STORAGE_KEY)) || 'null'); return parsed && parsed.id ? parsed : null; } catch { return null; }
}

async function refreshVirtualSelectionToken(app, { silent = false } = {}) {
  const virtual = virtualSelection(app);
  if (!virtual?.token || !app?.api?.refreshNovelShelfSelectionToken) return virtual;
  try {
    const payload = await app.api.refreshNovelShelfSelectionToken(virtual.token);
    app.state.libraryBulkFilterSelectionExpiresAt = parseExpiry(payload?.expiresAt);
    syncLibraryBulkSelectionUi(app);
    if (!silent) toast(app, 'success', '선택 범위 갱신', `${app.isLocalLibrary?'선택 범위':'서버 선택 범위'} ${virtual.count.toLocaleString('ko-KR')}개의 유효시간을 갱신했습니다.`);
    return virtualSelection(app);
  } catch (error) {
    if (!silent) toast(app, 'error', '선택 범위 갱신 실패', error?.message || String(error));
    throw error;
  }
}

async function ensureVirtualSelectionFresh(app) {
  const virtual = virtualSelection(app);
  if (!virtual) return null;
  const remaining = virtual.expiresAt ? virtual.expiresAt - Date.now() : 0;
  if (!virtual.expiresAt || remaining <= LIBRARY_BULK_SELECTION_REFRESH_THRESHOLD_MS) return refreshVirtualSelectionToken(app, { silent:true });
  return virtual;
}

function syncBulkRecoveryControls(app) {
  const bar = app?.els?.libraryBulkSelectionBar;
  if (!bar) return;
  let reconnect = bar.querySelector?.('[data-bulk-job-reconnect]');
  if (app.state.libraryBulkMonitoringDisconnected && app.state.libraryBulkServerJobId) {
    if (!reconnect) {
      reconnect = document.createElement('button'); reconnect.type='button'; reconnect.dataset.bulkJobReconnect='true'; reconnect.textContent='작업 상태 다시 연결';
      reconnect.addEventListener('click', () => reconnectBulkServerJob(app)); bar.append(reconnect);
    }
    reconnect.hidden=false;
  } else reconnect?.remove?.();
  let refresh = bar.querySelector?.('[data-bulk-selection-refresh]');
  const virtual=virtualSelection(app);
  if (virtual?.expiresAt) {
    if (!refresh) { refresh=document.createElement('button'); refresh.type='button'; refresh.dataset.bulkSelectionRefresh='true'; refresh.textContent='선택 범위 갱신'; refresh.addEventListener('click',()=>refreshVirtualSelectionToken(app)); bar.append(refresh); }
    refresh.hidden=false;
  } else refresh?.remove?.();
}

function syncBulkDurabilityControls(app, job = null) {
  const bar = app?.els?.libraryBulkSelectionBar;
  if (!bar) return;
  const previous = bar.querySelector?.('[data-bulk-journal-warning]');
  const retryPrevious = bar.querySelector?.('[data-bulk-journal-retry]');
  const detailPrevious = bar.querySelector?.('[data-bulk-journal-detail]');
  if (!job || job?.durability?.degraded !== true) {
    previous?.remove?.(); retryPrevious?.remove?.(); detailPrevious?.remove?.();
    return;
  }
  let warning = previous;
  if (!warning) {
    warning = document.createElement('span');
    warning.dataset.bulkJournalWarning='true';
    warning.setAttribute('role','status');
    bar.append(warning);
  }
  warning.textContent='작업은 진행 중이지만 서버 재시작 복구를 보장할 수 없습니다.';
  let retry = retryPrevious;
  if (!retry) {
    retry=document.createElement('button'); retry.type='button'; retry.dataset.bulkJournalRetry='true'; retry.textContent='다시 저장 시도';
    retry.addEventListener('click', async()=>{
      retry.disabled=true;
      try {
        const payload=await app.api.retryBulkNovelJobJournal(job.id);
        const refreshed=payload?.job || job;
        syncBulkDurabilityControls(app, refreshed);
        if(refreshed?.durability?.degraded) toast(app,'error','복구 저널 저장 실패',refreshed?.durability?.error||'저장소 상태를 확인하십시오.');
        else toast(app,'success','복구 저널 저장 완료','서버 재시작 복구 보장이 다시 활성화되었습니다.');
      } catch(error) { toast(app,'error','복구 저널 저장 실패',error?.message||String(error)); }
      finally { retry.disabled=false; }
    });
    bar.append(retry);
  }
  let detail=detailPrevious;
  if(!detail){
    detail=document.createElement('button'); detail.type='button'; detail.dataset.bulkJournalDetail='true'; detail.textContent='상세';
    detail.addEventListener('click',()=>showConfirmDialog({title:'대량 작업 복구 저널 상태',message:job?.durability?.error||'저널 저장 실패 상세 정보가 없습니다.',confirmLabel:'닫기',cancelLabel:'',returnFocus:detail}));
    bar.append(detail);
  }
}

function sharedStateCapacity(app, count = selectedCount(app)) {
  const favorites = app?.state?.favorites instanceof Set ? app.state.favorites : new Set(app?.state?.favorites || []);
  const novelUserTags = app?.state?.novelUserTags && typeof app.state.novelUserTags === 'object' ? app.state.novelUserTags : {};
  const favoriteRemaining = Math.max(0, 2000 - favorites.size);
  const tagKeyRemaining = Math.max(0, 5000 - Object.keys(novelUserTags).length);
  let payloadBytes = 0;
  try {
    const currentShared = app?.state?.shared && typeof app.state.shared === 'object' ? app.state.shared : {};
    const snapshot = {
      ...currentShared,
      favorites:[...favorites],
      bookmarks:Array.isArray(app?.state?.bookmarks) ? app.state.bookmarks : currentShared.bookmarks,
      recents:Array.isArray(app?.state?.recents) ? app.state.recents : currentShared.recents,
      userTags:Array.isArray(app?.state?.userTags) ? app.state.userTags : currentShared.userTags,
      novelUserTags
    };
    payloadBytes = new TextEncoder().encode(JSON.stringify(snapshot)).length;
  } catch {}
  const payloadRemaining = Math.max(0, 1024 * 1024 - payloadBytes);
  return { favoriteRemaining, tagKeyRemaining, payloadRemaining, selectionCount:count, pass:LIBRARY_BULK_SHARED_CAPACITY_PASS };
}

function cacheSelectedNovel(app, novel) {
  const id = String(novel?.id || '');
  if (id) selectedNovelMap(app).set(id, novel);
  return novel;
}

function visibleNovelIds(app) {
  const domIds = Array.from(app?.els?.novelList?.querySelectorAll?.('.library-shelf-card[data-novel-id]') || [])
    .map(card => String(card.dataset.novelId || ''))
    .filter(Boolean);
  if (domIds.length) return Array.from(new Set(domIds));
  return (Array.isArray(app?.state?.libraryShelfItems) ? app.state.libraryShelfItems : []).map(item => String(item?.id || '')).filter(Boolean);
}

function appBulkCardRole(card) {
  const role = String(card?.getAttribute?.('role') || '');
  return !role || role === 'option';
}

function updateCardSelectionState(card, selected) {
  if (!card) return;
  card.classList?.toggle?.('is-bulk-selected', !!selected);
  if (appBulkCardRole(card)) card.setAttribute?.('aria-selected', selected ? 'true' : 'false');
  else card.removeAttribute?.('aria-selected');
  if (card.dataset) {
    card.dataset.bulkSelected = selected ? '1' : '0';
    const title = String(card.dataset.bulkSelectionTitle || '').trim();
    if (title && appBulkCardRole(card)) card.setAttribute?.('aria-label', `${title} · ${selected ? '선택됨' : '선택 안 됨'}`);
  }
  const check = card.querySelector?.('.library-shelf-bulk-check');
  if (check) {
    check.textContent = selected ? '✓' : '';
    check.setAttribute?.('aria-pressed', selected ? 'true' : 'false');
  }
}

const BULK_CARD_ACTION_SELECTOR = '.library-shelf-open-btn,.library-shelf-favorite-btn,.library-shelf-menu-btn,.library-shelf-scope-remove-btn';
export const LIBRARY_BULK_ACTION_VISIBILITY_PASS = 'v765-library-bulk-action-visibility-pass';

function syncCardBulkActionAccessibility(card, bulkMode) {
  for (const control of Array.from(card?.querySelectorAll?.(BULK_CARD_ACTION_SELECTOR) || [])) {
    if (!control?.dataset) continue;
    if (bulkMode) {
      if (!Object.prototype.hasOwnProperty.call(control.dataset, 'bulkPreviousTabindex')) {
        control.dataset.bulkPreviousTabindex = control.hasAttribute?.('tabindex') ? String(control.getAttribute('tabindex') || '') : '__none__';
        control.dataset.bulkPreviousAriaHidden = control.hasAttribute?.('aria-hidden') ? String(control.getAttribute('aria-hidden') || '') : '__none__';
      }
      control.setAttribute?.('tabindex', '-1');
      control.setAttribute?.('aria-hidden', 'true');
      if ('inert' in control) control.inert = true;
      control.dataset.bulkSelectionSuppressed = LIBRARY_BULK_ACTION_VISIBILITY_PASS;
      continue;
    }
    const previousTabindex = control.dataset.bulkPreviousTabindex;
    const previousAriaHidden = control.dataset.bulkPreviousAriaHidden;
    if (previousTabindex === '__none__') control.removeAttribute?.('tabindex');
    else if (previousTabindex != null) control.setAttribute?.('tabindex', previousTabindex);
    if (previousAriaHidden === '__none__') control.removeAttribute?.('aria-hidden');
    else if (previousAriaHidden != null) control.setAttribute?.('aria-hidden', previousAriaHidden);
    if ('inert' in control) control.inert = false;
    delete control.dataset.bulkPreviousTabindex;
    delete control.dataset.bulkPreviousAriaHidden;
    delete control.dataset.bulkSelectionSuppressed;
  }
}

function syncRenderedSelectionState(app) {
  const ids = selectedSet(app);
  const virtual = virtualSelection(app);
  const bulkMode = !!app?.state?.libraryBulkSelectionMode && app.state.libraryViewMode === 'shelf';
  for (const card of Array.from(app?.els?.novelList?.querySelectorAll?.('.library-shelf-card[data-novel-id]') || [])) {
    const id = String(card.dataset?.novelId || '');
    const selected = !!id && (virtual ? !virtual.excluded.has(id) : ids.has(id));
    updateCardSelectionState(card, selected);
    syncCardBulkActionAccessibility(card, bulkMode);
  }
}

function focusBulkSelectionCard(app, novelId, { fallbackToOpenButton = false } = {}) {
  const id = String(novelId || '');
  if (!id) return false;
  const card = Array.from(app?.els?.novelList?.querySelectorAll?.('.library-shelf-card[data-novel-id]') || [])
    .find(node => String(node?.dataset?.novelId || '') === id);
  const target = fallbackToOpenButton ? (card?.querySelector?.('.library-shelf-open-btn') || card) : card;
  if (!target?.focus) return false;
  try { target.focus({ preventScroll:true }); } catch { try { target.focus(); } catch { return false; } }
  return true;
}

function selectedNovels(app) {
  const ids = selectedSet(app);
  const out = [];
  for (const id of ids) {
    const novel = selectedNovelMap(app).get(id) || app?.state?.novelById?.get?.(id) || (app?.state?.libraryShelfItems || []).find(item => String(item?.id || '') === id) || null;
    if (novel) out.push(novel);
  }
  return out;
}

function selectedTargets(app) {
  return selectedNovels(app).map(novel => ({
    type:'novel',
    novel,
    title:novel.title || novel.fileName || '작품',
    subtitle:novel.categoryPath || '루트'
  }));
}

function pruneMissingSelection(app) {
  const ids = selectedSet(app);
  for (const id of [...ids]) {
    if (!selectedNovelMap(app).has(id) && !app?.state?.novelById?.has?.(id) && !(app?.state?.libraryShelfItems || []).some(item => String(item?.id || '') === id)) ids.delete(id);
  }
  return ids;
}

export function isLibraryBulkSelectionMode(app) {
  return !!app?.state?.libraryBulkSelectionMode;
}

export function clearLibraryBulkSelectionState(app, options = {}) {
  if (!app?.state) return { changed:false, pass:LIBRARY_BULK_SELECTION_POLICY_PASS };
  if (app.state.libraryBulkSelectionBusy && options.force !== true) {
    return { changed:false, blocked:true, reason:'bulk-operation-busy', pass:LIBRARY_BULK_SELECTION_POLICY_PASS };
  }
  const hadSelection = !!app.state.libraryBulkSelectionMode || selectedSet(app).size > 0 || !!virtualSelection(app)?.count;
  app.state.libraryBulkSelectionMode = false;
  app.els?.libraryBulkSelectionBar?.querySelector?.('[data-bulk-recovery]')?.remove();
  selectedSet(app).clear();
  selectedNovelMap(app).clear();
  clearVirtualSelection(app);
  app.state.libraryBulkSelectionAnchorNovelId = '';
  app.state.libraryBulkSelectionBusy = false;
  app.state.libraryBulkOperationProgress = null;
  if (!app.state.libraryBulkServerJobId || options.force === true) app.state.libraryBulkServerJobId = '';
  if (app.els?.libraryBulkSelectionBar) app.els.libraryBulkSelectionBar.hidden = true;
  app.els?.novelList?.classList?.remove?.('library-bulk-selection-mode');
  if (options.syncCards !== false) syncRenderedSelectionState(app);
  return { changed:hadSelection, reason:String(options.reason || ''), pass:LIBRARY_BULK_SELECTION_POLICY_PASS };
}

export function setLibraryBulkOperationProgress(app, progress = null) {
  if (!app?.state) return null;
  if (!progress) {
    app.state.libraryBulkOperationProgress = null;
  } else {
    app.state.libraryBulkOperationProgress = {
      label:String(progress.label || '처리'),
      total:Math.max(0, Number(progress.total) || 0),
      completed:Math.max(0, Number(progress.completed) || 0),
      failed:Math.max(0, Number(progress.failed) || 0),
      skipped:Math.max(0, Number(progress.skipped) || 0),
      unknown:Math.max(0, Number(progress.unknown) || 0),
      unprocessed:Math.max(0, Number(progress.unprocessed) || 0)
    };
  }
  syncLibraryBulkSelectionUi(app);
  return app.state.libraryBulkOperationProgress;
}

export function syncLibraryBulkSelectionUi(app) {
  if (!app?.state) return;
  const mode = !!app.state.libraryBulkSelectionMode && app.state.libraryViewMode === 'shelf';
  const ids = pruneMissingSelection(app);
  const virtual = virtualSelection(app);
  const novels = selectedNovels(app);
  const count = virtual?.count ?? novels.length;
  const progress = app.state.libraryBulkOperationProgress && typeof app.state.libraryBulkOperationProgress === 'object'
    ? app.state.libraryBulkOperationProgress
    : null;
  const bar = app?.els?.libraryBulkSelectionBar;
  if (bar) {
    bar.hidden = !mode;
    bar.dataset.libraryBulkSelectionPass = LIBRARY_BULK_SELECTION_PASS;
    bar.dataset.libraryBulkSelectionTokenPass = virtual ? LIBRARY_BULK_SELECTION_TOKEN_PASS : '';
  }
  if (app?.els?.libraryBulkSelectionCount) {
    app.els.libraryBulkSelectionCount.textContent = progress
      ? `${Math.min(progress.completed, progress.total).toLocaleString('ko-KR')} / ${progress.total.toLocaleString('ko-KR')} ${progress.label} 완료`
      : `${count.toLocaleString('ko-KR')}개 선택${virtual ? ' · 서버 범위' : ''}`;
  }
  if (app?.els?.libraryBulkSelectionStatus) {
    const detail = progress
      ? [progress.failed ? `실패 ${progress.failed}` : '', progress.skipped ? `건너뜀 ${progress.skipped}` : '', progress.unknown ? `결과 불명 ${progress.unknown}` : '', progress.unprocessed ? `미처리 ${progress.unprocessed}` : ''].filter(Boolean).join(' · ')
      : '';
    app.els.libraryBulkSelectionStatus.textContent = progress
      ? (detail || '완료될 때까지 선택 상태를 유지합니다.')
      : virtual
        ? `${app.isLocalLibrary?'필터 결과를 이 기기의 선택 범위로 유지합니다.':'필터 결과를 서버 선택 범위로 유지합니다.'}${virtual.expiresAt ? ` 선택 범위 ${formatRemainingMs(virtual.expiresAt - Date.now())} 남음.` : ''} 현재 화면에서 항목을 눌러 개별 제외/복원할 수 있습니다.${virtual.excluded.size ? ` 제외 ${virtual.excluded.size.toLocaleString('ko-KR')}개` : ''}`
        : '카드를 눌러 선택을 추가하거나 해제하세요. Shift+클릭 또는 Shift+Enter/Space로 범위를 선택할 수 있습니다.';
  }
  if(app.els?.libraryBulkDownload)app.els.libraryBulkDownload.disabled=!count||app.state.libraryBulkSelectionBusy||count>100;
  const rendered = visibleNovelIds(app);
  const renderedAllSelected = !!rendered.length && rendered.every(id => virtual ? !virtual.excluded.has(id) : ids.has(id));
  if (app?.els?.libraryBulkSelectAll) {
    app.els.libraryBulkSelectAll.textContent = renderedAllSelected ? `화면 ${rendered.length.toLocaleString('ko-KR')}개 선택 해제` : `화면 ${rendered.length.toLocaleString('ko-KR')}개 선택`;
    app.els.libraryBulkSelectAll.setAttribute?.('aria-pressed', renderedAllSelected ? 'true' : 'false');
  }
  if (app?.els?.libraryBulkSelectFiltered) {
    const total = Math.max(0, Number(app.state.libraryShelfTotal) || 0);
    const scopeSelected = !!virtual && virtual.key === currentBulkFilterKey(app);
    app.els.libraryBulkSelectFiltered.textContent = scopeSelected ? `필터 결과 ${virtual.count.toLocaleString('ko-KR')}개 선택 해제` : `필터 결과 ${total.toLocaleString('ko-KR')}개 전체 선택`;
    app.els.libraryBulkSelectFiltered.setAttribute?.('aria-pressed', scopeSelected ? 'true' : 'false');
    app.els.libraryBulkSelectFiltered.dataset.bulkFilterScopePass = LIBRARY_BULK_FILTER_SCOPE_PASS;
  }

  const capacity = sharedStateCapacity(app, count);
  let capacityReason = '';
  if (app?.els?.libraryBulkFavorite) {
    const allFavorite = !virtual && !!count && novels.every(novel => isNovelFavoriteForState(app.state, novel));
    const manualAdds = !virtual && !allFavorite ? novels.filter(novel => !isNovelFavoriteForState(app.state, novel)).length : 0;
    const favoriteBlocked = !!virtual ? count > 2000 : (!allFavorite && manualAdds > capacity.favoriteRemaining);
    app.els.libraryBulkFavorite.textContent = virtual ? '즐겨찾기 적용' : allFavorite ? '즐겨찾기 해제' : '즐겨찾기 추가';
    app.els.libraryBulkFavorite.disabled = !count || app.state.libraryBulkSelectionBusy || favoriteBlocked;
    app.els.libraryBulkFavorite.title = favoriteBlocked
      ? `즐겨찾기는 최대 2,000개입니다. 현재 남은 수용량은 ${capacity.favoriteRemaining.toLocaleString('ko-KR')}개입니다.`
      : virtual ? `실행 시 최대 2,000개 범위에서 실제 추가/해제 대상을 확인합니다. 남은 수용량 ${capacity.favoriteRemaining.toLocaleString('ko-KR')}개.` : '';
    if (favoriteBlocked) capacityReason = app.els.libraryBulkFavorite.title;
  }
  if (app?.els?.libraryBulkTags) {
    const taggedIds = app.state.novelUserTags && typeof app.state.novelUserTags === 'object' ? new Set(Object.keys(app.state.novelUserTags)) : new Set();
    const manualNewKeys = virtual ? count : novels.filter(novel => !taggedIds.has(String(novel?.id || ''))).length;
    const payloadEstimate = manualNewKeys * 96;
    const tagBlocked = manualNewKeys > capacity.tagKeyRemaining || payloadEstimate > capacity.payloadRemaining;
    app.els.libraryBulkTags.disabled = !count || app.state.libraryBulkSelectionBusy || tagBlocked;
    app.els.libraryBulkTags.title = tagBlocked
      ? `사용자 태그 상태 한도를 초과할 수 있습니다. 작품 키 여유 ${capacity.tagKeyRemaining.toLocaleString('ko-KR')}개 · 상태 용량 여유 약 ${Math.floor(capacity.payloadRemaining / 1024).toLocaleString('ko-KR')}KB.`
      : `사용자 태그 작품 키 여유 ${capacity.tagKeyRemaining.toLocaleString('ko-KR')}개.`;
    if (app.els.libraryBulkTags.dataset) app.els.libraryBulkTags.dataset.bulkSharedCapacityPass = LIBRARY_BULK_SHARED_CAPACITY_PASS;
    if (!capacityReason && tagBlocked) capacityReason = app.els.libraryBulkTags.title;
  }

  if(app?.els?.libraryBulkHide){
    app.els.libraryBulkHide.hidden=app.isLocalLibrary===true;
    app.els.libraryBulkHide.disabled=!count||app.state.libraryBulkSelectionBusy||app.isLocalLibrary===true;
  }
  const targets = selectedTargets(app);
  const canMoveAll = virtual ? count > 0 && app.state.userAccessSnapshot?.featurePermissions?.fileMove!==false && hasLibraryManagementPermissionSnapshot(app.state.userAccessSnapshot) : !!count && targets.every(target => canUseLibraryAction(app, target, 'move'));
  const canDeleteAll = virtual ? count > 0 && app.state.userAccessSnapshot?.featurePermissions?.fileDelete!==false && hasLibraryManagementPermissionSnapshot(app.state.userAccessSnapshot) : !!count && targets.every(target => canUseLibraryAction(app, target, 'delete'));
  const moveDeniedCount = virtual ? 0 : count ? targets.filter(target => !canUseLibraryAction(app, target, 'move')).length : 0;
  const deleteDeniedCount = virtual ? 0 : count ? targets.filter(target => !canUseLibraryAction(app, target, 'delete')).length : 0;
  if (!progress && app?.els?.libraryBulkSelectionStatus && (moveDeniedCount || deleteDeniedCount)) {
    const reasons = [moveDeniedCount ? `이동 권한 없음 ${moveDeniedCount}개` : '', deleteDeniedCount ? `삭제 권한 없음 ${deleteDeniedCount}개` : ''].filter(Boolean);
    app.els.libraryBulkSelectionStatus.textContent = `${count.toLocaleString('ko-KR')}개 선택 · ${reasons.join(' · ')}. 권한이 없는 항목은 일괄 파일 작업에 포함할 수 없습니다.`;
    app.els.libraryBulkSelectionStatus.dataset.permissionReasonPass = LIBRARY_BULK_PERMISSION_REASON_PASS;
  } else if (!progress && capacityReason && app?.els?.libraryBulkSelectionStatus) {
    app.els.libraryBulkSelectionStatus.textContent = capacityReason;
    app.els.libraryBulkSelectionStatus.dataset.bulkSharedCapacityPass = LIBRARY_BULK_SHARED_CAPACITY_PASS;
  }
  if (app?.els?.libraryBulkMove) {
    app.els.libraryBulkMove.disabled = !canMoveAll || app.state.libraryBulkSelectionBusy;
    app.els.libraryBulkMove.title = count && !canMoveAll ? '선택 항목 중 이동 권한이 없는 작품이 있습니다.' : virtual ? '서버가 전체 선택 범위의 이동 권한을 항목별로 검증합니다.' : '';
  }
  if (app?.els?.libraryBulkDelete) {
    app.els.libraryBulkDelete.disabled = !canDeleteAll || app.state.libraryBulkSelectionBusy;
    app.els.libraryBulkDelete.title = count && !canDeleteAll ? '선택 항목 중 삭제 권한이 없는 작품이 있습니다.' : virtual ? '서버가 전체 선택 범위의 삭제 권한을 항목별로 검증합니다.' : '';
  }
  if (app?.els?.libraryBulkSelectAll) app.els.libraryBulkSelectAll.disabled = !rendered.length || app.state.libraryBulkSelectionBusy;
  if (app?.els?.libraryBulkSelectFiltered) app.els.libraryBulkSelectFiltered.disabled = Math.max(0, Number(app.state.libraryShelfTotal) || 0) < 1 || app.state.libraryBulkSelectionBusy;
  if (app?.els?.libraryBulkClose) {
    const cancellableJob = !!app.state.libraryBulkServerJobId && (!!app.state.libraryBulkSelectionBusy || !!app.state.libraryBulkMonitoringDisconnected);
    app.els.libraryBulkClose.disabled = app.state.libraryBulkSelectionBusy && !cancellableJob;
    app.els.libraryBulkClose.textContent = cancellableJob ? '작업 취소' : '선택 종료';
  }
  const contextLocked = mode && !!app.state.libraryBulkSelectionBusy;
  if (app?.els?.search) app.els.search.disabled = contextLocked;
  if (app?.els?.libraryFilterTrigger) {
    app.els.libraryFilterTrigger.style.pointerEvents = contextLocked ? 'none' : '';
    app.els.libraryFilterTrigger.setAttribute?.('aria-disabled', contextLocked ? 'true' : 'false');
  }
  for (const button of [app?.els?.libraryScopeAll, app?.els?.libraryScopeFavorites, app?.els?.libraryScopeRecent, app?.els?.libraryViewShelf, app?.els?.libraryViewFiles, app?.els?.libraryViewExplorer]) {
    if (button) button.disabled = contextLocked;
  }
  app?.els?.novelList?.classList?.toggle?.('library-bulk-selection-mode', mode);
  syncRenderedSelectionState(app);
  syncBulkRecoveryControls(app);
}

export function enterLibraryBulkSelection(app, initialNovelId = '', deps = {}) {
  if (!app?.state || app.state.libraryViewMode !== 'shelf') {
    deps.toast?.(app, 'info', '여러 항목 선택', '다중 선택은 카드형 보기에서 사용할 수 있습니다.');
    return { opened:false, reason:'not-shelf' };
  }
  app.state.libraryBulkSelectionMode = true;
  const ids = selectedSet(app);
  const id = String(initialNovelId || '');
  if (id) {
    ids.add(id);
    const novel = app.state.novelById?.get?.(id) || (app.state.libraryShelfItems || []).find(item => String(item?.id || '') === id);
    if (novel) cacheSelectedNovel(app, novel);
    app.state.libraryBulkSelectionAnchorNovelId = id;
  }
  app.state.libraryBulkOperationProgress = null;
  deps.renderLibrary?.(app, { source:'bulk-selection-enter', followActive:false, scrollAnchor:deps.getLibraryScrollAnchor?.(app) || null });
  syncLibraryBulkSelectionUi(app);
  if (id) focusBulkSelectionCard(app,id);
  return { opened:true, selected:ids.size, pass:LIBRARY_BULK_SELECTION_PASS };
}

export function exitLibraryBulkSelection(app, deps = {}) {
  if (!app?.state) return;
  const returnNovelId = String(app.state.libraryBulkSelectionAnchorNovelId || [...selectedSet(app)][0] || '');
  const cleared = clearLibraryBulkSelectionState(app, { reason:'explicit-exit', syncCards:false });
  if (cleared?.blocked) return cleared;
  deps.renderLibrary?.(app, { source:'bulk-selection-exit', followActive:false, scrollAnchor:deps.getLibraryScrollAnchor?.(app) || null });
  syncLibraryBulkSelectionUi(app);
  if (returnNovelId) focusBulkSelectionCard(app,returnNovelId,{ fallbackToOpenButton:true });
}

export function toggleLibraryBulkSelection(app, novelId, deps = {}, options = {}) {
  if (!app?.state?.libraryBulkSelectionMode) return false;
  const id = String(novelId || '');
  if (!id) return false;
  const ids = selectedSet(app);
  const rendered = visibleNovelIds(app);
  const anchorId = String(app.state.libraryBulkSelectionAnchorNovelId || '');
  const useRange = options.range === true && anchorId && anchorId !== id;
  const virtual = virtualSelection(app);
  if (virtual) {
    const excluded = virtual.excluded;
    if (useRange) {
      const anchorIndex = rendered.indexOf(anchorId);
      const targetIndex = rendered.indexOf(id);
      if (anchorIndex >= 0 && targetIndex >= 0) {
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        const shouldExclude = !excluded.has(id);
        for (let i = start; i <= end; i += 1) {
          if (shouldExclude) excluded.add(rendered[i]); else excluded.delete(rendered[i]);
        }
        app.state.libraryBulkSelectionAnchorNovelId = id;
        syncRenderedSelectionState(app);
        syncLibraryBulkSelectionUi(app);
        return !shouldExclude;
      }
    }
    if (excluded.has(id)) excluded.delete(id); else excluded.add(id);
    app.state.libraryBulkSelectionAnchorNovelId = id;
    const card = Array.from(app?.els?.novelList?.querySelectorAll?.('.library-shelf-card[data-novel-id]') || []).find(node => String(node.dataset.novelId || '') === id);
    updateCardSelectionState(card, !excluded.has(id));
    syncLibraryBulkSelectionUi(app);
    return !excluded.has(id);
  }
  if (useRange) {
    const anchorIndex = rendered.indexOf(anchorId);
    const targetIndex = rendered.indexOf(id);
    if (anchorIndex >= 0 && targetIndex >= 0) {
      const start = Math.min(anchorIndex, targetIndex);
      const end = Math.max(anchorIndex, targetIndex);
      for (let i = start; i <= end; i += 1) {
        const rangeId = rendered[i];
        ids.add(rangeId);
        const novel = app.state.novelById?.get?.(rangeId) || (app.state.libraryShelfItems || []).find(item => String(item?.id || '') === rangeId);
        if (novel) cacheSelectedNovel(app, novel);
      }
      syncRenderedSelectionState(app);
      syncLibraryBulkSelectionUi(app);
      return true;
    }
  }
  if (ids.has(id)) { ids.delete(id); selectedNovelMap(app).delete(id); } else {
    ids.add(id);
    const novel = app.state.novelById?.get?.(id) || (app.state.libraryShelfItems || []).find(item => String(item?.id || '') === id);
    if (novel) cacheSelectedNovel(app, novel);
  }
  app.state.libraryBulkSelectionAnchorNovelId = id;
  const card = Array.from(app?.els?.novelList?.querySelectorAll?.('.library-shelf-card[data-novel-id]') || []).find(node => String(node.dataset.novelId || '') === id);
  updateCardSelectionState(card, ids.has(id));
  syncLibraryBulkSelectionUi(app);
  return ids.has(id);
}

function setBusy(app, busy) {
  app.state.libraryBulkSelectionBusy = !!busy;
  syncLibraryBulkSelectionUi(app);
}

async function syncSharedBookData(app,favoriteDelta=null) {
  if(app.isLocalLibrary&&app.localBookEdit)return app.localBookEdit(app,['favorites'],null,null,favoriteDelta);
  const { persistAndSync } = await import('./bookmarks/model.mjs');
  return persistAndSync(app, { fields:['favorites'],favoriteDelta });
}

async function materializeVirtualSelection(app, { max = 5000 } = {}) {
  const virtual = virtualSelection(app);
  if (!virtual) return selectedNovels(app);
  if (virtual.count > max) throw new Error(`이 작업은 한 번에 최대 ${max.toLocaleString('ko-KR')}개 선택에서 사용할 수 있습니다. 필터 범위를 좁혀 주세요.`);
  if (!app?.api?.novelShelfSelectionTokenItems) throw new Error('선택 범위를 불러오는 API가 연결되지 않았습니다.');
  const ids = selectedSet(app);
  const map = selectedNovelMap(app);
  ids.clear(); map.clear();
  let offset = 0;
  let total = virtual.count;
  do {
    const payload = await app.api.novelShelfSelectionTokenItems(virtual.token, {
      offset,
      limit:LIBRARY_BULK_TOKEN_MATERIALIZE_PAGE_SIZE,
      excludeNovelIds:[...virtual.excluded]
    });
    total = Math.max(0, Number(payload?.total) || total);
    for (const novel of Array.isArray(payload?.items) ? payload.items : []) {
      const id = String(novel?.id || '');
      if (!id) continue;
      ids.add(id); map.set(id, novel);
    }
    offset = payload?.nextOffset == null ? -1 : Math.max(0, Number(payload.nextOffset) || 0);
    if (app?.els?.libraryBulkSelectionStatus) app.els.libraryBulkSelectionStatus.textContent = `선택 범위를 불러오는 중… ${ids.size.toLocaleString('ko-KR')} / ${total.toLocaleString('ko-KR')}`;
  } while (offset >= 0 && ids.size < total);
  clearVirtualSelection(app);
  syncRenderedSelectionState(app);
  syncLibraryBulkSelectionUi(app);
  return selectedNovels(app);
}

async function runBulkFavorite(app, deps = {}) {
  if (virtualSelection(app)) await materializeVirtualSelection(app, { max:2000 });
  const novels = selectedNovels(app);
  if (!novels.length) return;
  const before = new Set(app.state.favorites || []);
  const remove = novels.every(novel => isNovelFavoriteForState(app.state, novel));
  if (!remove) {
    const adds = novels.filter(novel => !isNovelFavoriteForState(app.state, novel)).length;
    const remaining = Math.max(0, 2000 - before.size);
    if (adds > remaining) throw new Error(`즐겨찾기는 최대 2,000개입니다. 현재 ${remaining.toLocaleString('ko-KR')}개만 더 추가할 수 있습니다.`);
  }
  for (const novel of novels) {
    const aliases = getProgressAliasesForNovel(novel);
    if (remove) aliases.forEach(id => app.state.favorites.delete(id));
    else if (!aliases.some(id => app.state.favorites.has(id))) app.state.favorites.add(String(novel.id || ''));
  }
  const delta={before:[...before].filter(id=>!app.state.favorites.has(id)),after:[...app.state.favorites].filter(id=>!before.has(id))};
  if(!app.isLocalLibrary)persistBookData(app.state);
  try {
    const result = await syncSharedBookData(app,delta);
    if(app.isLocalLibrary&&result?.reason==='local-write-pending'){
      deps.renderLibrary?.(app,{source:'bulk-favorite',followActive:false,scrollAnchor:deps.getLibraryScrollAnchor?.(app)||null});
      syncLibraryBulkSelectionUi(app);return;
    }
    if (result?.synced === false) throw new Error('서버 동기화에 실패했습니다.');
  } catch (error) {
    app.state.favorites = before;
    persistBookData(app.state);
    throw error;
  }
  deps.renderLibrary?.(app, { source:'bulk-favorite', followActive:false, scrollAnchor:deps.getLibraryScrollAnchor?.(app) || null });
  syncLibraryBulkSelectionUi(app);
  actionToast(app, 'success', '일괄 즐겨찾기', `${novels.length}개 작품을 ${remove ? '즐겨찾기에서 해제' : '즐겨찾기에 추가'}했습니다.`, {
    label:'실행 취소',
    timeout:7000,
    onAction:async () => {
      if(app.isLocalLibrary){
        for(const id of delta.after)app.state.favorites.delete(id);
        for(const id of delta.before)app.state.favorites.add(id);
      }else{app.state.favorites = new Set(before);persistBookData(app.state);}
      const result = await syncSharedBookData(app,{before:delta.after,after:delta.before});
      if(app.isLocalLibrary&&result?.reason==='local-write-pending'){deps.renderLibrary?.(app,{source:'bulk-favorite-undo',followActive:false,scrollAnchor:deps.getLibraryScrollAnchor?.(app)||null});syncLibraryBulkSelectionUi(app);return false;}
      if (result?.synced === false) throw new Error('서버 동기화에 실패했습니다.');
      deps.renderLibrary?.(app, { source:'bulk-favorite-undo', followActive:false, scrollAnchor:deps.getLibraryScrollAnchor?.(app) || null });
      syncLibraryBulkSelectionUi(app);
    }
  });
}

async function runBulkTags(app) {
  if (virtualSelection(app)) await materializeVirtualSelection(app, { max:5000 });
  const novels = selectedNovels(app);
  if (!novels.length) return;
  const capacity = sharedStateCapacity(app, novels.length);
  const current = app.state.novelUserTags && typeof app.state.novelUserTags === 'object' ? app.state.novelUserTags : {};
  const newKeys = novels.filter(novel => !Object.prototype.hasOwnProperty.call(current, String(novel?.id || ''))).length;
  if (newKeys > capacity.tagKeyRemaining || newKeys * 96 > capacity.payloadRemaining) {
    throw new Error(`사용자 태그 상태 한도를 초과할 수 있습니다. 작품 키 여유 ${capacity.tagKeyRemaining.toLocaleString('ko-KR')}개 · 상태 용량 여유 약 ${Math.floor(capacity.payloadRemaining / 1024).toLocaleString('ko-KR')}KB.`);
  }
  const runtime = await import('./library-user-tags.mjs');
  return runtime.openUserTagDialog(app, novels);
}

function movePickerDeps(app) {
  return { formatFolderPath, getCurrentLibraryPath, normalizePromptCategory, validateLibraryMoveTarget };
}

function chunkItems(items, size = LIBRARY_BULK_BATCH_CHUNK_SIZE) {
  const source = Array.isArray(items) ? items : [];
  const chunkSize = Math.max(1, Math.min(100, Number(size) || LIBRARY_BULK_BATCH_CHUNK_SIZE));
  const chunks = [];
  for (let index = 0; index < source.length; index += chunkSize) chunks.push(source.slice(index, index + chunkSize));
  return chunks;
}

export async function runBatchNovelMutation(app, action, items, options = {}) {
  const source = Array.isArray(items) ? items.filter(item => item && item.novelId) : [];
  const results = [];
  const label = action === 'delete' ? '삭제' : '이동';
  let completed = 0;
  let failed = 0;
  let skipped = 0;
  let unknown = 0;
  let unprocessed = 0;
  setLibraryBulkOperationProgress(app, { label, total:source.length, completed, failed, skipped, unknown, unprocessed });
  const chunks = chunkItems(source);
  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
    const chunk = chunks[chunkIndex];
    try {
      const response = action === 'delete'
        ? await app.api.batchDeleteNovels(chunk)
        : await app.api.batchMoveNovels(chunk);
      const chunkResults = Array.isArray(response?.results) ? response.results : [];
      const byId = new Map(chunkResults.map(item => [String(item?.novelId || ''), item]));
      for (const item of chunk) {
        const novelId = String(item.novelId || '');
        const result = byId.get(novelId) || { novelId, ok:false, status:502, error:'FILEOPS_BATCH_RESULT_MISSING', message:'batch result missing' };
        results.push(result);
        completed += 1;
        if (!result.ok) failed += 1;
        else if (result.skipped) skipped += 1;
      }
    } catch (error) {
      const remaining = chunks.slice(chunkIndex).flat();
      const submittedIds = new Set(chunk.map(item => String(item.novelId || '')));
      for (const item of remaining) {
        const novelId = String(item.novelId || '');
        const outcomeUnknown = submittedIds.has(novelId);
        const result = {
          novelId,
          ok:false,
          status:Number(error?.status) || 0,
          error:String(error?.code || 'FILEOPS_BATCH_REQUEST_FAILED'),
          message:error?.message || String(error),
          notAttempted:!outcomeUnknown,
          outcomeUnknown
        };
        results.push(result);
        if (outcomeUnknown) unknown += 1;
        else unprocessed += 1;
      }
      setLibraryBulkOperationProgress(app, { label, total:source.length, completed, failed, skipped, unknown, unprocessed });
      options.onProgress?.({ action, completed, total:source.length, failed, skipped, unknown, unprocessed, results:[...results] });
      break;
    }
    setLibraryBulkOperationProgress(app, { label, total:source.length, completed, failed, skipped, unknown, unprocessed });
    options.onProgress?.({ action, completed, total:source.length, failed, skipped, unknown, unprocessed, results:[...results] });
  }
  return { action, results, completed, total:source.length, failed, skipped, unknown, unprocessed, attempted:completed + unknown, pass:LIBRARY_BULK_BATCH_MUTATION_PASS };
}


export function bulkRecoveryRows(results, titles = new Map()) {
  return results.filter(item => !item.ok).map(item => ({
    ...item,
    title:titles.get(String(item.novelId || '')) || String(item.novelId || '작품'),
    recoveryLabel:item.notAttempted ? '미처리' : item.outcomeUnknown ? '결과 확인 필요' : '실패'
  }));
}

export function finishBulkRecovery(app, failures, deps) {
  if (!failures.length) { exitLibraryBulkSelection(app, deps); return; }
  app.state.libraryBulkSelectionMode = true;
  app.state.libraryBulkSelectedNovelIds = new Set(failures.map(item => String(item.novelId || '')));
  syncRenderedSelectionState(app);
  syncLibraryBulkSelectionUi(app);
  const selected = selectedNovels(app).length;
  const summary = `${failures.length}개 항목 확인 필요 · 현재 목록에서 ${selected}개 선택 유지`;
  if (app.els?.libraryBulkSelectionStatus) app.els.libraryBulkSelectionStatus.textContent = summary + '. 실패 내용을 확인한 후 이동·삭제를 다시 실행하세요.';
  const previous = app.els?.libraryBulkSelectionBar?.querySelector?.('[data-bulk-recovery]');
  previous?.remove();
  const button = document.createElement('button');
  button.type = 'button'; button.dataset.bulkRecovery = 'true'; button.textContent = '실패·미처리 내용 보기';
  button.addEventListener('click', () => showConfirmDialog({
    title:'일괄 작업 결과',
    message:summary + '\n응답이 끊긴 요청은 서버에서 처리되었을 수 있습니다. 새로 불러온 목록과 대상 폴더·휴지통을 확인한 뒤 재시도하세요.\n\n' + failures.map(item => `${item.title} — ${item.recoveryLabel}\n${item.message || item.error || '작업을 완료하지 못했습니다.'}`).join('\n\n'),
    confirmLabel:'확인', returnFocus:button
  }));
  app.els?.libraryBulkSelectionBar?.append(button);
}

function bulkMutationReloadOptions(app, source, excludeNovelIds = []) {
  return {
    source,
    preserveScroll:true,
    preserveLoadedWindow:true,
    preserveExcludeNovelIds:Array.from(new Set((Array.isArray(excludeNovelIds) ? excludeNovelIds : []).map(value => String(value || '')).filter(Boolean))),
    resetScroll:false,
    scrollAnchor:app.library?.captureScrollAnchor?.() || null
  };
}

function virtualRepresentativeTarget(app) {
  const novel = selectedNovelMap(app).values().next().value || (Array.isArray(app?.state?.libraryShelfItems) ? app.state.libraryShelfItems[0] : null) || null;
  if (!novel) return null;
  return { type:'novel', novel, title:novel.title || novel.fileName || '선택 범위', subtitle:novel.categoryPath || '루트' };
}

function sleepBulkPoll(ms = 750) { return new Promise(resolve => window.setTimeout(resolve, ms)); }

function waitForBulkMonitorForeground() {
  if (!document.hidden && navigator.onLine !== false) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = value => {
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
      window.removeEventListener('pagehide', leave);
      resolve(value);
    };
    const resume = () => { if (!document.hidden && navigator.onLine !== false) finish(true); };
    const leave = () => finish(false);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    window.addEventListener('pagehide', leave, { once:true });
    resume();
  });
}

async function pollBulkServerJob(app, jobId, label) {
  let consecutiveErrors = 0;
  while (true) {
    if (!await waitForBulkMonitorForeground()) {
      const error = new Error(`서버 작업 상태 연결이 끊겼습니다. 작업 ID ${jobId}는 유지됩니다.`);
      error.monitoringOnly = true; error.jobId = jobId; throw error;
    }
    try {
      const payload = await app.api.bulkNovelJob(jobId);
      const job = payload?.job || null;
      if (!job) throw new Error('서버 일괄 작업 상태를 찾지 못했습니다.');
      consecutiveErrors = 0;
      app.state.libraryBulkMonitoringDisconnected = false;
      persistActiveBulkJob(app, job);
      syncBulkDurabilityControls(app, job);
      setLibraryBulkOperationProgress(app, { label, total:job.total, completed:job.completed, failed:job.failed, skipped:job.skipped, unknown:0, unprocessed:Math.max(0, Number(job.total || 0) - Number(job.completed || 0)) });
      status(app, 'sync', `${Number(job.completed || 0).toLocaleString('ko-KR')} / ${Number(job.total || 0).toLocaleString('ko-KR')} ${label} 중…`);
      if (['completed','completed_with_errors','failed','cancelled'].includes(String(job.status || ''))) return job;
      await sleepBulkPoll(900);
    } catch (error) {
      consecutiveErrors += 1;
      app.state.libraryBulkMonitoringDisconnected = true;
      syncLibraryBulkSelectionUi(app);
      status(app, 'sync', `${label} 작업은 서버에서 계속될 수 있습니다 · 상태 연결 재시도 ${consecutiveErrors}`);
      if (consecutiveErrors >= 5) {
        const monitorError = new Error(`서버 작업 상태 연결이 끊겼습니다. 작업 ID ${jobId}는 유지됩니다.`);
        monitorError.monitoringOnly = true; monitorError.jobId = jobId; throw monitorError;
      }
      await sleepBulkPoll(Math.min(5000, 900 * (2 ** (consecutiveErrors - 1))));
    }
  }
}

async function fetchBulkJobFailurePreview(app, jobId, limit = 80) {
  const page=await app.api.bulkNovelJobFailures(jobId,{offset:0,limit:Math.max(1,Math.min(200,Number(limit)||80))});
  return {
    items:Array.isArray(page?.items)?page.items:[],
    total:Math.max(0,Number(page?.total)||0)
  };
}

function downloadBulkFailureReport(app, job) {
  const a=document.createElement('a');
  a.href=app.api.bulkNovelJobFailureReportUrl(job?.id || '');
  a.download=`txt-reader-bulk-failures-${job?.id || 'job'}.json`;
  a.rel='noopener';
  a.click();
}

async function retryBulkJobFailures(app, job) {
  const created=await app.api.createBulkFailureSelection(job.id);
  const token=String(created?.selectionToken||''); if(!token) throw new Error('실패 항목 선택 범위를 만들지 못했습니다.');
  let started;
  if (job.action === 'move') started=await app.api.startBulkMoveJob(token, String(job.metadata?.targetCategoryPath||''), { excludeNovelIds:[], watchNovelId:String(app.state.current?.novel?.id||'') });
  else started=await app.api.startBulkDeleteJob(token,{excludeNovelIds:[],watchNovelId:String(app.state.current?.novel?.id||'')});
  const retry=started?.job; if(!retry?.id) throw new Error('실패 항목 재시도 작업을 시작하지 못했습니다.');
  app.state.libraryBulkServerJobId=retry.id; app.state.libraryBulkServerJobAction=retry.action; app.state.libraryBulkSelectionMode=true; app.state.libraryBulkSelectionBusy=true; persistActiveBulkJob(app,retry); syncLibraryBulkSelectionUi(app);
  const final=await pollBulkServerJob(app,retry.id,retry.action==='move'?'이동 재시도':'삭제 재시도');
  await finishBulkServerJob(app, final, {});
}

function showServerJobFailures(app, job, label) {
  const failureTotal=Math.max(Number(job?.failureReportTotal)||0,Number(job?.failed)||0);
  if (!failureTotal || !app?.els?.libraryBulkSelectionBar) return;
  app.els.libraryBulkSelectionBar.querySelector?.('[data-bulk-server-failures]')?.remove();
  const button=document.createElement('button'); button.type='button'; button.dataset.bulkServerFailures='true'; button.textContent=`실패 ${failureTotal.toLocaleString('ko-KR')}건 리포트`;
  button.addEventListener('click', async()=>{
    try { const report=await fetchBulkJobFailurePreview(app,job.id,80); const preview=report.items; const more=report.total>preview.length?`\n\n외 ${(report.total-preview.length).toLocaleString('ko-KR')}건은 스트리밍 JSON 리포트에 포함됩니다.`:''; const accepted=await showConfirmDialog({title:`일괄 ${label} 실패 상세`,message:preview.map(item=>`${item.novelId||'작품'} — ${item.message||item.reason||item.error||'처리 실패'}`).join('\n\n')+more,confirmLabel:'JSON 다운로드',cancelLabel:'닫기',returnFocus:button}); if(accepted)downloadBulkFailureReport(app,job); }
    catch(error){toast(app,'error','실패 리포트 조회 실패',error?.message||String(error));}
  });
  app.els.libraryBulkSelectionBar.append(button);
  const retry=document.createElement('button'); retry.type='button'; retry.dataset.bulkServerFailureRetry='true'; retry.textContent='실패 항목만 재시도';
  retry.addEventListener('click',async()=>{ if(!await showConfirmDialog({title:'실패 항목 재시도',message:`실패한 ${failureTotal.toLocaleString('ko-KR')}개 항목만 새 서버 작업으로 다시 처리할까요?`,confirmLabel:'재시도'}))return; retry.disabled=true; try{await retryBulkJobFailures(app,job);}catch(error){toast(app,'error','실패 항목 재시도 실패',error?.message||String(error));}finally{retry.disabled=false;} });
  app.els.libraryBulkSelectionBar.append(retry);
}

async function finishBulkServerJob(app, job, deps = {}) {
  await app.api.acknowledgeBulkJob?.(job);
  const label=job?.action==='delete'?'삭제':'이동';
  if (job?.durability?.degraded) toast(app,'warn','복구 저널 저장 상태 저하','작업 결과는 반영되었지만 마지막 복구 저널 저장에 실패했습니다. 서버 저장소 상태를 확인하십시오.');
  app.state.libraryBulkMonitoringDisconnected=false;
  if (job?.watchAffected && job.action==='delete' && app.state.current) { app.state.current=null; if(app.els.reader)app.els.reader.style.display='none'; if(app.els.empty)app.els.empty.style.display=''; if(app.els.toolbarTitle)app.els.toolbarTitle.textContent='소설을 선택하세요'; }
  try { await app.library?.load?.(bulkMutationReloadOptions(app, `bulk-token-${job?.action || 'job'}-updated`)); } catch {}
  showServerJobFailures(app,job,label);
  const summary=`성공 ${Number(job?.succeeded||0).toLocaleString('ko-KR')} · 건너뜀 ${Number(job?.skipped||0).toLocaleString('ko-KR')} · 실패 ${Number(job?.failed||0).toLocaleString('ko-KR')}`;
  if(job?.action==='delete') actionToast(app, job.failed?'info':'success', job.status==='cancelled'?'일괄 삭제 취소됨':'휴지통으로 이동', summary,{label:'휴지통 열기',timeout:8000,onAction:()=>openLibraryTrash(app)});
  else toast(app,job.failed?'warn':job.status==='cancelled'?'info':'success',job.status==='cancelled'?'일괄 이동 취소됨':'일괄 이동 완료',summary);
  app.state.libraryBulkServerJobId=''; app.state.libraryBulkServerJobAction=''; app.state.libraryBulkSelectionBusy=false; clearPersistedActiveBulkJob(); setLibraryBulkOperationProgress(app,null); clearVirtualSelection(app); selectedSet(app).clear(); selectedNovelMap(app).clear(); exitLibraryBulkSelection(app,deps);
}

async function monitorStartedBulkJob(app, job, deps={}) {
  const label=job.action==='delete'?'삭제':'이동';
  app.state.libraryBulkServerJobId=job.id; app.state.libraryBulkServerJobAction=job.action; app.state.libraryBulkSelectionMode=true; app.state.libraryBulkSelectionBusy=true; app.state.libraryBulkMonitoringDisconnected=false; persistActiveBulkJob(app,job); syncLibraryBulkSelectionUi(app); syncBulkDurabilityControls(app,job);
  try { const final=await pollBulkServerJob(app,job.id,label); await finishBulkServerJob(app,final,deps); return final; }
  catch(error){ if(error?.monitoringOnly){ app.state.libraryBulkSelectionBusy=false; app.state.libraryBulkMonitoringDisconnected=true; syncLibraryBulkSelectionUi(app); toast(app,'warn','서버 작업 연결 끊김','작업은 서버에서 계속될 수 있습니다. 작업 상태 다시 연결을 눌러 확인하십시오.'); return null; } throw error; }
}

async function reconnectBulkServerJob(app, deps={}) {
  let id=String(app?.state?.libraryBulkServerJobId||'');
  if(!id){ const saved=readPersistedActiveBulkJob(); id=String(saved?.id||''); }
  if(!id && app.api?.recoverPendingBulkJob){try{const recovered=await app.api.recoverPendingBulkJob();id=String(recovered?.job?.id||'');}catch(error){app.state.libraryBulkMonitoringDisconnected=true;app.state.libraryBulkSelectionMode=true;syncLibraryBulkSelectionUi(app);toast(app,'warn','결과 확인 필요',error.message||String(error));return null;}}
  if(!id && app?.api?.bulkNovelJobs){ try{const payload=await app.api.bulkNovelJobs({status:'active',limit:5}); id=String(payload?.jobs?.[0]?.id||'');}catch{} }
  if(!id) { app.state.libraryBulkMonitoringDisconnected=false; clearPersistedActiveBulkJob(); syncLibraryBulkSelectionUi(app); return null; }
  try { const payload=await app.api.bulkNovelJob(id); const job=payload?.job; if(!job)throw new Error('작업을 찾지 못했습니다.'); if(['completed','completed_with_errors','failed','cancelled'].includes(job.status))return finishBulkServerJob(app,job,deps); return monitorStartedBulkJob(app,job,deps); }
  catch(error){ app.state.libraryBulkServerJobId=id; app.state.libraryBulkMonitoringDisconnected=true; app.state.libraryBulkSelectionMode=true; app.state.libraryBulkSelectionBusy=false; syncLibraryBulkSelectionUi(app); toast(app,'error','작업 상태 확인 실패',error?.message||String(error)); return null; }
}

async function runVirtualBulkMove(app, deps = {}) {
  let virtual = await ensureVirtualSelectionFresh(app); if(!virtual?.count)return;
  const representative=virtualRepresentativeTarget(app); if(!representative)return toast(app,'error','일괄 이동 불가','선택 범위의 대표 항목을 찾지 못했습니다.');
  const targetPath=await chooseLibraryMoveTarget(app,representative,movePickerDeps(app)); if(targetPath==null)return;
  const validation=validateLibraryMoveTarget(representative,targetPath,{...movePickerDeps(app),app}); if(!validation.valid&&validation.reason!=='이미 해당 폴더입니다.')return toast(app,'warn','일괄 이동 불가',validation.reason||'선택한 위치로 이동할 수 없습니다.');
  const destination=validation.targetPath??targetPath;
  if(!await showConfirmDialog({title:'필터 결과 일괄 이동',message:`서버 선택 범위 ${virtual.count.toLocaleString('ko-KR')}개 작품을 ${destination||'루트'}로 이동할까요?\n권한이 없거나 이미 해당 위치인 항목은 서버에서 개별 판정합니다.`,confirmLabel:'이동'}))return;
  try { const started=await app.api.startBulkMoveJob(virtual.token,destination||'',{excludeNovelIds:[...virtual.excluded],watchNovelId:String(app.state.current?.novel?.id||'')}); const job=started?.job; if(!job?.id)throw new Error('서버 일괄 이동 작업을 시작하지 못했습니다.'); await monitorStartedBulkJob(app,job,deps); }
  catch(error){if(error.monitoringOnly){app.state.libraryBulkMonitoringDisconnected=true;app.state.libraryBulkSelectionMode=true;}toast(app,'error',error.monitoringOnly?'결과 확인 필요':'일괄 이동 실패',error?.message||String(error)); app.state.libraryBulkSelectionBusy=false; syncLibraryBulkSelectionUi(app);}
}

async function runVirtualBulkDelete(app, deps = {}) {
  let virtual=await ensureVirtualSelectionFresh(app); if(!virtual?.count)return;
  if(!await showConfirmDialog({title:'필터 결과 일괄 삭제',message:`서버 선택 범위 ${virtual.count.toLocaleString('ko-KR')}개 작품을 휴지통으로 이동할까요?\n삭제 권한이 없는 항목은 서버에서 실패로 기록됩니다.`,confirmLabel:'휴지통으로 이동',danger:true}))return;
  try { const started=await app.api.startBulkDeleteJob(virtual.token,{excludeNovelIds:[...virtual.excluded],watchNovelId:String(app.state.current?.novel?.id||'')}); const job=started?.job; if(!job?.id)throw new Error('서버 일괄 삭제 작업을 시작하지 못했습니다.'); await monitorStartedBulkJob(app,job,deps); }
  catch(error){if(error.monitoringOnly){app.state.libraryBulkMonitoringDisconnected=true;app.state.libraryBulkSelectionMode=true;}toast(app,'error',error.monitoringOnly?'결과 확인 필요':'일괄 삭제 실패',error?.message||String(error)); app.state.libraryBulkSelectionBusy=false; syncLibraryBulkSelectionUi(app);}
}

async function runBulkMove(app, deps = {}) {
  if (virtualSelection(app)) return runVirtualBulkMove(app, deps);
  const targets = selectedTargets(app);
  if (!targets.length) return;
  if (!targets.every(target => canUseLibraryAction(app, target, 'move'))) {
    toast(app, 'warn', '일괄 이동 불가', '선택 항목 중 이동 권한이 없는 작품이 있습니다.');
    return;
  }
  const targetPath = await chooseLibraryMoveTarget(app, targets[0], movePickerDeps(app));
  if (targetPath == null) return;
  const validations = targets.map(target => validateLibraryMoveTarget(target, targetPath, { ...movePickerDeps(app), app }));
  const invalid = validations.find(result => !result.valid && result.reason !== '이미 해당 폴더입니다.');
  if (invalid) {
    toast(app, 'warn', '일괄 이동 불가', invalid.reason || '선택한 위치로 이동할 수 없는 작품이 있습니다.');
    return;
  }
  const destination = validations.find(result => result.valid)?.targetPath ?? targetPath;
  if (!await showConfirmDialog({ title:'일괄 이동', message:`${targets.length}개 작품을 ${destination || '루트'}로 이동할까요?\n이미 해당 위치에 있는 작품은 건너뜁니다.`, confirmLabel:'이동' })) return;
  const original = new Map(targets.map(target => [String(target.novel.id || ''), String(target.novel.categoryPath || '')]));
  const moveItems = [];
  let preSkipped = 0;
  for (let i = 0; i < targets.length; i += 1) {
    const validation = validations[i];
    if (!validation.valid) {
      preSkipped += 1;
      continue;
    }
    moveItems.push({ novelId:String(targets[i].novel.id || ''), targetCategoryPath:validation.targetPath || '' });
  }
  const targetTitles = new Map(targets.map(target => [String(target.novel.id), target.title]));
  const moved = [];
  const failures = [];
  setBusy(app, true);
  showLoading(app, true);
  status(app, 'sync', `${moveItems.length}개 작품 이동 중…`);
  try {
    const batch = await runBatchNovelMutation(app, 'move', moveItems, {
      onProgress:progress => status(app, 'sync', `${progress.completed} / ${progress.total} 작품 이동 중…`)
    });
    for (const result of batch.results) {
      if (result.ok && !result.skipped) moved.push({ id:String(result.novelId || ''), path:original.get(String(result.novelId || '')) || '' });
      else if (!result.ok) failures.push(...bulkRecoveryRows([result], targetTitles));
    }
    await app.library?.load?.(bulkMutationReloadOptions(app, 'bulk-move-updated', moved.map(item => item.id)));
    const skipped = preSkipped + batch.skipped;
    if (failures.length) toast(app, 'warn', '일괄 이동 일부 실패', `${moved.length}개 이동, ${failures.length}개 실패·미처리·확인 필요${skipped ? `, ${skipped}개 건너뜀` : ''}.`);
    else toast(app, 'success', '일괄 이동', `${moved.length}개 작품을 이동했습니다${skipped ? ` · ${skipped}개 건너뜀` : ''}.`);
    if (moved.length) actionToast(app, failures.length ? 'info' : 'success', '이동 완료', `${moved.length}개 작품의 이동을 되돌릴 수 있습니다.`, {
      label:'실행 취소',
      timeout:8000,
      onAction:async () => {
        showLoading(app, true);
        try {
          const undo = await runBatchNovelMutation(app, 'move', moved.map(item => ({ novelId:item.id, targetCategoryPath:item.path || '' })));
          const undoFailures = undo.results.filter(item => !item.ok);
          await app.library?.load?.(bulkMutationReloadOptions(app, 'bulk-move-undo', moved.map(item => item.id)));
          if (undoFailures.length) throw new Error(`${undoFailures.length}개 작품을 원래 위치로 되돌리지 못했습니다.`);
          toast(app, 'success', '이동 실행 취소', `${moved.length}개 작품을 원래 위치로 되돌렸습니다.`);
        } finally {
          setLibraryBulkOperationProgress(app, null);
          showLoading(app, false);
        }
      }
    });
  } catch (error) {
    for (const target of targets) {
      const id = String(target.novel.id || '');
      if (!failures.some(item => item.novelId === id)) failures.push({ novelId:id, title:target.title, recoveryLabel:'결과 확인 필요', outcomeUnknown:true, message:'작업 후 목록 갱신에 실패했습니다. 새로고침 후 결과를 확인하세요.' });
    }
    toast(app, 'warn', '작업 결과 확인 필요', error?.message || String(error));
  } finally {
    setLibraryBulkOperationProgress(app, null);
    showLoading(app, false);
    setBusy(app, false);
    finishBulkRecovery(app, failures, deps);
  }
}

async function runBulkDelete(app, deps = {}) {
  if (virtualSelection(app)) return runVirtualBulkDelete(app, deps);
  const targets = selectedTargets(app);
  if (!targets.length) return;
  if (!targets.every(target => canUseLibraryAction(app, target, 'delete'))) {
    toast(app, 'warn', '일괄 삭제 불가', '선택 항목 중 삭제 권한이 없는 작품이 있습니다.');
    return;
  }
  const preview = targets.slice(0, 4).map(target => `• ${target.title}`).join('\n');
  const more = targets.length > 4 ? `\n외 ${targets.length - 4}개` : '';
  if (!await showConfirmDialog({ title:'일괄 삭제', message:`${targets.length}개 작품을 휴지통으로 이동할까요?\n\n${preview}${more}`, confirmLabel:'휴지통으로 이동', danger:true })) return;
  const targetTitles = new Map(targets.map(target => [String(target.novel.id), target.title]));
  const deleted = [];
  const failures = [];
  setBusy(app, true);
  showLoading(app, true);
  status(app, 'sync', `${targets.length}개 작품을 휴지통으로 이동 중…`);
  try {
    const batch = await runBatchNovelMutation(app, 'delete', targets.map(target => ({ novelId:String(target.novel.id || '') })), {
      onProgress:progress => status(app, 'sync', `${progress.completed} / ${progress.total} 작품을 휴지통으로 이동 중…`)
    });
    for (const result of batch.results) {
      if (result.ok && !result.skipped) deleted.push(String(result.novelId || ''));
      else if (!result.ok) failures.push(...bulkRecoveryRows([result], targetTitles));
    }
    if (app.state.current?.novel?.id && deleted.includes(String(app.state.current.novel.id))) {
      app.state.current = null;
      if (app.els.reader) app.els.reader.style.display = 'none';
      if (app.els.empty) app.els.empty.style.display = '';
      if (app.els.toolbarTitle) app.els.toolbarTitle.textContent = '소설을 선택하세요';
    }
    await app.library?.load?.(bulkMutationReloadOptions(app, 'bulk-delete-updated', deleted));
    if (failures.length) toast(app, 'warn', '일괄 삭제 일부 실패', `${deleted.length}개 휴지통 이동, ${failures.length}개 항목은 실패·미처리 또는 결과 확인이 필요합니다.`);
    if (deleted.length) actionToast(app, failures.length ? 'info' : 'success', '휴지통으로 이동', `${deleted.length}개 작품을 휴지통으로 이동했습니다.`, {
      label:'휴지통 열기',
      timeout:8000,
      onAction:() => openLibraryTrash(app)
    });
  } catch (error) {
    for (const target of targets) {
      const id = String(target.novel.id || '');
      if (!failures.some(item => item.novelId === id)) failures.push({ novelId:id, title:target.title, recoveryLabel:'결과 확인 필요', outcomeUnknown:true, message:'작업 후 목록 갱신에 실패했습니다. 새로고침 후 결과를 확인하세요.' });
    }
    toast(app, 'warn', '작업 결과 확인 필요', error?.message || String(error));
  } finally {
    setLibraryBulkOperationProgress(app, null);
    showLoading(app, false);
    setBusy(app, false);
    finishBulkRecovery(app, failures, deps);
  }
}

function currentBulkFilterKey(app) {
  const filters = app?.state?.libraryShelfFilters || {};
  const stable = value => Array.isArray(value) ? value.map(item => String(item || '')).sort() : [];
  return JSON.stringify({
    scope:String(app?.state?.libraryShelfScope || 'all'),
    sort:String(app?.state?.libraryShelfSort || 'title'),
    query:String(app?.state?.libraryFilter || '').trim(),
    filters:{
      publicationStatuses:stable(filters.publicationStatuses), authors:stable(filters.authors), categories:stable(filters.categories),
      tags:stable(filters.tags), groupKinds:stable(filters.groupKinds), metadataStatuses:stable(filters.metadataStatuses),
      metadataProviderIds:stable(filters.metadataProviderIds), folderPaths:stable(filters.folderPaths),
      excludedPublicationStatuses:stable(filters.excludedPublicationStatuses), excludedTags:stable(filters.excludedTags), excludedFolderPaths:stable(filters.excludedFolderPaths)
    }
  });
}

async function selectFiltered(app) {
  if (!app?.api?.createNovelShelfSelectionToken || app.state.libraryBulkSelectionBusy) return;
  const totalHint = Math.max(0, Number(app.state.libraryShelfTotal) || 0);
  const key = currentBulkFilterKey(app);
  const current = virtualSelection(app);
  if (current && current.key === key) {
    clearVirtualSelection(app);
    selectedSet(app).clear(); selectedNovelMap(app).clear();
    app.library?.render?.({ source:'bulk-clear-filtered', followActive:false });
    syncLibraryBulkSelectionUi(app);
    return;
  }
  if (totalHint > LIBRARY_BULK_FILTER_CONFIRM_THRESHOLD) {
    const accepted = await showConfirmDialog({
      title:'필터 결과 전체 선택',
      message:app.isLocalLibrary?`현재 필터 결과 ${totalHint.toLocaleString('ko-KR')}개를 선택합니다. 이동·삭제는 이 기기의 로컬 서재에 적용됩니다.`:`현재 필터 결과 ${totalHint.toLocaleString('ko-KR')}개를 서버 선택 범위로 저장합니다. 브라우저에 전체 항목을 적재하지 않으며 이동·삭제는 서버 작업으로 처리됩니다.`,
      confirmLabel:'전체 선택', cancelLabel:'취소'
    });
    if (!accepted) return;
  }
  setBusy(app, true);
  try {
    const payload = await app.api.createNovelShelfSelectionToken({
      scope:app.state.libraryShelfScope || 'all',
      sort:app.state.libraryShelfSort || 'title',
      query:app.state.libraryFilter || '',
      filters:app.state.libraryShelfFilters || {}
    });
    clearVirtualSelection(app);
    selectedSet(app).clear(); selectedNovelMap(app).clear();
    app.state.libraryBulkFilterSelectionToken = String(payload?.selectionToken || '');
    app.state.libraryBulkFilterSelectionTotal = Math.max(0, Number(payload?.total) || totalHint);
    app.state.libraryBulkFilterSelectionKey = key;
    app.state.libraryBulkFilterSelectionExpiresAt = parseExpiry(payload?.expiresAt);
    virtualSelectionExclusions(app).clear();
    for (const novel of Array.isArray(payload?.preview) ? payload.preview : []) cacheSelectedNovel(app, novel);
    if (!app.state.libraryBulkFilterSelectionToken) throw new Error(app.isLocalLibrary?'선택 범위를 만들지 못했습니다.':'서버 선택 토큰을 만들지 못했습니다.');
    app.library?.render?.({ source:'bulk-select-filtered-token', followActive:false });
    syncRenderedSelectionState(app);
    syncLibraryBulkSelectionUi(app);
    toast(app, 'success', '필터 결과 전체 선택', `${selectedCount(app).toLocaleString('ko-KR')}개를 ${app.isLocalLibrary?'이 기기의 선택 범위':'서버 선택 범위'}로 유지합니다.`);
  } catch (error) {
    clearVirtualSelection(app, { release:false });
    if (error?.name !== 'AbortError') toast(app, 'error', '필터 결과 선택 실패', error?.message || String(error));
  } finally {
    setBusy(app, false);
  }
}

function selectVisible(app) {
  const ids = selectedSet(app);
  const visible = visibleNovelIds(app);
  const virtual = virtualSelection(app);
  if (virtual) {
    const allSelected = !!visible.length && visible.every(id => !virtual.excluded.has(id));
    visible.forEach(id => { if (allSelected) virtual.excluded.add(id); else virtual.excluded.delete(id); });
    app.library?.render?.({ source:'bulk-select-visible-virtual', followActive:false });
    syncRenderedSelectionState(app);
    syncLibraryBulkSelectionUi(app);
    return;
  }
  const allSelected = !!visible.length && visible.every(id => ids.has(id));
  app.state.libraryBulkFilterSelectionKey = '';
  if (allSelected) visible.forEach(id => { ids.delete(id); selectedNovelMap(app).delete(id); });
  else visible.forEach(id => {
    ids.add(id);
    const novel = app.state.novelById?.get?.(id) || (app.state.libraryShelfItems || []).find(item => String(item?.id || '') === id);
    if (novel) cacheSelectedNovel(app, novel);
  });
  app.library?.render?.({ source:'bulk-select-visible', followActive:false });
  syncLibraryBulkSelectionUi(app);
}

export function installLibraryBulkSelectionRuntime(app, on, deps = {}) {
  const actions=app.els?.libraryBulkSelectionBar?.querySelector('.library-bulk-selection-actions');
  if(actions&&!document.getElementById('library-bulk-download')){
    const button=document.createElement('button');button.id='library-bulk-download';button.type='button';button.textContent='다운로드';actions.insertBefore(button,actions.lastElementChild);
    app.els.libraryBulkDownload=button;
    on(button,'click',async()=>{
      if(app.state.libraryBulkSelectionBusy)return;
      const context=captureSyncContext(app);setBusy(app,true);
      try{const novels=await materializeVirtualSelection(app,{max:100});if(!context.isCurrent())return;
        const {openTxtBatchDownload}=await import('./txt-batch-download.mjs');if(context.isCurrent())openTxtBatchDownload(app,novels.filter(n=>!n.isLocal).map(n=>({novelId:n.id})));
      }catch(error){toast(app,'error','다운로드 준비 실패',error.message);}finally{setBusy(app,false);}
    });
  }
  syncLibraryBulkSelectionUi(app);
  on(app?.els?.novelList, 'click', event => {
    if (!app?.state?.libraryBulkSelectionMode || app.state.libraryViewMode !== 'shelf') return;
    const target = event.target instanceof Element ? event.target : null;
    const card = target?.closest?.('.library-shelf-card[data-novel-id]');
    if (!card || !app.els.novelList.contains(card)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
    toggleLibraryBulkSelection(app, card.dataset.novelId || '', deps, { range:event.shiftKey === true });
  }, { capture:true });
  on(app?.els?.novelList, 'keydown', event => {
    if (!app?.state?.libraryBulkSelectionMode || app.state.libraryViewMode !== 'shelf') return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target instanceof Element ? event.target : null;
    const card = target?.closest?.('.library-shelf-card[data-novel-id]');
    if (!card || target !== card || !app.els.novelList.contains(card)) return;
    event.preventDefault();
    event.stopPropagation();
    toggleLibraryBulkSelection(app, card.dataset.novelId || '', deps, { range:event.shiftKey === true });
  }, { capture:true });
  on(app?.els?.libraryBulkSelectAll, 'click', () => selectVisible(app));
  on(app?.els?.libraryBulkSelectFiltered, 'click', () => selectFiltered(app));
  on(app?.els?.libraryBulkFavorite, 'click', async () => {
    if (app.state.libraryBulkSelectionBusy) return;
    setBusy(app, true);
    try { await runBulkFavorite(app, deps); }
    catch (error) { toast(app, 'error', '일괄 즐겨찾기 실패', error?.message || String(error)); }
    finally { setBusy(app, false); }
  });
  on(app?.els?.libraryBulkTags, 'click', async () => {
    if (app.state.libraryBulkSelectionBusy) return;
    setBusy(app, true);
    try { await runBulkTags(app); }
    catch (error) { toast(app, 'error', '일괄 태그 실패', error?.message || String(error)); }
    finally { setBusy(app, false); }
  });
  on(app?.els?.libraryBulkHide,'click',async()=>{
    if(app.isLocalLibrary||app.state.libraryBulkSelectionBusy)return;
    const virtual=virtualSelection(app),ids=[...selectedSet(app)];
    if(!virtual&&!ids.length)return;
    setBusy(app,true);
    try{const runtime=await import('./library-personal-trash.mjs');
      const body=virtual?{selectionToken:virtual.token,excludeNovelIds:[...virtual.excluded]}:{novelIds:ids};
      if(await runtime.hidePersonalWorks(app,body)){setBusy(app,false);exitLibraryBulkSelection(app,deps);}
    }finally{setBusy(app,false);}
  });
  on(app?.els?.libraryBulkMove, 'click', () => runBulkMove(app, deps));
  on(app?.els?.libraryBulkDelete, 'click', () => runBulkDelete(app, deps));
  on(app?.els?.libraryBulkClose, 'click', async () => {
    const jobId = String(app?.state?.libraryBulkServerJobId || '');
    if (jobId && (app.state.libraryBulkSelectionBusy || app.state.libraryBulkMonitoringDisconnected)) {
      try { await app.api.cancelBulkNovelJob(jobId); app.state.libraryBulkMonitoringDisconnected = false; toast(app, 'info', '일괄 작업', '취소를 요청했습니다. 현재 처리 중인 항목이 끝난 뒤 중단됩니다.'); void reconnectBulkServerJob(app, deps); }
      catch (error) { toast(app, 'error', '작업 취소 실패', error?.message || String(error)); }
      return;
    }
    exitLibraryBulkSelection(app, deps);
  });
  on(document, 'keydown', event => {
    if (event.key === 'Escape' && app?.state?.libraryBulkSelectionMode && !app.state.libraryBulkSelectionBusy && app?.els?.listActionOverlay?.classList?.contains?.('open') !== true) {
      event.preventDefault();
      exitLibraryBulkSelection(app, deps);
    }
  });
  on(app?.els?.novelList, 'library-shelf-rendered', () => {
    if (app?.state?.libraryBulkSelectionMode && app.state.libraryViewMode === 'shelf') syncLibraryBulkSelectionUi(app);
  });
  on(document, 'txt-reader:user-access-updated', () => syncLibraryBulkSelectionUi(app));
  window.setTimeout(() => { void reconnectBulkServerJob(app, deps); }, 0);
  return { pass:LIBRARY_BULK_SELECTION_PASS };
}
