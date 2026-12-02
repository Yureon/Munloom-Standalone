'use strict';

const METADATA_RETRY_POLICY_PASS = 'v860-metadata-retry-classification-pass';
const RETRYABLE_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);
const ACTION_REQUIRED_CODES = new Set([
  'METADATA_PLAYWRIGHT_LOGIN_REQUIRED',
  'METADATA_PLAYWRIGHT_AGE_VERIFICATION_REQUIRED',
  'METADATA_BROWSER_CAPTURE_REQUIRED',
  'METADATA_PROVIDER_ACCESS_BLOCKED',
  'METADATA_MUNPIA_ACCESS_BLOCKED'
]);
const PERMANENT_CODES = new Set([
  'METADATA_FETCH_DISABLED',
  'METADATA_PROVIDER_REQUIRED',
  'METADATA_PROVIDER_NOT_FOUND',
  'METADATA_PROVIDER_DISABLED',
  'METADATA_PROVIDER_DEFINITION_INVALID',
  'METADATA_PROVIDER_SETTINGS_INVALID',
  'METADATA_URL_INVALID',
  'METADATA_URL_BLOCKED',
  'METADATA_HOST_BLOCKED',
  'METADATA_PATH_BLOCKED',
  'METADATA_DNS_INVALID',
  'METADATA_RESPONSE_TOO_LARGE',
  'METADATA_REDIRECT_LIMIT',
  'METADATA_REDIRECT_INVALID',
  'METADATA_FIELDS_REQUIRED',
  'METADATA_FIELDS_INVALID',
  'METADATA_CANDIDATE_NOT_FOUND',
  'METADATA_CANDIDATE_FORBIDDEN',
  'METADATA_CANDIDATE_GROUP_NOT_FOUND',
  'METADATA_COVER_INVALID',
  'METADATA_BROWSER_CAPTURE_PROVIDER_REQUIRED',
  'METADATA_BROWSER_CAPTURE_TITLE_REQUIRED',
  'METADATA_BROWSER_CAPTURE_TOKEN_INVALID',
  'METADATA_BROWSER_CAPTURE_TOKEN_FORBIDDEN',
  'METADATA_BROWSER_CAPTURE_URL_UNSUPPORTED',
  'METADATA_BULK_BATCH_INVALID',
  'METADATA_BULK_BATCH_NOT_FOUND',
  'METADATA_BULK_BATCH_CORRUPT'
]);
const RETRYABLE_CODES = new Set([
  'METADATA_TIMEOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ECONNRESET',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET'
]);

function clean(value, max = 1000) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function retryAfterSecondsFromHeaders(headers) {
  if (!headers) return 0;
  let raw = '';
  try {
    if (typeof headers.get === 'function') raw = headers.get('retry-after') || '';
    else raw = headers['retry-after'] ?? headers['Retry-After'] ?? '';
  } catch {}
  if (Array.isArray(raw)) raw = raw[0];
  const text = String(raw || '').trim();
  if (!text) return 0;
  const numeric = Number(text);
  if (Number.isFinite(numeric)) return Math.max(0, Math.min(3600, Math.ceil(numeric)));
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(3600, Math.ceil((parsed - Date.now()) / 1000)));
}

function normalizeAttempt(attempt = {}) {
  return {
    code:clean(attempt.code, 120),
    statusCode:Number(attempt.statusCode) || 0,
    message:clean(attempt.error || attempt.message, 500),
    retryAfterSeconds:Math.max(0, Number(attempt.retryAfterSeconds) || 0)
  };
}

