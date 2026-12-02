import { cleanMetadataText as cleanText } from './metadata-page-view-helpers.mjs';

export function toast(message, error = false, options = {}) {
  const target = document.getElementById('metadata-page-toast');
  if (!target) return;
  const text = document.getElementById('metadata-page-toast-message') || target;
  const retry = document.getElementById('metadata-page-toast-retry');
  const closeButton = document.getElementById('metadata-page-toast-close');
  text.textContent = cleanText(message,800);
  target.classList.toggle('error', !!error);
  target.setAttribute('role', error ? 'alert' : 'status');
  target.setAttribute('aria-live', error ? 'assertive' : 'polite');
  target.hidden = false;
  const state = toast.state || (toast.state = { timer:0, remaining:0, startedAt:0, pauses:new Set(), retry:null, bound:false });
  state.revision=(state.revision||0)+1;
  if (state.timer) window.clearTimeout(state.timer);
  state.timer = 0;
  state.startedAt = 0;
  state.remaining = error ? 0 : Math.max(3200, Number(options.timeout) || 0);
  state.error = !!error;
  state.pauses.clear();
  state.retry = typeof options.retry === 'function' ? options.retry : null;
  if (retry) retry.hidden = !state.retry;
  const hide = () => {
    if (state.timer) window.clearTimeout(state.timer);
    state.timer = 0;
    state.startedAt = 0;
    target.hidden = true;
  };
  const arm = () => {
    if (state.error || target.hidden || state.pauses.size || state.timer || state.remaining <= 0) return;
    state.startedAt = Date.now();
    state.timer = window.setTimeout(() => { state.timer = 0; state.startedAt = 0; state.remaining = 0; hide(); }, state.remaining);
  };
  const pause = reason => {
    state.pauses.add(reason);
    if (!state.timer) return;
    window.clearTimeout(state.timer);
    state.timer = 0;
    if (state.startedAt) state.remaining = Math.max(0, state.remaining - Math.max(0, Date.now() - state.startedAt));
    state.startedAt = 0;
  };
  const resume = reason => { state.pauses.delete(reason); arm(); };
  if (!state.bound) {
    target.addEventListener('pointerenter', () => pause('pointer'));
    target.addEventListener('pointerleave', () => resume('pointer'));
    target.addEventListener('focusin', () => pause('focus'));
    target.addEventListener('focusout', event => { if (!target.contains(event.relatedTarget)) resume('focus'); });
    closeButton?.addEventListener('click', hide);
    retry?.addEventListener('click', async () => {
      if (!state.retry || retry.disabled) return;
      retry.disabled = true;
      const revision=state.revision;
      try { if (await state.retry() !== false && state.revision === revision) hide(); }
      catch (retryError) {
        if(state.revision!==revision)return;
        text.textContent = cleanText(`재시도 실패: ${retryError?.message || retryError}`,800);
        state.error = true;
        state.remaining = 0;
        if (state.timer) window.clearTimeout(state.timer);
        state.timer = 0;
        target.classList.add('error');
        target.setAttribute('role','alert');
      } finally { retry.disabled = false; }
    });
    state.bound = true;
  }
  arm();
}

