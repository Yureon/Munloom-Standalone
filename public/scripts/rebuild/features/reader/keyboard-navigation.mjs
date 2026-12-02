import { readerControlPrefs } from './control-prefs.mjs';
import { clamp } from '../../core/utils.mjs';
import { findShortcutAction, shortcutFromEvent } from '../settings/shortcut-match.mjs';
import { KEYBOARD_ACTIONS, normalizeShortcutMap, READER_KEYBOARD_NAV_ACTIONS, shortcutActionContext } from '../settings/shortcut-model.mjs';
import { hardwareNavigationBlocked } from '../hardware-navigation.mjs';

export const READER_KEYBOARD_PAGE_PASS = 'v917-reader-keyboard-screen-page-pass';

export function canHandleReaderKeyboard(app, event) {
  return !hardwareNavigationBlocked(app) && readerKeyboardContextAvailable(app,event);
}

function readerKeyboardContextAvailable(app,event) {
  const reader = app?.els?.reader;
  if (!reader || !app.state?.current || app.isLibraryProfile || reader.hidden || reader.clientHeight <= 0 || reader.style?.display === 'none') return false;
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || document.hidden) return false;
  if (document.body?.classList?.contains('modal-layer-open') || document.body?.classList?.contains('settings-page-active')) return false;
  if (document.querySelector?.('.reader-jump-overlay.open,.ui-dialog-overlay.open,dialog[open]')) return false;
  if (document.body?.classList?.contains('mobile-library-overlay') && (document.body.classList.contains('library-open') || app.els.sidebar?.classList?.contains('open'))) return false;
  const target = event.target;
  if (target?.isContentEditable || target?.closest?.('input,textarea,select,button,a,label,[contenteditable="true"],[role="slider"],[role="tab"],[role="button"],[role="menuitem"],[role="dialog"],.reader-jump-panel,.reader-jump-overlay')) return false;
  return true;
}

export function createReaderKeyboardNavigation(app, { scrollPage, cancelScroll, toggleFullscreen, toggleChrome, openLibrary, onBoundary, now = () => performance.now() }) {
  let pending = null;
  let lastStepAt = -Infinity;
  function cancel() {
    pending = null;
    lastStepAt = -Infinity;
    cancelScroll?.();
  }
  function handle(event, actionId = '') {
    if (!readerKeyboardContextAvailable(app, event)) return false;
    const action=actionId||findShortcutAction(app,READER_KEYBOARD_NAV_ACTIONS,event);
    if(hardwareNavigationBlocked(app)){
      if(action || ['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key))event.preventDefault();
      cancel();return false;
    }
    if(action==='readerChromeToggle'){
      event.preventDefault();
      // The shared chrome transition cancels scrolling and preserves its anchor.
      // Drop keyboard intent here without starting the same cancellation twice.
      if(!event.repeat){pending=null;lastStepAt=-Infinity;toggleChrome?.();}
      return true;
    }
    if(action==='readerLibrary'){
      event.preventDefault();
      if(!event.repeat){cancel();openLibrary?.();}
      return true;
    }
    const forward = ['readerNext','readerPageNext'].includes(action);
    const backward = ['readerPrev','readerPagePrev'].includes(action);
    if (!forward && !backward) {
      if (action!=='fullscreen') {
        // An explicitly removed/remapped reader key must not fall back to the
        // browser's small pixel scroll. Other configured app actions keep it.
        if (['ArrowUp','ArrowDown'].includes(event.key) && shortcutFromEvent(event) === event.key){
          const map=normalizeShortcutMap(app.state.prefs?.shortcuts);
          if(!KEYBOARD_ACTIONS.some(({id})=>shortcutActionContext(id)==='reader'&&map[id].includes(event.key)))event.preventDefault();
        }
        return false;
      }
      event.preventDefault();
      if (!event.repeat) { cancel(); toggleFullscreen?.(); }
      return true;
    }
    event.preventDefault();
    const reader = app.els.reader;
    const direction = forward ? 1 : -1;
    if (readerControlPrefs(app).readerReadingMode === 'paged') {
      if (event.repeat && now() - lastStepAt < 200) return true;
      pending = null; lastStepAt = now();
      scrollPage(direction, 'keyboard');
      return true;
    }
    const current = app.state.current;
    const sessionId = app.state.readerSessionId;
    const sameContext = pending && pending.current === current && pending.sessionId === sessionId
      && pending.height === reader.clientHeight && pending.scrollHeight === reader.scrollHeight;
    const active = sameContext && app.state.readerTapNavAnimationFrame && app.state.readerTapNavAnimationSource === 'keyboard';
    const reversible = sameContext && (active || Math.abs(reader.scrollTop - pending.targetTop) <= 1);
    const duration = clamp(readerControlPrefs(app).tapSpeed ?? 400, 100, 800);
    // Holding a key advances once per settled animation, rather than queuing
    // many unseen pages. Deliberate taps and reversals use the planned target.
    if (event.repeat && ((active && pending.direction === direction) || now() - lastStepAt < Math.min(180, duration))) return true;
    const step = Math.max(1, Math.round(reader.clientHeight * clamp(readerControlPrefs(app).tapScrollPercent ?? 90, 30, 100) / 100));
    const baseTop = active ? pending.targetTop : reader.scrollTop;
    const nextTop = reversible && pending.direction !== direction ? pending.fromTop : baseTop + direction * step;
    const targetTop = clamp(nextTop, 0, Math.max(0, reader.scrollHeight - reader.clientHeight));
    if (!active && !event.repeat && Math.abs(targetTop - reader.scrollTop) <= 1 && onBoundary?.(direction)) {
      cancel();
      return true;
    }
    pending = { current, sessionId, fromTop:baseTop, targetTop, direction, height:reader.clientHeight, scrollHeight:reader.scrollHeight };
    lastStepAt = now();
    scrollPage(direction, 'keyboard', { targetTop });
    return true;
  }
  return { handle, cancel, pass:READER_KEYBOARD_PAGE_PASS };
}
