import { byId, createEl } from '../../core/utils.mjs';

const READER_OVERLAY_PASS = 'v140';
const TOAST_MODAL_VISIBILITY_PASS = 'v163-toast-modal-visibility-pass';
const STATUS_PILL_FULLSCREEN_COMPACT_PASS = 'v462-status-pill-fullscreen-height-lock-pass';
const PILL_TOAST_FULLSCREEN_HEIGHT_LOCK_PASS = 'v464-pill-toast-fullscreen-height-lock-pass';
const PILL_STATUS_FULLSCREEN_STRICT_LOCK_PASS = 'v465-pill-status-fullscreen-strict-lock-pass';
const PILL_STATUS_FULLSCREEN_DOM_LOCK_PASS = 'v471-pill-status-fullscreen-dom-lock-pass';
const STATUS_PILL_BARS_VISIBILITY_ROLE_PASS = 'v478-status-pill-bars-visibility-role-pass';

export function ensureStatusDock() {
  const existing = byId('ui-status-dock');
  if (existing) {
    markReaderOverlayNode(existing, 'status-dock');
    existing.dataset.pillStatusFullscreenDomLockPass = PILL_STATUS_FULLSCREEN_DOM_LOCK_PASS;
    existing.setAttribute('aria-live', 'polite');
    existing.setAttribute('aria-atomic', 'false');
    return existing;
  }
  const dock = createEl('div', { id: 'ui-status-dock' });
  markReaderOverlayNode(dock, 'status-dock');
  dock.dataset.pillStatusFullscreenDomLockPass = PILL_STATUS_FULLSCREEN_DOM_LOCK_PASS;
  dock.setAttribute('aria-live', 'polite');
  dock.setAttribute('aria-atomic', 'false');
  document.body.append(dock);
  return dock;
}

function markReaderOverlayNode(node, role) {
  if (!node) return;
  node.dataset.readerOverlayPass = READER_OVERLAY_PASS;
  if (role) node.dataset.readerOverlayRole = role;
}

const TOAST_STACK_LIMIT = 4;
const TOAST_DEDUPE_WINDOW_MS = 1400;
const toastPendingQueues = new WeakMap();
export const TOAST_DEDUPE_LIMIT_PASS = 'v735-toast-dedupe-limit-pass';
export const TOAST_SHARED_STACK_PASS = 'v736-toast-shared-stack-pass';
export const TOAST_QUEUE_VISIBILITY_PASS = 'v738-toast-queue-visibility-pass';
export const TOAST_QUEUE_DETAIL_PASS = 'v740-toast-queue-detail-pass';
export const TOAST_QUEUE_SHEET_PASS = 'v741-toast-queue-sheet-pass';

function ensureToastWrap() {
  let wrap = byId('toast-wrap');
  if (!wrap) {
    wrap = createEl('div', { id: 'toast-wrap' });
    document.body.append(wrap);
  }
  markReaderOverlayNode(wrap, 'toast-stack');
  wrap.dataset.toastLayerPass = 'v163';
  wrap.dataset.toastModalVisibilityPass = TOAST_MODAL_VISIBILITY_PASS;
  wrap.dataset.pillToastFullscreenHeightLockPass = PILL_TOAST_FULLSCREEN_HEIGHT_LOCK_PASS;
  wrap.dataset.pillStatusFullscreenStrictLockPass = PILL_STATUS_FULLSCREEN_STRICT_LOCK_PASS;
  wrap.dataset.pillStatusFullscreenDomLockPass = PILL_STATUS_FULLSCREEN_DOM_LOCK_PASS;
  wrap.dataset.toastSharedStackPass = TOAST_SHARED_STACK_PASS;
  wrap.dataset.toastQueueVisibilityPass = TOAST_QUEUE_VISIBILITY_PASS;
  wrap.dataset.toastQueueDetailPass = TOAST_QUEUE_DETAIL_PASS;
  wrap.dataset.toastQueueSheetPass = TOAST_QUEUE_SHEET_PASS;
  let queueStatus = wrap.querySelector?.('.toast-queue-indicator');
  if (!queueStatus) {
    queueStatus = createEl('button', { class:'toast-queue-indicator', type:'button', hidden:true, dataset:{ toastQueueVisibilityPass:TOAST_QUEUE_VISIBILITY_PASS, toastQueueSheetPass:TOAST_QUEUE_SHEET_PASS } });
    wrap.append(queueStatus);
  }
  if (queueStatus.dataset.toastQueueSheetBound !== 'true') {
    queueStatus.dataset.toastQueueSheetBound = 'true';
    queueStatus.addEventListener('click', () => openToastQueueDetail(wrap, queueStatus));
  }
  wrap.setAttribute('aria-live', 'polite');
  wrap.setAttribute('aria-atomic', 'false');
  return wrap;
}

