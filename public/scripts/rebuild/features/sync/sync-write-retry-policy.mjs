import { getStorageScope, getStorageScopeRevision, loadLocal, saveLocal } from '../../core/storage.mjs';
export const SYNC_WRITE_RETRY_POLICY_PASS = 'v861-sync-write-retry-policy-pass';
export const SYNC_WRITE_MAX_ATTEMPTS = 3;
const deadlines=new Map();
function foreground(){return globalThis.document?.visibilityState!=='hidden' && globalThis.navigator?.onLine!==false;}
function retryKey(options){return getStorageScope()+':'+(options.retryKey||'sync');}
function deadline(options){const key=retryKey(options);return Math.max(deadlines.get(key)||0,Number(loadLocal('syncRetry.'+(options.retryKey||'sync'),0))||0);}
function deferUntil(options,until){deadlines.set(retryKey(options),until);saveLocal('syncRetry.'+(options.retryKey||'sync'),until);}


function sleep(ms) {
  return new Promise(resolve=>{
    const finish=(active)=>{clearTimeout(timer);globalThis.document?.removeEventListener?.('visibilitychange',pause);globalThis.window?.removeEventListener?.('offline',pause);globalThis.window?.removeEventListener?.('pagehide',leave);resolve(active);};
    const pause=()=>{if(!foreground())finish(false);},leave=()=>finish(false);
    const timer=setTimeout(()=>finish(true),ms);
    globalThis.document?.addEventListener?.('visibilitychange',pause);globalThis.window?.addEventListener?.('offline',pause);globalThis.window?.addEventListener?.('pagehide',leave);
  });
}

export function classifySyncWriteError(error) {
  const status = Math.max(0, Number(error?.status||error?.statusCode) || 0);
  const code = String(error?.code || '').toUpperCase();
  const name = String(error?.name || '');
  const message = String(error?.message || '').toLowerCase();
  if (['INVALID_JSON_RESPONSE','INVALID_SYNC_RESPONSE','PREFERENCE_CONFLICT'].includes(code))return {retryable:false,reason:code.toLowerCase(),status};
  if (name === 'AbortError' || code === 'ABORT_ERR') return { retryable:false, reason:'aborted', status };
  if (/로그인이 필요|login required|unauthori[sz]ed/.test(message)) return { retryable:false, reason:'authentication-required', status:status || 401 };
  if (status === 408 || status === 425 || status === 429) return { retryable:true, reason:`http-${status}`, status };
  if (status >= 500 && status <= 599) return { retryable:true, reason:`http-${status}`, status };
  if (status >= 400) return { retryable:false, reason:`http-${status}`, status };
  if (/ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNABORTED|ENETUNREACH|EHOSTUNREACH|UND_ERR/i.test(code)) return { retryable:true, reason:'network-transient', status:0 };
  if (/failed to fetch|networkerror|network error|load failed|fetch failed|connection reset|timed? ?out|temporary failure/.test(message)) return { retryable:true, reason:'network-transient', status:0 };
  return { retryable:true, reason:'unclassified-transient', status:0 };
}

export function syncWriteRetryDelayMs(error, attempt) {
  const retryAfterMs = Math.max(0, Number(error?.retryAfterSeconds) || 0) * 1000;
  if (retryAfterMs) return retryAfterMs;
  return Math.min(1500, 150 * Math.pow(2, Math.max(0, Number(attempt) - 1)));
}

export function shouldRetrySkippedSyncResponse(response, attempt, maxAttempts = SYNC_WRITE_MAX_ATTEMPTS) {
  if (!response?.skipped || attempt >= maxAttempts) return false;
  return /^stale_(shared|device)_(version|updatedAt)$/.test(String(response?.reason || ''));
}

export async function runSyncWriteWithRetry(writeAttempt, options = {}) {
  const requestScope=getStorageScope();
  const revision=getStorageScopeRevision();
  const isCurrent=()=>getStorageScope()===requestScope && getStorageScopeRevision()===revision && options.isCurrent?.()!==false;
  const scopeCancelled=()=>({response:null,error:null,attempts:0,retryable:false,reason:'aborted',pass:SYNC_WRITE_RETRY_POLICY_PASS});
  if(!isCurrent())return scopeCancelled();
  const heldUntil=deadline(options);
  if(!foreground() || heldUntil>Date.now())return {response:null,error:null,attempts:0,retryable:true,reason:foreground()?'retry-deferred':'sync-paused',nextRetryAt:heldUntil,pass:SYNC_WRITE_RETRY_POLICY_PASS};
  const maxAttempts = Math.max(1, Math.min(5, Number(options.maxAttempts) || SYNC_WRITE_MAX_ATTEMPTS));
  const sleeper = typeof options.sleep === 'function' ? options.sleep : sleep;
  let lastError = null;
  let lastResponse = null;
  let classification = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if(!isCurrent())return scopeCancelled();
    if(!foreground())return {response:lastResponse,error:lastError,attempts:attempt-1,retryable:true,reason:'sync-paused',nextRetryAt:deadline(options),pass:SYNC_WRITE_RETRY_POLICY_PASS};
    try {
      const response = await writeAttempt(attempt);
      if(!isCurrent())return scopeCancelled();
      if(options.validateResponse)options.validateResponse(response);
      lastResponse = response || null;
      if (typeof options.onResponse === 'function') await options.onResponse(response, attempt);
      if(!isCurrent())return scopeCancelled();
      if (!response?.skipped) return { response, error:null, attempts:attempt, retryable:false, reason:'accepted', pass:SYNC_WRITE_RETRY_POLICY_PASS };
      if (shouldRetrySkippedSyncResponse(response, attempt, maxAttempts)) continue;
      return { response, error:null, attempts:attempt, retryable:false, reason:response?.reason || 'write-skipped', pass:SYNC_WRITE_RETRY_POLICY_PASS };
    } catch (error) {
      if(!isCurrent())return scopeCancelled();
      lastError = error;
      classification = classifySyncWriteError(error);
      const waitMs=syncWriteRetryDelayMs(error,attempt);
      // Even the last permitted attempt may receive Retry-After. Preserve its
      // deadline for the next foreground sync instead of starting early.
      if(classification.retryable&&Number(error?.retryAfterSeconds)>0)deferUntil(options,Date.now()+waitMs);
      if(classification.retryable&&waitMs>1500){const nextRetryAt=deadline(options);return {response:lastResponse,error,attempts:attempt,...classification,reason:'retry-deferred',nextRetryAt,pass:SYNC_WRITE_RETRY_POLICY_PASS};}
      if (!classification.retryable || attempt >= maxAttempts) {
        return { response:lastResponse, error, attempts:attempt, ...classification, nextRetryAt:deadline(options),pass:SYNC_WRITE_RETRY_POLICY_PASS };
      }
      if(await sleeper(waitMs)===false)return {response:lastResponse,error,attempts:attempt,...classification,reason:'sync-paused',pass:SYNC_WRITE_RETRY_POLICY_PASS};
    }
  }
  return { response:lastResponse, error:lastError, attempts:maxAttempts, retryable:classification?.retryable === true, reason:classification?.reason || 'request-failed', pass:SYNC_WRITE_RETRY_POLICY_PASS };
}

export function getSyncWriteRetryAt(kind='shared'){return deadline({retryKey:kind});}
