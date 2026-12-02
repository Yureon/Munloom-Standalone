import { createEl } from '../../core/utils.mjs';
import { activateModalFocus } from './modal-focus-manager.mjs';

export const UI_DIALOG_PROMPTS_PASS = 'v1152-readable-dialog-pass';

function normalizeLines(value = '') {
  return String(value == null ? '' : value).replace(/\r\n?/g, '\n');
}

function createBaseDialog({ title = '확인', message = '', confirmLabel = '확인', cancelLabel = '취소', danger = false, returnFocus = null, messageIsUserContent = false } = {}) {
  const overlay = createEl('div', { class:'ui-dialog-overlay', dataset:{ uiDialogPromptsPass:UI_DIALOG_PROMPTS_PASS } });
  const dialog = createEl('div', { class:'ui-dialog-panel', tabindex:'-1' });
  const titleId = `ui-dialog-title-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const titleNode = createEl('h2', { id:titleId, class:'ui-dialog-title', text:String(title || '확인') });
  const body = createEl('div', { class:'ui-dialog-message', 'data-user-content':messageIsUserContent ? '' : null });
  normalizeLines(message).split('\n').forEach((line, index) => {
    if (index) body.append(document.createElement('br'));
    body.append(document.createTextNode(line));
  });
  const content = createEl('div', { class:'ui-dialog-content' }, [body]);
  const actions = createEl('div', { class:'ui-dialog-actions' });
  const cancel = createEl('button', { class:'ui-dialog-btn secondary', type:'button', text:String(cancelLabel || '취소') });
  const confirm = createEl('button', { class:`ui-dialog-btn primary${danger ? ' danger' : ''}`, type:'button', text:String(confirmLabel || '확인') });
  actions.append(cancel, confirm);
  dialog.append(titleNode, content, actions);
  dialog.setAttribute('aria-labelledby', titleId);
  overlay.append(dialog);
  document.body.append(overlay);
  let deactivateFocus = () => {};
  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    deactivateFocus();
    overlay.remove();
  };
  return { overlay, dialog, body, content, actions, cancel, confirm, cleanup, activate(onRequestClose, initialFocus = confirm) {
    deactivateFocus = activateModalFocus({ overlay, dialog, initialFocus, returnFocus, onRequestClose, accessibleName:String(title || '확인') });
    requestAnimationFrame(() => overlay.classList.add('open'));
  } };
}

export function showConfirmDialog({ title = '확인', message = '', confirmLabel = '확인', cancelLabel = '취소', danger = false, returnFocus = null, signal } = {}) {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    const ui = createBaseDialog({ title, message, confirmLabel, cancelLabel, danger, returnFocus });
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abort);
      ui.cleanup();
      resolve(!!value);
    };
    const abort = () => finish(false);
    signal?.addEventListener('abort', abort, { once:true });
    ui.cancel.addEventListener('click', () => finish(false));
    ui.confirm.addEventListener('click', () => finish(true));
    ui.overlay.addEventListener('click', event => { if (event.target === ui.overlay) finish(false); });
    ui.activate(() => finish(false), danger ? ui.cancel : ui.confirm);
  });
}

export function showPromptDialog({ title = '입력', message = '', value = '', placeholder = '', confirmLabel = '확인', cancelLabel = '취소', allowEmpty = true, validate = null, returnFocus = null, messageIsUserContent = false } = {}) {
  return new Promise(resolve => {
    const ui = createBaseDialog({ title, message, confirmLabel, cancelLabel, returnFocus, messageIsUserContent });
    const field = createEl('input', { class:'ui-dialog-input', type:'text', value:String(value ?? ''), placeholder:String(placeholder || ''), autocomplete:'off' });
    const error = createEl('div', { class:'ui-dialog-error', role:'status', hidden:true });
    const errorId = ui.dialog.getAttribute('aria-labelledby') + '-error';
    error.id = errorId;
    field.setAttribute('aria-labelledby', ui.dialog.getAttribute('aria-labelledby'));
    field.setAttribute('aria-describedby', errorId);
    ui.content.append(field, error);
    field.addEventListener('input', () => { error.hidden = true; error.textContent = ''; field.removeAttribute('aria-invalid'); });
    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      ui.cleanup();
      resolve(result);
    };
    const submit = () => {
      const next = String(field.value ?? '');
      if (!allowEmpty && !next.trim()) {
        error.hidden = false;
        field.setAttribute('aria-invalid', 'true');
        error.textContent = '값을 입력해 주세요.';
        field.focus();
        return;
      }
      if (typeof validate === 'function') {
        const result = validate(next);
        if (result !== true && result != null) {
          error.hidden = false;
        field.setAttribute('aria-invalid', 'true');
          error.textContent = String(result || '입력값을 확인해 주세요.');
          field.focus();
          return;
        }
      }
      finish(next);
    };
    ui.cancel.addEventListener('click', () => finish(null));
    ui.confirm.addEventListener('click', submit);
    field.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); submit(); }
    });
    ui.overlay.addEventListener('click', event => { if (event.target === ui.overlay) finish(null); });
    ui.activate(() => finish(null), field);
    requestAnimationFrame(() => field.select?.());
  });
}


export function showChoiceDialog({ title = '선택', message = '', choices = [], cancelLabel = '취소', danger = false, returnFocus = null, signal } = {}) {
  if (signal?.aborted) return Promise.resolve(null);
  return new Promise(resolve => {
    const ui = createBaseDialog({ title, message, confirmLabel:'확인', cancelLabel, danger, returnFocus });
    ui.confirm.remove();
    const buttons = [];
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abort);
      ui.cleanup();
      resolve(value == null ? null : value);
    };
    const abort = () => finish(null);
    signal?.addEventListener('abort', abort, { once:true });
    (Array.isArray(choices) ? choices : []).forEach((choice, index) => {
      const button = createEl('button', {
        class:`ui-dialog-btn ${choice?.primary ? 'primary' : 'secondary'}${choice?.danger ? ' danger' : ''}`,
        type:'button',
        text:String(choice?.label || choice?.value || `선택 ${index + 1}`)
      });
      button.addEventListener('click', () => finish(choice?.value));
      ui.actions.append(button);
      buttons.push(button);
    });
    ui.cancel.addEventListener('click', () => finish(null));
    ui.overlay.addEventListener('click', event => { if (event.target === ui.overlay) finish(null); });
    ui.activate(() => finish(null), buttons.find(button => button.classList.contains('primary')) || buttons[0] || ui.cancel);
  });
}

export function showCopyDialog({ title = '텍스트 복사', message = '', text = '', closeLabel = '닫기', returnFocus = null } = {}) {
  return new Promise(resolve => {
    const ui = createBaseDialog({ title, message, confirmLabel:closeLabel, cancelLabel:'취소', returnFocus });
    const field = createEl('textarea', { class:'ui-dialog-input ui-dialog-copy', readonly:'', spellcheck:'false', rows:'10' });
    field.value = String(text ?? '');
    field.setAttribute('aria-labelledby', ui.dialog.getAttribute('aria-labelledby'));
    ui.content.append(field);
    ui.cancel.hidden = true;
    ui.confirm.textContent = String(closeLabel || '닫기');
    let settled = false;
    const finish = () => { if (settled) return; settled = true; ui.cleanup(); resolve(true); };
    ui.confirm.addEventListener('click', finish);
    ui.overlay.addEventListener('click', event => { if (event.target === ui.overlay) finish(); });
    ui.activate(finish, field);
    requestAnimationFrame(() => { field.focus?.(); field.select?.(); });
  });
}
