import { clearLibraryBulkSelectionState } from './library-bulk-selection.mjs';
import { toast } from './ui.mjs';
import { activateMobileSheetState } from './ui/mobile-sheet-state.mjs';
import { getActiveModalCount } from './ui/modal-focus-manager.mjs';
import { loadLocal, saveLocalIfChanged } from '../core/storage.mjs';

const titleJumpAvailable = app => app.state.libraryViewMode === 'shelf' &&
  app.state.libraryShelfSort === 'title' && !app.state.libraryLocalOpen;

function installTitleJumpDrag(trigger, on, open) {
  const key = 'libraryTitleJumpPosition';
  const stored = loadLocal(key, null);
  let savedY = Number.isFinite(stored?.y) ? stored.y : null;
  let drag = null;
  let suppressPointerClick = false;
  let touchTap = false;

  function applyPosition(y) {
    if (y === null) trigger.style.removeProperty('--library-title-jump-y');
    else trigger.style.setProperty('--library-title-jump-y', `${y}px`);
  }

  function finishDrag(commit) {
    if (!drag) return;
    const { pointerId, moved } = drag;
    drag = null;
    if (moved) {
      if (commit && !trigger.hidden && !trigger.inert) {
        const { top, height } = trigger.getBoundingClientRect();
        savedY = top + height / 2;
        saveLocalIfChanged(key, { y:savedY });
      }
      applyPosition(savedY);
    }
    if (trigger.hasPointerCapture(pointerId)) trigger.releasePointerCapture(pointerId);
  }

  on(trigger, 'pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    suppressPointerClick = false;
    touchTap = false;
    const { top, height } = trigger.getBoundingClientRect();
    if (event.pointerType !== 'touch') trigger.setPointerCapture(event.pointerId);
    drag = { pointerId:event.pointerId, startX:event.clientX, startY:event.clientY,
      centerY:top + height / 2, moved:false };
  });
  on(trigger, 'pointermove', event => {
    if (drag?.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      trigger.setPointerCapture(event.pointerId);
      drag.moved = true;
      suppressPointerClick = true;
    }
    applyPosition(drag.centerY + dy);
  });
  on(trigger, 'pointerup', event => {
    if (drag?.pointerId !== event.pointerId) return;
    touchTap = event.pointerType === 'touch' && !drag.moved &&
      Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6;
    finishDrag(true);
  });
  on(trigger, 'touchend', event => {
    // Suppress the browser's compatibility click before showing the backdrop.
    // Otherwise that click may land on the new backdrop and close the drawer.
    if ((touchTap || suppressPointerClick) && event.cancelable) event.preventDefault();
    if (!touchTap) return;
    touchTap = false;
    open();
  }, {passive:false});
  on(trigger, 'touchcancel', () => {
    touchTap = false;
  });
  on(trigger, 'pointercancel', event => {
    if (drag?.pointerId === event.pointerId) finishDrag(false);
  });
  on(trigger, 'lostpointercapture', event => {
    if (event.target === trigger && drag?.pointerId === event.pointerId) finishDrag(false);
  });
  on(window, 'blur', () => finishDrag(false));
  on(window, 'pagehide', () => finishDrag(false));
  on(trigger, 'click', event => {
    if (suppressPointerClick && event.detail > 0) {
      event.preventDefault();
      suppressPointerClick = false;
      return;
    }
    open();
  });
  applyPosition(savedY);
}

export function syncLibraryTitleJump(app) {
  const trigger = app.els?.libraryTitleJumpTrigger || document.getElementById?.('library-title-jump-trigger');
  if (!trigger) return;
  const enabled = titleJumpAvailable(app);
  const visible = enabled && app.state.libraryTitleJumpVisible !== false;
  if (trigger.hidden === visible) trigger.hidden = !visible;
  if (!enabled) { app.state.libraryTitleJumpClose?.(); return; }
  const grid = app.els?.libraryTitleJumpOptions || document.getElementById?.('library-title-jump-options');
  const groups = app.state.libraryShelfTitleIndex || [];
  const signature = JSON.stringify(groups);
  const indexChanged = grid.dataset.indexSignature !== signature;
  if (indexChanged) {
    const nodes = groups.map(({key,count}) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.titleInitial = key;
      const label = document.createElement('span');
      label.textContent = key === '#' ? '기타' : key;
      if (key !== '#') { label.translate = false; label.dataset.userContent = ''; }
      const amount = document.createElement('small');
      amount.textContent = String(count);
      button.append(label, amount);
      return button;
    });
    grid.replaceChildren(...nodes);
    grid.dataset.indexSignature = signature;
  }
  const busy = !!(app.state.libraryShelfLoading || app.state.libraryBulkSelectionBusy);
  if (indexChanged || grid.dataset.indexBusy !== String(busy)) {
    grid.querySelectorAll('button').forEach(button => { if (button.disabled !== busy) button.disabled = busy; });
    grid.dataset.indexBusy = String(busy);
  }
}

