import { getScopedStorageKey, loadLocal, saveLocal } from '../core/storage.mjs';
import { createEl } from '../core/utils.mjs';
import { normalizeLibraryShelfFilters, persistLibraryUi } from '../state/app-state.mjs';
import { clearLibraryBulkSelectionState } from './library-bulk-selection.mjs';
import { libraryShelfFilterSignature } from './library-shelf-filters.mjs';
import { showConfirmDialog } from './ui/dialog-prompts.mjs';
import { activateModalFocus } from './ui/modal-focus-manager.mjs';
import { setSiteLanguageText } from './settings/site-language-runtime.mjs';

const STORAGE_KEY = 'librarySmartShelves';
const MAX_SHELVES = 20;
const MAX_PINS = 3;
const normalizeName = value => String(value ?? '').trim().normalize('NFC').slice(0, 40);

function conditions({ scope, query, filters, sort }) {
  return {
    scope: ['all', 'favorites', 'recent'].includes(scope) ? scope : 'all',
    query: String(query ?? '').trim(),
    filters: normalizeLibraryShelfFilters(filters),
    sort: ['title', 'recent', 'random'].includes(sort) ? sort : 'title'
  };
}

function readShelves() {
  const saved = loadLocal(STORAGE_KEY, []);
  if (!Array.isArray(saved)) return [];
  let pins = 0;
  const ids = new Set();
  const shelves = [];
  for (const item of saved.slice(0, MAX_SHELVES)) {
    const name = normalizeName(item?.name);
    if (!name || typeof item.id !== 'string' || !/^[a-f0-9]{32}$/.test(item.id) || ids.has(item.id)) continue;
    ids.add(item.id);
    const pinned = item.pinned === true && pins < MAX_PINS;
    if (pinned) pins++;
    shelves.push({ id:item.id, name, pinned, ...conditions(item) });
  }
  return shelves;
}

// Both lists place saved shelves after their existing controls.
function syncShelfNodes(host, nodes, items, create, update) {
  const ids = new Set(items.map(item => item.id));
  for (const [id, node] of nodes) {
    if (ids.has(id)) continue;
    node.remove();
    nodes.delete(id);
  }
  let next = null;
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index];
    let node = nodes.get(item.id);
    if (node) update(node, item);
    else {
      node = create(item);
      nodes.set(item.id, node);
    }
    if (node.parentElement !== host || node.nextElementSibling !== next) host.insertBefore(node, next);
    next = node;
  }
}

