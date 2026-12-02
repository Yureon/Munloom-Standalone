import {getUiLocale} from '../../core/ui-locale.mjs';
export const SYNC_FORMATTERS_REFACTOR_PASS = 'v177-sync-formatters-pass';

export function formatDeviceName(device, fallback = '이름 없는 기기') {
  return String(device?.name || fallback || '이름 없는 기기').trim().slice(0, 60) || '이름 없는 기기';
}

export function shortDeviceId(id) {
  const text = String(id || '').trim();
  if (text.length <= 12) return text || '-';
  return `${text.slice(0, 6)}…${text.slice(-4)}`;
}

export const SYNC_RELATIVE_TIME_I18N_PASS = 'v768-sync-relative-time-i18n-pass';
export function formatRelativeTime(ts, translateTemplate = null) {
  const value = Number(ts) || 0;
  if (!value) return '-';
  const format = (template, values = {}) => {
    if (typeof translateTemplate === 'function') return translateTemplate(template, values);
    return String(template).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => Object.prototype.hasOwnProperty.call(values, key) ? String(values[key] ?? '') : match);
  };
  const diff = Math.max(0, Date.now() - value);
  if (diff < 60_000) return format('방금');
  if (diff < 3_600_000) return format('{count}분 전', { count:Math.floor(diff / 60_000) });
  if (diff < 86_400_000) return format('{count}시간 전', { count:Math.floor(diff / 3_600_000) });
  return new Date(value).toLocaleString(getUiLocale());
}