function toastQueue(wrap) {
  let queue = toastPendingQueues.get(wrap);
  if (!queue) {
    queue = [];
    toastPendingQueues.set(wrap, queue);
  }
  return queue;
}

function visibleToastCount(wrap) {
  return wrap?.querySelectorAll?.('.toast')?.length || 0;
}

async function openToastQueueDetail(wrap, returnFocus) {
  const queue = toastQueue(wrap).filter(entry => entry && !entry.closed?.());
  if (!queue.length) return;
  const lines = queue.map((entry, index) => {
    const title = String(entry?.element?.querySelector?.('.toast-title')?.textContent || '작업');
    const message = String(entry?.element?.querySelector?.('.toast-msg')?.textContent || '').trim();
    return `${index + 1}. ${title}${message ? ` — ${message}` : ''}`;
  });
  try {
    const mod = await import('./dialog-prompts.mjs');
    await mod.showChoiceDialog({
      title:'대기 중인 되돌리기',
      message:`현재 화면의 toast가 닫히면 아래 작업이 순서대로 표시됩니다.

${lines.join('\n')}`,
      choices:[],
      cancelLabel:'닫기',
      returnFocus
    });
  } catch {}
}

function syncToastQueueIndicator(wrap) {
  if (!wrap) return 0;
  const queue = toastQueue(wrap);
  for (let index = queue.length - 1; index >= 0; index -= 1) {
    if (!queue[index] || queue[index].closed?.()) queue.splice(index, 1);
  }
  const count = queue.length;
  const indicator = wrap.querySelector?.('.toast-queue-indicator');
  if (indicator) {
    indicator.hidden = count <= 0;
    const titles = queue.map(entry => String(entry?.element?.querySelector?.('.toast-title')?.textContent || '작업')).filter(Boolean);
    const preview = titles.slice(0, 2).join(' · ');
    const more = Math.max(0, titles.length - 2);
    indicator.textContent = count > 0 ? `되돌리기 대기 ${count}개 · ${preview}${more ? ` 외 ${more}개` : ''}` : '';
    indicator.title = titles.join(' · ');
    indicator.setAttribute('aria-label', count > 0 ? `대기 중인 되돌리기 ${count}개 자세히 보기` : '대기 중인 되돌리기 없음');
    indicator.dataset.toastQueueDetailPass = TOAST_QUEUE_DETAIL_PASS;
    indicator.dataset.toastQueueSheetPass = TOAST_QUEUE_SHEET_PASS;
  }
  wrap.dataset.toastQueuedActions = String(count);
  return count;
}

function pumpToastQueue(wrap) {
  if (!wrap) return;
  const queue = toastQueue(wrap);
  while (queue.length && visibleToastCount(wrap) < TOAST_STACK_LIMIT) {
    const entry = queue.shift();
    if (!entry || entry.closed?.()) continue;
    wrap.append(entry.element);
    entry.start?.();
  }
  syncToastQueueIndicator(wrap);
}

function makeToastRoom(wrap) {
  while (visibleToastCount(wrap) >= TOAST_STACK_LIMIT) {
    const oldestNonActionable = wrap.querySelector?.('.toast:not(.toast-actionable)');
    if (!oldestNonActionable) return false;
    oldestNonActionable.remove();
  }
  return true;
}

function appendManagedToast(wrap, entry, { actionable = false } = {}) {
  if (makeToastRoom(wrap)) {
    wrap.append(entry.element);
    entry.start?.();
    return true;
  }
  if (!actionable) return false;
  toastQueue(wrap).push(entry);
  entry.element.dataset.toastQueued = 'true';
  syncToastQueueIndicator(wrap);
  return false;
}

