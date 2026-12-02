import { loadLocal, saveLocalIfChanged, getScopedStorageKey } from '../core/storage.mjs';
import { persistLibraryUi } from '../state/app-state.mjs';
import { clearLibraryBulkSelectionState } from './library-bulk-selection.mjs';
import { toast } from './ui.mjs';

const KEY = 'libraryShuffleState';
const MAX_WAIT = 5 * 60 * 1000;
export function syncLibraryShuffle(app) { app.state.libraryShuffleControl?.sync(); }

export function installLibraryShuffle(app, on, deps) {
  const button = app.els.libraryReshuffleBtn, wait = app.els.libraryReshuffleWait;
  if (!button || !wait) return;
  let state = loadLocal(KEY, {}) || {}, pending = false, timer = 0, timerUntil = 0, disposed = false, paused = false, controller = null;
  const active = () => app.state.libraryViewMode === 'shelf' && app.state.libraryShelfSort === 'random';
  const cancelTimer = () => { clearTimeout(timer); timer = 0; timerUntil = 0; };
  const sync = () => {
    if (disposed) return;
    const visible = active();
    if (button.hidden === visible) button.hidden = !visible;
    const remaining = state.exempt === true ? 0 : Math.max(0, Math.min(MAX_WAIT, Number(state.until || 0)-Date.now()));
    const disabled = pending || remaining > 0 || app.state.libraryShelfLoading || app.state.libraryBulkSelectionBusy || Number(app.state.libraryShelfTotal) < 2;
    if (button.disabled !== !!disabled) button.disabled = !!disabled;
    if (wait.hidden !== !remaining) wait.hidden = !remaining;
    const minutes = remaining ? Math.ceil(remaining/60000) : 0;
    if (wait.dataset.remainingMinutes !== String(minutes)) {
      wait.dataset.remainingMinutes = String(minutes);
      wait.textContent = minutes ? `${minutes}분 후` : '';
    }
    if (paused || document.hidden || !visible || !remaining) { cancelTimer(); return; }
    if (timer && timerUntil === state.until) return;
    cancelTimer();
    timerUntil = state.until;
    // At most one update per displayed minute; no network traffic or hidden timers.
    timer = setTimeout(() => { timer = 0; sync(); }, (remaining % 60000 || 60000) + 50);
  };
  const applyStatus = value => {
    if (!value || typeof value.remainingMs !== 'number') return;
    const until = value.remainingMs > 0 && value.exempt !== true ? Math.ceil((Date.now()+Math.min(MAX_WAIT,value.remainingMs))/1000)*1000 : 0;
    if (Math.abs(Number(state.until || 0)-until)<1500 && state.exempt === (value.exempt === true)) return;
    state = {until,exempt:value.exempt===true};
    saveLocalIfChanged(KEY,state);
    sync();
  };
  on(window,'txt-reader:library-shuffle-state',event=>applyStatus(event.detail));
  on(window,'storage',event=>{
    if(event.key!==getScopedStorageKey(KEY))return;
    try { state=JSON.parse(event.newValue || '{}') || {}; sync(); } catch {}
  });
  on(document,'visibilitychange',sync);
  on(window,'pagehide',()=>{paused=true;cancelTimer();controller?.abort();});
  on(window,'pageshow',()=>{paused=false;sync();});
  on(button,'click',async()=>{
    if (pending || !active() || button.disabled) return;
    pending = true;
    sync();
    app.library?.cancelPendingRender?.();
    controller = new AbortController();
    try {
      const result = await app.api.post('/api/novels/shelf/shuffle',{}, {signal:controller.signal});
      if (disposed || paused) return;
      applyStatus(result.shuffle);
      if (!result.ok || !result.seed) return;
      app.state.libraryNavigationPersistedUi = null;
      app.state.libraryNavigationTarget = null;
      clearLibraryBulkSelectionState(app,{reason:'shelf-reshuffle'});
      app.state.libraryShelfRandomSeed = String(result.seed);
      persistLibraryUi(app.state);
      if (active()) await deps.loadShelfPage?.(app,{reset:true,source:'shelf-reshuffle'});
    } catch(error) {
      if (disposed || paused || error?.name==='AbortError') return;
      if (error?.data?.shuffle) applyStatus(error.data.shuffle);
      if (error?.data?.error !== 'library_shuffle_cooldown') toast(app,'error','다시 섞기에 실패했습니다.',error?.message || String(error));
    } finally {pending=false;controller=null;sync();}
  });
  app.state.libraryShuffleControl = {sync,dispose(){disposed=true;cancelTimer();controller?.abort();}};
  sync();
}
