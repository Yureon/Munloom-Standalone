const SHELL_URLS = Object.freeze({
  library: '/fragments/library-shell.html?v=rebuild-v1222',
  site: '/fragments/app-shell.html?v=rebuild-v1222',
  mobile: '/fragments/app-shell.html?v=rebuild-v1222'
});
export const APP_SHELL_FORCE_CACHE_PASS = 'v457-app-shell-force-cache-smoke-pass';
export const APP_SHELL_PERFORMANCE_PASS = 'v569-app-shell-performance-pass';
export const PROFILE_SHELL_ISOLATION_PASS = 'v668-profile-shell-isolation-pass';
export const APP_SHELL_TRANSIENT_RETRY_PASS = 'v786-app-shell-transient-retry-pass';
const shellPromises = new Map();
const SHELL_RETRY_DELAYS = Object.freeze([0,900,2200]);
const SHELL_RESPONSE_TIMEOUT_MS = 60000;
const SHELL_RETRYABLE_STATUS = new Set([408,429,500,502,503,504,520,521,522,523,524,525,526,530]);

function normalizeShellProfile(profile) {
  return String(profile || '').trim().toLowerCase() === 'library' ? 'library' : 'reader';
}

function shellUrlForProfile(profile) {
  if(globalThis.location?.pathname==='/local-library.html')return new URL('../../../fragments/library-shell.html',import.meta.url).pathname;
  if(globalThis.location?.pathname==='/local-reader.html')return new URL('../../../fragments/app-shell.html',import.meta.url).pathname;
  const normalized = String(profile || '').trim().toLowerCase();
  return SHELL_URLS[normalized] || SHELL_URLS.site;
}

export async function mountAppShell(profile) {
  if (document.getElementById('app')) return;
  const normalizedProfile = String(profile || '').trim().toLowerCase() || 'site';
  const shellProfile = normalizeShellProfile(normalizedProfile);
  const shellUrl = shellUrlForProfile(normalizedProfile);
  const startedAt = globalThis.performance?.now?.() ?? Date.now();
  document.body.dataset.clientProfile = normalizedProfile;
  document.body.dataset.shellProfile = shellProfile;
  document.body.classList.add(`reader-${normalizedProfile}`);
  let shellPromise = shellPromises.get(shellUrl);
  if (!shellPromise) {
    shellPromise = fetchShell(shellUrl, shellProfile);
    shellPromises.set(shellUrl, shellPromise);
  }
  let html, attempts;
  try {
    ({html,attempts} = await shellPromise);
  } catch (error) {
    // Do not pin a transient network/validation failure for the lifetime of the page.
    // Concurrent callers may still share the same in-flight promise, while a later
    // mount attempt is allowed to fetch the shell again after connectivity recovers.
    if (shellPromises.get(shellUrl) === shellPromise) shellPromises.delete(shellUrl);
    throw error;
  }
  if (document.getElementById('app')) return;
  if (shellProfile === 'library') {
    document.querySelectorAll('#boot-skeleton .app-skeleton-main, #boot-skeleton .reader-skeleton-block, #boot-skeleton .reader-skeleton-paper, #loading, #reader').forEach(node => node.remove());
    document.documentElement.dataset.libraryEntrySkeletonPass = 'v675-library-entry-skeleton-pass';
  }
  document.body.insertAdjacentHTML('afterbegin', html);
  const bootSkeleton = document.getElementById('boot-skeleton');
  if (bootSkeleton) bootSkeleton.remove();
  document.documentElement.dataset.profileShellIsolationPass = PROFILE_SHELL_ISOLATION_PASS;
  const endedAt = globalThis.performance?.now?.() ?? Date.now();
  const perf = globalThis.__TXT_READER_PERF__ ||= { version:'rebuild-v1222', phases:{}, resources:{}, longTasks:[] };
  perf.resources.appShell = {
    pass:APP_SHELL_PERFORMANCE_PASS,
    isolationPass:PROFILE_SHELL_ISOLATION_PASS,
    profile:shellProfile,
    durationMs:Math.max(0, endedAt - startedAt),
    bytes:new Blob([html]).size,
    attempts,
    href:shellUrl
  };
}

function shellValidationError(message) {
  return Object.assign(new Error(message),{retryable:true,code:'APP_SHELL_INVALID'});
}