export const TOAST_ACTION_API_PASS = 'v751-toast-action-api-pass';
export const ERROR_TOAST_DETAIL_PASS = 'v766-error-toast-detail-pass';

export function toast(app, type, title, message, timeout = 2600) {
  if (timeout && typeof timeout === 'object' && !Array.isArray(timeout)) {
    const options = { ...timeout };
    if (Array.isArray(options.actions) && options.actions.some(action => typeof action?.onAction === 'function')) {
      return actionToast(app, type, title, message, options);
    }
    timeout = options.timeout == null ? 2600 : options.timeout;
  }
  const wrap = ensureToastWrap();
  const normalizedType = String(type || 'info');
  const effectiveTimeout = normalizedType === 'error' && Number(timeout) === 2600 ? 10000 : Math.max(1200, Number(timeout) || 2600);
  const toastKey = `${normalizedType}::${String(title || '')}::${String(message || '')}`;
  const now = Date.now();
  const duplicate = Array.from(wrap.querySelectorAll?.('.toast[data-toast-key]') || []).find(node => node.dataset.toastKey === toastKey && now - (Number(node.dataset.toastAt) || 0) <= TOAST_DEDUPE_WINDOW_MS);
  if (duplicate) return duplicate;
  const closeBtn = normalizedType === 'error' ? createEl('button', { class:'toast-close-btn', type:'button', text:'닫기', 'aria-label':'알림 닫기' }) : null;
  const detailText = [String(title || '').trim(), String(message || '').trim()].filter(Boolean).join('\n\n');
  const detailBtn = normalizedType === 'error' && (detailText.length > 72 || /[\r\n]/.test(detailText))
    ? createEl('button', { class:'toast-detail-btn', type:'button', text:'자세히', 'aria-label':'오류 상세 내용 보기 및 복사' })
    : null;
  const el = createEl('div', { class: `toast toast-${normalizedType}`, role:normalizedType === 'error' ? 'alert' : 'status', dataset: { pillToastCompactPass: PILL_TOAST_FULLSCREEN_HEIGHT_LOCK_PASS, pillStatusFullscreenStrictLockPass: PILL_STATUS_FULLSCREEN_STRICT_LOCK_PASS, toastKey, toastAt:String(now), toastDedupeLimitPass:TOAST_DEDUPE_LIMIT_PASS, toastSharedStackPass:TOAST_SHARED_STACK_PASS, toastPausePass:'v749-toast-pause-pass', errorToastDetailPass:normalizedType === 'error' ? ERROR_TOAST_DETAIL_PASS : '' } }, [
    createEl('div', { class:'toast-action-copy' }, [
      createEl('div', { class: 'toast-title', text: title || '' }),
      createEl('div', { class: 'toast-msg', text: message || '' })
    ]),
    detailBtn,
    closeBtn
  ]);
  let started = false;
  let closed = false;
  let timer = 0;
  let remaining = effectiveTimeout;
  let timerStartedAt = 0;
  const pauses = new Set();
  const clearTimer = () => {
    if (!timer) return;
    window.clearTimeout(timer); timer = 0;
    if (timerStartedAt) remaining = Math.max(0, remaining - Math.max(0, Date.now() - timerStartedAt));
    timerStartedAt = 0;
  };
  const close = () => {
    if (closed) return;
    closed = true; clearTimer(); el.classList.remove('show');
    window.setTimeout(() => { el.remove(); pumpToastQueue(wrap); }, 260);
  };
  const arm = () => {
    if (closed || !started || pauses.size || timer) return;
    if (remaining <= 0) return close();
    timerStartedAt = Date.now();
    timer = window.setTimeout(() => { timer = 0; timerStartedAt = 0; remaining = 0; close(); }, remaining);
  };
  const pause = reason => { pauses.add(reason); clearTimer(); };
  const resume = reason => { pauses.delete(reason); arm(); };
  const start = () => {
    if (started || closed) return;
    started = true; requestAnimationFrame(() => el.classList.add('show')); arm();
  };
  el.addEventListener('pointerenter', () => pause('pointer'));
  el.addEventListener('pointerleave', () => resume('pointer'));
  el.addEventListener('focusin', () => pause('focus'));
  el.addEventListener('focusout', event => { if (!el.contains(event.relatedTarget)) resume('focus'); });
  closeBtn?.addEventListener('click', close);
  detailBtn?.addEventListener('click', async () => {
    pause('detail');
    try {
      const mod = await import('./dialog-prompts.mjs');
      await mod.showCopyDialog({
        title:'오류 상세 · 복사',
        message:'오류 전체 내용이 선택됩니다. 복사해 진단이나 문의에 사용할 수 있습니다.',
        text:detailText,
        closeLabel:'닫기',
        returnFocus:detailBtn
      });
    } catch {}
    finally { resume('detail'); }
  });
  if (!appendManagedToast(wrap, { element:el, start, closed:() => closed })) return null;
  return el;
}

