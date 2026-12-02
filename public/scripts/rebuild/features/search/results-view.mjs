import { createEl, formatPercent, highlightEscapedText } from '../../core/utils.mjs';
import { SEARCH_PERFORMANCE_PASS, getSearchResultFilterSnapshot, formatSearchProgress } from './matcher.mjs';
import { buildSearchCountSummary, buildSearchEmptyFilterText, buildSearchFilterButtonLabel, buildSearchRemoteCountLabel, buildSearchRemoteText, buildSearchResultWindowStatus, buildSearchResultsStatusText, getSearchSourceLabel } from './filter-summary.mjs';
import { recordRuntimeError } from '../../core/runtime-errors.mjs';
import { setSiteLanguageText as setUiText, setSiteLanguageAttribute as setUiAttribute } from '../settings/site-language-runtime.mjs';

const SEARCH_REMOCON_OVERLAY_PASS = 'v140';
const SMALL_RESULT_LIMIT = 160;
const RESULT_WINDOW_SIZE = 96;
const RESULT_WINDOW_OVERSCAN = 16;
const RESULT_ROW_ESTIMATE = 74;
const RESULT_SCROLL_RERENDER_THRESHOLD = 10;
const SEARCH_RESULT_RENDER_SKIP_PASS = 'v145-search-result-render-skip-pass';
const SEARCH_CONTINUE_DURING_NAVIGATION_PASS = 'v365-search-continue-during-navigation-pass';
const SEARCH_SKELETON_UI_PASS = 'v417-search-skeleton-ui-pass';
const SEARCH_MODAL_MOBILE_LAYOUT_PASS = 'v647-search-modal-mobile-layout-pass';
export const SEARCH_VIRTUAL_KEYBOARD_BOUNDARY_PASS = 'v738-search-virtual-keyboard-boundary-pass';

