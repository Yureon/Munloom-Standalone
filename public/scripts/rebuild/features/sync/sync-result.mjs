export const SYNC_RESULT_UX_PASS = 'v765-sync-result-ux-pass';

export function syncResultSucceeded(result) {
  return result?.synced === true;
}

export function requireSuccessfulSync(result, label = '서버 동기화') {
  if (syncResultSucceeded(result)) return result;
  const reason = String(result?.reason || result?.error || 'sync-failed');
  const error = new Error(`${label} 실패: ${reason}`);
  error.code = 'SYNC_RESULT_NOT_SYNCED';
  error.syncResult = result || null;
  error.pass = SYNC_RESULT_UX_PASS;
  throw error;
}
