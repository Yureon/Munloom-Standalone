import {createLibraryExtentBadge} from './library-extent-badge.mjs';
import {novelIsAdult} from '../core/adult-content.mjs';
import { coverThumbnailUrl as shelfCoverRenditionUrl } from '../core/cover-assets.mjs';
import { createEl, installImageFallback } from '../core/utils.mjs';
import { getProgressRatioForState, isNovelFavoriteForState } from './library-model.mjs';
import { novelMatchesNavigationTarget } from './library-navigation-context.mjs';
import { libraryShelfFilterCount } from './library-shelf-filters.mjs';
import { captureShelfScrollView, restoreShelfScrollView } from './library-shelf-scroll-view.mjs';
import { setSiteLanguageText, setSiteLanguageAttribute } from './settings/site-language-runtime.mjs';

export const LIBRARY_SHELF_RENDER_RUNTIME_PASS = 'v810-library-shelf-render-runtime-pass';

function validScope(value) {
  return ['all', 'favorites', 'recent'].includes(String(value || '')) ? String(value) : 'all';
}

export const LIBRARY_SHELF_COVER_RENDITION_PASS = 'v846-library-shelf-cover-rendition-pass';


const LIBRARY_SHELF_RUNTIME_PASS = 'v567-library-shelf-runtime-pass';
const LIBRARY_SHELF_APPEND_RENDER_PASS = 'v567-library-shelf-append-render-pass';
const LIBRARY_SHELF_DOM_BUDGET_PASS = 'v569-library-shelf-dom-budget-pass';
const LIBRARY_SHELF_AUTOLOAD_PASS = 'v581-library-shelf-autoload-pass';
const LIBRARY_SHELF_AUTOLOAD_RECOVERY_PASS = 'v794-library-shelf-autoload-recovery-pass';
const LIBRARY_SHELF_AUTOLOAD_SENTINEL_PASS = 'v795-library-shelf-autoload-sentinel-pass';
const LIBRARY_SHELF_BIDIRECTIONAL_WINDOW_PASS = 'v729-library-shelf-bidirectional-window-pass';
const LIBRARY_SHELF_DOM_RECONCILE_PASS = 'v799-library-shelf-dom-reconcile-pass';
export const LIBRARY_SHELF_EAGER_COVER_COUNT = 4;
export const LIBRARY_SHELF_HIGH_PRIORITY_COVER_COUNT = 1;
const shelfGridState = new WeakMap();
const shelfCardKeys = new WeakMap();

function shelfCardKey(app,novel,dynamic = {}) {
  const extent=novel.extent;
  const tags=Array.isArray(novel.tags)?novel.tags:[];
  // Keep references to existing strings, not a duplicate JSON synopsis.
  return [novel.id,novel.title||novel.fileName||'Untitled',novel.author,novel.categoryPath,
    novel.description,tags[0],tags[1],tags[2],tags[3],Math.min(tags.length,4),!!novel.metadata,novel.hiddenVariantCount,
    novel.coverUrl,novel.hasLocalCover,novel.localCoverKey,novel.metadataVersion,novel.hasIllustrations===true,novel.isComic,novel.comicExtension,novel.sourceExtension,dynamic.adult??novelIsAdult(novel),
    extent?.unit,extent?.count,extent?.start,extent?.end,
    dynamic.active??(String(app.state.current?.novel?.id||'')===String(novel.id||'')||novelMatchesNavigationTarget(novel,app.state.libraryNavigationTarget)),
    dynamic.percent??shelfProgressPercent(app,novel),dynamic.favorite??isNovelFavoriteForState(app.state,novel),validScope(app.state.libraryShelfScope)];
}
function sameCardKey(a,b){return !!a&&a.length===b.length&&a.every((value,index)=>Object.is(value,b[index]));}

function shelfProgressPercent(app, novel) {
  const ratio = getProgressRatioForState(app.state, novel);
  return Math.round(Math.max(0, Math.min(1, Number(ratio) || 0)) * 100);
}

function coverHue(title) {
  let hash = 0;
  for (const ch of String(title || '')) hash = ((hash << 5) - hash + ch.charCodeAt(0)) | 0;
  return Math.abs(hash) % 360;
}

