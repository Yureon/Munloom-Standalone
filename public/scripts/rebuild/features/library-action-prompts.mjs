import { buildLibraryDeleteConfirmMessage } from './library-mutation-formatters.mjs';
import { showConfirmDialog, showPromptDialog } from './ui/dialog-prompts.mjs';

export const LIBRARY_ACTION_PROMPTS_V740_PASS = 'v740-library-action-themed-dialog-pass';

export function getLibraryRenameCurrentTitle(target) {
  if (target?.type === 'folder') return String(target.title || '');
  if (target?.type === 'episode') return String(target.episode?.title || target.episode?.fileName || '');
  return String(target?.novel?.title || target?.novel?.fileName || '');
}

export function normalizeLibraryRenameInput(value) {
  return String(value || '').trim();
}

export async function promptLibraryRename(target, deps = {}) {
  const targetTypeLabel = typeof deps.targetTypeLabel === 'function' ? deps.targetTypeLabel : type => String(type || '항목');
  const current = getLibraryRenameCurrentTitle(target);
  const label = targetTypeLabel(target?.type);
  const raw = typeof deps.prompt === 'function'
    ? await deps.prompt(`${label} 이름 변경`, current || '')
    : await showPromptDialog({ title:`${label} 이름 변경`, message:'새 이름을 입력하세요.', value:current || '', confirmLabel:'이름 변경', allowEmpty:false, returnFocus:document.activeElement });
  if (raw == null) return null;
  const next = normalizeLibraryRenameInput(raw);
  if (!next || next === current) return null;
  return { current, next, label };
}

export async function confirmLibraryDelete(target, deps = {}) {
  if (typeof deps.confirm === 'function') return !!(await deps.confirm(buildLibraryDeleteConfirmMessage(target)));
  return showConfirmDialog({ title:'휴지통으로 이동', message:buildLibraryDeleteConfirmMessage(target), confirmLabel:'휴지통으로 이동', danger:true, returnFocus:document.activeElement });
}

export function buildLibraryMoveConfirmMessage(source, destination, deps = {}) {
  const targetTypeLabel = typeof deps.targetTypeLabel === 'function' ? deps.targetTypeLabel : type => String(type || '항목');
  const label = targetTypeLabel(source?.type);
  const title = source?.title || source?.novel?.title || source?.episode?.title || label;
  return `${label} 이동: ${title}\n대상: ${destination || '루트'}\n계속할까요?`;
}

export async function confirmLibraryMove(source, destination, deps = {}) {
  const message = buildLibraryMoveConfirmMessage(source, destination, deps);
  if (typeof deps.confirm === 'function') return !!(await deps.confirm(message));
  return showConfirmDialog({ title:'항목 이동', message, confirmLabel:'이동', returnFocus:document.activeElement });
}