export function installLibrarySmartShelves(app, on, { loadShelfPage, syncChrome }) {
  const trigger = document.getElementById('library-smart-shelves');
  const tabs = app.els.libraryScopeTabs;
  if (!trigger || !tabs) return null;
  const state = app.state;
  const current = () => conditions({ scope:state.libraryShelfScope, query:state.libraryFilter,
    filters:state.libraryShelfFilters, sort:state.libraryShelfSort });
  const pins = new Map();
  let shelves = readShelves(), activeId = '', modal = null;

  function sync() {
    const selected = activeId && !state.libraryLocalOpen && shelves.find(item => item.id === activeId);
    if (selected) {
      const view = current();
      if (view.scope !== selected.scope || view.query !== selected.query || view.sort !== selected.sort
        || libraryShelfFilterSignature(view.filters) !== libraryShelfFilterSignature(selected.filters)) activeId = '';
    }
    const activePin = selected?.id === activeId ? pins.get(activeId) : null;
    const localOpen = !!state.libraryLocalOpen;
    const scope = ['favorites', 'recent'].includes(state.libraryShelfScope) ? state.libraryShelfScope : 'all';
    for (const button of tabs.children) {
      const pin = !!button.dataset.smartShelfId;
      if (!pin && !button.dataset.libraryScope) continue;
      const active = activePin ? button === activePin : button.dataset.libraryScope === (localOpen ? 'local' : scope);
      if (pin && button.hidden !== localOpen) button.hidden = localOpen;
      button.classList.toggle('active', active);
      if (button.getAttribute('aria-selected') !== String(active)) button.setAttribute('aria-selected', String(active));
      const tabIndex = active ? 0 : -1;
      if (button.tabIndex !== tabIndex) button.tabIndex = tabIndex;
    }
  }

  function renderPins() {
    const focusedId = document.activeElement?.dataset.smartShelfId;
    syncShelfNodes(tabs, pins, shelves.filter(row => row.pinned),
      item => createEl('button', {
        class:'library-scope-tab library-smart-shelf-tab', type:'button', role:'tab', title:item.name,
        'aria-controls':'novel-list', tabindex:'-1', dataset:{ smartShelfId:item.id, userContent:'' }
      }, [createEl('span', { text:item.name })]), (button, item) => {
        if (button.title !== item.name) button.title = item.name;
        if (button.firstElementChild.textContent !== item.name) button.firstElementChild.textContent = item.name;
      });
    const focused = pins.get(focusedId);
    if (focused && document.activeElement !== focused) focused.focus({ preventScroll:true });
    sync();
  }

  function close() {
    if (!modal) return;
    const { overlay, deactivate } = modal;
    modal = null;
    deactivate();
    overlay.remove();
  }

  function openShelf(id) {
    const item = shelves.find(row => row.id === id);
    if (!item || state.libraryViewMode !== 'shelf' || state.libraryLocalOpen || state.libraryBulkSelectionBusy) return;
    close();
    app.library?.cancelPendingRender?.();
    clearLibraryBulkSelectionState(app, { reason:'smart-shelf-change' });
    state.libraryNavigationPersistedUi = null;
    const view = conditions(item);
    state.libraryShelfScope = view.scope;
    state.libraryFilter = view.query;
    state.libraryShelfFilters = view.filters;
    state.libraryShelfSort = view.sort;
    if (app.els.search) app.els.search.value = view.query;
    activeId = id;
    persistLibraryUi(state);
    syncChrome(app);
    return loadShelfPage?.(app, { reset:true, reuseCurrent:true, source:'smart-shelf' });
  }

  function openDialog() {
    if (modal || state.libraryLocalOpen || state.libraryViewMode !== 'shelf') return;
    if (app.els.libraryDisplayPopover?.open) app.els.libraryDisplayPopover.open = false;
    state.libraryDisplayMobileSheetDeactivate?.();
    state.libraryDisplayMobileSheetDeactivate = null;
    const title = createEl('h2', { id:'library-smart-shelves-title', class:'ui-dialog-title', text:'스마트 서재' });
    const name = createEl('input', { class:'ui-dialog-input', type:'text', maxlength:'40', autocomplete:'off',
      'aria-label':'스마트 서재 이름', placeholder:'스마트 서재 이름' });
    const action = (text, attrs = {}) => createEl('button', { type:'button', class:'ui-dialog-btn secondary', text, ...attrs });
    const save = action('현재 조건 저장', { type:'submit' });
    const form = createEl('form', { class:'library-smart-shelf-form' }, [name, save]);
    const empty = createEl('p', { text:'저장된 스마트 서재가 없습니다.' });
    const rows = createEl('div', { class:'library-smart-shelf-list' }, [empty]);
    const shelfRows = new Map();
    const message = createEl('p', { role:'status', class:'library-smart-shelf-message' });
    const done = action('닫기', { onclick:close });
    const dialog = createEl('div', { class:'ui-dialog-panel library-smart-shelf-dialog', 'aria-labelledby':title.id }, [
      title, createEl('div', { class:'ui-dialog-content' }, [
        createEl('p', { class:'ui-dialog-message', text:'현재 검색·필터·정렬을 이 기기에 저장합니다.' }),
        form, message, rows
      ]), createEl('div', { class:'ui-dialog-actions' }, [done])
    ]);
    const overlay = createEl('div', { class:'ui-dialog-overlay open' }, [dialog]);

    function write(next) {
      if (!saveLocal(STORAGE_KEY, next)) {
        message.textContent = '저장할 수 없습니다.';
        return false;
      }
      shelves = next;
      renderPins();
      renderRows();
      return true;
    }

    function createShelfRow(item) {
      const id = item.id;
      const labelId = 'smart-shelf-name-' + id;
      const open = action(item.name, { id:labelId, class:'ui-dialog-btn secondary library-smart-shelf-name', 'data-user-content':'',
        onclick:() => Promise.resolve(openShelf(id)).catch(() => {}) });
      const pin = action(item.pinned ? '고정 해제' : '고정', { 'aria-describedby':labelId, 'aria-pressed':String(item.pinned), onclick:() => {
        const latest = readShelves();
        const target = latest.find(row => row.id === id);
        if (!target) return;
        if (!target.pinned && latest.filter(row => row.pinned).length >= MAX_PINS) {
          message.textContent = '스마트 서재는 세 개까지 고정할 수 있습니다.';
          return;
        }
        if (write(latest.map(row => row.id === id ? { ...row, pinned:!target.pinned } : row))) {
          if (document.activeElement !== pin) pin.focus({ preventScroll:true });
          message.textContent = '';
        }
      } });
      const remove = action('삭제', { 'aria-describedby':labelId, onclick:async () => {
        if (!await showConfirmDialog({ title:'스마트 서재 삭제', message:'선택한 스마트 서재를 삭제할까요?', confirmLabel:'삭제', danger:true, returnFocus:remove })) return;
        if (modal?.overlay !== overlay) return;
        if (write(readShelves().filter(row => row.id !== id))) name.focus();
      } });
      const actions = createEl('div', { class:'library-smart-shelf-row-actions' }, [pin, remove]);
      return createEl('div', { class:'library-smart-shelf-row', dataset:{ smartRowId:id } }, [open, actions]);
    }

    function renderRows() {
      const focused = document.activeElement;
      const hasRows = shelves.length > 0;
      if (empty.hidden !== hasRows) empty.hidden = hasRows;
      syncShelfNodes(rows, shelfRows, shelves, createShelfRow, (row, item) => {
        const label = row.firstElementChild;
        if (label.textContent !== item.name) label.textContent = item.name;
        const pin = row.querySelector('[aria-pressed]');
        const pressed = String(item.pinned);
        if (pin.getAttribute('aria-pressed') === pressed) return;
        pin.setAttribute('aria-pressed', pressed);
        setSiteLanguageText(pin, item.pinned ? '고정 해제' : '고정');
      });
      if (!focused?.isConnected) name.focus();
      else if (rows.contains(focused) && document.activeElement !== focused) focused.focus({ preventScroll:true });
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      const label = normalizeName(name.value);
      const latest = readShelves();
      if (!label) { message.textContent = '이름을 입력해 주세요.'; name.focus(); return; }
      if (latest.some(row => row.name.toLowerCase() === label.toLowerCase())) {
        message.textContent = '같은 이름의 스마트 서재가 있습니다.';
        name.focus();
        return;
      }
      if (latest.length >= MAX_SHELVES) {
        message.textContent = '스마트 서재는 스무 개까지 저장할 수 있습니다.';
        return;
      }
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
      if (write([...latest, { id, name:label, pinned:false, ...current() }])) {
        name.value = '';
        message.textContent = '현재 조건을 저장했습니다.';
        name.focus();
      }
    });
    document.body.append(overlay);
    modal = { overlay, renderRows, deactivate:activateModalFocus({
      overlay, dialog, initialFocus:name, returnFocus:app.els.libraryDisplayTrigger, onRequestClose:close
    }) };
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    renderRows();
  }

  on(trigger, 'click', openDialog);
  on(window, 'storage', event => {
    if (event.key !== null && event.key !== getScopedStorageKey(STORAGE_KEY)) return;
    shelves = readShelves();
    renderPins();
    modal?.renderRows();
  });
  if (shelves.some(item => item.pinned)) renderPins();
  return { sync, openShelf, clearActive() {
    const hadActive = !!activeId;
    activeId = '';
    return hadActive;
  }, dispose() {
    close();
    for (const button of pins.values()) button.remove();
    pins.clear();
  } };
}
