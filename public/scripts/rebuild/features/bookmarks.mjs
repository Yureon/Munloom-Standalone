import {secondaryComicBookmark} from './reader/comic-logical-pages.mjs';
import { downloadTextFile } from '../core/utils.mjs';
import { actionToast, toast } from './ui.mjs';
import { showConfirmDialog, showPromptDialog } from './ui/dialog-prompts.mjs';
import { openOptionsFromSnapshot } from './library-paths.mjs';
import { renderVirtual } from './reader/virtual-layout.mjs';
import { currentSnapshot, persistAndSync } from './bookmarks/model.mjs';
import { renderBookmarks as renderBookmarkList } from './bookmarks/bookmark-view.mjs';
import {captureSyncContext} from './sync/sync-context.mjs';
import {normalizeComicHalfCursor,imageDisplayPrefs,readerControlPrefs} from './reader/control-prefs.mjs';

export function installBookmarks(app) {
  app.bookmarksCleanup?.();
  const disposers = [];
  const on = (target, type, handler, options) => {
    if (!target) return;
    target.addEventListener(type, handler, options);
    disposers.push(() => target.removeEventListener(type, handler, options));
  };

  app.bookmarks = {
    addCurrent: () => addCurrentBookmark(app),
    addSecondary: () => addCurrentBookmark(app,{secondary:true}),
    addHighlight: mark => addHighlight(app,mark),
    render: () => renderBookmarks(app),
    persist: options => persistAndSync(app, options),
    goto: bookmark => gotoBookmark(app, bookmark)
  };

  on(app.els.bookmarkBtn, 'click', () => {
    renderBookmarks(app);
    app.openLayer('bookmarkOverlay');
  });
  on(app.els.bookmarkClose, 'click', () => app.closeLayer('bookmarkOverlay'));
  on(app.els.bookmarkAddCurrent, 'click', () => addCurrentBookmark(app));
  const secondary=app.els.bookmarkAddCurrent?.ownerDocument?.createElement('button');
  if(secondary){secondary.type='button';secondary.className='bm-btn';secondary.id='bookmark-add-secondary';secondary.textContent='두 번째 페이지 저장';secondary.hidden=true;app.els.bookmarkAddCurrent.after(secondary);app.bookmarks.secondaryButton=secondary;on(secondary,'click',()=>addCurrentBookmark(app,{secondary:true}));disposers.push(()=>secondary.remove());}
  on(app.els.bookmarkPrevCurrent, 'click', () => stepBookmark(app, -1));
  on(app.els.bookmarkNextCurrent, 'click', () => stepBookmark(app, 1));
  on(app.els.bookmarkClearAll, 'click', async () => {
    if (!await showConfirmDialog({ title:'북마크 전체 삭제', message:'북마크를 모두 삭제할까요?', confirmLabel:'삭제', danger:true })) return;
    app.state.bookmarks = [];
    refreshHighlights(app);
    persistAndSync(app);
    renderBookmarks(app);
  });

  app.bookmarksCleanup = () => disposers.splice(0).forEach(dispose => {
    try { dispose(); } catch {}
  });
}

const MAX_BOOKMARKS = 1000;

export function sameBookmarkPosition(left, right,{exactBlock=false}={}) {
  if (!left || !right) return false;
  if (String(left.novelId || '') !== String(right.novelId || '')) return false;
  if (String(left.episodeId || '') !== String(right.episodeId || '')) return false;
  const aHalf=normalizeComicHalfCursor(left.comicHalfCursor),bHalf=normalizeComicHalfCursor(right.comicHalfCursor);
  if(aHalf||bHalf)return !!aHalf&&!!bHalf&&aHalf.id===bHalf.id&&aHalf.contentHash===bHalf.contentHash&&aHalf.side===bHalf.side;
  const aBlock = Number(left.globalBlockIndex);
  const bBlock = Number(right.globalBlockIndex);
  if (Number.isFinite(aBlock) && Number.isFinite(bBlock)) return Math.abs(aBlock - bBlock) <= (exactBlock?0:1);
  const aRatio = Number(left.documentRatio);
  const bRatio = Number(right.documentRatio);
  if (Number.isFinite(aRatio) && Number.isFinite(bRatio)) return Math.abs(aRatio - bRatio) <= 0.001;
  return Number(left.chunk) === Number(right.chunk) && Math.abs(Number(left.ratio || 0) - Number(right.ratio || 0)) <= 0.01;
}

