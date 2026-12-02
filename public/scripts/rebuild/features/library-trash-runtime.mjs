import {hasLibraryManagementPermissionSnapshot} from './library-list-actions.mjs';
import {getUiLocale} from '../core/ui-locale.mjs';
import { createEl } from '../core/utils.mjs';
import { toast } from './ui.mjs';
import { activateModalFocus } from './ui/modal-focus-manager.mjs';
import { showConfirmDialog } from './ui/dialog-prompts.mjs';

export const LIBRARY_TRASH_UI_PASS = 'v710-library-trash-ui-pass';
export const LIBRARY_TRASH_PERMISSION_UI_PASS = 'v711-library-trash-permission-ui-pass';
export const LIBRARY_TRASH_PAGE_SEARCH_PASS = 'v748-library-trash-page-search-pass';
export const LIBRARY_TRASH_BULK_RESTORE_PASS = 'v748-library-trash-bulk-restore-pass';
export const LIBRARY_TRASH_PERMANENT_DELETE_UI_PASS = 'v789-library-trash-permanent-delete-ui-pass';
export const LIBRARY_TRASH_SELECT_ALL_PASS = 'v792-library-trash-select-all-pass';
export const LIBRARY_TRASH_SELECTION_FRESHNESS_PASS = 'v795-library-trash-selection-freshness-pass';
export const LIBRARY_TRASH_BATCH_RESTORE_UI_PASS = 'v795-library-trash-batch-restore-ui-pass';
const TRASH_PAGE_SIZE = 80;
const TRASH_SELECT_ALL_PAGE_SIZE = 200;
const TRASH_PERMANENT_DELETE_BATCH_SIZE = 100;
const TRASH_RESTORE_BATCH_SIZE = 100;

let deletedAtLocale=getUiLocale();
let deletedAtFormatter = (() => {
  try { return new Intl.DateTimeFormat(getUiLocale(), { dateStyle:'medium', timeStyle:'short' }); }
  catch { return null; }
})();

let trashRefreshGeneration = 0;
let trashSelectAllGeneration = 0;
let trashSelectAllController = null;
let trashUsageController = null;

function normalizePermissionList(value) {
  return Array.isArray(value) ? value.map(item => String(item || '').trim()).filter(Boolean) : [];
}

export function hasLibraryTrashPermission(snapshot) {
  if (!hasLibraryManagementPermissionSnapshot(snapshot)) return false;
  if (typeof snapshot.trashAccessAllowed === 'boolean') return snapshot.trashAccessAllowed;
  return normalizePermissionList(snapshot.folderMutationAccess?.moveFolders).length > 0
    || normalizePermissionList(snapshot.folderMutationAccess?.deleteFolders).length > 0;
}

export function hasTrashPermanentDeletePermission(snapshot) {
  if (!hasLibraryManagementPermissionSnapshot(snapshot)) return false;
  if (typeof snapshot.trashPermanentDeleteAllowed === 'boolean') return snapshot.trashPermanentDeleteAllowed;
  return normalizePermissionList(snapshot.subAdminCapabilities).includes('trashPermanentDelete');
}

export function syncLibraryTrashAccessUi(app) {
  const personal=app?.els?.libraryPersonalTrashBtn;
  if(personal){const access=app?.state?.userAccessSnapshot?.libraryAccess;personal.hidden=app?.isLocalLibrary===true||app?.state?.userAccessSnapshot?.personalTrashAccessAllowed===false||!(access?.mode==='all'||access?.mode==='folders'&&access.folders?.length);}
  const button = app?.els?.libraryTrashBtn;
  if (!button) return { allowed:false, pass:LIBRARY_TRASH_UI_PASS };
  const allowed = hasLibraryTrashPermission(app?.state?.userAccessSnapshot);
  button.hidden = !allowed;
  button.setAttribute('aria-hidden', String(!allowed));
  button.dataset.libraryTrashUiPass = LIBRARY_TRASH_UI_PASS;
  button.dataset.trashAccessPermissionPass = LIBRARY_TRASH_PERMISSION_UI_PASS;
  if (!allowed) closeLibraryTrash(app);
  return { allowed, pass:LIBRARY_TRASH_UI_PASS };
}

function formatDeletedAt(value) {
  const timestamp = Number(value) || 0;
  if (!timestamp) return '';
  if(deletedAtLocale!==getUiLocale()){deletedAtLocale=getUiLocale();try{deletedAtFormatter=new Intl.DateTimeFormat(deletedAtLocale,{dateStyle:'medium',timeStyle:'short'});}catch{deletedAtFormatter=null;}}
  try { return deletedAtFormatter ? deletedAtFormatter.format(new Date(timestamp)) : new Date(timestamp).toLocaleString(getUiLocale()); }
  catch { return new Date(timestamp).toLocaleString(getUiLocale()); }
}

