import { clearLibraryBulkSelectionState } from './library-bulk-selection.mjs';
import { createEl } from '../core/utils.mjs';
import { putSharedPatch } from './sync/shared-state-write.mjs';
import { normalizeSharedSearchHistory, SEARCH_HISTORY_MAX_CHARS, SEARCH_HISTORY_MAX_ITEMS } from './sync/shared-content-sync-pending.mjs';

export const LIBRARY_SEARCH_HISTORY_PASS = 'v776-library-search-history-controls-pass';
const VISIBLE_PREF_EVENT = 'txt-reader:library-search-history-visibility';

function normalizedHistory(app) {
  const source = Array.isArray(app?.state?.shared?.searchHistory) ? app.state.shared.searchHistory : [];
  return normalizeSharedSearchHistory(source);
}

function normalizeHistoryQuery(value) {
  return String(value ?? '').trim().slice(0, SEARCH_HISTORY_MAX_CHARS);
}

function historyVisible(app) {
  return !app?.state?.libraryLocalOpen && app?.state?.prefs?.librarySearchHistoryVisible !== false;
}

async function persistHistory(app, history) {
  const next = normalizeSharedSearchHistory(history).slice(0, SEARCH_HISTORY_MAX_ITEMS);
  const current = normalizedHistory(app);
  if (current.length === next.length && current.every((value, index) => value === next[index])) return;
  app.state.shared = { ...(app.state.shared || {}), searchHistory:next };
  try { await putSharedPatch(app, { searchHistory:next }); } catch {}
}

export function installLibrarySearchHistory(app, on, { renderFilteredLibrary } = {}) {
  const input = app?.els?.search;
  const box = app?.els?.searchHistoryBox || document.getElementById('search-history-box');
  if (!input || !box) return;
  box.dataset.librarySearchHistoryPass = LIBRARY_SEARCH_HISTORY_PASS;
  let suppressFocusRender = false;
  let composing = false;

  const close = () => {
    box.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  };

  const focusInputWithoutOpening = () => {
    suppressFocusRender = true;
    try { input.focus({ preventScroll:true }); } finally { suppressFocusRender = false; }
  };

  const applyQuery = value => {
    if (app.state.libraryBulkSelectionBusy && app.state.libraryBulkSelectionMode) return;
    const query = String(value || '').trim();
    const changed = query !== String(app.state.libraryFilter || '');
    if (changed && app.state.libraryBulkSelectionMode) clearLibraryBulkSelectionState(app, { reason:'search-filter-change' });
    input.value = query;
    app.state.libraryFilter = query;
    focusInputWithoutOpening();
    close();
    if (changed && typeof renderFilteredLibrary === 'function') renderFilteredLibrary();
    renderFilteredLibrary?.flush?.();
  };

  const render = () => {
    if (!historyVisible(app)) { close(); return false; }
    const history = normalizedHistory(app);
    box.replaceChildren();
    if (!history.length) { close(); return false; }
    const list = createEl('div', { class:'search-history-list', role:'list', 'aria-label':'최근 검색' });
    history.slice(0, 12).forEach(value => list.append(createEl('div', { class:'search-history-item', role:'listitem' }, [
      createEl('button', { class:'search-history-chip', type:'button', text:value, dataset:{ searchHistoryValue:value } }),
      createEl('button', { class:'search-history-delete', type:'button', text:'×', title:`${value} 기록 삭제`, 'aria-label':`${value} 검색 기록 삭제`, dataset:{ searchHistoryDelete:value } })
    ])));
    box.append(createEl('div', { class:'search-history-head' }, [
      createEl('strong', { text:'최근 검색' }),
      createEl('button', { class:'search-history-clear', type:'button', text:'전체 삭제', dataset:{ searchHistoryClear:'1' } })
    ]), list);
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    return true;
  };

  const record = () => {
    const query = normalizeHistoryQuery(input.value);
    if (!query) return;
    const history = normalizeSharedSearchHistory([query, ...normalizedHistory(app).filter(item => item !== query)]);
    void persistHistory(app, history);
  };

  on(input, 'focus', () => { if (!suppressFocusRender) render(); });
  // Keyboard/gamepad navigation does not produce an outside pointerdown.
  // Treat the field and its history as one focus region so history buttons
  // remain usable, but leaving the region closes the popup immediately.
  const containsFocus = node => node === input || !!(node && box.contains(node));
  const focusLeft = event => {
    if (box.hidden || containsFocus(event.relatedTarget)) return;
    if (event.relatedTarget) { close(); return; }
    // DOM replacement (for example deleting a history row) can briefly clear
    // focus. Let the existing handler restore focus before deciding to close.
    queueMicrotask(() => { if (!containsFocus(document.activeElement)) close(); });
  };
  on(input, 'focusout', focusLeft);
  on(box, 'focusout', focusLeft);
  // Outside pointerdown can close the popup without blurring the search field.
  // A second tap therefore must not rely on a new focus event to reopen it.
  on(input, 'click', () => { if (box.hidden) render(); });
  on(input, 'compositionstart', () => { composing = true; });
  on(input, 'compositionend', () => { composing = false; });
  on(input, 'keydown', event => {
    if (app.state.libraryLocalOpen || composing || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') { record(); close(); return; }
    if (event.key === 'Escape') { close(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (box.hidden) render();
      if (!box.hidden) {
        const chips = Array.from(box.querySelectorAll('.search-history-chip'));
        const target = event.key === 'ArrowUp' ? chips.at(-1) : chips[0];
        if (target) { event.preventDefault(); target.focus(); }
      }
    }
  });

  on(box, 'click', event => {
    const remove = event.target?.closest?.('[data-search-history-delete]');
    if (remove) {
      const value = normalizeHistoryQuery(remove.dataset.searchHistoryDelete);
      const deleteButtons = Array.from(box.querySelectorAll('.search-history-delete'));
      const deleteIndex = Math.max(0, deleteButtons.indexOf(remove));
      const restoreDeleteFocus = document.activeElement === remove;
      const next = normalizedHistory(app).filter(item => item !== value);
      void persistHistory(app, next);
      if (next.length) {
        render();
        if (restoreDeleteFocus) {
          const remaining = Array.from(box.querySelectorAll('.search-history-delete'));
          const target = remaining[Math.min(deleteIndex, remaining.length - 1)] || box.querySelector('.search-history-chip');
          target?.focus?.({ preventScroll:true });
        }
      } else { focusInputWithoutOpening(); close(); }
      return;
    }
    const chip = event.target?.closest?.('[data-search-history-value]');
    if (chip) { applyQuery(chip.dataset.searchHistoryValue); return; }
    if (event.target?.closest?.('[data-search-history-clear]')) {
      void persistHistory(app, []);
      focusInputWithoutOpening();
      close();
    }
  });

  on(box, 'keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      focusInputWithoutOpening();
      close();
      return;
    }
    const chips = Array.from(box.querySelectorAll('.search-history-chip'));
    const index = chips.indexOf(document.activeElement);
    if (index < 0) return;
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      chips[event.key === 'Home' ? 0 : chips.length - 1]?.focus();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      chips[(index + (event.key === 'ArrowDown' ? 1 : -1) + chips.length) % chips.length]?.focus();
    }
  });

  on(document, 'pointerdown', event => {
    if (!box.contains(event.target) && event.target !== input) close();
  }, true);

  on(document, VISIBLE_PREF_EVENT, event => {
    const visible = event?.detail?.visible !== false;
    if (!visible) { close(); return; }
    if (document.activeElement === input && box.hidden) render();
  });
}