function addCurrentBookmark(app,options={}) {
  const bm = currentSnapshot(app,options);
  if (!bm) return toast(app, 'info', '북마크', '먼저 작품을 열어주세요.');
  const list = Array.isArray(app.state.bookmarks) ? app.state.bookmarks : [];
  const duplicate = list.find(item => !item.highlight && sameBookmarkPosition(item, bm,{exactBlock:app.state.current?.novel?.isComic===true}));
  if (duplicate) {
    return actionToast(app, 'info', '이미 저장된 위치', '같거나 매우 가까운 위치의 북마크가 있습니다. 기존 항목을 갱신하거나 별도 북마크로 저장할 수 있습니다.', {
      timeout:12000,
      dismissible:true,
      actions:[
        {
          label:'기존 북마크 갱신',
          onAction:() => {
            const current=app.state.bookmarks||[],previous=current.find(item=>item.id===duplicate.id);
            const updated={ ...duplicate, ...bm, id:duplicate.id, note:previous?.note || duplicate.note || '', ts:Date.now(), updatedAt:Date.now() };
            app.state.bookmarks = [updated,...current.filter(item => item.id !== duplicate.id)];
            persistAndSync(app,{bookmarkDelta:{before:previous?[previous]:[],after:[updated]}}); renderBookmarks(app);
          }
        },
        {
          label:'그래도 새로 저장',
          onAction:() => saveNewBookmark(app, bm, list)
        }
      ]
    });
  }
  return saveNewBookmark(app, bm, list);
}


async function addHighlight(app, mark) {
  const current = app.state.current;
  const context = captureSyncContext(app);
  const note = await showPromptDialog({ title:'하이라이트·메모', message:mark.highlight.quote, messageIsUserContent:true, placeholder:'메모를 입력하세요.', confirmLabel:'저장' });
  if (note == null || !context.isCurrent() || app.state.current !== current || current.contentHash !== mark.highlight.hash) return false;
  const same = app.state.bookmarks.find(item => item.novelId === current.novel.id
    && (item.episodeId || null) === (current.episode?.id || null)
    && item.highlight?.hash === mark.highlight.hash && item.highlight.start === mark.highlight.start && item.highlight.end === mark.highlight.end);
  if (same) {
    const updated={...same,note:String(note).trim().slice(0,500),updatedAt:Date.now()};
    app.state.bookmarks = app.state.bookmarks.map(item => item === same ? updated : item);
    persistAndSync(app,{bookmarkDelta:{before:[same],after:[updated]}});
    renderBookmarks(app);
    return true;
  }
  const id=globalThis.crypto?.randomUUID?.() || Date.now()+'-'+Math.random().toString(16).slice(2);
  return saveNewBookmark(app,{...currentSnapshot(app),...mark,id:'highlight-'+id,note:String(note).trim().slice(0,500)});
}

function refreshHighlights(app) {
  if (app.state.current) renderVirtual(app,{force:true});
}

async function saveNewBookmark(app, bm, list = []) {
  const context=captureSyncContext(app);
  const current = Array.isArray(app.state.bookmarks) ? app.state.bookmarks : list;
  if (current.length >= MAX_BOOKMARKS) {
    return actionToast(app, 'error', '북마크 한도 도달', `북마크가 ${MAX_BOOKMARKS.toLocaleString()}개입니다. 정리하거나 내보낸 뒤 다시 저장하세요.`, {
      timeout:0,
      dismissible:true,
      actions:[
        { label:'북마크 열기', closeOnSuccess:true, onAction:() => { renderBookmarks(app); app.openLayer?.('bookmarkOverlay'); } },
        { label:'내보내기', closeOnSuccess:false, onAction:() => { exportBookmarks(app); toast(app, 'success', '북마크 내보내기', '북마크 JSON 파일을 저장했습니다.'); } }
      ]
    });
  }
  app.state.bookmarks = [bm, ...current];
  if (bm.highlight) refreshHighlights(app);
  const saved=persistAndSync(app,{bookmarkDelta:{before:[],after:[bm]}});
  renderBookmarks(app);
  const result=await saved;
  if(!context.isCurrent())return false;
  if(result?.reason==='local-write-pending')return false;
  if(result?.rejected||result?.reason==='book-data-not-staged'){renderBookmarks(app);toast(app,'error','북마크 저장',result.error?.message||'서버 동기화에 실패했습니다.');return false;}
  toast(app, result?.synced?'success':'info', '북마크 저장', result?.synced?`${bm.title || '현재 위치'} · ${app.state.bookmarks.length}/${MAX_BOOKMARKS}`:'서버 저장 대기 · 연결 복구 시 다시 저장');
  return true;
}

function renderBookmarks(app) {
  if(app.bookmarks?.secondaryButton)app.bookmarks.secondaryButton.hidden=!secondaryComicBookmark(app);
  renderBookmarkList(app, {
    gotoBookmark: bm => gotoBookmark(app, bm),
    removeBookmark: id => removeBookmark(app, id),
    editBookmarkNote: bm => editBookmarkNote(app, bm)
  });
}

function removeBookmark(app, id) {
  const before = Array.isArray(app.state.bookmarks) ? app.state.bookmarks : [];
  const index = before.findIndex(item => item.id === id);
  if (index < 0) return;
  const removed = before[index];
  app.state.bookmarks = before.filter(x => x.id !== id);
  if (removed.highlight) refreshHighlights(app);
  persistAndSync(app,{bookmarkDelta:{before:[removed],after:[]}});
  renderBookmarks(app);
  actionToast(app, 'info', '북마크 삭제', removed.title || '북마크를 삭제했습니다.', {
    label:'실행 취소', timeout:8000,
    onAction:() => {
      const current = Array.isArray(app.state.bookmarks) ? app.state.bookmarks : [];
      if (current.length >= MAX_BOOKMARKS) {
        toast(app, 'error', '실행 취소 불가', `북마크가 이미 ${MAX_BOOKMARKS.toLocaleString()}개라 삭제한 항목을 자동으로 되돌리지 않았습니다.`);
        return;
      }
      const next = [...current];
      next.splice(Math.min(index, next.length), 0, removed);
      app.state.bookmarks = next;
      if (removed.highlight) refreshHighlights(app);
      persistAndSync(app,{bookmarkDelta:{before:[],after:[removed]}}); renderBookmarks(app);
    }
  });
}

