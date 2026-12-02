export const RECOVERY_FORMAT = 'txt-reader-rebuild-recovery-v2';
export const RECOVERY_IMPORT_MAX_BYTES = 8 * 1024 * 1024;
export const RECOVERY_TRANSACTION_PASS = 'v709-recovery-transaction-pass';

function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function assertArrayLimit(source, key, max) {
  if (!Object.prototype.hasOwnProperty.call(source, key)) return;
  if (!Array.isArray(source[key]) || source[key].length > max) throw new Error(`${key} 복구 데이터가 올바르지 않습니다.`);
}

export function validateRecoveryPayload(payload) {
  if (!plainObject(payload)) throw new Error('복구 파일의 최상위 형식이 올바르지 않습니다.');
  if (payload.recoveryFormat !== RECOVERY_FORMAT) throw new Error('지원하지 않는 복구 파일 형식입니다.');
  for (const key of ['prefs', 'progress', 'shared', 'device', 'syncPolicySummary']) {
    if (Object.prototype.hasOwnProperty.call(payload, key) && payload[key] != null && !plainObject(payload[key])) {
      throw new Error(`${key} 복구 데이터가 올바르지 않습니다.`);
    }
  }
  assertArrayLimit(payload, 'bookmarks', 1000);
  assertArrayLimit(payload, 'recents', 200);
  assertArrayLimit(payload, 'favorites', 2000);
  assertArrayLimit(payload, 'collapsedFolders', 5000);
  if (plainObject(payload.shared)) {
    assertArrayLimit(payload.shared, 'bookmarks', 1000);
    assertArrayLimit(payload.shared, 'recents', 200);
    assertArrayLimit(payload.shared, 'favorites', 2000);
  }
  if (plainObject(payload.device)) assertArrayLimit(payload.device, 'collapsedFolders', 5000);
  return { ok:true, format:RECOVERY_FORMAT, pass:RECOVERY_TRANSACTION_PASS };
}
