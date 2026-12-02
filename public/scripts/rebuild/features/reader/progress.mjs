import { readerControlPrefs } from './control-prefs.mjs';
import {cachedComicPageIndex,comicLogicalPageAt} from './comic-logical-pages.mjs';
import { clamp, formatPercent } from '../../core/utils.mjs';
import { getStorageScope } from '../../core/storage.mjs';
import { captureSyncContext, abortedSyncResult } from '../sync/sync-context.mjs';
import {recordPendingRecentOpen} from '../sync/recent-open-pending.mjs';
import {createInternalChapterAnchor} from './internal-chapters.mjs';
import {chapterAt} from './chapter-anchors.mjs';
import {chapterNavigation} from './chapter-navigation.mjs';
import {activeChapterView,chapterViewProgress} from './chapter-view.mjs';
import { persistProgress } from '../../state/app-state.mjs';
import { getChunkViewportState, getViewportAddress } from './virtual-layout.mjs';
import { chunkStateToDocumentRatio, episodeRatioToFolderDocumentRatio, formatDocumentPosition } from './coordinates.mjs';
import { scheduleSafeAreaCollisionFit } from '../ui/viewport-fit.mjs';
import { actionToast, setUiText, setUiAttribute } from '../ui.mjs';
import { openOptionsFromSnapshot } from '../library-paths.mjs';

export const READER_LIVE_SCROLL_PROGRESS_PASS = 'v464-reader-live-scroll-progress-pass';
export const READER_COORDINATE_POLICY_V470_PASS = 'v470-reader-coordinate-policy-pass';
export const READER_SLIDER_FILE_CHAR_PROGRESS_PASS = 'v485-reader-slider-file-char-progress-pass';
export const READER_SLIDER_COAST_THUMB_SETTLE_PASS = 'v485-reader-slider-coast-thumb-settle-pass';
export const READER_PROGRESS_COORDINATE_SCOPE_FIX_PASS = 'v486-reader-progress-coordinate-scope-fix-pass';
export const READER_PROGRESS_DATASET_GUARD_PASS = 'v489-reader-progress-dataset-guard-pass';
export const READER_NAV_TERMINAL_PROGRESS_SYNC_PASS = 'v514-reader-nav-terminal-progress-sync-pass';

// Preserve live coordinate calculations while avoiding identical DOM writes.
function setProgressValue(target, key, value) {
  if (target && target[key] !== value) target[key] = value;
}

export function updateNav(app, context = {}) {
  const c = app.state.current;
  app.internalChapterControls?.updateButton?.();
  if (!c) return;
  const chunkState = context.chunkState || getChunkViewportState(app);
  const address = context.address || getViewportAddress(app);
  const rawLocalDocRatio = address.documentRatio ?? chunkStateToDocumentRatio(app, chunkState.chunk, chunkState.ratio);
  const displayAddress = resolveNavTerminalProgressAddress(app, address, rawLocalDocRatio, chunkState);
  const localDocRatio = displayAddress.documentRatio ?? rawLocalDocRatio;
  const sliderProgress = resolveNavSliderProgress(app, displayAddress, localDocRatio);
  const chapterRatio=c.chapterView?chapterViewProgress(c,displayAddress):null;
  const sliderRatio = chapterRatio ?? sliderProgress.ratio;
  const internal=chapterAt(c.internalChapters,(c.internalChapters?.chunkBounds?.[Number(address.chunk || c.chunk)-1]?.[0] || 0)+Number(address.charIndex || 0));
  const chapters=chapterNavigation(c,address);
  const prefix = c.episode ? `${c.episodeIdx + 1}/${c.novel.episodes.length}화 · ` : internal ? `EP.${internal.number} · ` : '';
  if (app.els.navInfo) {
    const index=cachedComicPageIndex(app),leaf=index?comicLogicalPageAt(index,address.globalBlockIndex,app.readerPages?.captureComicHalf?.(address)):null;
    setUiText(app.els.navInfo, leaf?`${leaf.number}/${index.leaves.length}p`:`${prefix}${chapterRatio!=null?formatPercent(chapterRatio,1):formatDocumentPosition(app, { ...displayAddress, documentRatio: localDocRatio })}`);
    if (app.els.navInfo.dataset) setProgressValue(app.els.navInfo.dataset, 'readerLiveScrollProgressPass', READER_LIVE_SCROLL_PROGRESS_PASS);
    const navTitle = chapters ? (chapters.chapter ? `EP.${chapters.chapter.number} · ${chapters.chapter.title} (${chapters.ordinal}/${chapters.index.chapters.length}화) · 목차 열기` : '화 목차 열기') : '위치 이동';
    setUiAttribute(app.els.navInfo, 'title', navTitle);
    setUiAttribute(app.els.navInfo, 'aria-label', chapters ? navTitle : '현재 위치 보기 및 위치 이동 열기');
  }
  if (app.els.navSlider) {
    setProgressValue(app.els.navSlider, 'min', '0');
    setProgressValue(app.els.navSlider, 'max', '1000');
    setProgressValue(app.els.navSlider, 'step', '1');
    const holdSlider = shouldHoldNavSliderDuringTouchCoast(app, sliderRatio);
    if (app.state.navSliderSeeking !== true && !holdSlider) setProgressValue(app.els.navSlider, 'value', String(Math.round(clamp(sliderRatio, 0, 1) * 1000)));
    setUiAttribute(app.els.navSlider, 'title', c.episode || chapterRatio!=null ? `현재 화 위치 ${formatPercent(sliderRatio, 1)}` : `위치 ${formatPercent(sliderRatio, 1)}`);
    if (app.els.navSlider.dataset) {
      setProgressValue(app.els.navSlider.dataset, 'readerLiveScrollProgressPass', READER_LIVE_SCROLL_PROGRESS_PASS);
      setProgressValue(app.els.navSlider.dataset, 'readerCoordinatePolicyPass', READER_COORDINATE_POLICY_V470_PASS);
      setProgressValue(app.els.navSlider.dataset, 'readerSliderScope', c.episode || chapterRatio!=null ? 'current-episode' : 'single-document');
      setProgressValue(app.els.navSlider.dataset, 'readerSliderProgressSource', sliderProgress.source);
      setProgressValue(app.els.navSlider.dataset, 'readerSliderFileCharProgressPass', sliderProgress.fileChar ? READER_SLIDER_FILE_CHAR_PROGRESS_PASS : '');
      setProgressValue(app.els.navSlider.dataset, 'readerSliderCoastThumbSettlePass', holdSlider ? READER_SLIDER_COAST_THUMB_SETTLE_PASS : '');
      setProgressValue(app.els.navSlider.dataset, 'readerProgressDatasetGuardPass', READER_PROGRESS_DATASET_GUARD_PASS);
      setProgressValue(app.els.navSlider.dataset, 'readerNavTerminalProgressSyncPass', app.state.lastReaderNavTerminalProgressSync?.pass || '');
    }
  }
  const chunk = chunkState.chunk;
  const paged = readerControlPrefs(app).readerReadingMode === 'paged';
  if(chapters) {
    for(const [button,target,direction] of [[app.els.prevBtn,chapters.previous,'이전'],[app.els.nextBtn,chapters.next,'다음']]) {
      if(!button)continue;
      setProgressValue(button,'disabled',!target || app.state.readerChapterNavigationPending?.current===c);setUiText(button,direction==='이전'?'← 이전 화':'다음 화 →');
      const title = target?`${direction} 화: EP.${target.number} · ${target.title}`:`${direction} 화 없음`;
      setUiAttribute(button,'title',title);
      setUiAttribute(button,'aria-label',title);
    }
    return;
  }
  if(app.els.prevBtn){setUiText(app.els.prevBtn,'← 이전');setUiAttribute(app.els.prevBtn,'title',paged?'이전 페이지':'이전');}
  if(app.els.nextBtn){setUiText(app.els.nextBtn,'다음 →');setUiAttribute(app.els.nextBtn,'title',paged?'다음 페이지':'다음');}
  if (paged) {
    const canHalf=dir=>app.readerPages?.canStepComicHalf?.(dir)===true;
    const loaded = Array.from(app.state.loadedChunks?.keys?.() || []).map(Number);
    const reader = app.els.reader;
    if (app.els.prevBtn) setProgressValue(app.els.prevBtn, 'disabled', !canHalf(-1) && reader.scrollTop <= 1 && Math.min(...loaded,chunk) <= 1 && (!c.episode || c.episodeIdx <= 0));
    if (app.els.nextBtn) setProgressValue(app.els.nextBtn, 'disabled', !canHalf(1) && (app.readerPages?.isAtEnd?.() || (Number(readerControlPrefs(app).readerPageCount)!==2 && reader.scrollHeight-reader.clientHeight-reader.scrollTop <= 1)) && Math.max(...loaded,chunk) >= c.totalChunks && (!c.episode || c.episodeIdx >= c.novel.episodes.length-1));
  } else {
    if (app.els.prevBtn) setProgressValue(app.els.prevBtn, 'disabled', chunk <= 1 && (!c.episode || c.episodeIdx <= 0));
    if (app.els.nextBtn) setProgressValue(app.els.nextBtn, 'disabled', chunk >= c.totalChunks && (!c.episode || c.episodeIdx >= c.novel.episodes.length - 1));
  }
  setUiAttribute(app.els.prevBtn,'aria-label',paged ? '이전 페이지' : '이전');
  setUiAttribute(app.els.nextBtn,'aria-label',paged ? '다음 페이지' : '다음');
}