export function renderResults(app, { jumpToResult, closeSearch, isSearchOpen } = {}) {
  const box = app.els.nsearchResults;
  const results = app.state.search.results || [];
  const filter = app.state.search.sourceFilter || 'all';
  const snapshot = getSearchResultFilterSnapshot(app, results, filter);
  const entries = snapshot.entries;
  const activeIndex = Number(app.state.search.activeIndex);
  const activePos = entries.findIndex(entry => entry.index === activeIndex);
  const activeLabel = activePos >= 0 ? activePos + 1 : (entries.length ? 1 : 0);
  const sourceCounts = snapshot.sourceCounts;
  const hasQuery = !!String(app.state.search.query || app.els?.nsearchInput?.value || '').trim();
  const layoutState = app.state.search.running
    ? 'running'
    : (results.length ? 'results' : (hasQuery ? 'empty' : 'idle'));
  if (app.els.nsearchPanel) {
    setData(app.els.nsearchPanel, 'searchLayoutState', layoutState);
    setData(app.els.nsearchPanel, 'searchModalMobileLayoutPass', SEARCH_MODAL_MOBILE_LAYOUT_PASS);
  }

  updateFilterBar(app, sourceCounts, filter);

  if (app.els.nsearchCount) {
    setUiText(app.els.nsearchCount, buildSearchCountSummary(results.length, entries.length, filter));
  }
  if (app.els.nsearchStatus) {
    const shouldShowStatus = !!app.state.search.running || hasQuery || results.length > 0;
    if (shouldShowStatus) {
      const statsText = formatSearchProgress(app.state.search.stats, results.length, !app.state.search.running);
      setUiText(app.els.nsearchStatus, buildSearchResultsStatusText({
        running: !!app.state.search.running,
        query: app.state.search.query,
        statsText,
        totalResults: results.length,
        visibleResults: entries.length,
        activeLabel,
        filter,
        windowed: entries.length > SMALL_RESULT_LIMIT
      }));
      setUiAttribute(app.els.nsearchStatus, 'title', statsText);
      if (app.els.nsearchStatus.style.display !== 'block') app.els.nsearchStatus.style.display = 'block';
    } else {
      setUiText(app.els.nsearchStatus, '');
      if (app.els.nsearchStatus.style.display !== 'none') app.els.nsearchStatus.style.display = 'none';
    }
  }
  updateRemoteDock(app, entries, activeLabel, filter, results.length);
  if (!box) return;
  if (!box.hasAttribute('tabindex')) box.tabIndex = 0;

  installResultDelegation(app, box, { jumpToResult, closeSearch, isSearchOpen });
  const previousScrollTop = Number(box.scrollTop) || 0;
  if (app.state.search.running && !results.length) {
    app.state.search.resultWindowStart = 0;
    delete box.dataset.searchWindowStatus;
    delete box.dataset.searchVirtualized;
    box.dataset.searchSkeletonUiPass = SEARCH_SKELETON_UI_PASS;
    box.replaceChildren(createSearchSkeletonNode(app));
    return;
  }
  delete box.dataset.searchSkeletonUiPass;
  if (!results.length) {
    app.state.search.resultWindowStart = 0;
    delete box.dataset.searchWindowStatus;
    delete box.dataset.searchVirtualized;
    delete box.dataset.searchRenderSignature;
    box.replaceChildren();
    box.append(createEl('div', { class:'nsr-empty', text: app.state.search.query ? '일치하는 결과가 없습니다.' : '검색어를 입력하면 결과가 표시됩니다.' }));
    return;
  }
  if (!entries.length) {
    app.state.search.resultWindowStart = 0;
    delete box.dataset.searchVirtualized;
    delete box.dataset.searchRenderSignature;
    delete box.dataset.searchWindowStatus;
    box.replaceChildren();
    box.append(createEl('div', { class:'nsr-empty', text: buildSearchEmptyFilterText(filter) }));
    return;
  }

  const windowState = resolveResultWindow(app, entries.length, activePos, box);
  const { start, end, virtualized, targetScrollTop } = windowState;
  if (virtualized) {
    setData(box, 'searchVirtualized', '1');
    setData(box, 'searchWindowStatus', buildSearchResultWindowStatus({ start, end, visibleResults:entries.length, renderedCount:end - start, activeLabel }));
  } else {
    delete box.dataset.searchVirtualized;
    delete box.dataset.searchWindowStatus;
  }

  const renderSignature = buildResultRenderSignature({ snapshot, filter, start, end, virtualized, running: !!app.state.search.running, query: app.state.search.query });
  if (box.dataset.searchRenderSignature === renderSignature) {
    const activeChanged = syncActiveResult(box, activeIndex);
    if (virtualized && Number.isFinite(targetScrollTop)) setProgrammaticScroll(box, targetScrollTop);
    else if (activeChanged && (typeof isSearchOpen !== 'function' || isSearchOpen())) ensureActiveResultVisible(box);
    return;
  }
  box.dataset.searchRenderSignature = renderSignature;
  box.dataset.searchRenderSkipPass = SEARCH_RESULT_RENDER_SKIP_PASS;

  const fragment = document.createDocumentFragment();
  if (virtualized) {
    if (start > 0) fragment.append(createEl('div', { class:'nsr-virtual-spacer', style:`height:${start * RESULT_ROW_ESTIMATE}px` }));
  }
  for (let pos = start; pos < end; pos += 1) {
    fragment.append(renderResultItem(app, entries[pos]));
  }
  if (virtualized && end < entries.length) {
    fragment.append(createEl('div', { class:'nsr-virtual-spacer', style:`height:${Math.max(0, entries.length - end) * RESULT_ROW_ESTIMATE}px` }));
  }
  box.replaceChildren();
  box.append(fragment);
  setData(box, 'searchActiveIndex', String(activeIndex));

  if (virtualized) {
    const nextScrollTop = Number.isFinite(targetScrollTop) ? targetScrollTop : previousScrollTop;
    setProgrammaticScroll(box, nextScrollTop);
  } else if (typeof isSearchOpen !== 'function' || isSearchOpen()) {
    ensureActiveResultVisible(box);
  }
}

function createSearchSkeletonNode(app) {
  const mode = app?.state?.search?.cacheOnly ? '표시중/캐시 범위를 검색 중입니다' : '서버 전체검색을 진행 중입니다';
  return createEl('div', { class:'search-skeleton', dataset:{ skeletonUiPass:SEARCH_SKELETON_UI_PASS }, 'aria-live':'polite' }, [
    createEl('div', { class:'search-skeleton-title', text:mode }),
    createEl('div', { class:'skeleton-line wide', 'aria-hidden':'true' }),
    createEl('div', { class:'skeleton-line', 'aria-hidden':'true' }),
    createEl('div', { class:'skeleton-line mid', 'aria-hidden':'true' }),
    createEl('div', { class:'skeleton-line wide', 'aria-hidden':'true' })
  ]);
}

