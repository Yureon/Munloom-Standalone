import {libraryFacetContext} from './library-facet-context.mjs';
import { createEl } from '../core/utils.mjs';
import { normalizeLibraryShelfFilters } from '../state/app-state.mjs';
import { activateModalFocus } from './ui/modal-focus-manager.mjs';

// The server supplies ACL-filtered folder paths; never infer paths from a partial shelf.
export function buildLibraryFilterFolderTree(items = [], selected = []) {
  const nodes = new Map();
  const roots = [];
  for (const item of [...items, ...selected.map(value => ({ value }))]) {
    const parts = String(item?.value || '').split('/').filter(Boolean);
    let parent = null;
    for (let index = 0; index < parts.length; index++) {
      const path = parts.slice(0, index + 1).join('/');
      let node = nodes.get(path);
      if (!node) {
        node = { path, name:parts[index], children:[], count:null };
        nodes.set(path, node);
        (parent ? parent.children : roots).push(node);
      }
      if (index === parts.length - 1 && item.count != null) node.count = Math.max(0, Number(item.count) || 0);
      parent = node;
    }
  }
  const sort = rows => {
    rows.sort((a,b) => a.name.localeCompare(b.name, 'ko', { numeric:true }));
    rows.forEach(node => sort(node.children));
  };
  sort(roots);
  return roots;
}

