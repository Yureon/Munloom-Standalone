import { showConfirmDialog, showPromptDialog } from '../ui/dialog-prompts.mjs';

export const SAFE_AREA_PROFILE_PROMPT_HELPER_PASS = 'v740-safe-area-themed-profile-prompt-pass';

export function normalizeSafeProfileName(value, fallback = '') {
  return String(value || '').trim().slice(0, 40) || String(fallback || '').trim().slice(0, 40) || 'Safe area profile';
}

export function makeSafeProfileId(now = Date.now(), randomValue = Math.random()) {
  return `safe-${Number(now || Date.now()).toString(36)}-${String(Number(randomValue || 0).toString(36)).slice(2, 7)}`;
}

export async function promptSafeProfileName({ message, currentName, fallbackName, promptFn, returnFocus = null } = {}) {
  const initial = currentName || fallbackName || '';
  const answer = typeof promptFn === 'function'
    ? await promptFn(message || '프리셋 이름을 입력하세요.', initial)
    : await showPromptDialog({ title:'보정 프리셋 이름', message:message || '프리셋 이름을 입력하세요.', value:initial, confirmLabel:'저장', allowEmpty:false, returnFocus:returnFocus || document.activeElement });
  if (answer == null) return null;
  return normalizeSafeProfileName(answer, fallbackName || currentName || '');
}

export async function confirmSafeProfileDelete(profile, confirmFn, returnFocus = null) {
  const message = `'${profile?.name || ''}' 보정 프리셋을 삭제할까요?`;
  if (typeof confirmFn === 'function') return !!(await confirmFn(message));
  return showConfirmDialog({ title:'보정 프리셋 삭제', message, confirmLabel:'프리셋 삭제', danger:true, returnFocus:returnFocus || document.activeElement });
}