export const READER_SAFE_AREA_MULTI_FILE_OVERALL_PROGRESS_PASS = 'v429-safe-area-multi-file-overall-progress-pass';
export const READER_SAFE_AREA_MULTI_FILE_STRICT_FOLDER_PROGRESS_PASS = 'v455-safe-area-multi-file-strict-folder-progress-pass';
export const READER_SAFE_REMAINING_STABLE_ESTIMATE_PASS = 'v465-safe-remaining-stable-estimate-pass';
export const READER_SAFE_AREA_MULTI_FILE_BODY_PROGRESS_PASS = 'v446-safe-area-multi-file-body-progress-pass';
export const READER_SAFE_AREA_MULTI_FILE_NULL_MANIFEST_FALLBACK_PASS = 'v446-safe-area-multi-file-null-manifest-fallback-pass';
export const READER_SAFE_AREA_TOTAL_CONTENT_PROGRESS_PASS = 'v839-safe-area-total-content-progress-pass';

export function updateProgressFromViewport(app) {
  const c = app.state.current;
  if (!c) return;
  const chunkState = getChunkViewportState(app);
  const { chunk, ratio } = chunkState;
  c.chunk = clamp(chunk, 1, c.totalChunks);
  c.ratio = clamp(ratio, 0, 1);
  const address = getViewportAddress(app);
  updateNav(app, { chunkState, address });
  if (app.els.safeProgress) {
    const chunkLocalRatio = chunkStateToDocumentRatio(app, c.chunk, c.ratio);
    const displayAddress = resolveNavTerminalProgressAddress(app, address, chunkLocalRatio, { chunk, ratio });
    const localRatio = resolveSafeAreaLocalRatio(app, displayAddress, chunkLocalRatio);
    const sliderProgress = resolveNavSliderProgress(app, displayAddress, localRatio);
    const sliderRatio = sliderProgress.ratio;
    const overallRatio = getFolderDocumentRatio(app, localRatio);
    const displayRatio = getSafeAreaDisplayRatio(app, localRatio, overallRatio, displayAddress);
    const progressChanged = setUiText(app.els.safeProgress, formatSafeProgress(app, displayRatio));
    setProgressValue(app.els.safeProgress.dataset, 'safeProgressScope', c.novel?.isMultiFile && c.episode ? 'folder-document' : 'document');
    setProgressValue(app.els.safeProgress.dataset, 'readerLiveScrollProgressPass', READER_LIVE_SCROLL_PROGRESS_PASS);
    setProgressValue(app.els.safeProgress.dataset, 'readerCoordinatePolicyPass', READER_COORDINATE_POLICY_V470_PASS);
    setProgressValue(app.els.safeProgress.dataset, 'readerSafeAreaTotalContentProgressPass', READER_SAFE_AREA_TOTAL_CONTENT_PROGRESS_PASS);
    app.state.lastReaderCoordinatePolicy = {
      pass: READER_COORDINATE_POLICY_V470_PASS,
      safeAreaScope: app.els.safeProgress.dataset.safeProgressScope,
      sliderScope: c.episode ? 'current-episode' : 'single-document',
      resumeScope: c.episode ? 'episode-local' : 'document',
      localRatio,
      folderRatio: overallRatio,
      displayRatio,
      sliderRatio,
      sliderProgressSource: sliderProgress.source,
      sliderFileCharProgress: !!sliderProgress.fileChar,
      progressPass: READER_SAFE_AREA_TOTAL_CONTENT_PROGRESS_PASS,
      progressBasis: address?.fileCharDocumentRatio != null && Number.isFinite(Number(address.fileCharDocumentRatio)) ? 'file-char/total-content' : 'document-ratio/fallback',
      at: Date.now()
    };
    if (progressChanged) scheduleSafeAreaCollisionFit(app, 'safe-progress-update');
  }
  return { chunkState, address };
}

export function snapshotProgress(app) {
  const c = app.state.current;
  if (!c) return null;
  const { address, chunkState } = updateProgressFromViewport(app);
  const rawLocalDocumentRatio = address.documentRatio ?? chunkStateToDocumentRatio(app, chunkState.chunk, chunkState.ratio);
  const displayAddress = resolveNavTerminalProgressAddress(app, address, rawLocalDocumentRatio, chunkState);
  const localDocumentRatio = clamp(displayAddress.documentRatio ?? rawLocalDocumentRatio, 0, 1);
  const overallDocumentRatio = getFolderDocumentRatio(app, localDocumentRatio);
  const novelTitle = String(c.novel?.title || c.novel?.fileName || '').trim();
  const episodeTitle = String(c.episode?.title || c.episode?.fileName || c.title || '').trim();
  const comicHalfCursor=c.novel?.isComic===true?app.readerPages?.captureComicHalf?.(address):null;
  return {
    ...createInternalChapterAnchor(app,displayAddress),
    ...(comicHalfCursor?{comicHalfCursor}:{}),
    novelId: c.novel.id,
    episodeId: c.episode?.id || null,
    novelTitle,
    episodeTitle:c.episode ? episodeTitle : '',
    title:c.episode && novelTitle && episodeTitle && novelTitle !== episodeTitle ? `${novelTitle} · ${episodeTitle}` : (episodeTitle || novelTitle),
    episodeIdx: c.episodeIdx || 0,
    chunk: c.novel?.isComic && Number.isSafeInteger(address.chunk) ? address.chunk : c.chunk,
    totalChunks: c.totalChunks,
    ratio: c.ratio,
    globalBlockIndex: displayAddress.globalBlockIndex,
    blockIndex: displayAddress.blockIndex,
    charIndex: displayAddress.charIndex,
    fileCharIndex: displayAddress.fileCharIndex != null && displayAddress.fileCharIndex !== '' && Number.isFinite(Number(displayAddress.fileCharIndex)) ? Math.round(Number(displayAddress.fileCharIndex)) : null,
    episodeDocumentRatio: localDocumentRatio,
    documentRatio: c.episode ? overallDocumentRatio : localDocumentRatio,
    ts: Date.now(),
    sourceDeviceId: app.state.deviceId,
    sourceDeviceName: app.state.deviceName,
    sourceSavedAt: Date.now(),
    coordinatePolicyPass: READER_COORDINATE_POLICY_V470_PASS,
      progressCoordinateScopeFixPass: READER_PROGRESS_COORDINATE_SCOPE_FIX_PASS
  };
}

