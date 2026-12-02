import { normalizeShortcutMap, normalizeKeyName } from './shortcut-model.mjs';

export const SHORTCUT_MATCH_RUNTIME_PASS = 'v869-shortcut-match-runtime-pass';

export function shortcutFromEvent(event) {
  if (!event) return '';
  const key = normalizeKeyName(event.key || event.code || '');
  if (!key) return '';
  const parts = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  if (event.metaKey) parts.push('Meta');
  parts.push(key);
  return parts.join('+');
}

export function isShortcut(app, actionId, event) {
  return !!findShortcutAction(app,[actionId],event);
}

export function findShortcutAction(app, actionIds, event) {
  const key=shortcutFromEvent(event);
  if(!key)return '';
  const map = normalizeShortcutMap(app?.state?.prefs?.shortcuts);
  return actionIds.find(id=>map[id]?.includes(key))||'';
}
