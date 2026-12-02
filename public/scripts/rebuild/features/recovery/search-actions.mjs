import { toast } from '../ui.mjs';
import { getNetworkProfile } from '../reader/offline-status.mjs';
import { getReaderCacheContextSignature } from '../reader/cache-store.mjs';
import { prepareOfflineChunks } from '../reader/dom-actions.mjs';
import { buildCoverageRows } from './search-diagnostics.mjs';
import { createRecoveryCoverageModalShell, renderRecoveryCoverageRows } from './search-coverage-modal-renderers.mjs';
import { markRecoverySubModalLayer } from './modal-layer.mjs';
import { deleteRecoveryCacheChunks } from './cache-actions.mjs';
import { getRecoveryCoverageRenderState, getSelectedRecoveryCoverageChunks, selectRecoveryCoveragePreset } from './search-coverage-modal-actions.mjs';

export const RECOVERY_SEARCH_ACTIONS_REFACTOR_PASS = 'v175-recovery-search-actions-pass';

export function openRecoveryCoverageModal(app, coverage, options = {}) {
  const refreshRecovery = options.refreshRecovery || noopAsync;
  if (!app.state.current) return toast(app, 'info', '후보 목록', '먼저 작품을 열어주세요.');
  const current = app.state.current;
  const signature = getReaderCacheContextSignature(app,current);
  const rows = buildCoverageRows(coverage);
  if (!rows.length) return toast(app, 'info', '후보 목록', '표시할 chunk 상태가 없습니다.');
  let filter = 'missing';
  let visibleLimit = 300;
  const selected = new Set();
  const lifetime = new AbortController();
  let renderState;
  let deleting = false;
  const close = () => {
    lifetime.abort();
    overlay.remove();
  };
  const { overlay, modal, filterBtns, list, count, moreBtn, saveBtn, deleteBtn, selectMissingBtn, selectCachedBtn, clearSelectionBtn } = createRecoveryCoverageModalShell(rows, coverage, { onClose: close });
  markRecoverySubModalLayer(overlay, modal, 'search-coverage');
  filterBtns.forEach(btn => btn.addEventListener('click', () => { filter = btn.dataset.filter || 'missing'; visibleLimit = 300; render(); }));
  overlay.addEventListener('click', ev => { if (ev.target === overlay) close(); });
  selectMissingBtn.addEventListener('click', () => { selectRecoveryCoveragePreset(rows, selected, 'missing'); syncSelection(); });
  selectCachedBtn.addEventListener('click', () => { selectRecoveryCoveragePreset(rows, selected, 'cached'); syncSelection(); });
  clearSelectionBtn.addEventListener('click', () => { selected.clear(); syncSelection(); });
  moreBtn.addEventListener('click', () => { visibleLimit += 300; render(); });
  saveBtn.addEventListener('click', () => {
    if (deleting || !isCurrent()) return;
    const chunks = getSelectedRecoveryCoverageChunks(rows, selected, 'missing');
    if (!chunks.length) return toast(app, 'info', '선택 저장', '선택된 저장 후보 chunk가 없습니다.');
    if (getNetworkProfile().online === false) return toast(app, 'info', '선택 저장', '오프라인 상태에서는 누락 chunk를 새로 저장할 수 없습니다.');
    close();
    app.closeLayer?.('recoveryCenterOverlay', 'recoveryCenterModal');
    prepareOfflineChunks(app, chunks, { label:'선택 후보', confirmLarge:true });
  });
  deleteBtn.addEventListener('click', async () => {
    if (deleting || !isCurrent()) return;
    const chunks = getSelectedRecoveryCoverageChunks(rows, selected, 'cached');
    if (!chunks.length) return toast(app, 'info', '선택 캐시 삭제', '선택된 캐시/표시중 chunk가 없습니다.');
    deleting = true;
    try {
      const result = await deleteRecoveryCacheChunks(app, chunks, { label:'선택 chunk 캐시', refreshRecovery, signal:lifetime.signal });
      if (result?.available) close();
    } finally {
      deleting = false;
    }
  });
  document.body.append(overlay);
  render();

  function isCurrent() {
    if (app.state.current===current && getReaderCacheContextSignature(app,current)===signature) return true;
    close();
    toast(app, 'info', '후보 목록', '읽기 대상이나 계정이 변경되었습니다. 후보 목록을 다시 열어 주세요.');
    return false;
  }

  function updateSelection() {
    let missing = false, cached = false;
    for (const chunk of selected) {
      if (rows[chunk-1].type==='missing') missing = true;
      else cached = true;
    }
    count.textContent = '표시 ' + renderState.visible.length + '/' + renderState.filteredCount + ' · 선택 ' + selected.size + ' · 전체 ' + rows.length;
    saveBtn.disabled = !missing || getNetworkProfile().online===false;
    deleteBtn.disabled = !cached;
  }

  function syncSelection() {
    renderState.visible.forEach((row,index) => {
      const checkbox = list.children[index].firstElementChild;
      const checked = selected.has(row.chunk);
      if (checkbox.checked!==checked) checkbox.checked = checked;
    });
    updateSelection();
  }

  function render() {
    filterBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.filter === filter));
    renderState = getRecoveryCoverageRenderState(rows, { filter, visibleLimit });
    moreBtn.hidden = !renderState.hasMore;
    list.replaceChildren(...renderRecoveryCoverageRows(renderState.visible, selected, (chunk, checked) => {
      if (checked) selected.add(chunk);
      else selected.delete(chunk);
      updateSelection();
    }));
    updateSelection();
  }
}

async function noopAsync() {}
