import { toast } from '../ui.mjs';
import { captureReaderCacheWrite, readChunkPayloadFromCache, writeChunkPayloadToCache, pruneReaderCache, getReaderCacheContextSignature, getDurableReaderCacheChunks } from './cache-store.mjs';
import { getOfflineRange, resetOfflineDownloadStatus, setOfflineDownloadStatus } from './offline-status.mjs';
import { splitContentBlocks } from './text-blocks.mjs';
import { showConfirmDialog } from '../ui/dialog-prompts.mjs';
import {captureOfflineAssetCheckpoint,getOfflineAssetSessionSignal,prepareOfflineIllustrations,saveOfflineJson,verifyOfflineAssetCheckpoint} from '../../core/offline-store.mjs';
import {prepareOfflineShell} from '../../core/offline-shell.mjs';

export function isTyping(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || target.isContentEditable;
}

export const READER_IPAD_PSEUDO_FULLSCREEN_PASS = 'v456-reader-ipad-pseudo-fullscreen-pass';
export const READER_VIEWPORT_FIT_PSEUDO_FULLSCREEN_REFRESH_PASS = 'v462-viewport-fit-pseudo-fullscreen-refresh-pass';

const PSEUDO_FULLSCREEN_CLASS = 'fullscreen-fallback';

function dispatchPseudoFullscreenChange(enabled) {
  try {
    window.dispatchEvent(new CustomEvent('txt-reader-pseudo-fullscreen-change', { detail: { enabled: !!enabled, marker: READER_VIEWPORT_FIT_PSEUDO_FULLSCREEN_REFRESH_PASS } }));
  } catch {}
}

function setPseudoFullscreen(enabled) {
  const body = document.body;
  if (!body?.classList) return false;
  body.classList.toggle(PSEUDO_FULLSCREEN_CLASS, !!enabled);
  const app = document.getElementById?.('app');
  if (enabled) {
    body.dataset.readerPseudoFullscreenPass = READER_IPAD_PSEUDO_FULLSCREEN_PASS;
    if (app?.dataset) app.dataset.readerPseudoFullscreenPass = READER_IPAD_PSEUDO_FULLSCREEN_PASS;
  } else {
    delete body.dataset.readerPseudoFullscreenPass;
    if (app?.dataset) delete app.dataset.readerPseudoFullscreenPass;
  }
  dispatchPseudoFullscreenChange(enabled);
  return true;
}

export function toggleFullscreen() {
  const fullscreenElement = document.fullscreenElement || document.webkitFullscreenElement || null;
  if (fullscreenElement) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (exit) return exit.call(document);
  }
  if (document.body?.classList?.contains(PSEUDO_FULLSCREEN_CLASS)) {
    setPseudoFullscreen(false);
    return null;
  }
  const root = document.documentElement;
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  if (!request) {
    setPseudoFullscreen(true);
    return null;
  }
  try {
    const result = request.call(root);
    if (result && typeof result.catch === 'function') result.catch(() => setPseudoFullscreen(true));
    return result;
  } catch (e) {
    setPseudoFullscreen(true);
    return null;
  }
}

export function setChunkLoading(app, visible) {
  const node = app.els.chunkLoading;
  if (!node) return;
  node.setAttribute('aria-hidden', visible ? 'false' : 'true');
  node.setAttribute('aria-live', 'polite');
  node.setAttribute('role', 'status');
  node.dataset.chunkLoadingA11yPass = 'v737-chunk-loading-a11y-pass';
  if (visible) {
    node.removeAttribute('hidden');
    node.style.display = 'block';
  } else {
    node.setAttribute('hidden', '');
    node.style.display = 'none';
  }
}

export async function prepareOffline(app) {
  const c = app.state.current;
  if (app.isLocalLibrary) return toast(app, 'info', '로컬 파일', '본문은 이미 이 기기에 저장되어 있습니다. 앱 파일 준비는 로컬 서재에서 확인할 수 있습니다.');
  if (!c) return toast(app, 'info', '오프라인 준비', '먼저 작품을 열어주세요.');
  const range = getOfflineRange(app, c) || { start: Math.max(1, c.chunk - 3), end: Math.min(c.totalChunks, c.chunk + 5), center: c.chunk, radius: 0 };
  const chunks = [];
  for (let i = range.start; i <= range.end; i += 1) chunks.push(i);
  return prepareOfflineChunks(app, chunks, { label: '현재 주변', start: range.start, end: range.end });
}

