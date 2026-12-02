import {focusControls,visibleControl,topNativeDialog} from './focus-navigation.mjs';
export const V676_MODAL_FOCUS_MANAGER_PASS = 'v676-modal-stack-focus-manager-pass';
export const V675_MODAL_FOCUS_MANAGER_PASS = 'v675-modal-focus-manager-pass';

const modalStack = [];
let backgroundSnapshot = new Map();
let baseReturnFocus = null;

const focusableElements=root=>focusControls(root);

function bodyChildFor(node) {
  let current = node;
  while (current?.parentElement && current.parentElement !== document.body) current = current.parentElement;
  return current?.parentElement === document.body ? current : node;
}

function rememberBodyChildren() {
  for (const node of Array.from(document.body?.children || [])) {
    if (backgroundSnapshot.has(node)) continue;
    backgroundSnapshot.set(node, { inert:!!node.inert, ariaHidden:node.getAttribute('aria-hidden') });
  }
}

function restoreNode(node, snapshot) {
  if (!node?.isConnected || !snapshot) return;
  try { node.inert = !!snapshot.inert; } catch {}
  if (snapshot.ariaHidden == null) node.removeAttribute('aria-hidden');
  else node.setAttribute('aria-hidden', snapshot.ariaHidden);
}

function syncModalEnvironment() {
  rememberBodyChildren();
  const top = modalStack[modalStack.length - 1] || null;
  const topBodyChildren = top ? new Set([bodyChildFor(top.overlay), bodyChildFor(top.dialog)].filter(Boolean)) : new Set();
  // Error actions remain usable above a modal; its background stays inert.
  const toasts=document.getElementById?.('toast-wrap');
  if(top && toasts)topBodyChildren.add(bodyChildFor(toasts));
  if (!top) {
    for (const [node, snapshot] of backgroundSnapshot) restoreNode(node, snapshot);
    backgroundSnapshot = new Map();
    return;
  }
  for (const node of Array.from(document.body?.children || [])) {
    const snapshot = backgroundSnapshot.get(node) || { inert:false, ariaHidden:null };
    if (topBodyChildren.has(node)) {
      restoreNode(node, snapshot);
      continue;
    }
    try { node.inert = true; } catch {}
    node.setAttribute('aria-hidden', 'true');
  }
}

function focusRecord(record) {
  if (!record || record.closed || modalStack.at(-1)!==record) return;
  const native=topNativeDialog();if(native&&native!==record.dialog)return;
  const target = typeof record.initialFocus === 'function' ? record.initialFocus() : record.initialFocus;
  ((visibleControl(target)?target:null) || focusableElements(record.dialog)[0] || record.dialog)?.focus?.({ preventScroll:true });
}

export function getActiveModalCount() {
  return modalStack.filter(record => !record.closed).length;
}

export function activateModalFocus({ overlay, dialog, initialFocus = null, returnFocus = null, onRequestClose = null, accessibleName = '' } = {}) {
  if (!overlay || !dialog) return () => {};
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1');
  if (!dialog.hasAttribute('aria-label') && !dialog.hasAttribute('aria-labelledby') && accessibleName) dialog.setAttribute('aria-label', accessibleName);

  if (!modalStack.length) {
    backgroundSnapshot = new Map();
    baseReturnFocus = returnFocus || document.activeElement;
  }
  const record = {
    overlay,
    dialog,
    initialFocus,
    previousFocus:returnFocus || document.activeElement,
    onRequestClose,
    closed:false
  };
  modalStack.push(record);
  syncModalEnvironment();

  const onKeydown = event => {
    if (modalStack[modalStack.length - 1] !== record) return;
    const native=topNativeDialog();if(native&&native!==dialog)return;
    if(event.defaultPrevented||event.isComposing||event.keyCode===229)return;
    if (event.key === 'Escape') {
      event.preventDefault();event.stopPropagation();
      onRequestClose?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const toastRoot=document.getElementById?.('toast-wrap');
    const focusables = [...focusableElements(dialog),...focusableElements(toastRoot)];
    const containsActive=dialog.contains(document.activeElement)||toastRoot?.contains(document.activeElement);
    if (!focusables.length) {
      event.preventDefault();
      dialog.focus({ preventScroll:true });
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && (document.activeElement === first || !containsActive)) {
      event.preventDefault();
      last.focus({ preventScroll:true });
    } else if (!event.shiftKey && (document.activeElement === last || !containsActive)) {
      event.preventDefault();
      first.focus({ preventScroll:true });
    }
  };
  document.addEventListener('keydown', onKeydown, true);
  requestAnimationFrame(() => focusRecord(record));

  return () => {
    if (record.closed) return;
    record.closed = true;
    document.removeEventListener('keydown', onKeydown, true);
    dialog.removeAttribute?.('aria-modal');
    const index = modalStack.lastIndexOf(record);
    const wasTop = index === modalStack.length - 1;
    if (index >= 0) modalStack.splice(index, 1);
    syncModalEnvironment();
    requestAnimationFrame(() => {
      const top = modalStack[modalStack.length - 1] || null;
      if (top) {
        if(top.dialog.contains(document.activeElement))return;
        if(wasTop && record.previousFocus?.isConnected && top.dialog.contains(record.previousFocus))record.previousFocus.focus?.({preventScroll:true});
        else focusRecord(top);
        return;
      }
      if(topNativeDialog())return;
      const target = baseReturnFocus?.isConnected && visibleControl(baseReturnFocus) ? baseReturnFocus : record.previousFocus;
      baseReturnFocus = null;
      const active=document.activeElement;
      // A user can choose the reader or a library item before this frame runs.
      // Keep that valid focus instead of taking it back to the old opener.
      if(active && active!==document.body && active!==document.documentElement && active.isConnected
        && !dialog.contains(active) && !overlay.contains(active) && !active.closest?.('[inert]') && active.getClientRects?.().length!==0)return;
      if(visibleControl(target))target.focus?.({ preventScroll:true });
    });
  };
}