export function chooseLibraryFilterFolders(app, filters, { toggle } = {}) {
  if (app.state.libraryFolderFilterPickerOpen) return Promise.resolve(null);
  app.state.libraryFolderFilterPickerOpen = true;
  return new Promise(resolve => {
    let draft = normalizeLibraryShelfFilters(filters);
    let items = [], cursor = '', hasMore = false, loading = false, error = '', total = 0;
    let controller = null, serial = 0, timer = 0, closed = false, visibleLimit = 200;
    const expanded = new Set();
    let query = '';
    const heading = createEl('h2', { id:'library-folder-filter-title', text:'폴더 필터' });
    const hint = createEl('p', { class:'library-filter-status', text:'화살표로 폴더를 펼치고 이름을 눌러 선택 → 제외 → 해제합니다. 상위 폴더 조건은 하위 폴더에도 적용되며 제외가 우선합니다.' });
    const search = createEl('input', { type:'search', placeholder:'폴더 경로 검색', 'aria-label':'폴더 경로 검색', maxlength:160 });
    const summary = createEl('p', { class:'library-folder-filter-summary', role:'status', 'aria-live':'polite' });
    const tree = createEl('div', { class:'library-folder-filter-tree', 'aria-label':'폴더 구조' });
    const status = createEl('p', { class:'library-filter-status', role:'status', 'aria-live':'polite' });
    const more = createEl('button', { type:'button', text:'폴더 더 보기' });
    const retry = createEl('button', { type:'button', text:'다시 시도', hidden:true });
    const clear = createEl('button', { type:'button', text:'폴더 조건 해제' });
    const cancel = createEl('button', { type:'button', text:'취소' });
    const apply = createEl('button', { type:'button', class:'primary', text:'폴더 선택 완료' });
    const footer = createEl('div', { class:'library-folder-filter-footer' }, [clear, cancel, apply]);
    const panel = createEl('section', { class:'library-folder-filter-dialog', 'aria-labelledby':heading.id }, [heading, hint, search, summary, tree, status, retry, more, footer]);
    const overlay = createEl('div', { class:'library-folder-filter-overlay' }, panel);
    document.body.append(overlay);
    let deactivate = () => {};
    const close = value => {
      if (closed) return;
      closed = true;
      serial++;
      clearTimeout(timer);
      controller?.abort();
      deactivate();
      overlay.remove();
      app.state.libraryFolderFilterPickerOpen = false;
      resolve(value);
    };
    deactivate = activateModalFocus({ overlay, dialog:panel, initialFocus:search, onRequestClose:() => close(null), accessibleName:'폴더 필터' });
    overlay.addEventListener('click', event => { if (event.target === overlay) close(null); });
    cancel.addEventListener('click', () => close(null));
    apply.addEventListener('click', () => close(draft));
    clear.addEventListener('click', () => { draft = normalizeLibraryShelfFilters({ ...draft, folderPaths:[], excludedFolderPaths:[] }); render(); });

    let visibleTotal = 0;
    const render = () => {
      const focusPath = tree.contains(document.activeElement) ? document.activeElement?.dataset?.folderPath : '';
      const focusAction = document.activeElement?.dataset?.folderAction;
      const scrollTop = tree.scrollTop;
      const included = new Set(draft.folderPaths), excluded = new Set(draft.excludedFolderPaths);
      summary.textContent = `선택 ${included.size}개 · 제외 ${excluded.size}개 · 각 24개까지 설정 가능`;
      const selected = [...included, ...excluded];
      const roots = buildLibraryFilterFolderTree(items, selected);
      const visible = [];
      const visit = (rows, depth) => rows.forEach(node => {
        visible.push({ node, depth });
        if (query || expanded.has(node.path)) visit(node.children, depth+1);
      });
      visit(roots, 0);
      visibleTotal = visible.length;
      const fragment = document.createDocumentFragment();
      for (const { node, depth } of visible.slice(0, visibleLimit)) {
        const isIncluded = included.has(node.path), isExcluded = excluded.has(node.path);
        const parentExcluded = draft.excludedFolderPaths.some(path => node.path.startsWith(`${path}/`));
        const parentIncluded = draft.folderPaths.some(path => node.path.startsWith(`${path}/`));
        const state = isExcluded ? '제외' : isIncluded ? (parentExcluded ? '선택 · 상위 제외 우선' : '선택') : parentExcluded ? '상위 폴더에서 제외' : parentIncluded ? '상위 폴더에서 선택' : '해제';
        const row = createEl('div', { class:'library-folder-filter-row' });
        row.style.paddingInlineStart = `${Math.min(depth, 12)*18}px`;
        const expander = createEl('button', { type:'button', class:'library-folder-filter-expand', text:node.children.length ? (query || expanded.has(node.path) ? '▾' : '▸') : '·', disabled:!node.children.length, 'aria-label':`${node.name} 하위 폴더`, 'aria-expanded':node.children.length ? String(!!query || expanded.has(node.path)) : undefined, dataset:{ folderPath:node.path, folderAction:'expand' } });
        expander.addEventListener('click', () => { if (expanded.has(node.path)) expanded.delete(node.path); else expanded.add(node.path); render(); });
        const button = createEl('button', { type:'button', class:`library-folder-filter-name${isIncluded ? ' active' : ''}${isExcluded ? ' excluded' : ''}`, 'aria-pressed':isExcluded ? 'mixed' : String(isIncluded), title:`${node.path} · ${state}`, dataset:{ folderPath:node.path, folderAction:'select' } }, [
          createEl('span', { text:`${isExcluded ? '−' : isIncluded ? '✓' : '▱'} ${node.name}` }),
          createEl('span', { class:'library-folder-filter-meta', text:`${state}${node.count == null ? '' : ` · ${node.count}`}` })
        ]);
        button.addEventListener('click', () => {
          if ((!isIncluded && !isExcluded && included.size >= 24) || (isIncluded && excluded.size >= 24)) { summary.textContent = '선택과 제외는 각각 24개까지 설정할 수 있습니다. 기존 조건을 해제하세요.'; return; }
          draft = toggle(draft, 'folderPaths', node.path); render();
        });
        row.append(expander, button);
        fragment.append(row);
      }
      tree.replaceChildren(fragment);
      tree.scrollTop = scrollTop;
      if (focusPath) Array.from(tree.querySelectorAll('button')).find(button => button.dataset.folderPath === focusPath && button.dataset.folderAction === focusAction)?.focus({ preventScroll:true });
      status.textContent = error ? `폴더를 불러오지 못했습니다: ${error}` : loading ? '폴더 구조를 불러오는 중…' : !items.length ? (query ? '검색 결과가 없습니다.' : '필터링할 폴더가 없습니다.') : `${items.length.toLocaleString('ko-KR')} / ${total.toLocaleString('ko-KR')}개 폴더 경로 로드됨${hasMore ? ' · 더 보기로 이어서 불러오세요.' : ''}`;
      retry.hidden = !error;
      more.hidden = !(hasMore || visibleTotal > visibleLimit);
      more.disabled = loading;
      more.textContent = visibleTotal > visibleLimit ? '폴더 구조 더 보기' : '폴더 더 불러오기';
      clear.disabled = !selected.length;
    };
    const load = async (reset = false) => {
      if (closed || (loading && !reset)) return;
      controller?.abort();
      controller = new AbortController();
      const request = ++serial;
      const requestQuery = query;
      loading = true; error = '';
      if (reset) { items = []; cursor = ''; hasMore = false; total = 0; visibleLimit = 200; }
      render();
      try {
        const payload = await app.api.novelShelfFilterFolders({ context:libraryFacetContext(app,draft),cursor, query:requestQuery, limit:500 }, { signal:controller.signal });
        if (closed || request !== serial) return;
        const merged = new Map(items.map(item => [item.value, item]));
        for (const item of payload.items || []) merged.set(item.value, item);
        items = Array.from(merged.values());
        cursor = String(payload.nextCursor || ''); hasMore = !!cursor; total = Math.max(items.length, Number(payload.total) || 0);
      } catch (err) {
        if (closed || request !== serial || err?.name === 'AbortError') return;
        error = err?.message || String(err);
      } finally {
        if (!closed && request === serial) { loading = false; render(); }
      }
    };
    search.addEventListener('input', () => {
      query = search.value.trim().slice(0,160);
      serial++; controller?.abort(); clearTimeout(timer);
      loading = true; error = ''; items = []; cursor = ''; hasMore = false; total = 0; visibleLimit = 200;
      render();
      timer = setTimeout(() => { void load(true); }, 180);
    });
    more.addEventListener('click', () => { if (visibleTotal > visibleLimit) { visibleLimit += 200; render(); } else void load(); });
    retry.addEventListener('click', () => { void load(!items.length); });
    // Keep already chosen deep paths visible on reopen.
    for (const path of [...draft.folderPaths, ...draft.excludedFolderPaths]) {
      const parts = path.split('/');
      for (let index = 1; index < parts.length; index++) expanded.add(parts.slice(0,index).join('/'));
    }
    void load(true);
  });
}