export function installLibraryTitleJump(app, on, deps) {
  const trigger = app.els.libraryTitleJumpTrigger;
  const overlay = app.els.libraryTitleJumpOverlay;
  const panel = app.els.libraryTitleJump;
  if (!trigger || !overlay || !panel) return;
  let deactivate = null;
  const enabled = () => titleJumpAvailable(app);
  const close = () => {
    if (overlay.hidden) return;
    overlay.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('library-title-drawer-open');
    deactivate?.();
    deactivate = null;
  };
  app.state.libraryTitleJumpClose = close;
  const open = () => {
    if (!enabled() || !overlay.hidden || app.state.libraryBulkSelectionBusy || getActiveModalCount()) return;
    syncLibraryTitleJump(app);
    panel.style.animationDuration = `${Math.max(0, Math.min(600, Number(app.state.prefs?.animationsMs) || 0))}ms`;
    overlay.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    document.body.classList.add('library-title-drawer-open');
    deactivate = activateMobileSheetState({dialog:panel, trigger:trigger.hidden ? null : trigger, onRequestClose:close, className:'library-title-jump-backdrop', backdropHost:overlay});
  };
  installTitleJumpDrag(trigger, on, open);
  const visibility = document.getElementById('library-title-jump-visible');
  if (visibility) {
    visibility.checked = app.state.libraryTitleJumpVisible !== false;
    on(visibility, 'change', () => {
      app.state.libraryTitleJumpVisible = visibility.checked;
      saveLocalIfChanged('libraryTitleJumpVisible', visibility.checked);
      syncLibraryTitleJump(app);
    });
  }
  on(app.els.libraryTitleJumpClose, 'click', close);
  on(window, 'pagehide', close);

  // Only a confirmed horizontal movement owns the touch. Vertical scrolling,
  // taps, multiple fingers and swipes starting away from the edge stay native.
  const installSwipe = (root, direction) => {
    let gesture = null;
    const cancel = () => { gesture = null; };
    const valid = () => enabled() && !app.state.libraryBulkSelectionBusy && (direction > 0 ? overlay.hidden && !getActiveModalCount() : !overlay.hidden);
    const consume = event => { if (event.cancelable) event.preventDefault(); event.stopImmediatePropagation(); };
    on(root, 'touchstart', event => {
      cancel();
      if (!valid() || event.touches.length !== 1 || event.defaultPrevented) return;
      const target = event.target;
      if (target.closest?.('input,select,textarea,a,[contenteditable],button:not(.library-shelf-open-btn):not([data-title-initial])')) return;
      const touch = event.touches[0], rect = root.getBoundingClientRect();
      const x = touch.clientX - rect.left;
      if (direction > 0 && (x < 0 || x > Math.min(48, rect.width / 4))) return;
      gesture = {id:touch.identifier,x:touch.clientX,y:touch.clientY,dx:0,claimed:false};
    }, {capture:true,passive:true});
    const update = touch => {
      const dx = (touch.clientX - gesture.x) * direction, dy = touch.clientY - gesture.y;
      gesture.dx = dx;
      if (!gesture.claimed && ((Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) || dx < -12)) { cancel(); return; }
      if (!gesture.claimed && dx > 14 && dx > Math.abs(dy) * 1.4) {
        gesture.claimed = true;
        clearTimeout(app.state.libraryLongPressTimer || 0);
        app.state.libraryLongPressTimer = 0;
        app.state.libraryLongPressPoint = null;
      }
    };
    on(root, 'touchmove', event => {
      if (!gesture) return;
      if (!valid() || event.touches.length !== 1) { cancel(); return; }
      const touch = Array.from(event.touches).find(t => t.identifier === gesture.id);
      if (!touch) { cancel(); return; }
      update(touch);
      if (gesture?.claimed) consume(event);
    }, {capture:true,passive:false});
    on(root, 'touchend', event => {
      if (!gesture) return;
      if (!valid()) { cancel(); return; }
      const touch = Array.from(event.changedTouches).find(t => t.identifier === gesture.id);
      if (!touch) return;
      update(touch);
      const saved = gesture; cancel();
      if (!saved?.claimed) return;
      consume(event);
      if (saved.dx >= 48) direction > 0 ? open() : close();
    }, {capture:true,passive:false});
    on(root, 'touchcancel', cancel, {capture:true,passive:true});
    on(window, 'pagehide', cancel);
  };
  installSwipe(document.body, 1);
  installSwipe(panel, -1);
  on(document.getElementById?.('library-title-jump-options'), 'click', async event => {
    const button = event.target.closest?.('[data-title-initial]');
    if (!button || button.disabled || !enabled()) return;
    app.library?.cancelPendingRender?.();
    clearLibraryBulkSelectionState(app, { reason:'title-initial-jump' });
    app.state.libraryNavigationTarget = null;
    close();
    const result = await deps.loadShelfPage?.(app, { reset:true, titleInitial:button.dataset.titleInitial, source:'title-initial-jump' });
    if (!result?.loaded) return;
    if (result.titleJump?.found === false) toast(app, 'info', '해당 초성의 작품이 없습니다.', '');
    else app.els.novelList?.querySelector('.library-shelf-open-btn')?.focus({ preventScroll:true });
  });
}