export function actionToast(app, type, title, message, options = {}) {
  const rawTimeout = options.timeout;
  const persistent = rawTimeout === 0;
  const timeout = persistent ? 0 : Math.max(2400, Number(rawTimeout) || 6500);
  const legacyAction = typeof options.onAction === 'function'
    ? [{ label:String(options.label || '실행 취소'), onAction:options.onAction }]
    : [];
  const actions = (Array.isArray(options.actions) ? options.actions : legacyAction)
    .map((action, index) => ({
      label:String(action?.label || (index === 0 ? options.label || '실행' : '작업')),
      onAction:typeof action?.onAction === 'function' ? action.onAction : null,
      className:String(action?.className || ''),
      closeOnSuccess:action?.closeOnSuccess !== false
    }))
    .filter(action => action.onAction);
  const wrap = ensureToastWrap();
  const progressSync=options.variant==='progress-sync';
  const rows=progressSync&&Array.isArray(options.rows)?createEl('div',{class:'progress-sync-rows'}):null;
  const updateRows=values=>{if(rows)rows.replaceChildren(...values.map(([label,value])=>createEl('div',{class:'progress-sync-row'},[createEl('span',{text:label}),createEl('strong',{text:value})])));};
  if(rows)updateRows(options.rows);
  const actionNodes = actions.map((action, index) => createEl('button', {
    class:`toast-action-btn ${action.className}`.trim(), type:'button', text:action.label,
    dataset:{ toastActionIndex:String(index), toastActionApiPass:TOAST_ACTION_API_PASS }
  }));
  const closeButton = options.dismissible === true
    ? createEl('button', { class:'toast-close-btn', type:'button', text:'닫기', 'aria-label':'알림 닫기' })
    : null;
  const el = createEl('div', {
    class:`toast toast-${type || 'info'} toast-actionable${progressSync?' toast-progress-sync':''}`, role:type === 'error' ? 'alert' : 'status',
    dataset:{ toastSharedStackPass:TOAST_SHARED_STACK_PASS, toastActionApiPass:TOAST_ACTION_API_PASS }
  }, [
    createEl('div', { class:'toast-action-copy' }, [
      createEl('div', { class:'toast-title', text:title || '' }),
      createEl('div', { class:'toast-msg', text:message || '' })
    ]),
    rows,
    actions.length ? createEl('div', { class:'toast-action-buttons' }, actionNodes) : null,
    closeButton
  ]);
  const buttons = Array.from(el.querySelectorAll?.('.toast-action-btn') || []);
  let closed = false;
  let started = false;
  let timer = 0;
  let remaining = timeout;
  let timerStartedAt = 0;
  const pauseReasons = new Set();
  const clearTimer = () => {
    if (!timer) return;
    window.clearTimeout(timer);
    timer = 0;
    if (timerStartedAt) remaining = Math.max(0, remaining - Math.max(0, Date.now() - timerStartedAt));
    timerStartedAt = 0;
  };
  const armTimer = () => {
    if (persistent || closed || !started || pauseReasons.size || timer) return;
    if (remaining <= 0) return close();
    timerStartedAt = Date.now();
    timer = window.setTimeout(() => { timer = 0; timerStartedAt = 0; remaining = 0; close(); }, remaining);
  };
  const pause = reason => { pauseReasons.add(reason); clearTimer(); };
  const resume = reason => { pauseReasons.delete(reason); armTimer(); };
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimer();
    const queue = toastQueue(wrap);
    const queuedIndex = queue.findIndex(entry => entry?.element === el);
    if (queuedIndex >= 0) {
      queue.splice(queuedIndex, 1);
      syncToastQueueIndicator(wrap);
      return;
    }
    el.classList.remove('show');
    window.setTimeout(() => {
      el.remove();
      pumpToastQueue(wrap);
    }, 260);
  };
  const start = () => {
    if (closed || started) return;
    started = true;
    delete el.dataset.toastQueued;
    requestAnimationFrame(() => el.classList.add('show'));
    armTimer();
  };
  el.addEventListener('pointerenter', () => pause('pointer'));
  el.addEventListener('pointerleave', () => resume('pointer'));
  el.addEventListener('focusin', () => pause('focus'));
  el.addEventListener('focusout', event => { if (!el.contains(event.relatedTarget)) resume('focus'); });
  closeButton?.addEventListener('click', () => { options.onDismiss?.(); close(); });
  buttons.forEach((button, index) => {
    const action = actions[index];
    button.addEventListener('click', async () => {
      if (closed || !action || buttons.some(candidate => candidate.disabled)) return;
      pause('action');
      buttons.forEach(candidate => { candidate.disabled = true; candidate.setAttribute('aria-busy','true'); });
      try {
        await action.onAction();
        if (action.closeOnSuccess) close();
        else {
          buttons.forEach(candidate => { candidate.disabled = false; candidate.removeAttribute('aria-busy'); });
          resume('action');
        }
      } catch (error) {
        buttons.forEach(candidate => { candidate.disabled = false; candidate.removeAttribute('aria-busy'); });
        resume('action');
        toast(app, 'error', '작업 실행 실패', error?.message || String(error));
      }
    });
  });
  appendManagedToast(wrap, { element:el, start, closed:() => closed }, { actionable:actions.length > 0 });
  return { close, element:el, queued:!started, closed:()=>closed, updateRows };
}