function renderResultItem(app, entry) {
  const r = entry.result;
  const idx = entry.index;
  return createEl('button', {
    class:`nsr-item${idx === app.state.search.activeIndex ? ' active' : ''}`,
    type:'button',
    tabindex:idx === app.state.search.activeIndex ? '0' : '-1',
    title:`검색 결과 ${idx + 1}번으로 이동`,
    dataset:{ index:idx }
  }, [
    createEl('div', { class:'nsr-meta' }, [
      createEl('span', { text:`#${idx + 1}` }),
      createEl('span', { text:`위치 ${formatPercent(r.documentRatio || 0, 1)}` }),
      createEl('span', { class:'nsr-source', text:getSearchSourceLabel(r.source) }),
      createEl('span', { text:r.title || '' })
    ]),
    createEl('div', { class:'nsr-excerpt', safeHtml: markExcerpt(r.excerpt, r.query) })
  ]);
}

function installResultDelegation(app, box, callbacks) {
  app.state.search.resultCallbacks = callbacks;
  if (box.dataset.delegatedSearchResults === '1') return;
  box.dataset.delegatedSearchResults = '1';
  const onClick = async ev => {
    const target = ev.target instanceof Element ? ev.target : null;
    if (!target) return;
    const item = target.closest('.nsr-item');
    if (!item || !box.contains(item)) return;
    await activateClickedResult(app, item, callbacks);
  };
  const onKeyDown = async ev => {
    if(ev.defaultPrevented || ev.isComposing || ev.keyCode===229 || box.closest?.('[inert]'))return;
    const target = ev.target instanceof Element ? ev.target.closest('.nsr-item') : null;
    if (!target || !box.contains(target)) return;
    if (!['ArrowDown','ArrowUp','Home','End'].includes(ev.key)) return;
    ev.preventDefault();
    const snapshot = getSearchResultFilterSnapshot(app, app.state.search.results || [], app.state.search.sourceFilter || 'all');
    const entries = snapshot.entries || [];
    const currentResultIndex = Number(target.dataset.index);
    const currentPos = entries.findIndex(entry => entry.index === currentResultIndex);
    if (currentPos < 0 || !entries.length) return;
    let nextPos = currentPos;
    if (ev.key === 'ArrowDown') nextPos = Math.min(entries.length - 1, currentPos + 1);
    else if (ev.key === 'ArrowUp') nextPos = Math.max(0, currentPos - 1);
    else if (ev.key === 'Home') nextPos = 0;
    else if (ev.key === 'End') nextPos = entries.length - 1;
    const nextResultIndex = Number(entries[nextPos]?.index);
    if (!Number.isFinite(nextResultIndex)) return;
    app.state.search.activeIndex = nextResultIndex;
    app.state.search.resultKeyboardFollowAt = Date.now();
    box.dataset.searchRovingKeyboardPass = 'v737-search-roving-keyboard-pass';
    box.dataset.searchVirtualKeyboardBoundaryPass = SEARCH_VIRTUAL_KEYBOARD_BOUNDARY_PASS;
    renderResults(app, app.state.search.resultCallbacks || callbacks || {});
    window.requestAnimationFrame(() => {
      const next = box.querySelector(`.nsr-item[data-index="${nextResultIndex}"]`);
      if (!next) return;
      next.focus?.({ preventScroll:true });
      next.scrollIntoView?.({ block:'nearest' });
    });
  };
  const onScroll = () => {
    if (box.dataset.searchVirtualized !== '1' || box.dataset.programmaticSearchScroll === '1') return;
    if (app.state.search.resultScrollRaf) return;
    app.state.search.resultScrollRaf = window.requestAnimationFrame(() => {
      app.state.search.resultScrollRaf = 0;
      app.state.search.resultKeyboardFollowAt = 0;
      if (box.dataset.searchVirtualized !== '1' || box.dataset.programmaticSearchScroll === '1') return;
      const snapshot = getSearchResultFilterSnapshot(app, app.state.search.results || [], app.state.search.sourceFilter || 'all');
      const len = snapshot.entries.length;
      const nextStart = estimateWindowStartFromScroll(box.scrollTop, len);
      const currentStart = Number(app.state.search.resultWindowStart) || 0;
      if (Math.abs(nextStart - currentStart) < RESULT_SCROLL_RERENDER_THRESHOLD) return;
      app.state.search.resultWindowStart = nextStart;
      renderResults(app, app.state.search.resultCallbacks || callbacks || {});
    });
  };
  box.addEventListener('click', onClick);
  box.addEventListener('keydown', onKeyDown);
  box.addEventListener('scroll', onScroll, { passive:true });
  app.searchResultCleanup = () => {
    box.removeEventListener('click', onClick);
    box.removeEventListener('keydown', onKeyDown);
    box.removeEventListener('scroll', onScroll);
    if (app.state.search?.resultScrollRaf) window.cancelAnimationFrame(app.state.search.resultScrollRaf);
    delete box.dataset.delegatedSearchResults;
    delete box.dataset.searchVirtualized;
    delete box.dataset.programmaticSearchScroll;
    delete box.dataset.searchRenderSignature;
    delete box.dataset.searchWindowStatus;
    delete box.dataset.searchRenderSkipPass;
    delete box.dataset.searchActiveIndex;
    if (app.state.search) {
      app.state.search.resultCallbacks = null;
      app.state.search.resultScrollRaf = 0;
    }
    app.searchResultCleanup = null;
  };
}

