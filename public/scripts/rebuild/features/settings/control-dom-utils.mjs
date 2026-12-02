import {setSiteLanguageText} from './site-language-runtime.mjs';

export function setChecked(el, value) { if (el && el.checked !== !!value) el.checked = !!value; }
export function setValue(el, value) {
  if (!el || !('value' in el)) return;
  const next=value == null ? '' : String(value);
  if (el.value !== next) el.value = next;
}
export function setText(el, value) { setSiteLanguageText(el,value); }
export function setActive(el, value) { if (el && el.classList.contains('active') !== !!value) el.classList.toggle('active', !!value); }
export function setPressed(el, value) { const next=value?'true':'false';if (el && el.getAttribute('aria-pressed') !== next) el.setAttribute('aria-pressed',next); }
export function toggleCollapsed(el, collapsed) { if (el && el.classList.contains('collapsed') !== !!collapsed) el.classList.toggle('collapsed', !!collapsed); }
export function setHidden(el, hidden) {
  if (!el) return;
  const shouldHide = !!hidden;
  if (el.hidden !== shouldHide) el.hidden = shouldHide;
  if (el.classList?.contains?.('collapsed') !== shouldHide) el.classList?.toggle?.('collapsed', shouldHide);
  const aria=shouldHide?'true':'false';
  if (el.getAttribute?.('aria-hidden') !== aria) el.setAttribute?.('aria-hidden',aria);
  const display=shouldHide?'none':'';
  if (el.style && 'display' in el.style && el.style.display !== display) el.style.display = display;
}
export function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"]/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[ch]));
}