export async function prepareOfflineChunks(app, chunks = [], options = {}) {
  const c = app.state.current;
  if (app.isLocalLibrary) return toast(app, 'info', '로컬 파일', '본문은 이미 이 기기에 저장되어 있습니다. 앱 파일 준비는 로컬 서재에서 확인할 수 있습니다.');
  if (!c) return toast(app, 'info', '오프라인 준비', '먼저 작품을 열어주세요.');
  const context = getReaderCacheContextSignature(app,c);
  const sameContext = () => app.state.current === c && getReaderCacheContextSignature(app,c) === context;
  const totalChunks = Math.max(1, Number(c.totalChunks) || 1);
  const selected = normalizeChunkSelection(chunks, totalChunks);
  if (!selected.length) return toast(app, 'info', '오프라인 준비', '저장할 구간이 없습니다.');
  if (options.confirmLarge !== false && selected.length > 120) {
    const ok = await showConfirmDialog({ title:'대량 오프라인 저장', message:`${selected.length}개 구간을 오프라인 캐시에 저장합니다. 계속할까요?`, confirmLabel:'저장' });
    if (!ok || !sameContext()) return;
  }
  app.state.offlineDownloadAbort?.abort?.();
  const controller = new AbortController();
  const assetSignal = getOfflineAssetSessionSignal();
  const abortForAssetChange = () => controller.abort(assetSignal.reason);
  app.state.offlineDownloadAbort = controller;
  const ownsDownload = () => app.state.offlineDownloadAbort === controller;
  const check = () => {
    if (!ownsDownload() || controller.signal.aborted || !sameContext()) throw abortError();
  };
  const first = selected[0];
  const last = selected[selected.length - 1];
  const total = selected.length;
  const panel = app.els.offlineDownloadStatus;
  const dock = app.els.offlineDownloadStatusDock;
  panel?.removeAttribute('hidden');
  dock?.setAttribute('hidden','');
  setOfflineDownloadStatus(app, {
    context,
    running: true,
    interrupted: false,
    verified: false,
    label: options.label || '선택 구간',
    start: Number(options.start) || first,
    end: Number(options.end) || last,
    total,
    done: 0,
    currentChunk: 0,
    cached: 0,
    fetched: 0,
    failed: 0,
    failedChunks: [],
    lastError: '',
    error: ''
  });
  const failedChunks = new Set();
  try {
    assetSignal.addEventListener('abort',abortForAssetChange,{once:true});
    const [writeToken, assetCheckpoint] = await Promise.all([captureReaderCacheWrite(app), captureOfflineAssetCheckpoint()]);
    check();
    await prepareOfflineShell(controller.signal);
    check();
    if(!await saveOfflineJson(`/api/novels/${encodeURIComponent(c.novel.id)}/meta`,{novel:c.novel})) throw new Error('작품 정보를 브라우저에 저장하지 못했습니다.');
    check();
    if(c.novel.isMultiFile && Array.isArray(c.novel.episodes)) {
      if(!await saveOfflineJson(`/api/novels/${encodeURIComponent(c.novel.id)}/episodes`,{episodes:c.novel.episodes})) throw new Error('화수 정보를 저장하지 못했습니다.');
      check();
    }
    let cachedCount = 0;
    let fetchedCount = 0;
    const fetchedChunks = new Set();
    let lastError = '';
    for (let index = 0; index < selected.length; index += 1) {
      const chunk = selected[index];
      check();
      setOfflineDownloadStatus(app, { currentChunk: chunk });
      try {
        let data = await readChunkPayloadFromCache(app, c, chunk);
        check();
        const needsFetch=!data || data.__illustrationsNeedRefresh && globalThis.navigator?.onLine!==false;
        if (needsFetch) {
          data = await app.api.content({ novelId:c.novel.id, episodeId:c.episode?.id || null, chunk, preprocess:app.state.prefs.preprocess }, { signal: controller.signal });
          check();
          if(data.currentChunk!=null && Number(data.currentChunk)!==chunk) throw new Error('본문 구간이 변경되었습니다. 작품을 다시 연 뒤 시도해 주세요.');
          const blocks = splitContentBlocks(String(data.content || ''));
          if(!await writeChunkPayloadToCache(app, c, chunk, data, blocks, writeToken)) throw new Error('본문을 브라우저에 저장하지 못했습니다. 저장 공간과 캐시 설정을 확인해 주세요.');
          check();
        }
        if(data.__illustrationsNeedRefresh) throw new Error('삽화 정보를 갱신하려면 온라인에서 다시 준비해 주세요.');
        await prepareOfflineIllustrations(data,{signal:controller.signal});
        if(needsFetch){
          fetchedChunks.add(chunk);
          fetchedCount+=1;
        } else cachedCount+=1;
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        failedChunks.add(chunk);
        lastError = error?.message || String(error);
      }
      check();
      setOfflineDownloadStatus(app, { done: index + 1, cached: cachedCount, fetched: fetchedCount, failed: failedChunks.size, lastError });
    }
    // Automatic cache limits may evict early chunks during a large request.
    // Verify durability after pruning instead of reporting the download loop as success.
    await pruneReaderCache(app,{force:true});
    check();
    const candidates = selected.filter(chunk=>!failedChunks.has(chunk));
    if (candidates.length) {
      const stored = await getDurableReaderCacheChunks(app,c,candidates,{signal:controller.signal});
      check();
      for (const chunk of candidates) {
        if (stored.has(chunk)) continue;
        failedChunks.add(chunk);
        if(fetchedChunks.has(chunk))fetchedCount-=1;
        else cachedCount-=1;
        lastError='캐시 한도 또는 저장 공간 때문에 일부 본문이 보관되지 않았습니다. 저장 구간을 줄여 다시 준비해 주세요.';
      }
    }
    await verifyOfflineAssetCheckpoint(assetCheckpoint);
    check();
    setOfflineDownloadStatus(app, { running: false, verified: true, done: total, currentChunk: 0, cached: cachedCount, fetched: fetchedCount, failed: failedChunks.size, failedChunks: [...failedChunks], error: failedChunks.size ? lastError : '', lastError });
    app.offlineStatus?.refreshCoverage?.();
    if (failedChunks.size) toast(app, 'warn', '오프라인 준비 일부 실패', `완료 ${total - failedChunks.size}/${total} · 실패 ${failedChunks.size}개 · ${lastError}`);
    else toast(app, 'success', '오프라인 준비', `${options.label || '선택'} ${total}개 구간을 준비했습니다.`);
  } catch (e) {
    if (!ownsDownload()) return;
    if (!sameContext()) {
      resetOfflineDownloadStatus(app);
    } else if (controller.signal.aborted || e?.name === 'AbortError') {
      const assetChange = assetSignal.aborted && assetSignal.reason?.message || e?.name==='AbortError' && !controller.signal.aborted && e.message;
      setOfflineDownloadStatus(app, { running: false, interrupted: true, failedChunks: assetChange ? [] : [...failedChunks], error: assetChange || '사용자가 중단함', currentChunk: 0 });
      toast(app, 'info', '오프라인 준비 중단', assetChange || '진행 중인 캐시 저장을 취소했습니다.');
    } else {
      setOfflineDownloadStatus(app, { running: false, currentChunk: 0, failedChunks: [...failedChunks], error: e.message || String(e) });
      toast(app, 'error', '오프라인 준비 실패', e.message || String(e));
    }
  } finally {
    assetSignal.removeEventListener('abort',abortForAssetChange);
    if (ownsDownload()) {
      app.state.offlineDownloadAbort = null;
      app.offlineStatus?.update?.('offline-prepare-done');
    }
  }
}

function normalizeChunkSelection(chunks, totalChunks) {
  const max = Math.max(1, Number(totalChunks) || 1);
  const seen = new Set();
  const out = [];
  (Array.isArray(chunks) ? chunks : []).forEach(value => {
    const chunk = Number(value);
    if (!Number.isSafeInteger(chunk) || chunk<1 || chunk>max || seen.has(chunk)) return;
    seen.add(chunk);
    out.push(chunk);
  });
  return out.sort((a, b) => a - b);
}

function abortError() {
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}
