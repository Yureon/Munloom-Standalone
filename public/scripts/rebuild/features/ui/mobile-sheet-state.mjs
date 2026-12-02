import { activateModalFocus } from './modal-focus-manager.mjs';
export const MOBILE_SHEET_STATE_PASS = 'v735-mobile-sheet-backdrop-inert-pass';

export function activateMobileSheetState({ dialog, trigger = null, onRequestClose = null, className = '', backdropHost = null } = {}) {
  const doc = globalThis.document;
  if (!dialog || !doc?.body) return () => {};
  const backdrop = doc.createElement('button');
  backdrop.type = 'button';
  backdrop.className = `mobile-sheet-backdrop${className ? ` ${className}` : ''}`;
  backdrop.tabIndex = -1;
  backdrop.setAttribute('aria-label', '패널 닫기');
  backdrop.dataset.mobileSheetStatePass = MOBILE_SHEET_STATE_PASS;
  backdrop.dataset.modalFocusManagerPass = 'v745-unified-modal-focus-pass';
  const host = backdropHost?.isConnected ? backdropHost : doc.body;
  host.append(backdrop);

  const snapshots = new Map();
  const remember = node => {
    if (!node || snapshots.has(node)) return;
    snapshots.set(node, { inert:!!node.inert, ariaHidden:node.getAttribute('aria-hidden') });
  };
  const hide = node => {
    remember(node);
    try { node.inert = true; } catch {}
    node.setAttribute('aria-hidden', 'true');
  };
  let current = dialog;
  while (current?.parentElement) {
    const parent = current.parentElement;
    for (const sibling of Array.from(parent.children || [])) {
      if (sibling === current || sibling === backdrop) continue;
      hide(sibling);
    }
    if (parent === doc.body) break;
    current = parent;
  }
  try { backdrop.inert = false; } catch {}
  backdrop.removeAttribute('aria-hidden');
  dialog.dataset.mobileSheetStatePass = MOBILE_SHEET_STATE_PASS;
  dialog.dataset.modalFocusManagerPass = 'v745-unified-modal-focus-pass';
  doc.body.classList.add('mobile-sheet-open');

  let closed = false;
  const closeRequest = () => onRequestClose?.();
  backdrop.addEventListener('click', closeRequest);
  const deactivateModal = activateModalFocus({
    overlay:backdrop,
    dialog,
    returnFocus:trigger,
    onRequestClose:closeRequest,
    accessibleName:dialog.getAttribute('aria-label') || '패널'
  });

  return () => {
    if (closed) return;
    closed = true;
    backdrop.removeEventListener('click', closeRequest);
    deactivateModal();
    backdrop.remove();
    for (const [node, snapshot] of snapshots) {
      if (!node?.isConnected) continue;
      try { node.inert = snapshot.inert; } catch {}
      if (snapshot.ariaHidden == null) node.removeAttribute('aria-hidden');
      else node.setAttribute('aria-hidden', snapshot.ariaHidden);
    }
    doc.body.classList.remove('mobile-sheet-open');
  };
}