function createShelfCard(app, novel, renderOptions = {}) {
  const title = String(novel?.title || novel?.fileName || 'Untitled');
  const active = String(app.state.current?.novel?.id || '') === String(novel.id || '') || novelMatchesNavigationTarget(novel, app.state.libraryNavigationTarget);
  const percent = shelfProgressPercent(app,novel);
  const favorite = isNovelFavoriteForState(app.state, novel);
  const bulkMode = app.state.libraryBulkSelectionMode === true;
  const bulkId = String(novel.id || '');
  const virtualBulkSelection = bulkMode && !!String(app.state.libraryBulkFilterSelectionToken || '') && app.state.libraryBulkFilterSelectionExcludedIds instanceof Set;
  const bulkSelected = bulkMode && (virtualBulkSelection
    ? !app.state.libraryBulkFilterSelectionExcludedIds.has(bulkId)
    : app.state.libraryBulkSelectedNovelIds instanceof Set && app.state.libraryBulkSelectedNovelIds.has(bulkId));
  const hasIllustrations = novel.hasIllustrations === true;
  const formatBadge = novel.isComic ? novel.comicExtension==='zip'?'ZIP':'CBZ' : novel.sourceExtension?.toUpperCase() || (hasIllustrations ? '일러스트' : '');
  const adult=novelIsAdult(novel);
  const category = String(novel.categoryPath || '').split(/\s*>\s*|\//).filter(Boolean).slice(-1)[0] || '서재';
  const coverLetter = () => createEl('span', { class:'library-shelf-cover-letter', text:title.trim().slice(0, 1) || 'T', dataset:{ assetFallback:'cover' } });
  const shelfCoverUrl = shelfCoverRenditionUrl(novel.coverUrl);
  const localCover=!!(app.api?.watchShelfCovers && novel.hasLocalCover);
  const cover = localCover
    ? createEl('img',{class:'library-shelf-cover-image',alt:'',width:'448',height:'560',hidden:true,decoding:'async',
        dataset:{localCoverId:novel.id,localCoverKey:novel.localCoverKey||''}})
    : shelfCoverUrl
    ? installImageFallback(
      createEl('img', { class:'library-shelf-cover-image', src:shelfCoverUrl, alt:'', width:'448', height:'560', loading:renderOptions.eagerCover ? 'eager' : 'lazy', fetchpriority:renderOptions.highPriorityCover ? 'high' : null, decoding:'async' }),
      coverLetter,
      { label:'library-cover', url:shelfCoverUrl }
    )
    : coverLetter();
  const openButton = createEl('button', {
    class:'library-shelf-open-btn',
    type:'button',
    'aria-label':`${title}${hasIllustrations ? ' · 일러스트 포함' : ''}${adult ? ' · 성인 작품, 19세 이상' : ''} 이어 읽기`
  }, [
    createEl('span', { class:'library-shelf-cover' }, [
      localCover ? coverLetter() : null, cover,
      formatBadge ? createEl('span', { class:'library-shelf-illustration-badge', text:formatBadge, 'aria-hidden':'true' }) : null,
      createEl('span', { class:'library-shelf-cover-progress', 'aria-hidden':'true' }, createEl('span', { style:`width:${percent}%` }))
    ]),
    createEl('span', { class:'library-shelf-card-copy' }, [
      createEl('span', { class:'library-shelf-card-title', title }, [adult ? createEl('span',{class:'library-adult-badge',text:'19',title:'성인 작품 · 19세 이상','aria-hidden':'true'}) : null,createEl('span',{text:title})]),
      createEl('span', { class:'library-shelf-card-meta' }, [createLibraryExtentBadge(novel),novel.author ? createEl('span', {'data-user-content':'',text:novel.author+' · '}) : null, createEl('span', {'data-user-content':'',text:category+' · '}), createEl('span', {class:'library-shelf-card-progress-label',text:percent > 0 ? `진행 ${percent}%` : '미독서'})]),
      novel.description ? createEl('span', { class:'library-shelf-card-description', text:novel.description, title:novel.description }) : null,
      Array.isArray(novel.tags) && novel.tags.length ? createEl('span', { class:'library-shelf-card-tags' }, novel.tags.slice(0, 4).map(tag => createEl('span', { class:'library-shelf-card-tag', text:`#${tag}` }))) : null,
      novel.metadata ? createEl('span', { class:'library-shelf-metadata-source', text:'웹 메타데이터 적용됨' }) : null,
      Number(novel.hiddenVariantCount) > 0
        ? createEl('span', { class:'library-shelf-variant-hint', text:`중복·이전 판본 ${Number(novel.hiddenVariantCount).toLocaleString('ko-KR')}개 묶음` })
        : null
    ])
  ]);
  const activeScope = validScope(app.state.libraryShelfScope);
  const card = createEl('article', {
    class:`library-shelf-card novel-item${active ? ' active' : ''}${activeScope !== 'all' ? ' has-scope-remove' : ''}${bulkSelected ? ' is-bulk-selected' : ''}`,
    role:bulkMode ? 'option' : 'listitem',
    tabindex:bulkMode ? '0' : null,
    'aria-selected':bulkMode ? (bulkSelected ? 'true' : 'false') : null,
    'aria-label':bulkMode ? `${title} · ${bulkSelected ? '선택됨' : '선택 안 됨'}` : null,
    dataset:{ novelId:novel.id, libraryShelfCard:'1', bulkSelected:bulkSelected ? '1' : '0', bulkSelectionTitle:title },
    style:`--library-cover-hue:${coverHue(title)}`
  }, [
    createEl('span', { class:'library-shelf-bulk-check', 'aria-hidden':'true', text:bulkSelected ? '✓' : '' }),
    openButton,
    createEl('button', {
      class:`library-shelf-favorite-btn${favorite ? ' active' : ''}`,
      type:'button',
      title:favorite ? '즐겨찾기 해제' : '즐겨찾기 추가',
      'aria-label':favorite ? `${title} 즐겨찾기 해제` : `${title} 즐겨찾기 추가`,
      'aria-pressed':favorite ? 'true' : 'false',
      dataset:{ libraryShelfAction:'favorite', novelId:novel.id },
      text:favorite ? '★' : '☆'
    }),
    activeScope === 'all' ? null : createEl('button', {
      class:'library-shelf-scope-remove-btn',
      type:'button',
      title:activeScope === 'favorites' ? '즐겨찾기에서 제거' : '최근 항목에서 제거',
      'aria-label':activeScope === 'favorites' ? `${title} 즐겨찾기에서 제거` : `${title} 최근 항목에서 제거`,
      dataset:{ libraryShelfAction:'scope-remove', libraryShelfScope:activeScope, novelId:novel.id },
      text:activeScope === 'favorites' ? '즐겨찾기 해제' : '최근에서 제거'
    }),
    createEl('button', {
      class:'library-action-btn library-shelf-menu-btn',
      type:'button',
      title:'작품 정보와 관리',
      'aria-label':`${title} 작품 정보와 관리`,
      dataset:{ type:'novel', novelId:novel.id },
      text:'⋯'
    })
  ]);
  if (!bulkMode) shelfCardKeys.set(card,shelfCardKey(app,novel,{active,percent,favorite,adult}));
  return card;
}

function createShelfPruneNotice(app) {
  const dropped = Math.max(0, Number(app.state.libraryShelfDroppedCount) || 0);
  if (!dropped) return null;
  const loadingPrevious = app.state.libraryShelfLoading && app.state.libraryShelfLoadingDirection === 'previous';
  return createEl('div', {
    class:'library-shelf-prune-notice library-shelf-previous-loader',
    role:'status',
    'aria-live':'polite',
    dataset:{ libraryShelfDomBudgetPass:LIBRARY_SHELF_DOM_BUDGET_PASS, libraryShelfPreviousAutoload:LIBRARY_SHELF_BIDIRECTIONAL_WINDOW_PASS }
  }, [
    createEl('span', { text:loadingPrevious ? '이전 작품을 불러오는 중…' : `이전 작품 ${dropped.toLocaleString('ko-KR')}개 · 위로 스크롤하면 자동으로 불러옵니다.` }),
    createEl('button', { type:'button', disabled:loadingPrevious, dataset:{ libraryShelfAction:'load-previous' }, text:loadingPrevious ? '불러오는 중…' : '이전 목록 불러오기' })
  ]);
}

export function getLibraryShelfNextLoadDistance(box) {
  if (!box) return Number.POSITIVE_INFINITY;
  const fallback = Math.max(0, (Number(box.scrollHeight) || 0) - (Number(box.scrollTop) || 0) - (Number(box.clientHeight) || 0));
  const loader = box.querySelector?.('.library-shelf-auto-loader');
  if (!loader) return fallback;
  try {
    const boxRect = box.getBoundingClientRect?.();
    const loaderRect = loader.getBoundingClientRect?.();
    const distance = Number(loaderRect?.top) - Number(boxRect?.bottom);
    if (Number.isFinite(distance)) return Math.max(0, distance);
  } catch {}
  const offsetTop = Number(loader.offsetTop);
  if (Number.isFinite(offsetTop) && offsetTop >= 0) {
    return Math.max(0, offsetTop - (Number(box.scrollTop) || 0) - (Number(box.clientHeight) || 0));
  }
  return fallback;
}

export function getLibraryShelfPreviousLoadDistance(box) {
  if (!box) return Number.POSITIVE_INFINITY;
  const fallback = Math.max(0, Number(box.scrollTop) || 0);
  const loader = box.querySelector?.('.library-shelf-previous-loader');
  if (!loader) return fallback;
  try {
    const boxRect = box.getBoundingClientRect?.();
    const loaderRect = loader.getBoundingClientRect?.();
    const distance = Number(boxRect?.top) - Number(loaderRect?.bottom);
    if (Number.isFinite(distance)) return Math.max(0, distance);
  } catch {}
  const offsetTop = Number(loader.offsetTop);
  const offsetHeight = Math.max(0, Number(loader.offsetHeight) || 0);
  if (Number.isFinite(offsetTop) && offsetTop >= 0) {
    return Math.max(0, (Number(box.scrollTop) || 0) - (offsetTop + offsetHeight));
  }
  return fallback;
}

function createShelfFooter(app, items) {
  const loadedCount = Math.max(Number(app.state.libraryShelfLoadedCount) || 0, Number(app.state.libraryShelfDroppedCount) + items.length);
  if (app.state.libraryShelfNextCursor) {
    const loadingNext = app.state.libraryShelfLoading === true && app.state.libraryShelfLoadingDirection === 'next';
    return createEl('div', {
      class:`library-shelf-auto-loader${loadingNext ? ' is-loading' : ''}`,
      dataset:{ libraryShelfAutoload:LIBRARY_SHELF_AUTOLOAD_PASS, libraryShelfAutoloadRecovery:LIBRARY_SHELF_AUTOLOAD_RECOVERY_PASS, libraryShelfAutoloadSentinel:LIBRARY_SHELF_AUTOLOAD_SENTINEL_PASS }
    }, [
      createEl('span', { class:'library-shelf-auto-loader-spinner', 'aria-hidden':'true', hidden:!loadingNext }),
      createEl('span', { class:'library-shelf-auto-loader-label', role:'status', 'aria-live':'polite', text:app.state.libraryShelfRebasePending?'서재가 갱신 중입니다. 스크롤하거나 다음 목록을 눌러 이어서 불러오세요.':loadingNext ? '다음 작품을 불러오는 중…' : `스크롤하면 자동으로 이어집니다 · ${Math.max(0, app.state.libraryShelfTotal - loadedCount).toLocaleString('ko-KR')}개 남음` }),
      createEl('button', {
        class:'library-shelf-load-more',
        type:'button',
        disabled:loadingNext,
        dataset:{ libraryShelfAction:'load-more' },
        text:loadingNext ? '불러오는 중…' : '다음 목록 불러오기'
      })
    ]);
  }
  return createEl('div', { class:'library-shelf-end', text:`${loadedCount.toLocaleString('ko-KR')}개 작품을 모두 불러왔습니다.` });
}

function shelfGridMatchesItems(grid, items = []) {
  if (!grid) return false;
  const actual = Array.from(grid.querySelectorAll?.('.library-shelf-card[data-novel-id]') || []).map(node => String(node.dataset?.novelId || ''));
  const expected = (Array.isArray(items) ? items : []).map(item => String(item?.id || ''));
  return actual.length === expected.length && actual.every((id, index) => id === expected[index]);
}

function patchShelfSettingsCards(app, grid, items) {
  const previous = shelfGridState.get(grid);
  if (!previous || previous.items !== items || previous.bulkMode || app.state.libraryBulkSelectionMode || previous.scope !== validScope(app.state.libraryShelfScope) || !shelfGridMatchesItems(grid,items)) return false;
  const cards = grid.querySelectorAll('.library-shelf-card[data-novel-id]');
  items.forEach((novel,index)=>{
    const card=cards[index], percent=shelfProgressPercent(app,novel), favorite=isNovelFavoriteForState(app.state,novel);
    const active=String(app.state.current?.novel?.id || '')===String(novel.id || '') || novelMatchesNavigationTarget(novel,app.state.libraryNavigationTarget);
    const key=shelfCardKeys.get(card);
    if(key){key[key.length-4]=active;key[key.length-3]=percent;key[key.length-2]=favorite;}
    card.classList.toggle('active',active);
    const bar=card.querySelector('.library-shelf-cover-progress > span');
    if (bar.style.width !== `${percent}%`) bar.style.width = `${percent}%`;
    setSiteLanguageText(card.querySelector('.library-shelf-card-progress-label'),percent>0?`진행 ${percent}%`:'미독서');
    const button=card.querySelector('.library-shelf-favorite-btn');
    const pressed=String(favorite);
    if (button.getAttribute('aria-pressed') === pressed) return;
    button.classList.toggle('active',favorite);
    button.setAttribute('aria-pressed',pressed);
    const action=favorite?'즐겨찾기 해제':'즐겨찾기 추가';
    setSiteLanguageAttribute(button,'title',action);
    setSiteLanguageAttribute(button,'aria-label',`${novel.title || novel.fileName || 'Untitled'} ${action}`);
    setSiteLanguageText(button,favorite?'★':'☆');
  });
  return true;
}

// The server remains authoritative for membership and order. Reuse DOM only
// for identical non-bulk sequences and authoritative recent-sync reorders.
// Other reordered scopes retain the normal full render path.
export function reconcileShelfMetadataCards(app, box, items, options = {}) {
  const grid=box.querySelector?.('.library-shelf-grid');
  const previous=shelfGridState.get(grid);
  const scope=validScope(app.state.libraryShelfScope);
  if (!previous || previous.bulkMode || app.state.libraryBulkSelectionMode || previous.scope!==scope ||
      !items.length) return false;
  const reorder=scope==='recent'&&options.source==='shelf-load-complete'&&options.requestSource==='recent-sync';
  if(!shelfGridMatchesItems(grid,items)&&(!reorder||!shelfGridMatchesItems(grid,previous.items)))return false;
  const cards=Array.from(grid.querySelectorAll('.library-shelf-card[data-novel-id]'));
  const ids=items.map(item=>String(item.id||''));
  const byId=new Map(cards.map(card=>[String(card.dataset.novelId||''),card]));
  if(ids.some(id=>!id)||new Set(ids).size!==ids.length||byId.size!==cards.length)return false;
  const changes=[];
  const nextCards=items.map((item,index)=>{
    const old=byId.get(ids[index]);
    if(old&&sameCardKey(shelfCardKeys.get(old),shelfCardKey(app,item)))return old;
    changes.push(index);
    return createShelfCard(app,item,{eagerCover:index<LIBRARY_SHELF_EAGER_COVER_COUNT,highPriorityCover:index<LIBRARY_SHELF_HIGH_PRIORITY_COVER_COUNT});
  });
  if(!reorder&&changes.some(index=>typeof cards[index].replaceWith!=='function'))return false;
  const view=options.shelfScrollView || (changes.length||reorder ? captureShelfScrollView(box) : null);
  const active=document.activeElement;
  const activeCard=cards.find(card=>card.contains?.(active));
  const focusSelector=activeCard&&['.library-shelf-open-btn','.library-shelf-menu-btn','.library-shelf-favorite-btn','.library-shelf-scope-remove-btn'].find(selector=>active.matches?.(selector));
  if(reorder){
    const keep=new Set(nextCards);
    cards.forEach(card=>{if(!keep.has(card))card.remove();});
    nextCards.forEach((card,index)=>{if(grid.children[index]!==card)grid.insertBefore(card,grid.children[index]||null);});
  }else for(const index of changes)cards[index].replaceWith(nextCards[index]);
  if(focusSelector){const index=ids.indexOf(String(activeCard.dataset.novelId));if(index>=0)nextCards[index].querySelector(focusSelector)?.focus?.({preventScroll:true});}
  if(options.source==='shelf-load-complete') {
    box.querySelectorAll?.('.library-shelf-load-more,.library-shelf-auto-loader,.library-shelf-end,.library-shelf-prune-notice').forEach(node=>node.remove());
    const notice=createShelfPruneNotice(app);
    if(notice) box.insertBefore(notice,grid);
    box.append(createShelfFooter(app,items));
  }
  shelfGridState.set(grid,{items,bulkMode:false,scope});
  if(view) restoreShelfScrollView(box,view,{preferAnchor:true});
  app.state.libraryShelfAppendFrom=-1;
  app.state.libraryShelfPrunedLastCount=0;
  app.state.libraryShelfMetadataRenderLast={reused:items.length-changes.length,replaced:changes.length};
  box.classList.remove('novel-list-rendering');
  box.dispatchEvent?.(new CustomEvent('library-shelf-rendered',{detail:{pass:LIBRARY_SHELF_AUTOLOAD_PASS,source:options.source,requestSource:options.requestSource||''}}));
  return true;
}

function renderShelfAppendPage(app, box, items, options = {}) {
  const appendFrom = Math.max(0, Number(app.state.libraryShelfAppendFrom) || 0);
  const grid = box.querySelector?.('.library-shelf-grid');
  if (!grid || options.source !== 'shelf-load-more-complete' || appendFrom > items.length) return false;
  const prunedCount = Math.max(0, Number(app.state.libraryShelfPrunedLastCount) || 0);
  const existingCards = Array.from(grid.querySelectorAll?.('.library-shelf-card') || []);
  const beforeAppendScrollView = captureShelfScrollView(box);
  // v796: once the DOM budget starts pruning old rows, preserve the card that is
  // actually visible to the user. v795 selected existingCards[prunedCount], which
  // is normally far above the viewport at the bottom and could move the viewport
  // by a whole page after every append, making newly appended cards appear absent.
  const pruneScrollView = prunedCount > 0 ? captureShelfScrollView(box) : null;
  existingCards.slice(0, prunedCount).forEach(node => node.remove());
  items.slice(appendFrom).forEach(novel => grid.append(createShelfCard(app, novel)));
  if (!shelfGridMatchesItems(grid, items)) {
    // Incremental DOM append is an optimization, never the source of truth. If
    // the actual card sequence diverges from state, fall back to the bounded
    // full shelf render while preserving the visible anchor.
    options.shelfScrollView = options.shelfScrollView || beforeAppendScrollView;
    app.state.libraryShelfDomReconcileLast = {
      expectedCount:Array.isArray(items) ? items.length : 0,
      actualCount:grid.querySelectorAll?.('.library-shelf-card[data-novel-id]')?.length || 0,
      at:Date.now(),
      pass:LIBRARY_SHELF_DOM_RECONCILE_PASS
    };
    return false;
  }
  box.querySelectorAll?.('.library-shelf-load-more,.library-shelf-auto-loader,.library-shelf-end,.library-shelf-prune-notice').forEach(node => node.remove());
  const notice = createShelfPruneNotice(app);
  if (notice) box.insertBefore(notice, grid);
  box.append(createShelfFooter(app, items));
  if (pruneScrollView) restoreShelfScrollView(box, pruneScrollView, { preferAnchor:true });
  app.state.libraryShelfAppendFrom = -1;
  app.state.libraryShelfPrunedLastCount = 0;
  box.dataset.libraryShelfDomBudgetPass = LIBRARY_SHELF_DOM_BUDGET_PASS;
  box.classList.remove('novel-list-rendering');
  box.dispatchEvent?.(new CustomEvent('library-shelf-rendered', { detail:{ pass:LIBRARY_SHELF_AUTOLOAD_PASS, source:options.source || '', requestSource:options.requestSource || '' } }));
  return true;
}

export function renderLibraryShelfViewRuntime(app, box, options = {}, deps = {}) {
  app.api?.watchShelfCovers?.(box);
  deps.syncLibraryShelfChrome?.(app);
  box.classList.remove('library-explorer-active');
  box.classList.remove('library-virtual-active');
  delete box.dataset.libraryVirtualActive;
  box.classList.add('library-shelf-active');
  const items = Array.isArray(app.state.libraryShelfItems) ? app.state.libraryShelfItems : [];
  if ((options.source === 'metadata-item-patched' || (options.source === 'shelf-load-complete' && (options.requestSource === 'metadata-updated' || options.requestSource === 'recent-sync' || (app.isLocalLibrary && options.requestSource === 'local-catalog-change')))) && reconcileShelfMetadataCards(app,box,items,options)) {
    return {rendered:true,mode:'shelf',count:items.length,preserved:true,pass:LIBRARY_SHELF_RUNTIME_PASS};
  }
  if (options.source === 'library-settings-ready' && patchShelfSettingsCards(app,box.querySelector?.('.library-shelf-grid'),items)) {
    box.classList.remove('novel-list-rendering');
    box.dispatchEvent?.(new CustomEvent('library-shelf-rendered', {detail:{pass:LIBRARY_SHELF_AUTOLOAD_PASS,source:options.source}}));
    return {rendered:true,mode:'shelf',count:items.length,preserved:true,pass:LIBRARY_SHELF_RUNTIME_PASS};
  }
  if(items.length&&box.querySelector?.('.library-shelf-grid')&&['shelf-load-start','shelf-load-stale-preserved'].includes(options.source)){
    // Loading and an unsuccessful refresh do not change the cards. Keep the
    // actual DOM and live scroll position; only replace the paging status.
    box.querySelectorAll?.('.library-shelf-auto-loader,.library-shelf-end').forEach(node=>node.remove());
    box.append(createShelfFooter(app,items));
    box.classList.remove('novel-list-rendering');
    box.dispatchEvent?.(new CustomEvent('library-shelf-rendered',{detail:{source:options.source,requestSource:options.requestSource||''}}));
    return {rendered:true,mode:'shelf',count:items.length,preserved:true,pass:LIBRARY_SHELF_RUNTIME_PASS};
  }
  if (options.source === 'shelf-load-previous-start') {
    const previousLoader = box.querySelector?.('.library-shelf-previous-loader');
    if (previousLoader) {
      const label = previousLoader.querySelector?.('span:first-child');
      const button = previousLoader.querySelector?.('button[data-library-shelf-action="load-previous"]');
      if (label) label.textContent = '이전 작품을 불러오는 중…';
      if (button) { button.disabled = true; button.textContent = '불러오는 중…'; }
      box.classList.remove('novel-list-rendering');
      return { rendered:true, mode:'shelf', count:items.length, prependPending:true, pass:LIBRARY_SHELF_BIDIRECTIONAL_WINDOW_PASS };
    }
  }
  if (options.source === 'shelf-load-more-start') {
    const autoLoader = box.querySelector?.('.library-shelf-auto-loader');
    if (autoLoader) {
      autoLoader.classList.add('is-loading');
      const spinner = autoLoader.querySelector?.('.library-shelf-auto-loader-spinner');
      const label = autoLoader.querySelector?.('.library-shelf-auto-loader-label');
      const button = autoLoader.querySelector?.('button[data-library-shelf-action="load-more"]');
      if (spinner) spinner.hidden = false;
      if (label) label.textContent = '다음 작품을 불러오는 중…';
      if (button) { button.disabled = true; button.textContent = '불러오는 중…'; }
      box.classList.remove('novel-list-rendering');
      return { rendered:true, mode:'shelf', count:items.length, appendPending:true, pass:LIBRARY_SHELF_APPEND_RENDER_PASS };
    }
  }
  if (renderShelfAppendPage(app, box, items, options)) {
    return { rendered:true, mode:'shelf', count:items.length, appended:true, pass:LIBRARY_SHELF_APPEND_RENDER_PASS };
  }
  const fragment = document.createDocumentFragment();
  if (app.state.libraryShelfLoading && !items.length) {
    const skeleton = createEl('div', { class:'library-shelf-grid library-shelf-skeleton', 'aria-hidden':'true' });
    for (let i = 0; i < 8; i += 1) skeleton.append(createEl('div', { class:'library-shelf-card skeleton-card' }));
    fragment.append(skeleton);
  } else if (!items.length) {
    const hasSearch = !!String(app.state.libraryFilter || '').trim();
    const hasFilters = libraryShelfFilterCount(app.state.libraryShelfFilters) > 0;
    const scoped = validScope(app.state.libraryShelfScope) !== 'all';
    const recoveryActions = app.state.libraryShelfError ? [
      createEl('button', { class:'library-shelf-retry-btn', type:'button', dataset:{ libraryShelfAction:'retry' }, text:'다시 시도' })
    ] : [
      hasSearch ? createEl('button', { class:'library-shelf-retry-btn', type:'button', dataset:{ libraryShelfAction:'clear-search' }, text:'검색 지우기' }) : null,
      hasFilters ? createEl('button', { class:'library-shelf-retry-btn', type:'button', dataset:{ libraryShelfAction:'clear-filters' }, text:'필터 초기화' }) : null,
      (hasSearch || hasFilters || scoped) ? createEl('button', { class:'library-shelf-retry-btn', type:'button', dataset:{ libraryShelfAction:'show-all' }, text:'전체 보기' }) : null
    ].filter(Boolean);
    fragment.append(createEl('div', { class:'library-shelf-empty' }, [
      createEl('div', { class:'library-shelf-empty-icon', text:app.state.libraryShelfError ? '!' : '⌕' }),
      createEl('strong', { text:app.state.libraryShelfError ? '서재를 불러오지 못했습니다.' : '표시할 작품이 없습니다.' }),
      createEl('span', { text:app.state.libraryShelfError || (hasSearch || hasFilters ? '검색어나 필터 조건을 조정해 보세요.' : '다른 범위를 선택해 보세요.') }),
      recoveryActions.length ? createEl('div', { class:'library-empty-actions' }, recoveryActions) : null
    ]));
  } else {
    const bulkMode = app.state.libraryBulkSelectionMode === true;
    const grid = createEl('div', { class:'library-shelf-grid', role:bulkMode ? 'listbox' : 'list', 'aria-multiselectable':bulkMode ? 'true' : null, 'aria-label':bulkMode ? '여러 항목 선택' : '서재 작품 목록' });
    shelfGridState.set(grid,{items,bulkMode,scope:validScope(app.state.libraryShelfScope)});
    items.forEach((novel, index) => grid.append(createShelfCard(app, novel, { eagerCover:index < LIBRARY_SHELF_EAGER_COVER_COUNT, highPriorityCover:index < LIBRARY_SHELF_HIGH_PRIORITY_COVER_COUNT })));
    const notice = createShelfPruneNotice(app);
    if (notice) fragment.append(notice);
    fragment.append(grid);
    fragment.append(createShelfFooter(app, items));
  }
  box.replaceChildren(fragment);
  const shelfScrollRestored = options.shelfScrollView
    ? restoreShelfScrollView(box, options.shelfScrollView, { preferAnchor:options.source === 'shelf-load-previous-complete' })
    : false;
  app.state.libraryShelfAppendFrom = -1;
  app.state.libraryShelfPrunedLastCount = 0;
  box.dataset.libraryShelfDomBudgetPass = LIBRARY_SHELF_DOM_BUDGET_PASS;
  if (!shelfScrollRestored && options.followActive) {
    const activeCard = box.querySelector?.('.library-shelf-card.active');
    if (activeCard) {
      try { activeCard.scrollIntoView({ block:'center', inline:'nearest' }); } catch {}
    }
  } else if (!shelfScrollRestored && options.resetScroll) box.scrollTop = 0;
  box.classList.remove('novel-list-rendering');
  box.dispatchEvent?.(new CustomEvent('library-shelf-rendered', { detail:{ pass:LIBRARY_SHELF_AUTOLOAD_PASS, source:options.source || '', requestSource:options.requestSource || '' } }));
  return { rendered:true, mode:'shelf', count:items.length, pass:LIBRARY_SHELF_RUNTIME_PASS };
}