function validateShell(html,shellProfile) {
    if (!html.includes('id="app"')) throw shellValidationError('앱 셸이 올바르지 않습니다.');
    if (shellProfile === 'library') {
      if (!html.includes('data-library-shell-isolation-pass="v668-library-shell-isolation-pass"')) {
        throw shellValidationError('서재 셸 버전이 올바르지 않습니다.');
      }
      if (/\bid="(?:main|loading|reader|toolbar|chunk-jumper-panel)"/.test(html) || html.includes('reader-load-skeleton')) {
        throw shellValidationError('서재 셸에 Reader 전용 DOM이 포함되어 있습니다.');
      }
    } else {
      if (!html.includes('id="main"') || !html.includes('id="reader"') || !html.includes('data-reader-shell-pruned-pass="v868-reader-shell-pruned-pass"')) {
        throw shellValidationError('Reader 셸이 올바르지 않습니다.');
      }
      if (/\bid="(?:sidebar|novel-list|list-action-overlay|user-tag-overlay)"/.test(html)) {
        throw shellValidationError('Reader 셸에 Library 전용 DOM이 포함되어 있습니다.');
      }
    }
}

function retryShellUrl(shellUrl,attempt) {
  // Revision-scoped recovery also bypasses an older worker's cached fragment.
  // The normal request keeps its reusable cache key; recovery never adds a
  // timestamp or grows a new cache entry for every retry.
  const url=new URL(shellUrl.replace(/^\//,''),new URL('../../../',import.meta.url));
  url.searchParams.set('shell_retry',String(attempt));
  return url.pathname+url.search;
}

function waitForShellRetry(delay, stopWhenOffline) {
  return new Promise(resolve=>{
    let timer=0,paused=false;
    const doc=globalThis.document,win=globalThis.window;
    const cleanup=()=>{
      clearTimeout(timer);
      doc?.removeEventListener?.('visibilitychange',schedule);
      win?.removeEventListener?.('online',schedule);
      win?.removeEventListener?.('offline',schedule);
      win?.removeEventListener?.('pagehide',pause);
      win?.removeEventListener?.('pageshow',resume);
    };
    const schedule=()=>{
      clearTimeout(timer);timer=0;
      const offline=globalThis.navigator?.onLine===false;
      if(offline&&stopWhenOffline){cleanup();resolve(false);return;}
      if(paused || doc?.hidden || offline)return;
      timer=setTimeout(()=>{cleanup();resolve(true);},delay);
    };
    const pause=()=>{paused=true;schedule();};
    const resume=()=>{paused=false;schedule();};
    doc?.addEventListener?.('visibilitychange',schedule);
    win?.addEventListener?.('online',schedule);
    win?.addEventListener?.('offline',schedule);
    win?.addEventListener?.('pagehide',pause);
    win?.addEventListener?.('pageshow',resume);
    schedule();
  });
}

async function fetchShell(shellUrl, shellProfile) {
  const stopWhenOffline=shellProfile==='reader'||globalThis.location?.pathname==='/local-library.html';
  let lastError;
  for(let attempt=0;attempt<SHELL_RETRY_DELAYS.length;attempt++){
    if(attempt&&!await waitForShellRetry(SHELL_RETRY_DELAYS[attempt],stopWhenOffline))throw lastError;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(new DOMException('App shell request timed out','TimeoutError')),SHELL_RESPONSE_TIMEOUT_MS);
    try {
      const res=await fetch(attempt ? retryShellUrl(shellUrl,attempt) : shellUrl,{
        signal:controller.signal,credentials:'same-origin',
        cache: attempt === 0 ? 'force-cache' : 'no-store',
        headers:{'Accept':'text/html'}
      });
      if(res.headers?.get?.('X-TXT-Reader-Reload-Required')==='1'){
        globalThis.__TXT_READER_REQUIRE_UPDATE__?.({source:'app-shell-build-mismatch'});
        throw Object.assign(new Error('TXT_READER_BUILD_MISMATCH'),{retryable:false});
      }
      if(!res.ok)throw Object.assign(new Error(`앱 셸 로드 실패: ${res.status}`),{retryable:SHELL_RETRYABLE_STATUS.has(res.status),status:res.status});
      const html=await res.text();
      validateShell(html,shellProfile);
      return {html,attempts:attempt+1};
    } catch(error) {
      const retryable=error?.retryable ?? ['TypeError','TimeoutError','AbortError'].includes(error?.name);
      if(stopWhenOffline&&globalThis.navigator?.onLine===false)throw error;
      lastError=error;
      if(!retryable || attempt===SHELL_RETRY_DELAYS.length-1)throw error;
    } finally {clearTimeout(timer);}
  }
}