async function activateClickedResult(app, item, callbacks) {
  const idx = Number(item.dataset.index);
  if (!Number.isFinite(idx)) return;
  const { jumpToResult, closeSearch } = callbacks || app.state.search.resultCallbacks || {};
  app.state.search.activeIndex = idx;
  app.state.search.remoteDismissed = false;
  app.state.search.lastJumpAt = Date.now();
  renderResults(app, app.state.search.resultCallbacks || callbacks || {});
  if (typeof closeSearch === 'function') closeSearch({ abort:false, reason:'result-navigation' });
  app.state.search.continueDuringNavigationPass = SEARCH_CONTINUE_DURING_NAVIGATION_PASS;
  if (typeof jumpToResult === 'function') {
    try { await jumpToResult(idx); }
    catch (error) {
      recordRuntimeError(app, { ts:Date.now(), message:'검색 결과 이동 실패', detail:error && (error.stack || error.message || String(error)) });
    }
  }
}

function updateRemoteDock(app, entries, activeLabel, filter, totalResults) {
  const remote = app.els.searchNavRemote;
  if (!remote) {
    if (document.body?.classList?.contains('search-remocon-open')) document.body.classList.remove('search-remocon-open');
    return;
  }
  const visible = entries.length > 0 && !app.state.search.remoteDismissed;
  setData(remote, 'readerOverlayPass', SEARCH_REMOCON_OVERLAY_PASS);
  setData(remote, 'readerOverlayState', visible ? 'open' : 'closed');
  if (document.body?.classList?.contains('search-remocon-open') !== visible) document.body?.classList?.toggle?.('search-remocon-open', visible);
  if (remote.classList.contains('open') !== visible) remote.classList.toggle('open', visible);
  const ariaHidden = visible ? 'false' : 'true';
  if (remote.getAttribute('aria-hidden') !== ariaHidden) remote.setAttribute('aria-hidden', ariaHidden);
  if (app.els.searchNavRemoteCount) {
    setUiText(app.els.searchNavRemoteCount, buildSearchRemoteCountLabel(activeLabel, entries.length, filter));
  }
  if (app.els.searchNavRemoteText) {
    const text = buildSearchRemoteText(app.state.search.query, filter, totalResults);
    setUiText(app.els.searchNavRemoteText, text);
    setUiAttribute(app.els.searchNavRemoteText, 'title', text);
  }
}

function updateFilterBar(app, counts, filter) {
  const bar = app.els.nsearchFilterbar;
  if (!bar) return;
  const total = Number(counts.all) || 0;
  if (bar.hidden !== (total <= 0)) bar.hidden = total <= 0;
  bar.querySelectorAll('.nsearch-filter-btn').forEach(button => {
    const value = button.dataset.nsearchFilter || 'all';
    const count = Number(counts[value]) || 0;
    if (button.classList.contains('active') !== (value === filter)) button.classList.toggle('active', value === filter);
    const disabled = value !== 'all' && count <= 0;
    if (button.disabled !== disabled) button.disabled = disabled;
    setUiText(button, buildSearchFilterButtonLabel(value, count, total));
  });
}

