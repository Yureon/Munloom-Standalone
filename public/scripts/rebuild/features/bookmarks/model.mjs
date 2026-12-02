import {createInternalChapterAnchor} from '../reader/internal-chapters.mjs';
import {secondaryComicBookmark} from '../reader/comic-logical-pages.mjs';
import { normalizeNovelUserTags, normalizeUserTagList, persistBookData } from '../../state/app-state.mjs';
import { captureSyncContext, abortedSyncResult } from '../sync/sync-context.mjs';
import {stageBookDataChanges} from '../sync/book-changes-pending.mjs';

export function currentSnapshot(app,{secondary=false}={}) {
  const c = app.state.current;
  if (!c) return null;
  app.reader.updateProgress();
  const address = secondary?secondaryComicBookmark(app):typeof app.reader.getViewportAddress === 'function' ? app.reader.getViewportAddress() : null;
  if(secondary&&!address)return null;
  const comicHalfCursor=secondary?address.comicHalfCursor:c.novel?.isComic===true?app.readerPages?.captureComicHalf?.(address):null;
  const chapterAnchor=address && createInternalChapterAnchor(app,address);
  return {
    ...(chapterAnchor || {}),
    ...(comicHalfCursor?{comicHalfCursor}:{}),
    id: `${c.novel.id}:${c.episode?.id || 'single'}:${address?.globalBlockIndex ?? c.chunk}:${comicHalfCursor?.side||'full'}:${Date.now()}`,
    novelId: c.novel.id,
    episodeId: c.episode?.id || null,
    episodeIdx: c.episodeIdx || 0,
    chunk: c.novel?.isComic===true&&Number.isSafeInteger(address?.chunk)?address.chunk:c.chunk,
    totalChunks: c.totalChunks,
    ratio: secondary?0:c.ratio || 0,
    documentRatio: address?.documentRatio,
    ...(Number.isSafeInteger(address?.fileCharIndex)?{fileCharIndex:address.fileCharIndex}:{}),
    globalBlockIndex: address?.globalBlockIndex,
    blockIndex: address?.blockIndex,
    charIndex: address?.charIndex,
    novelTitle: String(c.novel?.title || c.novel?.fileName || '').trim(),
    episodeTitle: c.episode ? String(c.episode?.title || c.episode?.fileName || c.title || '').trim() : '',
    title: c.title,
    note: '',
    ts: Date.now(),
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
}

export const SHARED_BOOK_DATA_SYNC_PASS = 'v585-shared-book-data-sync-pass';

export async function persistAndSync(app, { onlyIfChanged = false, fields = ['bookmarks'], recentChanges = null, recentState = app.state.recents, pendingRecent=false, removeFavoriteIds = [], bookmarkDelta=null, favoriteDelta=null } = {}) {
  try{if(!app.isLocalLibrary)stageBookDataChanges(app.state,fields,{}, { removeFavoriteIds });}catch(error){return{synced:false,reason:'book-data-not-staged',error};}
  if (app.isLocalLibrary) {
    // Journal synchronously before the first await. The compatibility cache
    // is written after commit, instead of serializing the same field twice.
    const persist=app.localBookEdit||((await import('../../local/book-data.mjs')).persistLocalBookEdit);
    return {...await persist(app,fields,recentChanges,bookmarkDelta,favoriteDelta),pass:SHARED_BOOK_DATA_SYNC_PASS};
  }
  persistBookData(app.state);
  if (!app?.state?.shared || typeof app?.api?.putShared !== 'function') {
    return Promise.resolve({ synced:false, reason:'shared-not-ready', pass:SHARED_BOOK_DATA_SYNC_PASS });
  }
  const context = captureSyncContext(app);
  const { mergeSharedPatch, putSharedPatch } = await import('../sync/shared-state-write.mjs');
  if (!context.isCurrent()) return abortedSyncResult();
  const readers = {
    bookmarks: () => app.state.bookmarks,
    recents: () => app.state.recents,
    favorites: () => Array.from(app.state.favorites),
    userTags: () => normalizeUserTagList(app.state.userTags),
    novelUserTags: () => normalizeNovelUserTags(app.state.novelUserTags, app.state.userTags)
  };
  const buildPatch = () => Object.fromEntries(fields.filter(key => readers[key] && !(key === 'recents' && recentChanges)).map(key => [key, readers[key]() ]));
  const recentsAtStart = recentState;
  const changes = recentChanges ? JSON.parse(JSON.stringify(recentChanges)) : null;
  const optimistic=buildPatch();delete optimistic.favorites;delete optimistic.bookmarks;
  app.state.shared = mergeSharedPatch(app.state.shared, { ...optimistic, updatedAt:Date.now() });
  const previous = app.state.sharedBookDataSyncRequest || Promise.resolve();
  const request = Promise.resolve(previous).catch(()=>null).then(async()=>{
    if (!context.isCurrent()) return abortedSyncResult();
    const latest = buildPatch();
    if (changes) latest.recentChanges = changes;
    const signature = JSON.stringify(latest);
    if (onlyIfChanged && app.state.sharedBookDataLastSyncedSignature === signature) {
      return { synced:true, reason:'unchanged', pass:SHARED_BOOK_DATA_SYNC_PASS };
    }
    try {
      let result = await putSharedPatch(app, latest, {pendingRecent});
      if (!context.isCurrent()) return abortedSyncResult();
      if (changes && result?.synced === true && Number(result.sharedVersion)>=Number(app.state.sharedVersion || 0) && app.state.recents === recentsAtStart && Array.isArray(result.shared?.recents)) {
        app.state.recents = result.shared.recents;
        persistBookData(app.state);
      }
      if (result?.synced === true) app.state.sharedBookDataLastSyncedSignature = signature;
      else app.state.sharedBookDataLastSyncedSignature = '';
      return { synced:result?.synced !== false, reason:result?.reason || '', rejected:result?.rejected===true, error:result?.error, shared:app.state.shared, pass:SHARED_BOOK_DATA_SYNC_PASS };
    } catch (error) {
      if (!context.isCurrent()) return abortedSyncResult();
      app.state.sharedBookDataLastSyncedSignature = '';
      return { synced:false, reason:'request-failed', error, pass:SHARED_BOOK_DATA_SYNC_PASS };
    }
  });
  app.state.sharedBookDataSyncRequest = request;
  return request.finally(()=>{
    if (!context.isCurrent()) return;
    if (app.state.sharedBookDataSyncRequest === request) app.state.sharedBookDataSyncRequest = null;
  });
}