function classifySimple({ code = '', statusCode = 0, message = '', retryAfterSeconds = 0 } = {}) {
  const normalizedCode = clean(code, 120) || 'METADATA_UNKNOWN_ERROR';
  const status = Number(statusCode) || 0;
  const retryAfter = Math.max(0, Math.min(3600, Number(retryAfterSeconds) || 0));
  if (ACTION_REQUIRED_CODES.has(normalizedCode)) {
    return { kind:'action-required', retryable:false, actionRequired:true, code:normalizedCode, statusCode:status || null, retryAfterSeconds:0, reason:'provider-action-required', message };
  }
  if (normalizedCode === 'METADATA_HTTP_ERROR') {
    if (RETRYABLE_HTTP_STATUS.has(status)) return { kind:'retryable', retryable:true, actionRequired:false, code:normalizedCode, statusCode:status || null, retryAfterSeconds:retryAfter, reason:'retryable-http', message };
    if (status === 401 || status === 403) return { kind:'action-required', retryable:false, actionRequired:true, code:normalizedCode, statusCode:status, retryAfterSeconds:0, reason:'http-auth-or-block', message };
    return { kind:'permanent', retryable:false, actionRequired:false, code:normalizedCode, statusCode:status || null, retryAfterSeconds:0, reason:'permanent-http', message };
  }
  if (RETRYABLE_CODES.has(normalizedCode)) {
    return { kind:'retryable', retryable:true, actionRequired:false, code:normalizedCode, statusCode:status || null, retryAfterSeconds:retryAfter, reason:'transient-transport', message };
  }
  if (PERMANENT_CODES.has(normalizedCode) || /(?:PARSE|DETAIL_EMPTY|SEARCH_EMPTY|INVALID|FORBIDDEN|UNSUPPORTED)/u.test(normalizedCode)) {
    return { kind:'permanent', retryable:false, actionRequired:false, code:normalizedCode, statusCode:status || null, retryAfterSeconds:0, reason:'permanent-contract', message };
  }
  if (/LOGIN_REQUIRED|AGE_VERIFICATION_REQUIRED|CAPTURE_REQUIRED|ACCESS_BLOCKED/u.test(normalizedCode)) {
    return { kind:'action-required', retryable:false, actionRequired:true, code:normalizedCode, statusCode:status || null, retryAfterSeconds:0, reason:'provider-action-required', message };
  }
  return { kind:'permanent', retryable:false, actionRequired:false, code:normalizedCode, statusCode:status || null, retryAfterSeconds:0, reason:'unclassified-fail-closed', message };
}

function classifyMetadataRetry(error = null) {
  const code = clean(error && (error.code || error.cause && error.cause.code), 120) || 'METADATA_UNKNOWN_ERROR';
  const message = clean(error && error.message || error, 1000) || 'metadata operation failed';
  const statusCode = Number(error && error.statusCode) || 0;
  const retryAfterSeconds = Math.max(0, Number(error && (error.retryAfterSeconds || error.retryAfter)) || 0);
  if (['METADATA_ALL_PROVIDERS_FAILED','METADATA_SOME_PROVIDERS_FAILED'].includes(code) && Array.isArray(error && error.attempts)) {
    const attempts = error.attempts.filter(item => item && item.status === 'failed').map(normalizeAttempt).map(classifySimple);
    const retryable = attempts.filter(item => item.retryable);
    const actionRequired = attempts.filter(item => item.actionRequired);
    const base = retryable[0] || actionRequired[0] || attempts[0] || classifySimple({ code, statusCode, message, retryAfterSeconds });
    const retryAfter = retryable.reduce((max, item) => Math.max(max, Number(item.retryAfterSeconds) || 0), 0);
    return {
      ...base,
      code,
      message,
      retryAfterSeconds:retryable.length ? retryAfter : 0,
      kind:retryable.length ? 'retryable' : actionRequired.length ? 'action-required' : 'permanent',
      retryable:retryable.length > 0,
      actionRequired:retryable.length === 0 && actionRequired.length > 0,
      reason:retryable.length ? 'aggregate-transient-provider-failure' : actionRequired.length ? 'aggregate-provider-action-required' : 'aggregate-permanent-provider-failure',
      attempts,
      pass:METADATA_RETRY_POLICY_PASS
    };
  }
  return { ...classifySimple({ code, statusCode, message, retryAfterSeconds }), message, pass:METADATA_RETRY_POLICY_PASS };
}

function metadataRetryDelayMs(classification = {}, attempt = 1, options = {}) {
  const baseMs = Math.max(250, Number(options.baseMs) || 1500);
  const maxMs = Math.max(baseMs, Number(options.maxMs) || 30_000);
  const exponential = Math.min(maxMs, baseMs * (2 ** Math.max(0, Math.min(6, Number(attempt) - 1))));
  const retryAfterMs = Math.max(0, Math.min(3_600_000, Number(classification.retryAfterSeconds) * 1000 || 0));
  return Math.max(exponential, retryAfterMs);
}

module.exports = {
  METADATA_RETRY_POLICY_PASS,
  RETRYABLE_HTTP_STATUS,
  retryAfterSecondsFromHeaders,
  classifyMetadataRetry,
  metadataRetryDelayMs
};
