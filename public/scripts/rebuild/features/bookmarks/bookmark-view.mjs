import {getUiLocale} from '../../core/ui-locale.mjs';
import { createEl, formatPercent } from '../../core/utils.mjs';

export const BOOKMARK_VIEW_V749_PASS = 'v749-bookmark-manager-pass';
const PAGE_SIZE = 80;

export function renderBookmarks(app, { gotoBookmark, removeBookmark, editBookmarkNote } = {}) {
  const box = app.els.bookmarkList;
  if (!box) return;
  const all = Array.isArray(app.state.bookmarks) ? app.state.bookmarks : [];
  const view = app.state.bookmarkViewState ||= { query:'', scope:'all', sort:'newest', limit:PAGE_SIZE };
  box.innerHTML = '';

  const toolbar = createEl('div', { class:'bm-toolbar', dataset:{ bookmarkManagerPass:BOOKMARK_VIEW_V749_PASS } }, [
    createEl('div', { class:'bm-count', text:`${all.length.toLocaleString(getUiLocale())} / 1,000` }),
    createEl('input', { class:'bm-search', type:'search', value:view.query || '', placeholder:'제목·메모 검색', 'aria-label':'북마크 검색' }),
    createEl('select', { class:'bm-scope', 'aria-label':'북마크 범위' }, [
      createEl('option', { value:'all', text:'전체 작품' }),
      createEl('option', { value:'current', text:'현재 작품' })
    ]),
    createEl('select', { class:'bm-sort', 'aria-label':'북마크 정렬' }, [
      createEl('option', { value:'newest', text:'최신 저장순' }),
      createEl('option', { value:'oldest', text:'오래된 저장순' }),
      createEl('option', { value:'position', text:'위치순' })
    ])
  ]);
  toolbar.querySelector('.bm-scope').value = view.scope || 'all';
  toolbar.querySelector('.bm-sort').value = view.sort || 'newest';
  box.append(toolbar);

  const rerender = () => {while(toolbar.nextSibling)toolbar.nextSibling.remove();renderList();};
  toolbar.querySelector('.bm-search').addEventListener('input', event => { view.query = String(event.target.value || ''); view.limit = PAGE_SIZE; rerender(); });
  toolbar.querySelector('.bm-scope').addEventListener('change', event => { view.scope = String(event.target.value || 'all'); view.limit = PAGE_SIZE; rerender(); });
  toolbar.querySelector('.bm-sort').addEventListener('change', event => { view.sort = String(event.target.value || 'newest'); view.limit = PAGE_SIZE; rerender(); });

  function renderList(){
  const query = String(view.query || '').trim().toLocaleLowerCase('ko-KR');
  const currentNovelId = String(app.state.current?.novel?.id || app.state.current?.novelId || '');
  let list = all.filter(bm => {
    if (view.scope === 'current' && String(bm?.novelId || '') !== currentNovelId) return false;
    if (!query) return true;
    return `${bm?.title || ''}\n${bm?.note || ''}\n${bm?.highlight?.quote || ''}\n${bm?.novelId || ''}`.toLocaleLowerCase('ko-KR').includes(query);
  });
  if (view.sort === 'oldest') list.sort((a,b) => Number(a?.ts || 0) - Number(b?.ts || 0));
  else if (view.sort === 'position') list.sort((a,b) => bookmarkOrder(a) - bookmarkOrder(b) || Number(b?.ts || 0) - Number(a?.ts || 0));
  else list.sort((a,b) => Number(b?.ts || 0) - Number(a?.ts || 0));

  if (!list.length) {
    box.append(createEl('div', { class:'bm-empty', text:all.length ? '조건에 맞는 북마크가 없습니다.' : '저장된 북마크가 없습니다.' }));
    return;
  }
  const visible = list.slice(0, Math.max(PAGE_SIZE, Number(view.limit) || PAGE_SIZE));
  const content = createEl('div', { class:'bm-list-page' });
  visible.forEach(bm => {
    const position = formatBookmarkPosition(bm)+(bm.comicHalfCursor?.side==='left'?' · L':bm.comicHalfCursor?.side==='right'?' · R':'');
    content.append(createEl('div', { class:'bm-item' }, [
      createEl('div', { class:'bm-info' }, [
        createEl('div', { class:'bm-title', text:bm.title || bm.novelId }),
        createEl('div', { class:'bm-sub', text:`${position} · ${new Date(bm.ts || Date.now()).toLocaleString(getUiLocale())}` }),
        bm.highlight?.quote ? createEl('div', { class:'bm-quote', 'data-user-content':'', text:bm.highlight.quote }) : null,
        bm.note ? createEl('div', { class:'bm-note', text: bm.note }) : null
      ]),
      createEl('div', { class:'bm-actions' }, [
        createEl('button', { class:'bm-btn', type:'button', text:'이동', onclick:() => gotoBookmark?.(bm) }),
        createEl('button', { class:'bm-btn', type:'button', text:'메모', onclick:() => editBookmarkNote?.(bm) }),
        createEl('button', { class:'bm-btn danger', type:'button', text:'삭제', onclick:() => removeBookmark?.(bm.id) })
      ])
    ]));
  });
  box.append(content);
  if (visible.length < list.length) {
    box.append(createEl('button', { class:'bm-load-more', type:'button', text:`더 보기 (${visible.length.toLocaleString(getUiLocale())} / ${list.length.toLocaleString(getUiLocale())})`, onclick:() => { view.limit = visible.length + PAGE_SIZE; rerender(); } }));
  }
  }
  renderList();
}

function bookmarkOrder(bm) {
  if (Number.isFinite(Number(bm?.globalBlockIndex))) return Number(bm.globalBlockIndex);
  return (Number(bm?.chunk) || 1) + (Number(bm?.ratio) || 0);
}

function formatBookmarkPosition(bm) {
  if (Number.isFinite(Number(bm.globalBlockIndex)) && Number(bm.globalBlockIndex) >= 0) return `블럭 ${Number(bm.globalBlockIndex) + 1}`;
  if (Number.isFinite(Number(bm.documentRatio))) return `위치 ${formatPercent(bm.documentRatio, 1)}`;
  if (Number.isFinite(Number(bm.chunk))) return `위치 ${formatPercent(((Number(bm.chunk) || 1) - 1 + (Number(bm.ratio) || 0)) / Math.max(1, Number(bm.totalChunks) || Number(bm.chunk) || 1), 1)}`;
  return '위치 정보 없음';
}