export const READER_PROGRESS_DELTA_SYNC_PASS = 'v612-reader-progress-delta-sync-pass';
export const READER_PROGRESS_DUPLICATE_COALESCE_PASS = 'v612-reader-progress-duplicate-coalesce-pass';
export const READER_PROGRESS_RETRY_POLICY_PASS = 'v612-reader-progress-retry-policy-pass';

function progressSnapshotSignature(snapshot) {
  if (!snapshot) return '';
  return [
    snapshot.novelId || '', snapshot.episodeId || 'single', snapshot.chunk || 1,
    Number(snapshot.ratio || 0).toFixed(4), snapshot.globalBlockIndex ?? '',
    snapshot.blockIndex ?? '', snapshot.charIndex ?? '', snapshot.fileCharIndex ?? '', snapshot.chapterAnchor?.contentHash || '', snapshot.chapterAnchor?.number ?? '', snapshot.chapterAnchor?.offset ?? '',
    snapshot.chapterAnchor?.illustration ? JSON.stringify([snapshot.chapterAnchor.illustration.id,Number(snapshot.chapterAnchor.illustration.ratio).toFixed(6)]) : '',
    Number.isFinite(snapshot.chapterAnchor?.viewportY)?snapshot.chapterAnchor.viewportY.toFixed(1):'',
    snapshot.comicHalfCursor?JSON.stringify(snapshot.comicHalfCursor):''
  ].join('|');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

function isRetryableProgressError(error) {
  const status = Number(error?.status) || 0;
  if (!status) return true;
  if (status === 408 || status === 425 || status === 429) return true;
  return status >= 500;
}

function progressRetryDelay(error, attempt) {
  const retryAfterMs = Math.max(0, Number(error?.retryAfterSeconds) || 0) * 1000;
  if (retryAfterMs) return Math.min(5000, retryAfterMs);
  return Math.min(1500, 120 * Math.pow(2, Math.max(0, attempt - 1)));
}

function recordProgressPersistenceWarning(app, message) {
  if (!app?.state) return;
  const now = Date.now();
  const previousAt = Number(app.state.progressPersistenceWarningAt) || 0;
  app.state.progressPersistenceWarning = {
    pass:'v612-progress-persistence-warning-pass',
    message:String(message || '독서 위치를 기기에 저장하지 못했습니다.'),
    at:now
  };
  if (now - previousAt < 15000) return;
  app.state.progressPersistenceWarningAt = now;
  if (typeof document === 'undefined') return;
  void import('../ui.mjs').then(({ toast }) => {
    toast(app, 'warn', '기기 저장 확인 필요', app.state.progressPersistenceWarning.message);
  }).catch(() => {});
}

function monitorProgressPersistence(app, result) {
  if (!result) return;
  if (result.persistencePromise) {
    Promise.resolve(result.persistencePromise).then(status => monitorProgressPersistence(app, status)).catch(error => {
      recordProgressPersistenceWarning(app, `대용량 독서 기록 저장 실패: ${error?.message || String(error)}`);
    });
    return;
  }
  if (result.localSaved === false) recordProgressPersistenceWarning(app, '브라우저 로컬 저장 공간에 독서 위치를 기록하지 못했습니다.');
  if (result.idbError) {
    recordProgressPersistenceWarning(app, `대용량 독서 기록 저장 실패: ${result.idbError?.message || String(result.idbError)}`);
    return;
  }
  if (!result.idbResult?.ok && result.localCompacted) {
    recordProgressPersistenceWarning(app, '대용량 독서 기록을 IndexedDB에 저장하지 못해 최근 위치만 보존됩니다.');
  }
}

let writerId='', writerSequence=0;
function newProgressMutationId(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');}
export async function saveProgress(app, options = {}) {
  if(app.state.progressRestoreSource && app.state.progressRestoreSource===app.state.current)return {synced:false,reason:'progress-restore-in-progress',attempts:0};
  // A speculative page destination is not a durable reading position.
  if(app.readerPages?.isStagingSpreadPosition?.())return {synced:false,reason:'spread-turn-staging',attempts:0};
  const snap = snapshotProgress(app);
  if (!snap) return { synced:false, reason:'no-current-reader', attempts:0 };
  const signature = progressSnapshotSignature(snap);
  const lifecycle = options.lifecycle === true || options.keepalive === true;
  const duplicateWindowMs = lifecycle ? 1800 : 900;
  const successful = app.state.lastProgressSyncedFingerprint || null;
  const pending = lifecycle ? app.state.progressLifecycleSyncFingerprint : app.state.progressPendingSyncFingerprint;
  const scope=getStorageScope();
  if (!options.conflictBase && pending?.scope === scope && pending.signature === signature && pending.promise) return pending.promise;
  if (!options.conflictBase && successful?.scope === scope && successful.signature === signature && Date.now() - (Number(successful.at) || 0) < duplicateWindowMs) {
    return { synced:true, skipped:true, reason:'duplicate-successful-progress-snapshot', attempts:0, pass:READER_PROGRESS_DUPLICATE_COALESCE_PASS };
  }

  if(!app.isLocalLibrary&&typeof app.api?.patchProgressNovel==='function'&&globalThis.crypto?.getRandomValues){
    const previous=options.conflictBase?.novelId===snap.novelId?options.conflictBase:app.state.progress.byNovel[snap.novelId];
    snap.progressBaseVersion=previous?.serverProgressVersion??previous?.progressBaseVersion??0;
    snap.previousProgressMutationId=previous?.progressMutationId;
    snap.progressMutationId=newProgressMutationId();
    snap.progressWriterId=writerId||(writerId=newProgressMutationId());
    snap.progressWriterSequence=++writerSequence;
  }
  const key = `${snap.novelId}-${snap.episodeId || 'single'}`;
  if(snap.workKey && snap.chapterAnchor) {
    if(!app.state.progress.workAnchors)app.state.progress.workAnchors={};
    app.state.progress.workAnchors[snap.workKey]=snap;
  }
  app.state.progress.lastRead = snap;
  app.state.progress.byNovel[snap.novelId] = snap;
  app.state.progress.readMeta[key] = { ...snap, documentRatio: snap.episodeDocumentRatio ?? snap.documentRatio };
  app.state.progress.positions[`pos-${snap.novelId}-${snap.episodeId || 'single'}`] = {
    globalBlockIndex: snap.globalBlockIndex,
    documentRatio: snap.episodeDocumentRatio ?? snap.documentRatio,
    fallbackChunk: snap.chunk,
    fallbackRatio: snap.ratio,
    ts: snap.ts
  };
  app.state.progress.positions[`pos-${snap.novelId}-${snap.episodeId || 'single'}-${snap.chunk}`] = snap.ratio.toFixed(4);

  const persistence = persistProgress(app.state, {
    immediate:lifecycle || options.immediate === true,
    recentSnapshot:snap
  });
  app.state.lastProgressLocalFingerprint = { signature, at:Date.now(), pass:READER_PROGRESS_DUPLICATE_COALESCE_PASS };
  monitorProgressPersistence(app, persistence);

  return syncProgressState(app, { ...options, snapshot:snap, signature });
}

function acknowledgeProgress(state,snapshot,ack){
  if(!snapshot?.progressMutationId||snapshot.progressMutationId!==ack?.progressMutationId||!ack.serverProgressVersion)return;
  const progress=state.progress, matches=value=>value?.progressMutationId===ack.progressMutationId;
  const confirmed={...snapshot,serverProgressVersion:ack.serverProgressVersion};
  delete confirmed.progressBaseVersion;
  delete confirmed.previousProgressMutationId;
  if(matches(progress.byNovel[snapshot.novelId]))progress.byNovel[snapshot.novelId]=confirmed;
  const key=`${snapshot.novelId}-${snapshot.episodeId||'single'}`;
  if(matches(progress.readMeta[key]))progress.readMeta[key]={...confirmed,documentRatio:confirmed.episodeDocumentRatio??confirmed.documentRatio};
  if(matches(progress.workAnchors?.[snapshot.workKey]))progress.workAnchors[snapshot.workKey]=confirmed;
  if(matches(progress.lastRead)){
    progress.lastRead=confirmed;
    persistProgress(state,{recentSnapshot:confirmed});
  }
}

function sameProgressPosition(local,remote){
  if(!local||!remote||local.novelId!==remote.novelId||(local.episodeId||null)!==(remote.episodeId||null))return false;
  if(local.comicHalfCursor||remote.comicHalfCursor||local.chapterAnchor?.illustration||remote.chapterAnchor?.illustration)return progressSnapshotSignature(local)===progressSnapshotSignature(remote);
  if(local.chapterAnchor?.contentHash&&remote.chapterAnchor?.contentHash&&local.chapterAnchor.contentHash!==remote.chapterAnchor.contentHash)return false;
  // Old snapshots could encode an unavailable file character as zero. Zero
  // is also the genuine start, so require matching fallback coordinates there.
  if(Number.isSafeInteger(local.fileCharIndex)&&local.fileCharIndex>0&&Number.isSafeInteger(remote.fileCharIndex)&&remote.fileCharIndex>0)return local.fileCharIndex===remote.fileCharIndex;
  const withoutUnknownChar=position=>({...position,fileCharIndex:Number.isSafeInteger(position.fileCharIndex)&&position.fileCharIndex>0?position.fileCharIndex:null});
  return progressSnapshotSignature(withoutUnknownChar(local))===progressSnapshotSignature(withoutUnknownChar(remote));
}
const activeConflictToasts=new WeakMap();
const dismissedConflictToasts=new WeakMap();
const resumeProgressProbes=new WeakMap();
function retireResolvedProgressNotice(app,snapshot){
  const notice=activeConflictToasts.get(app);
  if(notice&&notice.reader===app.state.current&&notice.context.isCurrent()&&snapshot?.novelId===notice.reader?.novel?.id&&Number(snapshot.serverProgressVersion)>=Number(notice.version)){
    notice.close();activeConflictToasts.delete(app);
  }
}
function remoteAlertsEnabled(state){return (state.syncPolicySummary?.share?.otherDeviceAlert??state.shared?.syncPolicy?.share?.otherDeviceAlert)!==false;}
export function cancelRemoteProgressProbe(app){
  const probe=resumeProgressProbes.get(app);if(probe){resumeProgressProbes.delete(app);probe.controller.abort();}
}
export function clearProgressConflictNotice(app){
  cancelRemoteProgressProbe(app);
  activeConflictToasts.get(app)?.close();activeConflictToasts.delete(app);
  dismissedConflictToasts.delete(app);
}
// One read-only, per-work check on a real foreground transition. Do not merge
// the remote position into the local baseline before the user's decision.
export function checkRemoteProgressOnResume(app){
  const state=app.state,reader=state.current,novelId=reader?.novel?.id;
  if(app.isLocalLibrary||app.api?.isLocal||!novelId||!state.deviceId||!remoteAlertsEnabled(state)||typeof app.api?.userStateProgressNovel!=='function'||typeof document==='undefined'||document.hidden||state.readerPassiveWorkPaused||globalThis.navigator?.onLine===false)return Promise.resolve(false);
  const existing=resumeProgressProbes.get(app);
  if(existing?.reader===reader&&existing.context.isCurrent())return existing.promise;
  cancelRemoteProgressProbe(app);
  const context=captureSyncContext(app),controller=new AbortController();
  const valid=()=>context.isCurrent()&&state.current===reader&&!controller.signal.aborted&&!document.hidden&&!state.readerPassiveWorkPaused&&remoteAlertsEnabled(state);
  const probe={reader,context,controller,promise:null};
  probe.promise=Promise.resolve().then(async()=>{
    if(!valid())return false;
    const response=await app.api.userStateProgressNovel(novelId,{episodeId:reader.episode?.id||'',signal:controller.signal,timeoutMs:5000,noRedirect:true});
    if(!valid())return false;
    const remote=response?.shared?.progress?.byNovel?.[novelId],local=state.progress?.byNovel?.[novelId];
    if(!local||!remote?.sourceDeviceId||!Number.isSafeInteger(remote.serverProgressVersion))return false;
    if(remote.sourceDeviceId===state.deviceId||sameProgressPosition(local,remote)){retireResolvedProgressNotice(app,remote);return false;}
    const base=Number(local.serverProgressVersion??local.progressBaseVersion??0);
    if(remote.serverProgressVersion<=base)return false;
    const version=Number(response.sharedVersion);if(Number.isSafeInteger(version))state.sharedVersion=Math.max(Number(state.sharedVersion)||0,version);
    return reportProgressConflict(app,local,remote,()=>context.isCurrent())===true;
  }).catch(()=>false).finally(()=>{if(resumeProgressProbes.get(app)===probe)resumeProgressProbes.delete(app);});
  resumeProgressProbes.set(app,probe);return probe.promise;
}
function positionText(position){
  const ratio=position?.episodeDocumentRatio??position?.documentRatio??position?.ratio;
  const percent=Number.isFinite(Number(ratio)) && ratio!=null ? formatPercent(clamp(Number(ratio),0,1)) : '—';
  return position?.episodeTitle?`${position.episodeTitle} · ${percent}`:percent;
}
function reportProgressConflict(app,local,remote,inScope){
  if(!local?.novelId||local.novelId!==remote?.novelId||!remote.sourceDeviceId||remote.sourceDeviceId===app.state.deviceId||!remoteAlertsEnabled(app.state))return false;
  if(typeof document==='undefined'||app.state.current?.novel?.id!==local.novelId)return;
  const state=app.state, reader=state.current;
  const key=remote.novelId+':'+remote.serverProgressVersion;
  const scopeContext=captureSyncContext(app),existing=activeConflictToasts.get(app);
  const valid=()=>inScope()&&scopeContext.isCurrent()&&app.state.current===reader;
  if(existing?.reader===reader&&existing.context.isCurrent()&&!existing.closed()){
    if(existing.key===key){existing.local=local;existing.updateRows([['현재 기기',positionText(local)],['다른 기기',`${remote.sourceDeviceName||''} ${positionText(remote)}`.trim()]]);return true;}
    if(existing.version>remote.serverProgressVersion)return false;
  }
  const dismissed=dismissedConflictToasts.get(app);
  if(dismissed?.reader===reader&&dismissed.context.isCurrent()&&(dismissed.key===key||dismissed.version>=remote.serverProgressVersion))return false;
  existing?.close();
  // A previous release persisted an offer before it was visible, permanently
  // suppressing it even after a hidden-tab timeout. Only an explicit dismiss
  // in this reader context suppresses that version now.
  const dismiss=()=>dismissedConflictToasts.set(app,{key,reader,context:scopeContext,version:remote.serverProgressVersion});
  const latest=()=>state.progress.byNovel[local.novelId]||local;
  const open=async(position,base,expectedReader)=>{
    if(!inScope()||state.current!==expectedReader)return false;
    const novel=state.novelById?.get(position.novelId)||state.current?.novel;
    if(!novel||novel.id!==position.novelId||!app.reader?.openNovel)return false;
    state.progressRestoreSource=expectedReader;
    try{return !!(await app.reader.openNovel(novel,{...openOptionsFromSnapshot({novelId:position.novelId,episodeId:position.episodeId},position),progressConflictBase:base}));}
    finally{if(state.progressRestoreSource===expectedReader)state.progressRestoreSource=null;}
  };
  const keep=async()=>{
    if(!valid())return;
    const pending=latest();
    // Explicit user decision only; a newer unseen server version is still guarded.
    if(!Number.isSafeInteger(pending.progressBaseVersion)){
      const result=await saveProgress(app,{conflictBase:remote,immediate:true});
      if(!result?.synced && result?.reason!=='progress_changed_on_another_device')throw new Error('저장 실패');
      return;
    }
    const rebased={...pending,progressBaseVersion:remote.serverProgressVersion,previousProgressMutationId:remote.progressMutationId};
    state.progress.byNovel[local.novelId]=rebased;
    if(state.progress.lastRead?.progressMutationId===rebased.progressMutationId)state.progress.lastRead=rebased;
    persistProgress(state,{recentSnapshot:rebased,immediate:true});
    const result=await syncProgressState(app,{snapshot:rebased});
    if(!result?.synced && result?.reason!=='progress_changed_on_another_device')throw new Error('저장 실패');
  };
  const toast=actionToast(app,'info','다른 기기 위치 감지','다른 기기와 읽기 위치가 다릅니다.',{
    variant:'progress-sync',dismissible:true,timeout:0,onDismiss:dismiss,
    rows:[['현재 기기',positionText(local)],['다른 기기',`${remote.sourceDeviceName||''} ${positionText(remote)}`.trim()]],
    actions:[{label:'현재 위치 유지',onAction:keep},{label:'그 위치로 이동',className:'progress-sync-primary',onAction:async()=>{
      if(!valid())return;
      const before=latest();
      const moved=await open(remote,remote,reader);
      if(!inScope())return;
      if(!moved)throw new Error('위치 이동 실패');
      const restoredReader=state.current;
      actionToast(app,'info','위치 이동 완료','',{variant:'progress-sync',dismissible:true,timeout:12000,label:'이 기기 위치로 돌아가기',onAction:()=>open(before,state.progress.byNovel[before.novelId]||remote,restoredReader)});
    }}]
  });
  activeConflictToasts.set(app,{...toast,key,reader,local,context:scopeContext,version:remote.serverProgressVersion});
  return true;
}

async function executeProgressSync(app, snapshot, options = {}) {
  const {state,scope,sequence,reader,context}=options.requestContext;
  const inScope=()=>context.isCurrent();
  const useDelta = !!(snapshot && typeof app.api?.patchProgressNovel === 'function');
  let lastError = null;
  let lastResponse = null;
  const maxAttempts = options.keepalive === true ? 2 : 3;
  let sameDeviceRetry=false;
  let attemptsMade = 0;
  const aborted=()=>({synced:false,reason:'aborted',attempts:attemptsMade,mode:useDelta?'delta':'full',pass:READER_PROGRESS_RETRY_POLICY_PASS});
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if(!inScope())return aborted();
    attemptsMade = attempt;
    const nextVersion = Math.max(0, Number(state.sharedVersion) || 0) + 1;
    try {
      const guarded=useDelta&&Number.isSafeInteger(snapshot.progressBaseVersion);
      const payload = useDelta
        ? { snapshot, updatedAt:Date.now(), syncVersion:nextVersion,...(guarded?{
          expectedProgressVersion:snapshot.progressBaseVersion,previousProgressMutationId:snapshot.previousProgressMutationId
        }:{}) }
        : { progress:state.progress, updatedAt:Date.now(), syncVersion:nextVersion };
      const res = useDelta
        ? await app.api.patchProgressNovel(snapshot.novelId, payload, { keepalive:options.keepalive === true })
        : await app.api.putProgress(payload, { keepalive:options.keepalive === true });
      if(!inScope())return aborted();
      lastResponse = res || null;
      const currentVersion=Math.max(0,Number(state.sharedVersion)||0),version=Number(res?.sharedVersion);
      const hasVersion=res?.sharedVersion!=null && res.sharedVersion!=='' && Number.isFinite(version);
      const currentSequence=Number(state.lastProgressSyncedSequence)||0;
      // Lifecycle writes can finish ahead of a normal write already in flight.
      const fresh=hasVersion?(version>currentVersion || (version===currentVersion && sequence>=currentSequence)):sequence>=currentSequence;
      if(hasVersion)state.sharedVersion=Math.max(currentVersion,version);
      if (fresh && res?.syncPolicySummary) state.syncPolicySummary = res.syncPolicySummary;
      if(['progress_changed_on_another_device','progress_changed_on_same_device','progress_superseded_on_same_device'].includes(res?.reason)){
        const remote=res.progressSnapshot, local=state.progress?.byNovel?.[snapshot?.novelId];
        const latest=!!local && !!snapshot?.progressMutationId && local.progressMutationId===snapshot.progressMutationId && (!reader||state.current===reader);
        const sameDevice=!!remote?.sourceDeviceId && remote.sourceDeviceId===(state.deviceId||snapshot?.sourceDeviceId);
        if(!latest)return {synced:false,response:res,attempts:attempt,mode:'delta',reason:'superseded-progress-response'};
        const samePosition=sameProgressPosition(local,remote);
        if(sameDevice||samePosition){
          const sameWriter=!!snapshot.progressWriterId&&snapshot.progressWriterId===remote.progressWriterId;
          if(sameDevice&&!samePosition&&!sameDeviceRetry&&sameWriter&&snapshot.progressWriterSequence>remote.progressWriterSequence&&Number.isSafeInteger(remote.serverProgressVersion)&&attempt<maxAttempts){
            sameDeviceRetry=true;snapshot={...snapshot,progressBaseVersion:remote.serverProgressVersion,previousProgressMutationId:remote.progressMutationId};continue;
          }
          // Adopt the committed base, not a stale pending mutation. Do not move the viewport.
          if(remote?.serverProgressVersion && Number(remote.serverProgressVersion)>=Number(local.progressBaseVersion||0)){
            state.progress.byNovel[snapshot.novelId]=remote;
            if(state.progress.lastRead?.progressMutationId===snapshot.progressMutationId)state.progress.lastRead=remote;
            const readKey=`${snapshot.novelId}-${snapshot.episodeId||'single'}`;
            if(state.progress.readMeta?.[readKey]?.progressMutationId===snapshot.progressMutationId){
              if(remote.episodeId===snapshot.episodeId)state.progress.readMeta[readKey]={...remote,documentRatio:remote.episodeDocumentRatio??remote.documentRatio};
              else {const historical={...state.progress.readMeta[readKey]};delete historical.progressBaseVersion;delete historical.previousProgressMutationId;state.progress.readMeta[readKey]=historical;}
            }
            if(snapshot.workKey&&state.progress.workAnchors?.[snapshot.workKey]?.progressMutationId===snapshot.progressMutationId){
              if(remote.workKey===snapshot.workKey&&remote.chapterAnchor)state.progress.workAnchors[snapshot.workKey]=remote;
              else {const historical={...state.progress.workAnchors[snapshot.workKey]};delete historical.progressBaseVersion;delete historical.previousProgressMutationId;state.progress.workAnchors[snapshot.workKey]=historical;}
            }
            const remoteKey=`${remote.novelId}-${remote.episodeId||'single'}`;
            if(state.progress.readMeta)state.progress.readMeta[remoteKey]={...remote,documentRatio:remote.episodeDocumentRatio??remote.documentRatio};
            if(state.progress.positions){state.progress.positions[`pos-${remoteKey}`]={globalBlockIndex:remote.globalBlockIndex,documentRatio:remote.episodeDocumentRatio??remote.documentRatio,fallbackChunk:remote.chunk,fallbackRatio:remote.ratio,ts:remote.ts};state.progress.positions[`pos-${remoteKey}-${remote.chunk}`]=Number(remote.ratio||0).toFixed(4);}
            persistProgress(state,{recentSnapshot:state.progress.lastRead});
          }
          retireResolvedProgressNotice(app,remote);
          return {synced:false,response:res,attempts:attempt,mode:'delta',reason:res.reason};
        }
        if(state.current?.novel?.id===snapshot.novelId && remote && Number(remote.serverProgressVersion)>=Number(local.progressBaseVersion||0) &&!samePosition)reportProgressConflict(app,local,remote,inScope);
        return {synced:false,response:res,attempts:attempt,mode:'delta',reason:res.reason};
      }
      if (!res?.skipped||res.reason==='same_progress_intent') {
        acknowledgeProgress(state,snapshot,res?.progressSnapshot);
        if(state.current===reader&&res?.progressSnapshot&&res.progressSnapshot.sourceDeviceId===state.deviceId)retireResolvedProgressNotice(app,res.progressSnapshot);
        if (fresh && res?.shared) state.shared = res.shared;
        if(sequence>=currentSequence){
          state.lastProgressSyncedSequence=sequence;
          state.lastProgressSync = {
            pass:useDelta ? READER_PROGRESS_DELTA_SYNC_PASS : 'legacy-full-progress-sync',
            novelId:snapshot?.novelId || '',
            attempts:attempt,
            lifecycle:options.keepalive === true,
            at:Date.now()
          };
          state.lastProgressSyncedFingerprint = {
            signature:options.signature || progressSnapshotSignature(snapshot),
            scope,
            at:Date.now(),
            pass:READER_PROGRESS_DUPLICATE_COALESCE_PASS
          };
        }
        return { synced:true, response:res, attempts:attempt, mode:useDelta ? 'delta' : 'full' };
      }
      if(options.keepalive===true)break;
      if (res?.reason !== 'stale_shared_version' && res?.reason !== 'stale_shared_updatedAt') break;
    } catch (error) {
      if(!inScope())return aborted();
      lastError = error;
      if (options.keepalive===true || attempt >= maxAttempts || !isRetryableProgressError(error)) break;
      await sleep(progressRetryDelay(error, attempt));
    }
  }
  return {
    synced:false,
    response:lastResponse,
    error:lastError || undefined,
    reason:lastResponse?.skipped ? 'stale-progress-retry-exhausted' : 'request-failed',
    attempts:attemptsMade,
    mode:useDelta ? 'delta' : 'full',
    pass:READER_PROGRESS_RETRY_POLICY_PASS
  };
}

export function syncProgressState(app, options = {}) {
  if(app.isLocalLibrary)return Promise.resolve({synced:true,localOnly:true});
  const state=app.state,scope=getStorageScope(),sequence=(Number(state.progressSyncSequence)||0)+1;
  state.progressSyncSequence=sequence;
  const requestContext={state,scope,sequence,reader:state.current,context:captureSyncContext(app)};
  const snapshot = options.snapshot && options.snapshot.novelId ? { ...options.snapshot } : null;
  const signature = options.signature || progressSnapshotSignature(snapshot);
  const lifecycle = options.lifecycle === true || options.keepalive === true;

  if (lifecycle) {
    const request = executeProgressSync(app, snapshot, { ...options, keepalive:true, signature, requestContext });
    state.progressLifecycleSyncFingerprint = { signature, scope, promise:request, at:Date.now() };
    state.progressLifecycleSyncRequest = request;
    return request.finally(() => {
      if (state.progressLifecycleSyncRequest === request) state.progressLifecycleSyncRequest = null;
      if (state.progressLifecycleSyncFingerprint?.promise === request) state.progressLifecycleSyncFingerprint = null;
    });
  }

  const pendingScope=state.progressPendingSyncFingerprint?.scope;
  // The new account need not wait for a response belonging to the old account.
  const previous = pendingScope!=null && pendingScope!==scope ? Promise.resolve() : state.progressSyncRequest || Promise.resolve();
  const request = Promise.resolve(previous).catch(() => null).then(() => executeProgressSync(app, snapshot, { ...options, signature, requestContext }));
  state.progressPendingSyncFingerprint = { signature, scope, promise:request, at:Date.now() };
  state.progressSyncRequest = request;
  return request.finally(() => {
    if (state.progressSyncRequest === request) state.progressSyncRequest = null;
    if (state.progressPendingSyncFingerprint?.promise === request) state.progressPendingSyncFingerprint = null;
  });
}

export function rememberRecent(app) {
  const c = app.state.current;
  if (!c) return;
  const multi = !!(c.novel?.isMultiFile && c.episode);
  const item = {
    novelId: c.novel.id,
    episodeId: multi ? null : (c.episode?.id || null),
    resumeEpisodeId: c.episode?.id || null,
    novelTitle:String(c.novel?.title || c.novel?.fileName || '').trim(),
    episodeTitle:c.episode ? String(c.episode?.title || c.episode?.fileName || c.title || '').trim() : '',
    title: multi ? (c.novel.title || c.novel.fileName || c.title) : c.title,
    ts: Date.now()
  };
  app.state.recents = [item, ...app.state.recents.filter(x => {
    if (x.novelId !== item.novelId) return true;
    if (multi) return false;
    return (x.episodeId || null) !== item.episodeId;
  })].slice(0, 80);
  const recentState = app.state.recents;
  if(!app.isLocalLibrary)recordPendingRecentOpen(item);
  const context = captureSyncContext(app);
  const request = import('../bookmarks/model.mjs').then(({ persistAndSync })=>context.isCurrent()
    ? persistAndSync(app, { fields:[], recentChanges:{upsert:[item]}, recentState, pendingRecent:!app.isLocalLibrary }) : abortedSyncResult())
    .catch(error=>({synced:false,reason:'recent-sync-failed',error}));
  app.state.recentSyncRequest = request;
  return request.finally(()=>{if(context.isCurrent() && app.state.recentSyncRequest===request)app.state.recentSyncRequest=null;});
}





function resolveNavTerminalProgressAddress(app, address = {}, fallbackRatio = 0, chunkState = {}) {
  const c = app?.state?.current || null;
  const totalChunks = Math.max(1, Number(c?.totalChunks) || 1);
  const stateChunk = Math.max(1, Number(chunkState?.chunk) || Number(c?.chunk) || 1);
  const stateRatio = clamp(Number(chunkState?.ratio) || 0, 0, 1);
  const chapter=activeChapterView(c);
  if(chapter && chapter.end<chapter.index.totalChars)return {...address,documentRatio:address.fileCharDocumentRatio ?? address.documentRatio ?? fallbackRatio};
  const trustedTerminal = stateChunk >= totalChunks && stateRatio >= 1 && app.readerPages?.canStepComicHalf?.(1)!==true &&
    !(readerControlPrefs(app).readerReadingMode==='paged' && Number(readerControlPrefs(app).readerPageCount)===2 && app.readerPages?.isAtEnd && app.readerPages.isAtEnd()!==true);
  const rawDocumentValue = address?.documentRatio;
  const rawFileCharValue = address?.fileCharDocumentRatio;
  const rawDocumentRatio = rawDocumentValue != null && rawDocumentValue !== '' ? Number(rawDocumentValue) : Number.NaN;
  const rawFileCharRatio = rawFileCharValue != null && rawFileCharValue !== '' ? Number(rawFileCharValue) : Number.NaN;
  const fallback = clamp(Number(fallbackRatio) || 0, 0, 1);
  const sourceRatio = Number.isFinite(rawFileCharRatio)
    ? clamp(rawFileCharRatio, 0, 1)
    : Number.isFinite(rawDocumentRatio)
      ? clamp(rawDocumentRatio, 0, 1)
      : fallback;
  if (trustedTerminal) {
    recordNavTerminalProgressSync(app, {
      mode: 'trusted-terminal-100',
      ratio: 1,
      sourceRatio,
      chunk: stateChunk,
      totalChunks,
      chunkRatio: stateRatio
    });
    return {
      ...(address || {}),
      documentRatio: 1,
      guardedDocumentRatio: 1,
      fileCharDocumentRatio: Number.isFinite(rawFileCharRatio) ? 1 : address?.fileCharDocumentRatio,
      manifestDocumentRatio: Number.isFinite(Number(address?.manifestDocumentRatio)) ? 1 : address?.manifestDocumentRatio,
      progressGuardMode: 'trusted-terminal-progress-sync'
    };
  }
  const maxPreTerminalRatio = 0.9984;
  if (sourceRatio >= maxPreTerminalRatio) {
    const next = { ...(address || {}) };
    if (Number.isFinite(rawDocumentRatio)) next.documentRatio = Math.min(clamp(rawDocumentRatio, 0, 1), maxPreTerminalRatio);
    if (Number.isFinite(Number(next.guardedDocumentRatio))) next.guardedDocumentRatio = Math.min(clamp(Number(next.guardedDocumentRatio), 0, 1), maxPreTerminalRatio);
    if (Number.isFinite(rawFileCharRatio)) next.fileCharDocumentRatio = Math.min(clamp(rawFileCharRatio, 0, 1), maxPreTerminalRatio);
    if (Number.isFinite(Number(next.manifestDocumentRatio))) next.manifestDocumentRatio = Math.min(clamp(Number(next.manifestDocumentRatio), 0, 1), maxPreTerminalRatio);
    next.progressGuardMode = next.progressGuardMode || 'pre-terminal-progress-cap';
    recordNavTerminalProgressSync(app, {
      mode: 'pre-terminal-cap',
      ratio: maxPreTerminalRatio,
      sourceRatio,
      chunk: stateChunk,
      totalChunks,
      chunkRatio: stateRatio
    });
    return next;
  }
  recordNavTerminalProgressSync(app, {
    mode: 'normal',
    ratio: sourceRatio,
    sourceRatio,
    chunk: stateChunk,
    totalChunks,
    chunkRatio: stateRatio
  });
  return address || {};
}

function recordNavTerminalProgressSync(app, payload = {}) {
  if (!app?.state) return null;
  app.state.readerNavTerminalProgressSyncPass = READER_NAV_TERMINAL_PROGRESS_SYNC_PASS;
  app.state.lastReaderNavTerminalProgressSync = {
    pass: READER_NAV_TERMINAL_PROGRESS_SYNC_PASS,
    ...(payload || {}),
    at: Date.now()
  };
  return app.state.lastReaderNavTerminalProgressSync;
}

function resolveNavSliderProgress(app, address = {}, fallbackRatio = 0) {
  const rawFileCharRatio = address?.fileCharDocumentRatio;
  const fileCharRatio = rawFileCharRatio != null && rawFileCharRatio !== '' ? Number(rawFileCharRatio) : Number.NaN;
  if (Number.isFinite(fileCharRatio)) {
    const ratio = clamp(fileCharRatio, 0, 1);
    recordNavSliderProgress(app, {
      pass: READER_SLIDER_FILE_CHAR_PROGRESS_PASS,
      ratio,
      source: 'file-char',
      fileChar: true,
      fileCharIndex: Number.isFinite(Number(address?.fileCharIndex)) ? Math.round(Number(address.fileCharIndex)) : null,
      guardedDocumentRatio: Number.isFinite(Number(address?.guardedDocumentRatio)) ? clamp(Number(address.guardedDocumentRatio), 0, 1) : null,
      fallbackDocumentRatio: Number.isFinite(Number(address?.fallbackDocumentRatio)) ? clamp(Number(address.fallbackDocumentRatio), 0, 1) : null,
      manifestDocumentRatio: Number.isFinite(Number(address?.manifestDocumentRatio)) ? clamp(Number(address.manifestDocumentRatio), 0, 1) : null
    });
    return { ratio, source: 'file-char', fileChar: true };
  }
  const guarded = Number(address?.documentRatio);
  const ratio = clamp(Number.isFinite(guarded) ? guarded : Number(fallbackRatio) || 0, 0, 1);
  recordNavSliderProgress(app, {
    pass: READER_SLIDER_FILE_CHAR_PROGRESS_PASS,
    ratio,
    source: Number.isFinite(guarded) ? 'guarded-document' : 'chunk-fallback',
    fileChar: false,
    fileCharIndex: null,
    guardedDocumentRatio: Number.isFinite(guarded) ? clamp(guarded, 0, 1) : null,
    fallbackDocumentRatio: Number.isFinite(Number(address?.fallbackDocumentRatio)) ? clamp(Number(address.fallbackDocumentRatio), 0, 1) : null,
    manifestDocumentRatio: Number.isFinite(Number(address?.manifestDocumentRatio)) ? clamp(Number(address.manifestDocumentRatio), 0, 1) : null
  });
  return { ratio, source: Number.isFinite(guarded) ? 'guarded-document' : 'chunk-fallback', fileChar: false };
}

function recordNavSliderProgress(app, payload = {}) {
  if (!app?.state) return null;
  app.state.readerSliderFileCharProgressPass = READER_SLIDER_FILE_CHAR_PROGRESS_PASS;
  app.state.lastReaderSliderProgressDiagnostic = {
    pass: READER_SLIDER_FILE_CHAR_PROGRESS_PASS,
    ...(payload || {}),
    at: Date.now()
  };
  return app.state.lastReaderSliderProgressDiagnostic;
}

function shouldHoldNavSliderDuringTouchCoast(app, targetRatio = 0) {
  const v = app?.state?.readerVirtual || null;
  if (!v) return false;
  const now = Date.now();
  const source = String(v.lastUserScrollSource || '');
  const activeUntil = Number(v.userScrollActiveUntil) || 0;
  const active = source === 'touch-coast' && activeUntil > now;
  if (!active) return false;
  const delay = Math.max(40, Math.min(900, Math.round(activeUntil - now + 48)));
  app.state.readerSliderCoastThumbSettlePass = READER_SLIDER_COAST_THUMB_SETTLE_PASS;
  app.state.lastReaderSliderCoastThumbSettle = {
    pass: READER_SLIDER_COAST_THUMB_SETTLE_PASS,
    held: true,
    targetRatio: clamp(Number(targetRatio) || 0, 0, 1),
    remainingMs: Math.max(0, Math.round(activeUntil - now)),
    reason: 'touch-coast keeps nav slider thumb stable until native inertia settles',
    at: now
  };
  if (!app.state.readerSliderCoastThumbSettleTimer) {
    app.state.readerSliderCoastThumbSettleTimer = globalThis.setTimeout?.(() => {
      app.state.readerSliderCoastThumbSettleTimer = 0;
      try { updateProgressFromViewport(app); } catch {}
    }, delay) || 0;
  }
  return true;
}

function resolveSafeAreaLocalRatio(app, address = {}, fallbackRatio = 0) {
  const fallback = clamp(Number(fallbackRatio) || 0, 0, 1);
  const rawFileCharRatio = address?.fileCharDocumentRatio;
  const fileCharRatio = rawFileCharRatio != null && rawFileCharRatio !== '' ? Number(rawFileCharRatio) : Number.NaN;
  if (Number.isFinite(fileCharRatio)) return clamp(fileCharRatio, 0, 1);
  const rawAddressRatio = address?.documentRatio;
  const addressRatio = rawAddressRatio != null && rawAddressRatio !== '' ? Number(rawAddressRatio) : Number.NaN;
  if (Number.isFinite(addressRatio)) return clamp(addressRatio, 0, 1);
  return fallback;
}

function getSafeAreaDisplayRatio(app, localRatio = 0, overallRatio = 0, address = {}) {
  const c = app.state.current;
  const local = clamp(Number(localRatio) || 0, 0, 1);
  const overall = clamp(Number(overallRatio) || 0, 0, 1);
  if (c?.novel?.isMultiFile && c?.episode) {
    app.state.lastSafeAreaMultiFileProgress = {
      pass: READER_SAFE_AREA_MULTI_FILE_STRICT_FOLDER_PROGRESS_PASS,
      legacyPass: READER_SAFE_AREA_MULTI_FILE_OVERALL_PROGRESS_PASS,
      bodyProgressPass: READER_SAFE_AREA_MULTI_FILE_BODY_PROGRESS_PASS,
      nullManifestFallbackPass: READER_SAFE_AREA_MULTI_FILE_NULL_MANIFEST_FALLBACK_PASS,
      scope: 'folder-document',
      episodeId: c.episode.id || null,
      localRatio: local,
      folderRatio: overall,
      viewportDocumentRatio: Number.isFinite(Number(address?.documentRatio)) ? clamp(Number(address.documentRatio), 0, 1) : null,
      at: Date.now()
    };
    return overall;
  }
  return overall;
}

function getFolderDocumentRatio(app, localRatio = 0) {
  const c = app.state.current;
  const ratio = clamp(Number(localRatio) || 0, 0, 1);
  if (!c?.episode || !Array.isArray(c.novel?.episodes) || !c.novel.episodes.length) return ratio;
  const exact = episodeRatioToFolderDocumentRatio(app, c.episode.id, ratio);
  if (exact != null && Number.isFinite(Number(exact))) return clamp(Number(exact), 0, 1);
  const episodeCount = Math.max(1, c.novel.episodes.length);
  const episodeIdx = clamp(Number(c.episodeIdx) || 0, 0, episodeCount - 1);
  return clamp((episodeIdx + ratio) / episodeCount, 0, 1);
}

function formatSafeProgress(app, docRatio) {
  const ratio = clamp(docRatio, 0, 1);
  const percent = formatPercent(ratio);
  if (!app.state.prefs?.safeRemainingShow) return percent;
  const remaining = estimateRemainingTime(app, ratio);
  return remaining ? `${percent} · ${formatCompactRemaining(remaining)}` : `${percent} · 계산중`;
}

function estimateRemainingTime(app, ratio) {
  const c = app.state.current;
  const key = buildRemainingStatsKey(app, c);
  const stats = ensureRemainingStats(app, key);
  const now = Date.now();
  const safeRatio = clamp(Number(ratio) || 0, 0, 1);
  const v = app?.state?.virtual || null;
  const scrollSource = String(v?.lastUserScrollSource || '');
  const programmatic = scrollSource === 'programmatic-slider' || scrollSource === 'programmatic' || scrollSource === 'search' || scrollSource === 'jump';
  const prevRatio = Number(stats.lastRatio);
  const prevTs = Number(stats.lastTs) || 0;
  if (Number.isFinite(prevRatio) && prevTs > 0) {
    const deltaRatio = safeRatio - prevRatio;
    const deltaMs = now - prevTs;
    const forwardSample = deltaRatio > 0.00002 && deltaRatio < 0.035 && deltaMs >= 2200 && deltaMs <= 300000;
    if (deltaRatio < -0.004 || Math.abs(deltaRatio) >= 0.06 || programmatic) {
      stats.lastIgnoredSample = { pass: READER_SAFE_REMAINING_STABLE_ESTIMATE_PASS, reason: programmatic ? 'programmatic/jump sample ignored' : 'large or reverse progress sample ignored', deltaRatio, deltaMs, source: scrollSource, at: now };
    } else if (forwardSample) {
      const instant = deltaRatio / deltaMs;
      const maxReasonableRate = 1 / 900000;
      if (instant > 0 && instant <= maxReasonableRate) {
        stats.ratioPerMs = stats.ratioPerMs ? (stats.ratioPerMs * 0.82 + instant * 0.18) : instant;
        stats.sampleCount = Math.min(999, (Number(stats.sampleCount) || 0) + 1);
      }
    }
  }
  stats.lastRatio = safeRatio;
  stats.lastTs = now;
  const rate = Number(stats.ratioPerMs) || 0;
  const remainingMs = rate > 0 && safeRatio > 0 && safeRatio < 1 ? (1 - safeRatio) / rate : 0;
  if (Number.isFinite(remainingMs) && remainingMs > 0 && remainingMs <= 10 * 86400000) {
    stats.lastEstimateMs = remainingMs;
    stats.lastEstimateAt = now;
  }
  const estimateMs = Number(stats.lastEstimateMs) || 0;
  app.state.lastSafeRemainingEstimate = {
    pass: READER_SAFE_REMAINING_STABLE_ESTIMATE_PASS,
    key, ratio: safeRatio, rate, sampleCount: Number(stats.sampleCount) || 0,
    estimateMs: Math.round(estimateMs), source: scrollSource, at: now
  };
  if (!estimateMs || safeRatio >= 1) return '';
  return formatRemainingMs(estimateMs);
}

function buildRemainingStatsKey(app, c) {
  const novelId = String(c?.novel?.id || c?.novelId || 'reader');
  return c?.novel?.isMultiFile && c?.episode ? `${novelId}:folder` : `${novelId}:single`;
}

function ensureRemainingStats(app, key) {
  const root = app.state.readingStats || (app.state.readingStats = { key, lastRatio: null, lastTs: 0, ratioPerMs: 0 });
  if (!root.byKey || typeof root.byKey !== 'object') root.byKey = {};
  if (!root.byKey[key]) root.byKey[key] = { key, lastRatio: null, lastTs: 0, ratioPerMs: 0, sampleCount: 0, lastEstimateMs: 0, lastEstimateAt: 0 };
  root.key = key;
  return root.byKey[key];
}

function formatRemainingMs(remainingMs) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '';
  if (remainingMs < 60000) return '남은 1분 미만';
  const minutes = Math.max(1, Math.round(remainingMs / 60000));
  if (minutes < 60) return `남은 ${minutes}분`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `남은 ${hours}시간 ${rest}분` : `남은 ${hours}시간`;
  const days = Math.floor(hours / 24);
  const dayHours = hours % 24;
  return dayHours ? `남은 ${days}일 ${dayHours}시간` : `남은 ${days}일`;
}

function formatCompactRemaining(text = '') {
  const value = String(text || '').replace(/^남은\s*/, '').trim();
  return value || '--';
}