function buildResultRenderSignature({ snapshot, filter, start, end, virtualized, running, query }) {
  return [
    SEARCH_PERFORMANCE_PASS,
    SEARCH_RESULT_RENDER_SKIP_PASS,
    Number(snapshot?.serial) || 0,
    String(filter || 'all'),
    Number(start) || 0,
    Number(end) || 0,
    virtualized ? 'v' : 'f',
    running ? 'run' : 'idle',
    String(query || '')
  ].join('|');
}


function ensureActiveResultVisible(box) {
  const active = box?.querySelector?.('.nsr-item.active');
  if (!active) return;
  active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function resolveResultWindow(app, length, activePos, box) {
  if (length <= SMALL_RESULT_LIMIT) {
    app.state.search.resultWindowStart = 0;
    return { start: 0, end: length, virtualized:false, targetScrollTop:null };
  }
  const followActive = shouldFollowActive(app, activePos);
  const startFromScroll = estimateWindowStartFromScroll(box?.scrollTop || 0, length);
  let start = followActive
    ? clampWindowStart(activePos - Math.floor(RESULT_WINDOW_SIZE / 3), length)
    : clampWindowStart(Number(app.state.search.resultWindowStart ?? startFromScroll) || startFromScroll, length);
  if (!followActive) start = startFromScroll;
  const end = Math.min(length, start + RESULT_WINDOW_SIZE);
  app.state.search.resultWindowStart = start;
  const targetScrollTop = followActive ? Math.max(0, activePos * RESULT_ROW_ESTIMATE - Math.round((box?.clientHeight || 360) * 0.38)) : null;
  return { start, end, virtualized:true, targetScrollTop };
}

function shouldFollowActive(app, activePos) {
  if (!Number.isFinite(activePos) || activePos < 0) return false;
  const lastJumpAt = Number(app.state.search.lastJumpAt) || 0;
  const keyboardFollowAt = Number(app.state.search.resultKeyboardFollowAt) || 0;
  const followAt = Math.max(lastJumpAt, keyboardFollowAt);
  if (!followAt) return false;
  return Date.now() - followAt < 1800;
}

function estimateWindowStartFromScroll(scrollTop, length) {
  const rowStart = Math.floor(Math.max(0, Number(scrollTop) || 0) / RESULT_ROW_ESTIMATE);
  return clampWindowStart(rowStart - RESULT_WINDOW_OVERSCAN, length);
}

function clampWindowStart(value, length) {
  const maxStart = Math.max(0, length - RESULT_WINDOW_SIZE);
  return Math.max(0, Math.min(maxStart, Math.round(Number(value) || 0)));
}

function setProgrammaticScroll(box, value) {
  if (!box) return;
  const requested = Math.max(0, Number(value) || 0);
  const maximum = Math.max(0, Number(box.scrollHeight) - Number(box.clientHeight));
  const target = Number.isFinite(maximum) ? Math.min(requested, maximum) : requested;
  // Compare the reachable position; the browser clamps near the final result.
  if (Math.abs(box.scrollTop - target) < 1) return;
  box.dataset.programmaticSearchScroll = '1';
  box.scrollTop = target;
  window.requestAnimationFrame(() => { delete box.dataset.programmaticSearchScroll; });
}

function setData(element, key, value) {
  if (element.dataset[key] !== value) element.dataset[key] = value;
}

function syncActiveResult(box, activeIndex) {
  const key = String(activeIndex);
  if (box.dataset.searchActiveIndex === key) return false;
  const next = box.querySelector(`.nsr-item[data-index="${activeIndex}"]`);
  for (const item of box.querySelectorAll('.nsr-item.active')) {
    if (item === next) continue;
    item.classList.remove('active');
    if (item.tabIndex !== -1) item.tabIndex = -1;
  }
  if (next) {
    if (!next.classList.contains('active')) next.classList.add('active');
    if (next.tabIndex !== 0) next.tabIndex = 0;
  }
  setData(box, 'searchActiveIndex', key);
  return true;
}

function markExcerpt(text, q) {
  return highlightEscapedText(text, q, false);
}