export function formatTrashStoredDuration(value, now = Date.now()) {
  const timestamp = Number(value) || 0;
  if (!timestamp) return '';
  const ms = Math.max(0, Number(now) - timestamp);
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (ms < minute) return '방금 이동됨';
  if (ms < hour) return `보관 ${Math.max(1, Math.floor(ms / minute))}분`;
  if (ms < day) return `보관 ${Math.max(1, Math.floor(ms / hour))}시간`;
  const days = Math.max(1, Math.floor(ms / day));
  if (days < 31) return `보관 ${days}일`;
  if (days < 365) return `보관 ${Math.max(1, Math.floor(days / 30))}개월`;
  return `보관 ${Math.max(1, Math.floor(days / 365))}년`;
}

export function formatTrashBytes(value, exact = true) {
  const bytes = Math.max(0, Number(value) || 0);
  const prefix = exact === false ? '≥ ' : '';
  if (bytes < 1024) return `${prefix}${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let amount = bytes;
  let unit = 'B';
  for (const candidate of units) {
    amount /= 1024;
    unit = candidate;
    if (amount < 1024 || candidate === 'TB') break;
  }
  const digits = amount >= 100 ? 0 : (amount >= 10 ? 1 : 2);
  return `${prefix}${amount.toFixed(digits)} ${unit}`;
}

function itemTypeLabel(type) {
  if (type === 'folder' || type === 'novel-folder') return '폴더';
  if (type === 'episode-file') return '회차 파일';
  return 'TXT 파일';
}

function setTrashStatus(app, text) {
  if (app?.els?.libraryTrashStatus) app.els.libraryTrashStatus.textContent = String(text || '');
}

function setTrashSummary(app, text) {
  if (app?.els?.libraryTrashSummary) app.els.libraryTrashSummary.textContent = String(text || '');
}

export const LIBRARY_TRASH_FOCUS_PASS = 'v734-library-trash-focus-pass';

export function closeLibraryTrash(app) {
  const overlay = app?.els?.libraryTrashOverlay;
  if (!overlay) return;
  trashRefreshGeneration += 1;
  try { trashUsageController?.abort?.(); } catch {}
  trashUsageController = null;
  clearTrashAllSelectionState(app, { abort:true });
  overlay.hidden = true;
  overlay.setAttribute('aria-hidden', 'true');
  app.state.libraryTrashDeactivateFocus?.();
  app.state.libraryTrashDeactivateFocus = null;
}

function oldestDeletedAt(items) {
  return (Array.isArray(items) ? items : []).reduce((oldest, item) => {
    const value = Math.max(0, Number(item?.deletedAt) || 0);
    if (!value) return oldest;
    return !oldest || value < oldest ? value : oldest;
  }, 0);
}

function trashSelectedSet(app) {
  if (!(app?.state?.libraryTrashSelectedIds instanceof Set)) app.state.libraryTrashSelectedIds = new Set();
  return app.state.libraryTrashSelectedIds;
}

function trashSelectionSignature(app) {
  return JSON.stringify([String(app?.els?.libraryTrashSearch?.value || '').trim(), String(app?.els?.libraryTrashSort?.value || 'deleted_desc')]);
}

function clearTrashAllSelectionState(app, { clearSelected = false, abort = false } = {}) {
  if (abort) {
    trashSelectAllGeneration += 1;
    try { trashSelectAllController?.abort?.(); } catch {}
    trashSelectAllController = null;
  }
  if (app?.state) {
    app.state.libraryTrashAllSelected = false;
    app.state.libraryTrashAllSelectionSignature = '';
    app.state.libraryTrashAllSelectionRevision = '';
    app.state.libraryTrashAllSelectionTotal = 0;
    app.state.libraryTrashSelectAllLoading = false;
  }
  if (clearSelected) trashSelectedSet(app).clear();
}

function isTrashAllSelectionActive(app) {
  const total = Math.max(0, Number(app?.state?.libraryTrashTotal) || 0);
  const selectedTotal = Math.max(0, Number(app?.state?.libraryTrashAllSelectionTotal) || 0);
  return app?.state?.libraryTrashAllSelected === true
    && app?.state?.libraryTrashAllSelectionSignature === trashSelectionSignature(app)
    && selectedTotal === total
    && !!String(app?.state?.libraryTrashAllSelectionRevision || '');
}

export async function collectAllTrashIds(app, { query = '', sort = 'deleted_desc', signal = null, onProgress = null } = {}) {
  const ids = new Set();
  let offset = 0;
  let total = 0;
  let pageCount = 0;
  let revision = '';
  for (;;) {
    if (signal?.aborted) throw Object.assign(new Error('trash selection aborted'), { name:'AbortError' });
    const response = await app.api.trashItems({ query, sort, offset, limit:TRASH_SELECT_ALL_PAGE_SIZE }, { noRedirect:true, signal });
    const responseRevision = String(response?.revision || '');
    if (!responseRevision) throw Object.assign(new Error('휴지통 선택 스냅샷을 확인할 수 없습니다.'), { code:'TRASH_SELECTION_REVISION_MISSING' });
    if (!revision) revision = responseRevision;
    else if (revision !== responseRevision) throw Object.assign(new Error('전체 선택 중 휴지통 내용이 변경되었습니다. 다시 선택해 주세요.'), { code:'TRASH_SELECTION_SNAPSHOT_CHANGED' });
    const items = Array.isArray(response?.items) ? response.items : [];
    for (const item of items) {
      const id = String(item?.id || '').trim();
      if (id) ids.add(id);
    }
    total = Math.max(ids.size, Number(response?.total) || 0);
    pageCount += 1;
    onProgress?.({ selected:ids.size, total, pageCount });
    if (response?.nextOffset == null) break;
    const nextOffset = Math.max(0, Number(response.nextOffset) || 0);
    if (nextOffset <= offset) throw new Error('trash selection pagination did not advance');
    offset = nextOffset;
  }
  if (ids.size !== total) throw Object.assign(new Error('전체 선택 중 휴지통 내용이 변경되었습니다. 다시 선택해 주세요.'), { code:'TRASH_SELECTION_SNAPSHOT_CHANGED' });
  return { ids:[...ids], total, pageCount, revision, pass:LIBRARY_TRASH_SELECT_ALL_PASS };
}

async function toggleSelectAllTrashItems(app) {
  const selected = trashSelectedSet(app);
  if (isTrashAllSelectionActive(app)) {
    selected.clear();
    clearTrashAllSelectionState(app, { abort:true });
    renderTrashItems(app, app.state.libraryTrashItems || []);
    setTrashStatus(app, '전체 선택을 해제했습니다.');
    return;
  }
  const generation = ++trashSelectAllGeneration;
  try { trashSelectAllController?.abort?.(); } catch {}
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  trashSelectAllController = controller;
  const query = String(app?.els?.libraryTrashSearch?.value || '').trim();
  const sort = String(app?.els?.libraryTrashSort?.value || 'deleted_desc');
  const signature = trashSelectionSignature(app);
  app.state.libraryTrashSelectAllLoading = true;
  syncTrashSelectionUi(app);
  setTrashStatus(app, '휴지통 전체 항목을 선택하는 중…');
  try {
    const result = await collectAllTrashIds(app, {
      query, sort, signal:controller?.signal || null,
      onProgress:({selected:count,total}) => {
        if (generation === trashSelectAllGeneration) setTrashStatus(app, `전체 선택 중… ${count.toLocaleString(getUiLocale())} / ${Math.max(count,total).toLocaleString(getUiLocale())}`);
      }
    });
    if (generation !== trashSelectAllGeneration || signature !== trashSelectionSignature(app)) return;
    selected.clear();
    result.ids.forEach(id => selected.add(id));
    app.state.libraryTrashAllSelected = result.ids.length > 0;
    app.state.libraryTrashAllSelectionSignature = result.ids.length > 0 ? signature : '';
    app.state.libraryTrashAllSelectionRevision = result.ids.length > 0 ? String(result.revision || '') : '';
    app.state.libraryTrashAllSelectionTotal = result.ids.length > 0 ? result.total : 0;
    renderTrashItems(app, app.state.libraryTrashItems || []);
    setTrashStatus(app, result.ids.length ? `현재 조건의 전체 ${result.ids.length.toLocaleString(getUiLocale())}개 항목을 선택했습니다.` : '선택할 휴지통 항목이 없습니다.');
  } catch (error) {
    if (error?.name !== 'AbortError' && generation === trashSelectAllGeneration) {
      clearTrashAllSelectionState(app);
      setTrashStatus(app, error?.message || '전체 항목을 선택하지 못했습니다.');
      toast(app, 'error', '휴지통 전체 선택 실패', error?.message || String(error));
    }
  } finally {
    if (generation === trashSelectAllGeneration) {
      app.state.libraryTrashSelectAllLoading = false;
      trashSelectAllController = null;
      syncTrashSelectionUi(app);
    }
  }
}

function syncTrashSelectionUi(app) {
  const selected=trashSelectedSet(app); const loaded=Array.isArray(app?.state?.libraryTrashItems)?app.state.libraryTrashItems:[];
  const count=app.els.libraryTrashDialog?.querySelector('[data-trash-selection-count]');if(count)count.textContent=selected.size.toLocaleString(getUiLocale());
  if (app?.els?.libraryTrashRestoreSelected) { app.els.libraryTrashRestoreSelected.hidden=app.state.userAccessSnapshot?.featurePermissions?.trashRestore===false;app.els.libraryTrashRestoreSelected.disabled = selected.size < 1; app.els.libraryTrashRestoreSelected.textContent = '복원'; }
  if (app?.els?.libraryTrashPermanentDeleteSelected) {
    const allowed=hasTrashPermanentDeletePermission(app?.state?.userAccessSnapshot);
    app.els.libraryTrashPermanentDeleteSelected.hidden=!allowed;
    app.els.libraryTrashPermanentDeleteSelected.disabled=!allowed||selected.size<1;
    app.els.libraryTrashPermanentDeleteSelected.textContent='영구 삭제';
    app.els.libraryTrashPermanentDeleteSelected.dataset.trashPermanentDeleteUiPass=LIBRARY_TRASH_PERMANENT_DELETE_UI_PASS;
  }
  if (app?.els?.libraryTrashSelectPage) {
    const all=!!loaded.length && loaded.every(item=>selected.has(String(item.id||'')));
    app.els.libraryTrashSelectPage.textContent = all ? '선택 해제' : '현재 목록 선택';
    app.els.libraryTrashSelectPage.setAttribute('aria-pressed', String(all));
    app.els.libraryTrashSelectPage.disabled = loaded.length < 1 || app?.state?.libraryTrashSelectAllLoading === true;
  }
  if (app?.els?.libraryTrashSelectAll) {
    const active = isTrashAllSelectionActive(app);
    const total = Math.max(0, Number(app?.state?.libraryTrashTotal) || 0);
    const loading = app?.state?.libraryTrashSelectAllLoading === true;
    app.els.libraryTrashSelectAll.textContent = loading ? '전체 선택 중…' : (active ? '선택 해제' : '전체 선택');
    app.els.libraryTrashSelectAll.setAttribute('aria-pressed', String(active));
    app.els.libraryTrashSelectAll.disabled = loading || total < 1;
    app.els.libraryTrashSelectAll.dataset.trashSelectAllPass = LIBRARY_TRASH_SELECT_ALL_PASS;
  }
}

function renderTrashSummary(app, items, usage = null, total = null) {
  const safeItems = Array.isArray(items) ? items : [];
  const count=app.els.libraryTrashDialog?.querySelector('[data-trash-count]');if(count)count.textContent=Number(total??safeItems.length).toLocaleString(getUiLocale());
  if (!safeItems.length) {
    setTrashSummary(app, '자동 삭제 없음');
    return;
  }
  const oldest = oldestDeletedAt(safeItems);
  const duration = oldest ? formatTrashStoredDuration(oldest) : '';
  const totalCount = total == null ? safeItems.length : Math.max(safeItems.length, Number(total) || 0);
  const parts = [totalCount > safeItems.length ? `${totalCount.toLocaleString(getUiLocale())}개 중 ${safeItems.length.toLocaleString(getUiLocale())}개 표시` : `${safeItems.length.toLocaleString(getUiLocale())}개`];
  if (usage) {
    const label = totalCount > safeItems.length ? (usage.sizeExact === false ? '현재 목록 확인 용량' : '현재 목록 용량') : (usage.sizeExact === false ? '확인된 용량' : '총 용량');
    parts.push(`${label} ${formatTrashBytes(usage.totalBytes, usage.sizeExact !== false)}`);
  } else {
    parts.push('용량 계산 중…');
  }
  if (duration) parts.push(`최장 ${duration}`);
  parts.push('자동 삭제 없음');
  setTrashSummary(app, parts.join(' · '));
}

function createOriginalPathNode(item) {
  const pathValue = String(item?.originalRelativePath || '-');
  const value = createEl('span', { class:'library-trash-item-path-value', text:pathValue });
  value.title = pathValue;
  return createEl('div', { class:'library-trash-item-path' }, [
    createEl('span', { class:'library-trash-item-path-label', text:'원래 위치' }),
    value
  ]);
}

function renderTrashItems(app, items) {
  const list=app?.els?.libraryTrashList; if(!list)return;
  const safeItems=Array.isArray(items)?items:[]; const selected=trashSelectedSet(app);
  if(!safeItems.length){list.replaceChildren(createEl('div',{class:'library-trash-empty',text:'조건에 맞는 복원 항목이 없습니다.'})); syncTrashSelectionUi(app); return;}
  list.replaceChildren(...safeItems.map(item=>{
    const id=String(item.id||'');
    const check=document.createElement('input'); check.type='checkbox'; check.className='library-trash-select'; check.dataset.trashId=id; check.checked=selected.has(id); check.setAttribute('aria-label',`${item.title||item.originalRelativePath||'삭제된 항목'} 선택`);
    const restore=createEl('button',{type:'button',class:'library-trash-restore',text:'복원'}); restore.dataset.trashId=id;restore.hidden=app.state.userAccessSnapshot?.featurePermissions?.trashRestore===false;
    const itemButtons=createEl('div',{class:'library-trash-item-buttons'},[restore]);
    if(hasTrashPermanentDeletePermission(app?.state?.userAccessSnapshot)){
      const permanentDelete=createEl('button',{type:'button',class:'library-trash-permanent-delete',text:'영구 삭제'}); permanentDelete.dataset.trashId=id; permanentDelete.dataset.trashPermanentDeleteUiPass=LIBRARY_TRASH_PERMANENT_DELETE_UI_PASS; itemButtons.append(permanentDelete);
    }
    const size=createEl('span',{class:'library-trash-item-size',text:'용량 계산 중…'}); size.dataset.trashSizeFor=id;
    const metaParts=[createEl('span',{text:itemTypeLabel(item.type)}),size,createEl('span',{text:formatDeletedAt(item.deletedAt)}),createEl('span',{class:'library-trash-item-age',text:formatTrashStoredDuration(item.deletedAt)})];
    const meta=createEl('div',{class:'library-trash-item-meta'}); metaParts.forEach((part,index)=>{if(index)meta.append(createEl('span',{class:'library-trash-meta-separator',text:'·'}));meta.append(part);});
    const main=createEl('div',{class:'library-trash-item-main'},[createEl('div',{class:'library-trash-item-title-row'},[check,createEl('div',{class:'library-trash-item-title',text:item.title||item.originalRelativePath||'삭제된 항목'})]),createOriginalPathNode(item),meta]);
    const row=createEl('article',{class:selected.has(id)?'library-trash-item is-selected':'library-trash-item',role:'listitem'},[main,itemButtons]); row.dataset.trashId=id; row.dataset.originalRelativePath=String(item.originalRelativePath||''); return row;
  }));
  syncTrashSelectionUi(app);
}

function applyTrashUsage(app, usage) {
  const rows = Array.from(app?.els?.libraryTrashList?.querySelectorAll?.('.library-trash-item[data-trash-id]') || []);
  const byId = new Map((Array.isArray(usage?.items) ? usage.items : []).map(item => [String(item?.id || ''), item]));
  rows.forEach(row => {
    const id = String(row?.dataset?.trashId || '');
    const value = byId.get(id);
    const size = row.querySelector?.('.library-trash-item-size');
    if (!size) return;
    if (!value) {
      size.textContent = '용량 확인 불가';
      return;
    }
    size.textContent = formatTrashBytes(value.sizeBytes, value.sizeExact !== false);
    size.title = value.sizeExact === false
      ? '대형 폴더의 안전한 스캔 상한까지 확인한 최소 용량입니다.'
      : `${Math.max(0, Number(value.fileCount) || 0).toLocaleString(getUiLocale())}개 파일`;
  });
}

async function refreshLibraryTrashUsage(app, items, generation) {
  if (!items?.length || generation !== trashRefreshGeneration) return null;
  try { trashUsageController?.abort?.(); } catch {}
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  trashUsageController = controller;
  try {
    const usage = await app.api.trashUsage(items.map(item => String(item?.id || '')).filter(Boolean), { noRedirect:true, signal:controller?.signal || null });
    if (generation !== trashRefreshGeneration) return null;
    applyTrashUsage(app, usage);
    renderTrashSummary(app, items, usage, app.state.libraryTrashTotal);
    return usage;
  } catch (error) {
    if (controller?.signal?.aborted || error?.name === 'AbortError') return null;
    if (generation !== trashRefreshGeneration) return null;
    Array.from(app?.els?.libraryTrashList?.querySelectorAll?.('.library-trash-item-size') || []).forEach(node => { node.textContent = '용량 확인 불가'; });
    const oldest = oldestDeletedAt(items);
    const suffix = oldest ? ` · 최장 ${formatTrashStoredDuration(oldest)}` : '';
    setTrashSummary(app, `${Math.max(items.length, Number(app.state.libraryTrashTotal)||0).toLocaleString(getUiLocale())}개 · 현재 목록 용량 확인 불가${suffix} · 자동 삭제 없음`);
    return null;
  } finally {
    if (trashUsageController === controller) trashUsageController = null;
  }
}

export async function refreshLibraryTrash(app, { append = false } = {}) {
  if(!hasLibraryTrashPermission(app?.state?.userAccessSnapshot)){closeLibraryTrash(app);return [];}
  const generation=++trashRefreshGeneration; const query=String(app?.els?.libraryTrashSearch?.value||'').trim(); const sort=String(app?.els?.libraryTrashSort?.value||'deleted_desc');
  const offset=append?Math.max(0,Number(app.state.libraryTrashNextOffset)||0):0;
  setTrashStatus(app,append?'이전 삭제 항목을 더 불러오는 중…':'휴지통을 불러오는 중…'); if(!append)setTrashSummary(app,'');
  const response=await app.api.trashItems({query,sort,offset,limit:TRASH_PAGE_SIZE},{noRedirect:true}); if(generation!==trashRefreshGeneration)return [];
  const page=Array.isArray(response?.items)?response.items:[]; const previous=append&&Array.isArray(app.state.libraryTrashItems)?app.state.libraryTrashItems:[];
  const items=[...previous,...page];
  const selectionWasAll = app.state.libraryTrashAllSelected === true && app.state.libraryTrashAllSelectionSignature === trashSelectionSignature(app);
  const previousRevision = String(app.state.libraryTrashAllSelectionRevision || '');
  const responseRevision = String(response?.revision || '');
  app.state.libraryTrashItems=items; app.state.libraryTrashTotal=Math.max(items.length,Number(response?.total)||0); app.state.libraryTrashNextOffset=response?.nextOffset==null?null:Math.max(0,Number(response.nextOffset)||0);
  let selectionInvalidated = false;
  if (selectionWasAll && (!responseRevision || responseRevision !== previousRevision || trashSelectedSet(app).size !== app.state.libraryTrashTotal || page.some(item => !trashSelectedSet(app).has(String(item?.id || ''))))) {
    clearTrashAllSelectionState(app,{clearSelected:true,abort:true});
    selectionInvalidated = true;
  }
  if(!isTrashAllSelectionActive(app)){const validIds=new Set(items.map(item=>String(item?.id||'')));for(const id of [...trashSelectedSet(app)])if(!validIds.has(id))trashSelectedSet(app).delete(id);}
  renderTrashItems(app,items); setTrashStatus(app,selectionInvalidated?'휴지통 내용이 변경되어 전체 선택을 해제했습니다. 다시 선택해 주세요.':(items.length?`복원할 항목을 선택하세요. ${items.length.toLocaleString(getUiLocale())} / ${app.state.libraryTrashTotal.toLocaleString(getUiLocale())} 표시`:(query?'검색 결과가 없습니다.':'휴지통이 비어 있습니다.')));
  renderTrashSummary(app,items,null,app.state.libraryTrashTotal); if(app?.els?.libraryTrashLoadMore){app.els.libraryTrashLoadMore.hidden=app.state.libraryTrashNextOffset==null; app.els.libraryTrashLoadMore.textContent=`이전 삭제 항목 더 보기${app.state.libraryTrashNextOffset!=null?` · ${Math.max(0,app.state.libraryTrashTotal-items.length).toLocaleString(getUiLocale())}개 남음`:''}`;}
  void refreshLibraryTrashUsage(app,page.length?page:items.slice(-TRASH_PAGE_SIZE),generation); return items;
}

export async function openLibraryTrash(app) {
  if (!hasLibraryTrashPermission(app?.state?.userAccessSnapshot)) return;
  const overlay = app?.els?.libraryTrashOverlay;
  if (!overlay) return;
  const returnFocus = document.activeElement;
  overlay.hidden = false;
  overlay.setAttribute('aria-hidden', 'false');
  app.state.libraryTrashDeactivateFocus?.();
  app.state.libraryTrashDeactivateFocus = activateModalFocus({
    overlay, dialog:app.els.libraryTrashDialog, initialFocus:app.els.libraryTrashClose, returnFocus,
    onRequestClose:() => closeLibraryTrash(app), accessibleName:'휴지통'
  });
  app.state.libraryTrashItems = []; app.state.libraryTrashTotal = 0; app.state.libraryTrashNextOffset = 0; clearTrashAllSelectionState(app,{clearSelected:true,abort:true});
  try { await refreshLibraryTrash(app); }
  catch (error) {
    renderTrashItems(app, []);
    setTrashSummary(app, '');
    setTrashStatus(app, error?.message || '휴지통을 불러오지 못했습니다.');
  }
}

function restoreConflictMessage(error, fallbackPath = '') {
  const data = error?.data || {};
  const pathValue = String(data.conflictRelativePath || fallbackPath || '').replace(/^원래 위치:\s*/u, '').trim();
  if (error?.code === 'LIBRARY_TRASH_RESTORE_PARENT_CONFLICT' || data.conflictAt === 'parent') {
    return `원래 위치${pathValue ? ` “${pathValue}”` : ''}로 가는 상위 경로 중 폴더가 아닌 항목이 있어 복원하지 않았습니다.`;
  }
  const kindLabel = data.conflictKind === 'directory' ? '폴더'
    : data.conflictKind === 'file' ? '파일'
      : data.conflictKind === 'symlink' ? '심볼릭 링크'
        : '항목';
  return `원래 위치${pathValue ? ` “${pathValue}”` : ''}에 ${kindLabel}이 이미 있어 복원하지 않았습니다.`;
}

async function restoreTrashItem(app, trashId, { confirm = true, refresh = true } = {}) {
  if(!trashId)return {ok:false}; const item=(app.state.libraryTrashItems||[]).find(candidate=>String(candidate?.id||'')===String(trashId))||null; const originalPath=String(item?.originalRelativePath||'');
  if(confirm && !await showConfirmDialog({title:'휴지통 복원',message:`이 항목을 정확한 원래 위치로 복원합니다.\n원래 위치: ${originalPath||'-'}\n\n원래 경로에 다른 파일이 있으면 덮어쓰지 않고 복원을 중단합니다.`,confirmLabel:'원래 위치로 복원'}))return {ok:false,cancelled:true};
  const scrollAnchor=app.library?.captureScrollAnchor?.()||null; setTrashStatus(app,'복원 중…');
  try { const result=await app.api.restoreTrashItem(trashId); trashSelectedSet(app).delete(String(trashId)); if(refresh){toast(app,'success','휴지통 복원',`${result?.originalRelativePath||'원래 위치'}로 복원했습니다.`); await refreshLibraryTrash(app); await app.library?.load?.({source:'trash-restored', preserveScroll:true, preserveLoadedWindow:true, resetScroll:false, scrollAnchor});} return {ok:true,result}; }
  catch(error){ if(error?.code==='LIBRARY_TRASH_RESTORE_CONFLICT'||error?.code==='LIBRARY_TRASH_RESTORE_PARENT_CONFLICT'){const message=restoreConflictMessage(error,originalPath); if(refresh){setTrashStatus(app,message+' 기존 항목을 정리한 뒤 다시 시도하세요.');toast(app,'warn','복원 충돌',message);} return {ok:false,error,message};} if(refresh){setTrashStatus(app,error?.message||'복원하지 못했습니다.');toast(app,'error','휴지통 복원 실패',error?.message||String(error));} return {ok:false,error}; }
}

async function restoreSelectedTrashItems(app) {
  if(app.state.userAccessSnapshot?.featurePermissions?.trashRestore===false)return;
  const ids=[...trashSelectedSet(app)]; if(!ids.length)return;
  clearTrashAllSelectionState(app,{abort:true});
  if(!await showConfirmDialog({title:'선택 항목 일괄 복원',message:`선택한 ${ids.length.toLocaleString(getUiLocale())}개 항목을 각각의 원래 위치로 복원할까요?\n충돌 항목은 덮어쓰지 않고 실패로 남깁니다.`,confirmLabel:'선택 복원'}))return;
  const button=app?.els?.libraryTrashRestoreSelected; if(button)button.disabled=true;
  const scrollAnchor=app.library?.captureScrollAnchor?.()||null;
  let successCount=0; let failureCount=0; let requestError=null; const failures=[];
  try{
    for(let offset=0;offset<ids.length;offset+=TRASH_RESTORE_BATCH_SIZE){
      const chunk=ids.slice(offset,offset+TRASH_RESTORE_BATCH_SIZE);
      setTrashStatus(app,`선택 항목을 복원 중… ${Math.min(offset+chunk.length,ids.length).toLocaleString(getUiLocale())} / ${ids.length.toLocaleString(getUiLocale())}`);
      try{
        const response=await app.api.restoreTrashItems(chunk);
        const results=Array.isArray(response?.results)?response.results:[];
        for(const result of results){
          const id=String(result?.trashId||'');
          if(result?.ok){successCount+=1;trashSelectedSet(app).delete(id);}
          else {failureCount+=1;failures.push({id,message:String(result?.message||result?.error||'복원 실패')});}
        }
        if(results.length<chunk.length){const missing=chunk.length-results.length;failureCount+=missing;failures.push({id:'',message:`응답 누락 ${missing}개`});}
      }catch(error){requestError=error;failureCount+=ids.length-offset;break;}
    }
    await refreshLibraryTrash(app);
    await app.library?.load?.({source:'trash-bulk-restored', preserveScroll:true, preserveLoadedWindow:true, resetScroll:false, scrollAnchor});
    toast(app,failureCount?'warn':'success','휴지통 일괄 복원',`복원 ${successCount.toLocaleString(getUiLocale())}개${failureCount?` · 실패/미처리 ${failureCount.toLocaleString(getUiLocale())}개`:''}`);
    setTrashStatus(app,requestError?(requestError?.message||'일괄 복원을 완료하지 못했습니다.'):(failureCount?`일부 항목을 복원하지 못했습니다: ${failures.slice(0,3).map(item=>item.message).join(' / ')}`:'선택 항목을 복원했습니다.'));
  }finally{
    syncTrashSelectionUi(app);
  }
}

async function permanentlyDeleteTrashItem(app, trashId, { confirm = true, refresh = true } = {}) {
  if(!trashId||!hasTrashPermanentDeletePermission(app?.state?.userAccessSnapshot))return {ok:false,forbidden:true};
  const item=(app.state.libraryTrashItems||[]).find(candidate=>String(candidate?.id||'')===String(trashId))||null;
  const label=String(item?.title||item?.originalRelativePath||'이 항목');
  const originalPath=String(item?.originalRelativePath||'');
  if(confirm && !await showConfirmDialog({title:'휴지통에서 영구 삭제',message:`“${label}”을(를) 파일시스템에서 영구 삭제합니다.\n원래 위치: ${originalPath||'-'}\n\n이 작업은 복원할 수 없습니다.`,confirmLabel:'영구 삭제'}))return {ok:false,cancelled:true};
  setTrashStatus(app,'영구 삭제 중…');
  try{
    const result=await app.api.permanentlyDeleteTrashItem(trashId);
    trashSelectedSet(app).delete(String(trashId));
    if(refresh){toast(app,'success','영구 삭제','휴지통 항목을 영구 삭제했습니다.');await refreshLibraryTrash(app);}
    return {ok:true,result};
  }catch(error){if(refresh){setTrashStatus(app,error?.message||'영구 삭제하지 못했습니다.');toast(app,'error','영구 삭제 실패',error?.message||String(error));}return {ok:false,error};}
}

async function permanentlyDeleteSelectedTrashItems(app) {
  if(!hasTrashPermanentDeletePermission(app?.state?.userAccessSnapshot))return;
  const ids=[...trashSelectedSet(app)]; if(!ids.length)return;
  if(!await showConfirmDialog({title:'선택 항목 영구 삭제',message:`선택한 ${ids.length.toLocaleString(getUiLocale())}개 항목을 파일시스템에서 영구 삭제합니다.\n\n삭제된 항목은 복원할 수 없습니다.`,confirmLabel:'선택 영구 삭제'}))return;
  clearTrashAllSelectionState(app,{abort:true});
  const button=app?.els?.libraryTrashPermanentDeleteSelected; if(button)button.disabled=true;
  let successCount=0; let failureCount=0; let requestError=null;
  try{
    for(let offset=0;offset<ids.length;offset+=TRASH_PERMANENT_DELETE_BATCH_SIZE){
      const chunk=ids.slice(offset,offset+TRASH_PERMANENT_DELETE_BATCH_SIZE);
      setTrashStatus(app,`선택 항목을 영구 삭제 중… ${Math.min(offset+chunk.length,ids.length).toLocaleString(getUiLocale())} / ${ids.length.toLocaleString(getUiLocale())}`);
      try{
        const response=await app.api.permanentlyDeleteTrashItems(chunk);
        const results=Array.isArray(response?.results)?response.results:[];
        const okIds=new Set(results.filter(item=>item?.ok).map(item=>String(item.trashId||'')));
        okIds.forEach(id=>trashSelectedSet(app).delete(id));
        successCount+=Math.max(okIds.size,Math.max(0,Number(response?.successCount)||0));
        failureCount+=Math.max(0,Number(response?.failureCount)||0);
        if(results.length<chunk.length)failureCount+=chunk.length-results.length;
      }catch(error){requestError=error;failureCount+=ids.length-offset;break;}
    }
    await refreshLibraryTrash(app);
    toast(app,failureCount?'warn':'success','휴지통 영구 삭제',`영구 삭제 ${successCount.toLocaleString(getUiLocale())}개${failureCount?` · 실패/미처리 ${failureCount.toLocaleString(getUiLocale())}개`:''}`);
    setTrashStatus(app,requestError?(requestError?.message||'일괄 영구 삭제를 완료하지 못했습니다.'):(failureCount?'일부 항목을 영구 삭제하지 못했습니다. 권한과 저장소 상태를 확인하세요.':'선택 항목을 영구 삭제했습니다.'));
  }finally{syncTrashSelectionUi(app);}
}

export function installLibraryTrashRuntime(app, on) {
  syncLibraryTrashAccessUi(app); let searchTimer=0;
  on(app?.els?.libraryPersonalTrashBtn,'click',async()=>{const runtime=await import('./library-personal-trash.mjs');await runtime.openPersonalTrash(app);});
  const resetSelectionForCriteria=()=>{clearTrashAllSelectionState(app,{clearSelected:true,abort:true});syncTrashSelectionUi(app);};
  on(app?.els?.libraryTrashBtn,'click',()=>openLibraryTrash(app)); on(app?.els?.libraryTrashClose,'click',()=>closeLibraryTrash(app)); on(app?.els?.libraryTrashDone,'click',()=>closeLibraryTrash(app)); on(app?.els?.libraryTrashRefresh,'click',()=>{resetSelectionForCriteria();void refreshLibraryTrash(app);});
  on(app?.els?.libraryTrashLoadMore,'click',()=>refreshLibraryTrash(app,{append:true}));
  on(app?.els?.libraryTrashSearch,'input',()=>{window.clearTimeout(searchTimer);searchTimer=window.setTimeout(()=>{resetSelectionForCriteria();void refreshLibraryTrash(app);},260);}); on(app?.els?.libraryTrashSort,'change',()=>{resetSelectionForCriteria();void refreshLibraryTrash(app);});
  on(app?.els?.libraryTrashSelectPage,'click',()=>{clearTrashAllSelectionState(app,{abort:true});const set=trashSelectedSet(app),items=app.state.libraryTrashItems||[];const all=!!items.length&&items.every(item=>set.has(String(item.id||'')));items.forEach(item=>{const id=String(item.id||'');if(all)set.delete(id);else set.add(id);});renderTrashItems(app,items);});
  on(app?.els?.libraryTrashSelectAll,'click',()=>{void toggleSelectAllTrashItems(app);});
  on(app?.els?.libraryTrashRestoreSelected,'click',()=>{void restoreSelectedTrashItems(app);});
  on(app?.els?.libraryTrashPermanentDeleteSelected,'click',()=>{void permanentlyDeleteSelectedTrashItems(app);});
  on(app?.els?.libraryTrashOverlay,'click',event=>{if(event.target===app.els.libraryTrashOverlay)closeLibraryTrash(app);});
  on(app?.els?.libraryTrashList,'change',event=>{const input=event.target?.closest?.('.library-trash-select[data-trash-id]');if(!input)return;clearTrashAllSelectionState(app,{abort:true});const set=trashSelectedSet(app),id=String(input.dataset.trashId||'');if(input.checked)set.add(id);else set.delete(id);const row=input.closest?.('.library-trash-item[data-trash-id]');if(row)row.classList.toggle('is-selected',input.checked);syncTrashSelectionUi(app);});
  on(app?.els?.libraryTrashList,'click',event=>{const permanentButton=event.target?.closest?.('.library-trash-permanent-delete[data-trash-id]');if(permanentButton)return permanentlyDeleteTrashItem(app,permanentButton.dataset.trashId||'');const button=event.target?.closest?.('.library-trash-restore[data-trash-id]');if(button)return restoreTrashItem(app,button.dataset.trashId||'');});
  on(document,'txt-reader:user-access-updated',()=>syncLibraryTrashAccessUi(app));
}