export function status(app, kind, message, timeout = 1800) {
  const dock = ensureStatusDock() || byId('ui-status-dock') || document.body.appendChild(createEl('div', { id: 'ui-status-dock' }));
  markReaderOverlayNode(dock, 'status-dock');
  const channel = String(kind || 'info');
  dock.querySelectorAll(`.ui-status-pill[data-status-channel="${channel}"]:not([data-status-pill-role="bars-visibility"])`).forEach(existing => existing.remove());
  const existingChannels = Array.from(dock.querySelectorAll('.ui-status-pill[data-status-channel]:not([data-status-pill-role="bars-visibility"])'));
  while (existingChannels.length >= 3) existingChannels.shift()?.remove?.();
  const pill = createEl('div', { class: `ui-status-pill ${kind || ''}`, dataset:{ statusChannel:channel, statusChannelPass:'v746-status-channel-pass' } }, [
    createEl('span', { class: 'dot' }),
    createEl('span', { class: 'txt', text: message || '' })
  ]);
  const isBarsVisibilityStatus =
    kind === 'reader' &&
    /상단\/하단바 (숨김|표시)/.test(String(message || ''));
  if (isBarsVisibilityStatus) {
    pill.dataset.statusPillRole = 'bars-visibility';
    pill.dataset.statusPillBarsVisibilityRolePass = STATUS_PILL_BARS_VISIBILITY_ROLE_PASS;
  }
  pill.dataset.statusPillCompactPass = STATUS_PILL_FULLSCREEN_COMPACT_PASS;
  pill.dataset.pillToastCompactPass = PILL_TOAST_FULLSCREEN_HEIGHT_LOCK_PASS;
  pill.dataset.pillStatusFullscreenStrictLockPass = PILL_STATUS_FULLSCREEN_STRICT_LOCK_PASS;
  pill.dataset.pillStatusFullscreenDomLockPass = PILL_STATUS_FULLSCREEN_DOM_LOCK_PASS;
  markReaderOverlayNode(pill, `status-pill-${kind || 'info'}`);
  dock.append(pill);
  requestAnimationFrame(() => pill.classList.add('show'));
  window.setTimeout(() => {
    pill.classList.remove('show');
    window.setTimeout(() => pill.remove(), 220);
  }, timeout);
}