async function editBookmarkNote(app, bm) {
  if (!bm?.id) return;
  const note = await showPromptDialog({ title:'북마크 메모', message:bm.highlight?.quote || bm.title || '북마크', messageIsUserContent:!!bm.highlight, value:String(bm.note || ''), placeholder:'메모를 입력하세요.', confirmLabel:'저장' });
  if (note == null) return;
  const previous=(app.state.bookmarks||[]).find(item=>item.id===bm.id);if(!previous)return;
  const updated={...previous,note:String(note).trim().slice(0,500),updatedAt:Date.now()};
  app.state.bookmarks = app.state.bookmarks.map(item=>item.id===bm.id?updated:item);
  persistAndSync(app,{bookmarkDelta:{before:[previous],after:[updated]}}); renderBookmarks(app);
}

async function gotoBookmark(app, bm) {
  const context=captureSyncContext(app);
  const intent=app.bookmarkOpenIntent=(app.bookmarkOpenIntent||0)+1;
  const active=()=>intent===app.bookmarkOpenIntent&&context.isCurrent();
  let novel = app.state.novelById.get(bm.novelId);
  if(!novel && app.library?.ensureNovelLoaded) {
    try { novel=await app.library.ensureNovelLoaded(bm.novelId); }
    catch(error) {
      if(!active())return;
      if(Number(error?.status || error?.statusCode)!==404)
        return toast(app,'error','북마크 이동 실패',error.message || '작품 정보를 불러오지 못했습니다.');
    }
  }
  if(!active())return;
  if(!novel && bm.chapterAnchor && bm.workKey) {
    const matches=[...app.state.novelById.values()].filter(candidate=>candidate.workKey===bm.workKey);
    if(matches.length===1)novel=matches[0];
  }
  if (!novel) return toast(app, 'error', '북마크 이동 실패', '목록에서 작품을 찾지 못했습니다.');
  const opened=await app.reader.openNovel(novel, openOptionsFromSnapshot({
    episodeId:bm.episodeId || null,novelId:bm.novelId,fileCharIndex:bm.fileCharIndex,bookmarkJump:true
  }, bm));
  if(opened&&active())app.closeLayer('bookmarkOverlay');
}

async function stepBookmark(app, dir) {
  const c = app.state.current;
  if (!c) return;
  const list = app.state.bookmarks
    .filter(bm => bm.novelId === c.novel.id && (bm.episodeId || null) === (c.episode?.id || null));
  if (!list.length) return toast(app, 'info', '북마크', '현재 작품의 북마크가 없습니다.');
  const address = app.reader.getViewportAddress?.();
  const cursor=app.readerPages?.captureComicHalf?.(address);
  const position={...address,chunk:address?.chunk??c.chunk,ratio:address?.ratio??c.ratio,comicHalfCursor:cursor};
  const profile=imageDisplayPrefs(app),controls=readerControlPrefs(app);
  const split=c.novel?.isComic===true&&profile.imageSplit&&app.els.reader?.ownerDocument?.defaultView?.CSS?.supports('object-view-box','inset(1%)');
  const target=selectRelativeBookmark(list,position,dir,{contentHash:split?c.contentHash:null,direction:profile.imageDirection});
  await gotoBookmark(app, target);
}

export function exportBookmarks(app) {
  downloadTextFile('txt-reader-bookmarks.json', JSON.stringify(app.state.bookmarks || [], null, 2));
}

// Compare physical coordinates first, then the revision-bound logical side.
// Do not encode halves as fractional block numbers: large blocks and legacy
// ratio fallbacks must not introduce ordering collisions.
export function selectRelativeBookmark(list,position,dir,{contentHash=null,direction='ltr'}={}) {
  const rank=bm=>{const half=normalizeComicHalfCursor(bm?.comicHalfCursor);return half&&half.contentHash===contentHash?((half.side==='right')===(direction==='rtl')?0:1):0;};
  const compare=(a,b)=>{
    const physical=bookmarkOrder(a)-bookmarkOrder(b);
    if(physical)return physical;
    return rank(a)-rank(b);
  };
  const ordered=[...list].sort(compare);
  if(dir>0)return ordered.find(b=>compare(b,position)>0)||ordered[0];
  return ordered.reverse().find(b=>compare(b,position)<0)||ordered[0];
}
function bookmarkOrder(bm) {
  if (bm.globalBlockIndex!=null && bm.globalBlockIndex!=='' && Number.isFinite(Number(bm.globalBlockIndex))) return Number(bm.globalBlockIndex);
  return (Number(bm.chunk) || 1) + (Number(bm.ratio) || 0);
}
